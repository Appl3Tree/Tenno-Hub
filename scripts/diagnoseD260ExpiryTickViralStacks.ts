import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const statusTypes = [
    "impact", "puncture", "slash", "heat", "cold", "electricity", "toxin",
    "blast", "radiation", "gas", "corrosive", "viral", "void", "tau",
] as const;
const rollsPerProjectile = 3;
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
let exactCappedDamage = 0;
let exactCappedKillProbability = 0;
let exactToxinApplications = 0;
let exactViralApplications = 0;
let exactTauApplications = 0;
let exactOutcomeCount = 0;
for (const firstProjectile of baseOutcomes) {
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
            exactFirstTickDamage += (5 / 6) * toxin * viralMultiplier * probability;
            const uncappedTotalDamage = 5 * toxin * viralMultiplier;
            exactCappedDamage += Math.min(10, uncappedTotalDamage) * probability;
            if (uncappedTotalDamage >= 10) exactCappedKillProbability += probability;
            exactToxinApplications += toxin * probability;
            exactViralApplications += viral * probability;
            exactTauApplications += tau * probability;
            exactOutcomeCount++;
        }
    }
}

const encounterInput = {
    damageByType: {},
    health: 100,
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
};
const fiveTickEncounter = simulateExpectedWeaponEncounter({
    ...encounterInput,
    maxDurationSeconds: 5.1,
});
const sixTickEncounter = simulateExpectedWeaponEncounter({
    ...encounterInput,
    maxDurationSeconds: 6.1,
});
const cappedEncounter = simulateExpectedWeaponEncounter({
    ...encounterInput,
    health: 10,
    maxDurationSeconds: 6.1,
});

const modeledFirstFiveTicks = fiveTickEncounter.statusDamageByPool.health;
const modeledSixthTick = sixTickEncounter.statusDamageByPool.health - modeledFirstFiveTicks;
const exactSixTickDamage = exactFirstTickDamage * 6;
const applicationsMatch =
    Math.abs((sixTickEncounter.statusApplicationsByType.toxin ?? 0) - exactToxinApplications) <= 1e-9 &&
    Math.abs((sixTickEncounter.statusApplicationsByType.viral ?? 0) - exactViralApplications) <= 1e-9 &&
    Math.abs((sixTickEncounter.statusApplicationsByType.tau ?? 0) - exactTauApplications) <= 1e-9;
const matchesExactOracle = exactOutcomeCount === baseOutcomes.length ** 2 * 3 && applicationsMatch &&
    Math.abs(modeledFirstFiveTicks - exactFirstTickDamage * 5) <= 1e-9 &&
    Math.abs(modeledSixthTick - exactFirstTickDamage) <= 1e-9 &&
    Math.abs(sixTickEncounter.statusDamageByPool.health - exactSixTickDamage) <= 1e-9 &&
    Math.abs(sixTickEncounter.remainingPools.health - (100 - exactSixTickDamage)) <= 1e-9 &&
    Math.abs(cappedEncounter.statusDamageByPool.health - exactCappedDamage) <= 1e-9 &&
    Math.abs(cappedEncounter.remainingPools.health - (10 - exactCappedDamage)) <= 1e-9 &&
    sixTickEncounter.timeToKillSeconds === null;

console.log(JSON.stringify({
    id: "D260-VIRAL-STACKS-THROUGH-EXPIRY-TICK-20261214",
    method: {
        target: "100 Health without defenses or direct damage; a second 10-Health run checks per-history caps and DoT kills. One two-projectile attack schedules six Toxin ticks at t=1 through t=6.",
        statuses: "Enumerate the same fourteen equally weighted non-Magnetic status weights and Tau-generated fractional rolls as D259.",
        expiryOrder: "Viral and Toxin statuses both expire at t=6. The encounter processes scheduled ticks before expiring statuses at that timestamp, so Viral applies to the final Toxin tick.",
        exactOracle: "The 1,200 mutually exclusive proc histories give 0.478129984181154 damage per Toxin tick and 2.868779905086925 across six ticks.",
    },
    exactOutcomeCount,
    exactFirstTickDamage,
    exactSixTickDamage,
    exactCappedDamage,
    exactCappedKillProbability,
    priorObservedSixTickDamage: 2.7516193086608713,
    priorObservedCappedDamage: 2.5581738844389426,
    modeledFirstFiveTicks,
    modeledSixthTick,
    modeledSixTickDamage: sixTickEncounter.statusDamageByPool.health,
    remainingHealth: sixTickEncounter.remainingPools.health,
    modeledCappedDamage: cappedEncounter.statusDamageByPool.health,
    cappedRemainingHealth: cappedEncounter.remainingPools.health,
    exactStatusApplications: {
        toxin: exactToxinApplications,
        viral: exactViralApplications,
        tau: exactTauApplications,
    },
    statusApplications: {
        toxin: sixTickEncounter.statusApplicationsByType.toxin ?? 0,
        viral: sixTickEncounter.statusApplicationsByType.viral ?? 0,
        tau: sixTickEncounter.statusApplicationsByType.tau ?? 0,
    },
    matchesExactOracle,
}, null, 2));

if (!matchesExactOracle) process.exitCode = 1;
