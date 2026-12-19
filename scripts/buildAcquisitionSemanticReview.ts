import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildAcquisitionSemanticReview } from "./lib/acquisitionSemanticReview";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const report = buildAcquisitionSemanticReview(routes);
const output = JSON.stringify(report, null, 2) + "\n";
const file = "scripts/data/acquisition-overhaul/semantic-context-review.v1.auto.json";
if (process.argv.includes("--check")) {
    if (readFileSync(file, "utf8").replace(/\r\n/g, "\n") !== output) throw new Error("Stale semantic context review.");
} else writeFileSync(file, output);
process.stdout.write(JSON.stringify(report.counts) + "\n");
