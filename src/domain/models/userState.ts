// ===== FILE: src/domain/models/userState.ts =====
import type {
    AlecaFrameProgressSnapshot,
    DailyTask,
    Inventory,
    ResetChecklistState,
    SyndicateState
} from "../types";

export type PageKey =
    | "dashboard"
    | "account_profile"
    | "world_state"
    | "search_detail"
    | "prereqs"
    | "syndicates"
    | "goals"
    | "mastery"
    | "requirements"
    | "handbook"
    | "imports"
    | "settings"
    | "diagnostics"
    | "codex"
    | "inventory"
    | "starchart"
    | "mods"
    | "arcanes"
    | "challenges"
    | "intrinsics"
    | "build_planner"
    | "portau_solver"
    | "komi_solver"

    | "relic_planner"
    | "relics";

export interface UserMetaV2 {
    schemaVersion: 2;
    createdAtIso: string;
    updatedAtIso: string;
}

export type PlatformKey = "PC" | "PlayStation" | "Xbox" | "Switch" | "Mobile" | "Android";

export interface UserPlayerV2 {
    platform: PlatformKey;

    accountId: string;
    displayName: string;
    masteryRank: number | null;

    clanName?: string;
    clanTier?: number;
    clanClass?: number;
    clanXp?: number;
}

export type WorldStateCategoryKey =
    | "baro"
    | "varzia"
    | "sentient"
    | "alerts"
    | "invasions"
    | "nightwave"
    | "events";

export interface UserUiV2 {
    activePage: PageKey;
    expandedGoalNodes: Record<string, boolean>;
    /** Categories hidden from the notification popup and World State page. */
    hiddenWorldStateCategories?: WorldStateCategoryKey[];
}

export interface UserPrereqsV2 {
    /**
     * Sparse boolean map:
     * - missing key = false (unknown => assume not completed)
     */
    completed: Record<string, boolean>;
}

export type GoalType = "item" | "mod" | "arcane";

export interface UserGoalV1 {
    id: string;

    type: GoalType;

    /**
     * Canonical catalog id (e.g. "items:/Lotus/Types/...")
     * This must match inventory.counts keys.
     */
    catalogId: string;

    /**
     * How many the user wants.
     */
    qty: number;

    /**
     * Optional note for the goal.
     */
    note?: string;

    /**
     * Whether the goal is currently active.
     */
    isActive: boolean;

    priority?: number;

    /**
     * Per-component completion tracking.
     * Keys are step identifiers (e.g. "blueprint", "resources", "crafted").
     */
    completedComponents?: Record<string, boolean>;

    createdAtIso: string;
    updatedAtIso: string;
}

export interface UserStateV2 {
    /** Progress stored historically in separate browser keys. */
    progressExtras?: Record<string, string>;
    accountObservations?: import("../account/profileObservations").AccountObservations;
    vendorAcquisitionEvidence?: Record<string, boolean>;
    vendorEvidenceMigrated?: boolean;

    meta: UserMetaV2;
    player: UserPlayerV2;
    ui: UserUiV2;

    prereqs: UserPrereqsV2;

    inventory: Inventory;
    /** Personal progression imported from AlecaFrame, kept outside inventory counts. */
    alecaFrameProgress?: AlecaFrameProgressSnapshot;
    syndicates: SyndicateState[];
    dailyTasks: DailyTask[];
    resetChecklist: ResetChecklistState;

    goals: UserGoalV1[];

    mastery: {
        xpByItem: Record<string, number>;
        mastered: Record<string, boolean>;
        /** Manually confirmed mastery for overlevel weapons (Kuva/Tenet/Coda/Paracesis). */
        overLevelMastered: Record<string, boolean>;
    };

    missions: {
        completesByTag: Record<string, number>;
        /** Manually toggled per-node completion (boolean, by node ID). */
        nodeCompleted?: Record<string, boolean>;
        /** Steel Path per-node completion — tracked separately from normal mode. */
        steelPathNodeCompleted?: Record<string, boolean>;
    };

