process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit, firefox } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIST_DIR = path.join(ROOT, "dist");
const OUT_FILE = process.env.ACQ_E2E_OUT || path.join(ROOT, "docs/product/evidence/acquisition-verification-e2e.json");
const SHOTS_DIR = process.env.ACQ_E2E_SHOTS || "/tmp/tenno-acq-e2e-shots";

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".gz": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
};

const SYNTHETIC_WORLD_STATE = {
    timestamp: new Date().toISOString(),
    voidTrader: {
        id: "baro-test",
        character: "Baro Ki'Teer",
        location: "Kronia Relay (Saturn)",
        active: true,
        activation: new Date(Date.now() - 3600_000).toISOString(),
        expiry: new Date(Date.now() + 86400_000).toISOString(),
        inventory: [],
    },
    vaultTrader: {
        id: "varzia-test",
        character: "Varzia",
        location: "Maroo's Bazaar (Mars)",
        active: true,
        activation: new Date(Date.now() - 3600_000).toISOString(),
        expiry: new Date(Date.now() + 86400_000 * 14).toISOString(),
        inventory: [],
    },
    dailyDeals: [],
    steelPath: {
        currentReward: { name: "Umbra Forma Blueprint", cost: 150 },
        activation: new Date(Date.now() - 86400_000).toISOString(),
        expiry: new Date(Date.now() + 86400_000 * 5).toISOString(),
        remaining: "5d",
        rotation: [],
        evergreens: [],
    },
    duviriCycle: { id: "duviri-test", state: "sorrow", expiry: new Date(Date.now() + 3600_000).toISOString(), choices: [] },
    archonHunt: { id: "archon-test", boss: "Archon Amar", faction: "Narmer", expiry: new Date(Date.now() + 86400_000).toISOString(), missions: [] },
    alerts: [],
    invasions: [],
    fissures: [],
    events: [],
    syndicateMissions: [],
    nightwave: { active: true, season: 16, activeChallenges: [] },
};

async function startDistServer() {
    const server = http.createServer((req, res) => {
        const rawUrl = req.url || "/";
        const urlPath = decodeURIComponent(rawUrl.split("?")[0]);
        const rel = urlPath.startsWith("/Tenno-Hub/") ? urlPath.slice("/Tenno-Hub/".length) : urlPath.replace(/^\//, "");
        let filePath = path.join(DIST_DIR, rel || "index.html");
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            filePath = path.join(DIST_DIR, "index.html");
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
    return { server, port, base: `http://127.0.0.1:${port}/Tenno-Hub/` };
}

function buildSyntheticStoreState(overrides = {}) {
    return {
        state: {
            meta: { schemaVersion: 14 },
            inventory: { counts: overrides.counts ?? {} },
            prereqs: { completed: overrides.completed ?? {} },
            goals: overrides.goals ?? [],
            ui: {
                activePage: "codex",
                theme: overrides.theme ?? "dark",
                spoilerProtection: false,
            },
        },
        version: 0,
    };
}

async function openHowToGetTab(page, isMobile, expectedTitle) {
    await page.waitForSelector("#search-detail-title", { timeout: 15000 });
    if (expectedTitle) {
        await page.waitForFunction(
            (expected) => {
                const el = document.querySelector("#search-detail-title");
                return Boolean(el && (el.textContent || "").trim().toLowerCase() === expected.toLowerCase());
            },
            expectedTitle,
            { timeout: 15000 },
        );
    }
    const dialog = page.getByRole("dialog");
    const tab = dialog.getByRole("tab", { name: /How to Get/i }).first();
    await tab.waitFor({ state: "visible", timeout: 10000 });
    if ((await tab.getAttribute("aria-selected")) !== "true") {
        if (isMobile) await tab.tap();
        else await tab.click();
    }
    await page.waitForFunction(
        () => {
            const selectedTab = document.querySelector('[role="dialog"] [role="tab"][aria-selected="true"]');
            const text = document.body.innerText || "";
            return Boolean(selectedTab && /How to Get/i.test(selectedTab.textContent || ""))
                && !/Loading acquisition methods/i.test(text)
                && text.length > 200;
        },
        undefined,
        { timeout: 15000 },
    );
}

async function checkNoHorizontalOverflow(page, label) {
    const dims = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
    }));
    if (dims.scrollWidth > dims.clientWidth + 4) {
        throw new Error(`[${label}] Horizontal overflow detected: scrollWidth=${dims.scrollWidth} > clientWidth=${dims.clientWidth}`);
    }
    return dims;
}

