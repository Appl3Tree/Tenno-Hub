process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "1";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { chromium, webkit } from "playwright";
import sharp from "sharp";
import { isAcquisitionFingerprintPath, isLegacyAcquisitionPublicPath } from "../build/acquisitionPublicAssets.ts";
import {
    FIXTURE_EPOCH, HOW_TO_GET_TAB, SYNTHETIC_OFFICIAL_STATE, SYNTHETIC_WORLD_STATE,
    assertDossierTouchTargets, assertReleaseDossierLayout, getHowToGetPanel, openE2eContext, waitForDossier,
} from "./verifyAcquisitionVerificationMatrix.mjs";
import {
    ACQUISITION_BROWSER_INTERACTION_POLICY,
    ACQUISITION_BROWSER_RECEIPTS_PATH,
    ACQUISITION_PRIORITY_BROWSER_RECEIPTS_PATH,
    ACQUISITION_RELEASE_BROWSER_GRID,
    acquisitionBrowserMatrixTuple,
    acquisitionCaptureFileName,
    acquisitionRunKey,
    acquisitionSheetFileName,
    acquisitionVisualCaseId,
    hasExactAcquisitionReleaseGrid,
    matchesAcquisitionDistIdentity,
    readAcquisitionDistInputs,
    readVerifiedPng,
    resolvePortableRepoPath,
    sha256,
    utcTimestampMs,
} from "../lib/acquisitionVisualReceipts.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIST_DIR = path.resolve(process.env.DIST_DIR || path.join(ROOT, "dist"));
const BASE_PATH = "/Tenno-Hub/";
const OUT_DIR = path.resolve(ROOT, process.env.ACQ_MANIFEST_OUT_DIR || "docs/product/evidence/browser-manifest");
const SHOTS_DIR = path.resolve(ROOT, process.env.ACQ_MANIFEST_SHOTS_DIR || path.join(os.tmpdir(), "tenno-acq-reaudit-manifest-shots"));
const SUMMARY_OUT_ENV = process.env.ACQ_MANIFEST_SUMMARY_OUT || "";
function resolveSummaryOut(mode) {
    if (SUMMARY_OUT_ENV) return path.resolve(ROOT, SUMMARY_OUT_ENV);
    return path.resolve(ROOT, mode === "priority" ? ACQUISITION_PRIORITY_BROWSER_RECEIPTS_PATH : ACQUISITION_BROWSER_RECEIPTS_PATH);
}
function toPortablePath(filePath) {
    const rel = path.relative(ROOT, filePath);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
        return rel.split(path.sep).join("/");
    }
    return filePath;
}
const LAUNCHERS = { chromium, webkit };
const VIEWPORT_ALIASES = { desktop: "1440x900", mobile: "390x844" };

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
        filters: {},
        mode: "full", // "full" | "priority"
        limit: 0,
        resume: true,
        captureShots: true,
        reconcileOnly: false,
        list: false,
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
        } else if (/^--(?:engines|viewports|themes|input-modes|zooms)=/.test(raw)) {
            const [key, values] = raw.slice(2).split("=", 2);
            args.filters[key] = values.split(",").map(value => value.trim().toLowerCase());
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
        } else if (raw === "--list") {
            args.list = true;
        } else {
            throw new Error(`Unsupported argument: ${raw}`);
        }
    }
    return args;
}

function selectBrowserGrid(filters) {
    const fields = { engines: "engine", viewports: "viewport", themes: "theme", "input-modes": "inputMode", zooms: "zoomPercent" };
    let selected = ACQUISITION_RELEASE_BROWSER_GRID;
    for (const [filter, values] of Object.entries(filters)) {
        const field = fields[filter];
        const allowed = new Set(ACQUISITION_RELEASE_BROWSER_GRID.map(position => String(position[field])));
        const requested = new Set(values.map(value => filter === "viewports" && Object.hasOwn(VIEWPORT_ALIASES, value) ? VIEWPORT_ALIASES[value] : value));
        if ([...requested].some(value => !allowed.has(value))) throw new Error(`--${filter} must select from ${[...allowed].join(", ")}`);
        selected = selected.filter(position => requested.has(String(position[field])));
    }
    if (!selected.length) throw new Error("No browser tuples match these viewport, input mode and zoom filters.");
    return selected;
}

function decodeJsonGz(bytes) {
    return JSON.parse(zlib.gunzipSync(bytes).toString("utf8"));
}

