import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import { dagathBlueprintIds } from "./lib/dagathBlueprints";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 64 * 1024 * 1024 }));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
const migrations = [];
const componentIds = ["DagathChassisComponent", "DagathHelmetComponent", "DagathSystemsComponent"]
    .map(id => "items:/Lotus/Types/Recipes/WarframeRecipes/" + id);
for (const id of [...dagathBlueprintIds, ...componentIds]) {
    const old = previous.filter(r => r.rewardItemId === id).sort((a,b) => a.id.localeCompare(b.id));
    const selected = routes.filter(r => r.rewardItemId === id).sort((a,b) => a.id.localeCompare(b.id));
    const isBlueprint = dagathBlueprintIds.includes(id);
    if (!old.length || selected.length !== (id.endsWith("/DagathBlueprint") ? 2 : 1)
        || ledger.reviews.some((r: {itemId: string}) => r.itemId === id)
        || certificates.items.some((c: {itemId: string}) => c.itemId === id)
        || selected.some(r => classifyRouteAvailability(r) === "unknown"))
        throw new Error("Review Dagath certification: " + id);
    const current = [], reviewKeys = [];
    for (const route of selected) {
        const key = id + "|" + route.sourceId, fingerprint = researchFingerprint([route]);
        const evidence = route.evidence.filter(e => ["official", "warframe-wiki", "maintainer"].includes(e.source))
            .filter(e => !!e.sourceUrl).map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "Observed 2026-12-18"}));
        const retired = route.availability === "retired";
        reviewKeys.push(key); current.push({key, fingerprint});
        ledger.reviews.push({ key, itemId: id, sourceId: route.sourceId, scope: "dagath-blueprint-and-alert",
            status: "verified", disposition: retired ? "Expired 2026 Dagath alert" : "15,000 Credits after building Dagath's Hollow",
            fields: {routeIds: JSON.stringify([route.id]), quantity: "1", chance: "Guaranteed",
                cost: retired ? "No purchase cost" : "15,000 Credits", prerequisites: retired ? "2026 event window" : "Clan Dojo with Dagath's Hollow",
                availability: retired ? "Retired" : "Permanent after room construction"},
            evidence, nextAction: "Recheck room cost and any new alerts on source refresh.", reviewedAt: "2026-12-18", fingerprint });
    }
    if (isBlueprint) certificates.items.push({ itemId: id, reviewKeys, scope: "All documented Dagath blueprint methods",
        evidence: selected.flatMap(r => r.evidence.filter(e => !!e.sourceUrl)
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey ?? "Observed 2026-12-18"}))),
        fingerprint: researchFingerprint({routes: selected, recipes: []}) });
    migrations.push({itemId: id, previousRoutes: old, from: researchFingerprint(old), current});
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["dagath-review-migrations.v1.json", {schemaVersion: 1, migrations}]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
