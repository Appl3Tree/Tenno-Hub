import type { WeaponAttackDamageFalloff, WeaponEntry } from "../catalog/weaponCatalog";
import type { ModEffect, NonCriticalHitDamageProc } from "../catalog/modCatalog";
import {
    STATUS_EFFECT_RULES,
    countStatusDamageTicks,
    type DamageType,
    type StatusDamageType,
} from "./damageRuleset";
import type {
    AttackDamageFalloffResult,
    DamageKey,
    HitDamageMultiplierOutcome,
    HitDamageMultiplierOutcomeWithDotCrit,
    HitLocationDamageProfile,
    MeleeAverageDpsParameters,
    MeleeAverageDpsResult,
    ModdedWeaponStats,
} from "./damageCalcTypes";
import {
    COMBINED_ELEMENTS,
    DAMAGE_KEYS,
    DOT_STATUS_DAMAGE_KEY_ORDER,
    MAX_EXACT_NONCRITICAL_PROC_OUTCOMES,
    SEMI_AUTOMATIC_FIRE_RATE_CAP,
    getModdedBurstTiming,
} from "./damageCalcTypes";

function isSemiAutomaticTrigger(trigger: string): boolean {
    return /^(?:semi|semi[- ]?auto)$/i.test(trigger.trim());
}

export function isBowWeapon(weapon: WeaponEntry): boolean {
    return weapon.weaponType.trim().toLowerCase() === "bow";
}

export function moddedChargeTimeSeconds(weapon: WeaponEntry, rateBonus: number, chargeRateBonus = 0): number {
    if (weapon.trigger !== "Charge" || weapon.chargeTime === null || weapon.chargeTime <= 0) return 0;
    const applicableFireRateBonus = weapon.selectedAttackChargeTimeAffectedByFireRate === false ? 0 : rateBonus;
    return weapon.chargeTime / Math.max(0.1, 1 + applicableFireRateBonus + chargeRateBonus);
}

export function effectiveFireRate(
    weapon: WeaponEntry,
    rateBonus: number,
    ammoCostPerShot = weapon.ammoCostPerShot,
    reloadTime = weapon.reloadTime,
    includeBowReload = true,
    chargeRateBonus = 0,
): number {
    const rateScale = 1 + rateBonus;
    const rawFireRate = Math.max(0.05, weapon.fireRate * rateScale);
    if (
        weapon.selectedAttackChargeAmmoPerSecond !== undefined &&
        weapon.selectedAttackChargeAmmoPerSecond > 0 &&
        weapon.selectedAttackChargeDamageBaseAmmoCost !== undefined
    ) {
        const ammoChargeTime = Math.max(0.0001, ammoCostPerShot) / weapon.selectedAttackChargeAmmoPerSecond;
        return 1 / Math.max(1 / rawFireRate, ammoChargeTime);
    }
    const burstTiming = getModdedBurstTiming(weapon, rateBonus);
    if (burstTiming) {
        return burstTiming.burstCount / (
            1 / burstTiming.burstCycleRate + (burstTiming.burstCount - 1) * burstTiming.burstDelaySeconds
        );
    }
    if (isBowWeapon(weapon)) {
        // Bow fire rate is charge time plus the post-shot reload delay.
        // Modes that ignore reload use charge cadence alone.
        const chargeTime = moddedChargeTimeSeconds(weapon, rateBonus, chargeRateBonus);
        const firingCycle = chargeTime + (includeBowReload ? Math.max(0, reloadTime) : 0);
        return firingCycle > 0 ? 1 / Math.max(0.05, firingCycle) : rawFireRate;
    }
    if (weapon.trigger === "Charge" && weapon.chargeTime !== null && weapon.chargeTime > 0) {
        const moddedChargeTime = moddedChargeTimeSeconds(weapon, rateBonus, chargeRateBonus);
        return 1 / (moddedChargeTime + 1 / Math.max(0.0001, rawFireRate));
    }
    // The Wiki caps manual Semi-Auto weapons at 10 trigger pulls per second.
    // Duplex and Held use their modded rate; this assumes perfect input cadence
    // for manual triggers and a fully spooled rate for Auto-Spool weapons.
    if (isSemiAutomaticTrigger(weapon.trigger)) {
        return Math.min(SEMI_AUTOMATIC_FIRE_RATE_CAP, rawFireRate);
    }

    // Auto, Duplex, Held, and Auto-Spool use modded fire rate. Other unmodeled
    // trigger details remain approximations until the catalog carries per-mode mechanics.
    return rawFireRate;
}

