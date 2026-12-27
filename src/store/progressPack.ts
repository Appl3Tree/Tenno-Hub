// Progress pack schemas, default state factory, and import/merge logic.

import { z } from "zod";
import type { PageKey, UserStateV2, WorldStateCategoryKey } from "../domain/models/userState";
import { SEED_INVENTORY, SEED_MASTERY, SEED_MISSIONS, SEED_SYNDICATES } from "../domain/seed";
import { nowIso } from "./storeUtils";
import { makeDefaultResetChecklistState, ensureResetChecklistState } from "./resetChecklist";
import { normalizeArcaneRankMap } from "../domain/logic/arcaneInventory";
import { PR } from "../domain/ids/prereqIds";
import { migratePrereqCompletionAliases } from "./prereqCompletionMigration";
import { migrateStarChartNodeCompletionAliases, normalizeWorldStateProgress } from "./migrations";
import { assertAccountMerge, getAccountIdentity } from "./accountIdentity";
import { reconcileSyndicateRows } from "../domain/account/standingReconciliation";
import { reconcilePackedRanks } from "./inventoryQuantities";
import { projectWeeklyInitiativeRecord } from "../domain/account/weeklyInitiativeSnapshot";
import { isFoundryItemId, normalizeFoundryCounts } from "../domain/items/foundryInventory";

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

const CustomRivenStatSchema = z.object({
    stat: z.string().min(1).max(128),
    value: z.number().finite(),
});

const CustomRivenAttributeSchema = z.object({
    tag: z.string().min(1).max(128),
    roll: z.number().finite(),
    polarity: z.enum(["positive", "negative"]),
});

const CustomRivenSchema = z.object({
    id: z.string().min(1).max(256),
    name: z.string().min(1).max(256),
    sourceWeaponUniqueName: z.string().max(512).optional(),
    sourceUniqueName: z.string().max(512).optional(),
    sourceWeaponName: z.string().max(256).default("Unknown weapon"),
    sourceWeaponDisposition: z.number().finite().default(1.2),
    familyKey: z.string().max(256).default(""),
    polarity: z.string().max(64).default(""),
    drain: z.number().int().min(0).max(64).default(18),
    stats: z.array(CustomRivenStatSchema).max(8).default([]),
    createdAtIso: z.string().max(64).default(() => nowIso()),
    updatedAtIso: z.string().max(64).default(() => nowIso()),
    importSource: z.literal("alecaframe").optional(),
    importStatus: z.enum(["ready", "rank-unknown", "weapon-unknown", "unsupported-stat"]).optional(),
    sourceRank: z.number().int().min(0).max(20).nullable().optional(),
    masteryRankRequired: z.number().int().min(0).max(60).nullable().optional(),
    rerolls: z.number().int().min(0).max(1_000_000).nullable().optional(),
    sourceAttributes: z.array(CustomRivenAttributeSchema).max(8).optional(),
}).refine(
    (entry) => typeof entry.sourceWeaponUniqueName === "string" || typeof entry.sourceUniqueName === "string",
    { message: "Custom Riven requires sourceWeaponUniqueName or sourceUniqueName." },
).transform(({ sourceUniqueName, sourceWeaponUniqueName, ...rest }) => ({
    ...rest,
    sourceWeaponUniqueName: sourceWeaponUniqueName ?? sourceUniqueName ?? "",
}));

