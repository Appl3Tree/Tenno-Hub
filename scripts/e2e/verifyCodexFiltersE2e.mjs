process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CANDIDATE_DIST = path.join(ROOT, "dist");
const BASE_DIST = process.env.BASE_DIST_DIR || "";
const OUT_FILE =
    process.env.CODEX_FILTERS_E2E_OUT ||
    path.join(ROOT, "docs/product/evidence/codex-filters-e2e-verification.json");
const SHOTS_DIR = process.env.CODEX_FILTERS_SHOTS_DIR || path.join(os.tmpdir(), "codex-filters-screenshots");

function chromiumLaunchOptions() {
    const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
    return executablePath ? { headless: true, executablePath } : { headless: true };
}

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

const ALL_CATEGORIES = [
    { key: "warframes", shortLabel: "Warframes", fullLabel: "Warframes" },
    { key: "weapons", shortLabel: "Weapons", fullLabel: "Weapons" },
    { key: "companions", shortLabel: "Companions", fullLabel: "Companions" },
    { key: "vehicles", shortLabel: "Vehicles", fullLabel: "Vehicles & Archwing" },
    { key: "mods", shortLabel: "Mods", fullLabel: "Mods" },
    { key: "arcanes", shortLabel: "Arcanes", fullLabel: "Arcanes" },
    { key: "relics", shortLabel: "Relics", fullLabel: "Void Relics" },
    { key: "blueprints", shortLabel: "Blueprints", fullLabel: "Blueprints" },
    { key: "components", shortLabel: "Components", fullLabel: "Components & Parts" },
    { key: "resources", shortLabel: "Resources", fullLabel: "Resources & Fish" },
    { key: "gear", shortLabel: "Gear", fullLabel: "Gear & Keys" },
    { key: "railjack", shortLabel: "Railjack", fullLabel: "Railjack" },
    { key: "skins", shortLabel: "Skins", fullLabel: "Skins & Cosmetics" },
    { key: "glyphs_sigils", shortLabel: "Glyphs", fullLabel: "Glyphs & Sigils" },
    { key: "decorations", shortLabel: "Decorations", fullLabel: "Decorations & Scenes" },
    { key: "honoria", shortLabel: "Honoria", fullLabel: "Honoria & Titles" },
];

const PRIME_OPTIONS = [
    { key: "prime_available", label: "Available Primes" },
    { key: "prime_vaulted", label: "Vaulted Primes" },
    { key: "non_prime", label: "Non-Prime" },
];

function assert(cond, msg) {
    if (!cond) {
        throw new Error(`Codex Filters E2E assertion failed: ${msg}`);
    }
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
        port,
        origin: `http://127.0.0.1:${port}`,
        base: `http://127.0.0.1:${port}/Tenno-Hub/`,
    };
}

function buildWorldStateWithResurgence() {
    const now = Date.now();
    return {
        timestamp: new Date(now).toISOString(),
        voidTrader: {
            id: "baro-e2e",
            character: "Baro Ki'Teer",
            location: "Kronia Relay (Saturn)",
            active: true,
            activation: new Date(now - 3600_000).toISOString(),
            expiry: new Date(now + 86400_000).toISOString(),
            inventory: [],
        },
        vaultTrader: {
            id: "varzia-e2e",
            character: "Varzia",
            location: "Maroo's Bazaar (Mars)",
            active: true,
            activation: new Date(now - 3600_000).toISOString(),
            expiry: new Date(now + 86400_000 * 14).toISOString(),
            inventory: [
                {
                    uniqueName: "/Lotus/StoreItems/Types/Items/Projections/T3VoidProjectionOdaliskPrimeABronze",
                    item: "Meso P15 Relic",
                    ducats: 0,
                    credits: 1,
                },
                {
                    uniqueName: "/Lotus/Powersuits/Odalisk/ProteaPrime",
                    item: "Protea Prime",
                    ducats: 0,
                    credits: 3,
                },
            ],
        },
        dailyDeals: [],
        steelPath: {
            currentReward: { name: "Umbra Forma Blueprint", cost: 150 },
            activation: new Date(now - 86400_000).toISOString(),
            expiry: new Date(now + 86400_000 * 5).toISOString(),
            remaining: "5d",
            rotation: [],
            evergreens: [],
        },
        duviriCycle: {
            id: "duviri-e2e",
            state: "sorrow",
            expiry: new Date(now + 3600_000).toISOString(),
            choices: [],
        },
        archonHunt: {
            id: "archon-e2e",
            boss: "Archon Amar",
            faction: "Narmer",
            expiry: new Date(now + 86400_000).toISOString(),
            missions: [],
        },
        alerts: [],
        invasions: [],
        fissures: [],
        events: [],
        syndicateMissions: [],
        nightwave: { active: true, season: 16, activeChallenges: [] },
    };
}

function buildSeededProfileState(theme = "dark") {
    return {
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
                inventory: {
                    counts: {
                        "items:/Lotus/Powersuits/Werewolf/VorunaPrime": 0,
                        "items:/Lotus/Powersuits/Inkblot/Inkblot": 0,
                        "items:/Lotus/Powersuits/Runner/GaussPrime": 1,
                    },
                },
                mastery: {
                    xpByItem: {
                        "/Lotus/Powersuits/Werewolf/VorunaPrime": 900_000,
                        "/Lotus/Powersuits/Excalibur/Excalibur": 900_000,
                    },
                    mastered: {
                        "/Lotus/Powersuits/Werewolf/VorunaPrime": true,
                        "/Lotus/Powersuits/Excalibur/Excalibur": true,
                    },
                    overLevelMastered: {},
                },
                prereqs: {
                    completed: {
                        the_second_dream: true,
                        the_war_within: true,
                        the_sacrifice: true,
                        the_new_war: true,
                        whispers_in_the_walls: true,
                        the_hex: true,
                    },
                },
                goals: [],
                ui: {
                    activePage: "codex",
                    theme,
                    spoilerProtection: true,
                },
            },
        },
        version: 0,
    };
}

async function attachDeterministicRoutes(context, localOrigin, worldStatePayload) {
    await context.route("**/*", async (route) => {
        const reqUrl = route.request().url();
        if (reqUrl.startsWith(localOrigin) || reqUrl.startsWith("data:") || reqUrl.startsWith("blob:")) {
            await route.continue();
            return;
        }
        if (reqUrl.includes("warframestat.us") || reqUrl.includes("worldState")) {
            await route.fulfill({
                status: 200,
                contentType: "application/json; charset=utf-8",
                body: JSON.stringify(worldStatePayload),
            });
            return;
        }
        if (/\.(png|jpg|jpeg|webp|gif|svg)(\?|$)/i.test(reqUrl)) {
            await route.fulfill({
                status: 200,
                contentType: "image/png",
                body: TINY_PNG,
            });
            return;
        }
        await route.fulfill({
            status: 200,
            contentType: "application/json; charset=utf-8",
            body: "{}",
        });
    });
}

