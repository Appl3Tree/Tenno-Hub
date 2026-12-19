import {
    DAMAGE_TYPES,
    STATUS_DAMAGE_TYPES,
    enemyArmorDamageMultiplier,
    factionDamageTypeModifier,
    type StatusDamageType,
} from "./damageRuleset";
import type { WeaponAutoSpoolCadenceRule } from "../catalog/weaponCatalog";
import { getMagazineAttackPosition } from "./weaponDamageRamp";
import type { AttachedAttackTickProfile, DirectHitReloadSpeedRule } from "./damageCalc";

export type TargetDamagePool = "overguard" | "shields" | "health";

// Treat arithmetic roundoff as equality without expiring a real, later event early.
export function isAfterEncounterTime(left: number, right: number): boolean {
    if (!Number.isFinite(left) || !Number.isFinite(right)) return left > right;
    const roundoff = 4 * Number.EPSILON * Math.max(1, Math.abs(left), Math.abs(right));
    return left - right > roundoff;
}

export function countActiveExpiries(expiries: readonly number[] | undefined, eventTime: number): number {
    if (!expiries || expiries.length === 0) return 0;
    let count = 0;
    for (let i = 0; i < expiries.length; i++) {
        if (!isAfterEncounterTime(eventTime, expiries[i]!)) count++;
    }
    return count;
}

export function countAfterExpiries(expiries: readonly number[] | undefined, eventTime: number): number {
    if (!expiries || expiries.length === 0) return 0;
    let count = 0;
    for (let i = 0; i < expiries.length; i++) {
        if (isAfterEncounterTime(expiries[i]!, eventTime)) count++;
    }
    return count;
}

export function hasAfterExpiries(expiries: readonly number[] | undefined, eventTime: number): boolean {
    if (!expiries || expiries.length === 0) return false;
    for (let i = 0; i < expiries.length; i++) {
        if (isAfterEncounterTime(expiries[i]!, eventTime)) return true;
    }
    return false;
}

const _hashF64 = new Float64Array(1);

const _hashU32 = new Uint32Array(_hashF64.buffer);

export function mixHashU32(h: number, v: number): number {
    return Math.imul(h ^ v, 0x01000193) | 0;
}

export function mixHashNum(h: number, value: number): number {
    if (value === 0) return mixHashU32(h, 0);
    if (Number.isNaN(value)) return mixHashU32(h, 0x7ff80000);
    _hashF64[0] = value;
    h = mixHashU32(h, _hashU32[0]!);
    return mixHashU32(h, _hashU32[1]!);
}

export function mixHashOptNum(h: number, value: number | null | undefined, sentinel: number): number {
    return value === null || value === undefined ? mixHashU32(h, sentinel) : mixHashNum(h, value);
}

export function mixHashNumArray(h: number, arr: readonly number[]): number {
    h = mixHashU32(h, arr.length);
    for (let i = 0; i < arr.length; i++) {
        h = mixHashNum(h, arr[i]!);
    }
    return h;
}

export function sameNum(a: number, b: number): boolean {
    return a === b || (Number.isNaN(a) && Number.isNaN(b));
}

export function sameOptNum(a: number | null | undefined, b: number | null | undefined): boolean {
    if (a === null || a === undefined) return b === null || b === undefined;
    if (b === null || b === undefined) return false;
    return sameNum(a, b);
}

export function sameNumArray(a: readonly number[], b: readonly number[]): boolean {
    const len = a.length;
    if (len !== b.length) return false;
    for (let i = 0; i < len; i++) {
        if (!sameNum(a[i]!, b[i]!)) return false;
    }
    return true;
}

export const MAX_ENCOUNTER_ATTACK_DAMAGE_OUTCOMES = 64;

export const DOT_STATUS_COUNT_BITS = 9;

// Twenty-four nine-bit cohort slots span 216 bits; BigInt is required for the packed mask.
export const DOT_STATUS_COUNT_MASK = (1n << BigInt(DOT_STATUS_COUNT_BITS)) - 1n;

export const MAX_EXACT_DOT_PROCS_PER_TYPE = 511;

export const MAX_EXACT_JOINT_PROJECTILE_COUNT = 16;

export const MAX_EXACT_JOINT_STATUS_TYPES_PER_EVENT = STATUS_DAMAGE_TYPES.length;

export const MAX_EXACT_JOINT_STATUS_OUTCOMES = 65_536;