    challenges?: {
        /** Progress count by challenge uniqueName (e.g. "/Lotus/Types/Challenges/Find1Mod" → 1). */
        progress: Record<string, number>;
        /** Whether the challenge is marked completed. */
        completed: Record<string, boolean>;
    };

    intrinsics?: {
        /** Railjack intrinsic skill ranks. Keys are STYPE_* strings (e.g. "STYPE_PILOTING" → 5). */
        railjack: Record<string, number>;
        /** Duviri intrinsic skill ranks. Keys are STYPE_DUVIRI_* strings. */
        duviri: Record<string, number>;
    };

    worldState?: {
        /** Invasion IDs the user has marked as personally completed (i.e. they ran it). */
        doneInvasions: string[];
        /** Nightwave challenge IDs the user has marked as completed. */
        doneNightwaveChallenges?: string[];
        /** Event IDs the user has marked as personally completed. */
        doneEvents?: string[];
        /** Event occurrence keys (event ID + activation/expiry) marked personally completed. */
        doneEventInstances?: string[];
        /** Time-bounded activity occurrence keys marked personally completed. */
        doneWorldStateActivityInstances?: string[];
    };

    modBuilder?: {
        /**
         * Saved weapon builds keyed by a user-chosen name.
         * Each build stores the weapon uniqueName, slot mods, slot polarities,
         * and build configuration so it can be fully restored.
         */
        savedBuilds: SavedBuild[];
        /**
         * Mod names the user owns. When the "owned only" toggle is on,
         * the optimizer and mod picker are filtered to this set.
         * Empty = treat as "own everything" (same as toggle off).
         */
        ownedModNames: string[];
    };
}

export interface SavedBuildTargetConfig {
    enabled: boolean;
    faction: string;
    /** Player's estimated share of direct hits landing on a target head/weak point. */
    headshotRatePercent?: number;
    enemyProfileId?: string;
    isEximus?: boolean;
    /** Applies the current boss-specific four-stack Blast detonation threshold. */
    bossBlastStackCap?: boolean;
    /** Treats the target as an Overguarded VIP with a three-stack Puncture cap. */
    punctureVipStackCap?: boolean;
    isSteelPath?: boolean;
    useCustomStats: boolean;
    baseStats: { health: number; shields: number; overguard: number; armor: number };
    scaleByLevel: boolean;
    scalingFaction: string;
    baseLevel: number;
    currentLevel: number;
    toxinBypassesShields: boolean;
    /** Attack-hit behavior assumed during the enemy Shield Gate. */
    enemyShieldGateHitMode?: "body" | "weakspot" | "blockedArea";
    /** Same-profile enemies assumed to be within the 3m base Electric/Gas radius. */
    nearbyEnemyCount?: number;
    /** Same-profile enemies in the 3–6m Gas annulus, uniformly distributed by area. */
    nearbyGasOuterEnemyCount?: number;
    /** Same-profile enemies assumed to be within Blast's 5m cap/death radial. */
    nearbyBlastEnemyCount?: number;
    /** Additional same-profile Kavat targets actually hit per Swipe strike (0–4). */
    nearbySwipeTargetCount?: number;
    /** Additional same-profile neighbors for the Jat Kittag Vulcan Blitz estimate (0–20). */
    nearbyVulcanBlitzEnemyCount?: number;
    /** Mean neighbor distance for the Vulcan Blitz estimate, in meters (0–6). */
    nearbyVulcanBlitzAverageDistanceMeters?: number;
    /** Additional same-profile neighbors for the Sobek Acid Shells Burst estimate (0–20). */
    nearbyAcidShellsEnemyCount?: number;
    /** Mean neighbor distance for the Acid Shells estimate, in meters (0–15). */
    nearbyAcidShellsAverageDistanceMeters?: number;
    /** Additional same-profile neighbors for the Detron Thermagnetic Shells Burst estimate (0–20). */
    nearbyThermomagneticShellsEnemyCount?: number;
    /** Mean neighbor distance for the Thermagnetic Shells estimate, in meters (0–6). */
    nearbyThermomagneticShellsAverageDistanceMeters?: number;
    /** Additional same-profile neighbors for the Combustion Beam Burst estimate (0–20). */
    nearbyCombustionBeamEnemyCount?: number;
    /** Mean neighbor distance for the Combustion Beam estimate, in meters (0–18). */
    nearbyCombustionBeamAverageDistanceMeters?: number;
    statusImmunities: string[];
}