function attachHygieneTrackers(page, localOrigin) {
    const bucket = {
        consoleErrors: [],
        pageErrors: [],
        localHttpErrors: [],
    };
    page.on("console", (msg) => {
        if (msg.type() === "error") {
            const text = msg.text();
            if (!/Failed to load resource.*500/i.test(text)) {
                bucket.consoleErrors.push(text);
            }
        }
    });
    page.on("pageerror", (err) => {
        bucket.pageErrors.push(String(err));
    });
    page.on("response", (res) => {
        if (res.url().startsWith(localOrigin) && res.status() >= 400 && res.status() !== 500) {
            bucket.localHttpErrors.push(`${res.status()} ${res.url()}`);
        }
    });
    return bucket;
}

async function waitForSettledCodexCount(page) {
    await page.waitForFunction(
        () => {
            const status = document.querySelector('h1#codex-page-title + span[role="status"]');
            if (!status) return false;
            const txt = status.textContent || "";
            return /collectible/i.test(txt) && !/updating|Loading/i.test(txt);
        },
        undefined,
        { timeout: 20_000 },
    );
    return page.evaluate(() => {
        const status = document.querySelector('h1#codex-page-title + span[role="status"]');
        const txt = (status?.textContent || "").trim();
        const m = txt.match(/([\d,]+)\s+collectibles?/i);
        return {
            rawText: txt,
            count: m ? Number.parseInt(m[1].replace(/,/g, ""), 10) : -1,
        };
    });
}

async function collectAllVirtualizedCids(page) {
    return page.evaluate(async () => {
        const seen = new Set();
        const sp = document.querySelector("[data-collection-scrollport]");
        const scroller =
            sp && sp.scrollHeight > sp.clientHeight + 2
                ? sp
                : document.scrollingElement || document.documentElement;
        scroller.scrollTo({ top: 0, behavior: "auto" });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        const step = Math.max(240, Math.floor((scroller.clientHeight || 600) * 0.75));

        for (let pos = 0; pos <= maxScroll + step; pos += step) {
            scroller.scrollTo({ top: Math.min(pos, maxScroll), behavior: "auto" });
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            for (const el of document.querySelectorAll("[data-codex-cid]")) {
                const cid = el.getAttribute("data-codex-cid");
                if (cid) seen.add(cid);
            }
            if (pos >= maxScroll) break;
        }

        scroller.scrollTo({ top: 0, behavior: "auto" });
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return [...seen];
    });
}

async function assertZeroHorizontalOverflow(page, label) {
    const metrics = await page.evaluate(() => ({
        docScrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
    }));
    assert(
        metrics.docScrollWidth <= metrics.innerWidth + 1,
        `Horizontal page overflow (${metrics.docScrollWidth}px > ${metrics.innerWidth}px) at ${label}`,
    );
}

async function captureBaseBeforeScreenshots(screenshotsRecorded) {
    if (!BASE_DIST || !fs.existsSync(path.join(BASE_DIST, "index.html"))) {
        return { captured: false, reason: "BASE_DIST not present" };
    }
    const baseSrv = await startStaticDistServer(BASE_DIST);
    const browser = await chromium.launch(chromiumLaunchOptions());
    try {
        const ws = buildWorldStateWithResurgence();
        for (const vp of [
            { name: "desktop", width: 1440, height: 900, mobile: false },
            { name: "mobile-390x844", width: 390, height: 844, mobile: true },
        ]) {
            const ctx = await browser.newContext({
                viewport: { width: vp.width, height: vp.height },
                ...(vp.mobile ? { hasTouch: true, isMobile: true } : {}),
            });
            await attachDeterministicRoutes(ctx, baseSrv.origin, ws);
            const page = await ctx.newPage();
            await page.goto(`${baseSrv.base}#/codex`, { waitUntil: "domcontentloaded" });
            await page.waitForFunction(
                () => /collectibles/i.test(document.querySelector("main")?.innerText || ""),
                undefined,
                { timeout: 20_000 },
            );
            const shotNeutral = path.join(SHOTS_DIR, `before-neutral-${vp.name}-dark.png`);
            await page.screenshot({ path: shotNeutral });
            screenshotsRecorded.push(shotNeutral);

            if (!vp.mobile) {
                const bpBtn = page
                    .locator('[role="group"][aria-label="Filter current Codex results by collectible category"] button', {
                        hasText: /Blueprints/i,
                    })
                    .first();
                await bpBtn.click();
                await page.waitForTimeout(120);
                const shotBp = path.join(SHOTS_DIR, "before-blueprints-single-click-only-1918-desktop-dark.png");
                await page.screenshot({ path: shotBp });
                screenshotsRecorded.push(shotBp);
                await bpBtn.click();
                await page.waitForTimeout(120);

                const filtersBtn = page.getByRole("button", { name: /^Filters/i }).first();
                await filtersBtn.click();
                const unmasteredBtn = page.getByRole("button", { name: /^Not mastered$/i }).first();
                await unmasteredBtn.click();
                await page.waitForTimeout(150);
                const shotNotMastered = path.join(
                    SHOTS_DIR,
                    "before-not-mastered-wipes-mods-arcanes-desktop-dark.png",
                );
                await page.screenshot({ path: shotNotMastered });
                screenshotsRecorded.push(shotNotMastered);
            }
            await ctx.close();
        }
        return { captured: true };
    } finally {
        await browser.close();
        baseSrv.server.close();
    }
}

