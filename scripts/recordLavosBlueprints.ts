import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import { lavosBlueprints } from "./lib/lavosBlueprints";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], {maxBuffer: 64 * 1024 * 1024}));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(execFileSync("git", ["show", "HEAD:" + dir + "research-reviews.v1.json"], {maxBuffer: 64 * 1024 * 1024}).toString("utf8"));
const certificates = JSON.parse(execFileSync("git", ["show", "HEAD:" + dir + "item-certifications.v1.json"], {maxBuffer: 64 * 1024 * 1024}).toString("utf8"));
const migrations = [];
const base = "items:/Lotus/Types/Recipes/WarframeRecipes/";
for (const entry of lavosBlueprints) {
    const itemId = base + "Lavos" + entry.stem + "Blueprint";
    const old = previous.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    const selected = routes.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id.localeCompare(b.id));
    if (selected.length !== 4 || selected.filter(r => classifyRouteAvailability(r) === "permanent").length !== 1
        || selected.filter(r => classifyRouteAvailability(r) === "retired").length !== 3
        || ledger.reviews.some((r: {itemId: string}) => r.itemId === itemId)
        || certificates.items.some((c: {itemId: string}) => c.itemId === itemId)) throw new Error("Review Lavos: " + itemId);
    const current = [], reviewKeys = [];
    for (const sourceId of [...new Set(selected.map(r => r.sourceId))]) {
        const group = selected.filter(r => r.sourceId === sourceId);
        const key = itemId + "|" + sourceId, fingerprint = researchFingerprint(group);
        const evidence = group.flatMap(r => r.evidence.filter(e => ["official", "warframe-wiki"].includes(e.source) && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"})));
        reviewKeys.push(key); current.push({key, fingerprint});
        const retired = sourceId === "data:key/operation-orphix-venom";
        ledger.reviews.push({key, itemId, sourceId, scope: "lavos-blueprint", status: "verified",
            disposition: retired ? "Historical Orphix Venom reward distributions" : "Father's Entrati exchange",
            fields: {routeIds: JSON.stringify(group.map(r => r.id)), quantity: "1",
                chance: retired ? "Published table slots" : "Guaranteed", cost: retired ? "None" : "5000 Entrati Standing",
                prerequisites: retired ? "Historical operation access" : "Heart of Deimos and " + (entry.stem ? "Associate" : "Acquaintance"),
                availability: retired ? "Retired" : "Permanent"}, evidence,
            nextAction: "Recheck Father offers and historical event source changes.", reviewedAt: "2026-12-18", fingerprint});
    }
    certificates.items.push({itemId, reviewKeys, scope: "All documented blueprint acquisition methods",
        evidence: selected.flatMap(r => r.evidence.filter(e => e.source === "official" && e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "2026-12-18"}))),
        fingerprint: researchFingerprint({routes: selected, recipes: []})});
    migrations.push({itemId, previousRoutes: old, from: researchFingerprint(old), current});
    if (entry.stem) {
        const componentId = base + "Lavos" + entry.stem + "Component";
        const previousRoutes = previous.filter(r => r.rewardItemId === componentId).sort((a,b) => a.id.localeCompare(b.id));
        if (previousRoutes.length !== 1 || routes.some(r => r.rewardItemId === componentId && r.sourceId === "data:vendor/syndicate/entrati"))
            throw new Error("Review Lavos component projection: " + componentId);
        migrations.push({itemId: componentId, previousRoutes, from: researchFingerprint(previousRoutes), current: []});
    }
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["lavos-review-migrations.v1.json", {schemaVersion: 1, migrations}]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
