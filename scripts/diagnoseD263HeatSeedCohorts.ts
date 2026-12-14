import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const healthCap = 1.2;
const firstHeatSeed = 1.5;
const secondHeatSeed = 1;
const exactOutcomes = [0, 1].flatMap((firstHeat) => [0, 1].map((secondHeat) => {
    const rawTickDamage = firstHeat * firstHeatSeed + secondHeat * secondHeatSeed;
    const tickDamage = firstHeat + secondHeat > 0 ? Math.max(1, rawTickDamage) : 0;
    return {
        firstHeat,
        secondHeat,
        probability: 0.25,
        rawTickDamage,
        tickDamage,
        cappedDamage: Math.min(healthCap, tickDamage),
    };
}));
const exactUncappedDamage = exactOutcomes.reduce(
    (sum, outcome) => sum + outcome.probability * outcome.tickDamage,
    0,
);
const exactCappedDamage = exactOutcomes.reduce(
    (sum, outcome) => sum + outcome.probability * outcome.cappedDamage,
    0,
);
const input = {
    damageByType: { impact: 0 },
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    expectedProjectiles: 1,
    expectedDamageMultiplier: 1,
    statusProcWeightsByType: { heat: 1 },
    statusRollsPerAttack: 0.5,
    dotDamagePerAttackByType: { heat: 6 },
    dotDamagePerApplicationByType: { heat: 6 },
    attackIntervalSeconds: 1,
    shotsPerMagazine: 2,
    firstShotMagazineDamageBonus: 0.5,
    attackCountLimit: 2,
    maxAttacks: 2,
    maxDurationSeconds: 1.1,
};
const uncappedEncounter = simulateExpectedWeaponEncounter({ ...input, health: 1_000_000 });
const cappedEncounter = simulateExpectedWeaponEncounter({ ...input, health: healthCap });
const matchesExactOracle =
    Math.abs(uncappedEncounter.statusDamageByPool.health - exactUncappedDamage) <= 1e-12 &&
    Math.abs(cappedEncounter.statusDamageByPool.health - exactCappedDamage) <= 1e-12;

console.log(JSON.stringify({
    id: "D263-HEAT-SEED-COHORTS-20261214",
    method: {
        history: "Two independent 50% Heat rolls resolve before the first t=1 Heat tick. A 50% first-shot damage bonus makes the first proc seed 1.5; the second proc seed is 1.0.",
        target: `Health-only target with ${healthCap} Health, zero direct damage, and no Armor. Each proc's full-lifetime Heat damage is 6 across six ticks.`,
        priorMeanSeedCappedDamage: 0.9,
    },
    exactOutcomes,
    exactUncappedDamage,
    modeledUncappedDamage: uncappedEncounter.statusDamageByPool.health,
    exactCappedDamage,
    modeledCappedDamage: cappedEncounter.statusDamageByPool.health,
    statusApplications: cappedEncounter.statusApplicationsByType.heat,
    matchesExactOracle,
}, null, 2));

if (!matchesExactOracle) process.exitCode = 1;
