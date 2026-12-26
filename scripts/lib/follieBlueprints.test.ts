import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { describeAcquisitionRouteTitle } from "../../src/components/acquisition/acquisitionPresentation";
import { reconcileFollieBlueprints } from "./follieBlueprints";
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
    rows: Array<{sourceId: string; label: string; chance: number; rotation?: string}>; sha256: string};
describe("Follie acquisitions", () => {
    it("preserves both difficulty tables and the Zorba exchange", () => {
        const routes = reconcileFollieBlueprints([], readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"),
            readFileSync("external/warframe-drop-data/raw/missionRewards.json"), official.rows, official.sha256);
        for (const [stem, label, row, amount] of [["", "Follie", 2, 1200], ["Chassis", "Follie Chassis", 5, 400],
            ["Helmet", "Follie Neuroptics", 3, 400], ["Systems", "Follie Systems", 4, 400]] as const) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/Follie" + stem + "Blueprint");
            expect(current).toHaveLength(3);
            expect(current.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
            expect(current.find(r => r.context.difficulty === "Normal")?.chance).toEqual({kind: "known", value: .05, semantics: "table-slot"});
            const steel = current.find(r => r.context.difficulty === "Steel Path")!;
            expect(steel.chance).toEqual({kind: "known", value: .06, semantics: "table-slot"});
            expect(describeAcquisitionRouteTitle(steel)).toBe("Vesper Relay, Venus (Follie's Hunt)");
            expect(steel.sourceId).toBe("data:node/venus/vesper-relay-extra");
            const locator = `Missions :: Venus/Vesper Relay (Follie's Hunt) Extra :: Rotation A :: row[${row}]`;
            expect(steel.context.tableId).toBe(locator);
            expect(steel.prerequisites).toContainEqual({kind: "steel-path", id: "activity_steel_path"});
            expect(steel.evidence).toEqual(expect.arrayContaining([
                expect.objectContaining({source: "official", locator, field: `Venus/Vesper Relay (Follie's Hunt) Extra | Rotation A | ${label} Blueprint — Rare (6.00%)`}),
                expect.objectContaining({locator: "Follie's Hunt#Rewards", sourceRevision: "revid:2827839", field: "|-|Steel Path={{Rewards|Follie's Hunt Extra}}"}),
            ]));
            const vendor = current.find(r => r.sourceKind === "vendor")!;
            expect(vendor.context.locationLabel).toBe("Relay");
            expect(vendor.costs).toEqual([{currencyId: "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource", amount}]);
            expect(vendor.prerequisites).toEqual([{kind: "other", id: "hub_relay"}, {kind: "quest", id: "quest_chains_of_harrow"}]);
            expect(vendor.evidence).toEqual(expect.arrayContaining([
                expect.objectContaining({locator: "Aspirant Zorba#Wares", sourceRevision: "revid:2825811",
                    field: expect.stringContaining(`|${label} Blueprint|Atramentum|${amount}|`)}),
                expect.objectContaining({locator: "Follie's Hunt#Lead", field: expect.stringContaining("[[Chains of Harrow]]")}),
            ]));
        }
    });
});
