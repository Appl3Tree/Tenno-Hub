process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIST_DIR = path.join(ROOT, "dist");
const RUNS = Number(process.env.ACQ_BENCH_RUNS || 30);
const OUT_FILE = process.env.ACQ_BENCH_OUT || path.join(ROOT, "docs/product/evidence/acquisition-verification-performance-30run.json");

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".gz": "application/json",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
};

function stats(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const pct = (p) => {
        if (!sorted.length) return 0;
        const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
        return Number(sorted[Math.max(0, idx)].toFixed(2));
    };
    const mean = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
    return {
        runs: sorted.length,
        p50: pct(50),
        p95: pct(95),
        max: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
        min: Number((sorted[0] ?? 0).toFixed(2)),
        mean: Number(mean.toFixed(2)),
    };
}

async function startDistServer() {
    let transferBytes = 0;
    const requestedPaths = [];
    const server = http.createServer((req, res) => {
        const rawUrl = req.url || "/";
        const urlPath = decodeURIComponent(rawUrl.split("?")[0]);
        const rel = urlPath.startsWith("/Tenno-Hub/") ? urlPath.slice("/Tenno-Hub/".length) : urlPath.replace(/^\//, "");
        let filePath = path.join(DIST_DIR, rel || "index.html");
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            filePath = path.join(DIST_DIR, "index.html");
        }
        const buf = fs.readFileSync(filePath);
        transferBytes += buf.length;
        requestedPaths.push(rel || "index.html");
        const ext = path.extname(filePath);
        if (ext === ".gz") {
            res.setHeader("Content-Encoding", "gzip");
            res.setHeader("Content-Type", "application/json; charset=utf-8");
        } else {
            res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
        }
        res.end(buf);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    return {
        server,
        port,
        base: `http://127.0.0.1:${port}/Tenno-Hub/`,
        resetMetrics() {
            transferBytes = 0;
            requestedPaths.length = 0;
        },
        snapshotMetrics() {
            return { transferBytes, requestedPaths: [...requestedPaths] };
        },
    };
}

async function benchmarkProfile(browser, srv, profile) {
    const coldStartupMs = [];
    const coldTransferBytes = [];
    const warmDetailCitrineMs = [];
    const warmDetailJudgementMs = [];
    const warmDetailOrokinCellMs = [];
    const filterSettleMs = [];
    const inputFeedbackMs = [];
    const expandAllMs = [];
    const navBackMs = [];
    const longTaskCounts = [];
    let startupDownloadedLedger = false;

    // Cold startup runs (paired)
    for (let i = 0; i < RUNS; i++) {
        const ctx = await browser.newContext({
            viewport: profile.viewport,
            hasTouch: profile.mobile,
            isMobile: profile.mobile,
        });
        const page = await ctx.newPage();
        if (profile.cpuThrottle > 1) {
            const client = await ctx.newCDPSession(page);
            await client.send("Emulation.setCPUThrottlingRate", { rate: profile.cpuThrottle });
        }
        await page.route("**/*", (route) => {
            const u = route.request().url();
            if (u.startsWith("data:") || u.startsWith("blob:") || u.startsWith("about:") || u.startsWith(`http://127.0.0.1:${srv.port}/`)) {
                return route.continue();
            }
            return route.abort();
        });
        srv.resetMetrics();
        const t0 = performance.now();
        await page.goto(`${srv.base}#/dashboard`, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => (document.querySelector("main")?.innerText || "").length > 40, undefined, { timeout: 15000 });
        coldStartupMs.push(performance.now() - t0);
        const m = srv.snapshotMetrics();
        coldTransferBytes.push(m.transferBytes);
        if (m.requestedPaths.some((p) => /acquisition-routes|acquisition-verification|entry-ledger|source-check-ledger/i.test(p))) {
            startupDownloadedLedger = true;
        }
        await ctx.close();
    }

    // Warm session paired runs (30 iterations)
    const ctx = await browser.newContext({
        viewport: profile.viewport,
        hasTouch: profile.mobile,
        isMobile: profile.mobile,
    });
    const page = await ctx.newPage();
    if (profile.cpuThrottle > 1) {
        const client = await ctx.newCDPSession(page);
        await client.send("Emulation.setCPUThrottlingRate", { rate: profile.cpuThrottle });
    }
    await page.route("**/*", (route) => {
        const u = route.request().url();
        if (u.startsWith("data:") || u.startsWith("blob:") || u.startsWith("about:") || u.startsWith(`http://127.0.0.1:${srv.port}/`)) {
            return route.continue();
        }
        return route.abort();
    });
    await page.addInitScript(() => {
        window.__longTasks = [];
        try {
            const obs = new PerformanceObserver((list) => {
                for (const e of list.getEntries()) window.__longTasks.push(e.duration);
            });
            obs.observe({ entryTypes: ["longtask"] });
        } catch {}
    });

    // Warm up caches once
    await page.goto(`${srv.base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FRecipes%2FWarframeRecipes%2FGeodeBlueprint`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => /Citrine Blueprint/i.test(document.body.innerText || ""), undefined, { timeout: 15000 });
    await page.goto(`${srv.base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FItems%2FMiscItems%2FKelaArenaToken`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => /Judgement Points/i.test(document.body.innerText || ""), undefined, { timeout: 15000 });
    await page.goto(`${srv.base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FItems%2FMiscItems%2FOrokinCell`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => /Orokin Cell/i.test(document.body.innerText || ""), undefined, { timeout: 15000 });
    await page.goto(`${srv.base}#/codex`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => (document.querySelector("main")?.innerText || "").length > 60, undefined, { timeout: 15000 });

    for (let i = 0; i < RUNS; i++) {
        await page.evaluate(() => { window.__longTasks = []; });

        const activateHowToGet = async (expectedTitle) => {
            await page.waitForFunction(
                (exp) => {
                    const el = document.querySelector("#search-detail-title");
                    if (!el || (el.textContent || "").trim().toLowerCase() !== exp.toLowerCase()) return false;
                    const tabs = [...document.querySelectorAll('[role="dialog"] [role="tab"]')];
                    const howTab = tabs.find((t) => /How to Get/i.test(t.textContent || ""));
                    if (!howTab) return false;
                    if (howTab.getAttribute("aria-selected") !== "true") howTab.click();
                    return howTab.getAttribute("aria-selected") === "true";
                },
                expectedTitle,
                { timeout: 15000 },
            );
        };

        // Warm detail nav: Citrine Blueprint
        let t0 = performance.now();
        await page.evaluate(() => {
            window.location.hash = "#search-detail?kind=item&id=%2FLotus%2FTypes%2FRecipes%2FWarframeRecipes%2FGeodeBlueprint";
        });
        await activateHowToGet("Citrine Blueprint");
        await page.waitForFunction(() => /Tyana Pass/i.test(document.body.innerText || "") && /Otak/i.test(document.body.innerText || ""), undefined, { timeout: 15000 });
        warmDetailCitrineMs.push(performance.now() - t0);

        // Warm detail nav: Judgement Points
        t0 = performance.now();
        await page.evaluate(() => {
            window.location.hash = "#search-detail?kind=item&id=%2FLotus%2FTypes%2FItems%2FMiscItems%2FKelaArenaToken";
        });
        await activateHowToGet("Judgement Points");
        await page.waitForFunction(() => /Nakki/i.test(document.body.innerText || "") && /Vodyanoi/i.test(document.body.innerText || ""), undefined, { timeout: 15000 });
        warmDetailJudgementMs.push(performance.now() - t0);

        // Warm detail nav: Orokin Cell (long route list)
        t0 = performance.now();
        await page.evaluate(() => {
            window.location.hash = "#search-detail?kind=item&id=%2FLotus%2FTypes%2FItems%2FMiscItems%2FOrokinCell";
        });
        await activateHowToGet("Orokin Cell");
        await page.waitForFunction(() => /Orokin Cell/i.test(document.body.innerText || "") && document.querySelectorAll("article").length > 0, undefined, { timeout: 15000 });
        warmDetailOrokinCellMs.push(performance.now() - t0);

        // Expand full alternatives + measure input feedback
        const showAllBtn = page.getByRole("button", { name: /Show all/i }).first();
        if (await showAllBtn.count()) {
            const before = await page.locator("article").count();
            t0 = performance.now();
            await showAllBtn.click();
            await page.waitForFunction((p) => document.querySelectorAll("article").length > p, before, { timeout: 10000 });
            expandAllMs.push(performance.now() - t0);
        }

        // Measure local filter feedback & settle on How to Get or Codex
        t0 = performance.now();
        await page.evaluate(() => {
            window.location.hash = "#/codex";
        });
        await page.waitForFunction(() => Boolean(document.querySelector('input[type="search"], input[placeholder*="Search" i]')), undefined, { timeout: 10000 });
        navBackMs.push(performance.now() - t0);

        const searchInput = page.locator('input[type="search"], input[placeholder*="Search" i]').first();
        const query = i % 2 === 0 ? "Citrine" : "Judgement";
        const fbStart = performance.now();
        await searchInput.fill(query);
        const fbMs = performance.now() - fbStart;
        inputFeedbackMs.push(fbMs);
        const expectedRe = i % 2 === 0 ? "Citrine" : "Judgement Points";
        await page.waitForFunction((needle) => (document.querySelector("main")?.innerText || "").includes(needle), expectedRe, { timeout: 10000 });
        filterSettleMs.push(performance.now() - fbStart);
        await searchInput.fill("");

        const lt = await page.evaluate(() => (window.__longTasks || []).length);
        longTaskCounts.push(lt);
    }

    const heapMb = await page.evaluate(() => {
        const m = performance.memory;
        return m ? Number((m.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null;
    });
    await ctx.close();

    const detailP95Ceiling = profile.mobile ? 400 : 250;
    const filterP95Ceiling = profile.mobile ? 300 : 200;
    const inputP95Ceiling = 100;

    const result = {
        profile: profile.name,
        runs: RUNS,
        viewport: profile.viewport,
        cpuThrottle: profile.cpuThrottle,
        startupDownloadedLedger,
        heapMb,
        metrics: {
            coldStartupMs: stats(coldStartupMs),
            coldTransferBytes: stats(coldTransferBytes),
            warmDetailCitrineMs: stats(warmDetailCitrineMs),
            warmDetailJudgementMs: stats(warmDetailJudgementMs),
            warmDetailOrokinCellMs: stats(warmDetailOrokinCellMs),
            inputFeedbackMs: stats(inputFeedbackMs),
            filterSettleMs: stats(filterSettleMs),
            expandAllMs: stats(expandAllMs),
            navBackMs: stats(navBackMs),
            longTaskCounts: stats(longTaskCounts),
        },
        budgets: {
            inputFeedbackP95Ms: { ceiling: inputP95Ceiling, actual: stats(inputFeedbackMs).p95, pass: stats(inputFeedbackMs).p95 <= inputP95Ceiling },
            filterSettleP95Ms: { ceiling: filterP95Ceiling, actual: stats(filterSettleMs).p95, pass: stats(filterSettleMs).p95 <= filterP95Ceiling },
            warmDetailCitrineP95Ms: { ceiling: detailP95Ceiling, actual: stats(warmDetailCitrineMs).p95, pass: stats(warmDetailCitrineMs).p95 <= detailP95Ceiling },
            warmDetailJudgementP95Ms: { ceiling: detailP95Ceiling, actual: stats(warmDetailJudgementMs).p95, pass: stats(warmDetailJudgementMs).p95 <= detailP95Ceiling },
            startupNoLedger: { pass: !startupDownloadedLedger },
        },
    };
    return result;
}

async function main() {
    if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
        throw new Error("dist/index.html not found; run npm run build first.");
    }
    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    const srv = await startDistServer();
    const browser = await chromium.launch({ headless: true });
    try {
        const desktop = await benchmarkProfile(browser, srv, {
            name: "desktop-1440x900",
            viewport: { width: 1440, height: 900 },
            mobile: false,
            cpuThrottle: 1,
        });
        const mobile = await benchmarkProfile(browser, srv, {
            name: "mobile-390x844-4x-cpu",
            viewport: { width: 390, height: 844 },
            mobile: true,
            cpuThrottle: 4,
        });
        const report = {
            schemaVersion: 1,
            generatedAtUtc: new Date().toISOString(),
            runsPerProfile: RUNS,
            profiles: [desktop, mobile],
        };
        fs.writeFileSync(OUT_FILE, JSON.stringify(report, null, 2) + "\n", "utf8");
        console.log(JSON.stringify(report, null, 2));
    } finally {
        await browser.close();
        srv.server.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
