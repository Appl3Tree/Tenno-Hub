import { simulateExpectedWeaponEncounter } from "../src/domain/logic/targetDamage";

const dotTypes = ["slash", "heat", "electricity", "toxin", "gas"] as const;
const overguardValues = [0, 1, 5, 20, 40] as const;
const armorValues = [0, 300, 2_700] as const;
const examples: Array<Record<string, unknown>> = [];
let profilesCompared = 0;
let orderMismatches = 0;

for (let leftIndex = 0; leftIndex < dotTypes.length; leftIndex++) {
    for (let rightIndex = leftIndex + 1; rightIndex < dotTypes.length; rightIndex++) {
        const leftType = dotTypes[leftIndex]!;
        const rightType = dotTypes[rightIndex]!;
        for (let shields = 0; shields <= 40; shields++) {
            for (const overguard of overguardValues) {
                for (const armor of armorValues) {
                    const outcomes = ([
                        [leftType, rightType],
                        [rightType, leftType],
                    ] as const).map((order) => {
                        const dotRules = Object.fromEntries(order.map((type) => [type, 6]));
                        const result = simulateExpectedWeaponEncounter({
                            damageByType: { impact: 1 },
                            health: 1_000,
                            shields,
                            overguard,
                            armor,
                            faction: "Grineer",
                            attackIntervalSeconds: 1,
                            maxAttacks: 1,
                            maxDurationSeconds: 6,
                            forcedStatusApplicationsPerAttackByType: {
                                viral: 1,
                                magnetic: 1,
                                [leftType]: 1,
                                [rightType]: 1,
                            },
                            dotDamagePerAttackByType: dotRules,
                            dotDamagePerApplicationByType: dotRules,
                        });
                        return {
                            timeToKillSeconds: result.timeToKillSeconds,
                            statusDamageByPool: result.statusDamageByPool,
                            remainingPools: result.remainingPools,
                            magneticBreakDamageByPool: result.magneticBreakDamageByPool,
                            statusApplicationsByType: result.statusApplicationsByType,
                        };
                    });
                    profilesCompared++;
                    if (JSON.stringify(outcomes[0]) === JSON.stringify(outcomes[1])) continue;
                    orderMismatches++;
                    if (examples.length < 10) {
                        examples.push({
                            dotTypes: [leftType, rightType],
                            shields,
                            overguard,
                            armor,
                            outcomes,
                        });
                    }
                }
            }
        }
    }
}

console.log(JSON.stringify({
    dotTypePairs: dotTypes.length * (dotTypes.length - 1) / 2,
    profilesCompared,
    orderingsScored: profilesCompared * 2,
    orderMismatches,
    examples,
}, null, 2));

if (orderMismatches > 0) process.exitCode = 1;
