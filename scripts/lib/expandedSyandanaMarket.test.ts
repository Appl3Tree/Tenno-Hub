import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { routeSemanticMatchKey } from "./normalizedAcquisitionRoutes";
import { buildExpandedSyandanaRoutes, buildExpandedSyandanaReviews, type ExpandedSyandanaResearch } from "./expandedSyandanaMarket";

const research = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/syandana-market-expanded-research.v1.json", "utf8")) as ExpandedSyandanaResearch;
const exports = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportCustoms.json", "utf8"));
const catalog = Object.fromEntries(research.entries.map(e => [e.itemId, { displayName: e.name }]));

describe("Expanded Syandana Market research", () => {
    it("publishes corroborated individual and bundle offers without duplicate routes", () => {
        const routes = buildExpandedSyandanaRoutes([], catalog, exports, research);
        expect(routes.filter(r => !r.context.variant)).toHaveLength(37);
        expect(routes.filter(r => !!r.context.variant)).toHaveLength(30);
        expect(new Set(routes.map(routeSemanticMatchKey)).size).toBe(67);
        expect(routes.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(buildExpandedSyandanaReviews(routes)).toHaveLength(37);
    });
    it("rejects changed prices and preexisting offers", () => {
        const routes = buildExpandedSyandanaRoutes([], catalog, exports, research);
        expect(() => buildExpandedSyandanaRoutes(routes, catalog, exports, research)).toThrow();
        const key = research.entries[0]!.itemId.slice(6);
        expect(() => buildExpandedSyandanaRoutes([], catalog, { ...exports, [key]: { platinumCost: 0 } }, research)).toThrow();
    });
});
