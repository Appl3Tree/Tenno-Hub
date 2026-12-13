import { describe, expect, it } from "vitest";
import { advanceDamageRampMultiplier, calculateDamageRampMultipliers } from "../weaponDamageRamp";
import type { WeaponDamageRampRule } from "../../catalog/weaponCatalog";

const phantasmaRamp: WeaponDamageRampRule = {
    minimumDamageMultiplier: 0.15,
    rampToFullSeconds: 0.6,
    idleBeforeDecaySeconds: 0.8,
    decayToMinimumSeconds: 2,
};

describe("weapon damage ramp", () => {
    it("ramps up while firing and delays decay after firing stops", () => {
        expect(advanceDamageRampMultiplier(phantasmaRamp, 0.15, 0.6, true)).toBeCloseTo(1, 12);
        expect(advanceDamageRampMultiplier(phantasmaRamp, 1, 0.8, false)).toBe(1);
        expect(advanceDamageRampMultiplier(phantasmaRamp, 1, 2.8, false)).toBeCloseTo(0.15, 12);
    });

    it("averages a fresh Phantasma magazine and preserves the warmed level across a short reload", () => {
        const multipliers = calculateDamageRampMultipliers(phantasmaRamp, 22, 12, 0.5);

        expect(multipliers.firstAttack).toBe(0.15);
        expect(multipliers.freshMagazineAverage).toBeCloseTo(3331 / 3960, 12);
        expect(multipliers.sustainedAverage).toBe(1);
    });

    it("averages magazine-position bonuses with the ramp on the same shots", () => {
        const rule: WeaponDamageRampRule = {
            minimumDamageMultiplier: 0.5,
            rampToFullSeconds: 1,
            idleBeforeDecaySeconds: 0,
            decayToMinimumSeconds: 1,
        };
        const multipliers = calculateDamageRampMultipliers(rule, 10, 10, 1.2, false, 1, 0.5);
        const freshRamp = Array.from({ length: 10 }, (_, index) => 0.5 + index * 0.05);
        const expectedFresh = freshRamp.reduce((sum, ramp, index) =>
            sum + ramp * (1 + (index === 0 ? 1 : 0) + (index === 9 ? 0.5 : 0)), 0) / 10;
        const sustainedRamp = Array.from({ length: 10 }, (_, index) => Math.min(1, 0.55 + index * 0.05));
        const expectedSustained = sustainedRamp.reduce((sum, ramp, index) =>
            sum + ramp * (1 + (index === 0 ? 1 : 0) + (index === 9 ? 0.5 : 0)), 0) / 10;

        expect(multipliers.freshMagazineAverage).toBeCloseTo(0.725, 12);
        expect(multipliers.freshMagazineAverageWithMagazineBonuses).toBeCloseTo(expectedFresh, 12);
        expect(multipliers.freshMagazineAverageWithMagazineBonuses).toBeCloseTo(0.8225, 12);
        expect(multipliers.sustainedAverage).toBeCloseTo(0.775, 12);
        expect(multipliers.sustainedAverageWithMagazineBonuses).toBeCloseTo(expectedSustained, 12);
        expect(multipliers.sustainedAverageWithMagazineBonuses).toBeCloseTo(0.88, 12);
        expect(multipliers.freshMagazineAverageWithMagazineBonuses)
            .not.toBeCloseTo(multipliers.freshMagazineAverage * 1.15, 8);
        expect(multipliers.sustainedAverageWithMagazineBonuses)
            .not.toBeCloseTo(multipliers.sustainedAverage * 1.15, 8);
    });

    it("uses the same fractional magazine count as the damage calculator", () => {
        const multipliers = calculateDamageRampMultipliers(undefined, 7.5, 6, 2, false, 1, 0.5);

        expect(multipliers.freshMagazineAverageWithMagazineBonuses).toBeCloseTo(1.2, 12);
        expect(multipliers.sustainedAverageWithMagazineBonuses).toBeCloseTo(1.2, 12);
    });
});
