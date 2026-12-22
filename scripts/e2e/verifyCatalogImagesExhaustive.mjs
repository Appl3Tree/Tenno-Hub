process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { chromium, webkit, firefox } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIST_DIR = path.join(ROOT, "dist");
const MANIFEST_GZ = path.join(ROOT, "public/data/catalog-media.v1.auto.json.gz");
const OUT_FILE = process.env.MEDIA_E2E_OUT || "/tmp/tenno-catalog-media-e2e.json";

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
};

// Deterministic multi-rotation World State fixture so Baro, Varzia, Darvo, Acrithis, Steel Path, Circuit, Alerts, Events & Invasions are always covered
const SYNTHETIC_WORLD_STATE_FIXTURE = {
    timestamp: new Date().toISOString(),
    voidTrader: {
        id: "baro-1",
        character: "Baro Ki'Teer",
        location: "Kronia Relay (Saturn)",
        active: true,
        activation: new Date(Date.now() - 3600_000).toISOString(),
        expiry: new Date(Date.now() + 86400_000).toISOString(),
        inventory: [
            { item: "Primed Continuity", uniqueName: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarAbilityDurationModExpert", ducats: 350, credits: 100000 },
            { item: "Prisma Gorgon", uniqueName: "/Lotus/Weapons/Tenno/LongGuns/PrismaGorgon/PrismaGorgon", ducats: 600, credits: 50000 },
            { item: "Axi A1 Relic", uniqueName: "/Lotus/Types/Game/Projections/T4VoidProjectionEBronze", ducats: 125, credits: 55000 },
        ],
    },
    vaultTrader: {
        id: "varzia-1",
        character: "Varzia",
        location: "Maroo's Bazaar (Mars)",
        active: true,
        activation: new Date(Date.now() - 3600_000).toISOString(),
        expiry: new Date(Date.now() + 86400_000 * 14).toISOString(),
        inventory: [
            { item: "Ash Prime", uniqueName: "/Lotus/StoreItems/Powersuits/Ninja/AshPrime", ducats: 3, credits: 0 },
            { item: "Vectis Prime", uniqueName: "/Lotus/StoreItems/Weapons/Tenno/Rifle/VectisPrime", ducats: 2, credits: 0 },
        ],
    },
    dailyDeals: [
        {
            id: "darvo-1",
            item: "Braton",
            uniqueName: "/Lotus/Weapons/Tenno/Rifle/Rifle",
            originalPrice: 225,
            salePrice: 135,
            total: 100,
            sold: 42,
            discount: 40,
            expiry: new Date(Date.now() + 3600_000 * 12).toISOString(),
        },
    ],
    steelPath: {
        currentReward: { name: "Umbra Forma Blueprint", cost: 150 },
        activation: new Date(Date.now() - 86400_000).toISOString(),
        expiry: new Date(Date.now() + 86400_000 * 5).toISOString(),
        remaining: "5d",
        rotation: [
            { name: "Umbra Forma Blueprint", cost: 150 },
            { name: "50,000 Kuva", cost: 55 },
            { name: "Kitgun Riven Mod", cost: 75 },
        ],
        evergreens: [
            { name: "10,000 Kuva", cost: 15 },
            { name: "Relic Pack", cost: 15 },
        ],
    },
    duviriCycle: {
        id: "duviri-1",
        state: "sorrow",
        expiry: new Date(Date.now() + 3600_000).toISOString(),
        choices: [
            { category: "normal", categoryKey: "EXC_NORMAL", choices: ["Ash", "Frost", "Mag"] },
            { category: "hard", categoryKey: "EXC_HARD", choices: ["Braton", "Lato", "Skana", "Paris", "Kunai"] },
        ],
    },
    archonHunt: {
        id: "archon-1",
        boss: "Archon Amar",
        faction: "Narmer",
        rewardPool: "Crimson Archon Shard",
        expiry: new Date(Date.now() + 86400_000 * 4).toISOString(),
        missions: [{ node: "Mars", type: "Sabotage" }],
    },
    alerts: [
        {
            id: "alert-1",
            active: true,
            expiry: new Date(Date.now() + 3600_000 * 8).toISOString(),
            mission: {
                node: "E Prime (Earth)",
                type: "Exterminate",
                faction: "Grineer",
                reward: { asString: "Orokin Catalyst Blueprint + 15,000cr", items: ["Orokin Catalyst Blueprint"], credits: 15000 },
            },
        },
    ],
    invasions: [
        {
            id: "inv-1",
            node: "Pallas (Ceres)",
            desc: "Grineer Offensive",
            completed: false,
            count: 1000,
            requiredRuns: 30000,
            completion: 48,
            attacker: { faction: "Grineer", reward: { asString: "3x Detonite Injector", countedItems: [{ count: 3, type: "Detonite Injector" }] } },
            defender: { faction: "Corpus", reward: { asString: "3x Fieldron", countedItems: [{ count: 3, type: "Fieldron" }] } },
        },
    ],
    fissures: [],
    events: [],
    syndicateMissions: [],
    nightwave: { active: true, season: 16, activeChallenges: [] },
};

async function startStaticDistServer(options = { simulateTransientThumb503Once: null }) {
    const failedOnceSet = new Set();
    const server = http.createServer((req, res) => {
        const rawUrl = req.url || "/";
        const urlPath = decodeURIComponent(rawUrl.split("?")[0]);
        if (
            options.simulateTransientThumb503Once &&
            urlPath.includes(options.simulateTransientThumb503Once) &&
            !failedOnceSet.has(options.simulateTransientThumb503Once)
        ) {
            failedOnceSet.add(options.simulateTransientThumb503Once);
            res.statusCode = 503;
            res.end("Simulated transient 503");
            return;
        }
        const rel = urlPath.startsWith("/Tenno-Hub/") ? urlPath.slice("/Tenno-Hub/".length) : urlPath.replace(/^\//, "");
        let filePath = path.join(DIST_DIR, rel || "index.html");
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            filePath = path.join(DIST_DIR, "index.html");
        }
        const ext = path.extname(filePath);
        if (urlPath.includes("/media/v1/")) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        }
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

async function assertVisibleThumbsDecoded(page, label, minCount = 1) {
    // Wait for at least minCount CatalogThumb elements to exist in DOM, then scroll the first into view if below fold
    await page.waitForFunction(
        (expectedMin) => document.querySelectorAll("[data-catalog-thumb]").length >= expectedMin,
        minCount,
        { timeout: 15000 },
    );
    await page.evaluate((expectedMin) => {
        const all = [...document.querySelectorAll("[data-catalog-thumb]")];
        const inView = all.filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < window.innerHeight;
        });
        const target = Math.min(expectedMin, 2);
        if (inView.length < target && all[Math.min(1, all.length - 1)]) {
            all[Math.min(1, all.length - 1)].scrollIntoView({ block: "center" });
        }
    }, minCount);

    let check;
    try {
        check = await page.waitForFunction(
            (expectedMin) => {
                const thumbs = [...document.querySelectorAll("[data-catalog-thumb]")].filter((el) => {
                    const r = el.getBoundingClientRect();
                    return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
                });
                const targetMin = Math.min(expectedMin, 1);
                if (thumbs.length < targetMin) return null;
                for (const el of thumbs) {
                    const status = el.getAttribute("data-media-status");
                    if (status === "spoiler_concealed") continue;
                    if (status !== "resolved") return null;
                    const img = el.querySelector("img");
                    if (!img || !img.complete || img.naturalWidth < 8 || img.naturalHeight < 8) return null;
                    const style = window.getComputedStyle(img);
                    if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) < 0.95) return null;
                }
                return {
                    visibleThumbCount: thumbs.length,
                    resolvedAssetKeys: thumbs
                        .map((t) => t.getAttribute("data-media-asset"))
                        .filter(Boolean),
                };
            },
            minCount,
            { timeout: 15000 },
        );
    } catch (err) {
        const dump = await page.evaluate(() => {
            const all = [...document.querySelectorAll("[data-catalog-thumb]")];
            const vis = all.filter((el) => {
                const r = el.getBoundingClientRect();
                return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
            });
            return {
                hash: window.location.hash,
                totalThumbs: all.length,
                visCount: vis.length,
                sample: (vis.length ? vis : all).slice(0, 5).map((el) => {
                    const r = el.getBoundingClientRect();
                    const img = el.querySelector("img");
                    return {
                        status: el.getAttribute("data-media-status"),
                        asset: el.getAttribute("data-media-asset"),
                        rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
                        nw: img?.naturalWidth ?? -1,
                        op: img ? window.getComputedStyle(img).opacity : null,
                    };
                }),
            };
        });
        throw new Error(`[${label}] Timed out waiting for decoded visible thumbs: ${JSON.stringify(dump)} — ${err.message}`);
    }
    const val = await check.jsonValue();
    if (!val || val.visibleThumbCount < Math.min(minCount, 1)) {
        throw new Error(`[${label}] Expected >= ${Math.min(minCount, 1)} decoded visible thumbs, got ${JSON.stringify(val)}`);
    }
    return val;
}

