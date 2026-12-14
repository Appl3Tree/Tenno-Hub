import {
    getDiscreteProjectileCountOutcomes,
    simulateExpectedWeaponEncounter,
} from "../src/domain/logic/targetDamage";
import { enemyArmorDamageMultiplier } from "../src/domain/logic/damageRuleset";

const projectileCounts = [12, 13, 14, 15];
const exactJointProjectileLimit = 14;
const extendedTransitionBudget = 32_768;
const maximumEncounterPoolStates = 16_384;

const results = projectileCounts.map((projectileCount) => {
    const encounter = simulateExpectedWeaponEncounter({
        damageByType: { impact: 100 },
        rawDamageByType: { impact: 100 },
        baseDamageTotal: 100,
        health: 10_000,
        shields: 0,
        overguard: 0,
        armor: 100,
        faction: "",
        attackIntervalSeconds: 1,
        maxAttacks: 1,
        maxDurationSeconds: 1,
        expectedProjectiles: projectileCount,
        expectedDamageMultiplier: projectileCount,
        projectileCountOutcomes: getDiscreteProjectileCountOutcomes(projectileCount),
        statusProcWeightsByType: { corrosive: 1 },
        statusRollsPerAttack: projectileCount / 2,
    });

    let exactExpectedDamage = 0;
    for (let procMask = 0; procMask < 2 ** projectileCount; procMask++) {
        let corrosiveStacks = 0;
        let damage = 0;
        for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
            const armorStrip = corrosiveStacks <= 0
                ? 0
                : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
            damage += 100 * enemyArmorDamageMultiplier(100 * (1 - armorStrip));
            if ((procMask & (1 << projectileIndex)) !== 0) corrosiveStacks++;
        }
        exactExpectedDamage += damage / (2 ** projectileCount);
    }

    const exactBranchTransitions = 2 ** (projectileCount + 1) - 2;
    const isWithinExactBoundary = projectileCount <= exactJointProjectileLimit &&
        exactBranchTransitions <= extendedTransitionBudget;
    const expectedFallbackDamage = projectileCount * 100 * enemyArmorDamageMultiplier(100);
    const modeledDamage = encounter.directDamageByPool.health;

    return {
        projectileCount,
        independentProcMasks: 2 ** projectileCount,
        exactBranchTransitions,
        path: isWithinExactBoundary ? "exact-sequential-status-history" : "bounded-mean-field-fallback",
        exactExpectedDamage,
        modeledDamage,
        absoluteErrorFromExact: Math.abs(modeledDamage - exactExpectedDamage),
        expectedFallbackDamage,
        matchesSelectedPath: Math.abs(
            modeledDamage - (isWithinExactBoundary ? exactExpectedDamage : expectedFallbackDamage),
        ) <= 1e-9,
        modeledCorrosiveApplications: encounter.statusApplicationsByType.corrosive,
        expectedCorrosiveApplications: projectileCount / 2,
    };
});

const exactResults = results.filter((result) => result.path === "exact-sequential-status-history");
const maximumExactOracleError = Math.max(...exactResults.map((result) => result.absoluteErrorFromExact));
const everyProfileMatchesSelectedPath = results.every((result) => result.matchesSelectedPath &&
    Math.abs(result.modeledCorrosiveApplications - result.expectedCorrosiveApplications) <= 1e-9);

console.log(JSON.stringify({
    id: "D241-FOURTEEN-PELLET-CORROSIVE-STATE-BOUNDARY-20261213",
    method: {
        projectileDamage: "Each projectile deals 100 Impact damage against 100 Armor and Health-only pools.",
        statusRolls: "Each projectile has one independent 50% Corrosive proc chance; each proc applies after that projectile's hit.",
        exactOracle: "Enumerate every proc mask and apply each projectile against the armor after prior Corrosive procs; Corrosive strip caps at 80%.",
        transitionCount: "A binary status tree visits 2 + 4 + ... + 2^N = 2^(N+1) - 2 branches.",
        newBoundary: `Exact joint projectile support through ${exactJointProjectileLimit} projectiles with an extended ${extendedTransitionBudget}-transition Corrosive budget and ${maximumEncounterPoolStates} retained encounter states.`,
    },
    profiles: results.length,
    maximumExactOracleError,
    everyProfileMatchesSelectedPath,
    results,
}, null, 2));

if (!everyProfileMatchesSelectedPath || maximumExactOracleError > 1e-9) process.exitCode = 1;
