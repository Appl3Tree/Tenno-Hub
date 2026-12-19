import { expect } from "vitest";
import { filterBuilderExpertVariants, getModsForWeapon, type ModEffect, type ModEntry } from "../../catalog/modCatalog";
import { getWeaponCatalog, withSelectedAttack } from "../../catalog/weaponCatalog";
import type { WeaponEntry } from "../../catalog/weaponCatalog";
import { debugEvaluateFixedWindowDps, optimizeBuild } from "../buildOptimizer";
import { countPolarityChanges } from "../capacityCalc";
import { type ConditionalState } from "../damageCalc";

export function expectTtkCloseTo(actual: number | null, expected: number | null, message: string): void {
if (actual === null || expected === null) {
    expect(actual, message).toBe(expected);
    return;
}

expect(actual, message).toBeCloseTo(expected, 8);
}

export function makeWeapon(overrides: Partial<WeaponEntry> = {}): WeaponEntry {
return {
    uniqueName: "/Test/Weapon",
    name: "Test Weapon",
    category: "Primary",
    weaponType: "Rifle",
    modCompat: "Rifle",
    damage: {
        total: 100,
        impact: 10,
        puncture: 20,
        slash: 30,
        heat: 0,
        cold: 0,
        electricity: 0,
        toxin: 40,
        blast: 0,
        radiation: 0,
        gas: 0,
        magnetic: 0,
        viral: 0,
        corrosive: 0,
        void: 0,
        tau: 0,
        true: 0,
    },
    critChance: 0.2,
    critMultiplier: 2,
    statusChance: 0.45,
    fireRate: 8,
    magazineSize: 40,
    ammoCostPerShot: 1,
    hasExplicitMagazineSize: true,
    reloadTime: 3.2,
    multishot: 1,
    trigger: "Auto",
    chargeTime: null,
    polarities: [],
    canOverLevel: false,
    baseSlotCount: 8,
    disposition: 1,
    attacks: [],
    tags: [],
    ...overrides,
};
}

export function debugEvaluateStrictFixedWindowDps(
weapon: WeaponEntry,
effects: (ModEffect | null)[],
targetFaction = "",
targetProfileOverride?: Parameters<typeof debugEvaluateFixedWindowDps>[3],
conditionalState?: ConditionalState,
arcaneEffect?: Partial<ModEffect> | null,
) {
const evaluation = debugEvaluateFixedWindowDps(
    weapon,
    effects,
    targetFaction,
    targetProfileOverride,
    conditionalState,
    arcaneEffect,
    { includeStrictWindowBreakdown: true },
);
const strictWindow = evaluation.strictWindowBreakdown;
return {
    ...evaluation,
    damagePerSecond: strictWindow?.damagePerSecond ?? 0,
    damageInWindow: strictWindow?.damageInWindow ?? 0,
};
}

export const ELEMENT_DAMAGE_BONUS_KEYS = ["heatBonus", "coldBonus", "electricityBonus", "toxinBonus"] as const;

export function hasElementDamageContribution(effect: Partial<ModEffect> | undefined): boolean {
if (!effect) return false;
const hasDirectElement = ELEMENT_DAMAGE_BONUS_KEYS.some((key) => (effect[key] ?? 0) > 0);
return hasDirectElement || (effect.conditionalEffects ?? []).some((conditional) =>
    ELEMENT_DAMAGE_BONUS_KEYS.some((key) => (conditional.stats[key] ?? 0) > 0),
);
}

export function getElementOrderSensitiveModNames(
candidates: ModEntry[],
ownedModMaxRankByUniqueName: Readonly<Record<string, number>>,
): Set<string> {
return new Set(candidates.filter((mod) => {
    const maxRank = ownedModMaxRankByUniqueName[mod.uniqueName] ?? mod.fusionLimit;
    for (let rank = 0; rank <= maxRank; rank++) {
        if (hasElementDamageContribution(mod.effectsByRank[rank] ?? mod.effect)) return true;
    }
    return false;
}).map((mod) => mod.uniqueName));
}

