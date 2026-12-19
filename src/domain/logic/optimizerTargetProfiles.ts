import type { WeaponEntry, WeaponAttack } from "../catalog/weaponCatalog";
import { withSelectedAttack } from "../catalog/weaponRules";
import type { ModEntry, ModEffect } from "../catalog/modCatalog";
import { emptyEffect } from "../catalog/modEffectUtils";
import type { ArcaneEntry } from "../catalog/arcaneCatalog";
import { getFactionHitLocationProfile } from "../catalog/enemyProfiles";
import { type ConditionalState, type MeleeAverageDpsParameters } from "./damageCalc";
import { type CapacityConfig } from "./capacityCalc";
import {
    DAMAGE_TYPES,
    STATUS_DAMAGE_TYPES,
    STATUS_EFFECT_RULES,
    factionDamageTypeModifier,
    STANDARD_ENEMY_ARMOR_CAP,
    type DamageType,
    type StatusDamageType,
} from "./damageRuleset";

export const FIXED_WINDOW_DPS_SECONDS = 5;

export type OptimizeGoal = "burst" | "scaling" | "timeToKill" | "windowDps" | "meleeDps" | "tennokaiDps" | "vileDischargeDps";

export type LegacyOptimizeGoal = OptimizeGoal | "damage" | "crit" | "status";

export function isFiniteEncounterGoal(goal: OptimizeGoal): boolean {
    return goal === "timeToKill" || goal === "windowDps";
}

export function isFiniteWindowDpsGoal(goal: OptimizeGoal): boolean {
    return goal === "windowDps";
}

export function normalizeOptimizeGoal(goal: LegacyOptimizeGoal | null | undefined): OptimizeGoal {
    switch (goal) {
        case "damage":
        case "burst":
        case "crit":
        case "status":
            return "burst";
        case "scaling":
            return goal;
        case "timeToKill":
            return goal;
        case "windowDps":
            return goal;
        case "meleeDps":
            return goal;
        case "tennokaiDps":
            return goal;
        case "vileDischargeDps":
            return goal;
        default:
            return "burst";
    }
}

export interface OptimizerOptions {
    ownedModUniqueNames?: Set<string>;
    ownedModMaxRankByUniqueName?: Record<string, number>;
    /** Exact owned copy counts by rank; ranks with no copies are unavailable. */
    ownedModRankCountsByUniqueName?: Record<string, Record<string, number>>;
    ownedArcaneUniqueNames?: Set<string>;
    ownedArcaneMaxRankByUniqueName?: Record<string, number>;
    excludedModUniqueNames?: Set<string>;
    allowNonMaxRank?: boolean;
    targetFaction?: string;
    /** Optional current-level target stats for the finite expected-value target encounter score. */
    targetProfileOverride?: TargetProfileOverride;
    conditionalState?: ConditionalState;
    /** Wiki Neutral-combo inputs for the raw stance DPS objective. */
    meleeStanceCombo?: MeleeAverageDpsParameters;
    /** If set, enforce capacity constraint using this config. */
    capacityConfig?: CapacityConfig;
    /** Slot polarities for the 8 main slots (used for both capacity and assignment). */
    slotPolarities?: string[];
    /** Starting physical slot polarities; Forma changes are counted relative to these slots. */
    defaultSlotPolarities?: string[];
    /**
     * If true, optimizer assumes a Catalyst is installed (doubles capacity) regardless
     * of capacityConfig.hasCatalyst. Also marks the result as needing a catalyst.
     */
    allowCatalyst?: boolean;
    /**
     * If true, optimizer is free to assign any polarity to any slot (simulating forma).
     * It will pick the polarity that minimises drain for each placed mod.
     * The returned slotPolarities reflect the optimal polarities to use.
     */
    allowForma?: boolean;
    /** Maximum additional slot polarity changes from defaultSlotPolarities this optimization may use. */
    maxFormaCount?: number;
    /**
     * If true, also try adding an exilus mod to the exilus slot.
     * The returned result will include exilusMod / exilusRank if one was selected.
     */
    optimizeExilus?: boolean;
    exilusPolarity?: string;
    /**
     * If provided, score builds against this specific attack rather than the weapon base.
     * Pass weapon.attacks[selectedAttackIdx] here.
     */
    buildForAttack?: WeaponAttack | null;
    /**
     * If true, also try all available arcanes and select the best one.
     * Requires the weapon category to be known (from weapon.category).
     */
    optimizeArcane?: boolean;
    /** Compatible arcane candidates supplied by the catalog-facing adapter. */
    arcaneCandidates?: ArcaneEntry[];
    /** Explicit Warframe armor for armor-scaling weapon arcanes. */
    warframeArmor?: number;
    /** Explicit Warframe maximum Energy for energy-scaling weapon arcanes. */
    warframeMaxEnergy?: number;
    /** Current Energy as a percentage of the Warframe's maximum (0–100). */
    warframeEnergyPercent?: number;
    /** Mods that are always present for capacity accounting, e.g. melee stance. */
    extraCapacitySlots?: Array<{
        mod: ModEntry;
        rank: number;
        polarity: string;
    }>;
    /** Effects already present and locked into the build. */
    preEquippedEffects?: (ModEffect | null)[];
    /** Filled main slots that should remain untouched during optimization. */
    lockedSlots?: (ModEntry | null)[];
    lockedSlotRanks?: (number | undefined)[];
    /** Filled main slot positions whose polarities must remain unchanged. */
    lockedSlotMask?: boolean[];
    /** Incompatibility groups already present and locked into the build. */
    lockedIncompatibilityGroups?: Set<string>;
    /** Unique mod names already present and locked into the build. */
    lockedUniqueNames?: Set<string>;
}

