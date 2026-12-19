import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./lib/researchFingerprint";
import { voxBlueprints } from "./lib/voxWarframeBlueprints";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 64 * 1024 * 1024 }));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const certificates = JSON.parse(readFileSync(dir + "item-certifications.v1.json", "utf8"));
const migrations = [];
for (const entry of voxBlueprints) {
    const old = previous.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    if (old.length !== 1 || selected.length !== 2 || selected.some(r => classifyRouteAvailability(r) === "unknown")
        || ledger.reviews.some((r: {itemId: string}) => r.itemId === entry.itemId)
        || certificates.items.some((c: {itemId: string}) => c.itemId === entry.itemId))
        throw new Error("Review Vox blueprint certification: " + entry.itemId);
    const current = [], reviewKeys = [];
    for (const route of selected) {
        const key = entry.itemId + "|" + route.sourceId;
        const fingerprint = researchFingerprint([route]);
        const evidence = route.evidence.filter(e => e.source === "warframe-wiki")
            .map(e => ({ url: e.sourceUrl, scope: e.field, version: e.recordKey }));
        reviewKeys.push(key); current.push({ key, fingerprint });
        ledger.reviews.push({ key, itemId: entry.itemId, sourceId: route.sourceId, scope: "vox-warframe-blueprint",
            status: "verified", disposition: route.sourceKind === "vendor" ? "Agent rank, 5,000 Vox Solaris Standing" : "Week 11 Normal Circuit Tier 10",
            fields: { routeIds: JSON.stringify([route.id]), quantity: "1", chance: "Guaranteed after satisfying conditions",
                cost: route.sourceKind === "vendor" ? "5,000 Vox Solaris Standing" : "No purchase cost",
                prerequisites: route.sourceKind === "vendor" ? "Vox Solaris Rank 2: Agent" : "The Duviri Paradox",
                availability: route.sourceKind === "vendor" ? "Permanent after rank unlock" : "Weekly choice" },
            evidence, nextAction: "Recheck rank, cost and Circuit rotation when sources change.", reviewedAt: "2026-12-18", fingerprint });
    }
    certificates.items.push({ itemId: entry.itemId, reviewKeys, scope: "All documented main blueprint acquisition methods",
        evidence: selected.flatMap(r => r.evidence.filter(e => e.source === "warframe-wiki")
            .map(e => ({url: e.sourceUrl, scope: e.field, version: e.recordKey}))),
        fingerprint: researchFingerprint({routes: selected, recipes: []}) });
    migrations.push({ itemId: entry.itemId, previousRoutes: old, from: researchFingerprint(old), current });
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["vox-warframe-review-migrations.v1.json", { schemaVersion: 1, migrations }]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
