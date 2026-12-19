import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditGyreBlueprints, gyreBlueprints } from "./gyreBlueprints";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
    rows: Array<{sourceId: string; label: string; chance: number; stage?: string}>; sha256: string};
describe("Gyre acquisitions", () => {
    it("keeps each distinct bounty tier without repeating projections", () => {
        auditGyreBlueprints(routes, readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
        for (const entry of gyreBlueprints) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/Gyre" + entry.stem + "Blueprint");
            expect(current).toHaveLength(entry.tiers.length);
            expect(new Set(current.map(r => r.sourceId)).size).toBe(entry.tiers.length);
            expect(current.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
            expect(current.every(r => r.chance.kind === "known" && r.chance.value === entry.chance)).toBe(true);
        }
    });
});
