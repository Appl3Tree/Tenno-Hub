import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { getVendorAcquisitionSupplements, resolveAcquisitionIdentity } from "../../src/catalog/items/itemAcquisition.ts";
import { normalizeAcquisitionRouteVendorIds } from "../../src/domain/items/acquisitionBucketLoader.ts";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification.ts";
import {
    computeAuthoritativeDossierSummary,
    getAcquisitionItemDetailRef,
    getAcquisitionItemDisplayName,
    getAcquisitionProgressionLabel,
    getAcquisitionSourceDisplayLabel,
    getDossierRelicAvailabilityLabel,
    isDossierVaultedRelic,
} from "../../src/components/dossier/dossierPrebuiltProjection.ts";
import { deriveAcquisitionSourceLabel, dossierBucketForPath } from "../../src/components/dossier/projectedDossierAssets.ts";
import { seedInventoryMeta } from "../../src/domain/catalog/inventoryMetaLoader.ts";
import { resolveCatalogMediaEntry, seedCatalogMediaManifest } from "../../src/domain/catalog/catalogMedia.ts";
import { buildProjectedCatalogMedia } from "../../src/components/media/catalogThumbProjection.ts";
import { getDossierDisplayName } from "../../src/domain/dossier/dossierIdentity.ts";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog.ts";
import { ACQUISITION_BUCKET_COUNT, hashAcquisitionId } from "../../src/domain/items/acquisitionRouteBuckets.ts";
import { ENDO_CURRENCY_ID } from "../../src/domain/items/acquisitionCurrencies.ts";
import { parseItemBalanceGateId } from "../../src/domain/logic/itemBalanceGate.ts";
import { PRODUCTION_CRAFTING_RECIPES } from "../../src/domain/items/productionFarmingRecipes.ts";
import salvageRegionalLocations from "../../src/domain/items/salvageRegionalLocations.v1.json" with { type: "json" };
import { getCatalogSearchEntries, getSearchDetailRefForCatalogId } from "../../src/domain/search/globalSearch.ts";
import { DOSSIER_PROJECTION_ASSET_DIR, DOSSIER_PROJECTION_BUCKET_COUNT, DOSSIER_PROJECTION_SCHEMA, parseAcquisitionManifest, readVerifiedAcquisitionAsset } from "./acquisitionPublicAssets.ts";

const outputDir = path.resolve(process.argv[2]);
const publicDir = path.resolve("public");
const { manifest } = parseAcquisitionManifest(readFileSync(0));

function itemRef(id) {
    const name = getAcquisitionItemDisplayName(id);
    const ref = name ? getAcquisitionItemDetailRef(id) : null;
    return ref ? { name, kind: ref.kind, path: ref.id } : undefined;
}

const buckets = Array.from({ length: DOSSIER_PROJECTION_BUCKET_COUNT }, (_, bucket) => ({
    schemaVersion: DOSSIER_PROJECTION_SCHEMA, bucket, summaries: {}, acquisition: {}, itemRefs: {}, sourceLabels: {}, routeAvailability: {}, vaultedRelicIds: new Set(), relicAvailability: {},
}));
const progressionLabels = {};

function addSourceLabel(bucket, id) {
    if (!id || Object.hasOwn(bucket.sourceLabels, id)) return;
    const label = getAcquisitionSourceDisplayLabel(id);
    if (label && label !== deriveAcquisitionSourceLabel(id)) bucket.sourceLabels[id] = label;
}

const KIND_CODE = { item: 0, mod: 1, arcane: 2 };

function packItemRef(id, ref) {
    const derivedPath = id.slice(id.indexOf(":") + 1);
    return ref.path === derivedPath ? [ref.name, KIND_CODE[ref.kind]] : [ref.name, KIND_CODE[ref.kind], ref.path];
}

function packSummary(summary) {
    const out = {};
    for (const [key, value] of Object.entries(summary)) {
        if ((value === false && key !== "rawTradable") || value == null) continue;
        if (Array.isArray(value) && value.length === 0) continue;
        out[key] = value;
    }
    return out;
}

function addItemRef(bucket, id) {
    if (!id || Object.hasOwn(bucket.itemRefs, id)) return;
    const ref = itemRef(id);
    if (ref) bucket.itemRefs[id] = packItemRef(id, ref);
}

function includeGate(bucket, gate) {
    const label = getAcquisitionProgressionLabel(gate.id);
    if (label) progressionLabels[gate.id] = label;
    addItemRef(bucket, parseItemBalanceGateId(gate.id)?.itemId ?? gate.id);
}