const InventorySchema = z.object({
    credits: z.number().int().min(0),
    platinum: z.number().int().min(0),
    counts: z.record(z.string().max(512), z.number().nonnegative()),
    quantitySources: z.record(z.string().max(512), z.enum(["profile", "alecaframe", "manual"])).optional(),
    foundryCounts: z.record(z.string().refine(isFoundryItemId), z.number().int().positive())
        .transform(counts => normalizeFoundryCounts(counts) ?? {}).optional(),
    modRanks: z.record(z.string().max(512), z.number().int().nonnegative()).optional(),
    modRankCounts: z.record(z.string().max(512), z.record(z.string().max(16), z.number().int().nonnegative())).optional(),
    modUnknownRankCounts: z.record(z.string().max(512), z.number().int().nonnegative()).optional(),
    arcaneRanks: z.record(z.string().max(512), z.record(z.string().max(16), z.number().int().nonnegative())).optional(),
    arcaneRankCounts: z.record(z.string().max(512), z.record(z.string().max(16), z.number().int().nonnegative())).optional(),
    arcaneUnknownRankCounts: z.record(z.string().max(512), z.number().int().nonnegative()).optional(),
    customRivens: z.array(CustomRivenSchema).max(5_000).optional(),
    alecaFrameUnresolvedRecords: z.array(z.object({
        path: z.string().startsWith("/Lotus/").max(512),
        kind: z.enum(["item", "upgrade"]),
        sourceSections: z.array(z.string().max(256)).max(64),
        quantity: z.number().int().nonnegative().max(100_000_000),
        rankCounts: z.record(z.string().max(16), z.number().int().nonnegative()).optional(),
        rankCountsComplete: z.boolean().optional(),
        reason: z.string().max(256),
    })).max(100_000).optional(),
});

const AlecaFrameProgressSchema = z.object({
    importedAtIso: z.string().max(64),
    weeklyGuildVaultBonusInfo: z.array(z.record(z.string(), z.unknown())).max(100),
}).refine((snapshot) => (JSON.stringify(snapshot.weeklyGuildVaultBonusInfo) ?? "[]").length <= 500_000, {
    message: "AlecaFrame Weekly Initiative data exceeds the supported size limit.",
}).transform(snapshot => ({
    ...snapshot,
    weeklyGuildVaultBonusInfo: snapshot.weeklyGuildVaultBonusInfo.map(projectWeeklyInitiativeRecord).filter(entry => entry !== undefined),
}));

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
        harvestable: z.boolean().optional(), titleType: z.string().optional(), statisticsGuildName: z.string().optional(),
        presetName: z.string().max(128).optional(),
        xpCacheExpiryDate: z.string().datetime({ offset: true }).optional(),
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
        configurationIndex: z.number().int().nonnegative().optional(),
        slotPolarities: z.array(z.object({ slot: z.number().int().min(0).max(11),
            polarity: z.enum(["madurai", "vazarin", "naramon", "zenurik", "omni"]) })).max(12).optional(),
        focusLens: z.string().regex(/^\/Lotus\/[^\s]+$/).optional(),
        features: z.number().int().nonnegative().optional(),
        infestationDate: z.string().datetime({ offset: true }).optional(),
        skillTree: z.string().max(512).optional(),
    })).optional(),
    heavyEquipped: z.object({
        slot: z.literal("heavy"),
        itemType: z.string().regex(/^\/Lotus\/[^\s]+$/),
        xp: z.number().int().nonnegative().optional(),
        polarized: z.number().int().nonnegative().optional(),
        configurationIndex: z.number().int().nonnegative().optional(),
        slotPolarities: z.array(z.object({ slot: z.number().int().min(0).max(11),
            polarity: z.enum(["madurai", "vazarin", "naramon", "zenurik", "omni"]) })).max(12).optional(),
        focusLens: z.string().regex(/^\/Lotus\/[^\s]+$/).optional(),
        features: z.number().int().nonnegative().optional(),
        skillTree: z.string().max(512).optional(),
    }).optional(),
    statisticsPresent: z.array(z.enum(["totals", "equipment", "enemies", "scans", "abilities", "missions", "pvp", "races"])).optional(),
    statistics: z.object({
        totals: numericMap, equipment: statisticRows, enemies: statisticRows, scans: statisticRows,
        abilities: statisticRows, missions: statisticRows, pvp: statisticRows, races: statisticRows
    }).optional()
});

const SyndicateNextRankUpSchema = z.object({
    standingRequired: z.number().finite().optional(),
    credits: z.number().finite().optional(),
    platinum: z.number().finite().optional(),
    items: z.array(z.object({
        key: z.string().min(1).max(256),
        count: z.number().int().nonnegative(),
        label: z.string().max(256).optional(),
    })).max(64).optional(),
});

