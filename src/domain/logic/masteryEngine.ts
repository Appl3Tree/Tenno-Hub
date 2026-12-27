// src/domain/logic/masteryEngine.ts
// 10.1-10.2 Mastery Rank Planner

import {
    DUVIRI_INTRINSICS_MAX_XP,
    INTRINSICS_MAX_RANK_PER_DISCIPLINE,
    INTRINSICS_XP_PER_RANK,
    RAILJACK_INTRINSICS_MAX_XP,
    TOTAL_INTRINSICS_MAX_XP,
} from "./intrinsicsMasteryConstants";

/** Maximum tracked MR rank (MR 30 plus five Legendary Ranks). */
export const MAX_MR = 35;

/**
 * Warframe Mastery Rank XP thresholds.
 * Each entry is the CUMULATIVE XP required to REACH that rank.
 * Source: Warframe wiki / in-game data.
 */
export const MR_XP_THRESHOLDS: Record<number, number> = Object.fromEntries(
    Array.from({ length: MAX_MR + 1 }, (_, rank) => [rank, xpForRank(rank)])
);

/**
 * Returns the cumulative XP threshold to reach the given MR.
 * For ranks beyond our table, extrapolates linearly.
 */
export function xpForRank(rank: number): number {
    const r = Math.max(0, Math.floor(rank));
    if (r <= 30) return 2_500 * r * r;
    return 2_250_000 + (r - 30) * 147_500;
}

/** Mastery XP awarded when mastering each item category (approximate in-game values). */
export const MASTERY_XP_BY_CATEGORY = {
    warframe: 6_000,
    companion: 6_000,
    archwing: 6_000,
    necramech: 8_000,
    kdrive: 6_000,
    vehicle: 6_000,
    weapon: 3_000,
    overleveledWeapon: 4_000,
    kitgun: 3_000,
    zaw: 3_000,
    amp: 3_000,
    default: 3_000,
} as const;

/** Display a normal Mastery Rank or Legendary Rank label. */
export function formatMasteryRankLabel(rank: number): string {
    const r = Math.max(0, Math.floor(Number.isFinite(rank) ? rank : 0));
    return r <= 30 ? `MR ${r}` : `LR ${r - 30}`;
}

export type MasteryBreakdown = {
    equipment: number;
    starChartNormal: number;
    starChartSteelPath: number;
    railjackIntrinsics: number;
    duviriIntrinsics: number;
};

const RAILJACK_DISCIPLINES = [
    ["LPS_PILOTING", "STYPE_PILOTING", "piloting"],
    ["LPS_GUNNERY", "STYPE_GUNNERY", "gunnery"],
    ["LPS_ENGINEERING", "STYPE_ENGINEERING", "engineering"],
    ["LPS_TACTICAL", "STYPE_TACTICAL", "tactical"],
    ["LPS_COMMAND", "STYPE_COMMAND", "command"],
] as const;
const DUVIRI_DISCIPLINES = [
    ["LPS_DRIFT_RIDING", "STYPE_DUVIRI_DRIFT_RIDING", "riding"],
    ["LPS_DRIFT_COMBAT", "STYPE_DUVIRI_DRIFT_COMBAT", "combat"],
    ["LPS_DRIFT_OPPORTUNITY", "STYPE_DUVIRI_DRIFT_OPPORTUNITY", "opportunity"],
    ["LPS_DRIFT_ENDURANCE", "STYPE_DUVIRI_DRIFT_ENDURANCE", "endurance"],
] as const;

type IntrinsicRanks = Readonly<Record<string, number>>;

function intrinsicXp(values: IntrinsicRanks | undefined, disciplines: readonly (readonly string[])[], maxXp: number): number {
    if (!values) return 0;
    let totalRanks = 0;
    for (const aliases of disciplines) {
        for (const key of aliases) {
            const rank = values[key];
            if (!Number.isFinite(rank)) continue;
            totalRanks += Math.min(INTRINSICS_MAX_RANK_PER_DISCIPLINE, Math.max(0, Math.floor(rank)));
            break;
        }
    }
    return Math.min(maxXp, totalRanks * INTRINSICS_XP_PER_RANK);
}

