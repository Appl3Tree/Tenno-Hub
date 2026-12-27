// ===== FILE: src/store/migrations.ts =====
import { getAccountIdentity } from "./accountIdentity";
import { reconcileSyndicateRows } from "../domain/account/standingReconciliation";
import { projectWeeklyInitiativeRecord } from "../domain/account/weeklyInitiativeSnapshot";
import { z } from "zod";
import type { PlatformKey, UserStateV2 } from "../domain/models/userState";
import type { AlecaFrameUnresolvedRecord, CustomRivenRecord, Inventory, ResetDisplayMode } from "../domain/types";
import {
    nowIso,
    normalizeStringArray,
    getCurrentPrimaryDailyResetKey,
    getCurrentSecondaryDailyResetKey,
    getCurrentWeeklyMondayResetKey,
    getCurrentWeeklyFridayResetKey,
} from "./storeUtils";
import { normalizeFoundryCounts } from "../domain/items/foundryInventory";
import { normalizeArcaneRankMap } from "../domain/logic/arcaneInventory";
import { PR } from "../domain/ids/prereqIds";
import { migratePrereqCompletionAliases } from "./prereqCompletionMigration";

const LegacyPayloadSchema = z
    .object({
        inventory: z.any().optional(),
        alecaFrameProgress: z.any().optional(),
        syndicates: z.any().optional(),
        reserves: z.any().optional(),
        dailyTasks: z.any().optional(),
        goals: z.any().optional()
    })
    .passthrough();

const UserStateV1Schema = z
    .object({
        meta: z
            .object({
                schemaVersion: z.literal(1),
                createdAtIso: z.string(),
                updatedAtIso: z.string()
            })
            .passthrough(),
        player: z
            .object({
                platform: z.string(),
                displayName: z.string(),
                masteryRank: z.number().nullable()
            })
            .passthrough(),
        ui: z
            .object({
                activePage: z.string()
            })
            .passthrough(),
        prereqs: z
            .object({
                completed: z.record(z.string(), z.boolean())
            })
            .passthrough(),
        inventory: z.any().optional(),
        alecaFrameProgress: z.any().optional(),
        syndicates: z.any().optional(),
        reserves: z.any().optional(),
        dailyTasks: z.any().optional(),
        goals: z.any().optional()
    })
    .passthrough();

const UserStateV2Schema = z
    .object({
        meta: z
            .object({
                schemaVersion: z.literal(2),
                createdAtIso: z.string(),
                updatedAtIso: z.string()
            })
            .passthrough(),
        player: z
            .object({
                platform: z.string(),
                displayName: z.string(),
                masteryRank: z.number().nullable()
            })
            .passthrough(),
        ui: z
            .object({
                activePage: z.string()
            })
            .passthrough(),
        prereqs: z
            .object({
                completed: z.record(z.string(), z.boolean())
            })
            .passthrough(),
        inventory: z.any().optional(),
        alecaFrameProgress: z.any().optional(),
        syndicates: z.any().optional(),
        reserves: z.any().optional(),
        dailyTasks: z.any().optional(),
        resetChecklist: z.any().optional(),
        mastery: z.any().optional(),
        missions: z.any().optional(),
        goals: z.any().optional()
    })
    .passthrough();

