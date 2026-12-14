import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const dotTypes = ["slash", "heat", "electricity", "toxin", "gas"] as const;
const dotDamage = { slash: 7, heat: 5, electricity: 3, toxin: 11, gas: 4 } as const;
const shieldsValues = [0, 10, 40] as const;
const overguardValues = [0, 5, 20] as const;
const armorValues = [0, 300, 2_700] as const;
const healthValues = [10, 200] as const;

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

function stableStringify(value: unknown): string {
    return JSON.stringify(stableValue(value));
}

function permutationsOf<T>(values: readonly T[]): T[][] {
    return permutations(values);
}

const statusOrders = permutationsOf(dotTypes);
const examples: Array<Record<string, unknown>> = [];
let profilesCompared = 0;
let orderingsScored = 0;
let orderMismatches = 0;

for (const health of healthValues) {
    for (const shields of shieldsValues) {
        for (const overguard of overguardValues) {
            for (const armor of armorValues) {
                const baselineOrder = statusOrders[0]!;
                const score = (order: readonly (typeof dotTypes)[number], reverseBaseDamage: boolean) => {
                    const orderedDots = Object.fromEntries(order.map((type) => [type, dotDamage[type]]));
                    const forcedTypes = ["viral", "magnetic", ...order] as const;
                    const forcedApplications = Object.fromEntries(forcedTypes.map((type) => [type, 1]));
                    const baseDamageEntries = order.map((type) => [type, dotDamage[type] / 7] as const);
                    const fixedDamageEntries = [["impact", 1], ["puncture", 0.5]] as const;
                    const damageEntries = reverseBaseDamage
                        ? [...baseDamageEntries, ...fixedDamageEntries]
                        : [...fixedDamageEntries, ...baseDamageEntries];

                    const result = simulateExpectedWeaponEncounter({
                        damageByType: Object.fromEntries(damageEntries),
                        health,
                        shields,
                        overguard,
                        armor,
                        faction: "Grineer",
                        attackIntervalSeconds: 1,
                        maxAttacks: 3,
                        maxDurationSeconds: 10,
                        forcedStatusApplicationsPerAttackByType: forcedApplications,
                        dotDamagePerAttackByType: orderedDots,
                        dotDamagePerApplicationByType: Object.fromEntries(
                            [...order].reverse().map((type) => [type, dotDamage[type]]),
                        ),
                    });
                    return {
                        timeToKillSeconds: result.timeToKillSeconds,
                        directDamageByPool: result.directDamageByPool,
                        statusDamageByPool: result.statusDamageByPool,
                        magneticBreakDamageByPool: result.magneticBreakDamageByPool,
                        remainingPools: result.remainingPools,
                        statusApplicationsByType: result.statusApplicationsByType,
                        totalDamage: result.totalDamage,
                        damagePerSecond: result.damagePerSecond,
                    };
                };

                const baseline = score(baselineOrder, false);
                profilesCompared++;
                orderingsScored++;
                for (let permutationIndex = 1; permutationIndex < statusOrders.length; permutationIndex++) {
                    const order = statusOrders[permutationIndex]!;
                    const outcome = score(order, permutationIndex % 2 === 1);
                    orderingsScored++;
                    if (stableStringify(outcome) === stableStringify(baseline)) continue;
                    orderMismatches++;
                    if (examples.length < 12) {
                        examples.push({
                            health,
                            shields,
                            overguard,
                            armor,
                            referenceOrder: baselineOrder,
                            order,
                            reference: baseline,
                            result: outcome,
                        });
                    }
                }
            }
        }
    }
}

console.log(JSON.stringify({
    dotTypes,
    permutationsPerProfile: statusOrders.length,
    defenseProfiles: profilesCompared,
    orderingsScored,
    orderMismatches,
    examples,
}, null, 2));

if (orderMismatches > 0) process.exitCode = 1;
