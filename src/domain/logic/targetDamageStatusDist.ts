import { STATUS_DAMAGE_TYPES, type StatusDamageType } from "./damageRuleset";
import type { TimedConditionalDamageStack } from "./damageCalc";
import type {
    HeatArmorStripState,
    MagneticBreakSourcePool,
    ScheduledStatusTick,
    TargetDamagePool,
} from "./targetDamagePoolMath";
import {
    MAX_EXACT_DOT_PROCS_PER_TYPE,
    MAX_EXACT_JOINT_STATUS_OUTCOMES,
    MAX_EXACT_JOINT_STATUS_ROLLS_PER_PROJECTILE,
    MAX_EXACT_JOINT_STATUS_TYPES_PER_EVENT,
    PROJECTILE_DOT_DAMAGE_KEY_ORDER,
    clampProbability,
    finiteNonNegative,
    isAfterEncounterTime,
    mixHashNum,
    mixHashNumArray,
    mixHashOptNum,
    mixHashU32,
    sameNum,
    sameNumArray,
    sameOptNum,
} from "./targetDamagePoolMath";

function samePendingDotMultipliers(
    a: Partial<Record<StatusDamageType, number>> | undefined,
    b: Partial<Record<StatusDamageType, number>> | undefined,
): boolean {
    if (a === b) return true;
    for (let i = 0; i < STATUS_DAMAGE_TYPES.length; i++) {
        const type = STATUS_DAMAGE_TYPES[i]!;
        const hasA = a !== undefined && Object.prototype.propertyIsEnumerable.call(a, type);
        const hasB = b !== undefined && Object.prototype.propertyIsEnumerable.call(b, type);
        if (hasA !== hasB) return false;
        if (hasA && !sameNum(finiteNonNegative(a![type] ?? 0), finiteNonNegative(b![type] ?? 0))) return false;
    }
    return true;
}

function sameProjectileDotSeedRow(
    a: Partial<Record<StatusDamageType, number>>,
    b: Partial<Record<StatusDamageType, number>>,
): boolean {
    if (a === b) return true;
    for (let i = 0; i < PROJECTILE_DOT_DAMAGE_KEY_ORDER.length; i++) {
        const type = PROJECTILE_DOT_DAMAGE_KEY_ORDER[i]!;
        const hasA = Object.prototype.propertyIsEnumerable.call(a, type);
        const hasB = Object.prototype.propertyIsEnumerable.call(b, type);
        if (hasA !== hasB) return false;
        if (hasA && !sameNum(finiteNonNegative(a[type] ?? 0), finiteNonNegative(b[type] ?? 0))) return false;
    }
    return true;
}

export function hashEncounterPoolState(
    state: EncounterPoolState,
    activeDotStatusSlotIndexes: readonly number[],
): number {
    let h = 0x811c9dc5 | 0;
    h = mixHashNum(h, state.pools.overguard);
    h = mixHashNum(h, state.pools.shields);
    h = mixHashNum(h, state.pools.health);
    h = mixHashNum(h, state.enemyShieldGateUntil);
    h = mixHashOptNum(h, state.magneticBreakProcTimes.overguard, 0x11);
    h = mixHashOptNum(h, state.magneticBreakProcTimes.shields, 0x12);
    h = mixHashOptNum(h, state.magneticBreakProcEventIds.overguard, 0x13);
    h = mixHashOptNum(h, state.magneticBreakProcEventIds.shields, 0x14);
    h = mixHashOptNum(h, state.magneticBreakProcStackCounts.overguard, 0x15);
    h = mixHashOptNum(h, state.magneticBreakProcStackCounts.shields, 0x16);
    const mask = state.activeDotStatusMask;
    h = mixHashU32(h, Number(mask & 0xffffffffn));
    h = mixHashU32(h, Number((mask >> 32n) & 0xffffffffn));
    h = mixHashU32(
        h,
        state.fractionalProjectilePresence === undefined
            ? 0
            : state.fractionalProjectilePresence ? 1 : 2,
    );
    if (state.armorStatusHistory === undefined) {
        h = mixHashU32(h, 0x21);
    } else {
        h = mixHashNumArray(h, state.armorStatusHistory.corrosiveStackExpiries);
        const heat = state.armorStatusHistory.heatArmorStripState;
        if (heat === null) {
            h = mixHashU32(h, 0x22);
        } else {
            h = mixHashNum(h, heat.firstAppliedAt);
            h = mixHashNum(h, heat.lastAppliedAt);
            h = mixHashNum(h, heat.durationSeconds);
            h = mixHashOptNum(h, heat.activeProcStacks, 0x23);
            h = mixHashOptNum(h, heat.activeProcTickDamage, 0x24);
            h = mixHashOptNum(h, heat.activeAccumulatorDamage, 0x25);
        }
    }
    if (state.criticalStatusHistory === undefined) {
        h = mixHashU32(h, 0x31);
    } else {
        h = mixHashNumArray(h, state.criticalStatusHistory.coldStackExpiries);
        h = mixHashOptNum(h, state.criticalStatusHistory.coldFreezeUntil, 0x32);
        h = mixHashNumArray(h, state.criticalStatusHistory.punctureStackExpiries);
    }
    if (state.statusCountStackExpiriesByType === undefined) {
        h = mixHashU32(h, 0x41);
    } else {
        const byType = state.statusCountStackExpiriesByType;
        for (let i = 0; i < STATUS_DAMAGE_TYPES.length; i++) {
            const arr = byType[STATUS_DAMAGE_TYPES[i]!];
            if (arr && arr.length > 0) {
                h = mixHashU32(h, i + 1);
                h = mixHashNumArray(h, arr);
            }
        }
    }
    for (let i = 0; i < activeDotStatusSlotIndexes.length; i++) {
        const idx = activeDotStatusSlotIndexes[i]!;
        h = mixHashNum(h, state.activeDotStatusDamageMultipliers[idx] ?? 1);
    }
    const pending = state.pendingDotDamageMultipliersByType;
    if (pending !== undefined) {
        for (let i = 0; i < STATUS_DAMAGE_TYPES.length; i++) {
            const type = STATUS_DAMAGE_TYPES[i]!;
            if (Object.prototype.propertyIsEnumerable.call(pending, type)) {
                h = mixHashU32(h, 0x50 + i);
                h = mixHashNum(h, finiteNonNegative(pending[type] ?? 0));
            }
        }
    }
    const pendingRows = state.pendingDotDamageMultipliersByProjectileByType;
    if (pendingRows !== undefined && pendingRows.length > 0) {
        h = mixHashU32(h, pendingRows.length);
        for (let r = 0; r < pendingRows.length; r++) {
            const row = pendingRows[r]!;
            for (let i = 0; i < PROJECTILE_DOT_DAMAGE_KEY_ORDER.length; i++) {
                const type = PROJECTILE_DOT_DAMAGE_KEY_ORDER[i]!;
                if (Object.prototype.propertyIsEnumerable.call(row, type)) {
                    h = mixHashU32(h, 0x70 + i);
                    h = mixHashNum(h, finiteNonNegative(row[type] ?? 0));
                }
            }
        }
    }
    if (state.viralStackExpiries === undefined) h = mixHashU32(h, 0x81);
    else h = mixHashNumArray(h, state.viralStackExpiries);
    if (state.tauStackExpiries === undefined) h = mixHashU32(h, 0x91);
    else h = mixHashNumArray(h, state.tauStackExpiries);
    return h;
}

