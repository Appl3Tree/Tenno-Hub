import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildSyandanaMarketReviews } from "./lib/syandanaMarketResearch";

const dir = "scripts/data/acquisition-overhaul/";
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const missing = buildSyandanaMarketReviews(routes).filter(r => !ledger.reviews.some((s: { key: string }) => s.key === r.key));
if (missing.length !== 3 || missing.some(r => r.status !== "in progress")) throw new Error("Review cosmetic exceptions.");
for (const review of missing) {
    const matching = routes.filter(r => review.routeIds.includes(r.id));
    ledger.reviews.push({ ...review, disposition: "Individual and corroborated bundle Market offers",
        fields: { quantity: "1", chance: "Guaranteed", costs: JSON.stringify(matching.map(r => ({ context: r.context, costs: r.costs }))),
            prerequisites: "No specific prerequisite documented for individual purchase",
            availability: "Market offers documented; bundle prices are full list prices",
            scope: "Only documented Market offers. Other acquisition methods remain open." },
        evidence: matching.flatMap(r => r.evidence.filter(e => e.source === "warframe-wiki")
            .map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey }))), reviewedAt: "2026-12-18" });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
