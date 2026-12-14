import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const statusTypes = [
    "impact", "puncture", "slash", "heat", "cold", "electricity",
    "toxin", "blast", "radiation", "gas", "corrosive", "void",
] as const;
const startingHealth = 2.075;
const directDamagePerHit = 1;
const healthBeforeSecondHit = startingHealth - directDamagePerHit;
const statusProcProbability = 0.5;
const boostedDamage = directDamagePerHit * 1.1;
const exactExpectedSecondHitDamage =
    (1 - statusProcProbability) * Math.min(directDamagePerHit, healthBeforeSecondHit) +
    statusProcProbability * Math.min(boostedDamage, healthBeforeSecondHit);
const exactExpectedDirectDamage = directDamagePerHit + exactExpectedSecondHitDamage;

const encounter = simulateExpectedWeaponEncounter({
    damageByType: { true: directDamagePerHit },
    health: startingHealth,
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0,
    critMultiplier: 1,
    directDamagePerStatusBonus: 0.1,
    expectedProjectiles: 1,
    expectedDamageMultiplier: 1,
    statusProcWeightsByType: Object.fromEntries(statusTypes.map((type) => [type, 1])),
    statusRollsPerAttack: statusProcProbability,
    // Blast's expiry occurs after this scoring window.
    blastStackHitDamagePerProc: 1,
    attackIntervalSeconds: 1,
    attackCountLimit: 2,
    maxAttacks: 2,
    maxDurationSeconds: 1.1,
});

const statusApplications = Object.fromEntries(statusTypes.map((type) => [
    type,
    encounter.statusApplicationsByType[type] ?? 0,
]));
const applicationsMatch = statusTypes.every((type) =>
    Math.abs((encounter.statusApplicationsByType[type] ?? 0) - 1 / 12) <= 1e-9,
);
const matchesExactOracle =
    Math.abs(encounter.directDamageByPool.health - exactExpectedDirectDamage) <= 1e-9 &&
    Math.abs(encounter.statusDamageByPool.health) <= 1e-9 &&
    Math.abs(encounter.remainingPools.health - (startingHealth - exactExpectedDirectDamage)) <= 1e-9 &&
    encounter.timeToKillSeconds === null && applicationsMatch;

console.log(JSON.stringify({
    id: "D257-TWELVE-TYPE-STATUS-ACROSS-HITS-20261214",
    method: {
        target: "Two one-damage direct hits against 2.075 Health; no Shields, Overguard, Armor, or DoT damage.",
        status: "Each attack has a 50% chance to select one of twelve equally weighted status types; the first status remains active for the second hit.",
        cap: "The first hit leaves 1.075 Health. If it applied any status, the second hit's 1.1 damage is capped at 1.075; otherwise the second hit deals 1.",
        exactOracle: "One no-proc branch and twelve equally likely proc-type branches yield 1 + (0.5 × 1 + 0.5 × 1.075) = 2.0375 expected direct damage.",
        previousSevenTypeFallback: "With the prior seven-type bound, the same encounter scored 2.0500091145833332 expected direct damage after averaging the status count before the target Health cap.",
    },
    statusRollBranches: 13,
    exactExpectedDirectDamage,
    previousSevenTypeFallbackDirectDamage: 2.0500091145833332,
    modeledDirectDamage: encounter.directDamageByPool.health,
    statusDamage: encounter.statusDamageByPool.health,
    remainingHealth: encounter.remainingPools.health,
    statusApplications,
    timeToKillSeconds: encounter.timeToKillSeconds,
    matchesExactOracle,
}, null, 2));

if (!matchesExactOracle) process.exitCode = 1;
