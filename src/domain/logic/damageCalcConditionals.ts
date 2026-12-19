import type { WeaponAttackPelletSpreadCone } from "../catalog/weaponCatalog";
import type { ConditionalEffect, ModEffect } from "../catalog/modCatalog";
import type { ConditionalStackEstimationContext, ConditionalState, PelletHitEstimate } from "./damageCalcTypes";

export const AIMING_UPTIME_ASSUMPTION = 0.75;

const ON_KILL_UPTIME_ASSUMPTION = 0.6;

const ON_HEADSHOT_KILL_UPTIME_ASSUMPTION = 0.35;

const ON_HIT_UPTIME_ASSUMPTION = 0.85;

export const HIT_RATE_ASSUMPTION = 0.75;

export function probabilityAtLeastOnePoissonArrival(expectedArrivals: number): number {
    const mean = Math.max(0, expectedArrivals);
    if (mean <= 0) return 0;
    if (mean >= 20) return 1;
    return -Math.expm1(-mean);
}

export function normalizeHitShare(value: number | undefined): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value ?? 0)) : 0;
}

/** Validate a user-entered effective spread range without inferring the augment's unknown numeric value. */
export function normalizeOverpressuredRoundsSpreadSnapshot(
    minimumSpreadDegrees: number | undefined,
    maximumSpreadDegrees: number | undefined,
): Pick<WeaponAttackPelletSpreadCone, "minimumSpreadDegrees" | "maximumSpreadDegrees"> | null {
    if (
        !Number.isFinite(minimumSpreadDegrees) ||
        !Number.isFinite(maximumSpreadDegrees) ||
        (minimumSpreadDegrees ?? 0) <= 0 ||
        (maximumSpreadDegrees ?? 0) < (minimumSpreadDegrees ?? 0) ||
        (maximumSpreadDegrees ?? 181) > 180
    ) return null;
    return {
        minimumSpreadDegrees: minimumSpreadDegrees ?? 0,
        maximumSpreadDegrees: maximumSpreadDegrees ?? 0,
    };
}

/**
 * Estimates centered-target pellet overlap using a deliberately idealized
 * center pellet plus uniform solid-angle sampling for the remaining pellets.
 * This is an experimental planning estimate, not the game's exact shotgun RNG.
 */
export function estimatePelletHits(
    spreadCone: WeaponAttackPelletSpreadCone | undefined,
    pelletCount: number,
    targetRadiusMeters: number | undefined,
    attackDistanceMeters: number | undefined,
): PelletHitEstimate | null {
    if (
        !spreadCone ||
        !Number.isFinite(pelletCount) || pelletCount <= 0 ||
        !Number.isFinite(targetRadiusMeters) || (targetRadiusMeters ?? 0) <= 0 ||
        !Number.isFinite(attackDistanceMeters) || (attackDistanceMeters ?? -1) < 0 ||
        !Number.isFinite(spreadCone.minimumSpreadDegrees) ||
        !Number.isFinite(spreadCone.maximumSpreadDegrees) ||
        spreadCone.minimumSpreadDegrees <= 0 ||
        spreadCone.maximumSpreadDegrees < spreadCone.minimumSpreadDegrees
    ) return null;

    const radius = targetRadiusMeters ?? 0;
    const distance = attackDistanceMeters ?? 0;
    const count = Math.max(0, pelletCount);
    const expectedAtSpread = (spreadDegrees: number) => {
        if (count <= 1 || distance === 0) return count;
        const spreadRadians = spreadDegrees * Math.PI / 180;
        const targetAngleRadians = Math.atan(radius / distance);
        const targetSolidAngle = 1 - Math.cos(Math.min(targetAngleRadians, spreadRadians));
        const coneSolidAngle = 1 - Math.cos(spreadRadians);
        const probability = coneSolidAngle > 0
            ? Math.max(0, Math.min(1, targetSolidAngle / coneSolidAngle))
            : 1;
        return Math.min(count, 1 + Math.max(0, count - 1) * probability);
    };
    const nominalSpreadDegrees = (spreadCone.minimumSpreadDegrees + spreadCone.maximumSpreadDegrees) / 2;
    return {
        pelletsFired: count,
        minimumExpectedHits: expectedAtSpread(spreadCone.maximumSpreadDegrees),
        nominalExpectedHits: expectedAtSpread(nominalSpreadDegrees),
        maximumExpectedHits: expectedAtSpread(spreadCone.minimumSpreadDegrees),
        nominalSpreadDegrees,
        targetRadiusMeters: radius,
        attackDistanceMeters: distance,
    };
}