async function runBrowserJourney(browserName, browserType, srv, screenshotsRecorded) {
    const browser = await browserType.launch(
        browserName === "chromium" ? chromiumLaunchOptions() : { headless: true },
    );
    const summary = {
        browser: browserName,
        version: browser.version(),
        desktopDarkVerified: false,
        desktopLightVerified: false,
        mobileTouchFixedCoordsVerified: false,
        all16CategoriesAnd3PrimeControlsActivated: false,
        responsiveViewportsVerified: [],
        zoom200AndReducedMotionVerified: false,
        errorAndDebounceRecoveryVerified: false,
    };

    try {
        const ws = buildWorldStateWithResurgence();

        // 1. Desktop (1440x900) Dark & Light: Full 4-Action Combined Journey + All 16 Categories + 3 Prime + Grouping + Keyboard + Specialist Handoffs
        for (const theme of ["dark", "light"]) {
            const ctx = await browser.newContext({
                viewport: { width: 1440, height: 900 },
            });
            await attachDeterministicRoutes(ctx, srv.origin, ws);
            const seeded = buildSeededProfileState(theme);
            await ctx.addInitScript((payload) => {
                if (!window.sessionStorage.getItem("__codex_e2e_seeded__")) {
                    window.localStorage.setItem("wf_tracker_state_v3", JSON.stringify(payload));
                    window.sessionStorage.setItem("__codex_e2e_seeded__", "1");
                }
            }, seeded);

            const page = await ctx.newPage();
            const hygiene = attachHygieneTrackers(page, srv.origin);
            await page.goto(`${srv.base}#/codex`, { waitUntil: "domcontentloaded" });
            await page.evaluate(
                (t) => document.documentElement.classList.toggle("theme-light", t === "light"),
                theme,
            );

            const neutralSettled = await waitForSettledCodexCount(page);
            assert(neutralSettled.count > 18_000, `Unexpected neutral count: ${neutralSettled.count}`);
            await assertZeroHorizontalOverflow(page, `${browserName}:desktop:${theme}:neutral`);

            if (browserName === "chromium") {
                const p = path.join(SHOTS_DIR, `after-neutral-desktop-${theme}.png`);
                await page.screenshot({ path: p });
                screenshotsRecorded.push(p);
            }

            // Verify ordinary 3-step cycle on Blueprints bubble + accessible name transitions
            const catBar = page.locator('[role="group"][aria-label="Filter current Codex results by collectible category"]');
            const bpBubble = catBar.locator("button", { hasText: "Blueprints" }).first();
            const neutralAria = await bpBubble.getAttribute("aria-label");
            assert(
                /Blueprints, category filter, neutral, [\d,]+ matches\. Activate to include\./.test(neutralAria || ""),
                `Bad neutral aria-label: ${neutralAria}`,
            );

            await bpBubble.click();
            const incSettled = await waitForSettledCodexCount(page);
            assert(incSettled.count > 1_000 && incSettled.count < 3_000, `Unexpected Blueprints include count: ${incSettled.count}`);
            const incAria = await bpBubble.getAttribute("aria-label");
            assert(
                /\+ Blueprints, category filter, included, [\d,]+ matches\. Activate to exclude\./.test(incAria || ""),
                `Bad include aria-label: ${incAria}`,
            );
            if (browserName === "chromium" && theme === "dark") {
                const p = path.join(SHOTS_DIR, "after-include-blueprints-desktop-dark.png");
                await page.screenshot({ path: p });
                screenshotsRecorded.push(p);
            }

            await bpBubble.click();
            const excSettled = await waitForSettledCodexCount(page);
            assert(
                excSettled.count + incSettled.count === neutralSettled.count,
                `Disjoint/covering sum failed in UI: ${incSettled.count} + ${excSettled.count} !== ${neutralSettled.count}`,
            );
            const excAria = await bpBubble.getAttribute("aria-label");
            assert(
                /− Blueprints, category filter, excluded, [\d,]+ matches\. Activate to clear\./.test(excAria || ""),
                `Bad exclude aria-label: ${excAria}`,
            );
            if (browserName === "chromium" && theme === "dark") {
                const p = path.join(SHOTS_DIR, "after-exclude-blueprints-desktop-dark.png");
                await page.screenshot({ path: p });
                screenshotsRecorded.push(p);
            }

            await bpBubble.click();
            const restoredNeutral = await waitForSettledCodexCount(page);
            assert(restoredNeutral.count === neutralSettled.count, "3rd click did not restore exact neutral count");
            assert(!page.url().includes("cat=") && !page.url().includes("xcat="), `URL not neutral: ${page.url()}`);

            if (theme === "dark") {
                // Exercise ALL 16 registered categories (cycle + Shift+Click + right-click + explicit +/- in Filters) and ALL 3 Prime options!
                for (const cat of ALL_CATEGORIES) {
                    const btn = catBar.getByRole("button", {
                        name: new RegExp(`^(?:\\+ |− )?${cat.fullLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},`, "i"),
                    });
                    await btn.scrollIntoViewIfNeeded();
                    await btn.click(); // Neutral -> Include
                    await waitForSettledCodexCount(page);
                    assert(page.url().includes(`cat=${cat.key}`), `Include failed for ${cat.key}: ${page.url()}`);
                    await btn.click(); // Include -> Exclude
                    await waitForSettledCodexCount(page);
                    assert(page.url().includes(`xcat=${cat.key}`), `Exclude failed for ${cat.key}: ${page.url()}`);
                    await btn.click(); // Exclude -> Neutral
                    await waitForSettledCodexCount(page);
                }

                // Shift+Click and right-click shortcuts on Warframes bubble
                const wfBtn = catBar.getByRole("button", { name: /^(?:\+ |− )?Warframes,/i });
                await wfBtn.click({ modifiers: ["Shift"] });
                await waitForSettledCodexCount(page);
                assert(page.url().includes("xcat=warframes"), "Shift+Click did not jump directly to exclude");
                await wfBtn.click({ button: "right" });
                await waitForSettledCodexCount(page);
                assert(!page.url().includes("xcat=warframes"), "Right-click from excluded did not clear to neutral");

                // Open Filters and exercise explicit + and - buttons for all 3 Prime options + sample categories + group resets
                const filtersToggle = page.getByRole("button", { name: /^Filters/i }).first();
                await filtersToggle.click();
                const filtersSection = page.locator('section[aria-label="Advanced Codex filters"]');
                await filtersSection.waitFor({ state: "visible" });

                for (const pOpt of PRIME_OPTIONS) {
                    const incExplicit = filtersSection.getByRole("button", { name: new RegExp(`^Include ${pOpt.label}`, "i") });
                    const excExplicit = filtersSection.getByRole("button", { name: new RegExp(`^Exclude ${pOpt.label}`, "i") });
                    await incExplicit.click();
                    await waitForSettledCodexCount(page);
                    assert(page.url().includes(`avail=${pOpt.key}`), `Explicit Include failed for ${pOpt.key}`);
                    await excExplicit.click();
                    await waitForSettledCodexCount(page);
                    assert(page.url().includes(`xavail=${pOpt.key}`), `Explicit Exclude switch failed for ${pOpt.key}`);
                    await excExplicit.click();
                    await waitForSettledCodexCount(page);
                    assert(!page.url().includes("xavail="), `Explicit Exclude clear failed for ${pOpt.key}`);
                }

                // Verify Resurgence Prime (Protea Prime) + Perita-unvaulted Prime (Frost Prime) + Baro Mod (Primed Continuity) stay visible under Exclude Vaulted Primes, while confirmed Vaulted Prime (Gauss Prime) is excluded!
                await filtersSection.getByRole("button", { name: /^Exclude Vaulted Primes/i }).click();
                await waitForSettledCodexCount(page);
                const searchInput = page.locator('input[aria-label="Search all Codex collectibles"]');
                await searchInput.fill("Protea Prime");
                await page.waitForFunction(
                    () =>
                        new URLSearchParams(window.location.hash.split("?")[1] || "").get("q") === "Protea Prime" &&
                        Boolean(document.querySelector('[data-codex-cid="items:/Lotus/Powersuits/Odalisk/ProteaPrime"]')),
                    undefined,
                    { timeout: 10_000 },
                );
                const proteaText = await page.locator("main").innerText();
                assert(/Resurgence/i.test(proteaText), "Protea Prime missing Resurgence badge in UI");

                await searchInput.fill("Frost Prime");
                await page.waitForFunction(
                    () => new URLSearchParams(window.location.hash.split("?")[1] || "").get("q") === "Frost Prime",
                    undefined,
                    { timeout: 10_000 },
                );
                await waitForSettledCodexCount(page);
                const frostCids = await collectAllVirtualizedCids(page);
                assert(
                    frostCids.includes("items:/Lotus/Powersuits/Frost/FrostPrime"),
                    "Perita-unvaulted Frost Prime was falsely excluded by Exclude Vaulted Primes",
                );

                await searchInput.fill("Gauss Prime");
                await page.waitForFunction(
                    () => new URLSearchParams(window.location.hash.split("?")[1] || "").get("q") === "Gauss Prime",
                    undefined,
                    { timeout: 10_000 },
                );
                await waitForSettledCodexCount(page);
                const gaussCids = await collectAllVirtualizedCids(page);
                assert(
                    !gaussCids.includes("items:/Lotus/Powersuits/Runner/GaussPrime"),
                    "Confirmed Vaulted Gauss Prime leaked through Exclude Vaulted Primes",
                );

                await searchInput.fill("Primed Continuity");
                await page.waitForFunction(
                    () => new URLSearchParams(window.location.hash.split("?")[1] || "").get("q") === "Primed Continuity",
                    undefined,
                    { timeout: 10_000 },
                );
                await waitForSettledCodexCount(page);
                const primedModCids = await collectAllVirtualizedCids(page);
                assert(primedModCids.length >= 1, "Primed Continuity Mod was falsely excluded by Exclude Vaulted Primes");

                await page.getByRole("button", { name: /^Clear all filters$/i }).click();
                await waitForSettledCodexCount(page);
                summary.all16CategoriesAnd3PrimeControlsActivated = true;
            }

            // Primary 4-Action Combined Update 42 Catch-Up Journey
            const pickerBtn = page.locator("button", { hasText: /Added in:/i }).first();
            await pickerBtn.click();
            const relDialog = page.locator('[role="dialog"][aria-label="Filter by Warframe update or patch"]');
            await relDialog.waitFor({ state: "visible" });
            await relDialog.locator('input[aria-label="Search Warframe updates and patches"]').fill("42");
            await relDialog.getByRole("option", { name: /Update 42/i }).first().click();
            await waitForSettledCodexCount(page);

            // 1) Exclude Blueprints via two ordinary clicks on Blueprints bubble
            await bpBubble.click();
            await bpBubble.click();
            await waitForSettledCodexCount(page);

            // 2) Open Filters -> Exclude Vaulted Primes + 3) Select Not mastered
            const filtersToggle = page.getByRole("button", { name: /^Filters/i }).first();
            if ((await filtersToggle.getAttribute("aria-expanded")) !== "true") {
                await filtersToggle.click();
            }
            const filtersSection = page.locator('section[aria-label="Advanced Codex filters"]');
            await filtersSection.getByRole("button", { name: /^Exclude Vaulted Primes/i }).click();
            await filtersSection.getByRole("button", { name: /^Not mastered$/i }).click();
            const combinedSettled = await waitForSettledCodexCount(page);

            const decodedHash = decodeURIComponent(new URL(page.url()).hash);
            assert(
                decodedHash === "#/codex?update=42&xcat=blueprints&xavail=prime_vaulted&mr_state=hide_mastered",
                `Unexpected combined URL hash: ${decodedHash}`,
            );

            // Verify Filters badge count === 3 (xcat=blueprints, xavail=prime_vaulted, mr_state=hide_mastered; update=42 is separate!)
            const filtersBtnText = (await filtersToggle.innerText()).replace(/\s+/g, " ").trim();
            assert(/^Filters 3$/.test(filtersBtnText), `Expected 'Filters 3', got '${filtersBtnText}'`);

            if (browserName === "chromium") {
                await page.waitForTimeout(170);
                const pOpen = path.join(SHOTS_DIR, `after-combined-u42-filters-open-desktop-${theme}.png`);
                await page.screenshot({ path: pOpen });
                screenshotsRecorded.push(pOpen);
            }

            // Collapse Filters and verify active exclusions remain clearly visible
            await filtersToggle.click();
            await assertZeroHorizontalOverflow(page, `${browserName}:desktop:${theme}:combined-collapsed`);
            if (browserName === "chromium") {
                const pClosed = path.join(SHOTS_DIR, `after-combined-u42-filters-closed-desktop-${theme}.png`);
                await page.screenshot({ path: pClosed });
                screenshotsRecorded.push(pClosed);
            }

            // Scroll entire virtualized result set and verify exact membership & exclusions!
            const combinedCids = await collectAllVirtualizedCids(page);
            assert(
                combinedCids.length === combinedSettled.count,
                `Virtualized scroll collected ${combinedCids.length} CIDs vs settled count ${combinedSettled.count}`,
            );
            assert(
                !combinedCids.includes("items:/Lotus/Powersuits/Werewolf/VorunaPrime"),
                "Mastered Voruna Prime was NOT hidden by Not mastered",
            );
            assert(
                combinedCids.includes("items:/Lotus/Powersuits/Inkblot/Inkblot"),
                "Unmastered Follie Warframe missing from combined Update 42 results",
            );
            assert(
                combinedCids.filter((id) => id.startsWith("mods:")).length === 4,
                `Expected all 4 Update 42 Mods under Not mastered, got ${combinedCids.filter((id) => id.startsWith("mods:")).length}`,
            );
            assert(
                combinedCids.some((id) => id.includes("VorunaPrimeChassis") || id.includes("Component") || id.includes("Barrel") || id.includes("Receiver")),
                "Update 42 Components missing under combined filters!",
            );
            assert(
                combinedCids.includes("items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource"),
                "Update 42 Atramentum Resource missing under combined filters",
            );

            // 4) Exclude Mods too without rebuilding search, then undo ONLY Exclude Mods in one action!
            const modsBubble = catBar.getByRole("button", { name: /^(?:\+ |− )?Mods,/i });
            await modsBubble.click({ modifiers: ["Shift"] }); // Direct exclude Mods
            const withoutModsSettled = await waitForSettledCodexCount(page);
            assert(withoutModsSettled.count === combinedSettled.count - 4, "Excluding Mods did not subtract exact 4 Update 42 Mods");
            const withoutModsCids = await collectAllVirtualizedCids(page);
            assert(!withoutModsCids.some((id) => id.startsWith("mods:")), "Mods remained after Exclude Mods");
            assert(withoutModsCids.includes("items:/Lotus/Powersuits/Inkblot/Inkblot"), "Follie vanished when excluding Mods");

            // Also verify Update 43 combined search retains all 4 Update 43 Arcanes + 7 Mods in rendered DOM!
            if (theme === "dark") {
                await page.evaluate(() => {
                    window.location.hash = "#/codex?update=43&xcat=blueprints&xavail=prime_vaulted&mr_state=hide_mastered";
                });
                await waitForSettledCodexCount(page);
                const u43Cids = await collectAllVirtualizedCids(page);
                const u43ArcaneCount = u43Cids.filter((id) => id.includes("/CosmeticEnhancers/")).length;
                assert(
                    u43ArcaneCount === 4,
                    `Expected all 4 Update 43 Arcanes retained under Not mastered, got ${u43ArcaneCount}`,
                );
                assert(
                    u43Cids.filter((id) => id.startsWith("mods:")).length === 7,
                    `Expected all 7 Update 43 Mods retained under Not mastered, got ${u43Cids.filter((id) => id.startsWith("mods:")).length}`,
                );
                await page.evaluate(() => {
                    window.location.hash = "#/codex?update=42&xcat=mods,blueprints&xavail=prime_vaulted&mr_state=hide_mastered";
                });
                await waitForSettledCodexCount(page);
            }

            // Take back Exclude Mods via one-click chip removal
            await page.getByRole("button", { name: /Remove Exclude Mods filter/i }).click();
            const restoredCombined = await waitForSettledCodexCount(page);
            assert(
                restoredCombined.count === combinedSettled.count,
                "Removing Exclude Mods chip did not restore exact combined count",
            );

            // Toggle Mastery-eligible equipment only refinement ON and OFF
            await filtersToggle.click();
            const equipOnlyCheckbox = filtersSection.getByRole("checkbox", { name: /Mastery-eligible equipment only/i });
            await equipOnlyCheckbox.check();
            const equipOnlySettled = await waitForSettledCodexCount(page);
            assert(page.url().includes("mr_state=unmastered"), "Equipment-only checkbox did not set mr_state=unmastered");
            assert(equipOnlySettled.count > 0 && equipOnlySettled.count < combinedSettled.count, "Equipment-only did not narrow results");
            const equipOnlyCids = await collectAllVirtualizedCids(page);
            assert(!equipOnlyCids.some((id) => id.startsWith("mods:")), "Mods leaked into equipment-only mode");
            assert(equipOnlyCids.includes("items:/Lotus/Powersuits/Inkblot/Inkblot"), "Unmastered Follie missing in equipment-only mode");

            if (browserName === "chromium" && theme === "dark") {
                await page.waitForTimeout(170);
                const pEquip = path.join(SHOTS_DIR, "after-equipment-only-refinement-desktop-dark.png");
                await page.screenshot({ path: pEquip });
                screenshotsRecorded.push(pEquip);
            }

            // Clear equipment-only refinement via chip -> returns to broad mr_state=hide_mastered!
            await page.getByRole("button", { name: /Remove Mastery-eligible equipment only filter/i }).click();
            const backToBroad = await waitForSettledCodexCount(page);
            assert(page.url().includes("mr_state=hide_mastered"), "Removing equipment-only chip did not return to hide_mastered");
            assert(backToBroad.count === combinedSettled.count, "Broad hide_mastered count mismatch");

            if (theme === "dark") {
                // Test Group related items: Voruna Prime is mastered (hidden), Voruna Prime Chassis is unmastered component (visible) -> Voruna Prime appears ONLY as Group context with zero actions!
                await filtersSection.getByRole("button", { name: /Group related items/i }).click();
                const groupedSettled = await waitForSettledCodexCount(page);
                assert(groupedSettled.count === combinedSettled.count, "Grouping altered underlying totalMatchingCount!");
                await page.locator('input[aria-label="Search all Codex collectibles"]').fill("Voruna Prime");
                await page.waitForFunction(
                    () => new URLSearchParams(window.location.hash.split("?")[1] || "").get("q") === "Voruna Prime",
                    undefined,
                    { timeout: 10_000 },
                );
                await waitForSettledCodexCount(page);
                const contextParentExists = await page.evaluate(() => {
                    const bodyText = document.querySelector("main")?.innerText || "";
                    const hasParentFilteredOutPill = /Parent filtered out/i.test(bodyText);
                    const hasVorunaInspect = Boolean(
                        document.querySelector('[data-codex-cid="items:/Lotus/Powersuits/Werewolf/VorunaPrime"]'),
                    );
                    return { hasParentFilteredOutPill, hasVorunaInspect };
                });
                assert(contextParentExists.hasParentFilteredOutPill, "Missing 'Parent filtered out' pill on hidden mastered parent");
                assert(!contextParentExists.hasVorunaInspect, "Hidden mastered parent exposed interactive data-codex-cid button!");
                await page.locator('button[aria-label="Clear search query"]').click();
                await filtersSection.getByRole("button", { name: /Group related items/i }).click();
                await waitForSettledCodexCount(page);

                // Test List view + Reload persistence + History Back/Forward + Dossier round-trip + Specialist Workspace return!
                await page.getByRole("button", { name: /^List$/i }).click();
                await page.waitForFunction(() => window.location.hash.includes("view=list"));
                await page.reload({ waitUntil: "domcontentloaded" });
                const afterReload = await waitForSettledCodexCount(page);
                assert(afterReload.count === combinedSettled.count, "Reload lost combined filter count");
                assert(page.url().includes("view=list"), "Reload lost explicit List view");

                // Scroll virtualized List view until Follie mounts, then inspect Follie -> Escape closes Dossier and restores scroll + focus!
                const foundFollie = await page.evaluate(async () => {
                    const sel = '[data-codex-cid="items:/Lotus/Powersuits/Inkblot/Inkblot"]';
                    const sp = document.querySelector("[data-collection-scrollport]");
                    const scroller =
                        sp && sp.scrollHeight > sp.clientHeight + 2
                            ? sp
                            : document.scrollingElement || document.documentElement;
                    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
                    const step = Math.max(240, Math.floor((scroller.clientHeight || 600) * 0.7));
                    for (let pos = 0; pos <= maxScroll + step; pos += step) {
                        scroller.scrollTo({ top: Math.min(pos, maxScroll), behavior: "auto" });
                        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                        if (document.querySelector(sel)) return true;
                        if (pos >= maxScroll) break;
                    }
                    return Boolean(document.querySelector(sel));
                });
                assert(foundFollie, "Follie did not mount during virtualized List scroll");
                const follieBtn = page.locator('[data-codex-cid="items:/Lotus/Powersuits/Inkblot/Inkblot"]').first();
                await follieBtn.scrollIntoViewIfNeeded();
                await follieBtn.click();
                const dossier = page.locator('[role="dialog"][aria-labelledby="search-detail-title"]');
                await dossier.waitFor({ state: "visible" });
                await page.keyboard.press("Escape");
                await dossier.waitFor({ state: "detached" });
                await page.waitForFunction(
                    () => document.activeElement?.getAttribute("data-codex-cid") === "items:/Lotus/Powersuits/Inkblot/Inkblot",
                    undefined,
                    { timeout: 5_000 },
                );

                // Navigate to Specialist Workspace (Mods) and return via browser Back -> exact Codex state restored!
                await page.locator('nav[aria-label="Specialist catalog workspaces"]').getByRole("button", { name: /^Mods/i }).click();
                await page.waitForFunction(() => window.location.hash.startsWith("#/mods"));
                await page.goBack();
                const afterBackFromMods = await waitForSettledCodexCount(page);
                assert(afterBackFromMods.count === combinedSettled.count, "Returning from Mods workspace lost Codex filters");

                // Test Zero-result state (Include Mods + Mastery-eligible equipment only -> 0 collectibles, zero false account import prompt, 1-click recovery)
                await page.evaluate(() => {
                    window.location.hash = "#/codex?cat=mods&mr_state=unmastered";
                });
                const zeroSettled = await waitForSettledCodexCount(page);
                assert(zeroSettled.count === 0, `Expected 0 collectibles for Mods + unmastered gear, got ${zeroSettled.count}`);
                const emptyText = await page.locator("main").innerText();
                assert(/No collectibles match your current Codex filters/i.test(emptyText), "Missing empty-state heading");
                assert(!/Open Imports/i.test(emptyText), "Impossible filter combo falsely suggested account import!");
                if (browserName === "chromium") {
                    const pEmpty = path.join(SHOTS_DIR, "after-empty-state-recovery-desktop-dark.png");
                    await page.screenshot({ path: pEmpty });
                    screenshotsRecorded.push(pEmpty);
                }
                await page.getByRole("button", { name: /Remove Mastery-eligible equipment only/i }).first().click();
                const recoveredMods = await waitForSettledCodexCount(page);
                assert(recoveredMods.count > 1_500, "Removing conflicting rule did not immediately restore Mods");

                // Keyboard-only activation check (Focus Blueprints bubble -> Enter -> Space -> Enter returns to neutral)
                await page.getByRole("button", { name: /^Clear all filters$/i }).click();
                await waitForSettledCodexCount(page);
                await bpBubble.focus();
                await page.keyboard.press("Enter");
                await waitForSettledCodexCount(page);
                assert(page.url().includes("cat=blueprints"), "Keyboard Enter did not include Blueprints");
                await page.keyboard.press("Space");
                await waitForSettledCodexCount(page);
                assert(page.url().includes("xcat=blueprints"), "Keyboard Space did not exclude Blueprints");
                await page.keyboard.press("Enter");
                await waitForSettledCodexCount(page);
                assert(!page.url().includes("cat=") && !page.url().includes("xcat="), "3rd keyboard activation did not clear");
            }

            assert(hygiene.consoleErrors.length === 0, `Console errors: ${hygiene.consoleErrors.join("; ")}`);
            assert(hygiene.pageErrors.length === 0, `Page errors: ${hygiene.pageErrors.join("; ")}`);
            assert(hygiene.localHttpErrors.length === 0, `HTTP errors: ${hygiene.localHttpErrors.join("; ")}`);

            if (theme === "dark") summary.desktopDarkVerified = true;
            else summary.desktopLightVerified = true;
            await ctx.close();
        }

        // 2. Touch Mobile Emulation (390x844 Dark & Light + 320x667 Compact Phone): Fixed-Coordinate Multi-Tap, 44x44 Hit Targets, Overflow Disclosure, Progress Shortcut Stability
        for (const theme of ["dark", "light"]) {
            const ctx = await browser.newContext({
                viewport: { width: 390, height: 844 },
                hasTouch: true,
                isMobile: true,
            });
            await attachDeterministicRoutes(ctx, srv.origin, ws);
            const seeded = buildSeededProfileState(theme);
            await ctx.addInitScript((payload) => {
                if (!window.sessionStorage.getItem("__codex_e2e_mob__")) {
                    window.localStorage.setItem("wf_tracker_state_v3", JSON.stringify(payload));
                    window.sessionStorage.setItem("__codex_e2e_mob__", "1");
                }
            }, seeded);

            const page = await ctx.newPage();
            const hygiene = attachHygieneTrackers(page, srv.origin);
            await page.goto(`${srv.base}#/codex`, { waitUntil: "domcontentloaded" });
            await page.evaluate(
                (t) => document.documentElement.classList.toggle("theme-light", t === "light"),
                theme,
            );
            await waitForSettledCodexCount(page);
            await assertZeroHorizontalOverflow(page, `${browserName}:mobile-390x844:${theme}:neutral`);

            const catBar = page.locator('[role="group"][aria-label="Filter current Codex results by collectible category"]');
            const wfBubble = catBar.getByRole("button", { name: /^(?:\+ |− )?Warframes,/i });
            await wfBubble.scrollIntoViewIfNeeded();

            // Measure exact fixed screen coordinates BEFORE tapping!
            const boxBefore = await wfBubble.boundingBox();
            assert(boxBefore && boxBefore.height >= 43.5, `Mobile category bubble height < 44px: ${boxBefore?.height}`);
            const cx = Math.round(boxBefore.x + boxBefore.width / 2);
            const cy = Math.round(boxBefore.y + boxBefore.height / 2);
            const scrollLeftBefore = await catBar.evaluate((el) => el.scrollLeft);

            // Two quick ordinary taps at the EXACT SAME pixel coordinates (cx, cy)!
            await page.touchscreen.tap(cx, cy);
            await page.touchscreen.tap(cx, cy);
            await waitForSettledCodexCount(page);
            assert(
                page.url().includes("xcat=warframes"),
                `Two quick fixed-coordinate taps at (${cx},${cy}) failed to land on xcat=warframes: ${page.url()}`,
            );

            const boxMid = await wfBubble.boundingBox();
            const scrollLeftMid = await catBar.evaluate((el) => el.scrollLeft);
            assert(
                Math.abs(scrollLeftMid - scrollLeftBefore) <= 2,
                `Category bar horizontal scroll jumped (${scrollLeftBefore} -> ${scrollLeftMid})`,
            );
            assert(
                boxMid && cx >= boxMid.x && cx <= boxMid.x + boxMid.width && cy >= boxMid.y && cy <= boxMid.y + boxMid.height,
                `Button shifted out from under fixed tap point (${cx},${cy}) -> ${JSON.stringify(boxMid)}`,
            );

            // Separated 3rd tap (>350ms later) at the EXACT SAME (cx, cy) clears back to Neutral!
            await page.waitForTimeout(380);
            await page.touchscreen.tap(cx, cy);
            await waitForSettledCodexCount(page);
            assert(
                !page.url().includes("cat=") && !page.url().includes("xcat="),
                `3rd separated tap at (${cx},${cy}) did not restore neutral: ${page.url()}`,
            );

            // Mobile Combined Update 42 Journey + '+N more' compact overflow disclosure + 44x44px hit-area check
            await page.evaluate(() => {
                window.location.hash = "#/codex?update=42&xcat=blueprints&xavail=prime_vaulted&mr_state=hide_mastered";
            });
            await waitForSettledCodexCount(page);
            await assertZeroHorizontalOverflow(page, `${browserName}:mobile-390x844:${theme}:combined`);

            if (browserName === "chromium") {
                const pMob = path.join(SHOTS_DIR, `after-combined-u42-mobile-390x844-${theme}.png`);
                await page.screenshot({ path: pMob });
                screenshotsRecorded.push(pMob);
            }

            // On 390px compact viewport, 4 active chips (Added in Update 42, Exclude Blueprints, Exclude Vaulted Primes, Hide mastered) show 2 inline + '+2 more' button!
            const moreRulesBtn = page.getByRole("button", { name: /Show 2 more active filter rules/i });
            await moreRulesBtn.waitFor({ state: "visible" });
            const moreBox = await moreRulesBtn.boundingBox();
            assert(moreBox && moreBox.height >= 43.5, `Overflow disclosure button height < 44px: ${moreBox?.height}`);
            await moreRulesBtn.tap();
            const hideMasteredRemove = page.getByRole("button", { name: /Remove Hide mastered filter/i });
            await hideMasteredRemove.waitFor({ state: "visible" });
            const removeBox = await hideMasteredRemove.boundingBox();
            assert(
                removeBox && removeBox.width >= 43.5 && removeBox.height >= 43.5,
                `Chip remove hit target < 44x44px: ${JSON.stringify(removeBox)}`,
            );

            // Open Filters on mobile and verify explicit Prime +/- buttons meet 44x44px touch target!
            const filtersToggle = page.getByRole("button", { name: /^Filters/i }).first();
            await filtersToggle.tap();
            const primeExcBtn = page
                .locator('section[aria-label="Advanced Codex filters"]')
                .getByRole("button", { name: /^Exclude Vaulted Primes/i });
            await primeExcBtn.scrollIntoViewIfNeeded();
            const primeExcBox = await primeExcBtn.boundingBox();
            assert(
                primeExcBox && primeExcBox.width >= 43.5 && primeExcBox.height >= 43.5,
                `Mobile explicit Prime '-' button < 44x44px: ${JSON.stringify(primeExcBox)}`,
            );
            if (browserName === "chromium" && theme === "dark") {
                const pMobOpen = path.join(SHOTS_DIR, "after-combined-u42-filters-open-mobile-390x844-dark.png");
                await page.screenshot({ path: pMobOpen });
                screenshotsRecorded.push(pMobOpen);
            }

            // Progress shortcut 3-step stability even on 0-match category (Vehicles in Update 42 has 0 items)
            await filtersToggle.tap();
            const progressGroup = page.locator('[role="group"][aria-label="Collection progress category shortcuts"]');
            const vehiclesProg = progressGroup.getByRole("button", { name: /^(?:\+ |− )?Vehicles & Archwing,/i });
            await vehiclesProg.scrollIntoViewIfNeeded();
            await vehiclesProg.tap(); // Neutral -> Include (0 matches)
            await waitForSettledCodexCount(page);
            await vehiclesProg.tap(); // Include -> Exclude
            await waitForSettledCodexCount(page);
            await vehiclesProg.tap(); // Exclude -> Neutral (button stays mounted!)
            await waitForSettledCodexCount(page);
            assert(await vehiclesProg.isVisible(), "0-match Progress shortcut unmounted on 3rd activation!");

            assert(hygiene.consoleErrors.length === 0, `Mobile console errors: ${hygiene.consoleErrors.join("; ")}`);
            assert(hygiene.pageErrors.length === 0, `Mobile page errors: ${hygiene.pageErrors.join("; ")}`);
            summary.mobileTouchFixedCoordsVerified = true;
            await ctx.close();
        }

        // 3. Responsive Sweep (320x667 compact phone, 844x390 landscape, 768x1024 tablet, 1920x1080 wide desktop) + 200% Zoom + Reduced Motion
        for (const vp of [
            { id: "320x667", width: 320, height: 667, mobile: true },
            { id: "844x390", width: 844, height: 390, mobile: true },
            { id: "768x1024", width: 768, height: 1024, mobile: true },
            { id: "1920x1080", width: 1920, height: 1080, mobile: false },
        ]) {
            const ctx = await browser.newContext({
                viewport: { width: vp.width, height: vp.height },
                reducedMotion: "reduce",
                ...(vp.mobile ? { hasTouch: true, isMobile: true } : {}),
            });
            await attachDeterministicRoutes(ctx, srv.origin, ws);
            const page = await ctx.newPage();
            await page.goto(
                `${srv.base}#/codex?update=42&xcat=blueprints&xavail=prime_vaulted&mr_state=hide_mastered`,
                { waitUntil: "domcontentloaded" },
            );
            await waitForSettledCodexCount(page);
            await assertZeroHorizontalOverflow(page, `${browserName}:${vp.id}`);

            if (vp.id === "320x667" && browserName === "chromium") {
                const p320 = path.join(SHOTS_DIR, "after-combined-u42-compact-320x667-dark.png");
                await page.screenshot({ path: p320 });
                screenshotsRecorded.push(p320);
            }

            if (vp.id === "844x390") {
                // Verify landscape phone (>= 640px coarse pointer) keeps >= 44px touch targets!
                const landscapeBubbleBox = await page
                    .locator('[role="group"][aria-label="Filter current Codex results by collectible category"] button')
                    .first()
                    .boundingBox();
                assert(
                    landscapeBubbleBox && landscapeBubbleBox.height >= 43.5,
                    `Landscape touch phone category bubble dropped below 44px: ${landscapeBubbleBox?.height}`,
                );
            }

            if (vp.id === "1920x1080") {
                // Verify 200% text enlargement / zoom reflow without horizontal document overflow
                await page.evaluate(() => {
                    document.documentElement.style.fontSize = "200%";
                });
                await page.waitForTimeout(80);
                await assertZeroHorizontalOverflow(page, `${browserName}:1920x1080:200pct-text`);
                summary.zoom200AndReducedMotionVerified = true;
            }

            summary.responsiveViewportsVerified.push(vp.id);
            await ctx.close();
        }

        // 4. Error Recovery & Pending Debounce Cancellation
        {
            const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
            let failOnce = true;
            await ctx.route("**/*", async (route) => {
                const reqUrl = route.request().url();
                if (failOnce && reqUrl.includes("codex-index.v1.auto.json.gz")) {
                    failOnce = false;
                    await route.fulfill({ status: 500, contentType: "text/plain", body: "Simulated 500" });
                    return;
                }
                if (reqUrl.startsWith(srv.origin) || reqUrl.startsWith("data:") || reqUrl.startsWith("blob:")) {
                    await route.continue();
                    return;
                }
                await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
            });
            const page = await ctx.newPage();
            await page.goto(`${srv.base}#/codex`, { waitUntil: "domcontentloaded" });
            const retryBtn = page.getByRole("button", { name: /Retry loading Codex/i });
            await retryBtn.waitFor({ state: "visible", timeout: 15_000 });
            await retryBtn.click();
            const afterRetry = await waitForSettledCodexCount(page);
            assert(afterRetry.count > 18_000, "Retry loading Codex did not recover full catalog");

            // Pending search debounce atomic flush on category click AND cancellation on Clear all filters
            const searchInput = page.locator('input[aria-label="Search all Codex collectibles"]');
            const modsCatBtn = page.locator('[role="group"][aria-label="Filter current Codex results by collectible category"] button', { hasText: "Mods" }).first();
            await searchInput.focus();
            await page.keyboard.type("Continuity");
            await modsCatBtn.click(); // Clicked immediately before 18ms debounce fires!
            await page.waitForTimeout(80);
            assert(
                page.url().includes("q=Continuity") && page.url().includes("cat=mods"),
                `Pending search draft was not atomically flushed with category click: ${page.url()}`,
            );

            await searchInput.focus();
            await page.keyboard.type(" Extra");
            await page.getByRole("button", { name: /^Clear all filters$/i }).click();
            await page.waitForTimeout(120);
            const valAfterClear = await searchInput.inputValue();
            assert(valAfterClear === "", `Pending debounce restored stale search '${valAfterClear}' after Clear all filters`);
            assert(!page.url().includes("q="), `URL retained stale q= after Clear all filters: ${page.url()}`);

            // Selection pruning when item becomes hidden: select a Blueprint -> exclude Blueprints -> clear Exclude Blueprints -> selection stays 0!
            await page.evaluate(() => {
                window.location.hash = "#/codex?view=list&cat=blueprints";
            });
            await waitForSettledCodexCount(page);
            const firstCheckbox = page.locator("article input[type='checkbox']").first();
            await firstCheckbox.waitFor({ state: "visible" });
            await firstCheckbox.click();
            await page.waitForSelector('[aria-label="Selected collectibles actions"]');
            const bpCatBtn = page.locator('[role="group"][aria-label="Filter current Codex results by collectible category"] button', { hasText: "Blueprints" }).first();
            await bpCatBtn.click(); // Include -> Exclude Blueprints!
            await waitForSettledCodexCount(page);
            assert(
                (await page.locator('[aria-label="Selected collectibles actions"]').count()) === 0,
                "Selection bar remained visible after selected Blueprint was excluded",
            );
            await bpCatBtn.click(); // Exclude -> Neutral!
            await waitForSettledCodexCount(page);
            assert(
                (await page.locator('[aria-label="Selected collectibles actions"]').count()) === 0,
                "Hidden Blueprint selection resurrected when Exclude Blueprints was cleared!",
            );

            summary.errorAndDebounceRecoveryVerified = true;
            await ctx.close();
        }

        return summary;
    } finally {
        await browser.close();
    }
}

