import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import snapshot from "./data/acquisition-overhaul/quest-warframe-blueprints.v1.json";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 64 * 1024 * 1024 }));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
const migrations = [];
for (const entry of snapshot.entries) {
    const old = previous.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    if (!old.length || selected.length !== (entry.circuitWeek === null ? 2 : 3)
        || ledger.reviews.some((r: {itemId: string}) => r.itemId === entry.itemId)
        || certificates.items.some((c: {itemId: string}) => c.itemId === entry.itemId)
        || selected.some(r => classifyRouteAvailability(r) === "unknown"))
        throw new Error("Review quest blueprint certification: " + entry.itemId);
    const reviewKeys = [], fingerprints = [];
    for (const route of selected) {
        const key = entry.itemId + "|" + route.sourceId;
        const evidence = route.evidence.map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey }));
        if (evidence.some(e => !e.url || !e.version)) throw new Error("Missing pinned evidence: " + key);
        const fingerprint = researchFingerprint([route]);
        reviewKeys.push(key); fingerprints.push({ key, fingerprint });
        ledger.reviews.push({ key, itemId: entry.itemId, sourceId: route.sourceId,
            scope: "quest-warframe-blueprint", status: "verified",
            disposition: route.sourceKind === "quest" ? "First quest completion" : route.sourceKind === "vendor"
                ? "Replacement for 50,000 Simaris Standing after quest" : "Weekly Normal Circuit Tier 10 choice",
            fields: { routeIds: JSON.stringify([route.id]), quantity: "1", chance: "Guaranteed after satisfying conditions",
                cost: route.sourceKind === "vendor" ? "50,000 Simaris Standing" : "No purchase cost",
                prerequisites: route.sourceKind === "circuit" ? "The Duviri Paradox" : entry.questPage.replaceAll("_", " "),
                availability: route.sourceKind === "circuit" ? "Week " + entry.circuitWeek : "Permanent access after quest" },
            evidence, nextAction: "Recheck quest, Simaris and Circuit changes on source refresh.", reviewedAt: "2026-12-18", fingerprint });
    }
    const evidence = selected.flatMap(r => r.evidence.map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey})));
    certificates.items.push({ itemId: entry.itemId, reviewKeys, scope: "All documented main blueprint acquisition methods",
        evidence, fingerprint: researchFingerprint({routes: selected, recipes: []}) });
    migrations.push({ itemId: entry.itemId, previousRoutes: old, from: researchFingerprint(old), current: fingerprints });
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["quest-warframe-review-migrations.v1.json", { schemaVersion: 1, migrations }]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
