import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium, webkit, firefox } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIST_DIR = path.resolve(process.env.ACQ_E2E_DIST_DIR || process.env.DIST_DIR || path.join(ROOT, "dist"));
const OUT_FILE = path.resolve(process.env.ACQ_E2E_OUT || path.join(os.tmpdir(), "tenno-acq-e2e", "matrix.json"));
const SHOTS_DIR = path.resolve(process.env.ACQ_E2E_SHOTS || path.join(path.dirname(OUT_FILE), "screenshots"));
const CATALOG_DOSSIER_TIMEOUT = 15_000;
const CITRINE_BLUEPRINT = "/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint";
const CITRINE = "/Lotus/Powersuits/Geode/Geode";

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
    ".avif": "image/avif",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".wasm": "application/wasm",
};

export const FIXTURE_EPOCH = Date.UTC(2026, 11, 24, 12);
const fixtureTime = (hours = 0) => new Date(FIXTURE_EPOCH + hours * 3600_000).toISOString();
export const SYNTHETIC_WORLD_STATE = {
    timestamp: fixtureTime(),
    voidTrader: {
        id: "baro-e2e",
        character: "Baro Ki'Teer",
        location: "Kronia Relay (Saturn)",
        active: true,
        activation: fixtureTime(-1),
        expiry: fixtureTime(24),
        inventory: [],
    },
    vaultTrader: {
        id: "varzia-e2e",
        character: "Varzia",
        location: "Maroo's Bazaar (Mars)",
        active: true,
        activation: fixtureTime(-1),
        expiry: fixtureTime(24 * 14),
        // Synthetic active rotation: verify the same vaulted record can be offered by Varzia.
        inventory: [{ item: "Lith E2 Relic" }],
    },
    dailyDeals: [],
    steelPath: {
        currentReward: { name: "Umbra Forma Blueprint", cost: 150 },
        activation: fixtureTime(-24),
        expiry: fixtureTime(24 * 5),
        remaining: "5d",
        rotation: [],
        evergreens: [],
    },
    duviriCycle: { id: "duviri-e2e", state: "sorrow", expiry: fixtureTime(1), choices: [] },
    archonHunt: { id: "archon-e2e", boss: "Archon Amar", faction: "Narmer", expiry: fixtureTime(24), missions: [] },
    alerts: [],
    invasions: [],
    fissures: [],
    events: [],
    syndicateMissions: [],
    nightwave: { active: true, season: 16, activeChallenges: [] },
};
export const SYNTHETIC_OFFICIAL_STATE = {
    Time: FIXTURE_EPOCH / 1000, Alerts: [], Goals: [], Invasions: [], ActiveMissions: [], VoidTraders: [], SyndicateMissions: [],
};

export async function startDistServer(distDir, { compressCode = false } = {}) {
    const indexPath = path.join(distDir, "index.html");
    assert(fs.existsSync(indexPath), `No built index.html at ${indexPath}; set the dist directory to an existing candidate build.`);
    const buildSha = fs.readFileSync(indexPath, "utf8").match(/<meta\s+name="wfpt-build-id"\s+content="([^"<>]+)"/i)?.[1];
    assert(buildSha && !buildSha.startsWith("__"), `Missing emitted wfpt-build-id in ${indexPath}`);
    const compressed = new Map();
    if (compressCode) {
        for (const entry of fs.readdirSync(path.join(distDir, "assets"), { withFileTypes: true })) {
            if (!entry.isFile() || !/\.(js|css)$/.test(entry.name)) continue;
            const relative = `assets/${entry.name}`;
            compressed.set(relative, gzipSync(fs.readFileSync(path.join(distDir, relative))));
        }
    }

    const server = http.createServer((req, res) => {
        let pathname;
        try {
            pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
        } catch {
            res.writeHead(400).end("Invalid path");
            return;
        }
        const subpath = "/Tenno-Hub/";
        const rel = pathname.startsWith(subpath) ? pathname.slice(subpath.length) : pathname.slice(1);
        const file = path.resolve(distDir, rel || "index.html");
        const relative = path.relative(distDir, file);
        if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
            || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
            res.writeHead(404).end("Not found");
            return;
        }
        const ext = path.extname(file);
        res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
        const encoded = compressed.get(rel);
        if (encoded) {
            res.setHeader("Vary", "Accept-Encoding");
            if (/\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
                res.setHeader("Content-Encoding", "gzip");
                res.setHeader("Content-Length", encoded.byteLength);
                res.end(encoded);
                return;
            }
        }
        if (ext === ".gz") res.setHeader("Content-Encoding", "gzip");
        fs.createReadStream(file).on("error", (error) => res.destroy(error)).pipe(res);
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    // Set the actual version query up front, rather than racing the built HTML's redirect.
    const base = `${origin}/Tenno-Hub/?version=${encodeURIComponent(buildSha)}`;
    return { server, origin, base, buildSha };
}