function includeRouteLabels(bucket, route) {
    addSourceLabel(bucket, route.sourceId);
    addSourceLabel(bucket, route.context.nodeId);
    const relicId = route.context.baseRelicId ?? route.rewardItemId;
    if (isDossierVaultedRelic(relicId)) bucket.vaultedRelicIds.add(relicId);
    const relicLabel = getDossierRelicAvailabilityLabel(relicId);
    if (relicLabel) bucket.relicAvailability[relicId] = relicLabel;
    for (const input of route.inputs) addItemRef(bucket, input.itemId);
    for (const cost of route.costs) addItemRef(bucket, cost.currencyId);
    for (const gate of route.prerequisites) includeGate(bucket, gate);
}

// Use the exact fingerprinted routes published by this build, not the legacy audit copy.
const routesById = new Map();
for (const asset of Object.values(manifest.assets.buckets)) {
    const { routes } = JSON.parse(gunzipSync(readVerifiedAcquisitionAsset(publicDir, asset)));
    for (const row of routes) {
        const route = normalizeAcquisitionRouteVendorIds(row);
        let rows = routesById.get(route.rewardItemId);
        if (!rows) routesById.set(route.rewardItemId, rows = []);
        rows.push(route);
    }
}
const salvageBucket = buckets[dossierBucketForPath("items:/Lotus/Types/Items/MiscItems/Salvage", DOSSIER_PROJECTION_BUCKET_COUNT)];
for (const row of salvageRegionalLocations) {
    addSourceLabel(salvageBucket, row.sourceId);
    for (const gate of row.prerequisites) includeGate(salvageBucket, gate);
}

const inventoryMeta = JSON.parse(gunzipSync(readFileSync(path.join(publicDir, "data/inventory-item-meta.v1.auto.json.gz"))));
seedInventoryMeta(inventoryMeta);
const mediaManifestPath = path.join(publicDir, "data/catalog-media.v1.auto.json.gz");
try {
    seedCatalogMediaManifest(JSON.parse(gunzipSync(readFileSync(mediaManifestPath))));
} catch {
    // Allow builds without a local media manifest to fall back to CatalogThumb at runtime.
}
const detailDir = path.join(publicDir, "data/entity-details/v1");
const entityDetails = new Map();
for (const name of readdirSync(detailDir)) {
    if (!name.endsWith(".json.gz")) continue;
    const { entities } = JSON.parse(gunzipSync(readFileSync(path.join(detailDir, name))));
    for (const [id, detail] of Object.entries(entities)) entityDetails.set(id, detail);
}

const refs = new Map();
function addDossier(ref) {
    if (ref) refs.set(`${ref.kind}:${ref.id}`, { kind: ref.kind, id: ref.id });
}
for (const row of getCatalogSearchEntries()) addDossier(row);
const catalogIds = Object.keys(FULL_CATALOG.recordsById);
for (const id of catalogIds) addDossier(getSearchDetailRefForCatalogId(id));
addDossier(getAcquisitionItemDetailRef(ENDO_CURRENCY_ID));
for (const row of inventoryMeta) {
    if (!row.uniqueName) continue;
    const kind = row.category === "Mods" ? "mod" : row.category === "Arcanes" ? "arcane" : "item";
    addDossier({ kind, id: row.uniqueName });
}
for (const [key, ref] of refs) {
    const summary = computeAuthoritativeDossierSummary(ref, entityDetails.get(ref.id) ?? null);
    if (!summary) continue;
    const resolvedMedia = resolveCatalogMediaEntry({
        id: summary.catalogId ?? summary.id,
        name: getDossierDisplayName(summary.name, ref.id, ref.kind),
        kind: ref.kind,
        spoilerProtection: true,
        completedPrereqs: {},
    });
    const thumbMedia = buildProjectedCatalogMedia(resolvedMedia);
    if (thumbMedia) {
        summary.thumbMedia = thumbMedia;
    }
    const bucket = buckets[dossierBucketForPath(ref.id, DOSSIER_PROJECTION_BUCKET_COUNT)];
    bucket.summaries[key] = packSummary(summary);
    if (summary.catalogId && !Object.hasOwn(bucket.itemRefs, summary.catalogId)) {
        bucket.itemRefs[summary.catalogId] = packItemRef(summary.catalogId, { name: summary.name, kind: ref.kind, path: ref.id });
    }
}

