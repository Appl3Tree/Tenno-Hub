import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildRegionalPlantReviews } from "./lib/regionalPlantGathering";

const path = "scripts/data/acquisition-overhaul/research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(path, "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildRegionalPlantReviews(routes);
if (reviews.length !== 5 || reviews.some(r => ledger.reviews.some((old: {key: string}) => old.key === r.key)))
    throw new Error("Review the regional plant ledger before migration.");
for (const review of reviews) {
    const matching = routes.filter(r => review.routeIds.includes(r.id));
    ledger.reviews.push({ ...review, disposition: "Regional plant gathering verified",
        fields: { routeIds: JSON.stringify(review.routeIds), quantity: "1 per collected plant", chance: "Guaranteed on collection",
            prerequisites: "Necessary regional gates recorded; node access remains under review",
            availability: "Permanent tileset gathering, subject to plant spawn",
            scope: review.sourceId.includes("vestan-moss")
                ? "Wiki also suggests Draco on Ceres; the regional occurrence and Phobos coverage remain unconfirmed."
                : "Manual collection or automatic Oxylus Botanist collection of the same plant." },
        evidence: matching[0]!.evidence.map(e => ({ url: e.sourceUrl, scope: e.field ?? e.dataset, version: "Pinned source evidence" })),
        reviewedAt: "2026-12-18" });
}
writeFileSync(path, JSON.stringify(ledger, null, 2) + "\n");
