import { describe, expect, it } from "vitest";
import { buildNitainHistoricalSources } from "../lib/nitainHistoricalSources";
import { NITAIN_ID } from "../lib/nitainCredOffering";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

describe("historical Nitain sources", () => {
    it("preserves the one-time alert and unknown Twitch odds as unavailable", () => {
        const routes = buildNitainHistoricalSources([], { [NITAIN_ID]: {} });
        expect(routes).toHaveLength(2);
        expect(routes[0]?.quantityMin).toBe(10);
        expect(routes[0]?.chance).toEqual({ kind: "known", value: 1, semantics: "guaranteed" });
        expect(routes[1]?.chance.kind).toBe("unknown");
        expect(routes[1]?.quantityMin).toBeNull();
        expect(routes.map(classifyRouteAvailability)).toEqual(["currently-inaccessible", "currently-inaccessible"]);
    });
    it("rejects duplicate historical entries", () => {
        const routes = buildNitainHistoricalSources([], { [NITAIN_ID]: {} });
        expect(() => buildNitainHistoricalSources(routes, { [NITAIN_ID]: {} })).toThrow();
    });
});
