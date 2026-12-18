import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildOrokinCellCacheReviews } from "./lib/orokinCellCaches";

const path = "scripts/data/acquisition-overhaul/research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(path, "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildOrokinCellCacheReviews(routes);
if (reviews.length !== 18 || reviews.some(r => ledger.reviews.some((old: {key: string}) => old.key === r.key)))
    throw new Error("Review Orokin Cell cache ledger before migration.");
for (const review of reviews) {
    const matching = routes.filter(r => review.routeIds.includes(r.id));
    ledger.reviews.push({ ...review, disposition: "Published cache quantity slots reconciled",
        fields: { routeIds: JSON.stringify(review.routeIds), quantity: "Published one-cell and two-cell slots where listed",
            chance: JSON.stringify(matching.map(r => r.chance)), costs: "None",
            prerequisites: review.status === "blocked" ? "Current node not identified" : "Necessary regional gate recorded",
            availability: review.status === "blocked" ? "Current access unconfirmed" : "Current chart node, cache rotation C",
            scope: "Open all three resource caches. Distinct quantity slots remain separate." },
        evidence: matching[0]!.evidence.map(e => ({ url: e.sourceUrl, scope: e.field ?? e.dataset, version: "Pinned source evidence" })),
        reviewedAt: "2026-12-18" });
}
writeFileSync(path, JSON.stringify(ledger, null, 2) + "\n");
