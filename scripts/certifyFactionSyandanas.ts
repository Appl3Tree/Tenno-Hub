import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
const snapshot = JSON.parse(readFileSync(dir + "faction-syandana-projection-review.v1.json", "utf8")) as {
    entries: Array<{ itemId: string; sourceId: string; targetId: string; wikiRevision: number }> };
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const items = new Map(gunzipSync(readFileSync(dir + "candidate-items.v1.jsonl.gz")).toString("utf8").trim().split("\n")
    .map(line => { const item = JSON.parse(line) as { id: string; recipeIds: string[] }; return [item.id, item] as const; }));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
if (snapshot.entries.length !== 6) throw new Error("Review faction Syandana certification scope.");
for (const entry of snapshot.entries) {
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    const route = selected[0], key = entry.itemId + "|" + entry.sourceId;
    if (selected.length !== 1 || !route || route.id !== entry.targetId || route.sourceId !== entry.sourceId
        || classifyRouteAvailability(route) !== "permanent" || route.costs[0]?.amount !== 100000
        || route.prerequisites[0]?.kind !== "syndicate-rank" || items.get(entry.itemId)?.recipeIds?.length
        || !route.evidence.some(e => e.recordKey === "revision:" + entry.wikiRevision)
        || ledger.reviews.some((r: { key: string }) => r.key === key)
        || certificates.items.some((c: { itemId: string }) => c.itemId === entry.itemId))
        throw new Error("Review complete faction acquisition: " + entry.itemId);
    const item = items.get(entry.itemId);
    if (!item || item.recipeIds.length) throw new Error("Unexpected faction Syandana recipe.");
    const evidence = route.evidence.filter(e => e.sourceUrl && e.confidence === "verified")
        .map(e => ({ url: e.sourceUrl, scope: e.field ?? e.dataset, version: e.recordKey ?? "Pinned source" }));
    ledger.reviews.push({ key, itemId: entry.itemId, sourceId: entry.sourceId, scope: "faction-syandana-complete",
        status: "verified", reviewedAt: "2026-12-18", fingerprint: researchFingerprint(selected),
        disposition: "Rank-five Syndicate purchase; individual acquisition section and vendor table agree",
        fields: { quantity: "1", chance: "Guaranteed purchase", costs: "100,000 faction Standing",
            prerequisites: "Rank 5 with the named Syndicate", availability: "Permanent vendor offering",
            scope: "Exact item Wiki acquisition section, vendor table and identity checked; no recipe or other documented method." },
        evidence, nextAction: "Recheck the item acquisition page and vendor evidence when either source changes." });
    certificates.items.push({ itemId: entry.itemId, reviewKeys: [key],
        scope: "All documented acquisition methods for the exact faction Syandana", evidence,
        fingerprint: researchFingerprint({ routes: selected, recipes: [] }) });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
writeFileSync(dir + "item-certifications.v1.json", JSON.stringify(certificates, null, 2) + "\n");
