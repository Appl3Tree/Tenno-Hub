import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildExpandedSyandanaRoutes, type ExpandedSyandanaResearch } from "./expandedSyandanaMarket";
import { routeSemanticMatchKey } from "./normalizedAcquisitionRoutes";

const research = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/day-of-dead-market-research.v1.json", "utf8")) as ExpandedSyandanaResearch;
const exports = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportCustoms.json", "utf8"));
const catalog = Object.fromEntries(research.entries.map(e => [e.itemId, { displayName: e.name }]));
const batch = { count: 4, prefix: "route:day-of-dead-market/", allowExcluded: true };

describe("Day of the Dead Market", () => {
    it("keeps seasonal individual and bundle offers out of permanent recommendations", () => {
        const routes = buildExpandedSyandanaRoutes([], catalog, exports, research, batch);
        expect(routes).toHaveLength(7);
        expect(new Set(routes.map(routeSemanticMatchKey)).size).toBe(7);
        expect(routes.every(r => classifyRouteAvailability(r) === "event-limited")).toBe(true);
        expect(routes.filter(r => r.context.variant)).toHaveLength(3);
    });
    it("requires explicit seasonal evidence for excluded Market entries", () => {
        expect(() => buildExpandedSyandanaRoutes([], catalog, exports, research)).toThrow();
        expect(() => buildExpandedSyandanaRoutes([], catalog, exports, { ...research, seasonalWindow: undefined }, batch)).toThrow();
    });
});
