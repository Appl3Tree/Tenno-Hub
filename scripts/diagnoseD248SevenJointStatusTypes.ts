import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const statusTypes = ["cold", "puncture", "corrosive", "heat", "slash", "electricity", "toxin"] as const;
const exactStatusDamage = (3 / statusTypes.length) * 15;
const encounter = simulateExpectedWeaponEncounter({
    damageByType: { impact: 1 },
    health: 16,
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0,
    critMultiplier: 1,
    // This makes all seven status counts part of the joint attack history.
    // There is no earlier status on the one-hit encounter to boost this shot.
    directDamagePerStatusBonus: 0.1,
    expectedProjectiles: 1,
    expectedDamageMultiplier: 1,
    statusProcWeightsByType: Object.fromEntries(statusTypes.map((type) => [type, 1])),
    statusRollsPerAttack: 1,
    // Each of these three possible DoTs independently deals more than the 15
    // Health left after direct Impact damage on its first tick.
    dotDamagePerAttackByType: { slash: 600, electricity: 600, toxin: 600 },
    dotDamagePerApplicationByType: { slash: 600, electricity: 600, toxin: 600 },
    attackIntervalSeconds: 10,
    attackCountLimit: 1,
    maxAttacks: 1,
    maxDurationSeconds: 1.1,
});

const statusApplications = Object.fromEntries(statusTypes.map((type) => [
    type,
    encounter.statusApplicationsByType[type] ?? 0,
]));
const everyStatusApplicationMatches = statusTypes.every((type) =>
    Math.abs((encounter.statusApplicationsByType[type] ?? 0) - 1 / statusTypes.length) <= 1e-9,
);
const matchesExactOracle = Math.abs(encounter.statusDamageByPool.health - exactStatusDamage) <= 1e-9 &&
    Math.abs(encounter.remainingPools.health - (16 - 1 - exactStatusDamage)) <= 1e-9 &&
    encounter.timeToKillSeconds === null && everyStatusApplicationMatches;

console.log(JSON.stringify({
    id: "D248-SEVEN-JOINT-STATUS-TYPES-20261213",
    method: {
        target: "One Impact damage leaves 15 Health; Shields, Overguard, and Armor are zero.",
        statusRoll: "One roll selects exactly one of seven equally weighted statuses.",
        damageOutcomes: "Slash, Electricity, and Toxin each cap the remaining 15 Health on their first tick; other outcomes deal no configured DoT.",
        exactOracle: "Three of seven mutually exclusive outcomes deal 15 Health damage, so the expected status damage is 45/7.",
        previousSixTypeFallback: "With the prior six-type joint-history bound, the same profile scored 15 status damage instead of the exact 45/7.",
        newBound: "Seven joint status types fit the bounded per-event history; larger histories keep the existing fallback.",
    },
    exactExpectedStatusDamage: exactStatusDamage,
    previousSixTypeFallbackStatusDamage: 15,
    modeledStatusDamage: encounter.statusDamageByPool.health,
    remainingHealth: encounter.remainingPools.health,
    timeToKillSeconds: encounter.timeToKillSeconds,
    statusApplications,
    matchesExactOracle,
}, null, 2));

if (!matchesExactOracle) process.exitCode = 1;
