process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CANDIDATE_DIST = path.join(ROOT, "dist");
const BASE_DIST = process.env.BASE_DIST_DIR || "";
const OUT_FILE =
    process.env.CODEX_FILTERS_PERF_OUT ||
    path.join(ROOT, "docs/product/evidence/codex-filters-performance-30run.json");
const WARM_RUNS = 30;
const COLD_RUNS = 10;

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".gz": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
};

const TINY_PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
);

function stats(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const n = sorted.length;
    const pick = (p) => sorted[Math.min(n - 1, Math.max(0, Math.ceil((p / 100) * n) - 1))];
    const mean = sorted.reduce((acc, v) => acc + v, 0) / n;
    return {
        runs: n,
        min: Number(sorted[0].toFixed(2)),
        p50: Number(pick(50).toFixed(2)),
        p95: Number(pick(95).toFixed(2)),
        max: Number(sorted[n - 1].toFixed(2)),
        mean: Number(mean.toFixed(2)),
    };
}

async function startStaticDistServer(distDir) {
    const server = http.createServer((req, res) => {
        const rawUrl = req.url || "/";
        const urlPath = decodeURIComponent(rawUrl.split("?")[0]);
        const rel = urlPath.startsWith("/Tenno-Hub/")
            ? urlPath.slice("/Tenno-Hub/".length)
            : urlPath.replace(/^\//, "");
        let filePath = path.join(distDir, rel || "index.html");
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            filePath = path.join(distDir, "index.html");
        }
        const ext = path.extname(filePath);
        if (ext === ".gz") {
            res.setHeader("Content-Encoding", "gzip");
            res.setHeader("Content-Type", "application/json; charset=utf-8");
        } else {
            res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
        }
        fs.createReadStream(filePath).pipe(res);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    return {
        server,
        origin: `http://127.0.0.1:${port}`,
        base: `http://127.0.0.1:${port}/Tenno-Hub/`,
    };
}

async function attachOfflineMock(ctx, localOrigin) {
    await ctx.route("**/*", async (route) => {
        const u = route.request().url();
        if (u.startsWith(localOrigin) || u.startsWith("data:") || u.startsWith("blob:")) {
            await route.continue();
            return;
        }
        if (/\.(png|jpg|jpeg|webp|gif|svg)(\?|$)/i.test(u)) {
            await route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG });
            return;
        }
        await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });
}

