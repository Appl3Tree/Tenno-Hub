import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { researchFingerprint } from "../lib/researchFingerprint";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const base = "scripts/data/acquisition-overhaul/";
const reviewsPath = base + "research-reviews.v1.json";
const doc = JSON.parse(await readFile(reviewsPath, "utf8"));
const snapshot = JSON.parse(gunzipSync(await readFile("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as { acquisitionRoutes: AcquisitionRoute[] };
const route = snapshot.acquisitionRoutes.find(r => r.context.variant === "Research Dante" && r.context.availabilityWindow === "One-time access unlock");
if (!route) throw new Error("Missing one-time unlock");
const key = route.rewardItemId + "|" + route.sourceId;
const review = doc.reviews.find((r: { key: string }) => r.key === key);
if (!review) throw new Error("Missing unlock review");
const group = snapshot.acquisitionRoutes.filter(r => r.rewardItemId === route.rewardItemId && r.sourceId === route.sourceId);
const to = researchFingerprint(group);
if (review.fingerprint === to) process.exit(0);
const previous = group.map(r => {
    const context = { ...r.context };
    delete context.availabilityWindow;
    return { ...r, context };
});
if (review.fingerprint !== researchFingerprint(previous)) throw new Error("Unexpected prior unlock review");
const priorReview = structuredClone(review);
review.fingerprint = to;
const migration = { schemaVersion: 1, key, from: priorReview.fingerprint, to, priorReview,
    reason: "The official shop provides access to the Sanctum Simulacrum. The purchase is a one-time unlock." };
await writeFile(base + "research-dante-unlock-migration.v1.json", JSON.stringify(migration, null, 2) + "\n", "utf8");
await writeFile(reviewsPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
