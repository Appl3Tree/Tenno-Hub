import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { describeAcquisitionRouteTitle } from "../../src/components/acquisition/acquisitionPresentation";
import { auditFollieBlueprints, follieBlueprints } from "./follieBlueprints";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
    rows: Array<{sourceId: string; label: string; chance: number; rotation?: string}>; sha256: string};
describe("Follie acquisitions", () => {
    it("preserves both difficulty tables and the Zorba exchange", () => {
        auditFollieBlueprints(routes, readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"),
            readFileSync("external/warframe-drop-data/raw/missionRewards.json"), official.rows, official.sha256);
        for (const entry of follieBlueprints) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/Follie" + entry.stem + "Blueprint");
            expect(current).toHaveLength(3);
            expect(current.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
            expect(current.find(r => r.context.difficulty === "Normal")?.chance).toEqual({kind: "known", value: .05, semantics: "table-slot"});
            const steel = current.find(r => r.context.difficulty === "Steel Path")!;
            expect(steel.chance).toEqual({kind: "known", value: .06, semantics: "table-slot"});
            expect(describeAcquisitionRouteTitle(steel)).toBe("Vesper Relay, Venus (Follie's Hunt)");
            expect(current.find(r => r.sourceKind === "vendor")?.costs[0]?.amount).toBe(entry.cost);
        }
    });
});
