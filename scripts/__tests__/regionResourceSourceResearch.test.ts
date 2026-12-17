import { describe, expect, it } from "vitest";
import { buildRegionResourceSourceResearch } from "../lib/regionResourceSourceResearch";
import type { OfficialRow } from "../lib/officialDropTables";

const row: OfficialRow = { section: "Resource Drops by Source", sourceId: "data:resourcebyavatar/the-sergeant",
    label: "Region Resource", chance: 0.9742, trigger: 1 };
const raw = [
    { category: "Node", systemName: "Phobos", systemIndex: 15 },
    { category: "Enemy", name: "The Sergeant", uniqueName: "/enemy/sergeant", regionBits: 32768 },
];

describe("regional source research", () => {
    it("retains candidate regions and distinct official rolls without creating acquisition routes", () => {
        const result = buildRegionResourceSourceResearch([row, { ...row, trigger: 0.07 }], raw);
        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({ status: "in progress", officialRowCount: 2,
            candidates: [{ path: "/enemy/sergeant", regionBits: 32768, possiblePools: ["planet:phobos"] }] });
        expect(result[0]!.rolls).toHaveLength(2);
        expect(result[0]).not.toHaveProperty("routes");
    });
    it("leaves unmatched identities and unrelated rows unresolved", () => {
        const result = buildRegionResourceSourceResearch([{ ...row, sourceId: "data:resourcebyavatar/unknown" },
            { ...row, label: "Orokin Cell" }], raw);
        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({ status: "pending", candidates: [] });
    });
});
