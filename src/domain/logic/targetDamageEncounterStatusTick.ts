import {
    ENEMY_SHIELD_GATE_DURATION_SECONDS,
    enemyArmorDamageMultiplier,
    factionDamageTypeModifier,
    type StatusDamageType,
} from "./damageRuleset";
import type { DirectTargetDamageInput } from "./targetDamageDirect";
import type {
    MagneticBreakSourcePool,
    ScheduledStatusDamageContribution,
    TargetDamagePool,
} from "./targetDamagePoolMath";
import {
    DOT_STATUS_COUNT_BITS,
    countActiveExpiries,
    finiteNonNegative,
    finiteSigned,
    getHeatArmorStripAtTime,
    isEncounterTargetDefeated,
    scaleStatusStacks,
    zeroPools,
} from "./targetDamagePoolMath";
import type { EncounterPoolState } from "./targetDamageStatusDist";

export interface MagneticBreakTickEvent {
    sourcePool: MagneticBreakSourcePool;
    eventId: number;
    sourceTime: number;
    lastTickTime: number;
    damagePerStackPerTick?: number;
}

export interface HeatDotTickHistory {
    damagePerProc: number;
    accumulatorDamage: number;
    exactBranchDamage: boolean;
}

export interface StatusTickContext {
    input: DirectTargetDamageInput;
    encounterPoolStates: { value: EncounterPoolState[] };
    setEncounterPoolStates: (states: EncounterPoolState[]) => void;
    initialHealth: number;
    armorAfterBaseStrip: number;
    durationMultiplier: number;
    exactViralStackHistoryEnabled: boolean;
    exactMagneticBreakStackHistoryEnabled: boolean;
    exactJointStatusHistoryEnabled: boolean;
    activeDotStatusSlots: Set<number>;
    activeDotStatusSlotsVersion: { value: number };
    expectedKillTimeWeightedSum: { value: number };
    magneticBreakTimesAfterPoolTransition: (state: EncounterPoolState, pools: Record<TargetDamagePool, number>, eventTime: number, active: boolean, eventId: number) => {
        magneticBreakProcTimes: EncounterPoolState["magneticBreakProcTimes"];
        magneticBreakProcEventIds: EncounterPoolState["magneticBreakProcEventIds"];
        magneticBreakProcStackCounts: EncounterPoolState["magneticBreakProcStackCounts"];
    };
    finishEncounterPoolTransition: (newlyActiveDotStatusSlots?: readonly number[], reuseStates?: boolean) => void;
    expectedLinearStackBonus: (type: StatusDamageType, first: number, additional: number) => number;
}

export function applyEncounterStatusTick(
    ctx: StatusTickContext,
    statusType: StatusDamageType,
    damage: number,
    statusModifiers: Partial<DirectTargetDamageInput>,
    forcedTargetPool: TargetDamagePool | undefined,
    eventTime: number,
    magneticBreakEvent: MagneticBreakTickEvent | undefined,
    magneticBreakProcActive: boolean,
    magneticBreakEventId: number,
    statusDamageContributions?: readonly ScheduledStatusDamageContribution[],
    heatDotTickHistory?: HeatDotTickHistory,
) {
    const {
        input, encounterPoolStates: encounterPoolStatesRef, setEncounterPoolStates,
            initialHealth, armorAfterBaseStrip, durationMultiplier,
        exactViralStackHistoryEnabled, exactMagneticBreakStackHistoryEnabled,
        exactJointStatusHistoryEnabled, activeDotStatusSlots,
        magneticBreakTimesAfterPoolTransition,
        finishEncounterPoolTransition, expectedLinearStackBonus,
    } = ctx;
        const encounterPoolStates = encounterPoolStatesRef.value;
    let activeDotStatusSlotsVersion = ctx.activeDotStatusSlotsVersion.value;
    let expectedKillTimeWeightedSum = ctx.expectedKillTimeWeightedSum.value;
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
            let magneticBreakProcState = magneticBreakTimesAfterPoolTransition(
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
        encounterPoolStatesRef.value = nextStates;
        setEncounterPoolStates(nextStates);
        ctx.expectedKillTimeWeightedSum.value = expectedKillTimeWeightedSum;
        ctx.activeDotStatusSlotsVersion.value = activeDotStatusSlotsVersion;
        finishEncounterPoolTransition([], true);
        return { dealt, poolBreakProbability };
    }
