import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { auditVoidTraces, buildVoidTracesReviews } from "./lib/voidTracesAcquisition";

const path = "scripts/data/acquisition-overhaul/research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(path, "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
auditVoidTraces(routes);
const reviews = buildVoidTracesReviews(routes);
if (reviews.length !== 7 || reviews.some(r => ledger.reviews.some((old: {key: string}) => old.key === r.key)))
    throw new Error("Review Void Traces ledger before migration.");
for (const review of reviews) {
    const route = routes.find(r => r.id === review.routeIds[0])!;
    ledger.reviews.push({ ...review, disposition: "Void Traces source facts reviewed",
        fields: { routeIds: JSON.stringify(review.routeIds), quantity: route.quantityMin === null ? "Unpublished" : String(route.quantityMin) + "–" + String(route.quantityMax),
            chance: JSON.stringify(route.chance), costs: JSON.stringify(route.costs),
            prerequisites: "Necessary access conditions recorded; node-specific access remains under review",
            availability: route.context.stageLabel ?? "See source evidence",
            scope: "Distinct source and trigger for Void Traces." },
        evidence: route.evidence.map(e => ({ url: e.sourceUrl, scope: e.field ?? e.dataset, version: "Pinned source evidence" })),
        reviewedAt: "2026-12-18" });
}
writeFileSync(path, JSON.stringify(ledger, null, 2) + "\n");
