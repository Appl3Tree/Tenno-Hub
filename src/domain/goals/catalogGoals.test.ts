import { describe, expect, it, vi } from "vitest";

vi.mock("../catalog/loadFullCatalog", () => ({
    FULL_CATALOG: { recordsById: {
        "mods:/Lotus/Arcane/Test": { raw: { type: "arcane" } },
        "items:sample": { raw: {} },
    } },
}));

import { getOwnedCountForCatalogId } from "./catalogGoals";

describe("goal inventory quantities", () => {
    const id = "mods:/Lotus/Arcane/Test";
    const path = "/Lotus/Arcane/Test";

    it("counts all Arcane copies without double counting rank summaries", () => {
        expect(getOwnedCountForCatalogId(id, { counts: { [id]: 5 }, arcaneRanks: { [path]: { 3: 1 } },
            arcaneRankCounts: { [path]: { 0: 2, 3: 2 } }, arcaneUnknownRankCounts: { [path]: 1 } })).toBe(5);
        expect(getOwnedCountForCatalogId(id, { arcaneRankCounts: { [path]: { 0: 2, 3: 2 } },
            arcaneUnknownRankCounts: { [path]: 1 } })).toBe(5);
    });

    it("honors explicit removal and supports legacy rank summaries", () => {
        expect(getOwnedCountForCatalogId(id, { counts: { [id]: 0 }, arcaneRanks: { [path]: { 3: 1 } } })).toBe(0);
        expect(getOwnedCountForCatalogId(id, { arcaneRanks: { [path]: { 3: 1 } } })).toBe(1);
        expect(getOwnedCountForCatalogId("items:sample", { counts: { "items:sample": 3 } })).toBe(3);
    });
});
