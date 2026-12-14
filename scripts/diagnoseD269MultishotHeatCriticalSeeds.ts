import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const projectileSeedOutcomes = [
    { seedDamage: 0, probability: 0.5 },
    { seedDamage: 1, probability: 0.25 },
    { seedDamage: 2, probability: 0.25 },
];
const oneVolleyHealth = 1.5;
const oneVolleyOutcomes = projectileSeedOutcomes.flatMap((first) => projectileSeedOutcomes.map((second) => {
    const hasHeat = first.seedDamage + second.seedDamage > 0;
    const rawDamage = hasHeat ? Math.max(1, first.seedDamage + second.seedDamage) : 0;
    return {
        firstProjectileSeed: first.seedDamage,
        secondProjectileSeed: second.seedDamage,
        probability: first.probability * second.probability,
        rawDamage,
        cappedDamage: Math.min(oneVolleyHealth, rawDamage),
    };
}));
const exactOneVolleyDamage = oneVolleyOutcomes.reduce(
    (sum, outcome) => sum + outcome.probability * outcome.cappedDamage,
    0,
);
const volleySeedOutcomeMap = new Map<number, number>();
for (const first of projectileSeedOutcomes) {
    for (const second of projectileSeedOutcomes) {
        const seedDamage = first.seedDamage + second.seedDamage;
        volleySeedOutcomeMap.set(
            seedDamage,
            (volleySeedOutcomeMap.get(seedDamage) ?? 0) + first.probability * second.probability,
        );
    }
}
const volleySeedOutcomes = [...volleySeedOutcomeMap]
    .map(([seedDamage, probability]) => ({ seedDamage, probability }));
const meanOneVolleyDamage = [
    { heatProcs: 0, probability: 0.25 },
    { heatProcs: 1, probability: 0.5 },
    { heatProcs: 2, probability: 0.25 },
].reduce((sum, outcome) => sum + outcome.probability * Math.min(
    oneVolleyHealth,
    outcome.heatProcs > 0 ? outcome.heatProcs * 1.5 : 0,
), 0);

const twoVolleyHealth = 3.5;
const twoVolleyOutcomes = volleySeedOutcomes.flatMap((firstVolley) =>
    volleySeedOutcomes.map((secondVolley) => {
        const firstVolleySeed = firstVolley.seedDamage;
        const secondVolleySeed = secondVolley.seedDamage * (firstVolleySeed > 0 ? 1.5 : 1);
        const hasHeat = firstVolleySeed + secondVolleySeed > 0;
        const rawDamage = hasHeat ? Math.max(1, firstVolleySeed + secondVolleySeed) : 0;
        return {
            firstVolleySeed,
            secondVolleySeed,
            probability: firstVolley.probability * secondVolley.probability,
            rawDamage,
            cappedDamage: Math.min(twoVolleyHealth, rawDamage),
        };
    }),
);
const exactTwoVolleyUncappedDamage = twoVolleyOutcomes.reduce(
    (sum, outcome) => sum + outcome.probability * outcome.rawDamage,
    0,
);
const exactTwoVolleyCappedDamage = twoVolleyOutcomes.reduce(
    (sum, outcome) => sum + outcome.probability * outcome.cappedDamage,
    0,
);
const meanTwoVolleyCappedDamage = [
    { heatProcs: 0, probability: 0.25 },
    { heatProcs: 1, probability: 0.5 },
    { heatProcs: 2, probability: 0.25 },
].reduce((sum, firstVolley) => sum + [
    { heatProcs: 0, probability: 0.25 },
    { heatProcs: 1, probability: 0.5 },
    { heatProcs: 2, probability: 0.25 },
].reduce((secondSum, secondVolley) => {
    const rawDamage = firstVolley.heatProcs + secondVolley.heatProcs > 0
        ? Math.max(1, firstVolley.heatProcs * 1.5 + secondVolley.heatProcs * 1.5 *
            (firstVolley.heatProcs > 0 ? 1.375 : 1))
        : 0;
    return secondSum + secondVolley.probability * Math.min(twoVolleyHealth, rawDamage);
}, 0) * firstVolley.probability, 0);