export function acquisitionBucketKey(catalogId) {
    // The production wire protocol partitions the exact canonical ID with FNV-1a.
    let hash = 2166136261;
    for (let i = 0; i < catalogId.length; i++) hash = Math.imul(hash ^ catalogId.charCodeAt(i), 16777619);
    return String((hash >>> 0) % 256).padStart(3, "0");
}

export function bucketRequestKey(url) {
    return new URL(url).pathname.match(/\/data\/(?:acquisition-fp\/buckets\/(\d+)\.[0-9a-f]{12}|acquisition-buckets\/v1\/(\d+))\.json\.gz$/i)?.slice(1).find(Boolean);
}

export async function openE2eContext(browser, { origin }, vp, theme, { onBlockedRequest, intercept, clock = "playwright" } = {}) {
    // Emulate desktop page zoom geometry: half the CSS viewport and double physical pixels per CSS pixel at 200%.
    // This is not browser-chrome zoom or pinch zoom. No content styles or state change.
    const scale = (vp.zoomPercent ?? 100) / 100;
    const context = await browser.newContext({
        viewport: { width: vp.width / scale, height: vp.height / scale },
        hasTouch: vp.mobile,
        isMobile: vp.mobile && browser.browserType().name() !== "firefox",
        deviceScaleFactor: scale,
        colorScheme: theme,
        locale: "en-US",
        timezoneId: "UTC",
        reducedMotion: "reduce",
        serviceWorkers: "block",
        storageState: { cookies: [], origins: [{ origin, localStorage: [{ name: "wft_theme_v1", value: theme }] }] },
    });
    await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin) {
            if (intercept && await intercept(route, url)) return;
            return route.continue();
        }
        if (url.hostname === "api.warframestat.us" && /^\/pc\/?$/.test(url.pathname)) {
            return route.fulfill({ json: SYNTHETIC_WORLD_STATE, headers: { "access-control-allow-origin": "*" } });
        }
        if (url.hostname === "api.warframestat.us" && /^\/wfinfo\/prices\/?$/.test(url.pathname)) {
            return route.fulfill({ json: [], headers: { "access-control-allow-origin": "*" } });
        }
        if (/^api(?:-[a-z0-9]+)?\.warframe\.com$/i.test(url.hostname) && url.pathname === "/cdn/worldState.php") {
            return route.fulfill({ json: SYNTHETIC_OFFICIAL_STATE, headers: { "access-control-allow-origin": "*" } });
        }
        if (["about:", "blob:", "data:"].includes(url.protocol)) return route.continue();
        onBlockedRequest?.(url);
        return route.abort("blockedbyclient");
    });
    const page = await context.newPage();
    if (clock === "date-only") {
        // Keep fixture dates deterministic without observing synthetic timer ticks as paints.
        await page.addInitScript((epoch) => {
            const NativeDate = globalThis.Date;
            const now = () => epoch;
            globalThis.Date = new Proxy(NativeDate, {
                apply: () => new NativeDate(epoch).toString(),
                construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [epoch], newTarget),
                get: (target, key, receiver) => key === "now" ? now : Reflect.get(target, key, receiver),
            });
        }, FIXTURE_EPOCH);
    } else {
        await page.clock.setFixedTime(FIXTURE_EPOCH);
    }
    page.setDefaultTimeout(CATALOG_DOSSIER_TIMEOUT);
    return { context, page };
}

export function dossierHash(kind, id) {
    return `#search-detail?${new URLSearchParams({ kind, id })}`;
}

export async function waitForDossier(page, title) {
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await dialog.getByRole("heading", { level: 1, name: title, exact: true }).waitFor({ state: "visible" });
    return dialog;
}

