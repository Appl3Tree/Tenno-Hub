import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditQuestWarframeBlueprints, reconcileQuestWarframeBlueprints } from "./questWarframeBlueprints";
import snapshot from "../data/acquisition-overhaul/quest-warframe-blueprints.v1.json";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const recipes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");

describe("quest Warframe blueprints", () => {
    it("keeps first completion, unlocked replacement and weekly choices distinct", () => {
        auditQuestWarframeBlueprints(routes, recipes);
        expect(snapshot.entries).toHaveLength(14);
        for (const entry of snapshot.entries) {
            const methods = routes.filter(r => r.rewardItemId === entry.itemId);
            expect(methods).toHaveLength(entry.circuitWeek === null ? 2 : 3);
            const quest = methods.find(r => r.sourceKind === "quest")!;
            const replacement = methods.find(r => r.sourceKind === "vendor")!;
            expect(quest.costs).toEqual([]);
            expect(replacement.costs).toEqual([{ currencyId: "currency:standing/cephalon-simaris", amount: 50000 }]);
            expect(replacement.prerequisites).toEqual(quest.prerequisites);
            expect(classifyRouteAvailability(quest)).toBe("permanent");
            expect(classifyRouteAvailability(replacement)).toBe("permanent");
            if (entry.circuitWeek !== null) {
                const circuit = methods.find(r => r.sourceKind === "circuit")!;
                expect(circuit.context.rotation).toBe("Week " + entry.circuitWeek);
                expect(classifyRouteAvailability(circuit)).toBe("rotational");
            }
        }
    });
    it("requires an existing source for each researched identity", () => {
        const id = snapshot.entries[0]!.itemId;
        expect(() => reconcileQuestWarframeBlueprints(routes.filter(r => r.rewardItemId !== id), recipes)).toThrow();
    });
});
