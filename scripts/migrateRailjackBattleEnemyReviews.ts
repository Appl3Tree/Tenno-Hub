import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildRailjackBattleEnemyReviews } from "./lib/railjackBattleModEnemyDrops";

const ledgerPath = "scripts/data/acquisition-overhaul/research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildRailjackBattleEnemyReviews(routes);
if (reviews.length !== 110 || reviews.some(review => ledger.reviews.some((r: { key: string }) => r.key === review.key)))
    throw new Error("Review existing Railjack enemy records.");
for (const review of reviews) {
    const matching = routes.filter(r => review.routeIds.includes(r.id));
    ledger.reviews.push({ ...review, disposition: "Published Railjack enemy mod drops reviewed",
        fields: { quantity: "1", chance: JSON.stringify(matching.map(r => r.chance)), costs: "None",
            prerequisites: review.status === "blocked" ? "Exact enemy variant or access unconfirmed" : "Proxima access; region varies by enemy",
            availability: review.status === "blocked" ? "Unconfirmed; excluded from farming" : "Railjack enemy documented in the Wiki drop table",
            scope: "Official mod-table trigger and conditional item chance. Distinct variants remain separate." },
        evidence: matching[0]!.evidence.slice(-2).map(e => ({ url: e.sourceUrl, scope: e.field ?? e.dataset, version: "Pinned source evidence" })),
        reviewedAt: "2026-12-18" });
}
writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + "\n");