export function computeIntrinsicsMasteryXp(railjack: IntrinsicRanks | undefined, duviri: IntrinsicRanks | undefined): Pick<MasteryBreakdown, "railjackIntrinsics" | "duviriIntrinsics"> {
    return {
        railjackIntrinsics: intrinsicXp(railjack, RAILJACK_DISCIPLINES, RAILJACK_INTRINSICS_MAX_XP),
        duviriIntrinsics: intrinsicXp(duviri, DUVIRI_DISCIPLINES, DUVIRI_INTRINSICS_MAX_XP),
    };
}

export type MasteryResult = {
    /** Total mastery XP earned (sum of xpByItem values + star chart + intrinsics). */
    totalXp: number;
    /** Optional itemized breakdown of mastery points. */
    breakdown?: MasteryBreakdown;
    /** Computed MR from totalXp (may differ from player's self-reported MR). */
    computedMr: number;
    /** Player's self-reported MR (from store). */
    reportedMr: number | null;
    /** Effective MR to use for display (reported if set, else computed). */
    effectiveMr: number;
    /** XP at start of current rank. */
    currentRankStartXp: number;
    /** XP required to reach the next rank. */
    nextRankXp: number;
    /** XP gained within the current rank band. */
    xpIntoCurrentRank: number;
    /** XP remaining to reach the next rank. */
    xpRemainingToNextRank: number;
    /** Progress within the current rank band (0.0 - 1.0). */
    progressFraction: number;
    /** Whether the player has hit the max tracked rank. */
    isMaxRank: boolean;
};

/**
 * Computes mastery rank progress from the store's mastery data.
 *
 * - totalXp: sum of mastery.xpByItem (populated by profile import)
 * - If xpByItem is empty, falls back to reportedMr for display
 */
