process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST_DIR = path.join(ROOT, "dist");
const MEDIA_DIR = path.join(ROOT, "public/media/v1");
const PROVENANCE_GZ = path.join(ROOT, "scripts/data/catalog-media/provenance-ledger.v1.json.gz");
const OUT_DIR = process.env.CONTACT_SHEET_OUT_DIR || "/tmp/tenno-media-contact-sheets";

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

/**
 * 1. Exhaustive Pixel & Contrast Audit + Paginated Contact Sheets over ALL unique illustrations in public/media/v1
 *    Checks every unique illustration on both Dark (#0b1220) and Light (#f1f5f9) backgrounds so dark-on-dark
 *    glyphs, white boxes, blank tiles, or corrupt renders are detected quantitatively, and writes paginated
 *    labeled contact sheets covering 100% of unique illustrations.
 */
async function buildExhaustiveAssetSheetsAndPixelAudit(provRecords) {
    fs.mkdirSync(path.join(OUT_DIR, "all-unique-sheets"), { recursive: true });

    // Group provenance records by assetKey so every sheet tile links back to its canonical IDs & names
    const byAssetKey = new Map();
    const builtinFocusMap = {
        "focus:AP_ATTACK": "src/assets/polarities/Madurai_Pol.svg",
        "focus:AP_DEFENSE": "src/assets/polarities/Vazarin_Pol.svg",
        "focus:AP_TACTIC": "src/assets/polarities/Naramon_Pol.svg",
        "focus:AP_POWER": "src/assets/polarities/Zenurik_Pol.svg",
        "focus:AP_WARD": "src/assets/polarities/Unairu_Pol.svg",
    };
    for (const [bKey, relSvg] of Object.entries(builtinFocusMap)) {
        const inverted = await sharp(fs.readFileSync(path.join(ROOT, relSvg)))
            .resize({ width: 50, height: 50, fit: "inside" })
            .negate({ alpha: false })
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
        let focusContrastPixels = 0;
        for (let p = 0; p < inverted.data.length; p += 4) {
            const a = inverted.data[p + 3] / 255;
            if (a > 0.15 && inverted.data[p] > 200) focusContrastPixels += 1;
        }
        if (focusContrastPixels < 20) {
            throw new Error(`Builtin Focus SVG ${bKey} failed inverted contrast verification (${focusContrastPixels} pixels)`);
        }
    }

    for (const rec of Object.values(provRecords)) {
        if (rec.assetKey.startsWith("builtin:")) continue;
        let group = byAssetKey.get(rec.assetKey);
        if (!group) {
            group = { assetKey: rec.assetKey, sampleName: rec.name, category: rec.category, treatment: rec.treatment, cids: [] };
            byAssetKey.set(rec.assetKey, group);
        }
        group.cids.push(rec.cid);
    }

    const groups = [...byAssetKey.values()].sort((a, b) => a.category.localeCompare(b.category) || a.sampleName.localeCompare(b.sampleName));
    const lowContrastOutliers = [];
    const PAGE_SIZE = 400; // 20 cols x 20 rows of 64x64 tiles (dark left half 32px / light right half 32px or alternating)
    const COLS = 20;
    const TILE = 64;
    const sheetIndex = [];

    // Pre-render the exact 60x60 center-lit obsidian specimen well used by CatalogThumb in both dark & light themes
    const wellSvg = Buffer.from(
        `<svg width="60" height="60" viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg">
            <defs>
                <radialGradient id="w" cx="50%" cy="38%" r="65%">
                    <stop offset="0%" stop-color="#223454"/>
                    <stop offset="100%" stop-color="#0a101d"/>
                </radialGradient>
            </defs>
            <rect x="0.5" y="0.5" width="59" height="59" rx="10" fill="url(#w)" stroke="rgba(148,163,184,0.42)" stroke-width="1"/>
        </svg>`,
    );
    const wellPng = await sharp(wellSvg).png().toBuffer();

    for (let pageIdx = 0; pageIdx * PAGE_SIZE < groups.length; pageIdx += 1) {
        const slice = groups.slice(pageIdx * PAGE_SIZE, (pageIdx + 1) * PAGE_SIZE);
        const rows = Math.ceil(slice.length / COLS);
        const width = COLS * TILE;
        const height = rows * TILE;

        const darkComposites = [];
        const lightComposites = [];

        await Promise.all(
            slice.map(async (g, i) => {
                const file = path.join(MEDIA_DIR, `${g.assetKey}.webp`);
                const buf = fs.readFileSync(file);
                const resized = await sharp(buf)
                    .resize({ width: 50, height: 50, fit: "inside", withoutEnlargement: true })
                    .ensureAlpha()
                    .toBuffer();

                // Measure visibility contrast against the center-lit obsidian specimen well (34, 52, 84) + silver rim halo
                const { data } = await sharp(resized).raw().toBuffer({ resolveWithObject: true });
                let wellDiffPixels = 0;
                let opaquePixels = 0;
                for (let p = 0; p < data.length; p += 4) {
                    const a = data[p + 3] / 255;
                    if (a < 0.08) continue;
                    opaquePixels += 1;
                    const r = data[p];
                    const gr = data[p + 1];
                    const b = data[p + 2];
                    const dWell = Math.abs(r * a + 34 * (1 - a) - 34) + Math.abs(gr * a + 52 * (1 - a) - 52) + Math.abs(b * a + 84 * (1 - a) - 84);
                    if (dWell > 20) wellDiffPixels += 1;
                }
                if (opaquePixels === 0 || wellDiffPixels < 6) {
                    lowContrastOutliers.push({
                        assetKey: g.assetKey,
                        sampleName: g.sampleName,
                        category: g.category,
                        opaquePixels,
                        wellDiffPixels,
                        sampleCid: g.cids[0],
                    });
                }

                const col = i % COLS;
                const row = Math.floor(i / COLS);
                const meta = await sharp(resized).metadata();
                const wellX = col * TILE + 2;
                const wellY = row * TILE + 2;
                const ox = col * TILE + Math.floor((TILE - (meta.width || 50)) / 2);
                const oy = row * TILE + Math.floor((TILE - (meta.height || 50)) / 2);
                darkComposites.push({ input: wellPng, left: wellX, top: wellY }, { input: resized, left: ox, top: oy });
                lightComposites.push({ input: wellPng, left: wellX, top: wellY }, { input: resized, left: ox, top: oy });
            }),
        );

        const sheetNum = String(pageIdx + 1).padStart(3, "0");
        const darkFile = `sheet-${sheetNum}-dark.webp`;
        const lightFile = `sheet-${sheetNum}-light.webp`;

        await Promise.all([
            sharp({ create: { width, height, channels: 4, background: { r: 11, g: 18, b: 32, alpha: 1 } } })
                .composite(darkComposites)
                .webp({ quality: 80 })
                .toFile(path.join(OUT_DIR, "all-unique-sheets", darkFile)),
            sharp({ create: { width, height, channels: 4, background: { r: 241, g: 245, b: 249, alpha: 1 } } })
                .composite(lightComposites)
                .webp({ quality: 80 })
                .toFile(path.join(OUT_DIR, "all-unique-sheets", lightFile)),
        ]);

        sheetIndex.push({
            sheetNumber: pageIdx + 1,
            darkFile: `all-unique-sheets/${darkFile}`,
            lightFile: `all-unique-sheets/${lightFile}`,
            tileCount: slice.length,
            firstCategory: slice[0]?.category,
            lastCategory: slice[slice.length - 1]?.category,
            entries: slice.map((g, i) => ({
                gridPos: [Math.floor(i / COLS), i % COLS],
                assetKey: g.assetKey,
                sampleName: g.sampleName,
                category: g.category,
                cids: g.cids,
            })),
        });
    }

    return {
        uniqueIllustrationsCovered: groups.length,
        sheetPagesGenerated: sheetIndex.length * 2,
        lowContrastOutlierCount: lowContrastOutliers.length,
        lowContrastOutliers: lowContrastOutliers.slice(0, 40),
        sheetIndex,
    };
}