const SyndicateStateSchema = z.object({
    id: z.string().min(1).max(128),
    name: z.string().max(256).default(""),
    rank: z.number().int().min(-10).max(50).default(0),
    standing: z.number().finite().optional(),
    standingKnown: z.boolean().optional(),
    standingSource: z.enum(["manual", "profile-coordinate", "wiki-coordinate", "rankless-wiki"]).optional(),
    previousStanding: z.object({
        rank: z.number().int().min(-10).max(50),
        amount: z.number().finite(),
    }).optional(),
    rawStanding: z.number().finite().optional(),
    standingCap: z.number().finite().optional(),
    rankLabel: z.string().max(128).optional(),
    dailyCap: z.number().finite().optional(),
    pledged: z.boolean().optional(),
    initiated: z.boolean().nullable().optional(),
    nextRankUp: SyndicateNextRankUpSchema.optional(),
});

const DailyTaskItemSchema = z.object({
    id: z.string().min(1).max(256),
    dateYmd: z.string().min(1).max(32),
    label: z.string().min(1).max(512),
    syndicate: z.string().max(128).optional(),
    details: z.string().max(1_024).optional(),
    isDone: z.boolean().default(false),
});

const DailyTasksSchema = z.union([
    z.array(DailyTaskItemSchema).max(5_000),
    z.record(z.string().max(256), DailyTaskItemSchema)
        .refine((rec) => Object.keys(rec).length <= 5_000, { message: "Too many daily tasks." })
        .transform((rec) => Object.values(rec)),
]);

const ResetChecklistSchema = z.object({
    primaryDailyResetKey: z.string().max(128).optional(),
    secondaryDailyResetKey: z.string().max(128).optional(),
    weeklyMondayResetKey: z.string().max(128).optional(),
    weeklyFridayResetKey: z.string().max(128).optional(),
    dailyResetKey: z.string().max(128).optional(),
    weeklyResetKey: z.string().max(128).optional(),
    completedPrimaryDailyTaskIds: z.array(z.string().max(256)).max(1_000).optional(),
    completedSecondaryDailyTaskIds: z.array(z.string().max(256)).max(1_000).optional(),
    completedWeeklyMondayTaskIds: z.array(z.string().max(256)).max(1_000).optional(),
    completedWeeklyFridayTaskIds: z.array(z.string().max(256)).max(1_000).optional(),
    completedDailyTaskIds: z.array(z.string().max(256)).max(1_000).optional(),
    completedWeeklyTaskIds: z.array(z.string().max(256)).max(1_000).optional(),
    timeMode: z.enum(["utc", "local"]).optional(),
});

const GoalSchema = z.object({
    id: z.string().min(1).max(256),
    type: z.enum(["item", "mod", "arcane"]).default("item"),
    catalogId: z.string().min(1).max(512).optional(),
    itemId: z.string().min(1).max(512).optional(),
    qty: z.number().int().positive().max(1_000_000).default(1),
    note: z.string().max(2_048).optional(),
    isActive: z.boolean().default(true),
    priority: z.number().int().min(0).max(1_000_000).optional(),
    completedComponents: z.record(z.string().max(256), z.boolean()).optional(),
    createdAtIso: z.string().max(64).default(() => nowIso()),
    updatedAtIso: z.string().max(64).default(() => nowIso()),
}).refine(
    (entry) => Boolean(entry.catalogId || entry.itemId),
    { message: "Goal requires catalogId or itemId." },
).transform(({ itemId, catalogId, ...rest }) => ({
    ...rest,
    catalogId: (catalogId ?? itemId)!,
}));

const MasterySchema = z.object({
    xpByItem: z.record(z.string().max(512), z.number().nonnegative()).default({}),
    mastered: z.record(z.string().max(512), z.boolean()).default({}),
    overLevelMastered: z.record(z.string().max(512), z.boolean()).default({}),
});

const MissionsSchema = z.object({
    completesByTag: z.record(z.string().max(256), z.number().int().nonnegative()).default({}),
    nodeCompleted: z.record(z.string().max(256), z.boolean()).optional(),
    steelPathNodeCompleted: z.record(z.string().max(256), z.boolean()).optional(),
});

const ChallengesSchema = z.object({
    progress: z.record(z.string().max(512), z.number().int().nonnegative()).default({}),
    completed: z.record(z.string().max(512), z.boolean()).default({}),
});