const { byCatalogId: dispositions } = JSON.parse(gunzipSync(readVerifiedAcquisitionAsset(publicDir, manifest.assets.dispositions)));
const visited = new Set();
const vendorByRouteId = new Map();
// Advisory 2-hash Bloom filter for speculative direct-bucket preloads (16,384 bits).
// A hash collision can start an unused request, but cannot select a route or authorize an action.
const directRouteHints = Buffer.alloc(1 << 11);
for (const id of new Set([...catalogIds, ...routesById.keys(), ...Object.keys(PRODUCTION_CRAFTING_RECIPES)])) {
    const identity = resolveAcquisitionIdentity(id);
    const { catalogId, routeCatalogId, canShowAcquisitionRoutes, authoritativeDisposition } = identity;
    if (visited.has(catalogId)) continue;
    visited.add(catalogId);
    const bucket = buckets[dossierBucketForPath(catalogId, DOSSIER_PROJECTION_BUCKET_COUNT)];
    const routes = routesById.get(routeCatalogId);
    if (canShowAcquisitionRoutes && catalogId === routeCatalogId && routes?.length) {
        const routeHash = hashAcquisitionId(catalogId);
        const h1 = (routeHash >>> 18) & 0x3fff;
        const h2 = (routeHash >>> 4) & 0x3fff;
        directRouteHints[h1 >>> 3] |= 1 << (h1 & 7);
        directRouteHints[h2 >>> 3] |= 1 << (h2 & 7);
    }
    const recipes = canShowAcquisitionRoutes ? PRODUCTION_CRAFTING_RECIPES[catalogId] : undefined;
    let vendorRoutes = vendorByRouteId.get(routeCatalogId);
    if (canShowAcquisitionRoutes && !vendorRoutes) {
        vendorRoutes = getVendorAcquisitionSupplements(routeCatalogId, routes ?? []);
        vendorByRouteId.set(routeCatalogId, vendorRoutes);
    }
    if (routes?.length || recipes?.length || vendorRoutes?.length || catalogId !== routeCatalogId) {
        bucket.acquisition[catalogId] = {
            routeCatalogId,
            hasBucketRoutes: canShowAcquisitionRoutes && Boolean(routes?.length),
            ...(recipes?.length ? { recipes } : {}),
            ...(vendorRoutes?.length ? { vendorRoutes } : {}),
        };
    }
    if (canShowAcquisitionRoutes) {
        for (const rows of [routes, vendorRoutes]) {
            if (!rows) continue;
            for (const row of rows) {
                includeRouteLabels(bucket, row);
                const availability = classifyRouteAvailability(normalizeAcquisitionRouteVendorIds(row));
                if (availability !== "permanent") bucket.routeAvailability[row.id] = availability;
            }
        }
    }
    for (const recipe of recipes ?? []) {
        for (const part of recipe.blueprints) addItemRef(bucket, part.itemId);
        for (const part of recipe.ingredients) addItemRef(bucket, part.itemId);
    }
    const disposition = authoritativeDisposition ?? dispositions[catalogId] ?? dispositions[id];
    if (disposition?.redirectTargetId) addItemRef(bucket, disposition.redirectTargetId);
}

mkdirSync(outputDir, { recursive: true });
const assets = [];
for (const bucket of buckets) {
    const json = JSON.stringify({ ...bucket, vaultedRelicIds: [...bucket.vaultedRelicIds] });
    const compressed = gzipSync(json);
    const sha256 = createHash("sha256").update(compressed).digest("hex");
    const name = `${String(bucket.bucket).padStart(3, "0")}.${sha256.slice(0, 12)}.json.gz`;
    writeFileSync(path.join(outputDir, name), compressed);
    assets.push({ path: `${DOSSIER_PROJECTION_ASSET_DIR}/${name}`, bytes: compressed.length, sha256,
        uncompressedSha256: createHash("sha256").update(json).digest("hex") });
}
writeFileSync(path.join(outputDir, "projection.json"), JSON.stringify({
    manifest: { schemaVersion: DOSSIER_PROJECTION_SCHEMA, acquisitionManifestVersion: manifest.manifestVersion, assets },
    progressionLabels,
    directRouteHints: directRouteHints.toString("base64"),
    routeHashes: Array.from({ length: ACQUISITION_BUCKET_COUNT }, (_, bucket) => manifest.assets.buckets[String(bucket).padStart(3, "0")]?.sha256.slice(0, 12) ?? ""),
}));
