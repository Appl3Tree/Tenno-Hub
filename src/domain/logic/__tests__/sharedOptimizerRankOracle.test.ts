import { describe, expect, it } from "vitest";
import { getModsForWeapon, type ModEntry } from "../../catalog/modCatalog";
import { getWeaponCatalog } from "../../catalog/weaponCatalog";
import type { ArcaneEntry } from "../../catalog/arcaneCatalog";
import {
    assignModsToSlots,
    debugEvaluateExpectedEncounter,
    debugEvaluateFixedWindowDps,
    isExpectedEncounterBetter,
    optimizeBuildCore,
} from "../buildOptimizerCore";
import { computeCapacity } from "../capacityCalc";
import { getArcaneEffectAtRank } from "../arcaneEffects";

describe("shared optimizer sparse owned-rank oracle", () => {
    it("selects an open Arcane around locked main mods using the finite objective", { timeout: 60_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Braton Prime")!;
        const locked = getModsForWeapon(weapon).find((mod) => mod.name === "Serration")!;
        const makeArcane = (name: string, effect: Partial<typeof locked.effect>): ArcaneEntry => ({
            uniqueName: `/Test/Arcane/${name}`, name, rarity: "Common", weaponType: "Primary", maxRank: 0,
            statsByRank: [""], statsLabel: "", baseBonus: "", procBonus: "",
            permanentEffectByRank: [effect], optimizerEffectByRank: [effect],
        });
        const arcanes = [makeArcane("Damage", { damageBonus: 1 }), makeArcane("Rate", { fireRateBonus: 3 })];
        const target = { health: 2_000, shields: 500, overguard: 200, armor: 300 };
        const conditionalState = { mode: "realistic" as const };
        for (const goal of ["timeToKill", "windowDps"] as const) {
            const result = optimizeBuildCore(weapon, [], goal, 1, {
                lockedSlots: [locked], lockedSlotRanks: [locked.fusionLimit], lockedSlotMask: [true],
                optimizeArcane: true, arcaneCandidates: arcanes, targetFaction: "Corpus",
                targetProfileOverride: target, conditionalState,
            });
            expect(result.slots[0]?.uniqueName).toBe(locked.uniqueName);
            expect(result.arcane).not.toBeNull();
            const scores = arcanes.map((arcane) => {
                const effect = getArcaneEffectAtRank(arcane, 0, undefined, true);
                return goal === "timeToKill"
                    ? -(debugEvaluateExpectedEncounter(weapon, [locked.effect], "Corpus", target, conditionalState, effect).timeToKillSeconds ?? Infinity)
                    : debugEvaluateFixedWindowDps(weapon, [locked.effect], "Corpus", target, conditionalState, effect,
                        { includeStrictWindowBreakdown: true }).strictWindowBreakdown?.damagePerSecond ?? 0;
            });
            expect(result.arcane?.uniqueName).toBe(arcanes[scores[0] >= scores[1] ? 0 : 1].uniqueName);
        }
    });

    it("jointly checks open mods and Arcane choices around a locked mod", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Lex Prime")!;
        const available = getModsForWeapon(weapon);
        const locked = available.find((mod) => mod.name === "Hornet Strike")!;
        const candidates = ["Barrel Diffusion", "Pistol Gambit", "Pistol Pestilence"].map((name) =>
            available.find((mod) => mod.name === name)!);
        const makeArcane = (name: string, effect: Partial<typeof locked.effect>): ArcaneEntry => ({
            uniqueName: `/Test/Arcane/${name}`, name, rarity: "Common", weaponType: "Secondary", maxRank: 0,
            statsByRank: [""], statsLabel: "", baseBonus: "", procBonus: "",
            permanentEffectByRank: [effect], optimizerEffectByRank: [effect],
        });
        const arcanes = [makeArcane("Damage", { damageBonus: 2 }), makeArcane("Crit", { critMultBonus: 1.5 })];
        const target = { health: 8_000, shields: 3_000, overguard: 1_000, armor: 300 };
        const conditionalState = { mode: "realistic" as const };
        for (const goal of ["timeToKill", "windowDps"] as const) {
            const result = optimizeBuildCore(weapon, candidates, goal, 2, {
                lockedSlots: [locked, null], lockedSlotRanks: [locked.fusionLimit, 0], lockedSlotMask: [true, false],
                optimizeArcane: true, arcaneCandidates: arcanes, targetFaction: "Corpus", targetProfileOverride: target, conditionalState,
            });
            let best = -Infinity;
            const score = (mod: ModEntry | null, arcane: ArcaneEntry | null) => {
                const effects = [locked.effect, mod?.effect ?? null];
                const arcaneEffect = arcane ? getArcaneEffectAtRank(arcane, 0, undefined, true) : null;
                return goal === "timeToKill"
                    ? -(debugEvaluateExpectedEncounter(weapon, effects, "Corpus", target, conditionalState, arcaneEffect).timeToKillSeconds ?? Infinity)
                    : debugEvaluateFixedWindowDps(weapon, effects, "Corpus", target, conditionalState, arcaneEffect,
                        { includeStrictWindowBreakdown: true }).strictWindowBreakdown?.damagePerSecond ?? 0;
            };
            for (const mod of [null, ...candidates]) for (const arcane of [null, ...arcanes]) best = Math.max(best, score(mod, arcane));
            expect(score(result.slots[1], result.arcane)).toBeCloseTo(best, 7);
        }
    });


    it("honors owned ranks and one Forma with a locked slot", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Braton Prime")!;
        const available = getModsForWeapon(weapon);
        const locked = available.find((mod) => mod.name === "Serration")!;
        const candidates = ["Split Chamber", "Point Strike", "Malignant Force"].map((name) =>
            available.find((mod) => mod.name === name)!);
        const ownedModRankCountsByUniqueName = Object.fromEntries(candidates.map((mod) => [mod.uniqueName, { "0": 1, "2": 1 }]));
        const capacityConfig = { weaponRank: 30, hasCatalyst: false, masteryRank: 30, canOverLevel: false };
        const polarities = ["madurai", "", "naramon"];
        const target = { health: 8_000, shields: 3_000, overguard: 1_000, armor: 300 };
        const conditionalState = { mode: "realistic" as const };
        for (const goal of ["timeToKill", "windowDps"] as const) {
            const result = optimizeBuildCore(weapon, candidates, goal, 3, {
                targetFaction: "Corpus", targetProfileOverride: target, conditionalState, capacityConfig,
                slotPolarities: polarities, defaultSlotPolarities: polarities, allowForma: true, maxFormaCount: 1,
                lockedSlots: [locked, null, null], lockedSlotRanks: [locked.fusionLimit, 0, 0],
                lockedSlotMask: [true, false, false], allowNonMaxRank: true, ownedModRankCountsByUniqueName,
                ownedModUniqueNames: new Set(candidates.map((mod) => mod.uniqueName)), optimizeExilus: false, optimizeArcane: false,
            });
            let bestTtk = Infinity;
            let bestDps = 0;
            for (const first of [null, ...candidates]) for (const second of [null, ...candidates]) {
                if (first && second && first.incompatibilityGroup === second.incompatibilityGroup) continue;
                for (const firstRank of first ? [0, 2] : [0]) for (const secondRank of second ? [0, 2] : [0]) {
                    const mods = [locked, first, second];
                    const ranks = [locked.fusionLimit, firstRank, secondRank];
                    const layouts = [polarities, ...[1, 2].flatMap((index) => mods[index]?.polarity
                        ? [polarities.map((polarity, slot) => slot === index ? mods[index]!.polarity : polarity)] : [])];
                    if (!layouts.some((layout) => !computeCapacity(capacityConfig, layout.map((polarity) => ({ polarity })), mods, ranks).overCapacity)) continue;
                    const effects = mods.map((mod, index) => mod ? mod.effectsByRank[ranks[index]] ?? mod.effect : null);
                    if (goal === "timeToKill") bestTtk = Math.min(bestTtk,
                        debugEvaluateExpectedEncounter(weapon, effects, "Corpus", target, conditionalState).timeToKillSeconds ?? Infinity);
                    else bestDps = Math.max(bestDps, debugEvaluateFixedWindowDps(weapon, effects, "Corpus", target, conditionalState, null,
                        { includeStrictWindowBreakdown: true }).strictWindowBreakdown?.damagePerSecond ?? 0);
                }
            }
            expect(result.capacityValid).toBe(true);
            expect(result.slots[0]?.uniqueName).toBe(locked.uniqueName);
            expect(result.slotPolarities[0]).toBe(polarities[0]);
            const effects = result.slots.map((mod, index) => {
                if (!mod) return null;
                if (index > 0) expect([0, 2]).toContain(result.slotRanks[index]);
                return mod.effectsByRank[result.slotRanks[index]] ?? mod.effect;
            });
            if (goal === "timeToKill") expect(debugEvaluateExpectedEncounter(weapon, effects, "Corpus", target, conditionalState).timeToKillSeconds)
                .toBeCloseTo(bestTtk, 8);
            else expect(debugEvaluateFixedWindowDps(weapon, effects, "Corpus", target, conditionalState, null,
                { includeStrictWindowBreakdown: true }).strictWindowBreakdown?.damagePerSecond).toBeCloseTo(bestDps, 7);
        }
    });

    it("refines open slots around a locked mod against an exhaustive finite oracle", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        for (const [name, lockedName, options] of [
            ["Braton Prime", "Serration", ["Split Chamber", "Point Strike", "Malignant Force"]],
            ["Lex Prime", "Hornet Strike", ["Barrel Diffusion", "Pistol Gambit", "Pistol Pestilence"]],
            ["Gram Prime", "Pressure Point", ["Organ Shatter", "True Steel", "Fever Strike"]],
        ] as const) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === name)!;
            const available = getModsForWeapon(weapon);
            const locked = available.find((mod) => mod.name === lockedName)!;
            const candidates = options.map((label) => available.find((mod) => mod.name === label)!);
            expect([locked, ...candidates].every(Boolean)).toBe(true);
            const target = { health: 12_000, shields: 5_000, overguard: 2_000, armor: 600 };
            const conditionalState = { mode: "realistic" as const };
            const capacityConfig = { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false };
            const polarities = ["madurai", "", ""];
            for (const goal of ["timeToKill", "windowDps"] as const) {
                const result = optimizeBuildCore(weapon, candidates, goal, 3, {
                    targetFaction: "Corpus", targetProfileOverride: target, conditionalState, capacityConfig,
                    slotPolarities: polarities, defaultSlotPolarities: polarities, allowForma: false,
                    lockedSlots: [locked, null, null], lockedSlotRanks: [locked.fusionLimit, 0, 0],
                    lockedSlotMask: [true, false, false], optimizeExilus: false, optimizeArcane: false,
                });
                expect(result.slots[0]?.uniqueName).toBe(locked.uniqueName);
                expect(result.capacityValid).toBe(true);
                let bestTtk = Infinity;
                let bestDps = 0;
                for (const first of [null, ...candidates]) for (const second of [null, ...candidates]) {
                    if (first && second && first.incompatibilityGroup === second.incompatibilityGroup) continue;
                    const mods = [locked, first, second];
                    const ranks = mods.map((mod) => mod?.fusionLimit ?? 0);
                    if (computeCapacity(capacityConfig, polarities.map((polarity) => ({ polarity })), mods, ranks).overCapacity) continue;
                    const effects = mods.map((mod) => mod?.effect ?? null);
                    if (goal === "timeToKill") {
                        bestTtk = Math.min(bestTtk, debugEvaluateExpectedEncounter(weapon, effects, "Corpus", target, conditionalState).timeToKillSeconds ?? Infinity);
                    } else {
                        bestDps = Math.max(bestDps, debugEvaluateFixedWindowDps(weapon, effects, "Corpus", target, conditionalState, null,
                            { includeStrictWindowBreakdown: true }).strictWindowBreakdown?.damagePerSecond ?? 0);
                    }
                }
                const effects = result.slots.map((mod, index) => mod ? mod.effectsByRank[result.slotRanks[index]] ?? mod.effect : null);
                if (goal === "timeToKill") {
                    expect(debugEvaluateExpectedEncounter(weapon, effects, "Corpus", target, conditionalState).timeToKillSeconds)
                        .toBeCloseTo(bestTtk, 8);
                } else {
                    expect(debugEvaluateFixedWindowDps(weapon, effects, "Corpus", target, conditionalState, null,
                        { includeStrictWindowBreakdown: true }).strictWindowBreakdown?.damagePerSecond).toBeCloseTo(bestDps, 7);
                }
            }
        }
    });

    it("matches exhaustive Expected TTK across three weapon classes", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Braton Prime", mods: ["Serration", "Split Chamber", "Malignant Force"] },
            { weapon: "Lex Prime", mods: ["Hornet Strike", "Barrel Diffusion", "Pistol Pestilence"] },
            { weapon: "Gram Prime", mods: ["Pressure Point", "Organ Shatter", "Fever Strike"] },
        ];
        const target = { health: 2_000, shields: 700, overguard: 300, armor: 600 };
        const conditionalState = { mode: "realistic" as const };
        const capacityConfig = { weaponRank: 30, hasCatalyst: false, masteryRank: 30, canOverLevel: false };
        const slotPolarities = ["madurai", "naramon"];
        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weapon)!;
            const available = getModsForWeapon(weapon);
            const candidates = scenario.mods.map((name) => {
                const mod = available.find((entry) => entry.name === name);
                expect(mod, name).toBeTruthy();
                return mod!;
            });
            const ownedModRankCountsByUniqueName = Object.fromEntries(candidates.map((mod) => [mod.uniqueName, { "0": 1, "2": 1 }]));
            let best: { score: number; timeToKillSeconds: number | null } | null = null;
            const enumerate = (ordered: ModEntry[], ranks: number[]) => {
                const placement = assignModsToSlots(ordered, ranks, slotPolarities, 2, false, 0);
                if (placement.slotMods.filter(Boolean).length === ordered.length) {
                    const capacity = computeCapacity(capacityConfig,
                        placement.resultPolarities.map((polarity) => ({ polarity })), placement.slotMods, placement.slotRanks);
                    if (!capacity.overCapacity) {
                        const effects = placement.slotMods.map((mod, index) => mod
                            ? mod.effectsByRank[placement.slotRanks[index] ?? 0] ?? mod.effect : null);
                        const result = debugEvaluateExpectedEncounter(weapon, effects, "Corpus", target, conditionalState);
                        const score = { score: result.damagePerSecond, timeToKillSeconds: result.timeToKillSeconds };
                        if (!best || isExpectedEncounterBetter(score, best)) best = score;
                    }
                }
                if (ordered.length === 2) return;
                for (const mod of candidates) {
                    if (ordered.some((other) => other.uniqueName === mod.uniqueName ||
                        (mod.incompatibilityGroup && other.incompatibilityGroup === mod.incompatibilityGroup))) continue;
                    for (const rank of [0, 2]) {
                        if (rank <= mod.fusionLimit) enumerate([...ordered, mod], [...ranks, rank]);
                    }
                }
            };
            enumerate([], []);
            expect(best, scenario.weapon).not.toBeNull();
            const result = optimizeBuildCore(weapon, candidates, "timeToKill", 2, {
                targetFaction: "Corpus", targetProfileOverride: target, conditionalState, capacityConfig,
                slotPolarities, defaultSlotPolarities: slotPolarities, allowForma: false, maxFormaCount: 0,
                allowNonMaxRank: true, ownedModUniqueNames: new Set(candidates.map((mod) => mod.uniqueName)),
                ownedModRankCountsByUniqueName, optimizeExilus: false, optimizeArcane: false,
            });
            expect(result.capacityValid, scenario.weapon).toBe(true);
            const effects = result.slots.map((mod, index) => {
                if (!mod) return null;
                expect([0, 2], scenario.weapon).toContain(result.slotRanks[index]);
                return mod.effectsByRank[result.slotRanks[index]] ?? mod.effect;
            });
            const actual = debugEvaluateExpectedEncounter(weapon, effects, "Corpus", target, conditionalState);
            expect(isExpectedEncounterBetter(best!, { score: actual.damagePerSecond, timeToKillSeconds: actual.timeToKillSeconds }),
                scenario.weapon).toBe(false);
        }
    });

    it("matches exhaustive mixed-defense scores across rifle, pistol and melee slot layouts", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Braton Prime", mods: ["Serration", "Split Chamber", "Point Strike", "Malignant Force"] },
            { weapon: "Lex Prime", mods: ["Hornet Strike", "Barrel Diffusion", "Pistol Gambit", "Pistol Pestilence"] },
            { weapon: "Gram Prime", mods: ["Pressure Point", "True Steel", "Organ Shatter", "Fever Strike"] },
        ];
        const target = { health: 80_000, shields: 35_000, overguard: 12_000, armor: 600 };
        const conditionalState = { mode: "realistic" as const };

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weapon)!;
            expect(weapon, scenario.weapon).toBeTruthy();
            const available = getModsForWeapon(weapon);
            const candidates = scenario.mods.map((name) => {
                const mod = available.find((entry) => entry.name === name);
                expect(mod, `${scenario.weapon} ${name}`).toBeTruthy();
                return mod!;
            });
            const ownedModRankCountsByUniqueName = Object.fromEntries(candidates.map((mod) => [mod.uniqueName, { "0": 1, "2": 1 }]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const capacityConfig = { weaponRank: 30, hasCatalyst: false, masteryRank: 30, canOverLevel: false };
            const layouts = [["madurai", "naramon", ""], ["", "madurai", "naramon"]];

            for (const slotPolarities of layouts) {
                let best = 0;
                let legal = 0;
                const enumerate = (ordered: ModEntry[], ranks: number[]) => {
                    const placement = assignModsToSlots(ordered, ranks, slotPolarities, 3, false, 0);
                    if (placement.slotMods.filter(Boolean).length === ordered.length) {
                        const capacity = computeCapacity(capacityConfig,
                            placement.resultPolarities.map((polarity) => ({ polarity })), placement.slotMods, placement.slotRanks);
                        if (!capacity.overCapacity) {
                            const effects = placement.slotMods.map((mod, index) => mod
                                ? mod.effectsByRank[placement.slotRanks[index] ?? 0] ?? mod.effect : null);
                            const score = debugEvaluateFixedWindowDps(weapon, effects, "Corpus", target, conditionalState, null,
                                { includeStrictWindowBreakdown: true }).strictWindowBreakdown?.damagePerSecond ?? 0;
                            best = Math.max(best, score);
                            legal++;
                        }
                    }
                    if (ordered.length === 3) return;
                    for (const mod of candidates) {
                        if (ordered.some((other) => other.uniqueName === mod.uniqueName ||
                            (mod.incompatibilityGroup && other.incompatibilityGroup === mod.incompatibilityGroup))) continue;
                        for (const rank of [0, 2]) {
                            if (rank <= mod.fusionLimit) enumerate([...ordered, mod], [...ranks, rank]);
                        }
                    }
                };
                enumerate([], []);
                expect(legal, `${scenario.weapon} legal oracle builds`).toBeGreaterThan(10);
                const result = optimizeBuildCore(weapon, candidates, "windowDps", 3, {
                    targetFaction: "Corpus", targetProfileOverride: target, conditionalState, capacityConfig,
                    slotPolarities, defaultSlotPolarities: slotPolarities, allowForma: false, maxFormaCount: 0,
                    allowNonMaxRank: true, ownedModUniqueNames, ownedModRankCountsByUniqueName,
                    optimizeExilus: false, optimizeArcane: false,
                });
                expect(result.capacityValid, scenario.weapon).toBe(true);
                const effects = result.slots.map((mod, index) => {
                    if (!mod) return null;
                    expect([0, 2], `${scenario.weapon} owned rank`).toContain(result.slotRanks[index]);
                    return mod.effectsByRank[result.slotRanks[index]] ?? mod.effect;
                });
                const score = debugEvaluateFixedWindowDps(weapon, effects, "Corpus", target, conditionalState, null,
                    { includeStrictWindowBreakdown: true }).strictWindowBreakdown?.damagePerSecond ?? 0;
                expect(score, `${scenario.weapon} exhaustive score`).toBeCloseTo(best, 7);
            }
        }
    });

    it("jointly matches an exact owned-rank and Arcane oracle across three weapon classes", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Braton Prime", category: "Primary", locked: "Serration", mods: ["Split Chamber", "Point Strike", "Malignant Force"] },
            { weapon: "Lex Prime", category: "Secondary", locked: "Hornet Strike", mods: ["Barrel Diffusion", "Pistol Gambit", "Pistol Pestilence"] },
            { weapon: "Gram Prime", category: "Melee", locked: "Pressure Point", mods: ["Organ Shatter", "True Steel", "Fever Strike"] },
        ] as const;
        const target = { health: 2_000, shields: 700, overguard: 300, armor: 600 };
        const conditionalState = { mode: "realistic" as const };
        const capacityConfig = { weaponRank: 30, hasCatalyst: false, masteryRank: 30, canOverLevel: false };
        const slotPolarities = ["madurai", "naramon", ""];

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weapon)!;
            const available = getModsForWeapon(weapon);
            const locked = available.find((mod) => mod.name === scenario.locked)!;
            const candidates = scenario.mods.map((name) => available.find((mod) => mod.name === name)!);
            expect([locked, ...candidates].every(Boolean), scenario.weapon).toBe(true);
            const makeArcane = (name: string, effect: Partial<typeof locked.effect>): ArcaneEntry => ({
                uniqueName: `/Test/SharedRankArcane/${scenario.category}/${name}`,
                name,
                rarity: "Common",
                weaponType: scenario.category,
                maxRank: 0,
                statsByRank: [""],
                statsLabel: "",
                baseBonus: "",
                procBonus: "",
                permanentEffectByRank: [effect],
                optimizerEffectByRank: [effect],
            });
            const arcanes = [
                makeArcane("Damage", { damageBonus: 1.1 }),
                makeArcane("Critical Damage", { critMultBonus: 1.5 }),
            ];
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const ownedModRankCountsByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                { "0": 1, "2": 1 },
            ]));

            for (const goal of ["timeToKill", "windowDps"] as const) {
                const result = optimizeBuildCore(weapon, candidates, goal, 3, {
                    lockedSlots: [locked, null, null],
                    lockedSlotRanks: [locked.fusionLimit, 0, 0],
                    lockedSlotMask: [true, false, false],
                    optimizeArcane: true,
                    arcaneCandidates: arcanes,
                    targetFaction: "Corpus",
                    targetProfileOverride: target,
                    conditionalState,
                    capacityConfig,
                    slotPolarities,
                    defaultSlotPolarities: slotPolarities,
                    allowForma: false,
                    maxFormaCount: 0,
                    allowNonMaxRank: true,
                    ownedModUniqueNames,
                    ownedModRankCountsByUniqueName,
                    optimizeExilus: false,
                });
                expect(result.capacityValid, `${scenario.weapon} ${goal} capacity`).toBe(true);
                expect(result.slots[0]?.uniqueName, `${scenario.weapon} locked slot`).toBe(locked.uniqueName);

                let bestTtk: { score: number; timeToKillSeconds: number | null } | null = null;
                let bestWindowDps = 0;
                const candidateChoices = [null, ...candidates];
                for (const first of candidateChoices) for (const second of candidateChoices) {
                    if (first && second && (first.uniqueName === second.uniqueName ||
                        (first.incompatibilityGroup && first.incompatibilityGroup === second.incompatibilityGroup))) continue;
                    for (const firstRank of first ? [0, 2] : [0]) for (const secondRank of second ? [0, 2] : [0]) {
                        const mods = [locked, first, second];
                        const orders = first && second ? [mods, [locked, second, first]] : [mods];
                        for (const orderedMods of orders) {
                            const orderedRanks = orderedMods.map((mod) => mod === first ? firstRank
                                : mod === second ? secondRank
                                    : locked.fusionLimit);
                            if (computeCapacity(capacityConfig, slotPolarities.map((polarity) => ({ polarity }),),
                                orderedMods, orderedRanks).overCapacity) continue;
                            const effects = orderedMods.map((mod, index) => mod
                                ? mod.effectsByRank[orderedRanks[index]] ?? mod.effect
                                : null);
                            for (const arcane of [null, ...arcanes]) {
                                const arcaneEffect = arcane ? getArcaneEffectAtRank(arcane, 0, undefined, true) : null;
                                if (goal === "timeToKill") {
                                    const score = debugEvaluateExpectedEncounter(
                                        weapon, effects, "Corpus", target, conditionalState, arcaneEffect,
                                    );
                                    const candidate = { score: score.damagePerSecond, timeToKillSeconds: score.timeToKillSeconds };
                                    if (!bestTtk || isExpectedEncounterBetter(candidate, bestTtk)) bestTtk = candidate;
                                } else {
                                    const score = debugEvaluateFixedWindowDps(
                                        weapon, effects, "Corpus", target, conditionalState, arcaneEffect,
                                        { includeStrictWindowBreakdown: true },
                                    ).strictWindowBreakdown?.damagePerSecond ?? 0;
                                    bestWindowDps = Math.max(bestWindowDps, score);
                                }
                            }
                        }
                    }
                }

                const resultEffects = result.slots.map((mod, index) => {
                    if (!mod) return null;
                    if (index > 0) expect([0, 2], `${scenario.weapon} owned rank`).toContain(result.slotRanks[index]);
                    return mod.effectsByRank[result.slotRanks[index]] ?? mod.effect;
                });
                const resultArcaneEffect = result.arcane
                    ? getArcaneEffectAtRank(result.arcane, result.arcaneRank, undefined, true)
                    : null;
                if (goal === "timeToKill") {
                    const actual = debugEvaluateExpectedEncounter(
                        weapon, resultEffects, "Corpus", target, conditionalState, resultArcaneEffect,
                    );
                    expect(bestTtk, `${scenario.weapon} exhaustive TTK oracle`).not.toBeNull();
                    expect(
                        isExpectedEncounterBetter(bestTtk!, { score: actual.damagePerSecond, timeToKillSeconds: actual.timeToKillSeconds }),
                        `${scenario.weapon} TTK`,
                    ).toBe(false);
                } else {
                    const actual = debugEvaluateFixedWindowDps(
                        weapon, resultEffects, "Corpus", target, conditionalState, resultArcaneEffect,
                        { includeStrictWindowBreakdown: true },
                    ).strictWindowBreakdown?.damagePerSecond ?? 0;
                    expect(actual, `${scenario.weapon} five-second DPS`).toBeCloseTo(bestWindowDps, 7);
                }
            }
        }
    });
});
