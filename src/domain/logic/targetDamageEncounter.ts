import {
    DAMAGE_TYPES,
    STATUS_DAMAGE_TYPES,
    STATUS_EFFECT_RULES,
    blastStackCapDetonationDamage,
    blastStackExpiryDamage,
    countStatusDamageTicks,
    ENEMY_SHIELD_GATE_BODY_DAMAGE_MULTIPLIER,
    ENEMY_SHIELD_GATE_DURATION_SECONDS,
    enemyArmorDamageMultiplier,
    STANDARD_ENEMY_ARMOR_CAP,
    factionDamageTypeModifier,
    gasCloudOuterAnnulusCoverage,
    gasCloudRadiusFromStacks,
    normalizeElectricGasNeighborCounts,
    MAGNETIC_BREAK_ELECTRIC_DAMAGE_PER_STACK,
    MAGNETIC_BREAK_ELECTRIC_DURATION_SECONDS,
    quantizeDamageContribution,
    type DamageType,
    type StatusDamageType,
} from "./damageRuleset";
import type {
    WeaponAutoSpoolCadenceRule,
    WeaponAutoSpoolShotSequenceRule,
    WeaponUniqueStatusType,
    WeaponAttackLingeringDamageRule,
} from "../catalog/weaponCatalog";
import { advanceDamageRampMultiplier, getInitialDamageRampMultiplier, getMagazineAttackPosition } from "./weaponDamageRamp";
import { getAutoSpoolShotSequenceState } from "./weaponAutoSpool";
import { avgHitDamageMultiplier, getHitDamageMultiplierOutcomes } from "./damageCalc";
import type {
    AttachedAttackTickProfile,
    DirectHitReloadSpeedRule,
    HitDamageMultiplierOutcome,
    HitLocationDamageProfile,
} from "./damageCalc";
import type { TimedConditionalDamageStack } from "./damageCalc";
import type { NonCriticalHitDamageProc } from "../catalog/modCatalog";
import {
    filterExternalStatusTypesForTarget,
    isUniqueStatusType,
    type ExternalStatusType,
    unionUniqueStatusTypes,
} from "./uniqueStatusRules";
import type {
    AttackDamageMultiplierOutcome,
    DirectPoolDamageOutcome,
    DirectTargetDamageInput,
    DirectTargetDamageResult,
} from "./targetDamageDirect";
import {
    calculateDirectDamageToInitialPools,
    getAttackDamageMultiplierOutcomes,
    getDiscreteProjectileCountOutcomes,
    getSupportedProjectileCountOutcomes,
} from "./targetDamageDirect";
import type {
    AttackEventTiming,
    HeatArmorStripState,
    MagneticBreakSourcePool,
    ScheduledStatusDamageContribution,
    ScheduledStatusTick,
    TargetDamagePool,
} from "./targetDamagePoolMath";
import {
    DOT_STATUS_COUNT_BITS,
    DOT_STATUS_COUNT_MASK,
    MAX_ENCOUNTER_ATTACK_DAMAGE_OUTCOMES,
    MAX_EXACT_DOT_PROCS_PER_TYPE,
    MAX_EXACT_JOINT_PROJECTILE_COUNT,
    MAX_EXACT_JOINT_STATUS_OUTCOMES,
    MAX_EXACT_JOINT_STATUS_ROLLS_PER_PROJECTILE,
    MAX_EXACT_JOINT_STATUS_TYPES_PER_EVENT,
    NEUTRAL_SAME_VOLLEY_STATUS_TYPES,
    TARGET_POOLS,
    addPools,
    armorFromRemainingBase,
    calculateStatusTickToTargetPools,
    clampProbability,
    countActiveExpiries,
    countAfterExpiries,
    createAttackEventTimeResolver,
    finiteNonNegative,
    finiteSigned,
    getHeatArmorStripAtTime,
    getReloadDurationAfterHit,
    hasAfterExpiries,
    heapPop,
    heapPush,
    isAfterEncounterTime,
    isEncounterTargetDefeated,
    mixHashNum,
    scaleStatusStacks,
    subtractPools,
    sumPools,
    zeroPools,
} from "./targetDamagePoolMath";
import type {
    EncounterPoolState,
    ExpectedBlastStackEntry,
    ExpectedStatusStackQueue,
    FractionalProjectileJointStatusProcCountDistribution,
    FractionalProjectilePoolConditionedStatusDistribution,
    GasCloudTickGroup,
    HeatDotState,
    HeatInheritanceState,
    HeatStatusApplicationOverride,
    JointStatusProcCountDistribution,
    PoolConditionedJointStatusProcCountDistribution,
    StatusProcCountOutcome,
    StatusProcCountSlot,
    StatusProcCountVectorOutcome,
    TimedDamageStackRuntime,
} from "./targetDamageStatusDist";
import {
    addStatusPresence,
    advanceTimedDamageStackRuntime,
    applyCappedStackExpiries,
    createTimedDamageStackRuntime,
    encounterPoolStatesEqual,
    expectedStatusPresence,
    hashEncounterPoolState,
    probabilityAtLeastOnePoissonArrival,
    probabilityAtLeastOneWeightedStatusType,
    recordTimedDamageStackTrigger,
    removeStatusPresence,
    sameStatusTypeSet,
    weightedProjectileStatusProcCountVectorDistribution,
    weightedStatusProcCountDistribution,
    weightedStatusProcCountVectorDistribution,
    weightedStatusTypePresenceDistributionPerProjectile,
    weightedTauSequencedProjectileStatusDistribution,
} from "./targetDamageStatusDist";

export interface ExpectedWeaponEncounterInput extends DirectTargetDamageInput {
    /** Experimental benchmark only: apply the active direct-per-status multiplier to status ticks. */
    diagnosticStatusTicksInheritDirectDamagePerStatusBonus?: boolean;
    /** Experimental benchmark only: snapshot the pre-attack direct-per-status multiplier into DoT applications. */
    diagnosticStatusProcsInheritDirectDamagePerStatusBonusAtApplication?: boolean;
    /** Source-backed charge time before the first attack, assuming an uncharged start. */
    initialAttackDelaySeconds?: number;
    /** Effective time between repeated trigger pulls. */
    attackIntervalSeconds: number;
    /** Number of attacks before a reload-like interruption. */
    shotsPerMagazine?: number;
    /** Stop after this many attack events when a selected form has finite separate ammunition. */
    attackCountLimit?: number;
    /** Treat ammunition as infinite, suppress magazine reloads, and ignore first-shot magazine bonuses. */
    infiniteAmmoActive?: boolean;
    /** Multiplicative bonus for the first ammo-consuming shot in every magazine. */
    firstShotMagazineDamageBonus?: number;
    /** Last-shot bonus applied to one hit; divided across the expected projectiles in that attack. */
    lastShotMagazineDamageBonus?: number;
    /** Reload time after each full magazine. */
    reloadDurationSeconds?: number;
    /** Direct hits refresh a timed reload-speed buff for later magazine reloads. */
    directHitReloadSpeedRule?: DirectHitReloadSpeedRule;
    /** Number of damage events in each burst, when this attack has burst metadata. */
    burstCount?: number;
    /** Delay between shots inside a burst, after fire-rate modifiers. */
    burstDelaySeconds?: number;
    /** Burst-start frequency, after fire-rate modifiers. */
    burstCycleRate?: number;
    /** Wiki-backed Auto-Spool fire-rate cadence for this selected attack. */
    autoSpoolCadenceRule?: WeaponAutoSpoolCadenceRule;
    /** Wiki-backed per-shot projectile and ammo ramp for this selected attack. */
    autoSpoolShotSequenceRule?: WeaponAutoSpoolShotSequenceRule;
    /** Hit behavior during the short enemy Shield Gate. Defaults to an ordinary body hit. */
    enemyShieldGateHitMode?: "body" | "weakspot" | "blockedArea";
    /** Status duration multiplier used when resolving the build's DoT totals. */
    statusDurationMultiplier?: number;
    /** Permanent target-side Status Damage vulnerability after a Hate hit on a Heat-afflicted target. */
    targetStatusDamageVulnerabilityBonus?: number;
    /** Probability that an external Heat status is active before the first attack. */
    initialHeatStatusPresenceProbability?: number;
    /** Maximum pool values for effects based on the target's starting defenses. */
    maxShields?: number;
    maxOverguard?: number;
    /** Additional same-profile enemies assumed inside Blast's 5m cap/death radial. */
    nearbyBlastEnemyCount?: number;
    /** Additional same-profile enemies assumed inside active Electricity/Gas radii. */
    nearbyElectricGasEnemyCount?: number;
    /** Additional Gas neighbors in the 3–6m annulus; coverage is uniform by area. */
    nearbyGasOuterEnemyCount?: number;
    /** Expected full-lifetime DoT damage seeded by one attack, by status type. */
    dotDamagePerAttackByType?: Partial<Record<StatusDamageType, number>>;
    /** Expected full-lifetime DoT damage from one application, by status type. */
    dotDamagePerApplicationByType?: Partial<Record<StatusDamageType, number>>;
    /** Full-lifetime weapon-seed damage per application before Condition Overload. */
    dotSeedDamagePerApplicationByType?: Partial<Record<StatusDamageType, number>>;
    /** Full-lifetime +1 accumulator share per application; this portion is not Condition Overload-scaled. */
    dotAccumulatorDamagePerApplicationByType?: Partial<Record<StatusDamageType, number>>;
    /** Seed-only damage from one Heat application, before the grouped +1 accumulator. */
    heatDotTickDamagePerProc?: number;
    /** The +1 accumulator's per-tick damage while an expected Heat group is active. */
    heatDotAccumulatorDamagePerTick?: number;
    /** Heat seed tick when a still-active external first Heat source supplies the inherited bonuses. */
    heatDotTickDamagePerProcWhenExternallyInherited?: number;
    /** Heat +1 accumulator tick when a still-active external first Heat source supplies inherited bonuses. */
    heatDotAccumulatorDamagePerTickWhenExternallyInherited?: number;
    /** Ogris Nightwatch Napalm's six fixed Heat ticks and independent 68% Heat proc rolls. */
    nightwatchNapalm?: {
        directDamagePerProjectilePerTick: number;
        heatProcChancePerTick: number;
        heatStatusDurationSeconds: number;
        heatDotDamagePerProcPerTick: number;
        heatDotAccumulatorDamagePerTick: number;
        heatDotDamagePerProcPerTickWhenExternallyInherited?: number;
        heatDotAccumulatorDamagePerTickWhenExternallyInherited?: number;
    };
    /** Source-backed direct-damage ticks attached to each selected attack projectile. */
    attachedAttackDamageSequence?: {
        rule: WeaponAttackLingeringDamageRule;
        profile: AttachedAttackTickProfile;
    };
    /** Expected ordinary status applications per attack when dynamic proc weights are unavailable. */
    expectedStatusApplicationsPerAttackByType?: Partial<Record<StatusDamageType, number>>;
    /** Quantized final damage weights used to recalculate proc weighting as pools change. */
    statusProcWeightsByType?: Partial<Record<StatusDamageType, number>>;
    /** Expected ordinary status rolls per attack (multishot × status chance). */
    statusRollsPerAttack?: number;
    /** Forced and status-triggered applications, independent of ordinary proc weighting. */
    forcedStatusApplicationsPerAttackByType?: Partial<Record<StatusDamageType, number>>;
    /** Source-confirmed guaranteed applications, excluding conditional or random extras. */
    guaranteedForcedStatusApplicationsPerAttackByType?: Partial<Record<StatusDamageType, number>>;
    /** Target status immunities and encounter-specific stack caps, including the VIP Puncture limit. */
    statusImmuneTypes?: Iterable<StatusDamageType>;
    statusStackCaps?: Partial<Record<StatusDamageType, number>>;
    /** Legacy expected single-stack expiry damage seeded by one attack. */
    blastDamagePerAttack?: number;
    /** Recorded pre-target-defense hit damage (H) for one Blast proc. */
    blastStackHitDamagePerProc?: number;
    /** Source-side multipliers for Magnetic's forced Electricity proc on pool break. */
    magneticBreakElectricSourceMultiplier?: number;
    /** Base Damage-bracket bonus for per-status effects such as Condition Overload. */
    directDamagePerStatusBonus?: number;
    /** Condition Overload's additive base Damage-bracket bonus per pre-existing status type. */
    conditionOverloadDamagePerStatusBonus?: number;
    /** Distinct additional externally maintained status types that remain active before each hit. */
    externalConditionOverloadStatusTypeCount?: number;
    /** Named external statuses assumed active before each hit throughout the encounter. */
    externalStatusTypes?: readonly ExternalStatusType[];
    /** Guaranteed unique non-damage statuses applied by each attack, such as Nukor's Microwave. */
    uniqueStatusProcsPerAttack?: readonly WeaponUniqueStatusType[];
    /** Weapon passive's per-status direct-hit bonus, if any. */
    intrinsicDamagePerStatusBonus?: number;
    /** Whether the weapon passive adds to or multiplies the ordinary base-damage bracket. */
    intrinsicDamagePerStatusMode?: "additiveBase" | "multiplicativeBase";
    /** Existing additive base Damage bracket before per-status bonuses. */
    totalDamageBonus?: number;
    /** Weapon hit-triggered additive damage stacks, advanced at attack events in order. */
    timedConditionalDamageStacks?: readonly TimedConditionalDamageStack[];
    /** Hard stops keep malformed profiles from running unbounded simulations. */
    maxDurationSeconds?: number;
    /** Half-open attack window. Attacks stop at this time; queued damage resolves through its normal expiry. */
    attackWindowSeconds?: number;
    /** Stop before any event at or after this time; used for half-open fixed windows. */
    stopAtSeconds?: number;
    maxAttacks?: number;
}

export interface ExpectedWeaponEncounterResult {
    attacks: number;
    /** True when unsupported outcomes or a state budget required mean-pool fallback. */
    poolHistoryFallbackUsed: boolean;
    /** True when the target survived after a source-defined finite attack capacity was spent. */
    attackCountLimitReached: boolean;
    /** The default simulation attack budget prevented another scheduled attack. */
    simulationAttackLimitReached: boolean;
    /** Probability-weighted kill time when every retained target-state branch is defeated; null if any remains. */
    timeToKillSeconds: number | null;
    evaluatedDurationSeconds: number;
    directDamageByPool: Record<TargetDamagePool, number>;
    statusDamageByPool: Record<TargetDamagePool, number>;
    statusApplicationsByType: Partial<Record<StatusDamageType, number>>;
    /** Aggregate damage delivered to configured nearby targets by Blast radial events only. */
    blastCollateralDamageByPool: Record<TargetDamagePool, number>;
    blastCollateralEnemyCount: number;
    /** Aggregate Electricity/Gas tick damage delivered to configured nearby targets. */
    electricGasCollateralDamageByPool: Record<TargetDamagePool, number>;
    electricGasCollateralEnemyCount: number;
    /** Expected remaining pool values across live and defeated target histories. */
    remainingPools: Record<TargetDamagePool, number>;
    /** Permanent base armor remaining after Shattering Impact, before temporary Heat/Corrosive strips. */
    remainingArmorAfterBaseStrip: number;
    totalDamage: number;
    damagePerAttack: number;
    damagePerSecond: number;
}

/**
 * Expected-value encounter estimate for repeated attacks and scheduled status
 * ticks. Direct-hit critical/multishot pool outcomes remain branched across
 * attacks until a bounded state/transition limit is reached, then collapse to
 * conditional mean pools. It preserves event order and pool depletion,
 * and can accumulate expected Viral, Corrosive, Magnetic, Cold, Puncture, and
 * Tau stacks between attacks. Supported discrete projectile-count Tau
 * histories, including canonical fractional floor/ceiling counts, retain stack
 * expirations across attacks; unsupported status shapes and state-budget
 * collapses use the expected-stack estimate. Tau vulnerability boosts later
 * ordinary rolls for other status types, while forced applications
 * stay independent. Viral, Magnetic, and Corrosive use tracked status-presence
 * probability for their first-stack bonus. Heat armor strip uses its documented
 * ramp/decay timeline; same-source Heat DoT refresh/stacking
 * is one shared tick stream. Up to three active per-event DoT proc-count cohorts
 * remain exact; their packed history slots are reused after the final tick.
 * Simultaneous Electricity ticks share one pulse
 * while keeping their timers. Configured Electricity/Gas ticks deplete separate
 * same-profile pools, and Gas continues after the host dies; at Gas cap, old
 * stack tick events are reduced with oldest-stack replacement. A configured
 * initial external Heat source supplies its inherited Heat/faction bonuses to
 * later Heat DoTs while its status remains active. This uses expected-value
 * source probabilities and does not simulate the external source's damage or
 * armor-strip history, or later independent sources. Neighbor status/position
 * histories, attenuation, and TTK distributions are also not simulated;
 * outer-ring Gas exposure is an area-uniform expectation. The full joint
 * status/defense/kill history and TTK distribution are not preserved. When the
 * Viral proc-count distribution is static and bounded, its stack expirations
 * remain attached to pool histories so Health caps do not score damage from a
 * mean Viral multiplier; unsupported combinations and state-budget collapses
 * return to the existing expected-stack estimate.
 * Enemy Shield Gates reduce direct
 * Health damage for a short window; scheduled status ticks remain ungated.
 */
const MAX_ENCOUNTER_CACHE_ENTRIES = 2048;

const expectedEncounterCache = new Map<string, ExpectedWeaponEncounterResult>();

function serializeEncounterCacheValue(value: unknown): string {
    if (value === null) return "null";
    const t = typeof value;
    if (t === "undefined") return "undef";
    if (t === "boolean") return value ? "true" : "false";
    if (t === "number") {
        const n = value as number;
        if (Number.isNaN(n)) return "NaN";
        if (n === Infinity) return "Inf";
        if (n === -Infinity) return "-Inf";
        return n === 0 ? "0" : String(n);
    }
    if (t === "string") return JSON.stringify(value);
    if (value instanceof Set) {
        const items = [...value].map(serializeEncounterCacheValue).sort();
        return `Set[${items.join(",")}]`;
    }
    if (Array.isArray(value)) {
        const parts: string[] = new Array(value.length);
        for (let i = 0; i < value.length; i++) parts[i] = serializeEncounterCacheValue(value[i]);
        return `[${parts.join(",")}]`;
    }
    if (t === "object") {
        const rec = value as Record<string, unknown>;
        const keys = Object.keys(rec).sort();
        const parts: string[] = [];
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i]!;
            const v = rec[k];
            if (v === undefined) continue;
            if (k === "statusImmuneTypes" && v !== null && typeof v === "object" && Symbol.iterator in (v as object)) {
                const sorted = [...(v as Iterable<unknown>)].map(serializeEncounterCacheValue).sort();
                parts.push(`${JSON.stringify(k)}:Iter[${sorted.join(",")}]`);
            } else {
                parts.push(`${JSON.stringify(k)}:${serializeEncounterCacheValue(v)}`);
            }
        }
        return `{${parts.join(",")}}`;
    }
    return "";
}

function cloneEncounterResult(r: ExpectedWeaponEncounterResult): ExpectedWeaponEncounterResult {
    return {
        ...r,
        directDamageByPool: { ...r.directDamageByPool },
        statusDamageByPool: { ...r.statusDamageByPool },
        statusApplicationsByType: { ...r.statusApplicationsByType },
        blastCollateralDamageByPool: { ...r.blastCollateralDamageByPool },
        electricGasCollateralDamageByPool: { ...r.electricGasCollateralDamageByPool },
        remainingPools: { ...r.remainingPools },
    };
}

export function simulateExpectedWeaponEncounter(
    input: ExpectedWeaponEncounterInput,
): ExpectedWeaponEncounterResult {
    const cacheKey = serializeEncounterCacheValue(input);
    const cached = expectedEncounterCache.get(cacheKey);
    if (cached !== undefined) {
        expectedEncounterCache.delete(cacheKey);
        expectedEncounterCache.set(cacheKey, cached);
        return cloneEncounterResult(cached);
    }
    const computed = simulateExpectedWeaponEncounterUncached(input);
    if (expectedEncounterCache.size >= MAX_ENCOUNTER_CACHE_ENTRIES) {
        const oldestKey = expectedEncounterCache.keys().next().value;
        if (oldestKey !== undefined) expectedEncounterCache.delete(oldestKey);
    }
    expectedEncounterCache.set(cacheKey, computed);
    return cloneEncounterResult(computed);
}

function simulateExpectedWeaponEncounterUncached(
    input: ExpectedWeaponEncounterInput,
): ExpectedWeaponEncounterResult {
    const remainingPools = {
        overguard: finiteNonNegative(input.overguard),
        shields: finiteNonNegative(input.shields),
        health: finiteNonNegative(input.health),
    };
    const initialHealth = remainingPools.health;
    const initialArmor = Math.min(STANDARD_ENEMY_ARMOR_CAP, finiteNonNegative(input.armor));
    const armorLevelMultiplier = finiteNonNegative(input.armorLevelMultiplier ?? 1);
    let remainingBaseArmor = finiteNonNegative(input.baseArmorValue ?? initialArmor);
    let armorAfterBaseStrip = initialArmor;
    const maximumShields = finiteNonNegative(input.maxShields ?? remainingPools.shields);
    const maximumOverguard = finiteNonNegative(input.maxOverguard ?? remainingPools.overguard);
    const directDamageByPool = zeroPools();
    const statusDamageByPool = zeroPools();
    const blastCollateralDamageByPool = zeroPools();
    const electricGasCollateralDamageByPool = zeroPools();
    const { innerCount: nearbyElectricGasEnemyCount, outerCount: nearbyGasOuterEnemyCount } =
        normalizeElectricGasNeighborCounts(input.nearbyElectricGasEnemyCount, input.nearbyGasOuterEnemyCount);
    const electricGasCollateralEnemyCount = nearbyElectricGasEnemyCount + nearbyGasOuterEnemyCount;
    const electricGasCollateralTargets = Array.from({ length: nearbyElectricGasEnemyCount }, () => ({
        overguard: finiteNonNegative(input.overguard),
        shields: finiteNonNegative(input.shields),
        health: finiteNonNegative(input.health),
    }));
    const gasOuterCollateralTargets = Array.from({ length: nearbyGasOuterEnemyCount }, () => ({
        overguard: finiteNonNegative(input.overguard),
        shields: finiteNonNegative(input.shields),
        health: finiteNonNegative(input.health),
    }));
    const blastCollateralEnemyCount = Number.isFinite(input.nearbyBlastEnemyCount)
        ? Math.max(0, Math.min(20, Math.floor(input.nearbyBlastEnemyCount ?? 0)))
        : 0;
    const blastCollateralTargets = Array.from({ length: blastCollateralEnemyCount }, () => ({
        overguard: finiteNonNegative(input.overguard),
        shields: finiteNonNegative(input.shields),
        health: finiteNonNegative(input.health),
    }));
    const statusApplicationsByType: Partial<Record<StatusDamageType, number>> = {};
    const attackInterval = finiteNonNegative(input.attackIntervalSeconds);
    const reloadDuration = input.infiniteAmmoActive ? 0 : finiteNonNegative(input.reloadDurationSeconds ?? 0);
    const shotsPerMagazine = input.infiniteAmmoActive
        ? Number.MAX_SAFE_INTEGER
        : Number.isFinite(input.shotsPerMagazine)
            ? Math.max(1, input.shotsPerMagazine ?? 1)
            : Number.MAX_SAFE_INTEGER;
    const maxDurationSeconds = Number.isFinite(input.maxDurationSeconds)
        ? Math.max(0, input.maxDurationSeconds ?? 0)
        : 600;
    const attackWindowSeconds = Number.isFinite(input.attackWindowSeconds)
        ? Math.max(0, input.attackWindowSeconds ?? 0)
        : null;
    const stopAtSeconds = Number.isFinite(input.stopAtSeconds)
        ? Math.min(maxDurationSeconds, Math.max(0, input.stopAtSeconds ?? 0))
        : null;
    const maxAttacks = Number.isFinite(input.maxAttacks)
        ? Math.max(0, Math.floor(input.maxAttacks ?? 0))
        : 20_000;
    const attackCountLimit = Number.isFinite(input.attackCountLimit)
        ? Math.max(0, Math.floor(input.attackCountLimit ?? 0))
        : Number.MAX_SAFE_INTEGER;
    const maxSimulatedAttacks = Math.min(maxAttacks, attackCountLimit);
    const usesDefaultAttackSafetyLimit = !Number.isFinite(input.maxAttacks) && attackCountLimit > maxAttacks;
    const ticks: ScheduledStatusTick[] = [];
    // Bucket nearby timestamps so mathematically simultaneous pulses share
    // one event even when their arithmetic paths differ by a few ULPs.
    const groupedElectricTicks = new Map<number, ScheduledStatusTick[]>();
    const statusImmuneTypes = new Set(input.statusImmuneTypes ?? []);
    const statusStackQueues = new Map<StatusDamageType, ExpectedStatusStackQueue>();
    const externalStatusTypes = filterExternalStatusTypesForTarget(
        input.externalStatusTypes,
        statusImmuneTypes,
        input.statusStackCaps,
    );
    const externalStatusTypeSet = new Set(externalStatusTypes);
    const activeUniqueStatusTypes = unionUniqueStatusTypes(externalStatusTypes.filter(isUniqueStatusType));
    const hasPositiveStatusValue = (values?: Partial<Record<StatusDamageType, number>>) =>
        STATUS_DAMAGE_TYPES.some((type) => finiteNonNegative(values?.[type] ?? 0) > 1e-9);
    const exactViralProjectileCount = finiteNonNegative(input.expectedProjectiles ?? 1);
    const exactViralDamageMultiplier = finiteNonNegative(input.expectedDamageMultiplier ?? exactViralProjectileCount);
    const exactViralProjectileOutcomes = getSupportedProjectileCountOutcomes(
        exactViralProjectileCount,
        input.projectileCountOutcomes,
    );
    const canonicalProjectileCountOutcomes = getDiscreteProjectileCountOutcomes(exactViralProjectileCount);
    const exactJointProjectileCountDistributionSupported =
        exactViralProjectileOutcomes !== null &&
        exactViralProjectileCount > 0 &&
        exactViralProjectileCount <= MAX_EXACT_JOINT_PROJECTILE_COUNT &&
        Math.abs(exactViralDamageMultiplier - exactViralProjectileCount) <= 1e-9 &&
        exactViralProjectileOutcomes.length === canonicalProjectileCountOutcomes.length &&
        canonicalProjectileCountOutcomes.every((canonicalOutcome) =>
            exactViralProjectileOutcomes.some((outcome) =>
                outcome.count === canonicalOutcome.count &&
                Math.abs(outcome.probability - canonicalOutcome.probability) <= 1e-9,
            ),
        );
    // Guaranteed independent applications can be added to a single projectile's
    // ordinary outcomes. Timing-sensitive effects retain their existing path.
    const supportedGuaranteedStatusTypes = new Set<StatusDamageType>([
        "slash", "toxin", "viral", "corrosive", "cold", "puncture", "impact", "radiation",
    ]);
    const hasPerStatusDamageBonus =
        finiteNonNegative(input.directDamagePerStatusBonus ?? 0) > 1e-9 ||
        finiteNonNegative(input.conditionOverloadDamagePerStatusBonus ?? 0) > 1e-9;
    const singleProjectileGuaranteedStatusesSupported =
        Math.abs(exactViralProjectileCount - 1) <= 1e-9;
    const multiProjectileIndependentForcedStatusesSupported =
        exactViralProjectileCount > 1 && exactViralProjectileCount <= 12 &&
        exactViralProjectileOutcomes !== null &&
        !hasPerStatusDamageBonus &&
        (["tau", "corrosive", "heat", "magnetic", "cold", "puncture"] as const).every((type) =>
            finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0) <= 1e-9,
        );
    const deterministicIndependentForcedStatusesSupported =
        (singleProjectileGuaranteedStatusesSupported || multiProjectileIndependentForcedStatusesSupported) &&
        Math.abs(exactViralDamageMultiplier - exactViralProjectileCount) <= 1e-9 &&
        STATUS_DAMAGE_TYPES.every((type) => {
            const count = finiteNonNegative(input.forcedStatusApplicationsPerAttackByType?.[type] ?? 0);
            return count === 0 || (
                (singleProjectileGuaranteedStatusesSupported
                    ? supportedGuaranteedStatusTypes.has(type)
                    : type === "slash" || type === "toxin") &&
                Math.abs(count - finiteNonNegative(input.guaranteedForcedStatusApplicationsPerAttackByType?.[type] ?? 0)) <= 1e-9 &&
                Math.abs(count / exactViralProjectileCount - Math.round(count / exactViralProjectileCount)) <= 1e-9 &&
                count <= MAX_EXACT_DOT_PROCS_PER_TYPE
            );
        });
    const hasUnsupportedForcedStatuses =
        hasPositiveStatusValue(input.forcedStatusApplicationsPerAttackByType) &&
        !deterministicIndependentForcedStatusesSupported;
    const hasSupportedGuaranteedStatuses =
        hasPositiveStatusValue(input.forcedStatusApplicationsPerAttackByType) &&
        deterministicIndependentForcedStatusesSupported;
    const hasCountableStatusProcType = STATUS_DAMAGE_TYPES.some((type) =>
        !statusImmuneTypes.has(type) &&
        (finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0) > 1e-9 ||
            finiteNonNegative(input.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 1e-9) &&
        (!Number.isFinite(input.statusStackCaps?.[type]) ||
            finiteNonNegative(input.statusStackCaps?.[type] ?? 0) > 0),
    );
    const statusCountDamageBonusHistorySupportsDirectDamage =
        finiteNonNegative(input.directDamagePerStatusBonus ?? 0) <= 1e-9 ||
        exactViralProjectileCount <= 1 + 1e-9 ||
        (input.rawDamageByType !== undefined && Number.isFinite(input.baseDamageTotal));
    // Apply each attack's per-status bonus from its pre-attack status snapshot.
    // Direct per-status bonuses also retain the existing sequential expected
    // pellet contribution within a volley.
    const exactStatusCountDamageBonusHistoryEnabled = hasPerStatusDamageBonus &&
        input.statusProcWeightsByType !== undefined &&
        (finiteNonNegative(input.statusRollsPerAttack ?? 0) > 0 || hasSupportedGuaranteedStatuses) &&
        hasCountableStatusProcType &&
        exactJointProjectileCountDistributionSupported &&
        statusCountDamageBonusHistorySupportsDirectDamage &&
        finiteNonNegative(input.intrinsicDamagePerStatusBonus ?? 0) <= 1e-9 &&
        externalStatusTypes.length === 0 &&
        finiteNonNegative(input.externalConditionOverloadStatusTypeCount ?? 0) <= 1e-9 &&
        !hasPositiveStatusValue(input.expectedStatusApplicationsPerAttackByType) &&
        !hasUnsupportedForcedStatuses &&
        finiteNonNegative(input.initialHeatStatusPresenceProbability ?? 0) <= 1e-9 &&
        finiteNonNegative(input.targetStatusDamageVulnerabilityBonus ?? 0) <= 1e-9 &&
        finiteNonNegative(input.statusDurationMultiplier ?? 1) > 0 &&
        !input.autoSpoolShotSequenceRule &&
        !input.attachedAttackDamageSequence &&
        !input.nightwatchNapalm &&
        (input.uniqueStatusProcsPerAttack?.length ?? 0) === 0;
    const exactStatusBonusDedicatedHistoryTypes = new Set<StatusDamageType>([
        "cold",
        "corrosive",
        "heat",
        "puncture",
        "viral",
    ]);
    const hasConfiguredDotDamage = [
        input.dotDamagePerAttackByType,
        input.dotDamagePerApplicationByType,
        input.dotSeedDamagePerApplicationByType,
        input.dotAccumulatorDamagePerApplicationByType,
    ].some(hasPositiveStatusValue);
    const configuredDotTypes = STATUS_DAMAGE_TYPES.filter((type) => [
        input.dotDamagePerAttackByType,
        input.dotDamagePerApplicationByType,
        input.dotSeedDamagePerApplicationByType,
        input.dotAccumulatorDamagePerApplicationByType,
    ].some((values) => finiteNonNegative(values?.[type] ?? 0) > 1e-9));
    const exactMagneticConfiguredDotHistoriesSupported = configuredDotTypes.length > 0 &&
        configuredDotTypes.every((type) =>
            !statusImmuneTypes.has(type) &&
            type !== "heat" && type !== "gas" &&
            STATUS_EFFECT_RULES[type].firstTickSeconds !== null &&
            finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0) > 0 &&
            finiteNonNegative(input.dotDamagePerAttackByType?.[type] ?? 0) > 0 &&
            finiteNonNegative(input.dotDamagePerApplicationByType?.[type] ?? 0) > 0 &&
            input.dotSeedDamagePerApplicationByType?.[type] === undefined &&
            input.dotAccumulatorDamagePerApplicationByType?.[type] === undefined &&
            input.statusStackCaps?.[type] === undefined,
        );
    // Magnetic ordinary-proc stacks can share the joint branch with explicit
    // per-application non-Heat/Gas DoT histories and exact Viral histories.
    // Canonical fractional projectile counts are also enabled for this bounded
    // DoT shape; seed, accumulator, capped, and unsupported mixes retain their
    // fallback.
    const exactMagneticBreakStackHistoryBaseEligible =
        input.statusProcWeightsByType !== undefined &&
        finiteNonNegative(input.statusProcWeightsByType.magnetic ?? 0) > 0 &&
        !statusImmuneTypes.has("magnetic") &&
        finiteNonNegative(input.statusRollsPerAttack ?? 0) > 0 &&
        finiteNonNegative(input.statusRollsPerAttack ?? 0) <= MAX_EXACT_DOT_PROCS_PER_TYPE &&
        (!Number.isFinite(input.statusStackCaps?.magnetic) ||
            finiteNonNegative(input.statusStackCaps?.magnetic ?? 0) > 0) &&
        finiteNonNegative(input.statusDurationMultiplier ?? 1) > 0 &&
        exactJointProjectileCountDistributionSupported &&
        finiteNonNegative(input.expectedProjectiles ?? 1) > 0 &&
        finiteNonNegative(input.expectedProjectiles ?? 1) <= 12 &&
        Math.abs(finiteNonNegative(input.expectedDamageMultiplier ?? input.expectedProjectiles ?? 1) -
            finiteNonNegative(input.expectedProjectiles ?? 1)) <= 1e-9 &&
        externalStatusTypes.length === 0 &&
        (!hasConfiguredDotDamage || exactMagneticConfiguredDotHistoriesSupported) &&
        !hasPositiveStatusValue(input.expectedStatusApplicationsPerAttackByType) &&
        !hasPositiveStatusValue(input.forcedStatusApplicationsPerAttackByType) &&
        finiteNonNegative(input.intrinsicDamagePerStatusBonus ?? 0) <= 1e-9 &&
        !input.autoSpoolShotSequenceRule &&
        !input.attachedAttackDamageSequence &&
        !input.nightwatchNapalm &&
        (input.uniqueStatusProcsPerAttack?.length ?? 0) === 0;
    // Preserve discrete Tau stacks on bounded encounter histories. Unsupported
    // event shapes fall back before their status branch is committed.
    let exactTauStackHistoryEnabled =
        input.statusProcWeightsByType !== undefined &&
        input.statusRollsPerAttack !== undefined &&
        finiteNonNegative(input.statusProcWeightsByType.tau ?? 0) > 0 &&
        !statusImmuneTypes.has("tau") &&
        finiteNonNegative(input.statusRollsPerAttack) > 0 &&
        exactJointProjectileCountDistributionSupported &&
        externalStatusTypes.length === 0 &&
        !hasPositiveStatusValue(input.expectedStatusApplicationsPerAttackByType) &&
        !hasPositiveStatusValue(input.forcedStatusApplicationsPerAttackByType) &&
        (!Number.isFinite(input.statusStackCaps?.tau) ||
            finiteNonNegative(input.statusStackCaps?.tau ?? 0) > 0) &&
        finiteNonNegative(input.statusDurationMultiplier ?? 1) > 0 &&
        !input.autoSpoolShotSequenceRule &&
        !input.attachedAttackDamageSequence &&
        !input.nightwatchNapalm &&
        (input.uniqueStatusProcsPerAttack?.length ?? 0) === 0;
    const exactViralStackHistoryEnabled =
        input.statusProcWeightsByType !== undefined &&
        input.statusRollsPerAttack !== undefined &&
        (finiteNonNegative(input.statusProcWeightsByType.viral ?? 0) > 0 ||
            finiteNonNegative(input.forcedStatusApplicationsPerAttackByType?.viral ?? 0) > 0) &&
        (statusImmuneTypes.has("tau") || finiteNonNegative(input.statusProcWeightsByType.tau ?? 0) <= 1e-9 ||
            exactTauStackHistoryEnabled) &&
        !statusImmuneTypes.has("viral") &&
        externalStatusTypes.length === 0 &&
        !hasPositiveStatusValue(input.expectedStatusApplicationsPerAttackByType) &&
        !hasUnsupportedForcedStatuses &&
        (!hasPositiveStatusValue(input.forcedStatusApplicationsPerAttackByType) ||
            !exactTauStackHistoryEnabled && !exactMagneticBreakStackHistoryBaseEligible) &&
        input.statusStackCaps?.viral === undefined &&
        finiteNonNegative(input.statusDurationMultiplier ?? 1) > 0 &&
        exactViralProjectileCount > 0 &&
        exactViralProjectileOutcomes !== null &&
        Math.abs(exactViralDamageMultiplier - exactViralProjectileCount) <= 1e-9 &&
        !input.autoSpoolShotSequenceRule &&
        (finiteNonNegative(input.statusProcWeightsByType.magnetic ?? 0) <= 1e-9 ||
            exactJointProjectileCountDistributionSupported) &&
        !input.attachedAttackDamageSequence &&
        !input.nightwatchNapalm &&
        finiteNonNegative(input.initialHeatStatusPresenceProbability ?? 0) <= 1e-9 &&
        (!hasPerStatusDamageBonus || exactStatusCountDamageBonusHistoryEnabled) &&
        finiteNonNegative(input.intrinsicDamagePerStatusBonus ?? 0) <= 1e-9 &&
        (input.uniqueStatusProcsPerAttack?.length ?? 0) === 0;
    const exactMagneticBreakStackHistoryEnabled = exactMagneticBreakStackHistoryBaseEligible &&
        STATUS_DAMAGE_TYPES.every((type) =>
            type === "magnetic" || statusImmuneTypes.has(type) ||
                finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0) <= 1e-9 ||
                NEUTRAL_SAME_VOLLEY_STATUS_TYPES.has(type) ||
                (type === "viral" && exactViralStackHistoryEnabled) ||
                (exactMagneticConfiguredDotHistoriesSupported && configuredDotTypes.includes(type)),
        );
    // Viral, armor, Cold, and Puncture histories share one bounded branch so
    // status rolls remain correlated with later direct-hit outcomes.
    let exactJointStatusHistoryEnabled =
        input.statusProcWeightsByType !== undefined &&
        input.statusRollsPerAttack !== undefined &&
        (finiteNonNegative(input.statusRollsPerAttack) > 0 || hasSupportedGuaranteedStatuses) &&
        exactJointProjectileCountDistributionSupported &&
        (statusImmuneTypes.has("tau") || finiteNonNegative(input.statusProcWeightsByType.tau ?? 0) <= 1e-9 ||
            exactTauStackHistoryEnabled) &&
        (statusImmuneTypes.has("viral") ||
            (finiteNonNegative(input.statusProcWeightsByType.viral ?? 0) <= 1e-9 &&
                finiteNonNegative(input.forcedStatusApplicationsPerAttackByType?.viral ?? 0) <= 1e-9) ||
            exactViralStackHistoryEnabled) &&
        (statusImmuneTypes.has("magnetic") ||
            finiteNonNegative(input.statusProcWeightsByType.magnetic ?? 0) <= 1e-9 ||
            exactMagneticBreakStackHistoryEnabled) &&
        ((["cold", "puncture", "corrosive", "heat"] as const).some((type) =>
            !statusImmuneTypes.has(type) &&
            (finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0) > 1e-9 ||
                finiteNonNegative(input.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 1e-9) &&
            (!Number.isFinite(input.statusStackCaps?.[type]) ||
                finiteNonNegative(input.statusStackCaps?.[type] ?? 0) > 0),
        ) || exactStatusCountDamageBonusHistoryEnabled || exactMagneticBreakStackHistoryEnabled ||
            hasSupportedGuaranteedStatuses) &&
        externalStatusTypes.length === 0 &&
        !hasPositiveStatusValue(input.expectedStatusApplicationsPerAttackByType) &&
        !hasUnsupportedForcedStatuses &&
        finiteNonNegative(input.initialHeatStatusPresenceProbability ?? 0) <= 1e-9 &&
        finiteNonNegative(input.targetStatusDamageVulnerabilityBonus ?? 0) <= 1e-9 &&
        (!hasPerStatusDamageBonus || exactStatusCountDamageBonusHistoryEnabled) &&
        finiteNonNegative(input.intrinsicDamagePerStatusBonus ?? 0) <= 1e-9 &&
        finiteNonNegative(input.externalConditionOverloadStatusTypeCount ?? 0) <= 1e-9 &&
        finiteNonNegative(input.statusDurationMultiplier ?? 1) > 0 &&
        !input.autoSpoolShotSequenceRule &&
        !input.attachedAttackDamageSequence &&
        !input.nightwatchNapalm &&
        (input.uniqueStatusProcsPerAttack?.length ?? 0) === 0;
    const blastStackEntries: ExpectedBlastStackEntry[] = [];
    const cancelledTickSequences = new Set<number>();
    const heatArmorStripState: { current: HeatArmorStripState | null } = { current: null };
    const heatDotState: { current: HeatDotState | null } = { current: null };
    const heatInheritanceState: { current: HeatInheritanceState | null } = { current: null };
    let coldFreezeUntil: number | null = null;
    let nextTickSequence = 0;
    let attackIndex = 0;
    let attacks = 0;
    let now = 0;
    let killed = isEncounterTargetDefeated(initialHealth, remainingPools);
    let primaryKilledAt = killed ? 0 : null;
    let expectedKillTimeWeightedSum = 0;
    let poolStateDistributionExact = true;
    // Keep up to sixteen binary projectile-status outcomes (2^16 = 65,536)
    // exact; per-event transition budgets still bound the work that can create them.
    const maxEncounterPoolStates = MAX_EXACT_JOINT_STATUS_OUTCOMES;
    // Viral/Tau plus DoT correlations can multiply state identity across
    // attacks. Keep a dedicated bound for that joint branch, while allowing
    // nine three-way histories for a single-projectile Viral/DoT case,
    // including mixed pools. Wider volleys retain the smaller budget.
    const extendedSimpleViralDotHistory = Math.abs(exactViralProjectileCount - 1) <= 1e-9 &&
        (remainingPools.shields <= 0 && remainingPools.overguard <= 0 ||
            !statusImmuneTypes.has("viral") && finiteNonNegative(input.statusProcWeightsByType?.viral ?? 0) > 1e-9) &&
        finiteNonNegative(input.statusRollsPerAttack ?? 0) <= 1 &&
        STATUS_DAMAGE_TYPES.filter((type) =>
            !statusImmuneTypes.has(type) && finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0) > 1e-9,
        ).every((type) => type === "viral" || configuredDotTypes.includes(type)) &&
        configuredDotTypes.length === 1;
    const maxViralDotHistoryStates = extendedSimpleViralDotHistory ? 32_768 : 8_192;
    const maxPoolTransitionsPerEvent = 1_024;
    const maxViralDotTransitionsPerEvent = extendedSimpleViralDotHistory ? 32_768 : 8_192;
    const maxExtendedCorrosiveTransitionsPerEvent = 131_072;
    const maxTrackedDotStatusTypesPerEvent = 3;
    const maxJointStatusTypesPerEvent = MAX_EXACT_JOINT_STATUS_TYPES_PER_EVENT;
    const maxTrackedDotStatusCohorts = 24;
    const initialTrackedDotStatusCohorts =
        maxTrackedDotStatusCohorts - maxTrackedDotStatusTypesPerEvent;
    const baselineDotDamageMultiplierByType: Partial<Record<StatusDamageType, number>> = {};
    const emptyNonCriticalHitDamageProcs: readonly NonCriticalHitDamageProc[] = [];
    const emptyHitLocationProfile: HitLocationDamageProfile = {};
    const hitDamageMultiplierOutcomeCache = new WeakMap<
        object,
        WeakMap<object, Map<string, HitDamageMultiplierOutcome[]>>
    >();
    const getCachedHitDamageMultiplierOutcomes = (
        critChance: number,
        critMultiplier: number,
        nonCriticalHitDamageProcs: readonly NonCriticalHitDamageProc[] | undefined,
        hitLocation: HitLocationDamageProfile | undefined,
        critTierEnhancementChance: number | undefined,
    ): HitDamageMultiplierOutcome[] => {
        const procKey = nonCriticalHitDamageProcs ?? emptyNonCriticalHitDamageProcs;
        const hitLocationKey = hitLocation ?? emptyHitLocationProfile;
        let byHitLocation = hitDamageMultiplierOutcomeCache.get(procKey);
        if (!byHitLocation) {
            byHitLocation = new WeakMap();
            hitDamageMultiplierOutcomeCache.set(procKey, byHitLocation);
        }
        let byCriticalStats = byHitLocation.get(hitLocationKey);
        if (!byCriticalStats) {
            byCriticalStats = new Map();
            byHitLocation.set(hitLocationKey, byCriticalStats);
        }
        const key = `${critChance}|${critMultiplier}|${critTierEnhancementChance ?? 0}`;
        const cached = byCriticalStats.get(key);
        if (cached) return cached;
        const outcomes = getHitDamageMultiplierOutcomes(
            critChance,
            critMultiplier,
            nonCriticalHitDamageProcs,
            hitLocation,
            critTierEnhancementChance,
        );
        byCriticalStats.set(key, outcomes);
        return outcomes;
    };
    const baselineHitDamageOutcomes = input.hitDamageMultiplierOutcomes ?? (
        input.critChance !== undefined && input.critMultiplier !== undefined
            ? getHitDamageMultiplierOutcomes(
                input.critChance,
                input.critMultiplier,
                input.nonCriticalHitDamageProcs,
                input.hitLocation,
                input.critTierEnhancementChance,
            )
            : null
    );
    if (baselineHitDamageOutcomes?.every((outcome) => outcome.dotDamageMultiplierByType !== undefined)) {
        for (const type of STATUS_DAMAGE_TYPES) {
            const baselineMultiplier = baselineHitDamageOutcomes.reduce(
                (sum, outcome) => sum + finiteNonNegative(outcome.dotDamageMultiplierByType?.[type] ?? 0) *
                    finiteNonNegative(outcome.probability),
                0,
            );
            if (baselineMultiplier > 0) baselineDotDamageMultiplierByType[type] = baselineMultiplier;
        }
    }
    let nextMagneticBreakEventId = 1;
    let nextDotStatusEventId = 1;
    const activeDotStatusSlots = new Set<number>();
    let activeDotStatusSlotsVersion = 0;
    let cachedActiveDotStatusSlotsVersion = -1;
    let cachedSortedActiveDotStatusSlots: number[] = [];
    const getSortedActiveDotStatusSlots = (): number[] => {
        if (cachedActiveDotStatusSlotsVersion !== activeDotStatusSlotsVersion) {
            cachedSortedActiveDotStatusSlots = [...activeDotStatusSlots].sort((left, right) => left - right);
            cachedActiveDotStatusSlotsVersion = activeDotStatusSlotsVersion;
        }
        return cachedSortedActiveDotStatusSlots;
    };
    const addActiveDotStatusSlots = (slots: readonly number[]) => {
        let changed = false;
        for (const slot of slots) {
            if (activeDotStatusSlots.has(slot)) continue;
            activeDotStatusSlots.add(slot);
            changed = true;
        }
        if (changed) activeDotStatusSlotsVersion++;
    };
    let exactViralHistoryBranchedAtAttack = false;
    let exactViralHistoryBranchedByDirectAttack = false;
    let exactSameVolleyStatusHistoryBranchedByDirectAttack = false;
    let exactSameVolleyStatusProjectionForDirectAttack:
        | {
            applications: Partial<Record<StatusDamageType, number>>;
            presenceProbabilities: Partial<Record<StatusDamageType, number>>;
        }
        | undefined;
    let encounterPoolStates: EncounterPoolState[] = killed
        ? []
        : [{
            pools: { ...remainingPools },
            probability: 1,
            enemyShieldGateUntil: Number.NEGATIVE_INFINITY,
            magneticBreakProcTimes: { overguard: null, shields: null },
            magneticBreakProcEventIds: { overguard: null, shields: null },
            magneticBreakProcStackCounts: { overguard: null, shields: null },
            activeDotStatusMask: 0n,
            activeDotStatusDamageMultipliers: Array.from({ length: initialTrackedDotStatusCohorts }, () => 1),
            pendingDotDamageMultipliersByType: undefined,
            pendingDotDamageMultipliersByProjectileByType: undefined,
            fractionalProjectilePresence: undefined,
            viralStackExpiries: exactViralStackHistoryEnabled ? [] : undefined,
            tauStackExpiries: exactTauStackHistoryEnabled ? [] : undefined,
            armorStatusHistory: exactJointStatusHistoryEnabled
                ? { corrosiveStackExpiries: [], heatArmorStripState: null }
                : undefined,
            criticalStatusHistory: exactJointStatusHistoryEnabled
                ? { coldStackExpiries: [], coldFreezeUntil: null, punctureStackExpiries: [] }
                : undefined,
            statusCountStackExpiriesByType: (exactJointStatusHistoryEnabled && exactStatusCountDamageBonusHistoryEnabled) ||
                exactMagneticBreakStackHistoryEnabled
                ? {}
                : undefined,
        }];
    const aliveProbability = () => encounterPoolStates.reduce((sum, state) => sum + state.probability, 0);
    const updateConditionalRemainingPools = () => {
        let alive = 0;
        let overguard = 0;
        let shields = 0;
        let health = 0;
        for (const state of encounterPoolStates) {
            const probability = state.probability;
            alive += probability;
            overguard += probability * state.pools.overguard;
            shields += probability * state.pools.shields;
            health += probability * state.pools.health;
        }
        remainingPools.overguard = alive > 0 ? overguard / alive : 0;
        remainingPools.shields = alive > 0 ? shields / alive : 0;
        remainingPools.health = alive > 0 ? health / alive : 0;
    };
    type MergePoolBucket =
        | EncounterPoolState
        | EncounterPoolState[]
        | Map<number, EncounterPoolState | EncounterPoolState[]>;
    const mergePoolBuckets = new Map<number, MergePoolBucket>();
    const mergeEncounterPoolStates = (
        states: EncounterPoolState[],
        newlyActiveDotStatusSlots: readonly number[] = [],
        reuseStates = false,
    ): EncounterPoolState[] => {
        // A single history cannot merge with another. Avoid sorting status slots
        // and allocating key maps on the common unbranched encounter path.
        if (states.length === 0) return [];
        if (states.length === 1) {
            const state = states[0]!;
            if (state.probability <= 0 || isEncounterTargetDefeated(initialHealth, state.pools)) return [];
            return [reuseStates ? state : { ...state, pools: { ...state.pools } }];
        }
        if (states.length <= 8) {
            let distinctPools = true;
            for (let i = 1; i < states.length && distinctPools; i++) {
                const pools = states[i]!.pools;
                for (let j = 0; j < i; j++) {
                    const other = states[j]!.pools;
                    if (pools.health === other.health && pools.shields === other.shields &&
                        pools.overguard === other.overguard) {
                        distinctPools = false;
                        break;
                    }
                }
            }
            if (distinctPools) {
                const copies: EncounterPoolState[] = [];
                for (let i = 0; i < states.length; i++) {
                    const state = states[i]!;
                    if (state.probability <= 0 || isEncounterTargetDefeated(initialHealth, state.pools)) continue;
                    copies.push(reuseStates ? state : { ...state, pools: { ...state.pools } });
                }
                return copies;
            }
        }
        const sortedActiveDotStatusSlots = getSortedActiveDotStatusSlots();
        let hasAdditionalActiveDotStatusSlot = false;
        for (let i = 0; i < newlyActiveDotStatusSlots.length; i++) {
            if (!activeDotStatusSlots.has(newlyActiveDotStatusSlots[i]!)) {
                hasAdditionalActiveDotStatusSlot = true;
                break;
            }
        }
        const activeDotStatusSlotIndexes = hasAdditionalActiveDotStatusSlot
            ? [...new Set([...sortedActiveDotStatusSlots, ...newlyActiveDotStatusSlots])]
                .sort((left, right) => left - right)
            : sortedActiveDotStatusSlots;
        // Two-tier exact structural hash merge: hash only (overguard, shields, health)
        // first so unique-pool histories never touch status-history fields; only on
        // pool collision compare full state (and promote large same-pool buckets to
        // a full-state hash sub-map).
        mergePoolBuckets.clear();
        const buckets = mergePoolBuckets;
        const result: EncounterPoolState[] = [];
        for (let i = 0; i < states.length; i++) {
            const state = states[i]!;
            if (state.probability <= 0 || isEncounterTargetDefeated(initialHealth, state.pools)) continue;
            let poolHash = 0x811c9dc5 | 0;
            poolHash = mixHashNum(poolHash, state.pools.overguard);
            poolHash = mixHashNum(poolHash, state.pools.shields);
            poolHash = mixHashNum(poolHash, state.pools.health);
            const bucket = buckets.get(poolHash);
            if (bucket === undefined) {
                const entry = reuseStates ? state : { ...state, pools: { ...state.pools } };
                buckets.set(poolHash, entry);
                result.push(entry);
            } else if (bucket instanceof Map) {
                const fullHash = hashEncounterPoolState(state, activeDotStatusSlotIndexes);
                const sub = bucket.get(fullHash);
                if (sub === undefined) {
                    const entry = reuseStates ? state : { ...state, pools: { ...state.pools } };
                    bucket.set(fullHash, entry);
                    result.push(entry);
                } else if (!Array.isArray(sub)) {
                    if (encounterPoolStatesEqual(sub, state, activeDotStatusSlotIndexes)) {
                        sub.probability += state.probability;
                    } else {
                        const entry = reuseStates ? state : { ...state, pools: { ...state.pools } };
                        bucket.set(fullHash, [sub, entry]);
                        result.push(entry);
                    }
                } else {
                    let matched = false;
                    for (let j = 0; j < sub.length; j++) {
                        if (encounterPoolStatesEqual(sub[j]!, state, activeDotStatusSlotIndexes)) {
                            sub[j]!.probability += state.probability;
                            matched = true;
                            break;
                        }
                    }
                    if (!matched) {
                        const entry = reuseStates ? state : { ...state, pools: { ...state.pools } };
                        sub.push(entry);
                        result.push(entry);
                    }
                }
            } else if (!Array.isArray(bucket)) {
                if (encounterPoolStatesEqual(bucket, state, activeDotStatusSlotIndexes)) {
                    bucket.probability += state.probability;
                } else {
                    const entry = reuseStates ? state : { ...state, pools: { ...state.pools } };
                    buckets.set(poolHash, [bucket, entry]);
                    result.push(entry);
                }
            } else {
                let matched = false;
                for (let j = 0; j < bucket.length; j++) {
                    const existing = bucket[j]!;
                    if (encounterPoolStatesEqual(existing, state, activeDotStatusSlotIndexes)) {
                        existing.probability += state.probability;
                        matched = true;
                        break;
                    }
                }
                if (!matched) {
                    const entry = reuseStates ? state : { ...state, pools: { ...state.pools } };
                    bucket.push(entry);
                    result.push(entry);
                    if (bucket.length > 6) {
                        const subMap = new Map<number, EncounterPoolState | EncounterPoolState[]>();
                        for (let k = 0; k < bucket.length; k++) {
                            const existingEntry = bucket[k]!;
                            const fh = hashEncounterPoolState(existingEntry, activeDotStatusSlotIndexes);
                            const existingSub = subMap.get(fh);
                            if (existingSub === undefined) subMap.set(fh, existingEntry);
                            else if (Array.isArray(existingSub)) existingSub.push(existingEntry);
                            else subMap.set(fh, [existingSub, existingEntry]);
                        }
                        buckets.set(poolHash, subMap);
                    }
                }
            }
        }
        return result;
    };
    const disableExactJointStatusHistory = () => {
        if (!exactJointStatusHistoryEnabled) return;
        exactJointStatusHistoryEnabled = false;
        encounterPoolStates = mergeEncounterPoolStates(encounterPoolStates.map((state) => ({
            ...state,
            armorStatusHistory: undefined,
            criticalStatusHistory: undefined,
            statusCountStackExpiriesByType: undefined,
        })));
    };
    const dropExactTauStackHistory = () => {
        if (!exactTauStackHistoryEnabled) return;
        exactTauStackHistoryEnabled = false;
        for (let i = 0; i < encounterPoolStates.length; i++) {
            encounterPoolStates[i]!.tauStackExpiries = undefined;
        }
        encounterPoolStates = mergeEncounterPoolStates(encounterPoolStates);
    };
    const collapseEncounterPoolStates = (
        newlyActiveDotStatusSlots: readonly number[] = [],
        forcePoolCollapse = false,
    ) => {
        if (exactTauStackHistoryEnabled) dropExactTauStackHistory();
        if (exactJointStatusHistoryEnabled) {
            disableExactJointStatusHistory();
            if (!forcePoolCollapse && encounterPoolStates.length <= maxEncounterPoolStates) {
                updateConditionalRemainingPools();
                return;
            }
        }
        const trackedDotStatusCohortCount = Math.max(
            initialTrackedDotStatusCohorts,
            ...[...activeDotStatusSlots].map((slot) => slot + 1),
            ...newlyActiveDotStatusSlots.map((slot) => slot + 1),
        );
        const collapsed = new Map<string, {
            probability: number;
            pools: Record<TargetDamagePool, number>;
            enemyShieldGateUntil: number;
            magneticBreakProcTimes: Record<MagneticBreakSourcePool, number | null>;
            magneticBreakProcEventIds: Record<MagneticBreakSourcePool, number | null>;
            magneticBreakProcStackCounts: Record<MagneticBreakSourcePool, number | null>;
            activeDotStatusMask: bigint;
            activeDotStatusDamageMultiplierSums: number[];
            pendingDotDamageMultiplierSums: Partial<Record<StatusDamageType, number>>;
        }>();
        for (const state of encounterPoolStates) {
            const key = [
                Number.isFinite(state.enemyShieldGateUntil)
                    ? String(state.enemyShieldGateUntil)
                    : String(state.enemyShieldGateUntil),
                state.magneticBreakProcTimes.overguard ?? "none",
                state.magneticBreakProcTimes.shields ?? "none",
                state.magneticBreakProcEventIds.overguard ?? "none",
                state.magneticBreakProcEventIds.shields ?? "none",
                state.magneticBreakProcStackCounts.overguard ?? "none",
                state.magneticBreakProcStackCounts.shields ?? "none",
                state.activeDotStatusMask,
            ].join("|");
            const group = collapsed.get(key) ?? {
                probability: 0,
                pools: zeroPools(),
                enemyShieldGateUntil: state.enemyShieldGateUntil,
                magneticBreakProcTimes: { ...state.magneticBreakProcTimes },
                magneticBreakProcEventIds: { ...state.magneticBreakProcEventIds },
                magneticBreakProcStackCounts: { ...state.magneticBreakProcStackCounts },
                activeDotStatusMask: state.activeDotStatusMask,
                activeDotStatusDamageMultiplierSums: Array.from({ length: trackedDotStatusCohortCount }, () => 0),
                pendingDotDamageMultiplierSums: Object.fromEntries(STATUS_DAMAGE_TYPES.map((type) => [type, 0])),
            };
            group.probability += state.probability;
            for (const pool of TARGET_POOLS) group.pools[pool] += state.pools[pool] * state.probability;
            for (let index = 0; index < trackedDotStatusCohortCount; index++) {
                group.activeDotStatusDamageMultiplierSums[index] +=
                    (state.activeDotStatusDamageMultipliers[index] ?? 1) * state.probability;
            }
            for (const type of STATUS_DAMAGE_TYPES) {
                group.pendingDotDamageMultiplierSums[type] =
                    (group.pendingDotDamageMultiplierSums[type] ?? 0) +
                    finiteNonNegative(state.pendingDotDamageMultipliersByType?.[type] ?? 1) * state.probability;
            }
            collapsed.set(key, group);
        }
        encounterPoolStates = [];
        for (const group of collapsed.values()) {
            const inverseProbability = group.probability > 0 ? 1 / group.probability : 0;
            const activeDotStatusDamageMultipliers = new Array<number>(
                group.activeDotStatusDamageMultiplierSums.length,
            );
            for (let i = 0; i < activeDotStatusDamageMultipliers.length; i++) {
                activeDotStatusDamageMultipliers[i] = group.probability > 0
                    ? group.activeDotStatusDamageMultiplierSums[i]! * inverseProbability
                    : 1;
            }
            const pendingDotDamageMultipliersByType: Partial<Record<StatusDamageType, number>> = {};
            for (let i = 0; i < STATUS_DAMAGE_TYPES.length; i++) {
                const type = STATUS_DAMAGE_TYPES[i]!;
                pendingDotDamageMultipliersByType[type] = group.probability > 0
                    ? (group.pendingDotDamageMultiplierSums[type] ?? 0) * inverseProbability
                    : 1;
            }
            encounterPoolStates.push({
                pools: {
                    overguard: group.pools.overguard * inverseProbability,
                    shields: group.pools.shields * inverseProbability,
                    health: group.pools.health * inverseProbability,
                },
                probability: group.probability,
                enemyShieldGateUntil: group.enemyShieldGateUntil,
                magneticBreakProcTimes: group.magneticBreakProcTimes,
                magneticBreakProcEventIds: group.magneticBreakProcEventIds,
                magneticBreakProcStackCounts: group.magneticBreakProcStackCounts,
                activeDotStatusMask: group.activeDotStatusMask,
                activeDotStatusDamageMultipliers,
                pendingDotDamageMultipliersByType,
                pendingDotDamageMultipliersByProjectileByType: undefined,
                fractionalProjectilePresence: undefined,
                viralStackExpiries: undefined,
                tauStackExpiries: undefined,
                armorStatusHistory: undefined,
                criticalStatusHistory: undefined,
                statusCountStackExpiriesByType: undefined,
            });
        }
        poolStateDistributionExact = false;
        updateConditionalRemainingPools();
    };
    const finishEncounterPoolTransition = (
        newlyActiveDotStatusSlots: readonly number[] = [],
        reuseStates = false,
    ) => {
        encounterPoolStates = mergeEncounterPoolStates(encounterPoolStates, newlyActiveDotStatusSlots, reuseStates);
        if (encounterPoolStates.length > maxEncounterPoolStates) {
            collapseEncounterPoolStates(newlyActiveDotStatusSlots);
        }
        updateConditionalRemainingPools();
        killed = encounterPoolStates.length === 0;
        if (killed && primaryKilledAt === null) primaryKilledAt = expectedKillTimeWeightedSum;
    };
    const exactConditionOverloadHistoryCoversState = (state: EncounterPoolState) =>
        STATUS_DAMAGE_TYPES.every((type) => {
            if (statusImmuneTypes.has(type) ||
                (finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0) <= 1e-9 &&
                    finiteNonNegative(input.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) <= 1e-9) ||
                (Number.isFinite(input.statusStackCaps?.[type]) &&
                    finiteNonNegative(input.statusStackCaps?.[type] ?? 0) <= 0)) return true;
            if (type === "tau") return state.tauStackExpiries !== undefined;
            if (type === "cold" || type === "puncture") return state.criticalStatusHistory !== undefined;
            if (type === "heat" || type === "corrosive") return state.armorStatusHistory !== undefined;
            if (type === "viral") return state.viralStackExpiries !== undefined;
            return state.statusCountStackExpiriesByType !== undefined;
        });
    const exactConditionOverloadStatusTypeCountForState = (
        state: EncounterPoolState,
        eventTime: number,
    ) => {
        let coldStatusActive = false;
        const coldHistory = state.criticalStatusHistory;
        if (coldHistory !== undefined) {
            if (coldHistory.coldFreezeUntil !== null) {
                if (isAfterEncounterTime(coldHistory.coldFreezeUntil, eventTime)) {
                    coldStatusActive = true;
                } else {
                    const residualExpiry = coldHistory.coldFreezeUntil +
                        STATUS_EFFECT_RULES.cold.durationSeconds * durationMultiplier;
                    coldStatusActive = (STATUS_EFFECT_RULES.cold.residualStacksAfterFreeze ?? 3) > 0 &&
                        isAfterEncounterTime(residualExpiry, eventTime);
                }
            } else {
                coldStatusActive = coldHistory.coldStackExpiries.some(
                    (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                );
            }
        }
        let activeCount = 0;
        const heatState = state.armorStatusHistory?.heatArmorStripState;
        const heatActive = heatState !== null && heatState !== undefined &&
            eventTime <= heatState.lastAppliedAt + heatState.durationSeconds + 1e-9;
        const byType = state.statusCountStackExpiriesByType;
        for (let i = 0; i < STATUS_DAMAGE_TYPES.length; i++) {
            const type = STATUS_DAMAGE_TYPES[i]!;
            let active: boolean;
            if (type === "tau") active = hasAfterExpiries(state.tauStackExpiries, eventTime);
            else if (type === "cold") active = coldStatusActive;
            else if (type === "corrosive") active = hasAfterExpiries(state.armorStatusHistory?.corrosiveStackExpiries, eventTime);
            else if (type === "heat") active = heatActive;
            else if (type === "puncture") active = hasAfterExpiries(state.criticalStatusHistory?.punctureStackExpiries, eventTime);
            else if (type === "viral") active = hasAfterExpiries(state.viralStackExpiries, eventTime);
            else active = hasAfterExpiries(byType?.[type], eventTime);
            if (active) activeCount++;
        }
        return activeCount > 16 ? 16 : activeCount;
    };
    const branchDotStatusCountVector = (
        outcomes: readonly StatusProcCountVectorOutcome[],
        types: readonly StatusDamageType[],
        fractionalProjectileOutcomes?: FractionalProjectileJointStatusProcCountDistribution,
        projectileOutcomes?: readonly StatusProcCountVectorOutcome[],
        attackTime?: number,
        poolConditionedDistributions?: readonly PoolConditionedJointStatusProcCountDistribution[],
        dotTypesToTrack: readonly StatusDamageType[] = types.filter((type) => type !== "viral" && type !== "tau"),
        armorStatusTypesToTrack: readonly StatusDamageType[] = [],
        criticalStatusTypesToTrack: readonly StatusDamageType[] = [],
        statusCountTypesToTrack: readonly StatusDamageType[] = [],
        heatTickDamagePerProc?: number,
        heatAccumulatorDamagePerTick?: number,
        heatSeedDamageForOutcome?: (
            state: EncounterPoolState,
            outcome: StatusProcCountVectorOutcome,
        ) => number,
    ): Partial<Record<StatusDamageType, StatusProcCountSlot>> | undefined => {
        const uniqueTypes = [...new Set(types)];
        const trackedDotTypes = [...new Set(dotTypesToTrack)];
        const trackedDotTypeSet = new Set(trackedDotTypes);
        const trackedArmorStatusTypeSet = new Set(armorStatusTypesToTrack);
        const trackedCriticalStatusTypeSet = new Set(criticalStatusTypesToTrack);
        const trackedStatusCountTypeSet = new Set(statusCountTypesToTrack);
        const branchesViralStacks = exactViralStackHistoryEnabled && uniqueTypes.includes("viral");
        const branchesTauStacks = exactTauStackHistoryEnabled && uniqueTypes.includes("tau");
        const normalizeOutcomes = (source: readonly StatusProcCountVectorOutcome[]) => {
            const normalized = source.filter((outcome) => outcome.probability > 0);
            return {
                outcomes: normalized,
                totalProbability: normalized.reduce((sum, outcome) => sum + outcome.probability, 0),
            };
        };
        const baseDistribution = normalizeOutcomes(outcomes);
        const conditionedDistributions = new Map<string, ReturnType<typeof normalizeOutcomes>>();
        const conditionedProjectileDistributions = new Map<string, ReturnType<typeof normalizeOutcomes>>();
        const fractionalConditionedDistributions = new Map<string, {
            withoutExtraProjectile: ReturnType<typeof normalizeOutcomes>;
            withExtraProjectile: ReturnType<typeof normalizeOutcomes>;
            withoutExtraProjectileByProjectile?: ReturnType<typeof normalizeOutcomes>;
            withExtraProjectileByProjectile?: ReturnType<typeof normalizeOutcomes>;
        }>();
        const statusConditionKey = (magneticAvailable: boolean, tauStacks: number | undefined) =>
            `${Number(magneticAvailable)}:${tauStacks ?? "*"}`;
        for (const conditioned of poolConditionedDistributions ?? []) {
            conditionedDistributions.set(
                statusConditionKey(conditioned.magneticAvailable, conditioned.tauStacks),
                normalizeOutcomes(conditioned.distribution.outcomes),
            );
            if (conditioned.distribution.projectileOutcomes) {
                conditionedProjectileDistributions.set(
                    statusConditionKey(conditioned.magneticAvailable, conditioned.tauStacks),
                    normalizeOutcomes(conditioned.distribution.projectileOutcomes),
                );
            }
        }
        for (const conditioned of fractionalProjectileOutcomes?.poolConditionedDistributions ?? []) {
            fractionalConditionedDistributions.set(
                statusConditionKey(conditioned.magneticAvailable, conditioned.tauStacks),
                {
                    withoutExtraProjectile: normalizeOutcomes(conditioned.withoutExtraProjectile.outcomes),
                    withExtraProjectile: normalizeOutcomes(conditioned.withExtraProjectile.outcomes),
                    ...(conditioned.withoutExtraProjectile.projectileOutcomes
                        ? {
                            withoutExtraProjectileByProjectile: normalizeOutcomes(
                                conditioned.withoutExtraProjectile.projectileOutcomes,
                            ),
                        }
                        : {}),
                    ...(conditioned.withExtraProjectile.projectileOutcomes
                        ? {
                            withExtraProjectileByProjectile: normalizeOutcomes(
                                conditioned.withExtraProjectile.projectileOutcomes,
                            ),
                        }
                        : {}),
                },
            );
        }
        const hasFractionalConditionedDistributions = fractionalConditionedDistributions.size > 0;
        const hasConditionedDistributions = conditionedDistributions.size > 0 ||
            hasFractionalConditionedDistributions;
        const withoutExtraProjectileDistribution = fractionalProjectileOutcomes?.withoutExtraProjectile
            ? normalizeOutcomes(fractionalProjectileOutcomes.withoutExtraProjectile)
            : undefined;
        const withExtraProjectileDistribution = fractionalProjectileOutcomes?.withExtraProjectile
            ? normalizeOutcomes(fractionalProjectileOutcomes.withExtraProjectile)
            : undefined;
        const withoutExtraProjectileByProjectileDistribution = fractionalProjectileOutcomes?.withoutExtraProjectileByProjectile
            ? normalizeOutcomes(fractionalProjectileOutcomes.withoutExtraProjectileByProjectile)
            : undefined;
        const withExtraProjectileByProjectileDistribution = fractionalProjectileOutcomes?.withExtraProjectileByProjectile
            ? normalizeOutcomes(fractionalProjectileOutcomes.withExtraProjectileByProjectile)
            : undefined;
        const hasPendingProjectilePresence = encounterPoolStates.some(
            (state) => state.fractionalProjectilePresence !== undefined,
        );
        const baseProjectileDistribution = projectileOutcomes
            ? normalizeOutcomes(projectileOutcomes)
            : undefined;
        const magneticAvailabilityForState = (state: EncounterPoolState) =>
            state.pools.overguard > Number.EPSILON || state.pools.shields > Number.EPSILON;
        const tauStackCountForState = (state: EncounterPoolState) =>
            branchesTauStacks && Number.isFinite(attackTime) && state.tauStackExpiries !== undefined
                ? state.tauStackExpiries.filter((expiresAt) => isAfterEncounterTime(expiresAt, attackTime!)).length
                : undefined;
        const statusConditionKeyForState = (state: EncounterPoolState) =>
            statusConditionKey(magneticAvailabilityForState(state), tauStackCountForState(state));
        const conditionedDistributionForState = (state: EncounterPoolState) =>
            conditionedDistributions.get(statusConditionKeyForState(state)) ??
            conditionedDistributions.get(statusConditionKey(magneticAvailabilityForState(state), undefined));
        const conditionedProjectileDistributionForState = (state: EncounterPoolState) =>
            conditionedProjectileDistributions.get(statusConditionKeyForState(state)) ??
            conditionedProjectileDistributions.get(statusConditionKey(magneticAvailabilityForState(state), undefined));
        const fractionalDistributionForState = (state: EncounterPoolState) => {
            if (state.fractionalProjectilePresence === undefined) return undefined;
            const conditioned = fractionalConditionedDistributions.get(statusConditionKeyForState(state)) ??
                fractionalConditionedDistributions.get(
                    statusConditionKey(magneticAvailabilityForState(state), undefined),
                );
            if (conditioned) {
                return state.fractionalProjectilePresence
                    ? conditioned.withExtraProjectile
                    : conditioned.withoutExtraProjectile;
            }
            if (hasFractionalConditionedDistributions) return undefined;
            return state.fractionalProjectilePresence
                ? withExtraProjectileDistribution
                : withoutExtraProjectileDistribution;
        };
        const fractionalProjectileDistributionForState = (state: EncounterPoolState) => {
            if (state.fractionalProjectilePresence === undefined) return undefined;
            const conditioned = fractionalConditionedDistributions.get(statusConditionKeyForState(state)) ??
                fractionalConditionedDistributions.get(
                    statusConditionKey(magneticAvailabilityForState(state), undefined),
                );
            if (conditioned) {
                return state.fractionalProjectilePresence
                    ? conditioned.withExtraProjectileByProjectile
                    : conditioned.withoutExtraProjectileByProjectile;
            }
            if (hasFractionalConditionedDistributions) return undefined;
            return state.fractionalProjectilePresence
                ? withExtraProjectileByProjectileDistribution
                : withoutExtraProjectileByProjectileDistribution;
        };
        const projectileDistributionForState = (state: EncounterPoolState) => {
            if (fractionalProjectileOutcomes) {
                return fractionalProjectileDistributionForState(state);
            }
            if (!hasConditionedDistributions) return baseProjectileDistribution;
            return conditionedProjectileDistributionForState(state);
        };
        // When proc weights depend on the retained pool class, each class must
        // supply its own per-projectile outcome distribution before DoT seeds
        // can remain attached to the projectile that produced them.
        const canTrackProjectileDotSeeds =
            encounterPoolStates.every((state) => {
                const projectileSeeds = state.pendingDotDamageMultipliersByProjectileByType;
                const projectileStatusDistribution = projectileDistributionForState(state);
                return projectileSeeds !== undefined &&
                    projectileStatusDistribution !== undefined &&
                    projectileSeeds.length === projectileStatusDistribution.outcomes[0]?.countsByProjectile?.length &&
                    trackedDotTypes.every((type) => projectileSeeds.every((row) => row[type] !== undefined)) &&
                    projectileStatusDistribution.outcomes.every((outcome) =>
                        outcome.countsByProjectile?.length === projectileSeeds.length,
                    );
            });
        const projectileDistribution = canTrackProjectileDotSeeds && !hasConditionedDistributions
            ? baseProjectileDistribution
            : undefined;
        const fractionalProjectileSourceDistributions = canTrackProjectileDotSeeds
            ? [
                ...(withoutExtraProjectileByProjectileDistribution
                    ? [withoutExtraProjectileByProjectileDistribution]
                    : []),
                ...(withExtraProjectileByProjectileDistribution
                    ? [withExtraProjectileByProjectileDistribution]
                    : []),
                ...[...fractionalConditionedDistributions.values()].flatMap((conditioned) => [
                    ...(conditioned.withoutExtraProjectileByProjectile
                        ? [conditioned.withoutExtraProjectileByProjectile]
                        : []),
                    ...(conditioned.withExtraProjectileByProjectile
                        ? [conditioned.withExtraProjectileByProjectile]
                        : []),
                ]),
            ]
            : [];
        const fractionalConditionedOutcomeDistributions = [...fractionalConditionedDistributions.values()]
            .flatMap((conditioned) => [conditioned.withoutExtraProjectile, conditioned.withExtraProjectile]);
        const allDistributions = [
            baseDistribution,
            ...conditionedDistributions.values(),
            ...(withoutExtraProjectileDistribution ? [withoutExtraProjectileDistribution] : []),
            ...(withExtraProjectileDistribution ? [withExtraProjectileDistribution] : []),
            ...fractionalConditionedOutcomeDistributions,
            ...(projectileDistribution ? [projectileDistribution] : []),
            ...fractionalProjectileSourceDistributions,
            ...(canTrackProjectileDotSeeds && hasConditionedDistributions
                ? conditionedProjectileDistributions.values()
                : []),
        ];
        // Keep at most eight full three-type attacks' active status-count slots
        // attached to bounded pool histories. Completed events release their
        // slots after the final tick. Each slot uses nine bits for zero to five hundred eleven
        // same-type procs. A vector outcome preserves mutually exclusive status
        // types from the same weighted roll.
        if (
            uniqueTypes.length === 0 ||
            uniqueTypes.length > maxJointStatusTypesPerEvent ||
            activeDotStatusSlots.size + trackedDotTypes.length > maxTrackedDotStatusCohorts ||
            allDistributions.some((distribution) => distribution.totalProbability <= 0) ||
            !poolStateDistributionExact ||
            allDistributions.some((distribution) => distribution.outcomes.some((outcome) =>
                uniqueTypes.some((type) => {
                    const count = outcome.counts[type] ?? 0;
                    const maximumCount = type === "tau"
                        ? Math.min(10, finiteNonNegative(input.statusStackCaps?.tau ?? 10))
                        : MAX_EXACT_DOT_PROCS_PER_TYPE;
                    return !Number.isInteger(count) || count < 0 || count > maximumCount;
                }),
            )) ||
            (hasPendingProjectilePresence && !fractionalProjectileOutcomes) ||
            (fractionalProjectileOutcomes && encounterPoolStates.some(
                (state) => state.fractionalProjectilePresence === undefined,
            )) ||
            (projectileDistribution && projectileDistribution.totalProbability <= 0) ||
            (hasConditionedDistributions && encounterPoolStates.some((state) =>
                fractionalProjectileOutcomes
                    ? !fractionalConditionedDistributions.has(statusConditionKeyForState(state)) &&
                        !fractionalConditionedDistributions.has(
                            statusConditionKey(magneticAvailabilityForState(state), undefined),
                        )
                    : !conditionedDistributionForState(state),
            )) ||
            (branchesViralStacks && (
                !exactViralStackHistoryEnabled ||
                !Number.isFinite(attackTime) ||
                encounterPoolStates.some((state) => state.viralStackExpiries === undefined)
            )) ||
            (branchesTauStacks && (
                !Number.isFinite(attackTime) ||
                encounterPoolStates.some((state) => state.tauStackExpiries === undefined)
            )) ||
            (trackedArmorStatusTypeSet.size > 0 && !Number.isFinite(attackTime)) ||
            encounterPoolStates.length === 0
        ) return undefined;
        const maximumOutcomeCount = Math.max(...allDistributions.map((distribution) => distribution.outcomes.length));
        const maxStatesForBranch = branchesViralStacks || branchesTauStacks
            ? maxViralDotHistoryStates
            : maxEncounterPoolStates;
        const projectedStateCount = hasConditionedDistributions
            ? encounterPoolStates.reduce((sum, state) => {
                const conditionalOutcomeCount = (fractionalProjectileOutcomes
                    ? fractionalDistributionForState(state)?.outcomes.length
                    : conditionedDistributionForState(state)?.outcomes.length) ?? maximumOutcomeCount;
                const conditionalProjectileOutcomeCount = canTrackProjectileDotSeeds
                    ? (fractionalProjectileOutcomes
                        ? projectileDistributionForState(state)?.outcomes.length
                        : conditionedProjectileDistributionForState(state)?.outcomes.length) ?? maximumOutcomeCount
                    : 0;
                return sum + Math.max(conditionalOutcomeCount, conditionalProjectileOutcomeCount);
            }, 0)
            : encounterPoolStates.length * maximumOutcomeCount;
        if (!canTrackProjectileDotSeeds && projectedStateCount > maxStatesForBranch) {
            return undefined;
        }

        const availableSlots = Array.from(
            { length: maxTrackedDotStatusCohorts },
            (_, index) => index,
        ).filter((index) => !activeDotStatusSlots.has(index)).slice(0, trackedDotTypes.length);
        const slotsByType = Object.fromEntries(trackedDotTypes.map((type, index) => {
            const shift = availableSlots[index]! * DOT_STATUS_COUNT_BITS;
            return [type, { mask: DOT_STATUS_COUNT_MASK << BigInt(shift), shift }];
        })) as Partial<Record<StatusDamageType, StatusProcCountSlot>>;
        const nextStates: EncounterPoolState[] = [];
        for (const state of encounterPoolStates) {
            const selectedProjectileDistribution = canTrackProjectileDotSeeds
                ? projectileDistributionForState(state)
                : undefined;
            const selectedDistribution = selectedProjectileDistribution ??
                (fractionalProjectileOutcomes ? fractionalDistributionForState(state) : undefined) ??
                conditionedDistributionForState(state) ??
                (state.fractionalProjectilePresence === true
                    ? withExtraProjectileDistribution ?? baseDistribution
                    : state.fractionalProjectilePresence === false
                        ? withoutExtraProjectileDistribution ?? baseDistribution
                        : baseDistribution);
            for (const outcome of selectedDistribution.outcomes) {
                const probability = outcome.probability / selectedDistribution.totalProbability;
                let activeDotStatusMask = state.activeDotStatusMask;
                const activeDotStatusDamageMultipliers = [...state.activeDotStatusDamageMultipliers];
                const pendingDotDamageMultipliersByType = { ...state.pendingDotDamageMultipliersByType };
                let viralStackExpiries = state.viralStackExpiries;
                let tauStackExpiries = state.tauStackExpiries;
                let armorStatusHistory = state.armorStatusHistory;
                let criticalStatusHistory = state.criticalStatusHistory;
                let statusCountStackExpiriesByType = state.statusCountStackExpiriesByType;
                if (criticalStatusHistory && attackTime !== undefined) {
                    const statusTime = attackTime;
                    const freezeEnd = criticalStatusHistory.coldFreezeUntil;
                    let coldStackExpiries = criticalStatusHistory.coldStackExpiries.filter(
                        (expiresAt) => isAfterEncounterTime(expiresAt, statusTime),
                    );
                    let coldFreezeUntil = freezeEnd;
                    if (freezeEnd !== null && !isAfterEncounterTime(freezeEnd, statusTime)) {
                        coldFreezeUntil = null;
                        const residualStacks = STATUS_EFFECT_RULES.cold.residualStacksAfterFreeze ?? 3;
                        const residualExpiry = freezeEnd +
                            STATUS_EFFECT_RULES.cold.durationSeconds * durationMultiplier;
                        coldStackExpiries = residualStacks > 0 && isAfterEncounterTime(residualExpiry, statusTime)
                            ? Array.from({ length: residualStacks }, () => residualExpiry)
                            : [];
                    }
                    criticalStatusHistory = {
                        coldStackExpiries,
                        coldFreezeUntil,
                        punctureStackExpiries: criticalStatusHistory.punctureStackExpiries.filter(
                            (expiresAt) => isAfterEncounterTime(expiresAt, statusTime),
                        ),
                    };
                }
                if (armorStatusHistory) {
                    const statusTime = attackTime!;
                    const activeHeatState = armorStatusHistory.heatArmorStripState;
                    armorStatusHistory = {
                        corrosiveStackExpiries: armorStatusHistory.corrosiveStackExpiries.filter(
                            (expiresAt) => isAfterEncounterTime(expiresAt, statusTime),
                        ),
                        // An active Heat proc can still be in its initial
                        // zero-strip ramp step. Retain its start time so a
                        // subsequent proc refreshes the ramp instead of restarting it.
                        heatArmorStripState: (activeHeatState !== null &&
                            !isAfterEncounterTime(statusTime,
                                activeHeatState.lastAppliedAt + activeHeatState.durationSeconds)) ||
                            getHeatArmorStripAtTime(statusTime, activeHeatState, durationMultiplier) > 1e-9
                            ? activeHeatState === null
                                ? null
                                : {
                                    ...activeHeatState,
                                    activeProcStacks: activeHeatState.lastAppliedAt +
                                        activeHeatState.durationSeconds >= statusTime - 1e-9
                                        ? activeHeatState.activeProcStacks ?? 0
                                        : 0,
                                    activeProcTickDamage: activeHeatState.lastAppliedAt +
                                        activeHeatState.durationSeconds >= statusTime - 1e-9
                                        ? activeHeatState.activeProcTickDamage ?? 0
                                        : 0,
                                    activeAccumulatorDamage: activeHeatState.lastAppliedAt +
                                        activeHeatState.durationSeconds >= statusTime - 1e-9
                                        ? activeHeatState.activeAccumulatorDamage ?? 0
                                        : 0,
                                }
                            : null,
                    };
                }
                if (statusCountStackExpiriesByType && attackTime !== undefined) {
                    const activeStatusExpiries = Object.fromEntries(
                        Object.entries(statusCountStackExpiriesByType)
                            .map(([type, expiries]) => [
                                type,
                                (expiries ?? []).filter((expiresAt) => isAfterEncounterTime(expiresAt, attackTime)),
                            ])
                            .filter(([, expiries]) => (expiries as number[]).length > 0),
                    ) as Partial<Record<StatusDamageType, number[]>>;
                    for (const type of uniqueTypes) {
                        if (!trackedStatusCountTypeSet.has(type) || statusImmuneTypes.has(type)) continue;
                        const addedStacks = Math.max(0, Math.floor(outcome.counts[type] ?? 0));
                        if (addedStacks <= 0) continue;
                        const configuredCap = input.statusStackCaps?.[type];
                        const rulesCap = STATUS_EFFECT_RULES[type].maxStacks ?? Number.POSITIVE_INFINITY;
                        const stackCap = Number.isFinite(configuredCap)
                            ? Math.max(0, Math.min(rulesCap, Math.floor(configuredCap ?? 0)))
                            : rulesCap;
                        if (stackCap <= 0) continue;
                        const durationSeconds = STATUS_EFFECT_RULES[type].durationSeconds * durationMultiplier;
                        if (durationSeconds <= 0) continue;
                        const expiresAt = attackTime + durationSeconds;
                        const activeExpiries = activeStatusExpiries[type] ?? [];
                        if (type === "heat") {
                            // Heat refreshes its active duration on every proc.
                            activeStatusExpiries[type] = [expiresAt];
                        } else if (!Number.isFinite(stackCap)) {
                            // Per-status bonuses need presence, not the unbounded
                            // stack count, so the latest expiry fully represents it.
                            activeStatusExpiries[type] = [Math.max(...activeExpiries, expiresAt)];
                        } else if (type === "gas" || type === "impact" || type === "radiation" ||
                            type === "magnetic" || type === "corrosive" || type === "puncture" || type === "tau" || type === "viral") {
                            activeStatusExpiries[type] = applyCappedStackExpiries(activeExpiries, addedStacks, expiresAt, stackCap);
                        } else {
                            const addedToCap = Math.min(addedStacks, Math.max(0, stackCap - activeExpiries.length));
                            if (addedToCap > 0) {
                                activeStatusExpiries[type] = [
                                    ...activeExpiries,
                                    ...Array.from({ length: addedToCap }, () => expiresAt),
                                ];
                            }
                        }
                    }
                    statusCountStackExpiriesByType = activeStatusExpiries;
                }
                for (const type of uniqueTypes) {
                    if (type === "viral") {
                        const viralMaxStacks = STATUS_EFFECT_RULES.viral.maxStacks ?? 10;
                        const activeExpiries = viralStackExpiries!
                            .filter((expiresAt) => isAfterEncounterTime(expiresAt, attackTime!));
                        const durationSeconds = STATUS_EFFECT_RULES.viral.durationSeconds * durationMultiplier;
                        viralStackExpiries = applyCappedStackExpiries(
                            activeExpiries, outcome.counts.viral ?? 0, attackTime! + durationSeconds, viralMaxStacks,
                        );
                        continue;
                    }
                    if (type === "tau" && branchesTauStacks) {
                        if (tauStackExpiries === undefined) return undefined;
                        const activeExpiries = tauStackExpiries.filter(
                            (expiresAt) => isAfterEncounterTime(expiresAt, attackTime!),
                        );
                        const configuredCap = input.statusStackCaps?.tau;
                        const stackCap = Number.isFinite(configuredCap)
                            ? Math.max(0, Math.min(
                                STATUS_EFFECT_RULES.tau.maxStacks ?? 10,
                                Math.floor(configuredCap ?? 0),
                            ))
                            : STATUS_EFFECT_RULES.tau.maxStacks ?? 10;
                        const durationSeconds = STATUS_EFFECT_RULES.tau.durationSeconds * durationMultiplier;
                        tauStackExpiries = durationSeconds > 0 ? applyCappedStackExpiries(
                            activeExpiries, outcome.counts.tau ?? 0, attackTime! + durationSeconds, stackCap,
                        ) : activeExpiries;
                        continue;
                    }
                    if (trackedArmorStatusTypeSet.has(type)) {
                        if (!armorStatusHistory) return undefined;
                        if (type === "corrosive") {
                            const activeExpiries = armorStatusHistory.corrosiveStackExpiries.filter(
                                (expiresAt) => isAfterEncounterTime(expiresAt, attackTime!),
                            );
                            const configuredCap = input.statusStackCaps?.corrosive;
                            const stackCap = Number.isFinite(configuredCap)
                                ? Math.max(0, Math.min(
                                    STATUS_EFFECT_RULES.corrosive.maxStacks ?? 10,
                                    Math.floor(configuredCap ?? 0),
                                ))
                                : STATUS_EFFECT_RULES.corrosive.maxStacks ?? 10;
                            const durationSeconds = STATUS_EFFECT_RULES.corrosive.durationSeconds *
                                durationMultiplier;
                            armorStatusHistory = {
                                ...armorStatusHistory,
                                corrosiveStackExpiries: applyCappedStackExpiries(
                                    activeExpiries, outcome.counts.corrosive ?? 0, attackTime! + durationSeconds, stackCap,
                                ),
                            };
                        } else if (type === "heat") {
                            const previousHeatState = armorStatusHistory.heatArmorStripState;
                            const addedStacks = Math.max(0, Math.floor(outcome.counts.heat ?? 0));
                            if (addedStacks > 0) {
                                const canRefresh = previousHeatState !== null &&
                                    attackTime! < previousHeatState.lastAppliedAt +
                                        previousHeatState.durationSeconds - 1e-9;
                                armorStatusHistory = {
                                    ...armorStatusHistory,
                                    heatArmorStripState: {
                                        firstAppliedAt: canRefresh
                                            ? previousHeatState.firstAppliedAt
                                            : attackTime!,
                                        lastAppliedAt: attackTime!,
                                        durationSeconds: STATUS_EFFECT_RULES.heat.durationSeconds *
                                            durationMultiplier,
                                        activeWeight: 1,
                                        activeProcStacks: (canRefresh
                                            ? previousHeatState?.activeProcStacks ?? 0
                                            : 0) + addedStacks,
                                        activeProcTickDamage: (canRefresh
                                            ? previousHeatState?.activeProcTickDamage ?? 0
                                            : 0) + finiteNonNegative(
                                                heatSeedDamageForOutcome?.(state, outcome) ??
                                                    addedStacks * finiteNonNegative(heatTickDamagePerProc ?? 0),
                                            ),
                                        activeAccumulatorDamage: finiteNonNegative(heatAccumulatorDamagePerTick ?? 0),
                                    },
                                };
                            }
                        }
                    }
                    if (trackedCriticalStatusTypeSet.has(type)) {
                        if (!criticalStatusHistory || attackTime === undefined) return undefined;
                        const statusTime = attackTime;
                        if (type === "cold") {
                            const freezeActive = criticalStatusHistory.coldFreezeUntil !== null &&
                                isAfterEncounterTime(criticalStatusHistory.coldFreezeUntil, statusTime);
                            if (!freezeActive) {
                                const configuredCap = input.statusStackCaps?.cold;
                                let stackCap = STATUS_EFFECT_RULES.cold.maxStacks ?? 10;
                                if (Number.isFinite(configuredCap)) {
                                    stackCap = Math.min(stackCap, Math.max(0, Math.floor(configuredCap ?? 0)));
                                }
                                if (state.pools.overguard > Number.EPSILON) stackCap = Math.min(stackCap, 4);
                                const activeExpiries = criticalStatusHistory.coldStackExpiries.filter(
                                    (expiresAt) => isAfterEncounterTime(expiresAt, statusTime),
                                );
                                const addedStacks = Math.min(
                                    Math.max(0, Math.floor(outcome.counts.cold ?? 0)),
                                    Math.max(0, stackCap - activeExpiries.length),
                                );
                                let coldStackExpiries = activeExpiries;
                                let coldFreezeUntil = criticalStatusHistory.coldFreezeUntil;
                                if (addedStacks > 0) {
                                    const durationSeconds = STATUS_EFFECT_RULES.cold.durationSeconds *
                                        durationMultiplier;
                                    coldStackExpiries = [
                                        ...activeExpiries,
                                        ...Array.from({ length: addedStacks }, () => statusTime + durationSeconds),
                                    ];
                                    if (stackCap >= 10 && coldStackExpiries.length >= 10 && coldFreezeUntil === null) {
                                        coldFreezeUntil = statusTime +
                                            (STATUS_EFFECT_RULES.cold.freezeDurationSeconds ?? 3) * durationMultiplier;
                                        coldStackExpiries = Array.from({ length: 10 }, () => coldFreezeUntil!);
                                    }
                                }
                                criticalStatusHistory = {
                                    ...criticalStatusHistory,
                                    coldStackExpiries,
                                    coldFreezeUntil,
                                };
                            }
                        } else if (type === "puncture") {
                            const configuredCap = input.statusStackCaps?.puncture;
                            let stackCap = STATUS_EFFECT_RULES.puncture.maxStacks ?? 5;
                            if (Number.isFinite(configuredCap)) {
                                stackCap = Math.min(stackCap, Math.max(0, Math.floor(configuredCap ?? 0)));
                            }
                            const activeExpiries = criticalStatusHistory.punctureStackExpiries.filter(
                                (expiresAt) => isAfterEncounterTime(expiresAt, statusTime),
                            );
                            const durationSeconds = STATUS_EFFECT_RULES.puncture.durationSeconds *
                                durationMultiplier;
                            criticalStatusHistory = {
                                ...criticalStatusHistory,
                                punctureStackExpiries: applyCappedStackExpiries(
                                    activeExpiries, outcome.counts.puncture ?? 0, statusTime + durationSeconds, stackCap,
                                ),
                            };
                        }
                    }
                    if (!trackedDotTypeSet.has(type)) continue;
                    const slot = slotsByType[type]!;
                    activeDotStatusMask = (activeDotStatusMask & ~slot.mask) |
                        (BigInt(outcome.counts[type] ?? 0) << BigInt(slot.shift));
                    const slotIndex = slot.shift / DOT_STATUS_COUNT_BITS;
                    const pendingMultiplier = pendingDotDamageMultipliersByType[type];
                    if (slotIndex < maxTrackedDotStatusCohorts && pendingMultiplier !== undefined) {
                        activeDotStatusDamageMultipliers[slotIndex] = finiteNonNegative(pendingMultiplier);
                    } else if (slotIndex < maxTrackedDotStatusCohorts && selectedProjectileDistribution) {
                        const projectileSeeds = state.pendingDotDamageMultipliersByProjectileByType ?? [];
                        const projectileProcCounts = outcome.countsByProjectile ?? [];
                        const procCount = outcome.counts[type] ?? 0;
                        const seedSum = projectileSeeds.reduce((sum, seedByType, projectileIndex) =>
                            sum + (projectileProcCounts[projectileIndex]?.[type] ?? 0) *
                                finiteNonNegative(seedByType[type] ?? 0),
                        0);
                        activeDotStatusDamageMultipliers[slotIndex] = procCount > 0
                            ? seedSum / procCount
                            : 1;
                    }
                    delete pendingDotDamageMultipliersByType[type];
                }
                nextStates.push({
                    ...state,
                    probability: state.probability * probability,
                    pools: { ...state.pools },
                    activeDotStatusMask,
                    activeDotStatusDamageMultipliers,
                    ...(trackedArmorStatusTypeSet.size > 0 && armorStatusHistory !== undefined
                        ? { armorStatusHistory }
                        : {}),
                    ...(trackedCriticalStatusTypeSet.size > 0 && criticalStatusHistory !== undefined
                        ? { criticalStatusHistory }
                        : {}),
                    ...(statusCountTypesToTrack.length > 0 && statusCountStackExpiriesByType !== undefined
                        ? { statusCountStackExpiriesByType }
                        : {}),
                    pendingDotDamageMultipliersByType,
                    pendingDotDamageMultipliersByProjectileByType: undefined,
                    fractionalProjectilePresence: undefined,
                    ...(branchesViralStacks ? { viralStackExpiries } : {}),
                    ...(branchesTauStacks ? { tauStackExpiries } : {}),
                });
            }
        }
        if (canTrackProjectileDotSeeds) {
            const mergedStates = mergeEncounterPoolStates(nextStates, availableSlots);
            if (mergedStates.length > maxStatesForBranch) return undefined;
            encounterPoolStates = mergedStates;
            updateConditionalRemainingPools();
            killed = encounterPoolStates.length === 0;
        } else {
            encounterPoolStates = nextStates;
            finishEncounterPoolTransition(availableSlots);
        }
        addActiveDotStatusSlots(availableSlots);
        if (branchesViralStacks) exactViralHistoryBranchedAtAttack = true;
        return slotsByType;
    };
    const branchDotStatusCounts = (
        type: StatusDamageType,
        outcomes: readonly StatusProcCountOutcome[],
    ): StatusProcCountSlot | undefined => {
        return branchDotStatusCountVector(
            outcomes.map((outcome) => ({
                counts: { [type]: outcome.count },
                probability: outcome.probability,
            })),
            [type],
        )?.[type];
    };
    const magneticBreakProcTimesAfterPoolTransition = (
        state: EncounterPoolState,
        nextPools: Record<TargetDamagePool, number>,
        eventTime: number,
        procActive: boolean,
        eventId: number,
    ): Pick<EncounterPoolState,
        "magneticBreakProcTimes" | "magneticBreakProcEventIds" | "magneticBreakProcStackCounts"
    > => {
        if (!procActive) return state;
        const overguardBroke = state.pools.overguard > 0 && nextPools.overguard <= Number.EPSILON &&
            state.magneticBreakProcEventIds.overguard === null;
        const shieldsBroke = state.pools.shields > 0 && nextPools.shields <= Number.EPSILON &&
            state.magneticBreakProcEventIds.shields === null;
        if (!overguardBroke && !shieldsBroke) return state;
        const procTimes = { ...state.magneticBreakProcTimes };
        const procEventIds = { ...state.magneticBreakProcEventIds };
        const procStackCounts = { ...state.magneticBreakProcStackCounts };
        let activeMagneticStacks: number | null | undefined;
        const resolveStacks = () => {
            if (activeMagneticStacks !== undefined) return activeMagneticStacks;
            if (!exactMagneticBreakStackHistoryEnabled || state.statusCountStackExpiriesByType === undefined) {
                activeMagneticStacks = null;
            } else {
                activeMagneticStacks = countAfterExpiries(state.statusCountStackExpiriesByType.magnetic, eventTime);
            }
            return activeMagneticStacks;
        };
        if (overguardBroke) {
            procTimes.overguard = eventTime;
            procEventIds.overguard = eventId;
            procStackCounts.overguard = resolveStacks();
        }
        if (shieldsBroke) {
            procTimes.shields = eventTime;
            procEventIds.shields = eventId;
            procStackCounts.shields = resolveStacks();
        }
        return {
            magneticBreakProcTimes: procTimes,
            magneticBreakProcEventIds: procEventIds,
            magneticBreakProcStackCounts: procStackCounts,
        };
    };
    const encounterAttackDamageMultiplierOutcomesCache = new WeakMap<
        readonly HitDamageMultiplierOutcome[],
        Map<string, AttackDamageMultiplierOutcome[] | null>
    >();
    const applyEncounterDirectAttack = (
        directInput: DirectTargetDamageInput,
        eventTime: number,
        magneticBreakProcActive: boolean,
        magneticBreakEventId: number,
    ): DirectTargetDamageResult => {
        exactViralHistoryBranchedByDirectAttack = false;
        exactSameVolleyStatusHistoryBranchedByDirectAttack = false;
        exactSameVolleyStatusProjectionForDirectAttack = undefined;
        const poolsBefore = { ...remainingPools };
        const mergedCriticalRoll = directInput.mergedProjectileCriticalRoll === true;
        const getCachedAttackDamageMultiplierOutcomes = (
            expectedProjectiles: number,
            singleProjectileDamageBonus: number,
            projectileOutcomes: readonly HitDamageMultiplierOutcome[],
            trackFractionalProjectilePresence: boolean,
            trackProjectileDotCritStatus: boolean,
        ): AttackDamageMultiplierOutcome[] | null => {
            let outcomesByConfiguration = encounterAttackDamageMultiplierOutcomesCache.get(projectileOutcomes);
            if (!outcomesByConfiguration) {
                outcomesByConfiguration = new Map();
                encounterAttackDamageMultiplierOutcomesCache.set(projectileOutcomes, outcomesByConfiguration);
            }
            const key = `${expectedProjectiles}|${singleProjectileDamageBonus}|${trackFractionalProjectilePresence ? 1 : 0}|${trackProjectileDotCritStatus ? 1 : 0}|${mergedCriticalRoll ? 1 : 0}`;
            if (outcomesByConfiguration.has(key)) return outcomesByConfiguration.get(key) ?? null;
            const outcomes = getAttackDamageMultiplierOutcomes(
                expectedProjectiles,
                singleProjectileDamageBonus,
                projectileOutcomes,
                MAX_ENCOUNTER_ATTACK_DAMAGE_OUTCOMES,
                trackFractionalProjectilePresence,
                trackProjectileDotCritStatus,
                mergedCriticalRoll,
            );
            outcomesByConfiguration.set(key, outcomes);
            return outcomes;
        };
        const directInputForState = (
            state: EncounterPoolState,
            options: {
                singleProjectileStatusCountDamage?: boolean;
                sameVolleyConditionOverloadTypes?: ReadonlySet<StatusDamageType>;
            } = {},
        ): DirectTargetDamageInput => {
            let stateInput = directInput;
            let clonedStateInput = false;
            if (
                exactMagneticBreakStackHistoryEnabled &&
                state.statusCountStackExpiriesByType !== undefined
            ) {
                const expectedQueueMagneticBonus = expectedLinearStackBonus("magnetic", 1, 0.25);
                const activeMagneticStacks = countAfterExpiries(state.statusCountStackExpiriesByType.magnetic, eventTime);
                const exactMagneticBonus = activeMagneticStacks > 0
                    ? 1 + 0.25 * (activeMagneticStacks - 1)
                    : 0;
                if (!clonedStateInput) {
                    stateInput = { ...stateInput };
                    clonedStateInput = true;
                }
                stateInput.magneticDefenseDamageBonus =
                    finiteSigned(stateInput.magneticDefenseDamageBonus ?? 0) -
                    expectedQueueMagneticBonus + exactMagneticBonus;
            }
            if (exactJointStatusHistoryEnabled && state.armorStatusHistory !== undefined) {
                const corrosiveStacks = countAfterExpiries(state.armorStatusHistory.corrosiveStackExpiries, eventTime);
                const corrosiveStrip = scaleStatusStacks(corrosiveStacks, 0.26, 0.06, 0.8);
                const heatArmorStrip = getHeatArmorStripAtTime(
                    eventTime,
                    state.armorStatusHistory.heatArmorStripState,
                    durationMultiplier,
                );
                if (!clonedStateInput) {
                    stateInput = { ...stateInput };
                    clonedStateInput = true;
                }
                stateInput.armor = armorAfterBaseStrip * (1 - corrosiveStrip) * (1 - heatArmorStrip);
            }
            if (exactJointStatusHistoryEnabled && state.criticalStatusHistory !== undefined) {
                const history = state.criticalStatusHistory;
                const coldFreezeUntil = history.coldFreezeUntil;
                let coldStacks = countAfterExpiries(history.coldStackExpiries, eventTime);
                if (coldFreezeUntil !== null && isAfterEncounterTime(coldFreezeUntil, eventTime)) {
                    coldStacks = 10;
                } else if (coldFreezeUntil !== null) {
                    const residualExpiry = coldFreezeUntil +
                        STATUS_EFFECT_RULES.cold.durationSeconds * durationMultiplier;
                    coldStacks = STATUS_EFFECT_RULES.cold.residualStacksAfterFreeze ?? 3;
                    if (!isAfterEncounterTime(residualExpiry, eventTime)) coldStacks = 0;
                }
                const punctureStacks = countAfterExpiries(history.punctureStackExpiries, eventTime);
                const coldCritBonus = input.isAreaDamage ? 0 : coldStacks >= 10
                    ? 1
                    : coldStacks > 0
                        ? Math.min(0.5, 0.1 + (coldStacks - 1) * 0.05)
                        : 0;
                const punctureCritBonus = input.isAreaDamage ? 0 : Math.min(0.25, punctureStacks * 0.05);
                if (stateInput.critChance !== undefined && stateInput.critMultiplier !== undefined) {
                    const critChance = stateInput.critChance + punctureCritBonus;
                    const critMultiplier = stateInput.critMultiplier + coldCritBonus;
                    const hitOutcomes = getCachedHitDamageMultiplierOutcomes(
                        critChance,
                        critMultiplier,
                        stateInput.nonCriticalHitDamageProcs,
                        stateInput.hitLocation,
                        stateInput.critTierEnhancementChance,
                    );
                    let expectedHitDamageMultiplier = 0;
                    for (let i = 0; i < hitOutcomes.length; i++) {
                        const outcome = hitOutcomes[i]!;
                        expectedHitDamageMultiplier += outcome.multiplier * outcome.probability;
                    }
                    stateInput = {
                        ...stateInput,
                        expectedHitDamageMultiplier,
                        hitDamageMultiplierOutcomes: hitOutcomes,
                    };
                }
            }
            if (
                exactJointStatusHistoryEnabled &&
                stateInput.statusCountDamageBonusHistory !== undefined
            ) {
                let coldStatusActive = false;
                const coldHistory = state.criticalStatusHistory;
                if (coldHistory !== undefined) {
                    if (coldHistory.coldFreezeUntil !== null) {
                        if (isAfterEncounterTime(coldHistory.coldFreezeUntil, eventTime)) {
                            coldStatusActive = true;
                        } else {
                            const residualExpiry = coldHistory.coldFreezeUntil +
                                STATUS_EFFECT_RULES.cold.durationSeconds * durationMultiplier;
                            coldStatusActive = (STATUS_EFFECT_RULES.cold.residualStacksAfterFreeze ?? 3) > 0 &&
                                isAfterEncounterTime(residualExpiry, eventTime);
                        }
                    } else {
                        coldStatusActive = coldHistory.coldStackExpiries.some(
                            (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                        );
                    }
                }
                const activeStatusTypes = STATUS_DAMAGE_TYPES.filter((type) => {
                    if (type === "tau") {
                        return (state.tauStackExpiries ?? []).some(
                            (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                        );
                    }
                    if (type === "cold") return coldStatusActive;
                    if (type === "corrosive") {
                        return (state.armorStatusHistory?.corrosiveStackExpiries ?? []).some(
                            (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                        );
                    }
                    if (type === "heat") {
                        const heatState = state.armorStatusHistory?.heatArmorStripState;
                        return heatState !== null && heatState !== undefined &&
                            eventTime <= heatState.lastAppliedAt + heatState.durationSeconds + 1e-9;
                    }
                    if (type === "puncture") {
                        return (state.criticalStatusHistory?.punctureStackExpiries ?? []).some(
                            (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                        );
                    }
                    if (type === "viral") {
                        return (state.viralStackExpiries ?? []).some(
                            (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                        );
                    }
                    return (state.statusCountStackExpiriesByType?.[type] ?? []).some(
                        (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                    );
                });
                const configuredHistory = stateInput.statusCountDamageBonusHistory;
                const history = options.singleProjectileStatusCountDamage
                    ? {
                        ...configuredHistory,
                        expectedProjectiles: 1,
                        expectedDamageMultiplier: 1,
                        projectileStatusPresenceByType: [],
                    }
                    : configuredHistory;
                const damageBracket = Math.max(0.0001, finiteNonNegative(history.damageBracket));
                const directStatusTypeCount = Math.min(
                    16,
                    activeStatusTypes.filter((type) => type !== "tau").length,
                );
                const conditionOverloadStatusTypeCount = Math.min(
                    16,
                    activeStatusTypes.filter((type) =>
                        !options.sameVolleyConditionOverloadTypes?.has(type),
                    ).length,
                );
                const exactMultiplier = 1 + (
                    finiteNonNegative(history.conditionOverloadDamagePerStatusBonus) *
                        conditionOverloadStatusTypeCount +
                    finiteNonNegative(history.directDamagePerStatusBonus) * directStatusTypeCount
                ) / damageBracket;
                let damageByType: Partial<Record<DamageType, number>>;
                const projectilePresence = history.projectileStatusPresenceByType;
                const projectileCount = finiteNonNegative(history.expectedProjectiles);
                const expectedDamageMultiplier = finiteNonNegative(history.expectedDamageMultiplier);
                if (
                    stateInput.rawDamageByType !== undefined &&
                    Number.isFinite(stateInput.baseDamageTotal) &&
                    projectileCount > 1 + 1e-9 &&
                    projectilePresence.length > 0 &&
                    expectedDamageMultiplier > 0
                ) {
                    const wholeProjectiles = Math.floor(projectileCount);
                    const fractionalProjectile = projectileCount - wholeProjectiles;
                    const damageWeightPerProjectile = expectedDamageMultiplier / projectileCount;
                    const activeStatusTypeSet = new Set(activeStatusTypes);
                    const noPresenceBeforeProjectile = new Map<StatusDamageType, number>(
                        STATUS_DAMAGE_TYPES.filter((type) => type !== "tau").map((type) => [
                            type,
                            activeStatusTypeSet.has(type) ? 0 : 1,
                        ]),
                    );
                    const weightedDamageByType = {} as Record<DamageType, number>;
                    for (let i = 0; i < DAMAGE_TYPES.length; i++) {
                        weightedDamageByType[DAMAGE_TYPES[i]!] = 0;
                    }

                    for (let projectileIndex = 0; projectileIndex <= wholeProjectiles; projectileIndex++) {
                        const projectileProbability = projectileIndex < wholeProjectiles
                            ? 1
                            : fractionalProjectile;
                        if (projectileProbability <= 0) continue;

                        let additionalDirectStatusTypes = 0;
                        for (const type of STATUS_DAMAGE_TYPES) {
                            if (type === "tau" || activeStatusTypeSet.has(type)) continue;
                            additionalDirectStatusTypes += 1 -
                                (noPresenceBeforeProjectile.get(type) ?? 1);
                        }
                        const projectileDirectStatusTypeCount = Math.min(
                            16,
                            directStatusTypeCount + additionalDirectStatusTypes,
                        );
                        const projectileMultiplier = 1 + (
                            finiteNonNegative(history.conditionOverloadDamagePerStatusBonus) *
                                conditionOverloadStatusTypeCount +
                            finiteNonNegative(history.directDamagePerStatusBonus) * projectileDirectStatusTypeCount
                        ) / damageBracket;
                        const quantizationBase = finiteNonNegative(stateInput.baseDamageTotal ?? 0) *
                            damageBracket * projectileMultiplier;
                        for (const type of DAMAGE_TYPES) {
                            weightedDamageByType[type] += quantizeDamageContribution(
                                finiteSigned(stateInput.rawDamageByType?.[type] ?? 0) *
                                    finiteNonNegative(history.timedDamageBracketMultiplier) * projectileMultiplier,
                                quantizationBase,
                            ) * projectileProbability * damageWeightPerProjectile;
                        }
                        for (const type of STATUS_DAMAGE_TYPES) {
                            if (type === "tau") continue;
                            const previousNoPresence = noPresenceBeforeProjectile.get(type) ?? 1;
                            const perProjectilePresence = finiteNonNegative(
                                projectilePresence[projectileIndex]?.[type] ?? 0,
                            );
                            noPresenceBeforeProjectile.set(
                                type,
                                previousNoPresence * (1 - projectileProbability * perProjectilePresence),
                            );
                        }
                    }

                    damageByType = Object.fromEntries(DAMAGE_TYPES.map((type) => [
                        type,
                        weightedDamageByType[type] / expectedDamageMultiplier,
                    ])) as Partial<Record<DamageType, number>>;
                } else if (stateInput.rawDamageByType !== undefined &&
                        Number.isFinite(stateInput.baseDamageTotal)) {
                    damageByType = Object.fromEntries(DAMAGE_TYPES.map((type) => [
                        type,
                        quantizeDamageContribution(
                            finiteSigned(stateInput.rawDamageByType?.[type] ?? 0) *
                                finiteNonNegative(history.timedDamageBracketMultiplier) * exactMultiplier,
                            finiteNonNegative(stateInput.baseDamageTotal ?? 0) * damageBracket * exactMultiplier,
                        ),
                    ])) as Partial<Record<DamageType, number>>;
                } else {
                    const multiplierRatio = exactMultiplier /
                        Math.max(1e-9, finiteNonNegative(history.meanDamageMultiplier));
                    damageByType = Object.fromEntries(DAMAGE_TYPES.map((type) => [
                        type,
                        finiteNonNegative(stateInput.damageByType[type] ?? 0) * multiplierRatio,
                    ])) as Partial<Record<DamageType, number>>;
                }
                stateInput = { ...stateInput, damageByType };
            }
            if (!exactViralStackHistoryEnabled || state.viralStackExpiries === undefined) return stateInput;
            const expectedQueueViralBonus = expectedLinearStackBonus("viral", 1, 0.25);
            const configuredViralBonus = finiteNonNegative(stateInput.viralHealthDamageBonus ?? 0);
            const baseViralBonus = Math.max(0, configuredViralBonus - expectedQueueViralBonus);
            const activeViralStacks = state.viralStackExpiries.filter((expiresAt) => isAfterEncounterTime(expiresAt, eventTime)).length;
            const exactViralBonus = activeViralStacks > 0
                ? 1 + 0.25 * (activeViralStacks - 1)
                : 0;
            return { ...stateInput, viralHealthDamageBonus: baseViralBonus + exactViralBonus };
        };
        const gatedDamageMultiplierFor = (state: EncounterPoolState) => {
            const gateActive = isAfterEncounterTime(state.enemyShieldGateUntil, eventTime);
            const gateMode = input.enemyShieldGateHitMode ?? "body";
            return !gateActive || gateMode === "weakspot"
                ? 1
                : gateMode === "blockedArea"
                    ? 0
                    : ENEMY_SHIELD_GATE_BODY_DAMAGE_MULTIPLIER;
        };
        const aggregate = {
            damageByPool: zeroPools(),
            uncappedDamageByPool: zeroPools(),
            poolBreakProbability: zeroPools(),
        };
        let activePool: DirectTargetDamageResult["activePool"] = "health";
        let transitionApplied = false;
        const projectileCount = finiteNonNegative(directInput.expectedProjectiles ?? 1);
        const expectedDamageMultiplier = finiteNonNegative(directInput.expectedDamageMultiplier ?? projectileCount);
        const hitDamageMultiplierOutcomes = directInput.hitDamageMultiplierOutcomes ?? (
            directInput.critChance !== undefined && directInput.critMultiplier !== undefined
                ? getHitDamageMultiplierOutcomes(
                    directInput.critChance,
                    directInput.critMultiplier,
                    directInput.nonCriticalHitDamageProcs,
                    directInput.hitLocation,
                    directInput.critTierEnhancementChance,
                )
                : [{
                    multiplier: finiteNonNegative(directInput.expectedHitDamageMultiplier ?? 1),
                    probability: 1,
                }]
        );
        const canTrackProjectileDotCritStatus =
            directInput.trackProjectileDotCritStatus === true &&
            projectileCount > 0 &&
            projectileCount <= 12 &&
            (Number.isInteger(projectileCount) || directInput.trackFractionalProjectilePresence === true) &&
            Math.abs(expectedDamageMultiplier - projectileCount) <= 1e-9 &&
            finiteNonNegative(directInput.singleProjectileDamageBonus ?? 0) <= 1e-9 &&
            hitDamageMultiplierOutcomes !== null &&
            hitDamageMultiplierOutcomes.every((outcome) => outcome.dotDamageMultiplierByType !== undefined) &&
            STATUS_DAMAGE_TYPES.some((type) => (baselineDotDamageMultiplierByType[type] ?? 0) > 0);
        const canTrackSingleProjectileDotCritStatus = canTrackProjectileDotCritStatus &&
            (directInput.mergedProjectileCriticalRoll === true || Math.abs(projectileCount - 1) <= 1e-9);
        const normalizedDotSeedMultipliers = (
            multiplierByType: Partial<Record<StatusDamageType, number>> | undefined,
        ): Partial<Record<StatusDamageType, number>> | undefined => {
            if (!multiplierByType) return undefined;
            const normalized = Object.fromEntries(STATUS_DAMAGE_TYPES.flatMap((type) => {
                const baselineMultiplier = finiteNonNegative(baselineDotDamageMultiplierByType[type] ?? 0);
                return baselineMultiplier > 0
                    ? [[type, finiteNonNegative(multiplierByType[type] ?? 0) / baselineMultiplier]]
                    : [];
            })) as Partial<Record<StatusDamageType, number>>;
            return Object.keys(normalized).length > 0 ? normalized : undefined;
        };
        const expectedDotSeedMultipliers = canTrackSingleProjectileDotCritStatus
            ? normalizedDotSeedMultipliers(Object.fromEntries(STATUS_DAMAGE_TYPES.map((type) => [
                type,
                hitDamageMultiplierOutcomes!.reduce(
                    (sum, outcome) => sum + finiteNonNegative(outcome.dotDamageMultiplierByType?.[type] ?? 0) *
                        finiteNonNegative(outcome.probability),
                    0,
                ),
            ])) as Partial<Record<StatusDamageType, number>>)
            : undefined;
        const normalizedProjectileDotSeedMultipliers = (
            projectileSeeds: readonly Partial<Record<StatusDamageType, number>>[] | undefined,
        ) => projectileSeeds?.map((projectileSeedsByType) =>
            normalizedDotSeedMultipliers(projectileSeedsByType) ?? {},
        );
        const tryApplySequentialViralProjectileDamage = (): boolean => {
            const projectileCountOutcomes = getSupportedProjectileCountOutcomes(
                projectileCount,
                directInput.projectileCountOutcomes,
            );
            const maxProjectileCount = projectileCountOutcomes?.reduce(
                (maximum, outcome) => Math.max(maximum, outcome.count),
                0,
            ) ?? 0;
            if (
                directInput.mergedProjectileCriticalRoll ||
                directInput.sequentialViralProjectileDamageEnabled === false ||
                !exactViralStackHistoryEnabled ||
                !poolStateDistributionExact ||
                encounterPoolStates.length === 0 ||
                hasConfiguredDotDamage ||
                !projectileCountOutcomes ||
                maxProjectileCount <= 1 ||
                Math.abs(expectedDamageMultiplier - projectileCount) > 1e-9 ||
                finiteNonNegative(directInput.singleProjectileDamageBonus ?? 0) > 1e-9 ||
                finiteNonNegative(input.statusRollsPerAttack ?? 0) <= 0 ||
                input.statusProcWeightsByType === undefined ||
                STATUS_DAMAGE_TYPES.some((type) => type !== "viral" &&
                    !NEUTRAL_SAME_VOLLEY_STATUS_TYPES.has(type) &&
                    finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0) > 1e-9) ||
                !hitDamageMultiplierOutcomes ||
                input.attachedAttackDamageSequence ||
                input.nightwatchNapalm ||
                encounterPoolStates.some((state) =>
                    state.viralStackExpiries === undefined ||
                    state.pools.overguard > Number.EPSILON ||
                    state.pools.shields > Number.EPSILON,
                )
            ) return false;

            const viralWeight = finiteNonNegative(input.statusProcWeightsByType.viral ?? 0);
            const totalEligibleStatusWeight = STATUS_DAMAGE_TYPES.reduce((sum, type) => {
                if (statusImmuneTypes.has(type) || type === "magnetic") return sum;
                return sum + finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0);
            }, 0);
            if (viralWeight <= 0 || totalEligibleStatusWeight <= 0) return false;

            const viralProcCountOutcomes = weightedStatusProcCountDistribution(
                1,
                finiteNonNegative(input.statusRollsPerAttack ?? 0) / projectileCount,
                viralWeight / totalEligibleStatusWeight,
                1,
                STATUS_EFFECT_RULES.viral.maxStacks ?? 10,
            );
            if (
                !viralProcCountOutcomes ||
                viralProcCountOutcomes.reduce((sum, outcome) =>
                    sum + outcome.count * finiteNonNegative(outcome.probability), 0,
                ) <= 1e-12
            ) return false;

            const configuredViralBonus = finiteNonNegative(directInput.viralHealthDamageBonus ?? 0);
            const baseViralBonus = Math.max(
                0,
                configuredViralBonus - expectedLinearStackBonus("viral", 1, 0.25),
            );
            const viralBonusForStackCount = (stackCount: number) => stackCount > 0
                ? 1 + 0.25 * (Math.min(10, stackCount) - 1)
                : 0;
            type SequentialViralBranch = {
                health: number;
                viralStackExpiries: number[];
                probability: number;
                defeated: boolean;
            };
            const sequentialAggregate = {
                damageByPool: zeroPools(),
                uncappedDamageByPool: zeroPools(),
                poolBreakProbability: zeroPools(),
            };
            const nextStates: EncounterPoolState[] = [];
            let totalTransitions = 0;
            let killedTimeWeightedSum = 0;
            const viralStackCap = STATUS_EFFECT_RULES.viral.maxStacks ?? 10;
            const viralDuration = STATUS_EFFECT_RULES.viral.durationSeconds *
                Math.max(0, finiteNonNegative(input.statusDurationMultiplier ?? 1));

            for (const state of encounterPoolStates) {
                const activeExpiries = (state.viralStackExpiries ?? [])
                    .filter((expiresAt) => isAfterEncounterTime(expiresAt, eventTime));
                const stateInput = directInputForState(state);
                const gateMultiplier = gatedDamageMultiplierFor(state);

                for (const countOutcome of projectileCountOutcomes) {
                    let branches: SequentialViralBranch[] = [{
                        health: state.pools.health,
                        viralStackExpiries: activeExpiries,
                        probability: 1,
                        defeated: state.pools.health <= Number.EPSILON,
                    }];

                    for (let projectileIndex = 0; projectileIndex < countOutcome.count; projectileIndex++) {
                        const merged = new Map<string, SequentialViralBranch>();
                        const addBranch = (branch: SequentialViralBranch) => {
                            if (branch.probability <= 1e-15) return;
                            totalTransitions++;
                            if (totalTransitions > maxPoolTransitionsPerEvent) return;
                            const key = `${branch.health}|${branch.viralStackExpiries.join(",")}|${branch.defeated ? 1 : 0}`;
                            const current = merged.get(key);
                            if (current) current.probability += branch.probability;
                            else merged.set(key, branch);
                        };

                        for (const branch of branches) {
                            if (branch.defeated) {
                                addBranch(branch);
                                if (totalTransitions > maxPoolTransitionsPerEvent) return false;
                                continue;
                            }
                            for (const hitOutcome of hitDamageMultiplierOutcomes) {
                                const hitProbability = finiteNonNegative(hitOutcome.probability);
                                if (hitProbability <= 0) continue;
                                const hitInput = calculateDirectDamageToInitialPools({
                                    ...stateInput,
                                    expectedProjectiles: 1,
                                    expectedDamageMultiplier: 1,
                                    expectedHitDamageMultiplier: hitOutcome.multiplier,
                                    hitDamageMultiplierOutcomes: [{ multiplier: hitOutcome.multiplier, probability: 1 }],
                                    precomputedAttackDamageMultiplierOutcomes: [{
                                        multiplier: hitOutcome.multiplier,
                                        probability: 1,
                                    }],
                                    singleProjectileDamageBonus: 0,
                                    viralHealthDamageBonus: baseViralBonus +
                                        viralBonusForStackCount(branch.viralStackExpiries.length),
                                    health: branch.health,
                                    shields: 0,
                                    overguard: 0,
                                    includePoolDamageOutcomes: true,
                                });
                                const rawHealthDamage = finiteNonNegative(hitInput.uncappedDamageByPool.health);
                                const appliedHealthDamage = Math.min(
                                    branch.health,
                                    rawHealthDamage * gateMultiplier,
                                );
                                const nextHealth = Math.max(0, branch.health - appliedHealthDamage);
                                const eventProbability = branch.probability * hitProbability;
                                const weightedProbability = state.probability * countOutcome.probability * eventProbability;
                                sequentialAggregate.damageByPool.health += appliedHealthDamage * weightedProbability;
                                sequentialAggregate.uncappedDamageByPool.health +=
                                    rawHealthDamage * weightedProbability;
                                const defeated = nextHealth <= Number.EPSILON;
                                if (defeated) sequentialAggregate.poolBreakProbability.health += weightedProbability;

                                const postHitBranch: SequentialViralBranch = {
                                    health: nextHealth,
                                    viralStackExpiries: branch.viralStackExpiries,
                                    probability: eventProbability,
                                    defeated,
                                };
                                if (defeated) {
                                    addBranch(postHitBranch);
                                } else {
                                    for (const procOutcome of viralProcCountOutcomes) {
                                        if (procOutcome.probability <= 0) continue;
                                        addBranch({
                                            ...postHitBranch,
                                            viralStackExpiries: applyCappedStackExpiries(
                                                postHitBranch.viralStackExpiries, procOutcome.count,
                                                eventTime + viralDuration, viralStackCap,
                                            ),
                                            probability: eventProbability * procOutcome.probability,
                                        });
                                    }
                                }
                                if (totalTransitions > maxPoolTransitionsPerEvent) return false;
                            }
                        }
                        branches = [...merged.values()];
                    }

                    for (const branch of branches) {
                        const probability = state.probability * countOutcome.probability * branch.probability;
                        if (branch.defeated) {
                            killedTimeWeightedSum += probability * eventTime;
                            continue;
                        }
                        nextStates.push({
                            ...state,
                            pools: { ...state.pools, health: branch.health },
                            probability,
                            viralStackExpiries: branch.viralStackExpiries,
                        });
                    }
                }
            }

            aggregate.damageByPool.health = sequentialAggregate.damageByPool.health;
            aggregate.uncappedDamageByPool.health = sequentialAggregate.uncappedDamageByPool.health;
            aggregate.poolBreakProbability.health = sequentialAggregate.poolBreakProbability.health;
            expectedKillTimeWeightedSum += killedTimeWeightedSum;
            encounterPoolStates = nextStates;
            finishEncounterPoolTransition();
            exactViralHistoryBranchedByDirectAttack = true;
            activePool = "health";
            transitionApplied = true;
            return true;
        };

        // Direct per-status bonuses and Corrosive armor strip can change later
        // pellet damage. Keep those proc branches attached to the pool
        // transitions when all other per-pellet rules stay within this bound.
        // Condition Overload still uses the pre-attack snapshot for this volley.
        const tryApplySequentialStatusProjectileDamage = (): boolean => {
            const statusWeights = input.statusProcWeightsByType;
            const statusRolls = finiteNonNegative(input.statusRollsPerAttack ?? 0);
            const corrosiveStackCapInput = input.statusStackCaps?.corrosive;
            const corrosiveStackCap = Number.isFinite(corrosiveStackCapInput)
                ? Math.max(0, Math.min(
                    STATUS_EFFECT_RULES.corrosive.maxStacks ?? 10,
                    Math.floor(corrosiveStackCapInput ?? 0),
                ))
                : STATUS_EFFECT_RULES.corrosive.maxStacks ?? 10;
            const corrosiveArmorPathEnabled =
                !statusImmuneTypes.has("corrosive") &&
                finiteNonNegative(statusWeights?.corrosive ?? 0) > 1e-9 &&
                corrosiveStackCap > 0 &&
                armorAfterBaseStrip > 0;
            const magneticStackCapInput = input.statusStackCaps?.magnetic;
            const magneticStackCap = Number.isFinite(magneticStackCapInput)
                ? Math.max(0, Math.min(
                    STATUS_EFFECT_RULES.magnetic.maxStacks ?? 10,
                    Math.floor(magneticStackCapInput ?? 0),
                ))
                : STATUS_EFFECT_RULES.magnetic.maxStacks ?? 10;
            const magneticStatusConfigured = !statusImmuneTypes.has("magnetic") &&
                finiteNonNegative(statusWeights?.magnetic ?? 0) > 1e-9 &&
                magneticStackCap > 0;
            const magneticWithinVolleyPathEnabled = magneticStatusConfigured &&
                exactMagneticBreakStackHistoryEnabled &&
                statusRolls / Math.max(projectileCount, 1) <= 1 + 1e-9 &&
                encounterPoolStates.every((state) => state.statusCountStackExpiriesByType !== undefined);
            // Critical status bonuses can affect the next projectile in a volley.
            // Keep one ordinary status roll per projectile so the presence mask
            // also identifies its count. Cold under Overguard retains the existing
            // fallback until its changing stack cap is tracked per projectile.
            const criticalWithinVolleyPathEnabled =
                statusRolls / Math.max(projectileCount, 1) <= 1 + 1e-9 &&
                (!statusWeights?.cold || encounterPoolStates.every((state) => state.pools.overguard <= 0)) &&
                encounterPoolStates.every((state) => state.criticalStatusHistory !== undefined) &&
                (finiteNonNegative(statusWeights?.cold ?? 0) > 0 ||
                    finiteNonNegative(statusWeights?.puncture ?? 0) > 0) &&
                !hasPositiveStatusValue(input.forcedStatusApplicationsPerAttackByType);
            const statusCountDamagePathEnabled = hasPerStatusDamageBonus;
            const supportedProjectileCounts = getSupportedProjectileCountOutcomes(
                projectileCount,
                directInput.projectileCountOutcomes,
            );
            const maximumProjectiles = supportedProjectileCounts?.reduce(
                (maximum, outcome) => Math.max(maximum, outcome.count),
                0,
            ) ?? 0;
            if (
                directInput.mergedProjectileCriticalRoll ||
                (!statusCountDamagePathEnabled && !corrosiveArmorPathEnabled && !magneticWithinVolleyPathEnabled &&
                    !criticalWithinVolleyPathEnabled) ||
                (statusCountDamagePathEnabled && !exactStatusCountDamageBonusHistoryEnabled) ||
                !exactJointStatusHistoryEnabled ||
                !poolStateDistributionExact ||
                encounterPoolStates.length === 0 ||
                !exactJointProjectileCountDistributionSupported ||
                projectileCount <= 1 ||
                projectileCount > maximumProjectiles ||
                Math.abs(expectedDamageMultiplier - projectileCount) > 1e-9 ||
                supportedProjectileCounts === null ||
                supportedProjectileCounts.length === 0 ||
                supportedProjectileCounts.length > 2 ||
                finiteNonNegative(directInput.singleProjectileDamageBonus ?? 0) > 1e-9 ||
                statusRolls <= 0 ||
                statusRolls / projectileCount > MAX_EXACT_JOINT_STATUS_ROLLS_PER_PROJECTILE + 1e-9 ||
                expectedTauStackCount() > 1e-9 ||
                statusWeights === undefined ||
                !hitDamageMultiplierOutcomes ||
                hasConfiguredDotDamage ||
                input.autoSpoolShotSequenceRule ||
                input.attachedAttackDamageSequence ||
                input.nightwatchNapalm ||
                (input.uniqueStatusProcsPerAttack?.length ?? 0) > 0 ||
                (magneticBreakProcActive && !magneticWithinVolleyPathEnabled) ||
                (statusCountDamagePathEnabled && encounterPoolStates.some(
                    (state) => state.statusCountStackExpiriesByType === undefined,
                )) ||
                input.enemyShieldGateHitMode === "blockedArea"
            ) return false;

            const types: StatusDamageType[] = [];
            let totalEligibleWeight = 0;
            for (const type of STATUS_DAMAGE_TYPES) {
                if (statusImmuneTypes.has(type)) continue;
                const weight = finiteNonNegative(statusWeights[type] ?? 0);
                if (weight <= 0) continue;
                if (type === "magnetic" && !magneticWithinVolleyPathEnabled) return false;
                if ((type === "cold" || type === "puncture") && !criticalWithinVolleyPathEnabled) return false;
                const configuredCap = input.statusStackCaps?.[type];
                if (Number.isFinite(configuredCap) && Math.floor(finiteNonNegative(configuredCap ?? 0)) <= 0) {
                    continue;
                }
                if (!NEUTRAL_SAME_VOLLEY_STATUS_TYPES.has(type) &&
                    type !== "corrosive" && type !== "magnetic" && type !== "cold" && type !== "puncture" &&
                    !(type === "viral" && exactViralStackHistoryEnabled)) return false;
                types.push(type);
                totalEligibleWeight += weight;
            }
            if (types.length === 0 || totalEligibleWeight <= 0) return false;

            const statusOutcomesForPoolAvailability = (magneticAvailable: boolean) => {
                const eligibleWeight = types.reduce((sum, type) =>
                    sum + (type === "magnetic" && !magneticAvailable
                        ? 0
                        : finiteNonNegative(statusWeights[type] ?? 0)), 0);
                if (eligibleWeight <= 0) {
                    return [{ statusMask: 0, corrosiveCount: 0, viralCount: 0, probability: 1 }];
                }
                const typeProbabilities = Object.fromEntries(types.map((type) => [
                    type,
                    type === "magnetic" && !magneticAvailable
                        ? 0
                        : finiteNonNegative(statusWeights[type] ?? 0) / eligibleWeight,
                ])) as Partial<Record<StatusDamageType, number>>;
                return weightedStatusTypePresenceDistributionPerProjectile(
                    statusRolls / projectileCount,
                    typeProbabilities,
                    types,
                );
            };
            const perProjectileStatusOutcomes = magneticWithinVolleyPathEnabled
                ? null
                : statusOutcomesForPoolAvailability(true);
            const perProjectileMagneticAvailableOutcomes = magneticWithinVolleyPathEnabled
                ? statusOutcomesForPoolAvailability(true)
                : null;
            const perProjectileMagneticUnavailableOutcomes = magneticWithinVolleyPathEnabled
                ? statusOutcomesForPoolAvailability(false)
                : null;
            if (
                (!magneticWithinVolleyPathEnabled && perProjectileStatusOutcomes === null) ||
                (magneticWithinVolleyPathEnabled &&
                    (perProjectileMagneticAvailableOutcomes === null ||
                        perProjectileMagneticUnavailableOutcomes === null))
            ) return false;

            // Some bounded Corrosive histories have a small enough complete
            // hit × status tree for exact same-volley scoring even when it
            // exceeds the general event budget. The tree bound includes every
            // hit/status outcome for each projectile from one starting state,
            // so it remains conservative as branches cross defense pools. Multiply
            // it by the current exact starting-state count before widening the
            // budget for histories carried from earlier attacks.
            // Neutral types may compete for proc rolls or feed exact same-volley
            // per-status bonuses; Viral may also alter later Health hits when
            // its stack history is exact. Other unsupported histories retain
            // the default budget and fallback.
            // Histories that have expired by this event no longer distinguish
            // starting branches. Remove them before bounding the tree so prior
            // attacks do not consume budget for stale status combinations.
            const startingEncounterPoolStates = mergeEncounterPoolStates(
                encounterPoolStates.map((state) => {
                    const statusCountStackExpiriesByType = state.statusCountStackExpiriesByType === undefined
                        ? undefined
                        : Object.fromEntries(
                            Object.entries(state.statusCountStackExpiriesByType)
                                .map(([type, expiries]) => [
                                    type,
                                    (expiries ?? []).filter((expiresAt) => isAfterEncounterTime(expiresAt, eventTime)),
                                ])
                                .filter(([, expiries]) => (expiries as number[]).length > 0),
                        ) as Partial<Record<StatusDamageType, number[]>>;
                    const armorStatusHistory = state.armorStatusHistory === undefined
                        ? undefined
                        : {
                            ...state.armorStatusHistory,
                            corrosiveStackExpiries: state.armorStatusHistory.corrosiveStackExpiries.filter(
                                (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                            ),
                        };
                    return {
                        ...state,
                        ...(state.viralStackExpiries !== undefined
                            ? {
                                viralStackExpiries: state.viralStackExpiries.filter(
                                    (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                                ),
                            }
                            : {}),
                        ...(statusCountStackExpiriesByType !== undefined
                            ? { statusCountStackExpiriesByType }
                            : {}),
                        ...(armorStatusHistory !== undefined ? { armorStatusHistory } : {}),
                    };
                }),
            );
            const startingPoolStateCount = startingEncounterPoolStates.length;
            const singleProjectileCount = supportedProjectileCounts.length === 1
                ? supportedProjectileCounts[0]
                : undefined;
            const hitOutcomeBranchCount = startingEncounterPoolStates.reduce((maximum, state) => {
                const stateHitOutcomes = directInputForState(state).hitDamageMultiplierOutcomes ??
                    hitDamageMultiplierOutcomes;
                const branchCount = stateHitOutcomes.filter((outcome) =>
                    finiteNonNegative(outcome.probability) > 1e-15,
                ).length;
                return Math.max(maximum, branchCount);
            }, 0);
            const statusOutcomeBranchCount = (perProjectileStatusOutcomes ?? []).filter((outcome) =>
                finiteNonNegative(outcome.probability) > 1e-15,
            ).length;
            const branchCountPerProjectile = hitOutcomeBranchCount * statusOutcomeBranchCount;
            let fullTreeTransitionUpperBound = 0;
            let branchesAtProjectile = 1;
            if (singleProjectileCount && branchCountPerProjectile > 0) {
                for (let projectileIndex = 0; projectileIndex < singleProjectileCount.count; projectileIndex++) {
                    branchesAtProjectile *= branchCountPerProjectile;
                    fullTreeTransitionUpperBound += branchesAtProjectile;
                    if (fullTreeTransitionUpperBound > maxExtendedCorrosiveTransitionsPerEvent) break;
                }
            }
            const completeEncounterTransitionUpperBound =
                fullTreeTransitionUpperBound * startingPoolStateCount;
            const useExtendedCorrosiveTransitionBudget =
                types.includes("corrosive") &&
                types.every((type) => type === "corrosive" ||
                    NEUTRAL_SAME_VOLLEY_STATUS_TYPES.has(type) ||
                    type === "viral" && exactViralStackHistoryEnabled) &&
                corrosiveArmorPathEnabled &&
                (!statusCountDamagePathEnabled || exactStatusCountDamageBonusHistoryEnabled) &&
                !magneticWithinVolleyPathEnabled &&
                startingPoolStateCount > 0 &&
                singleProjectileCount !== undefined &&
                singleProjectileCount.count <= MAX_EXACT_JOINT_PROJECTILE_COUNT &&
                Math.abs(singleProjectileCount.count - Math.round(singleProjectileCount.count)) <= 1e-9 &&
                Math.abs(projectileCount - singleProjectileCount.count) <= 1e-9 &&
                completeEncounterTransitionUpperBound > maxPoolTransitionsPerEvent &&
                completeEncounterTransitionUpperBound <= maxExtendedCorrosiveTransitionsPerEvent;
            const useExtendedViralDotTransitionBudget =
                exactViralStackHistoryEnabled &&
                hasConfiguredDotDamage &&
                startingPoolStateCount > 0 &&
                startingPoolStateCount <= maxViralDotHistoryStates / 2 &&
                completeEncounterTransitionUpperBound > maxPoolTransitionsPerEvent &&
                completeEncounterTransitionUpperBound <= maxViralDotTransitionsPerEvent;
            const statusTransitionBudget = useExtendedCorrosiveTransitionBudget
                ? maxExtendedCorrosiveTransitionsPerEvent
                : useExtendedViralDotTransitionBudget
                    ? maxViralDotTransitionsPerEvent
                    : maxPoolTransitionsPerEvent;

            const typeBits = new Map(types.map((type, index) => [type, 1 << index]));
            const statusDuration = Object.fromEntries(types.map((type) => [
                type,
                STATUS_EFFECT_RULES[type].durationSeconds * durationMultiplier,
            ])) as Partial<Record<StatusDamageType, number>>;
            if (types.some((type) => finiteNonNegative(statusDuration[type] ?? 0) <= 0)) return false;

            type SequentialStatusBranch = {
                pools: Record<TargetDamagePool, number>;
                enemyShieldGateUntil: number;
                statusMask: number;
                corrosiveStacksFromVolley: number;
                statusProcCountsFromVolley: number[];
                magneticBreakProcTimes: Record<MagneticBreakSourcePool, number | null>;
                magneticBreakProcEventIds: Record<MagneticBreakSourcePool, number | null>;
                magneticBreakProcStackCounts: Record<MagneticBreakSourcePool, number | null>;
                probability: number;
                defeated: boolean;
            };
            const sequentialAggregate = {
                damageByPool: zeroPools(),
                uncappedDamageByPool: zeroPools(),
                poolBreakProbability: zeroPools(),
            };
            const nextStates: EncounterPoolState[] = [];
            let totalTransitions = 0;
            let overflowed = false;
            let killedTimeWeightedSum = 0;
            let survivingProbability = 0;
            const survivingStatusApplications = Object.fromEntries(types.map((type) => [type, 0])) as
                Partial<Record<StatusDamageType, number>>;
            const survivingStatusPresence = Object.fromEntries(types.map((type) => [type, 0])) as
                Partial<Record<StatusDamageType, number>>;
            const magneticTypeIndex = types.indexOf("magnetic");
            const magneticStackExpiriesAfterVolley = (
                state: EncounterPoolState,
                magneticProcsFromVolley: number,
            ) => {
                const expiries = (state.statusCountStackExpiriesByType?.magnetic ?? [])
                    .filter((expiresAt) => isAfterEncounterTime(expiresAt, eventTime));
                for (let stackIndex = 0; stackIndex < magneticProcsFromVolley; stackIndex++) {
                    if (magneticStackCap <= 0) break;
                    const nextExpiry = eventTime + finiteNonNegative(statusDuration.magnetic ?? 0);
                    if (expiries.length < magneticStackCap) {
                        expiries.push(nextExpiry);
                    } else {
                        let oldestIndex = 0;
                        for (let index = 1; index < expiries.length; index++) {
                            if ((expiries[index] ?? Number.POSITIVE_INFINITY) <
                                (expiries[oldestIndex] ?? Number.POSITIVE_INFINITY)) oldestIndex = index;
                        }
                        expiries[oldestIndex] = nextExpiry;
                    }
                }
                return expiries.sort((left, right) => left - right);
            };
            const viralTypeIndex = types.indexOf("viral");
            const viralStackExpiriesAfterVolley = (
                state: EncounterPoolState,
                viralProcsFromVolley: number,
            ) => {
                const expiries = (state.viralStackExpiries ?? [])
                    .filter((expiresAt) => isAfterEncounterTime(expiresAt, eventTime));
                return applyCappedStackExpiries(expiries, viralProcsFromVolley,
                    eventTime + finiteNonNegative(statusDuration.viral ?? 0), STATUS_EFFECT_RULES.viral.maxStacks ?? 10);
            };
            const stateWithStatusMask = (
                state: EncounterPoolState,
                statusMask: number,
                corrosiveStacksFromVolley: number,
                statusProcCountsFromVolley: readonly number[],
            ): EncounterPoolState => {
                let criticalStatusHistory = state.criticalStatusHistory;
                if (criticalWithinVolleyPathEnabled && criticalStatusHistory) {
                    const coldCount = statusProcCountsFromVolley[types.indexOf("cold")] ?? 0;
                    const punctureCount = statusProcCountsFromVolley[types.indexOf("puncture")] ?? 0;
                    const capFor = (type: "cold" | "puncture", defaultCap: number) =>
                        Number.isFinite(input.statusStackCaps?.[type])
                            ? Math.min(defaultCap, Math.max(0, Math.floor(input.statusStackCaps?.[type] ?? 0)))
                            : defaultCap;
                    const coldCap = capFor("cold", 10);
                    let coldStackExpiries = criticalStatusHistory.coldStackExpiries.filter(
                        (expiry) => isAfterEncounterTime(expiry, eventTime),
                    );
                    let coldFreezeUntil = criticalStatusHistory.coldFreezeUntil;
                    if (coldFreezeUntil !== null && !isAfterEncounterTime(coldFreezeUntil, eventTime)) {
                        const residualExpiry = coldFreezeUntil + STATUS_EFFECT_RULES.cold.durationSeconds * durationMultiplier;
                        coldStackExpiries = isAfterEncounterTime(residualExpiry, eventTime)
                            ? Array.from({ length: STATUS_EFFECT_RULES.cold.residualStacksAfterFreeze ?? 3 }, () => residualExpiry)
                            : [];
                        coldFreezeUntil = null;
                    }
                    if (coldFreezeUntil === null && coldCount > 0) {
                        const added = Math.min(coldCount, Math.max(0, coldCap - coldStackExpiries.length));
                        coldStackExpiries.push(...Array.from({ length: added }, () =>
                            eventTime + STATUS_EFFECT_RULES.cold.durationSeconds * durationMultiplier));
                        if (coldCap >= 10 && coldStackExpiries.length >= 10) {
                            coldFreezeUntil = eventTime + (STATUS_EFFECT_RULES.cold.freezeDurationSeconds ?? 3) * durationMultiplier;
                            coldStackExpiries = Array.from({ length: 10 }, () => coldFreezeUntil!);
                        }
                    }
                    criticalStatusHistory = {
                        coldStackExpiries, coldFreezeUntil,
                        punctureStackExpiries: applyCappedStackExpiries(
                            criticalStatusHistory.punctureStackExpiries.filter((expiry) => isAfterEncounterTime(expiry, eventTime)),
                            punctureCount, eventTime + STATUS_EFFECT_RULES.puncture.durationSeconds * durationMultiplier,
                            capFor("puncture", 5),
                        ),
                    };
                }
                const expiriesByType: Partial<Record<StatusDamageType, number[]>> = Object.fromEntries(
                    Object.entries(state.statusCountStackExpiriesByType ?? {})
                        .map(([type, expiries]) => [type,
                            (expiries ?? []).filter((expiresAt) => isAfterEncounterTime(expiresAt, eventTime)),
                        ])
                        .filter(([, expiries]) => (expiries as number[]).length > 0),
                ) as Partial<Record<StatusDamageType, number[]>>;
                for (const type of types) {
                    const bit = typeBits.get(type) ?? 0;
                    if ((statusMask & bit) === 0) continue;
                    if (type === "magnetic" && magneticWithinVolleyPathEnabled) {
                        expiriesByType.magnetic = magneticStackExpiriesAfterVolley(
                            state,
                            statusProcCountsFromVolley[magneticTypeIndex] ?? 0,
                        );
                    } else if (type === "magnetic" && exactMagneticBreakStackHistoryEnabled) {
                        expiriesByType.magnetic = applyCappedStackExpiries(
                            expiriesByType.magnetic ?? [], 1, eventTime + finiteNonNegative(statusDuration.magnetic ?? 0),
                            Number.isFinite(input.statusStackCaps?.magnetic)
                                ? Math.min(STATUS_EFFECT_RULES.magnetic.maxStacks ?? 10, Math.max(0, Math.floor(input.statusStackCaps?.magnetic ?? 0)))
                                : STATUS_EFFECT_RULES.magnetic.maxStacks ?? 10,
                        );
                    } else if (statusCountDamagePathEnabled) {
                        expiriesByType[type] = [eventTime + finiteNonNegative(statusDuration[type] ?? 0)];
                    }
                }
                const viralStackExpiries = viralTypeIndex >= 0 && exactViralStackHistoryEnabled
                    ? viralStackExpiriesAfterVolley(
                        state,
                        statusProcCountsFromVolley[viralTypeIndex] ?? 0,
                    )
                    : state.viralStackExpiries;
                let armorStatusHistory = state.armorStatusHistory;
                if (armorStatusHistory && corrosiveStacksFromVolley > 0) {
                    const activeCorrosiveExpiries = armorStatusHistory.corrosiveStackExpiries.filter(
                        (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                    );
                    armorStatusHistory = {
                        ...armorStatusHistory,
                        corrosiveStackExpiries: applyCappedStackExpiries(
                            activeCorrosiveExpiries, corrosiveStacksFromVolley,
                            eventTime + finiteNonNegative(statusDuration.corrosive ?? 0), corrosiveStackCap,
                        ),
                    };
                }
                return {
                    ...state,
                    ...(statusCountDamagePathEnabled || magneticWithinVolleyPathEnabled
                        ? { statusCountStackExpiriesByType: expiriesByType }
                        : {}),
                    ...(viralStackExpiries !== undefined ? { viralStackExpiries } : {}),
                    ...(armorStatusHistory ? { armorStatusHistory } : {}),
                    ...(criticalWithinVolleyPathEnabled && criticalStatusHistory ? { criticalStatusHistory } : {}),
                };
            };
            const stateKey = (branch: SequentialStatusBranch) =>
                `${branch.pools.overguard}|${branch.pools.shields}|` +
                `${branch.pools.health}|${branch.enemyShieldGateUntil}|` +
                `${branch.statusMask}|${branch.corrosiveStacksFromVolley}|` +
                `${branch.statusProcCountsFromVolley.join(",")}|` +
                `${branch.magneticBreakProcTimes.overguard ?? "none"}|` +
                `${branch.magneticBreakProcTimes.shields ?? "none"}|` +
                `${branch.magneticBreakProcEventIds.overguard ?? "none"}|` +
                `${branch.magneticBreakProcEventIds.shields ?? "none"}|` +
                `${branch.magneticBreakProcStackCounts.overguard ?? "none"}|` +
                `${branch.magneticBreakProcStackCounts.shields ?? "none"}|${branch.defeated ? 1 : 0}`;
            const addBranch = (
                map: Map<string, SequentialStatusBranch>,
                branch: SequentialStatusBranch,
            ) => {
                if (branch.probability <= 0) return;
                // Bound the combined status, critical, and pool history work
                // by transitions so deterministic high-multishot volleys can
                // remain exact without admitting oversized branch trees.
                totalTransitions++;
                if (totalTransitions > statusTransitionBudget) {
                    overflowed = true;
                    return;
                }
                const key = stateKey(branch);
                const prior = map.get(key);
                if (prior) prior.probability += branch.probability;
                else map.set(key, branch);
            };

            for (const state of startingEncounterPoolStates) {
                for (const countOutcome of supportedProjectileCounts) {
                    let branches: SequentialStatusBranch[] = [{
                        pools: { ...state.pools },
                        enemyShieldGateUntil: state.enemyShieldGateUntil,
                        statusMask: 0,
                        corrosiveStacksFromVolley: 0,
                        statusProcCountsFromVolley: types.map(() => 0),
                        magneticBreakProcTimes: { ...state.magneticBreakProcTimes },
                        magneticBreakProcEventIds: { ...state.magneticBreakProcEventIds },
                        magneticBreakProcStackCounts: { ...state.magneticBreakProcStackCounts },
                        probability: 1,
                        defeated: isEncounterTargetDefeated(initialHealth, state.pools),
                    }];

                for (let projectileIndex = 0; projectileIndex < countOutcome.count; projectileIndex++) {
                    const merged = new Map<string, SequentialStatusBranch>();
                    for (const branch of branches) {
                        if (branch.defeated) {
                            addBranch(merged, branch);
                            if (overflowed) return false;
                            continue;
                        }

                        const activeBeforeAttack = new Set(types.filter((type) => type === "cold"
                            ? (state.criticalStatusHistory?.coldStackExpiries ?? []).some(
                                (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                            )
                            : type === "puncture"
                            ? (state.criticalStatusHistory?.punctureStackExpiries ?? []).some(
                                (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                            )
                            : type === "viral"
                            ? (state.viralStackExpiries ?? []).some(
                                (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                            )
                            : (state.statusCountStackExpiriesByType?.[type] ?? []).some(
                                (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                            ),
                        ));
                        const sameVolleyConditionOverloadTypes = new Set(types.filter((type) =>
                            (branch.statusMask & (typeBits.get(type) ?? 0)) !== 0 &&
                            !activeBeforeAttack.has(type),
                        ));
                        const maximumCorrosiveStacksFromVolley = corrosiveStackCap;
                        const projectileState = {
                            ...stateWithStatusMask(
                                state,
                                branch.statusMask,
                                branch.corrosiveStacksFromVolley,
                                branch.statusProcCountsFromVolley,
                            ),
                            pools: { ...branch.pools },
                            enemyShieldGateUntil: branch.enemyShieldGateUntil,
                        };
                        const projectileInput = directInputForState(projectileState, {
                            singleProjectileStatusCountDamage: true,
                            sameVolleyConditionOverloadTypes,
                        });
                        const projectileHitOutcomes = projectileInput.hitDamageMultiplierOutcomes ??
                            hitDamageMultiplierOutcomes;

                        for (const hitOutcome of projectileHitOutcomes) {
                            const hitProbability = finiteNonNegative(hitOutcome.probability);
                            if (hitProbability <= 0) continue;
                            const deterministicHitOutcome = { ...hitOutcome, probability: 1 };
                            const hitResult = calculateDirectDamageToInitialPools({
                                ...projectileInput,
                                health: branch.pools.health,
                                shields: branch.pools.shields,
                                overguard: branch.pools.overguard,
                                expectedProjectiles: 1,
                                expectedDamageMultiplier: 1,
                                expectedHitDamageMultiplier: finiteNonNegative(hitOutcome.multiplier),
                                hitDamageMultiplierOutcomes: [deterministicHitOutcome],
                                precomputedAttackDamageMultiplierOutcomes: [{
                                    multiplier: finiteNonNegative(hitOutcome.multiplier),
                                    probability: 1,
                                }],
                                singleProjectileDamageBonus: 0,
                                includePoolDamageOutcomes: false,
                            });
                            activePool = hitResult.activePool;
                            const gateMultiplier = gatedDamageMultiplierFor(projectileState);
                            const appliedDamageByPool = {
                                overguard: Math.min(
                                    branch.pools.overguard,
                                    finiteNonNegative(hitResult.uncappedDamageByPool.overguard),
                                ),
                                shields: Math.min(
                                    branch.pools.shields,
                                    finiteNonNegative(hitResult.uncappedDamageByPool.shields),
                                ),
                                health: Math.min(
                                    branch.pools.health,
                                    finiteNonNegative(hitResult.uncappedDamageByPool.health) * gateMultiplier,
                                ),
                            };
                            const nextPools = {
                                overguard: Math.max(0, branch.pools.overguard - appliedDamageByPool.overguard),
                                shields: Math.max(0, branch.pools.shields - appliedDamageByPool.shields),
                                health: Math.max(0, branch.pools.health - appliedDamageByPool.health),
                            };
                            const nextEnemyShieldGateUntil = branch.pools.shields > 0 &&
                                nextPools.shields <= Number.EPSILON
                                ? eventTime + ENEMY_SHIELD_GATE_DURATION_SECONDS
                                : branch.enemyShieldGateUntil;
                            const nextMagneticBreakProcTimes = { ...branch.magneticBreakProcTimes };
                            const nextMagneticBreakProcEventIds = { ...branch.magneticBreakProcEventIds };
                            const nextMagneticBreakProcStackCounts = { ...branch.magneticBreakProcStackCounts };
                            const magneticStacksBeforeProjectile = magneticWithinVolleyPathEnabled
                                ? (projectileState.statusCountStackExpiriesByType?.magnetic ?? []).filter(
                                    (expiresAt) => isAfterEncounterTime(expiresAt, eventTime),
                                ).length
                                : 0;
                            if (
                                magneticWithinVolleyPathEnabled &&
                                !statusImmuneTypes.has("electricity") &&
                                durationMultiplier > 0 &&
                                magneticStacksBeforeProjectile > 0
                            ) {
                                for (const pool of ["overguard", "shields"] as const) {
                                    if (
                                        branch.pools[pool] > 0 &&
                                        nextPools[pool] <= Number.EPSILON &&
                                        nextMagneticBreakProcEventIds[pool] === null
                                    ) {
                                        nextMagneticBreakProcTimes[pool] = eventTime;
                                        nextMagneticBreakProcEventIds[pool] = magneticBreakEventId;
                                        nextMagneticBreakProcStackCounts[pool] = magneticStacksBeforeProjectile;
                                    }
                                }
                            }
                            const hitBranchProbability = branch.probability * hitProbability;
                            const weightedProbability = state.probability * countOutcome.probability *
                                hitBranchProbability;
                            for (const pool of TARGET_POOLS) {
                                sequentialAggregate.damageByPool[pool] +=
                                    appliedDamageByPool[pool] * weightedProbability;
                                sequentialAggregate.uncappedDamageByPool[pool] +=
                                    finiteNonNegative(hitResult.uncappedDamageByPool[pool]) * weightedProbability;
                                if (branch.pools[pool] > 0 && nextPools[pool] <= Number.EPSILON) {
                                    sequentialAggregate.poolBreakProbability[pool] += weightedProbability;
                                }
                            }

                            const defeated = isEncounterTargetDefeated(initialHealth, nextPools);
                            if (defeated) {
                                // Keep lethal histories in the bounded volley
                                // distribution so they contribute direct damage
                                // and kill probability, while later projectiles
                                // and their statuses are skipped. Only living
                                // branches contribute the post-volley status
                                // projection below.
                                addBranch(merged, {
                                    pools: nextPools,
                                    enemyShieldGateUntil: nextEnemyShieldGateUntil,
                                    statusMask: branch.statusMask,
                                    corrosiveStacksFromVolley: branch.corrosiveStacksFromVolley,
                                    statusProcCountsFromVolley: branch.statusProcCountsFromVolley,
                                    magneticBreakProcTimes: nextMagneticBreakProcTimes,
                                    magneticBreakProcEventIds: nextMagneticBreakProcEventIds,
                                    magneticBreakProcStackCounts: nextMagneticBreakProcStackCounts,
                                    probability: hitBranchProbability,
                                    defeated: true,
                                });
                                if (overflowed) return false;
                                continue;
                            }

                            const magneticAvailableAfterHit =
                                nextPools.overguard > Number.EPSILON || nextPools.shields > Number.EPSILON;
                            const statusOutcomes = magneticWithinVolleyPathEnabled
                                ? magneticAvailableAfterHit
                                    ? perProjectileMagneticAvailableOutcomes!
                                    : perProjectileMagneticUnavailableOutcomes!
                                : perProjectileStatusOutcomes!;
                            for (const statusOutcome of statusOutcomes) {
                                if (statusOutcome.probability <= 0) continue;
                                let nextStatusMask = branch.statusMask;
                                nextStatusMask |= statusOutcome.statusMask;
                                const nextStatusProcCountsFromVolley = [...branch.statusProcCountsFromVolley];
                                if (magneticWithinVolleyPathEnabled || criticalWithinVolleyPathEnabled ||
                                    (viralTypeIndex >= 0 && exactViralStackHistoryEnabled)) {
                                    for (let typeIndex = 0; typeIndex < types.length; typeIndex++) {
                                        const type = types[typeIndex]!;
                                        const procCount = type === "viral" && exactViralStackHistoryEnabled
                                            ? statusOutcome.viralCount
                                            : (magneticWithinVolleyPathEnabled || criticalWithinVolleyPathEnabled) &&
                                                (statusOutcome.statusMask & (1 << typeIndex)) !== 0
                                                ? 1
                                                : 0;
                                        if (procCount > 0) {
                                            nextStatusProcCountsFromVolley[typeIndex] =
                                                (nextStatusProcCountsFromVolley[typeIndex] ?? 0) + procCount;
                                        }
                                    }
                                }
                                addBranch(merged, {
                                    pools: nextPools,
                                    enemyShieldGateUntil: nextEnemyShieldGateUntil,
                                    statusMask: nextStatusMask,
                                    corrosiveStacksFromVolley: Math.min(
                                        maximumCorrosiveStacksFromVolley,
                                        branch.corrosiveStacksFromVolley + statusOutcome.corrosiveCount,
                                    ),
                                    statusProcCountsFromVolley: nextStatusProcCountsFromVolley,
                                    magneticBreakProcTimes: nextMagneticBreakProcTimes,
                                    magneticBreakProcEventIds: nextMagneticBreakProcEventIds,
                                    magneticBreakProcStackCounts: nextMagneticBreakProcStackCounts,
                                    probability: hitBranchProbability *
                                        finiteNonNegative(statusOutcome.probability),
                                    defeated: false,
                                });
                                if (overflowed) return false;
                            }
                        }
                    }
                    branches = [...merged.values()];
                }

                for (const branch of branches) {
                    const probability = state.probability * countOutcome.probability * branch.probability;
                    if (branch.defeated) {
                        killedTimeWeightedSum += probability * eventTime;
                        continue;
                    }
                    const stateWithStatuses = stateWithStatusMask(
                        state,
                        branch.statusMask,
                        branch.corrosiveStacksFromVolley,
                        branch.statusProcCountsFromVolley,
                    );
                    if (magneticWithinVolleyPathEnabled) {
                        survivingProbability += probability;
                        for (let typeIndex = 0; typeIndex < types.length; typeIndex++) {
                            const type = types[typeIndex]!;
                            const statusCount = branch.statusProcCountsFromVolley[typeIndex] ?? 0;
                            survivingStatusApplications[type] =
                                finiteNonNegative(survivingStatusApplications[type] ?? 0) +
                                probability * statusCount;
                            if (statusCount > 0) {
                                survivingStatusPresence[type] =
                                    finiteNonNegative(survivingStatusPresence[type] ?? 0) + probability;
                            }
                        }
                    }
                    nextStates.push({
                        ...stateWithStatuses,
                        pools: { ...branch.pools },
                        enemyShieldGateUntil: branch.enemyShieldGateUntil,
                        magneticBreakProcTimes: { ...branch.magneticBreakProcTimes },
                        magneticBreakProcEventIds: { ...branch.magneticBreakProcEventIds },
                        magneticBreakProcStackCounts: { ...branch.magneticBreakProcStackCounts },
                        probability,
                    });
                }
                }
            }

            const mergedNextStates = mergeEncounterPoolStates(nextStates);
            if (mergedNextStates.length > maxEncounterPoolStates) return false;
            aggregate.damageByPool = sequentialAggregate.damageByPool;
            aggregate.uncappedDamageByPool = sequentialAggregate.uncappedDamageByPool;
            aggregate.poolBreakProbability = sequentialAggregate.poolBreakProbability;
            expectedKillTimeWeightedSum += killedTimeWeightedSum;
            encounterPoolStates = mergedNextStates;
            finishEncounterPoolTransition();
            if (magneticWithinVolleyPathEnabled && survivingProbability > 0) {
                exactSameVolleyStatusProjectionForDirectAttack = {
                    applications: Object.fromEntries(types.map((type) => [
                        type,
                        finiteNonNegative(survivingStatusApplications[type] ?? 0) / survivingProbability,
                    ])) as Partial<Record<StatusDamageType, number>>,
                    presenceProbabilities: Object.fromEntries(types.map((type) => [
                        type,
                        finiteNonNegative(survivingStatusPresence[type] ?? 0) / survivingProbability,
                    ])) as Partial<Record<StatusDamageType, number>>,
                };
            }
            exactSameVolleyStatusHistoryBranchedByDirectAttack = true;
            exactViralHistoryBranchedByDirectAttack = viralTypeIndex >= 0 && exactViralStackHistoryEnabled;
            transitionApplied = true;
            return true;
        };

        // Even without status-driven same-volley bonuses, each multishot
        // projectile is a separate damage instance. Route supported direct
        // hits through the pools in order so later pellets can hit the next
        // defense pool and respect a Shield Gate created by an earlier pellet.
        const tryApplySequentialDirectProjectileDamage = (): boolean => {
            const projectileCountOutcomes = getSupportedProjectileCountOutcomes(
                projectileCount,
                directInput.projectileCountOutcomes,
            );
            const maximumProjectiles = projectileCountOutcomes?.reduce(
                (maximum, outcome) => Math.max(maximum, outcome.count),
                0,
            ) ?? 0;
            const hasNoEligibleOrdinaryStatuses = input.statusProcWeightsByType !== undefined &&
                STATUS_DAMAGE_TYPES.every((type) =>
                    statusImmuneTypes.has(type) ||
                    finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0) <= 1e-9,
                );
            const noStatusEvents = finiteNonNegative(input.statusRollsPerAttack ?? 0) <= 1e-9 ||
                hasNoEligibleOrdinaryStatuses;
            if (
                directInput.mergedProjectileCriticalRoll ||
                !poolStateDistributionExact ||
                encounterPoolStates.length === 0 ||
                projectileCount <= 1 + 1e-9 ||
                maximumProjectiles <= 1 ||
                projectileCountOutcomes === null ||
                projectileCountOutcomes.length === 0 ||
                Math.abs(expectedDamageMultiplier - projectileCount) > 1e-9 ||
                finiteNonNegative(directInput.singleProjectileDamageBonus ?? 0) > 1e-9 ||
                !hitDamageMultiplierOutcomes ||
                !noStatusEvents ||
                hasConfiguredDotDamage ||
                hasPositiveStatusValue(input.forcedStatusApplicationsPerAttackByType) ||
                hasPositiveStatusValue(input.expectedStatusApplicationsPerAttackByType) ||
                (input.uniqueStatusProcsPerAttack?.length ?? 0) > 0 ||
                externalStatusTypes.length > 0 ||
                finiteNonNegative(input.externalConditionOverloadStatusTypeCount ?? 0) > 0 ||
                finiteNonNegative(input.directDamagePerStatusBonus ?? 0) > 0 ||
                finiteNonNegative(input.conditionOverloadDamagePerStatusBonus ?? 0) > 0 ||
                finiteNonNegative(input.intrinsicDamagePerStatusBonus ?? 0) > 0 ||
                finiteNonNegative(input.targetStatusDamageVulnerabilityBonus ?? 0) > 0 ||
                finiteNonNegative(input.initialHeatStatusPresenceProbability ?? 0) > 0 ||
                finiteNonNegative(input.shatteringImpactBaseArmorPerHit ?? 0) > 0 ||
                input.autoSpoolShotSequenceRule ||
                input.attachedAttackDamageSequence ||
                input.nightwatchNapalm ||
                magneticBreakProcActive
            ) return false;

            type DirectProjectileBranch = {
                pools: Record<TargetDamagePool, number>;
                enemyShieldGateUntil: number;
                probability: number;
                defeated: boolean;
            };
            const sequentialAggregate = {
                damageByPool: zeroPools(),
                uncappedDamageByPool: zeroPools(),
                poolBreakProbability: zeroPools(),
            };
            const nextStates: EncounterPoolState[] = [];
            let totalTransitions = 0;
            let killedTimeWeightedSum = 0;
            let selectedActivePool: DirectTargetDamageResult["activePool"] = "health";
            let overflowed = false;
            const stateKey = (branch: DirectProjectileBranch) =>
                `${branch.pools.overguard}|${branch.pools.shields}|${branch.pools.health}|` +
                `${String(branch.enemyShieldGateUntil)}|${branch.defeated ? 1 : 0}`;
            const addBranch = (branches: Map<string, DirectProjectileBranch>, branch: DirectProjectileBranch) => {
                if (branch.probability <= 1e-15) return;
                // Let the transition budget bound work so high-multishot
                // direct-only volleys can stay exact when histories merge.
                totalTransitions++;
                if (totalTransitions > maxPoolTransitionsPerEvent) {
                    overflowed = true;
                    return;
                }
                const key = stateKey(branch);
                const current = branches.get(key);
                if (current) current.probability += branch.probability;
                else branches.set(key, branch);
            };

            for (const state of encounterPoolStates) {
                for (const countOutcome of projectileCountOutcomes) {
                    let branches: DirectProjectileBranch[] = [{
                        pools: { ...state.pools },
                        enemyShieldGateUntil: state.enemyShieldGateUntil,
                        probability: 1,
                        defeated: isEncounterTargetDefeated(initialHealth, state.pools),
                    }];
                    for (let projectileIndex = 0; projectileIndex < countOutcome.count; projectileIndex++) {
                        const merged = new Map<string, DirectProjectileBranch>();
                        for (const branch of branches) {
                            if (branch.defeated) {
                                addBranch(merged, branch);
                                if (overflowed) return false;
                                continue;
                            }
                            const projectileState = {
                                ...state,
                                pools: branch.pools,
                                enemyShieldGateUntil: branch.enemyShieldGateUntil,
                            };
                            const projectileInput = directInputForState(projectileState);
                            const projectileHitOutcomes = projectileInput.hitDamageMultiplierOutcomes ??
                                hitDamageMultiplierOutcomes;
                            if (!projectileHitOutcomes) return false;
                            for (const hitOutcome of projectileHitOutcomes) {
                                const hitProbability = finiteNonNegative(hitOutcome.probability);
                                if (hitProbability <= 0) continue;
                                const hitMultiplier = finiteNonNegative(hitOutcome.multiplier);
                                const hitResult = calculateDirectDamageToInitialPools({
                                    ...projectileInput,
                                    health: branch.pools.health,
                                    shields: branch.pools.shields,
                                    overguard: branch.pools.overguard,
                                    expectedProjectiles: 1,
                                    expectedDamageMultiplier: 1,
                                    expectedHitDamageMultiplier: hitMultiplier,
                                    hitDamageMultiplierOutcomes: [{ ...hitOutcome, probability: 1 }],
                                    precomputedAttackDamageMultiplierOutcomes: [{
                                        multiplier: hitMultiplier,
                                        probability: 1,
                                    }],
                                    singleProjectileDamageBonus: 0,
                                    includePoolDamageOutcomes: false,
                                });
                                selectedActivePool = hitResult.activePool;
                                const gateMultiplier = gatedDamageMultiplierFor(projectileState);
                                const applied = {
                                    overguard: Math.min(
                                        branch.pools.overguard,
                                        finiteNonNegative(hitResult.uncappedDamageByPool.overguard),
                                    ),
                                    shields: Math.min(
                                        branch.pools.shields,
                                        finiteNonNegative(hitResult.uncappedDamageByPool.shields),
                                    ),
                                    health: Math.min(
                                        branch.pools.health,
                                        finiteNonNegative(hitResult.uncappedDamageByPool.health) * gateMultiplier,
                                    ),
                                };
                                const nextPools = {
                                    overguard: Math.max(0, branch.pools.overguard - applied.overguard),
                                    shields: Math.max(0, branch.pools.shields - applied.shields),
                                    health: Math.max(0, branch.pools.health - applied.health),
                                };
                                const nextEnemyShieldGateUntil = branch.pools.shields > 0 &&
                                    nextPools.shields <= Number.EPSILON
                                    ? eventTime + ENEMY_SHIELD_GATE_DURATION_SECONDS
                                    : branch.enemyShieldGateUntil;
                                const hitBranchProbability = branch.probability * hitProbability;
                                const weightedProbability = state.probability * countOutcome.probability *
                                    hitBranchProbability;
                                for (const pool of TARGET_POOLS) {
                                    sequentialAggregate.damageByPool[pool] +=
                                        applied[pool] * weightedProbability;
                                    sequentialAggregate.uncappedDamageByPool[pool] +=
                                        finiteNonNegative(hitResult.uncappedDamageByPool[pool]) * weightedProbability;
                                    if (branch.pools[pool] > 0 && nextPools[pool] <= Number.EPSILON) {
                                        sequentialAggregate.poolBreakProbability[pool] += weightedProbability;
                                    }
                                }
                                const defeated = isEncounterTargetDefeated(initialHealth, nextPools);
                                addBranch(merged, {
                                    pools: nextPools,
                                    enemyShieldGateUntil: nextEnemyShieldGateUntil,
                                    probability: hitBranchProbability,
                                    defeated,
                                });
                                if (overflowed) return false;
                            }
                        }
                        branches = [...merged.values()];
                    }
                    for (const branch of branches) {
                        const probability = state.probability * countOutcome.probability * branch.probability;
                        if (branch.defeated) {
                            killedTimeWeightedSum += probability * eventTime;
                        } else {
                            nextStates.push({
                                ...state,
                                pools: { ...branch.pools },
                                probability,
                                enemyShieldGateUntil: branch.enemyShieldGateUntil,
                            });
                        }
                    }
                }
            }
            if (overflowed) return false;
            const mergedNextStates = mergeEncounterPoolStates(nextStates);
            if (mergedNextStates.length > maxEncounterPoolStates) return false;
            aggregate.damageByPool = sequentialAggregate.damageByPool;
            aggregate.uncappedDamageByPool = sequentialAggregate.uncappedDamageByPool;
            aggregate.poolBreakProbability = sequentialAggregate.poolBreakProbability;
            activePool = selectedActivePool;
            expectedKillTimeWeightedSum += killedTimeWeightedSum;
            encounterPoolStates = mergedNextStates;
            finishEncounterPoolTransition();
            transitionApplied = true;
            return true;
        };

        tryApplySequentialViralProjectileDamage();
        if (!transitionApplied) tryApplySequentialStatusProjectileDamage();
        if (!transitionApplied) tryApplySequentialDirectProjectileDamage();
        const exactOutcomeSupported = hitDamageMultiplierOutcomes !== null &&
            Math.abs(expectedDamageMultiplier - projectileCount) <= 1e-9 &&
            !(projectileCount <= 0 && finiteNonNegative(directInput.singleProjectileDamageBonus ?? 0) > 0);
        const precomputedAttackDamageMultiplierOutcomes =
            poolStateDistributionExact && encounterPoolStates.length > 0 && exactOutcomeSupported
            ? getCachedAttackDamageMultiplierOutcomes(
                projectileCount,
                finiteNonNegative(directInput.singleProjectileDamageBonus ?? 0),
                hitDamageMultiplierOutcomes,
                directInput.trackFractionalProjectilePresence === true,
                canTrackProjectileDotCritStatus,
            )
            : null;

        if (
            !transitionApplied &&
            poolStateDistributionExact &&
            encounterPoolStates.length > 0 &&
            precomputedAttackDamageMultiplierOutcomes
        ) {
            // Carry the prior Viral/DoT correlation into one additional
            // attack only while its starting state set remains below half
            // the dedicated history cap; larger trees use the usual guard.
            const directOutcomeTransitionBudget = exactViralStackHistoryEnabled &&
                hasConfiguredDotDamage &&
                encounterPoolStates.length <= maxViralDotHistoryStates / 2
                ? maxViralDotTransitionsPerEvent
                : maxPoolTransitionsPerEvent;
            const stateEvaluations: Array<{
                state: EncounterPoolState;
                result: DirectTargetDamageResult;
                outcomes: DirectPoolDamageOutcome[];
            }> = [];
            let transitionCount = 0;
            for (const state of encounterPoolStates) {
                const stateInput = directInputForState(state);
                const stateHitDamageMultiplierOutcomes = stateInput.hitDamageMultiplierOutcomes ??
                    hitDamageMultiplierOutcomes;
                const stateExpectedDamageMultiplier = finiteNonNegative(
                    stateInput.expectedDamageMultiplier ?? projectileCount,
                );
                const stateExactOutcomeSupported = stateHitDamageMultiplierOutcomes !== null &&
                    Math.abs(stateExpectedDamageMultiplier - projectileCount) <= 1e-9 &&
                    !(projectileCount <= 0 &&
                        finiteNonNegative(stateInput.singleProjectileDamageBonus ?? 0) > 0);
                const statePrecomputedAttackDamageMultiplierOutcomes = stateExactOutcomeSupported
                    ? getCachedAttackDamageMultiplierOutcomes(
                        projectileCount,
                        finiteNonNegative(stateInput.singleProjectileDamageBonus ?? 0),
                        stateHitDamageMultiplierOutcomes!,
                        stateInput.trackFractionalProjectilePresence === true,
                        canTrackProjectileDotCritStatus,
                    )
                    : null;
                if (!statePrecomputedAttackDamageMultiplierOutcomes) {
                    transitionCount = directOutcomeTransitionBudget + 1;
                    break;
                }
                const result = calculateDirectDamageToInitialPools({
                    ...stateInput,
                    includePoolDamageOutcomes: true,
                    precomputedAttackDamageMultiplierOutcomes: statePrecomputedAttackDamageMultiplierOutcomes,
                    health: state.pools.health,
                    shields: state.pools.shields,
                    overguard: state.pools.overguard,
                });
                const outcomes = result.poolDamageOutcomes ?? [{
                    probability: 1,
                    damageByPool: result.damageByPool,
                    uncappedDamageByPool: result.uncappedDamageByPool,
                }];
                transitionCount += outcomes.length;
                if (transitionCount > directOutcomeTransitionBudget) break;
                stateEvaluations.push({ state, result, outcomes });
            }

            if (transitionCount <= directOutcomeTransitionBudget) {
                const nextStates: EncounterPoolState[] = [];
                for (const { state, result, outcomes } of stateEvaluations) {
                    activePool = result.activePool;
                    for (const outcome of outcomes) {
                        const probability = state.probability * outcome.probability;
                        const gateMultiplier = gatedDamageMultiplierFor(state);
                        const applied = {
                            ...outcome.damageByPool,
                            health: Math.min(
                                state.pools.health,
                                outcome.uncappedDamageByPool.health * gateMultiplier,
                            ),
                        };
                        const nextPools = {
                            overguard: Math.max(0, state.pools.overguard - applied.overguard),
                            shields: Math.max(0, state.pools.shields - applied.shields),
                            health: Math.max(0, state.pools.health - applied.health),
                        };
                        for (const pool of TARGET_POOLS) {
                            aggregate.damageByPool[pool] += applied[pool] * probability;
                            aggregate.uncappedDamageByPool[pool] +=
                                outcome.uncappedDamageByPool[pool] * probability;
                            if (state.pools[pool] > 0 && nextPools[pool] <= Number.EPSILON) {
                                aggregate.poolBreakProbability[pool] += probability;
                            }
                        }
                        const nextShieldGateUntil = state.pools.shields > 0 &&
                            nextPools.shields <= Number.EPSILON
                            ? eventTime + ENEMY_SHIELD_GATE_DURATION_SECONDS
                            : state.enemyShieldGateUntil;
                        if (isEncounterTargetDefeated(initialHealth, nextPools)) {
                            expectedKillTimeWeightedSum += probability * eventTime;
                        } else {
                            const mb = magneticBreakProcTimesAfterPoolTransition(
                                state,
                                nextPools,
                                eventTime,
                                magneticBreakProcActive,
                                magneticBreakEventId,
                            );
                            nextStates.push({
                                pools: nextPools,
                                probability,
                                enemyShieldGateUntil: nextShieldGateUntil,
                                magneticBreakProcTimes: mb.magneticBreakProcTimes,
                                magneticBreakProcEventIds: mb.magneticBreakProcEventIds,
                                magneticBreakProcStackCounts: mb.magneticBreakProcStackCounts,
                                activeDotStatusMask: state.activeDotStatusMask,
                                activeDotStatusDamageMultipliers: state.activeDotStatusDamageMultipliers,
                                pendingDotDamageMultipliersByType: canTrackSingleProjectileDotCritStatus
                                    ? normalizedDotSeedMultipliers(outcome.dotDamageMultiplierByType) ??
                                        state.pendingDotDamageMultipliersByType
                                    : state.pendingDotDamageMultipliersByType,
                                pendingDotDamageMultipliersByProjectileByType:
                                    canTrackProjectileDotCritStatus && projectileCount > 1
                                        ? normalizedProjectileDotSeedMultipliers(
                                            outcome.projectileDotDamageMultipliersByType,
                                        ) ?? state.pendingDotDamageMultipliersByProjectileByType
                                        : state.pendingDotDamageMultipliersByProjectileByType,
                                fractionalProjectilePresence: directInput.trackFractionalProjectilePresence === true &&
                                    outcome.fractionalProjectilePresence !== undefined
                                    ? outcome.fractionalProjectilePresence
                                    : undefined,
                                viralStackExpiries: state.viralStackExpiries,
                                tauStackExpiries: state.tauStackExpiries,
                                armorStatusHistory: state.armorStatusHistory,
                                criticalStatusHistory: state.criticalStatusHistory,
                                statusCountStackExpiriesByType: state.statusCountStackExpiriesByType,
                            });
                        }
                    }
                }
                encounterPoolStates = nextStates;
                finishEncounterPoolTransition();
                transitionApplied = true;
            } else {
                collapseEncounterPoolStates([], true);
            }
        } else if (!transitionApplied && poolStateDistributionExact && encounterPoolStates.length > 0) {
            // Preserve the bounded-state contract: if this event's full damage
            // distribution is unsupported, collapse before applying it instead
            // of carrying a mean hit as though it were exact.
            collapseEncounterPoolStates([], true);
        }

        if (!transitionApplied && !poolStateDistributionExact && encounterPoolStates.length > 0) {
            aggregate.damageByPool = zeroPools();
            aggregate.uncappedDamageByPool = zeroPools();
            aggregate.poolBreakProbability = zeroPools();
            const nextStates: EncounterPoolState[] = [];
            for (const state of encounterPoolStates) {
                const result = calculateDirectDamageToInitialPools({
                    ...directInputForState(state),
                    health: state.pools.health,
                    shields: state.pools.shields,
                    overguard: state.pools.overguard,
                });
                activePool = result.activePool;
                const gateMultiplier = gatedDamageMultiplierFor(state);
                const applied = {
                    ...result.damageByPool,
                    health: Math.min(
                        state.pools.health,
                        result.uncappedDamageByPool.health * gateMultiplier,
                    ),
                };
                const nextPools = {
                    overguard: Math.max(0, state.pools.overguard - applied.overguard),
                    shields: Math.max(0, state.pools.shields - applied.shields),
                    health: Math.max(0, state.pools.health - applied.health),
                };
                for (const pool of TARGET_POOLS) {
                    aggregate.damageByPool[pool] += applied[pool] * state.probability;
                    aggregate.uncappedDamageByPool[pool] +=
                        result.uncappedDamageByPool[pool] * state.probability;
                    const gatedHealthBreak = pool === "health" && state.pools.health > 0 &&
                        result.uncappedDamageByPool.health * gateMultiplier + 1e-9 >= state.pools.health
                        ? state.probability
                        : 0;
                    aggregate.poolBreakProbability[pool] += pool === "health"
                        ? gatedHealthBreak
                        : result.poolBreakProbability[pool] * state.probability;
                }
                const nextShieldGateUntil = state.pools.shields > 0 && nextPools.shields <= Number.EPSILON
                    ? eventTime + ENEMY_SHIELD_GATE_DURATION_SECONDS
                    : state.enemyShieldGateUntil;
                if (isEncounterTargetDefeated(initialHealth, nextPools)) {
                    expectedKillTimeWeightedSum += state.probability * eventTime;
                } else {
                    const mb = magneticBreakProcTimesAfterPoolTransition(
                        state,
                        nextPools,
                        eventTime,
                        magneticBreakProcActive,
                        magneticBreakEventId,
                    );
                    nextStates.push({
                        pools: nextPools,
                        probability: state.probability,
                        enemyShieldGateUntil: nextShieldGateUntil,
                        magneticBreakProcTimes: mb.magneticBreakProcTimes,
                        magneticBreakProcEventIds: mb.magneticBreakProcEventIds,
                        magneticBreakProcStackCounts: mb.magneticBreakProcStackCounts,
                        activeDotStatusMask: state.activeDotStatusMask,
                        activeDotStatusDamageMultipliers: state.activeDotStatusDamageMultipliers,
                        pendingDotDamageMultipliersByType: expectedDotSeedMultipliers ??
                            state.pendingDotDamageMultipliersByType,
                        pendingDotDamageMultipliersByProjectileByType: undefined,
                        fractionalProjectilePresence: undefined,
                        viralStackExpiries: state.viralStackExpiries,
                        tauStackExpiries: state.tauStackExpiries,
                        armorStatusHistory: state.armorStatusHistory,
                        criticalStatusHistory: state.criticalStatusHistory,
                        statusCountStackExpiriesByType: state.statusCountStackExpiriesByType,
                    });
                }
            }
            encounterPoolStates = nextStates;
            finishEncounterPoolTransition();
        }

        // With no live branches the attack cannot damage the target.
        if (encounterPoolStates.length === 0) {
            killed = true;
            if (primaryKilledAt === null) primaryKilledAt = expectedKillTimeWeightedSum;
        }
        const totalDamage = sumPools(aggregate.damageByPool);
        return {
            activePool: poolsBefore.overguard > 0
                ? "overguard"
                : poolsBefore.shields > 0 && aggregate.uncappedDamageByPool.health > 0
                    ? "shields-and-health"
                    : poolsBefore.shields > 0
                        ? "shields"
                        : activePool,
            damageByPool: aggregate.damageByPool,
            uncappedDamageByPool: aggregate.uncappedDamageByPool,
            poolBreakProbability: aggregate.poolBreakProbability,
            totalDamage,
        };
    };
    const applyEncounterStatusTick = (
        statusType: StatusDamageType,
        damage: number,
        statusModifiers: Partial<DirectTargetDamageInput>,
        forcedTargetPool: TargetDamagePool | undefined,
        eventTime: number,
        magneticBreakEvent?: {
            sourcePool: MagneticBreakSourcePool;
            eventId: number;
            sourceTime: number;
            lastTickTime: number;
            damagePerStackPerTick?: number;
        },
        magneticBreakProcActive = false,
        magneticBreakEventId = nextMagneticBreakEventId++,
        statusDamageContributions?: readonly ScheduledStatusDamageContribution[],
        heatDotTickHistory?: {
            damagePerProc: number;
            accumulatorDamage: number;
            exactBranchDamage: boolean;
        },
    ) => {
        const dealt = zeroPools();
        const poolBreakProbability = zeroPools();
        const tickDamage = finiteNonNegative(damage);
        const isSlashBleed = statusType === "slash";
        const defaultFaction = statusModifiers.faction ?? input.faction;
        const defaultTypeMultiplier = isSlashBleed
            ? 1
            : Math.max(0, 1 + factionDamageTypeModifier(defaultFaction, statusType));
        const defaultArmor = statusModifiers.armor ?? input.armor;
        const defaultArmorMultiplier = isSlashBleed ? 1 : enemyArmorDamageMultiplier(defaultArmor);
        const defaultHasArmor = Number.isFinite(defaultArmor) && defaultArmor > 0 && !isSlashBleed;
        const defaultViralBonus = statusModifiers.viralHealthDamageBonus ?? input.viralHealthDamageBonus ?? 0;
        const defaultMagneticBonus = statusModifiers.magneticDefenseDamageBonus ?? input.magneticDefenseDamageBonus ?? 0;
        const defaultToxinBypassesShields = (statusModifiers.toxinBypassesShields ?? input.toxinBypassesShields) !== false;
        const nextStates: EncounterPoolState[] = [];
        for (const state of encounterPoolStates) {
            if (magneticBreakEvent) {
                if (state.magneticBreakProcEventIds[magneticBreakEvent.sourcePool] !== magneticBreakEvent.eventId) {
                    nextStates.push({
                        ...state,
                        pools: { ...state.pools },
                    });
                    continue;
                }
            }
            const resolvedForcedTargetPool = magneticBreakEvent?.sourcePool === "shields"
                ? "health"
                : magneticBreakEvent?.sourcePool === "overguard"
                    ? state.pools.shields > 0 ? "shields" : "health"
                    : forcedTargetPool;
            const targetPools = resolvedForcedTargetPool
                ? {
                    overguard: resolvedForcedTargetPool === "overguard" ? state.pools.overguard : 0,
                    shields: resolvedForcedTargetPool === "shields" ? state.pools.shields : 0,
                    health: resolvedForcedTargetPool === "health" ? state.pools.health : 0,
                }
                : state.pools;
            let stateStatusModifiers = statusModifiers;
            let clonedStatusModifiers = false;
            if (exactViralStackHistoryEnabled && state.viralStackExpiries !== undefined) {
                // The event loop expires queues after the final scheduled event
                // at a timestamp, so a tick at the exact expiry still gets the
                // stack's damage bonus.
                const activeViralStacks = countActiveExpiries(state.viralStackExpiries, eventTime);
                const configuredViralBonus = finiteNonNegative(statusModifiers.viralHealthDamageBonus ?? 0);
                const baseViralBonus = Math.max(
                    0,
                    configuredViralBonus - expectedLinearStackBonus("viral", 1, 0.25),
                );
                const exactViralBonus = activeViralStacks > 0
                    ? 1 + 0.25 * (activeViralStacks - 1)
                    : 0;
                if (!clonedStatusModifiers) {
                    stateStatusModifiers = { ...stateStatusModifiers };
                    clonedStatusModifiers = true;
                }
                stateStatusModifiers.viralHealthDamageBonus = baseViralBonus + exactViralBonus;
            }
            if (exactMagneticBreakStackHistoryEnabled && state.statusCountStackExpiriesByType !== undefined) {
                const expectedQueueMagneticBonus = expectedLinearStackBonus("magnetic", 1, 0.25);
                const activeMagneticStacks = countActiveExpiries(state.statusCountStackExpiriesByType.magnetic, eventTime);
                const exactMagneticBonus = activeMagneticStacks > 0
                    ? 1 + 0.25 * (activeMagneticStacks - 1)
                    : 0;
                if (!clonedStatusModifiers) {
                    stateStatusModifiers = { ...stateStatusModifiers };
                    clonedStatusModifiers = true;
                }
                stateStatusModifiers.magneticDefenseDamageBonus =
                    finiteSigned(stateStatusModifiers.magneticDefenseDamageBonus ?? 0) -
                    expectedQueueMagneticBonus + exactMagneticBonus;
            }
            if (
                exactJointStatusHistoryEnabled &&
                state.armorStatusHistory !== undefined &&
                (
                    heatDotTickHistory !== undefined ||
                    (
                        statusDamageContributions !== undefined &&
                        statusDamageContributions.length > 0 &&
                        statusDamageContributions.every((contribution) => contribution.branchTracked)
                    )
                )
            ) {
                // Bounded DoT proc histories already share these exact Heat /
                // Corrosive states. Apply their armor strip on each same history
                // before the Health cap instead of reusing the marginal mean
                // armor value from currentStatusModifiers(). A tick at an exact
                // stack-expiry timestamp still uses the status snapshot retained
                // by the event loop until that scheduled tick finishes.
                const activeCorrosiveStacks = countActiveExpiries(state.armorStatusHistory.corrosiveStackExpiries, eventTime);
                const corrosiveStrip = scaleStatusStacks(activeCorrosiveStacks, 0.26, 0.06, 0.8);
                const heatArmorStrip = getHeatArmorStripAtTime(
                    eventTime,
                    state.armorStatusHistory.heatArmorStripState,
                    durationMultiplier,
                );
                if (!clonedStatusModifiers) {
                    stateStatusModifiers = { ...stateStatusModifiers };
                    clonedStatusModifiers = true;
                }
                stateStatusModifiers.armor = armorAfterBaseStrip * (1 - corrosiveStrip) * (1 - heatArmorStrip);
            }
            const heatState = state.armorStatusHistory?.heatArmorStripState;
            const activeHeatProcStacks = heatState !== null && heatState !== undefined &&
                eventTime <= heatState.lastAppliedAt + heatState.durationSeconds + 1e-9
                ? Math.max(0, Math.floor(heatState.activeProcStacks ?? 0))
                : 0;
            const exactHeatTickDamage = heatDotTickHistory !== undefined
                ? heatDotTickHistory.exactBranchDamage
                    ? (activeHeatProcStacks > 0 ? heatState?.activeProcTickDamage ?? 0 : 0) +
                        (activeHeatProcStacks > 0 ? heatState?.activeAccumulatorDamage ?? 0 : 0)
                    : activeHeatProcStacks * heatDotTickHistory.damagePerProc +
                        (activeHeatProcStacks > 0 ? heatDotTickHistory.accumulatorDamage : 0)
                : tickDamage;
            let resolvedTickDamage: number;
            if (statusDamageContributions !== undefined) {
                resolvedTickDamage = 0;
                for (let i = 0; i < statusDamageContributions.length; i++) {
                    const contribution = statusDamageContributions[i]!;
                    if (!contribution.branchTracked) {
                        resolvedTickDamage += contribution.expectedDamage;
                        continue;
                    }
                    const statusCount = Number(
                        (state.activeDotStatusMask & contribution.statusCountMask) >>
                            BigInt(contribution.statusCountShift),
                    );
                    if (statusCount <= 0) continue;
                    const statusCountSlotIndex = contribution.statusCountShift / DOT_STATUS_COUNT_BITS;
                    const dotDamageMultiplier = finiteNonNegative(
                        state.activeDotStatusDamageMultipliers[statusCountSlotIndex] ?? 1,
                    );
                    resolvedTickDamage += contribution.damagePerStatusProc !== undefined
                        ? statusCount * contribution.damagePerStatusProc * dotDamageMultiplier
                        : contribution.damageWhenPresent;
                }
            } else if (heatDotTickHistory !== undefined) {
                resolvedTickDamage = exactHeatTickDamage;
            } else if (magneticBreakEvent?.damagePerStackPerTick !== undefined) {
                resolvedTickDamage = (state.magneticBreakProcStackCounts[magneticBreakEvent.sourcePool] ?? 0) *
                    magneticBreakEvent.damagePerStackPerTick;
            } else {
                resolvedTickDamage = tickDamage;
            }
            let dealtOverguard = 0;
            let dealtShields = 0;
            let dealtHealth = 0;
            const finiteTick = finiteNonNegative(resolvedTickDamage);
            if (finiteTick > 0) {
                const stateMagneticBonus = clonedStatusModifiers
                    ? (stateStatusModifiers.magneticDefenseDamageBonus ?? input.magneticDefenseDamageBonus ?? 0)
                    : defaultMagneticBonus;
                const magneticMultiplier = Math.max(0, 1 + finiteSigned(stateMagneticBonus));
                if (targetPools.overguard > 0) {
                    dealtOverguard = Math.min(targetPools.overguard, finiteTick * defaultTypeMultiplier * magneticMultiplier);
                } else if (targetPools.shields > 0 && !(statusType === "toxin" && defaultToxinBypassesShields)) {
                    dealtShields = Math.min(targetPools.shields, finiteTick * defaultTypeMultiplier * magneticMultiplier);
                } else {
                    const stateViralBonus = clonedStatusModifiers
                        ? (stateStatusModifiers.viralHealthDamageBonus ?? input.viralHealthDamageBonus ?? 0)
                        : defaultViralBonus;
                    const viralMultiplier = Math.max(0, 1 + finiteSigned(stateViralBonus));
                    const stateArmor = clonedStatusModifiers ? (stateStatusModifiers.armor ?? input.armor) : defaultArmor;
                    const hasArmor = clonedStatusModifiers
                        ? (Number.isFinite(stateArmor) && stateArmor > 0 && !isSlashBleed)
                        : defaultHasArmor;
                    const armorMultiplier = clonedStatusModifiers
                        ? (isSlashBleed ? 1 : enemyArmorDamageMultiplier(stateArmor))
                        : defaultArmorMultiplier;
                    const healthDamage = finiteTick * defaultTypeMultiplier * viralMultiplier;
                    const mitigatedHealthDamage = hasArmor
                        ? Math.max(1, healthDamage * armorMultiplier)
                        : healthDamage;
                    dealtHealth = Math.min(targetPools.health, mitigatedHealthDamage);
                }
            }
            const nextPools = {
                overguard: Math.max(0, state.pools.overguard - dealtOverguard),
                shields: Math.max(0, state.pools.shields - dealtShields),
                health: Math.max(0, state.pools.health - dealtHealth),
            };
            const prob = state.probability;
            dealt.overguard += dealtOverguard * prob;
            dealt.shields += dealtShields * prob;
            dealt.health += dealtHealth * prob;
            if (state.pools.overguard > 0 && nextPools.overguard <= Number.EPSILON) poolBreakProbability.overguard += prob;
            if (state.pools.shields > 0 && nextPools.shields <= Number.EPSILON) poolBreakProbability.shields += prob;
            if (state.pools.health > 0 && nextPools.health <= Number.EPSILON) poolBreakProbability.health += prob;
            const nextShieldGateUntil = state.pools.shields > 0 && nextPools.shields <= Number.EPSILON
                ? eventTime + ENEMY_SHIELD_GATE_DURATION_SECONDS
                : state.enemyShieldGateUntil;
            let magneticBreakProcState = magneticBreakProcTimesAfterPoolTransition(
                state,
                nextPools,
                eventTime,
                magneticBreakProcActive,
                magneticBreakEventId,
            );
            if (
                magneticBreakEvent &&
                eventTime >= magneticBreakEvent.lastTickTime - 1e-9 &&
                magneticBreakProcState.magneticBreakProcEventIds[magneticBreakEvent.sourcePool] === magneticBreakEvent.eventId
            ) {
                const clearedEventIds = { ...magneticBreakProcState.magneticBreakProcEventIds };
                const clearedTimes = { ...magneticBreakProcState.magneticBreakProcTimes };
                const clearedCounts = { ...magneticBreakProcState.magneticBreakProcStackCounts };
                clearedEventIds[magneticBreakEvent.sourcePool] = null;
                clearedTimes[magneticBreakEvent.sourcePool] = null;
                clearedCounts[magneticBreakEvent.sourcePool] = null;
                magneticBreakProcState = {
                    magneticBreakProcTimes: clearedTimes,
                    magneticBreakProcEventIds: clearedEventIds,
                    magneticBreakProcStackCounts: clearedCounts,
                };
            }
            if (isEncounterTargetDefeated(initialHealth, nextPools)) {
                expectedKillTimeWeightedSum += state.probability * eventTime;
            } else {
                let activeDotStatusMask = state.activeDotStatusMask;
                let activeDotStatusDamageMultipliers = state.activeDotStatusDamageMultipliers;
                if (statusDamageContributions !== undefined) {
                    for (let i = 0; i < statusDamageContributions.length; i++) {
                        const contribution = statusDamageContributions[i]!;
                        if (!contribution.branchTracked || !contribution.expiresAfterTick) continue;
                        activeDotStatusMask &= ~contribution.statusCountMask;
                        const slotIndex = contribution.statusCountShift / DOT_STATUS_COUNT_BITS;
                        if (slotIndex < activeDotStatusDamageMultipliers.length) {
                            if (activeDotStatusDamageMultipliers === state.activeDotStatusDamageMultipliers) {
                                activeDotStatusDamageMultipliers = [...activeDotStatusDamageMultipliers];
                            }
                            activeDotStatusDamageMultipliers[slotIndex] = 1;
                        }
                    }
                }
                nextStates.push({
                    pools: nextPools,
                    probability: state.probability,
                    enemyShieldGateUntil: nextShieldGateUntil,
                    magneticBreakProcTimes: magneticBreakProcState.magneticBreakProcTimes,
                    magneticBreakProcEventIds: magneticBreakProcState.magneticBreakProcEventIds,
                    magneticBreakProcStackCounts: magneticBreakProcState.magneticBreakProcStackCounts,
                    activeDotStatusMask,
                    activeDotStatusDamageMultipliers,
                    pendingDotDamageMultipliersByType: state.pendingDotDamageMultipliersByType,
                    pendingDotDamageMultipliersByProjectileByType: state.pendingDotDamageMultipliersByProjectileByType,
                    fractionalProjectilePresence: state.fractionalProjectilePresence,
                    viralStackExpiries: state.viralStackExpiries,
                    tauStackExpiries: state.tauStackExpiries,
                    armorStatusHistory: state.armorStatusHistory,
                    criticalStatusHistory: state.criticalStatusHistory,
                    statusCountStackExpiriesByType: state.statusCountStackExpiriesByType,
                });
            }
        }
        for (const contribution of statusDamageContributions ?? []) {
            if (contribution.branchTracked && contribution.expiresAfterTick) {
                if (activeDotStatusSlots.delete(contribution.statusCountShift / DOT_STATUS_COUNT_BITS)) {
                    activeDotStatusSlotsVersion++;
                }
            }
        }
        encounterPoolStates = nextStates;
        finishEncounterPoolTransition([], true);
        return { dealt, poolBreakProbability };
    };
    const durationMultiplier = Math.max(0, finiteNonNegative(input.statusDurationMultiplier ?? 1));
    const targetStatusDamageVulnerabilityBonus = finiteNonNegative(input.targetStatusDamageVulnerabilityBonus ?? 0);
    let targetStatusDamageVulnerabilityActiveProbability = 0;
    let previousRampAttackTime: number | null = null;
    let activeDamageRampMultiplier = getInitialDamageRampMultiplier(input.damageRampRule);
    const timedDamageStacks = (input.timedConditionalDamageStacks ?? [])
        .map(createTimedDamageStackRuntime)
        .filter((runtime): runtime is TimedDamageStackRuntime => runtime !== null);

    const initialHeatPresenceProbability = clampProbability(input.initialHeatStatusPresenceProbability ?? 0);
    if (initialHeatPresenceProbability > 0 && durationMultiplier > 0) {
        const initialHeatDurationSeconds = STATUS_EFFECT_RULES.heat.durationSeconds * durationMultiplier;
        const heatQueue: ExpectedStatusStackQueue = {
            entries: [{
                expiresAt: initialHeatDurationSeconds,
                stacks: initialHeatPresenceProbability,
                presenceProbability: initialHeatPresenceProbability,
            }],
            head: 0,
            totalStacks: initialHeatPresenceProbability,
            logProbabilityNoneActive: 0,
            guaranteedPresenceEntries: 0,
        };
        addStatusPresence(heatQueue, initialHeatPresenceProbability);
        statusStackQueues.set("heat", heatQueue);
        heatInheritanceState.current = {
            expiresAt: initialHeatDurationSeconds,
            durationSeconds: initialHeatDurationSeconds,
            externalSourceProbability: initialHeatPresenceProbability,
        };
    }

    const activeStatusDamageMultiplier = (): number =>
        1 + targetStatusDamageVulnerabilityBonus * targetStatusDamageVulnerabilityActiveProbability;

    const activateTargetStatusDamageVulnerability = () => {
        if (targetStatusDamageVulnerabilityBonus <= 0) return;
        const heatQueue = statusStackQueues.get("heat");
        if (!heatQueue || heatQueue.totalStacks <= 0) return;
        const heatPresence = expectedStatusPresence(heatQueue);
        targetStatusDamageVulnerabilityActiveProbability +=
            (1 - targetStatusDamageVulnerabilityActiveProbability) * heatPresence;
        targetStatusDamageVulnerabilityActiveProbability = clampProbability(
            targetStatusDamageVulnerabilityActiveProbability,
        );
    };

    const getHeatApplicationTickDamage = (
        applicationDuration: number,
        externalHeatInheritanceProbability: number,
        attackDamageRampMultiplier: number,
        conditionOverloadDamageMultiplier: number,
        statusDamageMultiplier: number,
        directDamagePerStatusMultiplierAtApplication: number,
        heatStatusOverride?: HeatStatusApplicationOverride,
        statusInput: ExpectedWeaponEncounterInput = input,
    ) => {
        const perApplicationDamage = finiteNonNegative(statusInput.dotDamagePerApplicationByType?.heat ?? 0);
        const tickCount = countStatusDamageTicks("heat", applicationDuration);
        const ordinarySeedTickDamage = finiteNonNegative(heatStatusOverride?.tickDamagePerProc ??
            statusInput.heatDotTickDamagePerProc ?? (tickCount > 0 ? perApplicationDamage / tickCount : 0));
        const inheritedSeedTickDamage = finiteNonNegative(
            heatStatusOverride?.tickDamagePerProcWhenExternallyInherited ??
            statusInput.heatDotTickDamagePerProcWhenExternallyInherited ?? ordinarySeedTickDamage,
        );
        const seedTickDamage = ordinarySeedTickDamage * (1 - externalHeatInheritanceProbability) +
            inheritedSeedTickDamage * externalHeatInheritanceProbability;
        const ordinaryAccumulatorTickDamage = finiteNonNegative(
            heatStatusOverride?.accumulatorDamagePerTick ?? statusInput.heatDotAccumulatorDamagePerTick ?? 0,
        );
        const inheritedAccumulatorTickDamage = finiteNonNegative(
            heatStatusOverride?.accumulatorDamagePerTickWhenExternallyInherited ??
            statusInput.heatDotAccumulatorDamagePerTickWhenExternallyInherited ?? ordinaryAccumulatorTickDamage,
        );
        const accumulatorTickDamage = ordinaryAccumulatorTickDamage *
            (1 - externalHeatInheritanceProbability) +
            inheritedAccumulatorTickDamage * externalHeatInheritanceProbability;
        const inheritedDirectDamageMultiplier =
            statusInput.diagnosticStatusProcsInheritDirectDamagePerStatusBonusAtApplication
                ? finiteNonNegative(directDamagePerStatusMultiplierAtApplication)
                : 1;
        return {
            tickDamagePerProc: seedTickDamage * conditionOverloadDamageMultiplier *
                attackDamageRampMultiplier * statusDamageMultiplier * inheritedDirectDamageMultiplier,
            accumulatorDamagePerTick: accumulatorTickDamage * statusDamageMultiplier,
        };
    };

    const scheduleStatusTick = (
        time: number,
        type: StatusDamageType,
        expectedDamage: number,
        eventId: number,
        statusCountMask: bigint,
        statusCountShift: number,
        branchTracked: boolean,
        presenceProbability: number,
        expiresAfterTick: boolean,
        damagePerStatusProc?: number,
    ) => {
        const contribution: ScheduledStatusDamageContribution | undefined = branchTracked
            ? {
                eventId,
                statusCountMask,
                statusCountShift,
                expectedDamage,
                damageWhenPresent: presenceProbability > 0 ? expectedDamage / presenceProbability : 0,
                damagePerStatusProc,
                branchTracked: true,
                expiresAfterTick,
            }
            : undefined;
        if (type === "electricity") {
            // The current Wiki says simultaneous Electricity instances resolve
            // as one damage pulse per second while keeping separate timers.
            const bucket = Math.round(time * 1e9);
            let groupedTick: ScheduledStatusTick | undefined;
            // Avoid allocating temporary arrays for every proc in a long encounter.
            for (let offset = 0; offset < 3 && !groupedTick; offset++) {
                const key = offset === 0 ? bucket : offset === 1 ? bucket - 1 : bucket + 1;
                const entries = groupedElectricTicks.get(key);
                if (!entries) continue;
                for (const tick of entries) {
                    if (!isAfterEncounterTime(tick.time, time) && !isAfterEncounterTime(time, tick.time)) {
                        groupedTick = tick;
                        break;
                    }
                }
            }
            if (groupedTick) {
                groupedTick.damage += expectedDamage;
                if (contribution) (groupedTick.statusDamageContributions ??= []).push(contribution);
                return;
            }
            const tick = {
                time,
                sequence: nextTickSequence++,
                type,
                damage: expectedDamage,
                statusDamageContributions: contribution ? [contribution] : undefined,
            } satisfies ScheduledStatusTick;
            const bucketTicks = groupedElectricTicks.get(bucket) ?? [];
            bucketTicks.push(tick);
            groupedElectricTicks.set(bucket, bucketTicks);
            heapPush(ticks, tick);
            return;
        }
        heapPush(ticks, {
            time,
            sequence: nextTickSequence++,
            type,
            damage: expectedDamage,
            statusDamageContributions: contribution ? [contribution] : undefined,
        });
    };

    const stackCount = (type: StatusDamageType): number => statusStackQueues.get(type)?.totalStacks ?? 0;
    const magneticBreakProcActiveAtEvent = (): boolean =>
        stackCount("magnetic") > 0 && !statusImmuneTypes.has("electricity") && durationMultiplier > 0;
    const expectedLinearStackBonus = (
        type: StatusDamageType,
        firstStackBonus: number,
        additionalStackBonus: number,
    ): number => {
        const queue = statusStackQueues.get(type);
        if (!queue || queue.totalStacks <= 0) return 0;
        // These bonuses are affine for every positive integer stack count:
        // first + (n - 1) * additional. Using the mean stack count alone
        // incorrectly applies the first-stack bonus when some histories have
        // no active stack. The queue also tracks P(any stack is active), which
        // lets us compute the exact expected bonus for this piecewise rule.
        return Math.max(0, firstStackBonus - additionalStackBonus) * expectedStatusPresence(queue) +
            additionalStackBonus * queue.totalStacks;
    };
    const expectedTauStackCount = (): number =>
        Math.min(10, stackCount("tau") + (externalStatusTypeSet.has("tau") ? 1 : 0));
    const ordinaryStatusChanceMultiplier = (): number =>
        1 + Math.min(1, expectedTauStackCount() * 0.1);
    const updateGasCloudActiveStacks = (group: GasCloudTickGroup, activeStacks: number) => {
        group.activeStacks = finiteNonNegative(activeStacks);
        for (const tick of group.scheduledTicks) {
            tick.damage = group.damagePerStackPerTick * group.activeStacks;
            const contribution = tick.statusDamageContributions?.find((entry) =>
                entry.eventId === group.statusPresenceEventId,
            );
            if (contribution) {
                contribution.expectedDamage = tick.damage;
                contribution.damageWhenPresent = group.presenceProbability > 0
                    ? tick.damage / group.presenceProbability
                    : 0;
            }
        }
    };

    const finishColdFreeze = (time: number) => {
        if (coldFreezeUntil === null || isAfterEncounterTime(coldFreezeUntil, time)) return;
        const freezeEnd = coldFreezeUntil;
        coldFreezeUntil = null;
        const queue = statusStackQueues.get("cold");
        if (!queue) return;
        // The current Wiki specifies three residual stacks after the freeze. It
        // does not specify their remaining timers, so use one fresh Cold duration.
        const residualStacks = STATUS_EFFECT_RULES.cold.residualStacksAfterFreeze ?? 3;
        if (residualStacks <= 0 || durationMultiplier <= 0) {
            statusStackQueues.delete("cold");
            return;
        }
        queue.entries = [{
            expiresAt: freezeEnd + STATUS_EFFECT_RULES.cold.durationSeconds * durationMultiplier,
            stacks: residualStacks,
            presenceProbability: 1,
        }];
        queue.head = 0;
        queue.totalStacks = residualStacks;
        queue.logProbabilityNoneActive = 0;
        queue.guaranteedPresenceEntries = 1;
    };

    const expireStatusStacks = (time: number, retainAtBoundary = false) => {
        const hasExpired = (expiresAt: number) => retainAtBoundary
            ? isAfterEncounterTime(time, expiresAt)
            : !isAfterEncounterTime(expiresAt, time);
        finishColdFreeze(time);
        for (const [type, queue] of statusStackQueues) {
            while (queue.head < queue.entries.length && hasExpired(queue.entries[queue.head].expiresAt)) {
                const expiredEntry = queue.entries[queue.head];
                queue.totalStacks = Math.max(0, queue.totalStacks - expiredEntry.stacks);
                removeStatusPresence(queue, expiredEntry.presenceProbability);
                queue.head++;
            }
            if (queue.head > 128 && queue.head * 2 > queue.entries.length) {
                queue.entries.splice(0, queue.head);
                queue.head = 0;
            }
            if (queue.totalStacks <= 1e-9 && queue.head === queue.entries.length) {
                statusStackQueues.delete(type);
            }
        }
        for (let index = blastStackEntries.length - 1; index >= 0; index--) {
            if (hasExpired(blastStackEntries[index].expiresAt)) blastStackEntries.splice(index, 1);
        }
    };

    const dropExactViralStackHistory = () => {
        let changed = false;
        for (let i = 0; i < encounterPoolStates.length; i++) {
            const state = encounterPoolStates[i]!;
            if (state.viralStackExpiries !== undefined) {
                state.viralStackExpiries = undefined;
                changed = true;
            }
        }
        if (changed) encounterPoolStates = mergeEncounterPoolStates(encounterPoolStates);
    };

    const branchExactViralStackHistory = (
        attackTime: number,
        expectedApplications: number,
        currentProjectileCount: number,
    ) => {
        if (!exactViralStackHistoryEnabled || expectedApplications <= 1e-9) return;
        if (!poolStateDistributionExact || encounterPoolStates.some((state) => state.viralStackExpiries === undefined)) {
            dropExactViralStackHistory();
            return;
        }

        const alive = aliveProbability();
        const outcomesByState = encounterPoolStates.map((state) => {
            const beamCount = input.mergedProjectileCriticalRoll && state.fractionalProjectilePresence !== undefined
                ? Math.floor(currentProjectileCount) + Number(state.fractionalProjectilePresence)
                : currentProjectileCount;
            const projectionInput = input.mergedProjectileCriticalRoll
                ? { ...input, expectedProjectiles: 1, expectedDamageMultiplier: 1,
                    statusRollsPerAttack: finiteNonNegative(input.statusRollsPerAttack ?? 0) /
                        Math.max(currentProjectileCount, 1e-12) * beamCount }
                : input;
            const projection = projectStatusSequence(
                input.mergedProjectileCriticalRoll ? 1 : currentProjectileCount, false, projectionInput, state.pools,
            );
            const stateExpectedApplications = finiteNonNegative(projection.ordinaryApplications.viral ?? 0);
            const outcomes = stateExpectedApplications <= 1e-9
                ? [{ count: 0, probability: 1 }]
                : projection.ordinaryCountDistributions.viral;
            const probabilityTotal = outcomes?.reduce((sum, outcome) =>
                sum + finiteNonNegative(outcome.probability), 0) ?? 0;
            const expectedCount = outcomes?.reduce((sum, outcome) =>
                sum + Math.max(0, Math.floor(outcome.count)) * finiteNonNegative(outcome.probability), 0) ?? 0;
            return {
                state,
                outcomes,
                probabilityTotal,
                expectedApplications: stateExpectedApplications,
                expectedCount: probabilityTotal > 0 ? expectedCount / probabilityTotal : 0,
            };
        });
        const projectedExpectedApplications = alive > 0
            ? outcomesByState.reduce((sum, branch) =>
                sum + branch.state.probability * branch.expectedApplications, 0) / alive
            : 0;
        if (
            alive <= 0 ||
            outcomesByState.some((branch) =>
                !branch.outcomes ||
                branch.probabilityTotal <= 0 ||
                branch.outcomes.some((outcome) => !Number.isInteger(outcome.count) || outcome.count < 0) ||
                Math.abs(branch.expectedCount - branch.expectedApplications) > 1e-7,
            ) ||
            Math.abs(projectedExpectedApplications - expectedApplications) > 1e-7
        ) {
            dropExactViralStackHistory();
            return;
        }

        const maxStacks = STATUS_EFFECT_RULES.viral.maxStacks ?? 10;
        const durationSeconds = STATUS_EFFECT_RULES.viral.durationSeconds * durationMultiplier;
        const nextStates: EncounterPoolState[] = [];
        for (const { state, outcomes, probabilityTotal } of outcomesByState) {
            const activeExpiries = state.viralStackExpiries!
                .filter((expiresAt) => isAfterEncounterTime(expiresAt, attackTime));
            for (const outcome of outcomes!) {
                const probability = finiteNonNegative(outcome.probability) / probabilityTotal;
                if (probability <= 0) continue;
                nextStates.push({
                    ...state,
                    probability: state.probability * probability,
                    pools: { ...state.pools },
                    viralStackExpiries: applyCappedStackExpiries(
                        activeExpiries, outcome.count, attackTime + durationSeconds, maxStacks,
                    ),
                });
            }
        }
        encounterPoolStates = nextStates;
        finishEncounterPoolTransition();
        exactViralHistoryBranchedAtAttack = true;
    };

    const applyBlastCollateral = (entries: ExpectedBlastStackEntry[] = blastStackEntries) => {
        if (blastCollateralTargets.length === 0 || entries.length === 0) return;
        const recordedHitDamage = entries.reduce((sum, entry) => Math.fround(
            Math.fround(sum) + Math.fround(Math.fround(entry.stacks) * Math.fround(entry.hitDamagePerStack)),
        ), Math.fround(0));
        const radialDamage = blastStackCapDetonationDamage(recordedHitDamage);
        if (radialDamage <= 0) return;

        // Nearby targets have independent defenses and no inherited status state.
        // The recorded Blast seed already includes source-side faction/Status
        // Damage modifiers; only the victim's Blast type/armor rules apply here.
        const radialInput = {
            ...input,
            viralHealthDamageBonus: 0,
            magneticDefenseDamageBonus: 0,
        };
        for (const targetPools of blastCollateralTargets) {
            if (isEncounterTargetDefeated(initialHealth, targetPools)) continue;
            const damage = calculateStatusTickToTargetPools(radialInput, targetPools, "blast", radialDamage);
            addPools(blastCollateralDamageByPool, damage);
            subtractPools(targetPools, damage);
        }
    };
    const resolveBlastDeathRadial = () => {
        applyBlastCollateral();
        for (const entry of blastStackEntries) {
            if (entry.sequence !== null) cancelledTickSequences.add(entry.sequence);
        }
        blastStackEntries.length = 0;
        statusStackQueues.delete("blast");
    };

    type StatusSequenceProjection = {
        ordinaryApplications: Partial<Record<StatusDamageType, number>>;
        ordinaryPresenceProbabilities: Partial<Record<StatusDamageType, number>>;
        ordinaryCountDistributions: Partial<Record<StatusDamageType, StatusProcCountOutcome[]>>;
        perProjectilePresence: Array<Partial<Record<StatusDamageType, number>>>;
        jointProcCountDistribution: JointStatusProcCountDistribution | undefined;
    };
    const statusSequenceProjectionCache = new WeakMap<
        ExpectedWeaponEncounterInput,
        Map<string, StatusSequenceProjection>
    >();
    const projectStatusSequence = (
        currentProjectileCount: number,
        includeProjectilePresence = false,
        statusInput: ExpectedWeaponEncounterInput = input,
        poolsForProjection: Pick<Record<TargetDamagePool, number>, "overguard" | "shields"> = remainingPools,
        tauStacksForProjection?: number,
    ): StatusSequenceProjection => {
        const magneticZero = poolsForProjection.overguard <= 0 && poolsForProjection.shields <= 0;
        const projectedMagneticEligibility =
            poolsForProjection.overguard > Number.EPSILON ||
            poolsForProjection.shields > Number.EPSILON;
        const magneticEligibilityIsStable =
            finiteNonNegative(statusInput.statusProcWeightsByType?.magnetic ?? 0) <= 0 ||
            statusImmuneTypes.has("magnetic") ||
            poolsForProjection !== remainingPools ||
            encounterPoolStates.every((state) => (
                state.pools.overguard > Number.EPSILON || state.pools.shields > Number.EPSILON
            ) === projectedMagneticEligibility);
        const tauTargetCapForKey = statusInput.statusStackCaps?.tau;
        const tauStackCapForKey = Number.isFinite(tauTargetCapForKey)
            ? Math.max(0, Math.min(STATUS_EFFECT_RULES.tau.maxStacks ?? 10, tauTargetCapForKey ?? 0))
            : STATUS_EFFECT_RULES.tau.maxStacks ?? 10;
        const effectiveTauForKey = Math.min(
            tauStackCapForKey,
            tauStacksForProjection ?? expectedTauStackCount(),
        );
        const flagsMask =
            (includeProjectilePresence ? 1 : 0) |
            (magneticZero ? 2 : 0) |
            (projectedMagneticEligibility ? 4 : 0) |
            (magneticEligibilityIsStable ? 8 : 0) |
            (tauStacksForProjection !== undefined ? 16 : 0) |
            (poolStateDistributionExact ? 32 : 0) |
            (exactJointStatusHistoryEnabled ? 64 : 0) |
            (exactViralStackHistoryEnabled ? 128 : 0) |
            (exactTauStackHistoryEnabled ? 256 : 0) |
            (exactStatusCountDamageBonusHistoryEnabled ? 512 : 0) |
            (exactMagneticBreakStackHistoryEnabled ? 1024 : 0);
        let byKey = statusSequenceProjectionCache.get(statusInput);
        const cacheKey = `${currentProjectileCount}|${effectiveTauForKey}|${flagsMask}`;
        if (byKey !== undefined) {
            const cached = byKey.get(cacheKey);
            if (cached !== undefined) return cached;
        }
        const computed = computeProjectStatusSequence(
            currentProjectileCount,
            includeProjectilePresence,
            statusInput,
            poolsForProjection,
            tauStacksForProjection,
        );
        if (byKey === undefined) {
            byKey = new Map();
            statusSequenceProjectionCache.set(statusInput, byKey);
        }
        byKey.set(cacheKey, computed);
        return computed;
    };
    const computeProjectStatusSequence = (
        currentProjectileCount: number,
        includeProjectilePresence = false,
        statusInput: ExpectedWeaponEncounterInput = input,
        poolsForProjection: Pick<Record<TargetDamagePool, number>, "overguard" | "shields"> = remainingPools,
        tauStacksForProjection?: number,
    ): StatusSequenceProjection => {
        const ordinaryApplications: Partial<Record<StatusDamageType, number>> = {};
        const ordinaryPresenceProbabilities: Partial<Record<StatusDamageType, number>> = {};
        const ordinaryCountDistributions: Partial<Record<StatusDamageType, StatusProcCountOutcome[]>> = {};
        const perProjectilePresence: Array<Partial<Record<StatusDamageType, number>>> = [];
        let jointProcCountDistribution: JointStatusProcCountDistribution | undefined;
        const hasCatalogStatusInputs =
            statusInput.statusProcWeightsByType !== undefined && statusInput.statusRollsPerAttack !== undefined;
        if (!hasCatalogStatusInputs || currentProjectileCount <= 0) {
            return {
                ordinaryApplications,
                ordinaryPresenceProbabilities,
                ordinaryCountDistributions,
                perProjectilePresence,
                jointProcCountDistribution,
            };
        }

        const immuneTypes = new Set(statusImmuneTypes);
        // Radiation can still be applied under Overguard; its effects remain
        // suppressed until the Overguard pool is removed. Magnetic has no
        // defensive effect once both Overguard and Shields are gone.
        if (poolsForProjection.overguard <= 0 && poolsForProjection.shields <= 0) immuneTypes.add("magnetic");
        const totalWeight = STATUS_DAMAGE_TYPES.reduce((sum, type) => {
            if (immuneTypes.has(type)) return sum;
            return sum + finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0);
        }, 0);
        const rolls = finiteNonNegative(statusInput.statusRollsPerAttack ?? 0);
        if (totalWeight <= 0 || rolls <= 0) {
            if (exactJointStatusHistoryEnabled && deterministicIndependentForcedStatusesSupported &&
                Number.isInteger(currentProjectileCount) &&
                (currentProjectileCount === exactViralProjectileCount ||
                    multiProjectileIndependentForcedStatusesSupported) &&
                poolStateDistributionExact &&
                !statusInput.autoSpoolShotSequenceRule &&
                !hasPositiveStatusValue(statusInput.expectedStatusApplicationsPerAttackByType)) {
                const types = STATUS_DAMAGE_TYPES.filter((type) =>
                    !immuneTypes.has(type) &&
                    finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0 &&
                    (!Number.isFinite(statusInput.statusStackCaps?.[type]) ||
                        finiteNonNegative(statusInput.statusStackCaps?.[type] ?? 0) > 0),
                );
                if (types.length > 0) {
                    const counts = Object.fromEntries(types.map((type) => [
                        type, Math.round(finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0)),
                    ])) as Partial<Record<StatusDamageType, number>>;
                    const perProjectile = Object.fromEntries(types.map((type) => [
                        type, Math.round((counts[type] ?? 0) / currentProjectileCount),
                    ])) as Partial<Record<StatusDamageType, number>>;
                    const countsByProjectile = Array.from({ length: currentProjectileCount }, () => perProjectile);
                    jointProcCountDistribution = {
                        types,
                        outcomes: [{ counts, countsByProjectile, probability: 1 }],
                        projectileOutcomes: [{ counts, countsByProjectile, probability: 1 }],
                    };
                }
            }
            return {
                ordinaryApplications,
                ordinaryPresenceProbabilities,
                ordinaryCountDistributions,
                perProjectilePresence,
                jointProcCountDistribution,
            };
        }

        const statusChancePerProjectile = rolls / currentProjectileCount;
        // On a held beam the rolled multishot scales one tick's status chance.
        // Its proc rolls therefore use the combined chance, with one fractional
        // status roll, rather than independent fractional rolls per beam.
        // Forced effects are applied independently after the merged damage
        // tick. Their presence does not change the ordinary proc chance from
        // the combined beam count.
        const combinedBeamStatus = statusInput.mergedProjectileCriticalRoll === true;
        const wholeProjectiles = Math.floor(currentProjectileCount);
        const fractionalProjectile = currentProjectileCount - wholeProjectiles;
        const baseProjectileCount = Math.max(1, finiteNonNegative(statusInput.expectedProjectiles ?? 1));
        const forcedProjectileRatio = statusInput.autoSpoolShotSequenceRule
            ? Math.max(0, currentProjectileCount / baseProjectileCount)
            : 1;
        const forcedApplicationsPerProjectile = {} as Record<StatusDamageType, number>;
        const forcedApplicationScale = forcedProjectileRatio / currentProjectileCount;
        for (let i = 0; i < STATUS_DAMAGE_TYPES.length; i++) {
            const type = STATUS_DAMAGE_TYPES[i]!;
            forcedApplicationsPerProjectile[type] =
                finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) *
                forcedApplicationScale;
        }
        const tauTargetCap = statusInput.statusStackCaps?.tau;
        const tauStackCap = Number.isFinite(tauTargetCap)
            ? Math.max(0, Math.min(STATUS_EFFECT_RULES.tau.maxStacks ?? 10, tauTargetCap ?? 0))
            : STATUS_EFFECT_RULES.tau.maxStacks ?? 10;
        let expectedTauStacks = Math.min(
            tauStackCap,
            tauStacksForProjection ?? expectedTauStackCount(),
        );
        // Exact Tau sequencing needs a discrete starting stack. The bounded
        // per-history path supplies one; unsupported histories retain the
        // expected-stack projection below.
        const initialTauStacks = expectedTauStacks;
        const tauCanIncreaseBetweenProjectiles =
            !combinedBeamStatus &&
            !immuneTypes.has("tau") &&
            expectedTauStacks < Math.min(10, tauStackCap) &&
            statusChancePerProjectile > 0 &&
            (finiteNonNegative(statusInput.statusProcWeightsByType?.tau ?? 0) > 0 ||
                forcedApplicationsPerProjectile.tau > 0);

        if (
            exactTauStackHistoryEnabled &&
            tauStacksForProjection !== undefined &&
            !includeProjectilePresence &&
            Number.isInteger(currentProjectileCount) &&
            currentProjectileCount > 0 && currentProjectileCount <= 12 &&
            Math.abs(finiteNonNegative(
                statusInput.expectedDamageMultiplier ?? statusInput.expectedProjectiles ?? 1,
            ) - currentProjectileCount) <= 1e-9 &&
            !statusInput.autoSpoolShotSequenceRule &&
            !hasPositiveStatusValue(statusInput.forcedStatusApplicationsPerAttackByType) &&
            !hasPositiveStatusValue(statusInput.expectedStatusApplicationsPerAttackByType)
        ) {
            const trackedTauTypes = STATUS_DAMAGE_TYPES.filter((type) => {
                if (type === "tau" || immuneTypes.has(type)) return false;
                const targetCap = statusInput.statusStackCaps?.[type];
                return finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0) > 0 &&
                    (!Number.isFinite(targetCap) || finiteNonNegative(targetCap ?? 0) > 0);
            });
            const tauJoint = trackedTauTypes.length <= 3
                ? weightedTauSequencedProjectileStatusDistribution(
                    currentProjectileCount,
                    rolls,
                    Object.fromEntries(STATUS_DAMAGE_TYPES.map((type) => [
                        type,
                        finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0) /
                            totalWeight,
                    ])) as Partial<Record<StatusDamageType, number>>,
                    trackedTauTypes,
                    expectedTauStacks,
                    tauStackCap,
                    MAX_EXACT_DOT_PROCS_PER_TYPE,
                    512,
                    true,
                )
                : null;
            if (tauJoint) {
                return {
                    ordinaryApplications: tauJoint.ordinaryApplications,
                    ordinaryPresenceProbabilities: tauJoint.ordinaryPresenceProbabilities,
                    ordinaryCountDistributions: tauJoint.ordinaryCountDistributions,
                    perProjectilePresence: tauJoint.perProjectilePresence,
                    jointProcCountDistribution: tauJoint.jointProcCountDistribution,
                };
            }
        }

        if (!tauCanIncreaseBetweenProjectiles) {
            const tauVulnerability = 1 + Math.min(1, Math.min(10, expectedTauStacks) * 0.1);
            const projectilePresence = includeProjectilePresence
                ? {} as Partial<Record<StatusDamageType, number>>
                : null;
            for (const type of STATUS_DAMAGE_TYPES) {
                if (immuneTypes.has(type)) continue;
                if (includeProjectilePresence && type === "tau") continue;
                const targetCap = statusInput.statusStackCaps?.[type];
                if (Number.isFinite(targetCap) && (targetCap ?? 0) <= 0) continue;
                const weight = finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0);
                if (weight <= 0) continue;

                const typeProbability = weight / totalWeight;
                const typeMultiplier = type === "tau" ? 1 : tauVulnerability;
                if (includeProjectilePresence) {
                    const perProjectileOrdinaryPresence = probabilityAtLeastOneWeightedStatusType(
                        1,
                        statusChancePerProjectile,
                        typeProbability,
                        typeMultiplier,
                    );
                    const forcedPresence = Math.min(1, forcedApplicationsPerProjectile[type]);
                    projectilePresence![type] = 1 -
                        (1 - perProjectileOrdinaryPresence) * (1 - forcedPresence);
                } else {
                    ordinaryApplications[type] = rolls * typeProbability * typeMultiplier;
                    const floorBeamCount = Math.floor(currentProjectileCount);
                    const extraBeamChance = currentProjectileCount - floorBeamCount;
                    ordinaryPresenceProbabilities[type] = combinedBeamStatus
                        ? (1 - extraBeamChance) * probabilityAtLeastOneWeightedStatusType(
                            1, statusChancePerProjectile * floorBeamCount, typeProbability, typeMultiplier,
                        ) + extraBeamChance * probabilityAtLeastOneWeightedStatusType(
                            1, statusChancePerProjectile * (floorBeamCount + 1), typeProbability, typeMultiplier,
                        )
                        : probabilityAtLeastOneWeightedStatusType(currentProjectileCount, rolls, typeProbability, typeMultiplier);
                    if (!statusInput.autoSpoolShotSequenceRule) {
                        let countDistribution: StatusProcCountOutcome[] | null;
                        if (combinedBeamStatus) {
                            const withoutExtra = weightedStatusProcCountDistribution(
                                1, statusChancePerProjectile * floorBeamCount, typeProbability, typeMultiplier,
                            );
                            const withExtra = extraBeamChance > 1e-9 ? weightedStatusProcCountDistribution(
                                1, statusChancePerProjectile * (floorBeamCount + 1), typeProbability, typeMultiplier,
                            ) : withoutExtra;
                            if (!withoutExtra || !withExtra) countDistribution = null;
                            else {
                                const counts = new Map<number, number>();
                                for (const [distribution, weight] of [[withoutExtra, 1 - extraBeamChance], [withExtra, extraBeamChance]] as const) {
                                    for (const outcome of distribution) counts.set(outcome.count,
                                        (counts.get(outcome.count) ?? 0) + weight * outcome.probability);
                                }
                                countDistribution = [...counts].map(([count, probability]) => ({ count, probability }));
                            }
                        } else countDistribution = weightedStatusProcCountDistribution(
                            currentProjectileCount, rolls, typeProbability, typeMultiplier, 2,
                        );
                        if (countDistribution) ordinaryCountDistributions[type] = countDistribution;
                    }
                }
            }
            if (includeProjectilePresence) {
                perProjectilePresence.length = Math.ceil(currentProjectileCount);
                perProjectilePresence.fill(projectilePresence!);
            } else {
                const activeDotTypes = STATUS_DAMAGE_TYPES.filter((type) => {
                    const rule = STATUS_EFFECT_RULES[type];
                    return (!exactJointStatusHistoryEnabled || (type !== "heat" && type !== "gas")) &&
                        !immuneTypes.has(type) &&
                        (finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0) > 0 ||
                            finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0) &&
                        rule.firstTickSeconds !== null &&
                        countStatusDamageTicks(type, rule.durationSeconds * durationMultiplier) > 0 &&
                        finiteNonNegative(statusInput.dotDamagePerAttackByType?.[type] ?? 0) > 0;
                });
                const armorStatusTypes = exactJointStatusHistoryEnabled
                    ? (["corrosive", "heat"] as const).filter((type) =>
                        !immuneTypes.has(type) &&
                        (finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0) > 0 ||
                            finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0) &&
                        (!Number.isFinite(statusInput.statusStackCaps?.[type]) ||
                            finiteNonNegative(statusInput.statusStackCaps?.[type] ?? 0) > 0),
                    )
                    : [];
                const criticalStatusTypes = exactJointStatusHistoryEnabled
                    ? (["cold", "puncture"] as const).filter((type) =>
                        !immuneTypes.has(type) &&
                        (finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0) > 0 ||
                            finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0) &&
                        (!Number.isFinite(statusInput.statusStackCaps?.[type]) ||
                            finiteNonNegative(statusInput.statusStackCaps?.[type] ?? 0) > 0),
                    )
                    : [];
                const statusCountTypes = exactStatusCountDamageBonusHistoryEnabled ||
                    exactMagneticBreakStackHistoryEnabled
                    ? STATUS_DAMAGE_TYPES.filter((type) =>
                        !immuneTypes.has(type) &&
                        (finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0) > 0 ||
                            finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0) &&
                        (!Number.isFinite(statusInput.statusStackCaps?.[type]) ||
                            finiteNonNegative(statusInput.statusStackCaps?.[type] ?? 0) > 0),
                    )
                    : [];
                const jointHistoryTypes = [
                    ...new Set([
                        ...activeDotTypes,
                        ...armorStatusTypes,
                        ...criticalStatusTypes,
                        ...statusCountTypes,
                    ]),
                ];
                const canAddViralToJointTypes = exactViralStackHistoryEnabled &&
                    !jointHistoryTypes.includes("viral") &&
                    jointHistoryTypes.length < maxJointStatusTypesPerEvent &&
                        (finiteNonNegative(ordinaryApplications.viral ?? 0) > 1e-9 ||
                            finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.viral ?? 0) > 1e-9) &&
                        !immuneTypes.has("viral");
                const jointTypes = [
                    ...jointHistoryTypes,
                    ...(canAddViralToJointTypes ? ["viral" as const] : []),
                ];
                const forcedApplicationsExist = STATUS_DAMAGE_TYPES.some((type) =>
                    finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0,
                );
                const expectedApplicationsOverrideExists = STATUS_DAMAGE_TYPES.some((type) =>
                    finiteNonNegative(statusInput.expectedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0,
                );
                const projectedMagneticEligibility =
                    poolsForProjection.overguard > Number.EPSILON ||
                    poolsForProjection.shields > Number.EPSILON;
                const magneticEligibilityIsStable =
                    finiteNonNegative(statusInput.statusProcWeightsByType?.magnetic ?? 0) <= 0 ||
                    statusImmuneTypes.has("magnetic") ||
                    poolsForProjection !== remainingPools ||
                    encounterPoolStates.every((state) => (
                        state.pools.overguard > Number.EPSILON || state.pools.shields > Number.EPSILON
                    ) === projectedMagneticEligibility);
                const canTrackJointCounts =
                    !statusInput.autoSpoolShotSequenceRule &&
                    (!combinedBeamStatus || fractionalProjectile <= 1e-9) &&
                    Number.isInteger(currentProjectileCount) &&
                    currentProjectileCount <= 12 &&
                    Math.abs(finiteNonNegative(
                        statusInput.expectedDamageMultiplier ?? statusInput.expectedProjectiles ?? 1,
                    ) - currentProjectileCount) <= 1e-9 &&
                    (finiteNonNegative(statusInput.directDamagePerStatusBonus ?? 0) <= 1e-9 ||
                        exactStatusCountDamageBonusHistoryEnabled) &&
                    expectedTauStacks <= 1e-9 &&
                    !tauCanIncreaseBetweenProjectiles &&
                    (!forcedApplicationsExist || deterministicIndependentForcedStatusesSupported) &&
                    (!forcedApplicationsExist || currentProjectileCount === 1 ||
                        multiProjectileIndependentForcedStatusesSupported) &&
                    !expectedApplicationsOverrideExists &&
                    magneticEligibilityIsStable &&
                    poolStateDistributionExact &&
                    (jointHistoryTypes.length > 0 || (forcedApplicationsExist && jointTypes.length > 0)) &&
                    jointTypes.length <= maxJointStatusTypesPerEvent &&
                    activeDotTypes.every((type) =>
                        type !== "heat" &&
                        type !== "gas" &&
                        statusInput.dotDamagePerApplicationByType?.[type] !== undefined &&
                        (statusInput.dotSeedDamagePerApplicationByType?.[type] === undefined ||
                            ((type === "slash" || type === "toxin") &&
                                finiteNonNegative(statusInput.dotAccumulatorDamagePerApplicationByType?.[type] ?? 0) <= 1e-9)) &&
                        finiteNonNegative(statusInput.dotAccumulatorDamagePerApplicationByType?.[type] ?? 0) <= 1e-9 &&
                        statusInput.statusStackCaps?.[type] === undefined,
                    );
                if (canTrackJointCounts) {
                    const typeProbabilities = Object.fromEntries(jointTypes.map((type) => [
                        type,
                        finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0) / totalWeight,
                    ])) as Partial<Record<StatusDamageType, number>>;
                    const outcomes = weightedStatusProcCountVectorDistribution(
                        combinedBeamStatus ? 1 : currentProjectileCount,
                        rolls,
                        typeProbabilities,
                        jointTypes,
                        MAX_EXACT_DOT_PROCS_PER_TYPE,
                        maxEncounterPoolStates,
                    );
                    if (outcomes && jointTypes.every((type) => {
                        const mean = outcomes.reduce(
                            (sum, outcome) => sum + (outcome.counts[type] ?? 0) * outcome.probability,
                            0,
                        );
                        return Math.abs(mean - finiteNonNegative(ordinaryApplications[type] ?? 0)) <= 1e-9;
                    })) {
                        const projectileOutcomes = combinedBeamStatus ? null : weightedProjectileStatusProcCountVectorDistribution(
                            currentProjectileCount,
                            rolls,
                            typeProbabilities,
                            jointTypes,
                        );
                        const withForcedCounts = (outcome: StatusProcCountVectorOutcome): StatusProcCountVectorOutcome => {
                            if (!forcedApplicationsExist) return outcome;
                            const counts = { ...outcome.counts };
                            for (const type of jointTypes) {
                                counts[type] = (counts[type] ?? 0) +
                                    Math.round(finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0));
                            }
                            const countsByProjectile = outcome.countsByProjectile?.map((row) => {
                                const projectileCounts = { ...row };
                                for (const type of jointTypes) {
                                    projectileCounts[type] = (projectileCounts[type] ?? 0) +
                                        finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) /
                                        currentProjectileCount;
                                    projectileCounts[type] = Math.round(projectileCounts[type] ?? 0);
                                }
                                return projectileCounts;
                            });
                            return {
                                ...outcome,
                                counts,
                                ...(countsByProjectile ? { countsByProjectile } : {}),
                            };
                        };
                        jointProcCountDistribution = {
                            types: jointTypes,
                            outcomes: outcomes.map(withForcedCounts),
                            ...(projectileOutcomes ? { projectileOutcomes: projectileOutcomes.map(withForcedCounts) } : {}),
                        };
                    }
                }
            }
            return {
                ordinaryApplications,
                ordinaryPresenceProbabilities,
                ordinaryCountDistributions,
                perProjectilePresence,
                jointProcCountDistribution,
            };
        }

        // The Wiki says Tau increases Status Chance on subsequent attacks,
        // while Galvanized notes treat multishot instances as sequential hits.
        // Carry the expected Tau stack count between projectiles when a bounded
        // discrete Tau history is unavailable.
        for (let projectileIndex = 0; projectileIndex <= wholeProjectiles; projectileIndex++) {
            const projectileProbability = projectileIndex < wholeProjectiles ? 1 : fractionalProjectile;
            if (projectileProbability <= 0) continue;

            const tauVulnerability = 1 + Math.min(1, Math.min(10, expectedTauStacks) * 0.1);
            const projectilePresence = includeProjectilePresence
                ? {} as Partial<Record<StatusDamageType, number>>
                : null;
            for (const type of STATUS_DAMAGE_TYPES) {
                if (immuneTypes.has(type)) continue;
                if (includeProjectilePresence && type === "tau") continue;
                const targetCap = statusInput.statusStackCaps?.[type];
                if (Number.isFinite(targetCap) && (targetCap ?? 0) <= 0) continue;
                const weight = finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0);
                if (weight <= 0) continue;

                const typeProbability = weight / totalWeight;
                // Tau vulnerability does not increase Tau applications or
                // forced status effects; it increases the other status types.
                const typeMultiplier = type === "tau" ? 1 : tauVulnerability;
                const projectileStatusPresence = probabilityAtLeastOneWeightedStatusType(
                    1,
                    statusChancePerProjectile,
                    typeProbability,
                    typeMultiplier,
                );
                if (includeProjectilePresence) {
                    const forcedPresence = Math.min(1, forcedApplicationsPerProjectile[type]);
                    projectilePresence![type] = 1 -
                        (1 - projectileStatusPresence) * (1 - forcedPresence);
                } else {
                    ordinaryPresenceProbabilities[type] = 1 -
                        (1 - finiteNonNegative(ordinaryPresenceProbabilities[type] ?? 0)) *
                        (1 - projectileProbability * projectileStatusPresence);
                    ordinaryApplications[type] = finiteNonNegative(ordinaryApplications[type] ?? 0) +
                        projectileProbability * statusChancePerProjectile * typeProbability * typeMultiplier;
                }
            }
            if (includeProjectilePresence) perProjectilePresence[projectileIndex] = projectilePresence!;

            // Tau procs from this projectile only affect the next projectile.
            // Fractional multishot is the final slot, so it has no later hit.
            if (projectileIndex < wholeProjectiles && !immuneTypes.has("tau")) {
                const tauWeight = finiteNonNegative(statusInput.statusProcWeightsByType?.tau ?? 0);
                const tauOrdinaryApplications = statusChancePerProjectile * tauWeight / totalWeight;
                expectedTauStacks = Math.min(
                    tauStackCap,
                    expectedTauStacks + tauOrdinaryApplications + forcedApplicationsPerProjectile.tau,
                );
            }
        }
        if (tauCanIncreaseBetweenProjectiles && Number.isInteger(currentProjectileCount)) {
            const activeDotTypes = STATUS_DAMAGE_TYPES.filter((type) => {
                const rule = STATUS_EFFECT_RULES[type];
                const targetCap = statusInput.statusStackCaps?.[type];
                return !immuneTypes.has(type) &&
                    finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0) > 0 &&
                    rule.firstTickSeconds !== null &&
                    countStatusDamageTicks(type, rule.durationSeconds * durationMultiplier) > 0 &&
                    finiteNonNegative(statusInput.dotDamagePerAttackByType?.[type] ?? 0) > 0 &&
                    finiteNonNegative(statusInput.dotDamagePerApplicationByType?.[type] ?? 0) > 0 &&
                    type !== "heat" &&
                    type !== "gas" &&
                    statusInput.dotSeedDamagePerApplicationByType?.[type] === undefined &&
                    statusInput.dotAccumulatorDamagePerApplicationByType?.[type] === undefined &&
                    targetCap === undefined;
            });
            const canTrackViralWithDotHistory = exactViralStackHistoryEnabled &&
                activeDotTypes.length < maxTrackedDotStatusTypesPerEvent &&
                finiteNonNegative(ordinaryApplications.viral ?? 0) > 1e-9 &&
                !immuneTypes.has("viral");
            const jointTypes = [
                ...activeDotTypes,
                ...(canTrackViralWithDotHistory ? ["viral" as const] : []),
            ];
            const magneticEligibilityIsStable =
                finiteNonNegative(statusInput.statusProcWeightsByType?.magnetic ?? 0) <= 0 ||
                statusImmuneTypes.has("magnetic") ||
                poolsForProjection !== remainingPools ||
                encounterPoolStates.every((state) => (
                    state.pools.overguard > Number.EPSILON || state.pools.shields > Number.EPSILON
                ) === (
                    poolsForProjection.overguard > Number.EPSILON || poolsForProjection.shields > Number.EPSILON
                ));
            const forcedApplicationsExist = STATUS_DAMAGE_TYPES.some((type) =>
                finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0,
            );
            const expectedApplicationsOverrideExists = STATUS_DAMAGE_TYPES.some((type) =>
                finiteNonNegative(statusInput.expectedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0,
            );
            const canTrackTauJointCounts =
                !statusInput.autoSpoolShotSequenceRule &&
                currentProjectileCount > 0 &&
                currentProjectileCount <= 12 &&
                Math.abs(finiteNonNegative(
                    statusInput.expectedDamageMultiplier ?? statusInput.expectedProjectiles ?? 1,
                ) - currentProjectileCount) <= 1e-9 &&
                finiteNonNegative(statusInput.directDamagePerStatusBonus ?? 0) <= 1e-9 &&
                Math.abs(initialTauStacks - Math.round(initialTauStacks)) <= 1e-9 &&
                !forcedApplicationsExist &&
                !expectedApplicationsOverrideExists &&
                magneticEligibilityIsStable &&
                poolStateDistributionExact &&
                jointTypes.length > 0 &&
                jointTypes.length <= maxTrackedDotStatusTypesPerEvent;
            if (canTrackTauJointCounts) {
                const tauJoint = weightedTauSequencedProjectileStatusDistribution(
                    currentProjectileCount,
                    rolls,
                    Object.fromEntries(STATUS_DAMAGE_TYPES.map((type) => [
                        type,
                        finiteNonNegative(statusInput.statusProcWeightsByType?.[type] ?? 0) /
                            totalWeight,
                    ])) as Partial<Record<StatusDamageType, number>>,
                    jointTypes,
                    initialTauStacks,
                    Math.min(10, tauStackCap),
                );
                if (tauJoint) {
                    for (const type of jointTypes) {
                        ordinaryApplications[type] = tauJoint.ordinaryApplications[type] ?? 0;
                        ordinaryPresenceProbabilities[type] = tauJoint.ordinaryPresenceProbabilities[type] ?? 0;
                        ordinaryCountDistributions[type] = tauJoint.ordinaryCountDistributions[type] ?? [];
                    }
                    if (includeProjectilePresence) {
                        perProjectilePresence.length = currentProjectileCount;
                        for (let projectileIndex = 0; projectileIndex < currentProjectileCount; projectileIndex++) {
                            perProjectilePresence[projectileIndex] = {
                                ...perProjectilePresence[projectileIndex],
                                ...tauJoint.perProjectilePresence[projectileIndex],
                            };
                        }
                    }
                    jointProcCountDistribution = tauJoint.jointProcCountDistribution;
                }
            }
        }
        return {
            ordinaryApplications,
            ordinaryPresenceProbabilities,
            ordinaryCountDistributions,
            perProjectilePresence,
            jointProcCountDistribution,
        };
    };

    const expectedStatusApplicationsForCurrentPools = (
        currentProjectileCount: number,
        statusInput: ExpectedWeaponEncounterInput = input,
        statusTime?: number,
    ) => {
        const canReweight = statusInput.statusProcWeightsByType !== undefined && statusInput.statusRollsPerAttack !== undefined;
        if (exactTauStackHistoryEnabled && (!Number.isFinite(statusTime) ||
            !poolStateDistributionExact || encounterPoolStates.length === 0 ||
            encounterPoolStates.some((state) => state.tauStackExpiries === undefined))) {
            dropExactTauStackHistory();
        }
        const hasExactTauStateHistory = exactTauStackHistoryEnabled && Number.isFinite(statusTime) &&
            poolStateDistributionExact && encounterPoolStates.length > 0 &&
            encounterPoolStates.every((state) => state.tauStackExpiries !== undefined);
        const hasPoolDependentMagneticEligibility = canReweight &&
            (exactViralStackHistoryEnabled || exactJointStatusHistoryEnabled || hasConfiguredDotDamage ||
                exactMagneticBreakStackHistoryEnabled) &&
            currentProjectileCount > 0 &&
            currentProjectileCount <= 12 &&
            poolStateDistributionExact &&
            finiteNonNegative(statusInput.statusProcWeightsByType?.magnetic ?? 0) > 1e-9 &&
            !statusImmuneTypes.has("magnetic") &&
            encounterPoolStates.some((state) => state.pools.overguard > Number.EPSILON || state.pools.shields > Number.EPSILON) &&
            encounterPoolStates.some((state) => state.pools.overguard <= Number.EPSILON && state.pools.shields <= Number.EPSILON);
        const hasStateDependentStatusProjection = hasPoolDependentMagneticEligibility || hasExactTauStateHistory;
        let projection = projectStatusSequence(currentProjectileCount, false, statusInput);
        let magneticAvailabilityProbability = 1;
        let poolConditionedJointProcCountDistributions:
            PoolConditionedJointStatusProcCountDistribution[] | undefined;
        if (hasStateDependentStatusProjection) {
            const alive = aliveProbability();
            const requiredStatusConditionKeys = new Set(encounterPoolStates.map((state) => {
                const magneticAvailable = state.pools.overguard > Number.EPSILON ||
                    state.pools.shields > Number.EPSILON;
                const activeTauStacks = hasExactTauStateHistory
                    ? state.tauStackExpiries!.filter((expiresAt) => isAfterEncounterTime(expiresAt, statusTime!)).length
                    : null;
                return `${Number(magneticAvailable)}:${activeTauStacks ?? "*"}`;
            }));
            const jointProcCountDistributionsByStatusCondition = new Map<
                string,
                JointStatusProcCountDistribution
            >();
            let everyPoolStateHasJointDistribution = true;
            const stateProjection: {
                ordinaryApplications: Partial<Record<StatusDamageType, number>>;
                ordinaryPresenceProbabilities: Partial<Record<StatusDamageType, number>>;
                ordinaryCountDistributions: Partial<Record<StatusDamageType, StatusProcCountOutcome[]>>;
                perProjectilePresence: Array<Partial<Record<StatusDamageType, number>>>;
                jointProcCountDistribution: JointStatusProcCountDistribution | undefined;
            } = {
                ordinaryApplications: {},
                ordinaryPresenceProbabilities: {},
                ordinaryCountDistributions: {},
                perProjectilePresence: [],
                jointProcCountDistribution: undefined,
            };
            if (alive > 0) {
                const fractionalProjectiles = currentProjectileCount - Math.floor(currentProjectileCount);
                const floorProjectileCount = Math.floor(currentProjectileCount);
                const ceilProjectileCount = Math.ceil(currentProjectileCount);
                const floorStatusInput = fractionalProjectiles > 1e-9
                    ? {
                        ...statusInput,
                        expectedProjectiles: floorProjectileCount,
                        expectedDamageMultiplier: floorProjectileCount,
                        statusRollsPerAttack: finiteNonNegative(statusInput.statusRollsPerAttack ?? 0) /
                            currentProjectileCount * floorProjectileCount,
                    }
                    : statusInput;
                const ceilStatusInput = fractionalProjectiles > 1e-9
                    ? {
                        ...statusInput,
                        expectedProjectiles: ceilProjectileCount,
                        expectedDamageMultiplier: ceilProjectileCount,
                        statusRollsPerAttack: finiteNonNegative(statusInput.statusRollsPerAttack ?? 0) /
                            currentProjectileCount * ceilProjectileCount,
                    }
                    : statusInput;
                for (const state of encounterPoolStates) {
                    const stateWeight = state.probability / alive;
                    const stateUsesExactProjectilePresence = fractionalProjectiles > 1e-9 &&
                        state.fractionalProjectilePresence !== undefined;
                    const stateProjectileCount = stateUsesExactProjectilePresence
                        ? state.fractionalProjectilePresence
                            ? ceilProjectileCount
                            : floorProjectileCount
                        : currentProjectileCount;
                    const stateStatusInput = stateUsesExactProjectilePresence
                        ? state.fractionalProjectilePresence
                            ? ceilStatusInput
                            : floorStatusInput
                        : statusInput;
                    const localProjection = projectStatusSequence(
                        stateProjectileCount,
                        false,
                        stateStatusInput,
                        state.pools,
                        hasExactTauStateHistory
                            ? countAfterExpiries(state.tauStackExpiries, statusTime!)
                            : undefined,
                    );
                    const magneticAvailable = state.pools.overguard > Number.EPSILON ||
                        state.pools.shields > Number.EPSILON;
                    let localJointProcCountDistribution = localProjection.jointProcCountDistribution;
                    if (!magneticAvailable && exactMagneticBreakStackHistoryEnabled) {
                        if (localJointProcCountDistribution) {
                            const types: readonly StatusDamageType[] = localJointProcCountDistribution.types.includes("magnetic")
                                ? localJointProcCountDistribution.types
                                : [...localJointProcCountDistribution.types, "magnetic"];
                            localJointProcCountDistribution = {
                                ...localJointProcCountDistribution,
                                types,
                                outcomes: localJointProcCountDistribution.outcomes.map((outcome) => ({
                                    ...outcome,
                                    counts: { ...outcome.counts, magnetic: 0 },
                                    ...(outcome.countsByProjectile
                                        ? {
                                            countsByProjectile: outcome.countsByProjectile.map((counts) => ({
                                                ...counts,
                                                magnetic: 0,
                                            })),
                                        }
                                        : {}),
                                })),
                            };
                        } else {
                            localJointProcCountDistribution = {
                                types: ["magnetic"],
                                outcomes: [{ counts: { magnetic: 0 }, probability: 1 }],
                            };
                        }
                    }
                    if (hasExactTauStateHistory &&
                        !localJointProcCountDistribution?.types.includes("tau")) {
                        everyPoolStateHasJointDistribution = false;
                    }
                    if (localJointProcCountDistribution) {
                        const activeTauStacks = hasExactTauStateHistory
                            ? state.tauStackExpiries!.filter((expiresAt) => isAfterEncounterTime(expiresAt, statusTime!)).length
                            : null;
                        const conditionKey = `${Number(magneticAvailable)}:${activeTauStacks ?? "*"}`;
                        if (!jointProcCountDistributionsByStatusCondition.has(conditionKey)) {
                            jointProcCountDistributionsByStatusCondition.set(
                                conditionKey,
                                localJointProcCountDistribution,
                            );
                        }
                    } else {
                        everyPoolStateHasJointDistribution = false;
                    }
                    for (const type of STATUS_DAMAGE_TYPES) {
                        const applications = finiteNonNegative(localProjection.ordinaryApplications[type] ?? 0);
                        const presence = finiteNonNegative(localProjection.ordinaryPresenceProbabilities[type] ?? 0);
                        if (applications > 0) {
                            stateProjection.ordinaryApplications[type] =
                                finiteNonNegative(stateProjection.ordinaryApplications[type] ?? 0) +
                                stateWeight * applications;
                        }
                        if (presence > 0) {
                            stateProjection.ordinaryPresenceProbabilities[type] =
                                finiteNonNegative(stateProjection.ordinaryPresenceProbabilities[type] ?? 0) +
                                stateWeight * presence;
                        }
                    }
                }
                magneticAvailabilityProbability = encounterPoolStates.reduce((sum, state) =>
                    sum + state.probability * Number(
                        state.pools.overguard > Number.EPSILON || state.pools.shields > Number.EPSILON,
                    ), 0) / alive;
            } else {
                magneticAvailabilityProbability = 0;
            }
            if (hasExactTauStateHistory && !everyPoolStateHasJointDistribution) {
                dropExactTauStackHistory();
                return expectedStatusApplicationsForCurrentPools(currentProjectileCount, statusInput, statusTime);
            }
            if (
                everyPoolStateHasJointDistribution &&
                [...requiredStatusConditionKeys].every((conditionKey) =>
                    jointProcCountDistributionsByStatusCondition.has(conditionKey),
                )
            ) {
                poolConditionedJointProcCountDistributions = [...jointProcCountDistributionsByStatusCondition]
                    .map(([conditionKey, distribution]) => {
                        const [magneticRaw, tauRaw] = conditionKey.split(":");
                        return {
                            magneticAvailable: magneticRaw === "1",
                            ...(tauRaw !== "*" ? { tauStacks: Number(tauRaw) } : {}),
                            distribution,
                        };
                    });
            }
            // A mixture of pool-conditioned proc distributions is not a single
            // independent status distribution. Keep only the exact weighted
            // first moments and presence probabilities; the Viral history branch
            // below retains the pool/status correlation directly.
            projection = stateProjection;
        } else if (exactViralStackHistoryEnabled && !hasConfiguredDotDamage &&
            Math.abs(currentProjectileCount - 1) <= 1e-9 &&
            finiteNonNegative(statusInput.statusProcWeightsByType?.magnetic ?? 0) > 1e-9 &&
            poolStateDistributionExact && encounterPoolStates.length > 0) {
            magneticAvailabilityProbability = encounterPoolStates.some((state) =>
                state.pools.overguard > Number.EPSILON || state.pools.shields > Number.EPSILON,
            ) ? 1 : 0;
        }
        const ordinaryApplications = { ...projection.ordinaryApplications };
        const forcedApplications: Partial<Record<StatusDamageType, number>> = {};
        const applications: Partial<Record<StatusDamageType, number>> = {};
        const presenceProbabilities: Partial<Record<StatusDamageType, number>> = {};
        const procCountDistributions: Partial<Record<StatusDamageType, StatusProcCountOutcome[]>> = {};
        const immuneTypes = new Set(statusImmuneTypes);
        if (remainingPools.overguard <= 0 && remainingPools.shields <= 0) immuneTypes.add("magnetic");
        if (!canReweight) {
            const tauVulnerability = ordinaryStatusChanceMultiplier();
            for (const [rawType, rawCount] of Object.entries(statusInput.expectedStatusApplicationsPerAttackByType ?? {}) as Array<[StatusDamageType, number]>) {
                if (immuneTypes.has(rawType)) continue;
                const typeMultiplier = rawType === "tau" ? 1 : tauVulnerability;
                ordinaryApplications[rawType] = finiteNonNegative(rawCount) * typeMultiplier;
            }
        }

        const baseProjectileCount = Math.max(1, finiteNonNegative(statusInput.expectedProjectiles ?? 1));
        const projectileRatio = statusInput.autoSpoolShotSequenceRule
            ? Math.max(0, currentProjectileCount / baseProjectileCount)
            : 1;
        for (const [type, rawApplications] of Object.entries(statusInput.forcedStatusApplicationsPerAttackByType ?? {}) as Array<[StatusDamageType, number]>) {
            if (immuneTypes.has(type)) continue;
            const poolAvailability = type === "magnetic" ? magneticAvailabilityProbability : 1;
            const count = finiteNonNegative(rawApplications) * projectileRatio * poolAvailability;
            if (count > 0) forcedApplications[type] = count;
        }

        for (const type of STATUS_DAMAGE_TYPES) {
            if (immuneTypes.has(type)) continue;
            const ordinary = finiteNonNegative(ordinaryApplications[type] ?? 0);
            const forced = finiteNonNegative(forcedApplications[type] ?? 0);
            const total = ordinary + forced;
            if (total <= 0) continue;
            applications[type] = total;
            // Catalog-backed ordinary procs retain per-projectile presence and
            // expected applications; legacy inputs use their explicit Poisson
            // approximation. Forced effects remain independent and bounded.
            const ordinaryPresence = canReweight
                ? finiteNonNegative(projection.ordinaryPresenceProbabilities[type] ?? 0)
                : probabilityAtLeastOnePoissonArrival(ordinary);
            const forcedPresence = type === "magnetic"
                ? magneticAvailabilityProbability * Math.min(1, forced / Math.max(magneticAvailabilityProbability, 1e-9))
                : Math.min(1, forced);
            presenceProbabilities[type] = 1 - (1 - ordinaryPresence) * (1 - forcedPresence);
            const ordinaryCountDistribution = projection.ordinaryCountDistributions[type];
            if (
                ordinaryCountDistribution && forced <= 1e-9 &&
                statusInput.expectedStatusApplicationsPerAttackByType?.[type] === undefined
            ) {
                const distributionMean = ordinaryCountDistribution.reduce(
                    (sum, outcome) => sum + outcome.count * outcome.probability,
                    0,
                );
                if (Math.abs(distributionMean - ordinary) <= 1e-9) {
                    procCountDistributions[type] = ordinaryCountDistribution;
                }
            }
        }
        return {
            applications,
            ordinaryApplications,
            forcedApplications,
            presenceProbabilities,
            procCountDistributions,
            jointProcCountDistribution: projection.jointProcCountDistribution,
            poolConditionedJointProcCountDistributions,
        };
    };

    const fractionalJointProcCountDistributionForPools = (
        projectileCount: number,
        statusInput: ExpectedWeaponEncounterInput,
        statusTime?: number,
    ): FractionalProjectileJointStatusProcCountDistribution | undefined => {
        const fractionalCount = projectileCount - Math.floor(projectileCount);
        const withoutExtraProjectileCount = Math.floor(projectileCount);
        const withExtraProjectileCount = Math.ceil(projectileCount);
        if (
            fractionalCount <= 1e-9 ||
            withoutExtraProjectileCount <= 0 ||
            withExtraProjectileCount > 12 ||
            Math.abs(finiteNonNegative(statusInput.expectedDamageMultiplier ??
                statusInput.expectedProjectiles ?? 1) - projectileCount) > 1e-9
        ) return undefined;

        const statusRollsPerProjectile = finiteNonNegative(statusInput.statusRollsPerAttack ?? 0) /
            projectileCount;
        const statusInputForProjectileCount = (count: number): ExpectedWeaponEncounterInput => ({
            ...statusInput,
            expectedProjectiles: statusInput.mergedProjectileCriticalRoll ? 1 : count,
            expectedDamageMultiplier: statusInput.mergedProjectileCriticalRoll ? 1 : count,
            statusRollsPerAttack: statusRollsPerProjectile * count,
            ...(multiProjectileIndependentForcedStatusesSupported ? {
                forcedStatusApplicationsPerAttackByType: Object.fromEntries(STATUS_DAMAGE_TYPES.map((type) => [
                    type, finiteNonNegative(statusInput.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) /
                        projectileCount * count,
                ])),
                guaranteedForcedStatusApplicationsPerAttackByType: Object.fromEntries(STATUS_DAMAGE_TYPES.map((type) => [
                    type, finiteNonNegative(statusInput.guaranteedForcedStatusApplicationsPerAttackByType?.[type] ?? 0) /
                        projectileCount * count,
                ])),
            } : {}),
        });
        const withoutExtraProjectile = expectedStatusApplicationsForCurrentPools(
            statusInput.mergedProjectileCriticalRoll ? 1 : withoutExtraProjectileCount,
            statusInputForProjectileCount(withoutExtraProjectileCount),
            statusTime,
        );
        const withExtraProjectile = expectedStatusApplicationsForCurrentPools(
            statusInput.mergedProjectileCriticalRoll ? 1 : withExtraProjectileCount,
            statusInputForProjectileCount(withExtraProjectileCount),
            statusTime,
        );
        const withoutConditioned = withoutExtraProjectile.poolConditionedJointProcCountDistributions;
        const withConditioned = withExtraProjectile.poolConditionedJointProcCountDistributions;
        if (!withoutConditioned && !withConditioned) {
            const floorDistribution = withoutExtraProjectile.jointProcCountDistribution;
            const ceilingDistribution = withExtraProjectile.jointProcCountDistribution;
            if (
                !floorDistribution ||
                !ceilingDistribution ||
                !sameStatusTypeSet(floorDistribution.types, ceilingDistribution.types)
            ) return undefined;
            return {
                types: floorDistribution.types,
                withoutExtraProjectile: floorDistribution.outcomes,
                withExtraProjectile: ceilingDistribution.outcomes,
                ...(floorDistribution.projectileOutcomes && ceilingDistribution.projectileOutcomes
                    ? {
                        withoutExtraProjectileByProjectile: floorDistribution.projectileOutcomes,
                        withExtraProjectileByProjectile: ceilingDistribution.projectileOutcomes,
                    }
                    : {}),
            };
        }
        if (!withoutConditioned || !withConditioned || withoutConditioned.length !== withConditioned.length) {
            return undefined;
        }
        const conditionKey = (entry: PoolConditionedJointStatusProcCountDistribution) =>
            `${Number(entry.magneticAvailable)}:${entry.tauStacks ?? "*"}`;
        const ceilingByCondition = new Map(withConditioned.map((entry) => [
            conditionKey(entry),
            entry.distribution,
        ]));
        const poolConditionedDistributions: FractionalProjectilePoolConditionedStatusDistribution[] = [];
        for (const floorEntry of withoutConditioned) {
            const ceilingDistribution = ceilingByCondition.get(conditionKey(floorEntry));
            if (
                !ceilingDistribution ||
                !sameStatusTypeSet(floorEntry.distribution.types, ceilingDistribution.types)
            ) return undefined;
            poolConditionedDistributions.push({
                magneticAvailable: floorEntry.magneticAvailable,
                ...(floorEntry.tauStacks === undefined ? {} : { tauStacks: floorEntry.tauStacks }),
                withoutExtraProjectile: floorEntry.distribution,
                withExtraProjectile: ceilingDistribution,
            });
        }
        const firstPoolDistribution = poolConditionedDistributions[0];
        if (!firstPoolDistribution) return undefined;
        const types = firstPoolDistribution.withExtraProjectile.types;
        if (poolConditionedDistributions.some(({ withoutExtraProjectile: floor, withExtraProjectile: ceil }) =>
            !sameStatusTypeSet(floor.types, types) || !sameStatusTypeSet(ceil.types, types),
        )) return undefined;
        return {
            types,
            poolConditionedDistributions,
        };
    };

    /**
     * Expected chance for one projectile to add each status type. The Wiki
     * Galvanized notes treat projectiles as sequential hits, so an earlier
     * projectile's status can increase direct damage on later projectiles in
     * the same trigger pull.
     */
    const statusPresenceByProjectile = (currentProjectileCount: number) =>
        projectStatusSequence(currentProjectileCount, true).perProjectilePresence;

    const applyExpectedStatusApplications = (
        attackTime: number,
        applicationsByType: Partial<Record<StatusDamageType, number>>,
        presenceProbabilitiesByType: Partial<Record<StatusDamageType, number>> = {},
        attackDamageRampMultiplier = 1,
        conditionOverloadDamageMultiplier = 1,
        statusDamageMultiplier = 1,
        gasCloudGroup?: GasCloudTickGroup,
        heatStatusOverride?: HeatStatusApplicationOverride,
        statusInput: ExpectedWeaponEncounterInput = input,
        directDamagePerStatusMultiplierAtApplication = 1,
        retainMagneticApplicationsAfterPoolBreak = false,
    ) => {
        for (const [type, rawApplications] of Object.entries(applicationsByType) as Array<[StatusDamageType, number]>) {
            const applications = finiteNonNegative(rawApplications);
            const presenceProbability = clampProbability(
                presenceProbabilitiesByType[type] ?? probabilityAtLeastOnePoissonArrival(applications),
            );
            const duration = type === "heat" && heatStatusOverride
                ? finiteNonNegative(heatStatusOverride.durationSeconds)
                : STATUS_EFFECT_RULES[type].durationSeconds * durationMultiplier;
            if (applications <= 0 || (type !== "blast" && duration <= 0) || statusImmuneTypes.has(type)) continue;
            if (type === "cold" && coldFreezeUntil !== null && isAfterEncounterTime(coldFreezeUntil, attackTime)) continue;
            if (type === "magnetic" && !retainMagneticApplicationsAfterPoolBreak &&
                remainingPools.overguard <= 0 && remainingPools.shields <= 0) continue;

            let cap = STATUS_EFFECT_RULES[type].maxStacks ?? Number.POSITIVE_INFINITY;
            const targetCap = statusInput.statusStackCaps?.[type];
            if (Number.isFinite(targetCap) && (targetCap ?? 0) >= 0) cap = Math.min(cap, targetCap ?? cap);
            if (type === "cold" && remainingPools.overguard > 0) cap = Math.min(cap, 4);

            let queue = statusStackQueues.get(type);
            let resolvedDuration = duration;
            let externalHeatInheritanceProbability = 0;
            if (type === "heat") {
                const previousInheritanceState = heatInheritanceState.current;
                const heatWasActive = previousInheritanceState !== null &&
                    !isAfterEncounterTime(attackTime, previousInheritanceState.expiresAt);
                externalHeatInheritanceProbability = heatWasActive
                    ? previousInheritanceState.externalSourceProbability
                    : 0;
                resolvedDuration = Math.max(duration, heatWasActive ? previousInheritanceState.durationSeconds : 0);
                heatInheritanceState.current = {
                    expiresAt: attackTime + resolvedDuration,
                    durationSeconds: resolvedDuration,
                    externalSourceProbability: externalHeatInheritanceProbability,
                };
                const previousHeatState = heatArmorStripState.current;
                const canRefresh = previousHeatState !== null &&
                    isAfterEncounterTime(previousHeatState.lastAppliedAt + previousHeatState.durationSeconds, attackTime);
                // Heat armor reduction and the shared +1 tick accumulator only
                // exist when at least one proc is active; proc count does not
                // multiply either effect. Keep their mean-field weight as the
                // union probability of the refreshed status group.
                heatArmorStripState.current = {
                    firstAppliedAt: canRefresh ? previousHeatState.firstAppliedAt : attackTime,
                    lastAppliedAt: attackTime,
                    durationSeconds: resolvedDuration,
                    activeWeight: 1 - (1 - (canRefresh ? previousHeatState.activeWeight : 0)) *
                        (1 - presenceProbability),
                };
                if (queue) {
                    for (let index = queue.head; index < queue.entries.length; index++) {
                        queue.entries[index].expiresAt = attackTime + resolvedDuration;
                    }
                }
            }
            const applicationDuration = type === "heat" ? resolvedDuration : duration;
            if (!queue) {
                queue = {
                    entries: [],
                    head: 0,
                    totalStacks: 0,
                    logProbabilityNoneActive: 0,
                    guaranteedPresenceEntries: 0,
                };
                statusStackQueues.set(type, queue);
            }
            const hasDynamicStatusApplications = statusInput.statusProcWeightsByType !== undefined && statusInput.statusRollsPerAttack !== undefined;
            const hasBlastHitDamage = statusInput.blastStackHitDamagePerProc !== undefined;
            if (type === "blast" && (statusInput.expectedStatusApplicationsPerAttackByType?.blast !== undefined || hasDynamicStatusApplications || hasBlastHitDamage)) {
                const legacyExpiryDamagePerStack = finiteNonNegative(statusInput.blastDamagePerAttack ?? 0) *
                    attackDamageRampMultiplier * statusDamageMultiplier / applications;
                const hitDamagePerStack = hasBlastHitDamage
                    ? finiteNonNegative(statusInput.blastStackHitDamagePerProc ?? 0) *
                        conditionOverloadDamageMultiplier * attackDamageRampMultiplier * statusDamageMultiplier
                    : legacyExpiryDamagePerStack > 0
                        ? legacyExpiryDamagePerStack / (STATUS_EFFECT_RULES.blast.stackExpiryDamageCoefficient ?? 0.3)
                        : 0;
                const expiryDamagePerStack = hasBlastHitDamage
                    ? blastStackExpiryDamage(hitDamagePerStack)
                    : legacyExpiryDamagePerStack;
                let unappliedStacks = applications;
                let recordedPresenceForAttack = false;
                while (unappliedStacks > 1e-9 && hitDamagePerStack > 0 && cap > 0) {
                    const availableStacks = Math.max(0, cap - queue.totalStacks);
                    if (availableStacks <= 1e-9) {
                        statusStackQueues.delete(type);
                        queue = {
                            entries: [],
                            head: 0,
                            totalStacks: 0,
                            logProbabilityNoneActive: 0,
                            guaranteedPresenceEntries: 0,
                        };
                        statusStackQueues.set(type, queue);
                        continue;
                    }
                    const addedStacks = Math.min(unappliedStacks, availableStacks);
                    const expiresAt = attackTime + duration;
                    const sequence = !isAfterEncounterTime(expiresAt, maxDurationSeconds) ? nextTickSequence++ : null;
                    const expiryDamage = Math.fround(
                        Math.fround(expiryDamagePerStack) * Math.fround(addedStacks),
                    );
                    statusApplicationsByType.blast = (statusApplicationsByType.blast ?? 0) + addedStacks;
                    if (sequence !== null) {
                        heapPush(ticks, { time: expiresAt, sequence, type, damage: expiryDamage });
                    }
                    queue.entries.push({
                        expiresAt,
                        stacks: addedStacks,
                        presenceProbability: recordedPresenceForAttack ? 0 : presenceProbability,
                    });
                    addStatusPresence(queue, recordedPresenceForAttack ? 0 : presenceProbability);
                    recordedPresenceForAttack = true;
                    queue.totalStacks += addedStacks;
                    blastStackEntries.push({
                        expiresAt,
                        stacks: addedStacks,
                        hitDamagePerStack,
                        expiryDamagePerStack,
                        sequence,
                    });
                    unappliedStacks -= addedStacks;

                    if (queue.totalStacks + 1e-9 >= cap) {
                        // The afflicted target receives each stack's normal
                        // single-target expiry payout immediately. The 3×H
                        // blast at cap is a separate neighbor-only radial hit.
                        const capTargetDamage = blastStackEntries.reduce((sum, entry) => {
                            const stackDamage = Math.fround(
                                Math.fround(entry.stacks) * Math.fround(entry.expiryDamagePerStack),
                            );
                            return Math.fround(Math.fround(sum) + stackDamage);
                        }, Math.fround(0));
                        applyBlastCollateral();
                        for (const entry of blastStackEntries) {
                            if (entry.sequence !== null) cancelledTickSequences.add(entry.sequence);
                        }
                        blastStackEntries.length = 0;
                        statusStackQueues.delete(type);
                        queue = {
                            entries: [],
                            head: 0,
                            totalStacks: 0,
                            logProbabilityNoneActive: 0,
                            guaranteedPresenceEntries: 0,
                        };
                        statusStackQueues.set(type, queue);
                        recordedPresenceForAttack = false;
                        if (!isAfterEncounterTime(attackTime, maxDurationSeconds) && capTargetDamage > 0) {
                            heapPush(ticks, {
                                time: attackTime,
                                sequence: nextTickSequence++,
                                type,
                                damage: capTargetDamage,
                            });
                        }
                    } else {
                        break;
                    }
                }
                continue;
            }
            let addedStacks: number;
            if (type === "gas") {
                // A Gas stack arriving at the ten-stack cap replaces the oldest
                // still-active cloud. Reduce that cloud's remaining scheduled
                // damage by the same fractional amount removed from its stack.
                addedStacks = Math.min(applications, cap);
                let replacedStacks = Math.max(0, queue.totalStacks + addedStacks - cap);
                while (replacedStacks > 1e-9 && queue.head < queue.entries.length) {
                    const oldest = queue.entries[queue.head];
                    const removedStacks = Math.min(oldest.stacks, replacedStacks);
                    oldest.stacks -= removedStacks;
                    queue.totalStacks = Math.max(0, queue.totalStacks - removedStacks);
                    replacedStacks -= removedStacks;
                    if (oldest.gasCloud) {
                        updateGasCloudActiveStacks(oldest.gasCloud, oldest.gasCloud.activeStacks - removedStacks);
                    }
                    if (oldest.stacks <= 1e-9) {
                        removeStatusPresence(queue, oldest.presenceProbability);
                        queue.head++;
                    }
                }
                if (gasCloudGroup) updateGasCloudActiveStacks(gasCloudGroup, addedStacks);
            } else if (type === "impact" || type === "radiation" || type === "viral" ||
                type === "magnetic" || type === "corrosive" || type === "puncture" || type === "tau") {
                // At cap, new stacks replace the oldest active stacks.
                // Fractional queue entries retain their expected-value weighting.
                addedStacks = Math.min(applications, cap);
                let replacedStacks = Math.max(0, queue.totalStacks + addedStacks - cap);
                while (replacedStacks > 1e-9 && queue.head < queue.entries.length) {
                    const oldest = queue.entries[queue.head];
                    const removedStacks = Math.min(oldest.stacks, replacedStacks);
                    oldest.stacks -= removedStacks;
                    queue.totalStacks = Math.max(0, queue.totalStacks - removedStacks);
                    replacedStacks -= removedStacks;
                    if (oldest.stacks <= 1e-9) {
                        removeStatusPresence(queue, oldest.presenceProbability);
                        queue.head++;
                    }
                }
            } else {
                addedStacks = Math.min(applications, Math.max(0, cap - queue.totalStacks));
            }
            if (addedStacks <= 0) {
                if (type === "gas" && gasCloudGroup) updateGasCloudActiveStacks(gasCloudGroup, 0);
                continue;
            }
            queue.entries.push({
                expiresAt: attackTime + applicationDuration,
                stacks: addedStacks,
                presenceProbability,
                ...(type === "gas" && gasCloudGroup ? { gasCloud: gasCloudGroup } : {}),
            });
            addStatusPresence(queue, presenceProbability);
            queue.totalStacks += addedStacks;
            const recordedApplications = type === "impact" || type === "radiation" || type === "viral" ||
                type === "magnetic" || type === "corrosive" || type === "puncture" || type === "tau"
                ? (cap > 0 ? applications : 0)
                : addedStacks;
            statusApplicationsByType[type] =
                (statusApplicationsByType[type] ?? 0) + recordedApplications;

            if (type === "cold" && cap >= 10 && queue.totalStacks >= 10 && coldFreezeUntil === null) {
                coldFreezeUntil = attackTime +
                    (STATUS_EFFECT_RULES.cold.freezeDurationSeconds ?? 3) * durationMultiplier;
                queue.entries = [{ expiresAt: coldFreezeUntil, stacks: 10, presenceProbability: 1 }];
                queue.head = 0;
                queue.totalStacks = 10;
                queue.logProbabilityNoneActive = 0;
                queue.guaranteedPresenceEntries = 1;
                heapPush(ticks, {
                    time: coldFreezeUntil,
                    sequence: nextTickSequence++,
                    type: "coldFreezeEnd",
                    damage: 0,
                });
            }

            // Heat is a refreshable, accumulating DoT: each new proc adds to a
            // shared damage stream and refreshes every active stack's timer.
            // Other DoTs keep their independent scheduled instances below.
            if (type === "heat") {
                const tickCount = countStatusDamageTicks("heat", applicationDuration);
                const heatApplicationTickDamage = getHeatApplicationTickDamage(
                    applicationDuration,
                    externalHeatInheritanceProbability,
                    attackDamageRampMultiplier,
                    conditionOverloadDamageMultiplier,
                    statusDamageMultiplier,
                    directDamagePerStatusMultiplierAtApplication,
                    heatStatusOverride,
                    statusInput,
                );
                const adjustedSeedTickDamage = heatApplicationTickDamage.tickDamagePerProc;
                const adjustedAccumulatorTickDamage = heatApplicationTickDamage.accumulatorDamagePerTick;
                if ((adjustedSeedTickDamage > 0 || adjustedAccumulatorTickDamage > 0) && tickCount > 0) {
                    const previousHeatDot = heatDotState.current;
                    const remainsActive = previousHeatDot !== null && !isAfterEncounterTime(attackTime, previousHeatDot.expiresAt);
                    const nextTickAt = remainsActive ? previousHeatDot.nextTickAt : attackTime + 1;
                    heatDotState.current = {
                        expiresAt: attackTime + applicationDuration,
                        nextTickAt,
                        tickDamage: (remainsActive ? previousHeatDot.tickDamage : 0) +
                            adjustedSeedTickDamage * addedStacks,
                        accumulatorDamage: adjustedAccumulatorTickDamage,
                    };
                    if (!remainsActive && !isAfterEncounterTime(nextTickAt, maxDurationSeconds)) {
                        heapPush(ticks, {
                            time: nextTickAt,
                            sequence: nextTickSequence++,
                            type: "heat",
                            damage: 0,
                            dynamicHeat: true,
                        });
                    }
                }
            }
        }
    };

    const scheduleMagneticBreakProc = (
        time: number,
        pool: MagneticBreakSourcePool,
        statusDamageMultiplier = activeStatusDamageMultiplier(),
        breakProbability = 1,
        eventId: number,
    ) => {
        if (clampProbability(breakProbability) <= 0 || statusImmuneTypes.has("electricity") || durationMultiplier <= 0) return;
        const exactMagneticStackHistoryAvailable = exactMagneticBreakStackHistoryEnabled &&
            encounterPoolStates.every((state) => state.statusCountStackExpiriesByType !== undefined);
        const magneticStacks = stackCount("magnetic");
        if (!exactMagneticStackHistoryAvailable && magneticStacks <= 0) return;
        const eventProbability = encounterPoolStates.reduce((sum, state) => {
            return state.magneticBreakProcEventIds[pool] === eventId
                ? sum + state.probability
                : sum;
        }, 0);
        if (eventProbability <= 0) return;
        let magneticApplications = magneticStacks * eventProbability;
        let magneticPresenceProbability: number | undefined;
        if (exactMagneticStackHistoryAvailable) {
            magneticApplications = 0;
            magneticPresenceProbability = 0;
            for (const state of encounterPoolStates) {
                if (state.magneticBreakProcEventIds[pool] !== eventId) continue;
                const activeStacks = state.magneticBreakProcStackCounts[pool] ?? 0;
                magneticApplications += state.probability * activeStacks;
                if (activeStacks > 0) magneticPresenceProbability += state.probability;
            }
            if (magneticApplications <= 0) return;
        }
        const poolMaximum = pool === "overguard" ? maximumOverguard : maximumShields;
        const sourceMultiplier = finiteNonNegative(input.magneticBreakElectricSourceMultiplier ?? 1);
        const damagePerStack = poolMaximum * MAGNETIC_BREAK_ELECTRIC_DAMAGE_PER_STACK *
            sourceMultiplier * durationMultiplier * statusDamageMultiplier;
        const duration = MAGNETIC_BREAK_ELECTRIC_DURATION_SECONDS * durationMultiplier;
        const tickCount = countStatusDamageTicks("electricity", duration);
        if (damagePerStack <= 0 || tickCount <= 0) return;

        // The Wiki describes this as one forced Electricity proc per active
        // Magnetic stack, with total damage over the six-second duration.
        // Exact bounded histories keep the stack count attached to each pool
        // branch; unsupported histories retain the expected-stack fallback.
        const perStackPerTick = damagePerStack / tickCount;
        const perTickDamage = perStackPerTick * magneticStacks;
        for (let tickIndex = 0; tickIndex < tickCount; tickIndex++) {
            const tickTime = time + tickIndex;
            if (isAfterEncounterTime(tickTime, maxDurationSeconds)) break;
            heapPush(ticks, {
                time: tickTime,
                sequence: nextTickSequence++,
                type: "magneticBreakElectricity",
                damage: perTickDamage,
                magneticBreakSourcePool: pool,
                magneticBreakEventId: eventId,
                magneticBreakSourceTime: time,
                magneticBreakLastTickTime: time + tickCount - 1,
                ...(exactMagneticStackHistoryAvailable
                    ? { magneticBreakDamagePerStackPerTick: perStackPerTick }
                    : {}),
            });
        }
        applyExpectedStatusApplications(
            time,
            { electricity: magneticApplications },
            magneticPresenceProbability === undefined
                ? {}
                : { electricity: magneticPresenceProbability },
        );
    };

    const currentStatusModifiers = (time: number, timedDamageBonus = 0) => {
        const coldStacks = stackCount("cold");
        const punctureStacks = stackCount("puncture");
        const viralBonus = expectedLinearStackBonus("viral", 1, 0.25);
        const magneticBonus = expectedLinearStackBonus("magnetic", 1, 0.25);
        const corrosiveStrip = expectedLinearStackBonus("corrosive", 0.26, 0.06);
        const coldCritBonus = input.isAreaDamage ? 0 : coldStacks >= 10
            ? 1
            : Math.min(0.5, expectedLinearStackBonus("cold", 0.1, 0.05));
        const punctureCritBonus = input.isAreaDamage ? 0 : Math.min(0.25, punctureStacks * 0.05);
        const heatArmorStrip = getHeatArmorStripAtTime(time, heatArmorStripState.current, durationMultiplier);
        const weaponStatusTypeCount = STATUS_DAMAGE_TYPES.reduce((count, type) => {
            const modeledPresence = statusStackQueues.get(type)
                ? expectedStatusPresence(statusStackQueues.get(type)!)
                : 0;
            return count + Math.max(modeledPresence, externalStatusTypeSet.has(type) ? 1 : 0);
        }, 0);
        const externalConditionOverloadStatusTypeCount = Math.max(
            0,
            Math.min(16, Math.floor(finiteNonNegative(input.externalConditionOverloadStatusTypeCount ?? 0))),
        );
        const activeStatusTypeCount = Math.min(
            16,
            weaponStatusTypeCount + activeUniqueStatusTypes.size + externalConditionOverloadStatusTypeCount,
        );
        const intrinsicDamageStatusTypeCount = Math.min(
            16,
            weaponStatusTypeCount + activeUniqueStatusTypes.size,
        );
        const directDamageStatusPresenceByType: Partial<Record<StatusDamageType, number>> = {};
        let directDamageStatusTypeCount = activeUniqueStatusTypes.size;
        for (let i = 0; i < STATUS_DAMAGE_TYPES.length; i++) {
            const type = STATUS_DAMAGE_TYPES[i]!;
            if (type === "tau") continue;
            const queue = statusStackQueues.get(type);
            const modeledPresence = queue ? expectedStatusPresence(queue) : 0;
            const presence = externalStatusTypeSet.has(type) ? 1 : modeledPresence;
            directDamageStatusPresenceByType[type] = presence;
            directDamageStatusTypeCount += presence;
        }
        const damageBracket = Math.max(0.0001, 1 + finiteSigned(input.totalDamageBonus ?? 0) + timedDamageBonus);
        const conditionOverloadDamagePerStatusBonus =
            finiteNonNegative(input.conditionOverloadDamagePerStatusBonus ?? 0);
        const conditionOverloadDamageBracket = damageBracket +
            conditionOverloadDamagePerStatusBonus * Math.min(16, activeStatusTypeCount);
        const conditionOverloadDamageMultiplier = conditionOverloadDamageBracket / damageBracket;
        const directDamagePerStatusWeight =
            finiteNonNegative(input.directDamagePerStatusBonus ?? 0) * directDamageStatusTypeCount;
        const intrinsicDamagePerStatusWeight =
            finiteNonNegative(input.intrinsicDamagePerStatusBonus ?? 0) * intrinsicDamageStatusTypeCount;
        const damageBracketWithIntrinsicBonus = input.intrinsicDamagePerStatusMode === "multiplicativeBase"
            ? conditionOverloadDamageBracket * (1 + intrinsicDamagePerStatusWeight)
            : conditionOverloadDamageBracket + intrinsicDamagePerStatusWeight;
        const directDamagePerStatusMultiplier =
            (damageBracketWithIntrinsicBonus + directDamagePerStatusWeight) /
            conditionOverloadDamageBracket;
        const hitDamageMultiplier = input.hitDamageMultiplierOutcomes
            ? input.hitDamageMultiplierOutcomes.reduce((sum, outcome) => sum + outcome.multiplier * outcome.probability, 0)
            : input.critChance !== undefined && input.critMultiplier !== undefined
            ? avgHitDamageMultiplier(
                input.critChance + punctureCritBonus,
                input.critMultiplier + coldCritBonus,
                input.nonCriticalHitDamageProcs,
                input.hitLocation,
                input.critTierEnhancementChance,
            )
            : finiteNonNegative(input.expectedHitDamageMultiplier ?? 1);
        const hitDamageMultiplierOutcomes = input.hitDamageMultiplierOutcomes ??
            (input.critChance !== undefined && input.critMultiplier !== undefined
            ? getCachedHitDamageMultiplierOutcomes(
                input.critChance + punctureCritBonus,
                input.critMultiplier + coldCritBonus,
                input.nonCriticalHitDamageProcs,
                input.hitLocation,
                input.critTierEnhancementChance,
            )
            : null);
        return {
            armor: armorAfterBaseStrip * (1 - corrosiveStrip) * (1 - heatArmorStrip),
            viralHealthDamageBonus: finiteNonNegative(input.viralHealthDamageBonus ?? 0) + viralBonus,
            magneticDefenseDamageBonus: finiteNonNegative(input.magneticDefenseDamageBonus ?? 0) + magneticBonus,
            expectedHitDamageMultiplier: hitDamageMultiplier,
            hitDamageMultiplierOutcomes,
            conditionOverloadDamageMultiplier,
            directDamagePerStatusMultiplier,
            directDamageStatusTypeCount,
            directDamageStatusPresenceByType,
        };
    };

    const attackTiming: AttackEventTiming = {
        initialAttackDelaySeconds: input.initialAttackDelaySeconds,
        attackIntervalSeconds: attackInterval,
        shotsPerMagazine,
        reloadDurationSeconds: reloadDuration,
        burstCount: input.burstCount,
        burstDelaySeconds: input.burstDelaySeconds,
        burstCycleRate: input.burstCycleRate,
        autoSpoolCadenceRule: input.autoSpoolCadenceRule,
    };
    const nextAttackTime = createAttackEventTimeResolver(attackTiming, input.directHitReloadSpeedRule);
    const safetyBudgetEnd = () => {
        if (!usesDefaultAttackSafetyLimit || attacks < maxSimulatedAttacks || attackInterval <= 0) return null;
        const next = nextAttackTime(attackIndex);
        if (!Number.isFinite(next) || isAfterEncounterTime(next, maxDurationSeconds) ||
            (attackWindowSeconds !== null && !isAfterEncounterTime(attackWindowSeconds, next)) ||
            (stopAtSeconds !== null && !isAfterEncounterTime(stopAtSeconds, next))) return null;
        return next;
    };

    const rampMultiplierForAttack = (attackTime: number, index: number): number => {
        const rule = input.damageRampRule;
        if (!rule) return 1;
        if (previousRampAttackTime === null) {
            previousRampAttackTime = attackTime;
            activeDamageRampMultiplier = getInitialDamageRampMultiplier(rule);
            return activeDamageRampMultiplier;
        }

        const gap = Math.max(0, attackTime - previousRampAttackTime);
        const magazinePosition = getMagazineAttackPosition(index, shotsPerMagazine);
        if (index > 0 && magazinePosition.attackIndexInMagazine === 0) {
            const actualReloadDuration = getReloadDurationAfterHit(
                index - 1, previousRampAttackTime, attackTiming, input.directHitReloadSpeedRule,
            );
            activeDamageRampMultiplier = advanceDamageRampMultiplier(
                rule,
                activeDamageRampMultiplier,
                actualReloadDuration,
                false,
            );
            activeDamageRampMultiplier = advanceDamageRampMultiplier(
                rule,
                activeDamageRampMultiplier,
                Math.max(0, gap - actualReloadDuration),
                true,
            );
        } else {
            activeDamageRampMultiplier = advanceDamageRampMultiplier(rule, activeDamageRampMultiplier, gap, true);
        }
        previousRampAttackTime = attackTime;
        return activeDamageRampMultiplier;
    };

    const scheduleAttackDots = (
        attackTime: number,
        applicationsByType: Partial<Record<StatusDamageType, number>>,
        presenceProbabilitiesByType: Partial<Record<StatusDamageType, number>>,
        attackDamageRampMultiplier = 1,
        conditionOverloadDamageMultiplier = 1,
        statusDamageMultiplier = 1,
        directDamagePerStatusMultiplierAtApplication = 1,
        procCountDistributionsByType: Partial<Record<StatusDamageType, StatusProcCountOutcome[]>> = {},
        jointProcCountDistribution?: JointStatusProcCountDistribution,
        fractionalProjectileJointProcCountDistribution?: FractionalProjectileJointStatusProcCountDistribution,
        poolConditionedJointProcCountDistributions?: readonly PoolConditionedJointStatusProcCountDistribution[],
        damageBracket = Math.max(0.0001, 1 + finiteSigned(input.totalDamageBonus ?? 0)),
    ): GasCloudTickGroup | undefined => {
        let gasCloudGroup: GasCloudTickGroup | undefined;
        const trackableDotTypes = STATUS_DAMAGE_TYPES.filter((type) => {
            if (
                type === "heat" &&
                (input.heatDotTickDamagePerProc !== undefined || input.dotDamagePerApplicationByType?.heat !== undefined) &&
                applicationsByType.heat !== undefined
            ) return false;
            const rule = STATUS_EFFECT_RULES[type];
            return rule.firstTickSeconds !== null &&
                !isAfterEncounterTime(attackTime + rule.firstTickSeconds, maxDurationSeconds) &&
                countStatusDamageTicks(type, rule.durationSeconds * durationMultiplier) > 0 &&
                finiteNonNegative(input.dotDamagePerAttackByType?.[type] ?? 0) > 0 &&
                finiteNonNegative(applicationsByType[type] ?? 0) > 0;
        });
        const jointDotTypes = exactJointStatusHistoryEnabled
            ? trackableDotTypes.filter((type) =>
                type !== "heat" &&
                type !== "gas" &&
                input.dotDamagePerApplicationByType?.[type] !== undefined &&
                (input.dotSeedDamagePerApplicationByType?.[type] === undefined ||
                    ((type === "slash" || type === "toxin") &&
                        finiteNonNegative(input.dotAccumulatorDamagePerApplicationByType?.[type] ?? 0) <= 1e-9)) &&
                finiteNonNegative(input.dotAccumulatorDamagePerApplicationByType?.[type] ?? 0) <= 1e-9,
            )
            : trackableDotTypes;
        const hasSingleTrackableDotType = trackableDotTypes.length === 1;
        const conditionedJointDistribution = poolConditionedJointProcCountDistributions?.[0]?.distribution;
        const fractionalRepresentativeDistribution = fractionalProjectileJointProcCountDistribution?.withExtraProjectile
            ? {
                types: fractionalProjectileJointProcCountDistribution.types,
                outcomes: fractionalProjectileJointProcCountDistribution.withExtraProjectile,
            }
            : fractionalProjectileJointProcCountDistribution?.poolConditionedDistributions?.[0]?.withExtraProjectile;
        const jointDistributionForBranching = jointProcCountDistribution ?? conditionedJointDistribution ?? (
            fractionalRepresentativeDistribution
        );
        const jointHasViralHistory = exactViralStackHistoryEnabled &&
            (jointDistributionForBranching?.types.includes("viral") ?? false);
        const jointHasTauHistory = exactTauStackHistoryEnabled &&
            (jointDistributionForBranching?.types.includes("tau") ?? false);
        const armorStatusTypesForBranching = exactJointStatusHistoryEnabled
            ? (["corrosive", "heat"] as const).filter((type) =>
                jointDistributionForBranching?.types.includes(type) ?? false,
            )
            : [];
        const criticalStatusTypesForBranching = exactJointStatusHistoryEnabled
            ? (["cold", "puncture"] as const).filter((type) =>
                jointDistributionForBranching?.types.includes(type) ?? false,
            )
            : [];
        const statusCountProcTypesForBranching =
            exactStatusCountDamageBonusHistoryEnabled || exactMagneticBreakStackHistoryEnabled
            ? (jointDistributionForBranching?.types ?? [])
            : [];
        const statusCountTypesForBranching = statusCountProcTypesForBranching.filter(
            (type) => !exactStatusBonusDedicatedHistoryTypes.has(type),
        );
        const expectedJointStatusTypes = new Set([
            ...jointDotTypes,
            ...armorStatusTypesForBranching,
            ...criticalStatusTypesForBranching,
            ...statusCountProcTypesForBranching,
            ...(jointHasViralHistory ? ["viral" as const] : []),
            ...(jointHasTauHistory ? ["tau" as const] : []),
        ]);
        const jointTypesMatchTrackableDots = jointDistributionForBranching !== undefined &&
            (poolConditionedJointProcCountDistributions ?? []).every(({ distribution }) =>
                sameStatusTypeSet(distribution.types, jointDistributionForBranching.types),
            ) &&
            (fractionalProjectileJointProcCountDistribution?.poolConditionedDistributions ?? []).every(
                ({ withoutExtraProjectile, withExtraProjectile }) =>
                    sameStatusTypeSet(withoutExtraProjectile.types, jointDistributionForBranching.types) &&
                    sameStatusTypeSet(withExtraProjectile.types, jointDistributionForBranching.types),
            ) &&
            jointDotTypes.every((type) => jointDistributionForBranching.types.includes(type)) &&
            armorStatusTypesForBranching.every((type) =>
                jointDistributionForBranching.types.includes(type),
            ) &&
            [...expectedJointStatusTypes].every((type) => jointDistributionForBranching.types.includes(type));
        const previousHeatInheritanceState = heatInheritanceState.current;
        const heatInheritanceIsActive = previousHeatInheritanceState !== null &&
            !isAfterEncounterTime(attackTime, previousHeatInheritanceState.expiresAt);
        const externalHeatInheritanceProbability = heatInheritanceIsActive
            ? previousHeatInheritanceState?.externalSourceProbability ?? 0
            : 0;
        const heatApplicationDuration = Math.max(
            STATUS_EFFECT_RULES.heat.durationSeconds * durationMultiplier,
            heatInheritanceIsActive ? previousHeatInheritanceState?.durationSeconds ?? 0 : 0,
        );
        const heatApplicationTickDamage = applicationsByType.heat !== undefined
            ? getHeatApplicationTickDamage(
                heatApplicationDuration,
                externalHeatInheritanceProbability,
                attackDamageRampMultiplier,
                conditionOverloadDamageMultiplier,
                statusDamageMultiplier,
                directDamagePerStatusMultiplierAtApplication,
            )
            : undefined;
        const conditionOverloadDamagePerStatusBonus = finiteNonNegative(
            input.conditionOverloadDamagePerStatusBonus ?? 0,
        );
        // Joint volley outcomes apply Heat procs after the volley, so every
        // seed shares the retained pre-attack CO snapshot. Per-projectile
        // critical seed multipliers remain attached to their Heat procs too.
        const exactConditionOverloadHeatSeedHistoryEnabled =
            exactJointStatusHistoryEnabled &&
            exactStatusCountDamageBonusHistoryEnabled &&
            conditionOverloadDamagePerStatusBonus > 1e-9 &&
            !input.diagnosticStatusProcsInheritDirectDamagePerStatusBonusAtApplication &&
            jointTypesMatchTrackableDots &&
            encounterPoolStates.length > 0 &&
            encounterPoolStates.every(exactConditionOverloadHistoryCoversState);
        const heatSeedDamageForOutcome = jointTypesMatchTrackableDots
            ? (state: EncounterPoolState, outcome: StatusProcCountVectorOutcome) => {
                const addedHeatProcs = Math.max(0, Math.floor(outcome.counts.heat ?? 0));
                if (addedHeatProcs <= 0) return 0;
                let conditionOverloadCorrection = 1;
                if (exactConditionOverloadHeatSeedHistoryEnabled) {
                    const statusTypeCount = exactConditionOverloadStatusTypeCountForState(state, attackTime);
                    const exactConditionOverloadMultiplier = 1 +
                        conditionOverloadDamagePerStatusBonus * statusTypeCount / damageBracket;
                    conditionOverloadCorrection = exactConditionOverloadMultiplier /
                        Math.max(0.0001, conditionOverloadDamageMultiplier);
                }
                const projectileSeeds = state.pendingDotDamageMultipliersByProjectileByType;
                const projectileProcCounts = outcome.countsByProjectile;
                let seedMultiplierSum = addedHeatProcs;
                if (
                    projectileSeeds !== undefined &&
                    projectileProcCounts !== undefined &&
                    projectileSeeds.length === projectileProcCounts.length &&
                    projectileSeeds.every((seedByType) => Number.isFinite(seedByType.heat) && seedByType.heat! >= 0)
                ) {
                    seedMultiplierSum = projectileSeeds.reduce(
                        (sum, seedByType, projectileIndex) => sum +
                            Math.max(0, Math.floor(projectileProcCounts[projectileIndex]?.heat ?? 0)) *
                            finiteNonNegative(seedByType.heat ?? 0),
                        0,
                    );
                } else {
                    const singleProjectileSeedMultiplier = state.pendingDotDamageMultipliersByType?.heat;
                    if (Number.isFinite(singleProjectileSeedMultiplier) && singleProjectileSeedMultiplier! >= 0) {
                        seedMultiplierSum *= finiteNonNegative(singleProjectileSeedMultiplier!);
                    }
                }
                return finiteNonNegative(heatApplicationTickDamage?.tickDamagePerProc ?? 0) *
                    conditionOverloadCorrection * seedMultiplierSum;
            }
            : undefined;
        const jointStatusCountSlots = jointTypesMatchTrackableDots
            ? branchDotStatusCountVector(
                jointDistributionForBranching!.outcomes,
                jointDistributionForBranching!.types,
                fractionalProjectileJointProcCountDistribution?.types.every((type) =>
                    jointDistributionForBranching!.types.includes(type),
                ) && jointDistributionForBranching!.types.length ===
                    fractionalProjectileJointProcCountDistribution.types.length
                    ? fractionalProjectileJointProcCountDistribution
                    : undefined,
                jointDistributionForBranching!.projectileOutcomes,
                attackTime,
                poolConditionedJointProcCountDistributions,
                jointDotTypes,
                armorStatusTypesForBranching,
                criticalStatusTypesForBranching,
                statusCountTypesForBranching,
                heatApplicationTickDamage?.tickDamagePerProc,
                heatApplicationTickDamage?.accumulatorDamagePerTick,
                heatSeedDamageForOutcome,
            )
            : undefined;
        if (exactTauStackHistoryEnabled && (!jointHasTauHistory || jointStatusCountSlots === undefined)) {
            dropExactTauStackHistory();
        }
        if (jointStatusCountSlots !== undefined && jointHasViralHistory) {
            // The per-attack outcome branch already attached Viral stacks to
            // the same encounter histories as these DoT applications. Keep
            // that exact history instead of adding a separate marginal Viral
            // estimate after the ticks have been scheduled.
            exactViralHistoryBranchedAtAttack = true;
        }
        const hasExactArmorOrCriticalHistoryProcType =
            (["cold", "puncture", "corrosive", "heat"] as const).some((type) =>
                !statusImmuneTypes.has(type) &&
                (finiteNonNegative(input.statusProcWeightsByType?.[type] ?? 0) > 1e-9 ||
                    finiteNonNegative(input.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 1e-9) &&
                (!Number.isFinite(input.statusStackCaps?.[type]) ||
                    finiteNonNegative(input.statusStackCaps?.[type] ?? 0) > 0),
            );
        if (
            exactJointStatusHistoryEnabled &&
            (hasExactArmorOrCriticalHistoryProcType || exactStatusCountDamageBonusHistoryEnabled) &&
            (!jointTypesMatchTrackableDots || jointStatusCountSlots === undefined) &&
            !exactSameVolleyStatusHistoryBranchedByDirectAttack
        ) {
            disableExactJointStatusHistory();
        }
        for (const [type, totalDamage] of Object.entries(input.dotDamagePerAttackByType ?? {}) as Array<[StatusDamageType, number]>) {
            // The expected encounter handles weapon Heat procs as one refreshed,
            // accumulating tick stream in applyExpectedStatusApplications(). Keep
            // the legacy one-off path only when callers supplied no Heat proc state.
            if (
                type === "heat" &&
                (input.heatDotTickDamagePerProc !== undefined || input.dotDamagePerApplicationByType?.heat !== undefined) &&
                applicationsByType.heat !== undefined
            ) continue;
            const perApplicationDamage = input.dotDamagePerApplicationByType?.[type];
            const applications = finiteNonNegative(applicationsByType[type] ?? 0);
            const seedPerApplication = input.dotSeedDamagePerApplicationByType?.[type];
            const accumulatorPerApplication = input.dotAccumulatorDamagePerApplicationByType?.[type];
            const inheritedDirectDamageMultiplier = input.diagnosticStatusProcsInheritDirectDamagePerStatusBonusAtApplication
                ? finiteNonNegative(directDamagePerStatusMultiplierAtApplication)
                : 1;
            const dotDamage = seedPerApplication !== undefined
                ? (
                    finiteNonNegative(seedPerApplication) * conditionOverloadDamageMultiplier *
                        inheritedDirectDamageMultiplier +
                    finiteNonNegative(accumulatorPerApplication ?? 0)
                ) * applications * attackDamageRampMultiplier * statusDamageMultiplier
                : perApplicationDamage !== undefined
                    ? finiteNonNegative(perApplicationDamage) * applications *
                        conditionOverloadDamageMultiplier * inheritedDirectDamageMultiplier *
                        attackDamageRampMultiplier * statusDamageMultiplier
                    : finiteNonNegative(totalDamage) * conditionOverloadDamageMultiplier *
                        inheritedDirectDamageMultiplier * attackDamageRampMultiplier * statusDamageMultiplier;
            if (dotDamage <= 0) continue;
            const rule = STATUS_EFFECT_RULES[type];
            const duration = rule.durationSeconds * durationMultiplier;
            const count = countStatusDamageTicks(type, duration);
            const firstTick = rule.firstTickSeconds;
            if (count <= 0 || firstTick === null) continue;
            const scheduledTickIndices: number[] = [];
            for (let tickIndex = 0; tickIndex < count; tickIndex++) {
                if (!isAfterEncounterTime(attackTime + firstTick + tickIndex, maxDurationSeconds)) {
                    scheduledTickIndices.push(tickIndex);
                }
            }
            if (scheduledTickIndices.length === 0) continue;
            const damagePerScheduledTick = dotDamage / count;
            const projectedPresenceProbability = clampProbability(
                presenceProbabilitiesByType[type] ?? probabilityAtLeastOnePoissonArrival(applications),
            );
            const hasExactStatusProcPresence =
                (input.statusProcWeightsByType !== undefined && input.statusRollsPerAttack !== undefined) ||
                (input.expectedStatusApplicationsPerAttackByType?.[type] === undefined &&
                    finiteNonNegative(input.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0);
            // Track a bounded same-type proc count only when status rolls are
            // static, this is the sole tracked DoT type, and each application
            // has an explicit shared damage value. The count branch is marginal
            // to other status types and direct-hit outcomes; unsupported cases
            // retain the expected-value path.
            const procCountDistribution = procCountDistributionsByType[type];
            const procCountMean = procCountDistribution?.reduce(
                (sum, outcome) => sum + outcome.count * outcome.probability,
                0,
            );
            const jointStatusCountSlot = jointStatusCountSlots?.[type];
            const countAlreadyTrackedByArmorHistory = exactJointStatusHistoryEnabled &&
                (type === "heat" || type === "corrosive");
            const canTrackExactProcCount = !countAlreadyTrackedByArmorHistory &&
                type !== "gas" &&
                hasExactStatusProcPresence &&
                perApplicationDamage !== undefined &&
                (seedPerApplication === undefined ||
                    ((type === "slash" || type === "toxin") && finiteNonNegative(accumulatorPerApplication ?? 0) <= 1e-9)) &&
                finiteNonNegative(accumulatorPerApplication ?? 0) <= 1e-9 &&
                (
                    jointStatusCountSlot !== undefined ||
                    (
                        hasSingleTrackableDotType &&
                        procCountDistribution !== undefined &&
                        procCountMean !== undefined &&
                        Math.abs(procCountMean - applications) <= 1e-9
                    )
                );
            const canTrackExactSingleProc = !countAlreadyTrackedByArmorHistory &&
                hasExactStatusProcPresence &&
                hasSingleTrackableDotType &&
                applications <= 1 + 1e-9 &&
                Math.abs(applications - projectedPresenceProbability) <= 1e-9;
            const presenceProbability = canTrackExactProcCount || canTrackExactSingleProc
                ? projectedPresenceProbability
                : 1;
            const statusPresenceEventId = nextDotStatusEventId++;
            const branchDistribution = canTrackExactProcCount
                ? procCountDistribution
                : canTrackExactSingleProc
                    ? [
                        { count: 0, probability: 1 - presenceProbability },
                        { count: 1, probability: presenceProbability },
                    ]
                    : undefined;
            const fallbackStatusCountSlot = jointStatusCountSlot === undefined && branchDistribution
                ? branchDotStatusCounts(type, branchDistribution)
                : undefined;
            const statusCountMask = jointStatusCountSlot?.mask ?? fallbackStatusCountSlot?.mask ?? 0n;
            const statusCountShift = jointStatusCountSlot?.shift ?? fallbackStatusCountSlot?.shift ?? 0;
            const branchTracked = statusCountMask !== 0n;
            const damagePerStatusProc = canTrackExactProcCount && applications > 0
                ? damagePerScheduledTick / applications
                : undefined;
            const gasStackTickDamage = type === "gas" && applications > 0
                ? damagePerScheduledTick / applications
                : 0;
            const gasScheduledTicks: ScheduledStatusTick[] = [];
            for (let scheduledTickIndex = 0; scheduledTickIndex < scheduledTickIndices.length; scheduledTickIndex++) {
                const tickIndex = scheduledTickIndices[scheduledTickIndex]!;
                const time = attackTime + firstTick + tickIndex;
                const expiresAfterTick = scheduledTickIndex === scheduledTickIndices.length - 1;
                if (type === "gas" && applications > 0) {
                    const tick: ScheduledStatusTick = {
                        time,
                        sequence: nextTickSequence++,
                        type,
                        damage: gasStackTickDamage * applications,
                        statusDamageContributions: branchTracked ? [{
                            eventId: statusPresenceEventId,
                            statusCountMask,
                            statusCountShift,
                            expectedDamage: gasStackTickDamage * applications,
                            damageWhenPresent: presenceProbability > 0
                                ? gasStackTickDamage * applications / presenceProbability
                                : 0,
                            branchTracked: true,
                            expiresAfterTick,
                        }] : undefined,
                    };
                    gasScheduledTicks.push(tick);
                    heapPush(ticks, tick);
                } else {
                    scheduleStatusTick(
                        time,
                        type,
                        damagePerScheduledTick,
                        statusPresenceEventId,
                        statusCountMask,
                        statusCountShift,
                        branchTracked,
                        presenceProbability,
                        expiresAfterTick,
                        damagePerStatusProc,
                    );
                }
            }
            if (type === "gas" && applications > 0) {
                gasCloudGroup = {
                    activeStacks: applications,
                    damagePerStackPerTick: gasStackTickDamage,
                    presenceProbability,
                    statusPresenceEventId,
                    scheduledTicks: gasScheduledTicks,
                };
            }
        }
        const blastDamage = finiteNonNegative(input.blastDamagePerAttack ?? 0) *
            attackDamageRampMultiplier * statusDamageMultiplier;
        const blastDelay = STATUS_EFFECT_RULES.blast.detonationDelaySeconds;
        const expectedBlastStacksProvided = input.expectedStatusApplicationsPerAttackByType?.blast !== undefined ||
            (input.statusProcWeightsByType !== undefined && input.statusRollsPerAttack !== undefined) ||
            input.blastStackHitDamagePerProc !== undefined;
        const blastFuse = (blastDelay ?? 0) * durationMultiplier;
        if (blastDamage > 0 && blastDelay !== undefined && !expectedBlastStacksProvided && !isAfterEncounterTime(attackTime + blastFuse, maxDurationSeconds)) {
            heapPush(ticks, {
                time: attackTime + blastFuse,
                sequence: nextTickSequence++,
                type: "blast",
                damage: blastDamage,
            });
        }
        return gasCloudGroup;
    };

    const scheduleNightwatchNapalmTicks = (attackTime: number, expectedProjectiles: number) => {
        const napalm = input.nightwatchNapalm;
        const projectiles = finiteNonNegative(expectedProjectiles);
        if (!napalm || projectiles <= 0) return;
        // The Wiki says every rocket creates one overlapping blaze per damage
        // instance, with six one-second ticks and the first tick immediately.
        for (let tickIndex = 0; tickIndex < 6; tickIndex++) {
            const time = attackTime + tickIndex;
            if (isAfterEncounterTime(time, maxDurationSeconds)) break;
            heapPush(ticks, {
                time,
                sequence: nextTickSequence++,
                type: "nightwatchNapalm",
                damage: finiteNonNegative(napalm.directDamagePerProjectilePerTick),
                napalmProjectiles: projectiles,
            });
        }
    };

    const scheduleAttachedAttackDamageTicks = (attackTime: number) => {
        const sequence = input.attachedAttackDamageSequence;
        if (!sequence || !sequence.rule.stacks || !sequence.rule.attachedToDirectTarget) return;
        const { firstTickDelaySeconds, tickIntervalSeconds, tickCount } = sequence.rule;
        if (
            !Number.isFinite(firstTickDelaySeconds) || firstTickDelaySeconds < 0 ||
            !Number.isFinite(tickIntervalSeconds) || tickIntervalSeconds <= 0 ||
            !Number.isFinite(tickCount) || tickCount <= 0
        ) return;
        for (let tickIndex = 0; tickIndex < tickCount; tickIndex++) {
            const time = attackTime + firstTickDelaySeconds + tickIndex * tickIntervalSeconds;
            if (isAfterEncounterTime(time, maxDurationSeconds)) break;
            heapPush(ticks, {
                time,
                sequence: nextTickSequence++,
                type: "attachedAttackDamage",
                damage: 0,
                attachedAttackDamageProfile: sequence.profile,
            });
        }
    };

    const expireStatusStacksAfterScheduledEvent = (eventTime: number) => {
        while (ticks[0] && cancelledTickSequences.delete(ticks[0].sequence)) heapPop(ticks);
        if (ticks[0] && !isAfterEncounterTime(ticks[0].time, eventTime) &&
            !isAfterEncounterTime(eventTime, ticks[0].time)) return;
        expireStatusStacks(eventTime);
    };

    while ((!killed && attacks < maxSimulatedAttacks) || ticks.length > 0) {
        while (ticks[0] && cancelledTickSequences.delete(ticks[0].sequence)) heapPop(ticks);
        const budgetEnd = !killed ? safetyBudgetEnd() : null;
        if (budgetEnd !== null) {
            // The next attack marks the end of the observed interval. Do not
            // credit later ticks after the simulation has stopped firing.
            if (ticks.length === 0 || !isAfterEncounterTime(budgetEnd, ticks[0].time)) break;
        }
        const nextScheduledAttackTime = !killed && attacks < maxSimulatedAttacks
            ? nextAttackTime(attackIndex)
            : Number.POSITIVE_INFINITY;
        const attackTime = attackWindowSeconds !== null &&
            !isAfterEncounterTime(attackWindowSeconds, nextScheduledAttackTime)
            ? Number.POSITIVE_INFINITY
            : nextScheduledAttackTime;
        const nextTick = ticks[0];
        const nextTickTime = nextTick?.time ?? Number.POSITIVE_INFINITY;
        const nextEventTime = Math.min(attackTime, nextTickTime);
        if (stopAtSeconds !== null && !isAfterEncounterTime(stopAtSeconds, nextEventTime)) {
            now = stopAtSeconds;
            break;
        }
        // Treat only floating-point roundoff as simultaneous. Decimal attack
        // intervals can otherwise put a nominally equal tick one ULP earlier.
        const eventTimeRoundoff = Number.isFinite(attackTime) && Number.isFinite(nextTickTime)
            ? 4 * Number.EPSILON * Math.max(1, Math.abs(attackTime), Math.abs(nextTickTime))
            : 0;
        const attackComesFirst = attackTime <= nextTickTime + eventTimeRoundoff;
        if (attackComesFirst) {
        if (!Number.isFinite(attackTime) || isAfterEncounterTime(attackTime, maxDurationSeconds) || attackInterval <= 0) break;
            now = attackTime;
            expireStatusStacks(now);
            const statusDamageMultiplierAtAttackStart = activeStatusDamageMultiplier();
            const attackDamageRampMultiplier = rampMultiplierForAttack(attackTime, attackIndex);
            const magazinePosition = getMagazineAttackPosition(attackIndex, shotsPerMagazine);
            const shotSequenceState = input.autoSpoolShotSequenceRule
                ? getAutoSpoolShotSequenceState(
                    input.autoSpoolShotSequenceRule,
                    magazinePosition.attackIndexInMagazine,
                )
                : null;
            const projectileRatio = shotSequenceState?.projectileRatio ?? 1;
            const attackExpectedProjectiles = Math.max(
                0,
                finiteNonNegative(input.expectedProjectiles ?? input.autoSpoolShotSequenceRule?.maxProjectiles ?? 1) * projectileRatio,
            );
            const attackExpectedDamageMultiplier = Math.max(
                0,
                finiteNonNegative(input.expectedDamageMultiplier ?? input.expectedProjectiles ??
                    input.autoSpoolShotSequenceRule?.maxProjectiles ?? 1) * projectileRatio,
            );
            const attackInput = shotSequenceState
                ? {
                    ...input,
                    expectedProjectiles: attackExpectedProjectiles,
                    expectedDamageMultiplier: attackExpectedDamageMultiplier,
                }
                : input;
            const firstShotMagazineDamageMultiplier = !input.infiniteAmmoActive &&
                magazinePosition.attackIndexInMagazine === 0
                ? 1 + finiteNonNegative(input.firstShotMagazineDamageBonus ?? 0)
                : 1;
            const lastShotMagazineDamageMultiplier = !input.infiniteAmmoActive &&
                magazinePosition.attackIndexInMagazine === magazinePosition.attacksInMagazine - 1
                ? 1 + finiteNonNegative(input.lastShotMagazineDamageBonus ?? 0) /
                    Math.max(1, attackExpectedDamageMultiplier)
                : 1;
            const attackDamageMultiplier =
                attackDamageRampMultiplier * firstShotMagazineDamageMultiplier * lastShotMagazineDamageMultiplier;
            const timedDamageBonus = timedDamageStacks.reduce(
                (sum, runtime) => sum +
                    advanceTimedDamageStackRuntime(runtime, now) * runtime.rule.damageBonusPerStack,
                0,
            );
            const baseDamageBracket = Math.max(0.0001, 1 + finiteSigned(input.totalDamageBonus ?? 0));
            const attackDamageBracket = Math.max(0.0001, baseDamageBracket + timedDamageBonus);
            const timedDamageBracketMultiplier = attackDamageBracket / baseDamageBracket;
            const statusModifiers = currentStatusModifiers(now, timedDamageBonus);
            const conditionOverloadDamageMultiplier = statusModifiers.conditionOverloadDamageMultiplier ?? 1;
            const directDamagePerStatusMultiplier = statusModifiers.directDamagePerStatusMultiplier ?? 1;
            const fractionalProjectileCount = attackExpectedProjectiles - Math.floor(attackExpectedProjectiles);
            const exactTauHistoryAvailableForFractionalAttack =
                exactTauStackHistoryEnabled &&
                poolStateDistributionExact &&
                encounterPoolStates.length > 0 &&
                encounterPoolStates.every((state) => state.tauStackExpiries !== undefined);
            const trackFractionalProjectilePresence =
                fractionalProjectileCount > 1e-9 &&
                Math.floor(attackExpectedProjectiles) > 0 &&
                !shotSequenceState &&
                Math.abs(attackExpectedDamageMultiplier - attackExpectedProjectiles) <= 1e-9 &&
                finiteNonNegative(attackInput.singleProjectileDamageBonus ?? input.singleProjectileDamageBonus ?? 0) <= 1e-9 &&
                !attackInput.autoSpoolShotSequenceRule &&
                !input.autoSpoolShotSequenceRule &&
                finiteNonNegative(input.statusRollsPerAttack ?? 0) / attackExpectedProjectiles <=
                    MAX_EXACT_JOINT_STATUS_ROLLS_PER_PROJECTILE + 1e-9 &&
                (attackInput.statusProcWeightsByType ?? input.statusProcWeightsByType) !== undefined &&
                (finiteNonNegative((attackInput.statusProcWeightsByType ?? input.statusProcWeightsByType)?.tau ?? 0) <= 0 ||
                    exactTauHistoryAvailableForFractionalAttack) &&
                (expectedTauStackCount() <= 1e-9 || exactTauHistoryAvailableForFractionalAttack) &&
                finiteNonNegative(input.directDamagePerStatusBonus ?? 0) <= 1e-9 &&
                (!hasPositiveStatusValue(input.forcedStatusApplicationsPerAttackByType) ||
                    multiProjectileIndependentForcedStatusesSupported) &&
                !hasPositiveStatusValue(input.expectedStatusApplicationsPerAttackByType) &&
                poolStateDistributionExact &&
                (exactJointStatusHistoryEnabled || exactViralStackHistoryEnabled || hasConfiguredDotDamage);
            const combinedDamageMultiplier = conditionOverloadDamageMultiplier * directDamagePerStatusMultiplier;
            const canRequantizeDynamicPerStatusDamage =
                input.rawDamageByType !== undefined && Number.isFinite(input.baseDamageTotal);
            const dynamicQuantizationBase = finiteNonNegative(input.baseDamageTotal ?? 0) *
                attackDamageBracket * combinedDamageMultiplier;
            const damageByType: Partial<Record<DamageType, number>> = {};
            for (let i = 0; i < DAMAGE_TYPES.length; i++) {
                const type = DAMAGE_TYPES[i]!;
                damageByType[type] = canRequantizeDynamicPerStatusDamage
                    ? quantizeDamageContribution(
                        finiteSigned(input.rawDamageByType?.[type] ?? 0) *
                            timedDamageBracketMultiplier * combinedDamageMultiplier,
                        dynamicQuantizationBase,
                    )
                    : finiteNonNegative(input.damageByType[type] ?? 0) *
                        timedDamageBracketMultiplier * combinedDamageMultiplier;
            }
            const directDamagePerStatusBonus = finiteNonNegative(input.directDamagePerStatusBonus ?? 0);
            if (
                !input.mergedProjectileCriticalRoll &&
                directDamagePerStatusBonus > 0 &&
                attackExpectedProjectiles > 1 &&
                attackExpectedDamageMultiplier > 0 &&
                input.statusProcWeightsByType !== undefined &&
                input.statusRollsPerAttack !== undefined
            ) {
                const perProjectileStatusPresence = statusPresenceByProjectile(attackExpectedProjectiles);
                const baseDirectStatusTypeCount = finiteNonNegative(
                    statusModifiers.directDamageStatusTypeCount ?? 0,
                );
                const uniqueStatusesAfterFirstProjectile = unionUniqueStatusTypes(
                    activeUniqueStatusTypes,
                    input.uniqueStatusProcsPerAttack ?? [],
                );
                const additionalUniqueStatusTypes = Math.max(
                    0,
                    uniqueStatusesAfterFirstProjectile.size - activeUniqueStatusTypes.size,
                );
                const wholeProjectiles = Math.floor(attackExpectedProjectiles);
                const fractionalProjectile = attackExpectedProjectiles - wholeProjectiles;
                const damageWeightPerProjectile = attackExpectedDamageMultiplier / attackExpectedProjectiles;
                const weightedDamageByType = {} as Record<DamageType, number>;
                for (let i = 0; i < DAMAGE_TYPES.length; i++) {
                    weightedDamageByType[DAMAGE_TYPES[i]!] = 0;
                }
                const noDirectStatusPresenceBeforeProjectile = new Map<StatusDamageType, number>();

                for (let projectileIndex = 0; projectileIndex <= wholeProjectiles; projectileIndex++) {
                    const projectileProbability = projectileIndex < wholeProjectiles
                        ? 1
                        : fractionalProjectile;
                    if (projectileProbability <= 0) continue;

                    let additionalStatusTypes = 0;
                    for (const type of STATUS_DAMAGE_TYPES) {
                        if (type === "tau") continue;
                        const initialPresence = finiteNonNegative(
                            statusModifiers.directDamageStatusPresenceByType?.[type] ?? 0,
                        );
                        const noPresence = noDirectStatusPresenceBeforeProjectile.get(type) ??
                            1 - initialPresence;
                        const presenceBeforeThisProjectile = 1 - noPresence;
                        additionalStatusTypes += Math.max(0, presenceBeforeThisProjectile - initialPresence);
                    }
                    for (const type of STATUS_DAMAGE_TYPES) {
                        if (type === "tau") continue;
                        const initialPresence = finiteNonNegative(
                            statusModifiers.directDamageStatusPresenceByType?.[type] ?? 0,
                        );
                        const noPresence = noDirectStatusPresenceBeforeProjectile.get(type) ??
                            1 - initialPresence;
                        const perProjectilePresence = finiteNonNegative(
                            perProjectileStatusPresence[projectileIndex]?.[type] ?? 0,
                        );
                        noDirectStatusPresenceBeforeProjectile.set(
                            type,
                            noPresence * (1 - projectileProbability * perProjectilePresence),
                        );
                    }
                    if (projectileIndex > 0) additionalStatusTypes += additionalUniqueStatusTypes;
                    additionalStatusTypes = Math.max(
                        0,
                        Math.min(16, baseDirectStatusTypeCount + additionalStatusTypes) - baseDirectStatusTypeCount,
                    );

                    const projectileStatusDamageMultiplier = combinedDamageMultiplier +
                        directDamagePerStatusBonus * additionalStatusTypes / attackDamageBracket;
                    const projectileQuantizationBase = finiteNonNegative(input.baseDamageTotal ?? 0) *
                        attackDamageBracket * projectileStatusDamageMultiplier;
                    for (const type of DAMAGE_TYPES) {
                        const projectileDamage = canRequantizeDynamicPerStatusDamage
                            ? quantizeDamageContribution(
                                finiteSigned(input.rawDamageByType?.[type] ?? 0) *
                                    timedDamageBracketMultiplier * projectileStatusDamageMultiplier,
                                projectileQuantizationBase,
                            )
                            : finiteNonNegative(input.damageByType[type] ?? 0) *
                                timedDamageBracketMultiplier * projectileStatusDamageMultiplier;
                        weightedDamageByType[type] += projectileDamage * projectileProbability * damageWeightPerProjectile;
                    }
                }

                for (let i = 0; i < DAMAGE_TYPES.length; i++) {
                    const type = DAMAGE_TYPES[i]!;
                    damageByType[type] = weightedDamageByType[type] / attackExpectedDamageMultiplier;
                }
            }
            const poolsBeforeAttack = { ...remainingPools };
            const targetWasKilledBeforeAttack = killed;
            const magneticBreakEventId = nextMagneticBreakEventId++;
            const statusWeightsForDotCritHistory = attackInput.statusProcWeightsByType ??
                input.statusProcWeightsByType ?? {};
            const statusImmuneTypesForDotCritHistory = new Set(input.statusImmuneTypes ?? []);
            // Heat uses its own shared tick stream, but its seed still inherits
            // the inducing projectile's critical multiplier.
            const dotCritTrackableTypes = STATUS_DAMAGE_TYPES.filter((type) => {
                const rule = STATUS_EFFECT_RULES[type];
                return type !== "gas" &&
                    !statusImmuneTypesForDotCritHistory.has(type) &&
                    (finiteNonNegative(statusWeightsForDotCritHistory[type] ?? 0) > 0 ||
                        (deterministicIndependentForcedStatusesSupported &&
                            finiteNonNegative(input.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0)) &&
                    rule.firstTickSeconds !== null &&
                    countStatusDamageTicks(type, rule.durationSeconds * durationMultiplier) > 0 &&
                    finiteNonNegative(input.dotDamagePerAttackByType?.[type] ?? 0) > 0 &&
                    input.dotDamagePerApplicationByType?.[type] !== undefined &&
                    ((input.mergedProjectileCriticalRoll && type === "heat" && input.heatDotTickDamagePerProc !== undefined) ||
                        input.dotSeedDamagePerApplicationByType?.[type] === undefined ||
                        ((type === "slash" || type === "toxin") &&
                            finiteNonNegative(input.dotAccumulatorDamagePerApplicationByType?.[type] ?? 0) <= 1e-9)) &&
                    ((input.mergedProjectileCriticalRoll && type === "heat" && input.heatDotTickDamagePerProc !== undefined) ||
                        finiteNonNegative(input.dotAccumulatorDamagePerApplicationByType?.[type] ?? 0) <= 1e-9) &&
                    input.statusStackCaps?.[type] === undefined;
            });
            const hasForcedDotCritHistoryApplications = STATUS_DAMAGE_TYPES.some((type) =>
                finiteNonNegative(input.forcedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0,
            );
            const hasExpectedDotCritHistoryOverride = STATUS_DAMAGE_TYPES.some((type) =>
                finiteNonNegative(input.expectedStatusApplicationsPerAttackByType?.[type] ?? 0) > 0,
            );
            const trackProjectileDotCritStatus = dotCritTrackableTypes.length > 0 && (
                Math.abs(attackExpectedProjectiles - 1) <= 1e-9 || (
                    attackExpectedProjectiles > 1e-9 &&
                    attackExpectedProjectiles <= 12 &&
                    (Number.isInteger(attackExpectedProjectiles) || trackFractionalProjectilePresence) &&
                    Math.abs(attackExpectedDamageMultiplier - attackExpectedProjectiles) <= 1e-9 &&
                    finiteNonNegative(attackInput.singleProjectileDamageBonus ?? input.singleProjectileDamageBonus ?? 0) <= 1e-9 &&
                    !attackInput.autoSpoolShotSequenceRule &&
                    !input.autoSpoolShotSequenceRule &&
                    finiteNonNegative(input.statusRollsPerAttack ?? 0) / attackExpectedProjectiles <=
                        MAX_EXACT_JOINT_STATUS_ROLLS_PER_PROJECTILE + 1e-9 &&
                    input.statusProcWeightsByType !== undefined &&
                    finiteNonNegative(statusWeightsForDotCritHistory.tau ?? 0) <= 0 &&
                    expectedTauStackCount() <= 1e-9 &&
                    finiteNonNegative(input.directDamagePerStatusBonus ?? 0) <= 1e-9 &&
                    (!hasForcedDotCritHistoryApplications ||
                        (deterministicIndependentForcedStatusesSupported &&
                            (attackExpectedProjectiles === exactViralProjectileCount ||
                                (multiProjectileIndependentForcedStatusesSupported && trackFractionalProjectilePresence)))) &&
                    !hasExpectedDotCritHistoryOverride &&
                    poolStateDistributionExact &&
                    dotCritTrackableTypes.length <= maxTrackedDotStatusTypesPerEvent
                )
            );
            const result = applyEncounterDirectAttack({
                ...attackInput,
                ...statusModifiers,
                damageByType,
                damageRampMultiplier: attackDamageMultiplier,
                trackFractionalProjectilePresence,
                trackProjectileDotCritStatus,
                ...(exactStatusCountDamageBonusHistoryEnabled ? {
                    statusCountDamageBonusHistory: {
                        damageBracket: attackDamageBracket,
                        timedDamageBracketMultiplier,
                        meanDamageMultiplier: combinedDamageMultiplier,
                        conditionOverloadDamagePerStatusBonus: finiteNonNegative(
                            input.conditionOverloadDamagePerStatusBonus ?? 0,
                        ),
                        directDamagePerStatusBonus: finiteNonNegative(input.directDamagePerStatusBonus ?? 0),
                        expectedProjectiles: attackExpectedProjectiles,
                        expectedDamageMultiplier: attackExpectedDamageMultiplier,
                        projectileStatusPresenceByType:
                            finiteNonNegative(input.directDamagePerStatusBonus ?? 0) > 1e-9 &&
                                attackExpectedProjectiles > 1 + 1e-9
                                ? statusPresenceByProjectile(attackExpectedProjectiles)
                                : [],
                    },
                } : {}),
                health: remainingPools.health,
                shields: remainingPools.shields,
                overguard: remainingPools.overguard,
            }, attackTime, magneticBreakProcActiveAtEvent(), magneticBreakEventId);
            const appliedDirectDamage = result.damageByPool;
            addPools(directDamageByPool, appliedDirectDamage);
            if (
                finiteNonNegative(input.shatteringImpactBaseArmorPerHit ?? 0) > 0 &&
                finiteNonNegative(damageByType.impact ?? 0) > 0
            ) {
                remainingBaseArmor = Math.max(
                    0,
                    remainingBaseArmor - finiteNonNegative(input.shatteringImpactBaseArmorPerHit ?? 0) *
                        attackExpectedProjectiles,
                );
                armorAfterBaseStrip = armorFromRemainingBase(
                    initialArmor,
                    remainingBaseArmor,
                    armorLevelMultiplier,
                );
            }
            if (poolsBeforeAttack.overguard > 0 && result.poolBreakProbability.overguard > 0) {
                scheduleMagneticBreakProc(
                    attackTime,
                    "overguard",
                    statusDamageMultiplierAtAttackStart,
                    result.poolBreakProbability.overguard,
                    magneticBreakEventId,
                );
            }
            if (poolsBeforeAttack.shields > 0 && result.poolBreakProbability.shields > 0) {
                scheduleMagneticBreakProc(
                    attackTime,
                    "shields",
                    statusDamageMultiplierAtAttackStart,
                    result.poolBreakProbability.shields,
                    magneticBreakEventId,
                );
            }
            // The triggering Hate hit activates the permanent target debuff, but
            // its own status procs retain the multiplier that was active at hit start.
            if (sumPools(appliedDirectDamage) > 0) activateTargetStatusDamageVulnerability();
            attacks++;
            attackIndex++;
            scheduleAttachedAttackDamageTicks(attackTime);
            const attackStatusState = expectedStatusApplicationsForCurrentPools(
                attackExpectedProjectiles,
                input,
                attackTime,
            );
            if (exactSameVolleyStatusProjectionForDirectAttack) {
                attackStatusState.applications =
                    exactSameVolleyStatusProjectionForDirectAttack.applications;
                attackStatusState.presenceProbabilities =
                    exactSameVolleyStatusProjectionForDirectAttack.presenceProbabilities;
                attackStatusState.procCountDistributions = {};
            }
            const fractionalProjectileStatusDistribution = fractionalProjectileCount > 1e-9
                ? fractionalJointProcCountDistributionForPools(
                    attackExpectedProjectiles,
                    { ...attackInput, ...statusModifiers },
                    attackTime,
                )
                : undefined;
            exactViralHistoryBranchedAtAttack = exactViralHistoryBranchedByDirectAttack;
            const gasCloudGroup = scheduleAttackDots(
                attackTime,
                attackStatusState.applications,
                attackStatusState.presenceProbabilities,
                attackDamageMultiplier * timedDamageBracketMultiplier,
                conditionOverloadDamageMultiplier,
                statusDamageMultiplierAtAttackStart,
                directDamagePerStatusMultiplier,
                attackStatusState.procCountDistributions,
                exactSameVolleyStatusHistoryBranchedByDirectAttack
                    ? undefined
                    : attackStatusState.jointProcCountDistribution,
                exactSameVolleyStatusHistoryBranchedByDirectAttack
                    ? undefined
                    : fractionalProjectileStatusDistribution,
                exactSameVolleyStatusHistoryBranchedByDirectAttack
                    ? undefined
                    : attackStatusState.poolConditionedJointProcCountDistributions,
                attackDamageBracket,
            );
            applyExpectedStatusApplications(
                attackTime,
                attackStatusState.applications,
                attackStatusState.presenceProbabilities,
                attackDamageMultiplier * timedDamageBracketMultiplier,
                conditionOverloadDamageMultiplier,
                statusDamageMultiplierAtAttackStart,
                gasCloudGroup,
                undefined,
                input,
                directDamagePerStatusMultiplier,
                exactSameVolleyStatusProjectionForDirectAttack !== undefined,
            );
            let clearedPendingDot = false;
            for (let i = 0; i < encounterPoolStates.length; i++) {
                const state = encounterPoolStates[i]!;
                if (state.pendingDotDamageMultipliersByType !== undefined) {
                    state.pendingDotDamageMultipliersByType = undefined;
                    clearedPendingDot = true;
                }
                if (state.pendingDotDamageMultipliersByProjectileByType !== undefined) {
                    state.pendingDotDamageMultipliersByProjectileByType = undefined;
                    clearedPendingDot = true;
                }
            }
            if (clearedPendingDot) encounterPoolStates = mergeEncounterPoolStates(encounterPoolStates);
            const viralApplications = attackStatusState.applications.viral ?? 0;
            if (!exactViralHistoryBranchedAtAttack && hasConfiguredDotDamage && viralApplications > 1e-9) {
                // A separate marginal Viral branch would invent impossible
                // co-occurrence with the damaging status outcomes above.
                dropExactViralStackHistory();
            } else if (!exactViralHistoryBranchedAtAttack) {
                branchExactViralStackHistory(
                    attackTime,
                    viralApplications,
                    attackExpectedProjectiles,
                );
            }
            let clearedFractionalPresence = false;
            for (let i = 0; i < encounterPoolStates.length; i++) {
                const state = encounterPoolStates[i]!;
                if (state.fractionalProjectilePresence !== undefined) {
                    state.fractionalProjectilePresence = undefined;
                    clearedFractionalPresence = true;
                }
            }
            if (clearedFractionalPresence) encounterPoolStates = mergeEncounterPoolStates(encounterPoolStates);
            updateConditionalRemainingPools();
            scheduleNightwatchNapalmTicks(attackTime, attackExpectedProjectiles);
            for (const runtime of timedDamageStacks) {
                recordTimedDamageStackTrigger(runtime, attackTime);
            }
            for (const uniqueStatus of input.uniqueStatusProcsPerAttack ?? []) {
                if (uniqueStatus === "lifted") activeUniqueStatusTypes.delete("knockdown");
                if (uniqueStatus === "knockdown") activeUniqueStatusTypes.delete("lifted");
                activeUniqueStatusTypes.add(uniqueStatus);
            }
            killed = isEncounterTargetDefeated(initialHealth, remainingPools);
            if (killed && !targetWasKilledBeforeAttack) {
                if (primaryKilledAt === null) primaryKilledAt = now;
                resolveBlastDeathRadial();
            }
        } else {
            const tick = heapPop(ticks);
            if (!tick) continue;
            if (tick.type === "electricity") {
                const bucket = Math.round(tick.time * 1e9);
                const bucketTicks = groupedElectricTicks.get(bucket);
                if (bucketTicks?.includes(tick)) {
                    const remaining = bucketTicks.filter((entry) => entry !== tick);
                    if (remaining.length) groupedElectricTicks.set(bucket, remaining);
                    else groupedElectricTicks.delete(bucket);
                }
            }
            now = tick.time;
            // Gas clouds keep ticking on nearby enemies after their host dies.
            // Other scheduled effects stop with the primary target because the
            // current sources do not establish their corpse-persistence rules.
            if (killed && tick.type !== "gas") continue;
            if (tick.type === "coldFreezeEnd") {
                finishColdFreeze(now);
                expireStatusStacksAfterScheduledEvent(now);
                continue;
            }
            // Expire older stacks before resolving this event while retaining
            // stacks whose final tick lands exactly at their expiry timestamp.
            expireStatusStacks(now, true);
            const statusDamageMultiplierAtTickStart = activeStatusDamageMultiplier();
            if (tick.type === "nightwatchNapalm") {
                const napalm = input.nightwatchNapalm;
                const projectiles = finiteNonNegative(tick.napalmProjectiles ?? 0);
                if (!napalm || projectiles <= 0) continue;
                const targetWasKilledBeforeNapalmTick = killed;
                const poolsBeforeNapalmTick = { ...remainingPools };
                const magneticBreakEventId = nextMagneticBreakEventId++;
                const directResult = applyEncounterDirectAttack({
                    ...input,
                    ...currentStatusModifiers(now),
                    damageByType: { heat: tick.damage },
                    damageRampMultiplier: 1,
                    expectedProjectiles: projectiles,
                    expectedDamageMultiplier: projectiles,
                    expectedHitDamageMultiplier: 1,
                    hitDamageMultiplierOutcomes: [{ multiplier: 1, probability: 1 }],
                    critChance: 0,
                    critMultiplier: 1,
                    nonCriticalHitDamageProcs: [],
                    health: remainingPools.health,
                    shields: remainingPools.shields,
                    overguard: remainingPools.overguard,
                }, now, magneticBreakProcActiveAtEvent(), magneticBreakEventId);
                const appliedNapalmDamage = directResult.damageByPool;
                addPools(directDamageByPool, appliedNapalmDamage);
                if (poolsBeforeNapalmTick.overguard > 0 && directResult.poolBreakProbability.overguard > 0) {
                    scheduleMagneticBreakProc(
                        now,
                        "overguard",
                        statusDamageMultiplierAtTickStart,
                        directResult.poolBreakProbability.overguard,
                        magneticBreakEventId,
                    );
                }
                if (poolsBeforeNapalmTick.shields > 0 && directResult.poolBreakProbability.shields > 0) {
                    scheduleMagneticBreakProc(
                        now,
                        "shields",
                        statusDamageMultiplierAtTickStart,
                        directResult.poolBreakProbability.shields,
                        magneticBreakEventId,
                    );
                }

                const heatProcChance = clampProbability(napalm.heatProcChancePerTick);
                const wholeProjectiles = Math.floor(projectiles);
                const fractionalProjectile = projectiles - wholeProjectiles;
                const noHeatProcProbability = Math.pow(1 - heatProcChance, wholeProjectiles) *
                    (1 - fractionalProjectile * heatProcChance);
                const expectedHeatApplications = projectiles * heatProcChance;
                applyExpectedStatusApplications(
                    now,
                    { heat: expectedHeatApplications },
                    { heat: 1 - noHeatProcProbability },
                    1,
                    1,
                    statusDamageMultiplierAtTickStart,
                    undefined,
                    {
                        durationSeconds: napalm.heatStatusDurationSeconds,
                        tickDamagePerProc: napalm.heatDotDamagePerProcPerTick,
                        accumulatorDamagePerTick: napalm.heatDotAccumulatorDamagePerTick,
                        tickDamagePerProcWhenExternallyInherited:
                            napalm.heatDotDamagePerProcPerTickWhenExternallyInherited,
                        accumulatorDamagePerTickWhenExternallyInherited:
                            napalm.heatDotAccumulatorDamagePerTickWhenExternallyInherited,
                    },
                );
                killed = isEncounterTargetDefeated(initialHealth, remainingPools);
                if (killed && !targetWasKilledBeforeNapalmTick) {
                    if (primaryKilledAt === null) primaryKilledAt = now;
                    resolveBlastDeathRadial();
                }
                expireStatusStacksAfterScheduledEvent(now);
                continue;
            }
            if (tick.type === "attachedAttackDamage") {
                const profile = tick.attachedAttackDamageProfile;
                if (!profile || killed) continue;
                const statusModifiers = currentStatusModifiers(now);
                const conditionOverloadMultiplier = profile.conditionOverloadApplies
                    ? finiteNonNegative(statusModifiers.conditionOverloadDamageMultiplier ?? 1)
                    : 1;
                const directPerStatusMultiplier = profile.directDamagePerStatusBonus > 0 ||
                    profile.intrinsicDamagePerStatusBonus > 0
                    ? finiteNonNegative(statusModifiers.directDamagePerStatusMultiplier ?? 1)
                    : 1;
                const dynamicMultiplier = conditionOverloadMultiplier * directPerStatusMultiplier;
                const damageByType = Object.fromEntries(DAMAGE_TYPES.map((type) => [
                    type,
                    finiteNonNegative(profile.damageByType[type] ?? 0) * dynamicMultiplier,
                ])) as Partial<Record<DamageType, number>>;
                const targetWasKilledBeforeAttachedTick = killed;
                const cloudInput: ExpectedWeaponEncounterInput = {
                    ...input,
                    damageByType: profile.damageByType,
                    rawDamageByType: profile.rawDamageByType,
                    baseDamageTotal: profile.baseDamageTotal,
                    expectedHitDamageMultiplier: profile.expectedHitDamageMultiplier,
                    hitDamageMultiplierOutcomes: profile.critChance !== undefined && profile.critMultiplier !== undefined
                        ? getHitDamageMultiplierOutcomes(
                            profile.critChance,
                            profile.critMultiplier,
                            profile.nonCriticalHitDamageProcs,
                            profile.hitLocation,
                            profile.critTierEnhancementChance,
                        )
                        : null,
                    critChance: profile.critChance,
                    critMultiplier: profile.critMultiplier,
                    critTierEnhancementChance: profile.critTierEnhancementChance,
                    nonCriticalHitDamageProcs: profile.nonCriticalHitDamageProcs,
                    hitLocation: profile.hitLocation,
                    expectedProjectiles: profile.expectedProjectiles,
                    expectedDamageMultiplier: profile.expectedDamageMultiplier,
                    singleProjectileDamageBonus: 0,
                    statusProcWeightsByType: profile.statusProcWeightsByType,
                    statusRollsPerAttack: profile.statusRollsPerAttack,
                    forcedStatusApplicationsPerAttackByType: profile.forcedStatusApplicationsPerAttackByType,
                    guaranteedForcedStatusApplicationsPerAttackByType:
                        profile.guaranteedForcedStatusApplicationsPerAttackByType,
                    dotDamagePerAttackByType: profile.dotDamagePerAttackByType,
                    dotDamagePerApplicationByType: profile.dotDamagePerApplicationByType,
                    dotSeedDamagePerApplicationByType: profile.dotSeedDamagePerApplicationByType,
                    dotAccumulatorDamagePerApplicationByType: profile.dotAccumulatorDamagePerApplicationByType,
                    heatDotTickDamagePerProc: profile.heatDotTickDamagePerProc,
                    heatDotAccumulatorDamagePerTick: profile.heatDotAccumulatorDamagePerTick,
                    heatDotTickDamagePerProcWhenExternallyInherited:
                        profile.heatDotTickDamagePerProcWhenExternallyInherited,
                    heatDotAccumulatorDamagePerTickWhenExternallyInherited:
                        profile.heatDotAccumulatorDamagePerTickWhenExternallyInherited,
                    blastStackHitDamagePerProc: profile.blastStackHitDamagePerProc,
                    statusDurationMultiplier: profile.statusDurationMultiplier,
                    directDamagePerStatusBonus: profile.directDamagePerStatusBonus,
                    conditionOverloadDamagePerStatusBonus: profile.conditionOverloadDamagePerStatusBonus,
                    intrinsicDamagePerStatusBonus: profile.intrinsicDamagePerStatusBonus,
                    intrinsicDamagePerStatusMode: profile.intrinsicDamagePerStatusMode,
                    totalDamageBonus: profile.totalDamageBonus,
                    uniqueStatusProcsPerAttack: profile.uniqueStatusProcsPerAttack,
                    autoSpoolShotSequenceRule: undefined,
                };
                const poolsBeforeCloudTick = { ...remainingPools };
                const magneticBreakEventId = nextMagneticBreakEventId++;
                const directResult = applyEncounterDirectAttack({
                    ...cloudInput,
                    ...statusModifiers,
                    damageByType,
                    damageRampMultiplier: 1,
                    expectedProjectiles: profile.expectedProjectiles,
                    expectedDamageMultiplier: profile.expectedDamageMultiplier,
                    expectedHitDamageMultiplier: profile.expectedHitDamageMultiplier,
                    hitDamageMultiplierOutcomes: profile.critChance !== undefined && profile.critMultiplier !== undefined
                        ? getHitDamageMultiplierOutcomes(
                            profile.critChance,
                            profile.critMultiplier,
                            profile.nonCriticalHitDamageProcs,
                            profile.hitLocation,
                            profile.critTierEnhancementChance,
                        )
                        : null,
                    critChance: profile.critChance,
                    critMultiplier: profile.critMultiplier,
                    critTierEnhancementChance: profile.critTierEnhancementChance,
                    nonCriticalHitDamageProcs: profile.nonCriticalHitDamageProcs,
                    hitLocation: profile.hitLocation,
                    singleProjectileDamageBonus: 0,
                    health: remainingPools.health,
                    shields: remainingPools.shields,
                    overguard: remainingPools.overguard,
                }, now, magneticBreakProcActiveAtEvent(), magneticBreakEventId);
                const appliedCloudDamage = directResult.damageByPool;
                addPools(directDamageByPool, appliedCloudDamage);
                if (sumPools(appliedCloudDamage) > 0) activateTargetStatusDamageVulnerability();
                if (poolsBeforeCloudTick.overguard > 0 && directResult.poolBreakProbability.overguard > 0) {
                    scheduleMagneticBreakProc(
                        now,
                        "overguard",
                        statusDamageMultiplierAtTickStart,
                        directResult.poolBreakProbability.overguard,
                        magneticBreakEventId,
                    );
                }
                if (poolsBeforeCloudTick.shields > 0 && directResult.poolBreakProbability.shields > 0) {
                    scheduleMagneticBreakProc(
                        now,
                        "shields",
                        statusDamageMultiplierAtTickStart,
                        directResult.poolBreakProbability.shields,
                        magneticBreakEventId,
                    );
                }
                const cloudStatusState = expectedStatusApplicationsForCurrentPools(
                    profile.expectedProjectiles,
                    cloudInput,
                    now,
                );
                applyExpectedStatusApplications(
                    now,
                    cloudStatusState.applications,
                    cloudStatusState.presenceProbabilities,
                    1,
                    conditionOverloadMultiplier,
                    statusDamageMultiplierAtTickStart,
                    undefined,
                    undefined,
                    cloudInput,
                );
                killed = isEncounterTargetDefeated(initialHealth, remainingPools);
                if (killed && !targetWasKilledBeforeAttachedTick) {
                    if (primaryKilledAt === null) primaryKilledAt = now;
                    resolveBlastDeathRadial();
                }
                expireStatusStacksAfterScheduledEvent(now);
                continue;
            }
            if (tick.type === "blast") {
                for (let index = blastStackEntries.length - 1; index >= 0; index--) {
                    if (blastStackEntries[index].sequence === tick.sequence) blastStackEntries.splice(index, 1);
                }
            }
            let tickDamage = tick.damage;
            let statusDamageContributions = tick.statusDamageContributions;
            let heatDotTickHistory: {
                damagePerProc: number;
                accumulatorDamage: number;
                exactBranchDamage: boolean;
            } | undefined;
            if (tick.dynamicHeat) {
                const activeHeatDot = heatDotState.current;
                if (!activeHeatDot || isAfterEncounterTime(now, activeHeatDot.expiresAt)) {
                    heatDotState.current = null;
                    expireStatusStacksAfterScheduledEvent(now);
                    continue;
                }
                const expectedHeatStacks = stackCount("heat");
                const heatQueue = statusStackQueues.get("heat");
                if (
                    exactJointStatusHistoryEnabled &&
                    heatQueue !== undefined &&
                    expectedHeatStacks > 1e-9 &&
                    encounterPoolStates.length > 0 &&
                    encounterPoolStates.every((state) => state.armorStatusHistory !== undefined)
                ) {
                    const exactHeatStacks = encounterPoolStates.reduce((sum, state) => {
                        const heatState = state.armorStatusHistory?.heatArmorStripState;
                        return sum + state.probability * (
                            heatState !== null && heatState !== undefined &&
                            now <= heatState.lastAppliedAt + heatState.durationSeconds + 1e-9
                                ? Math.max(0, Math.floor(heatState.activeProcStacks ?? 0))
                                : 0
                        );
                    }, 0);
                    const exactHeatPresence = encounterPoolStates.reduce((sum, state) => {
                        const heatState = state.armorStatusHistory?.heatArmorStripState;
                        return sum + state.probability * Number(
                            heatState !== null && heatState !== undefined &&
                            now <= heatState.lastAppliedAt + heatState.durationSeconds + 1e-9 &&
                            (heatState.activeProcStacks ?? 0) > 0,
                        );
                    }, 0);
                    const exactHeatSeedDamage = encounterPoolStates.reduce((sum, state) => {
                        const heatState = state.armorStatusHistory?.heatArmorStripState;
                        const isActive = heatState !== null && heatState !== undefined &&
                            now <= heatState.lastAppliedAt + heatState.durationSeconds + 1e-9;
                        return sum + state.probability * (isActive ? heatState.activeProcTickDamage ?? 0 : 0);
                    }, 0);
                    const exactHeatAccumulatorDamage = encounterPoolStates.reduce((sum, state) => {
                        const heatState = state.armorStatusHistory?.heatArmorStripState;
                        const isActive = heatState !== null && heatState !== undefined &&
                            now <= heatState.lastAppliedAt + heatState.durationSeconds + 1e-9 &&
                            (heatState.activeProcStacks ?? 0) > 0;
                        return sum + state.probability * (
                            isActive ? heatState.activeAccumulatorDamage ?? 0 : 0
                        );
                    }, 0);
                    const hasExactHeatSeedHistory = encounterPoolStates.every((state) => {
                        const heatState = state.armorStatusHistory?.heatArmorStripState;
                        return heatState === null || heatState === undefined ||
                            (heatState.activeProcTickDamage !== undefined &&
                                heatState.activeAccumulatorDamage !== undefined);
                    });
                    const expectedHeatAccumulatorDamage =
                        (heatArmorStripState.current?.activeWeight ?? 0) * activeHeatDot.accumulatorDamage;
                    if (
                        Math.abs(exactHeatStacks - expectedHeatStacks) <= 1e-9 &&
                        Math.abs(exactHeatPresence - expectedStatusPresence(heatQueue)) <= 1e-9
                    ) {
                        // Heat's shared stream is still the mean-field source
                        // of truth. Use branch seed cohorts only when their
                        // weighted damage and accumulator reproduce that same
                        // stream; otherwise retain the bounded per-proc mean.
                        heatDotTickHistory = {
                            damagePerProc: activeHeatDot.tickDamage / expectedHeatStacks,
                            accumulatorDamage: activeHeatDot.accumulatorDamage,
                            exactBranchDamage: hasExactHeatSeedHistory &&
                                Math.abs(exactHeatSeedDamage - activeHeatDot.tickDamage) <= 1e-9 &&
                                Math.abs(exactHeatAccumulatorDamage - expectedHeatAccumulatorDamage) <= 1e-9,
                        };
                    }
                }
                tickDamage = activeHeatDot.tickDamage +
                    (heatArmorStripState.current?.activeWeight ?? 0) * activeHeatDot.accumulatorDamage;
                const nextTickAt = now + 1;
                if (!isAfterEncounterTime(nextTickAt, activeHeatDot.expiresAt) &&
                    !isAfterEncounterTime(nextTickAt, maxDurationSeconds)) {
                    activeHeatDot.nextTickAt = nextTickAt;
                    heapPush(ticks, {
                        time: nextTickAt,
                        sequence: nextTickSequence++,
                        type: "heat",
                        damage: 0,
                        dynamicHeat: true,
                    });
                } else {
                    heatDotState.current = null;
                }
            }
            const poolsBeforeTick = { ...remainingPools };
            const tickStatusModifiers = currentStatusModifiers(now);
            // This optional branch exists only to compare a shared DoT-inheritance
            // hypothesis offline. The application scorer leaves it unset.
            if (input.diagnosticStatusTicksInheritDirectDamagePerStatusBonus && tick.type !== "blast") {
                const diagnosticMultiplier = finiteNonNegative(
                    tickStatusModifiers.directDamagePerStatusMultiplier ?? 1,
                );
                tickDamage *= diagnosticMultiplier;
                statusDamageContributions = statusDamageContributions?.map((contribution) => ({
                    ...contribution,
                    expectedDamage: contribution.expectedDamage * diagnosticMultiplier,
                    damageWhenPresent: contribution.damageWhenPresent * diagnosticMultiplier,
                }));
            }
            const statusTickType: StatusDamageType = tick.type === "magneticBreakElectricity"
                ? "electricity"
                : tick.type as StatusDamageType;
            const targetWasKilledBeforeStatusTick = killed;
            const statusBreakEventId = nextMagneticBreakEventId++;
            const tickTransition = applyEncounterStatusTick(
                statusTickType,
                tickDamage,
                tickStatusModifiers,
                tick.forcedTargetPool,
                now,
                tick.magneticBreakSourcePool !== undefined &&
                    tick.magneticBreakEventId !== undefined &&
                    tick.magneticBreakSourceTime !== undefined &&
                    tick.magneticBreakLastTickTime !== undefined
                    ? {
                        sourcePool: tick.magneticBreakSourcePool,
                        eventId: tick.magneticBreakEventId,
                        sourceTime: tick.magneticBreakSourceTime,
                        lastTickTime: tick.magneticBreakLastTickTime,
                    damagePerStackPerTick: tick.magneticBreakDamagePerStackPerTick,
                    }
                    : undefined,
                magneticBreakProcActiveAtEvent(),
                statusBreakEventId,
                statusDamageContributions,
                heatDotTickHistory,
            );
            const dealt = tickTransition.dealt;
            addPools(statusDamageByPool, dealt);
            if ((tick.type === "electricity" || tick.type === "gas") &&
                (electricGasCollateralTargets.length > 0 || (tick.type === "gas" && gasOuterCollateralTargets.length > 0))) {
                // These area effects damage nearby enemies without transferring
                // the original target's Viral/Magnetic stack state to them.
                const collateralInput = {
                    ...input,
                    viralHealthDamageBonus: 0,
                    magneticDefenseDamageBonus: 0,
                };
                for (const targetPools of electricGasCollateralTargets) {
                    if (isEncounterTargetDefeated(initialHealth, targetPools)) continue;
                    const collateralDamage = calculateStatusTickToTargetPools(
                        collateralInput,
                        targetPools,
                        statusTickType,
                        tickDamage,
                    );
                    addPools(electricGasCollateralDamageByPool, collateralDamage);
                    subtractPools(targetPools, collateralDamage);
                }
                if (tick.type === "gas" && gasOuterCollateralTargets.length > 0) {
                    const outerRingCoverage = gasCloudOuterAnnulusCoverage(
                        gasCloudRadiusFromStacks(stackCount("gas")),
                    );
                    const outerRingTickDamage = tickDamage * outerRingCoverage;
                    if (outerRingTickDamage > 0) {
                        for (const targetPools of gasOuterCollateralTargets) {
                            if (isEncounterTargetDefeated(initialHealth, targetPools)) continue;
                            const collateralDamage = calculateStatusTickToTargetPools(
                                collateralInput,
                                targetPools,
                                "gas",
                                outerRingTickDamage,
                            );
                            addPools(electricGasCollateralDamageByPool, collateralDamage);
                            subtractPools(targetPools, collateralDamage);
                        }
                    }
                }
            }
            if (poolsBeforeTick.overguard > 0 && tickTransition.poolBreakProbability.overguard > 0) {
                scheduleMagneticBreakProc(
                    now,
                    "overguard",
                    statusDamageMultiplierAtTickStart,
                    tickTransition.poolBreakProbability.overguard,
                    statusBreakEventId,
                );
            }
            if (poolsBeforeTick.shields > 0 && tickTransition.poolBreakProbability.shields > 0) {
                scheduleMagneticBreakProc(
                    now,
                    "shields",
                    statusDamageMultiplierAtTickStart,
                    tickTransition.poolBreakProbability.shields,
                    statusBreakEventId,
                );
            }
            // Existing status ticks were seeded when their procs were applied;
            // a triggering tick only changes damage for later procs.
            if (sumPools(dealt) > 0) activateTargetStatusDamageVulnerability();
            killed = isEncounterTargetDefeated(initialHealth, remainingPools);
            if (killed && !targetWasKilledBeforeStatusTick) {
                if (primaryKilledAt === null) primaryKilledAt = now;
                resolveBlastDeathRadial();
            }
            // Keep one shared status snapshot across every scheduled event at
            // this timestamp. Expire stacks after the final event at this time.
            expireStatusStacksAfterScheduledEvent(now);
        }
    }

    const totalDamage = sumPools(directDamageByPool) + sumPools(statusDamageByPool);
    const timeToKillSeconds = primaryKilledAt;
    const attackCountLimitReached = !killed &&
        Number.isFinite(input.attackCountLimit) &&
        attacks >= maxSimulatedAttacks &&
        attackCountLimit < maxAttacks;
    const safetyAttackBudgetEnd = primaryKilledAt === null ? safetyBudgetEnd() : null;
    const evaluatedDurationSeconds = attackWindowSeconds !== null
        ? attackWindowSeconds
        : stopAtSeconds !== null
            ? stopAtSeconds
            : primaryKilledAt ?? safetyAttackBudgetEnd ?? (attackCountLimitReached ? now : maxDurationSeconds);
    const rateDuration = evaluatedDurationSeconds > 0
        ? evaluatedDurationSeconds
        : attacks > 0 ? attackInterval : 0;
    const expectedRemainingPools = Object.fromEntries(TARGET_POOLS.map((pool) => [
        pool,
        encounterPoolStates.reduce((sum, state) => sum + state.probability * state.pools[pool], 0),
    ])) as Record<TargetDamagePool, number>;
    return {
        attacks,
        poolHistoryFallbackUsed: !poolStateDistributionExact,
        attackCountLimitReached,
        simulationAttackLimitReached: safetyAttackBudgetEnd !== null,
        timeToKillSeconds,
        evaluatedDurationSeconds,
        directDamageByPool,
        statusDamageByPool,
        statusApplicationsByType,
        blastCollateralDamageByPool,
        blastCollateralEnemyCount,
        electricGasCollateralDamageByPool,
        electricGasCollateralEnemyCount,
        remainingPools: expectedRemainingPools,
        remainingArmorAfterBaseStrip: armorAfterBaseStrip,
        totalDamage,
        damagePerAttack: attacks > 0 ? totalDamage / attacks : 0,
        damagePerSecond: rateDuration > 0 ? totalDamage / rateDuration : 0,
    };
}
