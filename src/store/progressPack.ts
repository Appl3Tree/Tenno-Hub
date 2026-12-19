// Progress pack schemas, default state factory, and import/merge logic.

import { z } from "zod";
import type { PageKey, UserStateV2, WorldStateCategoryKey } from "../domain/models/userState";
import { SEED_INVENTORY, SEED_MASTERY, SEED_MISSIONS, SEED_SYNDICATES } from "../domain/seed";
import { nowIso } from "./storeUtils";
import { makeDefaultResetChecklistState, ensureResetChecklistState } from "./resetChecklist";
import { normalizeArcaneRankMap } from "../domain/logic/arcaneInventory";
import { PR } from "../domain/ids/prereqIds";
import { migratePrereqCompletionAliases } from "./prereqCompletionMigration";
import { normalizeWorldStateProgress } from "./migrations";
import { assertAccountMerge, getAccountIdentity } from "./accountIdentity";
import { reconcileSyndicateRows } from "../domain/account/standingReconciliation";
import { reconcilePackedRanks } from "./inventoryQuantities";

export function makeDefaultState(): UserStateV2 {
    const iso = nowIso();
    return {
        meta: {
            schemaVersion: 2,
            createdAtIso: iso,
            updatedAtIso: iso
        },
        player: {
            platform: "PC",
            accountId: "",
            displayName: "",
            masteryRank: null,
            clanName: undefined,
            clanTier: undefined,
            clanClass: undefined,
            clanXp: undefined
        },
        ui: {
            activePage: "dashboard",
            expandedGoalNodes: {}
        },
        prereqs: {
            completed: {}
        },
        inventory: SEED_INVENTORY,
        syndicates: SEED_SYNDICATES,
        dailyTasks: [],
        resetChecklist: makeDefaultResetChecklistState(),
        goals: [],
        mastery: SEED_MASTERY,
        missions: SEED_MISSIONS
    };
}

const PlatformSchema = z.enum(["PC", "PlayStation", "Xbox", "Switch", "Mobile", "Android"]);

const InventorySchema = z.object({
    credits: z.number().int().min(0),
    platinum: z.number().int().min(0),
    counts: z.record(z.string(), z.number().nonnegative()),
    quantitySources: z.record(z.string(), z.enum(["profile", "alecaframe", "manual"])).optional(),
    modRanks: z.record(z.string(), z.number().int().nonnegative()).optional(),
    modRankCounts: z.record(z.string(), z.record(z.string(), z.number().int().nonnegative())).optional(),
    modUnknownRankCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
    arcaneRanks: z.record(z.string(), z.record(z.string(), z.number().int().nonnegative())).optional(),
    arcaneRankCounts: z.record(z.string(), z.record(z.string(), z.number().int().nonnegative())).optional(),
    arcaneUnknownRankCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
    customRivens: z.array(z.any()).optional(),
    alecaFrameUnresolvedRecords: z.array(z.object({
        path: z.string().startsWith("/Lotus/").max(512),
        kind: z.enum(["item", "upgrade"]),
        sourceSections: z.array(z.string().max(256)).max(64),
        quantity: z.number().int().nonnegative().max(100_000_000),
        rankCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
        rankCountsComplete: z.boolean().optional(),
        reason: z.string().max(256),
    })).max(100_000).optional(),
});

const AlecaFrameProgressSchema = z.object({
    importedAtIso: z.string().max(64),
    weeklyGuildVaultBonusInfo: z.array(z.record(z.string(), z.unknown())).max(100),
}).refine((snapshot) => (JSON.stringify(snapshot.weeklyGuildVaultBonusInfo) ?? "[]").length <= 500_000, {
    message: "AlecaFrame Weekly Initiative data exceeds the supported size limit.",
});

