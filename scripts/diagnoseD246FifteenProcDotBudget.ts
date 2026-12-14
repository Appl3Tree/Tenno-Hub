import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const rollCounts = [14, 15, 16];
const exactPerTypeCountLimit = 15;
const directDamage = 5;
const initialHealth = 35;
const healthAfterDirectHit = initialHealth - directDamage;
const slashDamagePerProcPerTick = 4;

const results = rollCounts.map((statusRollsPerAttack) => {
    const encounter = simulateExpectedWeaponEncounter({
        damageByType: { impact: directDamage },
        health: initialHealth,
        shields: 0,
        overguard: 0,
        armor: 0,
        faction: "",
        critChance: 0,
        critMultiplier: 1,
        expectedProjectiles: 1,
        expectedDamageMultiplier: 1,
        statusProcWeightsByType: { slash: 1, radiation: 1 },
        statusRollsPerAttack,
        dotDamagePerAttackByType: { slash: 24 },
        dotDamagePerApplicationByType: { slash: 24 },
        attackIntervalSeconds: 10,
        attackCountLimit: 1,
        maxAttacks: 1,
        maxDurationSeconds: 1.1,
    });

    const exactStatusDamage = Array.from({ length: statusRollsPerAttack + 1 }, (_, slashProcs) => {
        const probability = binomialProbability(statusRollsPerAttack, slashProcs);
        return probability * Math.min(healthAfterDirectHit, slashProcs * slashDamagePerProcPerTick);
    }).reduce((sum, damage) => sum + damage, 0);
    const meanFieldStatusDamage = Math.min(
        healthAfterDirectHit,
        statusRollsPerAttack / 2 * slashDamagePerProcPerTick,
    );
    const path = statusRollsPerAttack <= exactPerTypeCountLimit
        ? "exact-joint-status-history"
        : "bounded-mean-field-fallback";
    const expectedSelectedDamage = path === "exact-joint-status-history"
        ? exactStatusDamage
        : meanFieldStatusDamage;
    const modeledStatusDamage = encounter.statusDamageByPool.health;

    return {
        statusRollsPerAttack,
        path,
        exactOutcomes: 2 ** statusRollsPerAttack,
        exactExpectedStatusDamage: exactStatusDamage,
        meanFieldExpectedStatusDamage: meanFieldStatusDamage,
        modeledStatusDamage,
        absoluteErrorFromExact: Math.abs(modeledStatusDamage - exactStatusDamage),
        modeledSlashApplications: encounter.statusApplicationsByType.slash,
        expectedSlashApplications: statusRollsPerAttack / 2,
        remainingHealth: encounter.remainingPools.health,
        matchesSelectedPath: Math.abs(modeledStatusDamage - expectedSelectedDamage) <= 1e-9,
    };
});

const exactResults = results.filter((result) => result.path === "exact-joint-status-history");
const maximumExactOracleError = Math.max(...exactResults.map((result) => result.absoluteErrorFromExact));
const everyProfileMatchesSelectedPath = results.every((result) => result.matchesSelectedPath &&
    Math.abs(result.modeledSlashApplications - result.expectedSlashApplications) <= 1e-9);

console.log(JSON.stringify({
    id: "D246-FIFTEEN-PROC-DOT-COUNT-BOUNDARY-20261213",
    method: {
        target: "One 5-damage Impact hit leaves 30 Health; pools and armor are zero.",
        statusRolls: "Each status roll selects Slash or Radiation with equal probability; only Slash deals damage.",
        slashTick: "Each Slash application deals 4 damage on the first tick (24 per application across six one-second ticks).",
        exactOracle: "Enumerate the Binomial(n, 0.5) Slash count and apply min(30, 4 * count) damage.",
        newBoundary: "Four-bit proc-count slots retain values 0 through 15; 16 rolls exceed the per-type bound and keep the mean-field fallback.",
    },
    profiles: results.length,
    maximumExactOracleError,
    everyProfileMatchesSelectedPath,
    results,
}, null, 2));

if (!everyProfileMatchesSelectedPath || maximumExactOracleError > 1e-9) process.exitCode = 1;

function binomialProbability(trials: number, successes: number): number {
    let coefficient = 1;
    for (let index = 1; index <= successes; index++) {
        coefficient *= (trials - successes + index) / index;
    }
    return coefficient / 2 ** trials;
}
