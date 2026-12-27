export type ArcaneRankMap = Record<string, number>;

function toSafeInt(value: unknown): number {
    const numeric = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numeric)) return 0;
    return Math.max(0, Math.floor(numeric));
}

export function arcaneCopiesForRank(rank: number): number {
    const r = toSafeInt(rank);
    return ((r + 1) * (r + 2)) / 2;
}

export function getHighestOwnedArcaneRank(rankMap: ArcaneRankMap | null | undefined): number | null {
    if (!rankMap || typeof rankMap !== "object") return null;

    let highestRank: number | null = null;
    for (const [rawRank, rawCount] of Object.entries(rankMap)) {
        if (toSafeInt(rawCount) <= 0) continue;
        const rank = toSafeInt(rawRank);
        if (highestRank === null || rank > highestRank) {
            highestRank = rank;
        }
    }

    return highestRank;
}

export function normalizeArcaneRankMap(rankMap: ArcaneRankMap | null | undefined): ArcaneRankMap {
    const highestRank = getHighestOwnedArcaneRank(rankMap);
    if (highestRank === null) return {};
    return { [String(highestRank)]: 1 };
}

export function setHighestOwnedArcaneRank(rank: number | null): ArcaneRankMap {
    if (rank === null || !Number.isFinite(rank)) return {};
    const nextRank = Math.max(0, Math.floor(rank));
    return { [String(nextRank)]: 1 };
}

export function hasOwnedArcane(rankMap: ArcaneRankMap | null | undefined, fallbackCount = 0): boolean {
    if (getHighestOwnedArcaneRank(rankMap) !== null) return true;
    return toSafeInt(fallbackCount) > 0;
}

export function getHighestOwnedArcaneRankWithFallback(rankMap: ArcaneRankMap | null | undefined, fallbackCount = 0): number | null {
    const highestRank = getHighestOwnedArcaneRank(rankMap);
    if (highestRank !== null) return highestRank;
    return toSafeInt(fallbackCount) > 0 ? 0 : null;
}

export interface ExactArcaneInventoryState {
    readonly rankCounts: Record<string, number>;
    readonly unknownCount: number;
    readonly totalCopies: number;
    readonly knownR0Equivalent: number;
    readonly minimumR0Equivalent: number;
    readonly highestKnownRank: number | null;
}

export function normalizeExactArcaneRankCounts(rankMap: ArcaneRankMap | null | undefined): Record<string, number> {
    const out: Record<string, number> = {};
    if (!rankMap || typeof rankMap !== "object") return out;
    for (const [rawRank, rawCount] of Object.entries(rankMap)) {
        const rank = toSafeInt(rawRank);
        const count = toSafeInt(rawCount);
        if (count > 0) out[String(rank)] = (out[String(rank)] ?? 0) + count;
    }
    return out;
}

export function computeArcaneInventorySummary(
    rankMap: ArcaneRankMap | null | undefined,
    unknownCount = 0,
): ExactArcaneInventoryState {
    const rankCounts = normalizeExactArcaneRankCounts(rankMap);
    const safeUnknown = toSafeInt(unknownCount);
    let totalKnown = 0;
    let knownR0Equivalent = 0;
    let highestKnownRank: number | null = null;
    for (const [rawRank, count] of Object.entries(rankCounts)) {
        const rank = toSafeInt(rawRank);
        totalKnown += count;
        knownR0Equivalent += count * arcaneCopiesForRank(rank);
        if (highestKnownRank === null || rank > highestKnownRank) highestKnownRank = rank;
    }
    return {
        rankCounts,
        unknownCount: safeUnknown,
        totalCopies: totalKnown + safeUnknown,
        knownR0Equivalent,
        minimumR0Equivalent: knownR0Equivalent + safeUnknown,
        highestKnownRank,
    };
}

export function resolveExactArcaneInventory(
    inventory: {
        counts?: Record<string, number>;
        arcaneRanks?: Record<string, ArcaneRankMap>;
        arcaneRankCounts?: Record<string, ArcaneRankMap>;
        arcaneUnknownRankCounts?: Record<string, number>;
    } | null | undefined,
    arcanePath: string,
): ExactArcaneInventoryState {
    const counts = inventory?.arcaneRankCounts?.[arcanePath];
    const unknown = inventory?.arcaneUnknownRankCounts?.[arcanePath];
    if (counts !== undefined || unknown !== undefined) return computeArcaneInventorySummary(counts, unknown);

    // The old highest-rank field proves one copy; a flat quantity proves no particular rank.
    const highest = getHighestOwnedArcaneRank(inventory?.arcaneRanks?.[arcanePath]);
    const total = toSafeInt(inventory?.counts?.[`mods:${arcanePath}`] ?? inventory?.counts?.[arcanePath]);
    return highest === null
        ? computeArcaneInventorySummary(undefined, total)
        : computeArcaneInventorySummary({ [highest]: 1 }, Math.max(0, total - 1));
}

export function stepArcaneRankCount(
    rankCounts: ArcaneRankMap | null | undefined,
    unknownCount: number,
    rank: number,
    delta: number,
): { rankCounts: Record<string, number>; unknownCount: number } {
    const safeRank = toSafeInt(rank);
    const next = normalizeExactArcaneRankCounts(rankCounts);
    const key = String(safeRank);
    const nextValue = Math.max(0, (next[key] ?? 0) + Math.trunc(delta));
    if (nextValue > 0) next[key] = nextValue;
    else delete next[key];
    return { rankCounts: next, unknownCount: toSafeInt(unknownCount) };
}

export function stepArcaneUnknownCount(
    rankCounts: ArcaneRankMap | null | undefined,
    unknownCount: number,
    delta: number,
): { rankCounts: Record<string, number>; unknownCount: number } {
    return {
        rankCounts: normalizeExactArcaneRankCounts(rankCounts),
        unknownCount: Math.max(0, toSafeInt(unknownCount) + Math.trunc(delta)),
    };
}

export function assignArcaneUnknownToRank(
    rankCounts: ArcaneRankMap | null | undefined,
    unknownCount: number,
    rank: number,
): { rankCounts: Record<string, number>; unknownCount: number } {
    const safeUnknown = toSafeInt(unknownCount);
    const next = normalizeExactArcaneRankCounts(rankCounts);
    if (safeUnknown <= 0) return { rankCounts: next, unknownCount: 0 };
    const key = String(toSafeInt(rank));
    next[key] = (next[key] ?? 0) + 1;
    return { rankCounts: next, unknownCount: safeUnknown - 1 };
}

export function formatExactArcaneInventorySummary(
    rankCounts: ArcaneRankMap | null | undefined,
    unknownCount = 0,
): string {
    const state = computeArcaneInventorySummary(rankCounts, unknownCount);
    const parts = Object.keys(state.rankCounts)
        .map(Number)
        .sort((left, right) => left - right)
        .map((rank) => `R${rank} ×${state.rankCounts[String(rank)]}`);
    if (state.unknownCount > 0) parts.push(`Unknown ×${state.unknownCount}`);
    return parts.length > 0 ? parts.join(" · ") : "No copies";
}
