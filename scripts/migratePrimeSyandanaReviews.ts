import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildPrimeSyandanaReviews } from "./lib/primeSyandanaResearch";

const dir = "scripts/data/acquisition-overhaul/";
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildPrimeSyandanaReviews(routes);
if (reviews.length !== 80 || reviews.some(r => ledger.reviews.some((s: { key: string }) => s.key === r.key)))
    throw new Error("Review Prime Syandana records.");
for (const review of reviews) {
    const matching = routes.filter(r => review.routeIds.includes(r.id));
    ledger.reviews.push({ ...review, disposition: "Prime Access and Varzia cosmetic offers",
        fields: { quantity: "1", chance: "Guaranteed on purchase", costs: JSON.stringify(matching.map(r => r.costs)),
            prerequisites: "Relay access for Varzia", availability: JSON.stringify(matching.map(r => r.context)),
            scope: "Original access packs, current access and Varzia offers are distinct. Rotation is conditional." },
        evidence: matching.flatMap(r => r.evidence.map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "Official announcement" }))),
        reviewedAt: "2026-12-18" });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
