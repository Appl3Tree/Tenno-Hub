import { describe, expect, it } from "vitest";
import { simulateExpectedWeaponEncounter } from "../targetDamage";

describe("shared armor and status encounter oracle", () => {
    it.each([200, 900, 2700])("matches independent Viral, Corrosive and Heat histories at %i armor", (armor) => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 }, health: 1_000_000, shields: 0, overguard: 0,
            armor, faction: "", critChance: 0, critMultiplier: 1,
            expectedProjectiles: 1, expectedDamageMultiplier: 1,
            attackIntervalSeconds: 0.5, maxAttacks: 4, maxDurationSeconds: 2,
            statusProcWeightsByType: { viral: 1, corrosive: 1, heat: 1 }, statusRollsPerAttack: 1,
        });

        // Enumerate all 3^4 equally likely histories. The hit is resolved before
        // its proc. Heat ramps on half-second boundaries, and the two armor
        // reductions multiply before the armor damage-reduction formula.
        let expectedDamage = 0;
        for (let history = 0; history < 81; history++) {
            let code = history;
            let viral = 0;
            let corrosive = 0;
            let firstHeatAttack = -1;
            for (let attack = 0; attack < 4; attack++) {
                const corrosiveStrip = corrosive > 0 ? Math.min(0.8, 0.26 + 0.06 * (corrosive - 1)) : 0;
                const heatStrip = firstHeatAttack < 0 ? 0 : [0, 0.15, 0.30, 0.40, 0.50][attack - firstHeatAttack]!;
                const remainingArmor = armor * (1 - corrosiveStrip) * (1 - heatStrip);
                const armorMultiplier = 1 - 0.9 * Math.sqrt(remainingArmor / 2700);
                const viralMultiplier = viral > 0 ? 2 + 0.25 * (viral - 1) : 1;
                expectedDamage += 100 * armorMultiplier * viralMultiplier / 81;
                const proc = code % 3;
                code = Math.floor(code / 3);
                if (proc === 0) viral++;
                else if (proc === 1) corrosive++;
                else if (firstHeatAttack < 0) firstHeatAttack = attack;
            }
        }
        expect(result.poolHistoryFallbackUsed).toBe(false);
        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 9);
        expect(result.remainingPools.health).toBeCloseTo(1_000_000 - expectedDamage, 8);
        for (const type of ["viral", "corrosive", "heat"] as const) {
            expect(result.statusApplicationsByType[type]).toBeCloseTo(4 / 3, 10);
        }
    });

    it("expires Viral and Corrosive independently before later armored hits", () => {
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 }, health: 1_000_000, shields: 0, overguard: 0,
            armor: 900, faction: "", critChance: 0, critMultiplier: 1,
            expectedProjectiles: 1, expectedDamageMultiplier: 1,
            attackIntervalSeconds: 3.1, maxAttacks: 4, maxDurationSeconds: 10,
            statusProcWeightsByType: { viral: 1, corrosive: 1 }, statusRollsPerAttack: 1,
        });
        const times = [0, 3.1, 6.2, 9.3];
        let expectedDamage = 0;
        for (let history = 0; history < 16; history++) {
            const viralTimes: number[] = [];
            const corrosiveTimes: number[] = [];
            for (let attack = 0; attack < times.length; attack++) {
                const time = times[attack]!;
                const viral = viralTimes.filter((applied) => applied + 6 > time).length;
                const corrosive = corrosiveTimes.filter((applied) => applied + 8 > time).length;
                const strip = corrosive > 0 ? Math.min(0.8, 0.26 + 0.06 * (corrosive - 1)) : 0;
                const armorMultiplier = 1 - 0.9 * Math.sqrt(900 * (1 - strip) / 2700);
                expectedDamage += 100 * armorMultiplier * (viral > 0 ? 2 + 0.25 * (viral - 1) : 1) / 16;
                ((history >> attack) & 1 ? viralTimes : corrosiveTimes).push(time);
            }
        }
        expect(result.poolHistoryFallbackUsed).toBe(false);
        expect(result.directDamageByPool.health).toBeCloseTo(expectedDamage, 9);
    });

    it("caps Corrosive at ten stacks and scales the Heat ramp with status duration", () => {
        const base = {
            damageByType: { impact: 100 }, health: 1_000_000, shields: 0, overguard: 0,
            armor: 2700, faction: "", critChance: 0, critMultiplier: 1,
            expectedProjectiles: 1, expectedDamageMultiplier: 1,
            attackIntervalSeconds: 0.5, maxAttacks: 12, maxDurationSeconds: 6,
            statusRollsPerAttack: 1,
        };
        const corrosive = simulateExpectedWeaponEncounter({ ...base, statusProcWeightsByType: { corrosive: 1 } });
        const heat = simulateExpectedWeaponEncounter({ ...base, maxAttacks: 6, statusDurationMultiplier: 2,
            statusProcWeightsByType: { heat: 1 } });
        let expectedCorrosive = 0;
        for (let attack = 0; attack < 12; attack++) {
            const stacks = Math.min(10, attack);
            const strip = stacks ? Math.min(0.8, 0.26 + 0.06 * (stacks - 1)) : 0;
            expectedCorrosive += 100 * (1 - 0.9 * Math.sqrt(1 - strip));
        }
        let expectedHeat = 0;
        for (let attack = 0; attack < 6; attack++) {
            const strip = [0, 0, 0.15, 0.15, 0.30, 0.30][attack]!;
            expectedHeat += 100 * (1 - 0.9 * Math.sqrt(1 - strip));
        }
        expect(corrosive.directDamageByPool.health).toBeCloseTo(expectedCorrosive, 9);
        expect(heat.directDamageByPool.health).toBeCloseTo(expectedHeat, 9);
        expect(corrosive.poolHistoryFallbackUsed).toBe(false);
        expect(heat.poolHistoryFallbackUsed).toBe(false);
    });
});
