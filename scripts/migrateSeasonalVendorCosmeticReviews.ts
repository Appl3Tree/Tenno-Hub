import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildSeasonalVendorCosmeticReviews } from "./lib/seasonalVendorCosmetics";

const dir = "scripts/data/acquisition-overhaul/";
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildSeasonalVendorCosmeticReviews(routes);
if (reviews.length !== 4 || reviews.some(r => ledger.reviews.some((s: { key: string }) => s.key === r.key)))
    throw new Error("Review seasonal vendor cosmetic records.");
for (const review of reviews) {
    const matching = routes.filter(r => review.routeIds.includes(r.id));
    ledger.reviews.push({ ...review, disposition: "Documented seasonal vendor cosmetic offers",
        fields: { quantity: "1", chance: "Guaranteed on purchase or rank reward", costs: JSON.stringify(matching.map(r => r.costs)),
            prerequisites: JSON.stringify(matching.map(r => r.prerequisites)), availability: JSON.stringify(matching.map(r => r.context)),
            scope: "Historical rank rewards and rotating vendor offers remain distinct." },
        evidence: matching.flatMap(r => r.evidence.map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "Official announcement" }))),
        reviewedAt: "2026-12-18" });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
