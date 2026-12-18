import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildRailjackDerelictReviews } from "./lib/railjackDerelictCaches";

const ledgerPath = "scripts/data/acquisition-overhaul/research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildRailjackDerelictReviews(routes);
if (reviews.length !== 84 || reviews.some(review => ledger.reviews.some((r: { key: string }) => r.key === review.key)))
    throw new Error("Review existing Railjack cache source reviews.");
for (const review of reviews) {
    const route = routes.find(r => r.id === review.routeIds[0])!;
    ledger.reviews.push({ ...review, disposition: "Published Railjack derelict reward reconciled",
        fields: { quantity: "1", chance: JSON.stringify(route.chance), costs: "None",
            prerequisites: review.status === "blocked" ? "Current spawn or node unconfirmed" : "Regional host access; squad joining may differ",
            availability: review.status === "blocked" ? "Unconfirmed; excluded from farming" : "Corpus Proxima derelict terminal",
            scope: "Published Abandoned Derelict reward, after mission completion." },
        evidence: route.evidence.slice(-2).map(e => ({ url: e.sourceUrl, scope: e.field ?? e.dataset, version: "Pinned source evidence" })),
        reviewedAt: "2026-12-18" });
}
writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + "\n");
