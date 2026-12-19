import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import { narinBlueprints } from "./lib/narinBlueprints";

const dir = "scripts/data/acquisition-overhaul/";
const fromHead = (path: string) => execFileSync("git", ["show", "HEAD:" + path], {maxBuffer: 64 * 1024 * 1024});
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(fromHead("public/data/acquisition-routes.v2.auto.json.gz"));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(fromHead(dir + "research-reviews.v1.json").toString("utf8"));
const certificates = JSON.parse(fromHead(dir + "item-certifications.v1.json").toString("utf8"));
const migrations = [];
for (const entry of narinBlueprints) {
    const itemId = "items:/Lotus/Types/Recipes/WarframeRecipes/Narin" + entry.stem + "Blueprint";
    const old = previous.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    const selected = routes.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    if (selected.length !== (entry.stem ? 4 : 3) || selected.some(r => classifyRouteAvailability(r) !== "permanent")
        || ledger.reviews.some((r: {itemId: string}) => r.itemId === itemId)
        || certificates.items.some((c: {itemId: string}) => c.itemId === itemId)) throw new Error("Review Narin: " + itemId);
    const current = [], reviewKeys = [];
    for (const sourceId of [...new Set(selected.map(r => r.sourceId))]) {
        const group = selected.filter(r => r.sourceId === sourceId);
        const key = itemId + "|" + sourceId, fingerprint = researchFingerprint(group);
        const evidence = group.flatMap(r => r.evidence.filter(e => ["official", "warframe-wiki", "maintainer"].includes(e.source) && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"})));
        const vendor = sourceId === "data:vendor/zariman/melica";
        reviewKeys.push(key); current.push({key, fingerprint});
        ledger.reviews.push({key, itemId, sourceId, scope: "narin-blueprint", status: "verified",
            disposition: vendor ? "Melica Classroom Supplies" : "Zariman mission rewards",
            fields: {routeIds: JSON.stringify(group.map(r => r.id)), quantity: "1",
                chance: vendor ? "Guaranteed" : entry.stem ? "A 4.23%, B 4.6%, C 8.33%" : "8.89%",
                cost: vendor ? entry.cost + " Entropic Kuva" : "None", prerequisites: "Angels of the Zariman", availability: "Permanent"},
            evidence, nextAction: "Recheck Zariman mission tables and Melica prices when sources change.", reviewedAt: "2026-12-18", fingerprint});
    }
    certificates.items.push({itemId, reviewKeys, scope: "All documented blueprint acquisition methods",
        evidence: selected.flatMap(r => r.evidence.filter(e => e.source === "official" && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"}))),
        fingerprint: researchFingerprint({routes: selected, recipes: []})});
    migrations.push({itemId, previousRoutes: old, from: researchFingerprint(old), current});
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["narin-review-migrations.v1.json", {schemaVersion: 1, migrations}]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
