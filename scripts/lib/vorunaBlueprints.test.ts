import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditVorunaBlueprints, vorunaBlueprints } from "./vorunaBlueprints";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
    rows: Array<{sourceId: string; label: string; chance: number; rotation?: string}>; sha256: string };
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
describe("Voruna acquisitions", () => {
    it("keeps both Rotation C opportunities and the Yonta exchange", () => {
        auditVorunaBlueprints(routes, recipes, official.rows, official.sha256);
        for (const entry of vorunaBlueprints) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Blueprint");
            expect(current).toHaveLength(3);
            expect(current.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
            expect(current.find(r => r.sourceKind === "vendor")?.costs[0]?.amount).toBe(entry.cost);
        }
    });
    it("rejects a shipped Yuvarium blueprint moved out of Rotation C", () => {
        const changed = routes.map(route => route.rewardAlias.value === "Voruna Blueprint" && route.sourceId === "data:node/lua/yuvarium"
            ? { ...route, context: { ...route.context, rotation: "B" } } : route);
        expect(() => auditVorunaBlueprints(changed, recipes, official.rows, official.sha256)).toThrow(/Review Voruna rotation: .*WolfFrameBlueprint/);
    });
    it("rejects labelling the Yuvarium Rotation C drop as one-time", () => {
        const changed = routes.map(route => route.rewardAlias.value === "Voruna Blueprint" && route.sourceId === "data:node/lua/yuvarium"
            ? { ...route, repeatability: "one-time" as const } : route);
        expect(() => auditVorunaBlueprints(changed, recipes, official.rows, official.sha256))
            .toThrow(/Voruna acquisition changed: .*WolfFrameBlueprint.*repeatability/);
    });
});