const integerMap = z.record(z.string(), z.number().int());
const numericMap = z.record(z.string(), z.number());
const statisticRow = z.object({ type: z.string(), values: numericMap });
const statisticRows = z.array(statisticRow).max(100_000);
const AccountObservationsSchema = z.object({
    source: z.enum(["warframe-profile", "warframestat", "alecaframe"]),
    importedAt: z.string().datetime({ offset: true }),
    provenance: z.record(z.string(), z.object({
        source: z.enum(["warframe-profile", "warframestat", "alecaframe", "unknown"]),
        importedAt: z.string().datetime({ offset: true }).optional(),
    })).optional(),
    accountId: z.string().optional(),
    focusSchool: z.enum(["AP_ATTACK", "AP_DEFENSE", "AP_POWER", "AP_TACTIC", "AP_WARD"]).optional(),
    metadata: z.object({
        createdAt: z.string().datetime({ offset: true }).optional(),
        allianceId: z.string().min(1).nullable().optional(),
        unlockedOperator: z.boolean().optional(), unlockedAlignment: z.boolean().optional(),
        alignmentValue: z.number().optional(), wisdom: z.number().int().optional(),
        guildId: z.string().optional(), platformNames: z.array(z.string()).max(1000).optional(),
        deathMarks: z.array(z.string()).max(1000).optional(), deathSquadable: z.boolean().optional(),
        harvestable: z.boolean().optional(), titleType: z.string().optional(), statisticsGuildName: z.string().optional()
    }).optional(),
    affiliations: z.array(z.object({
        tag: z.string(), syndicateId: z.string().optional(), rank: z.number().int().optional(),
        rawStanding: z.number().int().optional(), kind: z.enum(["syndicate", "nightwave", "unknown"])
    })).max(100_000).optional(),
    dailyAllowances: integerMap.optional(),
    dailyAllowancesImportedAt: z.record(z.string(), z.string().datetime({ offset: true })).optional(),
    missions: z.array(z.object({
        tag: z.string(), completes: z.number().int().optional(), tier: z.number().int().optional()
    })).max(100_000).optional(),
    challenges: z.array(z.object({
        name: z.string(), id: z.string().optional(), progress: z.number().int().optional(), completed: z.boolean().optional()
    })).max(100_000).optional(),
    intrinsicPools: integerMap.optional(),
    equipped: z.array(z.object({
        slot: z.enum(["suit", "primary", "secondary", "melee"]),
        itemType: z.string().regex(/^\/Lotus\/[^\s]+$/),
        xp: z.number().int().nonnegative().optional(),
        polarized: z.number().int().nonnegative().optional(),
        configurationIndex: z.number().int().min(0).max(2).optional(),
        slotPolarities: z.array(z.object({ slot: z.number().int().min(0).max(11),
            polarity: z.enum(["madurai", "vazarin", "naramon", "zenurik", "omni"]) })).max(12).optional(),
        focusLens: z.string().regex(/^\/Lotus\/[^\s]+$/).optional(),
    })).optional(),
    statisticsPresent: z.array(z.enum(["totals", "equipment", "enemies", "scans", "abilities", "missions", "pvp", "races"])).optional(),
    statistics: z.object({
        totals: numericMap, equipment: statisticRows, enemies: statisticRows, scans: statisticRows,
        abilities: statisticRows, missions: statisticRows, pvp: statisticRows, races: statisticRows
    }).optional()
});

export const ProgressPackSchemaV2 = z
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
                platform: PlatformSchema.optional(),
                accountId: z.string().optional(),
                displayName: z.string().optional(),
                masteryRank: z.number().nullable().optional(),
                clanName: z.string().optional(),
                clanTier: z.number().optional(),
                clanClass: z.number().optional(),
                clanXp: z.number().optional()
            })
            .passthrough()
            .optional(),
        ui: z
            .object({
                activePage: z.string()
            })
            .passthrough()
            .optional(),
        prereqs: z
            .object({
                completed: z.record(z.string(), z.boolean())
            })
            .passthrough()
            .optional(),
        inventory: InventorySchema.optional(),
        alecaFrameProgress: AlecaFrameProgressSchema.optional(),
        accountObservations: AccountObservationsSchema.optional(),
        vendorAcquisitionEvidence: z.record(z.string(), z.boolean()).optional(),
        vendorEvidenceMigrated: z.boolean().optional(),
        progressExtras: z.record(z.string(), z.string()).optional(),
        syndicates: z.any().optional(),
        dailyTasks: z.any().optional(),
        resetChecklist: z.any().optional(),
        goals: z.any().optional(),
        mastery: z.any().optional(),
        missions: z.any().optional(),
        challenges: z.any().optional(),
        intrinsics: z.any().optional(),
        worldState: z.object({
            doneInvasions: z.array(z.string()).default([]),
            doneNightwaveChallenges: z.array(z.string()).optional(),
            doneEvents: z.array(z.string()).optional(),
            doneEventInstances: z.array(z.string()).optional(),
            doneWorldStateActivityInstances: z.array(z.string()).optional(),
        }).passthrough().optional(),
        modBuilder: z.any().optional()
    })
    .passthrough();

export function ensureGoalsArray(state: UserStateV2): void {
    if (!state || typeof state !== "object") return;
    if (!Array.isArray(state.goals)) state.goals = [];
}