export const MAX_EXACT_JOINT_STATUS_ROLLS_PER_PROJECTILE = 511;

// These proc effects do not change later single-target hit damage in the same
// trigger. Damage-changing, pool-changing, and immediate-DoT types stay out.
export const NEUTRAL_SAME_VOLLEY_STATUS_TYPES = new Set<StatusDamageType>([
    "impact",
    "radiation",
    "void",
]);

export const PROJECTILE_DOT_DAMAGE_KEY_ORDER: readonly StatusDamageType[] = [
    "blast", "electricity", "gas", "heat", "slash", "toxin",
];

export function armorFromRemainingBase(initialScaledArmor: number, remainingBaseArmor: number, armorLevelMultiplier: number): number {
    return Math.min(
        finiteNonNegative(initialScaledArmor),
        finiteNonNegative(remainingBaseArmor) * finiteNonNegative(armorLevelMultiplier),
    );
}

export type MagneticBreakSourcePool = "overguard" | "shields";

export interface ScheduledStatusTick {
    time: number;
    sequence: number;
    type: StatusDamageType | "coldFreezeEnd" | "nightwatchNapalm" | "attachedAttackDamage" | "magneticBreakElectricity";
    damage: number;
    /** Pool that received a conditional Magnetic-break proc when the pool is mixed. */
    forcedTargetPool?: TargetDamagePool;
    /** Magnetic break ticks apply only to pool histories containing this break event. */
    magneticBreakSourcePool?: MagneticBreakSourcePool;
    magneticBreakEventId?: number;
    magneticBreakSourceTime?: number;
    magneticBreakLastTickTime?: number;
    /** Exact per-stack tick seed when bounded Magnetic stack histories are retained. */
    magneticBreakDamagePerStackPerTick?: number;
    /** Heat stacks share one refreshable tick stream; resolve its damage when the tick lands. */
    dynamicHeat?: boolean;
    /** Expected overlapping blaze count for this Nightwatch Napalm tick. */
    napalmProjectiles?: number;
    /** Profile for a delayed direct-damage tick attached to an earlier attack. */
    attachedAttackDamageProfile?: AttachedAttackTickProfile;
    /** Per-proc expected/conditional damage for bounded status-presence histories. */
    statusDamageContributions?: ScheduledStatusDamageContribution[];
}

export interface ScheduledStatusDamageContribution {
    eventId: number;
    statusCountMask: bigint;
    statusCountShift: number;
    expectedDamage: number;
    damageWhenPresent: number;
    damagePerStatusProc?: number;
    branchTracked: boolean;
    expiresAfterTick: boolean;
}

export interface HeatArmorStripState {
    firstAppliedAt: number;
    lastAppliedAt: number;
    durationSeconds: number;
    /** Active-status weight: a probability in mean-field state, or one in a discrete history. */
    activeWeight: number;
    /** Exact active Heat DoT proc count while a bounded encounter history is retained. */
    activeProcStacks?: number;
    /** Exact sum of per-proc Heat tick seeds while the same history is retained. */
    activeProcTickDamage?: number;
    /** Exact shared Heat accumulator tick for the active history. */
    activeAccumulatorDamage?: number;
}

export interface StatusTickTargetInput {
    faction: string;
    armor: number;
    magneticDefenseDamageBonus?: number;
    viralHealthDamageBonus?: number;
    toxinBypassesShields?: boolean;
}

