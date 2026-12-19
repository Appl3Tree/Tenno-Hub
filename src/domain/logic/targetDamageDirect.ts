import {
    DAMAGE_TYPES,
    ENEMY_SHIELD_GATE_BODY_DAMAGE_MULTIPLIER,
    ENEMY_SHIELD_GATE_DURATION_SECONDS,
    enemyArmorDamageMultiplier,
    STANDARD_ENEMY_ARMOR_CAP,
    factionDamageTypeModifier,
    type DamageType,
    type StatusDamageType,
} from "./damageRuleset";
import type { WeaponAutoSpoolCadenceRule, WeaponAutoSpoolShotSequenceRule, WeaponDamageRampRule } from "../catalog/weaponCatalog";
import { getHeavyAttackRetainedComboPoints, INITIAL_COMBO_REGEN_POINTS_PER_SECOND } from "../catalog/weaponRules";
import { advanceDamageRampMultiplier, getInitialDamageRampMultiplier, getMagazineAttackPosition } from "./weaponDamageRamp";
import { getAutoSpoolShotSequenceState } from "./weaponAutoSpool";
import { avgHitDamageMultiplier, getHitDamageMultiplierOutcomes } from "./damageCalc";
import type { DirectHitReloadSpeedRule, HitDamageMultiplierOutcome, HitLocationDamageProfile } from "./damageCalc";
import type { NonCriticalHitDamageProc } from "../catalog/modCatalog";
import type { AttackEventTiming, TargetDamagePool } from "./targetDamagePoolMath";
import {
    MAX_ENCOUNTER_ATTACK_DAMAGE_OUTCOMES,
    MAX_EXACT_JOINT_PROJECTILE_COUNT,
    PROJECTILE_DOT_DAMAGE_KEY_ORDER,
    TARGET_POOLS,
    addPools,
    armorFromRemainingBase,
    attackEventTime,
    createAttackEventTimeResolver,
    finiteNonNegative,
    finiteSigned,
    getReloadDurationAfterHit,
    isAfterEncounterTime,
    isEncounterTargetDefeated,
    subtractPools,
    sumPools,
    zeroPools,
} from "./targetDamagePoolMath";

export interface ProjectileCountOutcome {
    count: number;
    probability: number;
}

/** Exact floor/ceiling count distribution for fractional Multishot projectiles. */
export function getDiscreteProjectileCountOutcomes(expectedProjectileCount: number): ProjectileCountOutcome[] {
    if (!Number.isFinite(expectedProjectileCount) || expectedProjectileCount < 0) return [];
    const nearestInteger = Math.round(expectedProjectileCount);
    if (Math.abs(expectedProjectileCount - nearestInteger) <= 1e-9) {
        return [{ count: nearestInteger, probability: 1 }];
    }
    const lowerCount = Math.floor(expectedProjectileCount);
    const upperCount = lowerCount + 1;
    const upperProbability = expectedProjectileCount - lowerCount;
    return [
        ...(upperProbability < 1 - 1e-12
            ? [{ count: lowerCount, probability: 1 - upperProbability }]
            : []),
        ...(upperProbability > 1e-12
            ? [{ count: upperCount, probability: upperProbability }]
            : []),
    ];
}

export function getSupportedProjectileCountOutcomes(
    expectedProjectileCount: number,
    configuredOutcomes?: readonly ProjectileCountOutcome[],
): readonly ProjectileCountOutcome[] | null {
    const outcomes = configuredOutcomes ?? (
        Number.isInteger(expectedProjectileCount)
            ? [{ count: expectedProjectileCount, probability: 1 }]
            : []
    );
    if (
        !Number.isFinite(expectedProjectileCount) || expectedProjectileCount < 0 ||
        outcomes.length === 0 ||
        outcomes.some((outcome) =>
            !Number.isInteger(outcome.count) || outcome.count < 0 ||
                outcome.count > MAX_EXACT_JOINT_PROJECTILE_COUNT ||
            !Number.isFinite(outcome.probability) || outcome.probability < 0,
        )
    ) return null;
    const probabilityTotal = outcomes.reduce((sum, outcome) => sum + outcome.probability, 0);
    const expectedCount = outcomes.reduce((sum, outcome) => sum + outcome.count * outcome.probability, 0);
    if (Math.abs(probabilityTotal - 1) > 1e-9 || Math.abs(expectedCount - expectedProjectileCount) > 1e-9) {
        return null;
    }
    return outcomes;
}

