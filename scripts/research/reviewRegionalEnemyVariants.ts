import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { researchFingerprint } from "../lib/researchFingerprint";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const base = "scripts/data/acquisition-overhaul/";
const coveragePath = base + "item-source-coverage.v1.json";
const reviewsPath = base + "research-reviews.v1.json";
const migrationPath = base + "regional-variant-review-migration.v1.json";
const itemId = "items:/Lotus/Types/Items/MiscItems/Salvage";
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const save = async (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2) + "\n", "utf8");
const snapshot = JSON.parse(gunzipSync(await readFile("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as { acquisitionRoutes: AcquisitionRoute[] };
const existingReviewKeys = new Set((await readJson(reviewsPath)).reviews.map((r: { key: string }) => r.key));
const routes = snapshot.acquisitionRoutes.filter(r => r.id.startsWith("route:regional-enemy-resource/")
    && !existingReviewKeys.has(r.rewardItemId + "|" + r.sourceId));
const coverage = await readJson(coveragePath);
const reviews = await readJson(reviewsPath);
const item = coverage.items.find((x: { itemId: string }) => x.itemId === itemId);

const keys = routes.map(r => r.rewardItemId + "|" + r.sourceId);
if (new Set(keys).size !== keys.length) throw new Error("Duplicate regional enemy review keys");
const salvageRoutes = snapshot.acquisitionRoutes.filter(r => r.rewardItemId === itemId).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const fingerprint = researchFingerprint(salvageRoutes);
const existingKeys = new Set(reviews.reviews.map((r: { key: string }) => r.key));
if (item && !routes.length && item.routeFingerprint === fingerprint) {
    console.log("Regional enemy reviews already recorded.");
    process.exit(0);
}
if (!item || routes.length !== 104 || new Set(routes.map(r => r.id)).size !== 104
    || keys.some(key => existingKeys.has(key))) throw new Error("Unexpected regional variant inventory");
const previousSources = new Set<string>(item.sources.map((s: { sourceId: string }) => s.sourceId));
const added = routes.filter(r => r.rewardItemId === itemId).map(r => r.sourceId).sort();
if (added.length !== 17 || added.some(s => previousSources.has(s))
    || [...previousSources].some(s => !salvageRoutes.some(r => r.sourceId === s))) throw new Error("Unexpected Salvage source changes");
const poolHash = createHash("sha256").update(await readFile("scripts/data/region-resource-pools.v1.json")).digest("hex");
for (const route of routes) {
    if (route.sourceKind !== "enemy" || route.chance.kind !== "conditional" || route.chance.trigger?.kind !== "known"
        || route.chance.trigger.value !== 0.07 || route.evidence.length !== 3) throw new Error("Unexpected enemy facts " + route.id);
    const key = route.rewardItemId + "|" + route.sourceId;
    const fields = {
        routeIds: JSON.stringify([route.id]),
        quantity: JSON.stringify([[route.quantityMin, route.quantityMax]]),
        chance: JSON.stringify([route.chance]),
        prerequisites: JSON.stringify([{ disposition: route.prerequisitesDisposition, gates: route.prerequisites }]),
        costs: JSON.stringify([{ disposition: route.costsDisposition, costs: route.costs }]),
        scope: "Regional enemy resource roll only. Other enemy variants and mission-specific access remain under review.",
    };
    const evidence = route.evidence.map(e => ({ url: e.sourceUrl, scope: e.field,
        version: e.recordKey ? "SHA-256 " + e.recordKey : e.sourceUrl.includes("oldid=") ? "Pinned Wiki revision" : "Regional pool SHA-256 " + poolHash }));
    reviews.reviews.push({ key, itemId: route.rewardItemId, sourceId: route.sourceId, scope: "regional-enemy-resource",
        status: "in progress", disposition: "Documented enemy roll and regional selection reviewed", fields, evidence,
        nextAction: "Verify mission-specific enemy access and review remaining acquisition methods for the item.",
        reviewedAt: "2026-12-17", fingerprint: researchFingerprint([route]) });
    if (route.rewardItemId === itemId) item.sources.push({ sourceId: route.sourceId, reviewKey: key });
}
item.sources.sort((a: { sourceId: string }, b: { sourceId: string }) => a.sourceId.localeCompare(b.sourceId, "en"));
const previousFingerprint = item.routeFingerprint;
item.routeFingerprint = fingerprint;
await save(migrationPath, { schemaVersion: 1, itemId, previousFingerprint, currentFingerprint: fingerprint,
    addedSources: added, reviewKeys: [...keys].sort(), poolSha256: poolHash,
    reason: "Pinned Uranus and Kuva Fortress enemy lists and official enemy resource rolls establish these conditional routes." });
await save(reviewsPath, reviews);
await save(coveragePath, coverage);
console.log("Recorded " + routes.length + " regional variant reviews.");
