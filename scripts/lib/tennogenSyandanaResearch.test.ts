import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { acquisitionRouteGroup, describeAcquisitionPrerequisite } from "../../src/components/acquisition/acquisitionPresentation";
import { buildTennoGenSyandanaRoutes, buildTennoGenSyandanaReviews, type TennoGenSyandanaResearch } from "./tennogenSyandanaResearch";

const research = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/tennogen-syandana-wiki-research.v1.json", "utf8")) as TennoGenSyandanaResearch;
const exports = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportCustoms.json", "utf8"));
const catalog = Object.fromEntries(research.entries.map(e => [e.itemId, { displayName: e.name }]));

describe("TennoGen Syandana platform purchases", () => {
    it("keeps PC, non-PC and bundle opportunities separate and out of farming recommendations", () => {
        const routes = buildTennoGenSyandanaRoutes([], catalog, exports, research);
        expect(routes).toHaveLength(85);
        expect(routes.filter(r => r.sourceId.endsWith("steam"))).toHaveLength(29);
        expect(routes.filter(r => r.sourceId.endsWith("steam")).every(r => r.costsDisposition === "unknown" && !r.costs.length)).toBe(true);
        expect(routes.every(r => classifyRouteAvailability(r) === "unknown" && acquisitionRouteGroup(r) === "platform")).toBe(true);
        expect(buildTennoGenSyandanaReviews(routes)).toHaveLength(58);
        expect(describeAcquisitionPrerequisite("platform/licensed-non-pc")).toBe("A licensed non-PC platform");
    });
    it("rejects changed prices and existing methods", () => {
        const routes = buildTennoGenSyandanaRoutes([], catalog, exports, research);
        expect(() => buildTennoGenSyandanaRoutes(routes, catalog, exports, research)).toThrow();
        const key = research.entries[0]!.itemId.slice(6);
        expect(() => buildTennoGenSyandanaRoutes([], catalog, { ...exports, [key]: { platinumCost: 0 } }, research)).toThrow();
    });
});
