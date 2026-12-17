import { readFile, writeFile } from "node:fs/promises";
import { sha256SourceText } from "../lib/sourceTextHash";
import { gunzipSync } from "node:zlib";
import { researchFingerprint } from "../lib/researchFingerprint";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const base = "scripts/data/acquisition-overhaul/";
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const save = async (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2) + "\n", "utf8");
const snapshot = JSON.parse(gunzipSync(await readFile("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as { acquisitionRoutes: AcquisitionRoute[] };
const coverage = await readJson(base + "item-source-coverage.v1.json");
const reviews = await readJson(base + "research-reviews.v1.json");
const tusk = await readJson("scripts/data/regional-tusk-enemies.v1.json");
const sourceIds = new Set<string>(tusk.regions.flatMap((r: { enemies: string[] }) => r.enemies.map(name => "data:resourcebyavatar/" + name.toLowerCase().replace(/ /g, "-"))));
const itemId = "items:/Lotus/Types/Items/MiscItems/Ferrite";
const item = coverage.items.find((x: { itemId: string }) => x.itemId === itemId);
const existing = new Set<string>(reviews.reviews.map((r: { key: string }) => r.key));
const routes = snapshot.acquisitionRoutes.filter(r => r.id.startsWith("route:regional-enemy-resource/") && sourceIds.has(r.sourceId));
const ferrite = snapshot.acquisitionRoutes.filter(r => r.rewardItemId === itemId).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const fingerprint = researchFingerprint(ferrite);
if (!item) throw new Error("Missing Ferrite coverage");
if (item.routeFingerprint === fingerprint && routes.every(r => existing.has(r.rewardItemId + "|" + r.sourceId))) {
    console.log("Tusk regional reviews already recorded.");
    process.exit(0);
}
const added = routes.filter(r => r.rewardItemId === itemId).map(r => r.sourceId).sort();
if (sourceIds.size !== 13 || routes.length !== 52 || added.length !== 13 || new Set(added).size !== 13
    || routes.some(r => existing.has(r.rewardItemId + "|" + r.sourceId) || r.context.locationLabel !== "Plains of Eidolon"
        || r.chance.kind !== "conditional" || r.chance.trigger?.kind !== "known" || r.chance.trigger.value !== 0.07))
    throw new Error("Unexpected Tusk regional inventory");
const poolHash = sha256SourceText(await readFile("scripts/data/region-resource-pools.v1.json", "utf8"));
const listHash = sha256SourceText(await readFile("scripts/data/regional-tusk-enemies.v1.json", "utf8"));
for (const route of routes) {
    const key = route.rewardItemId + "|" + route.sourceId;
    const fields = {
        routeIds: JSON.stringify([route.id]), quantity: JSON.stringify([[route.quantityMin, route.quantityMax]]),
        chance: JSON.stringify([route.chance]),
        prerequisites: JSON.stringify([{ disposition: route.prerequisitesDisposition, gates: route.prerequisites }]),
        costs: JSON.stringify([{ disposition: route.costsDisposition, costs: route.costs }]),
        scope: "Documented Tusk variant regional roll on the Plains of Eidolon where the enemy spawns. Individual mission access remains under review.",
    };
    const evidence = route.evidence.map(e => ({ url: e.sourceUrl, scope: e.field,
        version: e.recordKey ? "SHA-256 " + e.recordKey : "Regional research SHA-256 " + (e.dataset.includes("enemy list") ? listHash : poolHash) }));
    reviews.reviews.push({ key, itemId: route.rewardItemId, sourceId: route.sourceId, scope: "regional-enemy-resource",
        status: "in progress", disposition: "Documented Tusk enemy roll and regional selection reviewed", fields, evidence,
        nextAction: "Verify mission-specific enemy access and review remaining acquisition methods for the item.",
        reviewedAt: "2026-12-17", fingerprint: researchFingerprint([route]) });
}
for (const sourceId of added) item.sources.push({ sourceId, reviewKey: itemId + "|" + sourceId });
item.sources.sort((a: { sourceId: string }, b: { sourceId: string }) => a.sourceId.localeCompare(b.sourceId, "en"));
const previousFingerprint = item.routeFingerprint;
item.routeFingerprint = fingerprint;
await save(base + "regional-tusk-review-migration.v1.json", {
    schemaVersion: 1, itemId, previousFingerprint, currentFingerprint: fingerprint, addedSources: added,
    addedRouteIds: routes.filter(r => r.rewardItemId === itemId).map(r => r.id).sort(),
    reviewKeys: routes.map(r => r.rewardItemId + "|" + r.sourceId).sort(), listSha256: listHash, poolSha256: poolHash,
    reason: "Named Tusk variants are documented on the Plains of Eidolon. Its mission lists the Earth resource pool. Identical Tusk Hellion table rows are consolidated without adding chances.",
});
await save(base + "research-reviews.v1.json", reviews);
await save(base + "item-source-coverage.v1.json", coverage);
console.log("Recorded " + routes.length + " Tusk regional reviews.");