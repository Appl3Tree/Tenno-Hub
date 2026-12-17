import { describe, expect, it } from "vitest";
import { buildLandingCraftRecipes, buildLandingCraftRewardIndex, readLandingCraftExports, resolveLandingCraftReward, reconcileLandingCraftBlueprints } from "../lib/landingCraftRewardIndex";
import type { OfficialRow } from "../lib/officialDropTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const path = "/Lotus/Types/Recipes/LandingCraftRecipes/Gyroscope/GyroscopeAvionicsComponent";
const parent = "/Lotus/Types/Items/Ships/GyroscopeShip";
const row: OfficialRow = { section: "Missions", sourceId: "data:node/void/marduk-caches",
    gameMode: "Caches", rotation: "C", label: "Xiphos Avionics Blueprint", chance: 0.0101 };
describe("landing craft reward identities", () => {
    it("matches enemy drops only to the exact published source", () => {
        const label = "Parallax Avionics Blueprint";
        const record = { uniqueName: "/Lotus/Types/Recipes/LandingCraftRecipes/ZarimanShip/ZarimanShipAvionicsComponent",
            parentUniqueNames: ["/Lotus/Types/Items/Ships/ZarimanShip"],
            drops: [{ type: label, location: "Reinforced Carrypod" }] };
        const index = buildLandingCraftRewardIndex([record]);
        const enemy = { ...row, section: "Blueprint/Item Drops by Source", sourceId: "data:enemydrop/reinforced-carrypod", label };
        expect(resolveLandingCraftReward(label, enemy, index)?.id).toContain("ZarimanShipAvionicsBlueprint");
        expect(resolveLandingCraftReward(label, { ...enemy, sourceId: "data:enemydrop/other" }, index)).toBeNull();
    });
    it("resolves Mantis containers to the consumed blueprint", () => {
        const label = "Mantis Engines Blueprint";
        const record = { uniqueName: "/Lotus/Types/Recipes/LandingCraftRecipes/Mantys/MantysPowerCoreComponent",
            parentUniqueNames: ["/Lotus/Types/Items/Ships/InsectShip"],
            drops: [{ type: label, location: "Rare Grineer Storage Container" }] };
        const index = buildLandingCraftRewardIndex([record]);
        const source = { ...row, section: "Blueprint/Item Drops by Source", sourceId: "data:enemydrop/rare-grineer-storage-container", label };
        expect(resolveLandingCraftReward(label, source, index)?.id).toContain("MantysPowerCoreBlueprint");
        expect(resolveLandingCraftReward(label, { ...source, sourceId: "data:enemydrop/other" }, index)).toBeNull();
    });
    it("maps permanent Nightwave purchases to blueprints with their Cred costs", () => {
        const route = { rewardItemId: "items:/Lotus/Types/Recipes/LandingCraftRecipes/NightwaveShip/NoraShipAvionicsComponent",
            rewardAlias: { value: "Nightwave Avionics" }, sourceId: "data:nightwave/cred-offerings",
            sourceKind: "nightwave", evidence: [] } as unknown as AcquisitionRoute;
        const [result] = reconcileLandingCraftBlueprints([route], new Map());
        expect(result?.rewardItemId).toContain("NoraShipAvionicsBlueprint");
        expect(result?.costs).toEqual([{ currencyId: "currency:nightwave-cred", amount: 35 }]);
        expect(classifyRouteAvailability(result!)).toBe("permanent");
    });
    it("compiles consumed component blueprints and exported ingredients", () => {
        const exports = readLandingCraftExports();
        const catalog: Record<string, unknown> = {};
        for (const [path, value] of Object.entries(exports)) {
            catalog["items:" + path] = {};
            const recipe = value as { resultType?: string; ingredients?: Array<{ ItemType: string }> };
            if (recipe.resultType) catalog["items:" + recipe.resultType] = {};
            for (const part of recipe.ingredients ?? []) catalog["items:" + part.ItemType] = {};
        }
        const recipes = buildLandingCraftRecipes(catalog, exports);
        expect(recipes).toHaveLength(15);
        const xiphos = recipes.find(recipe => recipe.outputItemId.endsWith("GyroscopeEnginesComponent"));
        expect(xiphos).toMatchObject({ buildCredits: 15000, buildTimeSeconds: 43200,
            blueprints: [{ itemId: "items:" + path.replace("AvionicsComponent", "EnginesBlueprint"), count: 1, consumption: "consumed" }] });
        expect(xiphos?.ingredients).toContainEqual({ itemId: "items:/Lotus/Types/Items/MiscItems/Salvage", count: 7500 });
    });
    it("requires the exact component, parent, drop type and cache context", () => {
        const record = { uniqueName: path, parentUniqueNames: [parent], drops: [{ type: row.label }] };
        const index = buildLandingCraftRewardIndex([record]);
        expect(resolveLandingCraftReward(row.label, row, index)?.id).toBe("items:" + path.replace("Component", "Blueprint"));
        expect(resolveLandingCraftReward(row.label, { ...row, rotation: "A" }, index)).toBeNull();
        expect(resolveLandingCraftReward(row.label, { ...row, section: "Relics" }, index)).toBeNull();
        expect(buildLandingCraftRewardIndex([{ ...record, parentUniqueNames: ["other"] }]).size).toBe(0);
        expect(buildLandingCraftRewardIndex([{ ...record, drops: [{ type: "Avionics" }] }]).size).toBe(0);
    });
});
