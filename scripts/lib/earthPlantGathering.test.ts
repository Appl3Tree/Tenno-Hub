import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildEarthPlantGathering, EARTH_PLANT_SOURCE } from "./earthPlantGathering";

const resources = JSON.parse(readFileSync("external/warframe-items/raw/Resources.json", "utf8"));
const build = () => buildEarthPlantGathering(resources, FULL_CATALOG.recordsById, SOURCE_INDEX_BASE);

describe("Earth plant gathering", () => {
    it("keeps day and night identities distinct and records collection rather than scanning", () => {
        const routes = build();
        expect(routes).toHaveLength(6);
        expect(new Set(routes.map(r => r.rewardItemId)).size).toBe(6);
        expect(routes.every(r => r.sourceId === EARTH_PLANT_SOURCE && r.quantityMin === 1
            && r.chance.kind === "known" && r.chance.value === 1
            && r.context.stageLabel?.includes("Hold to collect")
            && classifyRouteAvailability(r) === "rotational")).toBe(true);
        expect(routes.find(r => r.rewardAlias.value === "Sunlight Dragonlily")?.context.availabilityWindow).toMatch(/^Daytime/);
        expect(routes.find(r => r.rewardAlias.value === "Moonlight Dragonlily")?.context.availabilityWindow).toMatch(/^Nighttime/);
    });
    it("rejects changes to the canonical plant identity", () => {
        const changed = resources.filter((r: { name: string }) => r.name !== "Sunlight Dragonlily");
        expect(() => buildEarthPlantGathering(changed, FULL_CATALOG.recordsById, SOURCE_INDEX_BASE))
            .toThrow("Review Earth plant identity: Sunlight Dragonlily");
    });
});
