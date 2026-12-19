import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./lib/researchFingerprint";
import snapshot from "./data/acquisition-overhaul/quest-warframe-blueprints.v1.json";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], { maxBuffer: 64 * 1024 * 1024 }));
const routes = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz"));
const read = (file: string) => JSON.parse(readFileSync(dir + file, "utf8"));
const ledger = read("research-reviews.v1.json"), certificates = read("item-certifications.v1.json");
const migrations = read("quest-warframe-review-migrations.v1.json");
const corrections = [];
const priorCorrections = (existsSync(dir + "quest-warframe-unlock-corrections.v1.json")
    ? read("quest-warframe-unlock-corrections.v1.json").corrections : []) as Array<{key: string; to: string}>;
for (const entry of snapshot.entries) {
    const key = entry.itemId + "|data:quest/" + entry.questSlug;
    const old = previous.filter(r => r.rewardItemId === entry.itemId && r.sourceKind === "quest");
    const current = routes.filter(r => r.rewardItemId === entry.itemId && r.sourceKind === "quest");
    const review = ledger.reviews.find((r: {key: string}) => r.key === key);
    const certificate = certificates.items.find((c: {itemId: string}) => c.itemId === entry.itemId);
    const migration = migrations.migrations.find((m: {itemId: string}) => m.itemId === entry.itemId);
    if (old.length !== 1 || current.length !== 1 || !review || !certificate || !migration || (review.fingerprint !== researchFingerprint(old) && priorCorrections.find(c => c.key === key)?.to !== review.fingerprint))
        throw new Error("Review quest unlock correction: " + entry.itemId);
    const prior = review.fingerprint, from = researchFingerprint(old), to = researchFingerprint(current);
    if (from === to) throw new Error("Quest unlock did not change: " + key);
    corrections.push({ key, from, to, previousRoutes: old });
    review.fingerprint = to;
    review.fields.prerequisites = "Quest unlock requirements; first completion grants the blueprint";
    const record = migration.current.find((r: {key: string}) => r.key === key);
    if (!record || record.fingerprint !== prior) throw new Error("Stale quest migration: " + key);
    record.fingerprint = to;
    const selected = routes.filter(r => r.rewardItemId === entry.itemId).sort((a,b) => a.id.localeCompare(b.id));
    certificate.fingerprint = researchFingerprint({routes: selected, recipes: []});
}
for (const [file, data] of [["research-reviews.v1.json", ledger], ["item-certifications.v1.json", certificates],
    ["quest-warframe-review-migrations.v1.json", migrations],
    ["quest-warframe-unlock-corrections.v1.json", {schemaVersion: 1, corrections}]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
