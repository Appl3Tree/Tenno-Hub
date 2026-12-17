import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { researchFingerprint } from "../lib/researchFingerprint";
import { RESEARCH_DANTE, VESSEL_CAPILLARIES } from "../lib/reconcileResearchDante";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const base = "scripts/data/acquisition-overhaul/";
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const snapshot = JSON.parse(gunzipSync(await readFile("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as { acquisitionRoutes: AcquisitionRoute[] };
const doc = await readJson(base + "research-reviews.v1.json");
const existing = new Set<string>(doc.reviews.map((r: { key: string }) => r.key));
const relevant = snapshot.acquisitionRoutes.filter(r => r.id.startsWith("route:research-dante/")
    || r.evidence.some(e => e.field === "Armatus reward and rotation")
    || (r.sourceId === RESEARCH_DANTE && r.context.variant === "Research Dante"));
const groups = new Map<string, AcquisitionRoute[]>();
for (const r of relevant) {
    const key = r.rewardItemId + "|" + r.sourceId;
    const group = groups.get(key) ?? [];
    group.push(r);
    groups.set(key, group);
}
if (groups.size !== 22 || relevant.length !== 24 || !relevant.some(r => r.rewardItemId === VESSEL_CAPILLARIES))
    throw new Error("Unexpected Research Dante inventory");
if ([...groups.keys()].every(key => existing.has(key))) {
    console.log("Research Dante reviews already recorded.");
    process.exit(0);
}
if ([...groups.keys()].some(key => existing.has(key))) throw new Error("Review existing fingerprints before changing Research Dante records");
for (const [key, group] of groups) {
    const evidence = [...new Map(group.flatMap(r => r.evidence).filter(e => e.confidence === "verified")
        .map(e => [e.sourceUrl + "|" + e.field, { url: e.sourceUrl, scope: e.field,
            version: e.recordKey ? "SHA-256 " + e.recordKey : e.sourceUrl?.includes("oldid=") ? "Pinned Wiki revision" : "Official patch notes" }])).values()];
    doc.reviews.push({ key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId, scope: "research-dante",
        status: "in progress", disposition: "Armatus and Research Dante source facts reviewed",
        fields: { routeIds: JSON.stringify(group.map(r => r.id)), quantity: JSON.stringify(group.map(r => [r.quantityMin, r.quantityMax])),
            chance: JSON.stringify(group.map(r => r.chance)), costs: JSON.stringify(group.map(r => r.costs)),
            prerequisites: JSON.stringify(group.map(r => r.prerequisites)),
            scope: "This source only. Other acquisition methods and the full item remain under review." },
        evidence, nextAction: "Review remaining acquisition methods and verify the complete item dependency graph.",
        reviewedAt: "2026-12-17", fingerprint: researchFingerprint(group) });
}
await writeFile(base + "research-reviews.v1.json", JSON.stringify(doc, null, 2) + "\n", "utf8");
console.log("Recorded " + groups.size + " scoped Research Dante reviews.");