export function encounterPoolStatesEqual(
    a: EncounterPoolState,
    b: EncounterPoolState,
    activeDotStatusSlotIndexes: readonly number[],
): boolean {
    if (
        !sameNum(a.pools.health, b.pools.health) ||
        !sameNum(a.pools.shields, b.pools.shields) ||
        !sameNum(a.pools.overguard, b.pools.overguard)
    ) return false;
    if (a.activeDotStatusMask !== b.activeDotStatusMask) return false;
    if (a.fractionalProjectilePresence !== b.fractionalProjectilePresence) return false;
    if (!sameNum(a.enemyShieldGateUntil, b.enemyShieldGateUntil)) return false;
    if (
        !sameOptNum(a.magneticBreakProcTimes.overguard, b.magneticBreakProcTimes.overguard) ||
        !sameOptNum(a.magneticBreakProcTimes.shields, b.magneticBreakProcTimes.shields) ||
        !sameOptNum(a.magneticBreakProcEventIds.overguard, b.magneticBreakProcEventIds.overguard) ||
        !sameOptNum(a.magneticBreakProcEventIds.shields, b.magneticBreakProcEventIds.shields) ||
        !sameOptNum(a.magneticBreakProcStackCounts.overguard, b.magneticBreakProcStackCounts.overguard) ||
        !sameOptNum(a.magneticBreakProcStackCounts.shields, b.magneticBreakProcStackCounts.shields)
    ) return false;
    if (a.viralStackExpiries !== b.viralStackExpiries) {
        if (!a.viralStackExpiries || !b.viralStackExpiries) return false;
        if (!sameNumArray(a.viralStackExpiries, b.viralStackExpiries)) return false;
    }
    if (a.tauStackExpiries !== b.tauStackExpiries) {
        if (!a.tauStackExpiries || !b.tauStackExpiries) return false;
        if (!sameNumArray(a.tauStackExpiries, b.tauStackExpiries)) return false;
    }
    if (a.armorStatusHistory !== b.armorStatusHistory) {
        if (!a.armorStatusHistory || !b.armorStatusHistory) return false;
        if (!sameNumArray(a.armorStatusHistory.corrosiveStackExpiries, b.armorStatusHistory.corrosiveStackExpiries)) {
            return false;
        }
        const ah = a.armorStatusHistory.heatArmorStripState;
        const bh = b.armorStatusHistory.heatArmorStripState;
        if (ah !== bh) {
            if (!ah || !bh) return false;
            if (
                !sameNum(ah.firstAppliedAt, bh.firstAppliedAt) ||
                !sameNum(ah.lastAppliedAt, bh.lastAppliedAt) ||
                !sameNum(ah.durationSeconds, bh.durationSeconds) ||
                !sameOptNum(ah.activeProcStacks, bh.activeProcStacks) ||
                !sameOptNum(ah.activeProcTickDamage, bh.activeProcTickDamage) ||
                !sameOptNum(ah.activeAccumulatorDamage, bh.activeAccumulatorDamage)
            ) return false;
        }
    }
    if (a.criticalStatusHistory !== b.criticalStatusHistory) {
        if (!a.criticalStatusHistory || !b.criticalStatusHistory) return false;
        if (
            !sameOptNum(a.criticalStatusHistory.coldFreezeUntil, b.criticalStatusHistory.coldFreezeUntil) ||
            !sameNumArray(a.criticalStatusHistory.coldStackExpiries, b.criticalStatusHistory.coldStackExpiries) ||
            !sameNumArray(a.criticalStatusHistory.punctureStackExpiries, b.criticalStatusHistory.punctureStackExpiries)
        ) return false;
    }
    if (a.statusCountStackExpiriesByType !== b.statusCountStackExpiriesByType) {
        if (!a.statusCountStackExpiriesByType || !b.statusCountStackExpiriesByType) return false;
        const aByType = a.statusCountStackExpiriesByType;
        const bByType = b.statusCountStackExpiriesByType;
        for (let i = 0; i < STATUS_DAMAGE_TYPES.length; i++) {
            const type = STATUS_DAMAGE_TYPES[i]!;
            const arrA = aByType[type];
            const arrB = bByType[type];
            const lenA = arrA?.length ?? 0;
            const lenB = arrB?.length ?? 0;
            if (lenA !== lenB) return false;
            if (lenA > 0 && !sameNumArray(arrA!, arrB!)) return false;
        }
    }
    for (let i = 0; i < activeDotStatusSlotIndexes.length; i++) {
        const idx = activeDotStatusSlotIndexes[i]!;
        if (!sameNum(a.activeDotStatusDamageMultipliers[idx] ?? 1, b.activeDotStatusDamageMultipliers[idx] ?? 1)) {
            return false;
        }
    }
    if (!samePendingDotMultipliers(a.pendingDotDamageMultipliersByType, b.pendingDotDamageMultipliersByType)) {
        return false;
    }
    const aRows = a.pendingDotDamageMultipliersByProjectileByType;
    const bRows = b.pendingDotDamageMultipliersByProjectileByType;
    const aRowsLen = aRows?.length ?? 0;
    const bRowsLen = bRows?.length ?? 0;
    if (aRowsLen !== bRowsLen) return false;
    for (let r = 0; r < aRowsLen; r++) {
        if (!sameProjectileDotSeedRow(aRows![r]!, bRows![r]!)) return false;
    }
    return true;
}

// These stacks have independent timers. At cap, each new proc replaces the
// oldest timer, including when several procs arrive in the same volley.
export function applyCappedStackExpiries(
    activeExpiries: readonly number[], count: number, expiresAt: number, cap: number,
): number[] {
    if (cap <= 0 || count <= 0) return [...activeExpiries];
    const added = Math.min(Math.floor(count), cap);
    if (activeExpiries.length + added <= cap) {
        return [...activeExpiries, ...Array.from({ length: added }, () => expiresAt)];
    }
    return [
        ...activeExpiries,
        ...Array.from({ length: added }, () => expiresAt),
    ].sort((left, right) => left - right).slice(-cap);
}

export interface StatusProcCountOutcome {
    count: number;
    probability: number;
}

export interface StatusProcCountVectorOutcome {
    counts: Partial<Record<StatusDamageType, number>>;
    probability: number;
    /** One tracked status outcome per projectile, when static rolls can be coupled exactly. */
    countsByProjectile?: readonly Partial<Record<StatusDamageType, number>>[];
}

export interface StatusProcCountSlot {
    mask: bigint;
    shift: number;
}

export interface JointStatusProcCountDistribution {
    types: readonly StatusDamageType[];
    outcomes: readonly StatusProcCountVectorOutcome[];
    projectileOutcomes?: readonly StatusProcCountVectorOutcome[];
}

interface TauSequencedStatusDistribution {
    jointProcCountDistribution: JointStatusProcCountDistribution;
    ordinaryApplications: Partial<Record<StatusDamageType, number>>;
    ordinaryPresenceProbabilities: Partial<Record<StatusDamageType, number>>;
    ordinaryCountDistributions: Partial<Record<StatusDamageType, StatusProcCountOutcome[]>>;
    perProjectilePresence: Array<Partial<Record<StatusDamageType, number>>>;
}

export interface PoolConditionedJointStatusProcCountDistribution {
    magneticAvailable: boolean;
    /** Exact active Tau stack count when the attack was projected for a Tau history. */
    tauStacks?: number;
    distribution: JointStatusProcCountDistribution;
}

export interface FractionalProjectileJointStatusProcCountDistribution {
    types: readonly StatusDamageType[];
    withoutExtraProjectile?: readonly StatusProcCountVectorOutcome[];
    withExtraProjectile?: readonly StatusProcCountVectorOutcome[];
    withoutExtraProjectileByProjectile?: readonly StatusProcCountVectorOutcome[];
    withExtraProjectileByProjectile?: readonly StatusProcCountVectorOutcome[];
    poolConditionedDistributions?: readonly FractionalProjectilePoolConditionedStatusDistribution[];
}

export interface FractionalProjectilePoolConditionedStatusDistribution {
    magneticAvailable: boolean;
    /** Exact active Tau stack count when status odds vary by retained Tau history. */
    tauStacks?: number;
    withoutExtraProjectile: JointStatusProcCountDistribution;
    withExtraProjectile: JointStatusProcCountDistribution;
}

export function sameStatusTypeSet(
    left: readonly StatusDamageType[],
    right: readonly StatusDamageType[],
): boolean {
    return left.length === right.length &&
        new Set(left).size === left.length &&
        left.every((type) => right.includes(type));
}