async function startDistServer({ files, paths, buildAssetDigests, identity }) {
    // Pin the verified acquisition inputs; check emitted chunks before adding them to the cache.
    const maxCacheSize = files.size + 256;
    const server = http.createServer((req, res) => {
        let urlPath;
        try {
            urlPath = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);
        } catch {
            res.writeHead(400).end();
            return;
        }
        const requestedPath = urlPath.startsWith(BASE_PATH) ? urlPath.slice(BASE_PATH.length) : urlPath.slice(1);
        const filePath = path.resolve(DIST_DIR, requestedPath || paths.index);
        const relativePath = path.relative(DIST_DIR, filePath);
        const rel = relativePath.split(path.sep).join("/");
        if (rel === ".." || rel.startsWith("../") || path.isAbsolute(relativePath) || isLegacyAcquisitionPublicPath(rel)) {
            res.writeHead(404).end();
            return;
        }
        let buf = files.get(rel);
        if (!buf) {
            const expectedDigest = buildAssetDigests.get(rel);
            if (isAcquisitionFingerprintPath(rel) || (rel.toLowerCase().startsWith("assets/") && !expectedDigest)
                || !fs.statSync(filePath, { throwIfNoEntry: false })?.isFile()) {
                res.writeHead(404).end();
                return;
            }
            buf = fs.readFileSync(filePath);
            if (expectedDigest && sha256(buf) !== expectedDigest) {
                res.writeHead(409).end(`Build artifact changed after acquisition inputs were read: ${rel}`);
                return;
            }
            if (files.size < maxCacheSize) files.set(rel, buf);
        }
        const ext = path.extname(rel);
        if (ext === ".gz") res.setHeader("Content-Encoding", "gzip");
        res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
        res.end(buf);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    return { server, origin, base: `${origin}${BASE_PATH}?version=${encodeURIComponent(identity.buildSha)}` };
}

const normalizeRouteText = text => text.replace(/\s+/g, " ").trim();
const routeOccurrenceKey = ({ action, condition, quantity, requirements, evidence }) =>
    JSON.stringify([action, condition, quantity, requirements, evidence]);

async function buildManifestEntries(mode, { files, paths, identity }) {
    // Use the production labels and duplicate boundary, but take the expected occurrences
    // from the verified route ledger, not from the dossier's bucket response or its count badge.
    const { tsImport } = await import("tsx/esm/api");
    const [{ dedupeAcquisitionRoutes }, { describeAcquisitionAction, describeAcquisitionGate, isItemBalancePrerequisite, selectPlayerFacingEvidenceLinks }] = await Promise.all([
        tsImport("../../src/components/acquisition/groupAcquisitionRoutes.ts", import.meta.url),
        tsImport("../../src/components/acquisition/acquisitionPresentation.ts", import.meta.url),
    ]);
    const routesByItem = new Map();
    for (const route of decodeJsonGz(files.get(paths.routes)).acquisitionRoutes) {
        const routes = routesByItem.get(route.rewardItemId);
        if (routes) routes.push(route);
        else routesByItem.set(route.rewardItemId, [route]);
    }
    const acquisitionMetaById = new Map();
    const dossierProjection = JSON.parse(files.get(paths.dossierProjection).toString("utf8"));
    for (const asset of dossierProjection.assets) {
        const bucket = decodeJsonGz(files.get(asset.path));
        for (const [id, meta] of Object.entries(bucket.acquisition ?? {})) {
            acquisitionMetaById.set(id, meta);
        }
    }
    const directRoutesFor = (id) => {
        const meta = acquisitionMetaById.get(id);
        const routeId = meta?.routeCatalogId ?? id;
        const bucketRoutes = meta?.hasBucketRoutes === false ? [] : [...(routesByItem.get(routeId) ?? [])];
        // Bucket reads order by route ID; equivalent rows may carry different citations.
        bucketRoutes.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        const vendorRoutes = meta?.vendorRoutes ?? [];
        return vendorRoutes.length ? bucketRoutes.concat(vendorRoutes) : bucketRoutes;
    };
    const resolvedRoutesFor = (id) => {
        const direct = dedupeAcquisitionRoutes(directRoutesFor(id));
        const recipes = acquisitionMetaById.get(id)?.recipes ?? [];
        if (!recipes.length) return direct;
        const blueprintIds = [...new Set(recipes.flatMap(recipe => (recipe.blueprints ?? []).map(bp => bp.itemId)))];
        if (!blueprintIds.length) return direct;
        const seenIds = new Set(direct.map(route => route.id));
        const rawBlueprints = [];
        for (const blueprintId of blueprintIds) {
            for (const route of directRoutesFor(blueprintId)) {
                if (seenIds.has(route.id)) continue;
                seenIds.add(route.id);
                rawBlueprints.push(route);
            }
        }
        if (!rawBlueprints.length) return direct;
        const directIds = new Set(direct.map(route => route.id));
        const blueprints = dedupeAcquisitionRoutes(rawBlueprints).filter(route => !directIds.has(route.id));
        return blueprints.length ? direct.concat(blueprints) : direct;
    };
    const dispData = decodeJsonGz(files.get(paths.dispositions)).byCatalogId;
    const manifest = [];
    const seen = new Set();

    const pushRow = (row) => {
        if (seen.has(row.canonicalId)) return;
        seen.add(row.canonicalId);
        row.route = `#search-detail?kind=${row.kind}&id=${encodeURIComponent(row.path)}`;
        row.expectedDispositionStatus = dispData[row.canonicalId]?.status ?? null;
        const noStandaloneRoutes = row.negativeNonPlayable
            || ["unreleased", "wrapper-redirect", "unresolved"].includes(row.expectedDispositionStatus);
        const resolved = noStandaloneRoutes ? [] : resolvedRoutesFor(row.canonicalId);
        row.expectedRouteCount = resolved.length;
        if (!noStandaloneRoutes && resolved.length > 0) {
            row.expectedRouteOccurrences = resolved.map(route => {
                const { action, condition, destination, rateDetail } = describeAcquisitionAction(route);
                const quantity = route.quantityMin === null ? null : `Quantity ${route.quantityMin.toLocaleString("en-US")}${
                    route.quantityMax !== null && route.quantityMax !== route.quantityMin ? `–${route.quantityMax.toLocaleString("en-US")}` : ""}`;
                const requirements = route.prerequisites.map(gate => normalizeRouteText(
                    `${isItemBalancePrerequisite(gate) ? "Entry threshold:" : "Requires"} ${describeAcquisitionGate(gate)}`,
                ));
                const evidence = selectPlayerFacingEvidenceLinks(route.evidence).map(link => link.url);
                return {
                    id: route.id,
                    key: routeOccurrenceKey({ action: normalizeRouteText(action), condition: normalizeRouteText(condition), quantity, requirements, evidence }),
                    destination: normalizeRouteText(destination),
                    rateDetail: rateDetail ? normalizeRouteText(rateDetail) : null,
                };
            });
            // Match constrained occurrences first; a summary can have an optional meta label
            // in the same position as the destination when the latter is absent.
            row.expectedRouteOccurrences.sort((a, b) => Number(Boolean(b.destination)) - Number(Boolean(a.destination))
                || Number(Boolean(b.rateDetail)) - Number(Boolean(a.rateDetail)));
        }
        manifest.push(row);
    };

    // Priority negative-control, named Blunderbuss variants & 16 live example rows ALWAYS included first
    const priorityRows = [
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod", kind: "mod", path: "/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod", name: "Blunderbuss", hasRoutes: true, negativeNonPlayable: false, expectNotTradable: false, mustMatch: ["Defeat Jackal", "75.88% · per kill"], priority: true },
        { canonicalId: "mods:/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner", kind: "mod", path: "/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner", name: "Blunderbuss (Flawed)", hasRoutes: true, negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Iron Wake", "10,000 Cr"], priority: true },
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
        { canonicalId: "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronBarrel", kind: "item", path: "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronBarrel", name: "SNIPETRON BARREL", negativeNonPlayable: true, expectNotTradable: true, priority: true },
        { canonicalId: "items:/Lotus/Upgrades/CosmeticEnhancers/Defensive/CorrosiveProcResist", kind: "arcane", path: "/Lotus/Upgrades/CosmeticEnhancers/Defensive/CorrosiveProcResist", name: "Arcane Protection", negativeNonPlayable: true, expectNotTradable: true, priority: true },
        { canonicalId: "items:/Lotus/Types/Items/MiscItems/KelaArenaToken", kind: "item", path: "/Lotus/Types/Items/MiscItems/KelaArenaToken", name: "Judgement Points", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Nakki", "Yam", "Vodyanoi"], priority: true },
        { canonicalId: "items:/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint", kind: "item", path: "/Lotus/Types/Recipes/WarframeRecipes/GeodeBlueprint", name: "Citrine Blueprint", negativeNonPlayable: false, expectNotTradable: true, mustMatch: ["Tyana Pass", "Otak"], priority: true },
    ];
    for (const r of priorityRows) pushRow(r);

    if (mode !== "priority") {
        const codexIndex = decodeJsonGz(files.get(paths.codexIndex));
        const verifiedTradableById = new Map();
        const passBPath = path.join(ROOT, "scripts/data/acquisition-reaudit/receipts.v2.json.gz");
        if (!fs.existsSync(passBPath)) throw new Error("Full catalog browser verification requires independent Pass B receipts for this candidate.");
        const passBDoc = decodeJsonGz(fs.readFileSync(passBPath));
        if (passBDoc.fingerprints?.productionRoutesSha256 !== identity.dataFingerprintSha256
            || passBDoc.fingerprints?.productionDispositionsSha256 !== identity.dispositionsSha256) {
            throw new Error("Full catalog browser verification cannot use historical Pass B expectations for different served acquisition data.");
        }
        for (const rec of passBDoc.receipts || []) {
            if (typeof rec?.canonicalId === "string" && typeof rec?.verifiedTradable === "boolean") {
                verifiedTradableById.set(rec.canonicalId, rec.verifiedTradable);
            }
        }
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
                expectedDispositionLabel: d?.label ?? null,
                negativeNonPlayable: d?.status === "unreleased",
                expectNotTradable,
                priority: false,
            });
        }
    }
    return manifest;
}

