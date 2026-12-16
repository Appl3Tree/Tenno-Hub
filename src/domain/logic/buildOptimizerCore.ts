// src/domain/logic/buildOptimizer.ts
// Build optimizer: beam search for mod selection + polarity-aware slot assignment.
//
// Phase 1 — Beam search: finds the best ordered set of mods, checking capacity with
//            the real slot polarities (not neutral) so polarity-matching mods
//            correctly count as cheaper.
// Phase 2 — Slot assignment: preserves elemental order and uses minimum-drain
//            placement, with capacity constraints included during candidate search.

import type { WeaponEntry, WeaponAttack } from "../catalog/weaponCatalog";
import { withSelectedAttack } from "../catalog/weaponRules";
import type { ConditionalTrigger, ModEntry, ModEffect, PrimaryDamageElement } from "../catalog/modCatalog";
import { emptyEffect, getUnmodeledDamageEffectLines, getUnmodeledScoringEffectLines, isAcidShellsBurstContextSupported, isCombustionBeamBurstContextSupported, isThermomagneticShellsBurstContextSupported, isVulcanBlitzBurstContextSupported, ACID_SHELLS_MOD_PATH, AMALGAM_JAVLOK_MAGAZINE_WARP_MOD_PATH, AMALGAM_RIPKAS_TRUE_STEEL_MOD_PATH, BHISAJ_BAL_MOD_PATH, COMBUSTION_BEAM_MOD_PATH, CRITICAL_MUTATION_MOD_PATH, FLUX_OVERDRIVE_MOD_PATH, PRECISION_STRIKE_MOD_PATH, SENTIENT_BARRAGE_MOD_PATH, SWIPE_MOD_PATH, THERMAGNETIC_SHELLS_MOD_PATH, VILE_DISCHARGE_MOD_PATH, VULCAN_BLITZ_MOD_PATH, NECROPHAGIC_VIGOR_MOD_PATH } from "../catalog/modEffectUtils";
import { ENERGY_CHANNEL_MOD_PATH, isVolatileVariantDirectSequenceContextSupported, VOLATILE_VARIANT_MOD_PATH } from "../catalog/modEffectUtils";
import { isSpontaneousSingularityBurstContextSupported, SPONTANEOUS_SINGULARITY_MOD_PATH } from "../catalog/modEffectUtils";
import type { ArcaneEntry } from "../catalog/arcaneCatalog";
import { getFactionHitLocationProfile } from "../catalog/enemyProfiles";
import { getArcaneEffectAtRank } from "./arcaneEffects";
import {
    calculateBuild,
    calculateBuildForExpectedEncounter,
    calculateMeleeAverageDps,
    avgHitDamageMultiplier,
    estimateDeterministicKillStackCount,
    DEFAULT_CONDITIONAL_STATE,
    normalizeCriticalPrecisionHeadshotProjectiles,
    normalizeCriticalMutationPriorKills,
    normalizeBattacorAltFireChargeCount,
    normalizeDeadlyManeuversShotsRemaining,
    normalizeNecrophagicVigorHealthDrained,
    withoutBurstOnlyConditionalAssumptions,
    type ConditionalState,
    type HitLocationDamageProfile,
    type MeleeAverageDpsParameters,
} from "./damageCalc";
import { effectiveDrain, fitsWithinCapacity, totalModCapacity, type CapacityConfig } from "./capacityCalc";
import {
    DAMAGE_TYPES,
    STATUS_DAMAGE_TYPES,
    STATUS_EFFECT_RULES,
    gasCloudOuterAnnulusCoverage,
    normalizeElectricGasNeighborCounts,
    factionDamageTypeModifier,
    enemyArmorDamageMultiplier,
    STANDARD_ENEMY_ARMOR_CAP,
    type DamageType,
    type StatusDamageType,
} from "./damageRuleset";
import {
    calculateDirectDamageToInitialPools,
    effectiveDamageProgressMultiplier,
    getDiscreteProjectileCountOutcomes,
    simulateExpectedWeaponEncounter,
    type ExpectedWeaponEncounterResult,
} from "./targetDamage";
import { calculateTennokaiAttackTimeline, findSupportedTennokaiAttackPair } from "./tennokaiTimeline";
import { calculateVileDischargeTimeline } from "./vileDischargeTimeline";
import { normalizeExternalStatusTypes } from "./uniqueStatusRules";

export const FIXED_WINDOW_DPS_SECONDS = 5;

export type OptimizeGoal = "burst" | "scaling" | "timeToKill" | "windowDps" | "meleeDps" | "tennokaiDps" | "vileDischargeDps";
export type LegacyOptimizeGoal = OptimizeGoal | "damage" | "crit" | "status";

function isFiniteEncounterGoal(goal: OptimizeGoal): boolean {
    return goal === "timeToKill" || goal === "windowDps";
}

function isFiniteWindowDpsGoal(goal: OptimizeGoal): boolean {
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

function resultUsesAnyNonMaxed(result: OptimizeResult): boolean {
    if (result.exilusMod && result.exilusRank < result.exilusMod.fusionLimit) return true;
    return result.slots.some((mod, index) => !!mod && (result.slotRanks[index] ?? mod.fusionLimit) < mod.fusionLimit);
}

function scoreOptimizeResult(
    weapon: WeaponEntry,
    result: OptimizeResult,
    goal: OptimizeGoal,
    targetFaction: string,
    buildForAttack?: WeaponAttack | null,
    conditionalState?: ConditionalState,
    targetProfileOverride?: TargetProfileOverride,
    preEquippedEffects: (ModEffect | null)[] = [],
    warframeArmor?: number,
    warframeMaxEnergy?: number,
    warframeEnergyPercent?: number,
    meleeStanceCombo?: MeleeAverageDpsParameters,
): number {
    const scoringWeapon = makeWeaponForAttack(weapon, buildForAttack);
    const effects: (ModEffect | null)[] = result.slots.map((mod, index) => {
        if (!mod) return null;
        const rank = result.slotRanks[index] ?? mod.fusionLimit;
        return mod.effectsByRank[rank] ?? mod.effect;
    });
    if (result.exilusMod) {
        effects.push(result.exilusMod.effectsByRank[result.exilusRank] ?? result.exilusMod.effect);
    }
    const arcaneEffect = result.arcane
        ? getArcaneEffectAtRank(result.arcane, result.arcaneRank, warframeArmor, true, { warframeMaxEnergy, warframeEnergyPercent })
        : null;
    if (goal === "windowDps") {
        return expectedEncounterScoreForEffects(
            scoringWeapon,
            [...preEquippedEffects, ...effects, ...(arcaneEffect ? [normalizeArcaneEffect(arcaneEffect)] : [])],
            targetFaction,
            targetProfileOverride,
            conditionalState,
            FIXED_WINDOW_DPS_SECONDS,
        ).score;
    }
    return scoreEffects(scoringWeapon, [...preEquippedEffects, ...effects], goal, targetFaction, arcaneEffect, targetProfileOverride, conditionalState, meleeStanceCombo);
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

function normalizeArcaneEffect(effect: Partial<ModEffect>): ModEffect {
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

function getOptimizerScoringTargetContext(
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

function expectedStacksAffectingTarget(
    expectedStacksByType: Partial<Record<DamageType, number>>,
    target: TargetProfile,
    statusType: DamageType,
): number {
    if (!statusCanAffectTarget(statusType, target)) return 0;
    const stacks = expectedStacksByType[statusType] ?? 0;
    if (statusType === "cold" && target.hasOverguard) return Math.min(4, stacks);
    return stacks;
}

function normalizeNearbyEnemyCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(20, Math.floor(value ?? 0))) : 0;
}

function normalizeSwipeTargetCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(4, Math.floor(value ?? 0))) : 0;
}

function normalizeVulcanBlitzEnemyCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(20, Math.floor(value ?? 0))) : 0;
}

function normalizeVulcanBlitzAverageDistanceMeters(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(6, value ?? 0)) : 0;
}

function normalizeAcidShellsEnemyCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(20, Math.floor(value ?? 0))) : 0;
}

function normalizeAcidShellsAverageDistanceMeters(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(15, value ?? 0)) : 0;
}

function normalizeThermomagneticShellsEnemyCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(20, Math.floor(value ?? 0))) : 0;
}

function normalizeThermomagneticShellsAverageDistanceMeters(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(6, value ?? 0)) : 0;
}

function normalizeCombustionBeamEnemyCount(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(20, Math.floor(value ?? 0))) : 0;
}

function normalizeCombustionBeamAverageDistanceMeters(value?: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(18, value ?? 0)) : 0;
}

const SWIPE_CLAW_FOLLOW_THROUGH_PROXY = 0.8;

function swipeAdditionalTargetDamageFactor(additionalTargets: number): number {
    let factor = 0;
    for (let targetIndex = 1; targetIndex <= additionalTargets; targetIndex++) {
        factor += SWIPE_CLAW_FOLLOW_THROUGH_PROXY ** targetIndex;
    }
    return factor;
}

function poissonProbabilityAtLeast(mean: number, threshold: number): number {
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
function poissonExpectedCountModuloCap(mean: number, stackCap: number): number {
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

function makeWeaponForAttack(weapon: WeaponEntry, atk: WeaponAttack | null | undefined): WeaponEntry {
    if (!atk) return weapon;
    const selectedAttackIdx = weapon.attacks.findIndex((attack) => attack === atk);
    return selectedAttackIdx >= 0 ? withSelectedAttack(weapon, selectedAttackIdx) : weapon;
}

interface OptimizerEffectScore {
    score: number;
    primaryScore: number;
    killCadenceScore: number;
    poolTotal: number;
}

function scoreEffectsCore(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    goal: OptimizeGoal,
    targetFaction: string,
    arcaneEffect?: Partial<ModEffect> | null,
    targetProfileOverride?: TargetProfileOverride | null,
    conditionalState?: ConditionalState,
    meleeStanceCombo?: MeleeAverageDpsParameters,
    expectedKillRatePerSecond?: number,
    tennokaiCycles = 4,
    vileDischargeCycles = 4,
): OptimizerEffectScore {
    const hasSentientIncision = weapon.category === "Melee" && weapon.selectedAttackUsesSlamDamageBonus !== true &&
        effects.some((effect) => (effect?.sentientIncisionDamageBonus ?? 0) > 0);
    const targetOverguard = getTargetProfileAssumptions(targetFaction, targetProfileOverride).overguard > 0;
    if (goal === "meleeDps") {
        if (hasSentientIncision && targetOverguard) {
            return { score: 0, primaryScore: 0, killCadenceScore: 0, poolTotal: 0 };
        }
        if (!meleeStanceCombo) return { score: 0, primaryScore: 0, killCadenceScore: 0, poolTotal: 0 };
        const rawEffects = arcaneEffect
            ? [...effects, normalizeArcaneEffect(arcaneEffect)]
            : effects;
        const { modded } = calculateBuild(weapon, rawEffects, targetFaction, {
            conditionalState: { mode: "initial" },
            includeDoTTickDetails: false,
            targetHasOverguard: targetOverguard,
        });
        return {
            score: calculateMeleeAverageDps(modded, meleeStanceCombo)?.averageDps ?? 0,
            primaryScore: 0,
            killCadenceScore: 0,
            poolTotal: 0,
        };
    }

    if (goal === "tennokaiDps") {
        const attackPair = findSupportedTennokaiAttackPair(weapon);
        if (!attackPair) return { score: 0, primaryScore: 0, killCadenceScore: 0, poolTotal: 0 };
        const scoringTarget = getOptimizerScoringTargetContext(targetFaction, targetProfileOverride);
        if (scoringTarget.poolTotal <= 0) {
            return { score: 0, primaryScore: 0, killCadenceScore: 0, poolTotal: 0 };
        }
        const timelineEffects = arcaneEffect
            ? [...effects, normalizeArcaneEffect(arcaneEffect)]
            : effects;
        const timeline = calculateTennokaiAttackTimeline({
            weapon,
            mods: timelineEffects,
            targetFaction,
            ...attackPair,
            regularHitsBetweenHeavy: conditionalState?.tennokaiRegularHitsBetweenHeavy ?? 4,
            blockedEnemyAttacksBetweenHeavy: conditionalState?.tennokaiBlockedHitsBetweenHeavy ?? 0,
            conditionalState,
            damageOptions: {
                statusImmuneTypes: [...scoringTarget.statusImmuneTypes],
                statusStackCaps: scoringTarget.statusStackCaps,
                hitLocation: {
                    headshotRate: scoringTarget.pools.headshotHitRate,
                    headshotMultiplier: scoringTarget.pools.headshotMultiplier,
                    criticalHeadshotMultiplier: scoringTarget.pools.criticalHeadshotMultiplier,
                    headIsWeakPoint: scoringTarget.pools.headIsWeakPoint,
                },
                isEximusTarget: scoringTarget.pools.isEximusTarget,
                targetHasOverguard: scoringTarget.pools.overguard > 0,
                expectedKillRatePerSecond,
                includeDoTTickDetails: false,
            },
            targetProfile: {
                health: scoringTarget.pools.health,
                shields: scoringTarget.pools.shields,
                overguard: scoringTarget.pools.overguard,
                armor: scoringTarget.pools.armor,
                baseArmorValue: scoringTarget.target.armorBaseValue,
                armorLevelMultiplier: scoringTarget.target.armorLevelMultiplier,
                toxinBypassesShields: scoringTarget.pools.toxinBypassesShields,
            },
            cycles: tennokaiCycles,
        });
        const score = timeline.supported
            ? timeline.expectedDamagePerSecondAfterTargetDefenses ?? 0
            : 0;
        return {
            score,
            primaryScore: score,
            killCadenceScore: score,
            poolTotal: scoringTarget.poolTotal,
        };
    }

    if (goal === "vileDischargeDps") {
        if (weapon.name !== "Embolist" || weapon.selectedAttackName !== "Normal Attack") {
            return { score: 0, primaryScore: 0, killCadenceScore: 0, poolTotal: 0 };
        }
        const scoringTarget = getOptimizerScoringTargetContext(targetFaction, targetProfileOverride);
        if (scoringTarget.poolTotal <= 0) {
            return { score: 0, primaryScore: 0, killCadenceScore: 0, poolTotal: 0 };
        }
        const timelineEffects = arcaneEffect
            ? [...effects, normalizeArcaneEffect(arcaneEffect)]
            : effects;
        const vileNeighborCounts = normalizeElectricGasNeighborCounts(
            targetProfileOverride?.nearbyEnemyCount,
            targetProfileOverride?.nearbyGasOuterEnemyCount,
        );
        const timeline = calculateVileDischargeTimeline({
            weapon,
            mods: timelineEffects,
            targetFaction,
            targetProfile: {
                health: scoringTarget.pools.health,
                shields: scoringTarget.pools.shields,
                overguard: scoringTarget.pools.overguard,
                armor: scoringTarget.pools.armor,
                baseArmorValue: scoringTarget.target.armorBaseValue,
                armorLevelMultiplier: scoringTarget.target.armorLevelMultiplier,
                toxinBypassesShields: scoringTarget.pools.toxinBypassesShields,
                nearbyExplosionEnemyCountWithin3m: vileNeighborCounts.innerCount,
                nearbyExplosionEnemyCountFrom3To6m: vileNeighborCounts.outerCount,
            },
            damageOptions: {
                statusImmuneTypes: [...scoringTarget.statusImmuneTypes],
                statusStackCaps: scoringTarget.statusStackCaps,
                hitLocation: {
                    headshotRate: scoringTarget.pools.headshotHitRate,
                    headshotMultiplier: scoringTarget.pools.headshotMultiplier,
                    criticalHeadshotMultiplier: scoringTarget.pools.criticalHeadshotMultiplier,
                    headIsWeakPoint: scoringTarget.pools.headIsWeakPoint,
                },
                isEximusTarget: scoringTarget.pools.isEximusTarget,
                targetHasOverguard: scoringTarget.pools.overguard > 0,
                conditionalState,
                expectedKillRatePerSecond,
                includeDoTTickDetails: true,
            },
            cycles: vileDischargeCycles,
        });
        const score = timeline.supported ? timeline.averageDamagePerSecond : 0;
        return {
            score,
            primaryScore: score,
            killCadenceScore: score,
            poolTotal: scoringTarget.poolTotal,
        };
    }

    const scoringTarget = getOptimizerScoringTargetContext(targetFaction, targetProfileOverride);
    const { target, statusImmuneTypes, statusStackCaps } = scoringTarget;
    if (hasSentientIncision && scoringTarget.pools.overguard > 0 && goal !== "burst") {
        // Sentient Incision changes from Corrosive to the faction element when
        // the initial Overguard pool breaks. Finite and sustained timelines
        // do not yet update its channel at that event.
        return { score: 0, primaryScore: 0, killCadenceScore: 0, poolTotal: scoringTarget.poolTotal };
    }
    const damageOptions = {
        statusImmuneTypes,
        statusStackCaps,
        hitLocation: {
            headshotRate: scoringTarget.pools.headshotHitRate,
            headshotMultiplier: scoringTarget.pools.headshotMultiplier,
            criticalHeadshotMultiplier: scoringTarget.pools.criticalHeadshotMultiplier,
            headIsWeakPoint: scoringTarget.pools.headIsWeakPoint,
        } satisfies HitLocationDamageProfile,
        isEximusTarget: scoringTarget.pools.isEximusTarget,
        targetHasOverguard: scoringTarget.pools.overguard > 0,
        conditionalState,
        includeDoTTickDetails: false,
        ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
    };
    const normalizedArcaneEffect = arcaneEffect
        ? normalizeArcaneEffect(arcaneEffect)
        : null;
    const initialEffects = normalizedArcaneEffect ? [...effects, normalizedArcaneEffect] : effects;
    const conditionalsCanBeActive = (conditionalState?.mode ?? DEFAULT_CONDITIONAL_STATE.mode) !== "initial";
    let hasStatusGatedConditional = false;
    if (conditionalsCanBeActive) {
        for (const effect of initialEffects) {
            if (!effect?.conditionalEffects?.some((conditional) => !!conditional.requiredStatusType)) continue;
            hasStatusGatedConditional = true;
            break;
        }
    }
    let allEffects = initialEffects;
    let previewModded: ReturnType<typeof calculateBuild>["modded"] | null = null;
    let canReusePreview = false;
    // Initial-state scoring disables combat-triggered conditionals in
    // calculateBuild; explicit target-status conditions remain user supplied.
    // Resolve weapon-generated required damage statuses only when those effects
    // can be active, avoiding the extra preview calculation on the initial path.
    if (hasStatusGatedConditional && conditionalsCanBeActive) {
        const ungatedEffects = initialEffects.map((effect) => {
            if (!effect?.conditionalEffects?.length) return effect;
            return {
                ...effect,
                conditionalEffects: effect.conditionalEffects.filter((conditional) => !conditional.requiredStatusType),
            };
        });
        const preview = calculateBuild(weapon, ungatedEffects, targetFaction, damageOptions);
        previewModded = preview.modded;
        allEffects = initialEffects.map((effect) => {
            if (!effect?.conditionalEffects?.length) return effect;
            return {
                ...effect,
                conditionalEffects: effect.conditionalEffects.filter((conditional) =>
                    !conditional.requiredStatusType ||
                    expectedStacksAffectingTarget(
                        preview.modded.expectedStacksByType,
                        target,
                        conditional.requiredStatusType,
                    ) >= 0.25,
                ),
            };
        });
        canReusePreview = !allEffects.some((effect) =>
            effect?.conditionalEffects?.some((conditional) => !!conditional.requiredStatusType),
        );
    }
    const modded = previewModded && canReusePreview
        ? previewModded
        : calculateBuild(weapon, allEffects, targetFaction, damageOptions).modded;

    const { pools, poolTotal, shares, healthTypeMultipliers } = scoringTarget;
    if (poolTotal <= 0) return { score: 0, primaryScore: 0, killCadenceScore: 0, poolTotal };
    const factionMultiplier = Math.max(0, 1 + modded.factionDamageBonus);
    const magneticMultiplier = Math.max(0, 1 + modded.magneticShieldDamageBonus);
    const viralMultiplier = Math.max(0, 1 + modded.viralHealthDamageBonus);
    const armorMultiplier = enemyArmorDamageMultiplier(pools.armor *
        (1 - modded.heatArmorStrip) * (1 - modded.corrosiveArmorStrip));
    const critMultiplier = avgHitDamageMultiplier(
        Math.max(0, modded.critChance + modded.punctureCritChanceBonus),
        Math.max(0, modded.critMultiplier + modded.coldCritDamageBonus),
        modded.nonCriticalHitDamageProcs,
        modded.hitLocation,
        modded.vigilanteCritTierEnhancementChance,
    );
    const objectiveAttackRate = goal === "burst" ? modded.burstFireRate : modded.fireRate;
    const attackDamageEquivalent =
        modded.damageWeightedMultishot + modded.singleProjectileDamageBonus;
    const burstAttackRate = attackDamageEquivalent * critMultiplier * objectiveAttackRate;
    // Ramp-adjusted Burst and Sustained DPS have different damage multipliers;
    // use the independent magazine duty cycle instead of dividing those values.
    const sustainedDutyCycle = modded.fireRate > 0 ? modded.magazineDutyCycle : 0;
    const damageRampMultiplier = goal === "burst"
        ? modded.freshMagazineCombinedDamageMultiplier
        : modded.sustainedCombinedDamageMultiplier;
    // dotDpsByType already includes the first/last-shot magazine average in
    // calculateBuild. Convert the combined per-shot ramp/bonus average to a
    // factor on that pre-averaged DoT so their correlation is retained once.
    const magazineAverageDamageMultiplier = Math.max(1e-12, modded.magazineAverageDamageMultiplier);
    const statusDamageRampMultiplier = damageRampMultiplier / magazineAverageDamageMultiplier;
    const sustainedStatusDamageRampMultiplier =
        modded.sustainedCombinedDamageMultiplier / magazineAverageDamageMultiplier;
    const attackRate = goal === "burst" ? burstAttackRate : burstAttackRate * sustainedDutyCycle;
    const killCadenceAttackRate = burstAttackRate * sustainedDutyCycle;
    const killCadenceDamageRampMultiplier = modded.sustainedCombinedDamageMultiplier;
    const dotDutyCycle = goal === "burst"
        ? (modded.fireRate > 0 ? modded.burstFireRate / modded.fireRate : 0)
        : sustainedDutyCycle;
    const { innerCount: nearbyEnemyCount, outerCount: nearbyGasOuterEnemyCount } =
        normalizeElectricGasNeighborCounts(
            targetProfileOverride?.nearbyEnemyCount,
            targetProfileOverride?.nearbyGasOuterEnemyCount,
        );
    let score = 0;
    let primaryScore = 0;
    let killCadenceScore = 0;

    const getPoolProgress = (type: DamageType, slashBleed: boolean, includeFactionMod: boolean): number => {
        const healthTypeMultiplier = type === "true" || slashBleed
            ? 1
            : healthTypeMultipliers[type];
        const factionDamageMultiplier = includeFactionMod ? factionMultiplier : 1;
        const healthMultiplier = healthTypeMultiplier * viralMultiplier * factionDamageMultiplier *
            (slashBleed || type === "true" ? 1 : armorMultiplier);
        const shieldMultiplier = factionDamageMultiplier * magneticMultiplier;
        const overguardMultiplier = factionDamageMultiplier * magneticMultiplier * (type === "void" ? 1.5 : 1);
        const bypassedPools = type === "true" || (type === "toxin" && pools.toxinBypassesShields)
            ? ["shields"] as const
            : [];
        return effectiveDamageProgressMultiplier(
            shares,
            { health: healthMultiplier, shields: shieldMultiplier, overguard: overguardMultiplier },
            bypassedPools,
        );
    };

    for (const type of DAMAGE_TYPES) {
        const directDamageRate = (modded.damageBreakdown[type] ?? 0) * attackRate * damageRampMultiplier;
        if (directDamageRate > 0) {
            const primaryDirectScore = directDamageRate * getPoolProgress(type, false, true);
            score += primaryDirectScore;
            primaryScore += primaryDirectScore;
        }
        const cadenceDirectDamageRate = (modded.damageBreakdown[type] ?? 0) *
            killCadenceAttackRate * killCadenceDamageRampMultiplier;
        if (cadenceDirectDamageRate > 0) {
            killCadenceScore += cadenceDirectDamageRate * getPoolProgress(type, false, true);
        }
        const dotDamageRate = (modded.dotDpsByType[type as StatusDamageType] ?? 0) *
            dotDutyCycle * statusDamageRampMultiplier;
        if (dotDamageRate > 0) {
            const primaryDotScore = dotDamageRate * getPoolProgress(type, type === "slash", false);
            const areaTargetCount = type === "electricity"
                ? 1 + nearbyEnemyCount
                : type === "gas"
                    ? 1 + nearbyEnemyCount + nearbyGasOuterEnemyCount *
                        gasCloudOuterAnnulusCoverage(modded.gasCloudRadius)
                    : 1;
            score += primaryDotScore * areaTargetCount;
            primaryScore += primaryDotScore;
        }
        const cadenceDotDamageRate = (modded.dotDpsByType[type as StatusDamageType] ?? 0) *
            sustainedDutyCycle * sustainedStatusDamageRampMultiplier;
        if (cadenceDotDamageRate > 0) {
            killCadenceScore += cadenceDotDamageRate * getPoolProgress(type, type === "slash", false);
        }
    }

    if (modded.nightwatchNapalm) {
        const napalm = modded.nightwatchNapalm;
        const directHeatRate = napalm.directDamagePerSecond * dotDutyCycle;
        const directHeatScore = directHeatRate * getPoolProgress("heat", false, true);
        score += directHeatScore;
        primaryScore += directHeatScore;
        killCadenceScore += napalm.directDamagePerSecond * sustainedDutyCycle *
            getPoolProgress("heat", false, true);

        if (!statusImmuneTypes.has("heat")) {
            const heatStatusRate = napalm.heatStatusDamagePerSecond * dotDutyCycle;
            const heatStatusScore = heatStatusRate * getPoolProgress("heat", false, false);
            score += heatStatusScore;
            primaryScore += heatStatusScore;
            killCadenceScore += napalm.heatStatusDamagePerSecond * sustainedDutyCycle *
                getPoolProgress("heat", false, false);
        }
    }

    const attachedSequence = modded.attachedAttackDamageSequence;
    if (attachedSequence?.rule.attachedToDirectTarget) {
        const profile = attachedSequence.profile;
        const nonNegative = (value: number | undefined) =>
            Number.isFinite(value) ? Math.max(0, value ?? 0) : 0;
        const linkedTickCount = nonNegative(attachedSequence.rule.tickCount);
        // This fast objective uses a steady-state single-target stream: each
        // selected attack creates a linked sequence whose ticks can stack.
        // The finite Expected TTK path retains the actual tick timestamps.
        const linkedDamageRateScale = linkedTickCount * modded.fireRate * dotDutyCycle * damageRampMultiplier;
        const linkedCadenceRateScale = linkedTickCount * modded.fireRate * sustainedDutyCycle *
            killCadenceDamageRampMultiplier;
        for (const type of DAMAGE_TYPES) {
            const linkedDamageRate = nonNegative(profile.steadyStateDamageByTypePerTick?.[type]) *
                linkedDamageRateScale;
            if (linkedDamageRate > 0) {
                const directScore = linkedDamageRate * getPoolProgress(type, false, true);
                score += directScore;
                primaryScore += directScore;
            }
            const linkedCadenceDamageRate =
                nonNegative(profile.steadyStateDamageByTypePerTick?.[type]) * linkedCadenceRateScale;
            if (linkedCadenceDamageRate > 0) {
                killCadenceScore += linkedCadenceDamageRate * getPoolProgress(type, false, true);
            }
            const linkedDotRate = nonNegative(
                profile.steadyStateDotDamageByTypePerTick?.[type as StatusDamageType],
            ) * linkedTickCount * modded.fireRate * dotDutyCycle * statusDamageRampMultiplier;
            if (linkedDotRate > 0 && !statusImmuneTypes.has(type as StatusDamageType)) {
                const dotScore = linkedDotRate * getPoolProgress(type, type === "slash", false);
                score += dotScore;
                primaryScore += dotScore;
                const linkedCadenceDotRate = nonNegative(
                    profile.steadyStateDotDamageByTypePerTick?.[type as StatusDamageType],
                ) * linkedTickCount * modded.fireRate * sustainedDutyCycle * sustainedStatusDamageRampMultiplier;
                if (linkedCadenceDotRate > 0) {
                    killCadenceScore += linkedCadenceDotRate * getPoolProgress(type, type === "slash", false);
                }
            }
        }
    }

    // For one target, reaching cap pays the same individual stack damage as
    // natural expiry. The 3×H cap blast affects nearby enemies and is excluded
    // from this single-target objective score.
    let blastDamageRate = modded.blastExpectedExpiryDamagePerShot *
        modded.steadyStateTargetStatusDamageMultiplier * objectiveAttackRate;
    if (goal !== "burst") blastDamageRate *= sustainedDutyCycle;
    blastDamageRate *= damageRampMultiplier;
    if (blastDamageRate > 0) {
        const primaryBlastExpiryScore = blastDamageRate * getPoolProgress("blast", false, false);
        score += primaryBlastExpiryScore;
        primaryScore += primaryBlastExpiryScore;
    }
    const killCadenceBlastDamageRate = modded.blastExpectedExpiryDamagePerShot *
        modded.steadyStateTargetStatusDamageMultiplier * modded.fireRate * sustainedDutyCycle *
        killCadenceDamageRampMultiplier;
    if (killCadenceBlastDamageRate > 0) {
        killCadenceScore += killCadenceBlastDamageRate * getPoolProgress("blast", false, false);
    }

    // Estimate cap-triggered and on-death Blast radial value against explicitly
    // selected nearby targets. The death estimate uses the primary-only score
    // to project a kill time, then counts expected active stacks from arrivals
    // in the shorter of that time and one scaled Blast fuse. It does not feed
    // collateral back into primary TTK or simulate neighbor state/chains.
    const nearbyBlastEnemyCount = normalizeNearbyEnemyCount(targetProfileOverride?.nearbyBlastEnemyCount);
    const blastProcRate = Math.max(0, modded.procRatePerSecondByType.blast ?? 0) * dotDutyCycle;
    const wikiBlastStackCap = STATUS_EFFECT_RULES.blast.maxStacks ?? 10;
    const configuredBlastStackCap = Number.isFinite(statusStackCaps.blast)
        ? statusStackCaps.blast ?? wikiBlastStackCap
        : wikiBlastStackCap;
    const blastStackCap = Math.max(1, Math.min(wikiBlastStackCap, Math.floor(configuredBlastStackCap)));
    const blastFuseSeconds = Math.max(0, STATUS_EFFECT_RULES.blast.detonationDelaySeconds ?? 1.5) * modded.statusDurationMultiplier;
    if (nearbyBlastEnemyCount > 0 && blastProcRate > 0 && modded.blastStackHitDamagePerProc > 0) {
        const blastRadialDamagePerNeighborPerStack =
            modded.blastStackHitDamagePerProc *
            modded.steadyStateTargetStatusDamageMultiplier *
            (STATUS_EFFECT_RULES.blast.stackCapDetonationMultiplier ?? 3) *
            damageRampMultiplier * getPoolProgress("blast", false, false);
        const capProbability = poissonProbabilityAtLeast(
            blastProcRate * blastFuseSeconds,
            blastStackCap - 1,
        );
        const radialDamageRate = blastProcRate * capProbability *
            blastRadialDamagePerNeighborPerStack * nearbyBlastEnemyCount;
        if (radialDamageRate > 0) score += radialDamageRate;

        if (primaryScore > 0 && blastFuseSeconds > 0) {
            const estimatedPrimaryKillSeconds = poolTotal / primaryScore;
            const expectedStacksAtDeath = poissonExpectedCountModuloCap(
                blastProcRate * Math.min(estimatedPrimaryKillSeconds, blastFuseSeconds),
                blastStackCap,
            );
            const deathRadialDamageRate = (primaryScore / poolTotal) * expectedStacksAtDeath *
                blastRadialDamagePerNeighborPerStack * nearbyBlastEnemyCount;
            if (deathRadialDamageRate > 0) score += deathRadialDamageRate;
        }
    }

    // Vulcan Blitz is a Jat Kittag on-kill effect. In this bounded Burst
    // context, use the average direct Normal Attack hit to decide whether the
    // selected primary target is expected to die in one attack event. A kill
    // produces one non-chaining explosion event; target placement is reduced
    // to the entered neighbor count and mean distance.
    if (goal === "burst" && weapon.name === "Jat Kittag" &&
        weapon.selectedAttackName === "Normal Attack" && weapon.selectedAttackIsAreaDamage === false) {
        const vulcanEffect = effects.reduce((total, effect) => ({
            vulcanBlitzBlastDamage: total.vulcanBlitzBlastDamage + (effect?.vulcanBlitzBlastDamage ?? 0),
            vulcanBlitzMaxHealthPercent: total.vulcanBlitzMaxHealthPercent + (effect?.vulcanBlitzMaxHealthPercent ?? 0),
            vulcanBlitzRadiusMeters: Math.max(total.vulcanBlitzRadiusMeters, effect?.vulcanBlitzRadiusMeters ?? 0),
        }), {
            vulcanBlitzBlastDamage: 0,
            vulcanBlitzMaxHealthPercent: 0,
            vulcanBlitzRadiusMeters: 0,
        });
        const neighborCount = normalizeVulcanBlitzEnemyCount(targetProfileOverride?.nearbyVulcanBlitzEnemyCount);
        const averageDistance = normalizeVulcanBlitzAverageDistanceMeters(
            targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters,
        );
        const falloff = vulcanEffect.vulcanBlitzRadiusMeters > 0
            ? Math.max(0, 1 - averageDistance / vulcanEffect.vulcanBlitzRadiusMeters)
            : 0;
        if (pools.shields <= 0 && pools.overguard <= 0 && neighborCount > 0 && falloff > 0 &&
            (vulcanEffect.vulcanBlitzBlastDamage > 0 || vulcanEffect.vulcanBlitzMaxHealthPercent > 0)) {
            const expectedPrimaryHit = calculateDirectDamageToInitialPools({
                damageByType: modded.damageBreakdown,
                health: pools.health,
                shields: pools.shields,
                overguard: pools.overguard,
                armor: pools.armor,
                armorDamageReductionMultiplier: (1 - modded.heatArmorStrip) * (1 - modded.corrosiveArmorStrip),
                faction: targetFaction,
                factionDamageBonus: modded.factionDamageBonus,
                viralHealthDamageBonus: modded.viralHealthDamageBonus,
                magneticDefenseDamageBonus: modded.magneticShieldDamageBonus,
                expectedHitDamageMultiplier: critMultiplier,
                expectedDamageMultiplier: modded.damageWeightedMultishot,
                singleProjectileDamageBonus: modded.singleProjectileDamageBonus,
                damageRampMultiplier,
            });
            if (expectedPrimaryHit.totalDamage >= poolTotal - Math.max(1e-8, poolTotal * 1e-10)) {
                const maxHealthProxy = pools.health;
                const rawBlastDamage = vulcanEffect.vulcanBlitzBlastDamage +
                    maxHealthProxy * vulcanEffect.vulcanBlitzMaxHealthPercent;
                const neighborHit = calculateDirectDamageToInitialPools({
                    damageByType: { blast: rawBlastDamage * falloff },
                    health: pools.health,
                    shields: pools.shields,
                    overguard: pools.overguard,
                    armor: pools.armor,
                    faction: targetFaction,
                    factionDamageBonus: modded.factionDamageBonus,
                    expectedHitDamageMultiplier: 1,
                    expectedDamageMultiplier: 1,
                });
                score += neighborHit.totalDamage * neighborCount * modded.burstFireRate;
            }
        }
    }

    // Acid Shells is a Sobek on-kill explosion. The bounded Burst group
    // estimate emits one non-critical, non-status explosion only when the
    // expected direct Normal Attack hit kills a fresh health-only primary.
    if (goal === "burst") {
        const acidShellsEffect = effects.reduce((total, effect) => ({
            acidShellsCorrosiveDamage: total.acidShellsCorrosiveDamage + (effect?.acidShellsCorrosiveDamage ?? 0),
            acidShellsMaxHealthPercent: total.acidShellsMaxHealthPercent + (effect?.acidShellsMaxHealthPercent ?? 0),
            acidShellsRadiusMeters: Math.max(total.acidShellsRadiusMeters, effect?.acidShellsRadiusMeters ?? 0),
        }), {
            acidShellsCorrosiveDamage: 0,
            acidShellsMaxHealthPercent: 0,
            acidShellsRadiusMeters: 0,
        });
        const acidShellsEnemyCount = normalizeAcidShellsEnemyCount(targetProfileOverride?.nearbyAcidShellsEnemyCount);
        const acidShellsAverageDistance = normalizeAcidShellsAverageDistanceMeters(
            targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters,
        );
        const acidShellsContext = {
            selectedWeaponName: weapon.name,
            selectedAttackName: weapon.selectedAttackName,
            selectedAttackIsAreaDamage: weapon.selectedAttackIsAreaDamage,
            targetHasOverguard: pools.overguard > 0,
            targetHasShields: pools.shields > 0,
            selectedAcidShellsEnemyCount: acidShellsEnemyCount,
            selectedAcidShellsAverageDistanceMeters: acidShellsAverageDistance,
            selectedGoal: goal,
        };
        if (isAcidShellsBurstContextSupported(acidShellsEffect, acidShellsContext)) {
            const falloff = acidShellsEffect.acidShellsRadiusMeters > 0
                ? Math.max(0, 1 - acidShellsAverageDistance / acidShellsEffect.acidShellsRadiusMeters)
                : 0;
            const expectedPrimaryHit = calculateDirectDamageToInitialPools({
                damageByType: modded.damageBreakdown,
                health: pools.health,
                shields: pools.shields,
                overguard: pools.overguard,
                armor: pools.armor,
                armorDamageReductionMultiplier: (1 - modded.heatArmorStrip) * (1 - modded.corrosiveArmorStrip),
                faction: targetFaction,
                factionDamageBonus: modded.factionDamageBonus,
                viralHealthDamageBonus: modded.viralHealthDamageBonus,
                magneticDefenseDamageBonus: modded.magneticShieldDamageBonus,
                expectedHitDamageMultiplier: critMultiplier,
                expectedDamageMultiplier: modded.damageWeightedMultishot,
                singleProjectileDamageBonus: modded.singleProjectileDamageBonus,
                damageRampMultiplier,
            });
            if (falloff > 0 && expectedPrimaryHit.totalDamage >= poolTotal - Math.max(1e-8, poolTotal * 1e-10)) {
                const maxHealthProxy = Number.isFinite(targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath)
                    ? Math.max(0, targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath ?? 0)
                    : pools.health;
                const neighborHit = calculateDirectDamageToInitialPools({
                    damageByType: {
                        corrosive: acidShellsEffect.acidShellsCorrosiveDamage * falloff,
                        blast: maxHealthProxy * acidShellsEffect.acidShellsMaxHealthPercent * falloff,
                    },
                    health: pools.health,
                    shields: pools.shields,
                    overguard: pools.overguard,
                    armor: pools.armor,
                    faction: targetFaction,
                    factionDamageBonus: modded.factionDamageBonus,
                    expectedHitDamageMultiplier: 1,
                    expectedDamageMultiplier: 1,
                });
                score += neighborHit.totalDamage * acidShellsEnemyCount * modded.burstFireRate;
            }
        }

        // Thermagnetic Shells scores one rank-scaled Magnetic/Max-Health Blast
        // explosion for each expected direct kill in a bounded Detron Burst group.
        const thermomagneticShellsEffect = effects.reduce((total, effect) => ({
            thermomagneticShellsMagneticDamage: total.thermomagneticShellsMagneticDamage + (effect?.thermomagneticShellsMagneticDamage ?? 0),
            thermomagneticShellsMaxHealthPercent: total.thermomagneticShellsMaxHealthPercent + (effect?.thermomagneticShellsMaxHealthPercent ?? 0),
            thermomagneticShellsRadiusMeters: Math.max(total.thermomagneticShellsRadiusMeters, effect?.thermomagneticShellsRadiusMeters ?? 0),
        }), {
            thermomagneticShellsMagneticDamage: 0,
            thermomagneticShellsMaxHealthPercent: 0,
            thermomagneticShellsRadiusMeters: 0,
        });
        const thermomagneticShellsEnemyCount = normalizeThermomagneticShellsEnemyCount(
            targetProfileOverride?.nearbyThermomagneticShellsEnemyCount,
        );
        const thermomagneticShellsAverageDistance = normalizeThermomagneticShellsAverageDistanceMeters(
            targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters,
        );
        const thermomagneticShellsContext = {
            selectedWeaponName: weapon.name,
            selectedAttackName: weapon.selectedAttackName,
            selectedAttackIsAreaDamage: weapon.selectedAttackIsAreaDamage,
            targetHasOverguard: pools.overguard > 0,
            targetHasShields: pools.shields > 0,
            selectedThermomagneticShellsEnemyCount: thermomagneticShellsEnemyCount,
            selectedThermomagneticShellsAverageDistanceMeters: thermomagneticShellsAverageDistance,
            selectedGoal: goal,
        };
        if (isThermomagneticShellsBurstContextSupported(thermomagneticShellsEffect, thermomagneticShellsContext)) {
            const falloff = thermomagneticShellsEffect.thermomagneticShellsRadiusMeters > 0
                ? Math.max(0, 1 - thermomagneticShellsAverageDistance / thermomagneticShellsEffect.thermomagneticShellsRadiusMeters)
                : 0;
            const expectedPrimaryHit = calculateDirectDamageToInitialPools({
                damageByType: modded.damageBreakdown,
                health: pools.health,
                shields: pools.shields,
                overguard: pools.overguard,
                armor: pools.armor,
                armorDamageReductionMultiplier: (1 - modded.heatArmorStrip) * (1 - modded.corrosiveArmorStrip),
                faction: targetFaction,
                factionDamageBonus: modded.factionDamageBonus,
                viralHealthDamageBonus: modded.viralHealthDamageBonus,
                magneticDefenseDamageBonus: modded.magneticShieldDamageBonus,
                expectedHitDamageMultiplier: critMultiplier,
                expectedDamageMultiplier: modded.damageWeightedMultishot,
                singleProjectileDamageBonus: modded.singleProjectileDamageBonus,
                damageRampMultiplier,
            });
            if (falloff > 0 && expectedPrimaryHit.totalDamage >= poolTotal - Math.max(1e-8, poolTotal * 1e-10)) {
                const maxHealthProxy = Number.isFinite(targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath)
                    ? Math.max(0, targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath ?? 0)
                    : pools.health / (targetProfileOverride?.isSteelPathTarget === true ? 2.5 : 1);
                const neighborHit = calculateDirectDamageToInitialPools({
                    damageByType: {
                        magnetic: thermomagneticShellsEffect.thermomagneticShellsMagneticDamage * falloff,
                        blast: maxHealthProxy * thermomagneticShellsEffect.thermomagneticShellsMaxHealthPercent * falloff,
                    },
                    health: pools.health,
                    shields: pools.shields,
                    overguard: pools.overguard,
                    armor: pools.armor,
                    faction: targetFaction,
                    factionDamageBonus: modded.factionDamageBonus,
                    expectedHitDamageMultiplier: 1,
                    expectedDamageMultiplier: 1,
                });
                score += neighborHit.totalDamage * thermomagneticShellsEnemyCount * modded.burstFireRate;
            }
        }

        // Combustion Beam emits one flat Blast event after a qualifying primary
        // Beam kill. Keep it separate from weapon damage: the sourced explosion
        // has no crit/status chance and only inherits faction damage bonuses.
        const combustionBeamEffect = effects.reduce((total, effect) => ({
            combustionBeamBlastDamage: total.combustionBeamBlastDamage + (effect?.combustionBeamBlastDamage ?? 0),
            combustionBeamRadiusMeters: Math.max(total.combustionBeamRadiusMeters, effect?.combustionBeamRadiusMeters ?? 0),
        }), { combustionBeamBlastDamage: 0, combustionBeamRadiusMeters: 0 });
        const combustionBeamEnemyCount = normalizeCombustionBeamEnemyCount(
            targetProfileOverride?.nearbyCombustionBeamEnemyCount,
        );
        const combustionBeamAverageDistance = normalizeCombustionBeamAverageDistanceMeters(
            targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters,
        );
        const combustionBeamContext = {
            selectedWeaponHasBeamCompatibility: weapon.tags.includes("BEAM"),
            selectedAttackName: weapon.selectedAttackName,
            selectedAttackIsAreaDamage: weapon.selectedAttackIsAreaDamage,
            targetHasOverguard: pools.overguard > 0,
            targetHasShields: pools.shields > 0,
            selectedGoal: goal,
            selectedCombustionBeamEnemyCount: combustionBeamEnemyCount,
            selectedCombustionBeamAverageDistanceMeters: combustionBeamAverageDistance,
        };
        if (isCombustionBeamBurstContextSupported(combustionBeamEffect, combustionBeamContext)) {
            const falloff = Math.max(0, 1 - combustionBeamAverageDistance / combustionBeamEffect.combustionBeamRadiusMeters);
            const expectedPrimaryHit = calculateDirectDamageToInitialPools({
                damageByType: modded.damageBreakdown,
                health: pools.health,
                shields: pools.shields,
                overguard: pools.overguard,
                armor: pools.armor,
                armorDamageReductionMultiplier: (1 - modded.heatArmorStrip) * (1 - modded.corrosiveArmorStrip),
                faction: targetFaction,
                factionDamageBonus: modded.factionDamageBonus,
                viralHealthDamageBonus: modded.viralHealthDamageBonus,
                magneticDefenseDamageBonus: modded.magneticShieldDamageBonus,
                expectedHitDamageMultiplier: critMultiplier,
                expectedDamageMultiplier: modded.damageWeightedMultishot,
                singleProjectileDamageBonus: modded.singleProjectileDamageBonus,
                damageRampMultiplier,
            });
            if (falloff > 0 && expectedPrimaryHit.totalDamage >= poolTotal - Math.max(1e-8, poolTotal * 1e-10)) {
                const neighborHit = calculateDirectDamageToInitialPools({
                    damageByType: { blast: combustionBeamEffect.combustionBeamBlastDamage * falloff },
                    health: pools.health,
                    shields: pools.shields,
                    overguard: pools.overguard,
                    armor: pools.armor,
                    faction: targetFaction,
                    factionDamageBonus: modded.factionDamageBonus,
                    expectedHitDamageMultiplier: 1,
                    expectedDamageMultiplier: 1,
                });
                score += neighborHit.totalDamage * combustionBeamEnemyCount * modded.burstFireRate;
            }
        }
    }

    // Swipe permits Kavat Claws to hit additional targets. Kavat-specific
    // follow-through is not published, so this group-only estimate uses the
    // Wiki's generic Claws value (0.8) and leaves primary-target TTK unchanged.
    if ((goal === "burst" || goal === "scaling") && weapon.tags.includes("KAVAT_WEAPON")) {
        const swipeRankTargetCap = effects.reduce((maximum, effect) => Math.max(
            maximum,
            Number.isFinite(effect?.swipeAdditionalEnemyCount)
                ? Math.max(0, Math.floor(effect?.swipeAdditionalEnemyCount ?? 0))
                : 0,
        ), 0);
        const additionalTargets = Math.min(
            swipeRankTargetCap,
            normalizeSwipeTargetCount(targetProfileOverride?.nearbySwipeTargetCount),
        );
        if (additionalTargets > 0 && primaryScore > 0) {
            score += primaryScore * swipeAdditionalTargetDamageFactor(additionalTargets);
        }
    }

    return {
        score: Number.isFinite(score) ? score : 0,
        primaryScore: Number.isFinite(primaryScore) ? primaryScore : 0,
        killCadenceScore: Number.isFinite(killCadenceScore) ? killCadenceScore : 0,
        poolTotal,
    };
}

function scoreEffects(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    goal: OptimizeGoal,
    targetFaction: string,
    arcaneEffect?: Partial<ModEffect> | null,
    targetProfileOverride?: TargetProfileOverride | null,
    conditionalState?: ConditionalState,
    meleeStanceCombo?: MeleeAverageDpsParameters,
): number {
    const scoringConditionalState = goal === "burst"
        ? conditionalState
        : withoutBurstOnlyConditionalAssumptions(conditionalState);
    if (goal === "windowDps") {
        // Keep the shortlist proxy aligned with the exact objective: one target,
        // no kill-reset cadence, and no neighboring-target collateral.
        return scoreEffectsCore(
            weapon,
            effects,
            goal,
            targetFaction,
            arcaneEffect,
            singleTargetProfileForFixedWindow(targetProfileOverride ?? undefined),
            scoringConditionalState,
            meleeStanceCombo,
            0,
        ).primaryScore;
    }
    const normalizedArcaneEffect = arcaneEffect ? normalizeArcaneEffect(arcaneEffect) : null;
    const hasGalvanizedPerStatusKillEffect = weapon.selectedAttackIsAreaDamage !== true &&
        [...effects, normalizedArcaneEffect].some((effect) =>
            effect?.conditionalEffects?.some((conditional) =>
                conditional.trigger === "onKill" && (conditional.stats.directDamagePerStatusBonus ?? 0) > 0,
            ) === true,
        );
    const usesRealisticState = (scoringConditionalState?.mode ?? DEFAULT_CONDITIONAL_STATE.mode) === "realistic";
    if (!hasGalvanizedPerStatusKillEffect || !usesRealisticState || goal === "meleeDps") {
        return scoreEffectsCore(
            weapon, effects, goal, targetFaction, arcaneEffect, targetProfileOverride,
            scoringConditionalState, meleeStanceCombo,
        ).score;
    }

    // Estimate cadence without prior kills, then score the repeated-target
    // bonuses from that cadence in the optimizer shortlist.
    const baseline = scoreEffectsCore(
        weapon, effects, goal, targetFaction, arcaneEffect, targetProfileOverride,
        scoringConditionalState, meleeStanceCombo, 0,
    );
    if (baseline.poolTotal <= 0 || baseline.killCadenceScore <= 0) return baseline.score;
    let expectedKillRatePerSecond = baseline.killCadenceScore / baseline.poolTotal;
    let evaluation = baseline;
    // A faster assisted kill can maintain stacks that the initial target alone
    // could not. The Expected TTK proxy uses one feedback update;
    // its exact finite-encounter scorer remains separate from this shortlist.
    // Other proxy objectives retain the existing two-update estimate.
    const cadenceRefinementLimit = goal === "timeToKill" ? 1 : 2;
    for (let iteration = 0; iteration < cadenceRefinementLimit; iteration++) {
        evaluation = scoreEffectsCore(
            weapon, effects, goal, targetFaction, arcaneEffect, targetProfileOverride,
            scoringConditionalState, meleeStanceCombo, expectedKillRatePerSecond,
        );
        if (evaluation.killCadenceScore <= 0) break;
        const nextKillRatePerSecond = evaluation.killCadenceScore / evaluation.poolTotal;
        if (nextKillRatePerSecond <= expectedKillRatePerSecond * (1 + 1e-6)) break;
        expectedKillRatePerSecond = nextKillRatePerSecond;
    }
    return evaluation.score;
}
function scoreSlots(
    weapon: WeaponEntry,
    slots: (ModEntry | null)[],
    ranks: (number | undefined)[],
    goal: OptimizeGoal,
    targetFaction: string,
    arcaneEffect?: Partial<ModEffect> | null,
    baseEffects: (ModEffect | null)[] = [],
    conditionalState?: ConditionalState,
    targetProfileOverride?: TargetProfileOverride,
    effectsScratch?: (ModEffect | null)[],
    meleeStanceCombo?: MeleeAverageDpsParameters,
    tennokaiSearchProxy = false,
    vileDischargeSearchProxy = false,
): number {
    const effects = effectsScratch ?? [];
    effects.length = 0;
    for (const effect of baseEffects) effects.push(effect);
    for (let i = 0; i < slots.length; i++) {
        const m = slots[i];
        if (!m) {
            effects.push(null);
            continue;
        }
        const r = ranks[i] ?? m.fusionLimit;
        effects.push(m.effectsByRank[r] ?? m.effect);
    }
    if (goal === "tennokaiDps" && tennokaiSearchProxy) {
        const searchEffects = effects.some((effect) => effect?.tennokaiEnabled)
            ? effects
            : [...effects, { ...emptyEffect(), tennokaiEnabled: true }];
        return scoreEffectsCore(
            weapon,
            searchEffects,
            goal,
            targetFaction,
            arcaneEffect,
            targetProfileOverride,
            withoutBurstOnlyConditionalAssumptions(conditionalState),
            meleeStanceCombo,
            0,
            1,
        ).score;
    }
    if (goal === "vileDischargeDps" && vileDischargeSearchProxy) {
        return scoreEffectsCore(
            weapon,
            effects,
            goal,
            targetFaction,
            arcaneEffect,
            targetProfileOverride,
            withoutBurstOnlyConditionalAssumptions(conditionalState),
            meleeStanceCombo,
            0,
            4,
            1,
        ).score;
    }
    return scoreEffects(weapon, effects, goal, targetFaction, arcaneEffect, targetProfileOverride, conditionalState, meleeStanceCombo);
}

export function debugScoreBuild(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    goal: OptimizeGoal,
    targetFaction: string,
    arcaneEffect?: Partial<ModEffect> | null,
    targetProfileOverride?: TargetProfileOverride | null,
    conditionalState?: ConditionalState,
    meleeStanceCombo?: MeleeAverageDpsParameters,
): number {
    return scoreEffects(weapon, effects, goal, targetFaction, arcaneEffect, targetProfileOverride, conditionalState, meleeStanceCombo);
}

export function debugScoreExpectedEncounter(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    targetFaction = "",
    targetProfileOverride?: TargetProfileOverride,
    conditionalState?: ConditionalState,
    arcaneEffect?: Partial<ModEffect> | null,
): { damagePerSecond: number; timeToKillSeconds: number | null } {
    const result = debugEvaluateExpectedEncounter(
        weapon,
        effects,
        targetFaction,
        targetProfileOverride,
        conditionalState,
        arcaneEffect,
    );
    return { damagePerSecond: result.damagePerSecond, timeToKillSeconds: result.timeToKillSeconds };
}

/** Full finite-encounter output from the same path used by Expected TTK optimization. */
export function debugEvaluateExpectedEncounter(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    targetFaction = "",
    targetProfileOverride?: TargetProfileOverride,
    conditionalState?: ConditionalState,
    arcaneEffect?: Partial<ModEffect> | null,
): {
    damagePerSecond: number;
    timeToKillSeconds: number | null;
    encounter: ExpectedWeaponEncounterResult | null;
} {
    const encounterEffects = arcaneEffect
        ? [...effects, normalizeArcaneEffect(arcaneEffect)]
        : effects;
    const result = expectedEncounterScoreForEffects(
        weapon,
        encounterEffects,
        targetFaction,
        targetProfileOverride,
        conditionalState,
    );
    return {
        damagePerSecond: result.score,
        timeToKillSeconds: result.timeToKillSeconds,
        encounter: result.encounter,
    };
}

/** Score damage resolved strictly inside the fixed window. */
export function scoreStrictFixedWindowDps(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    targetFaction = "",
    targetProfileOverride?: TargetProfileOverride,
    conditionalState?: ConditionalState,
    arcaneEffect?: Partial<ModEffect> | null,
): number {
    const encounterEffects = arcaneEffect ? [...effects, normalizeArcaneEffect(arcaneEffect)] : effects;
    return expectedEncounterScoreForEffects(
        weapon, encounterEffects, targetFaction, targetProfileOverride, conditionalState,
        FIXED_WINDOW_DPS_SECONDS, undefined, true,
    ).score;
}

/** Diagnostic full-tail rate for attacks fired in [0,5s); the windowDps optimizer uses a strict damage-time cutoff. */
export function debugEvaluateFixedWindowDps(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    targetFaction = "",
    targetProfileOverride?: TargetProfileOverride,
    conditionalState?: ConditionalState,
    arcaneEffect?: Partial<ModEffect> | null,
    diagnostics?: {
        statusTicksInheritDirectDamagePerStatusBonus?: boolean;
        statusProcsInheritDirectDamagePerStatusBonusAtApplication?: boolean;
        includeStrictWindowBreakdown?: boolean;
        attackCountLimit?: number;
    },
): {
    damagePerSecond: number;
    damageInWindow: number;
    windowSeconds: number;
    timeToKillSeconds: number | null;
    encounter: ExpectedWeaponEncounterResult | null;
    strictWindowBreakdown?: {
        damageInWindow: number;
        damagePerSecond: number;
        timeToKillSeconds: number | null;
        directDamageByPool: ExpectedWeaponEncounterResult["directDamageByPool"];
        statusDamageByPool: ExpectedWeaponEncounterResult["statusDamageByPool"];
    } | null;
} {
    const encounterEffects = arcaneEffect
        ? [...effects, normalizeArcaneEffect(arcaneEffect)]
        : effects;
    const result = expectedEncounterScoreForEffects(
        weapon,
        encounterEffects,
        targetFaction,
        targetProfileOverride,
        conditionalState,
        FIXED_WINDOW_DPS_SECONDS,
        diagnostics,
        false,
    );
    const strictWindowResult = diagnostics?.includeStrictWindowBreakdown === true
        ? expectedEncounterScoreForEffects(
            weapon,
            encounterEffects,
            targetFaction,
            targetProfileOverride,
            conditionalState,
            FIXED_WINDOW_DPS_SECONDS,
            diagnostics,
            true,
        )
        : null;
    return {
        damagePerSecond: result.score,
        damageInWindow: result.encounter?.totalDamage ?? 0,
        windowSeconds: FIXED_WINDOW_DPS_SECONDS,
        timeToKillSeconds: result.timeToKillSeconds,
        encounter: result.encounter,
        ...(diagnostics?.includeStrictWindowBreakdown === true ? {
            strictWindowBreakdown: strictWindowResult?.encounter ? {
                damageInWindow: strictWindowResult.encounter.totalDamage,
                damagePerSecond: strictWindowResult.score,
                timeToKillSeconds: strictWindowResult.timeToKillSeconds,
                directDamageByPool: strictWindowResult.encounter.directDamageByPool,
                statusDamageByPool: strictWindowResult.encounter.statusDamageByPool,
            } : null,
        } : {}),
    };
}

// ── Capacity ──────────────────────────────────────────────────────────────────

function fitsCapacity(
    slots: (ModEntry | null)[],
    ranks: (number | undefined)[],
    cfg: CapacityConfig,
    pols: string[],
    extraCapacitySlots: OptimizerOptions["extraCapacitySlots"] = [],
): boolean {
    return fitsWithinCapacity(cfg, pols, slots, ranks, extraCapacitySlots);
}

function fitsReassignableCapacity(
    mods: ModEntry[],
    ranks: number[],
    slotCount: number,
    opts: OptimizerOptions,
): boolean {
    if (!opts.capacityConfig) return true;
    const defaults = [...(opts.defaultSlotPolarities ?? opts.slotPolarities ?? [])];
    while (defaults.length < slotCount) defaults.push("");
    const assignment = assignModsToSlots(mods, ranks, defaults, slotCount, true);
    const polarities = minimizePolaritiesByCapacity(
        defaults,
        assignment.slotMods,
        assignment.slotRanks,
        opts.capacityConfig,
        opts.extraCapacitySlots ?? [],
        undefined,
        opts.maxFormaCount,
        opts.lockedSlotMask ?? [],
    ).mainPolarities;
    return fitsCapacity(
        assignment.slotMods,
        assignment.slotRanks,
        opts.capacityConfig,
        polarities,
        opts.extraCapacitySlots,
    );
}

// ── Optimal polarity for a mod in a slot ─────────────────────────────────────
// When allowForma is true, we can set any polarity. The cheapest is always
// to match the mod's own polarity (halves drain). For auras we want matching too.

function bestPolarity(mod: ModEntry): string {
    return mod.polarity ?? "";
}

// ── Candidate list ────────────────────────────────────────────────────────────

interface Candidate { mod: ModEntry; rank: number; groupBit?: bigint; }

function getBlockingOptimizerEffectLines(
    mod: ModEntry,
    rank: number,
    context: Parameters<typeof getUnmodeledDamageEffectLines>[2],
): string[] {
    const effect = mod.effectsByRank[rank] ?? mod.effect;
    if (mod.path === ENERGY_CHANNEL_MOD_PATH) {
        return ["Energy Channel has no verified damage-type or target-pool model. Its manual raw next-hit Burst estimate is excluded from Auto Optimize."];
    }
    if ((effect.liftedComboCountChanceBonus ?? 0) > 0 &&
        (context?.selectedGoal !== "tennokaiDps" || context.targetHasLiftedStatus !== true)) {
        return ["Enduring Strike is eligible for Auto Optimize only for Tennokai Cycle DPS with Lifted selected as an external target status."];
    }
    const hasBlockingComboCountChance = (effect.blockingComboCountChanceBonus ?? 0) > 0;
    if (hasBlockingComboCountChance &&
        mod.path !== AMALGAM_JAVLOK_MAGAZINE_WARP_MOD_PATH &&
        (context?.selectedGoal !== "tennokaiDps" ||
            (context.selectedTennokaiBlockedHitsBetweenHeavy ?? 0) <= 0)) {
        return [(mod.name || "This mod") + " is eligible for Auto Optimize only for Tennokai Cycle DPS with at least one successful blocked enemy attack entered per cycle."];
    }
    const separateRipkasShotgunEffect = mod.path === AMALGAM_RIPKAS_TRUE_STEEL_MOD_PATH &&
        context?.selectedWeaponName === "Ripkas";
    const supportedVulcanBlitzBurst = mod.path === VULCAN_BLITZ_MOD_PATH &&
        isVulcanBlitzBurstContextSupported(effect, context);
    const supportedAcidShellsBurst = mod.path === ACID_SHELLS_MOD_PATH &&
        isAcidShellsBurstContextSupported(effect, context);
    const supportedThermomagneticShellsBurst = mod.path === THERMAGNETIC_SHELLS_MOD_PATH &&
        isThermomagneticShellsBurstContextSupported(effect, context);
    const supportedCombustionBeamBurst = mod.path === COMBUSTION_BEAM_MOD_PATH &&
        isCombustionBeamBurstContextSupported(effect, context);
    const supportedVolatileVariantSequence = mod.path === VOLATILE_VARIANT_MOD_PATH &&
        isVolatileVariantDirectSequenceContextSupported(context);
    const supportedSpontaneousSingularityBurst = mod.path === SPONTANEOUS_SINGULARITY_MOD_PATH &&
        isSpontaneousSingularityBurstContextSupported(effect, context);
    const linkedJavlokComboBoundary = mod.path === AMALGAM_JAVLOK_MAGAZINE_WARP_MOD_PATH;
    return getUnmodeledDamageEffectLines(mod, rank, context).filter((line) =>
        !(mod.path === FLUX_OVERDRIVE_MOD_PATH && line.startsWith("Flux Overdrive's rank-table fixed additive Status Chance bonus is scored;")) &&
        !line.includes("does not change the score; its opportunity-window bonus is modeled.") &&
        !(separateRipkasShotgunEffect && /Reload Speed on Shotguns|separate Shotgun equipment|Gore Chance is a utility effect/i.test(line)) &&
        !(supportedVulcanBlitzBurst && mod.path === VULCAN_BLITZ_MOD_PATH) &&
        !(supportedAcidShellsBurst && mod.path === ACID_SHELLS_MOD_PATH) &&
        !(supportedThermomagneticShellsBurst && mod.path === THERMAGNETIC_SHELLS_MOD_PATH) &&
        !(supportedCombustionBeamBurst && mod.path === COMBUSTION_BEAM_MOD_PATH) &&
        !(supportedVolatileVariantSequence && mod.path === VOLATILE_VARIANT_MOD_PATH) &&
        !(supportedSpontaneousSingularityBurst && mod.path === SPONTANEOUS_SINGULARITY_MOD_PATH) &&
        !(linkedJavlokComboBoundary && (
            /Combo Count Chance while Blocking with a Shield/i.test(line) ||
            line.includes("Amalgam Javlok Magazine Warp's rank-scaled Magazine Capacity applies to Javlok.")
        )) &&
        !line.includes("Guardian Derision's blocking taunt changes enemy targeting") &&
        !(mod.path === BHISAJ_BAL_MOD_PATH && line.startsWith("Bhisaj-Bal R") && line.includes("Status Chance remains eligible for scoring and Auto Optimize.")) &&
        !(context?.selectedGoal === "tennokaiDps" &&
            mod.path === "/Lotus/Upgrades/EmpoweredHeavyMelee/CursedSyndicateEmpoweredHeavyMeleeMod" &&
            line.includes("scores are target-damage-only.")),
    );
}

function normalizeOptimizerVariantPath(path: string): string {
    return path
        .replace(/\/(Beginner|Intermediate|Expert)\//g, "/")
        .replace(/(Beginner|Intermediate|Expert)$/g, "");
}

function getOptimizerVariantTier(path: string): "flawed" | "standard" {
    return /\/beginner\//i.test(path) || /Beginner$/i.test(path) ? "flawed" : "standard";
}

function getAllowedOwnedModRanks(mod: ModEntry, opts: OptimizerOptions): number[] {
    const exactRankCounts = opts.ownedModRankCountsByUniqueName?.[mod.uniqueName];
    if (exactRankCounts !== undefined) {
        const ownedRanks = [...new Set(Object.entries(exactRankCounts)
            .filter(([rawRank, count]) => {
                const rank = Number(rawRank);
                return Number.isInteger(rank) && rank >= 0 && rank <= mod.fusionLimit && Number.isFinite(count) && count > 0;
            })
            .map(([rawRank]) => Number(rawRank)))].sort((left, right) => left - right);
        if (opts.allowNonMaxRank) return ownedRanks;
        return ownedRanks.length > 0 ? [ownedRanks[ownedRanks.length - 1]] : [];
    }

    const maximumRank = Math.max(0, Math.min(
        mod.fusionLimit,
        opts.ownedModMaxRankByUniqueName?.[mod.uniqueName] ?? mod.fusionLimit,
    ));
    return opts.allowNonMaxRank
        ? Array.from({ length: maximumRank + 1 }, (_, rank) => rank)
        : [maximumRank];
}

function buildCandidates(allMods: ModEntry[], goal: OptimizeGoal, opts: OptimizerOptions, weapon: WeaponEntry): Candidate[] {
    const { ownedModUniqueNames, excludedModUniqueNames, targetFaction = "", lockedIncompatibilityGroups, lockedUniqueNames } = opts;
    const scoringTargetAssumptions = getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride);
    const scoringEffectContext = {
        headIsWeakPoint: scoringTargetAssumptions.headIsWeakPoint,
        selectedAttackName: weapon.selectedAttackName,
        selectedAttackTrigger: weapon.trigger,
        selectedAttackIsAreaDamage: weapon.selectedAttackIsAreaDamage,
        targetFaction,
        targetHasOverguard: scoringTargetAssumptions.overguard > 0,
        targetHasShields: scoringTargetAssumptions.shields > 0,
        selectedAttackUsesSlamDamageBonus: weapon.selectedAttackUsesSlamDamageBonus === true,
        selectedWeaponName: weapon.name,
        selectedAttackHeadshotRate: scoringTargetAssumptions.headshotHitRate,
        deadlyManeuversShotsRemaining: normalizeDeadlyManeuversShotsRemaining(opts.conditionalState?.deadlyManeuversShotsRemaining),
        criticalPrecisionHeadshotProjectiles: normalizeCriticalPrecisionHeadshotProjectiles(
            opts.conditionalState?.criticalPrecisionHeadshotProjectiles,
        ),
        unseenDreadInvisibilityActive: opts.conditionalState?.unseenDreadInvisibilityActive === true,
        criticalMutationPriorKills: normalizeCriticalMutationPriorKills(opts.conditionalState?.criticalMutationPriorKills),
        necrophagicVigorHealthDrained: normalizeNecrophagicVigorHealthDrained(opts.conditionalState?.necrophagicVigorHealthDrained),
        battacorAltFireChargeCount: normalizeBattacorAltFireChargeCount(opts.conditionalState?.battacorAltFireChargeCount),
        sentientBarrageNextDischargeReady: opts.conditionalState?.sentientBarrageNextDischargeReady === true,
        targetHasLiftedStatus: normalizeExternalStatusTypes(opts.conditionalState?.externalStatusTypes).includes("lifted"),
        strainInfectionCystsAtImpact: opts.conditionalState?.strainInfectionCystsAtImpact,
        selectedTennokaiBlockedHitsBetweenHeavy: opts.conditionalState?.tennokaiBlockedHitsBetweenHeavy ?? 0,
        selectedSwipeTargetCount: weapon.tags.includes("KAVAT_WEAPON")
            ? normalizeSwipeTargetCount(opts.targetProfileOverride?.nearbySwipeTargetCount)
            : 0,
        selectedVulcanBlitzEnemyCount: weapon.name === "Jat Kittag"
            ? normalizeVulcanBlitzEnemyCount(opts.targetProfileOverride?.nearbyVulcanBlitzEnemyCount)
            : 0,
        selectedVulcanBlitzAverageDistanceMeters: weapon.name === "Jat Kittag"
            ? normalizeVulcanBlitzAverageDistanceMeters(opts.targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters)
            : 0,
        selectedAcidShellsEnemyCount: weapon.name === "Sobek" || weapon.name === "Kuva Sobek"
            ? normalizeAcidShellsEnemyCount(opts.targetProfileOverride?.nearbyAcidShellsEnemyCount)
            : 0,
        selectedAcidShellsAverageDistanceMeters: weapon.name === "Sobek" || weapon.name === "Kuva Sobek"
            ? normalizeAcidShellsAverageDistanceMeters(opts.targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters)
            : 0,
        selectedThermomagneticShellsEnemyCount: ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name)
            ? normalizeThermomagneticShellsEnemyCount(opts.targetProfileOverride?.nearbyThermomagneticShellsEnemyCount)
            : 0,
        selectedThermomagneticShellsAverageDistanceMeters: ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name)
            ? normalizeThermomagneticShellsAverageDistanceMeters(opts.targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters)
            : 0,
        selectedWeaponHasBeamCompatibility: weapon.tags.includes("BEAM"),
        selectedCombustionBeamEnemyCount: weapon.tags.includes("BEAM")
            ? normalizeCombustionBeamEnemyCount(opts.targetProfileOverride?.nearbyCombustionBeamEnemyCount)
            : 0,
        selectedCombustionBeamAverageDistanceMeters: weapon.tags.includes("BEAM")
            ? normalizeCombustionBeamAverageDistanceMeters(opts.targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters)
            : 0,
        selectedTargetIsSteelPath: opts.targetProfileOverride?.isSteelPathTarget === true,
        selectedGoal: goal,
    };
    const precisionStrikeCanScore = goal === "scaling" || goal === "timeToKill" || goal === "windowDps";
    const hasPrecisionStrikeEffect = (mod: ModEntry): boolean => mod.path === PRECISION_STRIKE_MOD_PATH;
    const isDreadfulKillshot = (mod: ModEntry): boolean => mod.effectsByRank.some((effect) =>
        (effect.dreadfulKillshotDamageAndStatusPer75Health ?? 0) > 0,
    );
    const isDeadlyManeuvers = (mod: ModEntry): boolean => mod.effectsByRank.some((effect) =>
        (effect.deadlyManeuversHeadshotCritChanceBonus ?? 0) > 0,
    );
    const isCriticalPrecision = (mod: ModEntry): boolean => mod.effectsByRank.some((effect) =>
        (effect.criticalPrecisionCritChancePerHeadshot ?? 0) > 0,
    );
    const isUnseenDread = (mod: ModEntry): boolean => mod.effectsByRank.some((effect) =>
        (effect.unseenDreadCritDamageBonus ?? 0) > 0,
    );
    const isCriticalMutation = (mod: ModEntry): boolean => mod.path === CRITICAL_MUTATION_MOD_PATH;
    const isNecrophagicVigor = (mod: ModEntry): boolean => mod.path === NECROPHAGIC_VIGOR_MOD_PATH;
    const deadlyManeuversCanScore = goal === "burst" &&
        (weapon.name === "Magnus" || weapon.name === "Magnus Prime") &&
        weapon.selectedAttackIsAreaDamage !== true &&
        scoringTargetAssumptions.headshotHitRate > 0 &&
        normalizeDeadlyManeuversShotsRemaining(opts.conditionalState?.deadlyManeuversShotsRemaining) > 0;
    const criticalPrecisionCanScore = goal === "burst" && weapon.trigger === "Burst" && weapon.selectedAttackIsAreaDamage === false &&
        ((weapon.name === "Tiberon" && weapon.selectedAttackName === "Normal Attack") ||
            (weapon.name === "Tiberon Prime" && weapon.selectedAttackName === "Burst")) &&
        normalizeCriticalPrecisionHeadshotProjectiles(opts.conditionalState?.criticalPrecisionHeadshotProjectiles) > 0;
    const unseenDreadCanScore = goal === "burst" && weapon.name === "Dread" &&
        weapon.selectedAttackIsAreaDamage === false && opts.conditionalState?.unseenDreadInvisibilityActive === true;
    const criticalMutationCanScore = goal === "burst" &&
        (weapon.name === "Catabolyst" || weapon.name === "Coda Catabolyst") &&
        weapon.selectedAttackName === "Primary" && weapon.selectedAttackIsAreaDamage === false &&
        normalizeCriticalMutationPriorKills(opts.conditionalState?.criticalMutationPriorKills) > 0;
    const necrophagicVigorCanScore = goal === "burst" &&
        (weapon.name === "Hema" || weapon.name === "Coda Hema") &&
        weapon.selectedAttackIsAreaDamage !== true &&
        normalizeNecrophagicVigorHealthDrained(opts.conditionalState?.necrophagicVigorHealthDrained) > 0;
    const sentientBarrageCanScore = goal === "burst" && weapon.name === "Battacor" &&
        weapon.selectedAttackName === "Secondary Fire" && weapon.selectedAttackIsAreaDamage === false &&
        normalizeBattacorAltFireChargeCount(opts.conditionalState?.battacorAltFireChargeCount) > 0 &&
        opts.conditionalState?.sentientBarrageNextDischargeReady === true;
    const isSentientBarrage = (mod: ModEntry): boolean => mod.path === SENTIENT_BARRAGE_MOD_PATH;
    const isSentientIncision = (mod: ModEntry): boolean => mod.effectsByRank.some((effect) =>
        (effect.sentientIncisionDamageBonus ?? 0) > 0,
    );
    const sentientIncisionBlockedByOverguard = (mod: ModEntry): boolean =>
        goal !== "burst" && scoringEffectContext.targetHasOverguard === true && isSentientIncision(mod);
    const hasSupportedDamageRank = (mod: ModEntry): boolean =>
        !sentientIncisionBlockedByOverguard(mod) && mod.hasDamageEffect && (goal === "burst" || !isDreadfulKillshot(mod)) &&
        (!isDeadlyManeuvers(mod) || deadlyManeuversCanScore) &&
        (!isCriticalPrecision(mod) || criticalPrecisionCanScore) &&
        (!isUnseenDread(mod) || unseenDreadCanScore) &&
        (!isCriticalMutation(mod) || criticalMutationCanScore) &&
        (!isNecrophagicVigor(mod) || necrophagicVigorCanScore) &&
        (!isSentientBarrage(mod) || sentientBarrageCanScore) &&
        (precisionStrikeCanScore || !hasPrecisionStrikeEffect(mod)) &&
        getAllowedOwnedModRanks(mod, opts).some((rank) => getBlockingOptimizerEffectLines(mod, rank, scoringEffectContext).length === 0);
    const familyHasStandard = new Set<string>();
    for (const mod of allMods) {
        if (!hasSupportedDamageRank(mod)) continue;
        if (mod.isAura) continue;
        if (excludedModUniqueNames?.has(mod.uniqueName)) continue;
        if (ownedModUniqueNames && !ownedModUniqueNames.has(mod.uniqueName)) continue;
        if (lockedIncompatibilityGroups?.has(mod.incompatibilityGroup)) continue;
        if (lockedUniqueNames?.has(mod.uniqueName)) continue;
        if (mod.effect.targetFaction && !targetFaction) continue;
        if (mod.effect.targetFaction &&
            mod.effect.targetFaction.toLowerCase() !== targetFaction.toLowerCase()) continue;
        if (getOptimizerVariantTier(mod.path) !== "standard") continue;
        familyHasStandard.add(normalizeOptimizerVariantPath(mod.path));
    }
    const out: Candidate[] = [];
    for (const mod of allMods) {
        // A zero-effect parse is not a neutral optimizer choice: it means the
        // catalog effect is unsupported, so scoring it would silently omit stats.
        if (!mod.hasDamageEffect) continue;
        if (goal !== "burst" && isDreadfulKillshot(mod)) continue;
        if (isDeadlyManeuvers(mod) && !deadlyManeuversCanScore) continue;
        if (isCriticalMutation(mod) && !criticalMutationCanScore) continue;
        if (isNecrophagicVigor(mod) && !necrophagicVigorCanScore) continue;
        if (!precisionStrikeCanScore && hasPrecisionStrikeEffect(mod)) continue;
        if (mod.isAura) continue; // auras go in the aura slot, not regular slots
        if (sentientIncisionBlockedByOverguard(mod)) continue;
        if (excludedModUniqueNames?.has(mod.uniqueName)) continue;
        if (ownedModUniqueNames && !ownedModUniqueNames.has(mod.uniqueName)) continue;
        if (lockedIncompatibilityGroups?.has(mod.incompatibilityGroup)) continue;
        if (lockedUniqueNames?.has(mod.uniqueName)) continue;
        if (mod.effect.targetFaction && !targetFaction) continue;
        if (mod.effect.targetFaction &&
            mod.effect.targetFaction.toLowerCase() !== targetFaction.toLowerCase()) continue;
        const familyKey = normalizeOptimizerVariantPath(mod.path);
        if (getOptimizerVariantTier(mod.path) === "flawed" && familyHasStandard.has(familyKey)) continue;
        for (const rank of getAllowedOwnedModRanks(mod, opts).sort((a, b) => b - a)) {
            if (getBlockingOptimizerEffectLines(mod, rank, scoringEffectContext).length > 0) continue;
            out.push({ mod, rank });
        }
    }
    return out;
}

// Expose the same eligibility rules to independent optimizer audit scripts.
export function debugGetOptimizerCandidates(weapon: WeaponEntry, mods: ModEntry[], goal: OptimizeGoal, opts: OptimizerOptions) {
    return buildCandidates(mods, goal, opts, weapon).map(({ mod, rank }) => ({ mod, rank }));
}

const TENNOKAI_SEARCH_CANDIDATE_LIMIT = 24;
const VILE_DISCHARGE_SEARCH_CANDIDATE_LIMIT = 24;

function shortlistTennokaiCandidates(
    candidates: Candidate[],
    weapon: WeaponEntry,
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | undefined,
    conditionalState: ConditionalState | undefined,
    preEquippedEffects: (ModEffect | null)[],
): Candidate[] {
    const groups = new Map<string, { candidates: Candidate[]; bestScore: number; bestCandidate: Candidate; enablesTennokai: boolean }>();
    const hasEnablement = preEquippedEffects.some((effect) => effect?.tennokaiEnabled === true);
    for (const candidate of candidates) {
        const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
        const effects = [...preEquippedEffects, effect];
        if (!hasEnablement && !effect.tennokaiEnabled) {
            effects.push({ ...emptyEffect(), tennokaiEnabled: true });
        }
        const score = scoreEffectsCore(
            weapon,
            effects,
            "tennokaiDps",
            targetFaction,
            null,
            targetProfileOverride,
            withoutBurstOnlyConditionalAssumptions(conditionalState),
            undefined,
            0,
            1,
        ).score;
        const existing = groups.get(candidate.mod.uniqueName);
        if (existing) {
            existing.candidates.push(candidate);
            existing.enablesTennokai ||= effect.tennokaiEnabled === true;
            if (score > existing.bestScore) {
                existing.bestScore = score;
                existing.bestCandidate = candidate;
            }
        } else {
            groups.set(candidate.mod.uniqueName, {
                candidates: [candidate],
                bestScore: score,
                bestCandidate: candidate,
                enablesTennokai: effect.tennokaiEnabled === true,
            });
        }
    }
    const rankedGroups = [...groups.entries()].map(([uniqueName, group]) => ({ uniqueName, ...group }))
        .sort((left, right) => right.bestScore - left.bestScore || left.uniqueName.localeCompare(right.uniqueName));
    const selected = new Map<string, typeof rankedGroups[number]>();
    const addGroup = (group: typeof rankedGroups[number] | undefined) => {
        if (!group || selected.size >= TENNOKAI_SEARCH_CANDIDATE_LIMIT) return;
        selected.set(group.uniqueName, group);
    };

    // Keep every supported opportunity mod represented before filling the
    // shortlist with high-scoring general damage mods.
    for (const group of rankedGroups.filter((candidate) => candidate.enablesTennokai)) addGroup(group);

    // Keep one leading candidate from each independent damage theme so the
    // reduced beam still sees elemental, critical, and faction alternatives.
    const themeLeaders = new Map<string, typeof rankedGroups[number]>();
    for (const group of rankedGroups) {
        const theme = beamThemeSignature({ mods: [group.bestCandidate.mod], ranks: [group.bestCandidate.rank] });
        const previous = themeLeaders.get(theme);
        if (!previous || group.bestScore > previous.bestScore) themeLeaders.set(theme, group);
    }
    for (const group of [...themeLeaders.values()].sort((left, right) => right.bestScore - left.bestScore)) addGroup(group);
    for (const group of rankedGroups) addGroup(group);

    const shortlisted: Candidate[] = [];
    for (const group of selected.values()) {
        const variants = [...group.candidates];
        const ranks = [...variants].sort((left, right) => left.rank - right.rank);
        const best = group.bestCandidate;
        const selectedVariants = new Set<Candidate>([
            best,
            ranks[0],
            ranks[ranks.length - 1],
            ranks[Math.floor((ranks.length - 1) / 2)],
        ]);
        shortlisted.push(...selectedVariants);
    }
    return shortlisted;
}

function shortlistVileDischargeCandidates(
    candidates: Candidate[],
    weapon: WeaponEntry,
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | undefined,
    conditionalState: ConditionalState | undefined,
    preEquippedEffects: (ModEffect | null)[],
): Candidate[] {
    const vileAnchor = candidates.find((candidate) => candidate.mod.path === VILE_DISCHARGE_MOD_PATH);
    if (!vileAnchor) return candidates;
    const vileAnchorEffect = vileAnchor.mod.effectsByRank[vileAnchor.rank] ?? vileAnchor.mod.effect;
    const groups = new Map<string, { candidates: Candidate[]; bestScore: number; bestCandidate: Candidate }>();
    for (const candidate of candidates) {
        const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
        const effects = candidate.mod.path === VILE_DISCHARGE_MOD_PATH
            ? [...preEquippedEffects, effect]
            : [...preEquippedEffects, vileAnchorEffect, effect];
        const score = scoreEffectsCore(
            weapon,
            effects,
            "vileDischargeDps",
            targetFaction,
            null,
            targetProfileOverride,
            withoutBurstOnlyConditionalAssumptions(conditionalState),
            undefined,
            0,
            4,
            1,
        ).score;
        const existing = groups.get(candidate.mod.uniqueName);
        if (existing) {
            existing.candidates.push(candidate);
            if (score > existing.bestScore) {
                existing.bestScore = score;
                existing.bestCandidate = candidate;
            }
        } else {
            groups.set(candidate.mod.uniqueName, {
                candidates: [candidate],
                bestScore: score,
                bestCandidate: candidate,
            });
        }
    }
    const rankedGroups = [...groups.entries()]
        .map(([uniqueName, group]) => ({ uniqueName, ...group }))
        .sort((left, right) => right.bestScore - left.bestScore || left.uniqueName.localeCompare(right.uniqueName));
    const selected = new Map<string, typeof rankedGroups[number]>();
    const addGroup = (group: typeof rankedGroups[number] | undefined) => {
        if (!group || selected.size >= VILE_DISCHARGE_SEARCH_CANDIDATE_LIMIT) return;
        selected.set(group.uniqueName, group);
    };
    addGroup(rankedGroups.find((group) => group.bestCandidate.mod.path === VILE_DISCHARGE_MOD_PATH));
    const themeLeaders = new Map<string, typeof rankedGroups[number]>();
    for (const group of rankedGroups) {
        const theme = beamThemeSignature({ mods: [group.bestCandidate.mod], ranks: [group.bestCandidate.rank] });
        const previous = themeLeaders.get(theme);
        if (!previous || group.bestScore > previous.bestScore) themeLeaders.set(theme, group);
    }
    for (const group of [...themeLeaders.values()].sort((left, right) => right.bestScore - left.bestScore)) addGroup(group);
    for (const group of rankedGroups) addGroup(group);

    const shortlisted: Candidate[] = [];
    for (const group of selected.values()) {
        const ranks = [...group.candidates].sort((left, right) => left.rank - right.rank);
        shortlisted.push(...new Set([
            group.bestCandidate,
            ranks[0],
            ranks[ranks.length - 1],
            ranks[Math.floor((ranks.length - 1) / 2)],
        ]));
    }
    return shortlisted;
}

// ── Polarity-aware slot assignment ────────────────────────────────────────────
// For each mod (sorted by savings potential: largest drain difference wins first pick),
// assign it to the unoccupied slot with the minimum effective drain.
// If allowForma, every slot can take any polarity — we just set the slot polarity
// to match the mod's own polarity for minimum cost.

function assignModsToSlotsWithinFormaLimit(
    mods: ModEntry[],
    ranks: number[],
    slotPolarities: string[],
    slotCount: number,
    allowForma: boolean,
    maxFormaCount?: number,
): { slotMods: (ModEntry | null)[]; slotRanks: number[]; resultPolarities: string[] } {
    const slotMods:    (ModEntry | null)[] = Array(slotCount).fill(null);
    const slotRanks:   number[]            = Array(slotCount).fill(0);
    const resultPols:  string[]            = [...slotPolarities];
    while (resultPols.length < slotCount) resultPols.push("");
    const emptyResult = { slotMods, slotRanks, resultPolarities: resultPols };
    if (mods.length > slotCount || slotCount <= 0) return emptyResult;

    // Elemental mods keep their relative order because it determines combinations.
    // Other mods are interchangeable for damage, so the assignment may reorder them
    // to find a legal low-drain arrangement across the actual slot polarities.
    const elementalIndices: number[] = [];
    const otherIndices: number[] = [];
    for (let index = 0; index < mods.length; index++) {
        const rank = ranks[index] ?? mods[index].fusionLimit;
        const effect = mods[index].effectsByRank[rank] ?? mods[index].effect;
        if (hasPrimaryElementContribution(effect)) elementalIndices.push(index);
        else otherIndices.push(index);
    }
    if (otherIndices.length >= 31) return emptyResult;

    const allOtherMask = (1 << otherIndices.length) - 1;
    const maskWidth = allOtherMask + 1;
    const requestedFormaCount = Number.isFinite(maxFormaCount) ? Math.floor(maxFormaCount!) : slotCount;
    const formaLimit = allowForma ? Math.max(0, Math.min(slotCount, requestedFormaCount)) : 0;
    const formaWidth = formaLimit + 1;
    const stateCount = (slotCount + 1) * (elementalIndices.length + 1) * maskWidth * formaWidth;
    const visited = new Uint8Array(stateCount);
    const drainCost = new Float64Array(stateCount);
    const choiceKind = new Uint8Array(stateCount);
    const choiceModIndex = new Int16Array(stateCount);
    choiceKind.fill(255);
    choiceModIndex.fill(-1);
    const otherBitByModIndex = new Int16Array(mods.length);
    otherBitByModIndex.fill(-1);
    otherIndices.forEach((modIndex, bitIndex) => { otherBitByModIndex[modIndex] = bitIndex; });

    const slotBaseDrainCost = Array.from({ length: mods.length }, () => new Float64Array(slotCount));
    const slotFormaDrainCost = Array.from({ length: mods.length }, () => new Float64Array(slotCount));
    const slotCanForma = Array.from({ length: mods.length }, () => new Uint8Array(slotCount));
    for (let modIndex = 0; modIndex < mods.length; modIndex++) {
        const mod = mods[modIndex];
        const rank = ranks[modIndex] ?? mod.fusionLimit;
        for (let slot = 0; slot < slotCount; slot++) {
            const basePolarity = resultPols[slot] ?? "";
            slotBaseDrainCost[modIndex][slot] = effectiveDrain(mod, basePolarity, rank);
            const targetPolarity = mod.polarity ?? "";
            if (allowForma && targetPolarity && targetPolarity !== basePolarity) {
                slotCanForma[modIndex][slot] = 1;
                slotFormaDrainCost[modIndex][slot] = effectiveDrain(mod, targetPolarity, rank);
            }
        }
    }

    const stateKey = (slotIndex: number, elementIndex: number, otherMask: number, formsRemaining: number) =>
        ((slotIndex * (elementalIndices.length + 1) + elementIndex) * maskWidth + otherMask) * formaWidth + formsRemaining;

    const findPlacement = (slotIndex: number, elementIndex: number, otherMask: number, formsRemaining: number): boolean => {
        const key = stateKey(slotIndex, elementIndex, otherMask, formsRemaining);
        if (visited[key]) return Number.isFinite(drainCost[key]);
        visited[key] = 1;
        drainCost[key] = Number.POSITIVE_INFINITY;

        if (elementIndex >= elementalIndices.length && otherMask === allOtherMask) {
            drainCost[key] = 0;
            return true;
        }
        const remainingMods = elementalIndices.length - elementIndex + otherIndices.length - popCount(otherMask);
        if (slotIndex >= slotCount || remainingMods > slotCount - slotIndex) return false;

        const consider = (
            modIndex: number,
            nextElementIndex: number,
            nextOtherMask: number,
            kind: number,
            usesForma: boolean,
        ) => {
            const nextFormsRemaining = formsRemaining - (usesForma ? 1 : 0);
            if (nextFormsRemaining < 0 || !findPlacement(slotIndex + 1, nextElementIndex, nextOtherMask, nextFormsRemaining)) return;
            const tailKey = stateKey(slotIndex + 1, nextElementIndex, nextOtherMask, nextFormsRemaining);
            const slotDrain = usesForma ? slotFormaDrainCost[modIndex][slotIndex] : slotBaseDrainCost[modIndex][slotIndex];
            const nextDrainCost = drainCost[tailKey] + slotDrain;
            if (nextDrainCost < drainCost[key] - 1e-9) {
                drainCost[key] = nextDrainCost;
                choiceKind[key] = kind;
                choiceModIndex[key] = modIndex;
            }
        };

        // Preserve the old branch order on exact drain ties; among those options,
        // baseline polarity is considered before adding a Forma to a slot.
        if (findPlacement(slotIndex + 1, elementIndex, otherMask, formsRemaining)) {
            const skippedKey = stateKey(slotIndex + 1, elementIndex, otherMask, formsRemaining);
            drainCost[key] = drainCost[skippedKey];
            choiceKind[key] = 0;
        }
        if (elementIndex < elementalIndices.length) {
            const modIndex = elementalIndices[elementIndex];
            consider(modIndex, elementIndex + 1, otherMask, 1, false);
            if (slotCanForma[modIndex][slotIndex]) consider(modIndex, elementIndex + 1, otherMask, 2, true);
        }
        for (let otherIndex = 0; otherIndex < otherIndices.length; otherIndex++) {
            const bit = 1 << otherIndex;
            if ((otherMask & bit) !== 0) continue;
            const modIndex = otherIndices[otherIndex];
            consider(modIndex, elementIndex, otherMask | bit, 3, false);
            if (slotCanForma[modIndex][slotIndex]) consider(modIndex, elementIndex, otherMask | bit, 4, true);
        }
        return Number.isFinite(drainCost[key]);
    };

    if (!findPlacement(0, 0, 0, formaLimit)) return emptyResult;
    let slot = 0;
    let elementIndex = 0;
    let otherMask = 0;
    let formsRemaining = formaLimit;
    while (elementIndex < elementalIndices.length || otherMask !== allOtherMask) {
        const key = stateKey(slot, elementIndex, otherMask, formsRemaining);
        const kind = choiceKind[key];
        if (kind === 0) {
            slot++;
            continue;
        }
        const modIndex = choiceModIndex[key];
        const mod = mods[modIndex];
        slotMods[slot] = mod;
        slotRanks[slot] = ranks[modIndex] ?? mod.fusionLimit;
        const usesForma = kind === 2 || kind === 4;
        if (usesForma) {
            resultPols[slot] = mod.polarity ?? resultPols[slot] ?? "";
            formsRemaining--;
        }
        if (kind === 1 || kind === 2) elementIndex++;
        else otherMask |= 1 << otherBitByModIndex[modIndex];
        slot++;
    }

    return emptyResult;
}

export function assignModsToSlots(
    mods: ModEntry[],
    ranks: number[],
    slotPolarities: string[],
    slotCount: number,
    allowForma: boolean,
    maxFormaCount?: number,
): { slotMods: (ModEntry | null)[]; slotRanks: number[]; resultPolarities: string[] } {
    if (allowForma && maxFormaCount !== undefined) {
        return assignModsToSlotsWithinFormaLimit(mods, ranks, slotPolarities, slotCount, allowForma, maxFormaCount);
    }

    const slotMods: (ModEntry | null)[] = Array(slotCount).fill(null);
    const slotRanks: number[] = Array(slotCount).fill(0);
    const resultPolarities: string[] = [...slotPolarities];
    while (resultPolarities.length < slotCount) resultPolarities.push("");
    const emptyResult = { slotMods, slotRanks, resultPolarities };
    if (mods.length > slotCount || slotCount <= 0) return emptyResult;

    const elementalIndices: number[] = [];
    const otherIndices: number[] = [];
    for (let index = 0; index < mods.length; index++) {
        const rank = ranks[index] ?? mods[index].fusionLimit;
        const effect = mods[index].effectsByRank[rank] ?? mods[index].effect;
        if (hasPrimaryElementContribution(effect)) elementalIndices.push(index);
        else otherIndices.push(index);
    }
    if (otherIndices.length >= 31) return emptyResult;

    const allOtherMask = (1 << otherIndices.length) - 1;
    const maskWidth = allOtherMask + 1;
    const stateCount = (slotCount + 1) * (elementalIndices.length + 1) * maskWidth;
    const visited = new Uint8Array(stateCount);
    const formaCost = new Int16Array(stateCount);
    const drainCost = new Float64Array(stateCount);
    const choiceKind = new Uint8Array(stateCount);
    const choiceModIndex = new Int16Array(stateCount);
    const otherBitByModIndex = new Int16Array(mods.length);
    otherBitByModIndex.fill(-1);
    otherIndices.forEach((modIndex, bitIndex) => { otherBitByModIndex[modIndex] = bitIndex; });

    const slotFormaCost = Array.from({ length: mods.length }, () => new Int16Array(slotCount));
    const slotDrainCost = Array.from({ length: mods.length }, () => new Int16Array(slotCount));
    for (let modIndex = 0; modIndex < mods.length; modIndex++) {
        const mod = mods[modIndex];
        const rank = ranks[modIndex] ?? mod.fusionLimit;
        for (let slot = 0; slot < slotCount; slot++) {
            const basePolarity = resultPolarities[slot] ?? "";
            const assignedPolarity = allowForma && mod.polarity ? mod.polarity : basePolarity;
            slotFormaCost[modIndex][slot] = allowForma && assignedPolarity !== basePolarity ? 1 : 0;
            slotDrainCost[modIndex][slot] = effectiveDrain(mod, assignedPolarity, rank);
        }
    }

    const stateKey = (slotIndex: number, elementIndex: number, otherMask: number) =>
        (slotIndex * (elementalIndices.length + 1) + elementIndex) * maskWidth + otherMask;
    const findPlacement = (slotIndex: number, elementIndex: number, otherMask: number): boolean => {
        const key = stateKey(slotIndex, elementIndex, otherMask);
        if (visited[key]) return formaCost[key] >= 0;
        visited[key] = 1;
        formaCost[key] = -1;
        drainCost[key] = Number.POSITIVE_INFINITY;
        choiceModIndex[key] = -1;
        if (elementIndex >= elementalIndices.length && otherMask === allOtherMask) {
            formaCost[key] = 0;
            drainCost[key] = 0;
            return true;
        }
        const remainingMods = elementalIndices.length - elementIndex + otherIndices.length - popCount(otherMask);
        if (slotIndex >= slotCount || remainingMods > slotCount - slotIndex) return false;

        const consider = (modIndex: number, nextElementIndex: number, nextOtherMask: number, kind: number) => {
            if (!findPlacement(slotIndex + 1, nextElementIndex, nextOtherMask)) return;
            const tailKey = stateKey(slotIndex + 1, nextElementIndex, nextOtherMask);
            const nextFormaCost = formaCost[tailKey] + slotFormaCost[modIndex][slotIndex];
            const nextDrainCost = drainCost[tailKey] + slotDrainCost[modIndex][slotIndex];
            if (formaCost[key] < 0 || nextFormaCost < formaCost[key]
                || (nextFormaCost === formaCost[key] && nextDrainCost < drainCost[key])) {
                formaCost[key] = nextFormaCost;
                drainCost[key] = nextDrainCost;
                choiceKind[key] = kind;
                choiceModIndex[key] = modIndex;
            }
        };

        if (findPlacement(slotIndex + 1, elementIndex, otherMask)) {
            const skippedKey = stateKey(slotIndex + 1, elementIndex, otherMask);
            formaCost[key] = formaCost[skippedKey];
            drainCost[key] = drainCost[skippedKey];
            choiceKind[key] = 0;
        }
        if (elementIndex < elementalIndices.length) consider(elementalIndices[elementIndex], elementIndex + 1, otherMask, 1);
        for (let otherIndex = 0; otherIndex < otherIndices.length; otherIndex++) {
            const bit = 1 << otherIndex;
            if ((otherMask & bit) !== 0) continue;
            consider(otherIndices[otherIndex], elementIndex, otherMask | bit, 2);
        }
        return formaCost[key] >= 0;
    };

    if (!findPlacement(0, 0, 0)) return emptyResult;
    let slot = 0;
    let elementIndex = 0;
    let otherMask = 0;
    while (elementIndex < elementalIndices.length || otherMask !== allOtherMask) {
        const key = stateKey(slot, elementIndex, otherMask);
        const kind = choiceKind[key];
        if (kind === 0) { slot++; continue; }
        const modIndex = choiceModIndex[key];
        const mod = mods[modIndex];
        slotMods[slot] = mod;
        slotRanks[slot] = ranks[modIndex] ?? mod.fusionLimit;
        if (allowForma && mod.polarity) resultPolarities[slot] = mod.polarity;
        if (kind === 1) elementIndex++;
        else otherMask |= 1 << otherBitByModIndex[modIndex];
        slot++;
    }
    return emptyResult;
}

function popCount(value: number): number {
    let remaining = value;
    let count = 0;
    while (remaining !== 0) {
        remaining &= remaining - 1;
        count++;
    }
    return count;
}

export function minimizePolaritiesByCapacity(
    baseMainPolarities: string[],
    slotMods: (ModEntry | null)[],
    slotRanks: number[],
    capacityConfig?: CapacityConfig,
    extraCapacitySlots: Array<{ mod: ModEntry; rank: number; polarity: string }> = [],
    exilus?: { mod: ModEntry | null; rank: number; basePolarity: string },
    maxAdditionalPolarities?: number,
    lockedSlotMask: boolean[] = [],
): { mainPolarities: string[]; exilusPolarity: string } {
    const mainPolarities = [...baseMainPolarities];
    while (mainPolarities.length < slotMods.length) mainPolarities.push("");
    let exilusPolarity = exilus?.basePolarity ?? "";

    // Forma changes a specific slot. A polarity already present in another slot
    // cannot be moved for free, so capacity planning must preserve slot positions.
    if (!capacityConfig) return { mainPolarities, exilusPolarity };

    type FormaCandidate = {
        kind: "main" | "exilus";
        index: number;
        polarity: string;
        savings: number;
    };
    const candidates: FormaCandidate[] = [];
    for (let index = 0; index < slotMods.length; index++) {
        const mod = slotMods[index];
        const targetPolarity = mod?.polarity ?? "";
        if (!mod || !targetPolarity || lockedSlotMask[index] || targetPolarity === mainPolarities[index]) continue;
        const rank = slotRanks[index] ?? mod.fusionLimit;
        const savings = effectiveDrain(mod, mainPolarities[index], rank) - effectiveDrain(mod, targetPolarity, rank);
        if (savings > 0) candidates.push({ kind: "main", index, polarity: targetPolarity, savings });
    }
    if (exilus?.mod && exilus.mod.polarity && exilus.mod.polarity !== exilusPolarity) {
        const savings = effectiveDrain(exilus.mod, exilusPolarity, exilus.rank)
            - effectiveDrain(exilus.mod, exilus.mod.polarity, exilus.rank);
        if (savings > 0) candidates.push({ kind: "exilus", index: -1, polarity: exilus.mod.polarity, savings });
    }
    candidates.sort((left, right) => right.savings - left.savings);

    const capacitySlots = exilus?.mod
        ? [...extraCapacitySlots, { mod: exilus.mod, rank: exilus.rank, polarity: exilusPolarity }]
        : extraCapacitySlots;
    let usedCapacity = 0;
    for (let index = 0; index < slotMods.length; index++) {
        const mod = slotMods[index];
        if (!mod) continue;
        usedCapacity += effectiveDrain(mod, mainPolarities[index] ?? "", slotRanks[index] ?? mod.fusionLimit);
    }
    for (const slot of capacitySlots) {
        usedCapacity += effectiveDrain(slot.mod, slot.polarity, slot.rank);
    }
    const availableCapacity = totalModCapacity(capacityConfig);
    const formaLimit = Math.max(0, Math.min(candidates.length, maxAdditionalPolarities ?? candidates.length));
    let formsUsed = 0;
    for (const candidate of candidates) {
        if (usedCapacity <= availableCapacity || formsUsed >= formaLimit) break;
        usedCapacity -= candidate.savings;
        if (candidate.kind === "main") mainPolarities[candidate.index] = candidate.polarity;
        else exilusPolarity = candidate.polarity;
        formsUsed++;
    }

    return { mainPolarities, exilusPolarity };
}

function getCapacityAwarePolarities(
    slotMods: (ModEntry | null)[],
    slotRanks: number[],
    slotCount: number,
    opts: OptimizerOptions,
    exilus?: { mod: ModEntry | null; rank: number; basePolarity: string },
): { mainPolarities: string[]; exilusPolarity: string } {
    const paddedDefaults = [...(opts.defaultSlotPolarities ?? opts.slotPolarities ?? [])];
    while (paddedDefaults.length < slotCount) paddedDefaults.push("");
    if (!opts.allowForma) {
        const mainPolarities = [...(opts.slotPolarities ?? [])];
        while (mainPolarities.length < slotCount) mainPolarities.push("");
        return { mainPolarities, exilusPolarity: exilus?.basePolarity ?? (opts.exilusPolarity ?? "") };
    }
    return minimizePolaritiesByCapacity(
        paddedDefaults,
        slotMods,
        slotRanks,
        opts.capacityConfig,
        opts.extraCapacitySlots ?? [],
        exilus,
        opts.maxFormaCount,
        opts.lockedSlotMask ?? [],
    );
}

// ── Beam search ───────────────────────────────────────────────────────────────
// Scores each candidate set using the REAL slot polarities (or optimal forma
// polarities if allowForma is set) — this avoids over-conservative capacity
// rejection that was killing builds with polarity-matched mods.

// The optimizer needs enough search breadth to preserve synergistic element packages
// such as Viral + faction damage + status support, even when their partial builds look
// weaker than crit/heat-heavy shells early in the search.
const BEAM_WIDTH = 512;
const BEAM_WIDTH_PER_FILLED_COUNT = 128;
const BEAM_WIDTH_PER_THEME = 48;
// Fixed-window DPS has a bounded exact refinement pass after this proxy beam.
// Keep its lower beam separate from Expected TTK until both objectives pass the
// full exact-winner and local-neighborhood checks at the same reduced breadth.
const WINDOW_DPS_BEAM_WIDTH = 512;
const WINDOW_DPS_BEAM_WIDTH_PER_FILLED_COUNT = 128;
const WINDOW_DPS_BEAM_WIDTH_PER_THEME = 48;
const EXPECTED_ENCOUNTER_SEED_LIMIT = 12;
// Fixed-window scoring depends on finite status timing more than its fast proxy
// captures. Exact-score more proxy-diverse finalists without widening the beam.
const WINDOW_DPS_ENCOUNTER_SEED_LIMIT = 24;
const COMBO_REFINE_SHORTLIST = 10;
const COMBO_REFINE_MAX_SWAPS = 3;

interface BeamState {
    mods: (ModEntry | null)[];
    ranks: (number | undefined)[];
    usedGroupMask: bigint;
    score: number;
    filledCount: number;
    /** Running capacity before Forma reductions, including fixed extra slots. */
    capacityUsed: number;
    /** Descending per-slot capacity savings available by changing polarity. */
    formaSavings: number[];
    /** With Forma, compact slot search can stop filling once the first slot is left empty. */
    closed?: boolean;
}

function hasPrimaryElementContribution(effect: ModEffect): boolean {
    const hasDirectElement = (effect.heatBonus ?? 0) > 0 ||
        (effect.coldBonus ?? 0) > 0 ||
        (effect.electricityBonus ?? 0) > 0 ||
        (effect.toxinBonus ?? 0) > 0;
    if (hasDirectElement) return true;
    return (effect.conditionalEffects ?? []).some((conditional) =>
        (conditional.stats.heatBonus ?? 0) > 0 ||
        (conditional.stats.coldBonus ?? 0) > 0 ||
        (conditional.stats.electricityBonus ?? 0) > 0 ||
        (conditional.stats.toxinBonus ?? 0) > 0,
    );
}

export function getBeamStateSignature(
    mods: (ModEntry | null)[],
    ranks: (number | undefined)[],
    allowForma: boolean,
): string {
    const elementOrder: string[] = [];
    const orderIndependentMods: string[] = [];
    const placedMods: string[] = [];

    for (let index = 0; index < mods.length; index++) {
        const mod = mods[index];
        if (!mod) {
            if (!allowForma) placedMods.push("_");
            continue;
        }

        const rank = ranks[index] ?? mod.fusionLimit;
        const token = `${mod.uniqueName}@${rank}`;
        const effect = mod.effectsByRank[rank] ?? mod.effect;
        const directElement = (effect.heatBonus ?? 0) > 0 ||
            (effect.coldBonus ?? 0) > 0 ||
            (effect.electricityBonus ?? 0) > 0 ||
            (effect.toxinBonus ?? 0) > 0;
        const conditionalElement = (effect.conditionalEffects ?? []).some((conditional) =>
            (conditional.stats.heatBonus ?? 0) > 0 ||
            (conditional.stats.coldBonus ?? 0) > 0 ||
            (conditional.stats.electricityBonus ?? 0) > 0 ||
            (conditional.stats.toxinBonus ?? 0) > 0,
        );

        if (directElement || conditionalElement) elementOrder.push(token);
        if (!directElement && !conditionalElement) orderIndependentMods.push(token);
        if (!allowForma) placedMods.push(token);
    }

    // Without Forma, slot placement can change whether a build fits capacity, so keep
    // physical positions. With Forma, non-element mods can be freely reassigned; only
    // the direct and conditional elemental sequences affect damage composition.
    if (!allowForma) return placedMods.join("|");
    return [
        `elements:${elementOrder.join(">")}`,
        `other:${orderIndependentMods.sort().join("|")}`,
    ].join(";");
}

function beamStateSignature(state: BeamState, allowForma: boolean): string {
    return getBeamStateSignature(state.mods, state.ranks, allowForma);
}

function beamThemeSignature(state: Pick<BeamState, "mods" | "ranks">): string {
    const tags = new Set<string>();
    for (let index = 0; index < state.mods.length; index++) {
        const mod = state.mods[index];
        if (!mod) continue;
        const rank = state.ranks[index] ?? mod.fusionLimit;
        const effect = mod.effectsByRank[rank] ?? mod.effect;
        if (effect.tennokaiEnabled) tags.add("tennokai");
        if ((effect.tennokaiOpportunityChanceBonus ?? 0) > 0 || (effect.tennokaiOpportunityEveryHits ?? 0) > 0) {
            tags.add("tennokai-opportunity");
        }
        if ((effect.coldBonus ?? 0) > 0) tags.add("cold");
        if ((effect.heatBonus ?? 0) > 0) tags.add("heat");
        if ((effect.toxinBonus ?? 0) > 0) tags.add("toxin");
        if ((effect.electricityBonus ?? 0) > 0) tags.add("electricity");
        if ((effect.viralBonus ?? 0) > 0) tags.add("viral");
        if ((effect.corrosiveBonus ?? 0) > 0) tags.add("corrosive");
        if ((effect.radiationBonus ?? 0) > 0) tags.add("radiation");
        if ((effect.gasBonus ?? 0) > 0) tags.add("gas");
        if ((effect.magneticBonus ?? 0) > 0) tags.add("magnetic");
        if ((effect.blastBonus ?? 0) > 0) tags.add("blast");
        if ((effect.factionDamageBonus ?? 0) > 0 && effect.targetFaction) tags.add(`faction:${effect.targetFaction.toLowerCase()}`);
        if ((effect.directDamagePerStatusBonus ?? 0) > 0) tags.add("per-status");
        if ((effect.conditionOverloadDamagePerStatusBonus ?? 0) > 0) tags.add("per-status");
        if (
            (effect.critChanceBonus ?? 0) > 0 ||
            (effect.heavyAttackCritChanceBonus ?? 0) > 0 ||
            (effect.slideAttackCritChanceBonus ?? 0) > 0 ||
            (effect.critMultBonus ?? 0) > 0 ||
            (effect.strainInfectionCritDamagePerCyst ?? 0) > 0 ||
            (effect.criticalMutationCritChanceAndDamagePerKill ?? 0) > 0
        ) tags.add("crit");
    }
    return [...tags].sort().join("|");
}

function beamSearch(
    weapon: WeaponEntry,
    candidates: Candidate[],
    goal: OptimizeGoal,
    slotCount: number,
    opts: OptimizerOptions,
    useTennokaiSearchProxy = false,
    useVileDischargeSearchProxy = false,
): {
    mods: ModEntry[];
    ranks: number[];
    expectedEncounterSeeds: Array<{ mods: ModEntry[]; ranks: number[] }>;
    tennokaiSearchSeeds: Array<{ mods: ModEntry[]; ranks: number[] }>;
    vileDischargeSearchSeeds: Array<{ mods: ModEntry[]; ranks: number[] }>;
    scoreCache: Map<string, number>;
} {
    const {
        capacityConfig,
        targetFaction = "",
        allowForma = false,
        extraCapacitySlots = [],
        preEquippedEffects = [],
        lockedSlots = [],
        lockedSlotRanks = [],
    } = opts;
    const compactSlotSearch = !lockedSlots.some(Boolean);
    const compactFormaSearch = allowForma && compactSlotSearch;
    const compactCapacityCache = new Map<string, boolean>();
    const defaultPolarities = [...(opts.defaultSlotPolarities ?? opts.slotPolarities ?? [])];
    while (defaultPolarities.length < slotCount) defaultPolarities.push("");
    const availableForma = Math.max(0, opts.maxFormaCount ?? slotCount);
    const incompatibilityGroupBits = new Map<string, bigint>();
    let nextIncompatibilityGroupBit = 0n;
    const getIncompatibilityGroupBit = (group: string): bigint => {
        let bit = incompatibilityGroupBits.get(group);
        if (bit === undefined) {
            bit = 1n << nextIncompatibilityGroupBit;
            nextIncompatibilityGroupBit++;
            incompatibilityGroupBits.set(group, bit);
        }
        return bit;
    };
    for (const mod of lockedSlots) {
        if (mod) getIncompatibilityGroupBit(mod.incompatibilityGroup);
    }
    for (const candidate of candidates) {
        candidate.groupBit = getIncompatibilityGroupBit(candidate.mod.incompatibilityGroup);
    }
    let lockedGroupMask = 0n;
    for (const mod of lockedSlots) {
        if (mod) lockedGroupMask |= getIncompatibilityGroupBit(mod.incompatibilityGroup);
    }
    const capacityLimit = capacityConfig ? totalModCapacity(capacityConfig) : Number.POSITIVE_INFINITY;
    const fixedExtraCapacity = capacityConfig
        ? extraCapacitySlots.reduce((total, extra) => total + effectiveDrain(extra.mod, extra.polarity, extra.rank), 0)
        : 0;
    const scoreEffectsScratch: (ModEffect | null)[] = [];
    const beamWidth = useTennokaiSearchProxy
        ? 10
        : goal === "windowDps" ? WINDOW_DPS_BEAM_WIDTH : BEAM_WIDTH;
    const beamWidthPerFilledCount = useTennokaiSearchProxy
        ? 6
        : goal === "windowDps" ? WINDOW_DPS_BEAM_WIDTH_PER_FILLED_COUNT : BEAM_WIDTH_PER_FILLED_COUNT;
    const beamWidthPerTheme = useTennokaiSearchProxy
        ? 3
        : goal === "windowDps" ? WINDOW_DPS_BEAM_WIDTH_PER_THEME : BEAM_WIDTH_PER_THEME;
    const stateHasTennokaiEnablement = (state: BeamState) => state.mods.some((mod, index) => {
        if (!mod) return false;
        const rank = state.ranks[index] ?? mod.fusionLimit;
        return mod.effectsByRank[rank]?.tennokaiEnabled === true || mod.effect.tennokaiEnabled === true;
    }) || preEquippedEffects.some((effect) => effect?.tennokaiEnabled === true);

    const insertFormaSaving = (savings: number[], saving: number): number[] => {
        let insertAt = 0;
        while (insertAt < savings.length && savings[insertAt] >= saving) insertAt++;
        return [...savings.slice(0, insertAt), saving, ...savings.slice(insertAt)];
    };

    let initialCapacityUsed = fixedExtraCapacity;
    const initialFormaSavings: number[] = [];
    if (capacityConfig && allowForma) {
        for (let index = 0; index < lockedSlots.length; index++) {
            const mod = lockedSlots[index];
            if (!mod) continue;
            const rank = lockedSlotRanks[index] ?? mod.fusionLimit;
            const basePolarity = defaultPolarities[index] ?? "";
            initialCapacityUsed += effectiveDrain(mod, basePolarity, rank);
            const targetPolarity = mod.polarity ?? "";
            if (!targetPolarity || targetPolarity === basePolarity || opts.lockedSlotMask?.[index]) continue;
            const saving = effectiveDrain(mod, basePolarity, rank) - effectiveDrain(mod, targetPolarity, rank);
            if (saving > 0) initialFormaSavings.push(saving);
        }
        initialFormaSavings.sort((left, right) => right - left);
    }

    const fitsWithForma = (capacityUsed: number, formaSavings: number[]): boolean => {
        if (!capacityConfig) return true;
        if (capacityUsed <= capacityLimit) return true;
        let reducedCapacity = capacityUsed;
        for (let index = 0; index < Math.min(availableForma, formaSavings.length); index++) {
            reducedCapacity -= formaSavings[index];
            if (reducedCapacity <= capacityLimit) return true;
        }
        return false;
    };

    // Capacity checking for compact unlocked-slot states uses the same assignment
    // rules as final placement while preserving elemental mod order.
    const nonFormaPolarities = [...(opts.slotPolarities ?? [])];
    while (nonFormaPolarities.length < slotCount) nonFormaPolarities.push("");

    const fitsCompactedSet = (mods: (ModEntry | null)[], ranks: (number | undefined)[]): boolean => {
        const signature = getBeamStateSignature(mods, ranks, true);
        const cached = compactCapacityCache.get(signature);
        if (cached !== undefined) return cached;

        const selectedMods = mods.flatMap((mod) => mod ? [mod] : []);
        const selectedRanks = mods.flatMap((mod, index) => mod ? [ranks[index] ?? mod.fusionLimit] : []);
        let fits: boolean;
        if (allowForma) {
            fits = fitsReassignableCapacity(selectedMods, selectedRanks, slotCount, opts);
        } else {
            const assignment = assignModsToSlots(selectedMods, selectedRanks, nonFormaPolarities, slotCount, false);
            fits = fitsCapacity(
                assignment.slotMods,
                assignment.slotRanks,
                capacityConfig!,
                assignment.resultPolarities,
                extraCapacitySlots,
            );
        }
        compactCapacityCache.set(signature, fits);
        return fits;
    };

    let beam: BeamState[] = [{
        mods:      [...Array(slotCount).fill(null)].map((_, i) => lockedSlots[i] ?? null),
        ranks:     [...Array(slotCount).fill(undefined)].map((_, i) => lockedSlotRanks[i]),
        usedGroupMask: lockedGroupMask,
        score:     scoreSlots(
            weapon,
            [...Array(slotCount).fill(null)].map((_, i) => lockedSlots[i] ?? null),
            [...Array(slotCount).fill(undefined)].map((_, i) => lockedSlotRanks[i]),
            goal,
            targetFaction,
            undefined,
            preEquippedEffects,
            opts.conditionalState,
            opts.targetProfileOverride,
            scoreEffectsScratch,
            opts.meleeStanceCombo,
            useTennokaiSearchProxy,
            useVileDischargeSearchProxy,
        ),
        filledCount: lockedSlots.filter(Boolean).length,
        capacityUsed: initialCapacityUsed,
        formaSavings: initialFormaSavings,
        closed: false,
    }];

    for (let slotIdx = 0; slotIdx < slotCount; slotIdx++) {
        if (lockedSlots[slotIdx]) continue;
        const nextStates: BeamState[] = [];

        for (const state of beam) {
            if (state.closed) {
                nextStates.push(state);
                continue;
            }

            // Unlocked slots are assigned after mod selection. Search one compact
            // ordering for each selected set and preserve only elemental ordering,
            // instead of scoring every physical shuffle of order-independent mods.
            nextStates.push(compactSlotSearch ? { ...state, closed: true } : state);

            if (compactSlotSearch && state.mods.slice(0, slotIdx).some((mod) => !mod)) continue;

            // The nearest preceding order-independent mod is shared by every candidate
            // considered for this state. Resolve it once instead of allocating and
            // scanning a reversed slice for each non-element candidate.
            let lastOrderIndependentName: string | undefined;
            if (compactSlotSearch) {
                for (let index = slotIdx - 1; index >= 0; index--) {
                    const existing = state.mods[index];
                    if (!existing) continue;
                    const existingRank = state.ranks[index] ?? existing.fusionLimit;
                    if (!hasPrimaryElementContribution(existing.effectsByRank[existingRank] ?? existing.effect)) {
                        lastOrderIndependentName = existing.uniqueName;
                        break;
                    }
                }
            }

            for (const { mod, rank, groupBit } of candidates) {
                const candidateGroupBit = groupBit!;
                if ((state.usedGroupMask & candidateGroupBit) !== 0n) continue;

                const candidateEffect = mod.effectsByRank[rank] ?? mod.effect;
                if (compactSlotSearch && !hasPrimaryElementContribution(candidateEffect)) {
                    if (lastOrderIndependentName && lastOrderIndependentName.localeCompare(mod.uniqueName) > 0) continue;
                }

                const newMods  = [...state.mods];
                const newRanks = [...state.ranks];
                newMods[slotIdx]  = mod;
                newRanks[slotIdx] = rank;

                let capacityUsed = state.capacityUsed;
                let formaSavings = state.formaSavings;
                if (capacityConfig) {
                    if (allowForma) {
                        const basePolarity = defaultPolarities[slotIdx] ?? "";
                        capacityUsed += effectiveDrain(mod, basePolarity, rank);
                        const targetPolarity = mod.polarity ?? "";
                        if (targetPolarity && targetPolarity !== basePolarity && !opts.lockedSlotMask?.[slotIdx]) {
                            const saving = effectiveDrain(mod, basePolarity, rank) - effectiveDrain(mod, targetPolarity, rank);
                            if (saving > 0) formaSavings = insertFormaSaving(state.formaSavings, saving);
                        }
                    }
                    let fits = allowForma
                        ? fitsWithForma(capacityUsed, formaSavings)
                        : compactSlotSearch
                            ? fitsCompactedSet(newMods, newRanks)
                            : fitsCapacity(newMods, newRanks, capacityConfig, nonFormaPolarities, extraCapacitySlots);
                    if (compactFormaSearch) {
                        if (!fits) {
                            fits ||= fitsCompactedSet(newMods, newRanks);
                        }
                    }
                    if (!fits) continue;
                }

                nextStates.push({
                    mods: newMods,
                    ranks: newRanks,
                    usedGroupMask: state.usedGroupMask | candidateGroupBit,
                    score: Number.NaN,
                    filledCount: state.filledCount + 1,
                    capacityUsed,
                    formaSavings,
                    closed: false,
                });
            }
        }

        const deduped = new Map<string, BeamState>();
        for (const candidate of nextStates) {
            const signature = `${beamStateSignature(candidate, compactSlotSearch)};state:${candidate.closed ? "closed" : "open"}`;
            if (deduped.has(signature)) continue;
            if (!Number.isFinite(candidate.score)) {
                candidate.score = scoreSlots(
                    weapon,
                    candidate.mods,
                    candidate.ranks,
                    goal,
                    targetFaction,
                    undefined,
                    preEquippedEffects,
                    opts.conditionalState,
                    opts.targetProfileOverride,
                    scoreEffectsScratch,
                    opts.meleeStanceCombo,
                    useTennokaiSearchProxy,
                    useVileDischargeSearchProxy,
                );
            }
            deduped.set(signature, candidate);
        }

        const byFilledCount = new Map<number, BeamState[]>();
        for (const candidate of deduped.values()) {
            if (!byFilledCount.has(candidate.filledCount)) byFilledCount.set(candidate.filledCount, []);
            byFilledCount.get(candidate.filledCount)!.push(candidate);
        }

        const diversified: BeamState[] = [];
        for (const states of byFilledCount.values()) {
            states.sort((a, b) => b.score - a.score);
            diversified.push(...states.slice(0, beamWidthPerFilledCount));
        }

        const byTheme = new Map<string, BeamState[]>();
        for (const candidate of deduped.values()) {
            const signature = beamThemeSignature(candidate);
            if (!byTheme.has(signature)) byTheme.set(signature, []);
            byTheme.get(signature)!.push(candidate);
        }
        for (const states of byTheme.values()) {
            states.sort((a, b) => b.score - a.score);
            diversified.push(...states.slice(0, beamWidthPerTheme));
        }

        diversified.sort((a, b) => {
            if (useTennokaiSearchProxy) {
                const enablementDifference = Number(stateHasTennokaiEnablement(b)) - Number(stateHasTennokaiEnablement(a));
                if (enablementDifference !== 0) return enablementDifference;
            }
            return b.score - a.score;
        });
        beam = diversified.slice(0, beamWidth);
    }

    const best = beam[0];
    const resultMods: ModEntry[] = [];
    const resultRanks: number[] = [];
    for (let i = 0; i < slotCount; i++) {
        const m = best.mods[i];
        if (m) { resultMods.push(m); resultRanks.push(best.ranks[i] ?? m.fusionLimit); }
    }
    const expectedEncounterSeeds: Array<{ mods: ModEntry[]; ranks: number[] }> = [];
    const tennokaiSearchSeeds: Array<{ mods: ModEntry[]; ranks: number[] }> = [];
    const vileDischargeSearchSeeds: Array<{ mods: ModEntry[]; ranks: number[] }> = [];
    if (useTennokaiSearchProxy && beam.length > 0) {
        const maxFilledCount = Math.max(...beam.map((state) => state.filledCount));
        const finalists = beam.filter((state) => state.filledCount === maxFilledCount && stateHasTennokaiEnablement(state));
        const fallbackFinalists = finalists.length > 0
            ? finalists
            : beam.filter((state) => state.filledCount === maxFilledCount);
        for (const state of fallbackFinalists.slice(0, 10)) {
            tennokaiSearchSeeds.push({
                mods: state.mods.flatMap((mod) => mod ? [mod] : []),
                ranks: state.mods.flatMap((mod, index) => mod ? [state.ranks[index] ?? mod.fusionLimit] : []),
            });
        }
    }
    if (useVileDischargeSearchProxy && beam.length > 0) {
        const hasVileDischarge = (state: BeamState) => state.mods.some((mod) => mod?.path === VILE_DISCHARGE_MOD_PATH);
        const finalists = beam.filter(hasVileDischarge).sort((left, right) => right.score - left.score);
        for (const state of finalists.slice(0, 10)) {
            vileDischargeSearchSeeds.push({
                mods: state.mods.flatMap((mod) => mod ? [mod] : []),
                ranks: state.mods.flatMap((mod, index) => mod ? [state.ranks[index] ?? mod.fusionLimit] : []),
            });
        }
    }
    if (isFiniteEncounterGoal(goal) && !lockedSlots.some(Boolean) && beam.length > 1) {
        const encounterSeedLimit = goal === "windowDps"
            ? WINDOW_DPS_ENCOUNTER_SEED_LIMIT
            : EXPECTED_ENCOUNTER_SEED_LIMIT;
        const maxFilledCount = Math.max(...beam.map((state) => state.filledCount));
        const finalists = beam.filter((state) => state.filledCount === maxFilledCount);
        const seenBuilds = new Set<string>();
        const seenThemes = new Set<string>();
        const takeFinalist = (state: BeamState) => {
            const mods = state.mods.flatMap((mod) => mod ? [mod] : []);
            const ranks = state.mods.flatMap((mod, index) => mod ? [state.ranks[index] ?? mod.fusionLimit] : []);
            const signature = getBeamStateSignature(mods, ranks, true);
            if (seenBuilds.has(signature)) return;
            seenBuilds.add(signature);
            expectedEncounterSeeds.push({ mods, ranks });
        };
        // The beam already keeps high-scoring states from distinct effect themes.
        // Preserve that diversity for the exact encounter pass before filling any
        // remaining seed slots with the best unique proxy states.
        for (const state of finalists) {
            const theme = beamThemeSignature(state);
            if (seenThemes.has(theme)) continue;
            seenThemes.add(theme);
            takeFinalist(state);
            if (expectedEncounterSeeds.length >= encounterSeedLimit) break;
        }
        if (expectedEncounterSeeds.length < encounterSeedLimit) {
            for (const state of finalists) {
                takeFinalist(state);
                if (expectedEncounterSeeds.length >= encounterSeedLimit) break;
            }
        }
    }
    const scoreCache = new Map<string, number>();
    for (const state of beam) {
        const signature = getBeamStateSignature(state.mods, state.ranks, true);
        if (!scoreCache.has(signature)) scoreCache.set(signature, state.score);
    }
    return { mods: resultMods, ranks: resultRanks, expectedEncounterSeeds, tennokaiSearchSeeds, vileDischargeSearchSeeds, scoreCache };
}

function refineBuildSet(
    weapon: WeaponEntry,
    selectedMods: ModEntry[],
    selectedRanks: number[],
    candidates: Candidate[],
    goal: OptimizeGoal,
    opts: OptimizerOptions,
    extraEffects: (ModEffect | null)[] = [],
    arcaneEffect?: Partial<ModEffect> | null,
    sharedScoreCache?: Map<string, number>,
): { mods: ModEntry[]; ranks: number[] } {
    const {
        slotPolarities = [],
        targetFaction = "",
        allowForma = false,
        capacityConfig,
        preEquippedEffects = [],
    } = opts;

    let mods = [...selectedMods];
    let ranks = [...selectedRanks];
    const padded = [...slotPolarities];
    while (padded.length < mods.length) padded.push("");

    const scoreCache = sharedScoreCache ?? new Map<string, number>();
    const scoreCurrent = (modsToScore: ModEntry[], ranksToScore: number[]) => {
        const key = getBeamStateSignature(modsToScore, ranksToScore, true);
        const cached = scoreCache.get(key);
        if (cached !== undefined) return cached;
        const effects = modsToScore.map((mod, index) => mod.effectsByRank[ranksToScore[index]] ?? mod.effect);
        const score = scoreEffects(weapon, [...preEquippedEffects, ...effects, ...extraEffects], goal, targetFaction, arcaneEffect, opts.targetProfileOverride, opts.conditionalState, opts.meleeStanceCombo);
        scoreCache.set(key, score);
        return score;
    };

    let improved = true;
    while (improved) {
        improved = false;
        let bestScore = scoreCurrent(mods, ranks);
        let bestMods = mods;
        let bestRanks = ranks;

        const presentGroups = new Set(mods.map(mod => mod.incompatibilityGroup));
        const presentNames = new Set(mods.map(mod => mod.uniqueName));

        for (let replaceIdx = 0; replaceIdx < mods.length; replaceIdx++) {
            const replaced = mods[replaceIdx];
            const baseGroups = new Set(presentGroups);
            baseGroups.delete(replaced.incompatibilityGroup);
            const baseNames = new Set(presentNames);
            baseNames.delete(replaced.uniqueName);

            for (const candidate of candidates) {
                if (baseGroups.has(candidate.mod.incompatibilityGroup)) continue;
                if (baseNames.has(candidate.mod.uniqueName)) continue;

                const trialMods = [...mods];
                const trialRanks = [...ranks];
                trialMods[replaceIdx] = candidate.mod;
                trialRanks[replaceIdx] = candidate.rank;

                const { slotMods, slotRanks, resultPolarities } = assignModsToSlots(
                    trialMods,
                    trialRanks,
                    padded,
                    trialMods.length,
                    allowForma,
                );

                const capPolarities = allowForma
                    ? getCapacityAwarePolarities(slotMods, slotRanks, trialMods.length, opts).mainPolarities
                    : resultPolarities;
                if (capacityConfig && !fitsCapacity(slotMods, slotRanks, capacityConfig, capPolarities, opts.extraCapacitySlots)) continue;

                const compactMods = slotMods.filter((mod): mod is ModEntry => !!mod);
                const compactRanks = slotMods.flatMap((mod, index) => (mod ? [slotRanks[index]] : []));
                const trialScore = scoreCurrent(compactMods, compactRanks);
                if (trialScore > bestScore) {
                    bestScore = trialScore;
                    bestMods = compactMods;
                    bestRanks = compactRanks;
                    improved = true;
                }
            }
        }

        mods = bestMods;
        ranks = bestRanks;
    }

    return { mods, ranks };
}

function fillEmptySlots(
    weapon: WeaponEntry,
    selectedMods: ModEntry[],
    selectedRanks: number[],
    candidates: Candidate[],
    goal: OptimizeGoal,
    slotCount: number,
    opts: OptimizerOptions,
    extraEffects: (ModEffect | null)[] = [],
    arcaneEffect?: Partial<ModEffect> | null,
): { mods: ModEntry[]; ranks: number[] } {
    const {
        slotPolarities = [],
        targetFaction = "",
        allowForma = false,
        capacityConfig,
        preEquippedEffects = [],
    } = opts;

    let mods = [...selectedMods];
    let ranks = [...selectedRanks];
    const padded = [...slotPolarities];
    while (padded.length < slotCount) padded.push("");

    const scoreCache = new Map<string, number>();
    const scoreCurrent = (modsToScore: ModEntry[], ranksToScore: number[]) => {
        const key = getBeamStateSignature(modsToScore, ranksToScore, true);
        const cached = scoreCache.get(key);
        if (cached !== undefined) return cached;
        const effects = modsToScore.map((mod, index) => mod.effectsByRank[ranksToScore[index]] ?? mod.effect);
        const score = scoreEffects(weapon, [...preEquippedEffects, ...effects, ...extraEffects], goal, targetFaction, arcaneEffect, opts.targetProfileOverride, opts.conditionalState, opts.meleeStanceCombo);
        scoreCache.set(key, score);
        return score;
    };

    let improved = true;
    while (improved && mods.length < slotCount) {
        improved = false;
        const presentGroups = new Set(mods.map(mod => mod.incompatibilityGroup));
        const presentNames = new Set(mods.map(mod => mod.uniqueName));
        const baseScore = scoreCurrent(mods, ranks);
        let bestScore = baseScore;
        let bestMods = mods;
        let bestRanks = ranks;

        for (const candidate of candidates) {
            if (presentGroups.has(candidate.mod.incompatibilityGroup)) continue;
            if (presentNames.has(candidate.mod.uniqueName)) continue;

            const trialMods = [...mods, candidate.mod];
            const trialRanks = [...ranks, candidate.rank];
            const { slotMods, slotRanks, resultPolarities } = assignModsToSlots(
                trialMods,
                trialRanks,
                padded,
                slotCount,
                allowForma,
            );

            const capPolarities = allowForma
                ? getCapacityAwarePolarities(slotMods, slotRanks, slotCount, opts).mainPolarities
                : resultPolarities;
            if (capacityConfig && !fitsCapacity(slotMods, slotRanks, capacityConfig, capPolarities, opts.extraCapacitySlots)) continue;

            const compactMods = slotMods.filter((mod): mod is ModEntry => !!mod);
            const compactRanks = slotMods.flatMap((mod, index) => (mod ? [slotRanks[index]] : []));
            const trialScore = scoreCurrent(compactMods, compactRanks);
            if (trialScore > bestScore) {
                bestScore = trialScore;
                bestMods = compactMods;
                bestRanks = compactRanks;
                improved = true;
            }
        }

        mods = bestMods;
        ranks = bestRanks;
    }

    return { mods, ranks };
}

const ENCOUNTER_REFINE_CANDIDATE_LIMIT = 40;
const WINDOW_DPS_EXTRA_CANDIDATE_LIMIT = 8;
// Shield/Overguard Expected TTK profiles retain additional elemental and
// status-effect proposals whose finite pool interactions can be understated by
// the sustained-damage proxy.
const ENCOUNTER_TTK_DEFENSE_EXTRA_CANDIDATE_LIMIT = 8;
const ENCOUNTER_TTK_DEFENSE_TRANSITION_PROPOSAL_LIMIT = 12;
const ENCOUNTER_TTK_PURE_ELEMENT_TRANSITION_LIMIT = 12;
const ENCOUNTER_TTK_CRITICAL_STATUS_TRANSITION_LIMIT = 16;
const ENCOUNTER_TTK_CRITICAL_STATUS_ALTERNATIVES_PER_TRANSITION = 4;
const ENCOUNTER_REFINE_REMOVAL_LIMIT = 8;
const ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT = 8;
const ENCOUNTER_MAGNETIC_DEFENSE_FACTION_CANDIDATE_LIMIT = 4;
const ENCOUNTER_REFINE_PROXY_SHORTLIST = 10;
const ENCOUNTER_RANK_REALLOCATION_PROXY_SHORTLIST = 24;
const ENCOUNTER_REFINE_ELEMENT_TRANSITION_LIMIT = 4;
const ENCOUNTER_REFINE_ELEMENT_THEME_LIMIT = 4;
const ENCOUNTER_SLOT_ALTERNATIVE_LIMIT = 8;
const WINDOW_DPS_SAME_FAMILY_SLOT_ALTERNATIVE_LIMIT = 2;
const ENCOUNTER_REFINE_PASSES = 6;
// Expected TTK can need additional chained one-mod improvements after a
// proxy-led seed converges; keep a bounded reserve of improvement passes.
const ENCOUNTER_TTK_REFINE_PASSES = 9;
// The Laetum fixed-window fixture reaches its best one-mod neighborhood on pass seven.
const ENCOUNTER_WINDOW_DPS_REFINE_PASSES = 9;
// After proxy-led refinement, exact-scan the full legal one-mod neighborhood
// until it stalls. The small cap bounds latency if successive swaps keep moving.
const WINDOW_DPS_EXACT_NEIGHBOR_PASSES = 4;
const ENCOUNTER_PAIR_ELEMENTAL_STATUS_TEMPO_RESERVE = 1;
const ENCOUNTER_PAIR_TTK_ELEMENTAL_STATUS_CRITICAL_RESERVE = 8;
const ENCOUNTER_TTK_FACTION_BASE_TRANSITION_RESERVE = 2;
// Mixed-pool TTK encounters can have valleys that require replacing several
// mod families at once. Keep this rescue bounded to a small family-diverse pool.
const ENCOUNTER_TTK_MULTI_SWAP_SIZE = 4;
const ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT = 6;
const ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT = 48;
const ENCOUNTER_TTK_MULTI_SWAP_MIN_ATTACKS = 2;
const ENCOUNTER_TTK_MULTI_SWAP_STATUS_DURATION_ELEMENT_RESERVE_LIMIT = 24;
const ENCOUNTER_TTK_MULTI_SWAP_STATUS_DURATION_ELEMENT_TAIL_RESERVE_LIMIT = 36;
// Close every Expected TTK build against its exact legal one-mod neighborhood.
// Repeat after improvements so the final returned list is locally stable.
const ENCOUNTER_TTK_FINAL_EXACT_NEIGHBOR_PASSES = 8;
const ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT = 14;
// Pool-target fixed-window searches keep a 19-candidate family sweep and one
// extra candidate for a complementary multishot option.
const ENCOUNTER_WINDOW_DPS_PAIR_FIRST_ROUND_LIMIT = ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT + 5;
const ENCOUNTER_WINDOW_DPS_PAIR_CANDIDATE_POOL_LIMIT = ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT + 6;
const ENCOUNTER_PAIR_CANDIDATES_PER_FAMILY = 2;
const ENCOUNTER_PAIR_INCOMING_VARIANT_GROUP_LIMIT = 16;
const ENCOUNTER_PAIR_STATUS_TAIL_RESERVE = 4;
const WINDOW_DPS_SAME_FAMILY_PAIR_RESERVE = 3;
const ENCOUNTER_PAIR_FACTION_CRITICAL_BASE_RESERVE = 1;
const ENCOUNTER_PAIR_FACTION_STATUS_CHANCE_RESERVE = 1;
const ENCOUNTER_PAIR_FACTION_ELEMENTAL_STATUS_RESERVE = 1;
const ENCOUNTER_PAIR_MAGNETIC_HEAT_STATUS_RESERVE = 1;
const ENCOUNTER_PAIR_STATUS_CRITICAL_ELEMENTAL_RESERVE = 12;
const ENCOUNTER_PAIR_ELEMENTAL_STATUS_BASE_CRITICAL_RESERVE = 1;
const ENCOUNTER_PAIR_CRITICAL_FIRE_RATE_FACTION_RESERVE = 4;
const ENCOUNTER_PAIR_CRITICAL_MULTISHOT_ELEMENTAL_STATUS_RESERVE = 4;
const ENCOUNTER_PAIR_MULTISHOT_ELEMENTAL_STATUS_RESERVE = 8;
const ENCOUNTER_PAIR_BASE_REFINE_CANDIDATE_LIMIT = 33;
const ENCOUNTER_PAIR_REFINE_CANDIDATE_LIMIT = ENCOUNTER_PAIR_BASE_REFINE_CANDIDATE_LIMIT +
    ENCOUNTER_PAIR_STATUS_TAIL_RESERVE + ENCOUNTER_PAIR_FACTION_CRITICAL_BASE_RESERVE;
const ENCOUNTER_WINDOW_DPS_PAIR_REFINE_CANDIDATE_LIMIT = ENCOUNTER_PAIR_REFINE_CANDIDATE_LIMIT +
    ENCOUNTER_PAIR_FACTION_STATUS_CHANCE_RESERVE +
    ENCOUNTER_PAIR_FACTION_ELEMENTAL_STATUS_RESERVE + ENCOUNTER_PAIR_MAGNETIC_HEAT_STATUS_RESERVE +
    ENCOUNTER_PAIR_STATUS_CRITICAL_ELEMENTAL_RESERVE +
    ENCOUNTER_PAIR_ELEMENTAL_STATUS_BASE_CRITICAL_RESERVE +
    ENCOUNTER_PAIR_CRITICAL_FIRE_RATE_FACTION_RESERVE +
    ENCOUNTER_PAIR_CRITICAL_MULTISHOT_ELEMENTAL_STATUS_RESERVE +
    ENCOUNTER_PAIR_MULTISHOT_ELEMENTAL_STATUS_RESERVE +
    WINDOW_DPS_SAME_FAMILY_PAIR_RESERVE;
const ARCANE_MOD_JOINT_REFINE_PASSES = 3;
const ARCANE_MOD_JOINT_PROXY_SHORTLIST_LIMIT = 8;
const ARCANE_MOD_JOINT_EXACT_SHORTLIST_LIMIT = 12;
const ARCANE_MOD_JOINT_PRE_EQUIPPED_SHORTLIST_LIMIT = 2;
const ARCANE_MOD_JOINT_SMALL_POOL_PROXY_SHORTLIST_LIMIT = 4;

const ENCOUNTER_PRIMARY_ELEMENT_COMBINATIONS: Record<string, string> = {
    "cold+electricity": "magnetic",
    "electricity+cold": "magnetic",
    "heat+cold": "blast",
    "cold+heat": "blast",
    "heat+electricity": "radiation",
    "electricity+heat": "radiation",
    "heat+toxin": "gas",
    "toxin+heat": "gas",
    "cold+toxin": "viral",
    "toxin+cold": "viral",
    "electricity+toxin": "corrosive",
    "toxin+electricity": "corrosive",
};

/**
 * Coarse output-family key for refinement diversity. The score still comes from
 * calculateBuild/finite encounter; this key only keeps distinct elemental paths
 * from being discarded by the sustained-damage proxy shortlist.
 */
function expectedEncounterElementTheme(
    weapon: WeaponEntry,
    slots: (ModEntry | null)[],
    ranks: number[],
): string {
    const primaryElements: string[] = [];
    const directCombinedElements = new Set<string>();
    const addPrimary = (type: string) => {
        if (!primaryElements.includes(type)) primaryElements.push(type);
    };
    const addEffectElements = (effect: Partial<ModEffect>) => {
        const preferredOrder = [...new Set(effect.primaryElementOrder ?? [])];
        const elementOrder: PrimaryDamageElement[] = [
            ...preferredOrder,
            ...(["heat", "cold", "electricity", "toxin"] as const).filter(
                (type) => !preferredOrder.includes(type),
            ),
        ];
        for (const type of elementOrder) {
            if ((effect[`${type}Bonus` as keyof ModEffect] as number | undefined ?? 0) > 0) {
                addPrimary(type);
            }
        }
        if ((effect.blastBonus ?? 0) > 0) directCombinedElements.add("blast");
        if ((effect.gasBonus ?? 0) > 0) directCombinedElements.add("gas");
        if ((effect.magneticBonus ?? 0) > 0) directCombinedElements.add("magnetic");
        if ((effect.viralBonus ?? 0) > 0) directCombinedElements.add("viral");
        if ((effect.corrosiveBonus ?? 0) > 0) directCombinedElements.add("corrosive");
        if ((effect.radiationBonus ?? 0) > 0) directCombinedElements.add("radiation");
    };

    for (let index = 0; index < slots.length; index++) {
        const mod = slots[index];
        if (!mod) continue;
        const rank = ranks[index] ?? mod.fusionLimit;
        const effect = mod.effectsByRank[rank] ?? mod.effect;
        addEffectElements(effect);
        for (const conditional of effect.conditionalEffects ?? []) addEffectElements(conditional.stats);
    }
    // Damage Calculation appends innate primary elements after slotted elements.
    if (weapon.damage.heat > 0) addPrimary("heat");
    if (weapon.damage.cold > 0) addPrimary("cold");
    if (weapon.damage.electricity > 0) addPrimary("electricity");
    if (weapon.damage.toxin > 0) addPrimary("toxin");

    const combined = new Set<string>(directCombinedElements);
    for (let index = 0; index < primaryElements.length;) {
        const current = primaryElements[index];
        const next = primaryElements[index + 1];
        const result = next
            ? ENCOUNTER_PRIMARY_ELEMENT_COMBINATIONS[`${current}+${next}`]
            : undefined;
        if (result) {
            combined.add(result);
            index += 2;
        } else {
            combined.add(current);
            index++;
        }
    }
    return [...combined].sort().join("+");
}

/** Exposes the optimizer's elemental diversity key for regression checks. */
export function debugExpectedEncounterElementTheme(
    weapon: WeaponEntry,
    slots: (ModEntry | null)[],
    ranks: number[],
): string {
    return expectedEncounterElementTheme(weapon, slots, ranks);
}

function expectedEncounterElementTransition(
    incoming: ModEntry,
    incomingRank: number,
    outgoing: ModEntry | null,
    outgoingRank: number | undefined,
): string {
    if (!outgoing) return "";
    const getSinglePrimaryType = (mod: ModEntry, rank: number | undefined): string => {
        const effect = mod.effectsByRank[rank ?? mod.fusionLimit] ?? mod.effect;
        const types = ["heat", "cold", "electricity", "toxin"].filter((type) =>
            (effect[`${type}Bonus` as keyof ModEffect] as number | undefined ?? 0) > 0,
        );
        return types.length === 1 ? types[0] : "";
    };
    const incomingType = getSinglePrimaryType(incoming, incomingRank);
    const outgoingType = getSinglePrimaryType(outgoing, outgoingRank);
    return incomingType && outgoingType ? `${incomingType}>${outgoingType}` : "";
}

function singleTargetProfileForFixedWindow(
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

function hasMagneticDefensePool(
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | null | undefined,
): boolean {
    const target = getTargetProfileAssumptions(targetFaction, targetProfileOverride);
    return target.shields > 0 || target.overguard > 0;
}

function expectedEncounterCandidateFamilies(candidate: Candidate): string[] {
    const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
    const effects: Array<Partial<ModEffect>> = [effect, ...(effect.conditionalEffects ?? []).map((entry) => entry.stats)];
    const has = (...keys: Array<keyof ModEffect>) => effects.some((entry) => keys.some((key) =>
        Number(entry[key] ?? 0) !== 0,
    ));
    const families: string[] = [];
    if (effects.some((entry) =>
        (Number(entry.fireRateBonus ?? 0) > 0 || Number(entry.chargeRateBonus ?? 0) > 0 || Number(entry.attackSpeedBonus ?? 0) > 0) &&
        Number(entry.damageBonus ?? 0) < 0,
    )) families.push("tempo-damage-tradeoff");
    const hasConditionalReloadFireRate = (effect.conditionalEffects ?? []).some((conditional) =>
        conditional.trigger === "onReload" && Number(conditional.stats.fireRateBonus ?? 0) !== 0,
    );
    if (hasConditionalReloadFireRate) families.push("reload-fire-rate");
    const hasElementalDamage = has(
        "heatBonus", "coldBonus", "electricityBonus", "toxinBonus", "blastBonus", "gasBonus",
        "magneticBonus", "viralBonus", "corrosiveBonus", "radiationBonus", "voidBonus", "tauBonus",
    );
    if (hasElementalDamage) {
        families.push("elemental");
    }
    const statusRelevant = has(
        "statusChanceBonus", "areaDamageStatusChanceBonus", "comboStatusChanceBonus", "finalStatusChanceBonus", "statusDamageBonus", "dreadfulKillshotDamageAndStatusPer75Health",
        "targetStatusDamageVulnerabilityBonus",
        "independentStatusProcChanceByType",
        "directDamagePerStatusBonus", "conditionOverloadDamagePerStatusBonus",
        "impactStatusAppliesMagneticChance", "impactStatusAppliesSlashChance", "critAppliesSlashChance",
    );
    if (has("statusDamageBonus")) families.push("status-damage");
    if (has("statusDurationBonus")) families.push("status-duration");
    if (has("magneticBonus")) {
        families.push("elemental-magnetic");
        if (statusRelevant) families.push("elemental-magnetic-status");
    }
    const primaryElementKeys = [
        ["heat", "heatBonus"],
        ["cold", "coldBonus"],
        ["electricity", "electricityBonus"],
        ["toxin", "toxinBonus"],
    ] as const;
    for (const [element, key] of primaryElementKeys) {
        if (!has(key)) continue;
        families.push(`elemental-${element}`);
        if (statusRelevant) families.push(`elemental-${element}-status`);
        else if (element === "heat") families.push("elemental-heat-direct");
    }
    if (has("multishotBonus", "multishotDamageBonus")) families.push("multishot");
    if (has("shatteringImpactBaseArmorPerHit")) families.push("per-hit-armor-strip");
    if (has("critChanceBonus", "heavyAttackCritChanceBonus", "slideAttackCritChanceBonus", "finalCritChanceBonus", "critMultBonus", "strainInfectionCritDamagePerCyst", "criticalMutationCritChanceAndDamagePerKill", "necrophagicVigorCritChanceAndDamagePer20HealthDrained", "deadlyManeuversHeadshotCritChanceBonus", "finalCritMultiplierBonus", "weakPointCritChanceBonus", "weakPointDamageBonus")) {
        families.push("critical");
    }
    if (has("fireRateBonus", "chargeRateBonus", "fireRateLocked")) families.push("fire-rate");
    if (has("attackSpeedBonus")) families.push("melee-attack-speed");
    if (has("damageBonus", "strainFeverDamagePerCyst", "sentientIncisionDamageBonus", "firstShotMagazineDamageBonus", "nonCriticalHitDamageProcs", "dreadfulKillshotDamageAndStatusPer75Health")) families.push("base-damage");
    if (has("factionDamageBonus")) families.push("faction-damage");
    if (has("nightwatchNapalmEffect")) families.push("weapon-specific-damage");
    if (has(
        "statusChanceBonus", "areaDamageStatusChanceBonus", "comboStatusChanceBonus", "finalStatusChanceBonus", "statusDamageBonus", "dreadfulKillshotDamageAndStatusPer75Health",
        "targetStatusDamageVulnerabilityBonus",
        "independentStatusProcChanceByType",
        "directDamagePerStatusBonus", "conditionOverloadDamagePerStatusBonus",
        "impactStatusAppliesMagneticChance", "impactStatusAppliesSlashChance", "critAppliesSlashChance",
    )) families.push("status");
    if (has("magazineBonus", "magazineCapacityFlatBonus", "reloadSpeedBonus", "ammoEfficiencyBonus", "nextMagazineMultishotPerShot")) {
        families.push("weapon-tempo");
    }
    if (!families.length) families.push("other");
    return families;
}

function hasExpectedEncounterCriticalDamage(candidate: Candidate): boolean {
    const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
    const effects: Array<Partial<ModEffect>> = [effect, ...(effect.conditionalEffects ?? []).map((entry) => entry.stats)];
    return effects.some((entry) =>
        Number(entry.critMultBonus ?? 0) > 0 || Number(entry.finalCritMultiplierBonus ?? 0) > 0,
    );
}

function hasExpectedEncounterStatusChance(candidate: Candidate): boolean {
    const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
    const effects: Array<Partial<ModEffect>> = [effect, ...(effect.conditionalEffects ?? []).map((entry) => entry.stats)];
    return effects.some((entry) =>
        Number(entry.statusChanceBonus ?? 0) > 0 ||
        Number(entry.areaDamageStatusChanceBonus ?? 0) > 0 ||
        Number(entry.comboStatusChanceBonus ?? 0) > 0 ||
        Number(entry.finalStatusChanceBonus ?? 0) > 0,
    );
}

function hasExpectedEncounterDirectDamagePerStatus(candidate: Candidate): boolean {
    const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
    const effects: Array<Partial<ModEffect>> = [effect, ...(effect.conditionalEffects ?? []).map((entry) => entry.stats)];
    return effects.some((entry) =>
        Number(entry.directDamagePerStatusBonus ?? 0) !== 0 ||
        Number(entry.conditionOverloadDamagePerStatusBonus ?? 0) !== 0,
    );
}

function hasExpectedEncounterElementalTempo(candidate: Candidate): boolean {
    const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
    const effects: Array<Partial<ModEffect>> = [effect, ...(effect.conditionalEffects ?? []).map((entry) => entry.stats)];
    const elementalKeys: Array<keyof ModEffect> = [
        "heatBonus", "coldBonus", "electricityBonus", "toxinBonus", "blastBonus", "gasBonus",
        "magneticBonus", "viralBonus", "corrosiveBonus", "radiationBonus", "voidBonus", "tauBonus",
    ];
    const tempoKeys: Array<keyof ModEffect> = ["fireRateBonus", "chargeRateBonus", "attackSpeedBonus"];
    return effects.some((entry) => elementalKeys.some((key) => Number(entry[key] ?? 0) !== 0)) &&
        effects.some((entry) => tempoKeys.some((key) => Number(entry[key] ?? 0) > 0));
}

function expectedEncounterScoreForEffectsAtKillRate(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | undefined,
    conditionalState: ConditionalState | undefined,
    expectedKillRatePerSecond?: number,
    fixedWindowSeconds?: number,
    diagnosticStatusTicksInheritDirectDamagePerStatusBonus = false,
    diagnosticStatusProcsInheritDirectDamagePerStatusBonusAtApplication = false,
    stopDamageAtFixedWindow = false,
    attackCountLimit?: number,
): { score: number; timeToKillSeconds: number | null; encounter: ExpectedWeaponEncounterResult | null } {
    const target = getOptimizerScoringTargetContext(targetFaction, targetProfileOverride);
    if (target.poolTotal <= 0) return { score: 0, timeToKillSeconds: null, encounter: null };

    const finiteConditionalState = withoutBurstOnlyConditionalAssumptions(conditionalState);
    const scoringEffects = fixedWindowSeconds === undefined
        ? effects
        : getFixedWindowScoringEffects(effects, finiteConditionalState);
    const encounterBuild = calculateBuildForExpectedEncounter(weapon, scoringEffects, targetFaction, {
        includeDpsSummaries: false,
        statusImmuneTypes: target.statusImmuneTypes,
        statusStackCaps: target.statusStackCaps,
        hitLocation: {
            headshotRate: target.pools.headshotHitRate,
            headshotMultiplier: target.pools.headshotMultiplier,
            criticalHeadshotMultiplier: target.pools.criticalHeadshotMultiplier,
            headIsWeakPoint: target.pools.headIsWeakPoint,
        },
        isEximusTarget: target.pools.isEximusTarget,
        targetHasOverguard: target.pools.overguard > 0,
        conditionalState: finiteConditionalState,
        targetStatusState: "initial",
        ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
    });
    const stats = encounterBuild.modded;
    const factionDamageBonus = stats.factionDamageBonus;
    const dotDamagePerApplicationByType = Object.fromEntries(
        Object.entries(stats.dotDamagePerShotByType).flatMap(([rawType, damagePerAttack]) => {
            const type = rawType as StatusDamageType;
            const applications = stats.averageProcsPerShot * (stats.procChanceByType[type] ?? 0);
            return applications > 0 ? [[type, damagePerAttack / applications]] : [];
        }),
    ) as Partial<Record<StatusDamageType, number>>;

    const encounter = simulateExpectedWeaponEncounter({
        diagnosticStatusTicksInheritDirectDamagePerStatusBonus,
        diagnosticStatusProcsInheritDirectDamagePerStatusBonusAtApplication,
        damageByType: stats.damageBreakdownBeforePerStatus,
        rawDamageByType: stats.rawDamageBreakdownBeforePerStatus,
        baseDamageTotal: stats.baseDamageTotal,
        health: target.pools.health,
        shields: target.pools.shields,
        overguard: target.pools.overguard,
        maxShields: target.pools.shields,
        maxOverguard: target.pools.overguard,
        armor: target.pools.armor,
        baseArmorValue: targetProfileOverride?.armorBaseValue ?? target.pools.armor,
        armorLevelMultiplier: targetProfileOverride?.armorLevelMultiplier ?? 1,
        shatteringImpactBaseArmorPerHit: stats.shatteringImpactBaseArmorPerHit,
        faction: targetFaction,
        factionDamageBonus,
        toxinBypassesShields: target.pools.toxinBypassesShields,
        enemyShieldGateHitMode: targetProfileOverride?.enemyShieldGateHitMode,
        damageRampRule: weapon.selectedAttackDamageRamp,
        critChance: stats.critChance,
        critMultiplier: stats.critMultiplier,
        isAreaDamage: weapon.selectedAttackIsAreaDamage === true,
        critTierEnhancementChance: stats.vigilanteCritTierEnhancementChance,
        nonCriticalHitDamageProcs: stats.nonCriticalHitDamageProcs,
        hitLocation: stats.hitLocation,
        expectedProjectiles: stats.multishot,
        projectileCountOutcomes: stats.pelletHitEstimate === null
            ? getDiscreteProjectileCountOutcomes(stats.multishot)
            : undefined,
        sequentialViralProjectileDamageEnabled:
            !weapon.tags.includes("BEAM") && stats.pelletHitEstimate === null,
        mergedProjectileCriticalRoll: weapon.tags.includes("BEAM") && weapon.trigger === "Held" &&
            stats.pelletHitEstimate === null,
        expectedDamageMultiplier: stats.damageWeightedMultishot,
        singleProjectileDamageBonus: stats.singleProjectileDamageBonus,
        initialAttackDelaySeconds: stats.initialAttackDelaySeconds,
        attackIntervalSeconds: 1 / Math.max(0.0001, stats.fireRate),
        ...(fixedWindowSeconds !== undefined ? {
            attackWindowSeconds: fixedWindowSeconds,
        } : {}),
        ...(stopDamageAtFixedWindow && fixedWindowSeconds !== undefined ? {
            stopAtSeconds: fixedWindowSeconds,
        } : {}),
        autoSpoolCadenceRule: weapon.selectedAttackAutoSpoolCadence,
        autoSpoolShotSequenceRule: weapon.selectedAttackAutoSpoolShotSequence,
        shotsPerMagazine: stats.finiteShotsPerMag,
        attackCountLimit: !stats.ammoGateSatisfied
            ? 0
            : attackCountLimit ?? (weapon.selectedAttackIsIncarnon && weapon.selectedAttackIncarnonAmmoCapacity !== undefined
                ? stats.finiteShotsPerMag
                : undefined),
        infiniteAmmoActive: stats.infiniteAmmoActive,
        firstShotMagazineDamageBonus: stats.firstShotMagazineDamageBonus,
        lastShotMagazineDamageBonus: stats.lastShotMagazineDamageBonus,
        reloadDurationSeconds: weapon.weaponType.trim().toLowerCase() === "bow" ? 0 : stats.reloadTimeWithoutDirectHitBuff,
        directHitReloadSpeedRule: stats.directHitReloadSpeedRule,
        ...stats.burstTiming,
        statusDurationMultiplier: stats.statusDurationMultiplier,
        ...(stats.nightwatchNapalm ? {
            nightwatchNapalm: {
                directDamagePerProjectilePerTick: stats.nightwatchNapalm.directDamagePerProjectilePerTick,
                heatProcChancePerTick: stats.nightwatchNapalm.heatProcChancePerTick,
                heatStatusDurationSeconds: stats.nightwatchNapalm.heatStatusDurationSeconds,
                heatDotDamagePerProcPerTick: stats.nightwatchNapalm.heatDotDamagePerProcPerTick,
                heatDotAccumulatorDamagePerTick: stats.nightwatchNapalm.heatDotAccumulatorDamagePerTick,
                heatDotDamagePerProcPerTickWhenExternallyInherited:
                    stats.nightwatchNapalm.heatDotDamagePerProcPerTickWhenExternallyInherited,
                heatDotAccumulatorDamagePerTickWhenExternallyInherited:
                    stats.nightwatchNapalm.heatDotAccumulatorDamagePerTickWhenExternallyInherited,
            },
        } : {}),
        attachedAttackDamageSequence: stats.attachedAttackDamageSequence,
        targetStatusDamageVulnerabilityBonus: stats.targetStatusDamageVulnerabilityBonus,
        initialHeatStatusPresenceProbability: conditionalState?.externalHeatStatusPresenceProbability,
        dotDamagePerAttackByType: stats.dotDamagePerShotByType,
        dotDamagePerApplicationByType,
        heatDotTickDamagePerProc: stats.dotTickDamagePerProcBeforeConditionOverloadByType.heat,
        heatDotAccumulatorDamagePerTick: stats.dotTickAccumulatorDamageByType.heat,
        heatDotTickDamagePerProcWhenExternallyInherited:
            stats.heatDotTickDamagePerProcWhenExternallyInherited,
        heatDotAccumulatorDamagePerTickWhenExternallyInherited:
            stats.heatDotAccumulatorDamagePerTickWhenExternallyInherited,
        dotSeedDamagePerApplicationByType: stats.dotDamagePerApplicationSeedByType,
        dotAccumulatorDamagePerApplicationByType: stats.dotDamagePerApplicationAccumulatorByType,
        statusProcWeightsByType: stats.damageBreakdownBeforePerStatus,
        statusRollsPerAttack: stats.multishot * stats.statusChance,
        forcedStatusApplicationsPerAttackByType: stats.unfilteredExtraProcsPerShot as Partial<Record<StatusDamageType, number>>,
        guaranteedForcedStatusApplicationsPerAttackByType: stats.guaranteedForcedProcsPerShot,
        statusImmuneTypes: target.statusImmuneTypes,
        statusStackCaps: target.statusStackCaps,
        blastStackHitDamagePerProc: stats.blastStackHitDamagePerProcBeforeConditionOverload,
        nearbyBlastEnemyCount: targetProfileOverride?.nearbyBlastEnemyCount,
        nearbyElectricGasEnemyCount: targetProfileOverride?.nearbyEnemyCount,
        nearbyGasOuterEnemyCount: targetProfileOverride?.nearbyGasOuterEnemyCount,
        magneticBreakElectricSourceMultiplier: stats.magneticBreakElectricSourceMultiplier,
        directDamagePerStatusBonus: stats.directDamagePerStatusBonus,
        conditionOverloadDamagePerStatusBonus: stats.conditionOverloadApplies
            ? stats.conditionOverloadDamagePerStatusBonus
            : 0,
        externalConditionOverloadStatusTypeCount: conditionalState?.externalStatusTypeCount,
        externalStatusTypes: conditionalState?.externalStatusTypes,
        uniqueStatusProcsPerAttack: weapon.uniqueStatusProcs,
        intrinsicDamagePerStatusBonus: stats.intrinsicDamagePerStatusBonus,
        intrinsicDamagePerStatusMode: stats.intrinsicDamagePerStatusMode,
        totalDamageBonus: stats.totalDamageBonus,
        timedConditionalDamageStacks: stats.timedConditionalDamageStacks,
    });

    return {
        // Expected TTK minimizes this finite encounter's DPS denominator when a
        // kill occurs. If the 600s / 20,000-attack safety bound is reached first,
        // expected damage per second remains a useful, explicit fallback.
        score: Number.isFinite(encounter.damagePerSecond) ? encounter.damagePerSecond : 0,
        timeToKillSeconds: encounter.timeToKillSeconds,
        encounter,
    };
}

const FIXED_WINDOW_TRIGGERED_CONDITIONALS = new Set<ConditionalTrigger>([
    "onAbilityCast",
    "onReload",
    "onReloadFromEmpty",
    "onKill",
    "onHeadshot",
    "onHeadshotKill",
    "onHit",
    "onPunchThroughHit",
    "onWeakPointHit",
    "onWeakPointKill",
    "onMeleeKill",
    "onKillOrAssist",
    "onConsecutiveThrow",
    "onOcucorTendrilKill",
    "afterJumpLanding",
]);

function getFixedWindowScoringEffects(
    effects: (ModEffect | null)[],
    conditionalState: ConditionalState | undefined,
): (ModEffect | null)[] {
    // Fixed-window encounters begin at t=0 and cannot assume prior trigger
    // history. The dedicated hit-stack sequence remains modeled separately.
    // Fully Stacked and nonzero Custom states explicitly supply maintained
    // stack snapshots, so preserve their event-triggered effects without
    // simulating how those stacks were earned or whether they expire.
    if (conditionalState?.mode === "fullyStacked" ||
        (conditionalState?.mode === "custom" && (conditionalState.externalStacks ?? 0) > 0)) {
        return effects;
    }
    return effects.map((effect) => {
        if (!effect?.conditionalEffects?.length) return effect;
        const conditionalEffects = effect.conditionalEffects.filter((conditional) =>
            !FIXED_WINDOW_TRIGGERED_CONDITIONALS.has(conditional.trigger),
        );
        return conditionalEffects.length === effect.conditionalEffects.length
            ? effect
            : { ...effect, conditionalEffects };
    });
}

function hasSameKillStackState(
    effects: (ModEffect | null)[],
    firstKillRatePerSecond: number,
    secondKillRatePerSecond: number,
): boolean {
    let foundRateSensitiveEffect = false;
    for (const effect of effects) {
        for (const conditional of effect?.conditionalEffects ?? []) {
            if (conditional.trigger === "onHeadshotKill" || conditional.trigger === "onWeakPointKill") {
                // These trigger estimates also depend on kill cadence, so the
                // These estimates vary continuously with kill cadence.
                return false;
            }
            if (conditional.trigger !== "onKill") continue;
            foundRateSensitiveEffect = true;
            const firstStacks = estimateDeterministicKillStackCount(
                firstKillRatePerSecond,
                conditional.durationSeconds,
                conditional.maxStacks ?? 1,
            );
            const secondStacks = estimateDeterministicKillStackCount(
                secondKillRatePerSecond,
                conditional.durationSeconds,
                conditional.maxStacks ?? 1,
            );
            if (firstStacks !== secondStacks) return false;
        }
    }
    return foundRateSensitiveEffect;
}

function expectedEncounterScoreForEffects(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | undefined,
    conditionalState: ConditionalState | undefined,
    fixedWindowSeconds?: number,
    diagnostics?: {
        statusTicksInheritDirectDamagePerStatusBonus?: boolean;
        statusProcsInheritDirectDamagePerStatusBonusAtApplication?: boolean;
        attackCountLimit?: number;
    },
    stopDamageAtFixedWindow = fixedWindowSeconds !== undefined,
): { score: number; timeToKillSeconds: number | null; encounter: ExpectedWeaponEncounterResult | null } {
    if (fixedWindowSeconds !== undefined) {
        // This objective models one finite target. It does not assume a target
        // reset after a kill, so realistic on-kill stacks have no pre-kill rate.
        return expectedEncounterScoreForEffectsAtKillRate(
            weapon,
            effects,
            targetFaction,
            singleTargetProfileForFixedWindow(targetProfileOverride) ?? undefined,
            conditionalState,
            0,
            fixedWindowSeconds,
            diagnostics?.statusTicksInheritDirectDamagePerStatusBonus === true,
            diagnostics?.statusProcsInheritDirectDamagePerStatusBonusAtApplication === true,
            stopDamageAtFixedWindow,
            diagnostics?.attackCountLimit,
        );
    }
    const usesRealisticState = (conditionalState?.mode ?? DEFAULT_CONDITIONAL_STATE.mode) === "realistic";
    const hasKillCadenceEffect = effects.some((effect) =>
            effect?.conditionalEffects?.some((conditional) =>
                ["onKill", "onHeadshotKill", "onWeakPointKill"].includes(conditional.trigger),
            ) === true,
        );
    if (!usesRealisticState || !hasKillCadenceEffect) {
        return expectedEncounterScoreForEffectsAtKillRate(
            weapon, effects, targetFaction, targetProfileOverride, conditionalState,
        );
    }

    // Match the repeated-target cycle by first estimating without prior kills,
    // then recomputing finite TTK with the resulting kill cadence.
    let result = expectedEncounterScoreForEffectsAtKillRate(
        weapon, effects, targetFaction, targetProfileOverride, conditionalState, 0,
    );
    if (result.timeToKillSeconds === null || result.timeToKillSeconds <= 0) return result;
    let expectedKillRatePerSecond = 1 / result.timeToKillSeconds;
    for (let iteration = 0; iteration < 3; iteration++) {
        result = expectedEncounterScoreForEffectsAtKillRate(
            weapon, effects, targetFaction, targetProfileOverride, conditionalState, expectedKillRatePerSecond,
        );
        if (result.timeToKillSeconds === null || result.timeToKillSeconds <= 0) return result;
        const nextKillRatePerSecond = 1 / result.timeToKillSeconds;
        if (Math.abs(nextKillRatePerSecond - expectedKillRatePerSecond) <= expectedKillRatePerSecond * 1e-6) return result;
        if (hasSameKillStackState(effects, expectedKillRatePerSecond, nextKillRatePerSecond)) {
            // Every cadence-sensitive stack remains unchanged at the next
            // estimate, so another encounter simulation would be identical.
            return result;
        }
        expectedKillRatePerSecond = nextKillRatePerSecond;
    }
    return expectedEncounterScoreForEffectsAtKillRate(
        weapon, effects, targetFaction, targetProfileOverride, conditionalState, expectedKillRatePerSecond,
    );
}

export function isExpectedEncounterBetter(
    candidate: { score: number; timeToKillSeconds: number | null },
    incumbent: { score: number; timeToKillSeconds: number | null },
): boolean {
    if (candidate.timeToKillSeconds !== null) {
        if (incumbent.timeToKillSeconds === null) return true;
        return candidate.timeToKillSeconds < incumbent.timeToKillSeconds - 1e-9;
    }
    if (incumbent.timeToKillSeconds !== null) return false;
    return candidate.score > incumbent.score + Math.max(1e-9, Math.abs(incumbent.score) * 1e-12);
}

export function isFiniteObjectiveBetter(
    goal: OptimizeGoal,
    candidate: { score: number; timeToKillSeconds: number | null },
    incumbent: { score: number; timeToKillSeconds: number | null },
): boolean {
    if (goal === "timeToKill") return isExpectedEncounterBetter(candidate, incumbent);
    const tolerance = Math.max(1e-9, Math.abs(incumbent.score) * 1e-12);
    if (candidate.score > incumbent.score + tolerance) return true;
    // When both builds exhaust the target within the window, applied damage
    // can tie. Prefer the faster kill while preserving the reported DPS.
    return goal === "windowDps" && Math.abs(candidate.score - incumbent.score) <= tolerance &&
        candidate.timeToKillSeconds !== null && incumbent.timeToKillSeconds !== null &&
        candidate.timeToKillSeconds < incumbent.timeToKillSeconds - 1e-9;
}

/** Monotonic scalar used only when the UI compares alternate weapon configurations. */
export function rankExpectedEncounter(
    timeToKillSeconds: number | null | undefined,
    damagePerSecond: number,
): number {
    if (timeToKillSeconds !== null && timeToKillSeconds !== undefined && Number.isFinite(timeToKillSeconds)) {
        // A kill inside the finite simulation window outranks an encounter that
        // reaches the safety cap. Among kills, shorter TTK always ranks higher.
        return 2 + 1 / (1 + Math.max(0, timeToKillSeconds));
    }
    const nonNegativeDps = Math.max(0, Number.isFinite(damagePerSecond) ? damagePerSecond : 0);
    return nonNegativeDps / (1 + nonNegativeDps);
}

type CachedEncounterScore = {
    score: number;
    timeToKillSeconds: number | null;
    attacks: number;
};

function refineBuildByExpectedEncounter(
    weapon: WeaponEntry,
    initialSlots: (ModEntry | null)[],
    initialRanks: number[],
    initialPolarities: string[],
    candidates: Candidate[],
    goal: OptimizeGoal,
    opts: OptimizerOptions,
    extraEffects: (ModEffect | null)[],
    arcaneEffect: Partial<ModEffect> | null,
    capacitySlots: Array<{ mod: ModEntry; rank: number; polarity: string }>,
    expectedEncounterSeeds: Array<{ mods: ModEntry[]; ranks: number[] }> = [],
    passLimitOverride?: number,
    refineAlternateWindowSeeds = true,
    sharedExactCache?: Map<string, CachedEncounterScore>,
): {
    slots: (ModEntry | null)[];
    ranks: number[];
    polarities: string[];
    score: number;
    timeToKillSeconds: number | null;
    candidatesEvaluated: number;
    refined: boolean;
} {
    const {
        targetFaction = "",
        preEquippedEffects = [],
        slotPolarities = [],
        defaultSlotPolarities = slotPolarities,
        allowForma = false,
        capacityConfig,
        lockedSlots = [],
    } = opts;
    const alternateSearchTarget = getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride);
    const hasMixedFiniteDefensePools = [
        alternateSearchTarget.health,
        alternateSearchTarget.shields,
        alternateSearchTarget.overguard,
    ].filter((pool) => pool > 0).length > 1;
    let slots = [...initialSlots];
    let ranks = [...initialRanks];
    let polarities = [...initialPolarities];
    const assignmentPolarities = allowForma ? [...defaultSlotPolarities] : [...slotPolarities];
    while (assignmentPolarities.length < slots.length) assignmentPolarities.push("");
    const defaultPolarities = [...defaultSlotPolarities];
    while (defaultPolarities.length < slots.length) defaultPolarities.push("");

    let currentArcaneEffect = arcaneEffect;
    const makeEffects = (
        mods: (ModEntry | null)[],
        modRanks: number[],
        scoringArcaneEffect: Partial<ModEffect> | null = currentArcaneEffect,
    ) => [
        ...preEquippedEffects,
        ...mods.map((mod, index) => mod
            ? mod.effectsByRank[modRanks[index] ?? mod.fusionLimit] ?? mod.effect
            : null),
        ...extraEffects,
        ...(scoringArcaneEffect ? [normalizeArcaneEffect(scoringArcaneEffect)] : []),
    ];
    const exactCache = sharedExactCache ?? new Map<string, CachedEncounterScore>();
    const exactScore = (
        mods: (ModEntry | null)[],
        modRanks: number[],
        scoringArcaneEffect: Partial<ModEffect> | null = currentArcaneEffect,
    ) => {
        const modSignature = getBeamStateSignature(
            mods.filter((mod): mod is ModEntry => !!mod),
            mods.flatMap((mod, index) => mod ? [modRanks[index]] : []),
            true,
        );
        const key = `${modSignature}::${JSON.stringify(scoringArcaneEffect ?? null)}`;
        const cached = exactCache.get(key);
        if (cached) return cached;
        const evaluated = expectedEncounterScoreForEffects(
            weapon,
            makeEffects(mods, modRanks, scoringArcaneEffect),
            targetFaction,
            opts.targetProfileOverride,
            opts.conditionalState,
            isFiniteWindowDpsGoal(goal) ? FIXED_WINDOW_DPS_SECONDS : undefined,
        );
        // Search only needs the objective and attack count. Retaining the full
        // encounter for every proposal also retains its status and pool reports.
        const compact = {
            score: evaluated.score,
            timeToKillSeconds: evaluated.timeToKillSeconds,
            attacks: evaluated.encounter?.attacks ?? 0,
        };
        exactCache.set(key, compact);
        return compact;
    };
    const selectProposalArcaneEffect = (mods: (ModEntry | null)[], modRanks: number[]) => {
        if (!opts.optimizeArcane || !opts.arcaneCandidates?.length) return currentArcaneEffect;
        const proposalEffects = [
            ...preEquippedEffects,
            ...mods.map((mod, index) => mod
                ? mod.effectsByRank[modRanks[index] ?? mod.fusionLimit] ?? mod.effect
                : null),
            ...extraEffects,
        ];
        const exactFiniteSelection = goal === "timeToKill" && opts.arcaneCandidates.length <= 2 && !preEquippedEffects.length;
        const selection = optimizeArcaneSlot(
            weapon,
            proposalEffects,
            exactFiniteSelection ? goal : "scaling",
            targetFaction,
            opts,
        );
        return selection.arcane
            ? getArcaneEffectAtRank(selection.arcane, selection.rank, opts.warframeArmor, true, {
                warframeMaxEnergy: opts.warframeMaxEnergy,
                warframeEnergyPercent: opts.warframeEnergyPercent,
            })
            : null;
    };

    let current = exactScore(slots, ranks);
    let candidatesEvaluated = 1;
    let refined = false;
    if (goal === "timeToKill" && current.timeToKillSeconds !== null && current.timeToKillSeconds <= 1e-9) {
        return { slots, ranks, polarities, ...current, candidatesEvaluated, refined };
    }
    if (lockedSlots.some(Boolean)) {
        // Locked mods retain their physical positions. Refine only the open
        // slots so finite scoring can still improve a Fill Empty Slots build.
        const chooseLockedArcane = (trialSlots: (ModEntry | null)[], trialRanks: number[]) => {
            if (!opts.optimizeArcane || !opts.arcaneCandidates?.length || opts.arcaneCandidates.length > 2) return currentArcaneEffect;
            const selected = optimizeArcaneSlot(weapon, makeEffects(trialSlots, trialRanks, null), goal, targetFaction, opts);
            return selected.arcane ? getArcaneEffectAtRank(selected.arcane, selected.rank, opts.warframeArmor, true, {
                warframeMaxEnergy: opts.warframeMaxEnergy, warframeEnergyPercent: opts.warframeEnergyPercent,
            }) : null;
        };
        currentArcaneEffect = chooseLockedArcane(slots, ranks);
        current = exactScore(slots, ranks, currentArcaneEffect);
        const lockedMask = opts.lockedSlotMask ?? lockedSlots.map(Boolean);
        const largePool = candidates.length > 24;
        const passes = largePool ? 8 : goal === "timeToKill" ? ENCOUNTER_TTK_FINAL_EXACT_NEIGHBOR_PASSES : WINDOW_DPS_EXACT_NEIGHBOR_PASSES;
        for (let pass = 0; pass < passes; pass++) {
            const selection: { best: { slots: (ModEntry | null)[]; ranks: number[]; polarities: string[]; result: CachedEncounterScore; arcaneEffect: Partial<ModEffect> | null } | null } = { best: null };
            const proposals: Array<{ slots: (ModEntry | null)[]; ranks: number[]; families: string[] }> = [];
            const consider = (trialSlots: (ModEntry | null)[], trialRanks: number[]) => {
                const trialPolarities = allowForma
                    ? minimizePolaritiesByCapacity(defaultPolarities, trialSlots, trialRanks, capacityConfig,
                        capacitySlots, undefined, opts.maxFormaCount, lockedMask).mainPolarities
                    : polarities;
                if (capacityConfig && !fitsCapacity(trialSlots, trialRanks, capacityConfig, trialPolarities, capacitySlots)) return;
                const trialArcane = chooseLockedArcane(trialSlots, trialRanks);
                const result = exactScore(trialSlots, trialRanks, trialArcane);
                candidatesEvaluated++;
                if (isFiniteObjectiveBetter(goal, result, selection.best?.result ?? current)) {
                    selection.best = { slots: trialSlots, ranks: trialRanks, polarities: [...trialPolarities], result, arcaneEffect: trialArcane };
                }
            };
            for (let index = 0; index < slots.length; index++) {
                if (lockedSlots[index] || lockedMask[index]) continue;
                for (let other = index + 1; other < slots.length; other++) {
                    if (lockedSlots[other] || lockedMask[other] || (!slots[index] && !slots[other])) continue;
                    const trialSlots = [...slots];
                    const trialRanks = [...ranks];
                    [trialSlots[index], trialSlots[other]] = [trialSlots[other], trialSlots[index]];
                    [trialRanks[index], trialRanks[other]] = [trialRanks[other], trialRanks[index]];
                    proposals.push({ slots: trialSlots, ranks: trialRanks, families: [] });
                }
                for (const candidate of [null, ...candidates]) {
                    const mod = candidate?.mod ?? null;
                    const rank = candidate?.rank ?? 0;
                    if (slots[index]?.uniqueName === mod?.uniqueName && (!mod || ranks[index] === rank)) continue;
                    if (mod && slots.some((other, otherIndex) => otherIndex !== index && other &&
                        (other.uniqueName === mod.uniqueName || other.incompatibilityGroup === mod.incompatibilityGroup))) continue;
                    const trialSlots = [...slots];
                    const trialRanks = [...ranks];
                    trialSlots[index] = mod;
                    trialRanks[index] = rank;
                    proposals.push({ slots: trialSlots, ranks: trialRanks, families: candidate ? expectedEncounterCandidateFamilies(candidate) : ["removal"] });
                }
            }
            let shortlist = proposals;
            if (largePool && pass < 4 && proposals.length > 48) {
                const base = [...preEquippedEffects, ...extraEffects];
                const legal = proposals.filter((proposal) => {
                    if (!capacityConfig) return true;
                    const layout = allowForma ? minimizePolaritiesByCapacity(defaultPolarities, proposal.slots, proposal.ranks,
                        capacityConfig, capacitySlots, undefined, opts.maxFormaCount, lockedMask).mainPolarities : polarities;
                    return fitsCapacity(proposal.slots, proposal.ranks, capacityConfig, layout, capacitySlots);
                });
                const proxyCache = new Map<string, number>();
                const ranked = legal.map((proposal) => {
                    const key = getBeamStateSignature(proposal.slots, proposal.ranks, true);
                    let score = proxyCache.get(key);
                    if (score === undefined) {
                        score = scoreSlots(
                    weapon, proposal.slots, proposal.ranks, "scaling", targetFaction, currentArcaneEffect,
                    base, opts.conditionalState, opts.targetProfileOverride, undefined, opts.meleeStanceCombo,
                        );
                        proxyCache.set(key, score);
                    }
                    return { proposal, score };
                }).sort((left, right) => right.score - left.score);
                const selected = new Set(ranked.slice(0, 24).map((entry) => entry.proposal));
                const families = new Set(ranked.slice(0, 24).flatMap((entry) => entry.proposal.families));
                for (const entry of ranked) {
                    if (selected.size >= 48) break;
                    const family = entry.proposal.families.find((name) => !families.has(name));
                    if (family) { families.add(family); selected.add(entry.proposal); }
                }
                for (const entry of ranked) {
                    if (selected.size >= 48) break;
                    selected.add(entry.proposal);
                }
                shortlist = [...selected];
            }
            // Different open slots can produce the same scoring order. Check
            // capacity before deduplication because their layouts can differ.
            const checked = new Set<string>();
            for (const proposal of shortlist) {
                if (allowForma && capacityConfig) {
                    const layout = minimizePolaritiesByCapacity(defaultPolarities, proposal.slots, proposal.ranks,
                        capacityConfig, capacitySlots, undefined, opts.maxFormaCount, lockedMask).mainPolarities;
                    if (!fitsCapacity(proposal.slots, proposal.ranks, capacityConfig, layout, capacitySlots)) continue;
                }
                const key = getBeamStateSignature(proposal.slots, proposal.ranks, allowForma);
                if (checked.has(key)) continue;
                checked.add(key);
                consider(proposal.slots, proposal.ranks);
            }
            const best = selection.best;
            if (!best) {
                // A proxy stall can hide a finite-objective improvement.
                if (largePool && pass < 4) { pass = 3; continue; }
                break;
            }
            slots = best.slots;
            ranks = best.ranks;
            polarities = best.polarities;
            current = best.result;
            currentArcaneEffect = best.arcaneEffect;
            refined = true;
        }
        return { slots, ranks, polarities, ...current, candidatesEvaluated, refined };
    }
    // Expected TTK has no secondary damage-rate tie-break between builds that
    // kill at the same instant. A time-zero kill is its lower bound, so no
    // replacement can improve it. The window-DPS objective always compares its
    // exact applied-damage rate over the full fixed horizon.

    const seedAssignments = new Set<string>();
    const primaryEncounterSeeds = goal === "windowDps"
        ? expectedEncounterSeeds.slice(0, EXPECTED_ENCOUNTER_SEED_LIMIT)
        : expectedEncounterSeeds;
    for (const seed of primaryEncounterSeeds) {
        const assigned = assignModsToSlots(
            seed.mods,
            seed.ranks,
            assignmentPolarities,
            slots.length,
            allowForma,
            opts.maxFormaCount,
        );
        const seedPolarities = allowForma
            ? minimizePolaritiesByCapacity(
                defaultPolarities,
                assigned.slotMods,
                assigned.slotRanks,
                capacityConfig,
                capacitySlots,
                undefined,
                opts.maxFormaCount,
                opts.lockedSlotMask ?? [],
            ).mainPolarities
            : assigned.resultPolarities;
        if (capacityConfig && !fitsCapacity(
            assigned.slotMods,
            assigned.slotRanks,
            capacityConfig,
            seedPolarities,
            capacitySlots,
        )) continue;
        const signature = getBeamStateSignature(
            assigned.slotMods.filter((mod): mod is ModEntry => !!mod),
            assigned.slotMods.flatMap((mod, index) => mod ? [assigned.slotRanks[index]] : []),
            true,
        );
        if (seedAssignments.has(signature)) continue;
        seedAssignments.add(signature);
        const evaluated = exactScore(assigned.slotMods, assigned.slotRanks);
        candidatesEvaluated++;
        if (isFiniteObjectiveBetter(goal, evaluated, current)) {
            slots = [...assigned.slotMods];
            ranks = [...assigned.slotRanks];
            polarities = seedPolarities;
            current = evaluated;
            refined = true;
        }
    }

    const refinePassLimit = passLimitOverride ?? (goal === "windowDps"
        ? ENCOUNTER_WINDOW_DPS_REFINE_PASSES + WINDOW_DPS_EXACT_NEIGHBOR_PASSES
        : goal === "timeToKill" ? ENCOUNTER_TTK_REFINE_PASSES : ENCOUNTER_REFINE_PASSES);
    let highOrderTtkSearchUsed = false;
    for (let pass = 0; pass < refinePassLimit; pass++) {
        const hasMagneticDefenseTargetPool = hasMagneticDefensePool(targetFaction, opts.targetProfileOverride);
        const candidateLimit = ENCOUNTER_REFINE_CANDIDATE_LIMIT +
            (goal === "windowDps"
                ? WINDOW_DPS_EXTRA_CANDIDATE_LIMIT
                : goal === "timeToKill" && hasMagneticDefenseTargetPool
                    ? ENCOUNTER_TTK_DEFENSE_EXTRA_CANDIDATE_LIMIT
                    : 0);
        type EncounterReplacementProposal = {
            slots: (ModEntry | null)[];
            ranks: number[];
            polarities: string[];
            arcaneEffect: Partial<ModEffect> | null;
            proxyScore: number;
            elementTheme: string;
            elementTransition: string;
            replacedModUniqueName?: string;
            candidates: Candidate[];
        };
        const refreshProposalArcaneProxy = (proposal: EncounterReplacementProposal) => {
            if (!opts.optimizeArcane || !opts.arcaneCandidates?.length) return;
            proposal.arcaneEffect = selectProposalArcaneEffect(proposal.slots, proposal.ranks);
            proposal.proxyScore = scoreSlots(
                weapon,
                proposal.slots,
                proposal.ranks,
                goal === "timeToKill" ? "scaling" : goal,
                targetFaction,
                proposal.arcaneEffect,
                [...preEquippedEffects, ...extraEffects],
                opts.conditionalState,
                opts.targetProfileOverride,
                undefined,
                opts.meleeStanceCombo,
            );
        };
        const refreshJointArcaneProxies = (
            proposalsToRefresh: EncounterReplacementProposal[],
            families: string[],
        ) => {
            if (!opts.optimizeArcane || !opts.arcaneCandidates?.length) return;
            const jointShortlist = new Set<EncounterReplacementProposal>();
            const useExactFiniteArcane = goal === "timeToKill" && opts.arcaneCandidates.length <= 2 && !preEquippedEffects.length;
            const proposalLimit = candidates.length <= 4 && opts.arcaneCandidates.length <= 2 && !preEquippedEffects.length
                ? proposalsToRefresh.length
                : useExactFiniteArcane
                    ? ARCANE_MOD_JOINT_EXACT_SHORTLIST_LIMIT
                    : preEquippedEffects.length
                        ? ARCANE_MOD_JOINT_PRE_EQUIPPED_SHORTLIST_LIMIT
                        : candidates.length <= 4
                            ? ARCANE_MOD_JOINT_SMALL_POOL_PROXY_SHORTLIST_LIMIT
                        : ARCANE_MOD_JOINT_PROXY_SHORTLIST_LIMIT;
            if (useExactFiniteArcane) {
                const tempoProposals = proposalsToRefresh.filter((proposal) =>
                    proposal.candidates.some((candidate) =>
                        expectedEncounterCandidateFamilies(candidate).includes("tempo-damage-tradeoff"),
                    ),
                );
                const topTempoCandidate = tempoProposals[0]?.candidates[0];
                if (topTempoCandidate) {
                    const tempoCandidateKey = `${topTempoCandidate.mod.uniqueName}@${topTempoCandidate.rank}`;
                    for (const proposal of tempoProposals) {
                        const candidate = proposal.candidates[0];
                        if (!candidate || `${candidate.mod.uniqueName}@${candidate.rank}` !== tempoCandidateKey) continue;
                        jointShortlist.add(proposal);
                        if (jointShortlist.size >= Math.min(ENCOUNTER_SLOT_ALTERNATIVE_LIMIT, proposalLimit)) break;
                    }
                }
            }
            for (const family of families) {
                if (jointShortlist.size >= proposalLimit) break;
                const proposal = proposalsToRefresh.find((entry) => entry.candidates.some((candidate) =>
                    expectedEncounterCandidateFamilies(candidate).includes(family),
                ));
                if (proposal) jointShortlist.add(proposal);
            }
            for (const proposal of proposalsToRefresh) {
                if (jointShortlist.size >= proposalLimit) break;
                jointShortlist.add(proposal);
            }
            for (const proposal of jointShortlist) refreshProposalArcaneProxy(proposal);
            proposalsToRefresh.sort((left, right) => right.proxyScore - left.proxyScore);
        };
        const proposals = new Map<string, EncounterReplacementProposal>();
        const existing = slots.flatMap((mod, index) => mod ? [{ mod, rank: ranks[index] ?? mod.fusionLimit, index }] : []);

        for (const candidate of candidates) {
            for (let replacedIndex = -1; replacedIndex < existing.length; replacedIndex++) {
                const replaced = replacedIndex >= 0 ? existing[replacedIndex] : null;
                const baseMods = existing.filter((entry) => entry !== replaced).map((entry) => entry.mod);
                const baseRanks = existing.filter((entry) => entry !== replaced).map((entry) => entry.rank);
                if (baseMods.some((mod) => mod.uniqueName === candidate.mod.uniqueName ||
                    mod.incompatibilityGroup === candidate.mod.incompatibilityGroup)) continue;
                if (replaced && replaced.mod.uniqueName === candidate.mod.uniqueName && replaced.rank === candidate.rank) continue;

                // A replacement occupies the removed mod's source slot. Appending
                // it would reorder primary-element contributions and can make the
                // encounter scorer evaluate a different combination than the UI's
                // slot order. New mods still append to the current ordered build.
                const trialMods = replaced
                    ? existing.map((entry) => entry === replaced ? candidate.mod : entry.mod)
                    : [...baseMods, candidate.mod];
                const trialRanks = replaced
                    ? existing.map((entry) => entry === replaced ? candidate.rank : entry.rank)
                    : [...baseRanks, candidate.rank];
                const assigned = assignModsToSlots(
                    trialMods,
                    trialRanks,
                    assignmentPolarities,
                    slots.length,
                    allowForma,
                    opts.maxFormaCount,
                );
                const trialPolarities = allowForma
                    ? minimizePolaritiesByCapacity(
                        defaultPolarities,
                        assigned.slotMods,
                        assigned.slotRanks,
                        capacityConfig,
                        capacitySlots,
                        undefined,
                        opts.maxFormaCount,
                        opts.lockedSlotMask ?? [],
                    ).mainPolarities
                    : assigned.resultPolarities;
                if (capacityConfig && !fitsCapacity(
                    assigned.slotMods,
                    assigned.slotRanks,
                    capacityConfig,
                    trialPolarities,
                    capacitySlots,
                )) continue;

                const signature = getBeamStateSignature(assigned.slotMods.filter((mod): mod is ModEntry => !!mod), assigned.slotMods.flatMap((mod, index) => mod ? [assigned.slotRanks[index]] : []), true);
                if (proposals.has(signature)) continue;
                proposals.set(signature, {
                    slots: assigned.slotMods,
                    ranks: assigned.slotRanks,
                    polarities: trialPolarities,
                    arcaneEffect: currentArcaneEffect,
                    proxyScore: scoreSlots(
                        weapon,
                        assigned.slotMods,
                        assigned.slotRanks,
                        goal === "timeToKill" ? "scaling" : goal,
                        targetFaction,
                        currentArcaneEffect,
                        [...preEquippedEffects, ...extraEffects],
                        opts.conditionalState,
                        opts.targetProfileOverride,
                        undefined,
                        opts.meleeStanceCombo,
                    ),
                    elementTheme: expectedEncounterElementTheme(weapon, assigned.slotMods, assigned.slotRanks),
                    elementTransition: expectedEncounterElementTransition(
                        candidate.mod,
                        candidate.rank,
                        replaced?.mod ?? null,
                        replaced?.rank,
                    ),
                    replacedModUniqueName: replaced?.mod.uniqueName,
                    candidates: [candidate],
                });
            }
        }

        // Removing a selected mod can improve a finite encounter even when its
        // rank-zero stats look positive to the proxy. Give legal one-mod removals
        // a separate bounded exact-scoring allowance so they cannot crowd out
        // the existing addition and replacement shortlist.
        for (const removed of existing) {
            const trialMods = existing.filter((entry) => entry !== removed).map((entry) => entry.mod);
            const trialRanks = existing.filter((entry) => entry !== removed).map((entry) => entry.rank);
            const assigned = assignModsToSlots(
                trialMods,
                trialRanks,
                assignmentPolarities,
                slots.length,
                allowForma,
                opts.maxFormaCount,
            );
            const trialPolarities = allowForma
                ? minimizePolaritiesByCapacity(
                    defaultPolarities,
                    assigned.slotMods,
                    assigned.slotRanks,
                    capacityConfig,
                    capacitySlots,
                    undefined,
                    opts.maxFormaCount,
                    opts.lockedSlotMask ?? [],
                ).mainPolarities
                : assigned.resultPolarities;
            if (capacityConfig && !fitsCapacity(
                assigned.slotMods,
                assigned.slotRanks,
                capacityConfig,
                trialPolarities,
                capacitySlots,
            )) continue;

            const signature = getBeamStateSignature(
                assigned.slotMods.filter((mod): mod is ModEntry => !!mod),
                assigned.slotMods.flatMap((mod, index) => mod ? [assigned.slotRanks[index]] : []),
                true,
            );
            if (proposals.has(signature)) continue;
            proposals.set(signature, {
                slots: assigned.slotMods,
                ranks: assigned.slotRanks,
                polarities: trialPolarities,
                arcaneEffect: currentArcaneEffect,
                proxyScore: scoreSlots(
                    weapon,
                    assigned.slotMods,
                    assigned.slotRanks,
                    goal === "timeToKill" ? "scaling" : goal,
                    targetFaction,
                    currentArcaneEffect,
                    [...preEquippedEffects, ...extraEffects],
                    opts.conditionalState,
                    opts.targetProfileOverride,
                    undefined,
                    opts.meleeStanceCombo,
                ),
                elementTheme: expectedEncounterElementTheme(weapon, assigned.slotMods, assigned.slotRanks),
                elementTransition: "",
                replacedModUniqueName: removed.mod.uniqueName,
                candidates: [],
            });
        }

        const sortedProposals = [...proposals.values()]
            .sort((left, right) => right.proxyScore - left.proxyScore);
        let shortlist = sortedProposals.slice(0, ENCOUNTER_REFINE_PROXY_SHORTLIST);
        const shortlistedSignatures = new Set(shortlist.map((proposal) => proposal.elementTheme));
        const shortlistedTransitions = new Set<string>();
        const shortlistedTransitionCandidates = new Set(shortlist.flatMap((proposal) => proposal.candidates.map((candidate) =>
            `${candidate.mod.uniqueName}@${candidate.rank}`,
        )));
        for (const proposal of sortedProposals) {
            if (shortlist.length >= ENCOUNTER_REFINE_PROXY_SHORTLIST + ENCOUNTER_REFINE_ELEMENT_TRANSITION_LIMIT) break;
            if (!proposal.elementTransition || shortlistedTransitions.has(proposal.elementTransition)) continue;
            const candidateKey = `${proposal.candidates[0]?.mod.uniqueName}@${proposal.candidates[0]?.rank}`;
            if (shortlistedTransitionCandidates.has(candidateKey)) continue;
            shortlistedTransitions.add(proposal.elementTransition);
            shortlistedTransitionCandidates.add(candidateKey);
            shortlist.push(proposal);
        }
        for (const proposal of sortedProposals) {
            if (shortlist.length >= ENCOUNTER_REFINE_PROXY_SHORTLIST +
                ENCOUNTER_REFINE_ELEMENT_TRANSITION_LIMIT + ENCOUNTER_REFINE_ELEMENT_THEME_LIMIT) break;
            if (!proposal.elementTheme || shortlistedSignatures.has(proposal.elementTheme)) continue;
            shortlistedSignatures.add(proposal.elementTheme);
            shortlist.push(proposal);
        }
        const singleCandidateKeys = new Set(shortlist.flatMap((proposal) => proposal.candidates.map((candidate) =>
            `${candidate.mod.uniqueName}@${candidate.rank}`,
        )));
        if (goal === "windowDps") {
            // Seeded full-pool audits found near-substitute misses in multishot,
            // critical, melee attack speed, and status builds. Reserve these
            // second choices before broad family coverage can consume the bounded
            // shortlist; a Corpus heavy-slam case improved on both Fury and
            // Elementalist substitutions. Shield-heavy exact windows also benefit
            // from checking more than one elemental-status candidate against a
            // critical outgoing slot, so reserve a small second-choice sample in
            // each combined element/status family before the generic shortlist fills.
            const windowCandidateFamilies: Array<[string, number]> = [
                ["multishot", 2], ["critical", 2], ["melee-attack-speed", 2], ["status", 2],
                ["elemental-cold-status", 2], ["elemental-toxin-status", 2],
                ["elemental-heat-status", 3], ["elemental-electricity-status", 2],
            ];
            if (hasMagneticDefensePool(targetFaction, opts.targetProfileOverride)) {
                // Magnetic applications improve damage against Shields and
                // Overguard. Reserve the family before generic elemental
                // candidates can fill the bounded exact-scoring shortlist.
                windowCandidateFamilies.unshift(["elemental-magnetic", 1]);
            }
            for (const [family, candidateLimitForFamily] of windowCandidateFamilies) {
                const representedCandidates = new Set(shortlist.flatMap((proposal) => proposal.candidates)
                    .filter((candidate) => expectedEncounterCandidateFamilies(candidate).includes(family))
                    .map((candidate) => `${candidate.mod.uniqueName}@${candidate.rank}`));
                for (const proposal of sortedProposals) {
                    if (representedCandidates.size >= candidateLimitForFamily || shortlist.length >= candidateLimit) break;
                    const candidate = proposal.candidates[0];
                    if (!candidate || !expectedEncounterCandidateFamilies(candidate).includes(family)) continue;
                    const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                    if (representedCandidates.has(candidateKey)) continue;
                    representedCandidates.add(candidateKey);
                    singleCandidateKeys.add(candidateKey);
                    if (!shortlist.includes(proposal)) shortlist.push(proposal);
                }
            }
        }
        const deferredTtkFamilyTransitions: EncounterReplacementProposal[] = [];
        if (goal === "timeToKill" && hasMagneticDefenseTargetPool) {
            // Corpus and Overguard holdouts expose exact TTK wins from elemental
            // and status candidates that rank below the generic scaling proxy.
            // Reserve one proposal per relevant incoming family before broad
            // family coverage fills the bounded exact-scoring shortlist.
            const defenseTtkCandidateFamilies = [
                "direct-damage-per-status", "elemental-tempo", "status-damage", "elemental-toxin-status", "elemental-electricity-status",
                "elemental-heat-status", "elemental-cold-status", "elemental-magnetic-status", "elemental",
                "elemental-magnetic", "elemental-toxin",
            ];
            const candidateMatchesDefenseTtkFamily = (candidate: Candidate, family: string) =>
                family === "elemental-tempo"
                    ? hasExpectedEncounterElementalTempo(candidate)
                    : family === "direct-damage-per-status"
                    ? hasExpectedEncounterDirectDamagePerStatus(candidate)
                    : expectedEncounterCandidateFamilies(candidate).includes(family);
            for (const family of defenseTtkCandidateFamilies) {
                if (shortlist.length >= candidateLimit) break;
                const representedCandidates = new Set(shortlist.flatMap((proposal) => proposal.candidates)
                    .filter((candidate) => candidateMatchesDefenseTtkFamily(candidate, family))
                    .map((candidate) => `${candidate.mod.uniqueName}@${candidate.rank}`));
                if (representedCandidates.size > 0) continue;
                const proposal = sortedProposals.find((entry) => {
                    const candidate = entry.candidates[0];
                    return candidate && candidateMatchesDefenseTtkFamily(candidate, family);
                });
                if (!proposal) continue;
                const candidate = proposal.candidates[0]!;
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                singleCandidateKeys.add(candidateKey);
                shortlist.push(proposal);
            }
            // Incoming family alone is not enough: the outgoing slot changes
            // which direct, faction, or elemental bonuses survive. Preserve a
            // few family-pair transitions so proxy-equivalent candidates cannot
            // crowd out the exact outgoing-slot combination.
            const defenseTtkFamilyTransitions: Array<[string, string, number]> = [
                // Status-bearing elemental upgrades can improve the finite tail
                // when they replace the same element's pure-damage mod. The
                // scaling proxy may prefer another outgoing slot, so retain one
                // exact same-element transition for each primary element.
                ["elemental-heat-status", "elemental-heat", 1],
                ["elemental-cold-status", "elemental-cold", 1],
                ["elemental-electricity-status", "elemental-electricity", 1],
                ["elemental-toxin-status", "elemental-toxin", 1],
                ["elemental-tempo", "base-damage", 1],
                ["direct-damage-per-status", "base-damage", 2],
                ["direct-damage-per-status", "elemental-magnetic", 1],
                ["status-damage", "faction-damage", 1],
                ["status-damage", "base-damage", 1],
                ["elemental", "base-damage", 1],
                ["elemental-electricity-status", "elemental-toxin-status", 1],
                ["elemental-toxin-status", "elemental-magnetic", 1],
                ["elemental-toxin-status", "elemental-magnetic-status", 1],
            ];
            let defenseTtkTransitionProposals = 0;
            const defenseTtkTransitionSignatures = new Set<string>();
            for (const [incomingFamily, outgoingFamily, familyLimit] of defenseTtkFamilyTransitions) {
                let addedForFamilyPair = 0;
                for (const proposal of sortedProposals) {
                    if (shortlist.length >= candidateLimit || addedForFamilyPair >= familyLimit) break;
                    const candidate = proposal.candidates[0];
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    if (!candidate || !outgoing ||
                        !candidateMatchesDefenseTtkFamily(candidate, incomingFamily) ||
                        !expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank }).includes(outgoingFamily)) {
                        continue;
                    }
                    const signature = `${candidate.mod.uniqueName}@${candidate.rank}|${proposal.replacedModUniqueName}`;
                    if (defenseTtkTransitionSignatures.has(signature) || shortlist.includes(proposal)) continue;
                    defenseTtkTransitionSignatures.add(signature);
                    shortlist.push(proposal);
                    singleCandidateKeys.add(`${candidate.mod.uniqueName}@${candidate.rank}`);
                    addedForFamilyPair++;
                    defenseTtkTransitionProposals++;
                }
                if (defenseTtkTransitionProposals >= ENCOUNTER_TTK_DEFENSE_TRANSITION_PROPOSAL_LIMIT) break;
            }
        }
        if (goal === "timeToKill") {
            // A matching faction-damage mod can amplify direct hits and the
            // finite status tail together. Preserve its transition over an
            // installed base-damage mod; the scaling proxy can underrank this
            // exact outgoing-slot choice even when the candidate itself is kept.
            let factionBaseTransitions = 0;
            for (const proposal of sortedProposals) {
                if (factionBaseTransitions >= ENCOUNTER_TTK_FACTION_BASE_TRANSITION_RESERVE ||
                    shortlist.length >= candidateLimit) break;
                const candidate = proposal.candidates[0];
                const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                if (!candidate || !outgoing ||
                    !expectedEncounterCandidateFamilies(candidate).includes("faction-damage") ||
                    !expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank }).includes("base-damage") ||
                    shortlist.includes(proposal)) continue;
                shortlist.push(proposal);
                factionBaseTransitions++;
            }
        }
        // Finite-encounter scoring is especially sensitive to elemental transitions;
        // reserve this family before proxy-adjacent base-damage/tempo alternatives
        // can consume the bounded single-replacement shortlist.
        const singleCandidateFamilies = [
            "tempo-damage-tradeoff", "elemental-cold-status", "elemental-toxin-status", "elemental-heat-status",
            "elemental-electricity-status", "elemental-magnetic-status", "elemental-magnetic",
            "elemental-cold", "elemental-toxin",
            "elemental-heat", "elemental-heat-direct", "elemental-electricity", "elemental",
            "multishot", "faction-damage", "critical", "reload-fire-rate", "melee-attack-speed", "fire-rate",
            "base-damage", "status-damage", "status-duration", "status", "weapon-tempo", "other",
        ];
        // Reserve one exact TTK evaluation for every distinct effect family
        // before spending the remaining shortlist on second choices from early
        // families. Proxy order alone can underrank a tempo alternative (for
        // example Vile Acceleration under a short, high-health encounter).
        for (const family of singleCandidateFamilies) {
            if (shortlist.length >= candidateLimit) break;
            for (const proposal of sortedProposals) {
                const candidate = proposal.candidates[0];
                if (!candidate || !expectedEncounterCandidateFamilies(candidate).includes(family)) continue;
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                if (singleCandidateKeys.has(candidateKey)) continue;
                singleCandidateKeys.add(candidateKey);
                if (!shortlist.includes(proposal)) shortlist.push(proposal);
                break;
            }
        }
        // The proxy-best replacement slot can miss a better finite-TTK swap when
        // another outgoing mod changes element composition or damage thresholds.
        // Keep bounded alternate replacement slots for selected candidates.
        const shortlistedReplacementSignatures = new Set(shortlist.map((proposal) => {
            const candidate = proposal.candidates[0];
            return candidate
                ? `${candidate.mod.uniqueName}@${candidate.rank}|${proposal.replacedModUniqueName ?? "<add>"}`
                : "";
        }));
        const shortlistedCandidates = new Map<string, Candidate>();
        for (const proposal of shortlist) {
            const candidate = proposal.candidates[0];
            if (!candidate) continue;
            shortlistedCandidates.set(`${candidate.mod.uniqueName}@${candidate.rank}`, candidate);
        }
        const slotAlternativeFamilies = [
            "tempo-damage-tradeoff", "status-damage", "critical", "reload-fire-rate", "melee-attack-speed", "base-damage", "status-duration",
            "elemental-heat-status", "elemental-toxin-status", "elemental-cold-status", "elemental-electricity-status",
            "elemental-heat", "elemental-toxin", "elemental-cold", "elemental-electricity",
            "elemental-magnetic-status", "elemental-magnetic", "elemental",
            "fire-rate", "weapon-tempo", "multishot", "status", "faction-damage",
        ];
        const candidatesWithSlotAlternative = new Set<string>();
        let slotAlternatives = 0;
        // Fire-rate mods that reduce per-shot damage can rank below direct-damage
        // proposals even though their faster firing wins the finite encounter.
        // Keep several outgoing-slot choices for this explicit tradeoff family;
        // a single proxy-best slot can be the wrong one for Expected TTK.
        for (const [candidateKey, candidate] of shortlistedCandidates) {
            if (shortlist.length >= candidateLimit ||
                slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT) break;
            if (!expectedEncounterCandidateFamilies(candidate).includes("tempo-damage-tradeoff")) continue;
            let alternativesForCandidate = 0;
            for (const proposal of sortedProposals) {
                if (shortlist.length >= candidateLimit ||
                    slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT) break;
                const proposalCandidate = proposal.candidates[0];
                if (!proposalCandidate || !proposal.replacedModUniqueName ||
                    `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey) continue;
                const replacementSignature = `${candidateKey}|${proposal.replacedModUniqueName}`;
                if (shortlistedReplacementSignatures.has(replacementSignature)) continue;
                shortlistedReplacementSignatures.add(replacementSignature);
                candidatesWithSlotAlternative.add(candidateKey);
                shortlist.push(proposal);
                alternativesForCandidate++;
                slotAlternatives++;
                if (shortlist.length >= candidateLimit ||
                    slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT || alternativesForCandidate >= 3) break;
            }
            if (shortlist.length >= candidateLimit ||
                slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT) break;
        }
        for (const family of slotAlternativeFamilies) {
            if (shortlist.length >= candidateLimit ||
                slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT) break;
            for (const [candidateKey, candidate] of shortlistedCandidates) {
                if (candidatesWithSlotAlternative.has(candidateKey) ||
                    !expectedEncounterCandidateFamilies(candidate).includes(family)) continue;
                const alternate = sortedProposals.find((proposal) => {
                    const proposalCandidate = proposal.candidates[0];
                    if (!proposalCandidate || !proposal.replacedModUniqueName ||
                        `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey) return false;
                    return !shortlistedReplacementSignatures.has(`${candidateKey}|${proposal.replacedModUniqueName}`);
                });
                if (!alternate) continue;
                shortlistedReplacementSignatures.add(`${candidateKey}|${alternate.replacedModUniqueName}`);
                candidatesWithSlotAlternative.add(candidateKey);
                shortlist.push(alternate);
                slotAlternatives++;
                if (shortlist.length >= candidateLimit ||
                    slotAlternatives >= ENCOUNTER_SLOT_ALTERNATIVE_LIMIT) break;
            }
        }
        if (goal === "windowDps") {
            // A bounded proxy shortlist can include a strong candidate but spend
            // its only alternate slot on another outgoing family. Preserve a
            // couple of exact same-family substitutions (for example, one
            // multishot mod replacing another) without consuming the broader
            // cross-family slot budget.
            let sameFamilyAlternatives = 0;
            const representedSameFamilies = new Set<string>();
            for (const proposal of sortedProposals) {
                if (sameFamilyAlternatives >= WINDOW_DPS_SAME_FAMILY_SLOT_ALTERNATIVE_LIMIT) break;
                const candidate = proposal.candidates[0];
                const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                if (!candidate || !outgoing) continue;
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                if (!shortlistedCandidates.has(candidateKey)) continue;
                const signature = `${candidateKey}|${proposal.replacedModUniqueName}`;
                if (shortlistedReplacementSignatures.has(signature)) continue;
                const outgoingFamilies = new Set(expectedEncounterCandidateFamilies({
                    mod: outgoing.mod,
                    rank: outgoing.rank,
                }));
                const sharedFamilies = expectedEncounterCandidateFamilies(candidate)
                    .filter((family) => outgoingFamilies.has(family) && !representedSameFamilies.has(family));
                if (!sharedFamilies.length) continue;
                shortlistedReplacementSignatures.add(signature);
                shortlist.push(proposal);
                sharedFamilies.forEach((family) => representedSameFamilies.add(family));
                sameFamilyAlternatives++;
            }
        }
        // Second choices from broad effect families use only the remaining budget
        // after slot-specific alternatives have been reserved.
        for (const family of singleCandidateFamilies) {
            if (shortlist.length >= candidateLimit) break;
            let addedForFamily = 0;
            for (const proposal of sortedProposals) {
                if (shortlist.length >= candidateLimit) break;
                const candidate = proposal.candidates[0];
                if (!candidate || !expectedEncounterCandidateFamilies(candidate).includes(family)) continue;
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                if (singleCandidateKeys.has(candidateKey)) continue;
                singleCandidateKeys.add(candidateKey);
                if (!shortlist.includes(proposal)) shortlist.push(proposal);
                addedForFamily++;
                if (addedForFamily >= 2) break;
            }
        }
        if (shortlist.length < candidateLimit) {
            const shortlistedProposals = new Set(shortlist);
            for (const proposal of sortedProposals) {
                if (shortlist.length >= candidateLimit) break;
                if (shortlistedProposals.has(proposal)) continue;
                shortlist.push(proposal);
            }
        }
        // Keep the established 40-proposal shortlist intact, then append a bounded
        // supplement across incoming effect families. Finite-TTK value can depend on
        // which stat family leaves, including utility/status families that the proxy
        // does not rank as direct damage alternatives.
        let familySlotExtras = 0;
        const candidatesReplacingSpecialDamageEffects = new Set<string>();
        for (const proposal of sortedProposals) {
            const candidate = proposal.candidates[0];
            const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
            if (!candidate || !outgoing) continue;
            if (expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                .includes("weapon-specific-damage")) {
                candidatesReplacingSpecialDamageEffects.add(`${candidate.mod.uniqueName}@${candidate.rank}`);
            }
        }
        const rankedFactionCandidateMoves = new Map<string, { candidate: Candidate; proxyScore: number }>();
        for (const proposal of sortedProposals) {
            const candidate = proposal.candidates[0];
            if (!candidate || !expectedEncounterCandidateFamilies(candidate).includes("faction-damage")) continue;
            const key = `${candidate.mod.uniqueName}@${candidate.rank}`;
            const previous = rankedFactionCandidateMoves.get(key);
            if (!previous || proposal.proxyScore > previous.proxyScore) {
                rankedFactionCandidateMoves.set(key, { candidate, proxyScore: proposal.proxyScore });
            }
        }
        const secondaryFactionCandidate = [...rankedFactionCandidateMoves.values()]
            .sort((left, right) => right.proxyScore - left.proxyScore)[1]?.candidate;
        if (goal === "windowDps") {
            // Exact shield-heavy windows can favor elemental-status effects over
            // a critical mod even when their sustained proxy ranks that swap low.
            // Preserve one outgoing-critical slot option per primary element
            // family from the existing bounded family-slot supplement.
            for (const family of [
                "elemental-cold-status", "elemental-toxin-status",
                "elemental-heat-status", "elemental-electricity-status",
            ]) {
                if (familySlotExtras >= ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT) break;
                const proposal = sortedProposals.find((entry) => {
                    const candidate = entry.candidates[0];
                    const outgoing = existing.find((equipped) => equipped.mod.uniqueName === entry.replacedModUniqueName);
                    if (!candidate || !outgoing ||
                        !expectedEncounterCandidateFamilies(candidate).includes(family) ||
                        !expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank }).includes("critical")) {
                        return false;
                    }
                    const signature = `${candidate.mod.uniqueName}@${candidate.rank}|${entry.replacedModUniqueName}`;
                    return !shortlistedReplacementSignatures.has(signature);
                });
                if (!proposal) continue;
                const candidate = proposal.candidates[0]!;
                shortlistedReplacementSignatures.add(`${candidate.mod.uniqueName}@${candidate.rank}|${proposal.replacedModUniqueName}`);
                shortlist.push(proposal);
                familySlotExtras++;
            }
            if (hasMagneticDefensePool(targetFaction, opts.targetProfileOverride)) {
                const preferredFactionCandidateKey = secondaryFactionCandidate
                    ? `${secondaryFactionCandidate.mod.uniqueName}@${secondaryFactionCandidate.rank}`
                    : null;
                const magneticDefenseWindowSlotFamilies: Array<[string, (families: string[]) => boolean]> = [
                    ["elemental-magnetic", (families) => families.includes("elemental")],
                    ["multishot", (families) => families.includes("critical")],
                    ["status", (families) => families.some((family) =>
                        family.startsWith("elemental-") && family.endsWith("-status"),
                    )],
                    ["faction-damage", (families) => families.includes("multishot")],
                ];
                for (const [incomingFamily, outgoingFamilyMatches] of magneticDefenseWindowSlotFamilies) {
                    if (familySlotExtras >= ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT) break;
                    const proposal = sortedProposals.find((entry) => {
                        const candidate = entry.candidates[0];
                        const outgoing = existing.find((equipped) => equipped.mod.uniqueName === entry.replacedModUniqueName);
                        const candidateKey = candidate ? `${candidate.mod.uniqueName}@${candidate.rank}` : "";
                        const matchesIncomingFamily = incomingFamily === "faction-damage" && preferredFactionCandidateKey
                            ? candidateKey === preferredFactionCandidateKey
                            : !!candidate && expectedEncounterCandidateFamilies(candidate).includes(incomingFamily);
                        if (!candidate || !outgoing ||
                            !matchesIncomingFamily ||
                            !outgoingFamilyMatches(expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank }))) {
                            return false;
                        }
                        const signature = `${candidate.mod.uniqueName}@${candidate.rank}|${entry.replacedModUniqueName}`;
                        return !shortlistedReplacementSignatures.has(signature);
                    });
                    if (!proposal) continue;
                    const candidate = proposal.candidates[0]!;
                    shortlistedReplacementSignatures.add(`${candidate.mod.uniqueName}@${candidate.rank}|${proposal.replacedModUniqueName}`);
                    shortlist.push(proposal);
                    familySlotExtras++;
                }
            }
        }
        if (goal === "timeToKill") {
            // A tempo mod can improve finite TTK by replacing a status-tail slot
            // even when the sustained proxy favors a direct-damage outgoing mod.
            // Include reload-triggered fire rate, magazine/reload efficiency, and
            // direct fire/attack speed alongside explicit damage-for-tempo mods.
            // Keep exact status-tail comparisons for shortlisted tempo candidates
            // before the remaining family-slot budget is spent.
            const finiteTtkTempoFamilies = new Set([
                "tempo-damage-tradeoff", "reload-fire-rate", "fire-rate",
                "melee-attack-speed", "weapon-tempo",
            ]);
            const tempoCandidateMoves = [...shortlistedCandidates.entries()]
                .filter(([, candidate]) => expectedEncounterCandidateFamilies(candidate)
                    .some((family) => finiteTtkTempoFamilies.has(family)))
                .map(([candidateKey, candidate]) => ({
                    candidateKey,
                    candidate,
                    proxyScore: sortedProposals.find((proposal) => {
                        const proposalCandidate = proposal.candidates[0];
                        return proposalCandidate &&
                            `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` === candidateKey;
                    })?.proxyScore ?? Number.NEGATIVE_INFINITY,
                }))
                .sort((left, right) => right.proxyScore - left.proxyScore);
            for (const { candidateKey } of tempoCandidateMoves) {
                for (const outgoingFamily of ["status-duration", "status-damage"]) {
                    if (familySlotExtras >= ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT) break;
                    const proposal = sortedProposals.find((entry) => {
                        const candidate = entry.candidates[0];
                        const outgoing = existing.find((equipped) => equipped.mod.uniqueName === entry.replacedModUniqueName);
                        if (!candidate || !outgoing ||
                            `${candidate.mod.uniqueName}@${candidate.rank}` !== candidateKey ||
                            shortlistedReplacementSignatures.has(`${candidateKey}|${entry.replacedModUniqueName}`)) return false;
                        return expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                            .includes(outgoingFamily);
                    });
                    if (!proposal) continue;
                    shortlistedReplacementSignatures.add(`${candidateKey}|${proposal.replacedModUniqueName}`);
                    shortlist.push(proposal);
                    familySlotExtras++;
                }
            }
        }
        // Full-tail window scoring makes status damage / duration swaps valuable
        // even when their sustained-proxy score is modest. Prioritize those exact
        // candidates so the bounded outgoing-slot family budget retains the move.
        const familySlotCandidateKeys = [...shortlistedCandidates.keys()].sort((left, right) => {
            const leftCandidate = shortlistedCandidates.get(left)!;
            const rightCandidate = shortlistedCandidates.get(right)!;
            const hasWindowStatusTailSlot = (candidateKey: string, candidate: Candidate) =>
                goal === "windowDps" &&
                expectedEncounterCandidateFamilies(candidate).includes("status-damage") &&
                sortedProposals.some((proposal) => {
                    const proposalCandidate = proposal.candidates[0];
                    if (!proposalCandidate || !proposal.replacedModUniqueName ||
                        `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey ||
                        shortlistedReplacementSignatures.has(`${candidateKey}|${proposal.replacedModUniqueName}`)) return false;
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return !!outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("status-duration");
                });
            const leftWindowStatusTailSlot = hasWindowStatusTailSlot(left, leftCandidate);
            const rightWindowStatusTailSlot = hasWindowStatusTailSlot(right, rightCandidate);
            if (leftWindowStatusTailSlot !== rightWindowStatusTailSlot) {
                return Number(rightWindowStatusTailSlot) - Number(leftWindowStatusTailSlot);
            }
            const leftWindowStatusDuration = goal === "windowDps" &&
                expectedEncounterCandidateFamilies(leftCandidate).includes("status-duration");
            const rightWindowStatusDuration = goal === "windowDps" &&
                expectedEncounterCandidateFamilies(rightCandidate).includes("status-duration");
            if (leftWindowStatusDuration !== rightWindowStatusDuration) {
                return Number(rightWindowStatusDuration) - Number(leftWindowStatusDuration);
            }
            const hasWindowElementalCriticalSlot = (candidateKey: string, candidate: Candidate) =>
                goal === "windowDps" &&
                expectedEncounterCandidateFamilies(candidate).includes("elemental") &&
                sortedProposals.some((proposal) => {
                    const proposalCandidate = proposal.candidates[0];
                    if (!proposalCandidate || !proposal.replacedModUniqueName ||
                        `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey ||
                        shortlistedReplacementSignatures.has(`${candidateKey}|${proposal.replacedModUniqueName}`)) return false;
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return !!outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("critical");
                });
            const leftWindowElementalCriticalSlot = hasWindowElementalCriticalSlot(left, leftCandidate);
            const rightWindowElementalCriticalSlot = hasWindowElementalCriticalSlot(right, rightCandidate);
            if (leftWindowElementalCriticalSlot !== rightWindowElementalCriticalSlot) {
                return Number(rightWindowElementalCriticalSlot) - Number(leftWindowElementalCriticalSlot);
            }
            const hasWindowWeaponTempoSlot = (candidateKey: string, candidate: Candidate) => {
                if (goal !== "windowDps") return false;
                const candidateFamilies = expectedEncounterCandidateFamilies(candidate);
                if (!candidateFamilies.some((family) => [
                    "elemental", "critical", "base-damage", "multishot", "status-damage", "faction-damage",
                ].includes(family))) return false;
                return sortedProposals.some((proposal) => {
                    const proposalCandidate = proposal.candidates[0];
                    if (!proposalCandidate || !proposal.replacedModUniqueName ||
                        `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey ||
                        shortlistedReplacementSignatures.has(`${candidateKey}|${proposal.replacedModUniqueName}`)) return false;
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return !!outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("weapon-tempo");
                });
            };
            const leftWindowWeaponTempoSlot = hasWindowWeaponTempoSlot(left, leftCandidate);
            const rightWindowWeaponTempoSlot = hasWindowWeaponTempoSlot(right, rightCandidate);
            if (leftWindowWeaponTempoSlot !== rightWindowWeaponTempoSlot) {
                return Number(rightWindowWeaponTempoSlot) - Number(leftWindowWeaponTempoSlot);
            }
            const leftSpecial = candidatesReplacingSpecialDamageEffects.has(left);
            const rightSpecial = candidatesReplacingSpecialDamageEffects.has(right);
            const leftPriority = Number(leftSpecial) * 2 + Number(leftSpecial &&
                expectedEncounterCandidateFamilies(leftCandidate).includes("elemental-heat-direct"));
            const rightPriority = Number(rightSpecial) * 2 + Number(rightSpecial &&
                expectedEncounterCandidateFamilies(rightCandidate).includes("elemental-heat-direct"));
            return rightPriority - leftPriority;
        });
        for (const candidateKey of familySlotCandidateKeys) {
            const slotCandidate = shortlistedCandidates.get(candidateKey);
            if (!slotCandidate) continue;
            const representedOutgoingFamilies = new Set<string>();
            for (const proposal of shortlist) {
                const proposalCandidate = proposal.candidates[0];
                if (!proposalCandidate ||
                    `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey ||
                    !proposal.replacedModUniqueName) continue;
                const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                if (!outgoing) continue;
                for (const family of expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })) {
                    representedOutgoingFamilies.add(family);
                }
            }
            const candidateProposals = sortedProposals.filter((proposal) =>
                proposal.candidates[0] &&
                `${proposal.candidates[0].mod.uniqueName}@${proposal.candidates[0].rank}` === candidateKey,
            );
            const specialEffectProposals = candidateProposals.filter((proposal) => {
                const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                return outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                    .includes("weapon-specific-damage");
            });
            const statusTailProposals = goal === "windowDps" &&
                expectedEncounterCandidateFamilies(slotCandidate).includes("status-damage")
                ? candidateProposals.filter((proposal) => {
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("status-duration");
                })
                : [];
            const windowTempoProposals = goal === "windowDps" &&
                expectedEncounterCandidateFamilies(slotCandidate).some((family) => [
                    "elemental", "critical", "base-damage", "multishot", "status-damage", "faction-damage",
                ].includes(family))
                ? candidateProposals.filter((proposal) => {
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("weapon-tempo");
                })
                : [];
            const elementalCriticalProposals = goal === "windowDps" &&
                expectedEncounterCandidateFamilies(slotCandidate).includes("elemental")
                ? candidateProposals.filter((proposal) => {
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    return outgoing && expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                        .includes("critical");
                })
                : [];
            const prioritizedCandidateProposals = [
                ...specialEffectProposals,
                ...statusTailProposals.filter((proposal) => !specialEffectProposals.includes(proposal)),
                ...elementalCriticalProposals.filter((proposal) =>
                    !specialEffectProposals.includes(proposal) && !statusTailProposals.includes(proposal),
                ),
                ...windowTempoProposals.filter((proposal) =>
                    !specialEffectProposals.includes(proposal) && !statusTailProposals.includes(proposal) &&
                    !elementalCriticalProposals.includes(proposal),
                ),
                ...candidateProposals.filter((proposal) =>
                    !specialEffectProposals.includes(proposal) && !statusTailProposals.includes(proposal) &&
                    !elementalCriticalProposals.includes(proposal) && !windowTempoProposals.includes(proposal),
                ),
            ];
            for (const proposal of prioritizedCandidateProposals) {
                if (familySlotExtras >= ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT) break;
                const proposalCandidate = proposal.candidates[0];
                if (!proposalCandidate || !proposal.replacedModUniqueName ||
                    `${proposalCandidate.mod.uniqueName}@${proposalCandidate.rank}` !== candidateKey) continue;
                const replacementSignature = `${candidateKey}|${proposal.replacedModUniqueName}`;
                if (shortlistedReplacementSignatures.has(replacementSignature)) continue;
                const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                if (!outgoing) continue;
                const newOutgoingFamilies = expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank })
                    .filter((family) => !representedOutgoingFamilies.has(family));
                if (!newOutgoingFamilies.length) continue;
                shortlistedReplacementSignatures.add(replacementSignature);
                shortlist.push(proposal);
                for (const family of newOutgoingFamilies) representedOutgoingFamilies.add(family);
                familySlotExtras++;
            }
            if (familySlotExtras >= ENCOUNTER_FAMILY_SLOT_EXTRA_LIMIT) break;
        }
        let removalProposalsAdded = 0;
        for (const proposal of sortedProposals) {
            if (removalProposalsAdded >= ENCOUNTER_REFINE_REMOVAL_LIMIT || proposal.candidates.length ||
                !proposal.replacedModUniqueName) continue;
            if (!shortlist.includes(proposal)) {
                // Removal alternatives have a separate small budget. Evicting a
                // replacement here can discard a family/slot alternative that
                // the existing exact-TTK regressions rely on.
                if (shortlist.length >= candidateLimit + ENCOUNTER_REFINE_REMOVAL_LIMIT) break;
                shortlist.push(proposal);
            }
            removalProposalsAdded++;
        }
        if (goal === "windowDps" && pass >= ENCOUNTER_WINDOW_DPS_REFINE_PASSES) {
            // Proxy-led search is fast, but can rank the best outgoing slot too
            // low for a strong incoming mod. Finish with exact legal one-mod
            // neighborhoods; repeat after an improving move until the local
            // neighborhood stalls or the explicit latency cap is reached.
            shortlist = sortedProposals;
        }
        if (goal === "timeToKill" && hasMagneticDefenseTargetPool) {
            // Mixed defenses can reward a different ordered pair of pure
            // elements or a critical/status mod replacing an elemental-status
            // mod. Keep the proxy-best legal proposal for each transition.
            const pureElementFamilies = new Set([
                "elemental-heat", "elemental-cold", "elemental-electricity", "elemental-toxin",
            ]);
            const addTransitionFamilyProposals = (
                transitionFor: (incoming: string[], outgoing: string[]) => string | null,
                proposalLimit: number,
                alternativesPerTransition = 1,
            ) => {
                const transitionCounts = new Map<string, number>();
                let added = 0;
                for (const proposal of sortedProposals) {
                    if (added >= proposalLimit) break;
                    const candidate = proposal.candidates[0];
                    const outgoing = existing.find((entry) => entry.mod.uniqueName === proposal.replacedModUniqueName);
                    if (!candidate || !outgoing) continue;
                    const incomingFamilies = expectedEncounterCandidateFamilies(candidate);
                    const outgoingFamilies = expectedEncounterCandidateFamilies({ mod: outgoing.mod, rank: outgoing.rank });
                    const transition = transitionFor(incomingFamilies, outgoingFamilies);
                    if (!transition || (transitionCounts.get(transition) ?? 0) >= alternativesPerTransition) continue;
                    transitionCounts.set(transition, (transitionCounts.get(transition) ?? 0) + 1);
                    if (shortlist.includes(proposal) || deferredTtkFamilyTransitions.includes(proposal)) continue;
                    deferredTtkFamilyTransitions.push(proposal);
                    added++;
                }
            };
            addTransitionFamilyProposals((incoming, outgoing) => {
                const incomingElement = incoming.find((family) => pureElementFamilies.has(family));
                const outgoingElement = outgoing.find((family) => pureElementFamilies.has(family));
                return incomingElement && outgoingElement && incomingElement !== outgoingElement
                    ? `${incomingElement}=>${outgoingElement}`
                    : null;
            }, ENCOUNTER_TTK_PURE_ELEMENT_TRANSITION_LIMIT);
            addTransitionFamilyProposals((incoming, outgoing) => {
                const statusElement = outgoing.find((family) => /^elemental-(?:heat|cold|electricity|toxin)-status$/.test(family));
                return incoming.includes("critical") && statusElement ? `critical=>${statusElement}` : null;
            }, ENCOUNTER_TTK_CRITICAL_STATUS_TRANSITION_LIMIT, ENCOUNTER_TTK_CRITICAL_STATUS_ALTERNATIVES_PER_TRANSITION);
        }
        if (!shortlist.length) break;
        refreshJointArcaneProxies(shortlist, singleCandidateFamilies);

        let best = current;
        let bestProposal: typeof shortlist[number] | null = null;
        let bestProposalArcaneEffect = currentArcaneEffect;
        let rankedCandidateMovesForHighOrder: Array<{ candidate: Candidate; proxyScore: number }> | null = null;
        const passArcaneEffect = currentArcaneEffect;
        let jointArcaneImprovementFound = false;
        const scoreProposal = (proposal: EncounterReplacementProposal) => {
            const jointScore = exactScore(proposal.slots, proposal.ranks, proposal.arcaneEffect);
            if (!opts.optimizeArcane || !opts.arcaneCandidates?.length ||
                JSON.stringify(proposal.arcaneEffect ?? null) === JSON.stringify(passArcaneEffect ?? null)) {
                return { score: jointScore, arcaneEffect: proposal.arcaneEffect };
            }
            const currentArcaneScore = exactScore(proposal.slots, proposal.ranks, passArcaneEffect);
            if (isFiniteObjectiveBetter(goal, jointScore, currentArcaneScore)) {
                jointArcaneImprovementFound = true;
            }
            return isFiniteObjectiveBetter(goal, currentArcaneScore, jointScore)
                ? { score: currentArcaneScore, arcaneEffect: passArcaneEffect }
                : { score: jointScore, arcaneEffect: proposal.arcaneEffect };
        };
        for (const proposal of shortlist) {
            const evaluation = scoreProposal(proposal);
            candidatesEvaluated++;
            if (isFiniteObjectiveBetter(goal, evaluation.score, best)) {
                best = evaluation.score;
                bestProposal = proposal;
                bestProposalArcaneEffect = evaluation.arcaneEffect;
            }
        }
        if (!bestProposal && deferredTtkFamilyTransitions.length) {
            for (const proposal of deferredTtkFamilyTransitions) {
                const evaluation = scoreProposal(proposal);
                candidatesEvaluated++;
                if (isFiniteObjectiveBetter(goal, evaluation.score, best)) {
                    best = evaluation.score;
                    bestProposal = proposal;
                    bestProposalArcaneEffect = evaluation.arcaneEffect;
                }
            }
        }
        // A useful TTK build can require a pair of mutually reinforcing swaps:
        // neither move may win alone, so search pairs after the single-mod
        // neighborhood stalls.
        // A joint Arcane can unlock a one-mod move that otherwise appears to stall;
        // keep the bounded pair neighborhood available when that exact score improves.
        if (!bestProposal || (
            opts.optimizeArcane && opts.arcaneCandidates?.length && candidates.length > 4 && jointArcaneImprovementFound
        )) {
            const candidateMoves = new Map<string, { candidate: Candidate; proxyScore: number }>();
            for (const proposal of sortedProposals) {
                const candidate = proposal.candidates[0];
                if (!candidate) continue;
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                const currentContainsCandidate = existing.some((entry) =>
                    entry.mod.uniqueName === candidate.mod.uniqueName && entry.rank === candidate.rank,
                );
                if (currentContainsCandidate) continue;
                const prior = candidateMoves.get(candidateKey);
                if (!prior || proposal.proxyScore > prior.proxyScore) {
                    candidateMoves.set(candidateKey, { candidate, proxyScore: proposal.proxyScore });
                }
            }
            // A candidate can be illegal as a one-mod replacement because its
            // higher drain exceeds the Forma/capacity limit, yet become legal
            // when the paired replacement removes another expensive mod. Keep
            // such candidates eligible for the bounded pair pool by ranking a
            // capacity-relaxed single-slot proxy; the actual pair placement
            // below still enforces compatibility and exact capacity.
            for (const candidate of candidates) {
                const candidateKey = `${candidate.mod.uniqueName}@${candidate.rank}`;
                if (candidateMoves.has(candidateKey) || existing.some((entry) =>
                    entry.mod.uniqueName === candidate.mod.uniqueName && entry.rank === candidate.rank,
                )) continue;
                let bestProxyScore = Number.NEGATIVE_INFINITY;
                for (const outgoing of existing) {
                    if (lockedSlots[outgoing.index]) continue;
                    const trialSlots = [...slots];
                    const trialRanks = [...ranks];
                    trialSlots[outgoing.index] = candidate.mod;
                    trialRanks[outgoing.index] = candidate.rank;
                    const selectedMods = trialSlots.filter((mod): mod is ModEntry => !!mod);
                    const uniqueNames = selectedMods.map((mod) => mod.uniqueName);
                    const incompatibilityGroups = selectedMods
                        .map((mod) => mod.incompatibilityGroup)
                        .filter(Boolean);
                    if (new Set(uniqueNames).size !== uniqueNames.length ||
                        new Set(incompatibilityGroups).size !== incompatibilityGroups.length) continue;
                    bestProxyScore = Math.max(bestProxyScore, scoreSlots(
                        weapon,
                        trialSlots,
                        trialRanks,
                        goal === "timeToKill" ? "scaling" : goal,
                        targetFaction,
                        currentArcaneEffect,
                        [...preEquippedEffects, ...extraEffects],
                        opts.conditionalState,
                        opts.targetProfileOverride,
                        undefined,
                        opts.meleeStanceCombo,
                    ));
                }
                if (Number.isFinite(bestProxyScore)) {
                    candidateMoves.set(candidateKey, { candidate, proxyScore: bestProxyScore });
                }
            }
            const rankedCandidateMoves = [...candidateMoves.values()]
                .sort((left, right) => right.proxyScore - left.proxyScore);
            rankedCandidateMovesForHighOrder = rankedCandidateMoves;
            const pairCandidatePool: Candidate[] = [];
            const pairCandidateKeys = new Set<string>();
            const hasMagneticDefenseTargetPool = hasMagneticDefensePool(targetFaction, opts.targetProfileOverride);
            const preserveFactionElementalPair = goal === "windowDps" && hasMagneticDefenseTargetPool;
            const pairCandidatePoolLimit = preserveFactionElementalPair
                ? ENCOUNTER_WINDOW_DPS_PAIR_CANDIDATE_POOL_LIMIT
                : ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT;
            const pairRefineCandidateLimit = preserveFactionElementalPair
                ? ENCOUNTER_WINDOW_DPS_PAIR_REFINE_CANDIDATE_LIMIT
                : ENCOUNTER_PAIR_REFINE_CANDIDATE_LIMIT;
            const addPairCandidate = (entry: { candidate: Candidate }) => {
                const key = `${entry.candidate.mod.uniqueName}@${entry.candidate.rank}`;
                if (pairCandidateKeys.has(key) || pairCandidatePool.length >= pairCandidatePoolLimit) return;
                pairCandidateKeys.add(key);
                pairCandidatePool.push(entry.candidate);
            };
            const familyOrder = [
                ...(preserveFactionElementalPair ? ["elemental-magnetic"] : []),
                "status-damage", "status-duration", "critical", "base-damage", "faction-damage",
                "multishot", "reload-fire-rate", "fire-rate", "melee-attack-speed", "weapon-tempo",
                "tempo-damage-tradeoff", "elemental-cold-status", "elemental-toxin-status",
                "elemental-heat-status", "elemental-electricity-status", "elemental-cold", "elemental-toxin",
                "elemental-heat", "elemental-electricity", "elemental", "status", "other",
            ];
            const addTopCandidatesForFamily = (family: string, limit: number) => {
                let addedForFamily = 0;
                for (const entry of rankedCandidateMoves) {
                    if (addedForFamily >= limit || pairCandidatePool.length >= pairCandidatePoolLimit) break;
                    if (!expectedEncounterCandidateFamilies(entry.candidate).includes(family)) continue;
                    const key = `${entry.candidate.mod.uniqueName}@${entry.candidate.rank}`;
                    if (pairCandidateKeys.has(key)) continue;
                    const previousPoolLength = pairCandidatePool.length;
                    addPairCandidate(entry);
                    if (pairCandidatePool.length > previousPoolLength) addedForFamily++;
                }
            };
            // A two-out/two-in improvement may need two different stat families.
            // Taking two candidates from each early elemental family filled the
            // small pool before status duration, status damage, and critical
            // candidates could participate. Round-robin one per family first,
            // then use remaining slots for second choices. The pool-target
            // window path keeps one extra candidate for complementary
            // multishot interactions.
            const firstRoundLimit = preserveFactionElementalPair
                ? ENCOUNTER_WINDOW_DPS_PAIR_FIRST_ROUND_LIMIT
                : pairCandidatePoolLimit;
            for (const family of familyOrder) {
                if (pairCandidatePool.length >= firstRoundLimit) break;
                addTopCandidatesForFamily(family, 1);
            }
            if (preserveFactionElementalPair) {
                // Reserve a second multishot candidate for pool-target pair
                // swaps; the best proxy candidate can lose once paired with
                // critical chance and a base-damage slot is removed.
                addTopCandidatesForFamily("multishot", 1);
                // Keep a candidate for any primary-element Status Chance
                // family missing from the first pass. A bounded exact pair
                // check can then combine it with multishot when two installed
                // elemental mods underperform on a Shield/Overguard pool.
                for (const family of [
                    "elemental-heat-status", "elemental-cold-status",
                    "elemental-electricity-status", "elemental-toxin-status",
                ]) {
                    if (pairCandidatePool.some((candidate) =>
                        expectedEncounterCandidateFamilies(candidate).includes(family))) continue;
                    addTopCandidatesForFamily(family, 1);
                }
                // Some complementary pairs use a candidate that combines
                // critical chance and fire rate plus a separate fire-rate mod.
                // Keep both candidates eligible even if the one-per-family
                // first round filled before reaching their second choices.
                const criticalFireRateCandidate = rankedCandidateMoves.find((entry) => {
                    const families = expectedEncounterCandidateFamilies(entry.candidate);
                    return families.includes("critical") && families.includes("fire-rate");
                });
                const separateFireRateCandidate = rankedCandidateMoves.find((entry) => {
                    const families = expectedEncounterCandidateFamilies(entry.candidate);
                    return families.includes("fire-rate") && !families.includes("critical");
                });
                if (criticalFireRateCandidate) addPairCandidate(criticalFireRateCandidate);
                if (separateFireRateCandidate) addPairCandidate(separateFireRateCandidate);
            }
            const rankedSecondChoiceFamilies = familyOrder
                .map((family, index) => {
                    const nextCandidate = rankedCandidateMoves.find((entry) => {
                        const key = `${entry.candidate.mod.uniqueName}@${entry.candidate.rank}`;
                        return !pairCandidateKeys.has(key) &&
                            expectedEncounterCandidateFamilies(entry.candidate).includes(family);
                    });
                    return { family, index, proxyScore: nextCandidate?.proxyScore ?? Number.NEGATIVE_INFINITY };
                })
                .sort((left, right) => right.proxyScore - left.proxyScore || left.index - right.index)
                .map((entry) => entry.family);
            const secondChoiceFamilyOrder = preserveFactionElementalPair
                ? [
                    "faction-damage",
                    "base-damage",
                    ...rankedSecondChoiceFamilies.filter((family) =>
                        family !== "faction-damage" && family !== "base-damage",
                    ),
                ]
                : rankedSecondChoiceFamilies;
            for (const family of secondChoiceFamilyOrder) {
                addTopCandidatesForFamily(family, Math.max(0, ENCOUNTER_PAIR_CANDIDATES_PER_FAMILY - 1));
            }
            for (const entry of rankedCandidateMoves) {
                if (pairCandidatePool.length >= pairCandidatePoolLimit) break;
                addPairCandidate(entry);
            }
            if (pairCandidatePool.length >= 2) {
                const mutableSlots = slots.flatMap((mod, index) => lockedSlots[index]
                    ? []
                    : [{ index, mod, rank: ranks[index] ?? (mod?.fusionLimit ?? 0) }],
                );
                const pairProposals = new Map<string, EncounterReplacementProposal>();
                const pairTrialSignatures = new Set<string>();
                for (let leftSlot = 0; leftSlot < mutableSlots.length; leftSlot++) {
                    for (let rightSlot = leftSlot + 1; rightSlot < mutableSlots.length; rightSlot++) {
                        for (let leftCandidate = 0; leftCandidate < pairCandidatePool.length; leftCandidate++) {
                            for (let rightCandidate = leftCandidate + 1; rightCandidate < pairCandidatePool.length; rightCandidate++) {
                                const incoming = [pairCandidatePool[leftCandidate], pairCandidatePool[rightCandidate]];
                                const trialSlots = [...slots];
                                const trialRanks = [...ranks];
                                trialSlots[mutableSlots[leftSlot].index] = incoming[0].mod;
                                trialRanks[mutableSlots[leftSlot].index] = incoming[0].rank;
                                trialSlots[mutableSlots[rightSlot].index] = incoming[1].mod;
                                trialRanks[mutableSlots[rightSlot].index] = incoming[1].rank;
                                const selectedMods = trialSlots.filter((mod): mod is ModEntry => !!mod);
                                const uniqueNames = selectedMods.map((mod) => mod.uniqueName);
                                const incompatibilityGroups = selectedMods
                                    .map((mod) => mod.incompatibilityGroup)
                                    .filter(Boolean);
                                if (new Set(uniqueNames).size !== uniqueNames.length ||
                                    new Set(incompatibilityGroups).size !== incompatibilityGroups.length) continue;
                                const trialSignature = getBeamStateSignature(trialSlots, trialRanks, true);
                                if (pairTrialSignatures.has(trialSignature)) continue;
                                pairTrialSignatures.add(trialSignature);

                                const selectedRanks = trialSlots.flatMap((mod, index) => mod
                                    ? [trialRanks[index] ?? mod.fusionLimit]
                                    : [],
                                );
                                const assigned = assignModsToSlots(
                                    selectedMods,
                                    selectedRanks,
                                    assignmentPolarities,
                                    slots.length,
                                    allowForma,
                                    opts.maxFormaCount,
                                );
                                const trialPolarities = allowForma
                                    ? minimizePolaritiesByCapacity(
                                        defaultPolarities,
                                        assigned.slotMods,
                                        assigned.slotRanks,
                                        capacityConfig,
                                        capacitySlots,
                                        undefined,
                                        opts.maxFormaCount,
                                        opts.lockedSlotMask ?? [],
                                    ).mainPolarities
                                    : assigned.resultPolarities;
                                if (capacityConfig && !fitsCapacity(
                                    assigned.slotMods,
                                    assigned.slotRanks,
                                    capacityConfig,
                                    trialPolarities,
                                    capacitySlots,
                                )) continue;

                                const signature = getBeamStateSignature(
                                    assigned.slotMods,
                                    assigned.slotRanks,
                                    true,
                                );
                                if (pairProposals.has(signature)) continue;
                                pairProposals.set(signature, {
                                    slots: assigned.slotMods,
                                    ranks: assigned.slotRanks,
                                    polarities: trialPolarities,
                                    arcaneEffect: currentArcaneEffect,
                                    proxyScore: scoreSlots(
                                        weapon,
                                        assigned.slotMods,
                                        assigned.slotRanks,
                                        goal === "timeToKill" ? "scaling" : goal,
                                        targetFaction,
                                        currentArcaneEffect,
                                        [...preEquippedEffects, ...extraEffects],
                                        opts.conditionalState,
                                        opts.targetProfileOverride,
                                        undefined,
                                        opts.meleeStanceCombo,
                                    ),
                                    elementTheme: expectedEncounterElementTheme(weapon, assigned.slotMods, assigned.slotRanks),
                                    elementTransition: "",
                                    candidates: incoming,
                                });
                            }
                        }
                    }
                }

                const sortedPairProposals = [...pairProposals.values()]
                    .sort((left, right) => right.proxyScore - left.proxyScore);
                const incomingPairSignature = (proposal: EncounterReplacementProposal) => proposal.candidates
                    .map((candidate) => `${candidate.mod.uniqueName}@${candidate.rank}`)
                    .sort()
                    .join("::");
                const pairFamilySignature = (proposal: EncounterReplacementProposal) => {
                    const incomingFamilies = proposal.candidates
                        .map((candidate) => expectedEncounterCandidateFamilies(candidate).sort().join("+"))
                        .sort()
                        .join("::");
                    const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                    const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                        ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit }).sort().join("+")]
                        : [],
                    ).sort().join("::");
                    return `${incomingFamilies}=>${outgoingFamilies}`;
                };
                const proposalGroups = new Map<string, EncounterReplacementProposal[]>();
                for (const proposal of sortedPairProposals) {
                    const key = incomingPairSignature(proposal);
                    const group = proposalGroups.get(key) ?? [];
                    group.push(proposal);
                    proposalGroups.set(key, group);
                }
                const pairShortlist = sortedPairProposals.slice(0, ENCOUNTER_REFINE_PROXY_SHORTLIST);
                // Preserve an outgoing-slot alternative for the strongest incoming
                // pairs. One incoming pair can have very different finite damage after
                // replacing different installed mods. Keeping only its proxy-best slot
                // pairing misses coordinated element/tempo swaps around nonlinear
                // status thresholds.
                for (const group of [...proposalGroups.values()].slice(0, ENCOUNTER_PAIR_INCOMING_VARIANT_GROUP_LIMIT)) {
                    if (pairShortlist.length >= ENCOUNTER_PAIR_BASE_REFINE_CANDIDATE_LIMIT) break;
                    const primary = group.find((proposal) => pairShortlist.includes(proposal)) ?? group[0];
                    if (!primary) continue;
                    if (!pairShortlist.includes(primary)) pairShortlist.push(primary);
                    const primaryFamily = pairFamilySignature(primary);
                    const alternative = group.find((proposal) => proposal.elementTheme !== primary.elementTheme) ??
                        group.find((proposal) => pairFamilySignature(proposal) !== primaryFamily);
                    if (alternative && !pairShortlist.includes(alternative) &&
                        pairShortlist.length < ENCOUNTER_PAIR_BASE_REFINE_CANDIDATE_LIMIT) {
                        pairShortlist.push(alternative);
                    }
                }
                if (goal === "timeToKill") {
                    // Preserve a coordinated elemental-status plus fire-rate
                    // tradeoff even when other incoming pairs have a stronger
                    // sustained proxy. Its exact value can depend on the target's
                    // status tail and per-shot damage after both outgoing slots are
                    // chosen, so family diversity alone may collapse it into a
                    // proxy-equivalent pair.
                    const elementalStatusTempoPair = sortedPairProposals.find((proposal) => {
                        const families = proposal.candidates.map(expectedEncounterCandidateFamilies);
                        const hasElementalStatus = families.some((candidateFamilies) => candidateFamilies.some((family) =>
                            family.startsWith("elemental-") && family.endsWith("-status"),
                        ));
                        const hasTempoTradeoff = families.some((candidateFamilies) =>
                            candidateFamilies.includes("tempo-damage-tradeoff"),
                        );
                        return hasElementalStatus && hasTempoTradeoff;
                    });
                    if (elementalStatusTempoPair && !pairShortlist.includes(elementalStatusTempoPair) &&
                        pairShortlist.length < pairRefineCandidateLimit + ENCOUNTER_PAIR_ELEMENTAL_STATUS_TEMPO_RESERVE) {
                        pairShortlist.push(elementalStatusTempoPair);
                    }

                    if (hasMagneticDefenseTargetPool) {
                        // Mixed-defense TTK can reward a critical-damage upgrade
                        // paired with a status-capable element while replacing
                        // two installed elemental mods. Preserve a bounded set
                        // of distinct outgoing element/status mixes because the
                        // scaling proxy can underrank the exact finite result.
                        const elementalStatusCriticalPairs = new Set<string>();
                        let elementalStatusCriticalPairsAdded = 0;
                        for (const proposal of sortedPairProposals) {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (!proposal.candidates.some(hasExpectedEncounterCriticalDamage)) continue;
                            const incomingElementalStatusFamilies = incomingFamilies.flatMap((families) =>
                                families.filter((family) => /^elemental-(?:heat|cold|electricity|toxin)-status$/.test(family)),
                            );
                            if (incomingElementalStatusFamilies.length === 0) continue;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })]
                                : [],
                            );
                            const outgoingElementalCount = outgoingFamilies.filter((families) =>
                                families.some((family) => family === "elemental" || family.startsWith("elemental-")),
                            ).length;
                            const outgoingElementalStatusFamilies = outgoingFamilies.flatMap((families) =>
                                families.filter((family) => /^elemental-(?:heat|cold|electricity|toxin)-status$/.test(family)),
                            );
                            if (outgoingElementalCount < 2 || outgoingElementalStatusFamilies.length === 0) continue;
                            const signature = [
                                incomingPairSignature(proposal),
                                [...incomingElementalStatusFamilies].sort().join("+"),
                                [...outgoingElementalStatusFamilies].sort().join("+"),
                                outgoingFamilies.flatMap((families) => families.filter((family) => family === "elemental" ||
                                    /^elemental-(?:heat|cold|electricity|toxin)$/.test(family))).sort().join("+"),
                            ].join("=>");
                            if (elementalStatusCriticalPairs.has(signature) || pairShortlist.includes(proposal)) continue;
                            elementalStatusCriticalPairs.add(signature);
                            if (pairShortlist.length >= pairRefineCandidateLimit +
                                ENCOUNTER_PAIR_ELEMENTAL_STATUS_TEMPO_RESERVE +
                                ENCOUNTER_PAIR_TTK_ELEMENTAL_STATUS_CRITICAL_RESERVE) break;
                            pairShortlist.push(proposal);
                            elementalStatusCriticalPairsAdded++;
                            if (elementalStatusCriticalPairsAdded >= ENCOUNTER_PAIR_TTK_ELEMENTAL_STATUS_CRITICAL_RESERVE) break;
                        }
                    }
                }
                if (goal === "windowDps") {
                    // The sustained proxy undervalues status-damage plus
                    // status-duration pairs relative to the strict damage window
                    // objective. Reserve exact-score slots for those complementary
                    // families before generic pair diversity fills the shortlist.
                    const alreadyRepresentedPairs = new Set(pairShortlist.map(incomingPairSignature));
                    let statusTailPairsAdded = 0;
                    for (const proposal of sortedPairProposals) {
                        if (statusTailPairsAdded >= ENCOUNTER_PAIR_STATUS_TAIL_RESERVE ||
                            pairShortlist.length >= pairRefineCandidateLimit) break;
                        const families = proposal.candidates.map(expectedEncounterCandidateFamilies);
                        if (!families.some((entry) => entry.includes("status-damage")) ||
                            !families.some((entry) => entry.includes("status-duration"))) continue;
                        const signature = incomingPairSignature(proposal);
                        if (alreadyRepresentedPairs.has(signature)) continue;
                        const primary = (proposalGroups.get(signature) ?? [proposal])[0];
                        if (!primary || pairShortlist.includes(primary)) continue;
                        pairShortlist.push(primary);
                        alreadyRepresentedPairs.add(signature);
                        statusTailPairsAdded++;
                    }

                    if (preserveFactionElementalPair) {
                        // A strict window can reward status-damage and critical
                        // chance together even when the sustained proxy prefers
                        // keeping elemental slots. Preserve outgoing element ×
                        // faction/base-damage transitions separately: a single
                        // proxy-best pair can otherwise hide a better outgoing
                        // slot choice from the strict-window scorer.
                        const statusCriticalElementalPairs: EncounterReplacementProposal[] = [];
                        const statusCriticalPairMatchesOutgoing = (
                            proposal: EncounterReplacementProposal,
                            elementalFamily?: string,
                            complementaryFamily?: string,
                        ) => {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (!incomingFamilies.some((families) => families.includes("status-damage")) ||
                                !incomingFamilies.some((families) => families.includes("critical"))) return false;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod &&
                                !retainedNames.has(mod.uniqueName)
                                ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })]
                                : [],
                            );
                            const outgoingElementalIndex = outgoingFamilies.findIndex((families) =>
                                elementalFamily
                                    ? families.includes(elementalFamily)
                                    : families.includes("elemental"),
                            );
                            if (outgoingElementalIndex < 0) return false;
                            return outgoingFamilies.some((families, index) => index !== outgoingElementalIndex &&
                                (complementaryFamily
                                    ? families.includes(complementaryFamily)
                                    : families.some((family) => [
                                        "base-damage", "faction-damage", "critical", "multishot",
                                    ].includes(family))),
                            );
                        };
                        const statusCriticalPairReplacesTwoElementals = (proposal: EncounterReplacementProposal) => {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (!incomingFamilies.some((families) => families.includes("status-damage")) ||
                                !incomingFamilies.some((families) => families.includes("critical"))) return false;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingElementalCount = slots.filter((mod, index) => mod &&
                                !retainedNames.has(mod.uniqueName) &&
                                expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                                    .includes("elemental"),
                            ).length;
                            return outgoingElementalCount >= 2;
                        };
                        const addStatusCriticalElementalPair = (proposal: EncounterReplacementProposal | undefined) => {
                            if (!proposal || statusCriticalElementalPairs.includes(proposal) ||
                                pairShortlist.includes(proposal) ||
                                statusCriticalElementalPairs.length >= ENCOUNTER_PAIR_STATUS_CRITICAL_ELEMENTAL_RESERVE) return;
                            statusCriticalElementalPairs.push(proposal);
                        };
                        for (const elementalFamily of [
                            "elemental-heat", "elemental-cold", "elemental-electricity",
                            "elemental-toxin", "elemental-magnetic",
                        ]) {
                            for (const complementaryFamily of ["faction-damage", "base-damage"]) {
                                addStatusCriticalElementalPair(sortedPairProposals.find((proposal) =>
                                    statusCriticalPairMatchesOutgoing(proposal, elementalFamily, complementaryFamily),
                                ));
                            }
                        }
                        // Retain the earlier two-element transition and other
                        // direct-damage pair shapes in the remaining bounded
                        // reserve after the higher-priority faction/base cases.
                        for (const proposal of sortedPairProposals) {
                            if (statusCriticalElementalPairs.length >= ENCOUNTER_PAIR_STATUS_CRITICAL_ELEMENTAL_RESERVE) break;
                            if (statusCriticalPairMatchesOutgoing(proposal) ||
                                statusCriticalPairReplacesTwoElementals(proposal)) {
                                addStatusCriticalElementalPair(proposal);
                            }
                        }
                        for (const proposal of statusCriticalElementalPairs) {
                            if (pairShortlist.length >= pairRefineCandidateLimit) break;
                            pairShortlist.push(proposal);
                        }

                        // Elemental status chance plus base damage can beat an
                        // elemental + critical pair when a shielded target pool
                        // changes the value of those effects over the window.
                        const elementalStatusBaseCriticalPair = sortedPairProposals.find((proposal) => {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            const hasElementalStatus = incomingFamilies.some((families) => families.some((family) =>
                                family.startsWith("elemental-") && family.endsWith("-status"),
                            ));
                            if (!hasElementalStatus || !incomingFamilies.some((families) => families.includes("base-damage"))) {
                                return false;
                            }
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })]
                                : [],
                            );
                            const elementalOut = outgoingFamilies.findIndex((families) => families.includes("elemental"));
                            return elementalOut >= 0 && outgoingFamilies.some((families, index) =>
                                index !== elementalOut && families.includes("critical"),
                            );
                        });
                        if (elementalStatusBaseCriticalPair && !pairShortlist.includes(elementalStatusBaseCriticalPair) &&
                            pairShortlist.length < pairRefineCandidateLimit) {
                            pairShortlist.push(elementalStatusBaseCriticalPair);
                        }

                        // Critical/fire-rate pairs can replace a faction bonus
                        // plus an existing tempo mod under the strict window's
                        // finite attack count. Preserve a small number of
                        // distinct incoming pairs because proxy-equivalent
                        // families can have different exact window scores.
                        const criticalFireRateFactionPairs: EncounterReplacementProposal[] = [];
                        const criticalFireRateIncomingPairs = new Set<string>();
                        for (const proposal of sortedPairProposals) {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (!incomingFamilies.some((families) => families.includes("critical")) ||
                                !incomingFamilies.some((families) => families.includes("fire-rate"))) continue;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })]
                                : [],
                            );
                            if (!outgoingFamilies.some((families) => families.includes("faction-damage")) ||
                                !outgoingFamilies.some((families) => families.includes("fire-rate"))) continue;
                            const incomingSignature = incomingPairSignature(proposal);
                            if (criticalFireRateIncomingPairs.has(incomingSignature)) continue;
                            criticalFireRateIncomingPairs.add(incomingSignature);
                            criticalFireRateFactionPairs.push(proposal);
                            if (criticalFireRateFactionPairs.length >= ENCOUNTER_PAIR_CRITICAL_FIRE_RATE_FACTION_RESERVE) break;
                        }
                        for (const proposal of criticalFireRateFactionPairs) {
                            if (pairShortlist.length >= pairRefineCandidateLimit) break;
                            if (!pairShortlist.includes(proposal)) pairShortlist.push(proposal);
                        }
                    }

                    // Faction and critical bonuses can combine into a strong
                    // direct-damage pair while replacing an installed faction
                    // mod and additive damage mod. Preserve one such family
                    // transition for exact scoring even when the sustained
                    // proxy ranks other incoming pairs first.
                    const factionCriticalBasePair = sortedPairProposals.find((proposal) => {
                        const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                        if (!incomingFamilies.some((families) => families.includes("faction-damage")) ||
                            !incomingFamilies.some((families) => families.includes("critical"))) return false;
                        const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                        const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                            ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                            : [],
                        );
                        return outgoingFamilies.includes("faction-damage") && outgoingFamilies.includes("base-damage");
                    });
                    if (factionCriticalBasePair && !pairShortlist.includes(factionCriticalBasePair) &&
                        pairShortlist.length < pairRefineCandidateLimit) {
                        pairShortlist.push(factionCriticalBasePair);
                    }

                    if (preserveFactionElementalPair) {
                        // Preserve a separate faction-damage + Status Chance
                        // transition for finite pool scoring. The sustained
                        // proxy can rank this below elemental/status pairs even
                        // when its exact five-second status pressure is better.
                        // Prefer the family-diverse outgoing shape that trades
                        // critical, elemental, and fire-rate effects together;
                        // otherwise fall back to the proxy-leading status pair.
                        const isFactionStatusChancePair = (proposal: EncounterReplacementProposal) => {
                            const hasFactionCandidate = proposal.candidates.some((candidate) =>
                                expectedEncounterCandidateFamilies(candidate).includes("faction-damage"),
                            );
                            const hasDistinctStatusChanceCandidate = proposal.candidates.some((candidate) =>
                                !expectedEncounterCandidateFamilies(candidate).some((family) =>
                                    family === "faction-damage" || family === "elemental",
                                ) && hasExpectedEncounterStatusChance(candidate),
                            );
                            return hasFactionCandidate && hasDistinctStatusChanceCandidate;
                        };
                        const factionStatusCriticalElementTempoPair = sortedPairProposals.find((proposal) => {
                            if (!isFactionStatusChancePair(proposal)) return false;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                                : [],
                            );
                            return outgoingFamilies.includes("critical") &&
                                outgoingFamilies.includes("elemental") && outgoingFamilies.includes("fire-rate");
                        });
                        const factionStatusChancePair = factionStatusCriticalElementTempoPair ??
                            sortedPairProposals.find(isFactionStatusChancePair);
                        if (factionStatusChancePair && !pairShortlist.includes(factionStatusChancePair) &&
                            pairShortlist.length < pairRefineCandidateLimit) {
                            pairShortlist.push(factionStatusChancePair);
                        }
                    }

                    if (preserveFactionElementalPair) {
                        // Magnetic plus heat/status can beat proxy-leading pairs
                        // against Shield or Overguard pools. Keep one exact
                        // candidate for this elemental transition before the
                        // faction/element-status reserve fills the final slot.
                        const magneticHeatStatusPair = sortedPairProposals.find((proposal) => {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            return incomingFamilies.some((families) => families.includes("elemental-magnetic")) &&
                                incomingFamilies.some((families) => families.some((family) =>
                                    family === "elemental-heat" || family === "elemental-heat-status" || family === "elemental-heat-direct",
                                ));
                        });
                        if (magneticHeatStatusPair && !pairShortlist.includes(magneticHeatStatusPair) &&
                            pairShortlist.length < pairRefineCandidateLimit) {
                            pairShortlist.push(magneticHeatStatusPair);
                        }
                    }

                    // Shield-heavy exact windows can reward a faction + elemental
                    // status pair while replacing both a critical and an element
                    // mod. Keep one such cross-family slot combination beyond the
                    // established base and status-tail pair budgets.
                    if (preserveFactionElementalPair) {
                        const secondaryFactionCandidate = rankedCandidateMoves
                            .filter((entry) => expectedEncounterCandidateFamilies(entry.candidate).includes("faction-damage"))[1];
                        const secondaryFactionCandidateKey = secondaryFactionCandidate
                            ? `${secondaryFactionCandidate.candidate.mod.uniqueName}@${secondaryFactionCandidate.candidate.rank}`
                            : null;
                        const factionElementalStatusPair = sortedPairProposals.find((proposal) => {
                            if (pairShortlist.includes(proposal)) return false;
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            const includesSecondaryFaction = !!secondaryFactionCandidateKey && proposal.candidates.some((candidate) =>
                                `${candidate.mod.uniqueName}@${candidate.rank}` === secondaryFactionCandidateKey,
                            );
                            if (!includesSecondaryFaction ||
                                !incomingFamilies.some((families, index) =>
                                    index !== proposal.candidates.findIndex((candidate) =>
                                        `${candidate.mod.uniqueName}@${candidate.rank}` === secondaryFactionCandidateKey,
                                    ) && families.some((family) => family.startsWith("elemental-") && family.endsWith("-status")),
                                )) return false;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                                : [],
                            );
                            return outgoingFamilies.includes("critical") && outgoingFamilies.includes("elemental");
                        });
                        if (factionElementalStatusPair && pairShortlist.length < pairRefineCandidateLimit) {
                            pairShortlist.push(factionElementalStatusPair);
                        }

                        // Critical upgrades can pair well against an installed
                        // multishot mod and elemental status mod even when their
                        // sustained proxy is weak. Preserve the best candidate
                        // for each primary elemental status family so a proxy
                        // winner for one element cannot crowd out the others.
                        const criticalMultishotElementalStatusPairs = new Map<string, EncounterReplacementProposal>();
                        for (const proposal of sortedPairProposals) {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (incomingFamilies.length !== 2 || !incomingFamilies.every((families) => families.includes("critical"))) {
                                continue;
                            }
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })]
                                : [],
                            );
                            const multishotIndex = outgoingFamilies.findIndex((families) => families.includes("multishot"));
                            if (multishotIndex < 0) continue;
                            for (let index = 0; index < outgoingFamilies.length; index++) {
                                if (index === multishotIndex) continue;
                                const statusFamily = outgoingFamilies[index].find((family) =>
                                    family.startsWith("elemental-") && family.endsWith("-status"),
                                );
                                if (!statusFamily || criticalMultishotElementalStatusPairs.has(statusFamily)) continue;
                                criticalMultishotElementalStatusPairs.set(statusFamily, proposal);
                            }
                            if (criticalMultishotElementalStatusPairs.size >= ENCOUNTER_PAIR_CRITICAL_MULTISHOT_ELEMENTAL_STATUS_RESERVE) {
                                break;
                            }
                        }
                        for (const proposal of criticalMultishotElementalStatusPairs.values()) {
                            if (pairShortlist.length >= pairRefineCandidateLimit) break;
                            if (!pairShortlist.includes(proposal)) pairShortlist.push(proposal);
                        }

                        if (preserveFactionElementalPair) {
                            // On shielded pools, preserve the coordinated
                            // elemental-status plus multishot transition when
                            // it replaces two installed elemental mods. The
                            // sustained proxy can underrank this pair even
                            // though its exact finite-window score improves.
                            const multishotElementalStatusPairs = new Map<string, EncounterReplacementProposal>();
                            for (const proposal of sortedPairProposals) {
                                const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                                if (incomingFamilies.length !== 2) continue;
                                const multishotIndex = incomingFamilies.findIndex((families) => families.includes("multishot"));
                                if (multishotIndex < 0) continue;
                                const statusFamilies = incomingFamilies[1 - multishotIndex]?.filter((family) =>
                                    family.startsWith("elemental-") && family.endsWith("-status"),
                                ) ?? [];
                                if (statusFamilies.length === 0) continue;
                                const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                                const outgoingElementalFamilies = slots.flatMap((mod, index) => mod &&
                                    !retainedNames.has(mod.uniqueName)
                                    ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                                        .filter((family) => /^elemental-(?:heat|cold|electricity|toxin|magnetic|viral|corrosive|radiation|blast|gas|void|tau)$/.test(family))
                                    : [],
                                ).sort();
                                if (outgoingElementalFamilies.length < 2) continue;
                                for (const statusFamily of statusFamilies) {
                                    const key = [
                                        proposal.candidates[multishotIndex]?.mod.uniqueName ?? "",
                                        statusFamily,
                                        outgoingElementalFamilies.join("+"),
                                    ].join("|");
                                    if (!multishotElementalStatusPairs.has(key)) {
                                        multishotElementalStatusPairs.set(key, proposal);
                                    }
                                }
                                if (multishotElementalStatusPairs.size >= ENCOUNTER_PAIR_MULTISHOT_ELEMENTAL_STATUS_RESERVE) {
                                    break;
                                }
                            }
                            for (const proposal of multishotElementalStatusPairs.values()) {
                                if (pairShortlist.length >= pairRefineCandidateLimit) break;
                                if (!pairShortlist.includes(proposal)) pairShortlist.push(proposal);
                            }
                        }
                    }
                }
                if (goal === "windowDps") {
                    // Proxy-equivalent mods can interact with slot capacity and
                    // exact five-second event counts. Preserve a few legal pairs
                    // whose incoming and outgoing effect-family multisets match;
                    // broad cross-family reserves otherwise crowd out these
                    // same-family substitutions before exact scoring.
                    const representedSameFamilyPairs = new Set(pairShortlist.map(pairFamilySignature));
                    let sameFamilyPairsAdded = 0;
                    for (const proposal of sortedPairProposals) {
                        if (sameFamilyPairsAdded >= WINDOW_DPS_SAME_FAMILY_PAIR_RESERVE ||
                            pairShortlist.length >= pairRefineCandidateLimit) break;
                        const incomingFamilies = proposal.candidates
                            .map((candidate) => expectedEncounterCandidateFamilies(candidate).sort().join("+"))
                            .sort();
                        const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                        const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                            ? [expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit }).sort().join("+")]
                            : [],
                        ).sort();
                        if (incomingFamilies.join("::") !== outgoingFamilies.join("::")) continue;
                        const signature = pairFamilySignature(proposal);
                        if (representedSameFamilyPairs.has(signature) || pairShortlist.includes(proposal)) continue;
                        representedSameFamilyPairs.add(signature);
                        pairShortlist.push(proposal);
                        sameFamilyPairsAdded++;
                    }

                    if (preserveFactionElementalPair) {
                        // On pool targets, preserving multishot while replacing
                        // an additive-damage slot with a critical-chance slot
                        // can improve the capped finite window even when the
                        // sustained proxy prefers the installed base damage.
                        const criticalMultishotBasePair = sortedPairProposals.find((proposal) => {
                            const incomingFamilies = proposal.candidates.map(expectedEncounterCandidateFamilies);
                            if (!incomingFamilies.some((families) => families.includes("critical")) ||
                                !incomingFamilies.some((families) => families.includes("multishot"))) return false;
                            const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                            const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                                ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                                : [],
                            );
                            return outgoingFamilies.includes("multishot") && outgoingFamilies.includes("base-damage");
                        });
                        if (criticalMultishotBasePair && !pairShortlist.includes(criticalMultishotBasePair) &&
                            pairShortlist.length < pairRefineCandidateLimit) {
                            pairShortlist.push(criticalMultishotBasePair);
                        }

                    }
                }
                const pairThemes = new Set(pairShortlist.map((proposal) => proposal.elementTheme));
                const pairFamilies = new Set(pairShortlist.map(pairFamilySignature));
                // Reserve distinct incoming-effect mixes before adding more
                // elemental themes. Theme diversity can otherwise consume the
                // whole exact-score budget before a low-proxy tempo/element pair
                // reaches finite-TTK scoring.
                for (const proposal of sortedPairProposals) {
                    if (pairShortlist.length >= pairRefineCandidateLimit) break;
                    const family = pairFamilySignature(proposal);
                    if (!family || pairFamilies.has(family)) continue;
                    pairFamilies.add(family);
                    pairShortlist.push(proposal);
                }
                for (const proposal of sortedPairProposals) {
                    if (pairShortlist.length >= pairRefineCandidateLimit) break;
                    if (!proposal.elementTheme || pairThemes.has(proposal.elementTheme)) continue;
                    pairThemes.add(proposal.elementTheme);
                    pairShortlist.push(proposal);
                }
                if (pairShortlist.length < pairRefineCandidateLimit) {
                    const included = new Set(pairShortlist);
                    for (const proposal of sortedPairProposals) {
                        if (pairShortlist.length >= pairRefineCandidateLimit) break;
                        if (included.has(proposal)) continue;
                        included.add(proposal);
                        pairShortlist.push(proposal);
                    }
                }
                refreshJointArcaneProxies(pairShortlist, singleCandidateFamilies);
                for (const proposal of pairShortlist) {
                    const evaluation = scoreProposal(proposal);
                    candidatesEvaluated++;
                    if (isFiniteObjectiveBetter(goal, evaluation.score, best)) {
                        best = evaluation.score;
                        bestProposal = proposal;
                        bestProposalArcaneEffect = evaluation.arcaneEffect;
                    }
                }
            }
        }
        if (!bestProposal && isFiniteEncounterGoal(goal)) {
            // A full slot can be a poor use of capacity when the best finite
            // build is one fewer mod at a higher rank. Removing the low-value
            // slot and ranking up an installed mod is a joint move: neither
            // half has to improve the score on its own, so single-mod
            // refinement cannot discover it.
            const rankReallocationProposals = new Map<string, EncounterReplacementProposal>();
            const currentEntries = slots.flatMap((mod, index) => mod
                ? [{ mod, rank: ranks[index] ?? mod.fusionLimit, index }]
                : [],
            );
            const upgradesByMod = new Map<string, Candidate[]>();
            for (const entry of currentEntries) {
                for (const candidate of candidates) {
                    if (candidate.mod.uniqueName !== entry.mod.uniqueName || candidate.rank <= entry.rank) continue;
                    const upgrades = upgradesByMod.get(entry.mod.uniqueName) ?? [];
                    upgrades.push(candidate);
                    upgradesByMod.set(entry.mod.uniqueName, upgrades);
                }
            }

            for (const outgoing of currentEntries) {
                if (lockedSlots[outgoing.index]) continue;
                for (const upgradeEntry of currentEntries) {
                    if (upgradeEntry.index === outgoing.index || lockedSlots[upgradeEntry.index]) continue;
                    const upgrades = upgradesByMod.get(upgradeEntry.mod.uniqueName) ?? [];
                    for (const upgrade of upgrades) {
                        const retainedEntries = currentEntries.filter((entry) => entry.index !== outgoing.index);
                        const trialMods = retainedEntries.map((entry) => entry.mod);
                        const trialRanks = retainedEntries.map((entry) =>
                            entry.index === upgradeEntry.index ? upgrade.rank : entry.rank,
                        );
                        const assigned = assignModsToSlots(
                            trialMods,
                            trialRanks,
                            assignmentPolarities,
                            slots.length,
                            allowForma,
                            opts.maxFormaCount,
                        );
                        const trialPolarities = allowForma
                            ? minimizePolaritiesByCapacity(
                                defaultPolarities,
                                assigned.slotMods,
                                assigned.slotRanks,
                                capacityConfig,
                                capacitySlots,
                                undefined,
                                opts.maxFormaCount,
                                opts.lockedSlotMask ?? [],
                            ).mainPolarities
                            : assigned.resultPolarities;
                        if (capacityConfig && !fitsCapacity(
                            assigned.slotMods,
                            assigned.slotRanks,
                            capacityConfig,
                            trialPolarities,
                            capacitySlots,
                        )) continue;

                        const signature = getBeamStateSignature(assigned.slotMods, assigned.slotRanks, true);
                        if (rankReallocationProposals.has(signature)) continue;
                        const proposalArcaneEffect = selectProposalArcaneEffect(assigned.slotMods, assigned.slotRanks);
                        rankReallocationProposals.set(signature, {
                            slots: assigned.slotMods,
                            ranks: assigned.slotRanks,
                            polarities: trialPolarities,
                            arcaneEffect: proposalArcaneEffect,
                            proxyScore: scoreSlots(
                                weapon,
                                assigned.slotMods,
                                assigned.slotRanks,
                                goal === "timeToKill" ? "scaling" : goal,
                                targetFaction,
                                proposalArcaneEffect,
                                [...preEquippedEffects, ...extraEffects],
                                opts.conditionalState,
                                opts.targetProfileOverride,
                                undefined,
                                opts.meleeStanceCombo,
                            ),
                            elementTheme: expectedEncounterElementTheme(weapon, assigned.slotMods, assigned.slotRanks),
                            elementTransition: "",
                            replacedModUniqueName: outgoing.mod.uniqueName,
                            candidates: [upgrade],
                        });
                    }
                }
            }

            const rankedReallocations = [...rankReallocationProposals.values()]
                .sort((left, right) => right.proxyScore - left.proxyScore)
                .slice(0, ENCOUNTER_RANK_REALLOCATION_PROXY_SHORTLIST);
            for (const proposal of rankedReallocations) {
                const evaluation = scoreProposal(proposal);
                candidatesEvaluated++;
                if (isFiniteObjectiveBetter(goal, evaluation.score, best)) {
                    best = evaluation.score;
                    bestProposal = proposal;
                    bestProposalArcaneEffect = evaluation.arcaneEffect;
                }
            }
        }
        if (!bestProposal && !highOrderTtkSearchUsed && goal === "timeToKill") {
            const targetPools = getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride);
            const nonEmptyPoolCount = [targetPools.health, targetPools.shields, targetPools.overguard]
                .filter((pool) => pool > 0).length;
            const mutableSlotIndexes = slots.flatMap((mod, index) => mod && !lockedSlots[index] ? [index] : []);
            if (
                current.timeToKillSeconds !== null &&
                current.attacks >= ENCOUNTER_TTK_MULTI_SWAP_MIN_ATTACKS &&
                nonEmptyPoolCount >= 2 &&
                mutableSlotIndexes.length >= ENCOUNTER_TTK_MULTI_SWAP_SIZE
            ) {
                highOrderTtkSearchUsed = true;
                // A one- or two-mod local optimum can still hide a strong finite
                // encounter package. Reuse the wider candidate pool built for
                // pair search: a candidate can be important in a package even
                // when proxy ranking omitted its one-mod proposal. Preserve
                // useful incoming families, then exact-score a small neighborhood.
                const rankedCandidateMoves = rankedCandidateMovesForHighOrder ?? [];
                const highOrderCandidates: Candidate[] = [];
                const highOrderCandidateNames = new Set<string>();
                const addHighOrderCandidate = (entry: { candidate: Candidate }) => {
                    const name = entry.candidate.mod.uniqueName;
                    if (highOrderCandidateNames.has(name) || highOrderCandidates.length >= ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT) return;
                    highOrderCandidateNames.add(name);
                    highOrderCandidates.push(entry.candidate);
                };
                // Keep the finite-search families that most often complement one
                // another available together before filling by proxy rank.
                const familyPriority = [
                    "multishot", "tempo-damage-tradeoff", "base-damage", "status-damage",
                    "status", "elemental-cold-status", "faction-damage", "critical",
                    "elemental-toxin-status", "elemental-heat-status", "elemental-electricity-status",
                    "status-duration", "elemental-electricity",
                    "elemental-heat", "elemental-cold", "elemental-toxin", "weapon-tempo", "elemental",
                ];
                // Status duration and several distinct elements can jointly
                // outperform direct damage even when each swap scores poorly.
                // Reserve these families whenever the candidate pool supports
                // a duration mod and at least three distinct primary elements.
                const availableFamilies = new Set(rankedCandidateMoves.flatMap((move) =>
                    expectedEncounterCandidateFamilies(move.candidate)));
                if (availableFamilies.has("status-duration") &&
                    ["elemental-heat", "elemental-cold", "elemental-electricity", "elemental-toxin"]
                        .filter((family) => availableFamilies.has(family)).length >= 3) {
                    for (const family of ["status-duration", "elemental-electricity", "elemental-cold", "elemental-toxin", "elemental-heat"]) {
                        const entry = rankedCandidateMoves.find((move) =>
                            !highOrderCandidateNames.has(move.candidate.mod.uniqueName) &&
                            expectedEncounterCandidateFamilies(move.candidate).includes(family));
                        if (entry) addHighOrderCandidate(entry);
                    }
                }
                for (const family of familyPriority) {
                    for (const candidate of rankedCandidateMoves) {
                        if (!expectedEncounterCandidateFamilies(candidate.candidate).includes(family) ||
                            highOrderCandidateNames.has(candidate.candidate.mod.uniqueName)) continue;
                        addHighOrderCandidate(candidate);
                        break;
                    }
                    if (highOrderCandidates.length >= ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT) break;
                }
                for (const entry of rankedCandidateMoves) {
                    if (highOrderCandidates.length >= ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT) break;
                    addHighOrderCandidate(entry);
                }

                if (highOrderCandidates.length >= ENCOUNTER_TTK_MULTI_SWAP_SIZE) {
                    const incomingCombos = chooseCandidateCombos(
                        highOrderCandidates,
                        ENCOUNTER_TTK_MULTI_SWAP_SIZE,
                    );
                    const outgoingCombos = chooseIndexCombos(
                        mutableSlotIndexes.length,
                        ENCOUNTER_TTK_MULTI_SWAP_SIZE,
                    );
                    const highOrderProposals = new Map<string, EncounterReplacementProposal>();
                    for (const outgoingCombo of outgoingCombos) {
                        const outgoingIndexes = outgoingCombo.map((index) => mutableSlotIndexes[index]);
                        for (const incomingCombo of incomingCombos) {
                            const elementPositions = incomingCombo.flatMap((candidate, index) =>
                                hasPrimaryElementContribution(candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect)
                                    ? [index]
                                    : [],
                            );
                            const incomingOrders: Candidate[][] = [incomingCombo];
                            const incomingFamilies = incomingCombo.map(expectedEncounterCandidateFamilies);
                            const packageElements = new Set(incomingFamilies.flatMap((families) => families.flatMap((family) => {
                                const match = /^elemental-(heat|cold|electricity|toxin)(?:-status)?$/.exec(family);
                                return match ? [match[1]] : [];
                            })));
                            const hasStatusDuration = incomingFamilies.some((families) => families.includes("status-duration"));
                            if (hasStatusDuration && packageElements.size >= 3 && elementPositions.length > 2) {
                                const permutations: Candidate[][] = [];
                                const permute = (remaining: Candidate[], ordered: Candidate[]) => {
                                    if (remaining.length === 0) {
                                        const order = [...incomingCombo];
                                        for (let index = 0; index < elementPositions.length; index++) {
                                            order[elementPositions[index]] = ordered[index];
                                        }
                                        permutations.push(order);
                                        return;
                                    }
                                    for (let index = 0; index < remaining.length; index++) {
                                        permute(
                                            [...remaining.slice(0, index), ...remaining.slice(index + 1)],
                                            [...ordered, remaining[index]],
                                        );
                                    }
                                };
                                permute(elementPositions.map((index) => incomingCombo[index]), []);
                                incomingOrders.splice(0, incomingOrders.length, ...permutations);
                            } else if (elementPositions.length > 1) {
                                const reversedElementOrder = [...incomingCombo];
                                const reversedElements = elementPositions
                                    .map((index) => incomingCombo[index])
                                    .reverse();
                                for (let index = 0; index < elementPositions.length; index++) {
                                    reversedElementOrder[elementPositions[index]] = reversedElements[index];
                                }
                                incomingOrders.push(reversedElementOrder);
                            }
                            for (const orderedIncoming of incomingOrders) {
                                const trialSlots = [...slots];
                                const trialRanks = [...ranks];
                                for (let index = 0; index < outgoingIndexes.length; index++) {
                                    const slotIndex = outgoingIndexes[index];
                                    trialSlots[slotIndex] = orderedIncoming[index].mod;
                                    trialRanks[slotIndex] = orderedIncoming[index].rank;
                                }
                                const selectedMods = trialSlots.filter((mod): mod is ModEntry => !!mod);
                                const uniqueNames = selectedMods.map((mod) => mod.uniqueName);
                                const incompatibilityGroups = selectedMods
                                    .map((mod) => mod.incompatibilityGroup)
                                    .filter(Boolean);
                                if (new Set(uniqueNames).size !== uniqueNames.length ||
                                    new Set(incompatibilityGroups).size !== incompatibilityGroups.length) continue;

                                const selectedRanks = trialSlots.flatMap((mod, index) => mod
                                    ? [trialRanks[index] ?? mod.fusionLimit]
                                    : [],
                                );
                                const assigned = assignModsToSlots(
                                    selectedMods,
                                    selectedRanks,
                                    assignmentPolarities,
                                    slots.length,
                                    allowForma,
                                    opts.maxFormaCount,
                                );
                                const trialPolarities = allowForma
                                    ? minimizePolaritiesByCapacity(
                                        defaultPolarities,
                                        assigned.slotMods,
                                        assigned.slotRanks,
                                        capacityConfig,
                                        capacitySlots,
                                        undefined,
                                        opts.maxFormaCount,
                                        opts.lockedSlotMask ?? [],
                                    ).mainPolarities
                                    : assigned.resultPolarities;
                                if (capacityConfig && !fitsCapacity(
                                    assigned.slotMods,
                                    assigned.slotRanks,
                                    capacityConfig,
                                    trialPolarities,
                                    capacitySlots,
                                )) continue;

                                const signature = getBeamStateSignature(assigned.slotMods, assigned.slotRanks, true);
                                if (highOrderProposals.has(signature)) continue;
                                const incomingFamilies = orderedIncoming
                                    .map((candidate) => expectedEncounterCandidateFamilies(candidate).sort().join("+"))
                                    .sort();
                                const proposal: EncounterReplacementProposal = {
                                    slots: assigned.slotMods,
                                    ranks: assigned.slotRanks,
                                    polarities: trialPolarities,
                                    arcaneEffect: currentArcaneEffect,
                                    proxyScore: scoreSlots(
                                        weapon,
                                        assigned.slotMods,
                                        assigned.slotRanks,
                                        "scaling",
                                        targetFaction,
                                        currentArcaneEffect,
                                        [...preEquippedEffects, ...extraEffects],
                                        opts.conditionalState,
                                        opts.targetProfileOverride,
                                        undefined,
                                        opts.meleeStanceCombo,
                                    ),
                                    elementTheme: expectedEncounterElementTheme(weapon, assigned.slotMods, assigned.slotRanks),
                                    elementTransition: incomingFamilies.join("::"),
                                    replacedModUniqueName: outgoingIndexes
                                        .map((index) => slots[index]?.uniqueName ?? "")
                                        .join("|"),
                                    candidates: orderedIncoming,
                                };
                                highOrderProposals.set(signature, proposal);
                            }
                        }
                    }

                    const rankedHighOrderProposals = [...highOrderProposals.values()]
                        .sort((left, right) => right.proxyScore - left.proxyScore);
                    const highOrderShortlist: EncounterReplacementProposal[] = [];
                    const includedHighOrderFamilies = new Set<string>();
                    // Duration can amplify several independent DoT families at
                    // once, but its sustained proxy often ranks below direct
                    // damage candidates. Reserve exact slots for distinct
                    // duration + three-primary-element family combinations.
                    const statusDurationElementPackages = new Map<string, EncounterReplacementProposal>();
                    const statusDurationElementTailPackages = new Map<string, EncounterReplacementProposal>();
                    for (const proposal of rankedHighOrderProposals) {
                        const families = proposal.candidates.map(expectedEncounterCandidateFamilies);
                        const hasStatusDuration = families.some((entry) => entry.includes("status-duration"));
                        const primaryElements = new Set(families.flatMap((entry) => entry.flatMap((family) => {
                            const match = /^elemental-(heat|cold|electricity|toxin)(?:-status)?$/.exec(family);
                            return match ? [match[1]] : [];
                        })));
                        const elementOrder = proposal.slots.flatMap((mod, index) => {
                            if (!mod) return [];
                            const orderedFamilies = expectedEncounterCandidateFamilies({
                                mod,
                                rank: proposal.ranks[index] ?? mod.fusionLimit,
                            }).filter((family) => /^elemental-(heat|cold|electricity|toxin)(?:-status)?$/.test(family));
                            return orderedFamilies.length ? [orderedFamilies.sort().join("+")] : [];
                        });
                        const retainedNames = new Set(proposal.slots.flatMap((mod) => mod ? [mod.uniqueName] : []));
                        const outgoingFamilies = slots.flatMap((mod, index) => mod && !retainedNames.has(mod.uniqueName)
                            ? expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit })
                            : [],
                        ).sort();
                        const incomingSignature = proposal.candidates
                            .map((candidate) => `${candidate.mod.uniqueName}@${candidate.rank}`)
                            .sort()
                            .join("|");
                        const packageSignature = `${proposal.elementTransition}::${incomingSignature}::${elementOrder.join(">")}::${outgoingFamilies.join("+")}`;
                        if (hasStatusDuration && primaryElements.size >= 3 &&
                            !statusDurationElementPackages.has(packageSignature)) {
                            statusDurationElementPackages.set(packageSignature, proposal);
                        }
                        const outgoingPrimaryElementCount = slots.reduce((count, mod, index) => {
                            if (!mod || retainedNames.has(mod.uniqueName)) return count;
                            const rank = ranks[index] ?? mod.fusionLimit;
                            return count + Number(hasPrimaryElementContribution(mod.effectsByRank[rank] ?? mod.effect));
                        }, 0);
                        const hasOutgoingStatusSynergy = outgoingFamilies.some((family) =>
                            family === "status" || family === "status-damage" || family === "base-damage",
                        );
                        if (hasStatusDuration && primaryElements.size >= 3 && outgoingPrimaryElementCount >= 2 &&
                            hasOutgoingStatusSynergy && !statusDurationElementTailPackages.has(packageSignature)) {
                            statusDurationElementTailPackages.set(packageSignature, proposal);
                        }
                    }
                    for (const proposal of statusDurationElementTailPackages.values()) {
                        if (highOrderShortlist.length >= ENCOUNTER_TTK_MULTI_SWAP_STATUS_DURATION_ELEMENT_TAIL_RESERVE_LIMIT) break;
                        highOrderShortlist.push(proposal);
                        includedHighOrderFamilies.add(proposal.elementTransition);
                    }
                    for (const proposal of statusDurationElementPackages.values()) {
                        if (highOrderShortlist.length >= ENCOUNTER_TTK_MULTI_SWAP_STATUS_DURATION_ELEMENT_RESERVE_LIMIT) break;
                        if (highOrderShortlist.includes(proposal)) continue;
                        highOrderShortlist.push(proposal);
                        includedHighOrderFamilies.add(proposal.elementTransition);
                    }
                    for (const proposal of rankedHighOrderProposals) {
                        if (highOrderShortlist.length >= ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT) break;
                        if (includedHighOrderFamilies.has(proposal.elementTransition)) continue;
                        includedHighOrderFamilies.add(proposal.elementTransition);
                        highOrderShortlist.push(proposal);
                    }
                    if (highOrderShortlist.length < ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT) {
                        const included = new Set(highOrderShortlist);
                        for (const proposal of rankedHighOrderProposals) {
                            if (highOrderShortlist.length >= ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT) break;
                            if (included.has(proposal)) continue;
                            included.add(proposal);
                            highOrderShortlist.push(proposal);
                        }
                    }
                    refreshJointArcaneProxies(highOrderShortlist, familyPriority);
                    for (const proposal of highOrderShortlist) {
                        const evaluation = scoreProposal(proposal);
                        candidatesEvaluated++;
                        if (isFiniteObjectiveBetter(goal, evaluation.score, best)) {
                            best = evaluation.score;
                            bestProposal = proposal;
                            bestProposalArcaneEffect = evaluation.arcaneEffect;
                        }
                    }
                }
            }
        }
        if (!bestProposal) {
            if (goal === "windowDps" && pass < ENCOUNTER_WINDOW_DPS_REFINE_PASSES) {
                // A proxy shortlist can stall before its reserved exact
                // neighborhood passes. Jump straight to those passes instead
                // of stopping with an unverified local neighborhood.
                pass = ENCOUNTER_WINDOW_DPS_REFINE_PASSES - 1;
                continue;
            }
            break;
        }
        slots = [...bestProposal.slots];
        ranks = [...bestProposal.ranks];
        polarities = [...bestProposal.polarities];
        current = best;
        currentArcaneEffect = bestProposalArcaneEffect;
        refined = true;
    }

    if (goal === "windowDps" && hasMagneticDefensePool(targetFaction, opts.targetProfileOverride)) {
        // Magnetic status can make an elemental slot less valuable against a
        // Shield/Overguard pool, while faction damage boosts the resulting
        // encounter output. Check this small cross-family neighborhood after
        // the main bounded shortlist so it cannot displace its other families.
        const factionCandidatesByMod = new Map<string, Candidate>();
        for (const candidate of candidates) {
            if (!expectedEncounterCandidateFamilies(candidate).includes("faction-damage")) continue;
            const prior = factionCandidatesByMod.get(candidate.mod.uniqueName);
            if (!prior || candidate.rank > prior.rank) factionCandidatesByMod.set(candidate.mod.uniqueName, candidate);
        }
        const factionCandidates = [...factionCandidatesByMod.values()]
            .sort((left, right) => {
                const leftEffect = left.mod.effectsByRank[left.rank] ?? left.mod.effect;
                const rightEffect = right.mod.effectsByRank[right.rank] ?? right.mod.effect;
                return Number(rightEffect.factionDamageBonus ?? 0) - Number(leftEffect.factionDamageBonus ?? 0) ||
                    right.rank - left.rank || left.mod.uniqueName.localeCompare(right.mod.uniqueName);
            })
            .slice(0, ENCOUNTER_MAGNETIC_DEFENSE_FACTION_CANDIDATE_LIMIT);
        const elementalSlots = slots.flatMap((mod, index) => mod && !lockedSlots[index] &&
            expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit }).includes("elemental")
            ? [{ index }]
            : [],
        );
        let bestDefenseProposal: {
            slots: (ModEntry | null)[];
            ranks: number[];
            polarities: string[];
            score: typeof current;
            arcaneEffect: Partial<ModEffect> | null;
        } | null = null;
        let bestDefenseScore = current;
        for (const candidate of factionCandidates) {
            for (const outgoing of elementalSlots) {
                if (slots.some((mod, index) => index !== outgoing.index && mod &&
                    (mod.uniqueName === candidate.mod.uniqueName ||
                        (!!mod.incompatibilityGroup && mod.incompatibilityGroup === candidate.mod.incompatibilityGroup)))) {
                    continue;
                }
                const trialSlots = [...slots];
                const trialRanks = [...ranks];
                trialSlots[outgoing.index] = candidate.mod;
                trialRanks[outgoing.index] = candidate.rank;
                const selectedMods = trialSlots.filter((mod): mod is ModEntry => !!mod);
                const selectedRanks = trialSlots.flatMap((mod, index) => mod ? [trialRanks[index] ?? mod.fusionLimit] : []);
                const assigned = assignModsToSlots(
                    selectedMods,
                    selectedRanks,
                    assignmentPolarities,
                    slots.length,
                    allowForma,
                    opts.maxFormaCount,
                );
                const trialPolarities = allowForma
                    ? minimizePolaritiesByCapacity(
                        defaultPolarities,
                        assigned.slotMods,
                        assigned.slotRanks,
                        capacityConfig,
                        capacitySlots,
                        undefined,
                        opts.maxFormaCount,
                        opts.lockedSlotMask ?? [],
                    ).mainPolarities
                    : assigned.resultPolarities;
                if (capacityConfig && !fitsCapacity(
                    assigned.slotMods,
                    assigned.slotRanks,
                    capacityConfig,
                    trialPolarities,
                    capacitySlots,
                )) continue;
                const proposalArcaneEffect = selectProposalArcaneEffect(assigned.slotMods, assigned.slotRanks);
                const evaluation = exactScore(assigned.slotMods, assigned.slotRanks, proposalArcaneEffect);
                candidatesEvaluated++;
                if (!isFiniteObjectiveBetter(goal, evaluation, bestDefenseScore)) continue;
                bestDefenseScore = evaluation;
                bestDefenseProposal = {
                    slots: assigned.slotMods,
                    ranks: assigned.slotRanks,
                    polarities: trialPolarities,
                    score: evaluation,
                    arcaneEffect: proposalArcaneEffect,
                };
            }
        }
        if (bestDefenseProposal) {
            slots = [...bestDefenseProposal.slots];
            ranks = [...bestDefenseProposal.ranks];
            polarities = [...bestDefenseProposal.polarities];
            current = bestDefenseProposal.score;
            currentArcaneEffect = bestDefenseProposal.arcaneEffect;
            refined = true;
        }
    }

    const closeExactNeighbors = () => {
        // Bounded proxy and high-order searches can miss a legal one-mod move.
        // Close Expected TTK searches and recheck fixed-window winners after
        // alternate seeds and coordinated elemental replacements.
        const passes = goal === "timeToKill" ? ENCOUNTER_TTK_FINAL_EXACT_NEIGHBOR_PASSES : 2;
        for (let pass = 0; pass < passes; pass++) {
            let bestScore = current;
            let bestSlots = slots;
            let bestRanks = ranks;
            let bestPolarities = polarities;
            const seen = new Set<string>([
                getBeamStateSignature(
                    slots.filter((mod): mod is ModEntry => !!mod),
                    slots.flatMap((mod, index) => mod ? [ranks[index]] : []),
                    true,
                ),
            ]);
            const considerExactNeighbor = (trialMods: (ModEntry | null)[], trialRanks: number[]) => {
                const selectedMods = trialMods.filter((mod): mod is ModEntry => !!mod);
                const selectedRanks = trialMods.flatMap((mod, index) => mod
                    ? [trialRanks[index] ?? mod.fusionLimit]
                    : [],
                );
                const uniqueNames = selectedMods.map((mod) => mod.uniqueName);
                const incompatibilityGroups = selectedMods.map((mod) => mod.incompatibilityGroup).filter(Boolean);
                if (new Set(uniqueNames).size !== uniqueNames.length ||
                    new Set(incompatibilityGroups).size !== incompatibilityGroups.length) return;

                const assigned = assignModsToSlots(
                    selectedMods,
                    selectedRanks,
                    assignmentPolarities,
                    slots.length,
                    allowForma,
                    opts.maxFormaCount,
                );
                const trialPolarities = allowForma
                    ? minimizePolaritiesByCapacity(
                        defaultPolarities,
                        assigned.slotMods,
                        assigned.slotRanks,
                        capacityConfig,
                        capacitySlots,
                        undefined,
                        opts.maxFormaCount,
                        opts.lockedSlotMask ?? [],
                    ).mainPolarities
                    : assigned.resultPolarities;
                if (capacityConfig && !fitsCapacity(
                    assigned.slotMods,
                    assigned.slotRanks,
                    capacityConfig,
                    trialPolarities,
                    capacitySlots,
                )) return;

                const signature = getBeamStateSignature(assigned.slotMods, assigned.slotRanks, true);
                if (seen.has(signature)) return;
                seen.add(signature);
                const evaluation = exactScore(assigned.slotMods, assigned.slotRanks, currentArcaneEffect);
                candidatesEvaluated++;
                if (!isFiniteObjectiveBetter(goal, evaluation, bestScore)) return;
                bestScore = evaluation;
                bestSlots = assigned.slotMods;
                bestRanks = assigned.slotRanks;
                bestPolarities = trialPolarities;
            };

            for (let index = 0; index < slots.length; index++) {
                if (lockedSlots[index] || !slots[index]) continue;
                const removedRanks = [...ranks];
                removedRanks[index] = 0;
                considerExactNeighbor(
                    slots.map((mod, slotIndex) => slotIndex === index ? null : mod),
                    removedRanks,
                );
                for (const candidate of candidates) {
                    const outgoing = slots[index]!;
                    const outgoingRank = ranks[index] ?? outgoing.fusionLimit;
                    if (candidate.mod.uniqueName === outgoing.uniqueName && candidate.rank === outgoingRank) continue;
                    const trialMods = [...slots];
                    const trialRanks = [...ranks];
                    trialMods[index] = candidate.mod;
                    trialRanks[index] = candidate.rank;
                    considerExactNeighbor(trialMods, trialRanks);
                }
            }
            for (let index = 0; index < slots.length; index++) {
                if (lockedSlots[index] || slots[index]) continue;
                for (const candidate of candidates) {
                    const trialMods = [...slots];
                    const trialRanks = [...ranks];
                    trialMods[index] = candidate.mod;
                    trialRanks[index] = candidate.rank;
                    considerExactNeighbor(trialMods, trialRanks);
                }
            }

            if (bestScore === current) break;
            slots = [...bestSlots];
            ranks = [...bestRanks];
            polarities = [...bestPolarities];
            current = bestScore;
            refined = true;
        }
    };
    if (goal === "timeToKill") closeExactNeighbors();

    if (
        goal === "windowDps" &&
        hasMixedFiniteDefensePools &&
        refineAlternateWindowSeeds &&
        expectedEncounterSeeds.length > EXPECTED_ENCOUNTER_SEED_LIMIT
    ) {
        // Mixed pools make strict-window value especially sensitive to finite
        // status timing. Keep the legacy top-seed basin fully refined, then
        // independently refine the next proxy-diverse seed group. Selecting
        // the best raw seed from all 24 before descent can enter a weaker basin
        // and discard a stronger result found from the original 12.
        const alternateOptions = { ...opts, optimizeArcane: false };
        const alternate = refineBuildByExpectedEncounter(
            weapon,
            initialSlots,
            initialRanks,
            initialPolarities,
            candidates,
            goal,
            alternateOptions,
            extraEffects,
            currentArcaneEffect,
            capacitySlots,
            expectedEncounterSeeds.slice(EXPECTED_ENCOUNTER_SEED_LIMIT, WINDOW_DPS_ENCOUNTER_SEED_LIMIT),
            undefined,
            false,
            exactCache,
        );
        candidatesEvaluated += alternate.candidatesEvaluated;
        if (isFiniteObjectiveBetter(goal, alternate, current)) {
            slots = alternate.slots;
            ranks = alternate.ranks;
            polarities = alternate.polarities;
            current = {
                score: alternate.score,
                timeToKillSeconds: alternate.timeToKillSeconds,
                attacks: 0,
            };
            refined = true;
        }
        refined = refined || alternate.refined;
    }

    if (goal === "windowDps" && hasMixedFiniteDefensePools && refineAlternateWindowSeeds &&
        !lockedSlots.some(Boolean) && !opts.lockedSlotMask?.some(Boolean) &&
        current.score * FIXED_WINDOW_DPS_SECONDS <
            alternateSearchTarget.health + alternateSearchTarget.shields + alternateSearchTarget.overguard - 1e-6) {
        // A three-element package can require a simultaneous base-damage change
        // to fit capacity. Single and paired moves cannot cross that boundary.
        const elementalSlots = slots.flatMap((mod, index) => {
            if (!mod) return [];
            const effect = mod.effectsByRank[ranks[index] ?? mod.fusionLimit] ?? mod.effect;
            return hasPrimaryElementContribution(effect) || (effect.magneticBonus ?? 0) > 0 ||
                (effect.viralBonus ?? 0) > 0 || (effect.corrosiveBonus ?? 0) > 0 ||
                (effect.radiationBonus ?? 0) > 0 || (effect.blastBonus ?? 0) > 0 ||
                (effect.gasBonus ?? 0) > 0 ? [index] : [];
        });
        if (elementalSlots.length === 3) {
            const highestByName = new Map<string, Candidate>();
            for (const candidate of candidates) {
                const prior = highestByName.get(candidate.mod.uniqueName);
                if (!prior || candidate.rank > prior.rank) highestByName.set(candidate.mod.uniqueName, candidate);
            }
            const elementalCandidates = [...highestByName.values()].filter((candidate) => {
                const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
                return hasPrimaryElementContribution(effect) || (effect.magneticBonus ?? 0) > 0 ||
                    (effect.viralBonus ?? 0) > 0 || (effect.corrosiveBonus ?? 0) > 0 ||
                    (effect.radiationBonus ?? 0) > 0 || (effect.blastBonus ?? 0) > 0 ||
                    (effect.gasBonus ?? 0) > 0;
            });
            const baseSlots = slots.flatMap((mod, index) => mod &&
                expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit }).includes("base-damage")
                ? [index] : []);
            const baseCandidates = [...highestByName.values()].filter((candidate) =>
                expectedEncounterCandidateFamilies(candidate).includes("base-damage"));
            const proposals: Array<{ slots: (ModEntry | null)[]; ranks: number[]; proxy: number }> = [];
            const signatures = new Set<string>();
            for (const first of elementalCandidates) for (const second of elementalCandidates) for (const third of elementalCandidates) {
                if (new Set([first.mod.uniqueName, second.mod.uniqueName, third.mod.uniqueName]).size !== 3) continue;
                const baseOptions = [null, ...baseCandidates];
                for (const base of baseOptions) {
                    for (const baseIndex of base ? baseSlots : [-1]) {
                        const trial = [...slots];
                        const trialRanks = [...ranks];
                        [first, second, third].forEach((candidate, index) => {
                            trial[elementalSlots[index]] = candidate.mod;
                            trialRanks[elementalSlots[index]] = candidate.rank;
                        });
                        if (base) { trial[baseIndex] = base.mod; trialRanks[baseIndex] = base.rank; }
                        const selected = trial.filter((mod): mod is ModEntry => !!mod);
                        if (new Set(selected.map((mod) => mod.uniqueName)).size !== selected.length ||
                            new Set(selected.map((mod) => mod.incompatibilityGroup).filter(Boolean)).size !==
                            selected.filter((mod) => !!mod.incompatibilityGroup).length) continue;
                        const signature = getBeamStateSignature(trial, trialRanks, true);
                        if (signatures.has(signature)) continue;
                        signatures.add(signature);
                        if (capacityConfig && allowForma && !fitsReassignableCapacity(selected,
                            trial.flatMap((mod, index) => mod ? [trialRanks[index]] : []), slots.length, opts)) continue;
                        proposals.push({ slots: trial, ranks: trialRanks, proxy: scoreSlots(
                            weapon, trial, trialRanks, goal, targetFaction, undefined, preEquippedEffects,
                            opts.conditionalState, opts.targetProfileOverride, undefined, opts.meleeStanceCombo,
                        ) });
                    }
                }
            }
            proposals.sort((a, b) => b.proxy - a.proxy);
            let best = current;
            let bestLayout: { slots: (ModEntry | null)[]; ranks: number[]; polarities: string[] } | null = null;
            for (const proposal of proposals.slice(0, 512)) {
                const selected = proposal.slots.filter((mod): mod is ModEntry => !!mod);
                const selectedRanks = proposal.slots.flatMap((mod, index) => mod ? [proposal.ranks[index]] : []);
                const assigned = assignModsToSlots(selected, selectedRanks, assignmentPolarities, slots.length, allowForma, opts.maxFormaCount);
                const layout = allowForma ? minimizePolaritiesByCapacity(defaultPolarities, assigned.slotMods, assigned.slotRanks,
                    capacityConfig, capacitySlots, undefined, opts.maxFormaCount, opts.lockedSlotMask ?? []).mainPolarities : assigned.resultPolarities;
                if (capacityConfig && !fitsCapacity(assigned.slotMods, assigned.slotRanks, capacityConfig, layout, capacitySlots)) continue;
                const evaluation = exactScore(assigned.slotMods, assigned.slotRanks, currentArcaneEffect);
                candidatesEvaluated++;
                if (!isFiniteObjectiveBetter(goal, evaluation, best)) continue;
                best = evaluation;
                bestLayout = { slots: assigned.slotMods, ranks: assigned.slotRanks, polarities: layout };
            }
            if (bestLayout) {
                slots = bestLayout.slots; ranks = bestLayout.ranks; polarities = bestLayout.polarities;
                current = best; refined = true;
            }
        }
    }

    if (goal === "windowDps" && hasMixedFiniteDefensePools && refineAlternateWindowSeeds &&
        !lockedSlots.some(Boolean) && !opts.lockedSlotMask?.some(Boolean) &&
        !slots.some((mod, index) => mod && expectedEncounterCandidateFamilies({ mod, rank: ranks[index] ?? mod.fusionLimit }).includes("faction-damage"))) {
        // A faction mod and an elemental change can jointly fit the capacity
        // budget even when neither replacement improves the current build alone.
        const highestByName = new Map<string, Candidate>();
        for (const candidate of candidates) {
            const prior = highestByName.get(candidate.mod.uniqueName);
            if (!prior || candidate.rank > prior.rank) highestByName.set(candidate.mod.uniqueName, candidate);
        }
        const faction = [...highestByName.values()].filter((candidate) =>
            expectedEncounterCandidateFamilies(candidate).includes("faction-damage"));
        const elements = [...highestByName.values()].filter((candidate) =>
            expectedEncounterCandidateFamilies(candidate).includes("elemental"));
        const proposals: Array<{ slots: (ModEntry | null)[]; ranks: number[]; proxy: number }> = [];
        const seen = new Set<string>();
        for (let left = 0; left < slots.length; left++) for (let right = 0; right < slots.length; right++) {
            if (left === right || !slots[left] || !slots[right]) continue;
            for (const factionMod of faction) for (const element of elements) {
                const trial = [...slots];
                const trialRanks = [...ranks];
                trial[left] = factionMod.mod; trialRanks[left] = factionMod.rank;
                trial[right] = element.mod; trialRanks[right] = element.rank;
                const selected = trial.filter((mod): mod is ModEntry => !!mod);
                const groups = selected.map((mod) => mod.incompatibilityGroup).filter(Boolean);
                if (new Set(selected.map((mod) => mod.uniqueName)).size !== selected.length || new Set(groups).size !== groups.length) continue;
                const signature = getBeamStateSignature(trial, trialRanks, true);
                if (seen.has(signature)) continue;
                seen.add(signature);
                if (capacityConfig && allowForma && !fitsReassignableCapacity(selected,
                    trial.flatMap((mod, index) => mod ? [trialRanks[index]] : []), slots.length, opts)) continue;
                proposals.push({ slots: trial, ranks: trialRanks, proxy: scoreSlots(
                    weapon, trial, trialRanks, goal, targetFaction, undefined, preEquippedEffects,
                    opts.conditionalState, opts.targetProfileOverride, undefined, opts.meleeStanceCombo,
                ) });
            }
        }
        proposals.sort((a, b) => b.proxy - a.proxy);
        let best = current;
        let layout: { slots: (ModEntry | null)[]; ranks: number[]; polarities: string[]; arcane: Partial<ModEffect> | null } | null = null;
        for (const proposal of proposals.slice(0, 512)) {
            const selected = proposal.slots.filter((mod): mod is ModEntry => !!mod);
            const selectedRanks = proposal.slots.flatMap((mod, index) => mod ? [proposal.ranks[index]] : []);
            const assigned = assignModsToSlots(selected, selectedRanks, assignmentPolarities, slots.length, allowForma, opts.maxFormaCount);
            const polarities = allowForma ? minimizePolaritiesByCapacity(defaultPolarities, assigned.slotMods, assigned.slotRanks,
                capacityConfig, capacitySlots, undefined, opts.maxFormaCount, opts.lockedSlotMask ?? []).mainPolarities : assigned.resultPolarities;
            if (assigned.slotMods.filter(Boolean).length !== selected.length ||
                capacityConfig && !fitsCapacity(assigned.slotMods, assigned.slotRanks, capacityConfig, polarities, capacitySlots)) continue;
            const arcane = selectProposalArcaneEffect(assigned.slotMods, assigned.slotRanks);
            const evaluation = exactScore(assigned.slotMods, assigned.slotRanks, arcane);
            candidatesEvaluated++;
            if (!isFiniteObjectiveBetter(goal, evaluation, best)) continue;
            best = evaluation;
            layout = { slots: assigned.slotMods, ranks: assigned.slotRanks, polarities, arcane };
        }
        if (layout) {
            slots = layout.slots; ranks = layout.ranks; polarities = layout.polarities;
            current = best; currentArcaneEffect = layout.arcane; refined = true;
        }
    }

    if (goal === "windowDps" && hasMixedFiniteDefensePools && refineAlternateWindowSeeds) {
        // Two elemental replacements can change the combined damage types and
        // their order. Proxy-ranked pairs can miss both incoming cards, so
        // check the bounded primary-element pairs directly after refinement.
        const elementalByMod = new Map<string, Candidate>();
        for (const candidate of candidates) {
            const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
            if (!hasPrimaryElementContribution(effect)) continue;
            const prior = elementalByMod.get(candidate.mod.uniqueName);
            if (!prior || candidate.rank > prior.rank) elementalByMod.set(candidate.mod.uniqueName, candidate);
        }
        const elementalCandidates = [...elementalByMod.values()];
        const elementalSlots = slots.flatMap((mod, index) => {
            if (!mod || lockedSlots[index]) return [];
            const effect = mod.effectsByRank[ranks[index] ?? mod.fusionLimit] ?? mod.effect;
            return hasPrimaryElementContribution(effect) || (effect.magneticBonus ?? 0) > 0 ||
                (effect.viralBonus ?? 0) > 0 || (effect.corrosiveBonus ?? 0) > 0 ||
                (effect.radiationBonus ?? 0) > 0 || (effect.blastBonus ?? 0) > 0 ||
                (effect.gasBonus ?? 0) > 0 ? [index] : [];
        });
        const seen = new Set<string>();
        let bestPair: { slots: (ModEntry | null)[]; ranks: number[]; polarities: string[] } | null = null;
        let best = current;
        let checked = 0;
        const maxElementPairChecks = 512;
        for (let left = 0; left < elementalSlots.length && checked < maxElementPairChecks; left++) {
            for (let right = left + 1; right < elementalSlots.length && checked < maxElementPairChecks; right++) {
                for (const first of elementalCandidates) {
                    for (const second of elementalCandidates) {
                        if (checked >= maxElementPairChecks || first.mod.uniqueName === second.mod.uniqueName) continue;
                        const trialSlots = [...slots];
                        const trialRanks = [...ranks];
                        trialSlots[elementalSlots[left]] = first.mod;
                        trialRanks[elementalSlots[left]] = first.rank;
                        trialSlots[elementalSlots[right]] = second.mod;
                        trialRanks[elementalSlots[right]] = second.rank;
                        const selected = trialSlots.filter((mod): mod is ModEntry => !!mod);
                        const groups = selected.map((mod) => mod.incompatibilityGroup).filter(Boolean);
                        if (new Set(selected.map((mod) => mod.uniqueName)).size !== selected.length ||
                            new Set(groups).size !== groups.length) continue;
                        const signature = getBeamStateSignature(trialSlots, trialRanks, true);
                        if (seen.has(signature)) continue;
                        seen.add(signature);
                        const selectedRanks = trialSlots.flatMap((mod, index) => mod ? [trialRanks[index] ?? mod.fusionLimit] : []);
                        const assigned = assignModsToSlots(selected, selectedRanks, assignmentPolarities, slots.length, allowForma, opts.maxFormaCount);
                        const trialPolarities = allowForma
                            ? minimizePolaritiesByCapacity(defaultPolarities, assigned.slotMods, assigned.slotRanks,
                                capacityConfig, capacitySlots, undefined, opts.maxFormaCount, opts.lockedSlotMask ?? []).mainPolarities
                            : assigned.resultPolarities;
                        if (assigned.slotMods.filter(Boolean).length !== selected.length ||
                            capacityConfig && !fitsCapacity(assigned.slotMods, assigned.slotRanks, capacityConfig, trialPolarities, capacitySlots)) continue;
                        const evaluation = exactScore(assigned.slotMods, assigned.slotRanks, currentArcaneEffect);
                        checked++;
                        candidatesEvaluated++;
                        if (!isFiniteObjectiveBetter(goal, evaluation, best)) continue;
                        best = evaluation;
                        bestPair = { slots: assigned.slotMods, ranks: assigned.slotRanks, polarities: trialPolarities };
                    }
                }
            }
        }
        if (bestPair) {
            slots = bestPair.slots;
            ranks = bestPair.ranks;
            polarities = bestPair.polarities;
            current = best;
            refined = true;
        }
    }

    if (goal === "windowDps" && hasMixedFiniteDefensePools && refineAlternateWindowSeeds) {
        closeExactNeighbors();
    }
    return { slots, ranks, polarities, ...current, candidatesEvaluated, refined };
}

function chooseIndexCombos(length: number, pick: number): number[][] {
    if (pick <= 0 || pick > length) return [];
    const results: number[][] = [];
    const current: number[] = [];
    const walk = (start: number) => {
        if (current.length === pick) {
            results.push([...current]);
            return;
        }
        for (let index = start; index < length; index++) {
            current.push(index);
            walk(index + 1);
            current.pop();
        }
    };
    walk(0);
    return results;
}

function chooseCandidateCombos(candidates: Candidate[], pick: number): Candidate[][] {
    if (pick <= 0 || pick > candidates.length) return [];
    const results: Candidate[][] = [];
    const current: Candidate[] = [];
    const walk = (start: number) => {
        if (current.length === pick) {
            results.push([...current]);
            return;
        }
        for (let index = start; index < candidates.length; index++) {
            current.push(candidates[index]);
            walk(index + 1);
            current.pop();
        }
    };
    walk(0);
    return results;
}

function comboRefineBuildSet(
    weapon: WeaponEntry,
    selectedMods: ModEntry[],
    selectedRanks: number[],
    candidates: Candidate[],
    goal: OptimizeGoal,
    opts: OptimizerOptions,
    extraEffects: (ModEffect | null)[] = [],
    arcaneEffect?: Partial<ModEffect> | null,
    sharedScoreCache?: Map<string, number>,
): { mods: ModEntry[]; ranks: number[] } {
    const {
        slotPolarities = [],
        targetFaction = "",
        allowForma = false,
        capacityConfig,
        preEquippedEffects = [],
    } = opts;

    if (selectedMods.length === 0 || candidates.length === 0) {
        return { mods: selectedMods, ranks: selectedRanks };
    }

    const padded = [...slotPolarities];
    while (padded.length < Math.max(selectedMods.length, 8)) padded.push("");

    const scoreCache = sharedScoreCache ?? new Map<string, number>();
    const scoreCurrent = (modsToScore: ModEntry[], ranksToScore: number[]) => {
        const key = getBeamStateSignature(modsToScore, ranksToScore, true);
        const cached = scoreCache.get(key);
        if (cached !== undefined) return cached;
        const effects = modsToScore.map((mod, index) => mod.effectsByRank[ranksToScore[index]] ?? mod.effect);
        const score = scoreEffects(weapon, [...preEquippedEffects, ...effects, ...extraEffects], goal, targetFaction, arcaneEffect, opts.targetProfileOverride, opts.conditionalState, opts.meleeStanceCombo);
        scoreCache.set(key, score);
        return score;
    };

    let mods = [...selectedMods];
    let ranks = [...selectedRanks];

    let improved = true;
    while (improved) {
        improved = false;
        const currentScore = scoreCurrent(mods, ranks);
        const presentNames = new Set(mods.map((mod) => mod.uniqueName));

        const shortlist = candidates
            .filter(({ mod }) => !presentNames.has(mod.uniqueName))
            .map((candidate) => {
                let bestReplacementScore = -Infinity;
                for (let replaceIndex = 0; replaceIndex < mods.length; replaceIndex++) {
                    const trialMods = [...mods];
                    const trialRanks = [...ranks];
                    trialMods[replaceIndex] = candidate.mod;
                    trialRanks[replaceIndex] = candidate.rank;
                    const { slotMods, slotRanks, resultPolarities } = assignModsToSlots(
                        trialMods,
                        trialRanks,
                        padded,
                        Math.max(mods.length, trialMods.length),
                        allowForma,
                    );
                    const capPolarities = allowForma
                        ? getCapacityAwarePolarities(slotMods, slotRanks, Math.max(mods.length, trialMods.length), opts).mainPolarities
                        : resultPolarities;
                    if (capacityConfig && !fitsCapacity(slotMods, slotRanks, capacityConfig, capPolarities, opts.extraCapacitySlots)) {
                        continue;
                    }
                    const compactMods = slotMods.filter((mod): mod is ModEntry => !!mod);
                    const compactRanks = slotMods.flatMap((mod, index) => (mod ? [slotRanks[index]] : []));
                    bestReplacementScore = Math.max(bestReplacementScore, scoreCurrent(compactMods, compactRanks));
                }
                return { candidate, candidateScore: bestReplacementScore };
            })
            .filter((entry) => Number.isFinite(entry.candidateScore))
            .sort((a, b) => b.candidateScore - a.candidateScore)
            .slice(0, COMBO_REFINE_SHORTLIST)
            .map((entry) => entry.candidate);

        if (!shortlist.length) break;

        let bestScore = currentScore;
        let bestMods = mods;
        let bestRanks = ranks;

        for (let swapCount = 1; swapCount <= Math.min(COMBO_REFINE_MAX_SWAPS, mods.length, shortlist.length); swapCount++) {
            const removeCombos = chooseIndexCombos(mods.length, swapCount);
            const addCombos = chooseCandidateCombos(shortlist, swapCount);

            for (const removeIndexes of removeCombos) {
                const removeSet = new Set(removeIndexes);
                const keptMods = mods.filter((_, index) => !removeSet.has(index));
                const keptRanks = ranks.filter((_, index) => !removeSet.has(index));
                const keptNames = new Set(keptMods.map((mod) => mod.uniqueName));
                const keptGroups = new Set(keptMods.map((mod) => mod.incompatibilityGroup));

                for (const addCombo of addCombos) {
                    let valid = true;
                    const trialMods = [...keptMods];
                    const trialRanks = [...keptRanks];
                    const localNames = new Set(keptNames);
                    const localGroups = new Set(keptGroups);

                    for (const candidate of addCombo) {
                        if (localNames.has(candidate.mod.uniqueName) || localGroups.has(candidate.mod.incompatibilityGroup)) {
                            valid = false;
                            break;
                        }
                        localNames.add(candidate.mod.uniqueName);
                        localGroups.add(candidate.mod.incompatibilityGroup);
                        trialMods.push(candidate.mod);
                        trialRanks.push(candidate.rank);
                    }
                    if (!valid) continue;

                    const { slotMods, slotRanks, resultPolarities } = assignModsToSlots(
                        trialMods,
                        trialRanks,
                        padded,
                        Math.max(mods.length, trialMods.length),
                        allowForma,
                    );

                    const capPolarities = allowForma
                        ? getCapacityAwarePolarities(slotMods, slotRanks, Math.max(mods.length, trialMods.length), opts).mainPolarities
                        : resultPolarities;
                    if (capacityConfig && !fitsCapacity(slotMods, slotRanks, capacityConfig, capPolarities, opts.extraCapacitySlots)) continue;

                    const compactMods = slotMods.filter((mod): mod is ModEntry => !!mod);
                    const compactRanks = slotMods.flatMap((mod, index) => (mod ? [slotRanks[index]] : []));
                    const trialScore = scoreCurrent(compactMods, compactRanks);
                    if (trialScore > bestScore + 1e-9) {
                        bestScore = trialScore;
                        bestMods = compactMods;
                        bestRanks = compactRanks;
                    }
                }
            }
        }

        if (bestScore > currentScore + 1e-9) {
            mods = bestMods;
            ranks = bestRanks;
            improved = true;
        }
    }

    return { mods, ranks };
}

// ── Exilus optimization ───────────────────────────────────────────────────────

function optimizeExilusSlot(
    weapon: WeaponEntry,
    allMods: ModEntry[],
    mainSlots: (ModEntry | null)[],
    mainSlotRanks: number[],
    mainSlotPolarities: string[],
    mainBuildEffects: (import("../catalog/modCatalog").ModEffect | null)[],
    goal: OptimizeGoal,
    targetFaction: string,
    exilusPolarity: string,
    opts: OptimizerOptions,
    arcaneEffect: Partial<ModEffect> | null = null,
    allowMoveMain = true,
): { mod: ModEntry | null; rank: number; polarity: string; movedMainIndex?: number } {
    const eligibleExilus = allMods.filter(m =>
        m.hasDamageEffect &&
        m.isExilus &&
        !m.isAura &&
        !(opts.excludedModUniqueNames?.has(m.uniqueName)) &&
        (!opts.ownedModUniqueNames || opts.ownedModUniqueNames.has(m.uniqueName))
    );
    if (!eligibleExilus.length) return { mod: null, rank: 0, polarity: exilusPolarity };

    const evaluate = (effects: (ModEffect | null)[]) => {
        const allEffects = [...(opts.preEquippedEffects ?? []), ...effects,
            ...(arcaneEffect ? [normalizeArcaneEffect(arcaneEffect)] : [])];
        if (isFiniteEncounterGoal(goal)) {
            return expectedEncounterScoreForEffects(
                weapon, allEffects, targetFaction, opts.targetProfileOverride, opts.conditionalState,
                isFiniteWindowDpsGoal(goal) ? FIXED_WINDOW_DPS_SECONDS : undefined,
            );
        }
        return {
            score: scoreEffects(weapon, allEffects, goal, targetFaction, null, opts.targetProfileOverride, opts.conditionalState, opts.meleeStanceCombo),
            timeToKillSeconds: null,
        };
    };
    const baseScore = evaluate(mainBuildEffects);
    let bestImprovingMod: ModEntry | null = null;
    let bestImprovingRank = 0;
    let bestImprovingPolarity = exilusPolarity;
    let bestImprovingScore = baseScore;
    let movedMainIndex: number | undefined;

    for (const mod of eligibleExilus) {
        // Exilus mods can occupy a main slot. Move an unlocked copy to the
        // Exilus slot before testing it, so the main slot can be refilled.
        const installedIndex = mainSlots.findIndex((installed) => installed &&
            (installed.uniqueName === mod.uniqueName || installed.incompatibilityGroup === mod.incompatibilityGroup));
        if (installedIndex >= 0 && (!allowMoveMain || opts.lockedSlots?.[installedIndex])) continue;
        const trialSlots = [...mainSlots];
        const trialRanks = [...mainSlotRanks];
        const trialEffects = [...mainBuildEffects];
        if (installedIndex >= 0) {
            trialSlots[installedIndex] = null;
            trialRanks[installedIndex] = 0;
            trialEffects[installedIndex] = null;
        }
        const allowedRanks = getAllowedOwnedModRanks(mod, opts).sort((left, right) => right - left);
        for (const r of allowedRanks) {
            if (getBlockingOptimizerEffectLines(mod, r, {
                headIsWeakPoint: getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride).headIsWeakPoint,
                selectedAttackName: weapon.selectedAttackName,
                selectedAttackTrigger: weapon.trigger,
                selectedAttackIsAreaDamage: weapon.selectedAttackIsAreaDamage,
                targetFaction,
                targetHasOverguard: getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride).overguard > 0,
                selectedAttackUsesSlamDamageBonus: weapon.selectedAttackUsesSlamDamageBonus === true,
                selectedWeaponName: weapon.name,
                selectedAttackHeadshotRate: getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride).headshotHitRate,
                deadlyManeuversShotsRemaining: normalizeDeadlyManeuversShotsRemaining(opts.conditionalState?.deadlyManeuversShotsRemaining),
                criticalPrecisionHeadshotProjectiles: normalizeCriticalPrecisionHeadshotProjectiles(
                    opts.conditionalState?.criticalPrecisionHeadshotProjectiles,
                ),
                unseenDreadInvisibilityActive: opts.conditionalState?.unseenDreadInvisibilityActive === true,
                criticalMutationPriorKills: normalizeCriticalMutationPriorKills(opts.conditionalState?.criticalMutationPriorKills),
                necrophagicVigorHealthDrained: normalizeNecrophagicVigorHealthDrained(opts.conditionalState?.necrophagicVigorHealthDrained),
                battacorAltFireChargeCount: normalizeBattacorAltFireChargeCount(opts.conditionalState?.battacorAltFireChargeCount),
                sentientBarrageNextDischargeReady: opts.conditionalState?.sentientBarrageNextDischargeReady === true,
                targetHasLiftedStatus: normalizeExternalStatusTypes(opts.conditionalState?.externalStatusTypes).includes("lifted"),
                strainInfectionCystsAtImpact: opts.conditionalState?.strainInfectionCystsAtImpact,
                selectedGoal: goal,
            }).length > 0) continue;
            const candidatePolarity = opts.allowForma && opts.capacityConfig ? bestPolarity(mod) : exilusPolarity;
            let selectedPolarity = candidatePolarity;
            if (opts.capacityConfig) {
                const capSlots = trialSlots;
                const capRanks = trialRanks;
                const cappedPolarities = opts.allowForma
                    ? getCapacityAwarePolarities(
                        trialSlots,
                        trialRanks,
                        trialSlots.length,
                        opts,
                        { mod, rank: r, basePolarity: exilusPolarity },
                    )
                    : { mainPolarities: [...mainSlotPolarities], exilusPolarity: candidatePolarity };
                const capPols = cappedPolarities.mainPolarities;
                selectedPolarity = cappedPolarities.exilusPolarity;
                const capExtraSlots = [
                    ...(opts.extraCapacitySlots ?? []),
                    { mod, rank: r, polarity: cappedPolarities.exilusPolarity },
                ];
                if (!fitsCapacity(capSlots, capRanks, opts.capacityConfig, capPols, capExtraSlots)) continue;
            }
            const e = mod.effectsByRank[r] ?? mod.effect;
            const s = evaluate([...trialEffects, e]);
            const improves = isFiniteEncounterGoal(goal)
                ? isFiniteObjectiveBetter(goal, s, bestImprovingScore)
                : s.score > bestImprovingScore.score + Math.max(1e-9, Math.abs(bestImprovingScore.score) * 1e-12);
            const sameBuildMoved = installedIndex >= 0 && bestImprovingMod === null &&
                mainSlots[installedIndex]?.uniqueName === mod.uniqueName && mainSlotRanks[installedIndex] === r &&
                Math.abs(s.score - baseScore.score) <= Math.max(1e-9, Math.abs(baseScore.score) * 1e-12) &&
                (s.timeToKillSeconds === baseScore.timeToKillSeconds ||
                    (s.timeToKillSeconds !== null && baseScore.timeToKillSeconds !== null &&
                        Math.abs(s.timeToKillSeconds - baseScore.timeToKillSeconds) <= 1e-9));
            if (improves || sameBuildMoved) {
                bestImprovingScore = s;
                bestImprovingMod = mod;
                bestImprovingRank = r;
                bestImprovingPolarity = selectedPolarity;
                movedMainIndex = installedIndex >= 0 ? installedIndex : undefined;
            }

        }
    }
    return { mod: bestImprovingMod, rank: bestImprovingRank, polarity: bestImprovingPolarity, movedMainIndex };
}

// ── Arcane optimization ───────────────────────────────────────────────────────

function optimizeArcaneSlot(
    weapon: WeaponEntry,
    mainBuildEffects: (ModEffect | null)[],
    goal: OptimizeGoal,
    targetFaction: string,
    opts: OptimizerOptions,
): { arcane: ArcaneEntry | null; rank: number } {
    const arcanes = (opts.arcaneCandidates ?? []).filter(arc =>
        !opts.ownedArcaneUniqueNames || opts.ownedArcaneUniqueNames.has(arc.uniqueName)
    );
    if (!arcanes.length) return { arcane: null, rank: 0 };

    let bestEncounter = isFiniteEncounterGoal(goal)
        ? expectedEncounterScoreForEffects(
            weapon,
            mainBuildEffects,
            targetFaction,
            opts.targetProfileOverride,
            opts.conditionalState,
            isFiniteWindowDpsGoal(goal) ? FIXED_WINDOW_DPS_SECONDS : undefined,
        )
        : null;
    if (goal === "timeToKill" && bestEncounter?.timeToKillSeconds !== null && bestEncounter?.timeToKillSeconds !== undefined &&
        bestEncounter.timeToKillSeconds <= 1e-9) {
        return { arcane: null, rank: 0 };
    }
    const baseScore = isFiniteEncounterGoal(goal)
        ? 0
        : scoreEffects(weapon, mainBuildEffects, goal, targetFaction, null, opts.targetProfileOverride, opts.conditionalState, opts.meleeStanceCombo);
    let bestArcane: ArcaneEntry | null = null;
    let bestRank = 0;
    let bestScore = baseScore;

    const finiteEncounterCandidates: Array<{ arcane: ArcaneEntry; rank: number; effect: Partial<ModEffect> }> = [];
    if (isFiniteEncounterGoal(goal)) {
        // Without an inventory restriction, evaluate every candidate rank:
        // parsed rank tables may not scale uniformly. When the caller requires
        // an owned Arcane, inventory records only the highest owned rank, so
        // keep the selected rank fixed to that known equipable copy.
        for (const arc of arcanes) {
            const ownedMaxRank = opts.ownedArcaneMaxRankByUniqueName?.[arc.uniqueName];
            const rankCap = ownedMaxRank == null ? arc.maxRank : Math.min(arc.maxRank, ownedMaxRank);
            const ranks = opts.ownedArcaneUniqueNames
                ? [rankCap]
                : Array.from({ length: rankCap + 1 }, (_, index) => rankCap - index);
            for (const rank of ranks) {
                const effect = getArcaneEffectAtRank(arc, rank, opts.warframeArmor, true, {
                    warframeMaxEnergy: opts.warframeMaxEnergy,
                    warframeEnergyPercent: opts.warframeEnergyPercent,
                });
                if (!effect || !Object.keys(effect).length) continue;
                if (getUnmodeledScoringEffectLines(effect, {
                    headIsWeakPoint: getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride).headIsWeakPoint,
                }).length > 0) continue;
                finiteEncounterCandidates.push({ arcane: arc, rank, effect });
            }
        }
    }

    for (const arc of arcanes) {
        if (isFiniteEncounterGoal(goal)) continue;
        const ownedMaxRank = opts.ownedArcaneMaxRankByUniqueName?.[arc.uniqueName];
        const rankCap = ownedMaxRank == null ? arc.maxRank : Math.min(arc.maxRank, ownedMaxRank);
        const ranks = opts.ownedArcaneUniqueNames
            ? [rankCap]
            : Array.from({ length: rankCap + 1 }, (_, index) => rankCap - index);
        for (const rank of ranks) {
            const e = getArcaneEffectAtRank(arc, rank, opts.warframeArmor, true, {
                warframeMaxEnergy: opts.warframeMaxEnergy,
                warframeEnergyPercent: opts.warframeEnergyPercent,
            });
            if (!e || !Object.keys(e).length) continue;
            if (getUnmodeledScoringEffectLines(e, {
                headIsWeakPoint: getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride).headIsWeakPoint,
            }).length > 0) continue;
            const s = scoreEffects(weapon, mainBuildEffects, goal, targetFaction, e, opts.targetProfileOverride, opts.conditionalState, opts.meleeStanceCombo);
            // An arcane slot is optional. Keep it empty when its parsed effect
            // is unsupported or inactive under the selected conditional state;
            // equality used to select the last zero-value candidate at rank 0.
            const scoreTolerance = Math.max(1e-9, Math.abs(bestScore) * 1e-12);
            if (s > bestScore + scoreTolerance) { bestScore = s; bestArcane = arc; bestRank = rank; }
        }
    }
    for (const candidate of finiteEncounterCandidates) {
        const evaluated = expectedEncounterScoreForEffects(
            weapon,
            [...mainBuildEffects, normalizeArcaneEffect(candidate.effect)],
            targetFaction,
            opts.targetProfileOverride,
            opts.conditionalState,
            isFiniteWindowDpsGoal(goal) ? FIXED_WINDOW_DPS_SECONDS : undefined,
        );
        if (bestEncounter && isFiniteObjectiveBetter(goal, evaluated, bestEncounter)) {
            bestEncounter = evaluated;
            bestArcane = candidate.arcane;
            bestRank = candidate.rank;
        }
    }
    return { arcane: bestArcane, rank: bestRank };
}

// ── Public API ────────────────────────────────────────────────────────────────

function optimizeBuildInternal(
    weapon: WeaponEntry,
    availableMods: ModEntry[] | null,
    goal: OptimizeGoal,
    slotCount: number,
    opts: OptimizerOptions = {},
): OptimizeResult {
    if (!availableMods) availableMods = [];

    const {
        slotPolarities = [],
        defaultSlotPolarities = slotPolarities,
        targetFaction = "",
        allowCatalyst = false,
        allowForma = false,
        optimizeExilus = false,
        exilusPolarity = "",
        optimizeArcane = false,
        buildForAttack: requestedBuildForAttack,
        lockedSlots = [],
        lockedSlotRanks = [],
        preEquippedEffects = [],
    } = opts;
    const buildForAttack = requestedBuildForAttack ?? (
        goal === "vileDischargeDps" && weapon.name === "Embolist"
            ? weapon.attacks.find((attack) => attack.name === "Normal Attack") ?? null
            : null
    );

    // Score against the selected attack if specified
    const scoringWeapon = makeWeaponForAttack(weapon, buildForAttack);

    // Resolve effective capacity config
    let capCfg = opts.capacityConfig;
    if (capCfg && allowCatalyst && !capCfg.hasCatalyst) {
        capCfg = { ...capCfg, hasCatalyst: true };
    }

    // Effective options used inside beam search
    const effectiveOpts: OptimizerOptions = { ...opts, capacityConfig: capCfg };

    const allCandidates = buildCandidates(
        availableMods,
        goal,
        effectiveOpts,
        goal === "vileDischargeDps" ? scoringWeapon : weapon,
    );
    const useTennokaiSearchProxy = goal === "tennokaiDps" && allCandidates.length > TENNOKAI_SEARCH_CANDIDATE_LIMIT;
    const useVileDischargeSearchProxy = goal === "vileDischargeDps" &&
        allCandidates.length > VILE_DISCHARGE_SEARCH_CANDIDATE_LIMIT;
    let candidates = useTennokaiSearchProxy
        ? shortlistTennokaiCandidates(
            allCandidates,
            scoringWeapon,
            targetFaction,
            opts.targetProfileOverride,
            opts.conditionalState,
            preEquippedEffects,
        )
        : useVileDischargeSearchProxy
            ? shortlistVileDischargeCandidates(
                allCandidates,
                scoringWeapon,
                targetFaction,
                opts.targetProfileOverride,
                opts.conditionalState,
                preEquippedEffects,
            )
            : allCandidates;
    const hasLockedMainSlots = lockedSlots.some(Boolean);

    // Phase 1: Beam search — find best set of mods
    const initial = beamSearch(
        scoringWeapon,
        candidates,
        goal,
        slotCount,
        effectiveOpts,
        useTennokaiSearchProxy,
        useVileDischargeSearchProxy,
    );
    let mods = initial.mods;
    let ranks = initial.ranks;
    if (useTennokaiSearchProxy && initial.tennokaiSearchSeeds.length > 0) {
        let bestSeedScore = Number.NEGATIVE_INFINITY;
        for (const seed of initial.tennokaiSearchSeeds) {
            const seedEffects = [
                ...preEquippedEffects,
                ...seed.mods.map((mod, index) => mod.effectsByRank[seed.ranks[index]] ?? mod.effect),
            ];
            const score = scoreEffects(
                scoringWeapon,
                seedEffects,
                goal,
                targetFaction,
                undefined,
                opts.targetProfileOverride,
                opts.conditionalState,
                opts.meleeStanceCombo,
            );
            if (score > bestSeedScore) {
                bestSeedScore = score;
                mods = seed.mods;
                ranks = seed.ranks;
            }
        }
    }
    if (useVileDischargeSearchProxy && initial.vileDischargeSearchSeeds.length > 0) {
        let bestSeedScore = Number.NEGATIVE_INFINITY;
        for (const seed of initial.vileDischargeSearchSeeds) {
            const seedEffects = [
                ...preEquippedEffects,
                ...seed.mods.map((mod, index) => mod.effectsByRank[seed.ranks[index]] ?? mod.effect),
            ];
            const score = scoreEffects(
                scoringWeapon,
                seedEffects,
                goal,
                targetFaction,
                undefined,
                opts.targetProfileOverride,
                opts.conditionalState,
                opts.meleeStanceCombo,
            );
            if (score > bestSeedScore) {
                bestSeedScore = score;
                mods = seed.mods;
                ranks = seed.ranks;
            }
        }
    }
    if (!hasLockedMainSlots && !isFiniteEncounterGoal(goal) && goal !== "tennokaiDps") {
        ({ mods, ranks } = refineBuildSet(
            scoringWeapon,
            mods,
            ranks,
            candidates,
            goal,
            effectiveOpts,
            [],
            undefined,
            useVileDischargeSearchProxy ? undefined : initial.scoreCache,
        ));
        ({ mods, ranks } = comboRefineBuildSet(
            scoringWeapon,
            mods,
            ranks,
            candidates,
            goal,
            effectiveOpts,
            [],
            undefined,
            useVileDischargeSearchProxy ? undefined : initial.scoreCache,
        ));
    }

    // Phase 2: Assign mods to slots with polarity awareness
    const padded = [...slotPolarities];
    while (padded.length < slotCount) padded.push("");
    const paddedDefaults = [...defaultSlotPolarities];
    while (paddedDefaults.length < slotCount) paddedDefaults.push("");
    const assignmentPolarities = allowForma ? paddedDefaults : padded;

    const assigned = hasLockedMainSlots
        ? {
            slotMods: [...Array(slotCount).fill(null)].map((_, i) => lockedSlots[i] ?? null),
            slotRanks: [...Array(slotCount).fill(0)].map((_, i) => lockedSlots[i] ? (lockedSlotRanks[i] ?? lockedSlots[i]!.fusionLimit) : 0),
            resultPolarities: [...assignmentPolarities],
        }
        : assignModsToSlots(mods, ranks, assignmentPolarities, slotCount, allowForma, effectiveOpts.maxFormaCount);
    const slotMods = assigned.slotMods;
    const slotRanks = assigned.slotRanks;
    const resultPolarities = assigned.resultPolarities;
    if (hasLockedMainSlots) {
        const unlockedMods = mods.flatMap((mod, index) => (mod && !lockedSlots[index] ? [mod] : []));
        const unlockedRanks = mods.flatMap((mod, index) => (mod && !lockedSlots[index] ? [ranks[index]] : []));
        for (let i = 0; i < slotCount; i++) {
            if (lockedSlots[i]) continue;
            const nextMod = unlockedMods.shift() ?? null;
            const nextRank = unlockedRanks.shift() ?? 0;
            slotMods[i] = nextMod;
            slotRanks[i] = nextMod ? nextRank : 0;
        }
    }
    let finalPolarities = allowForma
        ? minimizePolaritiesByCapacity(
            paddedDefaults,
            slotMods,
            slotRanks,
            capCfg,
            effectiveOpts.extraCapacitySlots ?? [],
            undefined,
            effectiveOpts.maxFormaCount,
            effectiveOpts.lockedSlotMask ?? [],
        ).mainPolarities
        : resultPolarities;

    // Capacity constrained candidate search makes post-selection mod removal unnecessary.

    // Phase 4: Exilus slot optimization
    const mainEffects = slotMods.map((m, i) => {
        if (!m) return null;
        const r = slotRanks[i] ?? m.fusionLimit;
        return m.effectsByRank[r] ?? m.effect;
    });

    let exilusMod: ModEntry | null = null;
    let exilusRank = 0;
    let finalExilusPolarity = exilusPolarity;
    if (optimizeExilus) {
        const ex = optimizeExilusSlot(
            scoringWeapon, availableMods, slotMods, slotRanks, finalPolarities, mainEffects,
            goal, targetFaction, exilusPolarity, effectiveOpts, null, !hasLockedMainSlots,
        );
        exilusMod = ex.mod;
        exilusRank = ex.rank;
        finalExilusPolarity = ex.polarity;
        if (exilusMod) {
            if (ex.movedMainIndex !== undefined) {
                const moved = slotMods[ex.movedMainIndex];
                slotMods[ex.movedMainIndex] = null;
                slotRanks[ex.movedMainIndex] = 0;
                mainEffects[ex.movedMainIndex] = null;
                const retained = mods.flatMap((mod, index) => mod.uniqueName === moved?.uniqueName ||
                    mod.incompatibilityGroup === moved?.incompatibilityGroup ? [] : [{ mod, rank: ranks[index] }]);
                mods = retained.map((entry) => entry.mod);
                ranks = retained.map((entry) => entry.rank);
            }
            // Subsequent main-slot refinement must not install a second copy
            // or another mod from the Exilus mod's incompatibility group.
            const selectedExilus = exilusMod;
            candidates = candidates.filter(({ mod }) => mod.uniqueName !== selectedExilus.uniqueName &&
                mod.incompatibilityGroup !== selectedExilus.incompatibilityGroup);
        }
    }

    let contextualCapacitySlots = exilusMod
        ? [
            ...(effectiveOpts.extraCapacitySlots ?? []),
            { mod: exilusMod, rank: exilusRank, polarity: finalExilusPolarity },
        ]
        : (effectiveOpts.extraCapacitySlots ?? []);
    const getContextualOptions = (): OptimizerOptions => {
        const exilusFormaUsed = exilusMod && finalExilusPolarity !== exilusPolarity ? 1 : 0;
        return {
            ...effectiveOpts,
            maxFormaCount: effectiveOpts.maxFormaCount === undefined
                ? undefined
                : Math.max(0, effectiveOpts.maxFormaCount - exilusFormaUsed),
            extraCapacitySlots: contextualCapacitySlots,
        };
    };
    let contextualOpts = getContextualOptions();

    // Exilus selection checks capacity together with all main and stance slots.

    // Phase 5: Arcane optimization
    let arcane: ArcaneEntry | null = null;
    let arcaneRank = 0;
    if (optimizeArcane && !isFiniteEncounterGoal(goal)) {
        const allEffects = exilusMod
            ? [...preEquippedEffects, ...mainEffects, exilusMod.effectsByRank[exilusRank] ?? exilusMod.effect]
            : [...preEquippedEffects, ...mainEffects];
        const arc = optimizeArcaneSlot(scoringWeapon, allEffects, goal, targetFaction, effectiveOpts);
        arcane = arc.arcane;
        arcaneRank = arc.rank;
    }
    // Expected TTK needs the exact finite encounter to rank Arcanes. Defer
    // that expensive sweep until after mod refinement so it runs on the final
    // candidate list instead of repeating it on proxy-stage builds.

    const contextualExtraEffects: (ModEffect | null)[] = [];
    if (exilusMod) contextualExtraEffects.push(exilusMod.effectsByRank[exilusRank] ?? exilusMod.effect);
    let contextualArcaneEffect = arcane
        ? getArcaneEffectAtRank(arcane, arcaneRank, effectiveOpts.warframeArmor, true, {
            warframeMaxEnergy: effectiveOpts.warframeMaxEnergy,
            warframeEnergyPercent: effectiveOpts.warframeEnergyPercent,
        })
        : null;

    if (!hasLockedMainSlots) {
        if (!isFiniteEncounterGoal(goal) && goal !== "tennokaiDps") {
            const refinedWithContext = refineBuildSet(
                scoringWeapon,
                slotMods.filter((m): m is ModEntry => !!m),
                slotMods.flatMap((m, i) => (m ? [slotRanks[i]] : [])),
                candidates,
                goal,
                contextualOpts,
                contextualExtraEffects,
                contextualArcaneEffect,
            );
            const filledWithContext = fillEmptySlots(
                scoringWeapon,
                refinedWithContext.mods,
                refinedWithContext.ranks,
                candidates,
                goal,
                slotCount,
                contextualOpts,
                contextualExtraEffects,
                contextualArcaneEffect,
            );
            const comboRefinedWithContext = comboRefineBuildSet(
                scoringWeapon,
                filledWithContext.mods,
                filledWithContext.ranks,
                candidates,
                goal,
                contextualOpts,
                contextualExtraEffects,
                contextualArcaneEffect,
            );
            mods = comboRefinedWithContext.mods;
            ranks = comboRefinedWithContext.ranks;
        }
    } else {
        mods = slotMods.filter((m, i): m is ModEntry => !!m && !lockedSlots[i]);
        ranks = slotMods.flatMap((m, i) => (m && !lockedSlots[i] ? [slotRanks[i]] : []));
    }

    const reassigned = hasLockedMainSlots
        ? {
            slotMods: [...slotMods],
            slotRanks: [...slotRanks],
            resultPolarities: [...resultPolarities],
        }
        : assignModsToSlots(mods, ranks, assignmentPolarities, slotCount, allowForma, contextualOpts.maxFormaCount);
    const minimizedFinalPolarities = allowForma
        ? minimizePolaritiesByCapacity(
            paddedDefaults,
            reassigned.slotMods,
            reassigned.slotRanks,
            capCfg,
            effectiveOpts.extraCapacitySlots ?? [],
            exilusMod ? { mod: exilusMod, rank: exilusRank, basePolarity: exilusPolarity } : undefined,
            effectiveOpts.maxFormaCount,
            effectiveOpts.lockedSlotMask ?? [],
        )
        : { mainPolarities: reassigned.resultPolarities, exilusPolarity: finalExilusPolarity };
    const reassignedPolarities = minimizedFinalPolarities.mainPolarities;
    if (allowForma && exilusMod) {
        finalExilusPolarity = minimizedFinalPolarities.exilusPolarity;
    }
    contextualCapacitySlots = exilusMod
        ? [
            ...(effectiveOpts.extraCapacitySlots ?? []),
            { mod: exilusMod, rank: exilusRank, polarity: finalExilusPolarity },
        ]
        : (effectiveOpts.extraCapacitySlots ?? []);
    contextualOpts = getContextualOptions();
    for (let i = 0; i < slotCount; i++) {
        slotMods[i] = reassigned.slotMods[i];
        slotRanks[i] = reassigned.slotRanks[i];
        finalPolarities[i] = reassignedPolarities[i];
    }

    // Final assignment preserves the selected mod order and uses the same capacity-aware rules.

    const scoreFinalMainSlots = (trialSlots: (ModEntry | null)[], trialRanks: number[]) =>
        scoreSlots(
            scoringWeapon,
            trialSlots,
            trialRanks,
            goal,
            targetFaction,
            contextualArcaneEffect,
            contextualExtraEffects,
            effectiveOpts.conditionalState,
            effectiveOpts.targetProfileOverride,
            undefined,
            effectiveOpts.meleeStanceCombo,
        );

    let greedyImproved = !isFiniteEncounterGoal(goal) && goal !== "tennokaiDps";
    while (greedyImproved && slotMods.some((mod) => !mod)) {
        greedyImproved = false;
        const baseScore = scoreFinalMainSlots(slotMods, slotRanks);
        let bestCandidate: {
            slotIndex: number;
            mod: ModEntry;
            rank: number;
            score: number;
            polarities: string[];
            exilusPolarity: string;
        } | null = null;

        const presentGroups = new Set(slotMods.filter((mod): mod is ModEntry => !!mod).map((mod) => mod.incompatibilityGroup));
        const presentNames = new Set(slotMods.filter((mod): mod is ModEntry => !!mod).map((mod) => mod.uniqueName));
        const emptyIndexes = slotMods.flatMap((mod, index) => (mod ? [] : [index]));

        for (const candidate of candidates) {
            if (presentGroups.has(candidate.mod.incompatibilityGroup)) continue;
            if (presentNames.has(candidate.mod.uniqueName)) continue;

            for (const slotIndex of emptyIndexes) {
                const trialSlots = [...slotMods];
                const trialRanks = [...slotRanks];
                trialSlots[slotIndex] = candidate.mod;
                trialRanks[slotIndex] = candidate.rank;

                let trialPolarities = [...finalPolarities];
                let trialExilusPolarity = finalExilusPolarity;
                if (allowForma) {
                    const minimized = minimizePolaritiesByCapacity(
                        paddedDefaults,
                        trialSlots,
                        trialRanks,
                        capCfg,
                        effectiveOpts.extraCapacitySlots ?? [],
                        exilusMod ? { mod: exilusMod, rank: exilusRank, basePolarity: exilusPolarity } : undefined,
                        effectiveOpts.maxFormaCount,
                        effectiveOpts.lockedSlotMask ?? [],
                    );
                    trialPolarities = minimized.mainPolarities;
                    trialExilusPolarity = exilusMod ? minimized.exilusPolarity : "";
                }

                const trialExtraCapacitySlots = exilusMod
                    ? [
                        ...(effectiveOpts.extraCapacitySlots ?? []),
                        { mod: exilusMod, rank: exilusRank, polarity: trialExilusPolarity },
                    ]
                    : (effectiveOpts.extraCapacitySlots ?? []);

                if (capCfg && !fitsCapacity(trialSlots, trialRanks, capCfg, trialPolarities, trialExtraCapacitySlots)) continue;

                const trialScore = scoreFinalMainSlots(trialSlots, trialRanks);
                if (trialScore <= baseScore + 1e-9) continue;

                if (!bestCandidate || trialScore > bestCandidate.score + 1e-9) {
                    bestCandidate = {
                        slotIndex,
                        mod: candidate.mod,
                        rank: candidate.rank,
                        score: trialScore,
                        polarities: trialPolarities,
                        exilusPolarity: trialExilusPolarity,
                    };
                }
            }
        }

        if (bestCandidate) {
            slotMods[bestCandidate.slotIndex] = bestCandidate.mod;
            slotRanks[bestCandidate.slotIndex] = bestCandidate.rank;
            finalPolarities = bestCandidate.polarities;
            finalExilusPolarity = exilusMod ? bestCandidate.exilusPolarity : "";
            greedyImproved = true;
        }
    }
    contextualCapacitySlots = exilusMod
        ? [
            ...(effectiveOpts.extraCapacitySlots ?? []),
            { mod: exilusMod, rank: exilusRank, polarity: finalExilusPolarity },
        ]
        : (effectiveOpts.extraCapacitySlots ?? []);
    contextualOpts = getContextualOptions();

    const effectsForCurrentSlots = () => [
        ...preEquippedEffects,
        ...slotMods.map((mod, index) => mod
            ? mod.effectsByRank[slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
            : null),
        ...contextualExtraEffects,
    ];
    const setArcane = (selection: { arcane: ArcaneEntry | null; rank: number }) => {
        arcane = selection.arcane;
        arcaneRank = selection.rank;
        contextualArcaneEffect = arcane
            ? getArcaneEffectAtRank(arcane, arcaneRank, effectiveOpts.warframeArmor, true, {
                warframeMaxEnergy: effectiveOpts.warframeMaxEnergy,
                warframeEnergyPercent: effectiveOpts.warframeEnergyPercent,
            })
            : null;
    };
    const refineCurrentSlotsWithArcane = () => {
        const refined = refineBuildSet(
            scoringWeapon,
            slotMods.filter((mod): mod is ModEntry => !!mod),
            slotMods.flatMap((mod, index) => mod ? [slotRanks[index]] : []),
            candidates,
            goal,
            contextualOpts,
            contextualExtraEffects,
            contextualArcaneEffect,
        );
        const filled = fillEmptySlots(
            scoringWeapon,
            refined.mods,
            refined.ranks,
            candidates,
            goal,
            slotCount,
            contextualOpts,
            contextualExtraEffects,
            contextualArcaneEffect,
        );
        const comboRefined = comboRefineBuildSet(
            scoringWeapon,
            filled.mods,
            filled.ranks,
            candidates,
            goal,
            contextualOpts,
            contextualExtraEffects,
            contextualArcaneEffect,
        );
        mods = comboRefined.mods;
        ranks = comboRefined.ranks;
        const reassignedMods = assignModsToSlots(
            mods,
            ranks,
            assignmentPolarities,
            slotCount,
            allowForma,
            contextualOpts.maxFormaCount,
        );
        const minimized = allowForma
            ? minimizePolaritiesByCapacity(
                paddedDefaults,
                reassignedMods.slotMods,
                reassignedMods.slotRanks,
                capCfg,
                contextualOpts.extraCapacitySlots ?? [],
                undefined,
                contextualOpts.maxFormaCount,
                effectiveOpts.lockedSlotMask ?? [],
            )
            : { mainPolarities: reassignedMods.resultPolarities, exilusPolarity: finalExilusPolarity };
        for (let index = 0; index < slotCount; index++) {
            slotMods[index] = reassignedMods.slotMods[index];
            slotRanks[index] = reassignedMods.slotRanks[index];
            finalPolarities[index] = minimized.mainPolarities[index] ?? "";
        }
    };

    // For proxy objectives, Arcane choice and mod refinement use the same score
    // function. Reconcile them after slot placement and the final empty-slot pass.
    if (!isFiniteEncounterGoal(goal) && goal !== "tennokaiDps" && optimizeArcane && !hasLockedMainSlots) {
        for (let pass = 0; pass < ARCANE_MOD_JOINT_REFINE_PASSES; pass++) {
            const selectedArcane = optimizeArcaneSlot(
                scoringWeapon,
                effectsForCurrentSlots(),
                goal,
                targetFaction,
                effectiveOpts,
            );
            const arcaneChanged = selectedArcane.arcane?.uniqueName !== arcane?.uniqueName ||
                selectedArcane.rank !== arcaneRank;
            setArcane(selectedArcane);
            if (!arcaneChanged) break;
            refineCurrentSlotsWithArcane();
        }
        // The last legal refinement can expose a better Arcane. The bounded
        // loop ends with the best Arcane for the exact mod list being returned.
        setArcane(optimizeArcaneSlot(
            scoringWeapon,
            effectsForCurrentSlots(),
            goal,
            targetFaction,
            effectiveOpts,
        ));
    }

    let encounterScore: number | undefined;
    let encounterTimeToKillSeconds: number | null | undefined;
    let encounterRefined: boolean | undefined;
    let encounterCandidatesEvaluated: number | undefined;
    let windowDpsScore: number | undefined;
    const encounterSeeds = exilusMod
        ? initial.expectedEncounterSeeds.filter((seed) => seed.mods.every((mod) =>
            mod.uniqueName !== exilusMod!.uniqueName && mod.incompatibilityGroup !== exilusMod!.incompatibilityGroup))
        : initial.expectedEncounterSeeds;
    if (isFiniteEncounterGoal(goal)) {
        const encounterRefinement = refineBuildByExpectedEncounter(
            scoringWeapon,
            slotMods,
            slotRanks,
            finalPolarities,
            candidates,
            goal,
            contextualOpts,
            contextualExtraEffects,
            contextualArcaneEffect,
            contextualOpts.extraCapacitySlots ?? [],
            encounterSeeds,
        );
        for (let index = 0; index < slotCount; index++) {
            slotMods[index] = encounterRefinement.slots[index] ?? null;
            slotRanks[index] = slotMods[index] ? encounterRefinement.ranks[index] ?? slotMods[index]!.fusionLimit : 0;
        }
        finalPolarities = encounterRefinement.polarities;
        if (goal === "timeToKill") encounterScore = encounterRefinement.score;
        else windowDpsScore = encounterRefinement.score;
        encounterTimeToKillSeconds = encounterRefinement.timeToKillSeconds;
        encounterRefined = encounterRefinement.refined;
        encounterCandidatesEvaluated = encounterRefinement.candidatesEvaluated;
    }

    // Alternate the exact finite-encounter Arcane choice with legal one-mod
    // refinement. An Arcane can change which replacement is best, and that
    // replacement can in turn change the best Arcane.
    if (isFiniteEncounterGoal(goal) && optimizeArcane) {
        for (let pass = 0; pass < ARCANE_MOD_JOINT_REFINE_PASSES; pass++) {
            const selectedArcane = optimizeArcaneSlot(
                scoringWeapon,
                effectsForCurrentSlots(),
                goal,
                targetFaction,
                effectiveOpts,
            );
            const arcaneChanged = selectedArcane.arcane?.uniqueName !== arcane?.uniqueName ||
                selectedArcane.rank !== arcaneRank;
            setArcane(selectedArcane);
            if (!arcaneChanged) break;

            const encounterRefinement = refineBuildByExpectedEncounter(
                scoringWeapon,
                slotMods,
                slotRanks,
                finalPolarities,
                candidates,
                goal,
                contextualOpts,
                contextualExtraEffects,
                contextualArcaneEffect,
                contextualOpts.extraCapacitySlots ?? [],
                encounterSeeds,
            );
            for (let index = 0; index < slotCount; index++) {
                slotMods[index] = encounterRefinement.slots[index] ?? null;
                slotRanks[index] = slotMods[index]
                    ? encounterRefinement.ranks[index] ?? slotMods[index]!.fusionLimit
                    : 0;
            }
            finalPolarities = encounterRefinement.polarities;
            if (goal === "timeToKill") encounterScore = encounterRefinement.score;
            else windowDpsScore = encounterRefinement.score;
            encounterTimeToKillSeconds = encounterRefinement.timeToKillSeconds;
            encounterRefined = encounterRefined || encounterRefinement.refined;
            encounterCandidatesEvaluated = (encounterCandidatesEvaluated ?? 0) + encounterRefinement.candidatesEvaluated;
        }

        // Recheck after the bounded loop because its last mod replacement may
        // have changed the best Arcane. Keep the Arcane optimal for the reported
        // list even if the search reaches its pass limit before a fixed point.
        setArcane(optimizeArcaneSlot(
            scoringWeapon,
            effectsForCurrentSlots(),
            goal,
            targetFaction,
            effectiveOpts,
        ));
        // A time-zero kill is already the objective's lower bound; when no
        // Arcane was selected, the earlier exact score is still the final one.
        if (goal !== "timeToKill" || !(arcane === null && encounterTimeToKillSeconds !== null &&
            encounterTimeToKillSeconds !== undefined && encounterTimeToKillSeconds <= 1e-9)) {
            const finalEncounterEffects = contextualArcaneEffect
                ? [...effectsForCurrentSlots(), normalizeArcaneEffect(contextualArcaneEffect)]
                : effectsForCurrentSlots();
            const finalEncounter = expectedEncounterScoreForEffects(
                scoringWeapon,
                finalEncounterEffects,
                targetFaction,
                effectiveOpts.targetProfileOverride,
                effectiveOpts.conditionalState,
                isFiniteWindowDpsGoal(goal) ? FIXED_WINDOW_DPS_SECONDS : undefined,
            );
            if (goal === "timeToKill") encounterScore = finalEncounter.score;
            else windowDpsScore = finalEncounter.score;
            encounterTimeToKillSeconds = finalEncounter.timeToKillSeconds;
            encounterCandidatesEvaluated = (encounterCandidatesEvaluated ?? 0) + 1;
        }
    }

    // Main-slot refinement and Arcane selection can change the value of the
    // Exilus slot. Recheck it against the final build and the same objective.
    if (isFiniteEncounterGoal(goal) && optimizeExilus) {
        const finalMainEffects = slotMods.map((mod, index) => mod
            ? mod.effectsByRank[slotRanks[index] ?? mod.fusionLimit] ?? mod.effect : null);
        const selection = optimizeExilusSlot(
            scoringWeapon, availableMods, slotMods, slotRanks, finalPolarities, finalMainEffects,
            goal, targetFaction, exilusPolarity, effectiveOpts, contextualArcaneEffect, false,
        );
        exilusMod = selection.mod;
        exilusRank = selection.rank;
        finalExilusPolarity = selection.polarity;
        if (allowForma && capCfg) {
            const minimized = minimizePolaritiesByCapacity(
                paddedDefaults, slotMods, slotRanks, capCfg, effectiveOpts.extraCapacitySlots ?? [],
                exilusMod ? { mod: exilusMod, rank: exilusRank, basePolarity: exilusPolarity } : undefined,
                effectiveOpts.maxFormaCount, effectiveOpts.lockedSlotMask ?? [],
            );
            finalPolarities = minimized.mainPolarities;
            finalExilusPolarity = minimized.exilusPolarity;
        }
        contextualExtraEffects.length = 0;
        if (exilusMod) contextualExtraEffects.push(exilusMod.effectsByRank[exilusRank] ?? exilusMod.effect);
        contextualCapacitySlots = exilusMod
            ? [...(effectiveOpts.extraCapacitySlots ?? []), { mod: exilusMod, rank: exilusRank, polarity: finalExilusPolarity }]
            : (effectiveOpts.extraCapacitySlots ?? []);
        contextualOpts = getContextualOptions();
        if (optimizeArcane) {
            setArcane(optimizeArcaneSlot(scoringWeapon, effectsForCurrentSlots(), goal, targetFaction, effectiveOpts));
        }
        const finalEffects = contextualArcaneEffect
            ? [...effectsForCurrentSlots(), normalizeArcaneEffect(contextualArcaneEffect)] : effectsForCurrentSlots();
        const finalEncounter = expectedEncounterScoreForEffects(
            scoringWeapon, finalEffects, targetFaction, effectiveOpts.targetProfileOverride,
            effectiveOpts.conditionalState, isFiniteWindowDpsGoal(goal) ? FIXED_WINDOW_DPS_SECONDS : undefined,
        );
        if (goal === "timeToKill") encounterScore = finalEncounter.score;
        else windowDpsScore = finalEncounter.score;
        encounterTimeToKillSeconds = finalEncounter.timeToKillSeconds;
    }

    const originalCapCfg = opts.capacityConfig;
    const finalCapacitySlots = exilusMod
        ? [
            ...(effectiveOpts.extraCapacitySlots ?? []),
            { mod: exilusMod, rank: exilusRank, polarity: finalExilusPolarity },
        ]
        : (effectiveOpts.extraCapacitySlots ?? []);
    const capacityValid =
        !capCfg || fitsCapacity(slotMods, slotRanks, capCfg, finalPolarities, finalCapacitySlots);
    const needsCatalyst =
        !!(
            allowCatalyst &&
            originalCapCfg &&
            !originalCapCfg.hasCatalyst &&
            !fitsCapacity(slotMods, slotRanks, originalCapCfg, finalPolarities, finalCapacitySlots) &&
            fitsCapacity(slotMods, slotRanks, { ...originalCapCfg, hasCatalyst: true }, finalPolarities, finalCapacitySlots)
        );

    return {
        mods: slotMods.filter((m): m is ModEntry => m !== null),
        ranks: slotRanks.filter((_, i) => slotMods[i] !== null),
        slots: slotMods,
        slotRanks,
        slotPolarities: finalPolarities,
        needsCatalyst,
        capacityValid,
        exilusMod,
        exilusRank,
        exilusPolarity: exilusMod ? finalExilusPolarity : "",
        arcane,
        arcaneRank,
        ...(goal === "timeToKill"
            ? {
                encounterScore,
                encounterTimeToKillSeconds,
                encounterRefined,
                encounterCandidatesEvaluated,
            }
            : goal === "windowDps"
                ? {
                    windowDpsScore,
                    windowDpsDamage: windowDpsScore === undefined
                        ? undefined
                        : windowDpsScore * FIXED_WINDOW_DPS_SECONDS,
                    encounterTimeToKillSeconds,
                    encounterRefined,
                    encounterCandidatesEvaluated,
                }
                : {}),
    };
}

export function optimizeBuildCore(
    weapon: WeaponEntry,
    availableMods: ModEntry[] | null,
    goal: OptimizeGoal,
    slotCount: number,
    opts: OptimizerOptions = {},
): OptimizeResult {
    if (weapon.name === "Battacor" && weapon.selectedAttackName === "Secondary Fire") {
        if (goal !== "burst") {
            throw new Error("Battacor Alt-Fire optimization is supported only for direct single-target Burst; charge history, finite TTK, sustained DPS, and 5s Avg DPS are not modeled.");
        }
        if (normalizeBattacorAltFireChargeCount(opts.conditionalState?.battacorAltFireChargeCount) <= 0) {
            throw new Error("Battacor Alt-Fire Burst optimization needs at least one current charge (1–3). Primary-fire kill and charge-refill history are not modeled.");
        }
    }
    const attackModelLimitation = opts.buildForAttack?.modelLimitation ?? weapon.selectedAttackModelLimitation;
    if (attackModelLimitation) {
        throw new Error(
            `Optimization is unavailable for ${weapon.selectedAttackName ?? opts.buildForAttack?.name ?? weapon.name}: ` +
            `${attackModelLimitation.reason} Wiki: ${attackModelLimitation.sourceUrl}`,
        );
    }

    const burstOnlyModelLimitation = opts.buildForAttack?.burstOnlyModelLimitation ??
        weapon.selectedAttackBurstOnlyModelLimitation;
    if (burstOnlyModelLimitation && goal !== "burst") {
        throw new Error(
            `Optimization is unavailable for ${weapon.selectedAttackName ?? opts.buildForAttack?.name ?? weapon.name} with ${goal}: ` +
            `${burstOnlyModelLimitation.reason} Wiki: ${burstOnlyModelLimitation.sourceUrl}`,
        );
    }

    const autoSpoolTimingLimitation = opts.buildForAttack?.autoSpoolTimingLimitation ??
        weapon.selectedAttackAutoSpoolTimingLimitation;
    if (isFiniteEncounterGoal(goal) && autoSpoolTimingLimitation) {
        const objectiveName = goal === "timeToKill" ? "Expected TTK" : "5s Avg DPS";
        throw new Error(
            `${objectiveName} is unavailable for ${weapon.selectedAttackName ?? opts.buildForAttack?.name ?? weapon.name}: ` +
            `${autoSpoolTimingLimitation.reason} Wiki: ${autoSpoolTimingLimitation.sourceUrl}`,
        );
    }

    const maxOnlyOpts: OptimizerOptions = { ...opts, allowNonMaxRank: false };
    const maxOnlyResult = optimizeBuildInternal(weapon, availableMods, goal, slotCount, maxOnlyOpts);

    if (!opts.allowNonMaxRank) return maxOnlyResult;

    const nonMaxResult = optimizeBuildInternal(weapon, availableMods, goal, slotCount, opts);
    if (!resultUsesAnyNonMaxed(nonMaxResult)) return maxOnlyResult;

    const scoreOptions = [
        opts.targetFaction ?? "",
        opts.buildForAttack,
        opts.conditionalState,
        opts.targetProfileOverride,
        opts.preEquippedEffects,
        opts.warframeArmor,
        opts.warframeMaxEnergy,
        opts.warframeEnergyPercent,
    ] as const;
    if (goal === "timeToKill" && maxOnlyResult.encounterScore !== undefined && nonMaxResult.encounterScore !== undefined) {
        return isExpectedEncounterBetter(
            {
                score: nonMaxResult.encounterScore,
                timeToKillSeconds: nonMaxResult.encounterTimeToKillSeconds ?? null,
            },
            {
                score: maxOnlyResult.encounterScore,
                timeToKillSeconds: maxOnlyResult.encounterTimeToKillSeconds ?? null,
            },
        ) ? nonMaxResult : maxOnlyResult;
    }
    const baseScore = scoreOptimizeResult(weapon, maxOnlyResult, goal, ...scoreOptions, opts.meleeStanceCombo);
    const nonMaxScore = scoreOptimizeResult(weapon, nonMaxResult, goal, ...scoreOptions, opts.meleeStanceCombo);
    return nonMaxScore > baseScore ? nonMaxResult : maxOnlyResult;
}

// ── Build reasoning ───────────────────────────────────────────────────────────

export interface BuildReasoningStep {
    modName: string;
    rank: number;
    maxRank: number;
    why: string;
    statBefore: number;
    statAfter: number;
    delta: number;
    /** Null when removing the mod leaves a zero-score baseline, so no relative percentage exists. */
    pctGain: number | null;
    /** True when this mod is the gate that makes the selected objective scoreable. */
    requiredForObjective: boolean;
}

export interface BuildReasoning {
    goal: OptimizeGoal;
    targetFaction: string;
    steps: BuildReasoningStep[];
    /** Calculated weapon-stat context that explains the selected build's main synergies. */
    buildHighlights: string[];
    arcaneStep?: {
        name: string;
        rank?: number;
        statBefore: number;
        statAfter: number;
        delta: number;
        /** Null when removing the Arcane leaves a zero-score baseline. */
        pctGain: number | null;
        why: string;
    };
    summary: string;
    winningEdge: string;
    comparisonNote: string;
}

export interface BuildExplanationOptions {
    /** Effects fixed outside the optimized main slots, such as Incarnon or Exilus. */
    baseEffects?: (ModEffect | null)[];
    /** The selected arcane's optimizer-facing effect. */
    arcaneEffect?: Partial<ModEffect> | null;
    arcaneName?: string;
    arcaneRank?: number;
    meleeStanceCombo?: MeleeAverageDpsParameters;
    objectiveEncounter?: {
        damagePerSecond: number;
        timeToKillSeconds: number | null;
        refined: boolean;
        candidatesEvaluated: number;
    };
    fixedWindowObjective?: {
        damage: number;
        damagePerSecond: number;
        windowSeconds: number;
        timeToKillSeconds: number | null;
        refined: boolean;
        candidatesEvaluated: number;
    };
}

function goalLabel(goal: OptimizeGoal): string {
    switch (goal) {
        case "burst": return "Burst DPS";
        case "scaling": return "Sustained DPS";
        case "timeToKill": return "Expected TTK";
        case "windowDps": return "5s attack-window DPS";
        case "meleeDps": return "Wiki Stance DPS";
        case "tennokaiDps": return "Tennokai Cycle DPS";
        case "vileDischargeDps": return "Vile Discharge Cycle DPS";
    }
}

function formatExplanationNumber(value: number, digits = 1): string {
    return Number.isFinite(value) ? String(Number(value.toFixed(digits))) : "0";
}

function formatExplanationPercent(value: number): string {
    return `${formatExplanationNumber(value * 100)}%`;
}

function joinExplanationList(values: readonly string[]): string {
    if (values.length < 2) return values[0] ?? "";
    if (values.length === 2) return `${values[0]} and ${values[1]}`;
    return `${values.slice(0, -1).join(", ")}, and ${values[values.length - 1]}`;
}

function summarizeEffectStats(effect: Partial<ModEffect>): string[] {
    const value = (key: keyof ModEffect) => Number(effect[key] ?? 0);
    const parts: string[] = [];
    const signedPercent = (bonus: number, description: string) =>
        `${bonus < 0 ? "−" : "+"}${formatExplanationPercent(Math.abs(bonus))} ${description}`;
    const addPercent = (key: keyof ModEffect, description: string) => {
        const bonus = value(key);
        if (bonus !== 0) parts.push(signedPercent(bonus, description));
    };

    addPercent("damageBonus", "base weapon damage");
    addPercent("sentientIncisionDamageBonus", "additional damage matching the selected target's weakness (kept uncombined; does not scale its matching Status Effect DoT)");
    addPercent("heavyAttackDamageBonus", "base damage on Heavy Attacks");
    addPercent("slamAttackDamageBonus", "Slam Damage on eligible melee slams");
    addPercent("critChanceBonus", "of base Critical Chance");
    addPercent("heavyAttackCritChanceBonus", "of base Critical Chance on Heavy Attacks");
    addPercent("slideAttackCritChanceBonus", "of base Critical Chance on slide attacks");
    addPercent("comboCritChanceBonus", "of base Critical Chance per combo tier above 1×");
    addPercent("finalCritChanceBonus", "percentage points of Critical Chance");
    addPercent("weakPointCritChanceBonus", "Critical Chance on weak-point hits");
    addPercent("deadlyManeuversHeadshotCritChanceBonus", "headshot Critical Chance for the next two shots after a dodge (Burst snapshot only)");
    addPercent("critMultBonus", "Critical Damage");
    addPercent("strainInfectionCritDamagePerCyst", "Critical Damage per active Strain Infection cyst (Burst only)");
    addPercent("strainFeverDamagePerCyst", "Damage per active Strain cyst on Helminth Claws (Burst only)");
    addPercent("criticalMutationCritChanceAndDamagePerKill", "Critical Chance and Critical Damage per prior kill (Burst snapshot only)");
    if (value("finalCritMultiplierBonus") !== 0) {
        parts.push(`${value("finalCritMultiplierBonus") < 0 ? "−" : "+"}${formatExplanationNumber(Math.abs(value("finalCritMultiplierBonus")))}× Critical Damage`);
    }
    addPercent("statusChanceBonus", "Status Chance");
    addPercent("areaDamageStatusChanceBonus", "Status Chance on area attacks");
    addPercent("comboStatusChanceBonus", "Status Chance per combo tier above 1×");
    addPercent("finalStatusChanceBonus", "percentage points of Status Chance");
    addPercent("multishotBonus", "Multishot");
    addPercent("multishotDamageBonus", "damage on extra projectiles");
    addPercent("fireRateBonus", "Fire Rate");
    addPercent("chargeRateBonus", "Charge Rate on eligible charged attacks");
    addPercent("attackSpeedBonus", "Melee Attack Speed");
    if (value("swipeAdditionalEnemyCount") > 0) {
        parts.push(`up to ${formatExplanationNumber(value("swipeAdditionalEnemyCount"), 0)} additional targets per Kavat Claw strike`);
    }
    if (value("swipeAttackRangeBonusMeters") > 0) {
        parts.push(`+${formatExplanationNumber(value("swipeAttackRangeBonusMeters"))}m Kavat Claw reach`);
    }
    addPercent("magazineBonus", "magazine capacity");
    if (value("magazineCapacityFlatBonus") !== 0) {
        const flatMagazineCapacity = value("magazineCapacityFlatBonus");
        parts.push(`${flatMagazineCapacity > 0 ? "+" : "−"}${formatExplanationNumber(Math.abs(flatMagazineCapacity), 0)} Magazine Capacity`);
    }
    addPercent("reloadSpeedBonus", "reload speed");
    if (value("directHitReloadSpeedBonus") > 0) {
        parts.push(`${formatExplanationPercent(value("directHitReloadSpeedBonus"))} Reload Speed for ${formatExplanationNumber(value("directHitReloadSpeedDurationSeconds"))}s after each direct grenade hit; encounter timing treats each modeled hit as the trigger, leaves the first attack unbuffed, and uses the bonus on later reloads while active`);
    }
    addPercent("statusDurationBonus", "Status Duration");
    addPercent("statusDamageBonus", "Status Damage");
    addPercent("targetStatusDamageVulnerabilityBonus", "target Status Damage vulnerability after the required Heat hit");
    addPercent("headshotMultiplierBonus", "headshot damage");
    addPercent("bodyshotDamageBonus", "bodyshot damage");
    addPercent("weakPointDamageBonus", "weak-point damage");
    if (value("springLoadedBroadheadDamageBonus") !== 0) {
        parts.push(`${signedPercent(value("springLoadedBroadheadDamageBonus"), "damage to one hit")}${value("springLoadedBroadheadMinDistanceMeters") > 0 ? ` when the target is beyond ${formatExplanationNumber(value("springLoadedBroadheadMinDistanceMeters"))}m` : " under its listed distance condition"}`);
    }
    addPercent("ammoEfficiencyBonus", "ammo efficiency");
    addPercent("directDamagePerStatusBonus", "weapon damage per distinct active status type on the target");
    addPercent("conditionOverloadDamagePerStatusBonus", "Melee Damage per distinct active status type on the target");
    addPercent("heavyAttackEfficiencyBonus", "Heavy Attack Efficiency");
    addPercent("heavyAttackWindUpBonus", "Heavy Attack wind-up speed");
    addPercent("lifeStealBonus", "health restored from damage dealt");

    const damageTypes: Array<[keyof ModEffect, string]> = [
        ["impactBonus", "Impact"], ["punctureBonus", "Puncture"], ["slashBonus", "Slash"],
        ["heatBonus", "Heat"], ["coldBonus", "Cold"], ["electricityBonus", "Electricity"],
        ["toxinBonus", "Toxin"], ["blastBonus", "Blast"], ["gasBonus", "Gas"],
        ["magneticBonus", "Magnetic"], ["viralBonus", "Viral"], ["corrosiveBonus", "Corrosive"],
        ["radiationBonus", "Radiation"], ["voidBonus", "Void"], ["tauBonus", "Tau"], ["trueBonus", "True"],
    ];
    for (const [key, type] of damageTypes) addPercent(key, `${type} damage`);

    for (const [type, chance] of Object.entries(effect.independentStatusProcChanceByType ?? {})) {
        if (typeof chance === "number" && chance > 0) {
            parts.push(`${formatExplanationPercent(chance)} base chance to add a ${type} Status Effect per hit (scales with Status Chance)`);
        }
    }
    if (value("shatteringImpactBaseArmorPerHit") > 0) {
        parts.push(`removes ${formatExplanationNumber(value("shatteringImpactBaseArmorPerHit"), 0)} base Armor per qualifying melee hit`);
    }
    if (value("punchThrough") !== 0) {
        parts.push(`${value("punchThrough") < 0 ? "−" : "+"}${formatExplanationNumber(Math.abs(value("punchThrough")))} Punch-Through`);
    }
    if (value("projectileSpeedBonus") !== 0) parts.push(signedPercent(value("projectileSpeedBonus"), "Projectile Speed"));
    if (value("accuracyBonus") !== 0) parts.push(signedPercent(value("accuracyBonus"), "Accuracy"));
    if (value("blastRadiusBonus") !== 0) parts.push(signedPercent(value("blastRadiusBonus"), "blast radius"));
    if (value("beamRangeBonus") !== 0) parts.push(signedPercent(value("beamRangeBonus"), "beam range"));
    if (value("rangeBonus") !== 0) parts.push(signedPercent(value("rangeBonus"), "weapon range"));
    if (value("comboDurationBonus") !== 0) {
        const duration = value("comboDurationBonus");
        parts.push(`${duration < 0 ? "−" : "+"}${formatExplanationNumber(Math.abs(duration))}s Combo Duration`);
    }
    if (value("comboDurationBaseBonus") !== 0) {
        parts.push(signedPercent(value("comboDurationBaseBonus"), "weapon-base Combo Duration"));
    }
    if (value("initialComboBonus") !== 0) parts.push(`+${formatExplanationNumber(value("initialComboBonus"), 0)} starting Melee Combo points`);
    if (value("comboCountChanceBonus") !== 0) parts.push(`${formatExplanationPercent(value("comboCountChanceBonus"))} chance to gain an extra Melee Combo point`);
    if (value("blockingComboCountChanceBonus") !== 0) parts.push(`${formatExplanationPercent(value("blockingComboCountChanceBonus"))} chance to gain an extra Melee Combo point per successful blocked enemy attack`);
    if (value("liftedComboCountChanceBonus") !== 0) parts.push(`${formatExplanationPercent(value("liftedComboCountChanceBonus"))} Additional Combo Count Chance on Lifted targets (Tennokai Cycle DPS assumption)`);
    if (value("firstShotMagazineDamageBonus") !== 0) {
        parts.push(signedPercent(value("firstShotMagazineDamageBonus"), "damage on the first shot after reloading"));
    }
    if (value("lastShotMagazineDamageBonus") !== 0) {
        parts.push(signedPercent(value("lastShotMagazineDamageBonus"), "damage on the final ammo-consuming shot in an eligible magazine"));
    }
    if (value("sentientSurgeMagazineRefillPerKill") > 0) {
        parts.push(`${formatExplanationPercent(value("sentientSurgeMagazineRefillPerKill"))} of the magazine refilled from reserves per qualifying kill (not scored)`);
    }
    if (value("forcedImpactProcsPerMeleeHit") > 0) {
        parts.push(`${formatExplanationNumber(value("forcedImpactProcsPerMeleeHit"), 0)} guaranteed Impact applications per eligible melee hit`);
    }
    if (effect.knockdownOnMeleeHit) parts.push("knocks down susceptible targets; the damage score does not credit this utility");
    if (effect.physicalDamageConversion) {
        parts.push(`converts base physical damage to ${effect.physicalDamageConversion[0].toUpperCase()}${effect.physicalDamageConversion.slice(1)}`);
    }
    if (effect.elementalDamageConversion) {
        parts.push(`converts primary claw elemental damage to ${effect.elementalDamageConversion[0].toUpperCase()}${effect.elementalDamageConversion.slice(1)}`);
    }
    if (effect.fireRateLocked) parts.push("locks ranged Fire Rate at the weapon's unmodified value");
    if (value("nightwatchNapalmEffect") > 0) parts.push("enables Nightwatch Napalm on eligible Ogris Rocket Explosions");
    if (value("vigilanteSetModCount") > 0) parts.push("counts as one Vigilante set piece");
    if (value("gladiatorSetModCount") > 0) parts.push("counts as one Gladiator set piece");
    if (value("niraSetModCount") > 0) parts.push("counts as one Nira's set piece");
    if (value("sacrificialSetModCount") > 0) parts.push("counts as one Sacrificial set piece");
    if (value("nextMagazineStatusChancePerShot") > 0) {
        parts.push(`${formatExplanationPercent(value("nextMagazineStatusChancePerShot"))} Status Chance added per shot in the next magazine`);
    }
    if (value("nextMagazineMultishotPerShot") > 0) {
        parts.push(`${formatExplanationPercent(value("nextMagazineMultishotPerShot"))} Multishot added per shot in the next magazine`);
    }
    if (value("nextMagazineMaxStacks") > 0) {
        parts.push(`stacks up to ${formatExplanationNumber(value("nextMagazineMaxStacks"), 0)} shots into the next magazine`);
    }
    if (value("impactStatusAppliesMagneticChance") > 0) {
        parts.push(`${formatExplanationPercent(value("impactStatusAppliesMagneticChance"))} chance for an Impact Status Effect to also apply Magnetic`);
    }
    if (value("impactStatusAppliesSlashChance") > 0) {
        parts.push(`${formatExplanationPercent(value("impactStatusAppliesSlashChance"))} chance for an Impact Status Effect to also apply Slash`);
    }
    if (value("impactStatusExtraProcLowFireRateThreshold") > 0 && value("impactStatusExtraProcLowFireRateMultiplier") > 0) {
        parts.push(`Impact-to-Status conversion is multiplied by ${formatExplanationNumber(value("impactStatusExtraProcLowFireRateMultiplier"))} below ${formatExplanationNumber(value("impactStatusExtraProcLowFireRateThreshold"))} Fire Rate`);
    }
    if (value("perHitCritChanceBonus") > 0) {
        parts.push(`${formatExplanationPercent(value("perHitCritChanceBonus"))} Critical Chance added on each later hit in the magazine; the calculated build stat averages this ramp across expected magazine hits`);
    }
    if (value("critAppliesSlashChance") > 0) {
        parts.push(`${formatExplanationPercent(value("critAppliesSlashChance"))} chance for a Critical Hit to apply Slash`);
    }
    if (value("aoeElementalStatusSpreadChance") > 0) {
        parts.push(`${formatExplanationPercent(value("aoeElementalStatusSpreadChance"))} chance for an Electricity Status Effect to spread the attack's elemental Status Effects within ${formatExplanationNumber(value("aoeElementalStatusSpreadRadius"))}m; nearby-target coverage depends on the encounter settings`);
    }
    if (effect.nonCriticalHitDamageProcs?.length) {
        for (const proc of effect.nonCriticalHitDamageProcs) {
            parts.push(`${formatExplanationPercent(proc.chance)} chance for a non-critical hit to trigger a separate ${formatExplanationNumber(1 + proc.damageBonus)}× damage hit`);
        }
    }
    if (effect.meleeComboTriggeredProcDistributions?.length) {
        for (const distribution of effect.meleeComboTriggeredProcDistributions) {
            const statusTypes = distribution.types?.map((type) => type[0].toUpperCase() + type.slice(1));
            parts.push(`${formatExplanationNumber(distribution.count, 0)} ${distribution.mode === "uniform" ? "evenly weighted" : "damage-weighted"} Status Effect roll${distribution.count === 1 ? "" : "s"} on eligible Heavy Attacks${distribution.minimumComboMultiplier > 1 ? ` at ${formatExplanationNumber(distribution.minimumComboMultiplier)}× combo or higher` : ""}${statusTypes?.length ? ` (${joinExplanationList(statusTypes)})` : ""}`);
        }
    }
    if (value("factionDamageBonus") > 0) {
        parts.push(`×${formatExplanationNumber(1 + value("factionDamageBonus"), 2)} damage against ${effect.targetFaction ?? "the selected faction"}`);
    }
    return parts;
}

function summarizeConditionalEffect(
    conditional: NonNullable<ModEffect["conditionalEffects"]>[number],
): string {
    const trigger = conditional.trigger.replace(/([A-Z])/g, " $1").toLowerCase();
    const qualifiers = [
        conditional.durationSeconds > 0 ? `${conditional.durationSeconds}s` : "",
        conditional.requiresAiming ? "while aiming" : "",
        conditional.requiresPrimaryFire ? "Primary Fire only" : "",
        conditional.maxStacks > 1 ? `up to ${conditional.maxStacks} stacks` : "",
        conditional.requiredStatusType ? `requires ${conditional.requiredStatusType} status` : "",
        conditional.requiredTargetStatusType ? `requires ${conditional.requiredTargetStatusType} target status` : "",
    ].filter(Boolean);
    const stats = summarizeEffectStats(conditional.stats);
    const details = stats.length > 0 ? stats.join(", ") : "conditional effect";
    return `${trigger}${qualifiers.length > 0 ? ` (${qualifiers.join(", ")})` : ""}: ${details}`;
}

export function explainBuild(
    weapon: WeaponEntry,
    chosenMods: ModEntry[],
    chosenRanks: number[],
    goal: OptimizeGoal,
    targetFaction = "",
    buildForAttack?: WeaponAttack | null,
    conditionalState?: ConditionalState,
    targetProfileOverride?: TargetProfileOverride,
    explanationOptions: BuildExplanationOptions = {},
): BuildReasoning {
    const scoringWeapon = makeWeaponForAttack(weapon, buildForAttack);
    const slotCount = chosenMods.length;
    const fullSlots: (ModEntry | null)[] = [...chosenMods];
    const fullRanks: (number | undefined)[] = chosenMods.map((mod, index) => chosenRanks[index] ?? mod.fusionLimit);
    const scoreSlotsForExplanation = (
        mods: (ModEntry | null)[],
        ranks: (number | undefined)[],
        arcaneEffect: Partial<ModEffect> | null | undefined = explanationOptions.arcaneEffect,
    ) => {
        if (goal === "windowDps") {
            const effects: (ModEffect | null)[] = [
                ...(explanationOptions.baseEffects ?? []),
                ...mods.map((mod, index) => mod
                    ? mod.effectsByRank[ranks[index] ?? mod.fusionLimit] ?? mod.effect
                    : null),
                ...(arcaneEffect ? [normalizeArcaneEffect(arcaneEffect)] : []),
            ];
            return expectedEncounterScoreForEffects(
                scoringWeapon,
                effects,
                targetFaction,
                targetProfileOverride,
                conditionalState,
                FIXED_WINDOW_DPS_SECONDS,
            ).score;
        }
        return scoreSlots(
            scoringWeapon,
            mods,
            ranks,
            goal,
            targetFaction,
            arcaneEffect,
            explanationOptions.baseEffects ?? [],
            conditionalState,
            targetProfileOverride,
            undefined,
            explanationOptions.meleeStanceCombo,
        );
    };
    const fullScore = scoreSlotsForExplanation(fullSlots, fullRanks);
    const baseScore = scoreSlotsForExplanation(
        Array(slotCount).fill(null),
        Array(slotCount).fill(undefined),
    );
    const targetAssumptions = getTargetProfileAssumptions(targetFaction, targetProfileOverride);
    const statsConditionalState = goal === "meleeDps"
        ? { mode: "initial" as const }
        : goal === "burst"
            ? conditionalState
            : withoutBurstOnlyConditionalAssumptions(conditionalState);
    const statsOptions = {
        statusImmuneTypes: targetAssumptions.statusImmuneTypes,
        statusStackCaps: targetAssumptions.statusStackCaps,
        hitLocation: {
            headshotRate: targetAssumptions.headshotHitRate,
            headshotMultiplier: targetAssumptions.headshotMultiplier,
            criticalHeadshotMultiplier: targetAssumptions.criticalHeadshotMultiplier,
            headIsWeakPoint: targetAssumptions.headIsWeakPoint,
        } satisfies HitLocationDamageProfile,
        isEximusTarget: targetAssumptions.isEximusTarget,
        targetHasOverguard: targetAssumptions.overguard > 0,
        conditionalState: statsConditionalState,
        includeDoTTickDetails: false,
    };
    const fixedEffects = explanationOptions.baseEffects ?? [];
    const baselineStats = calculateBuild(scoringWeapon, fixedEffects, targetFaction, statsOptions).modded;
    const selectedEffects = [
        ...fixedEffects,
        ...chosenMods.map((mod, index) => mod.effectsByRank[fullRanks[index] ?? mod.fusionLimit] ?? mod.effect),
        ...(explanationOptions.arcaneEffect ? [normalizeArcaneEffect(explanationOptions.arcaneEffect)] : []),
    ];
    const selectedStats = calculateBuild(scoringWeapon, selectedEffects, targetFaction, statsOptions).modded;
    const changed = (before: number, after: number) => Math.abs(before - after) > 1e-9;
    const buildHighlights: string[] = [];
    const selectedSwipeModIndex = chosenMods.findIndex((mod) => mod.path === SWIPE_MOD_PATH);
    const selectedSwipeEffect = selectedSwipeModIndex >= 0
        ? chosenMods[selectedSwipeModIndex]?.effectsByRank[fullRanks[selectedSwipeModIndex] ?? 0]
        : undefined;
    const configuredSwipeTargets = scoringWeapon.tags.includes("KAVAT_WEAPON")
        ? normalizeSwipeTargetCount(targetProfileOverride?.nearbySwipeTargetCount)
        : 0;
    const selectedSwipeTargetCap = Math.max(0, Math.floor(selectedSwipeEffect?.swipeAdditionalEnemyCount ?? 0));
    const modeledSwipeTargets = Math.min(configuredSwipeTargets, selectedSwipeTargetCap);
    const swipeGroupScoreActive = selectedSwipeEffect !== undefined && modeledSwipeTargets > 0 &&
        (goal === "burst" || goal === "scaling");
    if (selectedSwipeEffect) {
        if (swipeGroupScoreActive) {
            const groupEquivalent = 1 + swipeAdditionalTargetDamageFactor(modeledSwipeTargets);
            const rangeBonus = Math.max(0, selectedSwipeEffect.swipeAttackRangeBonusMeters ?? 0);
            buildHighlights.push(
                `Swipe group estimate includes ${modeledSwipeTargets} additional same-profile target${modeledSwipeTargets === 1 ? "" : "s"} per strike (entered ${configuredSwipeTargets}; rank cap ${selectedSwipeTargetCap}) and uses 0.8 follow-through for each successive target, about ${formatExplanationNumber(groupEquivalent, 2)} primary-target equivalents in total. The entered count assumes targets are within Swipe's +${formatExplanationNumber(rangeBonus)}m reach; spacing, target selection, and companion movement are not simulated. This affects Burst/Scaling optimizer scores only; single-target stats, finite TTK, and 5s Avg DPS do not include it. Wiki: https://wiki.warframe.com/w/Swipe and https://wiki.warframe.com/w/Blocking#Follow_Through`,
            );
        } else {
            buildHighlights.push(
                "Swipe adds rank-based Kavat Claw range and multi-target hits, but this objective has no supported Swipe group score. Auto Optimize excludes Swipe here; finite TTK and 5s Avg DPS remain single-target.",
            );
        }
    }
    const selectedVulcanBlitzModIndex = chosenMods.findIndex((mod) => mod.path === VULCAN_BLITZ_MOD_PATH);
    const selectedVulcanBlitzEffect = selectedVulcanBlitzModIndex >= 0
        ? chosenMods[selectedVulcanBlitzModIndex]?.effectsByRank[fullRanks[selectedVulcanBlitzModIndex] ?? 0]
        : undefined;
    const configuredVulcanBlitzNeighbors = scoringWeapon.name === "Jat Kittag"
        ? normalizeVulcanBlitzEnemyCount(targetProfileOverride?.nearbyVulcanBlitzEnemyCount)
        : 0;
    const configuredVulcanBlitzDistance = normalizeVulcanBlitzAverageDistanceMeters(
        targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters,
    );
    const vulcanBlitzContext = {
        selectedWeaponName: scoringWeapon.name,
        selectedAttackName: scoringWeapon.selectedAttackName,
        selectedAttackIsAreaDamage: scoringWeapon.selectedAttackIsAreaDamage,
        selectedGoal: goal,
        targetHasOverguard: targetAssumptions.overguard > 0,
        targetHasShields: targetAssumptions.shields > 0,
        selectedVulcanBlitzEnemyCount: configuredVulcanBlitzNeighbors,
        selectedVulcanBlitzAverageDistanceMeters: configuredVulcanBlitzDistance,
    };
    const vulcanBlitzGroupScoreActive = selectedVulcanBlitzEffect !== undefined &&
        isVulcanBlitzBurstContextSupported(selectedVulcanBlitzEffect, vulcanBlitzContext);
    if (selectedVulcanBlitzEffect) {
        if (vulcanBlitzGroupScoreActive) {
            const radius = Math.max(0, selectedVulcanBlitzEffect.vulcanBlitzRadiusMeters ?? 0);
            const falloff = radius > 0 ? Math.max(0, 1 - configuredVulcanBlitzDistance / radius) : 0;
            buildHighlights.push(
                `Vulcan Blitz Burst group estimate treats each scored Normal Attack event as a fresh same-profile health-only primary target that the expected direct hit kills. It adds one flat ${formatExplanationNumber(selectedVulcanBlitzEffect.vulcanBlitzBlastDamage ?? 0, 0)} Blast plus ${formatExplanationPercent(selectedVulcanBlitzEffect.vulcanBlitzMaxHealthPercent ?? 0)} of that target's starting Health as a Max Health proxy to ${configuredVulcanBlitzNeighbors} neighbors at a mean ${configuredVulcanBlitzDistance.toFixed(1)}m distance (${formatExplanationPercent(falloff)} falloff within the selected ${formatExplanationNumber(radius, 1)}m rank radius). Same-profile defenses and line of sight are assumed; Shields/Overguard and Shield Gate are not sequenced, neighbor depletion and explosion kills do not chain, stealth's 8× bonus is excluded, and Scaling/finite TTK/5s Avg DPS remain single-target. Wiki: https://wiki.warframe.com/w/Vulcan_Blitz`,
            );
        } else {
            buildHighlights.push(
                "Vulcan Blitz contributes only to Jat Kittag Normal Attack Burst with at least one same-profile neighbor inside the selected rank radius. The estimate requires an expected direct one-hit kill, assumes line of sight and starting Health as Max Health, and excludes recursive explosion kills and stealth's 8× bonus. Auto Optimize skips the mod outside this snapshot; Scaling, finite TTK, and 5s Avg DPS remain single-target.",
            );
        }
    }
    const selectedAcidShellsModIndex = chosenMods.findIndex((mod) => mod.path === ACID_SHELLS_MOD_PATH);
    const selectedAcidShellsEffect = selectedAcidShellsModIndex >= 0
        ? chosenMods[selectedAcidShellsModIndex]?.effectsByRank[fullRanks[selectedAcidShellsModIndex] ?? 0]
        : undefined;
    const configuredAcidShellsNeighbors = scoringWeapon.name === "Sobek" || scoringWeapon.name === "Kuva Sobek"
        ? normalizeAcidShellsEnemyCount(targetProfileOverride?.nearbyAcidShellsEnemyCount)
        : 0;
    const configuredAcidShellsDistance = normalizeAcidShellsAverageDistanceMeters(
        targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters,
    );
    const acidShellsContext = {
        selectedWeaponName: scoringWeapon.name,
        selectedAttackName: scoringWeapon.selectedAttackName,
        selectedAttackIsAreaDamage: scoringWeapon.selectedAttackIsAreaDamage,
        selectedGoal: goal,
        targetHasOverguard: targetAssumptions.overguard > 0,
        targetHasShields: targetAssumptions.shields > 0,
        selectedAcidShellsEnemyCount: configuredAcidShellsNeighbors,
        selectedAcidShellsAverageDistanceMeters: configuredAcidShellsDistance,
    };
    const acidShellsGroupScoreActive = selectedAcidShellsEffect !== undefined &&
        isAcidShellsBurstContextSupported(selectedAcidShellsEffect, acidShellsContext);
    if (selectedAcidShellsEffect) {
        if (acidShellsGroupScoreActive) {
            const radius = Math.max(0, selectedAcidShellsEffect.acidShellsRadiusMeters ?? 0);
            const falloff = radius > 0 ? Math.max(0, 1 - configuredAcidShellsDistance / radius) : 0;
            const maxHealthBasis = Number.isFinite(targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath)
                ? Math.max(0, targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath ?? 0)
                : targetAssumptions.health;
            buildHighlights.push(
                `Acid Shells Burst group estimate requires each scored Sobek Normal Attack event to kill a fresh same-profile health-only primary with its expected direct hit. It scores one ${formatExplanationNumber(selectedAcidShellsEffect.acidShellsCorrosiveDamage ?? 0, 0)} Corrosive hit plus ${formatExplanationPercent(selectedAcidShellsEffect.acidShellsMaxHealthPercent ?? 0)} of ${formatExplanationNumber(maxHealthBasis, 0)} pre-Steel-Path Max Health as Blast against ${configuredAcidShellsNeighbors} same-profile neighbors at a mean ${configuredAcidShellsDistance.toFixed(1)}m (${formatExplanationPercent(falloff)} falloff within the selected ${formatExplanationNumber(radius, 1)}m rank radius). ${targetProfileOverride?.isSteelPathTarget ? "Steel Path Max Health is divided by 2.5 before applying the rank percentage." : "Starting target Health is the Max Health proxy."} Line of sight is assumed; the explosion cannot crit or apply status, and neighbor depletion/chained deaths are excluded. Shields/Overguard, Scaling, finite TTK, and 5s Avg DPS remain outside this snapshot. Wiki: https://wiki.warframe.com/w/Acid_Shells`,
            );
        } else {
            buildHighlights.push(
                "Acid Shells is modeled only for Sobek/Kuva Sobek Normal Attack Burst with entered same-profile neighbors inside the rank radius and an expected direct one-hit kill against a health-only primary. The on-death explosion uses linear falloff and assumed line of sight, has no crit/status, and does not chain; Auto Optimize skips the mod outside this snapshot. Scaling, finite TTK, and 5s Avg DPS remain single-target.",
            );
        }
    }
    const selectedThermomagneticShellsModIndex = chosenMods.findIndex((mod) => mod.path === THERMAGNETIC_SHELLS_MOD_PATH);
    const selectedThermomagneticShellsEffect = selectedThermomagneticShellsModIndex >= 0
        ? chosenMods[selectedThermomagneticShellsModIndex]?.effectsByRank[fullRanks[selectedThermomagneticShellsModIndex] ?? 0]
        : undefined;
    const isDetronProfile = ["Detron", "Mara Detron", "Tenet Detron"].includes(scoringWeapon.name);
    const configuredThermomagneticShellsNeighbors = isDetronProfile
        ? normalizeThermomagneticShellsEnemyCount(targetProfileOverride?.nearbyThermomagneticShellsEnemyCount)
        : 0;
    const configuredThermomagneticShellsDistance = normalizeThermomagneticShellsAverageDistanceMeters(
        targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters,
    );
    const thermomagneticShellsContext = {
        selectedWeaponName: scoringWeapon.name,
        selectedAttackName: scoringWeapon.selectedAttackName,
        selectedAttackIsAreaDamage: scoringWeapon.selectedAttackIsAreaDamage,
        selectedGoal: goal,
        targetHasOverguard: targetAssumptions.overguard > 0,
        targetHasShields: targetAssumptions.shields > 0,
        selectedThermomagneticShellsEnemyCount: configuredThermomagneticShellsNeighbors,
        selectedThermomagneticShellsAverageDistanceMeters: configuredThermomagneticShellsDistance,
    };
    const thermomagneticShellsGroupScoreActive = selectedThermomagneticShellsEffect !== undefined &&
        isThermomagneticShellsBurstContextSupported(selectedThermomagneticShellsEffect, thermomagneticShellsContext);
    if (selectedThermomagneticShellsEffect) {
        if (thermomagneticShellsGroupScoreActive) {
            const radius = Math.max(0, selectedThermomagneticShellsEffect.thermomagneticShellsRadiusMeters ?? 0);
            const falloff = radius > 0 ? Math.max(0, 1 - configuredThermomagneticShellsDistance / radius) : 0;
            const maxHealthBasis = Number.isFinite(targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath)
                ? Math.max(0, targetProfileOverride?.acidShellsMaxHealthBeforeSteelPath ?? 0)
                : targetAssumptions.health / (targetProfileOverride?.isSteelPathTarget === true ? 2.5 : 1);
            buildHighlights.push(
                `Thermagnetic Shells Burst group estimate assumes each scored Detron Normal Attack event kills a fresh same-profile health-only primary. It adds ${formatExplanationNumber(selectedThermomagneticShellsEffect.thermomagneticShellsMagneticDamage ?? 0, 0)} Magnetic plus ${formatExplanationPercent(selectedThermomagneticShellsEffect.thermomagneticShellsMaxHealthPercent ?? 0)} of ${formatExplanationNumber(maxHealthBasis, 0)} pre-Steel-Path Max Health as Blast to ${configuredThermomagneticShellsNeighbors} same-profile neighbors at a mean ${configuredThermomagneticShellsDistance.toFixed(1)}m (${formatExplanationPercent(falloff)} falloff within the selected ${formatExplanationNumber(radius, 1)}m rank radius). Steel Path Health is divided by 2.5 when active; line of sight and same-profile defenses are assumed. Neighbor depletion/chained kills are excluded; Shields/Overguard, Scaling, finite TTK, and 5s Avg DPS remain outside this snapshot. Wiki: https://wiki.warframe.com/w/Thermagnetic_Shells`,
            );
        } else {
            buildHighlights.push(
                "Thermagnetic Shells is modeled only for Detron-family Normal Attack Burst with entered same-profile neighbors inside the selected rank radius and an expected direct one-hit kill against a health-only primary. The on-death explosion uses linear falloff and assumed line of sight; neighbor depletion/chained deaths are excluded. Auto Optimize skips the mod outside this snapshot; Shields/Overguard, Scaling, finite TTK, and 5s Avg DPS remain unscored.",
            );
        }
    }
    const selectedCombustionBeamModIndex = chosenMods.findIndex((mod) => mod.path === COMBUSTION_BEAM_MOD_PATH);
    const selectedCombustionBeamEffect = selectedCombustionBeamModIndex >= 0
        ? chosenMods[selectedCombustionBeamModIndex]?.effectsByRank[fullRanks[selectedCombustionBeamModIndex] ?? 0]
        : undefined;
    const configuredCombustionBeamNeighbors = scoringWeapon.tags.includes("BEAM")
        ? normalizeCombustionBeamEnemyCount(targetProfileOverride?.nearbyCombustionBeamEnemyCount)
        : 0;
    const configuredCombustionBeamDistance = normalizeCombustionBeamAverageDistanceMeters(
        targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters,
    );
    const combustionBeamContext = {
        selectedWeaponHasBeamCompatibility: scoringWeapon.tags.includes("BEAM"),
        selectedAttackName: scoringWeapon.selectedAttackName,
        selectedAttackIsAreaDamage: scoringWeapon.selectedAttackIsAreaDamage,
        selectedGoal: goal,
        targetHasOverguard: targetAssumptions.overguard > 0,
        targetHasShields: targetAssumptions.shields > 0,
        selectedCombustionBeamEnemyCount: configuredCombustionBeamNeighbors,
        selectedCombustionBeamAverageDistanceMeters: configuredCombustionBeamDistance,
    };
    const combustionBeamGroupScoreActive = selectedCombustionBeamEffect !== undefined &&
        isCombustionBeamBurstContextSupported(selectedCombustionBeamEffect, combustionBeamContext);
    if (selectedCombustionBeamEffect) {
        if (combustionBeamGroupScoreActive) {
            const radius = Math.max(0, selectedCombustionBeamEffect.combustionBeamRadiusMeters ?? 0);
            const falloff = radius > 0 ? Math.max(0, 1 - configuredCombustionBeamDistance / radius) : 0;
            buildHighlights.push(
                `Combustion Beam Burst group estimate treats each scored Normal Attack event as a fresh same-profile health-only primary killed by the expected direct hit, then scores ${formatExplanationNumber(selectedCombustionBeamEffect.combustionBeamBlastDamage ?? 0, 0)} Blast against ${configuredCombustionBeamNeighbors} same-profile neighbors at a mean ${configuredCombustionBeamDistance.toFixed(1)}m (${formatExplanationPercent(falloff)} falloff within the selected ${formatExplanationNumber(radius, 1)}m rank radius). Intermediate rank radii are evenly interpolated between the Wiki's 3m R0 and 18m R5 endpoints. It applies the selected faction bonus only, assumes line of sight, and treats the sourced short death delay as immediate. The explosion has no crit/status; neighbor depletion and recursive kills are excluded. Shields/Overguard, Scaling, finite TTK, and 5s Avg DPS remain outside this snapshot. Wiki: https://wiki.warframe.com/w/Combustion_Beam`,
            );
        } else {
            buildHighlights.push(
                "Combustion Beam is scored only for a primary Beam Normal Attack Burst against a health-only target with entered same-profile neighbors inside the selected rank radius. The expected direct hit must kill a fresh primary; its separate Blast uses linear falloff, faction bonus only, and assumed line of sight. Intermediate rank radii are evenly interpolated between the Wiki's 3m R0 and 18m R5 endpoints. The short death delay is treated as immediate; neighbor depletion and recursive kills are excluded. Auto Optimize skips the mod outside this snapshot; Scaling, finite TTK, and 5s Avg DPS remain single-target.",
            );
        }
    }
    if (goal === "tennokaiDps") {
        const attackPair = findSupportedTennokaiAttackPair(scoringWeapon);
        if (attackPair) {
            const regularHits = Math.max(1, Math.min(20, Math.floor(
                conditionalState?.tennokaiRegularHitsBetweenHeavy ?? 4,
            )));
            const heavyName = scoringWeapon.attacks[attackPair.heavyAttackIndex]?.name ?? "Heavy Attack";
            buildHighlights.push(
                `Tennokai Cycle DPS scores ${regularHits} Normal Attack hit(s) before each ${heavyName} over the expected opportunity/combo timeline. It applies direct hits and melee Slash Bleed ticks to the current target pools, stops old ticks on death, then repeats an identical target. Other status effects, nearby targets, melee-range checks, and numeric Heavy Attack wind-up are excluded.`,
            );
        }
    }
    if (goal === "vileDischargeDps") {
        const maximumCharge = selectedEffects.reduce(
            (maximum, effect) => Math.max(maximum, effect?.vileDischargeMaximumDamage ?? 0),
            0,
        );
        if (maximumCharge > 0) {
            buildHighlights.push(
                `Vile Discharge Cycle DPS models four Embolist Normal Attack charge/release cycles at the selected ${maximumCharge.toLocaleString()} charge cap. The model releases when the cap is reached, waits through magazine reloads and the sourced 1/2.5s Alt-Fire action lock, and resolves primary hits plus expected timed DoT ticks against repeated identical targets. Each release adds a 10 Impact contact hit and a separate Toxin explosion with the current target centered; configured 0–3m and 3–6m neighbors receive area-uniform average falloff estimates (the Wiki only specifies approximately 80% falloff at 6m). Direct Alt-Fire crit/status are excluded. Stored charge uses a deterministic raw-damage estimate capped against remaining target pools before enemy defenses; status rolls and overkill are mean-field assumptions.`
            );
        }
    }
    if (selectedStats.sentientIncisionDamageType && selectedStats.sentientIncisionDamageBonus > 0) {
        buildHighlights.push(
            `Sentient Incision adds ${formatExplanationPercent(selectedStats.sentientIncisionDamageBonus)} isolated ${selectedStats.sentientIncisionDamageType[0].toUpperCase()}${selectedStats.sentientIncisionDamageType.slice(1)} damage for the selected target. The bonus is added after elemental combination and does not scale the matching DoT seed. ${targetAssumptions.overguard > 0 ? "Because this target starts with Overguard, Burst uses its Corrosive snapshot; finite TTK, sustained, and fixed-window scoring are unavailable because the element changes when Overguard breaks." : "The target has no initial Overguard, so this selected faction element remains fixed during the modeled encounter."}`,
        );
    }
    const headWeakPointHitShare = selectedStats.hitLocation.canHeadshot === false
        ? 0
        : selectedStats.hitLocation.headshotRate ?? 0;
    if (selectedStats.hitLocation.headIsWeakPoint && headWeakPointHitShare > 0 &&
        (selectedStats.hitLocation.weakPointDamageBonus !== 0 || selectedStats.hitLocation.weakPointCritChanceBonus !== 0)) {
        buildHighlights.push(`Weak-point bonuses apply to the selected head at the configured ${(headWeakPointHitShare * 100).toFixed(1)}% hit share. Direct hits add 1.5× the Weak-point Damage bonus to the head multiplier; DoT seeds use the Wiki multiplier × (1 + bonus) rule, and Weak-point Critical Chance applies on those hits. Non-head weakpoints and critical-tier promotion are not modeled.`);
    }
    const primaryFireWeakPointConditional = selectedEffects
        .flatMap((effect) => effect?.conditionalEffects ?? [])
        .find((conditional) => conditional.trigger === "onWeakPointHit" && conditional.requiresPrimaryFire === true);
    if (primaryFireWeakPointConditional) {
        const conditionalMode = conditionalState?.mode ?? DEFAULT_CONDITIONAL_STATE.mode;
        const isAltFire = /\balt[- ]?fire\b/i.test(scoringWeapon.selectedAttackName ?? "");
        const maxStacks = Math.max(1, primaryFireWeakPointConditional.maxStacks ?? 1);
        if (conditionalMode === "initial") {
            buildHighlights.push("The initial state starts with no Pain Points stacks; this score does not assume a weak-point hit history.");
        } else if (conditionalMode === "fullyStacked" || conditionalMode === "custom") {
            const assumedStacks = conditionalMode === "fullyStacked"
                ? maxStacks
                : Math.max(0, Math.min(maxStacks, conditionalState?.externalStacks ?? 0));
            const stateLabel = conditionalMode === "fullyStacked" ? "fully stacked" : "custom";
            buildHighlights.push(`The ${stateLabel} scenario assumes ${assumedStacks} Pain Points stack${assumedStacks === 1 ? "" : "s"} without replaying weak-point hits. Primary Fire is the live trigger; this selected state supplies the stacks as a scenario override, including on Alt-Fire. Area coverage is not scored.`);
        } else if (isAltFire) {
            buildHighlights.push("Pain Points' Primary Fire weak-point trigger is inactive for this Alt-Fire attack row.");
        } else if (!selectedStats.hitLocation.headIsWeakPoint || headWeakPointHitShare <= 0) {
            buildHighlights.push("Pain Points has no modeled activations because the selected target and configured head-hit share produce no weak-point hits.");
        } else {
            buildHighlights.push(`Pain Points uses a steady-state single-target estimate from the configured head-hit share, attack rate, and projectile count. Qualifying projectile hits are treated as independent arrivals; the active count is capped at ${maxStacks} over the preceding ${primaryFireWeakPointConditional.durationSeconds} seconds, and all stacks expire ${primaryFireWeakPointConditional.durationSeconds} seconds after the latest hit. Only Primary Fire qualifies; area coverage is not scored.`);
        }
    }
    if (changed(baselineStats.critChance, selectedStats.critChance) ||
        changed(baselineStats.critMultiplier, selectedStats.critMultiplier)) {
        buildHighlights.push(`Critical stats for this attack: Critical Chance ${formatExplanationPercent(selectedStats.critChance)} (configured baseline ${formatExplanationPercent(baselineStats.critChance)}); Critical Damage ${formatExplanationNumber(selectedStats.critMultiplier)}× (configured baseline ${formatExplanationNumber(baselineStats.critMultiplier)}×).`);
    }
    if (selectedStats.strainInfectionCritDamageBonus > 0) {
        buildHighlights.push(`Strain Infection Burst scoring assumes ${selectedStats.strainInfectionCystsAtImpact} active cysts at impact and adds ${formatExplanationPercent(selectedStats.strainInfectionCritDamageBonus)} Critical Damage. The selected count stays static within that calculation; cyst growth, erosion timing, and average uptime are not modeled. Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude this assumption.`);
    }
    if (selectedStats.strainFeverDamageBonus > 0) {
        buildHighlights.push(`Strain Fever Burst scoring for Helminth Claws assumes ${selectedStats.strainInfectionCystsAtImpact} active cysts at impact and adds ${formatExplanationPercent(selectedStats.strainFeverDamageBonus)} additive Damage. The selected count stays static within that calculation; cyst growth, eruption timing, and average uptime are not modeled. Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude this assumption. The Wiki's +240% note conflicts with its per-rank values and the Update 37 correction; the planner follows the rank values.`);
    }
    if (selectedStats.dreadfulKillshotBonus > 0) {
        buildHighlights.push(`Basmu's Dreadful Killshot Burst score assumes ${formatExplanationNumber(selectedStats.dreadfulKillshotCurrentHealth, 0)} current Warframe Health and adds ${formatExplanationPercent(selectedStats.dreadfulKillshotBonus)} each to additive weapon Damage and Status Chance after rounding down to 20% increments (360% cap). Current Health is held static; health buffs and damage taken are not simulated. The assumption applies only to Burst scoring and Burst Auto Optimize; Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude it.`);
    }
    if (selectedStats.necrophagicVigorBonus > 0) {
        buildHighlights.push(`Hema's Necrophagic Vigor Burst score assumes ${formatExplanationNumber(selectedStats.necrophagicVigorHealthDrained, 0)} Health drained by the prior reload and adds ${formatExplanationPercent(selectedStats.necrophagicVigorBonus)} to both Critical Chance and Critical Damage. This assumes solo/host play because the Wiki reports a non-host client bug. Magazine refill and subsequent Health changes are not simulated; the snapshot applies only to Burst scoring and Burst Auto Optimize. Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude it.`);
    }
    if (selectedStats.deadlyManeuversHeadshotCritChanceBonus > 0) {
        const shots = selectedStats.deadlyManeuversShotsRemaining;
        buildHighlights.push(`Deadly Maneuvers Burst scoring assumes ${shots} buffed shot${shots === 1 ? "" : "s"} remain after a dodge. Its rank-listed +${formatExplanationPercent(selectedStats.deadlyManeuversHeadshotCritChanceBonus)} headshot Critical Chance is applied multiplicatively after other bonuses (×${formatExplanationNumber(1 + selectedStats.deadlyManeuversHeadshotCritChanceBonus, 0)} on each buffed headshot), and the score averages that state across the next two shots. The configured headshot share controls how often those shots use the bonus. Dodge timing and shot history are not simulated; Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude this snapshot.`);
    }
    if (selectedStats.criticalPrecisionCritChanceBonus > 0) {
        buildHighlights.push(`Critical Precision Burst scoring assumes ${selectedStats.criticalPrecisionHeadshotProjectiles} prior headshot projectiles. The selected rank adds ${formatExplanationPercent(selectedStats.criticalPrecisionCritChanceBonus)} to base Critical Chance, additively with similar mods and capped at +500%. Missed-burst decay and shot history are not simulated; non-Burst scoring objectives exclude this snapshot.`);
    }
    if (selectedStats.unseenDreadCritDamageBonus > 0) {
        buildHighlights.push(`Unseen Dread Burst scoring assumes Dread is invisible and adds ${formatExplanationPercent(selectedStats.unseenDreadCritDamageBonus)} Critical Damage. The bonus can come from any invisibility source, but the augment's three-enemy trigger and five-second duration/history are not simulated. Area coverage, Scaling, sustained DPS, finite TTK, and fixed-window scoring exclude this snapshot.`);
    }
    if (selectedStats.criticalMutationBonus > 0) {
        buildHighlights.push(`Critical Mutation Burst scoring assumes ${selectedStats.criticalMutationPriorKills} prior kill${selectedStats.criticalMutationPriorKills === 1 ? "" : "s"}. The selected rank adds ${formatExplanationPercent(selectedStats.criticalMutationBonus)} to base Critical Chance and Critical Damage, capped at +300% for each. Stack changes, including grenade-hit reduction, are not simulated; reload grenade rows, finite TTK, 5s Avg DPS, and non-Burst objectives exclude this snapshot.`);
    }
    if (selectedStats.battacorAltFireChargeCount > 0) {
        buildHighlights.push(`Battacor Alt-Fire Burst scoring assumes ${selectedStats.battacorAltFireChargeCount} of 3 charges at impact, multiplying damage by ×${formatExplanationNumber(selectedStats.battacorAltFireChargeMultiplier, 0)}. ${selectedStats.sentientBarrageEquipped ? "Sentient Barrage suppresses the contact explosion." : "The bounded direct single-target sequence includes one same-target contact explosion, which is not Multishot-scaled."} Primary-fire kill/refill history, Punch Through, multi-target coverage, finite TTK, sustained DPS, and fixed-window scoring are not modeled.`);
    }
    if (selectedStats.sentientBarrageCritChanceAndDamageBonus > 0) {
        buildHighlights.push(`Sentient Barrage is assumed ready for this next discharge after its full-charge activation. Its selected rank adds ${formatExplanationPercent(selectedStats.sentientBarrageCritChanceAndDamageBonus)} to base Critical Chance and Critical Damage. The readiness snapshot is editable; charge/refill history and infinite Body Punch Through are not simulated.`);
    }
    if (changed(baselineStats.statusChance, selectedStats.statusChance)) {
        buildHighlights.push(`Status Chance for this attack: ${formatExplanationPercent(selectedStats.statusChance)} (configured baseline ${formatExplanationPercent(baselineStats.statusChance)}).`);
    }
    if (selectedStats.fluxOverdriveOscillatingStatusChanceBonus > 0) {
        buildHighlights.push(`Flux Overdrive's fixed additive Status Chance bonus for the selected rank remains active. This Burst snapshot adds ${formatExplanationPercent(selectedStats.fluxOverdriveOscillatingStatusChanceBonus)} multiplicatively to resulting Status Chance for this direct hit. The Wiki's short max-rank description says +150% to +250%, which conflicts with its detailed rank table/notes; this score follows the detailed table/notes. Beam firing history and the average oscillation over finite TTK, sustained DPS, and fixed-window DPS are not modeled; those objectives exclude the snapshot.`);
    }
    if (changed(baselineStats.multishot, selectedStats.multishot)) {
        buildHighlights.push(`Expected projectiles per trigger: ${formatExplanationNumber(selectedStats.multishot, 2)} (configured baseline ${formatExplanationNumber(baselineStats.multishot, 2)}).`);
    }
    if (changed(baselineStats.fireRate, selectedStats.fireRate)) {
        const rateLabel = scoringWeapon.category === "Melee" || scoringWeapon.category === "Arch-Melee" ? "Melee attacks per second" : "Fire Rate";
        buildHighlights.push(`${rateLabel}: ${formatExplanationNumber(selectedStats.fireRate, 2)} (configured baseline ${formatExplanationNumber(baselineStats.fireRate, 2)}).`);
    }
    if (changed(baselineStats.directDamagePerStatusBonus, selectedStats.directDamagePerStatusBonus)) {
        buildHighlights.push(`Direct weapon damage gains ${formatExplanationPercent(selectedStats.directDamagePerStatusBonus)} per distinct active Status Effect type on the target; the realized bonus depends on which statuses are active.`);
    }
    if (changed(baselineStats.conditionOverloadDamagePerStatusBonus, selectedStats.conditionOverloadDamagePerStatusBonus)) {
        buildHighlights.push(`Melee Damage gains ${formatExplanationPercent(selectedStats.conditionOverloadDamagePerStatusBonus)} per distinct active Status Effect type on the target; this does not assume every status type is present.`);
    }
    if (changed(baselineStats.factionDamageBonus, selectedStats.factionDamageBonus)) {
        buildHighlights.push(`Damage bonus against ${targetFaction || "the selected faction"}: ${formatExplanationPercent(selectedStats.factionDamageBonus)} (configured baseline ${formatExplanationPercent(baselineStats.factionDamageBonus)}).`);
    }
    if (changed(baselineStats.dotDps, selectedStats.dotDps)) {
        buildHighlights.push(`Modeled steady-state Status Effect damage: ${formatExplanationNumber(selectedStats.dotDps, 1)} damage/s (configured baseline ${formatExplanationNumber(baselineStats.dotDps, 1)} damage/s). This is the planner's expected DoT estimate, not a random combat result.`);
    }

    const steps: BuildReasoningStep[] = chosenMods.map((mod, index) => {
        const withoutSlots = [...fullSlots];
        const withoutRanks = [...fullRanks];
        withoutSlots[index] = null;
        withoutRanks[index] = undefined;
        const scoreWithout = scoreSlotsForExplanation(withoutSlots, withoutRanks);
        const delta = fullScore - scoreWithout;
        const pctGain = scoreWithout > 0 ? (delta / scoreWithout) * 100 : null;
        const requiredForObjective = goal === "vileDischargeDps" &&
            mod.path === VILE_DISCHARGE_MOD_PATH && fullScore > 0 && scoreWithout <= 0;
        const rank = chosenRanks[index] ?? mod.fusionLimit;
        const e    = mod.effectsByRank[rank] ?? mod.effect;
        const parts = summarizeEffectStats(e);
        for (const conditional of e.conditionalEffects ?? []) {
            parts.push(summarizeConditionalEffect(conditional));
        }
        const unmodeledLines = getUnmodeledDamageEffectLines(mod, rank, {
            headIsWeakPoint: targetAssumptions.headIsWeakPoint,
            selectedAttackName: weapon.selectedAttackName,
            selectedAttackTrigger: weapon.trigger,
            selectedAttackIsAreaDamage: weapon.selectedAttackIsAreaDamage,
            targetFaction,
            targetHasOverguard: targetAssumptions.overguard > 0,
            targetHasShields: targetAssumptions.shields > 0,
            selectedAttackUsesSlamDamageBonus: weapon.selectedAttackUsesSlamDamageBonus === true,
            selectedWeaponName: weapon.name,
            selectedAttackHeadshotRate: targetAssumptions.headshotHitRate,
            deadlyManeuversShotsRemaining: normalizeDeadlyManeuversShotsRemaining(conditionalState?.deadlyManeuversShotsRemaining),
            criticalPrecisionHeadshotProjectiles: normalizeCriticalPrecisionHeadshotProjectiles(
                conditionalState?.criticalPrecisionHeadshotProjectiles,
            ),
            unseenDreadInvisibilityActive: conditionalState?.unseenDreadInvisibilityActive === true,
            criticalMutationPriorKills: normalizeCriticalMutationPriorKills(conditionalState?.criticalMutationPriorKills),
            necrophagicVigorHealthDrained: normalizeNecrophagicVigorHealthDrained(conditionalState?.necrophagicVigorHealthDrained),
            targetHasLiftedStatus: normalizeExternalStatusTypes(conditionalState?.externalStatusTypes).includes("lifted"),
            strainInfectionCystsAtImpact: conditionalState?.strainInfectionCystsAtImpact,
            selectedTennokaiBlockedHitsBetweenHeavy: conditionalState?.tennokaiBlockedHitsBetweenHeavy ?? 0,
            selectedVulcanBlitzEnemyCount: weapon.name === "Jat Kittag"
                ? normalizeVulcanBlitzEnemyCount(targetProfileOverride?.nearbyVulcanBlitzEnemyCount)
                : 0,
            selectedVulcanBlitzAverageDistanceMeters: weapon.name === "Jat Kittag"
                ? normalizeVulcanBlitzAverageDistanceMeters(targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters)
                : 0,
            selectedAcidShellsEnemyCount: weapon.name === "Sobek" || weapon.name === "Kuva Sobek"
                ? normalizeAcidShellsEnemyCount(targetProfileOverride?.nearbyAcidShellsEnemyCount)
                : 0,
            selectedAcidShellsAverageDistanceMeters: weapon.name === "Sobek" || weapon.name === "Kuva Sobek"
                ? normalizeAcidShellsAverageDistanceMeters(targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters)
                : 0,
            selectedThermomagneticShellsEnemyCount: ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name)
                ? normalizeThermomagneticShellsEnemyCount(targetProfileOverride?.nearbyThermomagneticShellsEnemyCount)
                : 0,
            selectedThermomagneticShellsAverageDistanceMeters: ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name)
                ? normalizeThermomagneticShellsAverageDistanceMeters(targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters)
                : 0,
            selectedTargetIsSteelPath: targetProfileOverride?.isSteelPathTarget === true,
            selectedSwipeTargetCount: weapon.tags.includes("KAVAT_WEAPON")
                ? normalizeSwipeTargetCount(targetProfileOverride?.nearbySwipeTargetCount)
                : 0,
            selectedGoal: goal,
        });
        const rankNote = rank < mod.fusionLimit ? ` (rank ${rank}/${mod.fusionLimit})` : "";
        const effectSummary = requiredForObjective
            ? "Required to enable the Vile Discharge cycle objective."
            : parts.length > 0
                ? `Provides ${joinExplanationList(parts)}.`
                : "No direct effect is summarized here; its value may come from an interaction or utility outside this damage summary.";
        const scoreComparison = requiredForObjective
            ? `With this mod, the complete build scores ${fullScore.toFixed(1)} in the selected model; removing it leaves this objective unsupported at ${scoreWithout.toFixed(1)}.`
            : pctGain === null
                ? `With this mod, the complete build scores ${fullScore.toFixed(1)} in the selected model; without it, the same build scores ${scoreWithout.toFixed(1)}. Percentage change is undefined from a zero-score baseline.`
                : `With this mod, the complete build scores ${fullScore.toFixed(1)} in the selected model; without it, the same build scores ${scoreWithout.toFixed(1)} (${delta >= 0 ? `a ${pctGain.toFixed(1)}% increase` : `a ${Math.abs(pctGain).toFixed(1)}% decrease`} relative to the build without this mod).`;

        return {
            modName: mod.name, rank, maxRank: mod.fusionLimit,
            why: `${effectSummary}${rankNote} ${scoreComparison}${unmodeledLines.length > 0 ? ` Not scored: ${unmodeledLines.join(" ")}` : ""}`,
            statBefore: scoreWithout, statAfter: fullScore, delta, pctGain, requiredForObjective,
        };
    });

    const arcaneStep = explanationOptions.arcaneEffect
        ? (() => {
            const scoreWithoutArcane = scoreSlotsForExplanation(fullSlots, fullRanks, null);
            const delta = fullScore - scoreWithoutArcane;
            const pctGain = scoreWithoutArcane > 0 ? (delta / scoreWithoutArcane) * 100 : null;
            const contribution = pctGain === null
                ? `With this Arcane, the complete build scores ${fullScore.toFixed(1)} in the selected model; without it, the same build scores ${scoreWithoutArcane.toFixed(1)}. Percentage change is undefined from a zero-score baseline.`
                : `With this Arcane, the complete build scores ${fullScore.toFixed(1)} in the selected model; without it, the same build scores ${scoreWithoutArcane.toFixed(1)} (${delta >= 0 ? `a ${pctGain.toFixed(1)}% increase` : `a ${Math.abs(pctGain).toFixed(1)}% decrease`} relative to the build without this Arcane).`;
            const arcaneEffect = normalizeArcaneEffect(explanationOptions.arcaneEffect);
            const arcaneParts = summarizeEffectStats(arcaneEffect);
            for (const conditional of arcaneEffect.conditionalEffects ?? []) {
                arcaneParts.push(summarizeConditionalEffect(conditional));
            }
            const arcaneSummary = arcaneParts.length > 0
                ? `Provides ${joinExplanationList(arcaneParts)}. `
                : "Its modeled stat details are not listed here. ";
            return {
                name: explanationOptions.arcaneName ?? "Selected arcane",
                rank: explanationOptions.arcaneRank,
                statBefore: scoreWithoutArcane,
                statAfter: fullScore,
                delta,
                pctGain,
                why: `${explanationOptions.arcaneRank === undefined ? "" : `Rank ${explanationOptions.arcaneRank}. `}${arcaneSummary}${contribution}`,
            };
        })()
        : undefined;

    const totalGain  = baseScore > 0 ? ((fullScore - baseScore) / baseScore) * 100 : 0;
    const totalMultiplier = baseScore > 0 ? fullScore / baseScore : 0;
    const strongestContributions = [...steps]
        .filter((step) => step.delta > 0)
        .sort((left, right) => right.delta - left.delta)
        .slice(0, 3);
    const scoreImprovingRemovals = [...steps]
        .filter((step) => step.delta < 0)
        .sort((left, right) => left.delta - right.delta)
        .slice(0, 3);
    const winningEdge = strongestContributions.length > 0
        ? `The largest score gains from keeping a mod in the full build, compared with removing it, are ${strongestContributions.map((step) => step.requiredForObjective
            ? `${step.modName} (required; removing it makes the objective unsupported)`
            : `${step.modName} (${step.pctGain === null ? "percentage change undefined" : `${step.pctGain >= 0 ? "+" : ""}${step.pctGain.toFixed(1)}%`})`).join(", ")}. These individual comparisons overlap, so they do not add up to the total build gain.`
        : scoreImprovingRemovals.length > 0
            ? `Removing ${scoreImprovingRemovals.map((step) => step.modName).join(", ")} improves the score in this target and model; review these selected mods.`
            : "Removing any one selected mod does not improve the score in this target and model.";
    const targetLabel = goal === "meleeDps"
        ? `using the selected Wiki Neutral-combo estimate${targetFaction ? ` and ${targetFaction} faction mod` : ""}`
        : targetFaction ? `vs ${targetFaction}` : "against the balanced target estimate";
    const { innerCount: nearbyEnemyCount, outerCount: nearbyGasOuterEnemyCount } =
        normalizeElectricGasNeighborCounts(
            targetProfileOverride?.nearbyEnemyCount,
            targetProfileOverride?.nearbyGasOuterEnemyCount,
        );
    const hasExplicitTargetPools = !!targetProfileOverride && [
        targetProfileOverride.health,
        targetProfileOverride.shields,
        targetProfileOverride.overguard,
        targetProfileOverride.armor,
    ].some((value) => Number.isFinite(value));
    const targetDetail = goal === "windowDps" && hasExplicitTargetPools
        ? " using the entered target pools; only damage applied to this target is scored, with neighbor collateral excluded"
        : goal === "vileDischargeDps" && hasExplicitTargetPools
            ? ` using the entered target pools and defenses; four rank-cap cycles repeat the same profile after kills, with the explosion centered on the selected target${nearbyEnemyCount > 0 ? ` and ${nearbyEnemyCount} same-profile neighbors in 0–3m` : ""}${nearbyGasOuterEnemyCount > 0 ? ` and ${nearbyGasOuterEnemyCount} same-profile neighbors in 3–6m` : ""}`
        : goal === "tennokaiDps" && hasExplicitTargetPools
            ? " using the entered target pools and defenses; the same target profile repeats after direct or Bleed-tick kills, with adjacent targets excluded"
        : goal !== "meleeDps" && hasExplicitTargetPools
            ? ` using the entered current-level pool and status assumptions${nearbyEnemyCount > 0 ? ` plus ${nearbyEnemyCount} same-profile nearby target${nearbyEnemyCount === 1 ? "" : "s"} inside 3m for Electric/Gas status damage` : ""}${nearbyGasOuterEnemyCount > 0 ? ` plus ${nearbyGasOuterEnemyCount} Gas target${nearbyGasOuterEnemyCount === 1 ? "" : "s"} in the 3–6m annulus, with area-uniform coverage from the steady-state cloud radius` : ""}${vulcanBlitzGroupScoreActive ? ` plus ${configuredVulcanBlitzNeighbors} Vulcan Blitz neighbor${configuredVulcanBlitzNeighbors === 1 ? "" : "s"} at a mean ${configuredVulcanBlitzDistance.toFixed(1)}m` : ""}${combustionBeamGroupScoreActive ? ` plus ${configuredCombustionBeamNeighbors} Combustion Beam neighbor${configuredCombustionBeamNeighbors === 1 ? "" : "s"} at a mean ${configuredCombustionBeamDistance.toFixed(1)}m` : ""}`
        : "";
    const groupScoreLabels = [
        ...(swipeGroupScoreActive ? ["Swipe"] : []),
        ...(vulcanBlitzGroupScoreActive ? ["Vulcan Blitz"] : []),
        ...(combustionBeamGroupScoreActive ? ["Combustion Beam"] : []),
    ];
    const scoreLabel = groupScoreLabels.length > 0
        ? `${groupScoreLabels.join(", ")} group score estimate${groupScoreLabels.length > 1 ? "s" : ""}`
        : goal === "timeToKill"
        ? "Screening proxy score"
        : goal === "windowDps" ? "Exact 5s attack-window average"
        : goal === "meleeDps" ? "Raw stance DPS estimate"
        : goal === "tennokaiDps" ? "Four-cycle direct + Slash Bleed DPS estimate"
        : goal === "vileDischargeDps" ? "Four-cycle direct + DoT + Alt-Fire DPS estimate" : "Selected build score";
    const encounterSummary = goal === "timeToKill" && explanationOptions.objectiveEncounter
        ? explanationOptions.objectiveEncounter.timeToKillSeconds === null
            ? ` Finite expected encounter reached its safety cap; fallback damage rate ${explanationOptions.objectiveEncounter.damagePerSecond.toFixed(1)}/s.`
            : ` Finite expected encounter TTK ${explanationOptions.objectiveEncounter.timeToKillSeconds.toFixed(2)}s at ${explanationOptions.objectiveEncounter.damagePerSecond.toFixed(1)} damage/s.`
        : "";
    const fixedWindowSummary = goal === "windowDps" && explanationOptions.fixedWindowObjective
        ? ` Damage events occurring during the half-open [0, ${explanationOptions.fixedWindowObjective.windowSeconds.toFixed(1)}s) interval contribute ${explanationOptions.fixedWindowObjective.damage.toFixed(1)} total damage, averaging ${explanationOptions.fixedWindowObjective.damagePerSecond.toFixed(1)} damage/s over the fixed window${explanationOptions.fixedWindowObjective.timeToKillSeconds === null ? " without defeating the target" : ` with a target defeat at ${explanationOptions.fixedWindowObjective.timeToKillSeconds.toFixed(2)}s`}. Status and attached-damage events at or after the endpoint, overkill, and attacks at the endpoint are excluded. Reload, kill, and other event-triggered mod buffs start inactive; their trigger history is not simulated.`
        : "";
    const initialChargeSummary = (goal === "timeToKill" || goal === "windowDps") && selectedStats.initialAttackDelaySeconds > 0
        ? ` The finite sequence assumes this charged attack starts uncharged and includes ${selectedStats.initialAttackDelaySeconds.toFixed(2)}s before its first hit.`
        : "";
    const summary    = `${goalLabel(goal)} ${targetLabel}${targetDetail}. ${scoreLabel}: ${fullScore.toFixed(1)}${baseScore > 0 ? ` (${totalMultiplier.toFixed(1)}x unmodded; ${totalGain >= 0 ? "+" : ""}${totalGain.toFixed(1)}%)` : ""}.${encounterSummary}${fixedWindowSummary}${initialChargeSummary}`;
    const encounterSearchNote = !explanationOptions.objectiveEncounter || explanationOptions.objectiveEncounter.candidatesEvaluated <= 1
        ? " Locked slots kept the returned build fixed, so no replacement search was run."
        : explanationOptions.objectiveEncounter.refined
            ? " Finite-encounter refinement improved the screening build."
            : " No finite-encounter candidate improved the screening build.";

    return {
        goal,
        targetFaction,
        steps,
        arcaneStep,
        summary,
        winningEdge,
        buildHighlights,
        comparisonNote: goal === "meleeDps"
            ? "The optimizer uses Initial conditional state and the selected Wiki Neutral-combo direct and forced-Slash multipliers with approximate combo timing. It ranks the raw stance estimate, not target-specific TTK; stance hit sequences, status application histories, combo generation/decay, heavy-attack behavior, and contact/position rules remain outside this objective."
            : goal === "tennokaiDps"
                ? "The optimizer compares the same expected four-cycle Normal Attack / Heavy Attack or centered Heavy Slam timeline shown in the Tennokai panel, followed by its full Slash Bleed tail. Direct attacks and ordered Slash ticks apply to current target pools; ticks bypass armor, stop when their target dies, and the next event starts against an identical profile. Relentless Combination contributes its rank-scaled expected combo gains on Slash applications and each landed tick, updating later combo tiers. Tennokai Status Chance affects modeled Slash applications; other status effects remain excluded. Numeric Heavy Attack wind-up, adjacent-target damage, melee range, and Truth's Flame's player-side curse/syndicate effects are not scored. Each selected direct-hit event is assumed to connect, so Opportunity's Reach's range is informational while its opportunity-window bonus is scored. For a pool over 24 candidates, a one-cycle score narrows the search to up to 24 mod families, keeps representative ranks, and searches with a 10-state beam; up to 10 finalists are re-scored on four cycles. This bounded cycle score is not finite TTK, five-second DPS, or a global-optimality result."
            : goal === "vileDischargeDps"
                ? "The optimizer compares a four-cycle Embolist Normal Attack timeline with Vile Discharge required. Expected primary hits and timed DoT ticks fill the selected rank cap; each release applies a modded 10 Impact contact hit without crit, status, or Multishot, then a separate centered Toxin explosion. Configured same-profile targets in the 0–3m and 3–6m bands receive the explosion; their average falloff is area-uniform and linearly interpolated from full damage at center to 20% at 6m because the Wiki gives only an approximate edge value. Reloads, the 1/2.5s Alt-Fire action lock, target pool defenses, status immunity, and repeated identical targets are represented. The model assumes release at the cap; overkill uses a raw-pool cap before defenses, status rolls use deterministic expected counts, and attack/cycle timing is a discrete event estimate. Dynamic armor/status history is excluded. For pools over 24 candidates, a one-cycle score keeps up to 24 mod families and representative ranks, then the leading ten beam builds are rescored on four cycles before bounded local refinement. This bounded score is not finite TTK, five-second DPS, a random-proc sample, or proof of a global optimum."
            : goal === "timeToKill"
            ? `Beam search and per-mod rows use a fast sustained-damage proxy; the finite-encounter pass first scores up to 12 effect-diverse legal beam finalists, then tests up to ${ENCOUNTER_TTK_REFINE_PASSES} passes of ${ENCOUNTER_REFINE_CANDIDATE_LIMIT} legal one-mod additions or replacements plus up to ${ENCOUNTER_REFINE_REMOVAL_LIMIT} legal single-mod removals. Each pass reserves ${ENCOUNTER_REFINE_PROXY_SHORTLIST} places for proxy leaders, then covers distinct element transitions, output families, and mod-effect families. When that shortlist stalls on a Shield/Overguard target, it first exact-scores up to ${ENCOUNTER_TTK_PURE_ELEMENT_TRANSITION_LIMIT} directed pure-element transitions and ${ENCOUNTER_TTK_CRITICAL_STATUS_TRANSITION_LIMIT} critical/status alternatives; after that—or when an Arcane-dependent move improves the exact score—the optimizer screens legal two-mod replacements from a ${ENCOUNTER_PAIR_CANDIDATE_POOL_LIMIT}-mod family-diverse pool and finite-scores up to ${ENCOUNTER_PAIR_REFINE_CANDIDATE_LIMIT} candidates. If those moves stall, it exact-scores up to ${ENCOUNTER_RANK_REALLOCATION_PROXY_SHORTLIST} additional legal combinations that remove one mod and rank up another retained mod. Mixed-pool encounters requiring at least ${ENCOUNTER_TTK_MULTI_SWAP_MIN_ATTACKS} attacks that still stall receive one family-diverse four-mod replacement scan from up to ${ENCOUNTER_TTK_MULTI_SWAP_CANDIDATE_POOL_LIMIT} candidates, with up to ${ENCOUNTER_TTK_MULTI_SWAP_EXACT_LIMIT} combinations checked by the finite scorer. Every Expected TTK search then closes with up to ${ENCOUNTER_TTK_FINAL_EXACT_NEIGHBOR_PASSES} exact legal one-mod neighborhood passes, stopping when the neighborhood stalls. When Arcane optimization is enabled, every supplied candidate Arcane rank up to its owned-rank cap is exact-scored against the current mod list. For up to ${ARCANE_MOD_JOINT_PROXY_SHORTLIST_LIMIT} varied legal mod changes per pass, a fast Arcane estimate chooses a candidate effect and the complete finite-encounter score evaluates the combined move; small mod/Arcane pools are scored exactly. The Arcane is rechecked as the build changes, for up to ${ARCANE_MOD_JOINT_REFINE_PASSES} passes.${encounterSearchNote} A kill within 600 seconds outranks a capped encounter; shorter TTK wins between kills, and damage per second ranks builds when neither kills within the cap. Fractional status rolls remain mean-field estimates; this bounded search does not prove global optimality or random TTK.`
            : goal === "windowDps"
                ? `The optimizer screens builds with a fast sustained-damage proxy, then exact-scores legal effect-diverse finalists and bounded one-/two-mod additions, replacements, and single-mod removals. Its final fixed-window passes exact-scan the full legal one-mod neighborhood and keep improving until it stalls or reaches the pass cap. If earlier moves stall, it also exact-scores up to ${ENCOUNTER_RANK_REALLOCATION_PROXY_SHORTLIST} additional legal combinations that remove one mod and rank up another retained mod. When the target has Shields or Overguard, it exact-checks up to ${ENCOUNTER_MAGNETIC_DEFENSE_FACTION_CANDIDATE_LIMIT} faction-damage candidates against installed elemental slots, keeping only exact-score improvements. Attacks fire in the half-open [0, ${FIXED_WINDOW_DPS_SECONDS}s) interval; direct, status, and attached-damage events count only when they occur before the endpoint. Later status/attached events, attacks at the endpoint, and overkill are excluded, and damage stops when the target dies. Equal window scores prefer the shorter recorded kill time when both builds defeat the target. Realistic on-kill stacks start at zero because this objective does not reset targets; configured non-kill conditionals remain in effect. Damage/status outcomes are deterministic mean-field estimates, not Underframe's seeded sample mean. This bounded search does not prove global optimality or simulator/gameplay parity.`
            : `Each row re-scores the complete build with one mod removed. These effects overlap when mods interact; scores use the current optimizer model. When Arcane optimization is enabled, the optimizer checks a small, varied set of legal mod changes together with their Arcane effects, then rechecks the Arcane on the returned list. Small Arcane pools receive exact finite-encounter scoring. This bounded search and its leave-one-out rows do not prove a global optimum.`,
    };
}


