import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const projectileCount = 2;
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

let zeroCritFirstTickDamage = 0;
let oneCritFirstTickDamage = 0;
for (let criticalProjectileSlashProcs = 0;
    criticalProjectileSlashProcs <= rollsPerProjectile;
    criticalProjectileSlashProcs++) {
    const criticalProjectileProbability = binomialProbability(
        rollsPerProjectile,
        criticalProjectileSlashProcs,
    );
    for (let otherProjectileSlashProcs = 0;
        otherProjectileSlashProcs <= rollsPerProjectile;
        otherProjectileSlashProcs++) {
        const otherProjectileProbability = binomialProbability(
            rollsPerProjectile,
            otherProjectileSlashProcs,
        );
        zeroCritFirstTickDamage += criticalProjectileProbability * otherProjectileProbability *
            Math.min(15, 2 * (criticalProjectileSlashProcs + otherProjectileSlashProcs));
        oneCritFirstTickDamage += criticalProjectileProbability * otherProjectileProbability *
            Math.min(5, 6 * criticalProjectileSlashProcs + 2 * otherProjectileSlashProcs);
    }
}
const exactFirstTickDamage = 0.25 * zeroCritFirstTickDamage + 0.5 * oneCritFirstTickDamage;
const exactDirectDamage = 0.25 * 10 + 0.5 * 20 + 0.25 * 25;

const modeled = simulateExpectedWeaponEncounter({
    damageByType: { impact: 5 },
    health: 25,
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0.5,
    critMultiplier: 3,
    expectedProjectiles: projectileCount,
    expectedDamageMultiplier: projectileCount,
    statusProcWeightsByType: { slash: 1, radiation: 1 },
    statusRollsPerAttack: projectileCount * rollsPerProjectile,
    dotDamagePerAttackByType: { slash: 24 },
    dotDamagePerApplicationByType: { slash: 24 },
    attackIntervalSeconds: 10,
    attackCountLimit: 1,
    maxAttacks: 1,
    maxDurationSeconds: 1.1,
});

const directDamageMatchesExact = Math.abs(modeled.directDamageByPool.health - exactDirectDamage) < 1e-9;
const firstTickMatchesExact = Math.abs(modeled.statusDamageByPool.health - exactFirstTickDamage) < 1e-9;
const applicationsMatchExact =
    Math.abs(modeled.statusApplicationsByType.slash - rollsPerProjectile) < 1e-9 &&
    Math.abs(modeled.statusApplicationsByType.radiation - rollsPerProjectile) < 1e-9;
if (!directDamageMatchesExact || !firstTickMatchesExact || !applicationsMatchExact) {
    throw new Error("The seven-roll-per-projectile Slash seed history did not match its independent oracle");
}

console.log(JSON.stringify({
    method: "Independent Binomial(7, 0.5) Slash counts on each projectile, crossed with independent 0.5 critical outcomes and capped first-tick Health damage",
    projectiles: projectileCount,
    rollsPerProjectile,
    zeroCritFirstTickDamage,
    oneCritFirstTickDamage,
    exactFirstTickDamage,
    modeledFirstTickDamage: modeled.statusDamageByPool.health,
    exactDirectDamage,
    modeledDirectDamage: modeled.directDamageByPool.health,
    statusApplicationsByType: {
        slash: modeled.statusApplicationsByType.slash,
        radiation: modeled.statusApplicationsByType.radiation,
    },
    remainingHealth: modeled.remainingPools.health,
    exactMatches: directDamageMatchesExact && firstTickMatchesExact && applicationsMatchExact,
}, null, 2));
