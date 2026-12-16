import { describe, expect, it } from "vitest";
import { simulateExpectedWeaponEncounter } from "../targetDamage";

describe("independent mixed-status defense-pool oracle", () => {
    it("matches three-attack Viral, Toxin, and Slash histories across Shields and Health", () => {
        const attackTimes = [0, 2.3, 4.6] as const;
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 100 },
            health: 1_000_000,
            shields: 10_000,
            overguard: 0,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 2.3,
            maxAttacks: 3,
            maxDurationSeconds: 12,
            statusProcWeightsByType: { viral: 1, toxin: 1, slash: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { toxin: 40, slash: 40 },
            dotDamagePerApplicationByType: { toxin: 120, slash: 120 },
            dotSeedDamagePerApplicationByType: { toxin: 120, slash: 120 },
            dotAccumulatorDamagePerApplicationByType: { toxin: 0, slash: 0 },
        });

        // Independently enumerate the 3^3 equally likely one-proc-per-attack
        // histories. Each Toxin application contributes six 20-damage ticks
        // to Health, amplified by Viral stacks active at that tick. Slash also
        // contributes six 20-damage ticks, but stays on Shields. Later attacks
        // and ticks cannot receive Viral stacks from future events.
        const statusTypes = ["viral", "toxin", "slash"] as const;
        let toxinHealthDamage = 0;
        let slashShieldDamage = 0;
        const applications = { viral: 0, toxin: 0, slash: 0 };

        for (let encodedHistory = 0; encodedHistory < statusTypes.length ** attackTimes.length; encodedHistory++) {
            const probability = 1 / statusTypes.length ** attackTimes.length;
            let remainingHistory = encodedHistory;
            const viralStacks: Array<{ appliedAt: number; expiresAt: number }> = [];
            const toxinTimes: number[] = [];
            let slashApplications = 0;

            for (const attackTime of attackTimes) {
                const statusType = statusTypes[remainingHistory % statusTypes.length]!;
                remainingHistory = Math.floor(remainingHistory / statusTypes.length);
                applications[statusType] += probability;

                if (statusType === "viral") {
                    viralStacks.push({ appliedAt: attackTime, expiresAt: attackTime + 6 });
                } else if (statusType === "toxin") {
                    toxinTimes.push(attackTime);
                } else {
                    slashApplications++;
                }
            }

            slashShieldDamage += probability * slashApplications * 6 * 20;
            for (const applicationTime of toxinTimes) {
                for (let tick = 1; tick <= 6; tick++) {
                    const tickTime = applicationTime + tick;
                    const activeViralStacks = viralStacks.filter(({ appliedAt, expiresAt }) =>
                        appliedAt <= tickTime + 1e-9 && expiresAt > tickTime + 1e-9,
                    ).length;
                    const viralMultiplier = activeViralStacks > 0
                        ? 2 + 0.25 * (activeViralStacks - 1)
                        : 1;
                    toxinHealthDamage += probability * 20 * viralMultiplier;
                }
            }
        }

        expect(result.poolHistoryFallbackUsed).toBe(false);
        expect(result.timeToKillSeconds).toBeNull();
        expect(result.directDamageByPool).toEqual({ overguard: 0, shields: 300, health: 0 });
        expect(result.statusDamageByPool.shields).toBeCloseTo(slashShieldDamage, 10);
        expect(result.statusDamageByPool.health).toBeCloseTo(toxinHealthDamage, 10);
        expect(toxinHealthDamage).toBeCloseTo(155.555555555556, 10);
        expect(slashShieldDamage).toBeCloseTo(120, 10);
        for (const type of statusTypes) {
            expect(result.statusApplicationsByType[type]).toBeCloseTo(applications[type], 10);
        }
        expect(result.remainingPools.shields).toBeCloseTo(9_580, 10);
        expect(result.remainingPools.health).toBeCloseTo(1_000_000 - toxinHealthDamage, 9);
    });
});
