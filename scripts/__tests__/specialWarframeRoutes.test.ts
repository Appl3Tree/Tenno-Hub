import { describe, expect, it } from "vitest";
import { buildSpecialWarframeRoutes } from "../lib/specialWarframeRoutes";
import { isInherentFarmingRecord, isInternalFarmingRecord } from "../../src/domain/items/internalFarmingRecord";

describe("special Warframe acquisition", () => {
    const bry = "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/Brysko";
    const sirius = "items:/Lotus/Types/Recipes/WarframeRecipes/SiriusOrion";
    const tokens = ["AshFavor", "GarudaFavor"].map((id) => "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/" + id);
    const ids = [bry + "Blueprint", bry + "ChassisBlueprint", bry + "HelmetBlueprint", bry + "SystemsBlueprint",
        ...["Blueprint", "ChassisBlueprint", "HelmetBlueprint", "SystemsBlueprint"].map((suffix) => sirius + suffix), ...tokens];
    const catalog = Object.fromEntries(ids.map((id) => [id, {}]));
    it("keeps each Brysko bounty and the vendor alternative distinct", () => {
        const routes = buildSpecialWarframeRoutes(catalog);
        expect(routes.filter((row) => row.sourceKind === "mission").map((row) => [row.rewardItemId, row.context.locationLabel]))
            .toEqual([[bry + "HelmetBlueprint", "Lastbloom Lounge"], [bry + "SystemsBlueprint", "Manifold 90-BF"],
                [bry + "ChassisBlueprint", "Elder Rustgarden"]]);
        expect(routes.filter((row) => row.sourceId === "data:vendor/tau/takkatamma")).toHaveLength(4);
    });
    it("keeps quest and both Talent purchases separate", () => {
        const routes = buildSpecialWarframeRoutes(catalog);
        const main = routes.filter((row) => row.rewardItemId === sirius + "Blueprint");
        expect(main.filter((row) => row.sourceKind === "quest")).toHaveLength(1);
        expect(main.filter((row) => row.sourceKind === "vendor").map((row) => row.inputs[0]))
            .toEqual(tokens.map((itemId) => ({ itemId, count: 275 })));
        expect(isInherentFarmingRecord("items:/Lotus/Powersuits/SiriusOrion/OrionSuit")).toBe(true);
        expect(isInternalFarmingRecord("items:/Lotus/Powersuits/PowersuitAbilities/Helminth")).toBe(true);
    });
});
