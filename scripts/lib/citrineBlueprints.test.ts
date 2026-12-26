import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditCitrineBlueprints, BELRIC_CRYSTAL_ITEM_ID, citrineBlueprints, RANIA_CRYSTAL_ITEM_ID } from "./citrineBlueprints";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
    rows: Array<{sourceId: string; label: string; chance: number; rotation?: string}>; sha256: string };
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");

describe("Citrine blueprint acquisitions", () => {
    it("preserves official Rotation C odds and both Otak fragment costs", () => {
        auditCitrineBlueprints(routes, recipes, official.rows, official.sha256);
        for (const entry of citrineBlueprints) {
            const id = "items:/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Blueprint";
            const current = routes.filter(r => r.rewardItemId === id);
            expect(current).toHaveLength(2);
            expect(current.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
            expect(current.find(r => r.sourceId === "data:node/mars/tyana-pass")?.chance).toEqual({
                kind: "known", value: entry.chance, semantics: "table-slot" });
            const costs = current.find(r => r.sourceId === "data:vendor/deimos/otak")!.costs;
            expect(costs).toHaveLength(2);
            expect(costs).toEqual(expect.arrayContaining([
                { currencyId: BELRIC_CRYSTAL_ITEM_ID, amount: entry.belric },
                { currencyId: RANIA_CRYSTAL_ITEM_ID, amount: entry.rania },
            ]));
        }
    });
});
