import { describe, expect, it } from "vitest";
import { buildCommonResourceExtractorRoutes } from "../lib/commonResourceExtractorRoutes";
import { PR } from "../../src/domain/ids/prereqIds";
import { sourcePrerequisiteGate } from "../lib/inheritFarmingSourcePrerequisites";

describe("common resource extractors", () => {
    it("preserves regional access and keeps observed yields separate from exact probabilities", () => {
        const catalog = Object.fromEntries([
            "items:/Lotus/Types/Ship/BasicResourceDrone",
            "items:/Lotus/Types/Ship/BasicUcResourceDrone",
            ...["AlloyPlate", "Ferrite", "PolymerBundle"].map(name => "items:/Lotus/Types/Items/MiscItems/" + name),
        ].map(id => [id, {}]));
        const routes = buildCommonResourceExtractorRoutes(catalog);
        expect(routes).toHaveLength(30);
        const zariman = routes.find(route => route.rewardItemId.endsWith("/AlloyPlate") && route.sourceId.endsWith("/zariman"));
        expect(zariman?.prerequisites).toContainEqual(sourcePrerequisiteGate(PR.ANGELS_ZARIMAN));
        expect(zariman?.chance.kind).toBe("unknown");
        const mercury = routes.find(route => route.rewardItemId.endsWith("/PolymerBundle") && route.sourceId.endsWith("/mercury"));
        expect(mercury?.prerequisites).toContainEqual(sourcePrerequisiteGate(PR.JUNCTION_MERCURY_VENUS));
        expect(mercury?.chance).toMatchObject({ kind: "unknown", reason: expect.stringContaining("19 of 100 Titan deployments, with yields of 260–436") });
        const jupiter = routes.find(route => route.rewardItemId.endsWith("/AlloyPlate") && route.sourceId.endsWith("/jupiter") && route.context.variant === "Titan Extractor");
        expect(jupiter?.prerequisites).toContainEqual(sourcePrerequisiteGate(PR.JUNCTION_CERES_JUPITER));
        expect(jupiter?.chance).toMatchObject({ kind: "unknown", reason: expect.stringContaining("25 of 100") });
        expect(routes.every(route => route.quantityMin === null && route.quantityMax === null)).toBe(true);
    });
});