function normalizeInventory(raw: unknown): Inventory {
    const inv: Record<string, unknown> = raw && typeof raw === "object" && !Array.isArray(raw)
        ? raw as Record<string, unknown> : {};
    const rawCounts =
        inv.counts && typeof inv.counts === "object"
            ? inv.counts
        : inv.items && typeof inv.items === "object"
            ? inv.items
                : {};

    const creditsCandidate = inv.credits ?? (rawCounts as Record<string, unknown>)["credits"] ?? (rawCounts as Record<string, unknown>)["Credits"] ?? 0;
    const platinumCandidate = inv.platinum ?? (rawCounts as Record<string, unknown>)["platinum"] ?? (rawCounts as Record<string, unknown>)["Platinum"] ?? 0;

    const credits = Number.isFinite(Number(creditsCandidate))
        ? Math.max(0, Math.floor(Number(creditsCandidate)))
        : 0;
    const platinum = Number.isFinite(Number(platinumCandidate))
        ? Math.max(0, Math.floor(Number(platinumCandidate)))
        : 0;

    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawCounts)) {
        if (k === "credits" || k === "Credits" || k === "platinum" || k === "Platinum") {
            continue;
        }
        const n = typeof v === "number" ? v : Number(v);
        if (!Number.isFinite(n)) continue;
        counts[k] = Math.max(0, n);
    }

    const rawModRanks = inv.modRanks && typeof inv.modRanks === "object"
        ? inv.modRanks
        : {};
    const modRanks: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawModRanks)) {
        const n = typeof v === "number" ? v : Number(v);
        if (!Number.isFinite(n)) continue;
        modRanks[k] = Math.max(0, Math.floor(n));
    }

    const rawArcaneRanks = inv.arcaneRanks && typeof inv.arcaneRanks === "object"
        ? inv.arcaneRanks
        : {};
    const arcaneRanks: Record<string, Record<string, number>> = {};
    for (const [path, byRank] of Object.entries(rawArcaneRanks)) {
        if (!byRank || typeof byRank !== "object") continue;
        const normalizedByRank: Record<string, number> = {};
        for (const [rank, count] of Object.entries(byRank as Record<string, unknown>)) {
            const n = typeof count === "number" ? count : Number(count);
            if (!Number.isFinite(n)) continue;
            normalizedByRank[String(rank)] = Math.max(0, Math.floor(n));
        }
        arcaneRanks[path] = normalizeArcaneRankMap(normalizedByRank);
    }

    const customRivens: CustomRivenRecord[] = Array.isArray(inv.customRivens)
        ? inv.customRivens.filter((entry: unknown): entry is CustomRivenRecord => !!entry && typeof entry === "object")
        : [];

    const alecaFrameUnresolvedRecords: AlecaFrameUnresolvedRecord[] = Array.isArray(inv.alecaFrameUnresolvedRecords)
        ? inv.alecaFrameUnresolvedRecords.slice(0, 100_000).flatMap((entry: unknown): AlecaFrameUnresolvedRecord[] => {
            if (!entry || typeof entry !== "object") return [];
            const candidate = entry as Record<string, unknown>;
            const kind = candidate.kind;
            if (typeof candidate.path !== "string" || !candidate.path.startsWith("/Lotus/") ||
                candidate.path.length > 512 ||
                (kind !== "item" && kind !== "upgrade") ||
                !Number.isSafeInteger(candidate.quantity) || (candidate.quantity as number) < 0 ||
                typeof candidate.reason !== "string") return [];
            const sourceSections = Array.isArray(candidate.sourceSections)
                ? candidate.sourceSections.filter((section): section is string =>
                    typeof section === "string" && section.length <= 256).slice(0, 64)
                : [];
            const rankCounts: Record<string, number> = {};
            if (candidate.rankCounts && typeof candidate.rankCounts === "object" && !Array.isArray(candidate.rankCounts)) {
                for (const [rank, count] of Object.entries(candidate.rankCounts as Record<string, unknown>)) {
                    if (Number.isSafeInteger(Number(rank)) && Number(rank) >= 0 &&
                        Number.isSafeInteger(count) && (count as number) >= 0) rankCounts[rank] = count as number;
                }
            }
            return [{
                path: candidate.path,
                kind,
                sourceSections,
                quantity: candidate.quantity as number,
                ...(Object.keys(rankCounts).length > 0 ? { rankCounts } : {}),
                ...(typeof candidate.rankCountsComplete === "boolean"
                    ? { rankCountsComplete: candidate.rankCountsComplete } : {}),
                reason: candidate.reason.slice(0, 256),
            }];
        })
        : [];

    const modRankCounts: Record<string, Record<string, number>> = {};
    const saved = inv.modRankCounts;
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
        for (const [path, ranks] of Object.entries(saved as Record<string, unknown>)) {
            if (!ranks || typeof ranks !== "object" || Array.isArray(ranks)) continue;
            const valid: Record<string, number> = {};
            for (const [rank, value] of Object.entries(ranks)) {
                const numericRank = Number(rank);
                const count = Number(value);
                if (!Number.isSafeInteger(numericRank) || numericRank < 0 ||
                    !Number.isSafeInteger(count) || count < 0) continue;
                valid[String(numericRank)] = count;
            }
            modRankCounts[path] = valid;
        }
    }

    const arcaneRankCounts: Record<string, Record<string, number>> = {};
    const savedArcaneCounts = inv.arcaneRankCounts;
    if (savedArcaneCounts && typeof savedArcaneCounts === "object" && !Array.isArray(savedArcaneCounts)) {
        for (const [path, ranks] of Object.entries(savedArcaneCounts as Record<string, unknown>)) {
            if (!ranks || typeof ranks !== "object" || Array.isArray(ranks)) continue;
            const valid: Record<string, number> = {};
            for (const [rank, value] of Object.entries(ranks)) {
                const numericRank = Number(rank);
                const count = Number(value);
                if (!Number.isSafeInteger(numericRank) || numericRank < 0 ||
                    !Number.isSafeInteger(count) || count < 0) continue;
                valid[String(numericRank)] = count;
            }
            arcaneRankCounts[path] = valid;
        }
    }

    const normalizeUnknownRankCounts = (value: unknown): Record<string, number> => {
        const result: Record<string, number> = {};
        if (!value || typeof value !== "object" || Array.isArray(value)) return result;
        for (const [path, rawCount] of Object.entries(value as Record<string, unknown>)) {
            if (!path.startsWith("/Lotus/") || path.length > 512) continue;
            const count = Number(rawCount);
            if (Number.isSafeInteger(count) && count >= 0) result[path] = count;
        }
        return result;
    };
    const modUnknownRankCounts = normalizeUnknownRankCounts(inv.modUnknownRankCounts);
    const arcaneUnknownRankCounts = normalizeUnknownRankCounts(inv.arcaneUnknownRankCounts);

    const quantitySources: Record<string, "profile" | "alecaframe" | "manual"> = {};
    for (const [key, source] of Object.entries(inv.quantitySources ?? {})) {
        if (Object.hasOwn(counts, key) && (source === "profile" || source === "alecaframe" || source === "manual")) quantitySources[key] = source;
    }
    return {
        credits, platinum, counts, quantitySources,
        ...(inv.foundryCounts === undefined ? {} : { foundryCounts: normalizeFoundryCounts(inv.foundryCounts) ?? {} }),
        modRanks, modRankCounts, modUnknownRankCounts,
        arcaneRanks, arcaneRankCounts, arcaneUnknownRankCounts,
        customRivens, alecaFrameUnresolvedRecords,
    };
}