export interface OptimizeResult {
    mods: ModEntry[];
    ranks: number[];
    /** Full 8-slot array (null = empty slot), in polarity-aware placement order. */
    slots: (ModEntry | null)[];
    slotRanks: number[];
    /** Optimal polarities per slot (reflects forma if allowForma was set). */
    slotPolarities: string[];
    /** Whether a catalyst is needed for this build. */
    needsCatalyst: boolean;
    /** Whether the final main, stance, and Exilus slots fit the configured capacity. */
    capacityValid: boolean;
    /** Exilus mod selected (if optimizeExilus was true). */
    exilusMod: ModEntry | null;
    exilusRank: number;
    exilusPolarity: string;
    /** Arcane selected (if optimizeArcane was true). */
    arcane: ArcaneEntry | null;
    arcaneRank: number;
    /** Finite expected-encounter DPS used by the Expected TTK objective. */
    encounterScore?: number;
    /** Encounter time to kill, or null when the simulation cap is reached first. */
    encounterTimeToKillSeconds?: number | null;
    /** True when the finite-encounter pass improved the proxy-screened build. */
    encounterRefined?: boolean;
    /** Number of local replacement candidates evaluated by the finite encounter. */
    encounterCandidatesEvaluated?: number;
    /** Damage per second attributed to attacks fired in the fixed half-open 5-second window, including their resolved DoT tails. */
    windowDpsScore?: number;
    /** Exact target-pool damage from attacks fired in the fixed half-open 5-second window, including their resolved DoT tails. */
    windowDpsDamage?: number;
}

const PROC_DAMAGE_KEYS = STATUS_DAMAGE_TYPES;

const TARGET_PROFILE_CACHE = new Map<string, TargetProfile>();

const TARGET_STATUS_IMMUNITY_CACHE = new WeakMap<TargetProfile, ReadonlySet<StatusDamageType>>();

const EMPTY_STATUS_IMMUNITIES: ReadonlySet<StatusDamageType> = new Set();

const NORMALIZED_ARCANE_EFFECT_CACHE = new WeakMap<object, ModEffect>();

export const CANONICAL_FACTIONS = [
    "Grineer",
    "Kuva Grineer",
    "Corpus",
    "Corpus Amalgam",
    "Infested",
    "Infested Deimos",
    "Orokin",
    "Sentient",
    "Narmer",
    "The Murmur",
    "Zariman",
    "Scaldra (1999)",
    "Techrot (1999)",
    "Anarchs",
] as const;