export interface SavedBuildPlannerConfig {
    goal?: "burst" | "scaling" | "timeToKill" | "windowDps" | "meleeDps" | "tennokaiDps" | "vileDischargeDps";
    conditionalMode?: "initial" | "realistic" | "fullyStacked" | "custom";
    externalConditionalStacks?: number;
    /** Distinct additional status types assumed active for Condition Overload (including Tau). */
    externalStatusTypeCount?: number;
    /** Additional distinct Vigilante set mods equipped outside the selected weapon (0–6). */
    externalVigilanteSetModCount?: number;
    /** Additional distinct Gladiator set mods on the Warframe outside the selected melee weapon (0–3). */
    externalGladiatorSetModCount?: number;
    /** Additional distinct Nira set mods on the Warframe outside the active melee weapon (0–2). */
    externalNiraSetModCount?: number;
    /** Active Strain Infection cysts assumed at impact for Burst only (0–8); finite and sustained scores ignore this. */
    strainInfectionCystsAtImpact?: number;
    /** Basmu Dreadful Killshot current Warframe Health snapshot for Burst only; finite and sustained scores ignore this. */
    dreadfulKillshotCurrentHealth?: number;
    /** Health drained by the assumed most recent Hema reload for Burst only; finite and sustained scores ignore this. */
    necrophagicVigorHealthDrained?: number;
    /** Deadly Maneuvers remaining shots after a dodge (0–2), used for Magnus Burst only. */
    deadlyManeuversShotsRemaining?: number;
    /** Critical Precision prior headshot projectiles (0–200), used for Tiberon Burst only. */
    criticalPrecisionHeadshotProjectiles?: number;
    /** Assume Dread is invisible for the Unseen Dread single-target Burst snapshot. */
    unseenDreadInvisibilityActive?: boolean;
    /** Prior kills for Critical Mutation's Catabolyst Primary Burst snapshot. */
    criticalMutationPriorKills?: number;
    /** Flux Overdrive's oscillating Status Chance snapshot in percent (0–100.8); Burst only. */
    fluxOverdriveOscillatingStatusChancePercent?: number;
    /** Energy spent before Energy Channel's next melee hit (0–100); manual raw Burst estimate only. */
    energyChannelEnergySpent?: number;
    /** Incoming damage blocked before Avenging Truth's Silva & Aegis Heavy Attack (manual Burst snapshot only). */
    avengingTruthIncomingDamageBlocked?: number;
    /** Battacor Alt-Fire charges assumed for direct single-target Burst (0–3). */
    battacorAltFireChargeCount?: number;
    /** Assume Sentient Barrage's full-charge next-discharge crit bonus is ready. */
    sentientBarrageNextDischargeReady?: boolean;
    /** Named external status types assumed active for Condition Overload and eligible direct-hit bonuses. */
    externalStatusTypes?: string[];
    /** Assume the target starts Heat-afflicted by another source. */
    targetStartsWithHeat?: boolean;
    /** Heat bonus percentage on the first external Heat source. */
    externalHeatElementalDamageBonusPercent?: number;
    /** Faction Damage bonus percentage on the first external Heat source. */
    externalHeatFactionDamageBonusPercent?: number;
    /** Assume Kinetic Killer's sliding-at-impact condition is active for each scored Furax attack. */
    playerSlidingAtImpact?: boolean;
    meleeComboMultiplier?: number;
    /** Editable qualifying regular hit count before each Tennokai Heavy Slam timeline event. */
    tennokaiRegularHitsBetweenHeavy?: number;
    /** Successful enemy attacks assumed blocked per Tennokai cycle (0–20). */
    tennokaiBlockedHitsBetweenHeavy?: number;
    /** Starting order for the manual Prova Static Discharge cycle estimate. */
    staticDischargeStartingOrder?: "spinThenOverhead" | "overheadThenSpin";
    /** User-supplied first-animation duration used to derive 0.2s Static Discharge pulses. */
    staticDischargeFirstAnimationSeconds?: number;
    /** User-entered ammo charge for Phantasma's alternate fire. */
    phantasmaChargeAmmo?: number;
    /** Assumed target distance used by rank-conditioned weapon effects such as Spring-Loaded Broadhead. */
    targetDistanceMeters?: number;
    /** Explicit distance used for attack falloff; separate from distance-conditioned mod triggers. */
    attackFalloffDistanceMeters?: number;
    /** Editable target radius for the experimental single-target pellet-cone estimate. */
    targetRadiusMeters?: number;
    /** Manual post-Rifle-kill Buckshot spread snapshot minimum (degrees); Burst only. */
    overpressuredRoundsSpreadMinimumDegrees?: number;
    /** Manual post-Rifle-kill Buckshot spread snapshot maximum (degrees); Burst only. */
    overpressuredRoundsSpreadMaximumDegrees?: number;
    /** @deprecated Legacy manual stance values are retained for saved-data compatibility and ignored. */
    meleeAverageComboDamageMultiplier?: number;
    /** @deprecated Legacy manual stance values are retained for saved-data compatibility and ignored. */
    meleeBaseComboLengthSeconds?: number;
    /** Explicit Warframe armor used by armor-scaling weapon arcanes such as Primary Bulwark. */
    warframeArmor?: number;
    /** Explicit Warframe maximum Energy used by energy-scaling weapon arcanes such as Primary Overcharge. */
    warframeMaxEnergy?: number;
    /** Current Energy as a percentage of maximum for energy-gated weapon arcanes (0–100). */
    warframeEnergyPercent?: number;
    attackIndex?: number;
    attackName?: string;
    target?: SavedBuildTargetConfig;
    optimizerOptions?: {
        allowNonMax?: boolean;
        onlyOwned?: boolean;
        allowCatalyst?: boolean;
        allowForma?: boolean;
        maxFormaAllowed?: number;
        optimizeExilus?: boolean;
        optimizeArcane?: boolean;
        excludedModUniqueNames?: string[];
    };
}

export interface SavedBuild {
    id: string;
    name: string;
    weaponUniqueName: string;
    weaponName: string;
    /** Mod unique names per slot (empty string = empty slot) */
    slotModUniqueNames: string[];
    /** Rank per slot, aligned with slotModUniqueNames. */
    slotRanks?: number[];
    stanceModUniqueName?: string;
    stanceRank?: number;
    stancePol?: string;
    slotPolarities: string[];
    weaponRank: number;
    hasCatalyst: boolean;
    hasExilus: boolean;
    exilusModUniqueName?: string;
    exilusRank?: number;
    exilusPol?: string;
    arcane1UniqueName?: string;
    arcane1Rank?: number;
    arcane2UniqueName?: string;
    arcane2Rank?: number;
    valenceBonusPct?: number;
    valenceElement?: string;
    optimizeValenceElement?: boolean;
    incarnonUnlockedTier?: number;
    incarnonSelectedOptionsByTier?: Partial<Record<1 | 2 | 3 | 4 | 5, string>>;
    optimizeIncarnonSelections?: boolean;
    /** Optional planner inputs; absent on builds saved by older versions. */
    plannerConfig?: SavedBuildPlannerConfig;
    createdAt: string;
}