function normalizeAlecaFrameProgress(raw: unknown): UserStateV2["alecaFrameProgress"] {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const rawRecord = raw as Record<string, unknown>;
    const source = rawRecord.weeklyGuildVaultBonusInfo;
    const sourceEntries = Array.isArray(source) ? source : source && typeof source === "object" ? [source] : null;
    if (!sourceEntries) return undefined;
    const weeklyGuildVaultBonusInfo = sourceEntries.slice(0, 100).map(projectWeeklyInitiativeRecord).filter(entry => entry !== undefined);
    const importedAtIso = typeof rawRecord.importedAtIso === "string" && rawRecord.importedAtIso.length <= 64
        ? rawRecord.importedAtIso
        : nowIso();
    return { importedAtIso, weeklyGuildVaultBonusInfo };
}

function normalizeMastery(raw: unknown): { xpByItem: Record<string, number>; mastered: Record<string, boolean>; overLevelMastered: Record<string, boolean> } {
    const m: Record<string, unknown> = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const xp = m.xpByItem && typeof m.xpByItem === "object" ? m.xpByItem : {};
    const mastered = m.mastered && typeof m.mastered === "object" ? m.mastered : {};
    const overLevelRaw = m.overLevelMastered && typeof m.overLevelMastered === "object" ? m.overLevelMastered : {};

    const xpByItem: Record<string, number> = {};
    for (const [k, v] of Object.entries(xp)) {
        const n = typeof v === "number" ? v : Number(v);
        if (!Number.isFinite(n)) continue;
        xpByItem[k] = Math.max(0, Math.floor(n));
    }

    const masteredMap: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(mastered)) {
        masteredMap[k] = v === true;
    }

    const overLevelMastered: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(overLevelRaw)) {
        overLevelMastered[k] = v === true;
    }

    return { xpByItem, mastered: masteredMap, overLevelMastered };
}