interface TargetProfile {
    armor: number;
    armorBaseValue?: number;
    armorLevelMultiplier?: number;
    health?: number;
    shields?: number;
    overguard?: number;
    healthShare: number;
    shieldShare: number;
    overguardShare?: number;
    hasOverguard: boolean;
    crowdControlImmune: boolean;
    grouped: boolean;
    effectiveHealth: number;
    toxinBypassesShields?: boolean;
    statusImmuneTypes?: ReadonlySet<typeof PROC_DAMAGE_KEYS[number]>;
    /** Target-specific status limits, including VIP Puncture or Overguard Cold caps. */
    statusStackCaps?: Partial<Record<StatusDamageType, number>>;
    /** Wiki-typical weak-point multiplier for this named/faction-representative target. */
    headshotMultiplier?: number;
    /** Whether the head hitbox itself is a Wiki-listed weak point. */
    headIsWeakPoint?: boolean;
    /** Wiki critical-headshot factor; 1 means this representative does not receive headcrits. */
    criticalHeadshotMultiplier?: number;
    /** Player's assumed share of direct hits on a headshot location. */
    headshotHitRate?: number;
    /** Target class used by effects that require an Eximus. */
    isEximusTarget?: boolean;
}

export interface TargetProfileOverride {
    /** User-facing note for nonstandard target scaling applied before scoring. */
    description?: string;
    armor?: number;
    /** Unscaled Codex/base armor used by per-hit base-armor stripping. */
    armorBaseValue?: number;
    /** Current level-scaling multiplier for armorBaseValue. */
    armorLevelMultiplier?: number;
    health?: number;
    shields?: number;
    overguard?: number;
    healthShare?: number;
    shieldShare?: number;
    hasOverguard?: boolean;
    crowdControlImmune?: boolean;
    grouped?: boolean;
    effectiveHealth?: number;
    /** Disable Toxin's normal Shield bypass for exceptions such as Hounds and Treasurers. */
    toxinBypassesShields?: boolean;
    /** Enemy Shield Gate behavior assumed for each direct attack in the finite encounter. */
    enemyShieldGateHitMode?: "body" | "weakspot" | "blockedArea";
    /** Additional same-profile neighbors inside the 3m base range of Electricity/Gas. */
    nearbyEnemyCount?: number;
    /** Additional same-profile Gas neighbors in the 3–6m annulus. */
    nearbyGasOuterEnemyCount?: number;
    /** Additional same-profile enemies assumed to be inside Blast's 5m radial. */
    nearbyBlastEnemyCount?: number;
    /** Additional same-profile Kavat targets actually hit per Swipe strike (0–4). */
    nearbySwipeTargetCount?: number;
    /** Additional same-profile neighbors represented by the Vulcan Blitz Burst estimate. */
    nearbyVulcanBlitzEnemyCount?: number;
    /** Mean center-to-center distance for Vulcan Blitz neighbors, in meters. */
    nearbyVulcanBlitzAverageDistanceMeters?: number;
    /** Additional same-profile neighbors represented by the Acid Shells Burst estimate. */
    nearbyAcidShellsEnemyCount?: number;
    /** Mean center-to-center distance for Acid Shells neighbors, in meters. */
    nearbyAcidShellsAverageDistanceMeters?: number;
    /** Additional same-profile neighbors represented by the Thermagnetic Shells Burst estimate. */
    nearbyThermomagneticShellsEnemyCount?: number;
    /** Mean center-to-center distance for Thermagnetic Shells neighbors, in meters. */
    nearbyThermomagneticShellsAverageDistanceMeters?: number;
    /** Additional same-profile neighbors represented by the Combustion Beam Burst estimate. */
    nearbyCombustionBeamEnemyCount?: number;
    /** Mean center-to-center distance for Combustion Beam neighbors, in meters. */
    nearbyCombustionBeamAverageDistanceMeters?: number;
    /** Target's level-scaled Max Health before Steel Path's Health multiplier. */
    acidShellsMaxHealthBeforeSteelPath?: number;
    /** True when the custom target's current Health includes Steel Path scaling. */
    isSteelPathTarget?: boolean;
    statusImmuneTypes?: Iterable<typeof PROC_DAMAGE_KEYS[number]>;
    statusStackCaps?: Partial<Record<StatusDamageType, number>>;
    headshotMultiplier?: number;
    criticalHeadshotMultiplier?: number;
    headIsWeakPoint?: boolean;
    headshotHitRate?: number;
    /** Whether this custom target is a standard Eximus. */
    isEximusTarget?: boolean;
}

