import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const procCount = 7;
let binomialCoefficient = 1;
let exactCappedDamage = 0;
const outcomes = [] as Array<{ successfulProcs: number; probability: number; appliedDamage: number }>;
for (let successfulProcs = 0; successfulProcs <= procCount; successfulProcs++) {
    if (successfulProcs > 0) {
        binomialCoefficient = binomialCoefficient * (procCount - successfulProcs + 1) / successfulProcs;
    }
    const probability = binomialCoefficient / (2 ** procCount);
    const appliedDamage = Math.min(30, 10 * (2 ** successfulProcs));
    outcomes.push({ successfulProcs, probability, appliedDamage });
    exactCappedDamage += probability * appliedDamage;
}

const modeled = simulateExpectedWeaponEncounter({
    damageByType: { impact: 10 },
    health: 30,
    shields: 0,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0,
    critMultiplier: 2,
    nonCriticalHitDamageProcs: Array.from({ length: procCount }, () => ({
        chance: 0.5,
        damageBonus: 1,
    })),
    attackIntervalSeconds: 1,
    maxAttacks: 1,
});

const damageMatchesExact = Math.abs(modeled.directDamageByPool.health - exactCappedDamage) < 1e-9;
if (!damageMatchesExact) {
    throw new Error("The seven independent noncritical-proc hit did not match its exact capped-damage oracle");
}

console.log(JSON.stringify({
    method: "Independent Binomial(7, 0.5) count oracle; each successful independent proc doubles the 10-damage hit before a 30-Health cap",
    procCount,
    outcomes,
    exactCappedDamage,
    modeledDamage: modeled.directDamageByPool.health,
    remainingHealth: modeled.remainingPools.health,
    matchesExact: damageMatchesExact,
}, null, 2));
