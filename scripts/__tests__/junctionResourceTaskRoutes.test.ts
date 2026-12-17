import { describe, expect, it } from "vitest";
import { buildJunctionResourceTaskRoutes } from "../lib/junctionResourceTaskRoutes";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { PR } from "../../src/domain/ids/prereqIds";
import { sourcePrerequisiteGate } from "../lib/inheritFarmingSourcePrerequisites";

describe("Junction resource tasks", () => {
    it("keeps task rewards separate from Specter completion and excludes unknown claims from recommendations", () => {
        const ids = ["MiscItems/NeuralSensor", "MiscItems/Rubedo", "MiscItems/OrokinCell", "MiscItems/Tellurium",
            "Research/ChemComponent", "Research/EnergyComponent", "RailjackMiscItems/CarbidesRailjackItem", "MiscItems/Cryotic"];
        const catalog = Object.fromEntries(ids.map(id => ["items:/Lotus/Types/Items/" + id, {}]));
        const routes = buildJunctionResourceTaskRoutes(catalog);
        expect(routes).toHaveLength(8);
        expect(routes.map(r => r.quantityMin)).toEqual([3, 500, 10, 3, 5, 10, 15, 1500]);
        expect(routes.every(r => classifyRouteAvailability(r) === "unknown")).toBe(true);
        expect(routes.find(r => r.sourceId === "data:junction/task/eris/war-within")?.prerequisites)
            .toContainEqual(sourcePrerequisiteGate(PR.JUNCTION_NEPTUNE_PLUTO));
    });
});