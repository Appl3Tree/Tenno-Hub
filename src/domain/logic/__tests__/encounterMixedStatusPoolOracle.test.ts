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

    it("matches Viral, Toxin, and Slash histories as DoTs cross Overguard and Shields", () => {
        const attackTimes = [0, 2.3, 4.6] as const;
        const initialPools = { overguard: 5, shields: 100, health: 1_000 };
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 1 },
            health: initialPools.health,
            shields: initialPools.shields,
            overguard: initialPools.overguard,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 2.3,
            maxAttacks: attackTimes.length,
            maxDurationSeconds: 12,
            statusProcWeightsByType: { viral: 1, toxin: 1, slash: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { toxin: 12, slash: 12 },
            dotDamagePerApplicationByType: { toxin: 12, slash: 12 },
            dotSeedDamagePerApplicationByType: { toxin: 12, slash: 12 },
            dotAccumulatorDamagePerApplicationByType: { toxin: 0, slash: 0 },
        });

        const statusTypes = ["viral", "toxin", "slash"] as const;
        const probability = 1 / statusTypes.length ** attackTimes.length;
        const expectedDirectDamage = { overguard: 0, shields: 0, health: 0 };
        const expectedStatusDamage = { overguard: 0, shields: 0, health: 0 };
        const expectedRemainingPools = { overguard: 0, shields: 0, health: 0 };
        const expectedApplications = { viral: 0, toxin: 0, slash: 0 };

        for (let encodedHistory = 0; encodedHistory < statusTypes.length ** attackTimes.length; encodedHistory++) {
            let remainingHistory = encodedHistory;
            const pools = { ...initialPools };
            const viralAppliedAt: number[] = [];
            const ticks: Array<{ time: number; type: "toxin" | "slash" }> = [];
            const activeViralStacksAt = (time: number) => viralAppliedAt.filter((appliedAt) =>
                appliedAt <= time + 1e-9 && appliedAt + 6 > time + 1e-9,
            ).length;
            const viralMultiplierAt = (time: number) => {
                const stacks = activeViralStacksAt(time);
                return stacks > 0 ? 2 + 0.25 * (stacks - 1) : 1;
            };
            const applyStatusTick = (type: "toxin" | "slash", time: number) => {
                const pool = pools.overguard > 0
                    ? "overguard"
                    : type === "toxin"
                        ? "health"
                        : pools.shields > 0
                            ? "shields"
                            : "health";
                const damage = 2 * (pool === "health" ? viralMultiplierAt(time) : 1);
                const dealt = Math.min(pools[pool], damage);
                pools[pool] -= dealt;
                expectedStatusDamage[pool] += dealt * probability;
            };
            const applyPendingTicksBefore = (time: number) => {
                ticks.sort((left, right) => left.time - right.time);
                while (ticks[0] && ticks[0].time < time - 1e-9) {
                    const tick = ticks.shift()!;
                    applyStatusTick(tick.type, tick.time);
                }
            };

            for (const attackTime of attackTimes) {
                applyPendingTicksBefore(attackTime);
                const directPool = pools.overguard > 0
                    ? "overguard"
                    : pools.shields > 0
                        ? "shields"
                        : "health";
                const directDamage = Math.min(
                    pools[directPool],
                    directPool === "health" ? viralMultiplierAt(attackTime) : 1,
                );
                pools[directPool] -= directDamage;
                expectedDirectDamage[directPool] += directDamage * probability;

                const statusType = statusTypes[remainingHistory % statusTypes.length]!;
                remainingHistory = Math.floor(remainingHistory / statusTypes.length);
                expectedApplications[statusType] += probability;
                if (statusType === "viral") {
                    viralAppliedAt.push(attackTime);
                } else {
                    for (let tick = 1; tick <= 6; tick++) {
                        ticks.push({ time: attackTime + tick, type: statusType });
                    }
                }
            }

            ticks.sort((left, right) => left.time - right.time);
            for (const tick of ticks) applyStatusTick(tick.type, tick.time);
            for (const pool of ["overguard", "shields", "health"] as const) {
                expectedRemainingPools[pool] += pools[pool] * probability;
            }
        }

        expect(result.poolHistoryFallbackUsed).toBe(false);
        expect(result.timeToKillSeconds).toBeNull();
        for (const pool of ["overguard", "shields", "health"] as const) {
            expect(result.directDamageByPool[pool]).toBeCloseTo(expectedDirectDamage[pool], 10);
            expect(result.statusDamageByPool[pool]).toBeCloseTo(expectedStatusDamage[pool], 10);
            expect(result.remainingPools[pool]).toBeCloseTo(expectedRemainingPools[pool], 10);
        }
        for (const type of statusTypes) {
            expect(result.statusApplicationsByType[type]).toBeCloseTo(expectedApplications[type], 10);
        }
    });

    it("matches expected kill time when Viral, Toxin, and Slash histories cross pool boundaries", () => {
        const attackTimes = [0, 2.3, 4.6] as const;
        const initialPools = { overguard: 2, shields: 2, health: 2 };
        const result = simulateExpectedWeaponEncounter({
            damageByType: { impact: 2 },
            health: initialPools.health,
            shields: initialPools.shields,
            overguard: initialPools.overguard,
            armor: 0,
            faction: "",
            critChance: 0,
            critMultiplier: 1,
            expectedProjectiles: 1,
            expectedDamageMultiplier: 1,
            attackIntervalSeconds: 2.3,
            maxAttacks: attackTimes.length,
            maxDurationSeconds: 8,
            statusProcWeightsByType: { viral: 1, toxin: 1, slash: 1 },
            statusRollsPerAttack: 1,
            dotDamagePerAttackByType: { toxin: 12, slash: 12 },
            dotDamagePerApplicationByType: { toxin: 12, slash: 12 },
            dotSeedDamagePerApplicationByType: { toxin: 12, slash: 12 },
            dotAccumulatorDamagePerApplicationByType: { toxin: 0, slash: 0 },
        });

        const statusTypes = ["viral", "toxin", "slash"] as const;
        const historyCount = statusTypes.length ** attackTimes.length;
        const historyProbability = 1 / historyCount;
        let expectedKillTime = 0;

        for (let encodedHistory = 0; encodedHistory < historyCount; encodedHistory++) {
            let remainingHistory = encodedHistory;
            const pools = { ...initialPools };
            const viralAppliedAt: number[] = [];
            const ticks: Array<{ time: number; type: "toxin" | "slash" }> = [];
            let killedAt: number | null = null;
            const activeViralStacksAt = (time: number) => viralAppliedAt.filter((appliedAt) =>
                appliedAt <= time + 1e-9 && appliedAt + 6 > time + 1e-9,
            ).length;
            const viralMultiplierAt = (time: number) => {
                const stacks = activeViralStacksAt(time);
                return stacks > 0 ? 2 + 0.25 * (stacks - 1) : 1;
            };
            const targetIsDead = () => pools.health <= 0;
            const applyStatusTick = (type: "toxin" | "slash", time: number) => {
                const pool = pools.overguard > 0
                    ? "overguard"
                    : type === "toxin"
                        ? "health"
                        : pools.shields > 0
                            ? "shields"
                            : "health";
                pools[pool] -= Math.min(
                    pools[pool],
                    2 * (pool === "health" ? viralMultiplierAt(time) : 1),
                );
                if (targetIsDead()) killedAt = time;
            };
            const applyPendingTicksBefore = (time: number) => {
                ticks.sort((left, right) => left.time - right.time);
                while (killedAt === null && ticks[0] && ticks[0].time < time - 1e-9) {
                    const tick = ticks.shift()!;
                    applyStatusTick(tick.type, tick.time);
                }
            };

            for (const attackTime of attackTimes) {
                applyPendingTicksBefore(attackTime);
                if (killedAt !== null) break;

                const pool = pools.overguard > 0
                    ? "overguard"
                    : pools.shields > 0
                        ? "shields"
                        : "health";
                const directDamage = pool === "health" ? 2 * viralMultiplierAt(attackTime) : 2;
                pools[pool] -= Math.min(pools[pool], directDamage);
                if (targetIsDead()) {
                    killedAt = attackTime;
                    break;
                }

                const statusType = statusTypes[remainingHistory % statusTypes.length]!;
                remainingHistory = Math.floor(remainingHistory / statusTypes.length);
                if (statusType === "viral") {
                    viralAppliedAt.push(attackTime);
                } else {
                    for (let tick = 1; tick <= 6; tick++) {
                        ticks.push({ time: attackTime + tick, type: statusType });
                    }
                }
            }

            if (killedAt === null) {
                ticks.sort((left, right) => left.time - right.time);
                for (const tick of ticks) {
                    applyStatusTick(tick.type, tick.time);
                    if (killedAt !== null) break;
                }
            }
            expect(killedAt).not.toBeNull();
            expectedKillTime += (killedAt ?? 0) * historyProbability;
        }

        expect(result.poolHistoryFallbackUsed).toBe(false);
        expect(result.timeToKillSeconds).toBeCloseTo(expectedKillTime, 10);
        expect(expectedKillTime).toBeCloseTo(2.244444444444, 10);
    });
});