export function keepsCanonicalElementOrder(
ordered: ModEntry[],
candidate: ModEntry,
elementOrderSensitiveModNames: ReadonlySet<string>,
): boolean {
if (elementOrderSensitiveModNames.has(candidate.uniqueName)) return true;
for (let index = ordered.length - 1; index >= 0; index--) {
    const previous = ordered[index];
    if (elementOrderSensitiveModNames.has(previous.uniqueName)) continue;
    return previous.uniqueName.localeCompare(candidate.uniqueName) <= 0;
}
return true;
}

export function poissonProbabilityAtLeastForTest(mean: number, threshold: number): number {
if (threshold <= 0) return 1;
let probability = Math.exp(-mean);
let belowThreshold = probability;
for (let count = 1; count < threshold; count++) {
    probability *= mean / count;
    belowThreshold += probability;
}
return 1 - belowThreshold;
}

export function poissonExpectedRemainderForTest(mean: number, modulus: number): number {
let probability = Math.exp(-mean);
let expected = 0;
const upperBound = Math.ceil(mean + 12 * Math.sqrt(mean + 1) + 20);
for (let count = 0; count <= upperBound; count++) {
    expected += (count % modulus) * probability;
    probability *= mean / (count + 1);
}
return expected;
}

export function countFormaLikeUi(
weapon: WeaponEntry,
slotPolarities: string[],
stancePolarity: string,
exilusPolarity: string,
): number {
const defaults = [...weapon.polarities];
while (defaults.length < slotPolarities.length) defaults.push("");
defaults.push(stancePolarity, "");
return countPolarityChanges(defaults, [...slotPolarities, stancePolarity, exilusPolarity]);
}

export function optimizeCatalogWindowFixture(
    weaponName: string,
    attackName: string,
    targetFaction = "Grineer",
    targetProfileOverride = { health: 2_000_000, shields: 0, overguard: 0, armor: 3_000 },
    conditionalState: ConditionalState = { mode: "realistic" },
) {
    const catalogWeapons = getWeaponCatalog();
    const catalogWeapon = catalogWeapons.find((entry) => entry.name === weaponName) ??
        catalogWeapons.find((entry) => `${entry.name} (${entry.variantLabel})` === weaponName);
    expect(catalogWeapon).toBeDefined();
    const attackIndex = catalogWeapon!.attacks.findIndex((attack) => attack.name === attackName);
    expect(attackIndex).toBeGreaterThanOrEqual(0);
    const attack = catalogWeapon!.attacks[attackIndex]!;
    const weapon = withSelectedAttack(catalogWeapon!, attackIndex);
    const slotCount = 8;
    const slotPolarities = Array.from({ length: slotCount }, (_, index) => weapon.polarities[index] ?? "");
    const result = optimizeBuild(
        weapon,
        filterBuilderExpertVariants(getModsForWeapon(weapon)),
        "windowDps",
        slotCount,
        {
            targetFaction,
            targetProfileOverride,
            conditionalState,
            buildForAttack: attack,
            slotPolarities,
            defaultSlotPolarities: slotPolarities,
            capacityConfig: {
                weaponRank: weapon.canOverLevel ? 40 : 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon.canOverLevel,
            },
            allowCatalyst: true,
            allowForma: true,
            maxFormaCount: 3,
            optimizeArcane: false,
            arcaneCandidates: [],
            optimizeExilus: false,
        },
    );
    return { result, weapon };
}

export function expectStrictWindowRescore(
    result: ReturnType<typeof optimizeBuild>,
    weapon: WeaponEntry,
    targetFaction: string,
    targetProfileOverride: { health: number; shields: number; overguard: number; armor: number },
    conditionalState: ConditionalState = { mode: "realistic" },
) {
    const diagnostic = debugEvaluateFixedWindowDps(
        weapon,
        result.slots.map((mod, index) => mod
            ? mod.effectsByRank[result.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
            : null),
        targetFaction,
        targetProfileOverride,
        conditionalState,
        undefined,
        { includeStrictWindowBreakdown: true },
    );
    expect(result.capacityValid).toBe(true);
    expect(diagnostic.strictWindowBreakdown).toBeDefined();
    expect(result.windowDpsScore).toBeCloseTo(diagnostic.strictWindowBreakdown!.damagePerSecond, 8);
    expect(result.windowDpsDamage).toBeCloseTo(diagnostic.strictWindowBreakdown!.damageInWindow, 8);
}
