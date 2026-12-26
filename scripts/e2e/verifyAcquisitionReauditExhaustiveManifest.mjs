process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";
import { chromium, webkit } from "playwright";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIST_DIR = path.resolve(process.env.ACQ_MANIFEST_DIST_DIR ?? path.join(ROOT, "dist"));
const OUT_DIR = process.env.ACQ_MANIFEST_OUT_DIR || path.join(ROOT, "docs/product/evidence/browser-manifest");
const SHOTS_DIR = process.env.ACQ_MANIFEST_SHOTS_DIR || "/tmp/tenno-acq-reaudit-manifest-shots";
const SUMMARY_OUT = process.env.ACQ_MANIFEST_SUMMARY_OUT || path.join(ROOT, "docs/product/evidence/acquisition-reaudit-browser-receipts.v2.json");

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

function parseArgs(argv) {
    const args = {
        shardIndex: 0,
        shardCount: 1,
        workers: 4,
        engines: ["chromium", "webkit"],
        viewports: ["desktop", "mobile"],
        mode: "full", // "full" | "priority"
        limit: 0,
        resume: true,
        captureShots: true,
        reconcileOnly: false,
    };
    for (const raw of argv) {
        if (raw.startsWith("--shard=")) {
            const [i, n] = raw.slice("--shard=".length).split("/").map(Number);
            if (Number.isInteger(i) && Number.isInteger(n) && n >= 1 && i >= 0 && i < n) {
                args.shardIndex = i;
                args.shardCount = n;
            }
        } else if (raw.startsWith("--workers=")) {
            args.workers = Math.max(1, Math.min(12, Number(raw.slice("--workers=".length)) || 4));
        } else if (raw.startsWith("--engines=")) {
            args.engines = raw.slice("--engines=".length).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
        } else if (raw.startsWith("--viewports=")) {
            args.viewports = raw.slice("--viewports=".length).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
        } else if (raw.startsWith("--mode=")) {
            args.mode = raw.slice("--mode=".length).trim();
        } else if (raw.startsWith("--limit=")) {
            args.limit = Math.max(0, Number(raw.slice("--limit=".length)) || 0);
        } else if (raw === "--no-resume") {
            args.resume = false;
        } else if (raw === "--no-shots") {
            args.captureShots = false;
        } else if (raw === "--reconcile") {
            args.reconcileOnly = true;
        }
    }
    return args;
}

function sha256File(p) {
    return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

function readJsonGz(p) {
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString("utf8"));
}

async function startDistServer() {
    const fileCache = new Map();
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
        let buf = fileCache.get(filePath);
        if (!buf) {
            buf = fs.readFileSync(filePath);
            if (fileCache.size < 256) fileCache.set(filePath, buf);
        }
        res.end(buf);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    return { server, port, base: `http://127.0.0.1:${port}/Tenno-Hub/` };
}