export function effectiveBurstFireRate(
    weapon: WeaponEntry,
    rateBonus: number,
    reloadTime: number,
    includeBowReload: boolean,
    effectiveRate: number,
    chargeRateBonus = 0,
): number {
    if (!isBowWeapon(weapon)) return effectiveRate;
    const chargeTime = moddedChargeTimeSeconds(weapon, rateBonus, chargeRateBonus);
    if (chargeTime > 0) return 1 / Math.max(0.05, chargeTime);
    return includeBowReload && reloadTime > 0
        ? 1 / Math.max(0.05, reloadTime)
        : Math.max(0.05, weapon.fireRate * (1 + rateBonus));
}

export function calculateAttackDamageFalloff(
    weapon: WeaponEntry,
    mods: readonly (ModEffect | null)[],
    distanceInput: number | undefined,
    useOverpressuredRoundsBurstSnapshot = false,
): AttackDamageFalloffResult | null {
    const profile = weapon.selectedAttackDamageFalloff;
    const maximumRangeMeters = Number.isFinite(weapon.selectedAttackMaximumRangeMeters)
        ? Math.max(0, weapon.selectedAttackMaximumRangeMeters ?? 0)
        : null;
    const maximumRangeBehavior = weapon.selectedAttackMaximumRangeBehavior ?? null;
    if (!profile && maximumRangeMeters === null) return null;

    const distanceMeters = Number.isFinite(distanceInput)
        ? Math.max(0, distanceInput ?? 0)
        : null;
    const rangeBonus = mods.reduce((sum, effect) => sum + (effect?.rangeBonus ?? 0), 0);
    const projectileSpeedBonus = mods.reduce((sum, effect) => sum + (effect?.projectileSpeedBonus ?? 0), 0);
    const blastRadiusBonus = mods.reduce((sum, effect) => sum + (effect?.blastRadiusBonus ?? 0), 0);
    const overpressuredRoundsFalloffDistanceBonus = useOverpressuredRoundsBurstSnapshot
        ? mods.reduce((sum, effect) => sum + (effect?.overpressuredRoundsFalloffDistanceBonus ?? 0), 0)
        : 0;
    const hasScale = (scale: WeaponAttackDamageFalloff["scaleBy"][number]) =>
        profile?.scaleBy.includes(scale) === true;
    // Range, Projectile Speed, and Blast Radius are independent game stats.
    // Their falloff extensions are multiplied when a profile responds to more
    // than one of them; the Wiki does not document a combined-stat formula.
    const falloffDistanceMultiplier = profile
        ? Math.max(0, 1 + overpressuredRoundsFalloffDistanceBonus) *
            Math.max(0, 1 + (hasScale("weaponRange") ? rangeBonus : 0)) *
            Math.max(0, 1 + (hasScale("projectileSpeed") ? projectileSpeedBonus : 0)) *
            Math.max(0, 1 + (hasScale("blastRadius") ? blastRadiusBonus : 0))
        : 1;
    const startDistanceMeters = profile ? profile.startDistanceMeters * falloffDistanceMultiplier : null;
    const endDistanceMeters = profile ? profile.endDistanceMeters * falloffDistanceMultiplier : null;
    let damageMultiplier = 1;
    if (profile && distanceMeters !== null) {
        if (distanceMeters <= (startDistanceMeters ?? 0)) {
            damageMultiplier = 1;
        } else if ((endDistanceMeters ?? 0) <= (startDistanceMeters ?? 0) || distanceMeters >= (endDistanceMeters ?? 0)) {
            damageMultiplier = profile.minimumDamageMultiplier;
        } else {
            const progress = (distanceMeters - (startDistanceMeters ?? 0)) /
                ((endDistanceMeters ?? 0) - (startDistanceMeters ?? 0));
            damageMultiplier = 1 - progress * (1 - profile.minimumDamageMultiplier);
        }
    }

    const exceedsListedMaximumRange = maximumRangeMeters !== null && distanceMeters !== null &&
        distanceMeters > maximumRangeMeters;
    const isOutOfRangeMiss = maximumRangeBehavior === "hardHitCap" && exceedsListedMaximumRange;
    if (isOutOfRangeMiss) damageMultiplier = 0;

    return {
        distanceMeters,
        damageMultiplier,
        startDistanceMeters,
        endDistanceMeters,
        minimumDamageMultiplier: profile?.minimumDamageMultiplier ?? null,
        falloffDistanceMultiplier,
        maximumRangeMeters,
        maximumRangeBehavior,
        exceedsListedMaximumRange,
        isOutOfRangeMiss,
        sourceUrl: profile?.sourceUrl ?? null,
        maximumRangeSourceUrl: weapon.selectedAttackMaximumRangeSourceUrl ?? null,
    };
}

