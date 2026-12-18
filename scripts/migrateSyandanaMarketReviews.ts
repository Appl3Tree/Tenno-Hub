import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildSyandanaMarketReviews } from "./lib/syandanaMarketResearch";

const ledgerPath = "scripts/data/acquisition-overhaul/research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildSyandanaMarketReviews(routes);
if (reviews.length !== 25 || reviews.some(review => ledger.reviews.some((r: { key: string }) => r.key === review.key)))
    throw new Error("Review existing Syandana records.");
for (const review of reviews) {
    const matching = routes.filter(r => review.routeIds.includes(r.id));
    ledger.reviews.push({ ...review, disposition: "Individual and corroborated bundle Market offers",
        fields: { quantity: "1", chance: "Guaranteed", costs: JSON.stringify(matching.map(r => ({ context: r.context, costs: r.costs }))),
            prerequisites: "No specific prerequisite documented for the individual offer",
            availability: "Market offer documented; bundle prices are full list prices",
            scope: "Only documented Market offers. Other acquisition methods remain open." },
        evidence: matching.flatMap(r => r.evidence.filter(e => e.source === "warframe-wiki")
            .map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey }))),
        reviewedAt: "2026-12-18" });
}
writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + "\n");
