import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildSeasonalVendorCosmetics, buildSeasonalVendorCosmeticReviews, type SeasonalVendorCosmetics } from "./seasonalVendorCosmetics";

const research = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/seasonal-vendor-cosmetics.v1.json", "utf8")) as SeasonalVendorCosmetics;
const catalog = Object.fromEntries(research.entries.map(e => [e.itemId, { displayName: e.name }]));

describe("seasonal cosmetic vendors", () => {
    it("separates the retired rank, weekly Cred, Naberus and Baro offers", () => {
        const routes = buildSeasonalVendorCosmetics([], catalog, research);
        expect(routes.map(classifyRouteAvailability).sort()).toEqual(["event-limited", "retired", "rotational", "rotational"]);
        expect(routes.find(r => r.context.rotation === "Nightwave Cred Offerings")?.costsDisposition).toBe("unknown");
        expect(routes.find(r => r.sourceId === "data:vendor/deimos/daughter")?.costs[0]?.amount).toBe(125);
        expect(routes.find(r => r.sourceId === "data:baro/void-trader")?.costs.map(c => c.amount)).toEqual([200000, 425]);
        expect(buildSeasonalVendorCosmeticReviews(routes)).toHaveLength(4);
        expect(() => buildSeasonalVendorCosmetics(routes, catalog, research)).toThrow();
    });
});
