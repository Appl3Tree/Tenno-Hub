import type { WeaponEntry, WeaponAttack } from "../catalog/weaponCatalog";
import type { ConditionalTrigger, ModEntry, ModEffect } from "../catalog/modCatalog";
import {
    emptyEffect,
    getUnmodeledScoringEffectLines,
    isAcidShellsBurstContextSupported,
    isCombustionBeamBurstContextSupported,
    isThermomagneticShellsBurstContextSupported,
} from "../catalog/modEffectUtils";
import type { ArcaneEntry } from "../catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "./arcaneEffects";
import {
    calculateBuild,
    calculateBuildForExpectedEncounter,
    calculateMeleeAverageDps,
    avgHitDamageMultiplier,
    estimateDeterministicKillStackCount,
    DEFAULT_CONDITIONAL_STATE,
    withoutBurstOnlyConditionalAssumptions,
    type ConditionalState,
    type HitLocationDamageProfile,
    type MeleeAverageDpsParameters,
} from "./damageCalc";
import {
    DAMAGE_TYPES,
    STATUS_EFFECT_RULES,
    gasCloudOuterAnnulusCoverage,
    normalizeElectricGasNeighborCounts,
    enemyArmorDamageMultiplier,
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
import type {
    OptimizeGoal,
    OptimizeResult,
    OptimizerOptions,
    TargetProfileOverride,
} from "./optimizerTargetProfiles";
import {
    FIXED_WINDOW_DPS_SECONDS,
    expectedStacksAffectingTarget,
    getOptimizerScoringTargetContext,
    getTargetProfileAssumptions,
    isFiniteEncounterGoal,
    isFiniteWindowDpsGoal,
    makeWeaponForAttack,
    normalizeAcidShellsAverageDistanceMeters,
    normalizeAcidShellsEnemyCount,
    normalizeArcaneEffect,
    normalizeCombustionBeamAverageDistanceMeters,
    normalizeCombustionBeamEnemyCount,
    normalizeNearbyEnemyCount,
    normalizeSwipeTargetCount,
    normalizeThermomagneticShellsAverageDistanceMeters,
    normalizeThermomagneticShellsEnemyCount,
    normalizeVulcanBlitzAverageDistanceMeters,
    normalizeVulcanBlitzEnemyCount,
    poissonExpectedCountModuloCap,
    poissonProbabilityAtLeast,
    singleTargetProfileForFixedWindow,
    swipeAdditionalTargetDamageFactor,
} from "./optimizerTargetProfiles";

export function resultUsesAnyNonMaxed(result: OptimizeResult): boolean {
    if (result.exilusMod && result.exilusRank < result.exilusMod.fusionLimit) return true;
    return result.slots.some((mod, index) => !!mod && (result.slotRanks[index] ?? mod.fusionLimit) < mod.fusionLimit);
}

export function scoreOptimizeResult(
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

interface OptimizerEffectScore {
    score: number;
    primaryScore: number;
    killCadenceScore: number;
    poolTotal: number;
}

export function scoreEffectsCore(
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

export function scoreEffects(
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

export function scoreSlots(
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

export function expectedEncounterScoreForEffects(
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

// ── Arcane optimization ───────────────────────────────────────────────────────

export function optimizeArcaneSlot(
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
