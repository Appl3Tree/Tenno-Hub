import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildSolsticeRewards, buildSolsticeRewardReviews, type SolsticeRewards } from "./solsticeRewards";
import { buildExpandedSyandanaRoutes, type ExpandedSyandanaResearch } from "./expandedSyandanaMarket";

const read = (file: string) => JSON.parse(readFileSync("scripts/data/acquisition-overhaul/" + file, "utf8"));
const rewards = read("solstice-reward-research.v1.json") as SolsticeRewards;
const market = read("solstice-market-research.v1.json") as ExpandedSyandanaResearch;
const exports = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportCustoms.json", "utf8"));
const catalog = Object.fromEntries([...rewards.entries, ...market.entries].map(e => [e.itemId, { displayName: e.name }]));

describe("Solstice cosmetics", () => {
    it("retains expired grants and the current Star Days table price", () => {
        const routes = buildSolsticeRewards([], catalog, rewards);
        expect(routes).toHaveLength(6);
        expect(routes.filter(r => classifyRouteAvailability(r) === "retired")).toHaveLength(5);
        const ticker = routes.find(r => r.sourceId === "data:vendor/fortuna/ticker");
        expect(ticker && classifyRouteAvailability(ticker)).toBe("event-limited");
        expect(ticker?.costs[0]?.amount).toBe(4);
        expect(ticker?.evidence.some(e => e.field?.includes("earlier dates list 5"))).toBe(true);
        expect(buildSolsticeRewardReviews(routes)).toHaveLength(6);
    });
    it("keeps Tennobaum purchases and bundles conditional", () => {
        const routes = buildExpandedSyandanaRoutes([], catalog, exports, market, { count: 2, prefix: "route:solstice-market/", allowExcluded: true });
        expect(routes).toHaveLength(4);
        expect(routes.every(r => classifyRouteAvailability(r) === "event-limited")).toBe(true);
    });
});
