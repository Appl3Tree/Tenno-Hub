import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import { nokkoBlueprints } from "./lib/nokkoBlueprints";

const dir = "scripts/data/acquisition-overhaul/";
const fromHead = (path: string) => execFileSync("git", ["show", "HEAD:" + path], {maxBuffer: 64 * 1024 * 1024});
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(fromHead("public/data/acquisition-routes.v2.auto.json.gz"));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(fromHead(dir + "research-reviews.v1.json").toString("utf8"));
const certificates = JSON.parse(fromHead(dir + "item-certifications.v1.json").toString("utf8"));
const migrations = [];
for (const entry of nokkoBlueprints) {
    const itemId = "items:/Lotus/Types/Recipes/WarframeRecipes/Nokko" + entry.stem + "Blueprint";
    const old = previous.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    const selected = routes.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    if (selected.length !== (entry.stem ? 5 : 7) || selected.some(r => classifyRouteAvailability(r) !== "permanent")
        || ledger.reviews.some((r: {itemId: string}) => r.itemId === itemId)
        || certificates.items.some((c: {itemId: string}) => c.itemId === itemId)) throw new Error("Review Nokko: " + itemId);
    const current = [], reviewKeys = [];
    for (const sourceId of [...new Set(selected.map(r => r.sourceId))]) {
        const group = selected.filter(r => r.sourceId === sourceId);
        const key = itemId + "|" + sourceId, fingerprint = researchFingerprint(group);
        const evidence = group.flatMap(r => r.evidence.filter(e => ["official", "warframe-wiki", "maintainer"].includes(e.source) && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"})));
        const vendor = sourceId === "data:vendor/fortuna/nightcap";
        reviewKeys.push(key); current.push({key, fingerprint});
        ledger.reviews.push({key, itemId, sourceId, scope: "nokko-blueprint", status: "verified",
            disposition: vendor ? "Nightcap Gardener exchange" : "Deepmines completion reward pools",
            fields: {routeIds: JSON.stringify(group.map(r => r.id)), quantity: "1",
                chance: vendor ? "Guaranteed" : entry.stem ? "Uncommon 2.5% Normal / 5% Steel Path; rare 10%" : "Rare 5% Normal / 8% Steel Path",
                cost: vendor ? entry.cost + " Fergolyte" : "None", prerequisites: "The New War; Steel Path for Steel Path bounties; Nightcap rank 4 for exchange", availability: "Permanent"},
            evidence, nextAction: "Recheck Deepmines reward pools and Nightcap prices when sources change.", reviewedAt: "2026-12-18", fingerprint});
    }
    certificates.items.push({itemId, reviewKeys, scope: "All documented blueprint acquisition methods",
        evidence: selected.flatMap(r => r.evidence.filter(e => e.source === "official" && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"}))),
        fingerprint: researchFingerprint({routes: selected, recipes: []})});
    migrations.push({itemId, previousRoutes: old, from: researchFingerprint(old), current});
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["nokko-review-migrations.v1.json", {schemaVersion: 1, migrations}]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
