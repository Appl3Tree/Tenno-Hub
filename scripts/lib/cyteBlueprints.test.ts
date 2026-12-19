import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditCyteBlueprints, cyteBlueprints } from "./cyteBlueprints";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
    rows: Array<{sourceId: string; label: string; chance: number; stage?: string}>; sha256: string};
describe("Cyte-09 acquisitions", () => {
    it("keeps one quest or bounty reward and the correct Amir offer for each blueprint", () => {
        auditCyteBlueprints(routes, readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
        for (const entry of cyteBlueprints) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/Cyte09" + entry.stem + "Blueprint");
            expect(current).toHaveLength(2);
            expect(current.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
            expect(current.find(r => r.sourceKind === "vendor")?.costs[0]?.amount).toBe(entry.cost);
            expect(current.find(r => r.sourceKind === "vendor")?.prerequisites[0]?.id).toBe(entry.tier ? "syndicate_hex_rank2" : "syndicate_hex_rank4");
            if (entry.tier) expect(current.find(r => r.sourceKind === "mission")?.chance).toEqual({kind: "known", value: entry.chance, semantics: "table-slot"});
            else expect(current.some(r => r.sourceKind === "quest")).toBe(true);
        }
    });
});
