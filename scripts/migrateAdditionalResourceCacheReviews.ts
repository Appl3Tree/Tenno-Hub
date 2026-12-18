import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { ADDITIONAL_RESOURCE_CACHE_FAMILIES, buildResourceCacheFamilyReviews } from "./lib/resourceCacheFamilies";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
const ledgerPath = dir + "research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const previous = (JSON.parse(gunzipSync(readFileSync(dir + "additional-resource-cache-crosswalk.v1.auto.json.gz")).toString("utf8")) as {
    previous: AcquisitionRoute[] }).previous;
const reviews = buildResourceCacheFamilyReviews(routes, ADDITIONAL_RESOURCE_CACHE_FAMILIES);
if (reviews.length !== 91) throw new Error("Review the resource cache source count.");
const migrations: Array<{ key: string; priorReview: { key: string; fingerprint: string }; currentFingerprint: string; reason: string }> = [];
for (const review of reviews) {
    const index = ledger.reviews.findIndex((r: { key: string }) => r.key === review.key);
    if (index >= 0) {
        const old = ledger.reviews[index];
        const priorRoutes = previous.filter(r => r.rewardItemId === review.itemId && r.sourceId === review.sourceId).sort((a,b) => a.id.localeCompare(b.id));
        if (old.scope !== "published-resource-reward" || old.fingerprint !== researchFingerprint(priorRoutes))
            throw new Error("Review the existing resource cache review: " + review.key);
        migrations.push({ key: review.key, priorReview: old, currentFingerprint: review.fingerprint,
            reason: "Preserve the prior published slot review while adding current node access and pinned cache evidence." });
        ledger.reviews.splice(index, 1);
    }
    const matching = routes.filter(r => review.routeIds.includes(r.id));
    ledger.reviews.push({ ...review, disposition: "Published resource cache slot reconciled",
        fields: { routeIds: JSON.stringify(review.routeIds), quantity: JSON.stringify(matching.map(r => r.quantityMin)),
            chance: JSON.stringify(matching.map(r => r.chance)), costs: "None",
            prerequisites: review.status === "blocked" ? "Current node unconfirmed" : "Necessary regional gate recorded",
            availability: review.status === "blocked" ? "Current access unconfirmed" : "Current chart node, cache rotation recorded",
            scope: "The published cache reward is granted by finding the indicated number of Resource Caches." },
        evidence: matching[0]!.evidence.map(e => ({ url: e.sourceUrl, scope: e.field ?? e.dataset, version: "Pinned source evidence" })),
        reviewedAt: "2026-12-18" });
}
if (migrations.length !== 20) throw new Error("Review the previous cache review count.");
writeFileSync(dir + "additional-resource-cache-review-migrations.v1.json", JSON.stringify({ schemaVersion: 1, migrations }, null, 2) + "\n");
writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + "\n");
