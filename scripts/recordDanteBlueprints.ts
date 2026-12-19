import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import { danteBlueprints } from "./lib/danteBlueprints";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], {maxBuffer: 64 * 1024 * 1024}));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
const migrations = [];
for (const entry of danteBlueprints) {
    const itemId = "items:/Lotus/Types/Recipes/WarframeRecipes/Pagemaster" + entry.stem + "Blueprint";
    const old = previous.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    const selected = routes.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    if (old.length !== 2 || selected.length !== 2 || selected.some(r => classifyRouteAvailability(r) !== "permanent")
        || certificates.items.some((c: {itemId: string}) => c.itemId === itemId)) throw new Error("Review Dante: " + itemId);
    const reviewKeys = [];
    for (const route of selected) {
        const key = itemId + "|" + route.sourceId, fingerprint = researchFingerprint([route]);
        const index = ledger.reviews.findIndex((r: {key: string}) => r.key === key);
        const priorReview = ledger.reviews[index], priorRoutes = old.filter(r => r.sourceId === route.sourceId);
        if (!priorReview || priorReview.status !== "in progress" || researchFingerprint(priorRoutes) !== priorReview.fingerprint)
            throw new Error("Review prior Dante facts: " + key);
        const evidence = route.evidence.filter(e => e.sourceUrl).map(e => ({
            url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"}));
        reviewKeys.push(key);
        ledger.reviews[index] = {key, itemId, sourceId: route.sourceId, scope: "dante-blueprint",
            status: "verified", disposition: route.sourceKind === "vendor" ? "Loid Vessel Capillaries exchange" : "Armatus Rotation C",
            fields: {routeIds: JSON.stringify([route.id]), quantity: "1",
                chance: route.sourceKind === "vendor" ? "Guaranteed" : Math.round(entry.chance * 10000) / 100 + "%",
                cost: route.sourceKind === "vendor" ? entry.cost + " Vessel Capillaries" : "None",
                prerequisites: "The Deadlock Protocol and Whispers in the Walls", availability: "Permanent"},
            evidence, nextAction: "Recheck Armatus rewards and Loid prices when sources change.", reviewedAt: "2026-12-18", fingerprint};
        migrations.push({key, priorReview, priorRoutes, currentFingerprint: fingerprint,
            reason: "Verified the complete Dante blueprint methods and access conditions."});
    }
    certificates.items.push({itemId, reviewKeys, scope: "All documented blueprint acquisition methods",
        evidence: selected.flatMap(r => r.evidence.filter(e => e.source === "official" && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"}))),
        fingerprint: researchFingerprint({routes: selected, recipes: []})});
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["dante-review-migrations.v1.json", {schemaVersion: 1, migrations}]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