export const HOW_TO_GET_TAB = /^How to Get(?:\s+[\d,]+)?$/;

export async function getHowToGetPanel(dialog) {
    const tab = dialog.getByRole("tab", { name: HOW_TO_GET_TAB });
    await tab.waitFor({ state: "visible" });
    if ((await tab.getAttribute("aria-selected")) !== "true") {
        await tab.click();
        await dialog.locator('[role="tab"][aria-selected="true"]').filter({ hasText: HOW_TO_GET_TAB }).waitFor({ state: "visible" });
    }
    assert.equal(await tab.getAttribute("aria-selected"), "true", "How to Get tab did not activate");
    const panel = dialog.getByRole("tabpanel");
    await panel.waitFor({ state: "visible" });
    await panel.getByText(/^Loading acquisition methods/).waitFor({ state: "hidden" });
    return panel;
}

// Shared with the exhaustive manifest. Its per-ID receipts do not use the named functional cases below.
export async function assertReleaseDossierLayout(dialog, vp, buildSha) {
    await dialog.page().evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const layout = await dialog.evaluate(root => {
        const html = document.documentElement;
        const bounds = root.getBoundingClientRect();
        // The page can look contained while content is clipped inside the dossier's scrollports.
        const panel = root.querySelector('[role="tabpanel"]:not([hidden])');
        const surfaces = new Set([root, ...root.querySelectorAll("header, section, article")]);
        for (let host = panel; host && host !== root; host = host.parentElement) surfaces.add(host);
        const overflowing = [...surfaces].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1
            && !(!el.contains(panel) && el.querySelector("table") && /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)))
            .map(el => el.getAttribute("aria-label") || el.id || el.tagName);
        return {
            width: innerWidth, height: innerHeight, devicePixelRatio, visualScale: visualViewport?.scale,
            touchPoints: navigator.maxTouchPoints, hasTouch: navigator.maxTouchPoints > 0 || "ontouchstart" in window,
            coarsePointer: matchMedia("(pointer: coarse)").matches,
            theme: html.classList.contains("theme-light") ? "light" : html.classList.contains("theme-dark") ? "dark" : null,
            colorScheme: getComputedStyle(html).colorScheme,
            buildSha: document.querySelector('meta[name="wfpt-build-id"]')?.content,
            rootWidth: html.clientWidth, rootContentWidth: html.scrollWidth,
            dialogLeft: bounds.left, dialogRight: bounds.right, overflowing,
        };
    });
    const scale = vp.zoomPercent / 100;
    assert.deepEqual([layout.width, layout.height, layout.devicePixelRatio], [vp.width / scale, vp.height / scale, scale],
        "Dossier rendered at the wrong viewport or zoom geometry");
    assert(Math.abs(layout.visualScale - 1) < 0.01, "The visual viewport zoomed to hide a layout failure");
    assert.equal(layout.coarsePointer, vp.mobile, "Dossier rendered with the wrong pointer mode");
    assert.equal(layout.hasTouch, vp.mobile, "Dossier rendered with the wrong touch capability");
    assert.equal(layout.theme, vp.theme, "Dossier rendered in the wrong app theme");
    assert.equal(layout.colorScheme, vp.theme, "Native controls use the wrong color scheme");
    assert.equal(layout.buildSha, buildSha, "Dossier rendered from the wrong build");
    assert(layout.rootContentWidth <= layout.rootWidth + 1 && layout.dialogLeft >= -1 && layout.dialogRight <= layout.rootWidth + 1,
        `Dossier horizontal overflow: ${JSON.stringify(layout)}`);
    assert.deepEqual(layout.overflowing, [], "Horizontal overflow inside the dossier");
    return layout;
}

