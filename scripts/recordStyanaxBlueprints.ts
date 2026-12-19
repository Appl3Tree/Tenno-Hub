import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import { styanaxBlueprints } from "./lib/styanaxBlueprints";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], {maxBuffer: 64 * 1024 * 1024}));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
const migrations = [];
for (const entry of styanaxBlueprints) {
    const itemId = "items:/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Blueprint";
    const old = previous.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    const selected = routes.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    if (old.length !== 1 || selected.length !== 1 || classifyRouteAvailability(selected[0]!) !== "permanent"
        || ledger.reviews.some((r: {itemId: string}) => r.itemId === itemId)
        || certificates.items.some((c: {itemId: string}) => c.itemId === itemId)) throw new Error("Review Styanax: " + itemId);
    const current = [], reviewKeys = [];
    for (const route of selected) {
        const key = itemId + "|" + route.sourceId, fingerprint = researchFingerprint([route]);
        const evidence = route.evidence.filter(e => ["official", "warframe-wiki", "maintainer"].includes(e.source) && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"}));
        reviewKeys.push(key); current.push({key, fingerprint});
        ledger.reviews.push({key, itemId, sourceId: route.sourceId, scope: "styanax-blueprint",
            status: "verified", disposition: "Chipper Stock exchange at " + entry.label,
            fields: {routeIds: JSON.stringify([route.id]), quantity: "1", chance: "Guaranteed after payment",
                cost: entry.stock + " Stock", prerequisites: "Kahl's Garrison: " + entry.label,
                availability: "Permanent after rank unlock"},
            evidence, nextAction: "Recheck Garrison rank and Stock costs when sources change.", reviewedAt: "2026-12-18", fingerprint});
    }
    certificates.items.push({itemId, reviewKeys, scope: "All documented main blueprint acquisition methods",
        evidence: selected.flatMap(r => r.evidence.filter(e => e.source === "official" && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"}))),
        fingerprint: researchFingerprint({routes: selected, recipes: []})});
    migrations.push({itemId, previousRoutes: old, from: researchFingerprint(old), current});
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["styanax-review-migrations.v1.json", {schemaVersion: 1, migrations}]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