export interface DirectTargetDamageInput {
    /** Quantized damage for one projectile/attack before crit and multishot. */
    damageByType: Partial<Record<DamageType, number>>;
    /** Unquantized damage channels before dynamic per-status damage bonuses, when available. */
    rawDamageByType?: Partial<Record<DamageType, number>>;
    /** Unmodded, charge-adjusted base damage total for Damage 3.0 quantization. */
    baseDamageTotal?: number;
    health: number;
    shields: number;
    overguard: number;
    armor: number;
    /** Enemy's unscaled Codex/base armor before level scaling and initial armor clamps. */
    baseArmorValue?: number;
    /** Enemy armor level multiplier used to derive current armor from base armor. */
    armorLevelMultiplier?: number;
    /** Remaining armor multiplier after any already active Heat/Corrosive strips. */
    armorDamageReductionMultiplier?: number;
    /** Permanent base armor removed on each qualifying Impact melee hit. */
    shatteringImpactBaseArmorPerHit?: number;
    faction: string;
    /** Faction damage mods, applied to all damage dealt to the named faction. */
    factionDamageBonus?: number;
    /** Viral status bonus to Health damage (0–3.25). */
    viralHealthDamageBonus?: number;
    /** Magnetic status bonus to Shield/Overguard damage (0–3.25). */
    magneticDefenseDamageBonus?: number;
    toxinBypassesShields?: boolean;
    /** Selected attack's source-backed damage ramp, if one applies. */
    damageRampRule?: WeaponDamageRampRule;
    /** Per-event override used by timed attack and encounter simulations. */
    damageRampMultiplier?: number;
    /** Expected per-hit multiplier after crit tiers and supported noncritical-hit procs. */
    expectedHitDamageMultiplier?: number;
    /** Discrete per-projectile hit outcomes, used for bounded pool-threshold expectations. */
    hitDamageMultiplierOutcomes?: readonly HitDamageMultiplierOutcome[] | null;
    /** Exact fired-projectile distribution; an empty array disables ordered projectile handling. */
    projectileCountOutcomes?: readonly ProjectileCountOutcome[];
    /** Disables within-trigger Viral sequencing when hits resolve as one event or only a hit-count estimate is available. */
    sequentialViralProjectileDamageEnabled?: boolean;
    /** Continuous beams combine on-target multishot into one critical damage instance. */
    mergedProjectileCriticalRoll?: boolean;
    /** Wiki-backed target hit-location profile and player's headshot-share assumption. */
    hitLocation?: HitLocationDamageProfile;
    /** Additional direct-damage fraction applied to one projectile per attack. */
    singleProjectileDamageBonus?: number;
    /** Base post-mod critical chance/multiplier for encounter status-state updates. */
    critChance?: number;
    critMultiplier?: number;
    /** Area hits do not receive the Cold or Puncture critical bonuses. */
    isAreaDamage?: boolean;
    /**
     * Per-event metadata for replacing mean-field per-status damage bonuses with
     * the bounded status history carried by an encounter branch.
     */
    statusCountDamageBonusHistory?: {
        damageBracket: number;
        timedDamageBracketMultiplier: number;
        meanDamageMultiplier: number;
        conditionOverloadDamagePerStatusBonus: number;
        directDamagePerStatusBonus: number;
        expectedProjectiles: number;
        expectedDamageMultiplier: number;
        projectileStatusPresenceByType: readonly Partial<Record<StatusDamageType, number>>[];
    };
    /** Chance to upgrade a landed Primary crit by one tier. */
    critTierEnhancementChance?: number;
    nonCriticalHitDamageProcs?: readonly NonCriticalHitDamageProc[];
    expectedProjectiles?: number;
    /** Expected direct-damage multiplier per attack; defaults to expectedProjectiles. */
    expectedDamageMultiplier?: number;
    /** Internal request for per-outcome pool changes used by finite encounter state tracking. */
    includePoolDamageOutcomes?: boolean;
    /** Internal cached multishot/crit convolution shared across pool-state branches. */
    precomputedAttackDamageMultiplierOutcomes?: readonly AttackDamageMultiplierOutcome[] | null;
    /** Keep the shared fractional-multishot branch label for bounded status histories. */
    trackFractionalProjectilePresence?: boolean;
    /** Retain bounded projectile critical histories for their DoT proc outcomes when supported. */
    trackProjectileDotCritStatus?: boolean;
}

export interface DirectPoolDamageOutcome {
    probability: number;
    damageByPool: Record<TargetDamagePool, number>;
    uncappedDamageByPool: Record<TargetDamagePool, number>;
    /** Whether the optional final multishot projectile existed in this outcome. */
    fractionalProjectilePresence?: boolean;
    /** Conditional DoT seed multipliers when this was a single-projectile hit. */
    dotDamageMultiplierByType?: Partial<Record<StatusDamageType, number>>;
    /** Per-projectile DoT seeds for bounded multi-projectile proc histories. */
    projectileDotDamageMultipliersByType?: readonly Partial<Record<StatusDamageType, number>>[];
}

export interface DirectTargetDamageResult {
    /** Initial defense pool(s) receiving this attack. */
    activePool: TargetDamagePool | "shields-and-health";
    damageByPool: Record<TargetDamagePool, number>;
    /** Damage before capping against the amount remaining in each active pool. */
    uncappedDamageByPool: Record<TargetDamagePool, number>;
    /** Probability each currently active pool is depleted by this attack event. */
    poolBreakProbability: Record<TargetDamagePool, number>;
    /** Discrete per-attack pool changes, when requested and supported. */
    poolDamageOutcomes?: DirectPoolDamageOutcome[];
    totalDamage: number;
}

export interface AttackDamageMultiplierOutcome {
    multiplier: number;
    probability: number;
    fractionalProjectilePresence?: boolean;
    /** Retained only for one-projectile attacks so its proc inherits that hit's seed. */
    dotDamageMultiplierByType?: Partial<Record<StatusDamageType, number>>;
    /** Per-projectile DoT seeds retained only for bounded encounter histories. */
    projectileDotDamageMultipliersByType?: readonly Partial<Record<StatusDamageType, number>>[];
}

const projectileDotSeedRowKey = (row: Partial<Record<StatusDamageType, number>>) => {
    let key = "";
    for (const type of PROJECTILE_DOT_DAMAGE_KEY_ORDER) {
        if (!Object.prototype.propertyIsEnumerable.call(row, type)) continue;
        if (key) key += ",";
        key += `${type}:${finiteNonNegative(row[type] ?? 0)}`;
    }
    return key;
};

const canonicalizeProjectileDotSeeds = (
    rows: readonly Partial<Record<StatusDamageType, number>>[],
) => rows
    .map((row) => ({ row, key: projectileDotSeedRowKey(row) }))
    .sort((left, right) => left.key.localeCompare(right.key))
    .map(({ row }) => row);

