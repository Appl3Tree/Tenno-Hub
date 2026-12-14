import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const rollsPerProjectile = 7;
const binomialCoefficient = (trials: number, selected: number) => {
    let coefficient = 1;
    for (let index = 1; index <= selected; index++) {
        coefficient = coefficient * (trials - index + 1) / index;
    }
    return coefficient;
};
const binomialProbability = (trials: number, selected: number) =>
    binomialCoefficient(trials, selected) / (2 ** trials);

const exactIntegerProjectileOracle = (projectileCount: number) => {
    let directDamage = 0;
    let firstTickDamage = 0;
    const criticalOutcomeProbability = 1 / (2 ** projectileCount);
    for (let criticalMask = 0; criticalMask < 2 ** projectileCount; criticalMask++) {
        const criticalCount = Array.from(
            { length: projectileCount },
            (_, index) => Number((criticalMask & (1 << index)) !== 0),
        );
        const rawDirectDamage = criticalCount.reduce(
            (sum, isCritical) => sum + 5 * (isCritical ? 3 : 1),
            0,
        );
        const remainingHealth = Math.max(0, 25 - rawDirectDamage);
        directDamage += criticalOutcomeProbability * Math.min(25, rawDirectDamage);
        const enumerateStatusCounts = (projectileIndex: number, probability: number, tickDamage: number) => {
            if (projectileIndex >= projectileCount) {
                firstTickDamage += criticalOutcomeProbability * probability *
                    Math.min(remainingHealth, tickDamage);
                return;
            }
            for (let slashProcs = 0; slashProcs <= rollsPerProjectile; slashProcs++) {
                const normalizedCritSeed = criticalCount[projectileIndex] === 1 ? 1.5 : 0.5;
                enumerateStatusCounts(
                    projectileIndex + 1,
                    probability * binomialProbability(rollsPerProjectile, slashProcs),
                    tickDamage + slashProcs * (24 / 6) * normalizedCritSeed,
                );
            }
        };
        enumerateStatusCounts(0, 1, 0);
    }
    return { directDamage, firstTickDamage };
};

const floorOracle = exactIntegerProjectileOracle(1);
const ceilingOracle = exactIntegerProjectileOracle(2);
const exactFractionalOracle = {
    directDamage: (floorOracle.directDamage + ceilingOracle.directDamage) / 2,
    firstTickDamage: (floorOracle.firstTickDamage + ceilingOracle.firstTickDamage) / 2,
};
const modeled = simulateExpectedWeaponEncounter({
    damageByType: { impact: 5 },
    health: 25,
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0.5,
    critMultiplier: 3,
    expectedProjectiles: 1.5,
    expectedDamageMultiplier: 1.5,
    statusProcWeightsByType: { slash: 1, radiation: 1 },
    statusRollsPerAttack: 1.5 * rollsPerProjectile,
    dotDamagePerAttackByType: { slash: 24 },
    dotDamagePerApplicationByType: { slash: 24 },
    attackIntervalSeconds: 10,
    attackCountLimit: 1,
    maxAttacks: 1,
    maxDurationSeconds: 1.1,
});

const directDamageMatchesExact = Math.abs(modeled.directDamageByPool.health - exactFractionalOracle.directDamage) < 1e-9;
const firstTickMatchesExact = Math.abs(modeled.statusDamageByPool.health - exactFractionalOracle.firstTickDamage) < 1e-9;
const applicationsMatchExact =
    Math.abs(modeled.statusApplicationsByType.slash - 5.25) < 1e-9 &&
    Math.abs(modeled.statusApplicationsByType.radiation - 5.25) < 1e-9;
if (!directDamageMatchesExact || !firstTickMatchesExact || !applicationsMatchExact) {
    throw new Error("The fractional seven-roll-per-projectile Slash seed history did not match its exact floor/ceiling oracle");
}

console.log(JSON.stringify({
    method: "Independent per-projectile Binomial(7, 0.5) Slash-count and critical-mask oracle, averaged across the canonical one/two-projectile branches for expected multishot 1.5",
    expectedProjectiles: 1.5,
    rollsPerProjectile: 7,
    floorOracle,
    ceilingOracle,
    exactFractionalOracle,
    modeledDirectDamage: modeled.directDamageByPool.health,
    modeledFirstTickDamage: modeled.statusDamageByPool.health,
    statusApplicationsByType: {
        slash: modeled.statusApplicationsByType.slash,
        radiation: modeled.statusApplicationsByType.radiation,
    },
    remainingHealth: modeled.remainingPools.health,
    exactMatches: directDamageMatchesExact && firstTickMatchesExact && applicationsMatchExact,
}, null, 2));
