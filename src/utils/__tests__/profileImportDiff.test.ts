import { describe, expect, it } from "vitest";
import { computeProfileImportDiff, formatSyncAge } from "../profileImportDiff";

type DiffState = Parameters<typeof computeProfileImportDiff>[0];
const state = (overrides: Record<string, unknown> = {}): DiffState => ({
    player: { platform: "PC", accountId: "", displayName: "", masteryRank: 10 },
    inventory: { credits: 100, platinum: 20, counts: {} },
    mastery: { mastered: {}, xpByItem: {}, overLevelMastered: {} },
    meta: { schemaVersion: 2, createdAtIso: "2026-01-01T00:00:00.000Z", updatedAtIso: "2026-01-01T00:00:00.000Z" },
    ...overrides,
} as unknown as DiffState);

describe("computeProfileImportDiff", () => {
    it("counts newly mastered records, ownership, mods, arcanes, and currency deltas", () => {
        const before = state({ inventory: { credits: 100, platinum: 20, counts: { "items:a": 1, "mods:m": 1 }, arcaneRankCounts: {} }, mastery: { mastered: { "items:a": true }, xpByItem: {}, overLevelMastered: {} } });
        const after = state({ player: { masteryRank: 11 }, inventory: { credits: 250, platinum: 12, counts: { "items:a": 1, "items:b": 1, "mods:m": 1, "mods:n": 1 }, arcaneRankCounts: { "/Arcane": { "5": 1 } } }, mastery: { mastered: { "items:a": true, "items:b": true }, xpByItem: {}, overLevelMastered: {} } });
        expect(computeProfileImportDiff(before, after)).toMatchObject({ masteryRankBefore: 10, masteryRankAfter: 11, newlyMasteredCount: 1, newOwnedItemsCount: 1, newModsCount: 1, newArcanesCount: 1, creditsDelta: 150, platinumDelta: -8 });
    });

    it("formats calm freshness labels", () => {
        const now = Date.parse("2026-01-10T12:00:00.000Z");
        expect(formatSyncAge("2026-01-10T10:00:00.000Z", now)).toBe("Synced 2h ago");
        expect(formatSyncAge("2026-01-01T12:00:00.000Z", now)).toBe("Synced 9d ago · refresh recommended");
    });
});
