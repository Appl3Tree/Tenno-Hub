import { MAGNETIC_BREAK_ELECTRIC_DAMAGE_PER_STACK } from "../src/domain/logic/damageRuleset";
import { calculateDirectDamageToInitialPools, simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

type CritOutcome = { critical: boolean; probability: number };

const critOutcomes: CritOutcome[] = [
    { critical: false, probability: 0.5 },
    { critical: true, probability: 0.5 },
];
const baseDamage = 150;
const criticalMultiplier = 5;
const startingShields = 1_200;
const magneticStacksBeforeSecondAttack = 1;
const magneticShieldMultiplier = 2;
const magneticBreakProcDamage = startingShields * MAGNETIC_BREAK_ELECTRIC_DAMAGE_PER_STACK *
    magneticStacksBeforeSecondAttack;

const exactBranches = critOutcomes.flatMap((firstHit) => critOutcomes.map((secondHit) => {
    let shields = startingShields;
    let directShieldDamage = 0;
    const firstDamage = baseDamage * (firstHit.critical ? criticalMultiplier : 1);
    const firstApplied = Math.min(shields, firstDamage);
    shields -= firstApplied;
    directShieldDamage += firstApplied;

    // The first attack guarantees one Magnetic proc. It applies after that
    // attack's damage, so it only amplifies the second attack.
    const secondDamage = baseDamage * (secondHit.critical ? criticalMultiplier : 1) * magneticShieldMultiplier;
    const secondApplied = Math.min(shields, secondDamage);
    shields -= secondApplied;
    directShieldDamage += secondApplied;
    const breakTriggered = shields <= Number.EPSILON;

    return {
        firstCritical: firstHit.critical,
        secondCritical: secondHit.critical,
        probability: firstHit.probability * secondHit.probability,
        directShieldDamage,
        breakTriggered,
        breakProcDamage: breakTriggered ? magneticBreakProcDamage : 0,
        remainingShields: shields,
    };
}));

const exactExpected = {
    breakProbability: exactBranches.reduce(
        (total, branch) => total + branch.probability * Number(branch.breakTriggered),
        0,
    ),
    directShieldDamage: exactBranches.reduce(
        (total, branch) => total + branch.probability * branch.directShieldDamage,
        0,
    ),
    magneticBreakElectricDamage: exactBranches.reduce(
        (total, branch) => total + branch.probability * branch.breakProcDamage,
        0,
    ),
    remainingShields: exactBranches.reduce(
        (total, branch) => total + branch.probability * branch.remainingShields,
        0,
    ),
};

const firstProductionHit = calculateDirectDamageToInitialPools({
    damageByType: { magnetic: baseDamage },
    health: 1_000,
    shields: startingShields,
    overguard: 0,
    armor: 0,
    faction: "",
    critChance: 0.5,
    critMultiplier: criticalMultiplier,
});
const secondProductionHit = calculateDirectDamageToInitialPools({
    damageByType: { magnetic: baseDamage },
    health: 1_000,
    shields: startingShields - firstProductionHit.damageByPool.shields,
    overguard: 0,
    armor: 0,
    faction: "",
    magneticDefenseDamageBonus: magneticShieldMultiplier - 1,
    critChance: 0.5,
    critMultiplier: criticalMultiplier,
});
const productionResult = {
    directShieldDamage: firstProductionHit.damageByPool.shields + secondProductionHit.damageByPool.shields,
    breakProbability: secondProductionHit.poolBreakProbability.shields,
    magneticBreakElectricDamage: magneticBreakProcDamage * secondProductionHit.poolBreakProbability.shields,
    remainingShields: startingShields - firstProductionHit.damageByPool.shields - secondProductionHit.damageByPool.shields,
};
const encounterSimulation = simulateExpectedWeaponEncounter({
    damageByType: { magnetic: baseDamage },
    health: 1_000,
    shields: startingShields,
    overguard: 0,
    maxShields: startingShields,
    armor: 0,
    faction: "",
    critChance: 0.5,
    critMultiplier: criticalMultiplier,
    statusProcWeightsByType: { magnetic: 1 },
    statusRollsPerAttack: 1,
    attackIntervalSeconds: 2,
    maxAttacks: 2,
    maxDurationSeconds: 10,
});

console.log(JSON.stringify({
    scenario: {
        attacks: 2,
        baseDamagePerHit: baseDamage,
        criticalChance: 0.5,
        criticalMultiplier,
        startingShields,
        firstAttackMagneticProc: "guaranteed after first hit",
        magneticShieldMultiplier,
        magneticBreakProcDamage,
    },
    exactBranches,
    exactExpected,
    boundedProductionResult: {
        ...productionResult,
        firstAttackPoolBreakProbability: firstProductionHit.poolBreakProbability.shields,
        secondAttackExpectedCappedDamage: secondProductionHit.damageByPool.shields,
    },
    encounterSimulationResult: {
        directShieldDamage: encounterSimulation.directDamageByPool.shields,
        magneticBreakElectricDamage: encounterSimulation.statusDamageByPool.health,
        magneticStatusApplications: encounterSimulation.statusApplicationsByType.magnetic,
        electricityStatusApplications: encounterSimulation.statusApplicationsByType.electricity,
        remainingShields: encounterSimulation.remainingPools.shields,
    },
}, null, 2));