export interface EncounterPoolState {
    pools: Record<TargetDamagePool, number>;
    /** Absolute probability mass; dead branches are removed from this list. */
    probability: number;
    enemyShieldGateUntil: number;
    /** Start time of each active Magnetic break proc stream in this history. */
    magneticBreakProcTimes: Record<MagneticBreakSourcePool, number | null>;
    /** Unique event identity prevents same-time break events from sharing proc ticks. */
    magneticBreakProcEventIds: Record<MagneticBreakSourcePool, number | null>;
    /** Active Magnetic stacks captured when each exact break stream was created. */
    magneticBreakProcStackCounts: Record<MagneticBreakSourcePool, number | null>;
    /** BigInt-packed three-bit status-proc count for each tracked periodic status cohort. */
    activeDotStatusMask: bigint;
    /** Per-proc seed multiplier for each bounded DoT cohort, after its hit. */
    activeDotStatusDamageMultipliers: number[];
    /** Current attack's single-projectile proc seed, consumed by status branching. */
    pendingDotDamageMultipliersByType?: Partial<Record<StatusDamageType, number>>;
    /** Current attack's per-projectile proc seeds, consumed by exact status branching. */
    pendingDotDamageMultipliersByProjectileByType?: readonly Partial<Record<StatusDamageType, number>>[];
    /** Whether the current attack's fractional final projectile was present. */
    fractionalProjectilePresence?: boolean;
    /** Per-stack Viral expiration times while its bounded attack history is exact. */
    viralStackExpiries?: number[];
    /** Per-stack Tau expiration times while its bounded attack history is exact. */
    tauStackExpiries?: number[];
    /** Exact Corrosive stack expiries and Heat ramp state while the bounded armor history is supported. */
    armorStatusHistory?: EncounterArmorStatusHistory;
    /** Exact Cold/Puncture stack history for critical outcomes on bounded direct-hit paths. */
    criticalStatusHistory?: EncounterCriticalStatusHistory;
    /** Exact active status-stack expiries for bounded per-status damage bonuses. */
    statusCountStackExpiriesByType?: Partial<Record<StatusDamageType, number[]>>;
}

interface EncounterArmorStatusHistory {
    corrosiveStackExpiries: number[];
    heatArmorStripState: HeatArmorStripState | null;
}

interface EncounterCriticalStatusHistory {
    coldStackExpiries: number[];
    coldFreezeUntil: number | null;
    punctureStackExpiries: number[];
}

export interface HeatStatusApplicationOverride {
    durationSeconds: number;
    tickDamagePerProc: number;
    accumulatorDamagePerTick: number;
    tickDamagePerProcWhenExternallyInherited?: number;
    accumulatorDamagePerTickWhenExternallyInherited?: number;
}

export interface HeatInheritanceState {
    expiresAt: number;
    durationSeconds: number;
    /** Probability that the original source was external and remains the inherited source. */
    externalSourceProbability: number;
}

export interface GasCloudTickGroup {
    activeStacks: number;
    damagePerStackPerTick: number;
    presenceProbability: number;
    statusPresenceEventId: number;
    scheduledTicks: ScheduledStatusTick[];
}

export interface ExpectedBlastStackEntry {
    expiresAt: number;
    stacks: number;
    hitDamagePerStack: number;
    expiryDamagePerStack: number;
    sequence: number | null;
}

interface ExpectedStatusStackEntry {
    expiresAt: number;
    stacks: number;
    /** Probability this expected stack entry represents an active proc event. */
    presenceProbability: number;
    /** Gas stacks own independent clouds and replace the oldest stack at cap. */
    gasCloud?: GasCloudTickGroup;
}

export interface ExpectedStatusStackQueue {
    entries: ExpectedStatusStackEntry[];
    head: number;
    totalStacks: number;
    logProbabilityNoneActive: number;
    guaranteedPresenceEntries: number;
}

interface TimedDamageStackState {
    stacks: number;
    nextDecayAt: number;
    probability: number;
}

export interface TimedDamageStackRuntime {
    rule: TimedConditionalDamageStack;
    states: Map<string, TimedDamageStackState>;
}

function timedDamageStackStateKey(stacks: number, nextDecayAt: number): string {
    return `${stacks}:${nextDecayAt}`;
}

function addTimedDamageStackState(
    states: Map<string, TimedDamageStackState>,
    state: TimedDamageStackState,
): void {
    if (state.probability <= 1e-15) return;
    const key = timedDamageStackStateKey(state.stacks, state.nextDecayAt);
    const previous = states.get(key);
    if (previous) previous.probability += state.probability;
    else states.set(key, state);
}

export function createTimedDamageStackRuntime(rule: TimedConditionalDamageStack): TimedDamageStackRuntime | null {
    const maxStacks = Math.max(0, Math.floor(finiteNonNegative(rule.maxStacks)));
    const durationSeconds = finiteNonNegative(rule.durationSeconds);
    if (maxStacks <= 0 || durationSeconds <= 0 || !Number.isFinite(rule.damageBonusPerStack)) return null;
    const initialStacks = Math.max(0, Math.min(maxStacks, Math.floor(finiteNonNegative(rule.initialStacks))));
    const states = new Map<string, TimedDamageStackState>();
    addTimedDamageStackState(states, {
        stacks: initialStacks,
        nextDecayAt: initialStacks > 0 ? durationSeconds : Number.POSITIVE_INFINITY,
        probability: 1,
    });
    return { rule: { ...rule, maxStacks, durationSeconds, initialStacks }, states };
}

export function advanceTimedDamageStackRuntime(runtime: TimedDamageStackRuntime, time: number): number {
    const advanced = new Map<string, TimedDamageStackState>();
    let expectedStacks = 0;
    for (const state of runtime.states.values()) {
        let stacks = state.stacks;
        let nextDecayAt = state.nextDecayAt;
        while (stacks > 0 && !isAfterEncounterTime(nextDecayAt, time)) {
            stacks -= 1;
            nextDecayAt += runtime.rule.durationSeconds;
        }
        if (stacks <= 0) nextDecayAt = Number.POSITIVE_INFINITY;
        const updated = { stacks, nextDecayAt, probability: state.probability };
        addTimedDamageStackState(advanced, updated);
        expectedStacks += stacks * state.probability;
    }
    runtime.states = advanced;
    return expectedStacks;
}

export function recordTimedDamageStackTrigger(runtime: TimedDamageStackRuntime, time: number): void {
    const triggerProbability = Math.max(0, Math.min(1, finiteNonNegative(runtime.rule.qualifyingHitGroupProbability)));
    if (triggerProbability <= 0) return;
    const triggered = new Map<string, TimedDamageStackState>();
    for (const state of runtime.states.values()) {
        addTimedDamageStackState(triggered, { ...state, probability: state.probability * (1 - triggerProbability) });
        if (triggerProbability >= 1 || state.stacks < runtime.rule.maxStacks) {
            addTimedDamageStackState(triggered, {
                stacks: Math.min(runtime.rule.maxStacks, state.stacks + 1),
                nextDecayAt: time + runtime.rule.durationSeconds,
                probability: state.probability * triggerProbability,
            });
        }
        // A successful qualifying hit at the stack cap still refreshes its decay timer.
        else {
            addTimedDamageStackState(triggered, {
                stacks: state.stacks,
                nextDecayAt: time + runtime.rule.durationSeconds,
                probability: state.probability * triggerProbability,
            });
        }
    }
    runtime.states = triggered;
}

export function addStatusPresence(queue: ExpectedStatusStackQueue, presenceProbability: number): void {
    const probability = clampProbability(presenceProbability);
    if (probability >= 1) {
        queue.guaranteedPresenceEntries++;
    } else {
        queue.logProbabilityNoneActive += Math.log1p(-probability);
    }
}

export function removeStatusPresence(queue: ExpectedStatusStackQueue, presenceProbability: number): void {
    const probability = clampProbability(presenceProbability);
    if (probability >= 1) {
        queue.guaranteedPresenceEntries = Math.max(0, queue.guaranteedPresenceEntries - 1);
    } else {
        queue.logProbabilityNoneActive -= Math.log1p(-probability);
    }
}

