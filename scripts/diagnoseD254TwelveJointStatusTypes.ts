import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const statusTypes = [
    "impact", "puncture", "slash", "heat", "cold", "electricity",
    "toxin", "blast", "radiation", "gas", "corrosive", "void",
] as const;
const damagingTypes = new Set(["slash", "electricity", "toxin"]);
const directDamage = 1;
const startingHealth = 16;
const remainingHealthBeforeTicks = startingHealth - directDamage;

// Independently enumerate the one status roll. Each equally likely type is
// mutually exclusive; the three configured DoTs cap the remaining Health.
const exactOutcomes = statusTypes.map((type) => ({
    type,
    statusDamage: damagingTypes.has(type) ? remainingHealthBeforeTicks : 0,
}));
const exactStatusDamage = exactOutcomes.reduce(
    (sum, outcome) => sum + outcome.statusDamage / exactOutcomes.length,
    0,
);

const encounter = simulateExpectedWeaponEncounter({
    damageByType: { impact: directDamage },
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
    statusRollsPerAttack: 1,
    dotDamagePerAttackByType: { slash: 600, electricity: 600, toxin: 600 },
    dotDamagePerApplicationByType: { slash: 600, electricity: 600, toxin: 600 },
    // The Blast proc is allowed to enter the shared joint count history; its
    // six-second expiry is beyond this 1.1-second scoring window.
    blastStackHitDamagePerProc: 1,
    attackIntervalSeconds: 10,
    attackCountLimit: 1,
    maxAttacks: 1,
    maxDurationSeconds: 1.1,
});

const statusApplications = Object.fromEntries(statusTypes.map((type) => [
    type,
    encounter.statusApplicationsByType[type] ?? 0,
]));
const applicationsMatch = statusTypes.every((type) =>
    Math.abs((encounter.statusApplicationsByType[type] ?? 0) - 1 / statusTypes.length) <= 1e-9,
);
const matchesExactOracle = Math.abs(encounter.statusDamageByPool.health - exactStatusDamage) <= 1e-9 &&
    Math.abs(encounter.remainingPools.health - (startingHealth - directDamage - exactStatusDamage)) <= 1e-9 &&
    encounter.timeToKillSeconds === null && applicationsMatch;

console.log(JSON.stringify({
    id: "D254-TWELVE-JOINT-STATUS-TYPES-20261214",
    method: {
        target: "One Impact damage leaves 15 Health; Shields, Overguard, and Armor are zero.",
        statusRoll: "One roll selects exactly one of twelve equally weighted status types.",
        damage: "Slash, Electricity, and Toxin each cap the remaining 15 Health on their first tick; all other first-window outcomes deal no DoT.",
        exactOracle: "Enumerate the twelve mutually exclusive outcomes. Three deal 15 Health damage, so expected status damage is 45/12 = 3.75.",
        previousSevenTypeFallback: "The same profile returned 15 status damage with the prior seven-type history cutoff; all three capped DoTs were averaged before the shared Health cap.",
        eventBound: "Joint status outcome vectors and encounter pool states are capped at 65,536; a one-projectile event with at most six status rolls and 15 types has at most 54,264 count vectors including no-proc outcomes.",
    },
    exactOutcomeCount: exactOutcomes.length,
    exactExpectedStatusDamage: exactStatusDamage,
    previousSevenTypeFallbackStatusDamage: 15,
    modeledStatusDamage: encounter.statusDamageByPool.health,
    remainingHealth: encounter.remainingPools.health,
    timeToKillSeconds: encounter.timeToKillSeconds,
    statusApplications,
    matchesExactOracle,
}, null, 2));

if (!matchesExactOracle || exactOutcomes.length !== 12) process.exitCode = 1;
