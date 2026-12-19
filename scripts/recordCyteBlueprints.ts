import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import { cyteBlueprints } from "./lib/cyteBlueprints";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], {maxBuffer: 64 * 1024 * 1024}));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
const migrations = [];
for (const entry of cyteBlueprints) {
    const itemId = "items:/Lotus/Types/Recipes/WarframeRecipes/" + "Cyte09" + entry.stem + "Blueprint";
    const old = previous.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    const selected = routes.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    if (old.length !== (entry.tier ? 2 : 0) || selected.length !== 2 || selected.some(r => classifyRouteAvailability(r) !== "permanent")
        || ledger.reviews.some((r: {itemId: string}) => r.itemId === itemId)
        || certificates.items.some((c: {itemId: string}) => c.itemId === itemId)) throw new Error("Review Cyte-09: " + itemId);
    const current = [], reviewKeys = [];
    for (const route of selected) {
        const key = itemId + "|" + route.sourceId, fingerprint = researchFingerprint([route]);
        const evidence = route.evidence.filter(e => ["official", "maintainer", "warframe-wiki"].includes(e.source) && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"}));
        reviewKeys.push(key); current.push({key, fingerprint});
        ledger.reviews.push({key, itemId, sourceId: route.sourceId, scope: "cyte-blueprint",
            status: "verified", disposition: route.sourceKind === "vendor" ? "Amir Hex Standing exchange" : route.sourceKind === "quest" ? "First completion of The Hex" : "Hex bounty final stage",
            fields: {routeIds: JSON.stringify([route.id]), quantity: "1",
                chance: route.sourceKind === "mission" ? String(Math.round(entry.chance * 10000) / 100) + "%" : "Guaranteed",
                cost: route.sourceKind === "vendor" ? entry.cost + " Hex Standing" : "None",
                prerequisites: route.sourceKind === "vendor" ? "Hex rank " + (entry.tier ? "2 Fresh Slice" : "4 Hot & Fresh") : "The Hex",
                availability: "Permanent"}, evidence, nextAction: "Recheck Hex bounty tables and Amir offerings when sources change.",
            reviewedAt: "2026-12-18", fingerprint});
    }
    certificates.items.push({itemId, reviewKeys, scope: "All documented blueprint acquisition methods",
        evidence: selected.flatMap(r => r.evidence.filter(e => e.source === "official" && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"}))),
        fingerprint: researchFingerprint({routes: selected, recipes: []})});
    migrations.push({itemId, previousRoutes: old, from: researchFingerprint(old), current});
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["cyte-review-migrations.v1.json", {schemaVersion: 1, migrations}]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