/** Accuracy changes alter pellet spread, which this experimental estimator does not model. */
export function hasAccuracyAffectingPelletEffect(effects: readonly (ModEffect | null | undefined)[]): boolean {
    return effects.some((effect) =>
        Math.abs(effect?.accuracyBonus ?? 0) > 1e-9 ||
        effect?.conditionalEffects?.some((conditional) => Math.abs(conditional.stats.accuracyBonus ?? 0) > 1e-9),
    );
}

export const MAX_STRAIN_INFECTION_CYSTS = 8;

export function normalizeStrainInfectionCystCount(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_STRAIN_INFECTION_CYSTS, Math.floor(value ?? 0)))
        : 0;
}

export function normalizeDreadfulKillshotCurrentHealth(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.floor(value ?? 0))
        : 0;
}

export const MAX_NECROPHAGIC_VIGOR_HEALTH_DRAIN = 720;

export function normalizeNecrophagicVigorHealthDrained(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_NECROPHAGIC_VIGOR_HEALTH_DRAIN, Math.floor(value ?? 0)))
        : 0;
}

/** Converts the selected rank and prior-reload health drain into the shared CC/CD snapshot, capped at +360%. */
export function necrophagicVigorBonusFromHealthDrained(
    per20HealthBonus: number,
    healthDrained: number | undefined,
): number {
    if (!Number.isFinite(per20HealthBonus) || per20HealthBonus <= 0) return 0;
    const healthSteps = Math.floor(normalizeNecrophagicVigorHealthDrained(healthDrained) / 20);
    return Math.min(3.6, healthSteps * per20HealthBonus);
}

export function normalizeDeadlyManeuversShotsRemaining(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(2, Math.floor(value ?? 0)))
        : 0;
}

export const MAX_CRITICAL_PRECISION_HEADSHOT_PROJECTILES = 200;

export function normalizeCriticalPrecisionHeadshotProjectiles(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_CRITICAL_PRECISION_HEADSHOT_PROJECTILES, Math.floor(value ?? 0)))
        : 0;
}

export const MAX_CRITICAL_MUTATION_PRIOR_KILLS = 60;

export function normalizeCriticalMutationPriorKills(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_CRITICAL_MUTATION_PRIOR_KILLS, Math.floor(value ?? 0)))
        : 0;
}

export const MAX_FLUX_OVERDRIVE_OSCILLATING_STATUS_CHANCE_PERCENT = 100.8;

export function normalizeFluxOverdriveOscillatingStatusChancePercent(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_FLUX_OVERDRIVE_OSCILLATING_STATUS_CHANCE_PERCENT, value ?? 0))
        : 0;
}

export const MAX_ENERGY_CHANNEL_ENERGY_SPENT = 100;

export function normalizeEnergyChannelEnergySpent(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_ENERGY_CHANNEL_ENERGY_SPENT, value ?? 0))
        : 0;
}

/** Raw rank-scaled bonus for one assumed next melee hit, before target mitigation. */
export function calculateEnergyChannelNextHitBonusDamage(
    bonusDamagePerEnergy: number,
    maximumBonusDamage: number,
    energySpent: number | undefined,
): number {
    if (!Number.isFinite(bonusDamagePerEnergy) || bonusDamagePerEnergy <= 0 ||
        !Number.isFinite(maximumBonusDamage) || maximumBonusDamage <= 0) return 0;
    return Math.min(
        normalizeEnergyChannelEnergySpent(energySpent) * bonusDamagePerEnergy,
        maximumBonusDamage,
    );
}

/** Keep the user-supplied blocked hit finite and nonnegative without inventing a gameplay cap. */
export function normalizeAvengingTruthIncomingDamageBlocked(value: number | undefined): number {
    return Number.isFinite(value) ? Math.max(0, value ?? 0) : 0;
}

/** Separate raw stored damage; damage-type, elemental, combo, and target mitigation steps are intentionally omitted. */
export function calculateAvengingTruthStoredDamage(
    damageAbsorptionFraction: number,
    incomingDamageBlocked: number | undefined,
): number {
    if (!Number.isFinite(damageAbsorptionFraction) || damageAbsorptionFraction <= 0) return 0;
    return normalizeAvengingTruthIncomingDamageBlocked(incomingDamageBlocked) * damageAbsorptionFraction;
}