function normalizeMissions(raw: unknown): {
    completesByTag: Record<string, number>;
    nodeCompleted?: Record<string, boolean>;
    steelPathNodeCompleted?: Record<string, boolean>;
} {
    const m: Record<string, unknown> = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const c =
        m.completesByTag && typeof m.completesByTag === "object"
            ? m.completesByTag
            : {};

    const completesByTag: Record<string, number> = {};
    for (const [k, v] of Object.entries(c)) {
        const n = typeof v === "number" ? v : Number(v);
        if (!Number.isFinite(n)) continue;
        completesByTag[k] = Math.max(0, Math.floor(n));
    }

    const result: ReturnType<typeof normalizeMissions> = { completesByTag };

    if (m.nodeCompleted && typeof m.nodeCompleted === "object") {
        const nc: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(m.nodeCompleted as Record<string, unknown>)) {
            if (v === true) nc[k] = true;
        }
        result.nodeCompleted = migrateStarChartNodeCompletionAliases(nc);
    }

    if (m.steelPathNodeCompleted && typeof m.steelPathNodeCompleted === "object") {
        const sp: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(m.steelPathNodeCompleted as Record<string, unknown>)) {
            if (v === true) sp[k] = true;
        }
        result.steelPathNodeCompleted = migrateStarChartNodeCompletionAliases(sp);
    }

    return result;
}

const STAR_CHART_NODE_COMPLETION_ALIASES: Readonly<Record<string, string>> = {
    "node:duviri/circuit": "node:mr/duviri/the-circuit",
    "node:mr/duviri/the-duviri-experience": "node:duviri/experience",
    "node:mr/duviri/the-lone-story": "node:duviri/lone_story",
};

export function migrateStarChartNodeCompletionAliases(
    raw: Record<string, boolean> | undefined,
): Record<string, boolean> {
    if (!raw || typeof raw !== "object") return {};
    const out: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(raw)) {
        if (value !== true) continue;
        const canonical = STAR_CHART_NODE_COMPLETION_ALIASES[key] ?? key;
        out[canonical] = true;
    }
    return out;
}

function normalizePrereqsCompleted(raw: unknown): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    if (!raw || typeof raw !== "object") return out;

    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        out[String(k)] = v === true;
    }
    if (out.activity_circuit_sp === true) {
        out.activity_circuit_steel_path = true;
    }
    delete out.activity_circuit_sp;
    // Anyone who has completed Vor's Prize necessarily completed its newly
    // tracked predecessor, The Awakening. Avoid backtracking old saves.
    if (out[PR.VORS_PRIZE] === true) out[PR.AWAKENING] = true;
    return migratePrereqCompletionAliases(out);
}

function normalizeGoals(raw: unknown): UserStateV2["goals"] {
    if (!Array.isArray(raw)) return [];
    return raw.filter((g): g is UserStateV2["goals"][number] => !!g && typeof g === "object");
}

