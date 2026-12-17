import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { researchFingerprint } from "../lib/researchFingerprint";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const base = "scripts/data/acquisition-overhaul/";
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const save = async (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2) + "\n", "utf8");
const manifestPath = "scripts/data/regional-enemy-existing-lists.v1.json";
const manifest = await readJson(manifestPath) as { regions: Array<{ page: string; enemies: string[] }> };
const listHash = createHash("sha256").update(await readFile(manifestPath)).digest("hex");
const snapshot = JSON.parse(gunzipSync(await readFile("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as { acquisitionRoutes: AcquisitionRoute[] };
const reviews = await readJson(base + "research-reviews.v1.json");
const migrationPath = base + "regional-context-review-migration.v1.json";
const targets = new Set(manifest.regions.flatMap(r => r.enemies.map(n => "data:resourcebyavatar/" + n.toLowerCase().replace(/ /g, "-") + "|" + r.page)));
const additions = snapshot.acquisitionRoutes.filter(r => r.id.startsWith("route:regional-enemy-resource/")
    && targets.has(r.sourceId + "|" + r.context.locationLabel));
const addedIds = new Set(additions.map(r => r.id));
const keys = new Set(additions.map(r => r.rewardItemId + "|" + r.sourceId));
const byKey = new Map<string, AcquisitionRoute[]>();
for (const r of snapshot.acquisitionRoutes) {
    const key = r.rewardItemId + "|" + r.sourceId;
    if (!keys.has(key)) continue;
    const group = byKey.get(key) ?? [];
    group.push(r); byKey.set(key, group);
}
const reviewByKey = new Map<string, { key: string; scope: string; fingerprint: string; evidence: unknown[]; [key: string]: unknown }>(
    reviews.reviews.map((r: { key: string; scope: string; fingerprint: string; evidence: unknown[] }) => [r.key, r]));
if (keys.size === 40 && [...keys].every(key => reviewByKey.get(key)?.fingerprint === researchFingerprint(byKey.get(key)))) {
    console.log("Regional context reviews already recorded.");
    process.exit(0);
}
if (additions.length !== 64 || addedIds.size !== 64 || keys.size !== 40
    || additions.some(r => r.rewardItemId.endsWith("/Salvage") || r.chance.kind !== "conditional"
        || r.chance.trigger?.kind !== "known" || r.chance.trigger.value !== 0.07))
    throw new Error("Unexpected regional context additions");
const changed: Array<{ key: string; from: string; to: string; priorReview: unknown }> = [];
const created: string[] = [];
const poolHash = createHash("sha256").update(await readFile("scripts/data/region-resource-pools.v1.json")).digest("hex");
for (const [key, group] of byKey) {
    const prior = reviewByKey.get(key);
    const previousFacts = group.filter(r => !addedIds.has(r.id));
    const fingerprint = researchFingerprint(group);
    const evidence = [...new Map(group.flatMap(r => r.evidence).map(e => [e.sourceUrl + "|" + e.field, {
        url: e.sourceUrl, scope: e.field,
        version: e.recordKey ? "SHA-256 " + e.recordKey : e.sourceUrl.includes("oldid=") ? "Pinned Wiki revision" : "Regional pool SHA-256 " + poolHash,
    }])).values()];
    const fields = { routeIds: JSON.stringify(group.map(r => r.id)), quantity: JSON.stringify(group.map(r => [r.quantityMin, r.quantityMax])),
        chance: JSON.stringify(group.map(r => r.chance)),
        prerequisites: JSON.stringify(group.map(r => ({ disposition: r.prerequisitesDisposition, gates: r.prerequisites }))),
        costs: JSON.stringify(group.map(r => ({ disposition: r.costsDisposition, costs: r.costs }))),
        scope: "Native faction regional rolls only. Mission-specific spawn conditions and other methods remain under review." };
    if (prior) {
        if (prior.scope !== "regional-enemy-resource" || !previousFacts.length || prior.fingerprint !== researchFingerprint(previousFacts))
            throw new Error("Stale prior regional review: " + key);
        changed.push({ key, from: prior.fingerprint, to: fingerprint, priorReview: structuredClone(prior) });
        Object.assign(prior, { fields, evidence, fingerprint, reviewedAt: "2026-12-17" });
    } else {
        if (previousFacts.length) throw new Error("Unreviewed previous facts: " + key);
        created.push(key);
        reviews.reviews.push({ key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId,
            scope: "regional-enemy-resource", status: "in progress", disposition: "Native faction regional rolls reviewed",
            fields, evidence, nextAction: "Verify mission-specific spawn conditions and remaining acquisition methods for this item.",
            reviewedAt: "2026-12-17", fingerprint });
    }
}
if (changed.length !== 8 || created.length !== 32) throw new Error("Unexpected regional review migration counts");
await save(migrationPath, { schemaVersion: 1, listSha256: listHash, poolSha256: poolHash,
    addedRouteIds: [...addedIds].sort(), changed, created: created.sort(),
    reason: "Additional native-faction regions are distinct opportunities for previously reviewed enemies." });
await save(base + "research-reviews.v1.json", reviews);
console.log("Migrated " + changed.length + " reviews and created " + created.length + " regional context reviews.");