export const MAX_BATTACOR_ALT_FIRE_CHARGES = 3;

export function normalizeBattacorAltFireChargeCount(value: number | undefined): number {
    return Number.isFinite(value)
        ? Math.max(0, Math.min(MAX_BATTACOR_ALT_FIRE_CHARGES, Math.floor(value ?? 0)))
        : 0;
}

/** Converts Dreadful Killshot's rank value and current-health snapshot to its capped, 20%-quantized bonus. */
export function dreadfulKillshotBonusFromCurrentHealth(
    per75HealthBonus: number,
    currentHealth: number | undefined,
): number {
    if (!Number.isFinite(per75HealthBonus) || per75HealthBonus <= 0) return 0;
    const healthSteps = Math.floor(normalizeDreadfulKillshotCurrentHealth(currentHealth) / 75);
    const perStepPercent = Math.round(per75HealthBonus * 100);
    const unroundedPercent = healthSteps * perStepPercent;
    const roundedPercent = Math.floor((unroundedPercent + Number.EPSILON) / 20) * 20;
    return Math.min(360, roundedPercent) / 100;
}

/** Remove assumptions reserved for Burst scoring when evaluating other objectives. */
export function withoutBurstOnlyConditionalAssumptions(
    state: ConditionalState | undefined,
): ConditionalState | undefined {
    if (!state || (
        normalizeStrainInfectionCystCount(state.strainInfectionCystsAtImpact) === 0 &&
        normalizeDreadfulKillshotCurrentHealth(state.dreadfulKillshotCurrentHealth) === 0 &&
        normalizeNecrophagicVigorHealthDrained(state.necrophagicVigorHealthDrained) === 0 &&
        normalizeDeadlyManeuversShotsRemaining(state.deadlyManeuversShotsRemaining) === 0 &&
        normalizeCriticalPrecisionHeadshotProjectiles(state.criticalPrecisionHeadshotProjectiles) === 0 &&
        state.unseenDreadInvisibilityActive !== true &&
        normalizeCriticalMutationPriorKills(state.criticalMutationPriorKills) === 0 &&
        normalizeFluxOverdriveOscillatingStatusChancePercent(state.fluxOverdriveOscillatingStatusChancePercent) === 0 &&
        normalizeEnergyChannelEnergySpent(state.energyChannelEnergySpent) === 0 &&
        normalizeAvengingTruthIncomingDamageBlocked(state.avengingTruthIncomingDamageBlocked) === 0 &&
        normalizeBattacorAltFireChargeCount(state.battacorAltFireChargeCount) === 0 &&
        state.sentientBarrageNextDischargeReady !== true &&
        normalizeOverpressuredRoundsSpreadSnapshot(
            state.overpressuredRoundsSpreadMinimumDegrees,
            state.overpressuredRoundsSpreadMaximumDegrees,
        ) === null
    )) return state;
    return {
        ...state,
        strainInfectionCystsAtImpact: 0,
        dreadfulKillshotCurrentHealth: 0,
        necrophagicVigorHealthDrained: 0,
        deadlyManeuversShotsRemaining: 0,
        criticalPrecisionHeadshotProjectiles: 0,
        unseenDreadInvisibilityActive: false,
        criticalMutationPriorKills: 0,
        fluxOverdriveOscillatingStatusChancePercent: 0,
        energyChannelEnergySpent: 0,
        avengingTruthIncomingDamageBlocked: 0,
        battacorAltFireChargeCount: 0,
        sentientBarrageNextDischargeReady: false,
        overpressuredRoundsSpreadMinimumDegrees: undefined,
        overpressuredRoundsSpreadMaximumDegrees: undefined,
    };
}

export const DEFAULT_CONDITIONAL_STATE: Readonly<ConditionalState> = Object.freeze({ mode: "realistic" });

export function scaleForStacks(stacks: number, first: number, additional: number, cap: number): number {
    if (stacks <= 0) return 0;
    if (stacks <= 1) return first * stacks;
    return Math.min(cap, first + additional * (stacks - 1));
}

export function scaleLinearCap(stacks: number, perStack: number, cap: number): number {
    if (stacks <= 0) return 0;
    return Math.min(cap, stacks * perStack);
}

