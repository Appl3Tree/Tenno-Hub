import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildSalvageJunctionTaskRoute } from "../lib/salvageJunctionTaskRoute";
import { FORMA_ID, reconcileFormaMarket } from "../lib/reconcileFormaMarket";

const original = { ...buildSalvageJunctionTaskRoute(), rewardItemId: FORMA_ID,
    sourceId: "data:market/platinum", sourceKind: "market" as const, context: { vendorId: "data:market/platinum" },
    quantityMin: null, quantityMax: null, inputs: [], costs: [{ currencyId: "currency:platinum", amount: 20 }] };

describe("Forma Market offers", () => {
    it("keeps single and three-pack purchases distinct", () => {
        const routes = reconcileFormaMarket([original]);
        expect(routes).toHaveLength(2);
        expect(routes.map(r => [r.quantityMin, r.costs[0]?.amount])).toEqual([[1, 20], [3, 35]]);
        expect(routes.every(r => classifyRouteAvailability(r) === "permanent" && r.chance.kind === "known")).toBe(true);
        expect(routes[0]?.id).not.toBe(routes[1]?.id);
    });
    it("rejects changed prices and duplicate offers", () => {
        expect(() => reconcileFormaMarket([{ ...original, costs: [{ currencyId: "currency:platinum", amount: 25 }] }])).toThrow();
        expect(() => reconcileFormaMarket([original, original])).toThrow();
    });
});
