import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
const archivePath = dir + "salvage-container-crosswalk.v1.json.gz";
if (existsSync(archivePath)) throw new Error("Salvage container crosswalk already exists.");
const itemId = "items:/Lotus/Types/Items/MiscItems/Salvage";
const unpack = (bytes: Buffer): AcquisitionRoute[] => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes;
const select = (routes: AcquisitionRoute[]) => routes.filter(r => r.rewardItemId === itemId).sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const previous = select(unpack(execFileSync("git", ["show", "5cc00377:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 64 * 1024 * 1024 })));
const current = select(unpack(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")));
const projections = previous.filter(r => r.context.stageLabel === "Regional enemy and container pickups");
const containers = current.filter(r => r.evidence.some(e => e.field === "Container Region Resource trigger and table selection"));
if (projections.length !== 47 || containers.length !== 8 || current.some(r => r.context.stageLabel === "Regional enemy and container pickups"))
    throw new Error("Review the Salvage container crosswalk.");
const reviewsPath = dir + "research-reviews.v1.json";
const ledger = JSON.parse(readFileSync(reviewsPath, "utf8"));
const oldReviews = ledger.reviews.filter((r: {itemId: string; scope?: string}) => r.itemId === itemId && r.scope === "regional-resource-mission");
if (oldReviews.length !== 47) throw new Error("Review prior Salvage research.");
for (const review of oldReviews) {
    const facts = previous.filter(r => r.sourceId === review.sourceId);
    if (researchFingerprint(facts) !== review.fingerprint || !projections.some(r => r.sourceId === review.sourceId))
        throw new Error("Stale regional review: " + review.key);
}
ledger.reviews = ledger.reviews.filter((r: {key: string}) => !oldReviews.some((old: {key: string}) => old.key === r.key));
for (const route of containers) {
    const key = itemId + "|" + route.sourceId;
    const facts = current.filter(r => r.sourceId === route.sourceId);
    if (facts.length !== 1 || ledger.reviews.some((r: {key: string}) => r.key === key)) throw new Error("Duplicate container review: " + key);
    ledger.reviews.push({ key, itemId, sourceId: route.sourceId, scope: "salvage-container", status: "in progress",
        disposition: "Published container roll and regional selection reviewed",
        fields: { routeIds: JSON.stringify([route.id]), quantity: JSON.stringify([route.quantityMin, route.quantityMax]),
            chance: JSON.stringify(route.chance), prerequisites: JSON.stringify(route.prerequisites), costs: "none",
            scope: "Container opportunity in the documented region, not a mission completion reward." },
        evidence: route.evidence.map(e => ({ url: e.sourceUrl ?? "https://www.warframe.com/droptables",
            scope: e.field ?? e.dataset, version: e.recordKey ?? "Pinned Wiki revision" })),
        nextAction: "Resolve ambiguous container variants and complete all other Salvage methods before certification.",
        reviewedAt: "2026-12-18", fingerprint: researchFingerprint(facts) });
}
const archive = { schemaVersion: 1, baselineCommit: "5cc00377", itemId,
    reason: "Regional mission projections describe locations, not independent mission rewards. Named container and enemy rolls now carry the acquisition evidence.",
    previousFingerprint: researchFingerprint(previous), currentFingerprint: researchFingerprint(current),
    previousRoutes: previous, projections, previousReviews: oldReviews,
    containerRouteIds: containers.map(r => r.id).sort(),
    locationGuidance: projections.map(r => ({ sourceId: r.sourceId, context: r.context, prerequisites: r.prerequisites })) };
writeFileSync(archivePath, gzipSync(JSON.stringify(archive), { level: 9 }));
writeFileSync(reviewsPath, JSON.stringify(ledger, null, 2) + "\n");