export function estimateConditionalUptime(
    conditional: ConditionalEffect,
    fireRate: number,
    magazineSize: number,
    state: ConditionalState = DEFAULT_CONDITIONAL_STATE,
    context: ConditionalStackEstimationContext = {},
): number {
    if (conditional.requiresEximusTarget && context.isEximusTarget !== true) return 0;
    if (conditional.trigger === "whileTargetHasStatus") {
        const statuses = state.externalStatusTypes ?? [];
        const requiredStatus = conditional.requiredTargetStatusType;
        if (!requiredStatus || !statuses.includes(requiredStatus)) return 0;
        // Lifted and Knockdown are mutually exclusive. Accommodate raw/imported
        // state as well as the normalized status selector used by the UI.
        if (requiredStatus === "lifted" && statuses.lastIndexOf("knockdown") > statuses.lastIndexOf("lifted")) return 0;
        return 1;
    }
    if (conditional.trigger === "whileNoEnemyWithinRange") {
        const targetDistance = state.targetDistanceMeters;
        const minimumDistance = conditional.minimumTargetDistanceMeters ?? 0;
        return Number.isFinite(targetDistance) && (targetDistance ?? 0) > minimumDistance ? 1 : 0;
    }
    if (state.mode === "initial") return 0;
    if (state.mode === "fullyStacked") return 1;
    if (state.mode === "custom") return Math.max(0, state.externalStacks ?? 0) > 0 ? 1 : 0;

    let uptime = 0;
    switch (conditional.trigger) {
        case "onAbilityCast":
            // Ability choice and cast cadence depend on the user's frame/build;
            // do not invent a general combat uptime for a weapon-only planner.
            uptime = 0;
            break;
        case "whileAiming":
            uptime = AIMING_UPTIME_ASSUMPTION;
            break;
        case "whileAirborne":
            // No general airborne uptime is documented or reasonable to assume.
            // The user can activate it with a fully stacked or custom state.
            uptime = 0;
            break;
        case "whileAimGliding":
            // Aim Glide is a short, movement-specific state; do not equate it
            // with ordinary ADS or assume a general encounter uptime.
            uptime = 0;
            break;
        case "whileInvisible":
            // Invisibility is Warframe- and encounter-dependent, so realistic
            // weapon scenarios need an explicit custom/fully-stacked state.
            uptime = 0;
            break;
        case "whileWallLatched":
            // Wall-latch duration depends on player movement; the app does not
            // infer a general uptime from the selected weapon or target.
            uptime = 0;
            break;
        case "afterJumpLanding":
            // The jump landing is a Warframe input event; do not assume how
            // often the player refreshes Motus Setup during a weapon encounter.
            uptime = 0;
            break;
        case "onReload":
        case "onReloadFromEmpty": {
            const magTime = magazineSize / Math.max(0.0001, fireRate);
            uptime = conditional.durationSeconds > 0 ? Math.min(1, conditional.durationSeconds / Math.max(0.0001, magTime)) : 1;
            break;
        }
        case "onKill":
            // With a supplied target cadence, the stack estimator includes
            // the fraction of each kill interval for which the buff is active.
            uptime = Number.isFinite(context.expectedKillRatePerSecond)
                ? 1
                : ON_KILL_UPTIME_ASSUMPTION;
            break;
        case "onOcucorTendrilKill":
            // Tendril bonuses remain active until the Ocucor magazine is reloaded
            // or emptied. The stack estimate below supplies the ramp approximation.
            uptime = 1;
            break;
        case "onHeadshot":
            {
                if ((conditional.minimumHeadshotPellets ?? 1) > 1) {
                    // A direct-hit headshot share does not describe pellet-to-head
                    // overlap. Keep this trigger inactive in Realistic until the
                    // five-pellet probability is modeled; Custom/Fully Stacked
                    // states are handled above as an explicit active-buff snapshot.
                    uptime = 0;
                    break;
                }
                const headshotRate = normalizeHitShare(context.headshotHitRate);
                const expectedHeadshots = Math.max(0, fireRate) * headshotRate * Math.max(0, conditional.durationSeconds);
                uptime = conditional.durationSeconds > 0
                    ? probabilityAtLeastOnePoissonArrival(expectedHeadshots)
                    : headshotRate;
            }
            break;
        case "onHeadshotKill":
        case "onWeakPointKill":
            {
                const headshotRate = normalizeHitShare(context.headshotHitRate);
                const expectedKillRatePerSecond = context.expectedKillRatePerSecond;
                const expectedHeadshotKills = Number.isFinite(expectedKillRatePerSecond)
                    ? Math.max(0, expectedKillRatePerSecond ?? 0) * headshotRate * Math.max(0, conditional.durationSeconds)
                    : 0;
                uptime = headshotRate <= 0
                    ? 0
                    : Number.isFinite(expectedKillRatePerSecond) && conditional.durationSeconds > 0
                        ? probabilityAtLeastOnePoissonArrival(expectedHeadshotKills)
                        : ON_HEADSHOT_KILL_UPTIME_ASSUMPTION * headshotRate;
            }
            break;
        case "onHit":
            uptime = ON_HIT_UPTIME_ASSUMPTION;
            break;
        case "onNonCriticalNoStatusHit":
            // The trigger-specific stack model below supplies its expected active-stack count.
            uptime = 1;
            break;
        case "onPunchThroughHit":
            uptime = ON_HIT_UPTIME_ASSUMPTION * 0.45;
            break;
        case "onWeakPointHit":
            {
                const mean = Math.max(0, context.weakPointHitRatePerSecond ?? 0) * Math.max(0, conditional.durationSeconds);
                uptime = conditional.durationSeconds > 0
                    ? probabilityAtLeastOnePoissonArrival(mean)
                    : 0;
            }
            break;
        case "onMeleeKill":
        case "onKillOrAssist":
            uptime = ON_KILL_UPTIME_ASSUMPTION;
            break;
        case "onConsecutiveThrow":
            uptime = 0.45;
            break;
    }
    if (conditional.requiresAiming) uptime *= AIMING_UPTIME_ASSUMPTION;
    return Math.max(0, Math.min(1, uptime));
}