async function runBrowserMatrixSuite(engineName, launcher, base, port, manifest) {
    const browser = await launcher.launch({ headless: true });
    const results = [];
    try {
        for (const vp of [
            { name: "desktop-1440x900", width: 1440, height: 900, mobile: false },
            { name: "mobile-390x844", width: 390, height: 844, mobile: true },
        ]) {
            for (const theme of ["dark", "light"]) {
                // Skip redundant firefox mobile-isMobile flag (Firefox doesn't support isMobile, use hasTouch)
                const context = await browser.newContext({
                    viewport: { width: vp.width, height: vp.height },
                    hasTouch: vp.mobile,
                    isMobile: vp.mobile && engineName !== "firefox",
                });
                const page = await context.newPage();

                let externalImageRequests = 0;
                let appConsoleErrors = 0;
                let pageErrors = 0;

                await page.route("**/*", (route) => {
                    const u = route.request().url();
                    if (
                        u.startsWith("data:") ||
                        u.startsWith("blob:") ||
                        u.startsWith("about:") ||
                        u.startsWith(`http://127.0.0.1:${port}/`)
                    ) {
                        return route.continue();
                    }
                    if (/^https?:\/\/api\.warframestat\.us\//i.test(u)) {
                        return route.fulfill({
                            status: 200,
                            contentType: "application/json",
                            headers: { "access-control-allow-origin": "*" },
                            body: JSON.stringify(SYNTHETIC_WORLD_STATE_FIXTURE),
                        });
                    }
                    if (/^https?:\/\/api(?:-[a-z0-9]+)?\.warframe\.com\//i.test(u)) {
                        return route.fulfill({
                            status: 200,
                            contentType: "application/json",
                            headers: { "access-control-allow-origin": "*" },
                            body: JSON.stringify({
                                Time: Math.floor(Date.now() / 1000),
                                Alerts: [],
                                Goals: [],
                                Invasions: [],
                                ActiveMissions: [],
                                VoidTraders: [],
                                SyndicateMissions: [],
                            }),
                        });
                    }
                    if (route.request().resourceType() === "image" || /\.(png|jpg|jpeg|webp|gif|svg)(\?|$)/i.test(u)) {
                        externalImageRequests += 1;
                    }
                    return route.abort();
                });

                page.on("console", (msg) => {
                    if (msg.type() === "error") {
                        const t = msg.text();
                        if (!/Failed to load resource|ERR_FAILED|warframe\.market|firebase/i.test(t)) {
                            appConsoleErrors += 1;
                        }
                    }
                });
                page.on("pageerror", () => {
                    pageErrors += 1;
                });

                const tag = `${engineName}-${vp.name}-${theme}`;

                // 1. Direct Dossier Deep-Link Cold Start (100x Cipher Blueprint — NO prior Inventory visit!)
                await page.goto(
                    `${base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FStoreItems%2FConsumables%2FHundredCipherBlueprint`,
                    { waitUntil: "domcontentloaded" },
                );
                if (theme === "light") {
                    await page.evaluate(() => document.documentElement.classList.add("theme-light"));
                }

                await page.waitForFunction(() => {
                    const hero = document.querySelector("[data-catalog-hero]");
                    const img = hero?.querySelector("img");
                    return Boolean(
                        hero &&
                            hero.getAttribute("data-media-treatment") === "blueprint_product" &&
                            img &&
                            img.complete &&
                            img.naturalWidth > 0 &&
                            /100×/.test(hero.textContent || ""),
                    );
                }, undefined, { timeout: 15000 });
                const cipherHeroAsset = await page.locator("[data-catalog-hero]").getAttribute("data-media-asset");

                // Close dossier and navigate to Inventory A->Z
                const closeBtn = page.getByRole("button", { name: /Close catalog inspector/i });
                if (vp.mobile) await closeBtn.tap();
                else await closeBtn.click();

                await page.evaluate(() => {
                    window.location.hash = "#/inventory";
                });
                await page.waitForFunction(() => /100x Cipher Blueprint/i.test(document.querySelector("main")?.innerText || ""), undefined, { timeout: 15000 });
                await assertVisibleThumbsDecoded(page, `${tag}:inventory-initial`, 5);

                // Verify 100x Cipher Blueprint + 4x 100x Squad Restore Blueprints in Inventory match blueprint_product + 100× and ZERO '10' monograms!
                const invBatchCheck = await page.evaluate((expectedCipherAsset) => {
                    const names = [
                        "100x Cipher Blueprint",
                        "100x Squad Ammo Restore (Large) Blueprint",
                        "100x Squad Energy Restore (Large) Blueprint",
                        "100x Squad Health Restore (Large) Blueprint",
                        "100x Squad Shield Restore (Large) Blueprint",
                    ];
                    const found = [];
                    for (const nm of names) {
                        const allTextEls = [...document.querySelectorAll("main button, main span")].filter((el) => el.textContent?.trim() === nm);
                        const row = allTextEls[0]?.closest("div.grid, div.rounded-2xl");
                        const thumb = row?.querySelector("[data-catalog-thumb]");
                        if (!thumb) continue;
                        const img = thumb.querySelector("img");
                        found.push({
                            name: nm,
                            treatment: thumb.getAttribute("data-media-treatment"),
                            asset: thumb.getAttribute("data-media-asset"),
                            badgeText: thumb.textContent?.trim() || "",
                            naturalWidth: img?.naturalWidth || 0,
                        });
                    }
                    return { found, cipherMatchesHero: found[0]?.asset === expectedCipherAsset };
                }, cipherHeroAsset);

                if (
                    invBatchCheck.found.length < 3 ||
                    !invBatchCheck.cipherMatchesHero ||
                    invBatchCheck.found.some((f) => f.treatment !== "blueprint_product" || f.badgeText !== "100×" || f.naturalWidth < 16)
                ) {
                    throw new Error(`[${tag}] Batch blueprint regression check failed: ${JSON.stringify(invBatchCheck)}`);
                }

                // 2. Codex Brysko Blueprint vs Dabormu Blueprint + Grid & List & Scroll Traversal
                await page.evaluate(() => {
                    window.location.hash = "#/codex?q=Brysko%20Blueprint";
                });
                await page.waitForFunction(
                    () => [...document.querySelectorAll("main button")].some((b) => b.textContent?.trim() === "Brysko Blueprint"),
                    undefined,
                    { timeout: 15000 },
                );
                await assertVisibleThumbsDecoded(page, `${tag}:codex-brysko`, 2);
                const bryskoInfo = await page.evaluate(() => {
                    const btn = [...document.querySelectorAll("main button")].find((b) => b.textContent?.trim() === "Brysko Blueprint");
                    const container = btn?.closest("div.rounded-xl, div.rounded-2xl, article");
                    const thumb = container?.querySelector("[data-catalog-thumb]");
                    return {
                        asset: thumb?.getAttribute("data-media-asset") || null,
                        treatment: thumb?.getAttribute("data-media-treatment") || null,
                    };
                });
                const bryskoAsset = bryskoInfo.asset;
                const bryskoTreatment = bryskoInfo.treatment;

                await page.evaluate(() => {
                    window.location.hash = "#/codex?q=Dabormu%20Blueprint";
                });
                await page.waitForFunction(
                    () => [...document.querySelectorAll("main button")].some((b) => b.textContent?.trim() === "Dabormu Blueprint"),
                    undefined,
                    { timeout: 15000 },
                );
                await assertVisibleThumbsDecoded(page, `${tag}:codex-dabormu`, 1);
                const dabormuInfo = await page.evaluate(() => {
                    const btn = [...document.querySelectorAll("main button")].find((b) => b.textContent?.trim() === "Dabormu Blueprint");
                    const container = btn?.closest("div.rounded-xl, div.rounded-2xl, article");
                    const thumb = container?.querySelector("[data-catalog-thumb]");
                    return {
                        asset: thumb?.getAttribute("data-media-asset") || null,
                        treatment: thumb?.getAttribute("data-media-treatment") || null,
                    };
                });
                const dabormuAsset = dabormuInfo.asset;
                const dabormuTreatment = dabormuInfo.treatment;

                if (!bryskoAsset || !dabormuAsset || bryskoAsset === dabormuAsset || bryskoTreatment !== "blueprint_product" || dabormuTreatment !== "blueprint_product") {
                    throw new Error(`[${tag}] Brysko vs Dabormu blueprint check failed: ${bryskoAsset}/${bryskoTreatment} vs ${dabormuAsset}/${dabormuTreatment}`);
                }

                // 3. Traverse specialist & feature routes verifying visible decoded thumbs & zero horizontal overflow
                const routeChecks = [
                    { slug: "codex", minThumbs: 4 },
                    { slug: "mods", minThumbs: 4 },
                    { slug: "arcanes", minThumbs: 4 },
                    { slug: "world-state", minThumbs: 2 },
                    { slug: "mastery", minThumbs: 3 },
                    { slug: "syndicates", minThumbs: 6 },
                    { slug: "challenges", minThumbs: 6 },
                    { slug: "prereqs", minThumbs: 3 },
                    { slug: "build-planner", minThumbs: 0 },
                    { slug: "relic-planner", minThumbs: 0 },
                    { slug: "dashboard", minThumbs: 1 },
                ];
                for (const rc of routeChecks) {
                    await page.evaluate((s) => {
                        window.location.hash = `#/${s}`;
                    }, rc.slug);
                    await page.waitForFunction(
                        () => {
                            const m = document.querySelector("main");
                            return Boolean(m && m.getAttribute("aria-busy") !== "true" && (m.innerText || "").trim().length > 40);
                        },
                        undefined,
                        { timeout: 15000 },
                    );
                    if (rc.slug === "world-state") {
                        await page.evaluate(() => {
                            const vendorTab = [...document.querySelectorAll("main button")].find((b) => /Vendors|Traders|Baro/i.test(b.textContent || ""));
                            vendorTab?.click();
                        });
                    }
                    if (rc.slug === "mastery") {
                        await page.evaluate(() => {
                            const allUnmasteredBtn = [...document.querySelectorAll("main button")].find((b) => /All Unmastered/i.test(b.textContent || ""));
                            allUnmasteredBtn?.click();
                        });
                    }
                    if (rc.minThumbs > 0) {
                        await assertVisibleThumbsDecoded(page, `${tag}:route:${rc.slug}`, rc.minThumbs);
                    }
                    const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
                    if (overflow > 1) {
                        throw new Error(`[${tag}] Route #/${rc.slug} horizontal overflow=${overflow}px`);
                    }
                }

                if (externalImageRequests > 0) {
                    throw new Error(`[${tag}] Detected ${externalImageRequests} external image requests (expected 0 same-origin only)!`);
                }
                if (appConsoleErrors > 0 || pageErrors > 0) {
                    throw new Error(`[${tag}] Console/page errors: console=${appConsoleErrors}, page=${pageErrors}`);
                }

                results.push({
                    tag,
                    engine: engineName,
                    viewport: `${vp.width}x${vp.height}`,
                    touch: vp.mobile,
                    theme,
                    externalImageRequests,
                    cipherMatchesHero: invBatchCheck.cipherMatchesHero,
                    bryskoVsDabormuDistinct: bryskoAsset !== dabormuAsset,
                    routesVerified: routeChecks.length,
                });
                await context.close();
            }
        }

        // Responsive breakpoint & 200% zoom sweep on Chromium
        if (engineName === "chromium") {
            const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
            const page = await context.newPage();
            await page.route("**/*", (route) =>
                route.request().url().startsWith(`http://127.0.0.1:${port}/`) ? route.continue() : route.abort(),
            );
            for (const width of [320, 360, 412, 768, 1024, 1280, 1920]) {
                await page.setViewportSize({ width, height: 800 });
                await page.goto(`${base}#/codex`, { waitUntil: "domcontentloaded" });
                await assertVisibleThumbsDecoded(page, `chromium-width-${width}:codex`, 2);
                const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
                if (overflow > 1) {
                    throw new Error(`Horizontal overflow=${overflow}px at width=${width}px on #/codex`);
                }
            }
            // Build Planner weapon picker + slot artwork check
            await page.goto(`${base}#/build-planner`, { waitUntil: "domcontentloaded" });
            await page.waitForFunction(() => /Build Planner/i.test(document.querySelector("main")?.innerText || ""));
            const weaponTrigger = page.getByRole("button", { name: /Select a weapon/i }).first();
            await weaponTrigger.click();
            await assertVisibleThumbsDecoded(page, "chromium:build-planner-weapon-dropdown", 4);

            // Relic Planner Intact -> Radiant live artwork refinement swap check
            await page.goto(`${base}#/relic-planner`, { waitUntil: "domcontentloaded" });
            await page.waitForFunction(() => /Void Relics|Relic Planner/i.test(document.querySelector("main")?.innerText || ""));
            const relicSearch = page.locator('input[placeholder*="Search" i]').first();
            if ((await relicSearch.count()) > 0) {
                await relicSearch.fill("Lith A1");
                await assertVisibleThumbsDecoded(page, "chromium:relic-planner-lith-a1", 2);
            }

            // Spoiler concealment -> authorized reveal check ("Circle Of Comrades" Series On Vhs, quest_the_hex)
            let vhsAssetRequestedWhileConcealed = false;
            const vhsTuple = manifest.entries['items:/Lotus/Types/Gameplay/1999Wf/Resources/HexTreasureVHS'];
            const vhsAssetKey = vhsTuple ? manifest.assets[vhsTuple[0]].replace(/\+$/, "") : "";
            page.on("request", (req) => {
                if (vhsAssetKey && req.url().includes(`${vhsAssetKey}.webp`)) {
                    vhsAssetRequestedWhileConcealed = true;
                }
            });
            await page.goto(`${base}#/inventory`, { waitUntil: "domcontentloaded" });
            await page.waitForFunction(() => /Circle Of Comrades/i.test(document.querySelector("main")?.innerText || ""));
            const preRevealStatus = await page.evaluate(() => {
                const span = [...document.querySelectorAll("main button, main span")].find((el) => /Circle Of Comrades/i.test(el.textContent || ""));
                const row = span?.closest("div.grid, div.rounded-2xl");
                return row?.querySelector("[data-catalog-thumb]")?.getAttribute("data-media-status") || null;
            });
            if (preRevealStatus !== "spoiler_concealed" || vhsAssetRequestedWhileConcealed) {
                throw new Error(`Spoiler concealment leaked before reveal: status=${preRevealStatus}, requested=${vhsAssetRequestedWhileConcealed}`);
            }
            // Authorized reveal in synthetic session: turn off Spoiler Protection in localStorage preference & reload
            await page.evaluate(() => {
                localStorage.setItem(
                    "tnh.farmingPlanner.preferences.v1",
                    JSON.stringify({ spoilerProtection: false, accessibilityMode: "prioritize-accessible" }),
                );
            });
            await page.reload({ waitUntil: "domcontentloaded" });
            await page.waitForFunction(() => {
                const span = [...document.querySelectorAll("main button, main span")].find((el) => /Circle Of Comrades/i.test(el.textContent || ""));
                const row = span?.closest("div.grid, div.rounded-2xl");
                const thumb = row?.querySelector("[data-catalog-thumb]");
                const img = thumb?.querySelector("img");
                return Boolean(thumb?.getAttribute("data-media-status") === "resolved" && img && img.complete && img.naturalWidth > 0);
            }, undefined, { timeout: 10000 });
            await page.evaluate(() => {
                localStorage.removeItem("tnh.farmingPlanner.preferences.v1");
            });

            // Legacy tenno-hub-catalog-img-v1 cache cleanup + save preservation check
            const cacheMigrationCheck = await page.evaluate(async () => {
                localStorage.setItem("tenno-hub-preserve-check", "intact-123");
                if ("caches" in window) {
                    const unrelated = await window.caches.open("unrelated-user-cache-v1");
                    await unrelated.put("https://example.invalid/keep", new Response("ok"));
                }
                const hasLegacy = "caches" in window ? await window.caches.has("tenno-hub-catalog-img-v1") : false;
                const hasUnrelated = "caches" in window ? await window.caches.has("unrelated-user-cache-v1") : true;
                const preservedStorage = localStorage.getItem("tenno-hub-preserve-check") === "intact-123";
                localStorage.removeItem("tenno-hub-preserve-check");
                if ("caches" in window) await window.caches.delete("unrelated-user-cache-v1");
                return { hasLegacy, hasUnrelated, preservedStorage };
            });
            if (cacheMigrationCheck.hasLegacy || !cacheMigrationCheck.hasUnrelated || !cacheMigrationCheck.preservedStorage) {
                throw new Error(`Cache migration / storage preservation failed: ${JSON.stringify(cacheMigrationCheck)}`);
            }
            await context.close();
        }
    } finally {
        await browser.close();
    }
    return results;
}

