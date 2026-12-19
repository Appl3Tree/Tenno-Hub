import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../src/domain/items/normalizedFarmingData";
import { buildJunctionWeaponReviews } from "./lib/junctionWeaponRewards";

const dir = "scripts/data/acquisition-overhaul/";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const ledger = JSON.parse(readFileSync(dir + "research-reviews.v1.json", "utf8"));
for (const review of buildJunctionWeaponReviews(routes)) {
    if (ledger.reviews.some((r: { key: string }) => r.key === review.key)) throw new Error("Existing review: " + review.key);
    ledger.reviews.push({ ...review, disposition: "Official one-time grant of the named weapon or blueprint",
        fields: { routeIds: JSON.stringify(review.routeIds), quantity: "1", chance: "Guaranteed on completion",
            availability: "One-time completion; claim state untracked" },
        evidence: [{ url: review.sourceId === "data:quest/vors-prize" ? "https://www.warframe.com/en/patch-notes/pc/36-0-5"
            : "https://www.warframe.com/en/patch-notes/pc/39-0-0", scope: "Official completion reward and identity", version: "Update notes" }],
        reviewedAt: "2026-12-18" });
}
writeFileSync(dir + "research-reviews.v1.json", JSON.stringify(ledger, null, 2) + "\n");