async function main() {
    if (!fs.existsSync( path.join(CANDIDATE_DIST, "index.html") )) {
        throw new Error(`Missing dist/index.html at ${CANDIDATE_DIST}. Run npm run build first.`);
    }
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

    const screenshotsRecorded = [];
    const baseShots = await captureBaseBeforeScreenshots(screenshotsRecorded);

    const srv = await startStaticDistServer(CANDIDATE_DIST);
    try {
        const requestedNames = (process.env.CODEX_FILTERS_BROWSERS || "chromium,webkit")
            .split(",")
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean);
        const results = [];
        for (const [name, bType] of [
            ["chromium", chromium],
            ["webkit", webkit],
        ]) {
            if (!requestedNames.includes(name)) continue;
            results.push(await runBrowserJourney(name, bType, srv, screenshotsRecorded));
        }

        const report = {
            schemaVersion: 1,
            generatedAtUtc: new Date().toISOString(),
            baseBeforeScreenshots: baseShots,
            screenshotsDir: SHOTS_DIR,
            screenshotsCount: screenshotsRecorded.length,
            screenshots: screenshotsRecorded,
            browsers: results,
            allPassed: true,
        };
        fs.writeFileSync(OUT_FILE, `${JSON.stringify(report, null, 2)}\n`, "utf8");
        console.log(JSON.stringify(report, null, 2));
    } finally {
        srv.server.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
