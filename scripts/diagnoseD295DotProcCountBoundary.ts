import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

function exactCappedDamage(rolls: number): number {
    let probability = 2 ** -rolls;
    let expectedDamage = 0;
    for (let slashProcs = 0; slashProcs <= rolls; slashProcs++) {
        expectedDamage += probability * Math.min(rolls / 2, slashProcs);
        if (slashProcs < rolls) probability *= (rolls - slashProcs) / (slashProcs + 1);
    }
    return expectedDamage;
}

const cases = [255, 256, 511, 512].map((statusRollsPerAttack) => {
    const result = simulateExpectedWeaponEncounter({
        damageByType: { impact: 5 },
        health: 5 + statusRollsPerAttack / 2,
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
        dotDamagePerAttackByType: { slash: 6 },
        dotDamagePerApplicationByType: { slash: 6 },
        attackIntervalSeconds: 10,
        attackCountLimit: 1,
        maxAttacks: 1,
        maxDurationSeconds: 1.1,
    });
    const expectedDamage = exactCappedDamage(statusRollsPerAttack);
    return {
        statusRollsPerAttack,
        statusApplicationsPerType: result.statusApplicationsByType.slash,
        exactBinomialCappedHealthDamage: expectedDamage,
        modeledHealthDamage: result.statusDamageByPool.health,
        remainingHealth: result.remainingPools.health,
        modelMatchesExact: Math.abs(result.statusDamageByPool.health - expectedDamage) < 1e-9,
    };
});

if (cases.slice(0, 3).some((entry) => !entry.modelMatchesExact)) {
    throw new Error("The modeled DoT history did not match the exact Binomial oracle through 511 rolls");
}
const firstUnsupportedCase = cases[3];
if (
    firstUnsupportedCase?.statusRollsPerAttack !== 512 ||
    firstUnsupportedCase.modelMatchesExact ||
    Math.abs(firstUnsupportedCase.modeledHealthDamage - 256) > 1e-9
) {
    throw new Error("The explicit 512-roll bounded fallback changed unexpectedly");
}

console.log(JSON.stringify({
    method: "Independent Binomial(n, 0.5) Slash/Radiation proc-count oracle with first-tick Health capping",
    exactCountSlotBits: 9,
    exactProcCountLimit: 511,
    cases,
}, null, 2));
