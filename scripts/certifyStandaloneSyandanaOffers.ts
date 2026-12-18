import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildSyandanaMarketReviews } from "./lib/syandanaMarketResearch";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
const read = (name: string) => JSON.parse(readFileSync(dir + name, "utf8"));
const ledger = read("research-reviews.v1.json");
const certificates = read("item-certifications.v1.json");
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
const reviews = buildSyandanaMarketReviews(routes).filter(r => r.status === "verified");
if (reviews.length !== 3 || reviews.some(r => certificates.items.some((c: { itemId: string }) => c.itemId === r.itemId)))
    throw new Error("Review standalone Syandana certificates.");
for (const review of reviews) {
    const saved = ledger.reviews.find((r: { key: string }) => r.key === review.key);
    const itemRoutes = routes.filter(r => r.rewardItemId === review.itemId).sort((a,b) => a.id.localeCompare(b.id));
    if (!saved || itemRoutes.length !== 1 || itemRoutes[0]!.context.variant) throw new Error("Unexpected standalone offer.");
    Object.assign(saved, review);
    saved.fields.scope = "The pinned acquisition section lists only the individual Market offer. Wiki search found no alternative for the exact cosmetic; similarly named variants are distinct.";
    certificates.items.push({ itemId: review.itemId, reviewKeys: [review.key],
        scope: "All documented acquisition methods for the exact standalone Syandana",
        evidence: [
            { url: itemRoutes[0]!.evidence[0]!.sourceUrl, scope: "Individual Market offer and acquisition section", version: itemRoutes[0]!.evidence[0]!.recordKey },
            { url: "https://wiki.warframe.com/w/Category:Syandana", scope: "Exact-name Wiki search and variant review", version: "Observed 2026-12-18" },
        ], fingerprint: researchFingerprint({ routes: itemRoutes, recipes: [] }) });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
writeFileSync(dir + "item-certifications.v1.json", JSON.stringify(certificates, null, 2) + "\n");