const IntrinsicsSchema = z.object({
    railjack: z.record(z.string().max(128), z.number().int().min(0).max(10)).default({}),
    duviri: z.record(z.string().max(128), z.number().int().min(0).max(10)).default({}),
});

const SavedBuildTargetConfigSchema = z.object({
    enabled: z.boolean(),
    faction: z.string().max(128),
    headshotRatePercent: z.number().finite().optional(),
    enemyProfileId: z.string().max(256).optional(),
    isEximus: z.boolean().optional(),
    bossBlastStackCap: z.boolean().optional(),
    punctureVipStackCap: z.boolean().optional(),
    isSteelPath: z.boolean().optional(),
    useCustomStats: z.boolean(),
    baseStats: z.object({
        health: z.number().finite(),
        shields: z.number().finite(),
        overguard: z.number().finite(),
        armor: z.number().finite(),
    }),
    scaleByLevel: z.boolean(),
    scalingFaction: z.string().max(128),
    baseLevel: z.number().finite(),
    currentLevel: z.number().finite(),
    toxinBypassesShields: z.boolean(),
    enemyShieldGateHitMode: z.enum(["body", "weakspot", "blockedArea"]).optional(),
    nearbyEnemyCount: z.number().finite().optional(),
    nearbyGasOuterEnemyCount: z.number().finite().optional(),
    nearbyBlastEnemyCount: z.number().finite().optional(),
    nearbySwipeTargetCount: z.number().finite().optional(),
    nearbyVulcanBlitzEnemyCount: z.number().finite().optional(),
    nearbyVulcanBlitzAverageDistanceMeters: z.number().finite().optional(),
    nearbyAcidShellsEnemyCount: z.number().finite().optional(),
    nearbyAcidShellsAverageDistanceMeters: z.number().finite().optional(),
    nearbyThermomagneticShellsEnemyCount: z.number().finite().optional(),
    nearbyThermomagneticShellsAverageDistanceMeters: z.number().finite().optional(),
    nearbyCombustionBeamEnemyCount: z.number().finite().optional(),
    nearbyCombustionBeamAverageDistanceMeters: z.number().finite().optional(),
    statusImmunities: z.array(z.string().max(64)).max(32).default([]),
});

const SavedBuildPlannerConfigSchema = z.object({
    goal: z.string().max(64).optional(),
    conditionalMode: z.enum(["initial", "realistic", "fullyStacked", "custom"]).optional(),
    externalConditionalStacks: z.number().finite().optional(),
    externalStatusTypeCount: z.number().finite().optional(),
    externalVigilanteSetModCount: z.number().finite().optional(),
    externalGladiatorSetModCount: z.number().finite().optional(),
    externalNiraSetModCount: z.number().finite().optional(),
    strainInfectionCystsAtImpact: z.number().finite().optional(),
    dreadfulKillshotCurrentHealth: z.number().finite().optional(),
    necrophagicVigorHealthDrained: z.number().finite().optional(),
    deadlyManeuversShotsRemaining: z.number().finite().optional(),
    criticalPrecisionHeadshotProjectiles: z.number().finite().optional(),
    unseenDreadInvisibilityActive: z.boolean().optional(),
    criticalMutationPriorKills: z.number().finite().optional(),
    fluxOverdriveOscillatingStatusChancePercent: z.number().finite().optional(),
    energyChannelEnergySpent: z.number().finite().optional(),
    avengingTruthIncomingDamageBlocked: z.number().finite().optional(),
    battacorAltFireChargeCount: z.number().finite().optional(),
    sentientBarrageNextDischargeReady: z.boolean().optional(),
    externalStatusTypes: z.array(z.string().max(64)).max(32).optional(),
    targetStartsWithHeat: z.boolean().optional(),
    externalHeatElementalDamageBonusPercent: z.number().finite().optional(),
    externalHeatFactionDamageBonusPercent: z.number().finite().optional(),
    playerSlidingAtImpact: z.boolean().optional(),
    meleeComboMultiplier: z.number().finite().optional(),
    tennokaiRegularHitsBetweenHeavy: z.number().finite().optional(),
    tennokaiBlockedHitsBetweenHeavy: z.number().finite().optional(),
    staticDischargeStartingOrder: z.enum(["spinThenOverhead", "overheadThenSpin"]).optional(),
    staticDischargeFirstAnimationSeconds: z.number().finite().optional(),
    phantasmaChargeAmmo: z.number().finite().optional(),
    targetDistanceMeters: z.number().finite().optional(),
    attackFalloffDistanceMeters: z.number().finite().optional(),
    targetRadiusMeters: z.number().finite().optional(),
    overpressuredRoundsSpreadMinimumDegrees: z.number().finite().optional(),
    overpressuredRoundsSpreadMaximumDegrees: z.number().finite().optional(),
    meleeAverageComboDamageMultiplier: z.number().finite().optional(),
    meleeBaseComboLengthSeconds: z.number().finite().optional(),
    warframeArmor: z.number().finite().optional(),
    warframeMaxEnergy: z.number().finite().optional(),
    warframeEnergyPercent: z.number().finite().optional(),
    attackIndex: z.number().int().min(0).max(32).optional(),
    attackName: z.string().max(256).optional(),
    target: SavedBuildTargetConfigSchema.optional(),
    optimizerOptions: z.object({
        allowNonMax: z.boolean().optional(),
        onlyOwned: z.boolean().optional(),
        allowCatalyst: z.boolean().optional(),
        allowForma: z.boolean().optional(),
        maxFormaAllowed: z.number().int().min(0).max(32).optional(),
        optimizeExilus: z.boolean().optional(),
        optimizeArcane: z.boolean().optional(),
        excludedModUniqueNames: z.array(z.string().max(512)).max(2_000).optional(),
    }).optional(),
});

