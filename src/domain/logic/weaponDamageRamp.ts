import type { WeaponDamageRampRule } from "../catalog/weaponCatalog";

export interface WeaponDamageRampMultipliers {
    firstAttack: number;
    freshMagazineAverage: number;
    sustainedAverage: number;
    freshMagazineAverageWithMagazineBonuses: number;
    sustainedAverageWithMagazineBonuses: number;
}

export interface MagazineAttackPosition {
    magazineIndex: number;
    attackIndexInMagazine: number;
    attacksInMagazine: number;
}

/**
 * Maps a fractional effective magazine count to a balanced sequence of whole
 * magazines. For example, 7.5 attacks per magazine becomes 7, 8, 7, 8, ... .
 */
export function getMagazineAttackPosition(
    attackIndex: number,
    attacksPerMagazine: number,
): MagazineAttackPosition {
    const index = Math.max(0, Math.floor(Number.isFinite(attackIndex) ? attackIndex : 0));
    const average = Math.max(1, finitePositive(attacksPerMagazine, 1));
    const nearestInteger = Math.round(average);
    if (Math.abs(average - nearestInteger) <= 1e-9) {
        const attacksInMagazine = Math.max(1, nearestInteger);
        return {
            magazineIndex: Math.floor(index / attacksInMagazine),
            attackIndexInMagazine: index % attacksInMagazine,
            attacksInMagazine,
        };
    }
    let magazineIndex = Math.max(0, Math.floor(index / average));
    let magazineStart = Math.floor(magazineIndex * average + 1e-9);
    let magazineEnd = Math.floor((magazineIndex + 1) * average + 1e-9);

    while (magazineStart > index && magazineIndex > 0) {
        magazineIndex--;
        magazineEnd = magazineStart;
        magazineStart = Math.floor(magazineIndex * average + 1e-9);
    }
    while (index >= magazineEnd) {
        magazineIndex++;
        magazineStart = magazineEnd;
        magazineEnd = Math.floor((magazineIndex + 1) * average + 1e-9);
    }

    return {
        magazineIndex,
        attackIndexInMagazine: index - magazineStart,
        attacksInMagazine: Math.max(1, magazineEnd - magazineStart),
    };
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
    const averageShotCount = finitePositive(shotsPerMagazine, 1);
    const freshMagazineAttackCount = getMagazineAttackPosition(0, averageShotCount).attacksInMagazine;
    const rate = finitePositive(fireRate, 0);
    const firstBonus = finiteNonNegative(firstShotDamageBonus);
    const lastBonus = finiteNonNegative(lastShotDamageBonus);
    const averageWithMagazineBonuses = (
        rampAverage: number,
        start: number,
        increasePerAttack: number,
        shotCount: number,
    ) => {
        const firstAttackRamp = Math.min(1, start);
        const lastAttackRamp = Math.min(1, start + increasePerAttack * (shotCount - 1));
        return rampAverage + (firstBonus * firstAttackRamp + lastBonus * lastAttackRamp) /
            shotCount;
    };

    const averageSustainedWithMagazineBonuses = (
        rampAverage: number,
        start: number,
        increasePerAttack: number,
    ) => rampAverage + (firstBonus * Math.min(1, start) +
        lastBonus * Math.min(1, start + increasePerAttack * (averageShotCount - 1))) / averageShotCount;

    if (!rule) {
        return {
            firstAttack: 1,
            freshMagazineAverage: 1,
            sustainedAverage: 1,
            freshMagazineAverageWithMagazineBonuses: averageWithMagazineBonuses(
                1,
                1,
                0,
                freshMagazineAttackCount,
            ),
            sustainedAverageWithMagazineBonuses: averageSustainedWithMagazineBonuses(1, 1, 0),
        };
    }

    const minimum = getInitialDamageRampMultiplier(rule);
    if (rate <= 0) {
        return {
            firstAttack: minimum,
            freshMagazineAverage: minimum,
            sustainedAverage: minimum,
            freshMagazineAverageWithMagazineBonuses: averageWithMagazineBonuses(
                minimum,
                minimum,
                0,
                freshMagazineAttackCount,
            ),
            sustainedAverageWithMagazineBonuses: averageSustainedWithMagazineBonuses(minimum, minimum, 0),
        };
    }

    const perAttackIncrease = (1 - minimum) / Math.max(1e-9, finitePositive(rule.rampToFullSeconds, 1) * rate);
    const freshMagazineAverage = averageRampedShots(minimum, freshMagazineAttackCount, perAttackIncrease);
    const freshMagazineAverageWithMagazineBonuses =
        averageWithMagazineBonuses(
            freshMagazineAverage,
            minimum,
            perAttackIncrease,
            freshMagazineAttackCount,
        );
    if (ignoresMagazineAndReload || finiteNonNegative(reloadSeconds) <= 0) {
        const sustainedMagazineAverageWithBonuses = averageSustainedWithMagazineBonuses(1, 1, 0);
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
        const sustainedMagazineAverageWithBonuses = averageSustainedWithMagazineBonuses(1, 1, 0);
        return {
            firstAttack: minimum,
            freshMagazineAverage,
            sustainedAverage: 1,
            freshMagazineAverageWithMagazineBonuses,
            sustainedAverageWithMagazineBonuses: sustainedMagazineAverageWithBonuses,
        };
    }

    const attackInterval = 1 / rate;
    if (Math.abs(averageShotCount - Math.round(averageShotCount)) > 1e-9) {
        const magazineCycleLength = getMagazineCycleLength(averageShotCount);
        let cycleStart = minimum;
        for (let cycle = 0; cycle < 64; cycle++) {
            let currentStart = cycleStart;
            for (let magazineIndex = 0; magazineIndex < magazineCycleLength; magazineIndex++) {
                const magazineShots = getMagazineAttackPosition(
                    Math.floor(magazineIndex * averageShotCount + 1e-9),
                    averageShotCount,
                ).attacksInMagazine;
                const lastAttack = Math.min(1, currentStart + perAttackIncrease * Math.max(0, magazineShots - 1));
                currentStart = advanceDamageRampMultiplier(
                    rule,
                    advanceDamageRampMultiplier(rule, lastAttack, reload, false),
                    attackInterval,
                    true,
                );
            }
            if (Math.abs(currentStart - cycleStart) < 1e-10) {
                cycleStart = currentStart;
                break;
            }
            cycleStart = currentStart;
        }

        let currentStart = cycleStart;
        let sustainedRampSum = 0;
        let sustainedCombinedSum = 0;
        let totalMagazineShots = 0;
        for (let magazineIndex = 0; magazineIndex < magazineCycleLength; magazineIndex++) {
            const magazineStartAttack = Math.floor(magazineIndex * averageShotCount + 1e-9);
            const magazineShots = getMagazineAttackPosition(magazineStartAttack, averageShotCount).attacksInMagazine;
            for (let attackInMagazine = 0; attackInMagazine < magazineShots; attackInMagazine++) {
                const ramp = Math.min(1, currentStart + perAttackIncrease * attackInMagazine);
                sustainedRampSum += ramp;
                sustainedCombinedSum += ramp * (1 +
                    (attackInMagazine === 0 ? firstBonus : 0) +
                    (attackInMagazine === magazineShots - 1 ? lastBonus : 0));
            }
            totalMagazineShots += magazineShots;
            const lastAttack = Math.min(1, currentStart + perAttackIncrease * Math.max(0, magazineShots - 1));
            currentStart = advanceDamageRampMultiplier(
                rule,
                advanceDamageRampMultiplier(rule, lastAttack, reload, false),
                attackInterval,
                true,
            );
        }

        return {
            firstAttack: minimum,
            freshMagazineAverage,
            sustainedAverage: sustainedRampSum / Math.max(1, totalMagazineShots),
            freshMagazineAverageWithMagazineBonuses,
            sustainedAverageWithMagazineBonuses: sustainedCombinedSum / Math.max(1, totalMagazineShots),
        };
    }

    const count = freshMagazineAttackCount;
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
        sustainedAverageWithMagazineBonuses: averageSustainedWithMagazineBonuses(
            sustainedAverage,
            stableMagazineStart,
            perAttackIncrease,
        ),
    };
}

function getMagazineCycleLength(attacksPerMagazine: number): number {
    const fractionalPart = attacksPerMagazine - Math.floor(attacksPerMagazine);
    if (fractionalPart <= 1e-9) return 1;
    for (let magazineCount = 1; magazineCount <= 64; magazineCount++) {
        if (Math.abs(fractionalPart * magazineCount - Math.round(fractionalPart * magazineCount)) <= 1e-8) {
            return magazineCount;
        }
    }
    return 64;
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