/** Apply one already-calculated status tick to the target's current active pool. */
export function calculateStatusTickToTargetPools(
    input: StatusTickTargetInput,
    pools: Record<TargetDamagePool, number>,
    type: StatusDamageType,
    amount: number,
): Record<TargetDamagePool, number> {
    const damage = finiteNonNegative(amount);
    const dealt = zeroPools();
    if (damage <= 0) return dealt;
    const magneticMultiplier = Math.max(0, 1 + finiteSigned(input.magneticDefenseDamageBonus ?? 0));
    // Slash Bleed uses Cinematic/True damage. Other typed status damage follows
    // the target faction modifier regardless of which defense pool is active.
    const isSlashBleed = type === "slash";
    const typeMultiplier = isSlashBleed
        ? 1
        : Math.max(0, 1 + factionDamageTypeModifier(input.faction, type));

    if (pools.overguard > 0) {
        dealt.overguard = Math.min(pools.overguard, damage * typeMultiplier * magneticMultiplier);
        return dealt;
    }

    const toxinBypassesShields = type === "toxin" && input.toxinBypassesShields !== false;
    if (pools.shields > 0 && !toxinBypassesShields) {
        dealt.shields = Math.min(pools.shields, damage * typeMultiplier * magneticMultiplier);
        return dealt;
    }

    // Slash status uses Cinematic damage and bypasses Armor, while still hitting
    // the target's active pool.
    const viralMultiplier = Math.max(0, 1 + finiteSigned(input.viralHealthDamageBonus ?? 0));
    const armorMultiplier = isSlashBleed ? 1 : enemyArmorDamageMultiplier(input.armor);
    const hasArmor = Number.isFinite(input.armor) && input.armor > 0 && !isSlashBleed;
    const healthDamage = damage * typeMultiplier * viralMultiplier;
    const mitigatedHealthDamage = hasArmor
        ? Math.max(1, healthDamage * armorMultiplier)
        : healthDamage;
    dealt.health = Math.min(pools.health, mitigatedHealthDamage);
    return dealt;
}

export function zeroPools(): Record<TargetDamagePool, number> {
    return { overguard: 0, shields: 0, health: 0 };
}

export function addPools(
    target: Record<TargetDamagePool, number>,
    amount: Record<TargetDamagePool, number>,
): void {
    target.overguard += amount.overguard;
    target.shields += amount.shields;
    target.health += amount.health;
}

export function subtractPools(
    target: Record<TargetDamagePool, number>,
    amount: Record<TargetDamagePool, number>,
): void {
    for (const pool of TARGET_POOLS) target[pool] = Math.max(0, target[pool] - amount[pool]);
}

export function sumPools(pools: Record<TargetDamagePool, number>): number {
    return TARGET_POOLS.reduce((sum, pool) => sum + pools[pool], 0);
}

function allPoolsEmpty(pools: Record<TargetDamagePool, number>): boolean {
    return TARGET_POOLS.every((pool) => pools[pool] <= Number.EPSILON);
}

export interface AttackEventTiming {
    initialAttackDelaySeconds?: number;
    attackIntervalSeconds: number;
    shotsPerMagazine: number;
    reloadDurationSeconds: number;
    burstCount?: number;
    burstDelaySeconds?: number;
    burstCycleRate?: number;
    autoSpoolCadenceRule?: WeaponAutoSpoolCadenceRule;
}

const autoSpoolIntervalRatePrefixCache = new WeakMap<WeaponAutoSpoolCadenceRule, readonly number[]>();

function getAutoSpoolIntervalRatePrefixes(rule: WeaponAutoSpoolCadenceRule): readonly number[] {
    const cached = autoSpoolIntervalRatePrefixCache.get(rule);
    if (cached) return cached;

    const roundsToFullRate = Math.max(1, Math.floor(finiteNonNegative(rule.roundsToFullRate)));
    const startingRateFraction = finiteNonNegative(rule.startingRateFraction);
    const rateIncreasePerShotFraction = finiteNonNegative(rule.rateIncreasePerShotFraction);
    const prefixes = [0];
    // An interval after k previous hits uses the starting rate plus k
    // Wiki-listed increments. Any initial charge delay is added separately.
    for (let roundsFired = 1; roundsFired <= roundsToFullRate; roundsFired++) {
        const rateFraction = roundsFired >= roundsToFullRate
            ? 1
            : Math.min(1, startingRateFraction + roundsFired * rateIncreasePerShotFraction);
        prefixes.push(prefixes[prefixes.length - 1] + 1 / Math.max(0.05, rateFraction));
    }

    autoSpoolIntervalRatePrefixCache.set(rule, prefixes);
    return prefixes;
}

function sumAutoSpoolIntervals(
    intervalCount: number,
    baseIntervalSeconds: number,
    rule: WeaponAutoSpoolCadenceRule,
): number {
    const prefixes = getAutoSpoolIntervalRatePrefixes(rule);
    const rampIntervals = Math.min(intervalCount, prefixes.length - 1);
    const fullRateIntervals = Math.max(0, intervalCount - rampIntervals);
    return baseIntervalSeconds * (prefixes[rampIntervals] + fullRateIntervals);
}

