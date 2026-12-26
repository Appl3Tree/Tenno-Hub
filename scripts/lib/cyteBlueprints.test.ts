import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { reconcileCyteBlueprints } from "./cyteBlueprints";
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
    rows: Array<{sourceId: string; label: string; chance: number; stage?: string}>; sha256: string};
describe("Cyte-09 acquisitions", () => {
    it("keeps one quest or bounty reward and the correct Amir offer for each blueprint", () => {
        const routes = reconcileCyteBlueprints([], readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
        for (const [stem, listing, chance] of [["", 12, null], ["Chassis", 9, .122], ["Helmet", 10, .1163], ["Systems", 11, .1333]] as const) {
            const path = `/Lotus/Types/Recipes/WarframeRecipes/Cyte09${stem}Blueprint`;
            const current = routes.filter(r => r.rewardItemId === `items:${path}`);
            expect(current).toHaveLength(2);
            expect(current.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
            const vendor = current.find(r => r.sourceKind === "vendor")!;
            expect(vendor.sourceId).toBe("data:vendor/syndicate/the-hex");
            expect(vendor.context.tableId).toBe(`wiki-vendors/Amir/${listing}`);
            expect(vendor.costs).toEqual([{currencyId: "currency:standing/the-hex", amount: stem ? 20000 : 50000}]);
            expect(vendor.prerequisites).toEqual([{kind: "syndicate-rank", id: "syndicate_hex_1999", minimum: stem ? 2 : 4}]);
            expect(vendor.evidence).toContainEqual(expect.objectContaining({sourceRevision: "revid:2834596",
                locator: `Module:Vendors/data#Vendors[Amir].Offerings[${listing}]`}));
            if (chance !== null) {
                expect(current.find(r => r.sourceKind === "mission")?.chance).toEqual({kind: "known", value: chance, semantics: "table-slot"});
            } else {
                const quest = current.find(r => r.sourceKind === "quest")!;
                expect(quest.repeatability).toBe("one-time");
                expect(quest.context.availabilityWindow).toBe("First quest completion");
                expect(quest.evidence).toEqual(expect.arrayContaining([
                    expect.objectContaining({source: "warframe-wiki", locator: "The Hex (Quest)#Lead", sourceRevision: "revid:2830068",
                        field: expect.stringContaining("*{{WF|Cyte-09}} blueprint")}),
                    expect.objectContaining({source: "public-export", locator: `ExportRecipes.json#${path}.resultType`}),
                ]));
            }
        }
    });
});