export interface TargetProfileAssumptions {
    armor: number;
    health: number;
    shields: number;
    overguard: number;
    effectiveHealth: number;
    healthShare: number;
    shieldShare: number;
    overguardShare: number;
    toxinBypassesShields: boolean;
    statusImmuneTypes: Array<typeof PROC_DAMAGE_KEYS[number]>;
    statusStackCaps: Partial<Record<StatusDamageType, number>>;
    grouped: boolean;
    crowdControlImmune: boolean;
    headshotMultiplier: number;
    criticalHeadshotMultiplier: number;
    headIsWeakPoint: boolean;
    headshotHitRate: number;
    isEximusTarget: boolean;
}

interface OptimizerScoringTargetContext {
    initialTarget: TargetProfile;
    target: TargetProfile;
    statusImmuneTypes: ReadonlySet<StatusDamageType>;
    statusStackCaps: Partial<Record<StatusDamageType, number>>;
    pools: TargetProfileAssumptions;
    poolTotal: number;
    shares: { health: number; shields: number; overguard: number };
    healthTypeMultipliers: Record<DamageType, number>;
}

interface CachedOverrideScoringContext {
    signature: string;
    context: OptimizerScoringTargetContext;
}

const DEFAULT_TARGET_SCORING_CONTEXT_CACHE = new WeakMap<TargetProfile, OptimizerScoringTargetContext>();

const OVERRIDE_TARGET_SCORING_CONTEXT_CACHE = new WeakMap<object, Map<string, CachedOverrideScoringContext>>();

function factionSignature(faction: string): string {
    return PROC_DAMAGE_KEYS
        .map((key) => `${key}:${factionDamageTypeModifier(faction, key)}`)
        .join("|");
}

export interface FactionFocusOption {
    label: string;
    value: string;
}

export function getFactionFocusOptions(): FactionFocusOption[] {
    const grouped = new Map<string, string[]>();
    for (const faction of CANONICAL_FACTIONS) {
        const signature = factionSignature(faction);
        if (!grouped.has(signature)) grouped.set(signature, []);
        grouped.get(signature)!.push(faction);
    }
    return [...grouped.values()].map((group) => ({
        label: group.join(" / "),
        value: group[0],
    }));
}

function applyTargetProfileOverride(base: TargetProfile, override?: TargetProfileOverride | null): TargetProfile {
    if (!override) return base;
    const target = {
        ...base,
        ...override,
        statusImmuneTypes: override.statusImmuneTypes
            ? new Set(override.statusImmuneTypes)
            : base.statusImmuneTypes,
    };
    if (override.health !== undefined || override.shields !== undefined || override.overguard !== undefined) {
        const health = Math.max(0, target.health ?? base.effectiveHealth * base.healthShare);
        const shields = Math.max(0, target.shields ?? base.effectiveHealth * base.shieldShare);
        const overguard = Math.max(0, target.overguard ?? base.effectiveHealth * (base.overguardShare ?? 0));
        const effectiveHealth = health + shields + overguard;
        return {
            ...target,
            healthShare: effectiveHealth > 0 ? health / effectiveHealth : 0,
            shieldShare: effectiveHealth > 0 ? shields / effectiveHealth : 0,
            overguardShare: effectiveHealth > 0 ? overguard / effectiveHealth : 0,
            hasOverguard: overguard > 0,
            crowdControlImmune: override.crowdControlImmune ?? (overguard > 0),
            effectiveHealth,
        };
    }
    return target;
}