function mergeAttackDamageMultiplierOutcomes(
    outcomes: readonly AttackDamageMultiplierOutcome[],
    maxOutcomes = 4096,
): AttackDamageMultiplierOutcome[] | null {
    const merged = new Map<string, AttackDamageMultiplierOutcome>();
    for (const outcome of outcomes) {
        if (outcome.probability <= 0) continue;
        const multiplier = Math.max(0, finiteNonNegative(outcome.multiplier));
        const presenceKey = outcome.fractionalProjectilePresence === undefined
            ? "untracked"
            : outcome.fractionalProjectilePresence ? "present" : "absent";
        const dotDamageKey = outcome.dotDamageMultiplierByType
            ? projectileDotSeedRowKey(outcome.dotDamageMultiplierByType)
            : "";
        let projectileDotDamageKey = "";
        const projectileDotRows = outcome.projectileDotDamageMultipliersByType;
        if (projectileDotRows) {
            let firstProjectileDotRow = true;
            for (const row of projectileDotRows) {
                if (!firstProjectileDotRow) projectileDotDamageKey += ";";
                projectileDotDamageKey += projectileDotSeedRowKey(row);
                firstProjectileDotRow = false;
            }
        }
        const key = `${multiplier}|${presenceKey}|${dotDamageKey}|${projectileDotDamageKey}`;
        const current = merged.get(key);
        if (current) current.probability += outcome.probability;
        else merged.set(key, {
            multiplier,
            probability: outcome.probability,
            ...(outcome.fractionalProjectilePresence === undefined
                ? {}
                : { fractionalProjectilePresence: outcome.fractionalProjectilePresence }),
            ...(outcome.dotDamageMultiplierByType
                ? { dotDamageMultiplierByType: { ...outcome.dotDamageMultiplierByType } }
                : {}),
            ...(outcome.projectileDotDamageMultipliersByType
                ? { projectileDotDamageMultipliersByType: outcome.projectileDotDamageMultipliersByType.map((row) => ({ ...row })) }
                : {}),
        });
        if (merged.size > maxOutcomes) return null;
    }
    const result = [...merged.values()];
    let totalProbability = 0;
    for (const outcome of result) totalProbability += outcome.probability;
    if (totalProbability <= 0) return [{ multiplier: 0, probability: 1 }];
    for (const outcome of result) outcome.probability /= totalProbability;
    return result;
}

export function getAttackDamageMultiplierOutcomes(
    expectedProjectiles: number,
    singleProjectileDamageBonus: number,
    projectileOutcomes: readonly HitDamageMultiplierOutcome[],
    maxOutcomes = 4096,
    trackFractionalProjectilePresence = false,
    trackProjectileDotCritStatus = false,
    mergedProjectileCriticalRoll = false,
): AttackDamageMultiplierOutcome[] | null {
    const projectileCount = finiteNonNegative(expectedProjectiles);
    if (projectileCount > 12 || projectileOutcomes.length === 0 || projectileOutcomes.length > 128) return null;
    const singleProjectileScale = 1 + finiteNonNegative(singleProjectileDamageBonus);
    const wholeProjectiles = Math.floor(projectileCount);
    const fractionalProjectile = projectileCount - wholeProjectiles;
    if (mergedProjectileCriticalRoll) {
        const counts = getDiscreteProjectileCountOutcomes(projectileCount);
        const procWeightedCount = counts.reduce((sum, count) =>
            sum + count.probability * count.count * count.count, 0) / Math.max(projectileCount, 1e-12);
        const outcomes: AttackDamageMultiplierOutcome[] = [];
        for (const count of counts) {
            for (const hit of projectileOutcomes) {
                outcomes.push({
                    multiplier: hit.multiplier * (count.count + (count.count > 0 ? singleProjectileDamageBonus : 0)),
                    probability: count.probability * hit.probability,
                    ...(trackFractionalProjectilePresence && fractionalProjectile > 0
                        ? { fractionalProjectilePresence: count.count > wholeProjectiles } : {}),
                    ...(trackProjectileDotCritStatus && hit.dotDamageMultiplierByType
                        ? { dotDamageMultiplierByType: Object.fromEntries(Object.entries(hit.dotDamageMultiplierByType)
                            .map(([type, value]) => [type, value * count.count / Math.max(procWeightedCount, 1e-12)])) }
                        : {}),
                });
            }
        }
        return mergeAttackDamageMultiplierOutcomes(outcomes, maxOutcomes);
    }
    if (wholeProjectiles === 1 && fractionalProjectile <= 1e-12) {
        return mergeAttackDamageMultiplierOutcomes(projectileOutcomes.map((projectile) => ({
            multiplier: projectile.multiplier * singleProjectileScale,
            probability: projectile.probability,
            ...(projectile.dotDamageMultiplierByType
                ? { dotDamageMultiplierByType: projectile.dotDamageMultiplierByType }
                : {}),
            ...(trackProjectileDotCritStatus && projectile.dotDamageMultiplierByType
                ? { projectileDotDamageMultipliersByType: [{ ...projectile.dotDamageMultiplierByType }] }
                : {}),
        })), maxOutcomes);
    }
    let outcomes: AttackDamageMultiplierOutcome[] = [{ multiplier: 0, probability: 1 }];

    const addProjectile = (
        current: readonly AttackDamageMultiplierOutcome[],
        scale: number,
    ): AttackDamageMultiplierOutcome[] | null => mergeAttackDamageMultiplierOutcomes(
        current.flatMap((state) => projectileOutcomes.map((projectile) => ({
            multiplier: state.multiplier + projectile.multiplier * scale,
            probability: state.probability * projectile.probability,
            ...(trackProjectileDotCritStatus && projectile.dotDamageMultiplierByType
                ? {
                    projectileDotDamageMultipliersByType: canonicalizeProjectileDotSeeds([
                        ...(state.projectileDotDamageMultipliersByType ?? []),
                        projectile.dotDamageMultiplierByType,
                    ]),
                }
                : {}),
        }))),
        maxOutcomes,
    );

    for (let index = 0; index < wholeProjectiles; index++) {
        const next = addProjectile(outcomes, index === 0 ? singleProjectileScale : 1);
        if (!next) return null;
        outcomes = next;
    }
    if (fractionalProjectile <= 1e-12) return outcomes;

    const projectileScale = wholeProjectiles === 0 ? singleProjectileScale : 1;
    const withFractionalProjectile = addProjectile(outcomes, projectileScale);
    if (!withFractionalProjectile) return null;
    const fractionalOutcomes = mergeAttackDamageMultiplierOutcomes([
        ...outcomes.map((outcome) => ({
            multiplier: outcome.multiplier,
            probability: outcome.probability * (1 - fractionalProjectile),
            ...(trackFractionalProjectilePresence ? { fractionalProjectilePresence: false } : {}),
            ...(outcome.projectileDotDamageMultipliersByType
                ? { projectileDotDamageMultipliersByType: outcome.projectileDotDamageMultipliersByType }
                : {}),
        })),
        ...withFractionalProjectile.map((outcome) => ({
            multiplier: outcome.multiplier,
            probability: outcome.probability * fractionalProjectile,
            ...(trackFractionalProjectilePresence ? { fractionalProjectilePresence: true } : {}),
            ...(outcome.projectileDotDamageMultipliersByType
                ? { projectileDotDamageMultipliersByType: outcome.projectileDotDamageMultipliersByType }
                : {}),
        })),
    ], maxOutcomes);
    return fractionalOutcomes;
}