/** Probability that an attack group has at least one projectile and every projectile is noncritical and statusless. */
export function estimateNonCriticalNoStatusHitGroupProbability(
    critChance: number,
    statusChance: number,
    multishot: number,
): number {
    const chance = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    const noCritAndNoStatusPerProjectile = (1 - chance(critChance)) * (1 - chance(statusChance));
    const projectileCount = Number.isFinite(multishot) ? Math.max(0, multishot) : 0;
    if (projectileCount <= 0) return 0;

    const guaranteedProjectiles = Math.floor(projectileCount);
    const fractionalProjectile = projectileCount - guaranteedProjectiles;
    if (guaranteedProjectiles === 0) return fractionalProjectile * noCritAndNoStatusPerProjectile;
    return Math.pow(noCritAndNoStatusPerProjectile, guaranteedProjectiles) * (
        1 - fractionalProjectile + fractionalProjectile * noCritAndNoStatusPerProjectile
    );
}

/**
 * Time-average stack count for Poisson-arriving hits that add one stack and,
 * after each full duration without a hit, remove one stack and restart the timer.
 */
function estimateDecayingHitStackCount(ratePerSecond: number, durationSeconds: number, maxStacks: number): number {
    const stackCap = Math.max(0, Math.floor(Number.isFinite(maxStacks) ? maxStacks : 0));
    const rate = Math.max(0, Number.isFinite(ratePerSecond) ? ratePerSecond : 0);
    const duration = Math.max(0, Number.isFinite(durationSeconds) ? durationSeconds : 0);
    if (stackCap === 0 || rate === 0 || duration === 0) return 0;
    const intervalRate = rate * duration;
    if (!Number.isFinite(intervalRate) || intervalRate >= 40) return stackCap;

    const noHitForDuration = Math.exp(-intervalRate);
    const hitWithinDuration = -Math.expm1(-intervalRate);
    if (stackCap === 1) return hitWithinDuration;
    if (stackCap === 2) {
        const denominator = 1 - noHitForDuration + noHitForDuration * noHitForDuration;
        const oneStackAtAnEvent = (noHitForDuration * noHitForDuration) / denominator;
        const twoStacksAtAnEvent = (1 - noHitForDuration) / denominator;
        return hitWithinDuration * (oneStackAtAnEvent + twoStacksAtAnEvent * (2 + noHitForDuration));
    }
    if (stackCap === 3) {
        const noHitSquared = noHitForDuration * noHitForDuration;
        const denominator = 1 - 2 * noHitForDuration + 2 * noHitSquared;
        const oneStackAtAnEvent = (noHitSquared * noHitForDuration) / denominator;
        const twoStacksAtAnEvent = (noHitSquared * hitWithinDuration) / denominator;
        const threeStacksAtAnEvent = (hitWithinDuration * hitWithinDuration) / denominator;
        const expectedStackRewardPerInterval =
            oneStackAtAnEvent +
            twoStacksAtAnEvent * (2 + noHitForDuration) +
            threeStacksAtAnEvent * (3 + 2 * noHitForDuration + noHitSquared);
        return Math.max(0, Math.min(stackCap, hitWithinDuration * expectedStackRewardPerInterval));
    }

    const transition = Array.from({ length: stackCap + 1 }, () => new Array<number>(stackCap + 1).fill(0));
    for (let currentStacks = 1; currentStacks <= stackCap; currentStacks++) {
        for (let decayCount = 0; decayCount < currentStacks; decayCount++) {
            const nextStacks = Math.min(stackCap, currentStacks - decayCount + 1);
            transition[currentStacks][nextStacks] += hitWithinDuration * Math.pow(noHitForDuration, decayCount);
        }
        transition[currentStacks][1] += Math.pow(noHitForDuration, currentStacks);
    }

    let eventStackDistribution = new Array<number>(stackCap + 1).fill(0);
    eventStackDistribution[1] = 1;
    for (let iteration = 0; iteration < 64; iteration++) {
        const nextDistribution = new Array<number>(stackCap + 1).fill(0);
        for (let currentStacks = 1; currentStacks <= stackCap; currentStacks++) {
            for (let nextStacks = 1; nextStacks <= stackCap; nextStacks++) {
                nextDistribution[nextStacks] += eventStackDistribution[currentStacks] * transition[currentStacks][nextStacks];
            }
        }
        const difference = nextDistribution.reduce((sum, probability, stacks) =>
            sum + Math.abs(probability - eventStackDistribution[stacks]), 0);
        eventStackDistribution = nextDistribution;
        if (difference < 1e-13) break;
    }

    // A Poisson inter-hit gap spends E[min(G-kT, T)] in stack k:
    // exp(-rate*kT) * (1-exp(-rate*T)) / rate. Multiplying the reward per gap
    // by the event rate converts it to a time-average stack count.
    let rewardPerGapTimesRate = 0;
    for (let currentStacks = 1; currentStacks <= stackCap; currentStacks++) {
        let stackReward = 0;
        for (let decayCount = 0; decayCount < currentStacks; decayCount++) {
            stackReward += (currentStacks - decayCount) * Math.pow(noHitForDuration, decayCount);
        }
        rewardPerGapTimesRate += eventStackDistribution[currentStacks] * stackReward;
    }
    return Math.max(0, Math.min(stackCap, hitWithinDuration * rewardPerGapTimesRate));
}