function getTargetProfile(targetFaction: string, override?: TargetProfileOverride | null): TargetProfile {
    const cacheKey = targetFaction.toLowerCase();
    if (!override) {
        const cached = TARGET_PROFILE_CACHE.get(cacheKey);
        if (cached) return cached;
    }
    let base: TargetProfile;
    switch (cacheKey) {
        case "grineer":
            base = {
                armor: 2700,
                healthShare: 1,
                shieldShare: 0,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 25000,
            };
            break;
        case "corpus":
            base = {
                armor: 0,
                healthShare: 0.4,
                shieldShare: 0.6,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 18000,
            };
            break;
        case "corpus amalgam":
            base = {
                armor: 450,
                healthShare: 0.7,
                shieldShare: 0.3,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 20000,
            };
            break;
        case "infested":
            base = {
                armor: 0,
                healthShare: 1,
                shieldShare: 0,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: true,
                effectiveHealth: 16000,
            };
            break;
        case "infested deimos":
        case "deimos infested":
            base = {
                armor: 400,
                healthShare: 1,
                shieldShare: 0,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: true,
                effectiveHealth: 18000,
            };
            break;
        case "orokin":
            base = {
                armor: 1200,
                healthShare: 0.85,
                shieldShare: 0.15,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 22000,
            };
            break;
        case "the murmur":
            base = {
                armor: 600,
                healthShare: 1,
                shieldShare: 0,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 20000,
            };
            break;
        case "zariman":
            base = {
                armor: 800,
                healthShare: 0.8,
                shieldShare: 0.2,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 23000,
            };
            break;
        case "kuva grineer":
            base = {
                armor: 3200,
                healthShare: 1,
                shieldShare: 0,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 28000,
            };
            break;
        case "sentient":
            base = {
                armor: 900,
                healthShare: 0.85,
                shieldShare: 0.15,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 24000,
            };
            break;
        case "narmer":
            base = {
                armor: 700,
                healthShare: 0.7,
                shieldShare: 0.3,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 22000,
            };
            break;
        case "techrot":
        case "techrot (1999)":
            base = {
                armor: 0,
                healthShare: 0.85,
                shieldShare: 0.15,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: true,
                effectiveHealth: 18500,
            };
            break;
        case "scaldra":
        case "scaldra (1999)":
            base = {
                armor: 2200,
                healthShare: 1,
                shieldShare: 0,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 24000,
            };
            break;
        case "anarchs":
            base = {
                armor: 500,
                healthShare: 0.85,
                shieldShare: 0.15,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 21000,
            };
            break;
        // Default (no faction selected): balanced target derived from median/average stats
        // across 13 main factions (Grineer, Corpus, Corpus Amalgam, Infested ×2, Orokin,
        // Murmur, Zariman, Sentient, Narmer, Techrot, Scaldra, Anarchs).
        //   armor        median = 600  (avoids Grineer 2700 skew; still rewards armor-strip value)
        //   healthShare  avg/median ≈ 0.85  (most enemies are health-primary)
        //   shieldShare  avg/median ≈ 0.15  (small but present shield component)
        //   effectiveHP  avg ≈ 20 900, median = 21 000
        //   grouped      false  (≈77% of factions are single-target)
        // Faction damage modifiers are neutral (no per-type bonuses), rewarding
        // broadly applicable damage types over narrow faction counters.
        default:
            base = {
                armor: 600,
                healthShare: 0.85,
                shieldShare: 0.15,
                hasOverguard: false,
                crowdControlImmune: false,
                grouped: false,
                effectiveHealth: 21000,
            };
            break;
    }
    base = {
        ...base,
        ...getFactionHitLocationProfile(targetFaction),
        headshotHitRate: 0,
    };
    const target = applyTargetProfileOverride(base, override);
    if (!override) TARGET_PROFILE_CACHE.set(cacheKey, target);
    return target;
}

function getScoringStatusImmunities(target: TargetProfile): ReadonlySet<StatusDamageType> {
    const statusImmuneTypes = target.statusImmuneTypes ?? EMPTY_STATUS_IMMUNITIES;
    const needsMagneticImmunity = target.shieldShare <= 0 && !target.hasOverguard && !statusImmuneTypes.has("magnetic");
    if (!needsMagneticImmunity) {
        return statusImmuneTypes;
    }
    const cached = TARGET_STATUS_IMMUNITY_CACHE.get(target);
    if (cached) return cached;
    const withTargetRules = new Set(statusImmuneTypes);
    if (needsMagneticImmunity) withTargetRules.add("magnetic");
    TARGET_STATUS_IMMUNITY_CACHE.set(target, withTargetRules);
    return withTargetRules;
}