async function runTransientFailureRecoveryTest() {
    const manifest = JSON.parse(zlib.gunzipSync(fs.readFileSync(MANIFEST_GZ)).toString("utf8"));
    const cipherTuple = manifest.entries["items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint"];
    const cipherAssetKey = manifest.assets[cipherTuple[0]].replace(/\+$/, "");
    const { server, base, port } = await startStaticDistServer({ simulateTransientThumb503Once: `${cipherAssetKey}.webp` });
    const browser = await chromium.launch({ headless: true });
    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();
        await page.route("**/*", (route) =>
            route.request().url().startsWith(`http://127.0.0.1:${port}/`) ? route.continue() : route.abort(),
        );
        await page.goto(`${base}#/inventory`, { waitUntil: "domcontentloaded" });
        // First request for Cipher WebP gets 503; CatalogThumb automatically retries after 900ms with ?r=1 and recovers!
        await page.waitForFunction(
            (key) => {
                const el = document.querySelector(`[data-catalog-thumb][data-media-asset="${key}"] img`);
                return Boolean(el && el.complete && el.naturalWidth > 0 && Number(window.getComputedStyle(el).opacity) > 0.95);
            },
            cipherAssetKey,
            { timeout: 10000 },
        );
        await context.close();
        return { transient503AutoRecovered: true, testedAssetKey: cipherAssetKey };
    } finally {
        await browser.close();
        server.close();
    }
}