export function computeMasteryResult(args: {
    xpByItem: Record<string, number>;
    masteryRank: number | null;
    breakdown?: MasteryBreakdown;
}): MasteryResult {
    const { xpByItem, masteryRank, breakdown } = args;

    const equipmentXp = Object.values(xpByItem ?? {}).reduce((sum, v) => {
        const n = typeof v === "number" ? v : Number(v);
        return sum + (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
    }, 0);

    const extraXp = breakdown
        ? breakdown.starChartNormal + breakdown.starChartSteelPath + Math.min(TOTAL_INTRINSICS_MAX_XP, breakdown.railjackIntrinsics + breakdown.duviriIntrinsics)
        : 0;
    const totalXp = equipmentXp + extraXp;

    // Determine computed MR from XP
    let computedMr = 0;
    for (let r = MAX_MR; r >= 0; r--) {
        if (totalXp >= xpForRank(r)) {
            computedMr = r;
            break;
        }
    }

    const reportedMr = typeof masteryRank === "number" && Number.isFinite(masteryRank)
        ? Math.max(0, Math.floor(masteryRank))
        : null;

    // When reportedMr is imported from the player's profile, treat it as authoritative.
    const effectiveMr = reportedMr !== null ? reportedMr : computedMr;

    const isMaxRank = effectiveMr >= MAX_MR;
    const currentRankStartXp = xpForRank(effectiveMr);
    const nextRankXp = isMaxRank ? xpForRank(MAX_MR) : xpForRank(effectiveMr + 1);

    const rankBandWidth = Math.max(1, nextRankXp - currentRankStartXp);
    const rawIntoRank = totalXp > 0 ? Math.max(0, totalXp - currentRankStartXp) : 0;
    const xpIntoCurrentRank = isMaxRank ? 0 : Math.min(rankBandWidth, rawIntoRank);
    const xpRemainingToNextRank = isMaxRank ? 0 : Math.max(0, rankBandWidth - xpIntoCurrentRank);

    // If no XP data, show progress based on reported MR (unknown within-rank progress)
    const progressFraction = totalXp > 0 && !isMaxRank
        ? Math.min(1, xpIntoCurrentRank / rankBandWidth)
        : (isMaxRank ? 1 : 0);

    return {
        totalXp,
        breakdown,
        computedMr,
        reportedMr,
        effectiveMr,
        currentRankStartXp,
        nextRankXp,
        xpIntoCurrentRank,
        xpRemainingToNextRank,
        progressFraction,
        isMaxRank,
    };
}

/**
 * 10.3 Mastery Backlog: items that are owned (count > 0) but not yet mastered.
 * These would grant MR if the player leveled them to 30.
 */
export type MasteryBacklogItem = {
    catalogId: string;
    name: string;
    estimatedXp: number;
};

export function computeMasteryBacklog(args: {
    mastered: Record<string, boolean>;
    counts: Record<string, number>;
    getItemName: (catalogId: string) => string | null;
    getItemCategory: (catalogId: string) => string;
}): MasteryBacklogItem[] {
    const { mastered, counts, getItemName, getItemCategory } = args;
    const result: MasteryBacklogItem[] = [];

    for (const [catalogId, count] of Object.entries(counts ?? {})) {
        if (!count || count <= 0) continue;
        if (mastered[catalogId]) continue;

        const name = getItemName(catalogId);
        if (!name) continue;

        const category = getItemCategory(catalogId).toLowerCase();
        let xp: number = MASTERY_XP_BY_CATEGORY.default;

        if (category.includes("necramech")) {
            xp = MASTERY_XP_BY_CATEGORY.necramech;
        } else if (category.includes("warframe")) {
            xp = MASTERY_XP_BY_CATEGORY.warframe;
        } else if (category.includes("archwing")) {
            xp = MASTERY_XP_BY_CATEGORY.archwing;
        } else if (category.includes("companion") || category.includes("sentinel") || category.includes("kavat") || category.includes("kubrow")) {
            xp = MASTERY_XP_BY_CATEGORY.companion;
        } else if (category.includes("weapon") || category.includes("primary") || category.includes("secondary") || category.includes("melee")) {
            xp = MASTERY_XP_BY_CATEGORY.weapon;
        }

        result.push({ catalogId, name, estimatedXp: xp });
    }

    result.sort((a, b) => b.estimatedXp - a.estimatedXp || a.name.localeCompare(b.name));
    return result;
}

/**
 * 10.4 MR Forecast: estimate MR gain from completing active goals.
 */
export type MrForecast = {
    currentTotalXp: number;
    currentMr: number;
    projectedXp: number;
    projectedMr: number;
    gainedMrLevels: number;
    gainedXp: number;
};

export function forecastMrFromGoals(args: {
    currentXp: number;
    currentMr: number;
    goalCatalogIds: string[];
    getItemCategory: (catalogId: string) => string;
}): MrForecast {
    const { currentXp, currentMr, goalCatalogIds, getItemCategory } = args;

    let additionalXp = 0;
    for (const cid of goalCatalogIds) {
        const category = getItemCategory(cid).toLowerCase();
        let xp: number = MASTERY_XP_BY_CATEGORY.default;

        if (category.includes("necramech")) {
            xp = MASTERY_XP_BY_CATEGORY.necramech;
        } else if (category.includes("warframe")) {
            xp = MASTERY_XP_BY_CATEGORY.warframe;
        } else if (category.includes("archwing")) {
            xp = MASTERY_XP_BY_CATEGORY.archwing;
        } else if (category.includes("companion") || category.includes("sentinel")) {
            xp = MASTERY_XP_BY_CATEGORY.companion;
        } else if (category.includes("weapon") || category.includes("primary") || category.includes("secondary") || category.includes("melee")) {
            xp = MASTERY_XP_BY_CATEGORY.weapon;
        }

        additionalXp += xp;
    }

    const projectedXp = currentXp + additionalXp;
    let projectedMr = currentMr;
    for (let r = MAX_MR; r >= 0; r--) {
        if (projectedXp >= xpForRank(r)) {
            projectedMr = r;
            break;
        }
    }

    return {
        currentTotalXp: currentXp,
        currentMr,
        projectedXp,
        projectedMr,
        gainedMrLevels: projectedMr - currentMr,
        gainedXp: additionalXp
    };
}