export function emptyBreakdown(): Record<DamageKey, number> {
    return {
        impact: 0, puncture: 0, slash: 0,
        heat: 0, cold: 0, electricity: 0, toxin: 0,
        blast: 0, radiation: 0, gas: 0, magnetic: 0, viral: 0, corrosive: 0,
        void: 0, tau: 0, true: 0,
    };
}

function normalizeHitDamageMultiplierOutcomes(
    outcomes: readonly HitDamageMultiplierOutcome[],
): HitDamageMultiplierOutcome[] {
    const merged = new Map<string, HitDamageMultiplierOutcome>();
    for (const outcome of outcomes) {
        const multiplier = Math.max(0, Number.isFinite(outcome.multiplier) ? outcome.multiplier : 0);
        const probability = Math.max(0, Number.isFinite(outcome.probability) ? outcome.probability : 0);
        if (probability <= 0) continue;
        const dotDamageMultipliers = outcome.dotDamageMultiplierByType;
        let dotDamageKey = "";
        if (dotDamageMultipliers) {
            for (const type of DOT_STATUS_DAMAGE_KEY_ORDER) {
                if (!Object.prototype.propertyIsEnumerable.call(dotDamageMultipliers, type)) continue;
                if (dotDamageKey) dotDamageKey += ",";
                const value = dotDamageMultipliers[type];
                dotDamageKey += `${type}:${Number.isFinite(value) ? value!.toPrecision(12) : "0"}`;
            }
        }
        const key = `${multiplier.toPrecision(12)}|${dotDamageKey}`;
        const existing = merged.get(key);
        if (existing) existing.probability += probability;
        else merged.set(key, {
            multiplier,
            probability,
            // The normalizer's callers build fresh DoT maps for these rows;
            // retain the owned map instead of cloning it a second time.
            ...(dotDamageMultipliers
                ? { dotDamageMultiplierByType: dotDamageMultipliers }
                : {}),
        });
    }
    const normalized = [...merged.values()];
    let totalProbability = 0;
    for (const outcome of normalized) totalProbability += outcome.probability;
    if (totalProbability <= 0) return [{ multiplier: 1, probability: 1 }];
    for (const outcome of normalized) outcome.probability /= totalProbability;
    return normalized;
}

function getCriticalTierOutcomes(critChance: number, enhancementChance: number): Array<{ tier: number; probability: number }> {
    const chance = Math.max(0, Number.isFinite(critChance) ? critChance : 0);
    const enhancement = Math.max(0, Math.min(1, Number.isFinite(enhancementChance) ? enhancementChance : 0));
    const guaranteedTier = Math.floor(chance);
    const fractionalTierChance = chance - guaranteedTier;
    const baseTiers = fractionalTierChance > 0
        ? [
            { tier: guaranteedTier, probability: 1 - fractionalTierChance },
            { tier: guaranteedTier + 1, probability: fractionalTierChance },
        ]
        : [{ tier: guaranteedTier, probability: 1 }];
    const outcomes: Array<{ tier: number; probability: number }> = [];
    for (const outcome of baseTiers) {
        if (outcome.tier <= 0 || enhancement <= 0) {
            outcomes.push(outcome);
        } else {
            outcomes.push(
                { tier: outcome.tier, probability: outcome.probability * (1 - enhancement) },
                { tier: outcome.tier + 1, probability: outcome.probability * enhancement },
            );
        }
    }
    return outcomes;
}

