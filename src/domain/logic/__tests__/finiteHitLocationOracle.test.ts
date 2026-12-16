import { describe, expect, it } from "vitest";
import { getWeaponCatalog, withSelectedAttack } from "../../catalog/weaponCatalog";
import { debugEvaluateFixedWindowDps, debugEvaluateExpectedEncounter } from "../buildOptimizerCore";

describe("finite encounter target hit locations", () => {
    const source = getWeaponCatalog().find((weapon) => weapon.name === "Braton Prime")!;
    const selected = withSelectedAttack(source, 0);
    const damage = Object.fromEntries(Object.keys(selected.damage).map((key) => [key, 0]));
    const weapon = {
        ...selected, damage: { ...damage, impact: 100, total: 100 } as typeof selected.damage,
        critChance: 0.5, critMultiplier: 2, statusChance: 0, multishot: 1,
        fireRate: 1, magazineSize: 100, reloadTime: 0, selectedAttackIsAreaDamage: false,
    };
    const target = { health: 1_000_000, shields: 0, overguard: 0, armor: 0,
        headshotMultiplier: 3, criticalHeadshotMultiplier: 2, headIsWeakPoint: true };

    it.each([0, 0.4, 1])("uses the selected headshot share %s in both finite objectives", (headshotHitRate) => {
        const profile = { ...target, headshotHitRate };
        const body = debugEvaluateFixedWindowDps(weapon, [], "", { ...target, headshotHitRate: 0 }, { mode: "initial" });
        const result = debugEvaluateFixedWindowDps(weapon, [], "", profile, { mode: "initial" }, null,
            { includeStrictWindowBreakdown: true });
        // The base 2x critical multiplier encodes as 256/4095 of the 32x range.
        const crit = Math.fround(256 * Math.fround(32 / 4095));
        const bodyHit = 100 * (0.5 + 0.5 * crit);
        const headHit = 300 * (0.5 + 0.5 * crit * 2);
        const ratio = ((1 - headshotHitRate) * bodyHit + headshotHitRate * headHit) / bodyHit;
        expect(result.strictWindowBreakdown!.damagePerSecond).toBeCloseTo(
            body.damagePerSecond * ratio, 7,
        );
        const expected = debugEvaluateExpectedEncounter(weapon, [], "", profile, { mode: "initial" });
        expect(expected.encounter!.directDamageByPool.health).toBeGreaterThan(0);
    });

    it("does not grant headshots to area attacks or a critical head bonus to a non-weak-point head", () => {
        const score = (area: boolean, headIsWeakPoint: boolean) => debugEvaluateFixedWindowDps(
            { ...weapon, selectedAttackIsAreaDamage: area }, [], "",
            { ...target, headshotHitRate: 1, headIsWeakPoint, criticalHeadshotMultiplier: 1 },
            { mode: "initial" }, null, { includeStrictWindowBreakdown: true },
        ).strictWindowBreakdown!.damagePerSecond;
        expect(score(false, false)).toBeCloseTo(score(false, true), 8);
        expect(score(false, false) / score(true, false)).toBeCloseTo(3, 8);
    });

    it("resolves headshots before the finite TTK health cap", () => {
        const deterministic = { ...weapon, critChance: 0 };
        const body = debugEvaluateExpectedEncounter(deterministic, [], "", {
            ...target, health: 250, headshotHitRate: 0,
        }, { mode: "initial" });
        const head = debugEvaluateExpectedEncounter(deterministic, [], "", {
            ...target, health: 250, headshotHitRate: 1,
        }, { mode: "initial" });
        expect(body.timeToKillSeconds).toBe(2);
        expect(head.timeToKillSeconds).toBe(0);
        expect(head.encounter!.directDamageByPool.health).toBe(250);
    });
});
