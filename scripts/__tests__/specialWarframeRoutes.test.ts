import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildSpecialWarframeRoutes } from "../lib/specialWarframeRoutes";
import { isInherentFarmingRecord, isInternalFarmingRecord } from "../../src/domain/items/internalFarmingRecord";

describe("special Warframe acquisition", () => {
    const bry = "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/Brysko";
    const sirius = "items:/Lotus/Types/Recipes/WarframeRecipes/SiriusOrion";
    const tokens = ["AshFavor", "GarudaFavor"].map((id) => "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/" + id);
    const ids = [bry + "Blueprint", bry + "ChassisComponent", bry + "HelmetComponent", bry + "SystemsComponent",
        "items:/Lotus/Types/Recipes/Weapons/SentBryskoShotgunBlueprint",
        ...["Blueprint", "ChassisBlueprint", "HelmetBlueprint", "SystemsBlueprint"].map((suffix) => sirius + suffix), ...tokens];
    const catalog = Object.fromEntries(ids.map((id) => [id, {}]));
    it("keeps each Brysko bounty and the vendor alternative distinct", () => {
        const routes = buildSpecialWarframeRoutes(catalog);
        expect(routes.filter((row) => row.sourceKind === "mission").map((row) => [row.rewardItemId, row.context.locationLabel]))
            .toEqual([[bry + "HelmetComponent", "Lastbloom Lounge"], [bry + "SystemsComponent", "Manifold 90-BF"],
                [bry + "ChassisComponent", "Elder Rustgarden"]]);
        expect(routes.filter((row) => row.sourceId === "data:vendor/tau/takkatamma")).toHaveLength(4);
        const arcanes = ["Utility/ConvertHealthIntoEnergy", "Offensive/RandomProcsOnCombo",
            "Offensive/ConsumeOGtoIncreaseDamage", "Offensive/ShotgunCrossBuff",
            "Offensive/HealthRegenOnAbilitySlash", "Offensive/OnColdVulnerabilityAndDamage",
            "Offensive/CompanionDamageOnAbilityBlast", "Offensive/DamageOGWhileInvisIncreaseCrit"];
        const arcaneCatalog = Object.fromEntries(arcanes.map(path => ["items:/Lotus/Upgrades/CosmeticEnhancers/" + path, {}]));
        const arcaneRoutes = buildSpecialWarframeRoutes(arcaneCatalog);
        expect(arcaneRoutes.filter(row => row.sourceId === "data:vendor/tau/vyathan")).toHaveLength(4);
        expect(arcaneRoutes.filter(row => row.sourceId === "data:vendor/tau/catulast/arcanes")).toHaveLength(4);
        expect(routes.find(row => row.sourceId === "data:vendor/tau/vyathan")).toMatchObject({
            costsDisposition: "partially-known", costs: [{ currencyId: "currency:standing/fornax-alliance", amount: null }],
            prerequisites: [{ kind: "quest", id: "quest_tau" }],
        });
    });
    it("uses actual published Brysko component and weapon blueprint paths", () => {
        const raw = JSON.parse(readFileSync("external/warframe-items/raw/All.json", "utf8")) as Array<{ uniqueName: string }>;
        const overframe = JSON.parse(readFileSync("src/data/_generated/items-lean.auto.json", "utf8")) as Record<string, unknown>;
        const actual = { ...Object.fromEntries(raw.map(record => ["items:" + record.uniqueName, record])),
            ...Object.fromEntries(Object.entries(overframe).map(([path, record]) => ["items:" + path, record])) };
        const routes = buildSpecialWarframeRoutes(actual);
        expect(routes.filter(row => row.sourceId.startsWith("data:bounty/tau/"))).toHaveLength(3);
        expect(routes.filter(row => row.sourceId === "data:vendor/tau/takkatamma")).toHaveLength(4);
        expect(routes.filter(row => row.sourceId === "data:vendor/tau/vyathan" && row.rewardItemId.startsWith("items:/Lotus/Types/"))).toHaveLength(10);
    });
    it("keeps quest and both Talent purchases separate", () => {
        const routes = buildSpecialWarframeRoutes(catalog);
        const main = routes.filter((row) => row.rewardItemId === sirius + "Blueprint");
        expect(main.filter((row) => row.sourceKind === "quest")).toHaveLength(1);
        expect(main.filter((row) => row.sourceKind === "vendor").map((row) => row.costs[0]))
            .toEqual(tokens.map((currencyId) => ({ currencyId, amount: 275 })));
        expect(isInherentFarmingRecord("items:/Lotus/Powersuits/SiriusOrion/OrionSuit")).toBe(true);
        expect(isInternalFarmingRecord("items:/Lotus/Powersuits/PowersuitAbilities/Helminth")).toBe(true);
    });
});

describe("Pontis Tower Talent purchases", () => {
    it("preserves alternative currencies and exact prices with the quest gate", () => {
        const tokenRoot = "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/";
        const currencies = [tokenRoot + "AshFavor", tokenRoot + "GarudaFavor"];
        const root = "items:/Lotus/Types/Recipes/Weapons/";
        const parts = root + "WeaponParts/";
        const ids = [...currencies, ...["Blueprint", "ChassisBlueprint", "HelmetBlueprint", "SystemsBlueprint"]
            .map(suffix => "items:/Lotus/Types/Recipes/WarframeRecipes/SiriusOrion" + suffix),
            root + "OrionScytheBlueprint", root + "SiriusScytheBlueprint",
            ...["OrionScytheHandleBlueprint", "OrionScytheBladeBlueprint", "SiriusScytheHandleBlueprint", "SiriusScytheBladeBlueprint"].map(suffix => parts + suffix),
            ...["Utility/ConvergeRadialAttackOnAim", "Utility/AbilityEfficiencyOnAbilityObjectCreation",
                "Offensive/SecondaryColdOnPuncture", "Offensive/HeavyAttackDamageAndShieldOnShieldBreak"]
                .map(suffix => "mods:/Lotus/Upgrades/CosmeticEnhancers/" + suffix)];
        const catalog = Object.fromEntries(ids.map(id => [id, {}]));
        const routes = buildSpecialWarframeRoutes(catalog).filter(route => route.sourceId === "data:vendor/uranus-proxima/hunhow");
        expect(routes).toHaveLength(24);
        expect(routes.every(route => classifyRouteAvailability(route) === "permanent")).toBe(true);
        expect(routes.every(route => route.costsDisposition === "known" && route.costs.length === 1
            && route.prerequisites.some(gate => gate.id === "quest_jade_shadows_constellations"))).toBe(true);
        expect(routes.find(route => route.rewardItemId === root + "OrionScytheBlueprint")?.costs)
            .toEqual([{ currencyId: currencies[1], amount: 90 }]);
        expect(routes.filter(route => route.rewardItemId.endsWith("ConvergeRadialAttackOnAim"))
            .map(route => route.costs[0]?.amount)).toEqual([315, 315]);
    });
});