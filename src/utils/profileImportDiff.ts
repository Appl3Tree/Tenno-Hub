import type { UserStateV2 } from "../domain/models/userState";

type StateLike = Pick<UserStateV2, "player" | "inventory" | "mastery">;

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

function arcaneCopies(inventory: StateLike["inventory"], path: string): number {
    const ranks = inventory.arcaneRankCounts?.[path] ?? inventory.arcaneRanks?.[path];
    let ranked = 0;
    if (ranks) for (const rank in ranks) ranked += count(ranks[rank]);
    return Math.max(count(inventory.counts[`mods:${path}`]), ranked + count(inventory.arcaneUnknownRankCounts?.[path]));
}

/** Computes player-visible changes between two immutable profile snapshots. */
export function computeProfileImportDiff(beforeState: StateLike, afterState: StateLike): ProfileImportDiff {
    const beforeInventory = beforeState.inventory;
    const afterInventory = afterState.inventory;
    const beforeMastery = beforeState.mastery.mastered;
    const afterMastery = afterState.mastery.mastered;
    let newlyMasteredCount = 0;
    if (beforeMastery !== afterMastery) {
        for (const key in afterMastery) {
            if (afterMastery[key] === true && beforeMastery[key] !== true) newlyMasteredCount++;
        }
    }

    let newOwnedItemsCount = 0;
    let newModsCount = 0;
    let newArcanesCount = 0;
    if (beforeInventory !== afterInventory) {
        // A ranked Arcane may also appear in flat mod counts. Compare each identity only once.
        const arcanePaths = new Set([
            ...Object.keys(beforeInventory.arcaneRankCounts ?? {}), ...Object.keys(afterInventory.arcaneRankCounts ?? {}),
            ...Object.keys(beforeInventory.arcaneRanks ?? {}), ...Object.keys(afterInventory.arcaneRanks ?? {}),
            ...Object.keys(beforeInventory.arcaneUnknownRankCounts ?? {}), ...Object.keys(afterInventory.arcaneUnknownRankCounts ?? {}),
        ]);
        for (const path of arcanePaths) {
            if (arcaneCopies(beforeInventory, path) === 0 && arcaneCopies(afterInventory, path) > 0) newArcanesCount++;
        }
        if (beforeInventory.counts !== afterInventory.counts) {
            for (const key in afterInventory.counts) {
                if (!count(afterInventory.counts[key]) || count(beforeInventory.counts[key])) continue;
                if (!key.startsWith("mods:")) newOwnedItemsCount++;
                else if (!arcanePaths.has(key.slice(5))) newModsCount++;
            }
        }
    }

    return {
        masteryRankBefore: beforeState.player.masteryRank,
        masteryRankAfter: afterState.player.masteryRank,
        newlyMasteredCount,
        newOwnedItemsCount,
        newModsCount,
        newArcanesCount,
        creditsDelta: count(afterInventory.credits) - count(beforeInventory.credits),
        platinumDelta: count(afterInventory.platinum) - count(beforeInventory.platinum),
    };
}

export interface ImportReceipt {
    source: string;
    changes: string[];
}

export type ImportReceiptHandler = (receipt: ImportReceipt | null) => void;

function sameValue(left: unknown, right: unknown, ignore?: Readonly<Record<string, true>>): boolean {
    if (left === right) return true;
    if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
    if (Array.isArray(left) !== Array.isArray(right)) return false;
    if (Array.isArray(left) && Array.isArray(right) && left.length !== right.length) return false;
    const a = left as Record<string, unknown>;
    const b = right as Record<string, unknown>;
    for (const key in a) {
        if (!Object.hasOwn(a, key) || (ignore && Object.hasOwn(ignore, key))) continue;
        if (!sameValue(a[key], Object.hasOwn(b, key) ? b[key] : undefined, ignore)) return false;
    }
    for (const key in b) {
        if (Object.hasOwn(b, key) && b[key] !== undefined && !Object.hasOwn(a, key) && !(ignore && Object.hasOwn(ignore, key))) return false;
    }
    return true;
}

const EMPTY_MAP = {};
const EMPTY_RECORDS: readonly never[] = [];
const INVENTORY_MAP_FIELDS = [
    "counts", "quantitySources", "modRanks", "modRankCounts", "modUnknownRankCounts",
    "arcaneRanks", "arcaneRankCounts", "arcaneUnknownRankCounts",
] as const;
const PLAYER_MASTERY_RANK = { masteryRank: true } as const;
const OBSERVATION_FRESHNESS = { importedAt: true, dailyAllowancesImportedAt: true } as const;
const RIVEN_SAVE_TIMES = { updatedAtIso: true } as const;