async function inspectLinks(page, label) {
    const links = await page.evaluate(() =>
        [...document.querySelectorAll("a[href]")].map((a) => ({
            text: (a.textContent || "").trim(),
            href: a.getAttribute("href") || "",
        })),
    );
    const badRepoLinks = links.filter((l) => /github\.com\/Appl3Tree\/Tenno-Hub/i.test(l.href) && !/settings/i.test(window.location.hash));
    const mislabeledPatchNotes = links.filter((l) => /warframe\.com\/.*patch-notes/i.test(l.href) && /^Wiki$/i.test(l.text));
    const blogLinks = links.filter((l) => /warplantool\.com|destructoid\.com|primagames\.com|shacknews\.com|gamesfuze\.com|gosunoob\.com|warframe\.today|orokinarchives\.com/i.test(l.href));
    if (badRepoLinks.length || mislabeledPatchNotes.length || blogLinks.length) {
        throw new Error(
            `[${label}] Invalid evidence links detected: badRepo=${JSON.stringify(badRepoLinks)} mislabeled=${JSON.stringify(mislabeledPatchNotes)} blogs=${JSON.stringify(blogLinks)}`,
        );
    }
    return links;
}

async function runConfig(engineName, launcher, base, port, vp, theme, captureShots) {
    const browser = await launcher.launch({ headless: true });
    const tag = `${engineName}-${vp.name}-${theme}`;
    const checks = [];
    let consoleErrors = 0;
    const consoleErrorTexts = [];
    let pageErrors = 0;
    let unexpectedExternalRequests = 0;

    try {
        const context = await browser.newContext({
            viewport: { width: vp.width, height: vp.height },
            hasTouch: vp.mobile,
            isMobile: vp.mobile && engineName !== "firefox",
        });
        const page = await context.newPage();

        let failOneBlueprintBucket = false;
        let failedBucketCount = 0;

        await page.route("**/*", (route) => {
            const u = route.request().url();
            if (failOneBlueprintBucket && /\/data\/acquisition-buckets\/v1\/\d+\.json\.gz/i.test(u) && failedBucketCount === 0) {
                failedBucketCount += 1;
                return route.fulfill({ status: 503, contentType: "text/plain", body: "Simulated bucket 503" });
            }
            if (u.startsWith("data:") || u.startsWith("blob:") || u.startsWith("about:") || u.startsWith(`http://127.0.0.1:${port}/`)) {
                return route.continue();
            }
            if (/^https?:\/\/api\.warframestat\.us\//i.test(u)) {
                return route.fulfill({
                    status: 200,
                    contentType: "application/json",
                    headers: { "access-control-allow-origin": "*" },
                    body: JSON.stringify(SYNTHETIC_WORLD_STATE),
                });
            }
            if (/^https?:\/\/api(?:-[a-z0-9]+)?\.warframe\.com\//i.test(u)) {
                return route.fulfill({
                    status: 200,
                    contentType: "application/json",
                    headers: { "access-control-allow-origin": "*" },
                    body: JSON.stringify({ Time: Math.floor(Date.now() / 1000), Alerts: [], Goals: [], Invasions: [], ActiveMissions: [], VoidTraders: [], SyndicateMissions: [] }),
                });
            }
            unexpectedExternalRequests += 1;
            return route.abort();
        });

        page.on("console", (msg) => {
            if (msg.type() === "error") {
                const t = msg.text();
                if (!/Failed to load resource|ERR_FAILED|NS_ERROR|NS_BINDING_ABORTED|chrome:\/\/juggler|NetworkError|503|warframe\.market|firebase/i.test(t)) {
                    consoleErrors += 1;
                    consoleErrorTexts.push(t);
                }
            }
        });
        page.on("pageerror", () => {
            pageErrors += 1;
        });

        // 1. Judgement Points — 3 distinct Rathuum arenas, non-consumed thresholds, zero Special Gameplay
        await page.goto(`${base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FItems%2FMiscItems%2FKelaArenaToken`, {
            waitUntil: "domcontentloaded",
        });
        if (theme === "light") {
            await page.evaluate(() => document.documentElement.classList.add("theme-light"));
        }
        await openHowToGetTab(page, vp.mobile, "Judgement Points");
        await page.waitForFunction(
            () => {
                const t = document.body.innerText || "";
                return /Nakki/i.test(t) && /Yam/i.test(t) && /Vodyanoi/i.test(t);
            },
            undefined,
            { timeout: 15000 },
        );
        const jpText = await page.evaluate(() => document.body.innerText || "");
        if (/Special Gameplay/i.test(jpText)) {
            throw new Error(`[${tag}] Judgement Points still rendered 'Special Gameplay' placeholder.`);
        }
        if (!/not consumed|held/i.test(jpText)) {
            throw new Error(`[${tag}] Judgement Points missing non-consumed entry threshold explanation.`);
        }
        await inspectLinks(page, `${tag}:judgement-points`);
        const jpDims = await checkNoHorizontalOverflow(page, `${tag}:judgement-points`);
        if (captureShots) {
            await page.screenshot({ path: path.join(SHOTS_DIR, `${tag}-judgement-points.png`), fullPage: false });
        }
        checks.push({ id: "judgement_points", ok: true, dims: jpDims });

        // 2. Citrine Blueprint — Tyana Pass 8.62% + Otak 500/500 + conflict disclosure + accurate authority links
        await page.goto(`${base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FRecipes%2FWarframeRecipes%2FGeodeBlueprint`, {
            waitUntil: "domcontentloaded",
        });
        if (theme === "light") {
            await page.evaluate(() => document.documentElement.classList.add("theme-light"));
        }
        await openHowToGetTab(page, vp.mobile, "Citrine Blueprint");
        await page.waitForFunction(
            () => {
                const t = document.body.innerText || "";
                return /Tyana Pass/i.test(t) && /Otak/i.test(t) && /8\.62%/i.test(t);
            },
            undefined,
            { timeout: 15000 },
        );
        const citrineBpText = await page.evaluate(() => document.body.innerText || "");
        if (!/500/.test(citrineBpText)) {
            throw new Error(`[${tag}] Citrine Blueprint missing 500 fragment exchange cost.`);
        }
        // Expand conflict disclosure if present via keyboard/click
        const conflictSummary = page.locator("details summary").filter({ hasText: /conflict|disagree|difference|note|rate/i }).first();
        if (await conflictSummary.count()) {
            await conflictSummary.focus();
            await page.keyboard.press("Enter");
            await page.waitForFunction(
                () => /9\.30%|9\.3%/i.test(document.body.innerText || ""),
                undefined,
                { timeout: 5000 },
            );
        }
        await inspectLinks(page, `${tag}:citrine-blueprint`);
        const citrineDims = await checkNoHorizontalOverflow(page, `${tag}:citrine-blueprint`);
        if (captureShots) {
            await page.screenshot({ path: path.join(SHOTS_DIR, `${tag}-citrine-blueprint.png`), fullPage: false });
        }
        checks.push({ id: "citrine_blueprint", ok: true, dims: citrineDims });

        // 3. Finished Citrine — Foundry recipe + 325p standalone Market + 740p Crystal Bastion Collection
        await page.goto(`${base}#search-detail?kind=item&id=%2FLotus%2FPowersuits%2FGeode%2FGeode`, {
            waitUntil: "domcontentloaded",
        });
        if (theme === "light") {
            await page.evaluate(() => document.documentElement.classList.add("theme-light"));
        }
        await openHowToGetTab(page, vp.mobile, "Citrine");
        const marketSummary = page.locator("details summary").filter({ hasText: /Market \/ Platinum purchase/i }).first();
        await marketSummary.waitFor({ state: "visible", timeout: 10000 });
        if (vp.mobile) await marketSummary.tap();
        else await marketSummary.click();
        await page.waitForFunction(
            () => {
                const t = document.body.innerText || "";
                return /325/.test(t) && /Crystal Bastion Collection/i.test(t) && /740/.test(t);
            },
            undefined,
            { timeout: 15000 },
        );
        await inspectLinks(page, `${tag}:citrine-finished`);
        checks.push({ id: "citrine_finished", ok: true });

        // 4. Belric Crystal Fragment — Normal & Steel Path Tyana Pass yields
        await page.goto(`${base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FItems%2FMiscItems%2FLastWishItems%2FBlueCrystal`, {
            waitUntil: "domcontentloaded",
        });
        if (theme === "light") {
            await page.evaluate(() => document.documentElement.classList.add("theme-light"));
        }
        await openHowToGetTab(page, vp.mobile, "Belric Crystal Fragment");
        await page.waitForFunction(
            () => {
                const t = document.body.innerText || "";
                return /Tyana Pass/i.test(t) && /Steel Path/i.test(t);
            },
            undefined,
            { timeout: 15000 },
        );
        checks.push({ id: "belric_crystal_fragment", ok: true });

        // 5. Long route list expansion (Orokin Cell) + accessible toggle
        await page.goto(`${base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FItems%2FMiscItems%2FOrokinCell`, {
            waitUntil: "domcontentloaded",
        });
        if (theme === "light") {
            await page.evaluate(() => document.documentElement.classList.add("theme-light"));
        }
        await openHowToGetTab(page, vp.mobile, "Orokin Cell");
        await page.waitForFunction(
            () => /Orokin Cell/i.test(document.body.innerText || "") && /Saturn|Ceres/i.test(document.body.innerText || ""),
            undefined,
            { timeout: 15000 },
        );
        const showAllBtn = page.getByRole("button", { name: /Show all/i }).first();
        if (await showAllBtn.count()) {
            const beforeCount = await page.locator("article").count();
            if (vp.mobile) await showAllBtn.tap();
            else await showAllBtn.click();
            await page.waitForFunction(
                (prev) => document.querySelectorAll("article").length > prev,
                beforeCount,
                { timeout: 10000 },
            );
        }
        await checkNoHorizontalOverflow(page, `${tag}:orokin-cell-expanded`);
        checks.push({ id: "long_list_expansion", ok: true });

        // 6. Partial blueprint-load failure -> visible role=alert + Retry recovery (Chromium desktop/mobile)
        if (engineName === "chromium") {
            const freshContext = await browser.newContext({
                viewport: { width: vp.width, height: vp.height },
                hasTouch: vp.mobile,
                isMobile: vp.mobile,
            });
            const retryPage = await freshContext.newPage();
            let tripped = false;
            await retryPage.route("**/*", (route) => {
                const u = route.request().url();
                if (!tripped && /\/data\/acquisition-buckets\/v1\/\d+\.json\.gz/i.test(u)) {
                    tripped = true;
                    return route.fulfill({ status: 503, contentType: "text/plain", body: "Simulated transient 503" });
                }
                if (u.startsWith("data:") || u.startsWith("blob:") || u.startsWith("about:") || u.startsWith(`http://127.0.0.1:${port}/`)) {
                    return route.continue();
                }
                return route.abort();
            });
            await retryPage.goto(`${base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FRecipes%2FWarframeRecipes%2FGeodeBlueprint`, {
                waitUntil: "domcontentloaded",
            });
            await openHowToGetTab(retryPage, vp.mobile, "Citrine Blueprint");
            await retryPage.waitForSelector('[role="alert"]', { timeout: 15000 });
            const retryBtn = retryPage.getByRole("button", { name: /Retry/i }).first();
            if (vp.mobile) await retryBtn.tap();
            else await retryBtn.click();
            await retryPage.waitForFunction(
                () => /Tyana Pass/i.test(document.body.innerText || "") && !document.querySelector('[role="alert"]'),
                undefined,
                { timeout: 15000 },
            );
            await freshContext.close();
            checks.push({ id: "partial_failure_retry_recovery", ok: true });
        }

        // 7. 320px narrow reflow check on Chromium
        if (engineName === "chromium" && vp.mobile) {
            await page.setViewportSize({ width: 320, height: 640 });
            await page.goto(`${base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FRecipes%2FWarframeRecipes%2FGeodeBlueprint`, {
                waitUntil: "domcontentloaded",
            });
            await openHowToGetTab(page, true, "Citrine Blueprint");
            const narrowDims = await checkNoHorizontalOverflow(page, `${tag}:320px-reflow`);
            if (captureShots) {
                await page.screenshot({ path: path.join(SHOTS_DIR, `${tag}-320px-citrine.png`), fullPage: false });
            }
            checks.push({ id: "reflow_320px", ok: true, dims: narrowDims });
        }

        // 8. Cross-page surfaces (Codex, Inventory, Farming Planner, Relic Planner)
        for (const routeHash of ["#/codex", "#/inventory", "#/farming", "#/relic-planner"]) {
            await page.goto(`${base}${routeHash}`, { waitUntil: "domcontentloaded" });
            await page.waitForFunction(() => (document.querySelector("main")?.innerText || "").length > 40, undefined, { timeout: 15000 });
        }
        checks.push({ id: "cross_page_surfaces", ok: true });

        await context.close();
    } finally {
        await browser.close();
    }

    if (consoleErrors > 0 || pageErrors > 0) {
        throw new Error(`[${tag}] Browser errors detected: consoleErrors=${consoleErrors} (${JSON.stringify(consoleErrorTexts)}), pageErrors=${pageErrors}`);
    }
    return {
        tag,
        engine: engineName,
        viewport: vp.name,
        theme,
        consoleErrors,
        pageErrors,
        unexpectedExternalRequests,
        checks,
        status: "passed",
    };
}

