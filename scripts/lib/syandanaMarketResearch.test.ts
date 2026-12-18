import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { routeSemanticMatchKey } from "./normalizedAcquisitionRoutes";
import { buildSyandanaMarketRoutes, buildSyandanaMarketReviews, type SyandanaMarketResearch } from "./syandanaMarketResearch";

const research = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/syandana-market-wiki-research.v1.json", "utf8")) as SyandanaMarketResearch;
const exports = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportCustoms.json", "utf8"));
const catalog = Object.fromEntries(research.entries.map(f => [f.itemId, { displayName: f.name }]));

describe("Syandana Market research", () => {
    it("preserves individual and bundle purchases as distinct offers", () => {
        const routes = buildSyandanaMarketRoutes([], catalog, exports, research);
        expect(routes.filter(r => !r.context.variant)).toHaveLength(25);
        expect(routes.filter(r => !!r.context.variant)).toHaveLength(19);
        expect(new Set(routes.map(routeSemanticMatchKey)).size).toBe(routes.length);
        expect(routes.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(buildSyandanaMarketReviews(routes).filter(r => r.status === "verified")).toHaveLength(3);
        expect(routes.filter(r => r.context.variant).every(r => r.costsDisposition === "partially-known")).toBe(true);
    });
    it("fails closed when prices or existing routes change", () => {
        const routes = buildSyandanaMarketRoutes([], catalog, exports, research);
        expect(() => buildSyandanaMarketRoutes(routes, catalog, exports, research)).toThrow();
        const id = research.entries[0]!.itemId.slice(6);
        expect(() => buildSyandanaMarketRoutes([], catalog, { ...exports, [id]: { platinumCost: -1 } }, research)).toThrow();
    });
});
