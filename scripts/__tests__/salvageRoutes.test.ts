import { describe, expect, it } from "vitest";
import { buildSalvageRegionalRoutes, SALVAGE_ID } from "../lib/salvageRoutes";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

describe("regional Salvage", () => {
    it("keeps regional pickup rolls conditional and distinguishes Sedna's table", () => {
        const sources = { "data:node/mars/olympus": {}, "data:node/jupiter/io": {},
            "data:node/sedna/hydron": {}, "data:node/kuva-fortress/garus": {} };
        const routes = buildSalvageRegionalRoutes({ [SALVAGE_ID]: {} }, sources);
        expect(routes).toHaveLength(4);
        for (const route of routes) {
            expect(route.rewardItemId).toBe(SALVAGE_ID);
            expect([route.quantityMin, route.quantityMax]).toEqual([75, 150]);
            expect(route.chance.kind).toBe("conditional");
            expect(classifyRouteAvailability(route)).toBe("permanent");
            if (route.chance.kind === "conditional") {
                expect(route.chance.value).toBeCloseTo(route.sourceId.includes("sedna") ? 0.3872 : 0.7588);
                expect(route.chance.trigger.kind).toBe("unknown");
            }
        }
    });
});
