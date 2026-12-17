import { describe, expect, it } from "vitest";
import { buildRegionalResourceExtractorRoutes } from "../lib/regionalResourceExtractorRoutes";
import { PR } from "../../src/domain/ids/prereqIds";
import { sourcePrerequisiteGate } from "../lib/inheritFarmingSourcePrerequisites";
import pools from "../data/region-resource-pools.v1.json";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const equipment = ["items:/Lotus/Types/Ship/BasicResourceDrone", "items:/Lotus/Types/Ship/BasicUcResourceDrone"];
const keys = ["Circuits", "Rubedo", "Plastids", "Morphics", "Gallium", "Control", "Hexenon", "Detonite", "Fieldron", "Mutagen"];
const catalog = Object.fromEntries([...equipment, ...keys.map(key => "items:/Lotus/Types/" + (pools.ids as Record<string, string>)[key])].map(id => [id, {}]));

describe("regional resource extraction", () => {
    it("uses documented pools and keeps deployment variants distinct", () => {
        const routes = buildRegionalResourceExtractorRoutes(catalog);
        const gallium = routes.filter(route => route.rewardItemId.endsWith("/Gallium"));
        expect(new Set(gallium.map(route => route.sourceId))).toEqual(new Set(["data:extractor/mars", "data:extractor/uranus"]));
        expect(gallium).toHaveLength(4);
        expect(routes.every(route => route.chance.kind === "unknown" && route.quantityMin === null)).toBe(true);
        expect(routes.every(route => classifyRouteAvailability(route) === "permanent")).toBe(true);
        expect(new Set(routes.map(route => route.rewardItemId + "|" + route.sourceId + "|" + route.context.variant)).size).toBe(routes.length);
        const voidControl = routes.find(route => route.rewardItemId.endsWith("/ControlModule") && route.sourceId === "data:extractor/void");
        expect(voidControl?.prerequisites).toContainEqual(sourcePrerequisiteGate(PR.JUNCTION_EARTH_MARS));
        expect(voidControl?.prerequisitesDisposition).toBe("partially-known");
        expect(routes.find(route => route.rewardItemId.endsWith("/Circuits") && route.sourceId === "data:extractor/venus")).toBeDefined();
    });
});
