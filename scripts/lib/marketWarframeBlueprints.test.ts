import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { acquisitionRouteGroup } from "../../src/components/acquisition/acquisitionPresentation";
import { auditMarketWarframeBlueprints, reconcileMarketWarframeBlueprints } from "./marketWarframeBlueprints";
import snapshot from "../data/acquisition-overhaul/market-warframe-blueprints.v1.json";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
const frames = readFileSync("external/warframe-public-export-plus/raw/ExportWarframes.json");
describe("Market Warframe blueprints", () => {
    it("preserves Market, conditional login and selected weekly rewards", () => {
        auditMarketWarframeBlueprints(routes, recipes, frames);
        expect(snapshot.entries).toHaveLength(25);
        for (const entry of snapshot.entries) {
            const methods = routes.filter(r => r.rewardItemId === entry.itemId);
            expect(methods).toHaveLength(entry.circuit ? 3 : 2);
            const daily = methods.find(r => r.sourceId === "data:system/daily-tribute")!;
            expect(daily.chance).toMatchObject({ kind: "unknown", reasonCode: "not-published" });
            expect(acquisitionRouteGroup(daily)).toBe("limited");
            if (entry.circuit) {
                const circuit = methods.find(r => r.sourceKind === "circuit")!;
                expect(classifyRouteAvailability(circuit)).toBe("rotational");
                expect(circuit.chance).toMatchObject({ kind: "known", value: 1 });
            }
        }
    });
    it("rejects a missing Market route", () => {
        const id = snapshot.entries[0]!.itemId;
        expect(() => reconcileMarketWarframeBlueprints(routes.filter(r => !(r.rewardItemId === id && r.sourceId === "data:market/credits")), recipes, frames)).toThrow();
    });
});
