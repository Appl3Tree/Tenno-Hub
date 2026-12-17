import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildFormaProgressionRewards, FORMA_BLUEPRINT_ID } from "../lib/formaProgressionRewards";
import { FORMA_ID } from "../lib/reconcileFormaMarket";

describe("Forma progression rewards", () => {
    it("preserves rotating offers, quest claims, and unpublished calendar weights", () => {
        const catalog = { [FORMA_ID]: {}, [FORMA_BLUEPRINT_ID]: {} };
        const routes = buildFormaProgressionRewards([], catalog);
        const find = (id: string) => routes.find(r => r.id === "route:forma-progression/" + id)!;
        expect(routes).toHaveLength(7);
        expect(find("teshin").costs[0]).toMatchObject({ amount: 75 });
        expect(find("teshin").quantityMin).toBe(3);
        expect(classifyRouteAvailability(find("teshin"))).toBe("rotational");
        expect(find("hex").prerequisites.map(p => p.id)).toContain("quest_the_duviri_paradox");
        expect(classifyRouteAvailability(find("hex"))).toBe("unknown");
        expect(find("calendar-built").chance.kind).toBe("unknown");
        expect(find("calendar-blueprint").rewardItemId).toBe(FORMA_BLUEPRINT_ID);
        expect(find("acrithis").costs[0]?.amount).toBe(10);
        expect(classifyRouteAvailability(find("tribute-blueprint"))).toBe("permanent");
        expect(classifyRouteAvailability(find("tribute-evergreen"))).toBe("rotational");
        expect(() => buildFormaProgressionRewards(routes, catalog)).toThrow();
    });
});
