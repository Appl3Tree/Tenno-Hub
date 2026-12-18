import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildSyandanaMarketReviews } from "./lib/syandanaMarketResearch";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const migration = JSON.parse(readFileSync(dir + "syandana-bundle-review-migration.v1.json", "utf8"));
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildSyandanaMarketReviews(routes);
if (migration.entries.length !== 3 || reviews.length !== 26) throw new Error("Review the Syandana migration.");
const priorKeys = new Set<string>(migration.entries.map((e: { priorReview: { key: string } }) => e.priorReview.key));
for (const e of migration.entries) {
    const prior = ledger.reviews.find((r: { key: string }) => r.key === e.priorReview.key);
    if (!prior || prior.fingerprint !== e.priorReview.fingerprint || researchFingerprint(e.priorRoutes) !== prior.fingerprint)
        throw new Error("Review prior Syandana bundle facts.");
}
for (const review of reviews) {
    const existing = ledger.reviews.find((r: { key: string }) => r.key === review.key);
    if (existing && !priorKeys.has(existing.key)) continue;
    const matching = routes.filter(r => review.routeIds.includes(r.id));
    const entry = { ...review, disposition: "Individual and corroborated bundle Market offers",
        fields: { quantity: "1", chance: "Guaranteed", costs: JSON.stringify(matching.map(r => ({ context: r.context, costs: r.costs }))),
            prerequisites: "No specific prerequisite documented for the individual offer",
            availability: "Market offer documented; bundle prices are full list prices",
            scope: "Only documented Market offers. Other acquisition methods remain open." },
        evidence: matching.flatMap(r => r.evidence.filter(e => e.source === "warframe-wiki")
            .map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey }))), reviewedAt: "2026-12-18" };
    if (existing) Object.assign(existing, entry); else ledger.reviews.push(entry);
}
for (const e of migration.entries) {
    e.currentFingerprint = reviews.find(r => r.key === e.priorReview.key)?.fingerprint;
    if (!e.currentFingerprint) throw new Error("Missing Syandana bundle review.");
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
writeFileSync(dir + "syandana-bundle-review-migration.v1.json", JSON.stringify(migration, null, 2) + "\n");
