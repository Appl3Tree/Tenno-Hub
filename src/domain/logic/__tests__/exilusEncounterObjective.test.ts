import { describe, expect, it } from "vitest";
import { getModsForWeapon, type ModEntry } from "../../catalog/modCatalog";
import { getWeaponCatalog } from "../../catalog/weaponCatalog";
import { fitsWithinCapacity } from "../capacityCalc";
import {
    debugEvaluateExpectedEncounter,
    debugScoreBuild,
    isFiniteObjectiveBetter,
    optimizeBuildCore,
    scoreStrictFixedWindowDps,
} from "../buildOptimizerCore";

const weapon = getWeaponCatalog().find((entry) => entry.name === "Braton Prime")!;
const catalog = getModsForWeapon(weapon);
const serration = catalog.find((mod) => mod.name === "Serration")!;
const supplies = catalog.find((mod) => mod.name === "Vigilante Supplies")!;
const precision = catalog.find((mod) => mod.name === "Vile Precision")!;
const state = { mode: "realistic" as const };

function withEffect(mod: ModEntry, changes: Partial<ModEntry["effect"]>): ModEntry {
    const effect = { ...mod.effect, ...changes };
    return { ...mod, fusionLimit: 0, effectsByRank: [effect], effect };
}

describe("Exilus encounter selection", () => {
    it("uses kill time when the sustained proxy prefers a different Exilus effect", () => {
        const target = { health: 500, shields: 0, overguard: 0, armor: 600 };
        const damage = withEffect(supplies, { damageBonus: 0.5, fireRateBonus: 0.15, vigilanteSetModCount: 0 });
        const speed = withEffect(precision, { fireRateBonus: 0.6 });
        const effects = (mod: ModEntry) => [serration.effect, mod.effect];
        expect(debugScoreBuild(weapon, effects(damage), "scaling", "Grineer", null, target, state))
            .toBeGreaterThan(debugScoreBuild(weapon, effects(speed), "scaling", "Grineer", null, target, state));
        const damageTime = debugEvaluateExpectedEncounter(weapon, effects(damage), "Grineer", target, state).timeToKillSeconds!;
        const speedTime = debugEvaluateExpectedEncounter(weapon, effects(speed), "Grineer", target, state).timeToKillSeconds!;
        expect(speedTime).toBeLessThan(damageTime);
        const result = optimizeBuildCore(weapon, [serration, damage, speed], "timeToKill", 1, {
            lockedSlots: [serration], lockedSlotRanks: [serration.fusionLimit], optimizeExilus: true,
            targetFaction: "Grineer", targetProfileOverride: target, conditionalState: state,
        });
        expect(result.exilusMod?.uniqueName).toBe(speed.uniqueName);
    });

    it("uses strict window damage when the sustained proxy ranks effects differently", () => {
        const target = { health: 3_000, shields: 3_000, overguard: 0, armor: 600 };
        const heat = withEffect(supplies, { damageBonus: 0.4, heatBonus: 0.5, vigilanteSetModCount: 0 });
        const speed = withEffect(precision, { fireRateBonus: 0.6, damageBonus: 0.5 });
        const effects = (mod: ModEntry) => [serration.effect, mod.effect];
        expect(debugScoreBuild(weapon, effects(heat), "scaling", "Grineer", null, target, state))
            .toBeGreaterThan(debugScoreBuild(weapon, effects(speed), "scaling", "Grineer", null, target, state));
        expect(scoreStrictFixedWindowDps(weapon, effects(speed), "Grineer", target, state))
            .toBeGreaterThan(scoreStrictFixedWindowDps(weapon, effects(heat), "Grineer", target, state));
        const result = optimizeBuildCore(weapon, [serration, heat, speed], "windowDps", 1, {
            lockedSlots: [serration], lockedSlotRanks: [serration.fusionLimit], optimizeExilus: true,
            targetFaction: "Grineer", targetProfileOverride: target, conditionalState: state,
        });
        expect(result.exilusMod?.uniqueName).toBe(speed.uniqueName);
    });

    it("never installs the same mod in both a main slot and the Exilus slot", () => {
        const result = optimizeBuildCore(weapon, [serration, supplies], "windowDps", 2, {
            optimizeExilus: true, targetFaction: "Corpus", conditionalState: state,
            targetProfileOverride: { health: 80_000, shields: 35_000, overguard: 12_000, armor: 600 },
        });
        const installed = [...result.slots.filter((mod) => !!mod), ...(result.exilusMod ? [result.exilusMod] : [])];
        expect(new Set(installed.map((mod) => mod.incompatibilityGroup)).size).toBe(installed.length);
        expect(result.exilusMod?.uniqueName).toBe(supplies.uniqueName);
    });

    it("keeps locked main slots and respects owned Exilus ranks and capacity", () => {
        const capacityConfig = { weaponRank: 30, hasCatalyst: false, masteryRank: 30, canOverLevel: false };
        const slotPolarities = ["madurai", ""];
        const result = optimizeBuildCore(weapon, [serration, supplies, precision], "windowDps", 1, {
            lockedSlots: [serration], lockedSlotRanks: [serration.fusionLimit],
            optimizeExilus: true, allowNonMaxRank: true, capacityConfig, slotPolarities,
            ownedModUniqueNames: new Set([serration.uniqueName, supplies.uniqueName]),
            ownedModRankCountsByUniqueName: {
                [serration.uniqueName]: { [serration.fusionLimit]: 1 }, [supplies.uniqueName]: { "0": 1 },
            },
            targetFaction: "Corpus", conditionalState: state,
            targetProfileOverride: { health: 80_000, shields: 35_000, overguard: 12_000, armor: 600 },
        });
        expect(result.slots[0]?.uniqueName).toBe(serration.uniqueName);
        expect(result.exilusMod?.uniqueName).toBe(supplies.uniqueName);
        expect(result.exilusRank).toBe(0);
        expect(result.capacityValid).toBe(true);
        expect(fitsWithinCapacity(capacityConfig, result.slotPolarities, result.slots, result.slotRanks,
            [{ mod: result.exilusMod!, rank: result.exilusRank, polarity: result.exilusPolarity }])).toBe(true);
    });

    it("matches direct encounter comparisons for real rifle, pistol and melee Exilus options", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const cases = [
            { weapon: "Braton Prime", main: "Serration" },
            { weapon: "Lex Prime", main: "Hornet Strike" },
            { weapon: "Gram Prime", main: "Pressure Point" },
        ];
        const target = { health: 3_000, shields: 1_000, overguard: 500, armor: 600 };
        for (const entry of cases) {
            const currentWeapon = getWeaponCatalog().find((item) => item.name === entry.weapon)!;
            const mods = getModsForWeapon(currentWeapon);
            const main = mods.find((mod) => mod.name === entry.main)!;
            const exilus = mods.filter((mod) => mod.isExilus && mod.hasDamageEffect);
            for (const goal of ["timeToKill", "windowDps"] as const) {
                const evaluate = (mod: ModEntry | null) => {
                    const effects = [main.effect, ...(mod ? [mod.effect] : [])];
                    if (goal === "timeToKill") {
                        const result = debugEvaluateExpectedEncounter(currentWeapon, effects, "Corpus", target, state);
                        return { score: result.damagePerSecond, timeToKillSeconds: result.timeToKillSeconds };
                    }
                    return { score: scoreStrictFixedWindowDps(currentWeapon, effects, "Corpus", target, state), timeToKillSeconds: null };
                };
                const result = optimizeBuildCore(currentWeapon, [main, ...exilus], goal, 1, {
                    lockedSlots: [main], lockedSlotRanks: [main.fusionLimit], optimizeExilus: true,
                    targetFaction: "Corpus", targetProfileOverride: target, conditionalState: state,
                });
                const actual = evaluate(result.exilusMod);
                for (const candidate of [null, ...exilus]) {
                    expect(isFiniteObjectiveBetter(goal, evaluate(candidate), actual), `${entry.weapon} ${goal} ${candidate?.name}`)
                        .toBe(false);
                }
            }
        }
    });
});