function getNonCriticalProcOutcomes(
    procs: readonly NonCriticalHitDamageProc[],
): HitDamageMultiplierOutcome[] {
    const meanMultiplier = procs.reduce((multiplier, proc) => {
        const chance = Math.max(0, Math.min(1, Number.isFinite(proc.chance) ? proc.chance : 0));
        const bonus = Math.max(0, Number.isFinite(proc.damageBonus) ? proc.damageBonus : 0);
        return multiplier * (1 + chance * bonus);
    }, 1);
    let outcomes: HitDamageMultiplierOutcome[] = [{ multiplier: 1, probability: 1 }];
    for (const proc of procs) {
        const chance = Math.max(0, Math.min(1, Number.isFinite(proc.chance) ? proc.chance : 0));
        const bonus = Math.max(0, Number.isFinite(proc.damageBonus) ? proc.damageBonus : 0);
        if (chance <= 0 || bonus <= 0) continue;
        const nextOutcomes = normalizeHitDamageMultiplierOutcomes(outcomes.flatMap((outcome) => [
            { multiplier: outcome.multiplier, probability: outcome.probability * (1 - chance) },
            { multiplier: outcome.multiplier * (1 + bonus), probability: outcome.probability * chance },
        ]));
        if (nextOutcomes.length > MAX_EXACT_NONCRITICAL_PROC_OUTCOMES) {
            return [{ multiplier: meanMultiplier, probability: 1 }];
        }
        outcomes = nextOutcomes;
    }
    return outcomes;
}

function getHitDamageOutcomesForCritChance(
    critChance: number,
    critMultiplier: number,
    baseDamageMultiplier: number,
    criticalDamageMultiplier: number,
    nonCriticalProcOutcomes: readonly HitDamageMultiplierOutcome[],
    critTierEnhancementChance: number,
): HitDamageMultiplierOutcomeWithDotCrit[] {
    const critOutcomes = getCriticalTierOutcomes(critChance, critTierEnhancementChance);
    const outcomes: HitDamageMultiplierOutcomeWithDotCrit[] = [];
    for (const crit of critOutcomes) {
        if (crit.tier <= 0) {
            for (const proc of nonCriticalProcOutcomes) {
                outcomes.push({
                    multiplier: baseDamageMultiplier * proc.multiplier,
                    probability: crit.probability * proc.probability,
                    dotCriticalDamageMultiplier: 1,
                });
            }
        } else {
            const critDamage = 1 + crit.tier * (criticalDamageMultiplier * Math.max(0, critMultiplier) - 1);
            outcomes.push({
                multiplier: baseDamageMultiplier * critDamage,
                probability: crit.probability,
                dotCriticalDamageMultiplier: critDamage,
            });
        }
    }
    return outcomes;
}

/**
 * Returns the discrete per-projectile hit multipliers whose weighted mean is
 * `avgHitDamageMultiplier`. Keeping the outcomes lets target-pool threshold
 * calculations average capped damage and break probability instead of
 * comparing one expected hit with a pool boundary.
 */