function getPreviousMagazineLengthCounts(
    magazineIndex: number,
    attacksPerMagazine: number,
): { shorterMagazineCount: number; longerMagazineCount: number; shorterMagazineAttacks: number } {
    const average = Number.isFinite(attacksPerMagazine) && attacksPerMagazine > 0
        ? Math.max(1, attacksPerMagazine)
        : 1;
    const completedMagazines = Math.max(0, Math.floor(magazineIndex));
    const shorterMagazineAttacks = Math.max(1, Math.floor(average + 1e-9));
    const totalCompletedAttacks = Math.floor(completedMagazines * average + 1e-9);
    const longerMagazineCount = Math.max(
        0,
        Math.min(completedMagazines, totalCompletedAttacks - completedMagazines * shorterMagazineAttacks),
    );
    return {
        shorterMagazineCount: completedMagazines - longerMagazineCount,
        longerMagazineCount,
        shorterMagazineAttacks,
    };
}

/** Time from encounter start to an indexed event, including initial charge, burst gaps, and reloads. */
export function attackEventTime(index: number, timing: AttackEventTiming): number {
    const initialAttackDelay = finiteNonNegative(timing.initialAttackDelaySeconds ?? 0);
    if (index <= 0) return initialAttackDelay;
    const burstCount = Number.isFinite(timing.burstCount)
        ? Math.max(1, Math.floor(timing.burstCount ?? 1))
        : 1;
    const burstDelay = finiteNonNegative(timing.burstDelaySeconds ?? 0);
    const burstCycleRate = finiteNonNegative(timing.burstCycleRate ?? 0);
    if (burstCount <= 1 || burstCycleRate <= 0) {
        const spoolRule = timing.autoSpoolCadenceRule;
        if (spoolRule) {
            const position = getMagazineAttackPosition(index, timing.shotsPerMagazine);
            const previousMagazines = getPreviousMagazineLengthCounts(
                position.magazineIndex,
                timing.shotsPerMagazine,
            );
            const priorMagazineIntervalSeconds =
                previousMagazines.shorterMagazineCount * sumAutoSpoolIntervals(
                    previousMagazines.shorterMagazineAttacks,
                    timing.attackIntervalSeconds,
                    spoolRule,
                ) +
                previousMagazines.longerMagazineCount * sumAutoSpoolIntervals(
                    previousMagazines.shorterMagazineAttacks + 1,
                    timing.attackIntervalSeconds,
                    spoolRule,
                );
            const currentMagazineIntervalSeconds = sumAutoSpoolIntervals(
                position.attackIndexInMagazine,
                timing.attackIntervalSeconds,
                spoolRule,
            );
            return initialAttackDelay + priorMagazineIntervalSeconds +
                position.magazineIndex * timing.reloadDurationSeconds +
                currentMagazineIntervalSeconds;
        }
        const position = getMagazineAttackPosition(index, timing.shotsPerMagazine);
        return initialAttackDelay + index * timing.attackIntervalSeconds +
            position.magazineIndex * timing.reloadDurationSeconds;
    }

    // `shotsPerMagazine` is the effective number of fired attacks before the
    // magazine empties, including attacks granted by ammo efficiency. The
    // burst schedule groups those events into trigger pulls. Work from the
    // shot's magazine position so a four-shot burst does not multiply the
    // magazine by four before inserting a reload. This also keeps a partial
    // final burst in the same magazine when its size is not divisible by the
    // burst count.
    const position = getMagazineAttackPosition(index, timing.shotsPerMagazine);
    const previousMagazines = getPreviousMagazineLengthCounts(
        position.magazineIndex,
        timing.shotsPerMagazine,
    );
    const shorterShots = previousMagazines.shorterMagazineAttacks;
    const priorTriggers = previousMagazines.shorterMagazineCount * Math.ceil(shorterShots / burstCount) +
        previousMagazines.longerMagazineCount * Math.ceil((shorterShots + 1) / burstCount);
    const priorShots = previousMagazines.shorterMagazineCount * shorterShots +
        previousMagazines.longerMagazineCount * (shorterShots + 1);
    const triggerInMagazine = Math.floor(position.attackIndexInMagazine / burstCount);
    const shotInBurst = position.attackIndexInMagazine % burstCount;
    const burstCycleSeconds = 1 / burstCycleRate + (burstCount - 1) * burstDelay;
    // A partial final burst has fewer intra-burst delays. Each completed
    // trigger still contributes one interval before the next trigger.
    return initialAttackDelay + priorTriggers / burstCycleRate +
        (priorShots - priorTriggers) * burstDelay +
        position.magazineIndex * timing.reloadDurationSeconds +
        triggerInMagazine * burstCycleSeconds +
        shotInBurst * burstDelay;
}

