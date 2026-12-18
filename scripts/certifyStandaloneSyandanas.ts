import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
const snapshot = JSON.parse(readFileSync(dir + "standalone-syandana-certifications.v1.json", "utf8")) as {
    entries: Array<{ itemId: string; revision: number; price: number; alternativeReview: string }> };
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const items = new Map(gunzipSync(readFileSync(dir + "candidate-items.v1.jsonl.gz")).toString("utf8").trim().split("\n")
    .map(line => { const item = JSON.parse(line) as { id: string; recipeIds: string[] }; return [item.id, item] as const; }));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
if (snapshot.entries.length !== 7) throw new Error("Review standalone Syandana certification scope.");
for (const entry of snapshot.entries) {
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    const route = selected[0], item = items.get(entry.itemId);
    const key = entry.itemId + "|data:market/platinum";
    const review = ledger.reviews.find((r: { key: string }) => r.key === key);
    if (!item || item.recipeIds.length || selected.length !== 1 || !route || !entry.alternativeReview
        || route.sourceId !== "data:market/platinum" || classifyRouteAvailability(route) !== "permanent"
        || route.costs[0]?.amount !== entry.price || !route.evidence.some(e => e.recordKey === "revision:" + entry.revision)
        || !review || review.status !== "in progress" || review.fingerprint !== researchFingerprint(selected)
        || certificates.items.some((c: { itemId: string }) => c.itemId === entry.itemId))
        throw new Error("Review standalone acquisition: " + entry.itemId);
    review.status = "verified";
    review.disposition = "Standalone permanent Market purchase";
    review.fields.scope = entry.alternativeReview;
    review.nextAction = "Recheck the pinned acquisition page and alternative-source search when the catalog changes.";
    const evidence = [...review.evidence, { url: "https://wiki.warframe.com/w/Category:Syandana",
        scope: entry.alternativeReview, version: "Observed 2026-12-18" }];
    review.evidence = evidence;
    certificates.items.push({ itemId: entry.itemId, reviewKeys: [key], scope: "All documented acquisition methods for the exact standalone Syandana",
        evidence, fingerprint: researchFingerprint({ routes: selected, recipes: [] }) });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
writeFileSync(dir + "item-certifications.v1.json", JSON.stringify(certificates, null, 2) + "\n");