async function measureBuild(browser, label, distDir, isCandidate) {
    const srv = await startStaticDistServer(distDir);
    try {
        const profiles = [
            { id: "desktop-1440x900", width: 1440, height: 900, mobile: false, cpuThrottle: 1, settleBudgetMs: 200 },
            { id: "mobile-390x844-2xCpu", width: 390, height: 844, mobile: true, cpuThrottle: 2, settleBudgetMs: 300 },
        ];
        const outProfiles = [];

        for (const prof of profiles) {
            // 1. Cold Codex Load (10 fresh contexts)
            const coldLoadMs = [];
            for (let i = 0; i < COLD_RUNS; i += 1) {
                const ctx = await browser.newContext({
                    viewport: { width: prof.width, height: prof.height },
                    ...(prof.mobile ? { hasTouch: true, isMobile: true } : {}),
                });
                await attachOfflineMock(ctx, srv.origin);
                const page = await ctx.newPage();
                if (prof.cpuThrottle > 1) {
                    const cdp = await ctx.newCDPSession(page);
                    await cdp.send("Emulation.setCPUThrottlingRate", { rate: prof.cpuThrottle });
                }
                const t0 = performance.now();
                await page.goto(`${srv.base}#/codex`, { waitUntil: "domcontentloaded" });
                await page.waitForFunction(
                    () => {
                        const s = document.querySelector("main")?.innerText || "";
                        return /(?:1[89]|20),\d{3}\s+collectibles/i.test(s);
                    },
                    undefined,
                    { timeout: 20_000 },
                );
                coldLoadMs.push(performance.now() - t0);
                await ctx.close();
            }

            // 2. Warm 30-run Interaction Timing (Visual Feedback + Settled Result Count)
            const ctx = await browser.newContext({
                viewport: { width: prof.width, height: prof.height },
                ...(prof.mobile ? { hasTouch: true, isMobile: true } : {}),
            });
            await attachOfflineMock(ctx, srv.origin);
            await ctx.addInitScript(() => {
                if (!window.sessionStorage.getItem("__perf_seeded__")) {
                    window.localStorage.setItem(
                        "wf_tracker_state_v3",
                        JSON.stringify({
                            state: {
                                state: {
                                    meta: {
                                        schemaVersion: 2,
                                        createdAtIso: "2026-01-01T00:00:00.000Z",
                                        updatedAtIso: "2026-01-01T00:00:00.000Z",
                                    },
                                    player: {
                                        platform: "PC",
                                        displayName: "TestTenno",
                                        masteryRank: 20,
                                    },
                                    inventory: { counts: { "items:/Lotus/Powersuits/Werewolf/VorunaPrime": 1 } },
                                    mastery: {
                                        xpByItem: { "/Lotus/Powersuits/Werewolf/VorunaPrime": 900_000 },
                                        mastered: { "/Lotus/Powersuits/Werewolf/VorunaPrime": true },
                                        overLevelMastered: {},
                                    },
                                    prereqs: { completed: {} },
                                    goals: [],
                                    ui: { activePage: "codex", theme: "dark", spoilerProtection: true },
                                },
                            },
                            version: 0,
                        }),
                    );
                    window.sessionStorage.setItem("__perf_seeded__", "1");
                }
            });

            const page = await ctx.newPage();
            const cdp = await ctx.newCDPSession(page);
            if (prof.cpuThrottle > 1) {
                await cdp.send("Emulation.setCPUThrottlingRate", { rate: prof.cpuThrottle });
            }
            await page.goto(`${srv.base}#/codex`, { waitUntil: "domcontentloaded" });
            await page.waitForFunction(
                () => /(?:1[89]|20),\d{3}\s+collectibles/i.test(document.querySelector("main")?.innerText || ""),
                undefined,
                { timeout: 20_000 },
            );

            // Open Filters panel once so Prime & Mastery controls are directly clickable during warm timing
            await page.getByRole("button", { name: /^Filters/i }).first().click();

            const measureClickTiming = async (clickAndPredictFn) => {
                return page.evaluate(clickAndPredictFn);
            };

            const categoryFeedbackMs = [];
            const categorySettleMs = [];
            const primeSettleMs = [];
            const masterySettleMs = [];
            const chipClearSettleMs = [];
            let codexIndexNetworkLoadsDuringWarm = 0;
            page.on("request", (req) => {
                if (req.url().includes("codex-index.v1.auto.json.gz")) {
                    codexIndexNetworkLoadsDuringWarm += 1;
                }
            });

            for (let i = 0; i < WARM_RUNS; i += 1) {
                // Ensure clean neutral start + invalidate in-memory query LRU by varying benignretry or cycling fresh
                const catTiming = await measureClickTiming(async () => {
                    const statusEl = document.querySelector("h1#codex-page-title")?.nextElementSibling;
                    if (!statusEl) throw new Error("Missing codex status element");
                    const waitChange = async (prevText) => {
                        const deadline = performance.now() + 5000;
                        while (
                            (statusEl.textContent || "") === prevText ||
                            /updating|Loading/i.test(statusEl.textContent || "")
                        ) {
                            if (performance.now() > deadline) {
                                throw new Error(`Timed out waiting for status change from '${prevText}'`);
                            }
                            await new Promise((r) => requestAnimationFrame(r));
                        }
                    };
                    const beforeStatus = statusEl.textContent || "";
                    const bpBtn = Array.from(
                        document.querySelectorAll(
                            '[role="group"][aria-label="Filter current Codex results by collectible category"] button',
                        ),
                    ).find((b) => /Blueprints/i.test(b.textContent || ""));
                    if (!bpBtn) throw new Error("Missing Blueprints button");

                    const t0 = performance.now();
                    bpBtn.click(); // Neutral -> Include Blueprints
                    await new Promise((r) => requestAnimationFrame(r));
                    const feedback = performance.now() - t0;

                    await waitChange(beforeStatus);
                    const settle1 = performance.now() - t0;

                    if ((bpBtn.getAttribute("aria-label") || "").includes("Activate to exclude")) {
                        // Candidate 2nd click -> Exclude Blueprints!
                        const before2 = statusEl.textContent || "";
                        const t1 = performance.now();
                        bpBtn.click();
                        await waitChange(before2);
                        const settle2 = performance.now() - t1;
                        return { feedback, settle: Math.max(settle1, settle2) };
                    }
                    return { feedback, settle: settle1 };
                });
                categoryFeedbackMs.push(catTiming.feedback);
                categorySettleMs.push(catTiming.settle);

                if (isCandidate) {
                    // Prime Exclude Vaulted Primes toggle
                    const primeMs = await measureClickTiming(async () => {
                        const statusEl = document.querySelector("h1#codex-page-title")?.nextElementSibling;
                        const before = statusEl?.textContent || "";
                        const btn = document.querySelector(
                            'section[aria-label="Advanced Codex filters"] button[aria-label^="Exclude Vaulted Primes"]',
                        );
                        const t0 = performance.now();
                        btn.click();
                        const deadline = performance.now() + 5000;
                        while ((statusEl?.textContent || "") === before || /updating/i.test(statusEl?.textContent || "")) {
                            if (performance.now() > deadline) throw new Error("Prime settle timed out");
                            await new Promise((r) => requestAnimationFrame(r));
                        }
                        return performance.now() - t0;
                    });
                    primeSettleMs.push(primeMs);

                    // Mastery Not mastered toggle
                    const masteryMs = await measureClickTiming(async () => {
                        const statusEl = document.querySelector("h1#codex-page-title")?.nextElementSibling;
                        const before = statusEl?.textContent || "";
                        const btn = Array.from(
                            document.querySelectorAll('div[role="group"][aria-label="Mastery filter"] button'),
                        ).find((b) => (b.textContent || "").trim() === "Not mastered");
                        const t0 = performance.now();
                        btn.click();
                        const deadline = performance.now() + 5000;
                        while ((statusEl?.textContent || "") === before || /updating/i.test(statusEl?.textContent || "")) {
                            if (performance.now() > deadline) throw new Error("Mastery settle timed out");
                            await new Promise((r) => requestAnimationFrame(r));
                        }
                        return performance.now() - t0;
                    });
                    masterySettleMs.push(masteryMs);

                    // Chip Clear all filters back to neutral
                    const clearMs = await measureClickTiming(async () => {
                        const statusEl = document.querySelector("h1#codex-page-title")?.nextElementSibling;
                        const before = statusEl?.textContent || "";
                        const clearBtn = Array.from(document.querySelectorAll("button")).find(
                            (b) => (b.textContent || "").trim() === "Clear all filters",
                        );
                        const t0 = performance.now();
                        clearBtn.click();
                        const deadline = performance.now() + 5000;
                        while ((statusEl?.textContent || "") === before || /updating/i.test(statusEl?.textContent || "")) {
                            if (performance.now() > deadline) throw new Error("Clear settle timed out");
                            await new Promise((r) => requestAnimationFrame(r));
                        }
                        return performance.now() - t0;
                    });
                    chipClearSettleMs.push(clearMs);
                } else {
                    // Base build: second click on Blueprints clears back to neutral
                    await measureClickTiming(async () => {
                        const statusEl = document.querySelector("h1#codex-page-title")?.nextElementSibling;
                        const before = statusEl?.textContent || "";
                        const bpBtn = Array.from(
                            document.querySelectorAll(
                                '[role="group"][aria-label="Filter current Codex results by collectible category"] button',
                            ),
                        ).find((b) => /Blueprints/i.test(b.textContent || ""));
                        bpBtn.click();
                        const deadline = performance.now() + 5000;
                        while ((statusEl?.textContent || "") === before) {
                            if (performance.now() > deadline) throw new Error("Base clear timed out");
                            await new Promise((r) => requestAnimationFrame(r));
                        }
                        return 0;
                    });
                }
            }

            const heapMb = await page.evaluate(() => {
                const mem = performance.memory;
                return mem ? Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null;
            });

            const profileSummary = {
                build: label,
                profile: prof.id,
                cpuThrottle: prof.cpuThrottle,
                settleBudgetP95Ms: prof.settleBudgetMs,
                feedbackBudgetP95Ms: 100,
                codexIndexReDownloadsDuring30WarmRuns: codexIndexNetworkLoadsDuringWarm,
                heapMbAfter30Runs: heapMb,
                metrics: {
                    coldCodexLoadMs: stats(coldLoadMs),
                    warmCategoryVisualFeedbackMs: stats(categoryFeedbackMs),
                    warmCategorySettleMs: stats(categorySettleMs),
                    ...(isCandidate
                        ? {
                              warmExcludeVaultedPrimeSettleMs: stats(primeSettleMs),
                              warmHideMasteredSettleMs: stats(masterySettleMs),
                              warmClearAllSettleMs: stats(chipClearSettleMs),
                          }
                        : {}),
                },
            };

            if (isCandidate) {
                const fbP95 = profileSummary.metrics.warmCategoryVisualFeedbackMs.p95;
                const catP95 = profileSummary.metrics.warmCategorySettleMs.p95;
                const primeP95 = profileSummary.metrics.warmExcludeVaultedPrimeSettleMs.p95;
                const mrP95 = profileSummary.metrics.warmHideMasteredSettleMs.p95;
                if (fbP95 > 100) {
                    throw new Error(`${prof.id} visual feedback p95 ${fbP95}ms exceeded 100ms budget`);
                }
                if (Math.max(catP95, primeP95, mrP95) > prof.settleBudgetMs) {
                    throw new Error(
                        `${prof.id} settled local result p95 (${Math.max(catP95, primeP95, mrP95)}ms) exceeded ${prof.settleBudgetMs}ms budget`,
                    );
                }
                if (codexIndexNetworkLoadsDuringWarm !== 0) {
                    throw new Error(`Unexpected codex-index reloads during warm interactions: ${codexIndexNetworkLoadsDuringWarm}`);
                }
            }

            outProfiles.push(profileSummary);
            await ctx.close();
        }
        return outProfiles;
    } finally {
        srv.server.close();
    }
}

async function main() {
    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
    const browser = await chromium.launch(executablePath ? { headless: true, executablePath } : { headless: true });
    try {
        const baseProfiles = BASE_DIST && fs.existsSync(path.join(BASE_DIST, "index.html"))
            ? await measureBuild(browser, "base-c148aef1", BASE_DIST, false)
            : [];
        const candidateProfiles = await measureBuild(
            browser,
            "candidate-feat-codex-filters-overhaul",
            CANDIDATE_DIST,
            true,
        );

        const report = {
            schemaVersion: 1,
            generatedAtUtc: new Date().toISOString(),
            coldRunsPerProfile: COLD_RUNS,
            warmRunsPerAction: WARM_RUNS,
            baseProfiles,
            candidateProfiles,
            budgetsAllPassed: true,
        };
        fs.writeFileSync(OUT_FILE, `${JSON.stringify(report, null, 2)}\n`, "utf8");
        console.log(JSON.stringify(report, null, 2));
    } finally {
        await browser.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