export function expectedStatusPresence(queue: ExpectedStatusStackQueue): number {
    return queue.guaranteedPresenceEntries > 0
        ? 1
        : 1 - Math.exp(queue.logProbabilityNoneActive);
}

export interface HeatDotState {
    /** All same-source Heat stacks share and refresh this expiration time. */
    expiresAt: number;
    /** Heat ticks remain on one-second cadence while refreshed. */
    nextTickAt: number;
    /** Combined per-tick damage from the currently active Heat stacks. */
    tickDamage: number;
    /** One consolidated +1 accumulator contribution for the active tick group. */
    accumulatorDamage: number;
}

export function probabilityAtLeastOnePoissonArrival(expectedArrivals: number): number {
    const mean = finiteNonNegative(expectedArrivals);
    if (mean <= 0) return 0;
    if (mean >= 20) return 1;
    return -Math.expm1(-mean);
}

/**
 * Probability that an attack applies a selected status type at least once.
 * `statusRollsPerAttack` is projectile count × per-projectile status chance;
 * weighted type selection occurs independently for every proc roll. Fractional
 * status chance and multishot represent independent bonus-roll/projectile
 * chances, matching the current Wiki rules for [Status Chance](https://wiki.warframe.com/w/Status_Chance)
 * and [Multishot](https://wiki.warframe.com/w/Multishot).
 */
export function probabilityAtLeastOneWeightedStatusType(
    projectileCountRaw: number,
    statusRollsPerAttackRaw: number,
    typeProbabilityRaw: number,
    statusChanceMultiplierRaw = 1,
): number {
    const projectileCount = finiteNonNegative(projectileCountRaw);
    const typeProbability = clampProbability(typeProbabilityRaw);
    if (projectileCount <= 0 || typeProbability <= 0) return 0;

    const statusChancePerProjectile = finiteNonNegative(statusRollsPerAttackRaw) / projectileCount *
        finiteNonNegative(statusChanceMultiplierRaw);
    if (statusChancePerProjectile <= 0) return 0;

    const wholeRolls = Math.floor(statusChancePerProjectile);
    const fractionalRoll = statusChancePerProjectile - wholeRolls;
    const noProcTypePerProjectile = Math.pow(1 - typeProbability, wholeRolls) *
        (1 - fractionalRoll * typeProbability);
    const wholeProjectiles = Math.floor(projectileCount);
    const fractionalProjectile = projectileCount - wholeProjectiles;
    const noProcTypeForWholeProjectiles = Math.pow(noProcTypePerProjectile, wholeProjectiles);
    const noProcTypeForAttack = noProcTypeForWholeProjectiles *
        (1 - fractionalProjectile * (1 - noProcTypePerProjectile));
    return clampProbability(1 - noProcTypeForAttack);
}

/**
 * Exact marginal proc-count distribution for one weighted status type when
 * each projectile's status chance is static. This deliberately returns null
 * when any positive-probability outcome would exceed the bounded count cap.
 */
export function weightedStatusProcCountDistribution(
    projectileCountRaw: number,
    statusRollsPerAttackRaw: number,
    typeProbabilityRaw: number,
    statusChanceMultiplierRaw = 1,
    maximumCount = MAX_EXACT_DOT_PROCS_PER_TYPE,
): StatusProcCountOutcome[] | null {
    const projectileCount = finiteNonNegative(projectileCountRaw);
    const typeProbability = clampProbability(typeProbabilityRaw);
    if (projectileCount <= 0 || typeProbability <= 0) return [{ count: 0, probability: 1 }];

    const statusChancePerProjectile = finiteNonNegative(statusRollsPerAttackRaw) / projectileCount *
        finiteNonNegative(statusChanceMultiplierRaw);
    if (statusChancePerProjectile <= 0) return [{ count: 0, probability: 1 }];

    const wholeRolls = Math.floor(statusChancePerProjectile);
    const fractionalRoll = statusChancePerProjectile - wholeRolls;
    const wholeProjectiles = Math.floor(projectileCount);
    const fractionalProjectile = projectileCount - wholeProjectiles;
    const maximumAttackCount = (wholeRolls + (fractionalRoll > 0 ? 1 : 0)) *
        (wholeProjectiles + (fractionalProjectile > 0 ? 1 : 0));
    if (maximumAttackCount > maximumCount) return null;

    const size = maximumCount + 1;
    let perProjectile = new Float64Array(size);
    let perProjectileNext = new Float64Array(size);
    perProjectile[0] = 1;
    let perMax = 0;
    for (let roll = 0; roll < wholeRolls; roll++) {
        perProjectileNext.fill(0, 0, perMax + 2);
        const fail = 1 - typeProbability;
        for (let c = 0; c <= perMax; c++) {
            const p = perProjectile[c]!;
            if (p === 0) continue;
            perProjectileNext[c] += p * fail;
            if (typeProbability > 0) perProjectileNext[c + 1] += p * typeProbability;
        }
        if (typeProbability > 0) perMax++;
        const tmp = perProjectile;
        perProjectile = perProjectileNext;
        perProjectileNext = tmp;
    }
    if (fractionalRoll > 0) {
        const success = fractionalRoll * typeProbability;
        const fail = 1 - success;
        perProjectileNext.fill(0, 0, perMax + 2);
        for (let c = 0; c <= perMax; c++) {
            const p = perProjectile[c]!;
            if (p === 0) continue;
            perProjectileNext[c] += p * fail;
            if (success > 0) perProjectileNext[c + 1] += p * success;
        }
        if (success > 0) perMax++;
        const tmp = perProjectile;
        perProjectile = perProjectileNext;
        perProjectileNext = tmp;
    }

    let attackDistribution = new Float64Array(size);
    let attackNext = new Float64Array(size);
    attackDistribution[0] = 1;
    let attackMax = 0;
    for (let projectile = 0; projectile < wholeProjectiles; projectile++) {
        const nextMax = Math.min(maximumCount, attackMax + perMax);
        attackNext.fill(0, 0, nextMax + 1);
        for (let lc = 0; lc <= attackMax; lc++) {
            const lp = attackDistribution[lc]!;
            if (lp === 0) continue;
            for (let rc = 0; rc <= perMax; rc++) {
                const rp = perProjectile[rc]!;
                if (rp === 0) continue;
                const count = lc + rc;
                const prob = lp * rp;
                if (count > maximumCount && prob > 0) return null;
                attackNext[count] += prob;
            }
        }
        attackMax = nextMax;
        const tmp = attackDistribution;
        attackDistribution = attackNext;
        attackNext = tmp;
    }
    if (fractionalProjectile > 0) {
        const fracDist = new Float64Array(size);
        fracDist[0] = 1 - fractionalProjectile;
        for (let c = 0; c <= perMax; c++) {
            const p = perProjectile[c]!;
            if (p !== 0) fracDist[c] += p * fractionalProjectile;
        }
        const nextMax = Math.min(maximumCount, attackMax + perMax);
        attackNext.fill(0, 0, nextMax + 1);
        for (let lc = 0; lc <= attackMax; lc++) {
            const lp = attackDistribution[lc]!;
            if (lp === 0) continue;
            for (let rc = 0; rc <= perMax; rc++) {
                const rp = fracDist[rc]!;
                if (rp === 0) continue;
                const count = lc + rc;
                const prob = lp * rp;
                if (count > maximumCount && prob > 0) return null;
                attackNext[count] += prob;
            }
        }
        attackMax = nextMax;
        const tmp = attackDistribution;
        attackDistribution = attackNext;
        attackNext = tmp;
    }

    let totalProbability = 0;
    for (let c = 0; c <= attackMax; c++) totalProbability += attackDistribution[c]!;
    if (totalProbability <= 0) return null;
    const out: StatusProcCountOutcome[] = [];
    for (let c = 0; c <= attackMax; c++) {
        const p = attackDistribution[c]!;
        if (p > 0 || c === 0) out.push({ count: c, probability: p / totalProbability });
    }
    return out;
}