async function main() {
    if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
        throw new Error("dist/index.html not found; run npm run build first.");
    }
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    const { server, port, base } = await startDistServer();
    const results = [];
    try {
        const allowedEngines = process.env.ACQ_E2E_ENGINES
            ? new Set(process.env.ACQ_E2E_ENGINES.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))
            : null;
        const matrix = [
            { engine: "chromium", launcher: chromium, vps: [{ name: "desktop-1440x900", width: 1440, height: 900, mobile: false }, { name: "mobile-390x844", width: 390, height: 844, mobile: true }] },
            { engine: "webkit", launcher: webkit, vps: [{ name: "desktop-1440x900", width: 1440, height: 900, mobile: false }, { name: "mobile-390x844", width: 390, height: 844, mobile: true }] },
            { engine: "firefox", launcher: firefox, vps: [{ name: "desktop-1440x900", width: 1440, height: 900, mobile: false }] },
        ].filter((row) => !allowedEngines || allowedEngines.has(row.engine));
        for (const row of matrix) {
            for (const vp of row.vps) {
                for (const theme of ["dark", "light"]) {
                    const captureShots = row.engine === "chromium";
                    const res = await runConfig(row.engine, row.launcher, base, port, vp, theme, captureShots);
                    results.push(res);
                    console.log(`PASS ${res.tag} (${res.checks.length} checks)`);
                }
            }
        }
    } finally {
        server.close();
    }
    const report = {
        schemaVersion: 1,
        generatedAtUtc: new Date().toISOString(),
        totalConfigurations: results.length,
        passedConfigurations: results.filter((r) => r.status === "passed").length,
        screenshotsDir: SHOTS_DIR,
        results,
    };
    fs.writeFileSync(OUT_FILE, JSON.stringify(report, null, 2) + "\n", "utf8");
    console.log(`Wrote ${OUT_FILE} (${report.passedConfigurations}/${report.totalConfigurations} passed)`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