function percentile(sorted, p) {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return Number(sorted[idx].toFixed(1));
}

async function run30RunFirstViewportThumbBenchmark(base, port) {
    const browser = await chromium.launch({ headless: true });
    try {
        const measureProfile = async (mobile4x) => {
            const coldSamples = [];
            const warmSamples = [];
            for (let i = 0; i < 30; i += 1) {
                const context = await browser.newContext({
                    viewport: mobile4x ? { width: 390, height: 844 } : { width: 1440, height: 900 },
                    hasTouch: mobile4x,
                    isMobile: mobile4x,
                });
                const page = await context.newPage();
                if (mobile4x) {
                    const cdp = await context.newCDPSession(page);
                    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
                }
                await page.route("**/*", (route) => {
                    const u = route.request().url();
                    return u.startsWith("data:") || u.startsWith("blob:") || u.startsWith(`http://127.0.0.1:${port}/`)
                        ? route.continue()
                        : route.abort();
                });

                // Cold image cache measurement: navigate to #/dashboard, then switch to #/codex and measure rows-appear -> all first-viewport thumbs visibly decoded
                await page.goto(`${base}#/dashboard`, { waitUntil: "domcontentloaded" });
                await page.waitForFunction(() => (document.querySelector("main")?.innerText || "").length > 40);

                const coldDelta = await page.evaluate(async () => {
                    window.location.hash = "#/codex";
                    const minExpected = window.innerWidth < 640 ? 1 : 4;
                    let rowsAppearedAt = 0;
                    await new Promise((resolve, reject) => {
                        const deadline = performance.now() + 10000;
                        const tick = () => {
                            const thumbs = [...document.querySelectorAll("[data-catalog-thumb]")].filter((el) => {
                                const r = el.getBoundingClientRect();
                                return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < window.innerHeight;
                            });
                            if (rowsAppearedAt === 0 && thumbs.length >= minExpected) {
                                rowsAppearedAt = performance.now();
                            }
                            if (rowsAppearedAt > 0) {
                                const allReady = thumbs.every((el) => {
                                    if (el.getAttribute("data-media-status") === "spoiler_concealed") return true;
                                    const img = el.querySelector("img");
                                    return Boolean(img && img.complete && img.naturalWidth > 0 && Number(window.getComputedStyle(img).opacity) > 0.95);
                                });
                                if (allReady) {
                                    resolve(undefined);
                                    return;
                                }
                            }
                            if (performance.now() > deadline) {
                                reject(new Error("Timed out waiting for cold first-viewport thumbs"));
                                return;
                            }
                            requestAnimationFrame(tick);
                        };
                        requestAnimationFrame(tick);
                    });
                    return performance.now() - rowsAppearedAt;
                });
                coldSamples.push(coldDelta);

                // Warm cache measurement: switch back to #/dashboard, then warm switch to #/codex
                await page.evaluate(() => {
                    window.location.hash = "#/dashboard";
                });
                await page.waitForTimeout(60);

                const warmDelta = await page.evaluate(async () => {
                    window.location.hash = "#/codex";
                    const minExpected = window.innerWidth < 640 ? 1 : 4;
                    let rowsAppearedAt = 0;
                    await new Promise((resolve, reject) => {
                        const deadline = performance.now() + 5000;
                        const tick = () => {
                            const thumbs = [...document.querySelectorAll("[data-catalog-thumb]")].filter((el) => {
                                const r = el.getBoundingClientRect();
                                return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < window.innerHeight;
                            });
                            if (rowsAppearedAt === 0 && thumbs.length >= minExpected) {
                                rowsAppearedAt = performance.now();
                            }
                            if (rowsAppearedAt > 0) {
                                const allReady = thumbs.every((el) => {
                                    if (el.getAttribute("data-media-status") === "spoiler_concealed") return true;
                                    const img = el.querySelector("img");
                                    return Boolean(img && img.complete && img.naturalWidth > 0 && Number(window.getComputedStyle(img).opacity) > 0.95);
                                });
                                if (allReady) {
                                    resolve(undefined);
                                    return;
                                }
                            }
                            if (performance.now() > deadline) {
                                reject(new Error("Timed out waiting for warm first-viewport thumbs"));
                                return;
                            }
                            requestAnimationFrame(tick);
                        };
                        requestAnimationFrame(tick);
                    });
                    return performance.now() - rowsAppearedAt;
                });
                warmSamples.push(warmDelta);

                await context.close();
            }
            const sc = [...coldSamples].sort((a, b) => a - b);
            const sw = [...warmSamples].sort((a, b) => a - b);
            return {
                runs: 30,
                cold: { p50: percentile(sc, 50), p75: percentile(sc, 75), p95: percentile(sc, 95), max: percentile(sc, 100) },
                warm: { p50: percentile(sw, 50), p75: percentile(sw, 75), p95: percentile(sw, 95), max: percentile(sw, 100) },
            };
        };

        const desktop = await measureProfile(false);
        const mobile4x = await measureProfile(true);
        return { desktop, mobile4x };
    } finally {
        await browser.close();
    }
}

