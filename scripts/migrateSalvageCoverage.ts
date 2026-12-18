import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
if (existsSync(dir + "salvage-coverage-migration.v1.json.gz")) throw new Error("The Salvage coverage migration already exists.");
const itemId = "items:/Lotus/Types/Items/MiscItems/Salvage";
const coverage = JSON.parse(readFileSync(dir + "item-source-coverage.v1.json", "utf8"));
const item = coverage.items.find((x: { itemId: string }) => x.itemId === itemId);
const select = (bytes: Buffer): AcquisitionRoute[] => (JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[])
    .filter(r => r.rewardItemId === itemId).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const previousRoutes = select(execFileSync("git", ["show", "f71d848f:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 64 * 1024 * 1024 }));
const current = select(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
if (!item || researchFingerprint(previousRoutes) !== item.routeFingerprint || current.length !== previousRoutes.length)
    throw new Error("Review Salvage coverage before migration.");
const previousCoverage = structuredClone(item);
const currentFingerprint = researchFingerprint(current);
if (currentFingerprint === item.routeFingerprint) throw new Error("No coverage change.");
const migration = { schemaVersion: 1, itemId, previousCoverage, previousRoutes, currentFingerprint,
    reason: "Enrich eight existing extractor routes with pinned deployment evidence and unpublished-rate dispositions." };
writeFileSync(dir + "salvage-coverage-migration.v1.json.gz", gzipSync(JSON.stringify(migration), { level: 9 }));
// The historical coverage record remains unchanged; the audit follows the migration.
