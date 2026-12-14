import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const healthCap = 2.2;
const exactOutcomes = [0, 1].flatMap((firstHeat) => [0, 1].map((secondHeat) => {
    const firstSeed = firstHeat * 1.5;
    const secondSeed = secondHeat * (firstHeat ? 1.5 : 1);
    const uncappedDamage = firstHeat + secondHeat > 0 ? Math.max(1, firstSeed + secondSeed) : 0;
    return {
        firstHeat,
        secondHeat,
        probability: 0.25,
        firstSeed,
        secondSeed,
        uncappedDamage,
        cappedDamage: Math.min(healthCap, uncappedDamage),
    };
}));
const exactUncappedDamage = exactOutcomes.reduce(
    (sum, outcome) => sum + outcome.probability * outcome.uncappedDamage,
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
    id: "D266-CONDITION-OVERLOAD-HEAT-SEED-HISTORIES-20261214",
    method: {
        history: "Two independent 50% Heat rolls resolve at t=0 and t=1. The first shot has a 50% magazine damage bonus. On the second attack, the first Heat status is active only in histories where its first roll succeeded, so its +50% Condition Overload contribution stays attached to that history's second proc seed.",
        target: `Health-only target with ${healthCap} Health, zero direct damage, and no Armor. Both proc histories reach the first shared Heat tick at t=1.`,
        priorMeanSeedCappedDamage: 1.2375,
    },
    exactOutcomes,
    exactUncappedDamage,
    modeledUncappedDamage: uncapped.statusDamageByPool.health,
    exactCappedDamage,
    modeledCappedDamage: capped.statusDamageByPool.health,
    statusApplications: capped.statusApplicationsByType.heat,
    matchesExactOracle,
};
const output = JSON.stringify(fixture, null, 2);
console.log(output);

const outputArgument = process.argv.find((argument) => argument.startsWith("--output="));
if (outputArgument) {
    writeFileSync(resolve(outputArgument.slice("--output=".length)), `${output}\n`, "utf8");
}

if (!matchesExactOracle) process.exitCode = 1;
