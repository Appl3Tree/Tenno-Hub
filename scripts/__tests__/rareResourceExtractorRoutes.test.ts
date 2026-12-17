import { describe, expect, it } from "vitest";
import { buildRareResourceExtractorRoutes } from "../lib/rareResourceExtractorRoutes";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const catalog = Object.fromEntries([
    "items:/Lotus/Types/Ship/BasicResourceDrone", "items:/Lotus/Types/Ship/BasicUcResourceDrone",
    ...["Neurode", "OrokinCell", "NeuralSensor"].map(id => "items:/Lotus/Types/Items/MiscItems/" + id),
].map(id => [id, {}]));

describe("rare resource Extractors", () => {
    it("keeps sampled Titan rates distinct from exact chances and Distilling rates", () => {
        const routes = buildRareResourceExtractorRoutes(catalog);
        expect(routes).toHaveLength(18);
        expect(new Set(routes.map(r => r.id)).size).toBe(18);
        const zero = routes.find(r => r.rewardItemId.endsWith("/NeuralSensor") && r.sourceId.endsWith("/jupiter")
            && r.context.variant === "Titan Extractor");
        expect(zero?.chance).toMatchObject({ kind: "unknown", reason: expect.stringContaining("0 of 100") });
        expect(routes.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(routes.filter(r => r.rewardItemId.endsWith("/OrokinCell")).every(r => r.quantityMin === null && r.quantityMax === null)).toBe(true);
    });
});