export function weightedStatusProcCountVectorDistribution(
    projectileCountRaw: number,
    statusRollsPerAttackRaw: number,
    typeProbabilitiesByType: Partial<Record<StatusDamageType, number>>,
    types: readonly StatusDamageType[],
    maximumCount = MAX_EXACT_DOT_PROCS_PER_TYPE,
    maximumOutcomes = 16,
): StatusProcCountVectorOutcome[] | null {
    const projectileCount = finiteNonNegative(projectileCountRaw);
    const uniqueTypes = [...new Set(types)];
    const outcomeLimit = Math.min(
        MAX_EXACT_JOINT_STATUS_OUTCOMES,
        Math.max(0, Math.floor(finiteNonNegative(maximumOutcomes))),
    );
    if (
        uniqueTypes.length === 0 ||
        uniqueTypes.length > MAX_EXACT_JOINT_STATUS_TYPES_PER_EVENT ||
        projectileCount <= 0 ||
        projectileCount > 12
    ) return null;
    const typeProbabilities = uniqueTypes.map((type) => clampProbability(typeProbabilitiesByType[type] ?? 0));
    const selectedProbability = typeProbabilities.reduce((sum, probability) => sum + probability, 0);
    if (selectedProbability > 1 + 1e-9) return null;

    const typeCount = uniqueTypes.length;
    const statusChancePerProjectile = finiteNonNegative(statusRollsPerAttackRaw) / projectileCount;
    const wholeRolls = Math.floor(statusChancePerProjectile);
    const fractionalRoll = statusChancePerProjectile - wholeRolls;
    const wholeProjectilesEarly = Math.floor(projectileCount);
    const fractionalProjectileEarly = projectileCount - wholeProjectilesEarly;
    const maxReachableCount = Math.min(
        maximumCount,
        (wholeRolls + (fractionalRoll > 0 ? 1 : 0)) *
            (wholeProjectilesEarly + (fractionalProjectileEarly > 0 ? 1 : 0)),
    );
    const radix = maxReachableCount + 1;
    const canPackSafeInt = radix <= 1 || Math.pow(radix, typeCount) <= Number.MAX_SAFE_INTEGER;
    if (!canPackSafeInt) {
        const countsKey = (counts: readonly number[]) => counts.join(",");
        const zeroCounts = uniqueTypes.map(() => 0);
        const addOutcome = (
            outcomes: Map<string, { counts: number[]; probability: number }>,
            counts: number[],
            probability: number,
        ) => {
            if (probability <= 0) return;
            const key = countsKey(counts);
            const current = outcomes.get(key);
            if (current) current.probability += probability;
            else outcomes.set(key, { counts, probability });
        };
        const applyStatusRoll = (
            distribution: Map<string, { counts: number[]; probability: number }>,
            rollProbability: number,
        ): Map<string, { counts: number[]; probability: number }> | null => {
            const selectedProbabilities = typeProbabilities.map((probability) => probability * rollProbability);
            const selectedMass = selectedProbabilities.reduce((sum, probability) => sum + probability, 0);
            if (selectedMass > 1 + 1e-9) return null;
            const untrackedProbability = Math.max(0, 1 - selectedMass);
            const next = new Map<string, { counts: number[]; probability: number }>();
            for (const outcome of distribution.values()) {
                addOutcome(next, [...outcome.counts], outcome.probability * untrackedProbability);
                for (let typeIndex = 0; typeIndex < uniqueTypes.length; typeIndex++) {
                    const probability = selectedProbabilities[typeIndex] ?? 0;
                    if (probability <= 0) continue;
                    const counts = [...outcome.counts];
                    counts[typeIndex] = (counts[typeIndex] ?? 0) + 1;
                    if (counts[typeIndex] > maximumCount) return null;
                    addOutcome(next, counts, outcome.probability * probability);
                }
            }
            return next.size <= outcomeLimit ? next : null;
        };
        const convolve = (
            left: Map<string, { counts: number[]; probability: number }>,
            right: Map<string, { counts: number[]; probability: number }>,
        ): Map<string, { counts: number[]; probability: number }> | null => {
            const result = new Map<string, { counts: number[]; probability: number }>();
            for (const leftOutcome of left.values()) {
                for (const rightOutcome of right.values()) {
                    const counts = leftOutcome.counts.map((count, index) => count + (rightOutcome.counts[index] ?? 0));
                    if (counts.some((count) => count > maximumCount)) return null;
                    addOutcome(result, counts, leftOutcome.probability * rightOutcome.probability);
                    if (result.size > outcomeLimit) return null;
                }
            }
            return result;
        };
        let perProj = new Map<string, { counts: number[]; probability: number }>([
            [countsKey(zeroCounts), { counts: zeroCounts, probability: 1 }],
        ]);
        for (let roll = 0; roll < wholeRolls; roll++) {
            const next = applyStatusRoll(perProj, 1);
            if (!next) return null;
            perProj = next;
        }
        if (fractionalRoll > 0) {
            const next = applyStatusRoll(perProj, fractionalRoll);
            if (!next) return null;
            perProj = next;
        }
        let attackDist = new Map<string, { counts: number[]; probability: number }>([
            [countsKey(zeroCounts), { counts: zeroCounts, probability: 1 }],
        ]);
        for (let projectile = 0; projectile < wholeProjectilesEarly; projectile++) {
            const next = convolve(attackDist, perProj);
            if (!next) return null;
            attackDist = next;
        }
        if (fractionalProjectileEarly > 0) {
            const withFrac = convolve(attackDist, perProj);
            if (!withFrac) return null;
            const mixed = new Map<string, { counts: number[]; probability: number }>();
            for (const outcome of attackDist.values()) {
                addOutcome(mixed, [...outcome.counts], outcome.probability * (1 - fractionalProjectileEarly));
            }
            for (const outcome of withFrac.values()) {
                addOutcome(mixed, [...outcome.counts], outcome.probability * fractionalProjectileEarly);
            }
            if (mixed.size > outcomeLimit) return null;
            attackDist = mixed;
        }
        const totalProb = [...attackDist.values()].reduce((sum, outcome) => sum + outcome.probability, 0);
        if (totalProb <= 0) return null;
        return [...attackDist.values()]
            .sort((left, right) => {
                for (let index = 0; index < uniqueTypes.length; index++) {
                    const difference = (left.counts[index] ?? 0) - (right.counts[index] ?? 0);
                    if (difference !== 0) return difference;
                }
                return 0;
            })
            .map((outcome) => ({
                counts: Object.fromEntries(uniqueTypes.map((type, index) => [type, outcome.counts[index] ?? 0])) as
                    Partial<Record<StatusDamageType, number>>,
                probability: outcome.probability / totalProb,
            }));
    }
    const strides = new Array<number>(typeCount);
    for (let i = typeCount - 1, stride = 1; i >= 0; i--) {
        strides[i] = stride;
        stride *= radix;
    }

    let perProjectile = new Map<number, number>([[0, 1]]);
    const applyRoll = (dist: Map<number, number>, rollProbability: number): Map<number, number> | null => {
        let selectedMass = 0;
        const selectedProbs = new Array<number>(typeCount);
        for (let i = 0; i < typeCount; i++) {
            const p = typeProbabilities[i]! * rollProbability;
            selectedProbs[i] = p;
            selectedMass += p;
        }
        if (selectedMass > 1 + 1e-9) return null;
        const untrackedProbability = Math.max(0, 1 - selectedMass);
        const next = new Map<number, number>();
        for (const [code, prob] of dist) {
            const pStay = prob * untrackedProbability;
            if (pStay > 0) next.set(code, (next.get(code) ?? 0) + pStay);
            for (let i = 0; i < typeCount; i++) {
                const sp = selectedProbs[i]!;
                if (sp <= 0) continue;
                const stride = strides[i]!;
                const currentCount = Math.floor(code / stride) % radix;
                if (currentCount + 1 > maximumCount) return null;
                const nextCode = code + stride;
                const pMove = prob * sp;
                if (pMove > 0) next.set(nextCode, (next.get(nextCode) ?? 0) + pMove);
            }
        }
        return next.size <= outcomeLimit ? next : null;
    };
    const convolvePacked = (left: Map<number, number>, right: Map<number, number>): Map<number, number> | null => {
        const result = new Map<number, number>();
        for (const [lCode, lProb] of left) {
            for (const [rCode, rProb] of right) {
                let overflow = false;
                for (let i = 0; i < typeCount; i++) {
                    const stride = strides[i]!;
                    const lc = Math.floor(lCode / stride) % radix;
                    const rc = Math.floor(rCode / stride) % radix;
                    if (lc + rc > maximumCount) {
                        overflow = true;
                        break;
                    }
                }
                if (overflow) return null;
                const p = lProb * rProb;
                if (p > 0) {
                    const sumCode = lCode + rCode;
                    result.set(sumCode, (result.get(sumCode) ?? 0) + p);
                    if (result.size > outcomeLimit) return null;
                }
            }
        }
        return result;
    };

    for (let roll = 0; roll < wholeRolls; roll++) {
        const next = applyRoll(perProjectile, 1);
        if (!next) return null;
        perProjectile = next;
    }
    if (fractionalRoll > 0) {
        const next = applyRoll(perProjectile, fractionalRoll);
        if (!next) return null;
        perProjectile = next;
    }

    const wholeProjectiles = Math.floor(projectileCount);
    const fractionalProjectile = projectileCount - wholeProjectiles;
    let attackDistribution = new Map<number, number>([[0, 1]]);
    for (let projectile = 0; projectile < wholeProjectiles; projectile++) {
        const next = convolvePacked(attackDistribution, perProjectile);
        if (!next) return null;
        attackDistribution = next;
    }
    if (fractionalProjectile > 0) {
        const withFractionalProjectile = convolvePacked(attackDistribution, perProjectile);
        if (!withFractionalProjectile) return null;
        const mixed = new Map<number, number>();
        const stayWeight = 1 - fractionalProjectile;
        for (const [code, prob] of attackDistribution) {
            const p = prob * stayWeight;
            if (p > 0) mixed.set(code, (mixed.get(code) ?? 0) + p);
        }
        for (const [code, prob] of withFractionalProjectile) {
            const p = prob * fractionalProjectile;
            if (p > 0) mixed.set(code, (mixed.get(code) ?? 0) + p);
        }
        if (mixed.size > outcomeLimit) return null;
        attackDistribution = mixed;
    }

    let totalProbability = 0;
    for (const prob of attackDistribution.values()) totalProbability += prob;
    if (totalProbability <= 0) return null;
    const sortedCodes = [...attackDistribution.keys()].sort((a, b) => a - b);
    const results: StatusProcCountVectorOutcome[] = new Array(sortedCodes.length);
    for (let k = 0; k < sortedCodes.length; k++) {
        const code = sortedCodes[k]!;
        const counts: Partial<Record<StatusDamageType, number>> = {};
        for (let i = 0; i < typeCount; i++) {
            counts[uniqueTypes[i]!] = Math.floor(code / strides[i]!) % radix;
        }
        results[k] = {
            counts,
            probability: attackDistribution.get(code)! / totalProbability,
        };
    }
    return results;
}

