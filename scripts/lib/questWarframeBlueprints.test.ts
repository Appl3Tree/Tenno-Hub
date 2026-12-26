import { deriveCompletedMap } from "../../src/domain/logic/syndicatePrereqs";
import { isClaimedOneTimeQuestReward } from "../../src/domain/logic/sourcePrerequisiteAccess";
import { PR } from "../../src/domain/ids/prereqIds";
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
            const completion = PR[entry.prerequisite as keyof typeof PR];
            expect(replacement.prerequisites).toContainEqual({ kind: "quest", id: completion });
            expect(quest.repeatability).toBe("one-time");
            expect(quest.prerequisites.some(p => p.id === completion)).toBe(false);
            expect(classifyRouteAvailability(quest)).toBe("permanent");
            expect(classifyRouteAvailability(replacement)).toBe("permanent");
            if (entry.circuitWeek !== null) {
                const circuit = methods.find(r => r.sourceKind === "circuit")!;
                expect(circuit.context.rotation).toBe("Week " + entry.circuitWeek);
                expect(classifyRouteAvailability(circuit)).toBe("rotational");
            }
        }
    });
    it("excludes claimed quest blueprints while retaining replacement purchases", () => {
        const atlas = snapshot.entries.find(e => e.name === "Atlas")!;
        const completed = { [PR.JORDAS_PRECEPT]: true };
        expect(isClaimedOneTimeQuestReward("data:quest/the-jordas-precept", completed, atlas.itemId)).toBe(true);
        expect(isClaimedOneTimeQuestReward("data:vendor/syndicate/cephalon-simaris", completed, atlas.itemId)).toBe(false);
        expect(isClaimedOneTimeQuestReward("data:quest/the-jordas-precept", completed, "items:other")).toBe(false);
    });
    it("derives Railjack ownership from either acquisition path", () => {
        for (const path of [PR.RAILJACK_CONSTRUCTED, PR.RAILJACK_MARKET_ACQUIRED]) {
            expect(deriveCompletedMap({ [path]: true }, [])[PR.SYSTEM_RAILJACK_OWNED]).toBe(true);
        }
        expect(deriveCompletedMap({}, [])[PR.SYSTEM_RAILJACK_OWNED]).toBeUndefined();
    });
    it("rejects a replacement without its quest completion gate", () => {
        const atlas = snapshot.entries.find(entry => entry.name === "Atlas")!;
        const changed = routes.map(route => route.rewardItemId === atlas.itemId && route.sourceKind === "vendor"
            ? { ...route, prerequisites: [] } : route);
        expect(() => auditQuestWarframeBlueprints(changed, recipes)).toThrow(/Quest blueprint acquisition changed: .*BrawlerBlueprint.*prerequisites/);
    });
    it("requires an existing source for each researched identity", () => {
        const id = snapshot.entries[0]!.itemId;
        expect(() => reconcileQuestWarframeBlueprints(routes.filter(r => r.rewardItemId !== id), recipes)).toThrow();
    });
});
