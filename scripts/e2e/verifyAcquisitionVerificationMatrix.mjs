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
    const mislabeledWikiAsOfficial = links.filter(
        (l) => /(?:wiki\.warframe\.com|warframe\.fandom\.com)/i.test(l.href) && /Official (?:Warframe News|Patch Notes)/i.test(l.text),
    );
    const blogLinks = links.filter((l) => /warplantool\.com|destructoid\.com|primagames\.com|shacknews\.com|gamesfuze\.com|gosunoob\.com|warframe\.today|orokinarchives\.com/i.test(l.href));
    if (badRepoLinks.length || mislabeledPatchNotes.length || mislabeledWikiAsOfficial.length || blogLinks.length) {
        throw new Error(
            `[${label}] Invalid evidence links detected: badRepo=${JSON.stringify(badRepoLinks)} mislabeledPatch=${JSON.stringify(mislabeledPatchNotes)} mislabeledWiki=${JSON.stringify(mislabeledWikiAsOfficial)} blogs=${JSON.stringify(blogLinks)}`,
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
            if (failOneBlueprintBucket && /\/data\/(?:acquisition-fp\/buckets\/\d{3}\.[0-9a-f]{12}|acquisition-buckets\/v1\/\d+)\.json\.gz/i.test(u) && failedBucketCount === 0) {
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
                if (!tripped && /\/data\/(?:acquisition-fp\/buckets\/\d{3}\.[0-9a-f]{12}|acquisition-buckets\/v1\/\d+)\.json\.gz/i.test(u)) {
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

        // 8. All 16 live re-audit failure examples + rescued Update 37 Melee Galvanized mods
        const liveReauditExamples = [
            {
                id: "primed_blunderbuss",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert",
                title: "Primed Blunderbuss",
                mustMatch: [/No Public Release Verified/i, /Excluded from playable collections/i],
                mustNotMatch: [/Iron Wake/i, /Flawed Mod Variant/i, /2012-10-25/i, /warframe\.market/i, /\+ Pin Goal/i],
            },
            {
                id: "primed_fury",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert",
                title: "Primed Fury",
                mustMatch: [/Daily Tribute/i, /200/],
                mustNotMatch: [/Iron Wake/i, /Flawed Mod Variant/i, /warframe\.market/i],
            },
            {
                id: "primed_vigor",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Warframe/Expert/VigorModExpert",
                title: "Primed Vigor",
                mustMatch: [/Daily Tribute/i, /200/],
                mustNotMatch: [/Iron Wake/i, /Flawed Mod Variant/i, /warframe\.market/i],
            },
            {
                id: "primed_sure_footed",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert",
                title: "Primed Sure Footed",
                mustMatch: [/Daily Tribute/i, /400/],
                mustNotMatch: [/Iron Wake/i, /Flawed Mod Variant/i, /warframe\.market/i],
            },
            {
                id: "primed_charged_chamber",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Rifle/Expert/SniperReloadDamageModExpert",
                title: "Primed Charged Chamber",
                mustMatch: [/No Global Release Verified/i, /Primed Chamber/i],
                mustNotMatch: [/Iron Wake/i, /Flawed Mod Variant/i, /warframe\.market/i],
            },
            {
                id: "primed_fast_deflection",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldRechargeRateModExpert",
                title: "Primed Fast Deflection",
                mustMatch: [/No Public Release Verified/i],
                mustNotMatch: [/Iron Wake/i, /Flawed Mod Variant/i, /warframe\.market/i],
            },
            {
                id: "primed_electrified_barrel",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponElectricityDamageModExpert",
                title: "Primed Electrified Barrel",
                mustMatch: [/No Public Release Verified/i],
                mustNotMatch: [/Iron Wake/i, /Flawed Mod Variant/i, /warframe\.market/i],
            },
            {
                id: "magnetic_might",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Pistol/DualStat/MagneticCritDamagePistolMod",
                title: "Magnetic Might",
                mustMatch: [/The Hex/i, /inbox/i],
                mustNotMatch: [/Retired \/ Trade-Only/i, /player-to-player trading/i, /warframe\.market/i],
            },
            {
                id: "agility_drift",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModAgility",
                title: "Agility Drift",
                mustMatch: [/Agility Test/i, /Lua/i],
                mustNotMatch: [/Retired \/ Trade-Only/i],
            },
            {
                id: "coaction_drift",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCollaboration",
                title: "Coaction Drift",
                mustMatch: [/Collaboration Test/i, /Lua/i],
                mustNotMatch: [/Retired \/ Trade-Only/i],
            },
            {
                id: "cunning_drift",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCunning",
                title: "Cunning Drift",
                mustMatch: [/Cunning Test/i, /Lua/i],
                mustNotMatch: [/Retired \/ Trade-Only/i],
            },
            {
                id: "endurance_drift",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModEndurance",
                title: "Endurance Drift",
                mustMatch: [/Endurance Test/i, /Lua/i],
                mustNotMatch: [/Retired \/ Trade-Only/i],
            },
            {
                id: "power_drift",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModPower",
                title: "Power Drift",
                mustMatch: [/Power Test/i, /Lua/i],
                mustNotMatch: [/Retired \/ Trade-Only/i],
            },
            {
                id: "speed_drift",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModSpeed",
                title: "Speed Drift",
                mustMatch: [/Speed Test/i, /Lua/i],
                mustNotMatch: [/Retired \/ Trade-Only/i],
            },
            {
                id: "stealth_drift",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModStealth",
                title: "Stealth Drift",
                mustMatch: [/Stealth Test/i, /Lua/i],
                mustNotMatch: [/Retired \/ Trade-Only/i],
            },
            {
                id: "adarza_claws",
                kind: "item",
                path: "/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon",
                title: "Adarza Claws",
                mustMatch: [/Adarza Kavat/i, /Beast/i],
                mustNotMatch: [/Companion Precept/i, /precept mod/i, /warframe\.market/i],
            },
            {
                id: "galvanized_steel",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod",
                title: "Galvanized Steel",
                mustMatch: [/Vitus Essence/i, /20/],
                mustNotMatch: [/Iron Wake/i, /No Public Release/i],
            },
        ];

        for (const ex of liveReauditExamples) {
            const targetHash = `#search-detail?kind=${ex.kind}&id=${encodeURIComponent(ex.path)}`;
            if (page.url().startsWith(base)) {
                await page.evaluate((h) => {
                    window.location.hash = h;
                }, targetHash);
            } else {
                await page.goto(`${base}${targetHash}`, {
                    waitUntil: "domcontentloaded",
                });
            }
            if (theme === "light") {
                await page.evaluate(() => document.documentElement.classList.add("theme-light"));
            }
            await openHowToGetTab(page, vp.mobile, ex.title);
            const { text, hrefs } = await page.evaluate(() => {
                const root = document.querySelector('[role="dialog"]') || document.body;
                return {
                    text: root.innerText || "",
                    hrefs: [...root.querySelectorAll("a[href]")].map((a) => a.getAttribute("href") || ""),
                };
            });
            for (const re of ex.mustMatch) {
                if (!re.test(text)) {
                    throw new Error(`[${tag}:${ex.id}] Expected rendered dossier to match ${re} but text was: ${text.slice(0, 600)}`);
                }
            }
            for (const re of ex.mustNotMatch) {
                if (re.test(text) || hrefs.some((h) => re.test(h))) {
                    throw new Error(`[${tag}:${ex.id}] Forbidden stale text/link matched ${re} in rendered dossier.`);
                }
            }
            await inspectLinks(page, `${tag}:${ex.id}`);
            const dims = await checkNoHorizontalOverflow(page, `${tag}:${ex.id}`);
            if (captureShots && ["primed_blunderbuss", "primed_fury", "magnetic_might", "coaction_drift", "adarza_claws", "galvanized_steel"].includes(ex.id)) {
                await page.screenshot({ path: path.join(SHOTS_DIR, `${tag}-${ex.id}.png`), fullPage: false });
            }
            checks.push({ id: `reaudit_${ex.id}`, ok: true, dims });
        }

        // 9. Codex negative check: Primed Blunderbuss excluded from Codex search; Galvanized Steel present
        await page.goto(`${base}#/codex?q=Primed%20Blunderbuss`, { waitUntil: "domcontentloaded" });
        if (theme === "light") {
            await page.evaluate(() => document.documentElement.classList.add("theme-light"));
        }
        await page.waitForFunction(
            () => {
                const txt = document.querySelector("h1#codex-page-title + span")?.textContent || "";
                return /0 collectibles|0 \/|No matching/i.test(txt) || /No matching collectibles/i.test(document.body.innerText || "");
            },
            undefined,
            { timeout: 15000 },
        );
        checks.push({ id: "codex_excludes_primed_blunderbuss", ok: true });

        await page.goto(`${base}#/codex?q=Galvanized%20Steel`, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(
            () => /Galvanized Steel/i.test(document.querySelector("main")?.innerText || "") && !/0 collectibles/i.test(document.querySelector("h1#codex-page-title + span")?.textContent || ""),
            undefined,
            { timeout: 15000 },
        );
        checks.push({ id: "codex_includes_galvanized_steel", ok: true });

        // 10. Cross-page surfaces (Codex, Inventory, Farming Planner, Relic Planner)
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
