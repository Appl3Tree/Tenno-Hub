import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildEarthPlantReviews } from "./lib/earthPlantGathering";

const path = "scripts/data/acquisition-overhaul/research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(path, "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildEarthPlantReviews(routes);
if (reviews.length !== 6 || reviews.some(r => ledger.reviews.some((old: {key: string}) => old.key === r.key)))
    throw new Error("Review the Earth plant ledger before migration.");
for (const review of reviews) {
    const route = routes.find(r => r.id === review.routeIds[0])!;
    ledger.reviews.push({ ...review, disposition: "Earth plant collection and cycle verified",
        fields: { routeIds: JSON.stringify(review.routeIds), quantity: "1 per collected plant", chance: "Guaranteed on collection",
            prerequisites: "Node-specific access remains under review", availability: route.context.availabilityWindow,
            scope: "Manual collection or automatic Oxylus Botanist collection of the same plant." },
        evidence: route.evidence.map(e => ({ url: e.sourceUrl, scope: e.field ?? e.dataset, version: "Pinned source evidence" })),
        reviewedAt: "2026-12-18" });
}
writeFileSync(path, JSON.stringify(ledger, null, 2) + "\n");
