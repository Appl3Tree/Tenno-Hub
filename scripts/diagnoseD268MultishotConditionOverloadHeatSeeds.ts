import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const binomialCounts = [
    { count: 0, probability: 0.25 },
    { count: 1, probability: 0.5 },
    { count: 2, probability: 0.25 },
];
const healthCap = 4;
const outcomes = binomialCounts.flatMap((firstVolley) => binomialCounts.map((secondVolley) => {
    const firstVolleySeedDamage = firstVolley.count * 1.5;
    const secondVolleyConditionOverloadMultiplier = firstVolley.count > 0 ? 1.5 : 1;
    const secondVolleySeedDamage = secondVolley.count * secondVolleyConditionOverloadMultiplier;
    const totalSeedDamage = firstVolleySeedDamage + secondVolleySeedDamage;
    const totalTickDamage = firstVolley.count + secondVolley.count > 0
        ? Math.max(1, totalSeedDamage)
        : 0;
    return {
        firstVolleyHeatProcs: firstVolley.count,
        secondVolleyHeatProcs: secondVolley.count,
        probability: firstVolley.probability * secondVolley.probability,
        firstVolleySeedDamage,
        secondVolleySeedDamage,
        totalTickDamage,
        cappedTickDamage: Math.min(healthCap, totalTickDamage),
    };
}));
const exactUncappedDamage = outcomes.reduce(
    (sum, outcome) => sum + outcome.probability * outcome.totalTickDamage,
    0,
);
const exactCappedDamage = outcomes.reduce(
    (sum, outcome) => sum + outcome.probability * outcome.cappedTickDamage,
    0,
);
const meanConditionOverloadMultiplier = 1 + 0.5 * (1 - Math.pow(1 - 0.5, 2));
const meanSeedCappedDamage = outcomes.reduce((sum, outcome) => {
    const averagedDamage = outcome.firstVolleySeedDamage +
        outcome.secondVolleyHeatProcs * meanConditionOverloadMultiplier;
    const totalTickDamage = outcome.firstVolleyHeatProcs + outcome.secondVolleyHeatProcs > 0
        ? Math.max(1, averagedDamage)
        : 0;
    return sum + outcome.probability * Math.min(healthCap, totalTickDamage);
}, 0);
const input = {
    damageByType: { impact: 0 },
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    expectedProjectiles: 2,
    expectedDamageMultiplier: 2,
    statusProcWeightsByType: { heat: 1 },
    statusRollsPerAttack: 1,
    dotDamagePerAttackByType: { heat: 6 },
    dotDamagePerApplicationByType: { heat: 6 },
    conditionOverloadDamagePerStatusBonus: 0.5,
    attackIntervalSeconds: 1,
    shotsPerMagazine: 2,
    firstShotMagazineDamageBonus: 0.5,
    attackCountLimit: 2,
    maxAttacks: 2,
    maxDurationSeconds: 1.1,
};
const uncapped = simulateExpectedWeaponEncounter({ ...input, health: 1_000_000 });
const capped = simulateExpectedWeaponEncounter({ ...input, health: healthCap });
const matchesExactOracle =
    Math.abs(uncapped.statusDamageByPool.health - exactUncappedDamage) <= 1e-12 &&
    Math.abs(capped.statusDamageByPool.health - exactCappedDamage) <= 1e-12;

const fixture = {
    id: "D268-MULTISHOT-CONDITION-OVERLOAD-HEAT-SEEDS-20261214",
    method: {
        history: "Each of two pellets independently has a 50% Heat chance in each of two volleys. The first volley has a +50% magazine damage bonus. Before volley two, any Heat status from volley one contributes +50% Condition Overload to every Heat seed in that volley.",
        target: `Health-only target with ${healthCap} Health, zero direct damage, and no Armor. Both volleys resolve before the shared Heat tick at t=1.`,
        meanConditionOverloadMultiplier: Number(meanConditionOverloadMultiplier.toFixed(12)),
        meanSeedCappedDamage: Number(meanSeedCappedDamage.toFixed(12)),
    },
    outcomes,
    exactUncappedDamage,
    modeledUncappedDamage: uncapped.statusDamageByPool.health,
    exactCappedDamage,
    modeledCappedDamage: capped.statusDamageByPool.health,
    expectedHeatApplications: capped.statusApplicationsByType.heat,
    matchesExactOracle,
};
const output = JSON.stringify(fixture, null, 2);
console.log(output);

const outputArgument = process.argv.find((argument) => argument.startsWith("--output="));
if (outputArgument) {
    writeFileSync(resolve(outputArgument.slice("--output=".length)), `${output}\n`, "utf8");
}

if (!matchesExactOracle) process.exitCode = 1;
