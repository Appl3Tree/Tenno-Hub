import { describe, expect, it } from "vitest";
import { isInternalFarmingRecord, isMissionLaunchDescriptor, isRetiredTowerKey } from "../../src/domain/items/internalFarmingRecord";
import { buildFarmingCoverageReport } from "../lib/farmingCoverageReport";

describe("farming coverage classification", () => {
    it("reports blueprint candidates without merging same name identities", () => {
        const ids = ["items:/Lotus/Test/A", "items:/Lotus/Test/B", "items:/Lotus/Test/C"];
        const report = buildFarmingCoverageReport({ ids,
            items: Object.fromEntries(ids.map((id, index) => [id, { displayName: index < 2 ? "Example Blueprint" : "Recipe token" }])),
            routes: [], recipeOutputs: new Set(), recipeInputs: new Set(),
            legacySources: new Map([[ids[0]!, ["data:blueprint/unclassified"]], [ids[2]!, ["data:blueprint/unclassified"]]]),
        });
        expect(report.totals.unresolved).toBe(3);
        expect(report.blueprintDiagnostics.byReason).toEqual({ "name-not-blueprint": 1, "same-name-unresolved": 1 });
        expect(report.blueprintDiagnostics.records[0]?.sameNameIds).toEqual([ids[1]]);
    });
    it("distinguishes mission launch descriptors and retired Tower keys from inventory keys", () => {
        expect(isInternalFarmingRecord("items:/Lotus/Types/Challenges/Seasons/Daily/SeasonDailyAimGlide", "Glider")).toBe(true);
        expect(isInternalFarmingRecord("items:/Lotus/StoreItems/Types/Items/SeasonCredits", "Nightwave Cred")).toBe(false);
        expect(isMissionLaunchDescriptor("items:/Lotus/Types/Keys/1999Quest/Stage1", ["LevelKeys"])).toBe(true);
        expect(isMissionLaunchDescriptor("items:/Lotus/Types/Keys/1999Quest/Stage1", ["Gear"])).toBe(false);
        expect(isMissionLaunchDescriptor("items:/Lotus/Types/Keys/OrokinTowerKeys/Tower", ["LevelKeys"])).toBe(false);
        expect(isRetiredTowerKey("items:/Lotus/Types/Keys/OrokinTowerKeys/Tower", ["LevelKeys"])).toBe(true);
        expect(isRetiredTowerKey("items:/Lotus/Types/Items/MiscItems/DragonKey", ["LevelKeys"])).toBe(false);
    });
    it("keeps internal keys in the denominator without treating them as unresolved", () => {
        const ids = ["items:/Lotus/Test/Key", "items:/Lotus/Types/Keys/1999Quest/1999QuestBaseKey", "items:/Lotus/Test/Real"];
        expect(isInternalFarmingRecord(ids[0]!, "[HC] Mission")).toBe(true);
        expect(isInternalFarmingRecord(ids[1]!, "[")).toBe(true);
        expect(isInternalFarmingRecord(ids[2]!, "Mission Key")).toBe(false);
        const report = buildFarmingCoverageReport({
            ids, items: Object.fromEntries(ids.map((id, index) => [id, { displayName: ["[HC] Mission", "[", "Mission Key"][index] }])),
            routes: [], recipeOutputs: new Set(), recipeInputs: new Set(), legacySources: new Map(),
        });
        expect(report.totals).toMatchObject({ displayable: 3, internal: 2, unresolved: 1 });
    });
});
