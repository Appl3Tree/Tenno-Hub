import type { WeaponDamageRampRule } from "../catalog/weaponCatalog";

export interface WeaponDamageRampMultipliers {
    firstAttack: number;
    freshMagazineAverage: number;
    sustainedAverage: number;
    freshMagazineAverageWithMagazineBonuses: number;
    sustainedAverageWithMagazineBonuses: number;
}

export function getInitialDamageRampMultiplier(rule?: WeaponDamageRampRule): number {
    return rule ? clampMultiplier(rule.minimumDamageMultiplier) : 1;
}

/** Advances the linear ramp while firing or the delayed linear decay while idle. */
export function advanceDamageRampMultiplier(
    rule: WeaponDamageRampRule,
    currentMultiplier: number,
    elapsedSeconds: number,
    firing: boolean,
): number {
    const minimum = clampMultiplier(rule.minimumDamageMultiplier);
    const current = Math.max(minimum, Math.min(1, Number.isFinite(currentMultiplier) ? currentMultiplier : minimum));
    const elapsed = Math.max(0, Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0);
    if (elapsed <= 0 || minimum >= 1) return current;

    if (firing) {
        const rampDuration = Math.max(1e-9, finitePositive(rule.rampToFullSeconds, 1));
        return Math.min(1, current + elapsed * (1 - minimum) / rampDuration);
    }

    const decayDuration = Math.max(1e-9, finitePositive(rule.decayToMinimumSeconds, 1));
    const decayTime = Math.max(0, elapsed - Math.max(0, finiteNonNegative(rule.idleBeforeDecaySeconds)));
    return Math.max(minimum, current - decayTime * (1 - minimum) / decayDuration);
}

/**
 * Returns attack-timed ramp multipliers. Burst DPS uses a fresh first magazine;
 * sustained DPS uses the stable repeating magazine/reload cycle.
 */
export function calculateDamageRampMultipliers(
    rule: WeaponDamageRampRule | undefined,
    shotsPerMagazine: number,
    fireRate: number,
    reloadSeconds: number,
    ignoresMagazineAndReload = false,
    firstShotDamageBonus = 0,
    lastShotDamageBonus = 0,
): WeaponDamageRampMultipliers {
    const count = Math.max(1, Math.floor(finitePositive(shotsPerMagazine, 1) + 1e-9));
    const averageShotCount = finitePositive(shotsPerMagazine, 1);
    const rate = finitePositive(fireRate, 0);
    const firstBonus = finiteNonNegative(firstShotDamageBonus);
    const lastBonus = finiteNonNegative(lastShotDamageBonus);
    const averageWithMagazineBonuses = (
        rampAverage: number,
        start: number,
        increasePerAttack: number,
    ) => {
        const firstAttackRamp = Math.min(1, start);
        const lastAttackRamp = Math.min(1, start + increasePerAttack * (count - 1));
        return rampAverage + (firstBonus * firstAttackRamp + lastBonus * lastAttackRamp) /
            averageShotCount;
    };

    if (!rule) {
        const magazineAverage = averageWithMagazineBonuses(1, 1, 0);
        return {
            firstAttack: 1,
            freshMagazineAverage: 1,
            sustainedAverage: 1,
            freshMagazineAverageWithMagazineBonuses: magazineAverage,
            sustainedAverageWithMagazineBonuses: magazineAverage,
        };
    }

    const minimum = getInitialDamageRampMultiplier(rule);
    if (rate <= 0) {
        const weightedMinimum = averageWithMagazineBonuses(minimum, minimum, 0);
        return {
            firstAttack: minimum,
            freshMagazineAverage: minimum,
            sustainedAverage: minimum,
            freshMagazineAverageWithMagazineBonuses: weightedMinimum,
            sustainedAverageWithMagazineBonuses: weightedMinimum,
        };
    }

    const perAttackIncrease = (1 - minimum) / Math.max(1e-9, finitePositive(rule.rampToFullSeconds, 1) * rate);
    const freshMagazineAverage = averageRampedShots(minimum, count, perAttackIncrease);
    const freshMagazineAverageWithMagazineBonuses =
        averageWithMagazineBonuses(freshMagazineAverage, minimum, perAttackIncrease);
    if (ignoresMagazineAndReload || finiteNonNegative(reloadSeconds) <= 0) {
        const sustainedMagazineAverageWithBonuses = averageWithMagazineBonuses(1, 1, 0);
        return {
            firstAttack: minimum,
            freshMagazineAverage,
            sustainedAverage: 1,
            freshMagazineAverageWithMagazineBonuses,
            sustainedAverageWithMagazineBonuses: sustainedMagazineAverageWithBonuses,
        };
    }

    const reload = finiteNonNegative(reloadSeconds);
    if (reload <= finiteNonNegative(rule.idleBeforeDecaySeconds)) {
        const sustainedMagazineAverageWithBonuses = averageWithMagazineBonuses(1, 1, 0);
        return {
            firstAttack: minimum,
            freshMagazineAverage,
            sustainedAverage: 1,
            freshMagazineAverageWithMagazineBonuses,
            sustainedAverageWithMagazineBonuses: sustainedMagazineAverageWithBonuses,
        };
    }

    const attackInterval = 1 / rate;
    let stableMagazineStart = minimum;
    for (let cycle = 0; cycle < 64; cycle++) {
        const lastAttack = Math.min(1, stableMagazineStart + perAttackIncrease * Math.max(0, count - 1));
        const nextStart = advanceDamageRampMultiplier(
            rule,
            advanceDamageRampMultiplier(rule, lastAttack, reload, false),
            attackInterval,
            true,
        );
        if (Math.abs(nextStart - stableMagazineStart) < 1e-10) {
            stableMagazineStart = nextStart;
            break;
        }
        stableMagazineStart = nextStart;
    }
    const sustainedAverage = averageRampedShots(stableMagazineStart, count, perAttackIncrease);
    return {
        firstAttack: minimum,
        freshMagazineAverage,
        sustainedAverage,
        freshMagazineAverageWithMagazineBonuses,
        sustainedAverageWithMagazineBonuses:
            averageWithMagazineBonuses(sustainedAverage, stableMagazineStart, perAttackIncrease),
    };
}

function averageRampedShots(start: number, count: number, increasePerAttack: number): number {
    if (count <= 0) return 1;
    const boundedStart = clampMultiplier(start);
    if (increasePerAttack <= 0 || boundedStart >= 1) return boundedStart;
    const attacksBeforeFull = Math.min(
        count,
        Math.max(0, Math.ceil((1 - boundedStart) / increasePerAttack - 1e-12)),
    );
    const rampedSum = attacksBeforeFull * boundedStart +
        increasePerAttack * attacksBeforeFull * (attacksBeforeFull - 1) / 2;
    const fullDamageAttacks = count - attacksBeforeFull;
    return (rampedSum + fullDamageAttacks) / count;
}

function clampMultiplier(value: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
}

function finitePositive(value: number, fallback: number): number {
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

function finiteNonNegative(value: number): number {
    return Number.isFinite(value) ? Math.max(0, value) : 0;
}