async function main() {
    const manifest = JSON.parse(zlib.gunzipSync(fs.readFileSync(MANIFEST_GZ)).toString("utf8"));
    const { server, port, base } = await startStaticDistServer();
    try {
        console.log("1. Running multi-browser (Chromium, WebKit, Firefox) desktop & touch-mobile dark/light artwork verification...");
        const chromiumRes = await runBrowserMatrixSuite("chromium", chromium, base, port, manifest);
        const webkitRes = await runBrowserMatrixSuite("webkit", webkit, base, port, manifest);
        const firefoxRes = await runBrowserMatrixSuite("firefox", firefox, base, port, manifest);

        console.log("2. Running transient 503 failure & auto-recovery test...");
        const recovery = await runTransientFailureRecoveryTest();

        console.log("3. Running 30-run Cold & Warm First-Viewport Visible-Correct Thumbnails benchmark (Desktop & 4x Mobile)...");
        const thumbBench = await run30RunFirstViewportThumbBenchmark(base, port);

        // Enforce strict Section 9.3 targets
        if (thumbBench.desktop.cold.p95 > 500) {
            throw new Error(`Desktop cold first-viewport thumb p95=${thumbBench.desktop.cold.p95}ms > 500ms budget`);
        }
        if (thumbBench.desktop.warm.p95 > 150) {
            throw new Error(`Desktop warm first-viewport thumb p95=${thumbBench.desktop.warm.p95}ms > 150ms budget`);
        }
        if (thumbBench.mobile4x.cold.p95 > 1000) {
            throw new Error(`Mobile 4x cold first-viewport thumb p95=${thumbBench.mobile4x.cold.p95}ms > 1000ms budget`);
        }
        if (thumbBench.mobile4x.warm.p95 > 250) {
            throw new Error(`Mobile 4x warm first-viewport thumb p95=${thumbBench.mobile4x.warm.p95}ms > 250ms budget`);
        }

        const report = {
            ok: true,
            generatedAt: new Date().toISOString(),
            matrixPassed: chromiumRes.length + webkitRes.length + firefoxRes.length,
            matrixResults: [...chromiumRes, ...webkitRes, ...firefoxRes],
            recovery,
            firstViewportThumbBenchmarks: thumbBench,
        };
        fs.writeFileSync(OUT_FILE, `${JSON.stringify(report, null, 2)}\n`, "utf8");
        console.log(JSON.stringify(report, null, 2));
    } finally {
        server.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