export function getHitDamageMultiplierOutcomes(
    critChance: number,
    critMult: number,
    nonCriticalHitDamageProcs: readonly NonCriticalHitDamageProc[] = [],
    hitLocation?: HitLocationDamageProfile,
    critTierEnhancementChance = 0,
): HitDamageMultiplierOutcome[] {
    const normalizedCritChance = Math.max(0, Number.isFinite(critChance) ? critChance : 0);
    const normalizedEnhancementChance = Math.max(0, Math.min(1,
        Number.isFinite(critTierEnhancementChance) ? critTierEnhancementChance : 0,
    ));
    const procOutcomes = getNonCriticalProcOutcomes(nonCriticalHitDamageProcs);
    const attachDotDamageMultipliers = (
        outcome: HitDamageMultiplierOutcomeWithDotCrit,
        hitLocationMultiplierForType: (type: StatusDamageType) => number = () => 1,
    ): HitDamageMultiplierOutcome => {
        const { dotCriticalDamageMultiplier, ...hitOutcome } = outcome;
        return {
            ...hitOutcome,
            dotDamageMultiplierByType: {
                slash: dotCriticalDamageMultiplier * hitLocationMultiplierForType("slash"),
                heat: dotCriticalDamageMultiplier * hitLocationMultiplierForType("heat"),
                electricity: dotCriticalDamageMultiplier * hitLocationMultiplierForType("electricity"),
                toxin: dotCriticalDamageMultiplier * hitLocationMultiplierForType("toxin"),
                gas: dotCriticalDamageMultiplier * hitLocationMultiplierForType("gas"),
                blast: dotCriticalDamageMultiplier * hitLocationMultiplierForType("blast"),
            },
        };
    };
    if (!hitLocation) {
        return normalizeHitDamageMultiplierOutcomes(getHitDamageOutcomesForCritChance(
            normalizedCritChance,
            critMult,
            1,
            1,
            procOutcomes,
            normalizedEnhancementChance,
        ).map((outcome) => attachDotDamageMultipliers(outcome)));
    }

    const headshotRate = hitLocation.canHeadshot === false
        ? 0
        : Math.max(0, Math.min(1, Number.isFinite(hitLocation.headshotRate) ? hitLocation.headshotRate ?? 0 : 0));
    const bodyshotDamageBonus = Number.isFinite(hitLocation.bodyshotDamageBonus)
        ? hitLocation.bodyshotDamageBonus ?? 0
        : 0;
    const bodyshotMultiplier = Math.max(0, 1 + bodyshotDamageBonus);
    const headshotMultiplierBonus = Number.isFinite(hitLocation.headshotMultiplierBonus)
        ? hitLocation.headshotMultiplierBonus ?? 0
        : 0;
    const baseHeadshotMultiplier = Math.max(0,
        Number.isFinite(hitLocation.headshotMultiplier) ? hitLocation.headshotMultiplier ?? 1 : 1,
    );
    const weakPointDamageBonus = hitLocation.headIsWeakPoint && Number.isFinite(hitLocation.weakPointDamageBonus)
        ? hitLocation.weakPointDamageBonus ?? 0
        : 0;
    const weakPointCritChanceBonus = hitLocation.headIsWeakPoint && Number.isFinite(hitLocation.weakPointCritChanceBonus)
        ? hitLocation.weakPointCritChanceBonus ?? 0
        : 0;
    const headshotMultiplier = Math.max(0, baseHeadshotMultiplier + 1.5 * weakPointDamageBonus) *
        Math.max(0, 1 + headshotMultiplierBonus);
    const criticalHeadshotMultiplier = Math.max(0,
        Number.isFinite(hitLocation.criticalHeadshotMultiplier) ? hitLocation.criticalHeadshotMultiplier ?? 2 : 2,
    );
    const baseHeadshotCritChance = Math.max(0, normalizedCritChance + weakPointCritChanceBonus);
    const activeCritChanceMultiplier = Math.max(0,
        Number.isFinite(hitLocation.headshotCritChanceMultiplier) ? hitLocation.headshotCritChanceMultiplier ?? 1 : 1,
    );
    const activeShotShare = Math.max(0, Math.min(1,
        Number.isFinite(hitLocation.headshotCritChanceMultiplierActiveShotShare)
            ? hitLocation.headshotCritChanceMultiplierActiveShotShare ?? 1
            : 1,
    ));

    const outcomes: HitDamageMultiplierOutcome[] = [];
    const bodyshotDotMultiplierForType = (type: StatusDamageType) => {
        const bodyshotFactor = Math.max(0, 1 + bodyshotDamageBonus);
        const doubledBodyshotPenalty = type === "slash" || type === "heat" ||
            type === "toxin" || type === "blast";
        return doubledBodyshotPenalty ? bodyshotFactor * bodyshotFactor : bodyshotFactor;
    };
    const headshotDotMultiplier = Math.max(0, baseHeadshotMultiplier) *
        Math.max(0, 1 + headshotMultiplierBonus) *
        (hitLocation.headIsWeakPoint ? Math.max(0, 1 + weakPointDamageBonus) : 1);
    for (const outcome of getHitDamageOutcomesForCritChance(
        normalizedCritChance,
        critMult,
        bodyshotMultiplier,
        1,
        procOutcomes,
        normalizedEnhancementChance,
    )) {
        outcomes.push({
            ...attachDotDamageMultipliers(outcome, bodyshotDotMultiplierForType),
            probability: outcome.probability * (1 - headshotRate),
        });
    }
    const headshotVariants = [
        { critChance: baseHeadshotCritChance, probability: 1 - activeShotShare },
        { critChance: baseHeadshotCritChance * activeCritChanceMultiplier, probability: activeShotShare },
    ];
    for (const variant of headshotVariants) {
        if (variant.probability <= 0 || headshotRate <= 0) continue;
        for (const outcome of getHitDamageOutcomesForCritChance(
            variant.critChance,
            critMult,
            headshotMultiplier,
            criticalHeadshotMultiplier,
            procOutcomes,
            normalizedEnhancementChance,
        )) {
            outcomes.push({
                ...attachDotDamageMultipliers(outcome, () => headshotDotMultiplier),
                probability: outcome.probability * variant.probability * headshotRate,
            });
        }
    }
    return normalizeHitDamageMultiplierOutcomes(outcomes);
}