function getTargetStatusStackCaps(target: TargetProfile): Partial<Record<StatusDamageType, number>> {
    if (!target.hasOverguard) return target.statusStackCaps ?? {};
    const requestedColdCap = target.statusStackCaps?.cold;
    const coldCap = Number.isFinite(requestedColdCap) && (requestedColdCap ?? 0) >= 0
        ? Math.min(4, requestedColdCap ?? 4)
        : 4;
    return { ...target.statusStackCaps, cold: coldCap };
}

export function normalizeArcaneEffect(effect: Partial<ModEffect>): ModEffect {
    const cached = NORMALIZED_ARCANE_EFFECT_CACHE.get(effect);
    if (cached) return cached;
    const normalized = {
        ...emptyEffect(),
        ...effect,
        conditionalEffects: [...(effect.conditionalEffects ?? [])],
    };
    NORMALIZED_ARCANE_EFFECT_CACHE.set(effect, normalized);
    return normalized;
}

/** Exact model inputs used by optimizer scoring; faction presets are synthetic estimates, not named enemies. */
export function getTargetProfileAssumptions(
    targetFaction: string,
    override?: TargetProfileOverride | null,
): TargetProfileAssumptions {
    const target = getTargetProfile(targetFaction, override);
    const effectiveHealth = Math.max(0, target.effectiveHealth);
    const overguardShare = target.overguardShare ?? 0;
    return {
        armor: Math.min(STANDARD_ENEMY_ARMOR_CAP, Math.max(0, target.armor)),
        health: Math.max(0, target.health ?? effectiveHealth * target.healthShare),
        shields: Math.max(0, target.shields ?? effectiveHealth * target.shieldShare),
        overguard: Math.max(0, target.overguard ?? effectiveHealth * overguardShare),
        effectiveHealth,
        healthShare: target.healthShare,
        shieldShare: target.shieldShare,
        overguardShare,
        toxinBypassesShields: target.toxinBypassesShields !== false,
        statusImmuneTypes: [...getScoringStatusImmunities(target)],
        statusStackCaps: getTargetStatusStackCaps(target),
        grouped: target.grouped,
        crowdControlImmune: target.crowdControlImmune,
        headshotMultiplier: Number.isFinite(target.headshotMultiplier) && (target.headshotMultiplier ?? -1) >= 0
            ? target.headshotMultiplier ?? 1
            : 1,
        criticalHeadshotMultiplier: Number.isFinite(target.criticalHeadshotMultiplier) && (target.criticalHeadshotMultiplier ?? -1) >= 0
            ? target.criticalHeadshotMultiplier ?? 1
            : 1,
        headIsWeakPoint: target.headIsWeakPoint === true,
        headshotHitRate: Number.isFinite(target.headshotHitRate)
            ? Math.max(0, Math.min(1, target.headshotHitRate ?? 0))
            : 0,
        isEximusTarget: target.isEximusTarget === true,
    };
}

function getStableTargetOverrideSignature(override: TargetProfileOverride): string | null {
    const immuneTypes = override.statusImmuneTypes;
    // The common UI representation is an array or Set. Avoid consuming arbitrary
    // one-shot iterables merely to build a cache key.
    if (immuneTypes && !Array.isArray(immuneTypes) && !(immuneTypes instanceof Set)) return null;
    return JSON.stringify({
        ...override,
        statusImmuneTypes: immuneTypes ? [...immuneTypes].sort() : undefined,
    });
}