const oneVolley = simulateExpectedWeaponEncounter({
    damageByType: { impact: 0 },
    health: oneVolleyHealth,
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0.5,
    critMultiplier: 2,
    expectedProjectiles: 2,
    expectedDamageMultiplier: 2,
    statusProcWeightsByType: { heat: 1 },
    statusRollsPerAttack: 1,
    dotDamagePerAttackByType: { heat: 9 },
    dotDamagePerApplicationByType: { heat: 9 },
    attackIntervalSeconds: 2,
    attackCountLimit: 1,
    maxAttacks: 1,
    maxDurationSeconds: 1.1,
});
const singleProjectile = simulateExpectedWeaponEncounter({
    damageByType: { impact: 0 },
    health: oneVolleyHealth,
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0.5,
    critMultiplier: 2,
    expectedProjectiles: 1,
    expectedDamageMultiplier: 1,
    statusProcWeightsByType: { heat: 1 },
    statusRollsPerAttack: 0.5,
    dotDamagePerAttackByType: { heat: 4.5 },
    dotDamagePerApplicationByType: { heat: 9 },
    attackIntervalSeconds: 2,
    attackCountLimit: 1,
    maxAttacks: 1,
    maxDurationSeconds: 1.1,
});
const twoVolleys = simulateExpectedWeaponEncounter({
    damageByType: { impact: 0 },
    health: twoVolleyHealth,
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0.5,
    critMultiplier: 2,
    expectedProjectiles: 2,
    expectedDamageMultiplier: 2,
    statusProcWeightsByType: { heat: 1 },
    statusRollsPerAttack: 1,
    dotDamagePerAttackByType: { heat: 9 },
    dotDamagePerApplicationByType: { heat: 9 },
    conditionOverloadDamagePerStatusBonus: 0.5,
    attackIntervalSeconds: 1,
    maxAttacks: 2,
    maxDurationSeconds: 1.1,
});
const matchesExactOracle =
    Math.abs(singleProjectile.statusDamageByPool.health - 0.625) <= 1e-12 &&
    Math.abs(oneVolley.statusDamageByPool.health - exactOneVolleyDamage) <= 1e-12 &&
    Math.abs(twoVolleys.statusDamageByPool.health - exactTwoVolleyCappedDamage) <= 1e-12 &&
    Math.abs(twoVolleys.statusDamageByPool.health - 2.640625) <= 1e-12 &&
    Math.abs(twoVolleys.statusApplicationsByType.heat - 2) <= 1e-12;

const fixture = {
    id: "D269-MULTISHOT-HEAT-CRITICAL-SEEDS-20261214",
    sourceRule: "Critical DoTs use the effective critical multiplier of the inducing hit (https://wiki.warframe.com/w/Damage/Calculation).",
    method: {
        eachProjectileHeatChance: 0.5,
        criticalChance: 0.5,
        criticalMultiplier: 2,
        averageHeatApplicationTickDamage: 1.5,
        singleProjectileTargetHealth: oneVolleyHealth,
        singleProjectileExpectedDamage: 0.625,
        singleProjectileMeanSeedDamage: 0.75,
        oneVolleyTargetHealth: oneVolleyHealth,
        twoVolleyTargetHealth: twoVolleyHealth,
        twoVolleyConditionOverloadBonusPerActiveStatusType: 0.5,
        twoVolleyMeanConditionOverloadMultiplier: 1.375,
        twoVolleyMeanCriticalSeedDamage: meanTwoVolleyCappedDamage,
    },
    oneVolleyOutcomes,
    exactSingleProjectileDamage: 0.625,
    modeledSingleProjectileDamage: singleProjectile.statusDamageByPool.health,
    exactOneVolleyDamage,
    modeledOneVolleyDamage: oneVolley.statusDamageByPool.health,
    meanOneVolleyDamage,
    rawTwoVolleyProjectileSeedHistories: projectileSeedOutcomes.length ** 4,
    aggregatedTwoVolleySeedOutcomes: twoVolleyOutcomes.length,
    volleySeedOutcomes,
    twoVolleyOutcomes,
    exactTwoVolleyUncappedDamage,
    exactTwoVolleyCappedDamage,
    modeledTwoVolleyDamage: twoVolleys.statusDamageByPool.health,
    meanTwoVolleyCappedDamage,
    expectedTwoVolleyHeatApplications: twoVolleys.statusApplicationsByType.heat,
    matchesExactOracle,
};
const output = JSON.stringify(fixture, null, 2);
console.log(output);

const outputArgument = process.argv.find((argument) => argument.startsWith("--output="));
if (outputArgument) {
    writeFileSync(resolve(outputArgument.slice("--output=".length)), `${output}\n`, "utf8");
}

if (!matchesExactOracle) process.exitCode = 1;
