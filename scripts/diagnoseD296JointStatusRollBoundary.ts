import { enemyArmorDamageMultiplier } from "../src/domain/logic/damageRuleset";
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

let exactDirectDamage = 100 * enemyArmorDamageMultiplier(100);
for (let corrosiveStacks = 0; corrosiveStacks <= rollsPerProjectile; corrosiveStacks++) {
    const probability = binomialCoefficient(rollsPerProjectile, corrosiveStacks) /
        (2 ** rollsPerProjectile);
    const viralStacks = rollsPerProjectile - corrosiveStacks;
    const armorStrip = corrosiveStacks <= 0
        ? 0
        : Math.min(0.8, 0.26 + 0.06 * (corrosiveStacks - 1));
    const viralMultiplier = viralStacks <= 0
        ? 1
        : 2 + 0.25 * (Math.min(10, viralStacks) - 1);
    exactDirectDamage += probability * 100 * viralMultiplier *
        enemyArmorDamageMultiplier(100 * (1 - armorStrip));
}

const modeled = simulateExpectedWeaponEncounter({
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
    projectileCountOutcomes: [{ count: projectileCount, probability: 1 }],
    statusProcWeightsByType: { corrosive: 1, viral: 1 },
    statusRollsPerAttack: projectileCount * rollsPerProjectile,
});

const directDamageMatchesExact = Math.abs(modeled.directDamageByPool.health - exactDirectDamage) < 1e-9;
const statusApplicationsMatchExact =
    Math.abs(modeled.statusApplicationsByType.corrosive - rollsPerProjectile) < 1e-9 &&
    Math.abs(modeled.statusApplicationsByType.viral - rollsPerProjectile) < 1e-9;
if (!directDamageMatchesExact || !statusApplicationsMatchExact) {
    throw new Error("The seven-roll same-volley Corrosive/Viral history did not match its independent oracle");
}

console.log(JSON.stringify({
    method: "Independent Binomial(7, 0.5) first-projectile status-count oracle; second-projectile damage applies first-projectile Corrosive strip and Viral stacks",
    projectiles: projectileCount,
    rollsPerProjectile,
    expectedStatusApplicationsByType: {
        corrosive: rollsPerProjectile,
        viral: rollsPerProjectile,
    },
    exactDirectDamage,
    modeledDirectDamage: modeled.directDamageByPool.health,
    remainingHealth: modeled.remainingPools.health,
    directDamageMatchesExact,
    statusApplicationsMatchExact,
}, null, 2));