async function buildContactSheet(captures, tuple, priorSheets) {
    const cases = captures.map(({ visualCase }) => ({ caseId: visualCase.caseId, captureSha256: visualCase.captureSha256 }));
    const prior = priorSheets.get(JSON.stringify(cases));
    if (prior?.matrixTuple === tuple && prior.caseIds?.length === cases.length
        && cases.every(({ caseId }, index) => prior.caseIds[index] === caseId)
        && typeof prior.path === "string" && path.basename(prior.path) === acquisitionSheetFileName(prior.sha256, cases)) {
        try {
            readVerifiedPng(resolvePortableRepoPath(ROOT, prior.path), prior.sha256);
            return { ...prior, path: toPortablePath(resolvePortableRepoPath(ROOT, prior.path)) };
        } catch {
            // Regenerate the sheet from the verified captures, not from the old sheet.
        }
    }
    const cols = 4;
    const cellW = 480;
    const cellH = 300;
    const background = { r: 15, g: 20, b: 30, alpha: 1 };
    const rows = Math.ceil(captures.length / cols);
    const composites = [];
    for (const [i, capture] of captures.entries()) {
        const buf = await sharp(capture.bytes).resize(cellW, cellH, { fit: "contain", background }).png().toBuffer();
        composites.push({ input: buf, left: (i % cols) * cellW, top: Math.floor(i / cols) * cellH });
    }
    const png = await sharp({ create: { width: cols * cellW, height: rows * cellH, channels: 4, background } })
        .composite(composites)
        .png()
        .toBuffer();
    const digest = sha256(png);
    const sheetPath = path.join(SHOTS_DIR, acquisitionSheetFileName(digest, cases));
    fs.writeFileSync(sheetPath, png);
    return { path: toPortablePath(sheetPath), sha256: digest, matrixTuple: tuple, caseIds: cases.map(({ caseId }) => caseId), cases };
}

async function tabToControl(dialog, control, direction = "Tab") {
    if (await control.evaluate(el => el === document.activeElement)) return;
    const start = await dialog.locator(":focus").elementHandle();
    try {
        const page = dialog.page();
        // Bound the traversal by actual DOM controls, not a small fixed limit that skips long route lists.
        const maxSteps = await dialog.locator("button, summary, select, a[href], input, textarea, [tabindex]").count();
        for (let i = 0; i < maxSteps; i++) {
            await page.keyboard.press(direction);
            const focus = await control.evaluate((el, initialFocus) => {
                const active = document.activeElement;
                if (!el.closest('[role="dialog"]').contains(active)) return "escaped";
                if (el === active) return el.matches(":focus-visible") ? "reached" : "invisible";
                return active === initialFocus ? "cycled" : "searching";
            }, start);
            if (focus === "reached") return;
            if (focus !== "searching") throw new Error(`Keyboard could not reach the expected control: focus ${focus}`);
        }
        throw new Error("Keyboard could not reach the expected control through the dossier tab order");
    } finally {
        await start.dispose();
    }
}

async function verifyKeyboardTabs(dialog) {
    const tabs = dialog.getByRole("tab");
    const count = await tabs.count();
    if (count < 2) return;
    const selected = dialog.getByRole("tab", { selected: true });
    const index = await selected.evaluate(el => [...el.parentElement.querySelectorAll('[role="tab"]')].indexOf(el));
    const page = dialog.page();
    await tabToControl(dialog, selected);
    for (const [key, expected] of [["ArrowRight", (index + 1) % count], ["ArrowLeft", index]]) {
        await page.keyboard.press(key);
        await tabs.nth(expected).and(dialog.getByRole("tab", { selected: true })).and(page.locator(":focus-visible")).waitFor();
    }
}

async function openVisibleDisclosures(scope, activate) {
    const closed = scope.locator("details:not([open]) > summary").filter({ visible: true }).first();
    let opened = 0;
    while (await closed.count()) {
        // The locator will match the next row as soon as this one opens.
        const summary = await closed.elementHandle();
        try {
            await activate(summary);
            const failure = await summary.evaluate(el => el.parentElement.open ? null : el.textContent.trim());
            if (failure !== null) throw new Error(`Disclosure did not open: ${failure}`);
            opened++;
        } finally {
            await summary.dispose();
        }
    }
    return opened;
}

