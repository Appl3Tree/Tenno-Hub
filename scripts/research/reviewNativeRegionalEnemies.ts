import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { researchFingerprint } from "../lib/researchFingerprint";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const base = "scripts/data/acquisition-overhaul/";
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const save = async (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2) + "\n", "utf8");
const coveragePath = base + "item-source-coverage.v1.json";
const reviewsPath = base + "research-reviews.v1.json";
const migrationPath = base + "regional-native-review-migration.v1.json";
const itemId = "items:/Lotus/Types/Items/MiscItems/Salvage";
const snapshot = JSON.parse(gunzipSync(await readFile("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as { acquisitionRoutes: AcquisitionRoute[] };
const coverage = await readJson(coveragePath);
const reviews = await readJson(reviewsPath);
const item = coverage.items.find((x: { itemId: string }) => x.itemId === itemId);
if (!item) throw new Error("Missing Salvage coverage");
const existing = new Set<string>(reviews.reviews.map((r: { key: string }) => r.key));
const routes = snapshot.acquisitionRoutes.filter(r => r.id.startsWith("route:regional-enemy-resource/") && !existing.has(r.rewardItemId + "|" + r.sourceId));
const salvage = snapshot.acquisitionRoutes.filter(r => r.rewardItemId === itemId).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const fingerprint = researchFingerprint(salvage);
if (!routes.length && item.routeFingerprint === fingerprint) {
    console.log("Native regional reviews already recorded.");
    process.exit(0);
}
const grouped = new Map<string, AcquisitionRoute[]>();
for (const r of routes) {
    const key = r.rewardItemId + "|" + r.sourceId;
    const group = grouped.get(key) ?? [];
    group.push(r);
    grouped.set(key, group);
}
const added = [...new Set(routes.filter(r => r.rewardItemId === itemId).map(r => r.sourceId))].sort();
const previous = new Set<string>(item.sources.map((s: { sourceId: string }) => s.sourceId));
if (routes.length !== 502 || grouped.size !== 306 || added.length !== 14 || added.some(s => previous.has(s))
    || [...previous].some(s => !salvage.some(r => r.sourceId === s))) throw new Error("Unexpected native regional inventory");
const poolHash = createHash("sha256").update(await readFile("scripts/data/region-resource-pools.v1.json")).digest("hex");
const listHash = createHash("sha256").update(await readFile("scripts/data/regional-enemy-lists.v1.json")).digest("hex");
for (const [key, group] of grouped) {
    if (group.some(r => r.chance.kind !== "conditional" || r.chance.trigger?.kind !== "known" || r.chance.trigger.value !== 0.07))
        throw new Error("Unexpected native enemy roll " + key);
    const evidence = [...new Map(group.flatMap(r => r.evidence).map(e => [e.sourceUrl + "|" + e.field, {
        url: e.sourceUrl, scope: e.field,
        version: e.recordKey ? "SHA-256 " + e.recordKey : e.sourceUrl.includes("oldid=") ? "Pinned Wiki revision" : "Regional pool SHA-256 " + poolHash,
    }])).values()];
    reviews.reviews.push({ key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId,
        scope: "regional-enemy-resource", status: "in progress", disposition: "Native faction regional rolls reviewed",
        fields: { routeIds: JSON.stringify(group.map(r => r.id)), quantity: JSON.stringify(group.map(r => [r.quantityMin, r.quantityMax])),
            chance: JSON.stringify(group.map(r => r.chance)),
            prerequisites: JSON.stringify(group.map(r => ({ disposition: r.prerequisitesDisposition, gates: r.prerequisites }))),
            costs: JSON.stringify(group.map(r => ({ disposition: r.costsDisposition, costs: r.costs }))),
            scope: "Native faction regional rolls only. Mission-specific spawn conditions and other methods remain under review." },
        evidence, nextAction: "Verify mission-specific spawn conditions and remaining acquisition methods for this item.",
        reviewedAt: "2026-12-17", fingerprint: researchFingerprint(group) });
}
for (const sourceId of added) item.sources.push({ sourceId, reviewKey: itemId + "|" + sourceId });
item.sources.sort((a: { sourceId: string }, b: { sourceId: string }) => a.sourceId.localeCompare(b.sourceId, "en"));
const previousFingerprint = item.routeFingerprint;
item.routeFingerprint = fingerprint;
await save(migrationPath, { schemaVersion: 1, itemId, previousFingerprint, currentFingerprint: fingerprint,
    addedSources: added, reviewKeys: [...grouped.keys()].sort(), poolSha256: poolHash, listSha256: listHash,
    reason: "Pinned native-faction lists and official enemy rolls establish these regional opportunities." });
await save(reviewsPath, reviews);
await save(coveragePath, coverage);
console.log("Recorded " + grouped.size + " grouped native regional reviews.");
