import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { RARE_RESOURCE_CACHE_FAMILIES, buildResourceCacheFamilyReviews } from "./lib/resourceCacheFamilies";

const ledgerPath = "scripts/data/acquisition-overhaul/research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildResourceCacheFamilyReviews(routes, RARE_RESOURCE_CACHE_FAMILIES);
if (reviews.length !== 68 || reviews.some(review => ledger.reviews.some((r: { key: string }) => r.key === review.key)))
    throw new Error("Review the rare resource cache source count and existing reviews.");
for (const review of reviews) {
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
writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + "\n");
