import { describe, expect, it } from "vitest";
import { reconcileSemanticRouteDuplicates } from "../lib/normalizedAcquisitionRoutes";
import { AYA_ID, LASHALI_ID, CATULAST_SOURCE, buildCatulastAyaRoutes } from "../lib/catulastAyaRoutes";

describe("Catulast Aya exchanges", () => {
    it("preserves distinct weekly bundles and the known input without inventing prices", () => {
        const routes = buildCatulastAyaRoutes({ [AYA_ID]: {}, [LASHALI_ID]: {} });
        expect(routes.map(r => r.quantityMin)).toEqual([5, 10, 15]);
        expect(new Set(routes.map(r => r.id)).size).toBe(3);
        expect(reconcileSemanticRouteDuplicates(routes).acquisitionRoutes.every(r =>
            r.costs[0]?.currencyId === LASHALI_ID && r.costs[0]?.amount === null)).toBe(true);
        for (const route of routes) {
            expect(route).toMatchObject({ rewardItemId: AYA_ID, sourceId: CATULAST_SOURCE,
                costsDisposition: "partially-known", costs: [{ currencyId: LASHALI_ID, amount: null }],
                prerequisitesDisposition: "partially-known", context: { availabilityWindow: "Weekly purchase limit" } });
        }
        expect(() => buildCatulastAyaRoutes({ [AYA_ID]: {} })).toThrow(/identity changed/);
    });
});
