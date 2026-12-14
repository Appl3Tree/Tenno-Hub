import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const probabilities = Array.from({ length: 11 }, (_, index) => index / 10);
const results = probabilities.map((probability) => {
    const encounter = simulateExpectedWeaponEncounter({
        damageByType: { impact: 40 },
        health: 130,
        shields: 0,
        overguard: 0,
        armor: 0,
        faction: "Grineer",
        attackIntervalSeconds: 1,
        maxAttacks: 3,
        maxDurationSeconds: 6,
        statusRollsPerAttack: probability,
        statusProcWeightsByType: { slash: 1 },
        dotDamagePerAttackByType: { slash: 60 },
        dotDamagePerApplicationByType: { slash: 60 },
    });
    const expectedTtkSeconds = 2 - probability;
    return {
        statusProcProbabilityPerAttack: probability,
        expectedTtkSeconds,
        modeledTtkSeconds: encounter.timeToKillSeconds,
        modeledStatusDamageToHealth: encounter.statusDamageByPool.health,
        modeledDirectDamageToHealth: encounter.directDamageByPool.health,
        absoluteErrorSeconds: Math.abs((encounter.timeToKillSeconds ?? Number.POSITIVE_INFINITY) - expectedTtkSeconds),
    };
});

const maximumAbsoluteErrorSeconds = Math.max(...results.map((result) => result.absoluteErrorSeconds));
console.log(JSON.stringify({
    method: {
        attackDamage: "40 base Impact damage per attack at t=0, 1, 2 seconds; the scorer produces 60 Health damage per hit against this Grineer profile.",
        targetHealth: 130,
        slash: "At most one Slash proc per attack, probability p; 60 total DoT damage per proc across six one-second ticks, so the first tick deals 10 at t+1.",
        attackTickTie: "An attack is resolved before an exactly simultaneous scheduled tick in the current encounter model.",
        analyticExpectedTtk: "With no proc, the t=1 attack leaves 10 Health and the t=2 direct attack kills. If the first attack applies Slash, the t=1 direct attack plus the 10-damage tick kills. E[TTK] = p*1 + (1-p)*2 = 2-p seconds.",
    },
    profiles: results.length,
    maximumAbsoluteErrorSeconds,
    results,
}, null, 2));

if (maximumAbsoluteErrorSeconds > 1e-9) process.exitCode = 1;