/**
 * Build an encounter clock for direct-hit reload effects. These rules assume
 * each selected direct-hit event lands; the hit refreshes the timer, then the
 * next reload uses the reduced duration only if the buff is active when that
 * reload begins. The base clock supplies burst and Auto-Spool intervals.
 */
export function getReloadDurationAfterHit(
    index: number,
    hitTime: number,
    timing: AttackEventTiming,
    rule?: DirectHitReloadSpeedRule,
): number {
    const duration = finiteNonNegative(rule?.durationSeconds ?? 0);
    const reducedReload = finiteNonNegative(rule?.reloadDurationSeconds ?? 0);
    if (!rule || duration <= 0 || reducedReload >= timing.reloadDurationSeconds) {
        return timing.reloadDurationSeconds;
    }
    const interval = attackEventTime(index + 1, timing) - attackEventTime(index, timing);
    const reloadStart = hitTime + interval - timing.reloadDurationSeconds;
    return isAfterEncounterTime(hitTime + duration, reloadStart)
        ? reducedReload
        : timing.reloadDurationSeconds;
}

export function createAttackEventTimeResolver(
    timing: AttackEventTiming,
    rule?: DirectHitReloadSpeedRule,
): (index: number) => number {
    const durationSeconds = finiteNonNegative(rule?.durationSeconds ?? 0);
    const buffedReloadDurationSeconds = finiteNonNegative(rule?.reloadDurationSeconds ?? 0);
    if (
        !rule ||
        durationSeconds <= 0 ||
        timing.reloadDurationSeconds <= 0 ||
        buffedReloadDurationSeconds >= timing.reloadDurationSeconds
    ) return (index) => attackEventTime(index, timing);

    const attackTimes = [attackEventTime(0, timing)];
    let shortenedReloads = 0;
    return (requestedIndex) => {
        const index = Math.max(0, Math.floor(requestedIndex));
        while (attackTimes.length <= index) {
            const previousIndex = attackTimes.length - 1;
            const previousAttackTime = attackTimes[previousIndex];
            const previousPosition = getMagazineAttackPosition(previousIndex, timing.shotsPerMagazine);
            if (previousPosition.attackIndexInMagazine === previousPosition.attacksInMagazine - 1) {
                if (getReloadDurationAfterHit(previousIndex, previousAttackTime, timing, rule) <
                    timing.reloadDurationSeconds) shortenedReloads++;
            }
            // Anchor to the base schedule so repeated additions cannot drift
            // across a fixed-window or status deadline.
            const nextAttackTime = attackEventTime(previousIndex + 1, timing) -
                shortenedReloads * (timing.reloadDurationSeconds - buffedReloadDurationSeconds);
            attackTimes.push(nextAttackTime);
        }
        return attackTimes[index];
    };
}

export function isEncounterTargetDefeated(
    initialHealth: number,
    pools: Record<TargetDamagePool, number>,
): boolean {
    return initialHealth > 0 ? pools.health <= Number.EPSILON : allPoolsEmpty(pools);
}

export function heapPush(heap: ScheduledStatusTick[], item: ScheduledStatusTick): void {
    let index = heap.length;
    heap.push(item);
    while (index > 0) {
        const parent = (index - 1) >> 1;
        if (compareTicks(heap[parent], item) <= 0) break;
        heap[index] = heap[parent];
        index = parent;
    }
    heap[index] = item;
}

export function heapPop(heap: ScheduledStatusTick[]): ScheduledStatusTick | undefined {
    if (heap.length === 0) return undefined;
    const first = heap[0];
    const last = heap.pop()!;
    if (heap.length === 0) return first;
    let index = 0;
    while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= heap.length) break;
        const child = right < heap.length && compareTicks(heap[right], heap[left]) < 0 ? right : left;
        if (compareTicks(last, heap[child]) <= 0) break;
        heap[index] = heap[child];
        index = child;
    }
    heap[index] = last;
    return first;
}

