import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { correctResourceMarketPurchase } from "../lib/resourceMarketBundles";
import { buildSalvageJunctionTaskRoute } from "../lib/salvageJunctionTaskRoute";

describe("resource Market purchases", () => {
    it.each([["Salvage", 3000], ["Nanospores", 3000], ["Ferrite", 3000],
        ["AlloyPlate", 1500], ["PolymerBundle", 300], ["Circuits", 1500], ["Rubedo", 450], ["Plastids", 300], ["OxiumAlloy", 300]])("corrects %s without changing its route identity", (path, quantity) => {
        const base = { ...buildSalvageJunctionTaskRoute(),
            rewardItemId: "items:/Lotus/Types/Items/MiscItems/" + path,
            sourceId: "data:market/platinum", sourceKind: "market" as const,
            costsDisposition: "known" as const, costs: [{ currencyId: "currency:platinum", amount: 30 }] };
        const corrected = correctResourceMarketPurchase(base);
        expect(corrected.id).toBe(base.id);
        expect([corrected.quantityMin, corrected.quantityMax]).toEqual([quantity, quantity]);
        expect(corrected.chance).toMatchObject({ kind: "known", semantics: "guaranteed" });
        expect(classifyRouteAvailability(corrected)).toBe("permanent");
        expect(() => correctResourceMarketPurchase({ ...base, costs: [{ currencyId: "currency:platinum", amount: 40 }] })).toThrow();
    });
    it.each(["Morphic", "ControlModule", "Gallium", "Tellurium"])("records the single-resource purchase for %s", path => {
        const base = { ...buildSalvageJunctionTaskRoute(), rewardItemId: "items:/Lotus/Types/Items/MiscItems/" + path,
            sourceId: "data:market/platinum", sourceKind: "market" as const,
            costsDisposition: "known" as const, costs: [{ currencyId: "currency:platinum", amount: 10 }] };
        const result = correctResourceMarketPurchase(base);
        expect([result.quantityMin, result.quantityMax]).toEqual([1, 1]);
        expect(classifyRouteAvailability(result)).toBe("permanent");
        expect(() => correctResourceMarketPurchase({ ...base, costs: [{ currencyId: "currency:platinum", amount: 30 }] })).toThrow();
    });
    it.each([
        ["Items/MiscItems/NeuralSensor", 10], ["Items/MiscItems/Neurode", 10], ["Items/MiscItems/OrokinCell", 10],
        ["Recipes/Components/NeuralSensorResourceBlueprint", 100], ["Recipes/Components/NeurodeResourceBlueprint", 100],
        ["Recipes/Components/OrokinCellResourceBlueprint", 100],
    ])("records the rare resource purchase for %s", (path, price) => {
        const base = { ...buildSalvageJunctionTaskRoute(), rewardItemId: "items:/Lotus/Types/" + path,
            sourceId: "data:market/platinum", sourceKind: "market" as const,
            costsDisposition: "known" as const, costs: [{ currencyId: "currency:platinum", amount: price }] };
        const result = correctResourceMarketPurchase(base);
        expect([result.quantityMin, result.quantityMax]).toEqual([1, 1]);
        expect(classifyRouteAvailability(result)).toBe("permanent");
        expect(result.evidence.at(-1)?.sourceUrl).toContain("wiki");
        expect(result.prerequisitesDisposition).toBe("known");
        expect(() => correctResourceMarketPurchase({ ...base, costs: [{ currencyId: "currency:platinum", amount: price + 1 }] })).toThrow();
    });
    it("keeps the Phobos task reward separate from Junction completion", () => {
        const route = buildSalvageJunctionTaskRoute();
        expect(route.sourceId).toBe("data:junction/phobos/refine-relic");
        expect(route.quantityMin).toBe(1000);
        expect(route.evidence[0]?.source).toBe("official");
        expect(route.context.availabilityWindow).toBe("One-time Junction task");
        expect(route.prerequisites.length).toBeGreaterThan(0);
        expect(classifyRouteAvailability(route)).toBe("unknown");
    });
});
