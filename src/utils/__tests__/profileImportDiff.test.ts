import { describe, expect, it } from "vitest";
import { computeProfileImportDiff, createImportReceipt, formatSyncAge } from "../profileImportDiff";
import { makeDefaultState } from "../../store/progressPack";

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

    it("counts ownership only once for arcanes stored as both flat counts and ranked copies", () => {
        const before = state({ inventory: { credits: 100, platinum: 20, counts: { "items:a": 1, "mods:m": 1, "mods:/OldArcane": 1 } } });
        const after = state({ inventory: {
            credits: 100, platinum: 20,
            counts: { "items:a": 2, "mods:m": 3, "mods:/OldArcane": 1, "mods:/NewArcane": 4 },
            arcaneRankCounts: { "/NewArcane": { "0": 3, "5": 1 }, "/OldArcane": { "5": 1 } },
            arcaneRanks: { "/NewArcane": { "5": 1 } },
        } });
        expect(computeProfileImportDiff(before, after)).toMatchObject({ newOwnedItemsCount: 0, newModsCount: 0, newArcanesCount: 1 });
    });

    it("reports removals and other progress instead of false new ownership or timestamps", () => {
        const before = makeDefaultState();
        const after = {
            ...before,
            player: { ...before.player, masteryRank: 11 },
            inventory: { ...before.inventory, counts: { "items:a": 3 } },
            missions: { ...before.missions, nodeCompleted: { "node:fixture": true } },
        };
        expect(createImportReceipt("Progress Pack (replace)", after, before)).toEqual({
            source: "Progress Pack (replace)",
            changes: ["Mastery Rank 11 → —", "Inventory", "Missions & Star Chart"],
        });
        const existing = { ...after, accountObservations: { source: "warframe-profile" as const, importedAt: "2026-01-01T00:00:00.000Z", dailyAllowances: { DailyFocus: 100 } } };
        const replay = structuredClone(existing);
        replay.meta.updatedAtIso = "2026-01-02T00:00:00.000Z";
        replay.accountObservations.importedAt = replay.meta.updatedAtIso;
        replay.inventory.customRivens = [];
        replay.inventory.alecaFrameUnresolvedRecords = [];
        replay.inventory.quantitySources = {};
        expect(createImportReceipt("Profile Viewing Data JSON", existing, replay).changes).toEqual([]);
    });

    it("reports In Foundry copies added and removed even when the total is unchanged", () => {
        const cipher = "items:/Lotus/Types/Restoratives/Cipher";
        const forma = "items:/Lotus/Types/Items/MiscItems/Forma";
        const base = makeDefaultState();
        const before = { ...base, inventory: { ...base.inventory, foundryCounts: { [cipher]: 12, [forma]: 2 } } };
        const after = { ...base, inventory: { ...base.inventory, foundryCounts: { [cipher]: 10, [forma]: 4 } } };
        expect(createImportReceipt("AlecaFrame lastData.dat", before, after).changes)
            .toEqual(["In Foundry: +2 copies", "In Foundry: −2 copies"]);
        expect(computeProfileImportDiff(before, after).newOwnedItemsCount).toBe(0);
        const clearedBefore = makeDefaultState();
        const clearedAfter = { ...clearedBefore, inventory: { ...clearedBefore.inventory, foundryCounts: {} } };
        expect(createImportReceipt("AlecaFrame lastData.dat", clearedBefore, clearedAfter).changes).toEqual([]);
    });

    it("formats calm freshness labels", () => {
        const now = Date.parse("2026-01-10T12:00:00.000Z");
        expect(formatSyncAge("2026-01-10T10:00:00.000Z", now)).toBe("Synced 2h ago");
        expect(formatSyncAge("2026-01-01T12:00:00.000Z", now)).toBe("Synced 9d ago · refresh recommended");
    });
});