export function ensureUiExpansion(state: UserStateV2): void {
    if (!state || typeof state !== "object") return;
    if (!state.ui || typeof state.ui !== "object") state.ui = { activePage: "dashboard", expandedGoalNodes: {} };
    if (!state.ui.expandedGoalNodes || typeof state.ui.expandedGoalNodes !== "object") {
        state.ui.expandedGoalNodes = {};
    }
}

function normalizeArcaneRanksMap(value: unknown): Record<string, Record<string, number>> {
    if (!value || typeof value !== "object") return {};
    const normalized: Record<string, Record<string, number>> = {};
    for (const [path, byRank] of Object.entries(value as Record<string, unknown>)) {
        normalized[path] = normalizeArcaneRankMap(
            byRank && typeof byRank === "object" ? (byRank as Record<string, number>) : {},
        );
    }
    return normalized;
}

export function mergeProgressPackIntoState(current: UserStateV2, incoming: z.infer<typeof ProgressPackSchemaV2>): UserStateV2 {
    // A fresh, untouched state has no account progress to contaminate. Legacy
    // identity-less data can otherwise only be restored through full replacement.
    const withoutMeta = (state: UserStateV2) => JSON.stringify({ ...state, meta: undefined });
    const pristine = !getAccountIdentity(current) && withoutMeta(current) === withoutMeta(makeDefaultState());
    assertAccountMerge(current, incoming, !pristine);
    return applyProgressPack(current, incoming);
}