function normalizeResetChecklist(raw: unknown) {
    const candidate = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const now = new Date();
    const timeMode: ResetDisplayMode = candidate.timeMode === "local" ? "local" : "utc";

    return {
        primaryDailyResetKey:
            typeof candidate.primaryDailyResetKey === "string" && candidate.primaryDailyResetKey.trim()
                ? candidate.primaryDailyResetKey
                : typeof candidate.dailyResetKey === "string" && candidate.dailyResetKey.trim()
                    ? candidate.dailyResetKey
                    : getCurrentPrimaryDailyResetKey(now),
        secondaryDailyResetKey:
            typeof candidate.secondaryDailyResetKey === "string" && candidate.secondaryDailyResetKey.trim()
                ? candidate.secondaryDailyResetKey
                : getCurrentSecondaryDailyResetKey(now),
        weeklyMondayResetKey:
            typeof candidate.weeklyMondayResetKey === "string" && candidate.weeklyMondayResetKey.trim()
                ? candidate.weeklyMondayResetKey
                : typeof candidate.weeklyResetKey === "string" && candidate.weeklyResetKey.trim()
                    ? candidate.weeklyResetKey
                    : getCurrentWeeklyMondayResetKey(now),
        weeklyFridayResetKey:
            typeof candidate.weeklyFridayResetKey === "string" && candidate.weeklyFridayResetKey.trim()
                ? candidate.weeklyFridayResetKey
                : getCurrentWeeklyFridayResetKey(now),
        completedPrimaryDailyTaskIds: normalizeStringArray(candidate.completedPrimaryDailyTaskIds ?? candidate.completedDailyTaskIds),
        completedSecondaryDailyTaskIds: normalizeStringArray(candidate.completedSecondaryDailyTaskIds),
        completedWeeklyMondayTaskIds: normalizeStringArray(candidate.completedWeeklyMondayTaskIds ?? candidate.completedWeeklyTaskIds),
        completedWeeklyFridayTaskIds: normalizeStringArray(candidate.completedWeeklyFridayTaskIds),
        timeMode,
    };
}