function createOptimizerScoringTargetContext(
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | null | undefined,
): OptimizerScoringTargetContext {
    const initialTarget = getTargetProfile(targetFaction, targetProfileOverride);
    const statusImmuneTypes = getScoringStatusImmunities(initialTarget);
    const target = statusImmuneTypes === initialTarget.statusImmuneTypes ||
        (!initialTarget.statusImmuneTypes && statusImmuneTypes === EMPTY_STATUS_IMMUNITIES)
        ? initialTarget
        : { ...initialTarget, statusImmuneTypes };
    const statusStackCaps = getTargetStatusStackCaps(initialTarget);
    const pools = getTargetProfileAssumptions(targetFaction, targetProfileOverride);
    const poolTotal = pools.health + pools.shields + pools.overguard;
    const shares = {
        health: poolTotal > 0 ? pools.health / poolTotal : 0,
        shields: poolTotal > 0 ? pools.shields / poolTotal : 0,
        overguard: poolTotal > 0 ? pools.overguard / poolTotal : 0,
    };
    const healthTypeMultipliers = Object.fromEntries(DAMAGE_TYPES.map((type) => [
        type,
        type === "true" ? 1 : Math.max(0, 1 + factionDamageTypeModifier(targetFaction, type)),
    ])) as Record<DamageType, number>;
    return {
        initialTarget,
        target,
        statusImmuneTypes,
        statusStackCaps,
        pools,
        poolTotal,
        shares,
        healthTypeMultipliers,
    };
}

export function getOptimizerScoringTargetContext(
    targetFaction: string,
    targetProfileOverride?: TargetProfileOverride | null,
): OptimizerScoringTargetContext {
    if (!targetProfileOverride) {
        const target = getTargetProfile(targetFaction);
        const cached = DEFAULT_TARGET_SCORING_CONTEXT_CACHE.get(target);
        if (cached) return cached;
        const context = createOptimizerScoringTargetContext(targetFaction, null);
        DEFAULT_TARGET_SCORING_CONTEXT_CACHE.set(target, context);
        return context;
    }

    const signature = getStableTargetOverrideSignature(targetProfileOverride);
    if (signature === null) return createOptimizerScoringTargetContext(targetFaction, targetProfileOverride);
    let contextsByFaction = OVERRIDE_TARGET_SCORING_CONTEXT_CACHE.get(targetProfileOverride);
    if (!contextsByFaction) {
        contextsByFaction = new Map();
        OVERRIDE_TARGET_SCORING_CONTEXT_CACHE.set(targetProfileOverride, contextsByFaction);
    }
    const factionKey = targetFaction.toLowerCase();
    const cached = contextsByFaction.get(factionKey);
    if (cached?.signature === signature) return cached.context;
    const context = createOptimizerScoringTargetContext(targetFaction, targetProfileOverride);
    contextsByFaction.set(factionKey, { signature, context });
    return context;
}

function statusCanAffectTarget(
    statusType: DamageType,
    target: TargetProfile,
): boolean {
    if (statusType === "true") return false;
    if (target.statusImmuneTypes?.has(statusType)) return false;
    // Magnetic's effect only exists when shields or Overguard are present, so shieldless
    // targets without Overguard treat it as a dead status for scoring and conditionals.
    if (statusType === "magnetic" && target.shieldShare <= 0 && !target.hasOverguard) return false;
    return true;
}

export function expectedStacksAffectingTarget(
    expectedStacksByType: Partial<Record<DamageType, number>>,
    target: TargetProfile,
    statusType: DamageType,
): number {
    if (!statusCanAffectTarget(statusType, target)) return 0;
    const stacks = expectedStacksByType[statusType] ?? 0;
    if (statusType === "cold" && target.hasOverguard) return Math.min(4, stacks);
    return stacks;
}

export function normalizeNearbyEnemyCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(20, Math.floor(value ?? 0))) : 0;
}

export function normalizeSwipeTargetCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(4, Math.floor(value ?? 0))) : 0;
}

export function normalizeVulcanBlitzEnemyCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(20, Math.floor(value ?? 0))) : 0;
}

export function normalizeVulcanBlitzAverageDistanceMeters(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(6, value ?? 0)) : 0;
}

export function normalizeAcidShellsEnemyCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(20, Math.floor(value ?? 0))) : 0;
}

export function normalizeAcidShellsAverageDistanceMeters(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(15, value ?? 0)) : 0;
}

export function normalizeThermomagneticShellsEnemyCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(20, Math.floor(value ?? 0))) : 0;
}

export function normalizeThermomagneticShellsAverageDistanceMeters(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(6, value ?? 0)) : 0;
}

export function normalizeCombustionBeamEnemyCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(20, Math.floor(value ?? 0))) : 0;
}

