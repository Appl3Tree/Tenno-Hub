import type { UserStateV2 } from "../domain/models/userState";

type StateLike = Pick<UserStateV2, "player" | "inventory" | "mastery"> & Partial<Pick<UserStateV2, "meta">>;

export interface ProfileImportDiff {
    masteryRankBefore: number | null;
    masteryRankAfter: number | null;
    newlyMasteredCount: number;
    newOwnedItemsCount: number;
    newModsCount: number;
    newArcanesCount: number;
    creditsDelta: number;
    platinumDelta: number;
}

function count(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function positiveNewKeys(before: Record<string, number> | undefined, after: Record<string, number> | undefined, kind: "item" | "mod" | "arcane", arcaneKeys?: Set<string>): number {
    const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
    let total = 0;
    for (const key of keys) {
        const previous = count(before?.[key]);
        const current = count(after?.[key]);
        if (current <= previous) continue;
        const isMod = key.startsWith("mods:");
        const isArcane = arcaneKeys?.has(key) === true || arcaneKeys?.has(key.replace(/^mods:/, "")) === true;
        if (kind === "item" && !isMod) total += 1;
        if (kind === "mod" && isMod && !isArcane) total += 1;
        if (kind === "arcane" && isMod && isArcane) total += 1;
    }
    return total;
}

/** Computes player-visible changes between two immutable profile snapshots. */
export function computeProfileImportDiff(beforeState: StateLike, afterState: StateLike): ProfileImportDiff {
    const beforeInventory = beforeState.inventory ?? ({} as UserStateV2["inventory"]);
    const afterInventory = afterState.inventory ?? ({} as UserStateV2["inventory"]);
    const beforeMastery = beforeState.mastery?.mastered ?? {};
    const afterMastery = afterState.mastery?.mastered ?? {};
    const newlyMasteredCount = Object.entries(afterMastery).filter(([key, mastered]) => mastered === true && beforeMastery[key] !== true).length;

    // A key is counted once when its quantity rises from zero, rather than once
    // per copy; this keeps the summary compact and useful for large imports.
    const newOwnedItemsCount = positiveNewKeys(beforeInventory.counts, afterInventory.counts, "item");
    const arcaneKeys = new Set([
        ...Object.keys(beforeInventory.arcaneRankCounts ?? {}),
        ...Object.keys(afterInventory.arcaneRankCounts ?? {}),
        ...Object.keys(beforeInventory.arcaneRanks ?? {}),
        ...Object.keys(afterInventory.arcaneRanks ?? {}),
    ]);
    const modCount = positiveNewKeys(beforeInventory.counts, afterInventory.counts, "mod", arcaneKeys);
    const rankArcaneKeys = new Set([
        ...Object.keys(beforeInventory.arcaneRankCounts ?? {}),
        ...Object.keys(afterInventory.arcaneRankCounts ?? {}),
    ]);
    const rankedArcaneCount = [...rankArcaneKeys].filter((key) => {
        const beforeTotal = Object.values(beforeInventory.arcaneRankCounts?.[key] ?? {}).reduce((sum, value) => sum + count(value), 0);
        const afterTotal = Object.values(afterInventory.arcaneRankCounts?.[key] ?? {}).reduce((sum, value) => sum + count(value), 0);
        return afterTotal > beforeTotal;
    }).length;
    const flatArcaneCount = positiveNewKeys(beforeInventory.counts, afterInventory.counts, "arcane", arcaneKeys);
    const arcaneCount = rankedArcaneCount + flatArcaneCount;

    return {
        masteryRankBefore: beforeState.player?.masteryRank ?? null,
        masteryRankAfter: afterState.player?.masteryRank ?? null,
        newlyMasteredCount,
        newOwnedItemsCount,
        newModsCount: modCount,
        newArcanesCount: arcaneCount,
        creditsDelta: count(afterInventory.credits) - count(beforeInventory.credits),
        platinumDelta: count(afterInventory.platinum) - count(beforeInventory.platinum),
    };
}

/** Formats an ISO sync timestamp for a compact freshness pill. */
export function formatSyncAge(isoTimestamp: string, now = Date.now()): string {
    const timestamp = Date.parse(isoTimestamp);
    if (!Number.isFinite(timestamp)) return "Sync time unavailable";
    const elapsed = Math.max(0, now - timestamp);
    const minutes = Math.floor(elapsed / 60_000);
    if (minutes < 1) return "Synced just now";
    if (minutes < 60) return `Synced ${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `Synced ${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `Synced ${days}d ago${days >= 7 ? " · refresh recommended" : ""}`;
}
