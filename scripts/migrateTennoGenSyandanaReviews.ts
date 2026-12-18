import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildTennoGenSyandanaReviews } from "./lib/tennogenSyandanaResearch";

const dir = "scripts/data/acquisition-overhaul/";
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildTennoGenSyandanaReviews(routes);
if (reviews.length !== 58 || reviews.some(r => ledger.reviews.some((s: { key: string }) => s.key === r.key)))
    throw new Error("Review existing TennoGen records.");
for (const review of reviews) {
    const matching = routes.filter(r => review.routeIds.includes(r.id));
    ledger.reviews.push({ ...review, disposition: "Platform-specific TennoGen purchase",
        fields: { quantity: "1", chance: "Guaranteed on purchase", costs: review.sourceId.endsWith("steam")
            ? "Real-money Steam price varies by region" : JSON.stringify(matching.map(r => ({ context: r.context, costs: r.costs }))),
            prerequisites: JSON.stringify(matching[0]!.prerequisites), availability: "Platform and license restricted",
            scope: "Documented PC Steam and licensed non-PC offers. Other methods and platform licensing remain open." },
        evidence: matching[0]!.evidence.map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "Observed 2026-12-18" })),
        reviewedAt: "2026-12-18" });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