function compareTicks(left: ScheduledStatusTick, right: ScheduledStatusTick): number {
    if (isAfterEncounterTime(left.time, right.time)) return 1;
    if (isAfterEncounterTime(right.time, left.time)) return -1;

    const typeOrder = scheduledTickTypeOrder(left.type) - scheduledTickTypeOrder(right.type);
    return typeOrder || left.sequence - right.sequence;
}

// Tied scheduled damage can cross defense-pool boundaries. Use the catalog
// damage-type order so property insertion cannot choose which pool a tick sees;
// this is a deterministic model convention, not a verified engine ordering.
function scheduledTickTypeOrder(type: ScheduledStatusTick["type"]): number {
    if (type === "magneticBreakElectricity") return DAMAGE_TYPES.indexOf("electricity");
    if (type === "nightwatchNapalm") return DAMAGE_TYPES.indexOf("heat");
    if (type === "coldFreezeEnd") return DAMAGE_TYPES.length;
    if (type === "attachedAttackDamage") return DAMAGE_TYPES.length + 1;
    return DAMAGE_TYPES.indexOf(type);
}

export function finiteNonNegative(value: number): number {
    return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function finiteSigned(value: number): number {
    return Number.isFinite(value) ? value : 0;
}

export function clampProbability(value: number): number {
    return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

export function scaleStatusStacks(stacks: number, first: number, additional: number, cap: number): number {
    if (stacks <= 0) return 0;
    if (stacks <= 1) return first * stacks;
    return Math.min(cap, first + additional * (stacks - 1));
}

export function getHeatArmorStripAtTime(
    time: number,
    state: HeatArmorStripState | null,
    statusDurationMultiplier: number,
): number {
    if (!state || state.activeWeight <= 0 || statusDurationMultiplier <= 0) return 0;
    const rampStepSeconds = 0.5 * statusDurationMultiplier;
    const rampSteps = [0, 0.15, 0.3, 0.4, 0.5];
    const statusExpiration = state.lastAppliedAt + state.durationSeconds;
    const rampTime = Math.min(time, statusExpiration);
    let rampIndex = 0;
    while (rampIndex + 1 < rampSteps.length &&
        !isAfterEncounterTime(state.firstAppliedAt + (rampIndex + 1) * rampStepSeconds, rampTime)) {
        rampIndex++;
    }
    const stripAtExpiration = rampSteps[rampIndex];
    if (!isAfterEncounterTime(time, statusExpiration)) return stripAtExpiration * state.activeWeight;

    const recoveryStepSeconds = Math.max(0.001, state.durationSeconds / 4);
    const recoverySteps = [0.5, 0.4, 0.3, 0.15, 0];
    let recoveryIndex = 0;
    while (recoveryIndex + 1 < recoverySteps.length &&
        !isAfterEncounterTime(statusExpiration + (recoveryIndex + 1) * recoveryStepSeconds, time)) {
        recoveryIndex++;
    }
    return Math.min(stripAtExpiration, recoverySteps[recoveryIndex]) * state.activeWeight;
}

export interface TargetPoolShares {
    overguard: number;
    shields: number;
    health: number;
}

export type TargetPoolMultipliers = Partial<Record<TargetDamagePool, number>>;

export const TARGET_POOLS: readonly TargetDamagePool[] = ["overguard", "shields", "health"];

/**
 * Converts damage against separate defense pools into progress through the
 * normalized total target profile. A damage type may bypass pools it cannot
 * affect (for example, Toxin bypasses Shields but still has to clear Overguard).
 * This is an expected pool-time model; it does not simulate mixed-type hit order,
 * shield gates, pool overflow, or status history.
 */
export function effectiveDamageProgressMultiplier(
    shares: TargetPoolShares,
    multipliers: TargetPoolMultipliers,
    bypassedPools: readonly TargetDamagePool[] = [],
): number {
    let timePerNormalizedPool = 0;

    for (const pool of TARGET_POOLS) {
        if (bypassedPools.includes(pool)) continue;
        const share = Number.isFinite(shares[pool]) ? Math.max(0, shares[pool]) : 0;
        if (share <= 0) continue;
        const multiplier = Number.isFinite(multipliers[pool])
            ? Math.max(0, multipliers[pool] ?? 0)
            : 0;
        if (multiplier <= 0) return 0;
        timePerNormalizedPool += share / multiplier;
    }

    return timePerNormalizedPool > 0 && Number.isFinite(timePerNormalizedPool)
        ? 1 / timePerNormalizedPool
        : 0;
}