async function verifyRenderedRouteOccurrences(panel, expected, errors) {
    if (!panel) {
        errors.push("routed_item_missing_acquisition_panel");
        return;
    }
    const acquisition = panel.getByRole("region", { name: "Acquisition methods", exact: true });
    // Count only top-level method rows, not Foundry recipes or nested details such as
    // regional locations and Baro's supplemental reward table. A single purchase has its own card.
    const summaries = acquisition.locator([
        ":scope > div > details > summary",
        ":scope > div > section > details > summary",
        ':scope > section[aria-label="Purchase route"] > details > summary',
    ].join(", ")).filter({ visible: true });
    const rendered = await summaries.evaluateAll(elements => elements.flatMap(summary => {
        const details = summary.parentElement;
        const body = summary.nextElementSibling;
        if (!details.open || !body) return [];
        const parent = details.parentElement;
        const headline = parent.getAttribute("aria-label") === "Purchase route" ? details.previousElementSibling : summary;
        const [label, metric] = headline?.querySelectorAll(":scope > span:not([aria-hidden])") ?? [];
        if (!label || !metric) return [];
        const visibleText = el => el.getClientRects().length && getComputedStyle(el).visibility === "visible"
            ? el.innerText.replace(/\s+/g, " ").trim() : "";
        const labels = Array.from(label.children, visibleText).filter(Boolean);
        if (labels[0] === "Lead route") labels.shift();
        const [action, destination] = labels;
        const condition = visibleText(metric);
        if (!action || !condition) return [];
        const paragraphs = Array.from(body.querySelectorAll(":scope > p"), visibleText);
        const quantity = paragraphs.find(text => text.startsWith("Quantity "))?.split(" · ", 1)[0] ?? null;
        const requirements = Array.from(body.querySelectorAll(":scope > div > ul > li"), visibleText)
            .filter(text => /^(?:Requires |Entry threshold: )/.test(text));
        const evidence = Array.from(body.querySelectorAll(':scope > ul[aria-label="Evidence sources"] a[href]'))
            .filter(visibleText).map(link => link.getAttribute("href"));
        return [{ action, condition, destination, paragraphs, quantity, requirements, evidence }];
    }));
    const countText = (await acquisition.locator('[aria-live="polite"]').allTextContents()).find(text => /^[\d,]+ routes?$/.test(text.trim()));
    if (countText) {
        const advertised = Number.parseInt(countText.replaceAll(",", ""), 10);
        if (advertised !== rendered.length) {
            errors.push(`route_list_not_fully_revealed:${countText.trim()}; actual=${rendered.length}`);
        }
        if (advertised !== expected.length) {
            errors.push(`route_count_mismatch:expected=${expected.length}; advertised=${advertised}`);
        }
    }
    // Exact 1-to-1 multiset match against projected direct, vendor-supplement, and recipe-blueprint routes.
    const byOccurrence = new Map();
    for (const route of rendered) {
        const key = routeOccurrenceKey(route);
        const rows = byOccurrence.get(key);
        if (rows) rows.push(route);
        else byOccurrence.set(key, [route]);
    }
    for (const occurrence of expected) {
        const matches = byOccurrence.get(occurrence.key);
        const index = matches?.findIndex(route => (!occurrence.destination || occurrence.destination === route.destination)
            && (!occurrence.rateDetail || route.paragraphs.includes(occurrence.rateDetail))) ?? -1;
        if (index < 0) errors.push(`missing_rendered_route_occurrence:${occurrence.id}`);
        else matches.splice(index, 1);
    }
    for (const remaining of byOccurrence.values()) {
        for (const extra of remaining) {
            errors.push(`unexpected_rendered_route_occurrence:${extra.action}|${extra.condition}`);
        }
    }
}

async function verifyRowOnPage(page, base, row, vp, identity, runKey, captureCaseId) {
    const origin = new URL(base).origin;
    const errors = [];
    const pageError = error => errors.push(`pageerror: ${error.message}`);
    const consoleError = message => {
        if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
    };
    const httpError = response => {
        const status = response.status();
        if (status < 400) return;
        const url = new URL(response.url());
        if (url.origin === origin) errors.push(`HTTP ${status} ${url.pathname}`);
    };
    page.on("pageerror", pageError);
    page.on("console", consoleError);
    page.on("response", httpError);
    try {
        const inspected = await inspectDossierRow(page, base, row, vp, identity, runKey, captureCaseId, errors);
        return { ...inspected, passed: errors.length === 0, errors };
    } catch (error) {
        errors.push(String(error?.message || error));
        return { passed: false, errors };
    } finally {
        page.off("pageerror", pageError);
        page.off("console", consoleError);
        page.off("response", httpError);
    }
}

