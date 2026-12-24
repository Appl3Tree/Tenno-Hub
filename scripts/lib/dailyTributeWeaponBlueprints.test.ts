import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { acquisitionRouteGroup } from "../../src/components/acquisition/acquisitionPresentation";
import { auditDailyTributeWeaponBlueprints, buildDailyTributeWeaponBlueprints } from "./dailyTributeWeaponBlueprints";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
const weapons = readFileSync("external/warframe-public-export-plus/raw/ExportWeapons.json");
describe("Daily Tribute weapon blueprints", () => {
    it("records the eligible pool without inventing individual chances", () => {
        auditDailyTributeWeaponBlueprints(routes, recipes, weapons);
        const rewards = buildDailyTributeWeaponBlueprints(routes, recipes, weapons);
        expect(rewards).toHaveLength(135);
        expect(new Set(rewards.map(r => r.rewardItemId)).size).toBe(135);
        for (const reward of rewards) {
            expect(reward.chance).toMatchObject({ kind: "unknown", reasonCode: "not-published" });
            expect(reward.context.variant).toContain("not fully mastered");
            expect(classifyRouteAvailability(reward)).toBe("permanent");
            expect(acquisitionRouteGroup(reward)).toBe("limited");
        }
    });
    it("rejects a missing documented alternative", () => {
        const reward = routes.find(r => r.id.startsWith("route:daily-tribute-weapon-blueprint/"))!;
        expect(() => auditDailyTributeWeaponBlueprints(routes.filter(r => r !== reward), recipes, weapons)).toThrow();
    });
});
