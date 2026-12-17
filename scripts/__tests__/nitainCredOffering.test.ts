import { describe, expect, it } from "vitest";
import { buildNitainCredOffering, NITAIN_ID } from "../lib/nitainCredOffering";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

describe("Nitain Cred offering", () => {
    it("records the evergreen bundle, cost and access", () => {
        const route = buildNitainCredOffering({ [NITAIN_ID]: {} });
        expect(route).toMatchObject({ rewardItemId: NITAIN_ID, quantityMin: 5, quantityMax: 5,
            costs: [{ currencyId: "currency:nightwave-cred", amount: 15 }],
            prerequisites: [{ kind: "other", id: "activity_nightwave" }] });
        expect(classifyRouteAvailability(route)).toBe("permanent");
    });
    it("rejects a missing catalog identity", () => {
        expect(() => buildNitainCredOffering({})).toThrow();
    });
});
