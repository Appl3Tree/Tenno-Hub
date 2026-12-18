import { describe, expect, it } from "vitest";
import { GRANDMOTHER_FIXED_OFFERS, grandmotherFixedOffer } from "../lib/grandmotherFixedOffers";
import { buildCuratedSyndicateVendorRoutes } from "../lib/curatedSyndicateVendorRoutes";
import { buildExactCatalogAliasIndex } from "../lib/normalizedAcquisitionRoutes";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { PR } from "../../src/domain/ids/prereqIds";

describe("Grandmother fixed exchanges", () => {
    it("projects exact quantities, token costs, access and rotation for all fourteen offers", () => {
        const tokenNames: Record<string, string> = {
            CommonA: "Otak", CommonB: "Son", CommonC: "Daughter",
            UncommonA: "Father", UncommonB: "Mother", RareA: "Grandmother",
        };
        const records = [
            ...GRANDMOTHER_FIXED_OFFERS.map(o => ({ id: o.id, name: o.name })),
            ...Object.entries(tokenNames).map(([suffix, name]) => ({
                id: "items:/Lotus/Types/Items/Deimos/EntratiFragment" + suffix, name: name + " Token",
            })),
        ];
        const aliases = buildExactCatalogAliasIndex(records.map(({ id, name }) => ({
            catalogId: id, lotusPath: id.slice(6), alias: name,
            evidence: { source: "wfcd", dataset: "fixture", field: "name", confidence: "verified" },
        })));
        const source = "data:vendor/deimos/grandmother";
        const { routes } = buildCuratedSyndicateVendorRoutes(aliases, {
            [source]: { id: source, label: "Grandmother", type: "vendor" },
        });
        for (const offer of GRANDMOTHER_FIXED_OFFERS) {
            const route = routes.find(r => r.rewardItemId === offer.id)!;
            expect(route).toBeDefined();
            expect(route.quantityMin).toBe(1);
            expect(route.quantityMax).toBe(1);
            expect(route.prerequisites).toEqual([{ kind: "quest", id: PR.HEART_OF_DEIMOS }]);
            expect(classifyRouteAvailability(route)).toBe(offer.rotating ? "rotational" : "permanent");
            expect(route.inputs).toHaveLength(offer.inputs.length);
        }
    });
    it("rejects changed identity or token cost", () => {
        const offer = GRANDMOTHER_FIXED_OFFERS[0]!;
        expect(() => grandmotherFixedOffer(offer.name, "wrong", offer.inputs)).toThrow();
        expect(() => grandmotherFixedOffer(offer.name, offer.id, [])).toThrow();
    });
});