const SavedBuildSchema = z.object({
    id: z.string().min(1).max(256),
    name: z.string().min(1).max(256),
    weaponUniqueName: z.string().min(1).max(512),
    weaponName: z.string().max(256),
    slotModUniqueNames: z.array(z.string().max(512)).max(16),
    slotRanks: z.array(z.number().int().min(0).max(20)).max(16).optional(),
    stanceModUniqueName: z.string().max(512).optional(),
    stanceRank: z.number().int().min(0).max(20).optional(),
    stancePol: z.string().max(64).optional(),
    slotPolarities: z.array(z.string().max(64)).max(16),
    weaponRank: z.number().int().min(0).max(40),
    hasCatalyst: z.boolean(),
    hasExilus: z.boolean(),
    exilusModUniqueName: z.string().max(512).optional(),
    exilusRank: z.number().int().min(0).max(20).optional(),
    exilusPol: z.string().max(64).optional(),
    arcane1UniqueName: z.string().max(512).optional(),
    arcane1Rank: z.number().int().min(0).max(20).optional(),
    arcane2UniqueName: z.string().max(512).optional(),
    arcane2Rank: z.number().int().min(0).max(20).optional(),
    valenceBonusPct: z.number().finite().optional(),
    valenceElement: z.string().max(64).optional(),
    optimizeValenceElement: z.boolean().optional(),
    incarnonUnlockedTier: z.number().int().min(0).max(10).optional(),
    incarnonSelectedOptionsByTier: z.record(z.string().max(16), z.string().max(256)).optional(),
    optimizeIncarnonSelections: z.boolean().optional(),
    plannerConfig: SavedBuildPlannerConfigSchema.optional(),
    createdAt: z.string().max(64),
});

const ModBuilderSchema = z.object({
    savedBuilds: z.array(SavedBuildSchema).max(500).default([]),
    ownedModNames: z.array(z.string().max(256)).max(10_000).default([]),
});