async function inspectDossierRow(page, base, row, vp, identity, runKey, captureCaseId, errors) {
    const targetHash = row.route;
    const expectedName = row.name?.trim();
    if (!expectedName) throw new Error(`Missing canonical dossier title: ${row.canonicalId}`);
    const targetUrl = `${base}${targetHash}`;
    if (page.url() !== targetUrl) await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
    const dialog = await waitForDossier(page, expectedName);
    assert.equal(await page.getByRole("dialog").count(), 1, "Expected one dossier dialog");
    const keyboardOnly = vp.inputMode === "keyboard";
    const activate = keyboardOnly ? async (control, direction) => {
        await tabToControl(dialog, control, direction);
        await page.keyboard.press("Enter");
    } : vp.mobile ? control => control.tap() : control => control.click();
    const tab = dialog.getByRole("tab", { name: HOW_TO_GET_TAB });
    let panel = null;
    if (await tab.count()) {
        if (!keyboardOnly && await tab.getAttribute("aria-selected") !== "true") await activate(tab);
        panel = await getHowToGetPanel(dialog);
        if (await panel.getByRole("alert").count()) throw new Error(`Acquisition failed to load for ${row.canonicalId}`);
    }
    const layout = await assertReleaseDossierLayout(dialog, vp, identity.buildSha);
    assert.equal(page.url(), targetUrl, "Unexpected canonical dossier URL before interaction");
    if (keyboardOnly) {
        const focus = dialog.locator(":focus");
        await focus.waitFor();
        for (const key of ["Tab", "Shift+Tab"]) {
            await page.keyboard.press(key);
            assert.equal(await focus.count(), 1, `${key} escaped the dossier`);
        }
    }

    // Capture the clean first fold in the actual browser before expanding disclosures.
    let capture;
    if (captureCaseId) {
        try {
            const png = await page.screenshot({ type: "png", fullPage: false, animations: "disabled", caret: "hide", scale: "device" });
            const capturedAtUtc = new Date().toISOString();
            const captureSha256 = sha256(png);
            const capturePath = path.join(SHOTS_DIR, acquisitionCaptureFileName(runKey, captureCaseId, captureSha256));
            fs.writeFileSync(capturePath, png);
            capture = { capturePath: toPortablePath(capturePath), captureSha256, capturedAtUtc };
        } catch (error) {
            capture = { captureError: String(error) };
        }
    }

    if (keyboardOnly) {
        await verifyKeyboardTabs(dialog);
        if (panel) await getHowToGetPanel(dialog);
    }
    let checkedTouchControls = 0;
    const actionMenu = dialog.locator("header details > summary").filter({ hasText: /^Item actions$/, visible: true });
    if (await actionMenu.count()) {
        const menuOpen = () => actionMenu.evaluate(el => el.parentElement.open);
        if (!await menuOpen()) await activate(actionMenu, keyboardOnly ? "Shift+Tab" : undefined);
        assert(await menuOpen(), "Item actions did not open");
        const menu = actionMenu.locator("..");
        await menu.getByRole("button", { name: "Copy link", exact: true }).waitFor();
        if (vp.mobile) checkedTouchControls += await assertDossierTouchTargets(menu);
        await activate(actionMenu);
        assert(!await menuOpen(), "Item actions did not close");
    }
    if (panel) {
        const findRoutes = panel.getByRole("button", { name: "Find routes", exact: true });
        if (await findRoutes.count()) {
            await activate(findRoutes);
            const filters = panel.getByRole("button", { name: "Hide route filters", exact: true, expanded: true });
            const search = panel.getByRole("searchbox", { name: "Search routes", exact: true });
            await search.waitFor();
            if (vp.mobile) {
                const filterId = await filters.getAttribute("aria-controls");
                assert(filterId, "Route filter toggle does not identify its controls");
                checkedTouchControls += await assertDossierTouchTargets(panel.locator(`[id=${JSON.stringify(filterId)}]`));
            }
            await activate(filters);
            await search.waitFor({ state: "hidden" });
        }
        const showAll = panel.getByRole("button", { name: /^Show all [\d,]+ methods$/ });
        if (await showAll.count()) {
            await activate(showAll);
            await panel.getByRole("button", { name: "Show fewer methods", expanded: true }).waitFor();
        }
    }
    const disclosuresOpened = await openVisibleDisclosures(panel ?? dialog.getByRole("tabpanel"), activate);
    await assertReleaseDossierLayout(dialog, vp, identity.buildSha);
    if (panel && await panel.getByRole("alert").count()) errors.push("acquisition_panel_rendered_error");
    if (vp.mobile) checkedTouchControls += await assertDossierTouchTargets(dialog);
    if (row.expectedRouteOccurrences) await verifyRenderedRouteOccurrences(panel, row.expectedRouteOccurrences, errors);

    const domCheck = await dialog.evaluate(root => {
        const title = (root.querySelector("#search-detail-title")?.textContent || "").trim();
        const bodyText = root.innerText || "";
        const links = [...root.querySelectorAll("a[href]")].map((a) => ({
            text: (a.textContent || "").trim(),
            href: a.getAttribute("href") || "",
        }));
        const hasNonPlayableBanner = Boolean(root.querySelector('[data-testid="non-playable-record-banner"]'));
        const panel = root.querySelector('[role="tabpanel"]:not([hidden])') || root;
        const hasRouteRows = panel.querySelectorAll("details > summary").length > 0;
        const hasPurchaseCard = Boolean(panel.querySelector('section[aria-label="Purchase route"]'));
        const hasEmptyDropFallback = /No direct drop table route verified/i.test(bodyText);
        return { title, bodyText, links, hasNonPlayableBanner, hasRouteRows, hasPurchaseCard, hasEmptyDropFallback };
    });

    if (page.url() !== targetUrl) errors.push(`unexpected_dossier_route:${page.url()}`);
    if (!domCheck.title || domCheck.title === "Dossier not found") {
        errors.push(`dossier_not_found: title="${domCheck.title}"`);
    } else if (domCheck.title !== expectedName) {
        errors.push(`title_mismatch: expected="${expectedName}" actual="${domCheck.title}"`);
    }
    const mislabeledWiki = domCheck.links.filter(
        (l) => /(?:wiki\.warframe\.com|warframe\.fandom\.com)/i.test(l.href) && /Official (?:Warframe News|Patch Notes)/i.test(l.text),
    );
    if (mislabeledWiki.length) errors.push(`mislabeled_wiki_link:${mislabeledWiki[0].href}`);

    const repoLinks = domCheck.links.filter((l) => /github\.com\/Appl3Tree\/Tenno-Hub/i.test(l.href));
    if (repoLinks.length) errors.push("repo_url_leak");

    const hasRenderedRoutesOrCrafting =
        domCheck.hasRouteRows
        || domCheck.hasPurchaseCard
        || /Crafted in Foundry/i.test(domCheck.bodyText);

    if (row.negativeNonPlayable) {
        if (!domCheck.hasNonPlayableBanner) errors.push("missing_non_playable_banner");
        if (await dialog.getByRole("tab", { name: HOW_TO_GET_TAB, includeHidden: true }).count()) errors.push("unreleased_how_to_get_tab_leak");
        if (domCheck.links.some((l) => /warframe\.market/i.test(l.href))) errors.push("unreleased_market_link_leak");
        if (domCheck.links.some((l) => /#\/(?:build-planner|farming)(?:[?/#]|$)/i.test(l.href))) errors.push("unreleased_planner_link_leak");
        const playableName = /(?:\bowned\b|\brank\b|^R\d+$|\bpin goal\b|\badd to goals\b|\bremove pinned goal\b|\bmastered\b|\bbuild planner\b|\bfarming planner\b|warframe\.market)/i;
        for (const role of ["button", "link", "combobox", "spinbutton", "checkbox", "menuitem"]) {
            if (await dialog.getByRole(role, { name: playableName, includeHidden: true }).count()) {
                errors.push(`unreleased_playable_control_leak:${role}`);
            }
        }
        if (/Iron Wake/i.test(domCheck.bodyText)) errors.push("stale_iron_wake_leak");
    } else {
        // Real claim/route/disposition assertions for every playable record
        if (row.expectedRouteOccurrences || row.hasRoutes) {
            if (domCheck.hasEmptyDropFallback) {
                errors.push("routed_item_rendered_empty_fallback");
            }
            if (!panel || !hasRenderedRoutesOrCrafting) {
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

    if (keyboardOnly) {
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
    }
    return {
        layout: { width: layout.width, height: layout.height, devicePixelRatio: layout.devicePixelRatio, coarsePointer: layout.coarsePointer },
        ...(vp.mobile ? { checkedTouchControls } : {}),
        disclosuresOpened,
        renderedTitle: domCheck.title,
        linkCount: domCheck.links.length,
        hasNonPlayableBanner: domCheck.hasNonPlayableBanner,
        ...capture,
    };
}

function readCaseCapture(rec, runKey) {
    if (typeof rec?.capturePath !== "string" || !/^[0-9a-f]{64}$/.test(rec.captureSha256 ?? "")
        || !(utcTimestampMs(rec.capturedAtUtc) <= utcTimestampMs(rec.verifiedAtUtc))
        || path.basename(rec.capturePath) !== acquisitionCaptureFileName(runKey, rec.caseId, rec.captureSha256)) {
        throw new Error("Missing or mismatched capture-time PNG path, digest or timestamp.");
    }
    return readVerifiedPng(resolvePortableRepoPath(ROOT, rec.capturePath), rec.captureSha256);
}

async function collectShardCases(file, latestByCase, identity, candidateRevision, mode, manifestById, positions) {
    if (!fs.existsSync(file)) return;
    const lines = createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
    for await (const line of lines) {
        if (!line.trim()) continue;
        let rec;
        try {
            rec = JSON.parse(line);
        } catch {
            continue; // Interrupted writes can leave a partial line.
        }
        if (rec?.schemaVersion !== 2 || rec.interactionPolicy !== ACQUISITION_BROWSER_INTERACTION_POLICY
            || rec.mode !== mode || !matchesAcquisitionDistIdentity(rec, identity)
            || rec.candidateRevision !== candidateRevision || typeof rec.passed !== "boolean"
            || !manifestById.has(rec.canonicalId) || rec.route !== manifestById.get(rec.canonicalId).route
            || rec.caseId !== acquisitionVisualCaseId(rec.canonicalId, rec)) continue;
        const vp = positions.get(acquisitionBrowserMatrixTuple(rec));
        if (!vp || rec.engine !== vp.engine || rec.viewport !== vp.viewport || rec.theme !== vp.theme
            || rec.inputMode !== vp.inputMode || rec.zoomPercent !== vp.zoomPercent) continue;
        const scale = vp.zoomPercent / 100;
        if (rec.passed && (rec.errors?.length || rec.layout?.width !== vp.width / scale || rec.layout.height !== vp.height / scale
            || rec.layout.devicePixelRatio !== scale || rec.layout.coarsePointer !== vp.mobile
            || (vp.mobile && !(Number.isInteger(rec.checkedTouchControls) && rec.checkedTouchControls > 0)))) continue;
        const timestamp = utcTimestampMs(rec.verifiedAtUtc);
        if (!Number.isFinite(timestamp)) continue;
        const previous = latestByCase.get(rec.caseId);
        // A newer failure must never be masked by an older pass, including equal timestamps.
        if (!previous || timestamp > previous.timestamp || (timestamp === previous.timestamp && !rec.passed)) {
            latestByCase.set(rec.caseId, { rec, timestamp });
        }
    }
}

function writeReceipt(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    try {
        fs.writeFileSync(temp, JSON.stringify(value) + "\n", "utf8");
        fs.renameSync(temp, file);
    } finally {
        fs.rmSync(temp, { force: true });
    }
}

async function writeVisualReceipt(summaryOut, tuple, captures, runKey, mode, identity, candidateRevision, rejectCapture) {
    // One review document per tuple keeps reconcile/inspection below Node's single-string size limit.
    const file = path.join(`${summaryOut}.visual`, runKey, mode, `${tuple.replaceAll("|", "-")}.json`);
    let prior;
    if (fs.existsSync(file)) {
        const raw = JSON.parse(fs.readFileSync(file, "utf8"));
        if (raw?.schemaVersion === 2 && raw.interactionPolicy === ACQUISITION_BROWSER_INTERACTION_POLICY
            && raw.mode === mode && raw.candidateRevision === candidateRevision && matchesAcquisitionDistIdentity(raw, identity)
            && raw.expectedMatrixTuples?.length === 1 && raw.expectedMatrixTuples[0] === tuple
            && Array.isArray(raw.visualCases) && Array.isArray(raw.contactSheets)) prior = raw;
    }
    const priorCases = new Map();
    for (const rec of prior?.visualCases ?? []) priorCases.set(rec.caseId, priorCases.has(rec.caseId) ? null : rec);
    const priorSheets = new Map();
    for (const sheet of prior?.contactSheets ?? []) {
        const key = JSON.stringify(sheet.cases);
        priorSheets.set(key, priorSheets.has(key) ? null : sheet);
    }
    const visualCases = [];
    const contactSheets = [];
    let chunk = [];
    const flush = async () => {
        const sheet = await buildContactSheet(chunk, tuple, priorSheets);
        contactSheets.push(sheet);
        for (const { visualCase } of chunk) {
            visualCase.contactSheetPath = sheet.path;
            const old = priorCases.get(visualCase.caseId);
            // Keep an explicit verdict only for the same capture and (when used) the same reviewed tile.
            const sameCapturePath = old && resolvePortableRepoPath(ROOT, old.capturePath) === resolvePortableRepoPath(ROOT, visualCase.capturePath);
            const sameSheetPath = old && (!old.contactSheetPath || resolvePortableRepoPath(ROOT, old.contactSheetPath) === resolvePortableRepoPath(ROOT, sheet.path));
            if (!old || !sameCapturePath || old.captureSha256 !== visualCase.captureSha256
                || old.capturedAtUtc !== visualCase.capturedAtUtc || old.renderedPassed !== visualCase.renderedPassed
                || !["passed", "failed", "needs-fix"].includes(old.visualVerdict)
                || !matchesAcquisitionDistIdentity(old, identity) || acquisitionBrowserMatrixTuple(old) !== tuple
                || (old.sheetSha256 !== undefined && (old.sheetSha256 !== sheet.sha256 || !sameSheetPath))) continue;
            Object.assign(visualCase, {
                visualVerdict: old.visualVerdict, inspector: old.inspector, inspectedAt: old.inspectedAt, observations: old.observations,
                sheetSha256: old.sheetSha256,
            });
        }
        chunk = [];
    };
    captures.sort((a, b) => a.canonicalId < b.canonicalId ? -1 : a.canonicalId > b.canonicalId ? 1 : 0);
    for (const rec of captures) {
        let bytes;
        try {
            bytes = readCaseCapture(rec, runKey);
        } catch (error) {
            rejectCapture(rec.caseId, String(error));
            continue;
        }
        const { canonicalId, caseId, engine, viewport, theme, inputMode, zoomPercent, capturePath, captureSha256, capturedAtUtc } = rec;
        const visualCase = {
            ...identity, canonicalId, caseId, engine, viewport, theme, inputMode, zoomPercent,
            capturePath, captureSha256, capturedAtUtc, renderedPassed: rec.passed, visualVerdict: "pending",
        };
        visualCases.push(visualCase);
        chunk.push({ visualCase, bytes });
        if (chunk.length === 16) await flush();
    }
    if (chunk.length) await flush();
    writeReceipt(file, {
        schemaVersion: 2, interactionPolicy: ACQUISITION_BROWSER_INTERACTION_POLICY, mode,
        ...identity, candidateRevision, expectedMatrixTuples: [tuple], visualCases, contactSheets,
    });
    return { matrixTuple: tuple, path: toPortablePath(file), visualCaseCount: visualCases.length };
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    if (!["full", "priority"].includes(args.mode)) throw new Error("Expected full or priority mode.");
    const matrix = selectBrowserGrid(args.filters);
    const expectedEngines = [...new Set(matrix.map(vp => vp.engine))].sort();
    const expectedViewports = [...new Set(matrix.map(vp => vp.viewport))].sort();
    const positions = new Map(matrix.map(position => {
        const [width, height] = position.viewport.split("x").map(Number);
        return [acquisitionBrowserMatrixTuple(position), { ...position, width, height, mobile: position.inputMode === "touch" }];
    }));
    const expectedMatrixTuples = [...positions.keys()].sort();
    if (args.list) {
        console.log(JSON.stringify(expectedMatrixTuples, null, 2));
        return;
    }

    let inputs;
    try {
        inputs = readAcquisitionDistInputs(DIST_DIR);
    } catch (error) {
        throw new Error(`Invalid acquisition build/data at ${DIST_DIR}. Build a complete dist or set DIST_DIR before auditing.`, { cause: error });
    }
    const { identity } = inputs;
    const { sourceCommitSha: candidateRevision } = JSON.parse(fs.readFileSync(
        path.join(ROOT, "external/warframe-public-export-plus/raw/.last-sync.json"), "utf8",
    ));
    if (!candidateRevision) throw new Error("Public Export Plus snapshot has no source commit.");
    const runKey = acquisitionRunKey(identity, candidateRevision);
    const shardDir = path.join(OUT_DIR, runKey, args.mode);
    const shardFile = path.join(shardDir, `shard-${args.shardIndex}-of-${args.shardCount}.jsonl`);
    const fullManifest = await buildManifestEntries(args.mode, inputs);
    const manifestById = new Map(fullManifest.map((row) => [row.canonicalId, row]));
    const latestByCase = new Map();
    const infrastructureErrors = [];
    if (!args.reconcileOnly) {
        let shardRows = fullManifest.filter((_, index) => index % args.shardCount === args.shardIndex);
        if (args.limit > 0) shardRows = shardRows.slice(0, args.limit);
        fs.mkdirSync(shardDir, { recursive: true });
        if (args.captureShots) fs.mkdirSync(SHOTS_DIR, { recursive: true });
        if (args.resume) {
            await collectShardCases(shardFile, latestByCase, identity, candidateRevision, args.mode, manifestById, positions);
        } else {
            fs.writeFileSync(shardFile, "", "utf8");
        }
        let recorded = 0;
        let failed = 0;
        let captureFailures = 0;
        let resumed = 0;
        const sampleFailures = [];
        const { server, origin, base } = await startDistServer(inputs);
        try {
            for (const engine of expectedEngines) {
                const enginePositions = [...positions].filter(([, vp]) => vp.engine === engine);
                let browser;
                try {
                    for (const [tuple, vp] of enginePositions) {
                        const queue = [];
                        for (const row of shardRows) {
                            const caseId = acquisitionVisualCaseId(row.canonicalId, vp);
                            const completed = latestByCase.get(caseId)?.rec;
                            if (completed?.passed) {
                                try {
                                    if (args.captureShots) readCaseCapture(completed, runKey);
                                    resumed++;
                                    continue;
                                } catch {
                                    // A DOM pass alone neither supplies nor validates a required PNG.
                                }
                            }
                            queue.push({ row, caseId });
                        }
                        if (!queue.length) continue;
                        browser ??= await LAUNCHERS[engine].launch({ headless: true });
                        let cursor = 0;
                        const worker = async () => {
                            let context;
                            let page;
                            let itemsOnPage = 0;
                            try {
                                while (cursor < queue.length) {
                                    if (!page || page.isClosed() || itemsOnPage >= 250) {
                                        if (context) await context.close();
                                        ({ context, page } = await openE2eContext(browser, { origin }, vp, vp.theme));
                                        itemsOnPage = 0;
                                    }
                                    const item = queue[cursor++];
                                    if (!item) break;
                                    const { row, caseId } = item;
                                    const res = await verifyRowOnPage(page, base, row, vp, identity, runKey, args.captureShots ? caseId : null);
                                    itemsOnPage++;
                                    const timestamp = Date.now();
                                    const receipt = {
                                        schemaVersion: 2, interactionPolicy: ACQUISITION_BROWSER_INTERACTION_POLICY, mode: args.mode,
                                        ...identity, candidateRevision, caseId, canonicalId: row.canonicalId, route: row.route,
                                        engine, engineVersion: browser.version(), viewport: vp.viewport, theme: vp.theme,
                                        inputMode: vp.inputMode, zoomPercent: vp.zoomPercent,
                                        verifiedAtUtc: new Date(timestamp).toISOString(), ...res,
                                    };
                                    fs.appendFileSync(shardFile, JSON.stringify(receipt) + "\n", "utf8");
                                    if (args.shardCount === 1) latestByCase.set(caseId, { rec: receipt, timestamp });
                                    recorded++;
                                    if (args.captureShots && !receipt.capturePath) captureFailures++;
                                    if (!receipt.passed) {
                                        failed++;
                                        if (sampleFailures.length < 10) sampleFailures.push(receipt);
                                    }
                                }
                            } finally {
                                if (context) await context.close();
                            }
                        };
                        const workers = await Promise.allSettled(Array.from({ length: Math.min(args.workers, queue.length) }, worker));
                        for (const result of workers) if (result.status === "rejected") {
                            infrastructureErrors.push({ matrixTuple: tuple, error: String(result.reason) });
                        }
                    }
                } catch (error) {
                    infrastructureErrors.push({ engine, error: String(error) });
                } finally {
                    if (browser?.isConnected()) await browser.close();
                }
            }
        } finally {
            await new Promise(resolve => server.close(resolve));
        }
        if (args.shardCount > 1) {
            const pending = shardRows.length * positions.size - recorded - resumed;
            console.log(JSON.stringify({
                shard: `${args.shardIndex}/${args.shardCount}`, recorded, resumed, passed: recorded - failed,
                failed, pending, captureFailures, infrastructureErrors, sampleFailures,
            }, null, 2));
            if (failed || pending || captureFailures || infrastructureErrors.length) process.exitCode = 1;
            return;
        }
    }

    // Reconcile only current build/data shards, restricted to the requested manifest and matrix.
    if (fs.existsSync(shardDir)) {
        const shardFiles = fs.readdirSync(shardDir).filter((f) => /^shard-\d+-of-\d+\.jsonl$/.test(f)).sort();
        for (const name of shardFiles) {
            const file = path.join(shardDir, name);
            if (args.reconcileOnly || file !== shardFile) {
                await collectShardCases(file, latestByCase, identity, candidateRevision, args.mode, manifestById, positions);
            }
        }
    }

    const byId = new Map();
    const capturesByTuple = new Map();
    const coverageByTuple = new Map(expectedMatrixTuples.map(tuple => [tuple, { passed: 0, failed: 0, pending: fullManifest.length }]));
    let rejectedCapturesCount = 0;
    const sampleRejectedCaptures = [];
    const rejectCapture = (caseId, error) => {
        rejectedCapturesCount++;
        if (sampleRejectedCaptures.length < 10) sampleRejectedCaptures.push({ caseId, error });
    };
    for (const { rec } of latestByCase.values()) {
        let aggregate = byId.get(rec.canonicalId);
        if (!aggregate) {
            aggregate = {
                canonicalId: rec.canonicalId,
                revision: candidateRevision,
                ...identity,
                engines: new Set(),
                viewports: new Set(),
                themes: new Set(),
                matrixTuples: new Set(),
                renderedPassed: true,
                errors: [],
            };
            byId.set(rec.canonicalId, aggregate);
        }
        const tuple = acquisitionBrowserMatrixTuple(rec);
        aggregate.engines.add(rec.engine);
        aggregate.viewports.add(rec.viewport);
        aggregate.themes.add(rec.theme);
        aggregate.matrixTuples.add(tuple);
        const coverage = coverageByTuple.get(tuple);
        coverage.pending--;
        if (rec.passed) coverage.passed++;
        else {
            coverage.failed++;
            aggregate.renderedPassed = false;
            aggregate.errors.push(`${tuple}: ${Array.isArray(rec.errors) ? rec.errors.join("; ") : "failed"}`);
        }
        if (rec.capturePath) {
            const captures = capturesByTuple.get(tuple) ?? [];
            captures.push(rec);
            capturesByTuple.set(tuple, captures);
        } else if (typeof rec.captureError === "string") rejectCapture(rec.caseId, rec.captureError);
    }
    latestByCase.clear();

    const summaryOut = resolveSummaryOut(args.mode);
    const visualReceiptFiles = [];
    let captureCount = 0;
    if (capturesByTuple.size) fs.mkdirSync(SHOTS_DIR, { recursive: true });
    for (const tuple of expectedMatrixTuples) {
        const captures = capturesByTuple.get(tuple);
        if (!captures?.length) continue;
        const { visualCaseCount, ...file } = await writeVisualReceipt(summaryOut, tuple, captures, runKey, args.mode, identity, candidateRevision, rejectCapture);
        captureCount += visualCaseCount;
        visualReceiptFiles.push(file);
        capturesByTuple.delete(tuple);
    }

    const records = [...byId.values()].map(({ engines, viewports, themes, matrixTuples, errors, ...record }) => ({
        ...record,
        engines: [...engines].sort(),
        viewports: [...viewports].sort(),
        themes: [...themes].sort(),
        matrixTuples: [...matrixTuples].sort(),
        renderedPassed: record.renderedPassed && matrixTuples.size === positions.size,
        ...(errors.length ? { errors } : {}),
    }));
    const missingCanonicalIdsCount = fullManifest.length - records.length;
    const incompleteMatrixCount = records.filter(rec => rec.matrixTuples.length !== positions.size).length;
    const failedRecords = records.filter(rec => rec.errors?.length);
    const renderedPassedCount = records.filter(rec => rec.renderedPassed).length;
    const requiredCaseCount = fullManifest.length * positions.size;
    const uncapturedCaseCount = requiredCaseCount - captureCount;
    const releaseGridSelected = args.mode === "full" && hasExactAcquisitionReleaseGrid(expectedMatrixTuples);
    const summary = {
        schemaVersion: 2,
        interactionPolicy: ACQUISITION_BROWSER_INTERACTION_POLICY,
        generatedAtUtc: new Date().toISOString(),
        ...identity,
        candidateRevision,
        mode: args.mode,
        manifestScope: args.mode === "full" ? "Published Codex dossiers plus named priority records; excludes other canonical IDs"
            : "Named priority dossier records",
        expectedEngines,
        expectedViewports,
        expectedMatrixTuples,
        releaseGridSelected,
        zoomMechanics: "200% desktop reflow emulation: 683×384 CSS px / DPR 2; not native browser-chrome zoom",
        syntheticClock: new Date(FIXTURE_EPOCH).toISOString(),
        worldStateFixtureSha256: sha256(JSON.stringify([SYNTHETIC_WORLD_STATE, SYNTHETIC_OFFICIAL_STATE])),
        externalNetwork: "Only served dist and synthetic World State fixtures; other external requests blocked",
        coverageByTuple: Object.fromEntries(coverageByTuple),
        domReceiptShardDir: toPortablePath(shardDir),
        manifestExpectedTotal: fullManifest.length,
        uniqueCanonicalIdsAttempted: records.length,
        missingCanonicalIdsCount,
        incompleteMatrixCount,
        renderedPassedCount,
        renderedFailedCount: failedRecords.length,
        renderedPendingCount: fullManifest.length - renderedPassedCount - failedRecords.length,
        requiredCaseCount,
        captureCount,
        uncapturedCaseCount,
        visualReview: "Individual verdicts in visualReceiptFiles; capture is not visual approval",
        rejectedCapturesCount,
        sampleRejectedCaptures,
        visualReceiptFiles,
        infrastructureErrors,
        sampleFailures: failedRecords.slice(0, 20),
        records,
    };
    writeReceipt(summaryOut, summary);
    console.log(JSON.stringify({ ...summary, records: `[${records.length} records]` }, null, 2));
    if (failedRecords.length || missingCanonicalIdsCount || incompleteMatrixCount || infrastructureErrors.length
        || (args.captureShots && (uncapturedCaseCount || rejectedCapturesCount))) process.exitCode = 1;
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
