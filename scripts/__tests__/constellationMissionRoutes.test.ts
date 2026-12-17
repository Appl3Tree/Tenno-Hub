import { describe, expect, it } from "vitest";
import { buildConstellationTalentRoutes, reconcileConstellationMissionRoutes } from "../lib/constellationMissionRoutes";
import { buildSalvageJunctionTaskRoute } from "../lib/salvageJunctionTaskRoute";
import { PR } from "../../src/domain/ids/prereqIds";
import { sourcePrerequisiteGate } from "../lib/inheritFarmingSourcePrerequisites";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

describe("Constellations mission rewards", () => {
    it("keeps blueprint rewards and removes only corroborated component misidentifications", () => {
        const base = buildSalvageJunctionTaskRoute();
        const prefix = "items:/Lotus/Types/Recipes/WarframeRecipes/SiriusOrion";
        const blueprint = { ...base, rewardItemId: prefix + "ChassisBlueprint", sourceId: "data:node/uranus/scorias-angel",
            sourceKind: "mission" as const, rewardAlias: { ...base.rewardAlias, value: "Sirius & Orion Chassis Blueprint" },
            context: { nodeId: "data:node/uranus/scorias-angel", gameMode: "Skirmish", isEvent: false },
            evidence: [{ source: "official" as const, dataset: "Digital Extremes published drop tables", recordKey: "Missions", confidence: "verified" as const }] };
        const mistaken = { ...blueprint, rewardItemId: prefix + "ChassisComponent", evidence: [] };
        expect(reconcileConstellationMissionRoutes([mistaken])).toHaveLength(1);
        const [result] = reconcileConstellationMissionRoutes([mistaken, blueprint]);
        expect(result?.rewardItemId).toBe(blueprint.rewardItemId);
        expect(result?.quantityMin).toBe(1);
        expect(result?.prerequisites).toContainEqual(sourcePrerequisiteGate(PR.JADE_SHADOWS_CONSTELLATIONS));
        expect(classifyRouteAvailability(result!)).toBe("permanent");
        expect(reconcileConstellationMissionRoutes([mistaken, blueprint])).toHaveLength(1);
        const arcane = { ...blueprint, rewardItemId: "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/ConvergeRadialAttackOnAim",
            rewardAlias: { ...blueprint.rewardAlias, value: "Primary Compression" }, evidence: [] };
        const [reward] = reconcileConstellationMissionRoutes([arcane]);
        expect(reward?.chance).toMatchObject({ kind: "unknown", reason: expect.stringContaining("four Arcanes") });
        expect(classifyRouteAvailability(reward!)).toBe("permanent");
    });
});


describe("Constellations Talent payouts", () => {
    it("separates guaranteed Normal and Steel Path payouts from targeting rewards", () => {
        const root = "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/";
        const routes = buildConstellationTalentRoutes({ [root + "AshFavor"]: {}, [root + "GarudaFavor"]: {} });
        expect(routes).toHaveLength(6);
        expect(routes.filter(route => route.context.difficulty === "Steel Path").map(route => [route.quantityMin, route.quantityMax]))
            .toEqual([[18, 22], [18, 22]]);
        expect(routes.filter(route => route.context.variant?.includes("targeting")).every(route => route.chance.kind === "unknown")).toBe(true);
        expect(routes.every(route => classifyRouteAvailability(route) === "permanent")).toBe(true);
    });
});