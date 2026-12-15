import { describe, expect, it } from "vitest";
import { isInternalFarmingRecord } from "../../src/domain/items/internalFarmingRecord";
import { buildFarmingCoverageReport } from "../lib/farmingCoverageReport";

describe("farming coverage classification", () => {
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
