import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const statusTypes = [
    "impact", "puncture", "slash", "heat", "cold", "electricity", "toxin",
    "blast", "radiation", "gas", "corrosive", "viral", "void", "tau",
] as const;
const rollsPerProjectile = 3;
const toxinTickDamage = 5 / 6;
const typeProbability = 1 / statusTypes.length;

const factorial = (value: number) => {
    let product = 1;
    for (let factor = 2; factor <= value; factor++) product *= factor;
    return product;
};

interface BaseProjectileOutcome {
    toxin: number;
    viral: number;
    tau: number;
    probability: number;
}

const baseOutcomes: BaseProjectileOutcome[] = [];
for (let toxin = 0; toxin <= rollsPerProjectile; toxin++) {
    for (let viral = 0; viral <= rollsPerProjectile - toxin; viral++) {
        for (let tau = 0; tau <= rollsPerProjectile - toxin - viral; tau++) {
            const other = rollsPerProjectile - toxin - viral - tau;
            baseOutcomes.push({
                toxin,
                viral,
                tau,
                probability: factorial(rollsPerProjectile) /
                    (factorial(toxin) * factorial(viral) * factorial(tau) * factorial(other)) *
                    typeProbability ** (toxin + viral + tau) *
                    ((statusTypes.length - 3) / statusTypes.length) ** other,
            });
        }
    }
}

let exactFirstTickDamage = 0;
let exactToxinApplications = 0;
let exactViralApplications = 0;
let exactTauApplications = 0;
let exactOutcomeCount = 0;
for (const firstProjectile of baseOutcomes) {
    // Tau on projectile one adds 10% status chance per stack to projectile
    // two's three base rolls. Its fractional bonus cannot select Tau itself.
    const fractionalBonusRoll = rollsPerProjectile * 0.1 * firstProjectile.tau;
    const bonusOutcomes = [
        { toxin: 0, viral: 0, probability: 1 - 2 * fractionalBonusRoll * typeProbability },
        { toxin: 1, viral: 0, probability: fractionalBonusRoll * typeProbability },
        { toxin: 0, viral: 1, probability: fractionalBonusRoll * typeProbability },
    ];
    for (const secondProjectile of baseOutcomes) {
        for (const bonus of bonusOutcomes) {
            const probability = firstProjectile.probability *
                secondProjectile.probability * bonus.probability;
            const toxin = firstProjectile.toxin + secondProjectile.toxin + bonus.toxin;
            const viral = firstProjectile.viral + secondProjectile.viral + bonus.viral;
            const tau = firstProjectile.tau + secondProjectile.tau;
            const viralMultiplier = viral > 0 ? 2 + 0.25 * (viral - 1) : 1;
            exactFirstTickDamage += toxinTickDamage * toxin * viralMultiplier * probability;
            exactToxinApplications += toxin * probability;
            exactViralApplications += viral * probability;
            exactTauApplications += tau * probability;
            exactOutcomeCount++;
        }
    }
}

const encounter = simulateExpectedWeaponEncounter({
    damageByType: {},
    health: 15,
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0,
    critMultiplier: 1,
    expectedProjectiles: 2,
    expectedDamageMultiplier: 2,
    statusProcWeightsByType: Object.fromEntries(statusTypes.map((type) => [type, 1])),
    statusRollsPerAttack: rollsPerProjectile * 2,
    statusImmuneTypes: ["magnetic"],
    dotDamagePerAttackByType: { toxin: 5 },
    dotDamagePerApplicationByType: { toxin: 5 },
    toxinBypassesShields: true,
    attackIntervalSeconds: 1,
    maxAttacks: 1,
    attackCountLimit: 1,
    maxDurationSeconds: 1.1,
});

const statusApplications = Object.fromEntries(statusTypes.map((type) => [
    type,
    encounter.statusApplicationsByType[type] ?? 0,
]));
const applicationsMatch =
    Math.abs((encounter.statusApplicationsByType.toxin ?? 0) - exactToxinApplications) <= 1e-9 &&
    Math.abs((encounter.statusApplicationsByType.viral ?? 0) - exactViralApplications) <= 1e-9 &&
    Math.abs((encounter.statusApplicationsByType.tau ?? 0) - exactTauApplications) <= 1e-9;
const matchesExactOracle = exactOutcomeCount === baseOutcomes.length ** 2 * 3 && applicationsMatch &&
    Math.abs(encounter.statusDamageByPool.health - exactFirstTickDamage) <= 1e-9 &&
    Math.abs(encounter.remainingPools.health - (15 - exactFirstTickDamage)) <= 1e-9 &&
    encounter.timeToKillSeconds === null;

console.log(JSON.stringify({
    id: "D259-TAU-VIRAL-TOXIN-CORRELATION-20261214",
    method: {
        target: "15 Health with no Shields, Overguard, Armor, or direct damage; only the first Toxin tick lands within the 1.1-second window.",
        statuses: "Two projectiles each make three base rolls among fourteen equally weighted non-Magnetic types, including Toxin, Viral, and Tau.",
        tauSequence: "Tau stacks from projectile one add 10% status chance per stack to projectile two's three base rolls; its fractional bonus cannot select Tau.",
        exactOracle: "Enumerate all paired base-proc count vectors and the second projectile's no-extra/Toxin/Viral fractional-roll outcomes. Toxin's first tick is 5/6 per proc and uses Viral count from the same history.",
        bound: "The Tau-sequenced joint distribution retains at most three requested status types and 512 outcomes; Viral is included when space remains alongside the tracked DoT types.",
    },
    exactOutcomeCount,
    exactExpectedFirstTickDamage: exactFirstTickDamage,
    exactStatusApplications: {
        toxin: exactToxinApplications,
        viral: exactViralApplications,
        tau: exactTauApplications,
    },
    modeledFirstTickDamage: encounter.statusDamageByPool.health,
    remainingHealth: encounter.remainingPools.health,
    statusApplications,
    matchesExactOracle,
}, null, 2));

if (!matchesExactOracle) process.exitCode = 1;