interface StatusTypePresenceOutcome {
    statusMask: number;
    corrosiveCount: number;
    viralCount: number;
    probability: number;
}

/** Exact bounded status-type presence and damage-changing proc-count outcomes for one projectile. */
export function weightedStatusTypePresenceDistributionPerProjectile(
    statusRollCountRaw: number,
    typeProbabilitiesByType: Partial<Record<StatusDamageType, number>>,
    types: readonly StatusDamageType[],
): StatusTypePresenceOutcome[] | null {
    const uniqueTypes = [...new Set(types)];
    const statusRollCount = finiteNonNegative(statusRollCountRaw);
    if (
        uniqueTypes.length === 0 ||
        uniqueTypes.length > MAX_EXACT_JOINT_STATUS_TYPES_PER_EVENT ||
        statusRollCount <= 0 ||
        statusRollCount > MAX_EXACT_JOINT_STATUS_ROLLS_PER_PROJECTILE + 1e-9
    ) return null;

    const probabilities = uniqueTypes.map((type) => clampProbability(typeProbabilitiesByType[type] ?? 0));
    const selectedMass = probabilities.reduce((sum, probability) => sum + probability, 0);
    if (selectedMass <= 0 || selectedMass > 1 + 1e-9) return null;

    const typeBits = new Map(uniqueTypes.map((type, index) => [type, 1 << index]));
    const maskSpace = 1 << uniqueTypes.length;
    const countRadix = Math.ceil(statusRollCount) + 1;
    const encodeOutcome = (statusMask: number, corrosiveCount: number, viralCount: number) =>
        viralCount * countRadix * maskSpace + corrosiveCount * maskSpace + statusMask;
    const applyStatusRoll = (
        outcomes: Map<number, number>,
        rollProbability: number,
    ): Map<number, number> | null => {
        const selectedProbabilities = probabilities.map((probability) => probability * rollProbability);
        const selectedRollMass = selectedProbabilities.reduce((sum, probability) => sum + probability, 0);
        if (selectedRollMass > 1 + 1e-9) return null;

        const next = new Map<number, number>();
        const add = (mask: number, corrosiveCount: number, viralCount: number, probability: number) => {
            if (probability <= 0) return;
            const key = encodeOutcome(mask, corrosiveCount, viralCount);
            next.set(key, (next.get(key) ?? 0) + probability);
        };
        const noProcProbability = Math.max(0, 1 - selectedRollMass);
        for (const [key, probability] of outcomes) {
            const mask = key % maskSpace;
            const corrosiveCount = Math.floor(key / maskSpace) % countRadix;
            const viralCount = Math.floor(key / (countRadix * maskSpace));
            add(mask, corrosiveCount, viralCount, probability * noProcProbability);
            for (let typeIndex = 0; typeIndex < uniqueTypes.length; typeIndex++) {
                const selectedProbability = selectedProbabilities[typeIndex] ?? 0;
                if (selectedProbability <= 0) continue;
                const type = uniqueTypes[typeIndex]!;
                add(
                    mask | (typeBits.get(type) ?? 0),
                    corrosiveCount + (type === "corrosive" ? 1 : 0),
                    viralCount + (type === "viral" ? 1 : 0),
                    probability * selectedProbability,
                );
            }
        }
        return next.size <= Math.min(
            MAX_EXACT_JOINT_STATUS_OUTCOMES,
            maskSpace * countRadix * countRadix,
        ) ? next : null;
    };

    const wholeRolls = Math.floor(statusRollCount);
    const fractionalRoll = statusRollCount - wholeRolls;
    let outcomes = new Map<number, number>([[0, 1]]);
    for (let rollIndex = 0; rollIndex < wholeRolls; rollIndex++) {
        const next = applyStatusRoll(outcomes, 1);
        if (!next) return null;
        outcomes = next;
    }
    if (fractionalRoll > 1e-12) {
        const next = applyStatusRoll(outcomes, fractionalRoll);
        if (!next) return null;
        outcomes = next;
    }

    const totalProbability = [...outcomes.values()].reduce((sum, probability) => sum + probability, 0);
    if (totalProbability <= 0) return null;
    return [...outcomes.entries()]
        .sort(([leftKey], [rightKey]) => {
            const leftMask = leftKey % maskSpace;
            const rightMask = rightKey % maskSpace;
            return leftMask - rightMask ||
                Math.floor(leftKey / maskSpace) % countRadix -
                    Math.floor(rightKey / maskSpace) % countRadix ||
                Math.floor(leftKey / (countRadix * maskSpace)) -
                    Math.floor(rightKey / (countRadix * maskSpace));
        })
        .map(([key, probability]) => ({
            statusMask: key % maskSpace,
            corrosiveCount: Math.floor(key / maskSpace) % countRadix,
            viralCount: Math.floor(key / (countRadix * maskSpace)),
            probability: probability / totalProbability,
        }));
}

