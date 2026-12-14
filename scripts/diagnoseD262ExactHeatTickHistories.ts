import { enemyArmorDamageMultiplier } from "../src/domain/logic/damageRuleset";
import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const firstTickPerHeatProc = 100 / 6;
const heatProcProbabilities = [0.25, 0.5, 0.75, 1] as const;
const singleHeatResults = heatProcProbabilities.map((procProbability) => {
    const input = {
        damageByType: { impact: 0 },
        health: 1_000_000,
        shields: 0,
        overguard: 0,
        armor: 3_000,
        faction: "",
        expectedProjectiles: 1,
        expectedDamageMultiplier: 1,
        statusProcWeightsByType: { heat: 1 },
        statusRollsPerAttack: procProbability,
        dotDamagePerAttackByType: { heat: 100 },
        dotDamagePerApplicationByType: { heat: 100 },
        attackIntervalSeconds: 10,
        attackCountLimit: 1,
        maxAttacks: 1,
        maxDurationSeconds: 1.1,
    };
    const result = simulateExpectedWeaponEncounter(input);
    const exactDamage = procProbability * Math.max(
        1,
        firstTickPerHeatProc * enemyArmorDamageMultiplier(2_100),
    );
    return {
        procProbability,
        exactDamage,
        modeledDamage: result.statusDamageByPool.health,
        statusApplications: result.statusApplicationsByType.heat,
    };
});

const statusTypes = ["heat", "corrosive", "toxin", "viral"] as const;
const healthCap = 3.1;
const mixedInput = {
    damageByType: { impact: 0 },
    shields: 0,
    overguard: 0,
    armor: 3_000,
    faction: "",
    expectedProjectiles: 2,
    expectedDamageMultiplier: 2,
    statusProcWeightsByType: { heat: 1, corrosive: 1, toxin: 1, viral: 1 },
    statusRollsPerAttack: 2,
    dotDamagePerAttackByType: { heat: 100, toxin: 100 },
    dotDamagePerApplicationByType: { heat: 100, toxin: 100 },
    attackIntervalSeconds: 10,
    attackCountLimit: 1,
    maxAttacks: 1,
    maxDurationSeconds: 1.1,
};
let exactMixedTickDamage = 0;
let exactMixedCappedDamage = 0;
for (const first of statusTypes) {
    for (const second of statusTypes) {
        const heatStacks = Number(first === "heat") + Number(second === "heat");
        const corrosiveStacks = Number(first === "corrosive") + Number(second === "corrosive");
        const toxinStacks = Number(first === "toxin") + Number(second === "toxin");
        const viralStacks = Number(first === "viral") + Number(second === "viral");
        const corrosiveStrip = corrosiveStacks <= 0
            ? 0
            : Math.min(0.8, 0.26 + (corrosiveStacks - 1) * 0.06);
        const armor = 3_000 * (1 - corrosiveStrip) * (1 - (heatStacks > 0 ? 0.3 : 0));
        const armorMultiplier = enemyArmorDamageMultiplier(armor);
        const viralMultiplier = viralStacks <= 0 ? 1 : 2 + 0.25 * (viralStacks - 1);
        const heatDamage = heatStacks > 0
            ? Math.max(1, heatStacks * firstTickPerHeatProc * viralMultiplier * armorMultiplier)
            : 0;
        const toxinDamage = toxinStacks > 0
            ? Math.max(1, toxinStacks * firstTickPerHeatProc * viralMultiplier * armorMultiplier)
            : 0;
        const probability = 1 / (statusTypes.length ** 2);
        exactMixedTickDamage += (heatDamage + toxinDamage) * probability;
        exactMixedCappedDamage += Math.min(healthCap, heatDamage + toxinDamage) * probability;
    }
}
const mixedEncounter = simulateExpectedWeaponEncounter({ ...mixedInput, health: 1_000_000 });
const mixedCappedEncounter = simulateExpectedWeaponEncounter({ ...mixedInput, health: healthCap });
const matchesExactOracle =
    singleHeatResults.every((result) => Math.abs(result.exactDamage - result.modeledDamage) <= 1e-12) &&
    Math.abs(mixedEncounter.statusDamageByPool.health - exactMixedTickDamage) <= 1e-12 &&
    Math.abs(mixedCappedEncounter.statusDamageByPool.health - exactMixedCappedDamage) <= 1e-12;

console.log(JSON.stringify({
    id: "D262-BOUNDED-HEAT-DOT-HISTORIES-20261214",
    method: {
        singleHeat: "One projectile has a Heat-proc probability of 0.25, 0.5, 0.75, or 1. A present proc deals one 100/6 Heat tick at t=1 with its own 30% armor strip.",
        mixed: "Enumerate all 16 outcomes from two projectiles selecting Heat, Corrosive, Toxin, or Viral; Heat and Toxin ticks land at t=1 and use each outcome's armor, Viral stacks, and 3.1-Health cap.",
        priorMeanFieldAtHalfProc: 1.0446434647767078,
    },
    singleHeatResults,
    exactMixedOutcomeCount: statusTypes.length ** 2,
    exactMixedTickDamage,
    modeledMixedTickDamage: mixedEncounter.statusDamageByPool.health,
    exactMixedCappedDamage,
    modeledMixedCappedDamage: mixedCappedEncounter.statusDamageByPool.health,
    mixedStatusApplications: mixedEncounter.statusApplicationsByType,
    matchesExactOracle,
}, null, 2));

if (!matchesExactOracle) process.exitCode = 1;
