import { enemyArmorDamageMultiplier } from "../src/domain/logic/damageRuleset";
import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const statusTypes = ["heat", "corrosive", "toxin"] as const;
const baseInput = {
    damageByType: { impact: 0 },
    shields: 0,
    overguard: 0,
    armor: 3_000,
    faction: "",
    expectedProjectiles: 2,
    expectedDamageMultiplier: 2,
    statusProcWeightsByType: { heat: 1, corrosive: 1, toxin: 1 },
    statusRollsPerAttack: 2,
    dotDamagePerAttackByType: { toxin: 100 },
    dotDamagePerApplicationByType: { toxin: 100 },
    attackIntervalSeconds: 10,
    attackCountLimit: 1,
    maxAttacks: 1,
    maxDurationSeconds: 1.1,
};
const firstTickDamagePerToxinProc = 100 / 6;
const healthCap = 3.1;
let exactFirstTickDamage = 0;
let exactCappedFirstTickDamage = 0;
const outcomes: Array<{
    first: typeof statusTypes[number];
    second: typeof statusTypes[number];
    toxinApplications: number;
    armor: number;
    probability: number;
    damage: number;
    cappedDamage: number;
}> = [];

for (const first of statusTypes) {
    for (const second of statusTypes) {
        const toxinApplications = Number(first === "toxin") + Number(second === "toxin");
        const corrosiveApplications = Number(first === "corrosive") + Number(second === "corrosive");
        const heatActive = first === "heat" || second === "heat";
        const corrosiveStrip = corrosiveApplications <= 0
            ? 0
            : Math.min(0.8, 0.26 + (corrosiveApplications - 1) * 0.06);
        // The first Heat armor-strip ramp reaches 30% at the Toxin tick at t=1.
        const heatStrip = heatActive ? 0.3 : 0;
        const armor = 3_000 * (1 - corrosiveStrip) * (1 - heatStrip);
        const damage = toxinApplications * firstTickDamagePerToxinProc *
            enemyArmorDamageMultiplier(armor);
        const cappedDamage = Math.min(healthCap, damage);
        exactFirstTickDamage += damage / 9;
        exactCappedFirstTickDamage += cappedDamage / 9;
        outcomes.push({
            first,
            second,
            toxinApplications,
            armor,
            probability: 1 / 9,
            damage,
            cappedDamage,
        });
    }
}

const encounter = simulateExpectedWeaponEncounter({ ...baseInput, health: 1_000_000 });
const cappedEncounter = simulateExpectedWeaponEncounter({ ...baseInput, health: healthCap });
const matchesExactOracle =
    Math.abs(encounter.statusDamageByPool.health - exactFirstTickDamage) <= 1e-12 &&
    Math.abs(cappedEncounter.statusDamageByPool.health - exactCappedFirstTickDamage) <= 1e-12;

console.log(JSON.stringify({
    id: "D261-CORRELATED-ARMOR-STATUS-DOT-20261214",
    method: {
        outcomes: "Enumerate two independent projectile status rolls, each selecting Heat, Corrosive, or Toxin with probability 1/3.",
        timing: "One Toxin proc schedules a 100-damage six-tick stream; score its first tick at t=1, when Heat has ramped to 30% armor strip.",
        armor: "Each outcome applies its own Corrosive stack count and Heat presence before the Toxin tick's armor multiplier and Health cap.",
        scope: "All nine histories retain positive Health; the second run applies a 3.1-Health cap per history.",
        priorMeanFieldDamage: 2.245400589936425,
    },
    exactOutcomeCount: outcomes.length,
    outcomes,
    exactFirstTickDamage,
    modeledFirstTickDamage: encounter.statusDamageByPool.health,
    exactCappedFirstTickDamage,
    modeledCappedFirstTickDamage: cappedEncounter.statusDamageByPool.health,
    cappedRemainingHealth: cappedEncounter.remainingPools.health,
    statusApplications: encounter.statusApplicationsByType,
    matchesExactOracle,
}, null, 2));

if (!matchesExactOracle) process.exitCode = 1;