/**
 * Bounded joint status outcomes with Tau stacks updated after each projectile.
 * Tau procs from a projectile affect the next projectile, while extra status
 * rolls from Tau can select non-Tau types only. The distribution keeps only
 * requested status counts and falls back when its bounded history exceeds the
 * configured outcome ceiling.
 */
export function weightedTauSequencedProjectileStatusDistribution(
    projectileCountRaw: number,
    statusRollsPerAttackRaw: number,
    typeProbabilitiesByType: Partial<Record<StatusDamageType, number>>,
    trackedTypesRaw: readonly StatusDamageType[],
    startingTauStacksRaw: number,
    tauStackCapRaw: number,
    maximumCount = MAX_EXACT_DOT_PROCS_PER_TYPE,
    maximumOutcomes = 512,
    includeTauStackOutcome = false,
): TauSequencedStatusDistribution | null {
    const projectileCount = finiteNonNegative(projectileCountRaw);
    const trackedTypes = [...new Set(trackedTypesRaw)].filter((type) => type !== "tau");
    const startingTauStacks = finiteNonNegative(startingTauStacksRaw);
    const tauStackCap = Math.max(0, Math.min(10, finiteNonNegative(tauStackCapRaw)));
    if (
        (trackedTypes.length === 0 && !includeTauStackOutcome) || trackedTypes.length > 3 ||
        !Number.isInteger(projectileCount) || projectileCount <= 0 || projectileCount > 12 ||
        Math.abs(startingTauStacks - Math.round(startingTauStacks)) > 1e-9 ||
        startingTauStacks > tauStackCap + 1e-9
    ) return null;

    const typeProbabilities = trackedTypes.map((type) => clampProbability(typeProbabilitiesByType[type] ?? 0));
    const tauProbability = clampProbability(typeProbabilitiesByType.tau ?? 0);
    const trackedProbability = typeProbabilities.reduce((sum, probability) => sum + probability, 0);
    if (trackedProbability + tauProbability > 1 + 1e-9) return null;

    interface ProjectileOutcome {
        counts: number[];
        tauApplications: number;
        probability: number;
    }
    interface SequenceOutcome {
        counts: number[];
        tauStacks: number;
        countsByProjectile: number[][];
        probability: number;
    }
    const vectorKey = (counts: readonly number[]) => counts.join(",");
    const addProjectileOutcome = (
        distribution: Map<string, ProjectileOutcome>,
        outcome: ProjectileOutcome,
    ) => {
        if (outcome.probability <= 0) return;
        const key = `${vectorKey(outcome.counts)}|${outcome.tauApplications}`;
        const existing = distribution.get(key);
        if (existing) existing.probability += outcome.probability;
        else distribution.set(key, outcome);
    };
    const applyRoll = (
        distribution: Map<string, ProjectileOutcome>,
        rollChance: number,
        includeTau: boolean,
    ): Map<string, ProjectileOutcome> | null => {
        const selectedProbabilities = [
            ...typeProbabilities,
            ...(includeTau ? [tauProbability] : []),
        ].map((probability) => probability * rollChance);
        const selectedMass = selectedProbabilities.reduce((sum, probability) => sum + probability, 0);
        if (selectedMass > 1 + 1e-9) return null;
        const next = new Map<string, ProjectileOutcome>();
        for (const outcome of distribution.values()) {
            addProjectileOutcome(next, {
                ...outcome,
                counts: [...outcome.counts],
                probability: outcome.probability * Math.max(0, 1 - selectedMass),
            });
            for (let typeIndex = 0; typeIndex < trackedTypes.length; typeIndex++) {
                const probability = selectedProbabilities[typeIndex] ?? 0;
                if (probability <= 0) continue;
                const counts = [...outcome.counts];
                counts[typeIndex] = (counts[typeIndex] ?? 0) + 1;
                if (counts[typeIndex]! > maximumCount) return null;
                addProjectileOutcome(next, {
                    ...outcome,
                    counts,
                    probability: outcome.probability * probability,
                });
            }
            if (includeTau && tauProbability > 0) {
                const tauProcProbability = selectedProbabilities[trackedTypes.length] ?? 0;
                if (tauProcProbability > 0) {
                    addProjectileOutcome(next, {
                        ...outcome,
                        counts: [...outcome.counts],
                        tauApplications: outcome.tauApplications + 1,
                        probability: outcome.probability * tauProcProbability,
                    });
                }
            }
        }
        return next.size <= maximumOutcomes ? next : null;
    };
    const applyAttemptSeries = (
        initial: Map<string, ProjectileOutcome>,
        expectedRolls: number,
        includeTau: boolean,
    ): Map<string, ProjectileOutcome> | null => {
        const wholeRolls = Math.floor(expectedRolls + 1e-12);
        const fractionalRoll = expectedRolls - wholeRolls;
        if (wholeRolls > 16) return null;
        let distribution = initial;
        for (let index = 0; index < wholeRolls; index++) {
            const next = applyRoll(distribution, 1, includeTau);
            if (!next) return null;
            distribution = next;
        }
        if (fractionalRoll > 1e-12) {
            const next = applyRoll(distribution, fractionalRoll, includeTau);
            if (!next) return null;
            distribution = next;
        }
        return distribution;
    };
    const statusChancePerProjectile = finiteNonNegative(statusRollsPerAttackRaw) / projectileCount;
    if (statusChancePerProjectile > 16) return null;
    let sequences = new Map<string, SequenceOutcome>([[
        `${Math.round(startingTauStacks)}|`,
        {
            tauStacks: Math.round(startingTauStacks),
            counts: trackedTypes.map(() => 0),
            countsByProjectile: [],
            probability: 1,
        },
    ]]);
    for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
        const nextSequences = new Map<string, SequenceOutcome>();
        for (const sequence of sequences.values()) {
            const vulnerability = 1 + Math.min(1, Math.min(10, sequence.tauStacks) * 0.1);
            let projectileOutcomes = new Map<string, ProjectileOutcome>([[
                `${vectorKey(trackedTypes.map(() => 0))}|0`,
                { counts: trackedTypes.map(() => 0), tauApplications: 0, probability: 1 },
            ]]);
            const baseDistribution = applyAttemptSeries(projectileOutcomes, statusChancePerProjectile, true);
            if (!baseDistribution) return null;
            projectileOutcomes = baseDistribution;
            const extraRolls = statusChancePerProjectile * (vulnerability - 1);
            if (extraRolls > 1e-12) {
                const bonusDistribution = applyAttemptSeries(projectileOutcomes, extraRolls, false);
                if (!bonusDistribution) return null;
                projectileOutcomes = bonusDistribution;
            }
            const projectileTotal = [...projectileOutcomes.values()].reduce(
                (sum, outcome) => sum + outcome.probability,
                0,
            );
            if (projectileTotal <= 0) return null;
            for (const outcome of projectileOutcomes.values()) {
                const counts = sequence.counts.map((count, index) => count + (outcome.counts[index] ?? 0));
                if (counts.some((count) => count > maximumCount)) return null;
                const countsByProjectile = [
                    ...sequence.countsByProjectile,
                    outcome.counts,
                ];
                const tauStacks = Math.min(tauStackCap, sequence.tauStacks + outcome.tauApplications);
                const patternKey = countsByProjectile.map(vectorKey).join(";");
                const key = `${tauStacks}|${patternKey}`;
                const probability = sequence.probability * outcome.probability / projectileTotal;
                const existing = nextSequences.get(key);
                if (existing) existing.probability += probability;
                else nextSequences.set(key, {
                    tauStacks,
                    counts,
                    countsByProjectile,
                    probability,
                });
            }
        }
        if (nextSequences.size > maximumOutcomes) return null;
        sequences = nextSequences;
    }

    const totalProbability = [...sequences.values()].reduce((sum, outcome) => sum + outcome.probability, 0);
    if (totalProbability <= 0) return null;
    const finalSequences = [...sequences.values()];
    const totalOutcomesByCounts = new Map<string, StatusProcCountVectorOutcome>();
    const projectileOutcomesByPattern = new Map<string, StatusProcCountVectorOutcome>();
    const outputTypes = includeTauStackOutcome ? [...trackedTypes, "tau" as const] : trackedTypes;
    const countMassByType = new Map<StatusDamageType, Map<number, number>>(
        outputTypes.map((type) => [type, new Map<number, number>()]),
    );
    const presenceByType = Object.fromEntries(outputTypes.map((type) => [type, 0])) as
        Partial<Record<StatusDamageType, number>>;
    const applicationsByType = Object.fromEntries(outputTypes.map((type) => [type, 0])) as
        Partial<Record<StatusDamageType, number>>;
    const perProjectilePresence = Array.from(
        { length: projectileCount },
        () => ({} as Partial<Record<StatusDamageType, number>>),
    );
    for (const sequence of finalSequences) {
        const probability = sequence.probability / totalProbability;
        const addedTauStacks = sequence.tauStacks - startingTauStacks;
        const counts = Object.fromEntries(trackedTypes.map((type, index) => [
            type,
            sequence.counts[index] ?? 0,
        ])) as Partial<Record<StatusDamageType, number>>;
        if (includeTauStackOutcome) counts.tau = addedTauStacks;
        const countsByProjectile = sequence.countsByProjectile.map((projectileCounts) =>
            Object.fromEntries(trackedTypes.map((type, index) => [
                type,
                projectileCounts[index] ?? 0,
            ])) as Partial<Record<StatusDamageType, number>>,
        );
        const countKey = vectorKey(includeTauStackOutcome
            ? [...sequence.counts, addedTauStacks]
            : sequence.counts);
        const countOutcome = totalOutcomesByCounts.get(countKey);
        if (countOutcome) countOutcome.probability += probability;
        else totalOutcomesByCounts.set(countKey, { counts, probability });
        const patternKey = sequence.countsByProjectile.map(vectorKey).join(";") +
            (includeTauStackOutcome ? `|tau:${addedTauStacks}` : "");
        const projectileOutcome = projectileOutcomesByPattern.get(patternKey);
        if (projectileOutcome) projectileOutcome.probability += probability;
        else projectileOutcomesByPattern.set(patternKey, { counts, countsByProjectile, probability });
        for (let typeIndex = 0; typeIndex < trackedTypes.length; typeIndex++) {
            const type = trackedTypes[typeIndex]!;
            const count = sequence.counts[typeIndex] ?? 0;
            applicationsByType[type] = finiteNonNegative(applicationsByType[type] ?? 0) + count * probability;
            if (count > 0) presenceByType[type] = finiteNonNegative(presenceByType[type] ?? 0) + probability;
            const distribution = countMassByType.get(type)!;
            distribution.set(count, (distribution.get(count) ?? 0) + probability);
            for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
                if ((sequence.countsByProjectile[projectileIndex]?.[typeIndex] ?? 0) > 0) {
                    const perProjectile = perProjectilePresence[projectileIndex]!;
                    perProjectile[type] = finiteNonNegative(perProjectile[type] ?? 0) + probability;
                }
            }
        }
        if (includeTauStackOutcome) {
            applicationsByType.tau = finiteNonNegative(applicationsByType.tau ?? 0) + addedTauStacks * probability;
            if (addedTauStacks > 0) {
                presenceByType.tau = finiteNonNegative(presenceByType.tau ?? 0) + probability;
            }
            const tauDistribution = countMassByType.get("tau")!;
            tauDistribution.set(addedTauStacks, (tauDistribution.get(addedTauStacks) ?? 0) + probability);
        }
    }
    const types = [...outputTypes];
    const toOutcome = (outcome: StatusProcCountVectorOutcome): StatusProcCountVectorOutcome => ({
        counts: outcome.counts,
        probability: outcome.probability,
    });
    const ordinaryCountDistributions = Object.fromEntries(outputTypes.map((type) => [
        type,
        [...countMassByType.get(type)!.entries()]
            .sort(([left], [right]) => left - right)
            .map(([count, probability]) => ({ count, probability })),
    ])) as Partial<Record<StatusDamageType, StatusProcCountOutcome[]>>;
    return {
        jointProcCountDistribution: {
            types,
            outcomes: [...totalOutcomesByCounts.values()].map(toOutcome),
            projectileOutcomes: [...projectileOutcomesByPattern.values()],
        },
        ordinaryApplications: applicationsByType,
        ordinaryPresenceProbabilities: presenceByType,
        ordinaryCountDistributions,
        perProjectilePresence,
    };
}

