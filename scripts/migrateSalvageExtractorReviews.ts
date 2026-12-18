import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
const migrationPath = dir + "salvage-extractor-review-migration.v1.json";
if (existsSync(migrationPath)) throw new Error("The Salvage review migration already exists.");
const reviews = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const unpack = (bytes: Buffer): AcquisitionRoute[] => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes;
const before = unpack(execFileSync("git", ["show", "f71d848f:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 64 * 1024 * 1024 }));
const after = unpack(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const migrations = [];
for (const slug of ["mars", "jupiter", "sedna", "kuva-fortress"]) {
    const key = "items:/Lotus/Types/Items/MiscItems/Salvage|data:extractor/" + slug;
    const review = reviews.reviews.find((r: { key: string }) => r.key === key);
    const select = (routes: AcquisitionRoute[]) => routes.filter(r => r.rewardItemId + "|" + r.sourceId === key);
    const previousRoutes = select(before);
    const current = select(after);
    if (!review || previousRoutes.length !== 2 || current.length !== 2 || researchFingerprint(previousRoutes) !== review.fingerprint)
        throw new Error("Review prior extraction facts: " + key);
    const previousReview = structuredClone(review);
    const currentFingerprint = researchFingerprint(current);
    if (currentFingerprint === review.fingerprint) throw new Error("No change: " + key);
    migrations.push({ key, previousReview, previousRoutes, currentFingerprint,
        reason: "Pin extractor deployment evidence and mark the exact selection rate and yield bounds unpublished." });
    review.fingerprint = currentFingerprint;
    review.fields.chance = current.map(r => r.chance.kind === "unknown" ? r.chance.reason : r.chance.kind).join(" | ");
    review.fields.prerequisites = current.map(r => r.prerequisites.map(p => p.id).join(", ")).join(" | ");
    review.evidence.push({ url: "https://wiki.warframe.com/w/Extractor?oldid=2834359",
        scope: "Salvage extraction regions, deployment and observed Titan sample", version: "Wiki revision 2834359" });
}
writeFileSync(migrationPath, JSON.stringify({ schemaVersion: 1, baselineCommit: "f71d848f", migrations }, null, 2) + "\n");
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(reviews, null, 2) + "\n");
