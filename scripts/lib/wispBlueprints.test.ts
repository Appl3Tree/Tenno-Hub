import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditWispBlueprints, wispBlueprints } from "./wispBlueprints";
const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
describe("Wisp acquisitions", () => {
    it("retains one Ropalolyst reward per blueprint with the published chance and access gates", () => {
        auditWispBlueprints(routes, readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"),
            readFileSync("external/warframe-drop-data/raw/missionRewards.json"));
        for (const entry of wispBlueprints) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/Wisp" + entry.stem + "Blueprint");
            expect(current).toHaveLength(1);
            expect(classifyRouteAvailability(current[0]!)).toBe("permanent");
            expect(current[0]?.chance).toEqual({kind: "known", value: entry.chance, semantics: "table-slot"});
            expect(current[0]?.prerequisites.map(p => p.id)).toEqual(["quest_chimera_prologue", "data:node/jupiter/ganymede"]);
        }
    });
});