/**
 * Long-run stack count for kills on a deterministic sequence of identical
 * targets. Most Galvanized buffs lose one stack after a full duration without
 * a kill, then reset the timeout. If each target dies before that timeout,
 * successive kills reach and maintain the stack cap; if the gap is longer,
 * one stack is active for only the duration portion of each kill interval.
 */
export function estimateDeterministicKillStackCount(ratePerSecond: number, durationSeconds: number, maxStacks: number): number {
    const stackCap = Math.max(0, Math.floor(Number.isFinite(maxStacks) ? maxStacks : 0));
    const rate = Math.max(0, Number.isFinite(ratePerSecond) ? ratePerSecond : 0);
    const duration = Math.max(0, Number.isFinite(durationSeconds) ? durationSeconds : 0);
    if (stackCap === 0 || rate === 0 || duration === 0) return 0;
    if (rate * duration > 1) return stackCap;
    return Math.max(0, Math.min(1, rate * duration));
}

function estimateCappedPoissonCount(mean: number, cap: number): number {
    const normalizedCap = Math.max(0, Math.floor(Number.isFinite(cap) ? cap : 0));
    const normalizedMean = Math.max(0, Number.isFinite(mean) ? mean : 0);
    if (normalizedCap === 0 || normalizedMean === 0) return 0;
    if (normalizedMean >= normalizedCap * 8) return normalizedCap;
    let probability = Math.exp(-normalizedMean);
    let cumulativeProbability = probability;
    let expectedCount = 0;
    for (let count = 1; count < normalizedCap; count++) {
        probability *= normalizedMean / count;
        cumulativeProbability += probability;
        expectedCount += count * probability;
    }
    return Math.min(normalizedCap, expectedCount + normalizedCap * (1 - cumulativeProbability));
}