function applyProgressPack(current: UserStateV2, incoming: z.infer<typeof ProgressPackSchemaV2>): UserStateV2 {
    const next: UserStateV2 = {
        ...current,
        meta: {
            ...current.meta,
            updatedAtIso: nowIso()
        }
    };

    if (incoming.player) {
        next.player = {
            ...next.player,
            ...incoming.player
        };
    }

    if (incoming.ui) {
        // "systems" was renamed to "handbook" in Phase 4.
        const rawPage =
            incoming.ui.activePage === "systems"
                ? "handbook"
                : incoming.ui.activePage === "relics"
                    ? "relic_planner"
                    : incoming.ui.activePage;
        next.ui = {
            activePage: (rawPage as PageKey) ?? next.ui.activePage,
            expandedGoalNodes: {
                ...next.ui.expandedGoalNodes,
                        ...((incoming.ui.expandedGoalNodes as Record<string, boolean> | undefined) ?? {})
            },
            hiddenWorldStateCategories: Array.isArray(incoming.ui.hiddenWorldStateCategories)
                ? ([...incoming.ui.hiddenWorldStateCategories] as WorldStateCategoryKey[])
                : next.ui.hiddenWorldStateCategories
        };
    }

    if (incoming.prereqs?.completed && typeof incoming.prereqs.completed === "object") {
        next.prereqs = {
            ...next.prereqs,
            completed: {
                ...next.prereqs.completed,
                ...migratePrereqCompletionAliases(incoming.prereqs.completed)
            }
        };
    }

    next.prereqs.completed = migratePrereqCompletionAliases(next.prereqs.completed);

    if (next.prereqs.completed[PR.VORS_PRIZE] === true) {
        next.prereqs.completed[PR.AWAKENING] = true;
    }

    if (incoming.inventory) {
        const quantitySources = { ...(next.inventory.quantitySources ?? {}) };
        for (const key of Object.keys(incoming.inventory.counts ?? {})) {
            const source = incoming.inventory.quantitySources?.[key];
            if (source === "profile" || source === "alecaframe" || source === "manual") quantitySources[key] = source;
            else delete quantitySources[key];
        }
        next.inventory = {
            credits:
                typeof incoming.inventory.credits === "number"
                    ? Math.max(0, Math.floor(incoming.inventory.credits))
                    : next.inventory.credits,
            platinum:
                typeof incoming.inventory.platinum === "number"
                    ? Math.max(0, Math.floor(incoming.inventory.platinum))
                    : next.inventory.platinum,
            counts: {
                ...next.inventory.counts,
                ...(incoming.inventory.counts ?? {})
            },
            quantitySources,
            modRanks: {
                ...(next.inventory.modRanks ?? {}),
                ...(incoming.inventory.modRanks ?? {})
            },
            modRankCounts: {
                ...(next.inventory.modRankCounts ?? {}),
                ...(incoming.inventory.modRankCounts ?? {})
            },
            modUnknownRankCounts: {
                ...(next.inventory.modUnknownRankCounts ?? {}),
                ...(incoming.inventory.modUnknownRankCounts ?? {})
            },
            arcaneRanks: {
                ...normalizeArcaneRanksMap(next.inventory.arcaneRanks ?? {}),
                ...normalizeArcaneRanksMap(incoming.inventory.arcaneRanks ?? {})
            },
            arcaneRankCounts: {
                ...(next.inventory.arcaneRankCounts ?? {}),
                ...(incoming.inventory.arcaneRankCounts ?? {})
            },
            arcaneUnknownRankCounts: {
                ...(next.inventory.arcaneUnknownRankCounts ?? {}),
                ...(incoming.inventory.arcaneUnknownRankCounts ?? {})
            },
            customRivens: Array.isArray(incoming.inventory.customRivens)
                ? incoming.inventory.customRivens
                : next.inventory.customRivens ?? [],
            alecaFrameUnresolvedRecords: Array.isArray(incoming.inventory.alecaFrameUnresolvedRecords)
                ? incoming.inventory.alecaFrameUnresolvedRecords
                : next.inventory.alecaFrameUnresolvedRecords ?? [],
        };
        reconcilePackedRanks(next.inventory, incoming.inventory);
    }

    if (incoming.alecaFrameProgress) {
        next.alecaFrameProgress = {
            importedAtIso: incoming.alecaFrameProgress.importedAtIso,
            weeklyGuildVaultBonusInfo: incoming.alecaFrameProgress.weeklyGuildVaultBonusInfo,
        };
    }
    if (incoming.accountObservations) {
        next.accountObservations = incoming.accountObservations;
    }
    if (incoming.vendorAcquisitionEvidence) next.vendorAcquisitionEvidence = incoming.vendorAcquisitionEvidence;
    if (incoming.vendorEvidenceMigrated !== undefined) next.vendorEvidenceMigrated = incoming.vendorEvidenceMigrated;

    if (Array.isArray(incoming.syndicates)) {
        next.syndicates = reconcileSyndicateRows(incoming.syndicates, next.syndicates);
    }

    if (incoming.dailyTasks !== undefined) {
        next.dailyTasks = incoming.dailyTasks;
    }

    if (incoming.resetChecklist !== undefined) {
        next.resetChecklist = incoming.resetChecklist;
    }

    if (incoming.goals !== undefined) {
        next.goals = incoming.goals;
    }

    if (incoming.mastery !== undefined) {
        next.mastery = incoming.mastery;
    }

    if (incoming.missions !== undefined) {
        next.missions = incoming.missions;
    }

    if (incoming.progressExtras !== undefined) next.progressExtras = incoming.progressExtras;

    if (incoming.challenges !== undefined) {
        next.challenges = incoming.challenges;
    }

    if (incoming.intrinsics !== undefined) {
        next.intrinsics = incoming.intrinsics;
    }

    if (incoming.worldState !== undefined) {
        next.worldState = incoming.worldState;
    }

    if (incoming.modBuilder !== undefined) {
        next.modBuilder = {
            savedBuilds: Array.isArray(incoming.modBuilder.savedBuilds)
                ? incoming.modBuilder.savedBuilds
                : next.modBuilder?.savedBuilds ?? [],
            ownedModNames: Array.isArray(incoming.modBuilder.ownedModNames)
                ? incoming.modBuilder.ownedModNames
                : next.modBuilder?.ownedModNames ?? []
        };
    }

    ensureGoalsArray(next);
    ensureUiExpansion(next);
    ensureResetChecklistState(next);
    normalizeWorldStateProgress(next);

    return next;
}

/** Restore a pack as the complete local state, defaulting fields omitted by older packs. */
export function replaceProgressPackState(incoming: z.infer<typeof ProgressPackSchemaV2>): UserStateV2 {
    getAccountIdentity(incoming);
    const restored = applyProgressPack(makeDefaultState(), incoming);
    // A full restore preserves sparse inventory fields and exact counts from the
    // backup. The merge operation intentionally fills optional maps for partial imports.
    if (incoming.inventory) {
        restored.inventory = {
            ...incoming.inventory,
            ...(incoming.inventory.arcaneRanks === undefined ? {} : {
                arcaneRanks: normalizeArcaneRanksMap(incoming.inventory.arcaneRanks)
            })
        };
        reconcilePackedRanks(restored.inventory, incoming.inventory);
    }
    if (typeof incoming?.meta?.createdAtIso === "string") {
        restored.meta.createdAtIso = incoming.meta.createdAtIso;
    }
    restored.meta.updatedAtIso = nowIso();
    return restored;
}
