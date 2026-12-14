import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const dotTypes = ["slash", "heat", "electricity", "toxin", "gas"] as const;
const statusWeights = {
    viral: 0.15,
    cold: 0.15,
    slash: 0.15,
    electricity: 0.15,
    toxin: 0.15,
    heat: 0,
    gas: 0,
} as const;
const dotDamage = { slash: 6, heat: 0, electricity: 3, toxin: 8, gas: 0 } as const;
const profiles = [
    { faction: "Grineer", health: 100, shields: 0, overguard: 10, armor: 300, maxAttacks: 3 },
    { faction: "Grineer", health: 500, shields: 20, overguard: 5, armor: 2_700, maxAttacks: 3 },
    { faction: "Corpus", health: 20, shields: 10, overguard: 20, armor: 0, maxAttacks: 2 },
] as const;

function permutations<T>(values: readonly T[]): T[][] {
    if (values.length <= 1) return [[...values]];
    const result: T[][] = [];
    for (let index = 0; index < values.length; index++) {
        const head = values[index]!;
        const tail = [...values.slice(0, index), ...values.slice(index + 1)];
        for (const rest of permutations(tail)) result.push([head, ...rest]);
    }
    return result;
}

function stableValue(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(stableValue);
    if (value !== null && typeof value === "object") {
        return Object.fromEntries(Object.entries(value)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([key, nested]) => [key, stableValue(nested)]));
    }
    return value;
}

const stableStringify = (value: unknown) => JSON.stringify(stableValue(value));
const statusOrders = permutations(dotTypes);
const examples: Array<Record<string, unknown>> = [];
let orderingsScored = 0;
let mismatches = 0;

for (const profile of profiles) {
    const score = (order: readonly (typeof dotTypes)[number][], reverseBaseDamage: boolean) => {
        const orderedDotDamage = Object.fromEntries(order.map((type) => [type, dotDamage[type]]));
        const orderedDotApplications = Object.fromEntries(
            [...order].reverse().map((type) => [type, dotDamage[type]]),
        );
        const orderedStatusWeights = Object.fromEntries([
            ...order,
            "viral",
            "cold",
        ].map((type) => [type, statusWeights[type as keyof typeof statusWeights] ?? 0]));
        const statusDamageEntries = order.map((type) => [type, dotDamage[type] / 6] as const);
        const fixedDamageEntries = [["impact", 1], ["puncture", 0.5]] as const;
        const damageEntries = reverseBaseDamage
            ? [...statusDamageEntries, ...fixedDamageEntries]
            : [...fixedDamageEntries, ...statusDamageEntries];
        const result = simulateExpectedWeaponEncounter({
            damageByType: Object.fromEntries(damageEntries),
            health: profile.health,
            shields: profile.shields,
            overguard: profile.overguard,
            armor: profile.armor,
            faction: profile.faction,
            toxinBypassesShields: true,
            attackIntervalSeconds: 1,
            maxAttacks: profile.maxAttacks,
            maxDurationSeconds: 8,
            expectedProjectiles: 2,
            expectedDamageMultiplier: 2,
            critChance: 0.5,
            critMultiplier: 2,
            statusRollsPerAttack: 2,
            statusProcWeightsByType: orderedStatusWeights,
            dotDamagePerAttackByType: orderedDotDamage,
            dotDamagePerApplicationByType: orderedDotApplications,
        });
        return {
            timeToKillSeconds: result.timeToKillSeconds,
            directDamageByPool: result.directDamageByPool,
            statusDamageByPool: result.statusDamageByPool,
            remainingPools: result.remainingPools,
            statusApplicationsByType: result.statusApplicationsByType,
            totalDamage: result.totalDamage,
            damagePerSecond: result.damagePerSecond,
        };
    };

    const baseline = score(statusOrders[0]!, false);
    for (let permutationIndex = 0; permutationIndex < statusOrders.length; permutationIndex++) {
        const order = statusOrders[permutationIndex]!;
        const outcome = score(order, permutationIndex % 2 === 1);
        orderingsScored++;
        if (stableStringify(outcome) === stableStringify(baseline)) continue;
        mismatches++;
        if (examples.length < 12) {
            examples.push({ profile, referenceOrder: statusOrders[0], order, reference: baseline, result: outcome });
        }
    }
}

console.log(JSON.stringify({
    dotTypes,
    permutationsPerProfile: statusOrders.length,
    profiles: profiles.length,
    orderingsScored,
    mismatches,
    examples,
}, null, 2));

if (mismatches > 0) process.exitCode = 1;