export function avgCritMultiplier(critChance: number, critMult: number): number {
    if (critChance <= 0) return 1;
    return 1 + critChance * (critMult - 1);
}

/** Expected per-hit multiplier across critical tiers and independent noncritical-hit proc events. */
export function avgHitDamageMultiplier(
    critChance: number,
    critMult: number,
    nonCriticalHitDamageProcs: readonly NonCriticalHitDamageProc[] = [],
    hitLocation?: HitLocationDamageProfile,
    critTierEnhancementChance = 0,
): number {
    const normalizedCritChance = Math.max(0, Number.isFinite(critChance) ? critChance : 0);
    const normalizedEnhancementChance = Math.max(0, Math.min(1,
        Number.isFinite(critTierEnhancementChance) ? critTierEnhancementChance : 0,
    ));
    // Vigilante upgrades a landed Primary crit by one tier. The expected tier
    // increment is weighted by both the set chance and the chance to crit.
    // https://wiki.warframe.com/w/Set_Mod
    // https://wiki.warframe.com/w/Enemy_Body_Parts
    const expectedCritTierForChance = (chance: number) =>
        chance + Math.min(1, chance) * normalizedEnhancementChance;
    const expectedCritTier = expectedCritTierForChance(normalizedCritChance);
    const critDamage = avgCritMultiplier(expectedCritTier, critMult);
    const nonCriticalChance = Math.max(0, 1 - Math.min(1, normalizedCritChance));
    const expectedProcMultiplier = nonCriticalHitDamageProcs.reduce((multiplier, proc) => {
        const chance = Math.max(0, Math.min(1, Number.isFinite(proc.chance) ? proc.chance : 0));
        const bonus = Math.max(0, Number.isFinite(proc.damageBonus) ? proc.damageBonus : 0);
        return multiplier * (1 + chance * bonus);
    }, 1);
    const ordinaryHitMultiplier = critDamage + nonCriticalChance * (expectedProcMultiplier - 1);
    if (!hitLocation) return ordinaryHitMultiplier;

    const headshotRate = hitLocation.canHeadshot === false
        ? 0
        : Math.max(0, Math.min(1, Number.isFinite(hitLocation.headshotRate) ? hitLocation.headshotRate ?? 0 : 0));
    const bodyshotDamageBonus = Number.isFinite(hitLocation.bodyshotDamageBonus)
        ? hitLocation.bodyshotDamageBonus ?? 0
        : 0;
    const headshotMultiplierBonus = Number.isFinite(hitLocation.headshotMultiplierBonus)
        ? hitLocation.headshotMultiplierBonus ?? 0
        : 0;
    const bodyshotMultiplier = Math.max(0, 1 + bodyshotDamageBonus);
    const baseHeadshotMultiplier = Math.max(0, Number.isFinite(hitLocation.headshotMultiplier) ? hitLocation.headshotMultiplier ?? 1 : 1);
    const weakPointDamageBonus = hitLocation.headIsWeakPoint && Number.isFinite(hitLocation.weakPointDamageBonus)
        ? hitLocation.weakPointDamageBonus ?? 0
        : 0;
    const weakPointCritChanceBonus = hitLocation.headIsWeakPoint && Number.isFinite(hitLocation.weakPointCritChanceBonus)
        ? hitLocation.weakPointCritChanceBonus ?? 0
        : 0;
    const headshotMultiplier = Math.max(0, baseHeadshotMultiplier + 1.5 * weakPointDamageBonus) *
        Math.max(0, 1 + headshotMultiplierBonus);
    const criticalHeadshotMultiplier = Math.max(0, Number.isFinite(hitLocation.criticalHeadshotMultiplier)
        ? hitLocation.criticalHeadshotMultiplier ?? 2
        : 2);
    const ordinaryNonCritProcBonus = nonCriticalChance * (expectedProcMultiplier - 1);
    const bodyshotDamage = bodyshotMultiplier * (critDamage + ordinaryNonCritProcBonus);
    const baseHeadshotCritChance = Math.max(0, normalizedCritChance + weakPointCritChanceBonus);
    const activeCritChanceMultiplier = Math.max(0, Number.isFinite(hitLocation.headshotCritChanceMultiplier)
        ? hitLocation.headshotCritChanceMultiplier ?? 1
        : 1);
    const activeShotShare = Math.max(0, Math.min(1, Number.isFinite(hitLocation.headshotCritChanceMultiplierActiveShotShare)
        ? hitLocation.headshotCritChanceMultiplierActiveShotShare ?? 1
        : 1));
    const headshotDamageForCritChance = (chance: number) => {
        const tier = expectedCritTierForChance(chance);
        const headshotCritDamage = 1 + tier * (criticalHeadshotMultiplier * Math.max(0, critMult) - 1);
        const headshotNonCriticalChance = Math.max(0, 1 - Math.min(1, chance));
        const headshotNonCritProcBonus = headshotNonCriticalChance * (expectedProcMultiplier - 1);
        return headshotMultiplier * (headshotCritDamage + headshotNonCritProcBonus);
    };
    const baselineHeadshotDamage = headshotDamageForCritChance(baseHeadshotCritChance);
    const activeHeadshotDamage = headshotDamageForCritChance(baseHeadshotCritChance * activeCritChanceMultiplier);
    const headshotDamage = baselineHeadshotDamage * (1 - activeShotShare) + activeHeadshotDamage * activeShotShare;
    return bodyshotDamage * (1 - headshotRate) + headshotDamage * headshotRate;
}

