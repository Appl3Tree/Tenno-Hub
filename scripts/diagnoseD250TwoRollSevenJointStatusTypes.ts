import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const statusTypes = ["cold", "puncture", "corrosive", "heat", "slash", "electricity", "toxin"] as const;
const damagingTypes = new Set(["slash", "electricity", "toxin"]);
const directDamage = 1;
const startingHealth = 16;
const remainingHealthBeforeTicks = startingHealth - directDamage;
const statusRolls = 2;

// Independently enumerate both ordered status rolls. The selected damaging
// effects stack, but their first tick can consume no more than the remaining
// Health; all 7^2 outcomes are weighted equally.
let exactStatusDamage = 0;
const exactOutcomes = [] as Array<{
    firstStatus: typeof statusTypes[number];
    secondStatus: typeof statusTypes[number];
    statusDamage: number;
}>;
for (const firstStatus of statusTypes) {
    for (const secondStatus of statusTypes) {
        const hasDamageOverTime = damagingTypes.has(firstStatus) || damagingTypes.has(secondStatus);
        const statusDamage = hasDamageOverTime ? remainingHealthBeforeTicks : 0;
        exactStatusDamage += statusDamage / statusTypes.length ** statusRolls;
        exactOutcomes.push({ firstStatus, secondStatus, statusDamage });
    }
}

const encounter = simulateExpectedWeaponEncounter({
    damageByType: { impact: directDamage },
    health: startingHealth,
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0,
    critMultiplier: 1,
    // This includes every status count in the bounded joint attack history.
    // No statuses are active before the one scored attack.
    directDamagePerStatusBonus: 0.1,
    expectedProjectiles: 1,
    expectedDamageMultiplier: 1,
    statusProcWeightsByType: Object.fromEntries(statusTypes.map((type) => [type, 1])),
    statusRollsPerAttack: statusRolls,
    dotDamagePerAttackByType: { slash: 600, electricity: 600, toxin: 600 },
    dotDamagePerApplicationByType: { slash: 600, electricity: 600, toxin: 600 },
    attackIntervalSeconds: 10,
    attackCountLimit: 1,
    maxAttacks: 1,
    maxDurationSeconds: 1.1,
});

const applicationsMatch = statusTypes.every((type) =>
    Math.abs((encounter.statusApplicationsByType[type] ?? 0) - statusRolls / statusTypes.length) <= 1e-9,
);
const matchesExactOracle = Math.abs(encounter.statusDamageByPool.health - exactStatusDamage) <= 1e-9 &&
    Math.abs(encounter.remainingPools.health - (startingHealth - directDamage - exactStatusDamage)) <= 1e-9 &&
    encounter.timeToKillSeconds === null && applicationsMatch;

console.log(JSON.stringify({
    id: "D250-TWO-ROLL-SEVEN-JOINT-STATUS-TYPES-20261213",
    method: {
        target: "One Impact damage leaves 15 Health; Shields, Overguard, and Armor are zero.",
        rolls: "Two independent ordered rolls each choose uniformly among seven status types.",
        damage: "Slash, Electricity, and Toxin each cap the remaining 15 Health on their first tick; multiple damaging rolls cannot exceed the pool.",
        exactOracle: "Enumerate all 49 ordered roll pairs. The chance of no DoT is (4/7)^2; expected status damage is 15 * (1 - (4/7)^2) = 495/49.",
        previousSixTypeFallback: "With a six-type joint-history bound, the same profile scored 15 status damage instead of 495/49.",
        boundedState: "Seven status types and two rolls fit the existing per-event outcome and 65,536-state limits.",
    },
    exactOutcomes: exactOutcomes.length,
    exactExpectedStatusDamage: exactStatusDamage,
    previousSixTypeFallbackStatusDamage: 15,
    modeledStatusDamage: encounter.statusDamageByPool.health,
    remainingHealth: encounter.remainingPools.health,
    timeToKillSeconds: encounter.timeToKillSeconds,
    statusApplicationsByType: Object.fromEntries(statusTypes.map((type) => [
        type,
        encounter.statusApplicationsByType[type] ?? 0,
    ])),
    matchesExactOracle,
}, null, 2));

if (!matchesExactOracle || exactOutcomes.length !== 49) process.exitCode = 1;
