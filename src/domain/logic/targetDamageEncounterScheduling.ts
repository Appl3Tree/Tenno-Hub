import type { AttachedAttackTickProfile } from "./damageCalc";
import {
    finiteNonNegative,
    isAfterEncounterTime,
    type ScheduledStatusTick,
} from "./targetDamagePoolMath";

export interface NightwatchNapalmScheduleInput {
    directDamagePerProjectilePerTick: number;
}

export interface AttachedAttackScheduleInput {
    rule: {
        stacks?: boolean;
        attachedToDirectTarget?: boolean;
        firstTickDelaySeconds: number;
        tickIntervalSeconds: number;
        tickCount: number;
    };
    profile: AttachedAttackTickProfile;
}

export interface EncounterTickScheduleContext {
    maxDurationSeconds: number;
    ticks: ScheduledStatusTick[];
    nextTickSequence: number;
    pushTick: (ticks: ScheduledStatusTick[], tick: ScheduledStatusTick) => void;
}

export function scheduleNightwatchNapalmTicks(
    context: EncounterTickScheduleContext,
    attackTime: number,
    expectedProjectiles: number,
    napalm: NightwatchNapalmScheduleInput | undefined,
): number {
    const projectiles = finiteNonNegative(expectedProjectiles);
    if (!napalm || projectiles <= 0) return context.nextTickSequence;
    // The Wiki says every rocket creates one overlapping blaze per damage
    // instance, with six one-second ticks and the first tick immediately.
    for (let tickIndex = 0; tickIndex < 6; tickIndex++) {
        const time = attackTime + tickIndex;
        if (isAfterEncounterTime(time, context.maxDurationSeconds)) break;
        context.pushTick(context.ticks, {
            time,
            sequence: context.nextTickSequence++,
            type: "nightwatchNapalm",
            damage: finiteNonNegative(napalm.directDamagePerProjectilePerTick),
            napalmProjectiles: projectiles,
        });
    }
    return context.nextTickSequence;
}

export function scheduleAttachedAttackDamageTicks(
    context: EncounterTickScheduleContext,
    attackTime: number,
    sequence: AttachedAttackScheduleInput | undefined,
): number {
    if (!sequence || !sequence.rule.stacks || !sequence.rule.attachedToDirectTarget) return context.nextTickSequence;
    const { firstTickDelaySeconds, tickIntervalSeconds, tickCount } = sequence.rule;
    if (
        !Number.isFinite(firstTickDelaySeconds) || firstTickDelaySeconds < 0 ||
        !Number.isFinite(tickIntervalSeconds) || tickIntervalSeconds <= 0 ||
        !Number.isFinite(tickCount) || tickCount <= 0
    ) return context.nextTickSequence;
    for (let tickIndex = 0; tickIndex < tickCount; tickIndex++) {
        const time = attackTime + firstTickDelaySeconds + tickIndex * tickIntervalSeconds;
        if (isAfterEncounterTime(time, context.maxDurationSeconds)) break;
        context.pushTick(context.ticks, {
            time,
            sequence: context.nextTickSequence++,
            type: "attachedAttackDamage",
            damage: 0,
            attachedAttackDamageProfile: sequence.profile,
        });
    }
    return context.nextTickSequence;
}