/**
 * Expected direct damage from one attack against the target's *initial* pools.
 * Damage types are independent: Overguard receives the full bundle while present;
 * otherwise Toxin/True can route to Health while other types hit Shields.
 * Excess damage does not spill from an emptied pool during the same attack.
 *
 * This is a single-attack calculation, not a kill-time or shield-gate simulation.
 */
export function calculateDirectDamageToInitialPools(
    input: DirectTargetDamageInput,
): DirectTargetDamageResult {
    const health = finiteNonNegative(input.health);
    const shields = finiteNonNegative(input.shields);
    const overguard = finiteNonNegative(input.overguard);
    const armor = Math.min(STANDARD_ENEMY_ARMOR_CAP, finiteNonNegative(input.armor)) * Math.max(0, finiteNonNegative(input.armorDamageReductionMultiplier ?? 1));
    const projectileCount = finiteNonNegative(input.expectedProjectiles ?? 1);
    const expectedDamageMultiplier = finiteNonNegative(input.expectedDamageMultiplier ?? projectileCount);
    const hitDamageMultiplier = finiteNonNegative(input.expectedHitDamageMultiplier ?? (
        input.critChance !== undefined && input.critMultiplier !== undefined
            ? avgHitDamageMultiplier(
                input.critChance,
                input.critMultiplier,
                input.nonCriticalHitDamageProcs,
                input.hitLocation,
                input.critTierEnhancementChance,
            )
            : 1
    ));
    const hitDamageMultiplierOutcomes = input.hitDamageMultiplierOutcomes ?? (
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
    const damageRampMultiplier = finiteNonNegative(
        input.damageRampMultiplier ?? getInitialDamageRampMultiplier(input.damageRampRule),
    );
    const factionMultiplier = Math.max(0, 1 + finiteSigned(input.factionDamageBonus ?? 0));
    const viralMultiplier = Math.max(0, 1 + finiteSigned(input.viralHealthDamageBonus ?? 0));
    const magneticMultiplier = Math.max(0, 1 + finiteSigned(input.magneticDefenseDamageBonus ?? 0));
    const healthArmorMultiplier = enemyArmorDamageMultiplier(armor);
    const uncappedDamageByPool: Record<TargetDamagePool, number> = {
        overguard: 0,
        shields: 0,
        health: 0,
    };

    for (const type of DAMAGE_TYPES) {
        const baseDamage = finiteNonNegative(input.damageByType[type] ?? 0) * damageRampMultiplier;
        if (baseDamage <= 0) continue;
        const factionTypeMultiplier = type === "true"
            ? 1
            : Math.max(0, 1 + factionDamageTypeModifier(input.faction, type));

        if (overguard > 0) {
            const overguardTypeMultiplier = type === "void" ? 1.5 : 1;
            uncappedDamageByPool.overguard += baseDamage * overguardTypeMultiplier * factionTypeMultiplier *
                magneticMultiplier * factionMultiplier;
            continue;
        }

        const bypassesShields = type === "true" || (type === "toxin" && input.toxinBypassesShields !== false);
        if (shields > 0 && !bypassesShields) {
            // Current faction vulnerabilities are independent of defense pool.
            // Magnetic status adds a separate Shield/Overguard multiplier.
            uncappedDamageByPool.shields += baseDamage * factionTypeMultiplier * magneticMultiplier * factionMultiplier;
            continue;
        }

        const healthDamageBeforeCrit = baseDamage * factionTypeMultiplier * viralMultiplier;
        const healthDamageAfterArmor = type === "true"
            ? healthDamageBeforeCrit
            : armor > 0
                ? Math.max(1, healthDamageBeforeCrit * healthArmorMultiplier)
                : healthDamageBeforeCrit;
        uncappedDamageByPool.health += healthDamageAfterArmor * factionMultiplier;
    }

    const damagePerProjectileByPool = { ...uncappedDamageByPool };
    const singleProjectileDamageBonus = finiteNonNegative(input.singleProjectileDamageBonus ?? 0);
    let maximumHitDamageMultiplier = 0;
    if (hitDamageMultiplierOutcomes) {
        for (const outcome of hitDamageMultiplierOutcomes) {
            maximumHitDamageMultiplier = Math.max(
                maximumHitDamageMultiplier,
                finiteNonNegative(outcome.multiplier),
            );
        }
    }
    const maximumAttackMultiplier = hitDamageMultiplierOutcomes && projectileCount > 0
        ? (Math.ceil(projectileCount) + singleProjectileDamageBonus) * maximumHitDamageMultiplier
        : 0;
    const anySupportedPoolCapCanTrigger =
        (overguard > 0 && damagePerProjectileByPool.overguard > 0 &&
            overguard <= damagePerProjectileByPool.overguard * maximumAttackMultiplier + 1e-9) ||
        (shields > 0 && damagePerProjectileByPool.shields > 0 &&
            shields <= damagePerProjectileByPool.shields * maximumAttackMultiplier + 1e-9) ||
        (health > 0 && damagePerProjectileByPool.health > 0 &&
            health <= damagePerProjectileByPool.health * maximumAttackMultiplier + 1e-9);
    const exactOutcomeSupported = hitDamageMultiplierOutcomes !== null &&
        Math.abs(expectedDamageMultiplier - projectileCount) <= 1e-9 &&
        !(projectileCount <= 0 && singleProjectileDamageBonus > 0);
    const shouldEnumeratePoolOutcomes = input.includePoolDamageOutcomes === true;
    const attackOutcomes = input.precomputedAttackDamageMultiplierOutcomes !== undefined
        ? input.precomputedAttackDamageMultiplierOutcomes
        : exactOutcomeSupported && (anySupportedPoolCapCanTrigger || shouldEnumeratePoolOutcomes)
            ? getAttackDamageMultiplierOutcomes(
                projectileCount,
                singleProjectileDamageBonus,
                hitDamageMultiplierOutcomes,
                shouldEnumeratePoolOutcomes ? MAX_ENCOUNTER_ATTACK_DAMAGE_OUTCOMES : 4096,
                input.trackFractionalProjectilePresence === true,
                input.trackProjectileDotCritStatus === true,
                input.mergedProjectileCriticalRoll === true,
            )
            : null;
    const damageByPool = zeroPools();
    const poolBreakProbability = zeroPools();
    if (attackOutcomes) {
        for (const pool of TARGET_POOLS) uncappedDamageByPool[pool] = 0;
        for (const outcome of attackOutcomes) {
            for (const pool of TARGET_POOLS) {
                const rawDamage = damagePerProjectileByPool[pool] * outcome.multiplier;
                uncappedDamageByPool[pool] += rawDamage * outcome.probability;
                damageByPool[pool] += Math.min(
                    pool === "overguard" ? overguard : pool === "shields" ? shields : health,
                    rawDamage,
                ) * outcome.probability;
                const remainingPool = pool === "overguard" ? overguard : pool === "shields" ? shields : health;
                if (remainingPool > 0 && rawDamage + 1e-9 >= remainingPool) {
                    poolBreakProbability[pool] += outcome.probability;
                }
            }
        }
    } else {
        // Some source-verified mods add damage to one projectile rather than every
        // multishot projectile. Keep that one-hit contribution separate from the
        // ordinary attack multiplier, then apply the same crit/ramp/target rules.
        const expectedScale = (
            expectedDamageMultiplier + finiteNonNegative(input.singleProjectileDamageBonus ?? 0)
        ) * hitDamageMultiplier;
        for (const pool of TARGET_POOLS) {
            uncappedDamageByPool[pool] = damagePerProjectileByPool[pool] * expectedScale;
            const remainingPool = pool === "overguard" ? overguard : pool === "shields" ? shields : health;
            damageByPool[pool] = Math.min(remainingPool, uncappedDamageByPool[pool]);
            poolBreakProbability[pool] = remainingPool > 0 && uncappedDamageByPool[pool] + 1e-9 >= remainingPool ? 1 : 0;
        }
    }
    const activePool: DirectTargetDamageResult["activePool"] = overguard > 0
        ? "overguard"
        : shields > 0 && uncappedDamageByPool.health > 0
            ? "shields-and-health"
            : shields > 0
                ? "shields"
                : "health";
    const poolDamageOutcomes = shouldEnumeratePoolOutcomes
        ? attackOutcomes
            ? attackOutcomes.map((outcome) => {
                const rawOverguard = damagePerProjectileByPool.overguard * outcome.multiplier;
                const rawShields = damagePerProjectileByPool.shields * outcome.multiplier;
                const rawHealth = damagePerProjectileByPool.health * outcome.multiplier;
                const raw: Record<TargetDamagePool, number> = {
                    overguard: rawOverguard,
                    shields: rawShields,
                    health: rawHealth,
                };
                return {
                    probability: outcome.probability,
                    damageByPool: {
                        overguard: rawOverguard < overguard ? rawOverguard : overguard,
                        shields: rawShields < shields ? rawShields : shields,
                        health: rawHealth < health ? rawHealth : health,
                    },
                    uncappedDamageByPool: raw,
                    fractionalProjectilePresence: outcome.fractionalProjectilePresence,
                    dotDamageMultiplierByType: outcome.dotDamageMultiplierByType,
                    projectileDotDamageMultipliersByType: outcome.projectileDotDamageMultipliersByType,
                };
            })
            : [{
                probability: 1,
                damageByPool: { ...damageByPool },
                uncappedDamageByPool: { ...uncappedDamageByPool },
            }]
        : undefined;

    return {
        activePool,
        damageByPool,
        uncappedDamageByPool,
        poolBreakProbability,
        ...(poolDamageOutcomes === undefined ? {} : { poolDamageOutcomes }),
        totalDamage: damageByPool.overguard + damageByPool.shields + damageByPool.health,
    };
}

export interface DirectAttackSequenceInput extends DirectTargetDamageInput {
    /** Hit behavior during the short enemy Shield Gate. Defaults to an ordinary body hit. */
    enemyShieldGateHitMode?: "body" | "weakspot" | "blockedArea";
    /** Source-backed charge time before the first attack, assuming an uncharged start. */
    initialAttackDelaySeconds?: number;
    /** Effective time between repeated attack events. */
    attackIntervalSeconds: number;
    /** Number of attack events available before each reload-like interruption. */
    shotsPerMagazine?: number;
    /** Stop after this many attack events when a selected form has finite separate ammunition. */
    attackCountLimit?: number;
    /** Treat ammunition as infinite, suppress magazine reloads, and ignore first-shot magazine bonuses. */
    infiniteAmmoActive?: boolean;
    /** Multiplicative bonus for the first ammo-consuming shot in every magazine. */
    firstShotMagazineDamageBonus?: number;
    /** Last-shot bonus applied to one hit; divided across the expected projectiles in that attack. */
    lastShotMagazineDamageBonus?: number;
    /** Reload time added after a full magazine, before the next attack interval. */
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
    /** Combo consumption/recovery for repeated selected Heavy Attacks. */
    heavyAttackCombo?: {
        /** Combo points available before the first hit. */
        startingPoints: number;
        /** Combo tier represented by the supplied damage and crit inputs. */
        startingMultiplier: number;
        pointsPerTier: number;
        maxMultiplier: number;
        heavyAttackEfficiency: number;
        /** Initial Combo cap that can be replenished after each Heavy Attack. */
        initialComboPoints: number;
        /** Combo-derived crit chance at the starting tier, including fixed bonuses. */
        startingCritChance: number;
        /** Added crit chance per tier from effects such as Blood Rush. */
        critChancePerTier: number;
        /** Crit multiplier at the starting tier, including fixed target-status bonuses. */
        critDamageMultiplier: number;
        /** Current Wiki rate for spent Initial Combo points. */
        initialComboRegenPerSecond?: number;
    };
}

export interface DirectAttackSequenceResult {
    /** Mean-damage attack events required to deplete all target pools, or null if impossible. */
    attacksToKill: number | null;
    /** Time from encounter start, including any initial charge, to the killing event. */
    timeToKillSeconds: number | null;
    /** Actual pool damage applied over the sequence; excess damage never spills between pools. */
    damageByPool: Record<TargetDamagePool, number>;
    remainingPools: Record<TargetDamagePool, number>;
    /** Permanent base armor remaining after Shattering Impact, before temporary Heat/Corrosive strips. */
    remainingArmorAfterBaseStrip: number;
    /** True when the target survived after a source-defined finite attack capacity was spent. */
    attackCountLimitReached: boolean;
    /** Heavy-attack combo tier at the first event, when combo consumption is modeled. */
    comboMultiplierAtStart?: number;
    /** Heavy-attack combo tier at the killing event, when combo consumption is modeled. */
    comboMultiplierAtKill?: number;
}

/**
 * Resolves repeated mean-damage attacks through Overguard, Shields, and Health.
 * Each attack uses the same clean-target damage and mitigation assumptions, so
 * statuses, armor strip ramp, attenuation, and hit variance do not evolve. It
 * applies one timed enemy Shield Gate after Shields break. It is an ordered
 * direct-hit estimate, not a full combat simulation.
 */
export function simulateDirectAttackSequence(
    input: DirectAttackSequenceInput,
): DirectAttackSequenceResult {
    const initialPools = {
        overguard: finiteNonNegative(input.overguard),
        shields: finiteNonNegative(input.shields),
        health: finiteNonNegative(input.health),
    };
    const remainingPools = { ...initialPools };
    const damageByPool: Record<TargetDamagePool, number> = { overguard: 0, shields: 0, health: 0 };
    const initialArmor = Math.min(STANDARD_ENEMY_ARMOR_CAP, finiteNonNegative(input.armor));
    const armorLevelMultiplier = finiteNonNegative(input.armorLevelMultiplier ?? 1);
    let remainingBaseArmor = finiteNonNegative(input.baseArmorValue ?? initialArmor);
    let armorAfterBaseStrip = initialArmor;
    const attackInterval = finiteNonNegative(input.attackIntervalSeconds);
    const reloadDuration = input.infiniteAmmoActive ? 0 : finiteNonNegative(input.reloadDurationSeconds ?? 0);
    const shotsPerMagazine = input.infiniteAmmoActive
        ? Number.MAX_SAFE_INTEGER
        : Number.isFinite(input.shotsPerMagazine)
            ? Math.max(1, input.shotsPerMagazine ?? 1)
            : Number.MAX_SAFE_INTEGER;
    const maxRampAttacks = 100_000;
    const attackCountLimit = Number.isFinite(input.attackCountLimit)
        ? Math.max(0, Math.floor(input.attackCountLimit ?? 0))
        : maxRampAttacks;
    const maxSimulatedAttacks = Math.min(maxRampAttacks, attackCountLimit);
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
    const attackTimeAt = createAttackEventTimeResolver(attackTiming, input.directHitReloadSpeedRule);

    const firstShotMagazineDamageBonus = input.infiniteAmmoActive
        ? 0
        : finiteNonNegative(input.firstShotMagazineDamageBonus ?? 0);
    const lastShotMagazineDamageBonus = input.infiniteAmmoActive
        ? 0
        : finiteNonNegative(input.lastShotMagazineDamageBonus ?? 0);
    if (
        input.damageRampRule ||
        input.autoSpoolShotSequenceRule ||
        input.heavyAttackCombo ||
        input.directHitReloadSpeedRule ||
        firstShotMagazineDamageBonus > 0 ||
        lastShotMagazineDamageBonus > 0 ||
        finiteNonNegative(input.shatteringImpactBaseArmorPerHit ?? 0) > 0 ||
        Number.isFinite(input.attackCountLimit)
    ) {
        const damageByPool = zeroPools();
        const combo = input.heavyAttackCombo;
        let rampMultiplier = input.damageRampRule ? getInitialDamageRampMultiplier(input.damageRampRule) : 1;
        let comboPoints = finiteNonNegative(combo?.startingPoints ?? 0);
        let previousAttackTime: number | null = null;
        let attacks = 0;
        let enemyShieldGateUntil = Number.NEGATIVE_INFINITY;
        const enemyShieldGateHitMode = input.enemyShieldGateHitMode ?? "body";
        let comboMultiplierAtStart: number | undefined;
        let comboMultiplierAtKill: number | undefined;
        for (let index = 0; index < maxSimulatedAttacks; index++) {
            const attackTime = attackTimeAt(index);
            if (!Number.isFinite(attackTime) || (index > 0 && attackInterval <= 0)) break;
            if (previousAttackTime !== null) {
                const gap = Math.max(0, attackTime - previousAttackTime);
                if (combo && comboPoints < finiteNonNegative(combo.initialComboPoints)) {
                    const regenRate = Number.isFinite(combo.initialComboRegenPerSecond)
                        ? Math.max(0, combo.initialComboRegenPerSecond ?? 0)
                        : INITIAL_COMBO_REGEN_POINTS_PER_SECOND;
                    comboPoints = Math.min(
                        finiteNonNegative(combo.initialComboPoints),
                        comboPoints + regenRate * gap,
                    );
                }
                if (input.damageRampRule) {
                    const magazinePosition = getMagazineAttackPosition(index, shotsPerMagazine);
                    if (magazinePosition.attackIndexInMagazine === 0) {
                        const actualReloadDuration = getReloadDurationAfterHit(
                            index - 1, previousAttackTime, attackTiming, input.directHitReloadSpeedRule,
                        );
                        rampMultiplier = advanceDamageRampMultiplier(
                            input.damageRampRule,
                            rampMultiplier,
                            actualReloadDuration,
                            false,
                        );
                        rampMultiplier = advanceDamageRampMultiplier(
                            input.damageRampRule,
                            rampMultiplier,
                            Math.max(0, gap - actualReloadDuration),
                            true,
                        );
                    } else {
                        rampMultiplier = advanceDamageRampMultiplier(input.damageRampRule, rampMultiplier, gap, true);
                    }
                }
            }
            previousAttackTime = attackTime;
            const magazinePosition = getMagazineAttackPosition(index, shotsPerMagazine);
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
            let currentComboMultiplier = combo?.startingMultiplier ?? 1;
            let expectedHitDamageMultiplier = input.expectedHitDamageMultiplier;
            let damageByType = input.damageByType;
            if (combo) {
                currentComboMultiplier = Math.min(
                    Math.max(1, combo.maxMultiplier),
                    1 + Math.floor(comboPoints / Math.max(1, combo.pointsPerTier)),
                );
                if (index === 0) comboMultiplierAtStart = currentComboMultiplier;
                const channelScale = currentComboMultiplier / Math.max(1, combo.startingMultiplier);
                if (Math.abs(channelScale - 1) > Number.EPSILON) {
                    damageByType = Object.fromEntries(
                        Object.entries(input.damageByType).map(([type, amount]) => [type, finiteNonNegative(amount) * channelScale]),
                    ) as Partial<Record<DamageType, number>>;
                }
                const startingTier = Math.max(1, combo.startingMultiplier);
                const baseCritChance = combo.startingCritChance - (startingTier - 1) * combo.critChancePerTier;
                const currentCritChance = Math.max(
                    0,
                    baseCritChance + (currentComboMultiplier - 1) * combo.critChancePerTier,
                );
                expectedHitDamageMultiplier = avgHitDamageMultiplier(
                    currentCritChance,
                    combo.critDamageMultiplier,
                    input.nonCriticalHitDamageProcs,
                    input.hitLocation,
                    input.critTierEnhancementChance,
                );
            }
            const result = calculateDirectDamageToInitialPools({
                ...input,
                armor: armorAfterBaseStrip,
                damageByType,
                expectedProjectiles: attackExpectedProjectiles,
                expectedDamageMultiplier: attackExpectedDamageMultiplier,
                expectedHitDamageMultiplier,
                damageRampMultiplier: rampMultiplier *
                    (magazinePosition.attackIndexInMagazine === 0 ? 1 + firstShotMagazineDamageBonus : 1) *
                    (magazinePosition.attackIndexInMagazine === magazinePosition.attacksInMagazine - 1
                        ? 1 + lastShotMagazineDamageBonus / Math.max(1, attackExpectedDamageMultiplier)
                        : 1),
                health: remainingPools.health,
                shields: remainingPools.shields,
                overguard: remainingPools.overguard,
            });
            const poolsBeforeAttack = { ...remainingPools };
            const gateActive = isAfterEncounterTime(enemyShieldGateUntil, attackTime);
            const gatedHealthMultiplier = !gateActive || enemyShieldGateHitMode === "weakspot"
                ? 1
                : enemyShieldGateHitMode === "blockedArea"
                    ? 0
                    : ENEMY_SHIELD_GATE_BODY_DAMAGE_MULTIPLIER;
            const appliedDirectDamage = {
                ...result.damageByPool,
                health: Math.min(
                    remainingPools.health,
                    result.uncappedDamageByPool.health * gatedHealthMultiplier,
                ),
            };
            addPools(damageByPool, appliedDirectDamage);
            subtractPools(remainingPools, appliedDirectDamage);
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
            if (poolsBeforeAttack.shields > 0 && remainingPools.shields <= Number.EPSILON) {
                enemyShieldGateUntil = attackTime + ENEMY_SHIELD_GATE_DURATION_SECONDS;
            }
            attacks++;
            if (combo) {
                comboMultiplierAtKill = currentComboMultiplier;
                comboPoints = getHeavyAttackRetainedComboPoints(comboPoints, combo.heavyAttackEfficiency);
            }
            if (isEncounterTargetDefeated(initialPools.health, remainingPools)) {
                return {
                    attacksToKill: attacks,
                    timeToKillSeconds: attackTime,
                    damageByPool,
                    remainingPools,
                    remainingArmorAfterBaseStrip: armorAfterBaseStrip,
                    attackCountLimitReached: false,
                    ...(comboMultiplierAtStart === undefined ? {} : { comboMultiplierAtStart }),
                    ...(comboMultiplierAtKill === undefined ? {} : { comboMultiplierAtKill }),
                };
            }
            if (sumPools(result.damageByPool) <= 0) break;
        }
        return {
            attacksToKill: null,
            timeToKillSeconds: null,
            damageByPool,
            remainingPools,
            remainingArmorAfterBaseStrip: armorAfterBaseStrip,
            attackCountLimitReached: Number.isFinite(input.attackCountLimit) &&
                attacks >= maxSimulatedAttacks &&
                attackCountLimit < maxRampAttacks,
            ...(comboMultiplierAtStart === undefined ? {} : { comboMultiplierAtStart }),
            ...(comboMultiplierAtKill === undefined ? {} : { comboMultiplierAtKill }),
        };
    }

    const phaseDamage = (overguard: number, shields: number): Record<TargetDamagePool, number> =>
        calculateDirectDamageToInitialPools({
            ...input,
            health: 1,
            shields,
            overguard,
        }).uncappedDamageByPool;
    const againstOverguard = phaseDamage(1, 0);
    const againstShields = phaseDamage(0, 1);
    const againstHealth = phaseDamage(0, 0);
    let attacks = 0;
    let killed = initialPools.overguard + initialPools.shields + initialPools.health <= 0;

    const requiredAttacks = (pool: number, damagePerAttack: number): number => {
        if (pool <= 0) return 0;
        if (damagePerAttack <= 0) return Number.POSITIVE_INFINITY;
        const quotient = pool / damagePerAttack;
        if (!Number.isFinite(quotient) || quotient > Number.MAX_SAFE_INTEGER) return Number.POSITIVE_INFINITY;
        return Math.max(1, Math.ceil(quotient - Number.EPSILON * Math.max(1, quotient) * 4));
    };
    const applyPhase = (
        phaseAttacks: number,
        perAttack: Record<TargetDamagePool, number>,
    ) => {
        for (const pool of TARGET_POOLS) {
            const applied = Math.min(remainingPools[pool], perAttack[pool] * phaseAttacks);
            remainingPools[pool] = Math.max(0, remainingPools[pool] - applied);
            damageByPool[pool] += applied;
        }
        attacks += phaseAttacks;
    };

    if (remainingPools.overguard > 0) {
        const clearAttacks = requiredAttacks(remainingPools.overguard, againstOverguard.overguard);
        if (!Number.isFinite(clearAttacks)) return sequenceResult(null);
        applyPhase(clearAttacks, { ...againstOverguard, shields: 0, health: 0 });
    }

    if (remainingPools.health > 0 && remainingPools.shields > 0) {
        const clearShieldAttacks = requiredAttacks(remainingPools.shields, againstShields.shields);
        const killHealthAttacks = requiredAttacks(remainingPools.health, againstShields.health);
        if (!Number.isFinite(clearShieldAttacks) && !Number.isFinite(killHealthAttacks)) return sequenceResult(null);

        if (killHealthAttacks <= clearShieldAttacks) {
            applyPhase(killHealthAttacks, againstShields);
            killed = true;
        } else {
            applyPhase(clearShieldAttacks, { ...againstShields, overguard: 0 });
        }
    }

    if (!killed && remainingPools.health <= 0 && remainingPools.shields > 0) {
        const clearShieldAttacks = requiredAttacks(remainingPools.shields, againstShields.shields);
        if (!Number.isFinite(clearShieldAttacks)) return sequenceResult(null);
        applyPhase(clearShieldAttacks, { ...againstShields, overguard: 0, health: 0 });
    }

    if (!killed && remainingPools.health > 0) {
        if (initialPools.shields > 0 && input.enemyShieldGateHitMode !== "weakspot" && attacks > 0) {
            const lastAttackTime = attackEventTime(attacks - 1, {
                initialAttackDelaySeconds: input.initialAttackDelaySeconds,
                attackIntervalSeconds: attackInterval,
                shotsPerMagazine,
                reloadDurationSeconds: reloadDuration,
                burstCount: input.burstCount,
                burstDelaySeconds: input.burstDelaySeconds,
                burstCycleRate: input.burstCycleRate,
                autoSpoolCadenceRule: input.autoSpoolCadenceRule,
            });
            const gateEndTime = lastAttackTime + ENEMY_SHIELD_GATE_DURATION_SECONDS;
            const gateDamageMultiplier = input.enemyShieldGateHitMode === "blockedArea"
                ? 0
                : ENEMY_SHIELD_GATE_BODY_DAMAGE_MULTIPLIER;
            while (remainingPools.health > 0) {
                if (attackInterval <= 0) return sequenceResult(null);
                const attackTime = attackEventTime(attacks, {
                    initialAttackDelaySeconds: input.initialAttackDelaySeconds,
                    attackIntervalSeconds: attackInterval,
                    shotsPerMagazine,
                    reloadDurationSeconds: reloadDuration,
                    burstCount: input.burstCount,
                    burstDelaySeconds: input.burstDelaySeconds,
                    burstCycleRate: input.burstCycleRate,
                    autoSpoolCadenceRule: input.autoSpoolCadenceRule,
                });
                if (!Number.isFinite(attackTime) || !isAfterEncounterTime(gateEndTime, attackTime)) break;
                const appliedHealthDamage = Math.min(
                    remainingPools.health,
                    againstHealth.health * gateDamageMultiplier,
                );
                remainingPools.health -= appliedHealthDamage;
                damageByPool.health += appliedHealthDamage;
                attacks++;
            }
        }
        if (remainingPools.health <= Number.EPSILON) killed = true;
    }

    if (!killed && remainingPools.health > 0) {
        const clearHealthAttacks = requiredAttacks(remainingPools.health, againstHealth.health);
        if (!Number.isFinite(clearHealthAttacks)) return sequenceResult(null);
        applyPhase(clearHealthAttacks, { ...againstHealth, overguard: 0, shields: 0 });
        killed = true;
    }

    killed ||= remainingPools.overguard + remainingPools.shields + remainingPools.health <= 0;
    return sequenceResult(killed ? attacks : null);

    function sequenceResult(attacksToKill: number | null): DirectAttackSequenceResult {
        if (attacksToKill !== null && !Number.isSafeInteger(attacksToKill)) attacksToKill = null;
        const timeToKillSeconds = attacksToKill === null
            ? null
            : attacksToKill <= 0
                ? 0
                : attackEventTime(attacksToKill - 1, {
                    initialAttackDelaySeconds: input.initialAttackDelaySeconds,
                    attackIntervalSeconds: attackInterval,
                    shotsPerMagazine,
                    reloadDurationSeconds: reloadDuration,
                    burstCount: input.burstCount,
                    burstDelaySeconds: input.burstDelaySeconds,
                    burstCycleRate: input.burstCycleRate,
                    autoSpoolCadenceRule: input.autoSpoolCadenceRule,
                });
        return {
            attacksToKill,
            timeToKillSeconds: Number.isFinite(timeToKillSeconds) ? timeToKillSeconds : null,
            damageByPool: { ...damageByPool },
            remainingPools: { ...remainingPools },
            remainingArmorAfterBaseStrip: armorAfterBaseStrip,
            attackCountLimitReached: attacksToKill === null &&
                Number.isFinite(input.attackCountLimit) &&
                attacks >= maxSimulatedAttacks &&
                attackCountLimit < maxRampAttacks,
        };
    }
}
