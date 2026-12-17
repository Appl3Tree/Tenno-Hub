import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildSalvageJunctionTaskRoute } from "../lib/salvageJunctionTaskRoute";
import { OPERATIONAL_SUPPLY_SOURCE, reconcileOperationalSupply, reconcileOperationalSupplyListing } from "../lib/reconcileOperationalSupply";

function listing(name: string, rank: string, standing: number, credits: number) {
    const base = buildSalvageJunctionTaskRoute();
    return { ...base, sourceId: OPERATIONAL_SUPPLY_SOURCE, sourceKind: "vendor" as const,
        rewardAlias: { ...base.rewardAlias, value: name }, context: { tableId: `syndicates/Operational Supply/Operational Supply, ${rank}` },
        quantityMin: null, quantityMax: null, costs: [{ currencyId: "currency:standing/operational-supply" as const, amount: standing },
            { currencyId: null, amount: credits }] };
}

describe("Operational Supply listings", () => {
    it("records both currencies and event access for built Forma", () => {
        const route = reconcileOperationalSupplyListing(listing("Forma", "Neutral", 3000, 5000));
        expect(route.costs).toEqual([{ currencyId: "currency:standing/operational-supply", amount: 3000 },
            { currencyId: "currency:credits", amount: 5000 }]);
        expect(route.quantityMin).toBe(1);
        expect(classifyRouteAvailability(route)).toBe("event-limited");
        expect(route.availability).toBe("unknown");
    });
    it("retains the required rank for higher offerings", () => {
        const route = reconcileOperationalSupplyListing(listing("Ghoulsaw Blueprint", "Champion", 4000, 1500));
        expect(route.prerequisites).toEqual([{ kind: "syndicate-rank", id: "syndicate_operational_supply_rank3" }]);
        expect(route.prerequisitesDisposition).toBe("partially-known");
    });
    it("preserves unmatched listings and rejects changed costs or incomplete snapshots", () => {
        const unknown = listing("Unknown", "Neutral", 1, 1);
        expect(reconcileOperationalSupplyListing(unknown)).toBe(unknown);
        expect(() => reconcileOperationalSupplyListing(listing("Forma", "Neutral", 3000, 1))).toThrow();
        expect(() => reconcileOperationalSupply([unknown])).toThrow();
    });
});
