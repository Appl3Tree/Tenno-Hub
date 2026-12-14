import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const rollCounts = [30, 31, 32];
const exactPerTypeCountLimit = 31;
const directDamage = 5;
const initialHealth = 65;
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

    const exactStatusDamage = Array.from({ length: statusRollsPerAttack + 1 }, (_, slashProcs) =>
        binomialProbability(statusRollsPerAttack, slashProcs) *
            Math.min(healthAfterDirectHit, slashProcs * slashDamagePerProcPerTick),
    ).reduce((sum, damage) => sum + damage, 0);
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
        exactCountOutcomes: statusRollsPerAttack + 1,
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
    id: "D247-THIRTY-ONE-PROC-DOT-COUNT-BOUNDARY-20261213",
    method: {
        target: "One 5-damage Impact hit leaves 60 Health; pools and armor are zero.",
        statusRolls: "Each status roll selects Slash or Radiation with equal probability; only Slash deals damage.",
        slashTick: "Each Slash application deals 4 damage on the first tick (24 per application across six one-second ticks).",
        exactOracle: "Use the Binomial(n, 0.5) distribution over Slash counts and apply min(60, 4 * count).",
        newBoundary: "Five-bit proc-count slots retain values 0 through 31; 32 rolls may exceed the per-type bound and stay on the mean-field fallback.",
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