export function migrateToUserStateV2(raw: unknown): UserStateV2 | null {
    try {
        if (raw && typeof raw === "object") getAccountIdentity(raw as Parameters<typeof getAccountIdentity>[0]);
    } catch { return null; }
    const v2 = UserStateV2Schema.safeParse(raw);
    if (v2.success) {
        const data = v2.data;
        data.inventory = normalizeInventory(data.inventory);
        data.alecaFrameProgress = normalizeAlecaFrameProgress(data.alecaFrameProgress);
        data.mastery = normalizeMastery(data.mastery);
        data.missions = normalizeMissions(data.missions);

        data.prereqs = {
            completed: normalizePrereqsCompleted(data.prereqs?.completed)
        };

        if (!data.player || typeof data.player !== "object") {
            data.player = { platform: "PC", displayName: "", masteryRank: null, accountId: "" };
        } else if (typeof data.player.accountId !== "string") {
            data.player.accountId = "";
        }

        if (!Array.isArray(data.syndicates)) data.syndicates = [];
        else data.syndicates = reconcileSyndicateRows(data.syndicates);
        if (!Array.isArray(data.dailyTasks)) data.dailyTasks = [];

        data.resetChecklist = normalizeResetChecklist(data.resetChecklist);
        data.goals = normalizeGoals(data.goals);

        normalizeWorldStateProgress(data as unknown as UserStateV2);

        return data as unknown as UserStateV2;
    }

    // A malformed versioned profile must never be treated as a legacy payload.
    if (raw && typeof raw === "object" && "meta" in raw &&
        raw.meta && typeof raw.meta === "object" && "schemaVersion" in raw.meta &&
        raw.meta.schemaVersion === 2) return null;

    const v1 = UserStateV1Schema.safeParse(raw);
    if (v1.success) {
        const migrated: UserStateV2 = {
            meta: {
                schemaVersion: 2,
                createdAtIso: v1.data.meta.createdAtIso ?? nowIso(),
                updatedAtIso: nowIso()
            },
            player: {
                ...v1.data.player,
                platform: (["PC", "PlayStation", "Xbox", "Switch", "Mobile", "Android"].includes(v1.data.player.platform)
                    ? v1.data.player.platform
                    : "PC") as PlatformKey,
                accountId: ""
            },
            ui: v1.data.ui as unknown as UserStateV2["ui"],
            prereqs: {
                completed: normalizePrereqsCompleted(v1.data.prereqs?.completed)
            },
            inventory: normalizeInventory(v1.data.inventory),
            alecaFrameProgress: normalizeAlecaFrameProgress(v1.data.alecaFrameProgress),
            syndicates: v1.data.syndicates ?? [],
            dailyTasks: v1.data.dailyTasks ?? [],
            resetChecklist: normalizeResetChecklist(undefined),
            goals: normalizeGoals(v1.data.goals),
            mastery: normalizeMastery(v1.data.mastery),
            missions: normalizeMissions(v1.data.missions)
        };

        const ok = z
            .object({
                meta: z.any(),
                player: z.any(),
                ui: z.any(),
                prereqs: z.object({ completed: z.record(z.string(), z.boolean()) }),
                inventory: z.any(),
                syndicates: z.any(),
                dailyTasks: z.any(),
                resetChecklist: z.any(),
                goals: z.any(),
                mastery: z.any(),
                missions: z.any()
            })
            .passthrough()
            .safeParse(migrated);

        return ok.success ? migrated : null;
    }

    const legacy = LegacyPayloadSchema.safeParse(raw);
    if (legacy.success) {
        const migrated: UserStateV2 = {
            meta: {
                schemaVersion: 2,
                createdAtIso: nowIso(),
                updatedAtIso: nowIso()
            },
            player: {
                platform: "PC",
                accountId: "",
                displayName: "",
                masteryRank: null
            },
            ui: {
                activePage: "dashboard",
                expandedGoalNodes: {}
            },
            prereqs: {
                completed: {}
            },
            inventory: normalizeInventory(legacy.data.inventory),
            alecaFrameProgress: normalizeAlecaFrameProgress(legacy.data.alecaFrameProgress),
            syndicates: legacy.data.syndicates ?? [],
            dailyTasks: legacy.data.dailyTasks ?? [],
            resetChecklist: normalizeResetChecklist(undefined),
            goals: normalizeGoals(legacy.data.goals),
            mastery: normalizeMastery(legacy.data.mastery),
            missions: normalizeMissions(legacy.data.missions)
        };

        const ok = z
            .object({
                meta: z.any(),
                player: z.any(),
                ui: z.any(),
                prereqs: z.object({ completed: z.record(z.string(), z.boolean()) }),
                inventory: z.any(),
                syndicates: z.any(),
                dailyTasks: z.any(),
                resetChecklist: z.any(),
                goals: z.any(),
                mastery: z.any(),
                missions: z.any()
            })
            .passthrough()
            .safeParse(migrated);

        return ok.success ? migrated : null;
    }

    return null;
}

/** Normalize persisted World State completion arrays without applying ambiguous legacy event IDs. */
export function normalizeWorldStateProgress(state: UserStateV2): void {
    if (!state.worldState || typeof state.worldState !== "object") return;
    const uniqueStrings = (value: unknown): string[] => Array.isArray(value)
        ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.length > 0))]
        : [];
    state.worldState.doneInvasions = uniqueStrings(state.worldState.doneInvasions);
    state.worldState.doneNightwaveChallenges = uniqueStrings(state.worldState.doneNightwaveChallenges);
    // Legacy IDs remain available for export/recovery but do not identify a specific event rotation.
    state.worldState.doneEvents = uniqueStrings(state.worldState.doneEvents);
    state.worldState.doneEventInstances = uniqueStrings(state.worldState.doneEventInstances);
    state.worldState.doneWorldStateActivityInstances = uniqueStrings(state.worldState.doneWorldStateActivityInstances);
}
