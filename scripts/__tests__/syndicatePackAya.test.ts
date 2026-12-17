import { describe, expect, it } from "vitest";
import { FACTION_SIGIL_RANKS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { describeAcquisitionChance } from "../../src/components/acquisition/acquisitionPresentation";
import { auditSyndicatePackAya, buildSyndicatePackAya, buildSyndicatePackAyaReviews, buildSyndicatePackPoolResearch } from "../lib/reconcileSyndicatePackAya";

const factions = FACTION_SIGIL_RANKS.filter(f => f.rank === 2);
const items = [{ uniqueName: "/Lotus/Types/Items/MiscItems/SchismKey", name: "Aya" }];
const data = { syndicates: Object.fromEntries(factions.map(f => [f.name, [{
    _id: f.slug, item: "Syndicate Relic Pack (3 x Random Void Relics)", place: f.name + ", " + f.title, standing: 20000, chance: 100,
}]])) };

describe("Syndicate Relic Pack Aya", () => {
    it("records six possible outcomes without inventing a drop rate or guaranteed quantity", () => {
        const routes = buildSyndicatePackAya(data, items, "drops", "items");
        expect(routes).toHaveLength(6);
        for (const route of routes) {
            expect(route.quantityMin).toBeNull();
            expect(route.quantityMax).toBeNull();
            expect(route.chance).toMatchObject({ kind: "unknown", reasonCode: "not-published" });
            expect(describeAcquisitionChance(route.chance)).toContain("Chance not published");
            expect(classifyRouteAvailability(route)).toBe("permanent");
            expect(route.costs[0]?.amount).toBe(20000);
            expect(route.prerequisites[0]?.id).toMatch(/rank2$/);
        }
        expect(buildSyndicatePackAyaReviews(routes)).toHaveLength(6);
        expect(buildSyndicatePackPoolResearch(data)).toHaveLength(6);
        expect(buildSyndicatePackPoolResearch(data).every(r => r.status === "blocked")).toBe(true);
        expect(() => auditSyndicatePackAya(routes, data, items, "drops", "items")).not.toThrow();
        expect(() => auditSyndicatePackAya(routes, data, items, "changed", "items")).toThrow();
    });
    it("rejects missing or ambiguous pack offers", () => {
        expect(() => buildSyndicatePackAya({ syndicates: {} }, items, "drops", "items")).toThrow();
        expect(() => buildSyndicatePackAya(data, [...items, ...items], "drops", "items")).toThrow();
    });
});