function buildManifestEntries(mode) {
    const codexIndex = readJsonGz(path.join(ROOT, "public/data/codex-index.v1.auto.json.gz"));
    const dispData = readJsonGz(path.join(ROOT, "public/data/acquisition-dispositions.v1.auto.json.gz")).byCatalogId;
    const routesDoc = readJsonGz(path.join(ROOT, "public/data/acquisition-routes.v2.auto.json.gz"));
    const routesByItem = new Map();
    for (const r of routesDoc.acquisitionRoutes) {
        const list = routesByItem.get(r.rewardItemId) || [];
        list.push(r);
        routesByItem.set(r.rewardItemId, list);
    }
    const routedIds = new Set(routesByItem.keys());
    const verifiedTradableById = new Map();
    const passBPath = path.join(ROOT, "scripts/data/acquisition-reaudit/receipts.v2.json.gz");
    if (fs.existsSync(passBPath)) {
        const passBDoc = readJsonGz(passBPath);
        for (const rec of passBDoc.receipts || []) {
            if (typeof rec?.canonicalId === "string" && typeof rec?.verifiedTradable === "boolean") {
                verifiedTradableById.set(rec.canonicalId, rec.verifiedTradable);
            }
        }
    }

    const manifest = [];
    const seen = new Set();

    const pushRow = (row) => {
        if (seen.has(row.canonicalId)) return;
        seen.add(row.canonicalId);
        manifest.push(row);
    };

    // Priority negative-control & 16 live example rows ALWAYS included first
    const priorityRows = [
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert", kind: "mod", path: "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert", name: "Primed Blunderbuss", negativeNonPlayable: true, expectNotTradable: true, priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Rifle/Expert/SniperReloadDamageModExpert", kind: "mod", path: "/Lotus/Upgrades/Mods/Rifle/Expert/SniperReloadDamageModExpert", name: "Primed Charged Chamber", negativeNonPlayable: true, expectNotTradable: true, priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldRechargeRateModExpert", kind: "mod", path: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarShieldRechargeRateModExpert", name: "Primed Fast Deflection", negativeNonPlayable: true, expectNotTradable: true, priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponElectricityDamageModExpert", kind: "mod", path: "/Lotus/Upgrades/Mods/Archwing/Rifle/Expert/ArchwingWeaponElectricityDamageModExpert", name: "Primed Electrified Barrel", negativeNonPlayable: true, expectNotTradable: true, priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert", kind: "mod", path: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponFireRateModExpert", name: "Primed Fury", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Daily Tribute"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Warframe/Expert/VigorModExpert", kind: "mod", path: "/Lotus/Upgrades/Mods/Warframe/Expert/VigorModExpert", name: "Primed Vigor", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Daily Tribute"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert", kind: "mod", path: "/Lotus/Upgrades/Mods/Warframe/Expert/AvatarKnockdownResistanceModExpert", name: "Primed Sure Footed", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Daily Tribute"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Pistol/DualStat/MagneticCritDamagePistolMod", kind: "mod", path: "/Lotus/Upgrades/Mods/Pistol/DualStat/MagneticCritDamagePistolMod", name: "Magnetic Might", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["The Hex"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModAgility", kind: "mod", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModAgility", name: "Agility Drift", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Agility Test"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCollaboration", kind: "mod", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCollaboration", name: "Coaction Drift", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Collaboration Test"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCunning", kind: "mod", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModCunning", name: "Cunning Drift", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Cunning Test"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModEndurance", kind: "mod", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModEndurance", name: "Endurance Drift", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Endurance Test"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModPower", kind: "mod", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModPower", name: "Power Drift", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Power Test"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModSpeed", kind: "mod", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModSpeed", name: "Speed Drift", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Speed Test"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModStealth", kind: "mod", path: "/Lotus/Upgrades/Mods/OrokinChallenge/OrokinChallengeModStealth", name: "Stealth Drift", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Stealth Test"], priority: true },
        { canonicalId: "items:/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon", kind: "item", path: "/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon", name: "Adarza Claws", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Adarza Kavat"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod", kind: "mod", path: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponCritChanceSPMod", name: "Galvanized Steel", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Vitus Essence"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponHeavyAttackEfficiencySPMod", kind: "mod", path: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponHeavyAttackEfficiencySPMod", name: "Galvanized Reflex", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Vitus Essence"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeStatusChanceSPMod", kind: "mod", path: "/Lotus/Upgrades/Mods/Melee/Expert/WeaponMeleeStatusChanceSPMod", name: "Galvanized Elementalist", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Vitus Essence"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/EmpoweredHeavyMelee/CursedSyndicateEmpoweredHeavyMeleeMod", kind: "mod", path: "/Lotus/Upgrades/EmpoweredHeavyMelee/CursedSyndicateEmpoweredHeavyMeleeMod", name: "Truth's Flame", negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Zorba"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/EmpoweredHeavyMelee/TennokaiBaseMod", kind: "mod", path: "/Lotus/Upgrades/EmpoweredHeavyMelee/TennokaiBaseMod", name: "Mentor's Legacy", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Whispers in the Walls"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModA", kind: "mod", path: "/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModA", name: "Kinbound Hornet Strike", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Constellations"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModB", kind: "mod", path: "/Lotus/Upgrades/Mods/Sets/Alliance/PistolAllianceModB", name: "Kinbound Gunslinger", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Constellations"], priority: true },
        { canonicalId: "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronBarrel", kind: "item", path: "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronBarrel", name: "Snipetron Barrel", negativeNonPlayable: true, expectNotTradable: true, priority: true },
        { canonicalId: "items:/Lotus/Upgrades/CosmeticEnhancers/Defensive/CorrosiveProcResist", kind: "arcane", path: "/Lotus/Upgrades/CosmeticEnhancers/Defensive/CorrosiveProcResist", name: "Arcane Protection", negativeNonPlayable: true, expectNotTradable: true, priority: true },
        { canonicalId: "items:/Lotus/Types/Items/MiscItems/KelaArenaToken", kind: "item", path: "/Lotus/Types/Items/MiscItems/KelaArenaToken", name: "Judgement Points", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Nakki", "Yam", "Vodyanoi"], priority: true },
        { canonicalId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint", kind: "item", path: "/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint", name: "Citrine Blueprint", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Tyana Pass", "Otak"], priority: true },
    ];
    for (const r of priorityRows) pushRow(r);

    if (mode !== "priority") {
        const entries = codexIndex.entries ?? [];
        for (const e of entries) {
            const cid = e.cid || e.catalogId;
            if (!cid || seen.has(cid)) continue;
            const cat = e.cat || e.category || "";
            const kind = e.detailKind || (cat === "arcanes" ? "arcane" : (cat === "mods" || cid.startsWith("mods:")) ? "mod" : "item");
            const rawPath = e.path || cid.replace(/^(?:items|mods|arcanes|rivens):/, "");
            if (!rawPath.startsWith("/Lotus/")) continue;
            const d = dispData[cid];
            const itemRoutes = routesByItem.get(cid) || [];
            const passBTradable = verifiedTradableById.get(cid);
            const allRoutesUntradable = itemRoutes.length > 0 && itemRoutes.every((r) => r.tradeEligibility === "untradable");
            const dispUntradable = Boolean(d?.tradableNote && /untrad|not trad/i.test(d.tradableNote));
            // Built tradable Prime equipment (Warframes, weapons, Archwings, Sentinels — excluding Founders, Exalted, Sentinel weapons, BeastWeapons, and cosmetics)
            // intentionally displays a warframe.market "_set" link because its Blueprints/Parts trade as a set even though the built equipment itself is verifiedTradable=false.
            const isTradablePrimeEquipmentSet = Boolean(
                kind === "item"
                && /\bPrime\b/i.test(e.name || "")
                && !/\bBlueprint\b/i.test(e.name || "")
                && !/(?:Chassis|Helmet|Systems)Component$/i.test(rawPath)
                && !/\/(?:BeastWeapons|SentinelWeapons|PhotoBooth|Skins|Glyphs|AvatarImages|Titles|ShipDecos|Sigils)\//i.test(rawPath)
                && !/PhotoboothTile/i.test(rawPath)
                && !/(?:ExcaliburPrime|SkanaPrime|LatoPrime)$/i.test(rawPath)
                && d?.status !== "inherent"
                && ["warframes", "weapons", "vehicles", "companions"].includes(String(cat).toLowerCase()),
            );
            const expectNotTradable = !isTradablePrimeEquipmentSet && (
                passBTradable === false
                || (passBTradable === undefined && (allRoutesUntradable || dispUntradable))
            );
            pushRow({
                canonicalId: cid,
                kind,
                path: rawPath,
                name: e.name,
                hasRoutes: routedIds.has(cid),
                expectedRouteCount: itemRoutes.length,
                expectedDispositionStatus: d?.status ?? null,
                expectedDispositionLabel: d?.label ?? null,
                negativeNonPlayable: d?.status === "unreleased",
                expectNotTradable,
                priority: false,
            });
        }
    }
    return manifest;
}

async function buildContactSheet(shotPaths, outPath) {
    if (!shotPaths.length) return null;
    const cols = 4;
    const cellW = 480;
    const cellH = 300;
    const rows = Math.ceil(shotPaths.length / cols);
    const composites = [];
    for (let i = 0; i < shotPaths.length; i++) {
        const buf = await sharp(shotPaths[i]).resize(cellW, cellH, { fit: "cover", position: "top" }).png().toBuffer();
        composites.push({
            input: buf,
            left: (i % cols) * cellW,
            top: Math.floor(i / cols) * cellH,
        });
    }
    await sharp({
        create: { width: cols * cellW, height: rows * cellH, channels: 4, background: { r: 15, g: 20, b: 30, alpha: 1 } },
    })
        .composite(composites)
        .png()
        .toFile(outPath);
    return outPath;
}

async function verifyRowOnPage(page, base, row, vp, captureShot, shotOutPath) {
    const targetHash = `#search-detail?kind=${row.kind}&id=${encodeURIComponent(row.path)}`;
    const currentUrl = page.url();
    const prevTitle = currentUrl.startsWith(base)
        ? await page.evaluate(() => (document.querySelector("#search-detail-title")?.textContent || "").trim())
        : "";
    await page.goto(`${base}${targetHash}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(
        ({ expectedName, prev }) => {
            const el = document.querySelector("#search-detail-title");
            if (!el) return false;
            const txt = (el.textContent || "").trim();
            if (!txt || txt === "Dossier not found") return false;
            if (!expectedName) return true;
            const tl = txt.toLowerCase();
            const elow = expectedName.toLowerCase();
            if (tl === elow || tl.includes(elow)) return true;
            return Boolean(prev) && txt !== prev;
        },
        { expectedName: row.name || "", prev: prevTitle },
        { timeout: 2500 },
    ).catch(async () => {
        await page.waitForSelector("#search-detail-title", { timeout: 4000 });
    });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const dialog = page.getByRole("dialog");
    const tab = dialog.getByRole("tab", { name: /How to Get/i }).first();
    if (await tab.count()) {
        if ((await tab.getAttribute("aria-selected")) !== "true") {
            if (vp.mobile) await tab.tap();
            else await tab.click();
        }
        await page.waitForFunction(
            () => {
                const root = document.querySelector('[role="dialog"]') || document.body;
                const t = root.innerText || "";
                return !/Loading acquisition methods/i.test(t) && t.length > 40;
            },
            undefined,
            { timeout: 25000 },
        );
    }

    const disclosure = dialog.locator("details:not([open]) > summary:visible").first();
    while (await disclosure.count()) {
        if (vp.mobile) await disclosure.tap();
        else await disclosure.click();
    }

    const domCheck = await page.evaluate(() => {
        const root = document.querySelector('[role="dialog"]') || document.body;
        const title = (document.querySelector("#search-detail-title")?.textContent || "").trim();
        const bodyText = root.innerText || "";
        const links = [...root.querySelectorAll("a[href]")].map((a) => ({
            text: (a.textContent || "").trim(),
            href: a.getAttribute("href") || "",
        }));
        const hasNonPlayableBanner = Boolean(root.querySelector('[data-testid="non-playable-record-banner"]'));
        const hasAcquisitionSummary = Boolean(root.querySelector('section[aria-label="Acquisition summary"]'));
        const routeArticleCount = root.querySelectorAll("article").length;
        const hasEmptyDropFallback = /No direct drop table route verified/i.test(bodyText);
        const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 4;
        return {
            title,
            bodyText,
            links,
            hasNonPlayableBanner,
            hasAcquisitionSummary,
            routeArticleCount,
            hasEmptyDropFallback,
            overflow,
        };
    });

    const errors = [];
    if (!domCheck.title || domCheck.title === "Dossier not found") {
        errors.push(`dossier_not_found: title="${domCheck.title}"`);
    }
    if (domCheck.overflow) {
        errors.push("horizontal_overflow");
    }
    const mislabeledWiki = domCheck.links.filter(
        (l) => /(?:wiki\.warframe\.com|warframe\.fandom\.com)/i.test(l.href) && /Official (?:Warframe News|Patch Notes)/i.test(l.text),
    );
    if (mislabeledWiki.length) errors.push(`mislabeled_wiki_link:${mislabeledWiki[0].href}`);

    const repoLinks = domCheck.links.filter((l) => /github\.com\/Appl3Tree\/Tenno-Hub/i.test(l.href));
    if (repoLinks.length) errors.push("repo_url_leak");

    const hasRenderedRoutesOrCrafting =
        domCheck.hasAcquisitionSummary
        || domCheck.routeArticleCount > 0
        || /Crafted in Foundry/i.test(domCheck.bodyText);

    if (row.negativeNonPlayable) {
        if (!domCheck.hasNonPlayableBanner) errors.push("missing_non_playable_banner");
        if (domCheck.links.some((l) => /warframe\.market/i.test(l.href))) errors.push("unreleased_market_link_leak");
        if (/\+ Pin Goal/i.test(domCheck.bodyText)) errors.push("unreleased_pin_goal_leak");
        if (/Iron Wake/i.test(domCheck.bodyText)) errors.push("stale_iron_wake_leak");
    } else {
        // Real claim/route/disposition assertions for every playable record
        if (row.hasRoutes) {
            if (domCheck.hasEmptyDropFallback) {
                errors.push("routed_item_rendered_empty_fallback");
            }
            if (!hasRenderedRoutesOrCrafting) {
                errors.push("routed_item_missing_rendered_routes");
            }
        } else if (row.expectedDispositionLabel) {
            if (domCheck.hasEmptyDropFallback) {
                errors.push(`disposition_item_rendered_empty_fallback:${row.expectedDispositionLabel}`);
            }
            if (!hasRenderedRoutesOrCrafting && !domCheck.bodyText.toLowerCase().includes(row.expectedDispositionLabel.toLowerCase())) {
                errors.push(`missing_disposition_label:${row.expectedDispositionLabel}`);
            }
        }
    }
    if (row.expectNotTradable && domCheck.links.some((l) => /warframe\.market/i.test(l.href))) {
        errors.push("untradeable_market_link_leak");
    }
    if (/Unresolved Acquisition/i.test(domCheck.bodyText)) {
        errors.push("unresolved_acquisition_rendered");
    }
    for (const needle of row.mustMatch || []) {
        if (!domCheck.bodyText.toLowerCase().includes(needle.toLowerCase())) {
            errors.push(`missing_expected_text:${needle}`);
        }
    }

    let savedShot = null;
    if (captureShot && shotOutPath) {
        await page.screenshot({ path: shotOutPath, fullPage: false });
        savedShot = shotOutPath;
    }

    return {
        canonicalId: row.canonicalId,
        route: `#search-detail?kind=${row.kind}&id=${encodeURIComponent(row.path)}`,
        renderedTitle: domCheck.title,
        linkCount: domCheck.links.length,
        hasNonPlayableBanner: domCheck.hasNonPlayableBanner,
        passed: errors.length === 0,
        errors,
        screenshotPath: savedShot,
    };
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
        throw new Error("dist/index.html not found; run npm run build first.");
    }
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.mkdirSync(SHOTS_DIR, { recursive: true });

    const gitHeadSha = execSync("git rev-parse HEAD", { cwd: ROOT, encoding: "utf8" }).trim();
    const scopeDoc = readJsonGz(path.join(ROOT, "scripts/data/acquisition-verification/canonical-entry-inventory.v1.json.gz"));
    const candidateRev = scopeDoc?.upstreamCommits?.publicExportPlus || gitHeadSha;
    const dispositionFile = "data/acquisition-dispositions.v1.auto.json.gz";
    const routeFile = "data/acquisition-routes.v2.auto.json.gz";
    const dispSha = sha256File(path.join(DIST_DIR, dispositionFile));
    const dataFingerprintSha256 = sha256File(path.join(DIST_DIR, routeFile));
    if (dispSha !== sha256File(path.join(ROOT, "public", dispositionFile))
        || dataFingerprintSha256 !== sha256File(path.join(ROOT, "public", routeFile))) {
        throw new Error("The served acquisition assets differ from the verification inputs. Rebuild the candidate before capturing evidence.");
    }

    const fullManifest = buildManifestEntries(args.mode);
    let shardRows = fullManifest.filter((_, idx) => idx % args.shardCount === args.shardIndex);
    if (args.limit > 0) shardRows = shardRows.slice(0, args.limit);

    const shardFile = path.join(OUT_DIR, `shard-${args.shardIndex}-of-${args.shardCount}.jsonl`);
    const allReceipts = [];
    const priorityShotPaths = [];

    if (!args.reconcileOnly) {
        const completedKeys = new Set();
        if (args.resume && fs.existsSync(shardFile)) {
            for (const line of fs.readFileSync(shardFile, "utf8").split("\n")) {
                if (!line.trim()) continue;
                try {
                    const rec = JSON.parse(line);
                    if (
                        rec.candidateRevision === candidateRev
                        && rec.dataFingerprintSha256 === dataFingerprintSha256
                        && rec.dispositionsSha256 === dispSha
                        && rec.passed
                    ) {
                        completedKeys.add(`${rec.engine}|${rec.viewport}|${rec.theme}|${rec.canonicalId}`);
                    }
                } catch {
                    // ignore malformed trailing line
                }
            }
        } else {
            fs.writeFileSync(shardFile, "", "utf8");
        }

        const { server, port, base } = await startDistServer();
        try {
            const launchers = { chromium, webkit };
            const matrix = [];
            for (const eng of args.engines) {
                if (!launchers[eng]) continue;
                if (args.viewports.includes("desktop")) {
                    matrix.push({ engine: eng, vp: { name: "1440x900", width: 1440, height: 900, mobile: false }, theme: "dark" });
                }
                if (args.viewports.includes("mobile")) {
                    matrix.push({ engine: eng, vp: { name: "390x844", width: 390, height: 844, mobile: true }, theme: "light" });
                }
            }

            for (const cfg of matrix) {
                const browser = await launchers[cfg.engine].launch({ headless: true });
                const queue = shardRows.filter((r) => !completedKeys.has(`${cfg.engine}|${cfg.vp.name}|${cfg.theme}|${r.canonicalId}`));
                let cursor = 0;

                const workerFn = async () => {
                    let context = null;
                    let page = null;
                    let itemsOnPage = 0;
                    const openFreshPage = async () => {
                        if (context) {
                            await context.close().catch(() => {});
                        }
                        context = await browser.newContext({
                            viewport: { width: cfg.vp.width, height: cfg.vp.height },
                            hasTouch: cfg.vp.mobile,
                            isMobile: cfg.vp.mobile,
                            colorScheme: cfg.theme,
                        });
                        await context.addInitScript(({ origin, theme }) => {
                            if (location.origin === origin && localStorage.getItem("wft_theme_v1") === null) {
                                localStorage.setItem("wft_theme_v1", theme);
                            }
                        }, { origin: new URL(base).origin, theme: cfg.theme });
                        page = await context.newPage();
                        await page.route("**/*", (route) => {
                            const u = route.request().url();
                            if (u.startsWith("data:") || u.startsWith("blob:") || u.startsWith("about:") || u.startsWith(`http://127.0.0.1:${port}/`)) {
                                return route.continue();
                            }
                            return route.abort();
                        });
                        for (let attempt = 1; attempt <= 3; attempt += 1) {
                            try {
                                await page.goto(`${base}#search-detail?kind=item&id=%2FLotus%2FTypes%2FRecipes%2FWarframeRecipes%2FGeodeBlueprint`, { waitUntil: "domcontentloaded", timeout: 90000 });
                                await page.waitForSelector("#search-detail-title", { timeout: 90000 });
                                break;
                            } catch (err) {
                                if (attempt === 3) throw err;
                                await page.waitForTimeout(1500 * attempt);
                            }
                        }
                        itemsOnPage = 0;
                    };

                    await openFreshPage();

                    while (cursor < queue.length) {
                        if (itemsOnPage >= 250) {
                            await openFreshPage();
                        }
                        const idx = cursor++;
                        const row = queue[idx];
                        if (!row) break;
                        const shouldShot = args.captureShots && (row.priority || (cfg.engine === "chromium" && idx % 500 === 0));
                        const safeName = `${row.canonicalId.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 68)}-${crypto.createHash("sha256").update(row.canonicalId).digest("hex").slice(0, 16)}`;
                        const shotPath = shouldShot ? path.join(SHOTS_DIR, `${cfg.engine}-${cfg.vp.name}-${cfg.theme}-${safeName}.png`) : null;
                        let res;
                        for (let attempt = 0; attempt < 2; attempt++) {
                            try {
                                res = await verifyRowOnPage(page, base, row, cfg.vp, shouldShot, shotPath);
                                itemsOnPage++;
                                if (res.passed) break;
                            } catch (err) {
                                const msg = String(err?.message || err);
                                res = {
                                    canonicalId: row.canonicalId,
                                    route: `#search-detail?kind=${row.kind}&id=${encodeURIComponent(row.path)}`,
                                    renderedTitle: "",
                                    linkCount: 0,
                                    hasNonPlayableBanner: false,
                                    passed: false,
                                    errors: [msg],
                                    screenshotPath: null,
                                };
                                if (/closed|crashed/i.test(msg)) {
                                    await openFreshPage();
                                }
                            }
                        }
                        const receipt = {
                            schemaVersion: 2,
                            candidateRevision: candidateRev,
                            dataFingerprintSha256,
                            dispositionsSha256: dispSha,
                            engine: cfg.engine,
                            viewport: cfg.vp.name,
                            theme: cfg.theme,
                            verifiedAtUtc: new Date().toISOString(),
                            ...res,
                        };
                        fs.appendFileSync(shardFile, JSON.stringify(receipt) + "\n", "utf8");
                        allReceipts.push(receipt);
                        if (res.screenshotPath && row.priority) priorityShotPaths.push(res.screenshotPath);
                    }
                    if (context) await context.close().catch(() => {});
                };

                await Promise.all(Array.from({ length: Math.min(args.workers, Math.max(1, queue.length)) }, () => workerFn()));
                await browser.close();
            }
        } finally {
            server.close();
        }
    }

    if (args.shardCount > 1 && !args.reconcileOnly) {
        const failed = allReceipts.filter((r) => !r.passed);
        console.log(JSON.stringify({
            shard: `${args.shardIndex}/${args.shardCount}`,
            recorded: allReceipts.length,
            passed: allReceipts.length - failed.length,
            failed: failed.length,
            sampleFailures: failed.slice(0, 10),
        }, null, 2));
        if (failed.length > 0) process.exit(1);
        return;
    }

    // Reconcile latest receipt per (engine|viewport|theme|canonicalId) across all shard-*.jsonl files
    const latestByRunKey = new Map();
    const shardFiles = fs.readdirSync(OUT_DIR).filter((f) => /^shard-\d+-of-\d+\.jsonl$/.test(f)).sort();
    for (const sf of shardFiles) {
        for (const line of fs.readFileSync(path.join(OUT_DIR, sf), "utf8").split("\n")) {
            if (!line.trim()) continue;
            try {
                const rec = JSON.parse(line);
                if (
                    rec.candidateRevision !== candidateRev
                    || rec.dataFingerprintSha256 !== dataFingerprintSha256
                    || rec.dispositionsSha256 !== dispSha
                ) {
                    continue;
                }
                const runKey = `${rec.engine}|${rec.viewport}|${rec.theme}|${rec.canonicalId}`;
                const prev = latestByRunKey.get(runKey);
                // Always select the strictly latest receipt by verifiedAtUtc so a newer failure can never be masked by an older pass
                if (!prev || (rec.verifiedAtUtc || "") >= (prev.verifiedAtUtc || "")) {
                    latestByRunKey.set(runKey, rec);
                }
            } catch {
                // skip malformed line
            }
        }
    }
    const byId = new Map();
    const collectedShots = [];
    for (const rec of latestByRunKey.values()) {
        const cur = byId.get(rec.canonicalId) || {
            canonicalId: rec.canonicalId,
            revision: candidateRev,
            dataFingerprintSha256,
            dispositionsSha256: dispSha,
            engines: new Set(),
            viewports: new Set(),
            themes: new Set(),
            matrixTuples: new Set(),
            capturePath: null,
            renderedPassed: true,
            visuallyInspectedPassed: false,
            errors: [],
        };
        cur.engines.add(rec.engine);
        cur.viewports.add(rec.viewport);
        cur.themes.add(rec.theme);
        cur.matrixTuples.add(`${rec.engine}|${rec.viewport}|${rec.theme}`);
        if (rec.screenshotPath && fs.existsSync(rec.screenshotPath)) {
            if (!cur.capturePath) cur.capturePath = rec.screenshotPath;
            if (!collectedShots.includes(rec.screenshotPath)) collectedShots.push(rec.screenshotPath);
        }
        if (!rec.passed) {
            cur.renderedPassed = false;
            cur.errors.push(`${rec.engine}/${rec.viewport}: ${(rec.errors || []).join("; ")}`);
        }
        byId.set(rec.canonicalId, cur);
    }

    const portableArtifactRef = (p) => {
        if (!p) return null;
        return `tenno-acq-reaudit-shots/${path.basename(p)}`;
    };
    const contactSheets = [];
    const contactSheetMembers = {};
    const shotToSheet = new Map();
    const shotPool = collectedShots.length ? collectedShots : priorityShotPaths;
    for (let i = 0; i < shotPool.length; i += 16) {
        const chunk = shotPool.slice(i, i + 16);
        const sheetPath = path.join(SHOTS_DIR, `contact-sheet-${Math.floor(i / 16) + 1}.png`);
        await buildContactSheet(chunk, sheetPath);
        const portableSheet = portableArtifactRef(sheetPath);
        contactSheets.push(portableSheet);
        contactSheetMembers[portableSheet] = chunk.map((s) => portableArtifactRef(s));
        for (const s of chunk) {
            shotToSheet.set(path.basename(s), portableSheet);
        }
    }

    const records = [...byId.values()].map((r) => ({
        canonicalId: r.canonicalId,
        revision: r.revision,
        dataFingerprintSha256: r.dataFingerprintSha256,
        dispositionsSha256: r.dispositionsSha256,
        engines: [...r.engines].sort(),
        viewports: [...r.viewports].sort(),
        themes: [...r.themes].sort(),
        matrixTuples: [...r.matrixTuples].sort(),
        capturePath: portableArtifactRef(r.capturePath),
        ...(r.capturePath && shotToSheet.has(path.basename(r.capturePath))
            ? { assignedContactSheet: shotToSheet.get(path.basename(r.capturePath)) }
            : {}),
        renderedPassed: r.renderedPassed,
        visuallyInspectedPassed: r.visuallyInspectedPassed,
        ...(r.errors.length ? { errors: r.errors } : {}),
    }));

    const expectedEngineNames = [...new Set(args.engines)].sort();
    const expectedViewportSpecs = [...new Set(args.viewports)].map((v) =>
        v === "desktop" ? { vp: "1440x900", theme: "dark" } : v === "mobile" ? { vp: "390x844", theme: "light" } : { vp: v, theme: "dark" },
    );
    const expectedViewportNames = expectedViewportSpecs.map((s) => s.vp).sort();
    const expectedMatrixTuples = [];
    for (const eng of expectedEngineNames) {
        for (const spec of expectedViewportSpecs) {
            expectedMatrixTuples.push(`${eng}|${spec.vp}|${spec.theme}`);
        }
    }
    expectedMatrixTuples.sort();

    const manifestIdSet = new Set(fullManifest.map((r) => r.canonicalId));
    const verifiedIdSet = new Set(records.map((r) => r.canonicalId));
    const missingCanonicalIds = [...manifestIdSet].filter((id) => !verifiedIdSet.has(id));
    const incompleteMatrixRecords = records.filter((r) =>
        expectedMatrixTuples.some((tuple) => !r.matrixTuples.includes(tuple)),
    );

    const failedRecords = records.filter((r) => !r.renderedPassed);
    const summary = {
        schemaVersion: 2,
        generatedAtUtc: new Date().toISOString(),
        candidateRevision: candidateRev,
        dataFingerprintSha256,
        dispositionsSha256: dispSha,
        mode: args.mode,
        expectedEngines: expectedEngineNames,
        expectedViewports: expectedViewportNames,
        expectedMatrixTuples,
        manifestExpectedTotal: fullManifest.length,
        uniqueCanonicalIdsVerified: records.length,
        missingCanonicalIdsCount: missingCanonicalIds.length,
        incompleteMatrixCount: incompleteMatrixRecords.length,
        renderedPassedCount: records.length - failedRecords.length,
        renderedFailedCount: failedRecords.length,
        visuallyInspectedCount: records.filter((r) => r.visuallyInspectedPassed).length,
        contactSheets,
        contactSheetMembers,
        sampleFailures: failedRecords.slice(0, 20),
        records,
    };
    fs.writeFileSync(SUMMARY_OUT, JSON.stringify(summary, null, 2) + "\n", "utf8");
    console.log(JSON.stringify({ ...summary, records: `[${records.length} records]` }, null, 2));
    if (failedRecords.length > 0 || missingCanonicalIds.length > 0 || incompleteMatrixRecords.length > 0) {
        process.exit(1);
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
