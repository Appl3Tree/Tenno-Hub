import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { reconcileWispBlueprints } from "./wispBlueprints";
describe("Wisp acquisitions", () => {
    it("retains one Ropalolyst reward per blueprint with the published chance and access gates", () => {
        const routes = reconcileWispBlueprints([], readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"),
            readFileSync("external/warframe-drop-data/raw/missionRewards.json"));
        for (const [row, stem] of ["", "Chassis", "Helmet", "Systems"].entries()) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/Wisp" + stem + "Blueprint");
            expect(current).toHaveLength(1);
            const route = current[0]!;
            expect(classifyRouteAvailability(route)).toBe("permanent");
            expect(route.chance).toEqual({kind: "known", value: row === 0 ? .2256 : .2581, semantics: "table-slot"});
            expect(route.prerequisites).toEqual([{kind: "quest", id: "quest_chimera_prologue"}, {kind: "node", id: "data:node/jupiter/ganymede"}]);
            const locator = `Missions :: Jupiter/The Ropalolyst (Assassination) Extra :: row[${row}]`;
            expect(route.context).toMatchObject({tableId: locator, nodeId: "data:node/jupiter/the-ropalolyst", gameMode: "Assassination"});
            expect(route.evidence).toEqual(expect.arrayContaining([
                expect.objectContaining({source: "official", locator, field: expect.stringContaining(`— Uncommon (${row === 0 ? "22.56" : "25.81"}%)`)}),
                expect.objectContaining({locator: "Module:Missions/data#MissionDetails[SolNode740].ExtraDropTableAlias",
                    sourceRevision: "revid:2834962", field: expect.stringContaining('ExtraDropTableAlias = "RopalolystExtra"')}),
            ]));
        }
    });
});
