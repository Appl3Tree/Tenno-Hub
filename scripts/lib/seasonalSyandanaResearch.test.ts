import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildSeasonalSyandanaRoutes, buildSeasonalSyandanaReviews, type SeasonalSyandanaResearch } from "./seasonalSyandanaResearch";

const research = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/seasonal-syandana-wiki-research.v1.json", "utf8")) as SeasonalSyandanaResearch;
const exports = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportCustoms.json", "utf8"));
const catalog = Object.fromEntries(research.entries.map(e => [e.itemId, { displayName: e.name }]));

describe("Seasonal Syandana offers", () => {
    it("separates permanent, seasonal and retired methods", () => {
        const routes = buildSeasonalSyandanaRoutes([], catalog, exports, research);
        expect(routes).toHaveLength(5);
        expect(routes.map(classifyRouteAvailability).sort()).toEqual(["event-limited", "event-limited", "permanent", "permanent", "retired"]);
        expect(buildSeasonalSyandanaReviews(routes)).toHaveLength(3);
        expect(routes.find(r => r.availability === "retired")?.costsDisposition).toBe("unknown");
    });
    it("rejects conflicting identities", () => {
        const routes = buildSeasonalSyandanaRoutes([], catalog, exports, research);
        expect(() => buildSeasonalSyandanaRoutes(routes, catalog, exports, research)).toThrow();
    });
});