export function normalizeCombustionBeamAverageDistanceMeters(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(18, value ?? 0)) : 0;
}

const SWIPE_CLAW_FOLLOW_THROUGH_PROXY = 0.8;

export function swipeAdditionalTargetDamageFactor(additionalTargets: number): number {
    let factor = 0;
    for (let targetIndex = 1; targetIndex <= additionalTargets; targetIndex++) {
        factor += SWIPE_CLAW_FOLLOW_THROUGH_PROXY ** targetIndex;
    }
    return factor;
}

export function poissonProbabilityAtLeast(mean: number, threshold: number): number {
    if (threshold <= 0) return 1;
    if (mean <= 0) return 0;
    if (mean >= threshold + 8 * Math.sqrt(mean)) return 1;

    let probability = Math.exp(-mean);
    if (probability <= 0) return 0;
    let cumulative = probability;
    for (let count = 1; count < threshold; count++) {
        probability *= mean / count;
        cumulative += probability;
    }
    return Math.max(0, Math.min(1, 1 - cumulative));
}

interface PoissonRemainderHarmonic {
    decayRate: number;
    phaseRate: number;
    cotangent: number;
}

const poissonRemainderHarmonicCache = new Map<number, PoissonRemainderHarmonic[]>();

/** Expected active Blast stacks at death under a Poisson proc-arrival estimate.
 * Cap detonation clears the stack set, so the arrival count is folded modulo
 * the Wiki's target-specific cap. Per-stack fuse expiry bounds the exposure
 * window before this helper is called.
 */
export function poissonExpectedCountModuloCap(mean: number, stackCap: number): number {
    const wikiCap = STATUS_EFFECT_RULES.blast.maxStacks ?? 10;
    const cap = Math.max(1, Math.min(wikiCap, Math.floor(Number.isFinite(stackCap) ? stackCap : 1)));
    const lambda = Math.max(0, Number.isFinite(mean) ? mean : 0);
    if (cap <= 1 || lambda <= 0) return 0;

    // Roots-of-unity filter for a Poisson count modulo `cap`. Precompute its
    // harmonics once; each per-candidate estimate then uses at most four terms
    // for the Wiki's standard 10-stack and boss 4-stack caps.
    let harmonics = poissonRemainderHarmonicCache.get(cap);
    if (!harmonics) {
        harmonics = [];
        for (let harmonic = 1; harmonic < cap - harmonic; harmonic++) {
            const angle = (2 * Math.PI * harmonic) / cap;
            harmonics.push({
                decayRate: Math.cos(angle) - 1,
                phaseRate: Math.sin(angle),
                cotangent: Math.cos(angle / 2) / Math.sin(angle / 2),
            });
        }
        poissonRemainderHarmonicCache.set(cap, harmonics);
    }
    let expectedRemainder = (cap - 1) / 2;
    for (const harmonic of harmonics) {
        const attenuation = Math.exp(lambda * harmonic.decayRate);
        const phase = lambda * harmonic.phaseRate;
        expectedRemainder -= attenuation * (
            Math.cos(phase) + harmonic.cotangent * Math.sin(phase)
        );
    }
    if (cap % 2 === 0) expectedRemainder -= 0.5 * Math.exp(-2 * lambda);
    return Math.max(0, Math.min(cap - 1, expectedRemainder));
}

// ── Scoring ───────────────────────────────────────────────────────────────────

export function makeWeaponForAttack(weapon: WeaponEntry, atk: WeaponAttack | null | undefined): WeaponEntry {
    if (!atk) return weapon;
    const selectedAttackIdx = weapon.attacks.findIndex((attack) => attack === atk);
    return selectedAttackIdx >= 0 ? withSelectedAttack(weapon, selectedAttackIdx) : weapon;
}

export function singleTargetProfileForFixedWindow(
    targetProfileOverride: TargetProfileOverride | null | undefined,
): TargetProfileOverride | null | undefined {
    if (targetProfileOverride == null) return targetProfileOverride;
    return {
        ...targetProfileOverride,
        nearbyEnemyCount: 0,
        nearbyGasOuterEnemyCount: 0,
        nearbyBlastEnemyCount: 0,
        nearbySwipeTargetCount: 0,
    };
}