/**
 * Bounded joint status outcomes retaining which projectile applied each proc.
 * It retains each projectile's full status-count vector, including up to 511
 * ordinary rolls and a fractional final roll per projectile. Unsupported or
 * over-budget attacks keep the aggregate status-count path.
 */
export function weightedProjectileStatusProcCountVectorDistribution(
    projectileCountRaw: number,
    statusRollsPerAttackRaw: number,
    typeProbabilitiesByType: Partial<Record<StatusDamageType, number>>,
    types: readonly StatusDamageType[],
    maximumCount = MAX_EXACT_DOT_PROCS_PER_TYPE,
    maximumOutcomes = 512,
): StatusProcCountVectorOutcome[] | null {
    const projectileCount = finiteNonNegative(projectileCountRaw);
    const uniqueTypes = [...new Set(types)];
    if (
        uniqueTypes.length === 0 || uniqueTypes.length > 3 ||
        !Number.isInteger(projectileCount) || projectileCount <= 0 || projectileCount > 12
    ) return null;

    const statusRollsPerProjectile = finiteNonNegative(statusRollsPerAttackRaw) / projectileCount;
    if (
        statusRollsPerProjectile <= 0 ||
        statusRollsPerProjectile > MAX_EXACT_JOINT_STATUS_ROLLS_PER_PROJECTILE + 1e-9
    ) return null;
    const typeProbabilities = uniqueTypes.map((type) => clampProbability(typeProbabilitiesByType[type] ?? 0));
    const selectedProbability = typeProbabilities.reduce((sum, probability) => sum + probability, 0);
    if (selectedProbability > 1 + 1e-9) return null;

    const perProjectileOutcomes = weightedStatusProcCountVectorDistribution(
        1,
        statusRollsPerProjectile,
        Object.fromEntries(uniqueTypes.map((type, index) => [type, typeProbabilities[index]])) as
            Partial<Record<StatusDamageType, number>>,
        uniqueTypes,
        maximumCount,
        maximumOutcomes,
    );
    if (!perProjectileOutcomes) return null;

    let outcomes: StatusProcCountVectorOutcome[] = [{ counts: {}, countsByProjectile: [], probability: 1 }];
    for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
        const next = new Map<string, StatusProcCountVectorOutcome>();
        for (const outcome of outcomes) {
            for (const projectileOutcome of perProjectileOutcomes) {
                if (projectileOutcome.probability <= 0) continue;
                const counts = { ...outcome.counts };
                let exceededCountCap = false;
                for (const type of uniqueTypes) {
                    counts[type] = (counts[type] ?? 0) + (projectileOutcome.counts[type] ?? 0);
                    if (counts[type]! > maximumCount) exceededCountCap = true;
                }
                if (exceededCountCap) return null;
                const countsByProjectile = [
                    ...(outcome.countsByProjectile ?? []),
                    projectileOutcome.counts,
                ];
                const patternKey = countsByProjectile.map((row) => uniqueTypes
                    .map((type) => row[type] ?? 0)
                    .join(","))
                    .join(";");
                const probability = outcome.probability * projectileOutcome.probability;
                const existing = next.get(patternKey);
                if (existing) existing.probability += probability;
                else next.set(patternKey, { counts, countsByProjectile, probability });
            }
        }
        if (next.size > maximumOutcomes) return null;
        outcomes = [...next.values()];
    }

    const totalProbability = outcomes.reduce((sum, outcome) => sum + outcome.probability, 0);
    return totalProbability > 0
        ? outcomes.map((outcome) => ({ ...outcome, probability: outcome.probability / totalProbability }))
        : null;
}
