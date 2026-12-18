import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildRailjackPointOfInterestReviews } from "./lib/railjackPointOfInterestCaches";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
const ledgerPath = dir + "research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
const archive = JSON.parse(gunzipSync(readFileSync(dir + "railjack-poi-review-migrations.v1.auto.json.gz")).toString("utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildRailjackPointOfInterestReviews(routes);
if (reviews.length !== 84 || archive.entries.length !== 84) throw new Error("Review Railjack POI coverage.");
for (const review of reviews) {
    const index = ledger.reviews.findIndex((r: { key: string }) => r.key === review.key);
    const prior = archive.entries.find((e: { priorReview: { key: string } }) => e.priorReview.key === review.key);
    if (index < 0 || !prior || ledger.reviews[index].fingerprint !== prior.priorReview.fingerprint
        || researchFingerprint([prior.priorRoute]) !== prior.priorReview.fingerprint)
        throw new Error("Review prior Railjack evidence: " + review.key);
    const route = routes.find(r => r.id === review.routeIds[0])!;
    ledger.reviews[index] = { ...review, disposition: "Published Railjack Point of Interest reward reconciled",
        fields: { quantity: "1", chance: JSON.stringify(route.chance), costs: "None",
            prerequisites: "Regional host access; squad joining may differ",
            availability: "Railjack Point of Interest; Grineer objectives may be assigned randomly",
            scope: "Point of Interest reward after mission completion." },
        evidence: route.evidence.slice(-2).map(e => ({ url: e.sourceUrl, scope: e.field ?? e.dataset, version: "Pinned source evidence" })),
        reviewedAt: "2026-12-18" };
}
writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + "\n");
