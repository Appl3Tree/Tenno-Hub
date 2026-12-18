import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import snapshot from "../data/acquisition-overhaul/faction-syandana-projection-review.v1.json";
import { mergeFactionSyandanaProjections } from "./factionSyandanaProjections";

const entries = snapshot.entries as unknown as Array<{ itemId: string; sourceId: string; targetId: string; projection: AcquisitionRoute }>;
function fixture() {
    return entries.flatMap(e => {
        const projection = structuredClone(e.projection);
        const target: AcquisitionRoute = { ...projection, id: e.targetId,
            context: { tableId: "syndicates/example/" + projection.context.locationLabel },
            costs: [{ currencyId: "currency:standing/test", amount: 100000 }], evidence: [] };
        return [projection, target];
    });
}

describe("faction Syandana projection reconciliation", () => {
    it("keeps the vendor offer and preserves the superseded projection evidence", () => {
        const routes = mergeFactionSyandanaProjections(fixture(), new Set());
        expect(routes).toHaveLength(6);
        expect(routes.every(r => r.evidence.some(e => e.field === "Syndicate Syandana rank and price"))).toBe(true);
        expect(routes.every(r => r.evidence.some(e => e.source === "alecaframe"))).toBe(true);
    });
    it("rejects changed projections and protected identities", () => {
        const routes = fixture();
        routes[0]!.quantityMin = 2;
        expect(() => mergeFactionSyandanaProjections(routes, new Set())).toThrow();
        expect(() => mergeFactionSyandanaProjections(fixture(), new Set([entries[0]!.itemId]))).toThrow();
    });
});
