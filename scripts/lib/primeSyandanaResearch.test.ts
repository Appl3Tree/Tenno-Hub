import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { describeAcquisitionCurrency } from "../../src/components/acquisition/acquisitionPresentation";
import { routeSemanticMatchKey } from "./normalizedAcquisitionRoutes";
import { buildPrimeSyandanaRoutes, buildPrimeSyandanaReviews, type PrimeSyandanaResearch } from "./primeSyandanaResearch";

const research = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/prime-syandana-wiki-research.v1.json", "utf8")) as PrimeSyandanaResearch;
const catalog = Object.fromEntries(research.entries.map(e => [e.itemId, { displayName: e.name }]));

describe("Prime Syandana offers", () => {
    it("keeps expired Prime Access offers separate from rotating Resurgence offers", () => {
        const routes = buildPrimeSyandanaRoutes([], catalog, research);
        expect(routes).toHaveLength(80);
        expect(new Set(routes.map(routeSemanticMatchKey)).size).toBe(80);
        expect(routes.filter(r => classifyRouteAvailability(r) === "permanent")).toHaveLength(7);
        expect(routes.filter(r => classifyRouteAvailability(r) === "rotational")).toHaveLength(34);
        expect(routes.filter(r => r.sourceId === "data:market/prime-access" && classifyRouteAvailability(r) === "currently-inaccessible")).toHaveLength(38);
        expect(routes.some(r => classifyRouteAvailability(r) === "retired")).toBe(false);
        expect(routes.filter(r => classifyRouteAvailability(r) === "event-limited")).toHaveLength(1);
        expect(routes.filter(r => r.sourceId === "data:vendor/relay/varzia")
            .every(r => r.costs[0]?.currencyId === "currency:regal-aya" && r.costs[0]?.amount === 2)).toBe(true);
        expect(describeAcquisitionCurrency("currency:regal-aya")).toBe("Regal Aya");
        expect(buildPrimeSyandanaReviews(routes)).toHaveLength(80);
    });
    it("rejects changed identities and existing routes", () => {
        const routes = buildPrimeSyandanaRoutes([], catalog, research);
        expect(() => buildPrimeSyandanaRoutes(routes, catalog, research)).toThrow();
        expect(() => buildPrimeSyandanaRoutes([], {}, research)).toThrow();
    });
});