export function estimateConditionalStackFactor(
    conditional: ConditionalEffect,
    fireRate: number,
    _magazineSize: number,
    state: ConditionalState = DEFAULT_CONDITIONAL_STATE,
    context: ConditionalStackEstimationContext = {},
): number {
    if (conditional.requiresEximusTarget && context.isEximusTarget !== true) return 0;
    if (conditional.trigger === "whileTargetHasStatus" || conditional.trigger === "whileNoEnemyWithinRange") return 1;
    if (state.mode === "initial") return 0;
    if (state.mode === "fullyStacked") return Math.max(1, conditional.maxStacks ?? 1);
    if (state.mode === "custom") {
        return Math.max(0, Math.min(conditional.maxStacks ?? 1, state.externalStacks ?? 0));
    }
    const isWeakPointTrigger = conditional.trigger === "onWeakPointHit" || conditional.trigger === "onWeakPointKill";
    if (isWeakPointTrigger && context.headIsWeakPoint !== true) return 0;
    if (conditional.requiresPrimaryFire && context.isPrimaryFire === false) return 0;
    if (conditional.trigger === "onNonCriticalNoStatusHit") {
        const qualifyingHitGroupProbability = Math.max(0, Math.min(1, context.qualifyingHitGroupProbability ?? 0));
        return estimateDecayingHitStackCount(
            Number.isFinite(context.qualifyingHitRatePerSecond)
                ? Math.max(0, context.qualifyingHitRatePerSecond ?? 0)
                : Math.max(0, fireRate) * qualifyingHitGroupProbability,
            conditional.durationSeconds,
            conditional.maxStacks,
        );
    }
    if (
        conditional.trigger === "onKill" &&
        Number.isFinite(context.expectedKillRatePerSecond)
    ) {
        return estimateDeterministicKillStackCount(
            Math.max(0, context.expectedKillRatePerSecond ?? 0),
            conditional.durationSeconds,
            conditional.maxStacks,
        );
    }
    if (conditional.trigger === "onWeakPointHit") {
        const arrivalRate = Math.max(0, context.weakPointHitRatePerSecond ?? 0);
        const mean = arrivalRate * Math.max(0, conditional.durationSeconds);
        const activeProbability = conditional.durationSeconds > 0
            ? probabilityAtLeastOnePoissonArrival(mean)
            : 0;
        if (activeProbability <= 0) return 0;
        // Pain Points' Wiki says all stacks expire together when the latest
        // stack expires. At a random time, its active count is therefore the
        // capped number of qualifying hits in the preceding duration window.
        return estimateCappedPoissonCount(mean, conditional.maxStacks) / activeProbability;
    }
    if ((conditional.maxStacks ?? 1) <= 1) return 1;

    switch (conditional.trigger) {
        case "onKill":
        case "onMeleeKill":
        case "onKillOrAssist":
            return Math.max(1, conditional.maxStacks * 0.7);
        case "onOcucorTendrilKill":
            // Shared realistic heuristic: assume 70% of the four persistent
            // tendril stacks on average; kill cadence and magazine resets are
            // not simulated.
            return Math.max(0, Math.min(conditional.maxStacks, conditional.maxStacks * 0.7));
        case "onHeadshotKill":
        case "onWeakPointKill":
            {
                const expectedKillRatePerSecond = context.expectedKillRatePerSecond;
                if (!Number.isFinite(expectedKillRatePerSecond) || conditional.durationSeconds <= 0) {
                    return Math.max(1, conditional.maxStacks * 0.5);
                }
                const headshotRate = normalizeHitShare(context.headshotHitRate);
                const mean = Math.max(0, expectedKillRatePerSecond ?? 0) * headshotRate * conditional.durationSeconds;
                const activeProbability = probabilityAtLeastOnePoissonArrival(mean);
                return activeProbability > 0
                    ? estimateCappedPoissonCount(mean, conditional.maxStacks) / activeProbability
                    : 0;
            }
        case "onHit":
        case "onConsecutiveThrow": {
            const expected = fireRate * Math.max(0.25, conditional.durationSeconds || 0.25) * HIT_RATE_ASSUMPTION;
            return Math.max(1, Math.min(conditional.maxStacks, expected * 0.85));
        }
        default:
            return 1;
    }
}
