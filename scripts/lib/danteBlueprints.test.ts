import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditDanteBlueprints, danteBlueprints } from "./danteBlueprints";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
    rows: Array<{sourceId: string; label: string; chance: number; rotation?: string}>; sha256: string};
describe("Dante acquisitions", () => {
    it("retains Armatus Rotation C and Loid exchanges with their access gates", () => {
        auditDanteBlueprints(routes, readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
        for (const entry of danteBlueprints) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/Pagemaster" + entry.stem + "Blueprint");
            expect(current).toHaveLength(2);
            expect(current.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
            expect(current.find(r => r.sourceKind === "vendor")?.costs[0]?.amount).toBe(entry.cost);
            expect(current.find(r => r.sourceKind === "mission")?.chance).toEqual({kind: "known", value: entry.chance, semantics: "table-slot"});
            expect(current.every(r => r.prerequisites.some(p => p.id === "quest_the_deadlock_protocol")
                && r.prerequisites.some(p => p.id === "quest_whispers_in_the_walls"))).toBe(true);
        }
    });
});