export const ProgressPackSchemaV2 = z.object({
    meta: z.object({
        schemaVersion: z.union([z.literal(1), z.literal(2)]).transform((): 2 => 2),
        createdAtIso: z.string().max(128),
        updatedAtIso: z.string().max(128),
    }),
    player: z.object({
        platform: PlatformSchema.optional(),
        accountId: z.string().max(256).optional(),
        displayName: z.string().max(256).optional(),
        masteryRank: z.number().nullable().optional(),
        clanName: z.string().max(256).optional(),
        clanTier: z.number().optional(),
        clanClass: z.number().optional(),
        clanXp: z.number().optional(),
    }).optional(),
    ui: z.object({
        activePage: z.string().max(64),
        expandedGoalNodes: z.record(z.string().max(512), z.boolean()).optional(),
        hiddenWorldStateCategories: z.array(z.string().max(64)).max(32).optional(),
    }).optional(),
    prereqs: z.object({
        completed: z.record(z.string().max(256), z.boolean()),
    }).optional(),
    inventory: InventorySchema.optional(),
    alecaFrameProgress: AlecaFrameProgressSchema.optional(),
    accountObservations: AccountObservationsSchema.optional(),
    vendorAcquisitionEvidence: z.record(z.string().max(512), z.boolean()).optional(),
    vendorEvidenceMigrated: z.boolean().optional(),
    progressExtras: z.record(z.string().max(256), z.string().max(500_000))
        .refine((rec) => Object.keys(rec).length <= 256, { message: "Too many progressExtras keys." })
        .optional(),
    syndicates: z.array(SyndicateStateSchema).max(256).optional(),
    dailyTasks: DailyTasksSchema.optional(),
    resetChecklist: ResetChecklistSchema.optional(),
    goals: z.array(GoalSchema).max(5_000).optional(),
    mastery: MasterySchema.optional(),
    missions: MissionsSchema.optional(),
    challenges: ChallengesSchema.optional(),
    intrinsics: IntrinsicsSchema.optional(),
    worldState: z.object({
        doneInvasions: z.array(z.string().max(256)).max(10_000).default([]),
        doneNightwaveChallenges: z.array(z.string().max(256)).max(10_000).optional(),
        doneEvents: z.array(z.string().max(256)).max(10_000).optional(),
        doneEventInstances: z.array(z.string().max(256)).max(10_000).optional(),
        doneWorldStateActivityInstances: z.array(z.string().max(256)).max(10_000).optional(),
    }).optional(),
    modBuilder: ModBuilderSchema.optional(),
});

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

export function mergeProgressPackIntoState(current: UserStateV2, incoming: Partial<z.infer<typeof ProgressPackSchemaV2>>): UserStateV2 {
    // A fresh, untouched state has no account progress to contaminate. Legacy
    // identity-less data can otherwise only be restored through full replacement.
    const withoutMetaOrUi = (state: UserStateV2) => JSON.stringify({ ...state, meta: undefined, ui: undefined });
    const pristine = !getAccountIdentity(current) && withoutMetaOrUi(current) === withoutMetaOrUi(makeDefaultState());
    assertAccountMerge(current, incoming, !pristine);
    return applyProgressPack(current, incoming);
}

function applyProgressPack(current: UserStateV2, incoming: Partial<z.infer<typeof ProgressPackSchemaV2>>): UserStateV2 {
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
        // A supplied queue is a snapshot, including an explicitly cleared queue.
        const foundryCounts = incoming.inventory.foundryCounts ?? next.inventory.foundryCounts;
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
            ...(foundryCounts !== undefined ? { foundryCounts } : {}),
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
        next.resetChecklist = incoming.resetChecklist as UserStateV2["resetChecklist"];
    }

    if (incoming.goals !== undefined) {
        next.goals = incoming.goals as UserStateV2["goals"];
    }

    if (incoming.mastery !== undefined) {
        next.mastery = incoming.mastery;
    }

    if (incoming.missions !== undefined) {
        next.missions = {
            ...incoming.missions,
            ...(incoming.missions.nodeCompleted
                ? { nodeCompleted: migrateStarChartNodeCompletionAliases(incoming.missions.nodeCompleted) }
                : {}),
            ...(incoming.missions.steelPathNodeCompleted
                ? { steelPathNodeCompleted: migrateStarChartNodeCompletionAliases(incoming.missions.steelPathNodeCompleted) }
                : {}),
        };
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
                ? (incoming.modBuilder.savedBuilds as unknown as NonNullable<UserStateV2["modBuilder"]>["savedBuilds"])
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