/**
 * Relative DoT seed multiplier inherited from the hit location that applied
 * each proc. Meticulous Aim's current Wiki notes specify a doubled bodyshot
 * penalty for Slash, Heat, Toxin, and Blast; Electricity and Gas inherit one
 * bodyshot penalty, and headshots do not receive the bodyshot penalty.
 */
export function getHitLocationDotDamageMultiplier(
    critChance: number,
    critMultiplier: number,
    hitLocation?: HitLocationDamageProfile,
    damageType?: DamageType,
    critTierEnhancementChance = 0,
): number {
    if (!hitLocation) return 1;
    // The calculator's DoT seed uses the inducing hit's critical tier, but
    // noncritical direct-hit bonuses are not inherited by status damage.
    const baseline = avgHitDamageMultiplier(critChance, critMultiplier, [], undefined, critTierEnhancementChance);
    if (baseline <= 0) return 0;
    const bodyshotDamageBonus = Number.isFinite(hitLocation.bodyshotDamageBonus)
        ? hitLocation.bodyshotDamageBonus ?? 0
        : 0;
    const bodyshotDamageFactor = Math.max(0, 1 + bodyshotDamageBonus);
    const doubledBodyshotPenalty = damageType === "slash" || damageType === "heat" ||
        damageType === "toxin" || damageType === "blast";
    const dotHitLocation = {
        ...hitLocation,
        bodyshotDamageBonus: doubledBodyshotPenalty
            ? bodyshotDamageFactor * bodyshotDamageFactor - 1
            : bodyshotDamageBonus,
    };
    const headshotRate = hitLocation.canHeadshot === false
        ? 0
        : Math.max(0, Math.min(1, Number.isFinite(hitLocation.headshotRate) ? hitLocation.headshotRate ?? 0 : 0));
    const bodyshotMultiplier = avgHitDamageMultiplier(
        critChance,
        critMultiplier,
        [],
        { ...dotHitLocation, headshotRate: 0, headIsWeakPoint: false, weakPointDamageBonus: 0, weakPointCritChanceBonus: 0 },
        critTierEnhancementChance,
    ) / baseline;
    const headshotMultiplier = avgHitDamageMultiplier(
        critChance,
        critMultiplier,
        [],
        { ...dotHitLocation, headshotRate: 1, weakPointDamageBonus: 0 },
        critTierEnhancementChance,
    ) / baseline;
    // The Wiki DoT rule uses Weak Point Multiplier × (1 + Weak Point Damage Bonus).
    // The direct-hit rule instead adds 1.5× the bonus to a head weakpoint multiplier.
    // https://wiki.warframe.com/w/Damage/Calculation
    const weakPointDotMultiplier = hitLocation.headIsWeakPoint
        ? Math.max(0, 1 + (Number.isFinite(hitLocation.weakPointDamageBonus) ? hitLocation.weakPointDamageBonus ?? 0 : 0))
        : 1;
    return bodyshotMultiplier * (1 - headshotRate) +
        headshotMultiplier * weakPointDotMultiplier * headshotRate;
}

/**
 * Wiki stance-comparison DPS formula using the build's quantized, pre-target hit
 * damage, the stance's direct and forced-Slash combo multipliers, and expected
 * per-hit damage multiplier. Source data is supplied by the stance catalog.
 */
