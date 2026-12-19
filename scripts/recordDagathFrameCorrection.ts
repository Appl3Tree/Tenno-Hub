import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./lib/researchFingerprint";

const dir = "scripts/data/acquisition-overhaul/";
const readRoutes = (bytes: Buffer) => JSON.parse(gunzipSync(bytes).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const id = "items:/Lotus/Powersuits/Dagath/Dagath";
const previous = readRoutes(execFileSync("git", ["show", "HEAD:public/data/acquisition-routes.v2.auto.json.gz"], {maxBuffer: 64 * 1024 * 1024}))
    .filter(r => r.rewardItemId === id).sort((a,b) => a.id.localeCompare(b.id));
const current = readRoutes(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).filter(r => r.rewardItemId === id);
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
const migrations = JSON.parse(readFileSync(dir + "dagath-review-migrations.v1.json", "utf8"));
if (previous.length !== 2 || current.length !== 1 || current[0]?.costs[0]?.amount !== 325
    || !ledger.reviews.some((r: {itemId: string; status: string}) => r.itemId === id && r.status === "in progress")
    || migrations.migrations.some((m: {itemId: string}) => m.itemId === id)) throw new Error("Review Dagath frame correction.");
const route = current[0]!, key = id + "|" + route.sourceId, fingerprint = researchFingerprint(current);
const review = ledger.reviews.find((r: {key: string}) => r.key === key);
const prior = previous.filter(r => r.sourceId === route.sourceId);
if (!review || review.fingerprint !== researchFingerprint(prior)) throw new Error("Stale Dagath Market review.");
const previousReview = structuredClone(review);
review.status = "verified";
review.scope = "dagath-frame-market-price";
review.disposition = "Market purchase for 325 Platinum; unsupported Abyssal Zone frame projection removed";
review.fields = {routeIds: JSON.stringify([route.id]), quantity: "1", chance: "Guaranteed", cost: "325 Platinum",
    prerequisites: "None", availability: "Permanent Market purchase"};
review.evidence.push({url: "https://www.warframe.com/en/patch-notes/pc/34-0-0", scope: "Instant Market purchase", version: "Update 34"},
    {url: "https://github.com/Warframe/warframe-public-export-plus", scope: "ExportWarframes platinumCost 325", version: route.evidence[0]?.recordKey});
review.nextAction = "Review the separate crafting recipe before certifying the frame.";
review.fingerprint = fingerprint;
migrations.migrations.push({itemId: id, previousRoutes: previous, from: researchFingerprint(previous), current: [{key, fingerprint}], previousReview});
for (const [file, data] of [["research-reviews.v1.json", ledger], ["dagath-review-migrations.v1.json", migrations]] as const)
    writeFileSync(dir + file, JSON.stringify(data, null, 2) + "\n");