export async function assertDossierTouchTargets(scope) {
    const { count, undersized } = await scope.locator("button, summary, select, a[href], input, textarea, [role=button]")
        .filter({ visible: true }).evaluateAll(controls => {
            let count = 0;
            const undersized = [];
            for (const control of controls) {
                if (control.matches(":disabled, [aria-disabled=true]")) continue;
                // The associated label is itself a tap target for native checkboxes/radios.
                const targets = control.matches('input[type=checkbox], input[type=radio]') ? [control, ...control.labels] : [control];
                const boxes = targets.map(el => el.getBoundingClientRect());
                count++;
                if (boxes.some(({ width, height }) => width >= 44 && height >= 44)) continue;
                undersized.push({
                    control: control.getAttribute("aria-label") || control.textContent?.trim() || control.getAttribute("placeholder") || control.tagName,
                    boxes: boxes.map(({ width, height }) => ({ width, height })),
                });
            }
            return { count, undersized };
        });
    assert(count > 0, "No visible controls to verify in the touch surface");
    assert(!undersized.length, `${undersized.length} touch controls below 44×44 CSS px: ${JSON.stringify(undersized.slice(0, 5))}`);
    return count;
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

async function inspectLinks(dialog, label) {
    const links = await dialog.locator("a[href]").evaluateAll((anchors) => anchors.map((a) => ({
        text: (a.textContent || "").trim(),
        href: a.getAttribute("href") || "",
    })));
    const badRepoLinks = links.filter((l) => /github\.com\/Appl3Tree\/Tenno-Hub/i.test(l.href));
    const mislabeledPatchNotes = links.filter((l) => /warframe\.com\/.*patch-notes/i.test(l.href) && /^Wiki$/i.test(l.text));
    const mislabeledWikiAsOfficial = links.filter(
        (l) => /(?:wiki\.warframe\.com|warframe\.fandom\.com)/i.test(l.href) && /Official (?:Warframe News|Patch Notes)/i.test(l.text),
    );
    const blogLinks = links.filter((l) => /warplantool\.com|warframe-tracker\.com|timesaver\.gg|gamers\.wiki|destructoid\.com|primagames\.com|shacknews\.com|gamesfuze\.com|gosunoob\.com|warframe\.today|orokinarchives\.com/i.test(l.href));
    if (badRepoLinks.length || mislabeledPatchNotes.length || mislabeledWikiAsOfficial.length || blogLinks.length) {
        throw new Error(
            `[${label}] Invalid evidence links detected: badRepo=${JSON.stringify(badRepoLinks)} mislabeledPatch=${JSON.stringify(mislabeledPatchNotes)} mislabeledWiki=${JSON.stringify(mislabeledWikiAsOfficial)} blogs=${JSON.stringify(blogLinks)}`,
        );
    }
    return links;
}

async function activate(locator, mobile) {
    if (mobile) await locator.tap();
    else await locator.click();
}

async function openAcquisition(page, base, kind, id, title) {
    await page.goto(`${base}${dossierHash(kind, id)}`, { waitUntil: "domcontentloaded" });
    const dialog = await waitForDossier(page, title);
    const panel = await getHowToGetPanel(dialog);
    return { dialog, panel };
}

function routeWithMetric(panel, metric) {
    return panel.locator("details > summary").filter({ has: panel.page().getByText(metric, { exact: true }) });
}

async function runConfig(engineName, launcher, dist, vp, theme, captureShots) {
    const browser = await launcher.launch({ headless: true });
    const tag = `${engineName}-${vp.name}-${theme}`;
    const checks = [];
    let consoleErrors = 0;
    const consoleErrorTexts = [];
    let pageErrors = 0;
    let unexpectedExternalRequests = 0;

    try {
        const { base } = dist;
        const { page } = await openE2eContext(browser, dist, vp, theme, {
            onBlockedRequest: () => { unexpectedExternalRequests += 1; },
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
        const judgement = await openAcquisition(page, base, "item", "/Lotus/Types/Items/MiscItems/KelaArenaToken", "Judgement Points");
        for (const arena of [/\bNakki\b/i, /\bYam\b/i, /\bVodyanoi\b/i]) {
            const row = judgement.panel.locator("details > summary").filter({ hasText: arena });
            await row.waitFor({ state: "visible" });
            if (!/Nakki/.test(arena.source)) {
                await activate(row, vp.mobile);
                await row.locator("..").getByText(/Entry threshold:.*(?:not consumed|held)/i).waitFor({ state: "visible" });
            }
        }
        assert.doesNotMatch(await judgement.panel.innerText(), /Special Gameplay/i);
        await inspectLinks(judgement.dialog, `${tag}:judgement-points`);
        const jpDims = await checkNoHorizontalOverflow(page, `${tag}:judgement-points`);
        if (captureShots) await page.screenshot({ path: path.join(SHOTS_DIR, `${tag}-judgement-points.png`) });
        checks.push({ id: "judgement_points", ok: true, dims: jpDims });

        // 2. Citrine Blueprint — Tyana Pass 8.62% + Otak 500/500 + official/Wiki conflict disclosure
        const citrineBp = await openAcquisition(page, base, "item", CITRINE_BLUEPRINT, "Citrine Blueprint");
        const tyana = routeWithMetric(citrineBp.panel, "8.62% · of reward table").filter({ hasText: /Tyana Pass/i });
        await tyana.waitFor({ state: "visible" });
        await activate(tyana, vp.mobile);
        await tyana.locator("..").getByText(/9\.30%.*8\.62%/s).waitFor({ state: "visible" });
        const otak = citrineBp.panel.locator("details > summary").filter({ hasText: /Buy from Otak/i });
        await activate(otak, vp.mobile);
        for (const crystal of ["Belric", "Rania"]) {
            await otak.locator("..").getByText(new RegExp(`^Price: 500 ${crystal} Crystal Fragments? per purchase$`, "i")).waitFor({ state: "visible" });
        }
        await inspectLinks(citrineBp.dialog, `${tag}:citrine-blueprint`);
        const citrineDims = await checkNoHorizontalOverflow(page, `${tag}:citrine-blueprint`);
        if (captureShots) await page.screenshot({ path: path.join(SHOTS_DIR, `${tag}-citrine-blueprint.png`) });
        checks.push({ id: "citrine_blueprint", ok: true, dims: citrineDims });

        // 3. Finished Citrine — Foundry recipe + 325p standalone Market + 740p Crystal Bastion Collection
        const citrine = await openAcquisition(page, base, "item", CITRINE, "Citrine");
        await citrine.panel.getByRole("heading", { name: "Foundry crafting", exact: true }).waitFor({ state: "visible" });
        await citrine.panel.getByRole("heading", { name: /^Market \/ Platinum purchase · / }).waitFor({ state: "visible" });
        const standalone = routeWithMetric(citrine.panel, "325 Platinum");
        await activate(standalone, vp.mobile);
        await standalone.locator("..").getByText("Price: 325 Platinum per purchase", { exact: true }).waitFor({ state: "visible" });
        const bundle = routeWithMetric(citrine.panel, "740 Platinum");
        await activate(bundle, vp.mobile);
        const bundleDetails = bundle.locator("..");
        await bundleDetails.getByText("Price: 740 Platinum per purchase", { exact: true }).waitFor({ state: "visible" });
        await bundleDetails.getByText(/Crystal Bastion Collection/).filter({ visible: true }).first().waitFor({ state: "visible" });
        await inspectLinks(citrine.dialog, `${tag}:citrine-finished`);
        checks.push({ id: "citrine_finished", ok: true });

        // 4. Belric Crystal Fragment — Normal & Steel Path Tyana Pass yields
        const belric = await openAcquisition(page, base, "item", "/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal", "Belric Crystal Fragment");
        for (const difficulty of ["Normal", "Steel Path"]) {
            await belric.panel.locator("details > summary").filter({ hasText: new RegExp(`Tyana Pass.*${difficulty}`, "is") })
                .first().waitFor({ state: "visible" });
        }
        checks.push({ id: "belric_crystal_fragment", ok: true });

        // 5. Long route list expansion (Orokin Cell) + accessible toggle
        const cell = await openAcquisition(page, base, "item", "/Lotus/Types/Items/MiscItems/OrokinCell", "Orokin Cell");
        const routes = cell.panel.locator("details > summary").filter({ visible: true });
        await routes.filter({ hasText: /Saturn|Ceres/i }).first().waitFor({ state: "visible" });
        const beforeCount = await routes.count();
        const showAll = cell.panel.getByRole("button", { name: /^Show all [\d,]+ methods$/ });
        await activate(showAll, vp.mobile);
        const showFewer = cell.panel.getByRole("button", { name: "Show fewer methods", exact: true });
        await showFewer.waitFor({ state: "visible" });
        assert.equal(await showFewer.getAttribute("aria-expanded"), "true");
        assert(await routes.count() > beforeCount, "Expanding Orokin Cell did not expose additional route rows");
        await checkNoHorizontalOverflow(page, `${tag}:orokin-cell-expanded`);
        checks.push({ id: "long_list_expansion", ok: true });

        // 6. Fail Citrine's exact Blueprint bucket, not its finished-item bucket. Visible partial data must survive retry.
        if (engineName === "chromium") {
            const targetBucket = acquisitionBucketKey(`items:${CITRINE_BLUEPRINT}`);
            let failures = 0;
            const { context: freshContext, page: retryPage } = await openE2eContext(browser, dist, vp, theme, {
                intercept: async (route, url) => {
                    if (failures || bucketRequestKey(url) !== targetBucket) return false;
                    failures++;
                    await route.fulfill({ status: 503, contentType: "text/plain", body: "Simulated Blueprint bucket failure" });
                    return true;
                },
            });
            try {
                const { panel } = await openAcquisition(retryPage, base, "item", CITRINE, "Citrine");
                const alert = panel.getByRole("alert").filter({ hasText: /Some blueprint acquisition methods failed to load/i });
                await alert.waitFor({ state: "visible" });
                assert.equal(failures, 1, "Fault injection never hit the exact Blueprint bucket");
                await panel.getByRole("heading", { name: "Foundry crafting", exact: true }).waitFor({ state: "visible" });
                await routeWithMetric(panel, "325 Platinum").waitFor({ state: "visible" });
                await activate(alert.getByRole("button", { name: "Retry", exact: true }), vp.mobile);
                await routeWithMetric(panel, "8.62% · of reward table").filter({ hasText: /Tyana Pass/i }).waitFor({ state: "visible" });
                await panel.getByRole("alert").waitFor({ state: "hidden" });
            } finally {
                await freshContext.close();
            }
            checks.push({ id: "partial_failure_retry_recovery", ok: true });
        }

        // 7. 320px narrow reflow check on Chromium
        if (engineName === "chromium" && vp.mobile) {
            await page.setViewportSize({ width: 320, height: 640 });
            const narrow = await openAcquisition(page, base, "item", CITRINE_BLUEPRINT, "Citrine Blueprint");
            await routeWithMetric(narrow.panel, "8.62% · of reward table").filter({ hasText: /Tyana Pass/i }).waitFor({ state: "visible" });
            const narrowDims = await checkNoHorizontalOverflow(page, `${tag}:320px-reflow`);
            if (captureShots) await page.screenshot({ path: path.join(SHOTS_DIR, `${tag}-320px-citrine.png`) });
            checks.push({ id: "reflow_320px", ok: true, dims: narrowDims });
        }

        // 8. Live re-audit examples and the recovered Update 37 Galvanized Steel
        const liveReauditExamples = [
            {
                id: "primed_blunderbuss",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert",
                title: "Primed Blunderbuss",
                archive: true,
                mustMatch: [/Release Status Unverified/i, /held out of playable catalog until confirmed/i],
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
                archive: true,
                mustMatch: [/Release Status Unverified/i],
                mustNotMatch: [/Iron Wake/i, /Flawed Mod Variant/i, /warframe\.market/i],
            },
            {
                id: "primed_fast_deflection",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldRechargeRateModExpert",
                title: "Primed Fast Deflection",
                archive: true,
                mustMatch: [/Release Status Unverified/i],
                mustNotMatch: [/Iron Wake/i, /Flawed Mod Variant/i, /warframe\.market/i],
            },
            {
                id: "primed_electrified_barrel",
                kind: "mod",
                path: "/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponElectricityDamageModExpert",
                title: "Primed Electrified Barrel",
                archive: true,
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
            await page.goto(`${base}${dossierHash(ex.kind, ex.path)}`, { waitUntil: "domcontentloaded" });
            const dialog = await waitForDossier(page, ex.title);
            let panel = dialog;
            if (ex.archive) {
                await dialog.getByTestId("non-playable-record-banner").waitFor({ state: "visible" });
                assert.equal(await dialog.getByRole("tab", { name: HOW_TO_GET_TAB, includeHidden: true }).count(), 0, `${ex.title} exposed acquisition`);
                assert.equal(await dialog.getByRole("button", { name: /Mark Owned|Increase owned|Pin Goal|Build Planner/i, includeHidden: true }).count(), 0, `${ex.title} exposed a collection action`);
            } else {
                panel = await getHowToGetPanel(dialog);
                const text = await panel.innerText();
                if (ex.mustMatch.some(re => !re.test(text))) {
                    // Workbench rows move source conditions and evidence into native disclosures.
                    for (const row of await panel.locator("details > summary").all()) {
                        if (await row.isVisible() && await row.locator("..").getAttribute("open") === null) await activate(row, vp.mobile);
                    }
                }
            }
            const text = await panel.innerText();
            for (const re of ex.mustMatch) {
                assert.match(text, re, `[${tag}:${ex.id}] Missing ${re} in ${text.slice(0, 600)}`);
            }
            const links = await inspectLinks(dialog, `${tag}:${ex.id}`);
            const allPanelText = await panel.textContent();
            for (const re of ex.mustNotMatch) {
                assert(!(re.test(text) || re.test(allPanelText) || links.some(link => re.test(link.href))),
                    `[${tag}:${ex.id}] Forbidden stale text/link matched ${re}`);
            }
            const dims = await checkNoHorizontalOverflow(page, `${tag}:${ex.id}`);
            if (captureShots && ["primed_blunderbuss", "primed_fury", "magnetic_might", "coaction_drift", "adarza_claws", "galvanized_steel"].includes(ex.id)) {
                await page.screenshot({ path: path.join(SHOTS_DIR, `${tag}-${ex.id}.png`) });
            }
            checks.push({ id: `reaudit_${ex.id}`, ok: true, dims });
        }

        // 9. Codex search excludes the archive and still includes a released control record.
        const main = page.getByRole("main");
        await page.goto(`${base}#/codex?q=Primed%20Blunderbuss`, { waitUntil: "domcontentloaded" });
        await main.getByText("0 collectibles", { exact: true }).waitFor({ state: "visible" });
        await main.getByText("No collectibles match your current Codex filters", { exact: true }).waitFor({ state: "visible" });
        checks.push({ id: "codex_excludes_primed_blunderbuss", ok: true });

        await page.goto(`${base}#/codex?q=Galvanized%20Steel`, { waitUntil: "domcontentloaded" });
        await main.getByRole("button", { name: /^Inspect Galvanized Steel(?: in Codex Dossier)?$/i }).waitFor({ state: "visible" });
        checks.push({ id: "codex_includes_galvanized_steel", ok: true });

        // 10. Cross-page surfaces (Codex, Inventory, Farming Planner, Relic Planner)
        for (const [hash, title] of [["codex", "Codex"], ["inventory", "Inventory"], ["farming", "Farming Planner"], ["relic-planner", "Relic Planner"]]) {
            await page.goto(`${base}#/${hash}`, { waitUntil: "domcontentloaded" });
            await main.getByRole("heading", { name: title, exact: true }).waitFor({ state: "visible" });
            assert((await main.innerText()).length > 40, `${title} workspace did not render`);
        }
        checks.push({ id: "cross_page_surfaces", ok: true });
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
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    const dist = await startDistServer(DIST_DIR);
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
        assert(matrix.length > 0 && (!allowedEngines || allowedEngines.size === matrix.length), "ACQ_E2E_ENGINES must name chromium, webkit, and/or firefox");
        for (const row of matrix) {
            for (const vp of row.vps) {
                for (const theme of ["dark", "light"]) {
                    const captureShots = row.engine === "chromium";
                    const res = await runConfig(row.engine, row.launcher, dist, vp, theme, captureShots);
                    results.push(res);
                    console.log(`PASS ${res.tag} (${res.checks.length} checks)`);
                }
            }
        }
    } finally {
        await new Promise(resolve => dist.server.close(resolve));
    }
    const report = {
        schemaVersion: 1,
        scope: "Named functional journeys, not exhaustive catalog receipts",
        buildSha: dist.buildSha,
        visualReview: "not performed; automated browser assertions only",
        generatedAtUtc: new Date().toISOString(),
        totalConfigurations: results.length,
        passedConfigurations: results.filter((r) => r.status === "passed").length,
        screenshotsDir: SHOTS_DIR,
        results,
    };
    fs.writeFileSync(OUT_FILE, JSON.stringify(report, null, 2) + "\n", "utf8");
    console.log(`Wrote ${OUT_FILE} (${report.passedConfigurations}/${report.totalConfigurations} passed)`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
    main().catch((err) => {
        console.error(err);
        process.exitCode = 1;
    });
}