const PROGRESS_CATEGORIES = {
    prereqs: "Prerequisites & quests",
    syndicates: "Syndicates",
    dailyTasks: "Daily tasks",
    resetChecklist: "Reset checklist",
    goals: "Goals",
    missions: "Missions & Star Chart",
    challenges: "Challenges",
    intrinsics: "Intrinsics",
    worldState: "World State progress",
    modBuilder: "Saved builds & planner inventory",
    ui: "Workspace preferences",
    progressExtras: "Additional progress",
    vendorAcquisitionEvidence: "Vendor acquisition progress",
} as const satisfies Partial<Record<keyof UserStateV2, string>>;

/** Summarize a successful operation, not the preview or its refreshed timestamps. */
export function createImportReceipt(source: string, before: UserStateV2, after: UserStateV2): ImportReceipt {
    const changes: string[] = [];
    if (before === after) return { source, changes };
    const diff = computeProfileImportDiff(before, after);
    if (diff.masteryRankBefore !== diff.masteryRankAfter) {
        changes.push(`Mastery Rank ${diff.masteryRankBefore ?? "—"} → ${diff.masteryRankAfter ?? "—"}`);
    }
    if (diff.newlyMasteredCount) changes.push(`+${diff.newlyMasteredCount} mastered (XP claimed)`);
    else if (!sameValue(before.mastery, after.mastery)) changes.push("Mastery progress");
    if (diff.newModsCount) changes.push(`+${diff.newModsCount} owned mods`);
    if (diff.newOwnedItemsCount) changes.push(`+${diff.newOwnedItemsCount} owned items`);
    if (diff.newArcanesCount) changes.push(`+${diff.newArcanesCount} owned arcanes`);
    if (diff.creditsDelta) changes.push(`${diff.creditsDelta > 0 ? "+" : ""}${diff.creditsDelta.toLocaleString()} Credits`);
    if (diff.platinumDelta) changes.push(`${diff.platinumDelta > 0 ? "+" : ""}${diff.platinumDelta.toLocaleString()} Platinum`);
    if (!sameValue(before.player, after.player, PLAYER_MASTERY_RANK)) changes.push("Profile details");

    if (before.inventory !== after.inventory) {
        const local = before.inventory;
        const applied = after.inventory;
        const beforeFoundry = local.foundryCounts;
        const afterFoundry = applied.foundryCounts;
        if (beforeFoundry !== afterFoundry) {
            let added = 0;
            let removed = 0;
            if (afterFoundry) {
                for (const id in afterFoundry) added += Math.max(0, afterFoundry[id]! - (beforeFoundry?.[id] ?? 0));
            }
            if (beforeFoundry) {
                for (const id in beforeFoundry) removed += Math.max(0, beforeFoundry[id]! - (afterFoundry?.[id] ?? 0));
            }
            if (added) changes.push(`In Foundry: +${added.toLocaleString()} copies`);
            if (removed) changes.push(`In Foundry: −${removed.toLocaleString()} copies`);
        }
        if (!sameValue(local.customRivens ?? EMPTY_RECORDS, applied.customRivens ?? EMPTY_RECORDS, RIVEN_SAVE_TIMES)) changes.push("Rivens");
        if (!sameValue(local.alecaFrameUnresolvedRecords ?? EMPTY_RECORDS, applied.alecaFrameUnresolvedRecords ?? EMPTY_RECORDS)) {
            changes.push("Unresolved AlecaFrame records");
        }
        if (!(diff.newModsCount || diff.newOwnedItemsCount || diff.newArcanesCount) &&
            INVENTORY_MAP_FIELDS.some((key) => !sameValue(local[key] ?? EMPTY_MAP, applied[key] ?? EMPTY_MAP))) changes.push("Inventory");
    }
    if (!sameValue(before.accountObservations, after.accountObservations, OBSERVATION_FRESHNESS)) changes.push("Account observations");
    if (!sameValue(before.alecaFrameProgress?.weeklyGuildVaultBonusInfo, after.alecaFrameProgress?.weeklyGuildVaultBonusInfo)) {
        changes.push("Weekly Personal Rewards");
    }
    for (const key of Object.keys(PROGRESS_CATEGORIES) as Array<keyof typeof PROGRESS_CATEGORIES>) {
        if (!sameValue(before[key], after[key])) changes.push(PROGRESS_CATEGORIES[key]);
    }
    return { source, changes };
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