export function calculateMeleeAverageDps(
    stats: Pick<ModdedWeaponStats, "totalDamage" | "critChance" | "critMultiplier" | "fireRate" | "nonCriticalHitDamageProcs" | "slashDotTickDamagePerProc" | "statusDurationMultiplier">,
    parameters: MeleeAverageDpsParameters,
): MeleeAverageDpsResult | null {
    const values = [
        stats.totalDamage,
        stats.critChance,
        stats.critMultiplier,
        stats.fireRate,
        parameters.totalDamageMultiplier,
        parameters.totalSlashProcMultiplier,
        parameters.baseComboLengthSeconds,
        stats.slashDotTickDamagePerProc,
        stats.statusDurationMultiplier,
    ];
    if (
        !values.every(Number.isFinite) ||
        stats.totalDamage < 0 || stats.critChance < 0 || stats.critMultiplier < 0 || stats.fireRate < 0 ||
        stats.slashDotTickDamagePerProc < 0 || stats.statusDurationMultiplier < 0 ||
        parameters.totalDamageMultiplier < 0 || parameters.totalSlashProcMultiplier < 0 ||
        parameters.totalDamageMultiplier + parameters.totalSlashProcMultiplier <= 0 ||
        parameters.baseComboLengthSeconds <= 0
    ) return null;

    const expectedHitDamageMultiplier = avgHitDamageMultiplier(
        stats.critChance,
        stats.critMultiplier,
        stats.nonCriticalHitDamageProcs,
    );
    const directDamage =
        parameters.totalDamageMultiplier * stats.totalDamage * expectedHitDamageMultiplier;
    const slashCoefficient = STATUS_EFFECT_RULES.slash.dotCoefficient ?? 0;
    const baseSlashTickCount = countStatusDamageTicks(
        "slash",
        STATUS_EFFECT_RULES.slash.durationSeconds,
    );
    const slashTickCount = countStatusDamageTicks(
        "slash",
        STATUS_EFFECT_RULES.slash.durationSeconds * stats.statusDurationMultiplier,
    );
    // The Wiki table's forced-Slash multiplier already includes 0.35 damage
    // and the base six ticks. Resolve its equivalent weighted proc hits, then
    // use the calculator's Slash tick seed so elemental/physical mods do not
    // accidentally increase Bleed damage.
    const forcedSlashProcEquivalentHits = slashCoefficient > 0 && baseSlashTickCount > 0
        ? parameters.totalSlashProcMultiplier / (slashCoefficient * baseSlashTickCount)
        : 0;
    const forcedSlashDamage =
        stats.slashDotTickDamagePerProc * forcedSlashProcEquivalentHits * slashTickCount;
    const averageHit = directDamage + forcedSlashDamage;
    return {
        directDamage,
        forcedSlashDamage,
        forcedSlashProcEquivalentHits,
        slashTickCount,
        averageHit,
        averageDps: averageHit * stats.fireRate / parameters.baseComboLengthSeconds,
        expectedHitDamageMultiplier,
    };
}

function collapsePrimaryElements(entries: Array<{ type: DamageKey; value: number; order: number }>) {
    const merged = new Map<DamageKey, { value: number; order: number }>();
    for (const entry of entries) {
        const existing = merged.get(entry.type);
        if (existing) {
            existing.value += entry.value;
            existing.order = Math.min(existing.order, entry.order);
        } else {
            merged.set(entry.type, { value: entry.value, order: entry.order });
        }
    }
    return [...merged.entries()]
        .map(([type, meta]) => ({ type, value: meta.value, order: meta.order }))
        .sort((a, b) => a.order - b.order);
}

export function combineElementQueue(queue: Array<{ type: DamageKey; value: number; order: number }>) {
    const out = emptyBreakdown();
    const collapsed = collapsePrimaryElements(queue);
    let i = 0;
    while (i < collapsed.length) {
        const current = collapsed[i];
        const next = collapsed[i + 1];
        if (next) {
            const combo = COMBINED_ELEMENTS[`${current.type}+${next.type}`];
            if (combo) {
                out[combo] += current.value + next.value;
                i += 2;
                continue;
            }
        }
        out[current.type] += current.value;
        i += 1;
    }
    return out;
}

export function totalDamageOf(breakdown: Record<DamageKey, number>) {
    return DAMAGE_KEYS.reduce((sum, key) => sum + breakdown[key], 0);
}