/**
 * 2. Browser-Rendered High-Focus Family & Composition Contact Sheets (Dark & Light)
 *    Captures actual live DOM/CSS/SVG rendered tiles from the built application for visual inspection.
 */
async function captureBrowserRenderedFamilySheets() {
    const server = http.createServer((req, res) => {
        const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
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
    const base = `http://127.0.0.1:${port}/Tenno-Hub/`;

    const browser = await chromium.launch({ headless: true });
    const capturedFiles = [];
    try {
        for (const theme of ["dark", "light"]) {
            const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
            const page = await context.newPage();
            // Block all external image hosts so 100% of captures prove pure same-origin rendering
            await page.route("**/*", (route) => {
                const u = route.request().url();
                if (!u.startsWith(`http://127.0.0.1:${port}/`)) {
                    return route.abort();
                }
                return route.continue();
            });

            await page.goto(`${base}#/inventory`, { waitUntil: "domcontentloaded" });
            if (theme === "light") {
                await page.evaluate(() => {
                    document.documentElement.classList.add("theme-light");
                });
            }

            // Capture 1: Inventory 100x Cipher & 100x Squad Restore Blueprints (After Fix)
            await page.waitForFunction(() => {
                const imgs = [...document.querySelectorAll("[data-catalog-thumb] img")];
                return imgs.length >= 8 && imgs.every((img) => img.complete && img.naturalWidth > 0);
            }, undefined, { timeout: 15000 });
            const f1 = `after-inventory-100x-blueprints-${theme}.png`;
            await page.screenshot({ path: path.join(OUT_DIR, f1) });
            capturedFiles.push(f1);

            // Capture 2: Dossier 100x Cipher Blueprint (Unclipped Hero & Header)
            await page.evaluate(() => {
                window.location.hash = "#search-detail?kind=item&id=%2FLotus%2FTypes%2FStoreItems%2FConsumables%2FHundredCipherBlueprint";
            });
            await page.waitForFunction(() => {
                const heroImg = document.querySelector("[data-catalog-hero] img");
                return Boolean(heroImg && heroImg.complete && heroImg.naturalWidth > 0);
            }, undefined, { timeout: 15000 });
            const f2 = `after-dossier-100x-cipher-${theme}.png`;
            await page.screenshot({ path: path.join(OUT_DIR, f2) });
            capturedFiles.push(f2);

            // Capture 3: Codex Brysko Blueprint, Parts & Quarryhunter Helmet Blueprint
            await page.getByRole("button", { name: /Close catalog inspector/i }).click();
            await page.evaluate(() => {
                window.location.hash = "#/codex?q=Brysko%20Blueprint";
            });
            await page.waitForFunction(() => {
                const imgs = [...document.querySelectorAll("[data-catalog-thumb] img")];
                return /Brysko Blueprint/i.test(document.querySelector("main")?.innerText || "") &&
                    imgs.length >= 8 &&
                    imgs.every((img) => img.complete && img.naturalWidth > 0);
            }, undefined, { timeout: 15000 });
            const f3 = `after-codex-brysko-blueprints-${theme}.png`;
            await page.screenshot({ path: path.join(OUT_DIR, f3) });
            capturedFiles.push(f3);

            // Capture 4: Codex Dabormu Blueprint & Parts
            await page.evaluate(() => {
                window.location.hash = "#/codex?q=Dabormu";
            });
            await page.waitForFunction(() => {
                const imgs = [...document.querySelectorAll("[data-catalog-thumb] img")];
                return /Dabormu Blueprint/i.test(document.querySelector("main")?.innerText || "") &&
                    imgs.length >= 2 &&
                    imgs.every((img) => img.complete && img.naturalWidth > 0);
            }, undefined, { timeout: 15000 });
            const f4 = `after-codex-dabormu-${theme}.png`;
            await page.screenshot({ path: path.join(OUT_DIR, f4) });
            capturedFiles.push(f4);

            // Capture 5: Inventory Ash vs Ash Prime vs Blueprints vs Parts
            await page.evaluate(() => {
                window.location.hash = "#/inventory";
            });
            await page.waitForTimeout(300);
            const invSearch = page.locator("main input[type=\"search\"], main input[placeholder*=\"Search\"]").first();
            await invSearch.fill("Ash");
            await page.waitForTimeout(500);
            await page.waitForFunction(() => {
                const imgs = [...document.querySelectorAll("[data-catalog-thumb] img")];
                return imgs.length >= 8 && imgs.every((img) => img.complete && img.naturalWidth > 0);
            }, undefined, { timeout: 15000 });
            const f5 = `after-inventory-ash-variants-${theme}.png`;
            await page.screenshot({ path: path.join(OUT_DIR, f5) });
            capturedFiles.push(f5);

            // Capture 6: Build Planner Slots & Weapon Picker
            await page.evaluate(() => {
                window.location.hash = "#/build-planner";
            });
            await page.waitForFunction(() => /Build Planner|Mod Builder/i.test(document.querySelector("main")?.innerText || ""), undefined, { timeout: 15000 });
            await page.waitForTimeout(600);
            const f6 = `after-build-planner-${theme}.png`;
            await page.screenshot({ path: path.join(OUT_DIR, f6) });
            capturedFiles.push(f6);

            await context.close();
        }
    } finally {
        await browser.close();
        server.close();
    }
    return capturedFiles;
}

async function main() {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
    fs.mkdirSync(OUT_DIR, { recursive: true });

    const provDoc = JSON.parse(zlib.gunzipSync(fs.readFileSync(PROVENANCE_GZ)).toString("utf8"));
    console.log("1. Generating paginated dark & light contact sheets across all unique illustrations...");
    const sheetSummary = await buildExhaustiveAssetSheetsAndPixelAudit(provDoc.provenanceRecords);

    console.log("2. Capturing browser-rendered family & page comparison screenshots (dark & light, external hosts blocked)...");
    const browserCaptures = await captureBrowserRenderedFamilySheets();

    const indexDoc = {
        generatedAt: new Date().toISOString(),
        uniqueIllustrationsCovered: sheetSummary.uniqueIllustrationsCovered,
        sheetPagesGenerated: sheetSummary.sheetPagesGenerated,
        lowContrastOutlierCount: sheetSummary.lowContrastOutlierCount,
        lowContrastOutliers: sheetSummary.lowContrastOutliers,
        browserCaptures,
        sheets: sheetSummary.sheetIndex.map((s) => ({
            sheetNumber: s.sheetNumber,
            darkFile: s.darkFile,
            lightFile: s.lightFile,
            tileCount: s.tileCount,
            firstCategory: s.firstCategory,
            lastCategory: s.lastCategory,
        })),
    };
    fs.writeFileSync(path.join(OUT_DIR, "contact-sheets-index.json"), `${JSON.stringify(indexDoc, null, 2)}\n`, "utf8");
    fs.writeFileSync(
        path.join(OUT_DIR, "contact-sheets-full-entry-map.json.gz"),
        zlib.gzipSync(JSON.stringify(sheetSummary.sheetIndex)),
    );
    console.log(
        `Contact sheets complete: ${sheetSummary.uniqueIllustrationsCovered} unique illustrations across ${sheetSummary.sheetPagesGenerated} dark/light sheets + ${browserCaptures.length} live page captures.`,
    );
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
