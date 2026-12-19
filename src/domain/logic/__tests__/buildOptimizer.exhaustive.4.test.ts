import { describe, expect, it } from "vitest";
import { getArcanesForWeapon } from "../../catalog/arcaneCatalog";
import type { ArcaneEntry } from "../../catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "../arcaneEffects";
import { filterBuilderExpertVariants, getModsForWeapon, getUnmodeledDamageEffectLines, type ModEffect, type ModEntry } from "../../catalog/modCatalog";
import { getUnmodeledScoringEffectLines } from "../../catalog/modEffectUtils";
import { getWeaponCatalog, withSelectedAttack } from "../../catalog/weaponCatalog";
import { assignModsToSlots, debugScoreBuild, debugScoreExpectedEncounter, optimizeBuild, optimizeBuildCore, rankExpectedEncounter, scoreOptimizerResultForConfiguration } from "../buildOptimizer";
import { computeCapacity, countPolarityChanges } from "../capacityCalc";
import { avgHitDamageMultiplier, calculateBuild, type ConditionalState } from "../damageCalc";
import { expectTtkCloseTo, debugEvaluateStrictFixedWindowDps, getElementOrderSensitiveModNames, keepsCanonicalElementOrder, optimizeCatalogWindowFixture, expectStrictWindowRescore } from "./buildOptimizerTestHelpers";

describe("Tennokai Cycle DPS objective", () => {

    it("matches seeded three-slot R0–R2 exact Tennokai winners with Enduring Strike on Lifted targets", { timeout: 180_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Broken War", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
            { weapon: "Gram Prime", faction: "Corpus", target: { health: 250_000, shields: 250_000, overguard: 0, armor: 0 } },
            { weapon: "Lesion", faction: "Infested", target: { health: 250_000, shields: 0, overguard: 0, armor: 0 } },
            { weapon: "Nikana Prime", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
        ];
        let seed = 20261167;
        const random = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 0x1_0000_0000;
        };
        const candidateNames = ["Condition's Perfection", "Opportunity's Reach", "Organ Shatter", "Fury"];
        const capacityConfig = { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false };

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((candidate) => candidate.name === scenario.weapon);
            expect(weapon, scenario.weapon).toBeDefined();
            const available = getModsForWeapon(weapon!);
            const byName = (name: string) => available.find((mod) => mod.name === name);
            const mastersEdge = byName("Master's Edge");
            const enduringStrike = byName("Enduring Strike");
            expect(mastersEdge, `${scenario.weapon} Master's Edge`).toBeDefined();
            expect(enduringStrike, `${scenario.weapon} Enduring Strike`).toBeDefined();
            const shuffled = candidateNames.map(byName).filter((mod): mod is ModEntry => mod !== undefined);
            for (let index = shuffled.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(random() * (index + 1));
                [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
            }
            const sampledMods = [mastersEdge!, enduringStrike!, ...shuffled.slice(0, 3)];
            const ownedRankCaps = Object.fromEntries(sampledMods.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(2, mod.fusionLimit)),
            ]));
            const conditionalState: ConditionalState = {
                mode: "initial",
                externalStatusTypes: ["lifted"],
                tennokaiRegularHitsBetweenHeavy: 4 + Math.floor(random() * 17),
            };
            const scoringContext = {
                selectedGoal: "tennokaiDps",
                selectedWeaponName: weapon!.name,
                targetHasLiftedStatus: true,
            };
            const rankOptions = new Map(sampledMods.map((mod) => [
                mod.uniqueName,
                Array.from({ length: ownedRankCaps[mod.uniqueName] + 1 }, (_, rank) => rank).filter((rank) =>
                    getUnmodeledDamageEffectLines(mod, rank, scoringContext).every((line) =>
                        line.includes("does not change the score; its opportunity-window bonus is modeled."),
                    ),
                ),
            ]));
            const exactScores: number[] = [];
            const visit = (nextIndex: number, selected: Array<{ mod: ModEntry; rank: number }>) => {
                const placement = assignModsToSlots(
                    selected.map(({ mod }) => mod),
                    selected.map(({ rank }) => rank),
                    weapon!.polarities.slice(0, 3),
                    3,
                    false,
                );
                const capacity = computeCapacity(
                    capacityConfig,
                    placement.resultPolarities.map((polarity) => ({ polarity })),
                    placement.slotMods,
                    placement.slotRanks,
                );
                if (placement.slotMods.filter(Boolean).length === selected.length && !capacity.overCapacity) {
                    exactScores.push(debugScoreBuild(
                        weapon!,
                        selected.map(({ mod, rank }) => mod.effectsByRank[rank] ?? mod.effect),
                        "tennokaiDps",
                        scenario.faction,
                        null,
                        scenario.target,
                        conditionalState,
                    ));
                }
                if (selected.length >= 3) return;
                for (let index = nextIndex; index < sampledMods.length; index++) {
                    const mod = sampledMods[index];
                    if (selected.some((entry) => entry.mod.incompatibilityGroup === mod.incompatibilityGroup)) continue;
                    for (const rank of rankOptions.get(mod.uniqueName) ?? []) {
                        visit(index + 1, [...selected, { mod, rank }]);
                    }
                }
            };
            visit(0, []);

            const optimized = optimizeBuild(weapon!, sampledMods, "tennokaiDps", 3, {
                targetFaction: scenario.faction,
                targetProfileOverride: scenario.target,
                conditionalState,
                allowNonMaxRank: true,
                ownedModMaxRankByUniqueName: ownedRankCaps,
                allowForma: false,
                capacityConfig,
            });
            const optimizerScore = scoreOptimizerResultForConfiguration({
                weapon: weapon!,
                result: optimized,
                goal: "tennokaiDps",
                targetFaction: scenario.faction,
                selectedAttackIdx: weapon!.attacks.findIndex((attack) => attack.name === "Normal Attack"),
                targetProfileOverride: scenario.target,
                conditionalState,
            });

            expect(exactScores.length, `${scenario.weapon} exact pool size`).toBeGreaterThan(40);
            expect(optimized.capacityValid, `${scenario.weapon} capacity`).toBe(true);
            expect(optimizerScore, `${scenario.weapon} sampled-pool winner`).toBeCloseTo(Math.max(...exactScores), 7);
        }
    });


    it("matches seeded R0–R2 exact winners when Relentless Combination is available", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Broken War", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
            { weapon: "Gram Prime", faction: "Corpus", target: { health: 250_000, shields: 250_000, overguard: 0, armor: 0 } },
            { weapon: "Lesion", faction: "Infested", target: { health: 250_000, shields: 0, overguard: 0, armor: 0 } },
            { weapon: "Nikana Prime", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
        ];
        let seed = 20261162;
        const random = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 0x1_0000_0000;
        };
        const candidateNames = ["Condition's Perfection", "Opportunity's Reach", "Organ Shatter", "Fury"];
        const capacityConfig = { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false };

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((candidate) => candidate.name === scenario.weapon);
            expect(weapon, scenario.weapon).toBeDefined();
            const available = getModsForWeapon(weapon!);
            const byName = (name: string) => available.find((mod) => mod.name === name);
            const tennokaiEnabler = byName("Master's Edge");
            const relentlessCombination = byName("Relentless Combination");
            expect(tennokaiEnabler, `${scenario.weapon} Master's Edge`).toBeDefined();
            expect(relentlessCombination, `${scenario.weapon} Relentless Combination`).toBeDefined();
            const shuffled = candidateNames.map(byName).filter((mod): mod is ModEntry => mod !== undefined);
            for (let index = shuffled.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(random() * (index + 1));
                [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
            }
            const sampledMods = [tennokaiEnabler!, relentlessCombination!, ...shuffled.slice(0, 3)];
            const ownedRankCaps = Object.fromEntries(sampledMods.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(2, mod.fusionLimit)),
            ]));
            const conditionalState: ConditionalState = {
                mode: "initial",
                tennokaiRegularHitsBetweenHeavy: 4 + Math.floor(random() * 17),
            };
            const scoringContext = { selectedGoal: "tennokaiDps", selectedWeaponName: weapon!.name };
            const rankOptions = new Map(sampledMods.map((mod) => [
                mod.uniqueName,
                Array.from({ length: ownedRankCaps[mod.uniqueName] + 1 }, (_, rank) => rank).filter((rank) =>
                    getUnmodeledDamageEffectLines(mod, rank, scoringContext).every((line) =>
                        line.includes("does not change the score; its opportunity-window bonus is modeled."),
                    ),
                ),
            ]));
            const exactScores: number[] = [];
            const visit = (nextIndex: number, selected: Array<{ mod: ModEntry; rank: number }>) => {
                const orderedMods = selected.map(({ mod }) => mod);
                const placement = assignModsToSlots(
                    orderedMods,
                    selected.map(({ rank }) => rank),
                    weapon!.polarities.slice(0, 2),
                    2,
                    false,
                );
                const capacity = computeCapacity(
                    capacityConfig,
                    placement.resultPolarities.map((polarity) => ({ polarity })),
                    placement.slotMods,
                    placement.slotRanks,
                );
                if (placement.slotMods.filter(Boolean).length === selected.length && !capacity.overCapacity) {
                    exactScores.push(debugScoreBuild(
                        weapon!,
                        selected.map(({ mod, rank }) => mod.effectsByRank[rank] ?? mod.effect),
                        "tennokaiDps",
                        scenario.faction,
                        null,
                        scenario.target,
                        conditionalState,
                    ));
                }
                if (selected.length >= 2) return;
                for (let index = nextIndex; index < sampledMods.length; index++) {
                    const mod = sampledMods[index];
                    const group = mod.incompatibilityGroup;
                    if (group && selected.some((entry) => entry.mod.incompatibilityGroup === group)) continue;
                    for (const rank of rankOptions.get(mod.uniqueName) ?? []) {
                        visit(index + 1, [...selected, { mod, rank }]);
                    }
                }
            };
            visit(0, []);

            const optimized = optimizeBuild(weapon!, sampledMods, "tennokaiDps", 2, {
                targetFaction: scenario.faction,
                targetProfileOverride: scenario.target,
                conditionalState,
                allowNonMaxRank: true,
                ownedModMaxRankByUniqueName: ownedRankCaps,
                allowForma: false,
                capacityConfig,
            });
            const optimizerScore = scoreOptimizerResultForConfiguration({
                weapon: weapon!,
                result: optimized,
                goal: "tennokaiDps",
                targetFaction: scenario.faction,
                selectedAttackIdx: weapon!.attacks.findIndex((attack) => attack.name === "Normal Attack"),
                targetProfileOverride: scenario.target,
                conditionalState,
            });

            expect(exactScores.length, `${scenario.weapon} exact pool size`).toBeGreaterThan(40);
            expect(optimized.capacityValid, `${scenario.weapon} capacity`).toBe(true);
            expect(optimized.slots.some(Boolean), `${scenario.weapon} build`).toBe(true);
            for (const [slotIndex, mod] of optimized.slots.entries()) {
                if (!mod) continue;
                expect(optimized.slotRanks[slotIndex], `${scenario.weapon} owned rank for ${mod.name}`)
                    .toBeLessThanOrEqual(ownedRankCaps[mod.uniqueName]);
            }
            expect(optimizerScore, `${scenario.weapon} sampled-pool winner`).toBeCloseTo(Math.max(...exactScores), 7);
        }
    });
});

describe("fixed-window DPS objective", () => {

    it("returns an exact strict-window score for a shield-heavy companion weapon", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 1_000_000, overguard: 0, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Verglas Prime",
            "Normal Attack",
            "Corpus",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("scores a strict window for a high-health armored target", { timeout: 60_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000, shields: 0, overguard: 0, armor: 3_000 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Kuva Ogris",
            "Rocket Explosion",
            "Grineer",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Grineer", target);
    });
});

describe("build optimizer scoring", () => {

    it("retains Vile Discharge when optimizing the full Embolist catalog for its cycle objective", { timeout: 120_000, tags: ["exhaustive"] }, () => {
        const baseEmbolist = getWeaponCatalog().find((weapon) => weapon.name === "Embolist");
        expect(baseEmbolist).toBeDefined();
        const attackIndex = baseEmbolist!.attacks.findIndex((attack) => attack.name === "Normal Attack");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const availableMods = filterBuilderExpertVariants(getModsForWeapon(baseEmbolist!));
        const vileDischarge = availableMods.find((mod) => mod.name === "Vile Discharge");
        expect(vileDischarge).toBeDefined();

        const workerRequest = structuredClone({
            weapon: baseEmbolist!,
            availableMods,
            goal: "vileDischargeDps" as const,
            slotCount: 8,
            options: {
                allowForma: false,
                // Mirrors the single-row page request that exposed the bug.
                buildForAttack: null,
                capacityConfig: { weaponRank: 30, hasCatalyst: false, masteryRank: 0, canOverLevel: false },
            },
        });
        const result = optimizeBuildCore(
            workerRequest.weapon,
            workerRequest.availableMods,
            workerRequest.goal,
            workerRequest.slotCount,
            workerRequest.options,
        );

        expect(result.capacityValid).toBe(true);
        expect(result.slots.some((mod) => mod?.uniqueName === vileDischarge!.uniqueName)).toBe(true);
        const scoringWeapon = withSelectedAttack(workerRequest.weapon, attackIndex);
        const resultEffects = result.slots.flatMap((mod, index) => mod
            ? [mod.effectsByRank[result.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect]
            : []);
        expect(debugScoreBuild(scoringWeapon, resultEffects, "vileDischargeDps", "")).toBeGreaterThan(0);
    });


    it("keeps a fast finite-TTK elemental and fire-rate build", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Braton Prime");
        expect(weapon).toBeTruthy();
        const target = { health: 100000, shields: 0, overguard: 0, armor: 3000 };
        const conditionalState = { mode: "fullyStacked" as const };
        const candidates = filterBuilderExpertVariants(getModsForWeapon(weapon!));
        const result = optimizeBuild(weapon!, candidates, "timeToKill", 8, {
            targetFaction: "Grineer",
            targetProfileOverride: target,
            conditionalState,
            capacityConfig: {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            },
            slotPolarities: weapon!.polarities,
            defaultSlotPolarities: weapon!.polarities,
            allowForma: true,
            maxFormaCount: 3,
            optimizeArcane: false,
            optimizeExilus: false,
            buildForAttack: weapon!.attacks[0] ?? null,
        });
        const selectedNames = result.mods.map((mod) => mod.name);
        const effects = result.slots.map((mod, index) => mod
            ? mod.effectsByRank[result.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
            : null);
        const independentlyScored = debugScoreExpectedEncounter(
            withSelectedAttack(weapon!, 0),
            effects,
            "Grineer",
            target,
            conditionalState,
        );

        expect(result.capacityValid).toBe(true);
        expect(countPolarityChanges(weapon!.polarities, result.slotPolarities)).toBeLessThanOrEqual(3);
        expect(selectedNames).toContain("Vile Acceleration");
        expect(result.encounterTimeToKillSeconds).toBe(independentlyScored.timeToKillSeconds);
        expect(independentlyScored.timeToKillSeconds).not.toBeNull();
        expect(independentlyScored.timeToKillSeconds!).toBeLessThanOrEqual(1.49682908575255 + 1e-8);
    });


    it("scores Soma Prime finite TTK with discrete mixed-defense pool transitions", { timeout: 1_800_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Soma Prime");
        expect(weapon).toBeTruthy();
        const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Fully Spooled");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const attack = weapon!.attacks[attackIndex]!;
        const target = { health: 2_000_000, shields: 500_000, overguard: 500_000, armor: 300 };
        const conditionalState = { mode: "realistic" as const };
        const result = optimizeBuild(weapon!, filterBuilderExpertVariants(getModsForWeapon(weapon!)), "timeToKill", 8, {
            targetFaction: "Corpus",
            targetProfileOverride: target,
            conditionalState,
            capacityConfig: {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            },
            slotPolarities: weapon!.polarities,
            defaultSlotPolarities: weapon!.polarities,
            allowForma: true,
            maxFormaCount: 3,
            optimizeArcane: false,
            optimizeExilus: false,
            buildForAttack: attack,
        });
        const effects = result.slots.map((mod, index) => mod
            ? mod.effectsByRank[result.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
            : null);
        const independentlyScored = debugScoreExpectedEncounter(
            withSelectedAttack(weapon!, attackIndex),
            effects,
            "Corpus",
            target,
            conditionalState,
        );

        expect(result.capacityValid).toBe(true);
        expect(countPolarityChanges(weapon!.polarities, result.slotPolarities)).toBeLessThanOrEqual(3);
        expect(result.encounterTimeToKillSeconds).toBe(independentlyScored.timeToKillSeconds);
        expect(independentlyScored.timeToKillSeconds).not.toBeNull();
        expect(independentlyScored.timeToKillSeconds!).toBeLessThanOrEqual(4.754198330049724 + 1e-8);
    });


    it("keeps the exact best Laetum full-pool finite-TTK score", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Laetum");
        expect(weapon).toBeTruthy();
        const target = { health: 100000, shields: 0, overguard: 0, armor: 3000 };
        const conditionalState = { mode: "realistic" as const };
        const candidates = filterBuilderExpertVariants(getModsForWeapon(weapon!));
        const result = optimizeBuild(weapon!, candidates, "timeToKill", 8, {
            targetFaction: "Grineer",
            targetProfileOverride: target,
            conditionalState,
            capacityConfig: {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            },
            slotPolarities: weapon!.polarities,
            defaultSlotPolarities: weapon!.polarities,
            allowForma: true,
            maxFormaCount: 3,
            optimizeArcane: false,
            optimizeExilus: false,
            buildForAttack: weapon!.attacks[0] ?? null,
        });
        const effects = result.slots.map((mod, index) => mod
            ? mod.effectsByRank[result.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
            : null);
        const independentlyScored = debugScoreExpectedEncounter(
            withSelectedAttack(weapon!, 0),
            effects,
            "Grineer",
            target,
            conditionalState,
        );

        expect(result.capacityValid).toBe(true);
        expect(countPolarityChanges(weapon!.polarities, result.slotPolarities)).toBeLessThanOrEqual(3);
        expect(result.encounterTimeToKillSeconds).toBe(independentlyScored.timeToKillSeconds);
        expect(independentlyScored.timeToKillSeconds).not.toBeNull();
        expect(independentlyScored.timeToKillSeconds!).toBeLessThanOrEqual(1.8 + 1e-8);
    });


    it("matches a bounded exhaustive Expected TTK optimum across joint mod and Arcane choices", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Braton Prime");
        expect(weapon).toBeTruthy();
        const names = ["Serration", "Split Chamber", "Malignant Force", "Rime Rounds"];
        const catalogMods = filterBuilderExpertVariants(getModsForWeapon(weapon!));
        const candidates = names.map((name) => {
            const mod = catalogMods.find((entry) => entry.name === name);
            expect(mod, name).toBeTruthy();
            return mod!;
        });
        const targetFaction = "Grineer";
        const target = { health: 18000, shields: 0, overguard: 0, armor: 1200 };
        const conditionalState = { mode: "initial" as const };
        const capacityConfig = {
            weaponRank: 30,
            hasCatalyst: true,
            masteryRank: 30,
            canOverLevel: weapon!.canOverLevel,
        };
        const arcaneCandidates = getArcanesForWeapon(weapon!).filter((arcane) =>
            arcane.name === "Primary Bulwark" || arcane.name === "Primary Overcharge"
        );
        expect(arcaneCandidates.map((arcane) => arcane.name).sort()).toEqual([
            "Primary Bulwark",
            "Primary Overcharge",
        ]);
        const energyContext = { warframeMaxEnergy: 1000, warframeEnergyPercent: 100 };
        const arcaneOptions = [
            { arcane: null, rank: 0, effect: null },
            ...arcaneCandidates.flatMap((arcane) =>
                Array.from({ length: arcane.maxRank + 1 }, (_, rank) => ({
                    arcane,
                    rank,
                    effect: getArcaneEffectAtRank(arcane, rank, 1500, true, energyContext),
                })).filter((option) => option.effect),
            ),
        ];
        const score = (effects: (ModEffect | null)[], arcaneEffect: Partial<ModEffect> | null) =>
            debugScoreExpectedEncounter(
                weapon!,
                effects,
                targetFaction,
                target,
                conditionalState,
                arcaneEffect,
            );
        const betterEncounter = (
            candidate: ReturnType<typeof debugScoreExpectedEncounter>,
            incumbent: ReturnType<typeof debugScoreExpectedEncounter>,
        ) => candidate.timeToKillSeconds !== null
            ? incumbent.timeToKillSeconds === null || candidate.timeToKillSeconds < incumbent.timeToKillSeconds - 1e-9
            : incumbent.timeToKillSeconds === null && candidate.damagePerSecond > incumbent.damagePerSecond + 1e-9;

        let exhaustiveBest = score([], null);
        const enumerate = (remaining: typeof candidates, ordered: typeof candidates) => {
            const ranks = ordered.map((mod) => mod.fusionLimit);
            const placement = assignModsToSlots(ordered, ranks, weapon!.polarities, 3, false);
            const capacity = computeCapacity(
                capacityConfig,
                placement.resultPolarities.map((polarity) => ({ polarity })),
                placement.slotMods,
                placement.slotRanks,
            );
            if (placement.slotMods.filter(Boolean).length === ordered.length && !capacity.overCapacity) {
                const effects = placement.slotMods.map((mod, index) => {
                    if (!mod) return null;
                    const rank = placement.slotRanks[index] ?? mod.fusionLimit;
                    return mod.effectsByRank[rank] ?? mod.effect;
                });
                for (const option of arcaneOptions) {
                    const candidate = score(effects, option.effect);
                    if (betterEncounter(candidate, exhaustiveBest)) exhaustiveBest = candidate;
                }
            }
            if (ordered.length >= 3) return;
            for (let index = 0; index < remaining.length; index++) {
                const candidate = remaining[index];
                if (ordered.some((mod) =>
                    mod.uniqueName === candidate.uniqueName ||
                    (candidate.incompatibilityGroup && mod.incompatibilityGroup === candidate.incompatibilityGroup)
                )) continue;
                enumerate(
                    [...remaining.slice(0, index), ...remaining.slice(index + 1)],
                    [...ordered, candidate],
                );
            }
        };
        enumerate(candidates, []);

        const result = optimizeBuild(weapon!, candidates, "timeToKill", 3, {
            targetFaction,
            targetProfileOverride: target,
            capacityConfig,
            slotPolarities: weapon!.polarities.slice(0, 3),
            defaultSlotPolarities: weapon!.polarities.slice(0, 3),
            allowForma: false,
            optimizeExilus: false,
            optimizeArcane: true,
            arcaneCandidates,
            warframeArmor: 1500,
            ...energyContext,
            conditionalState,
        });
        const resultEffects = result.slots.map((mod, index) => {
            if (!mod) return null;
            const rank = result.slotRanks[index] ?? mod.fusionLimit;
            return mod.effectsByRank[rank] ?? mod.effect;
        });
        const resultArcaneEffect = result.arcane
            ? getArcaneEffectAtRank(result.arcane, result.arcaneRank, 1500, true, energyContext)
            : null;
        const optimizedScore = score(resultEffects, resultArcaneEffect);

        expect(result.capacityValid).toBe(true);
        expect(optimizedScore.timeToKillSeconds).toBe(exhaustiveBest.timeToKillSeconds);
        if (exhaustiveBest.timeToKillSeconds === null) {
            expect(optimizedScore.damagePerSecond).toBeCloseTo(exhaustiveBest.damagePerSecond, 8);
        }
    });


    it("matches seeded rank-limited joint mod, Arcane, and one-Forma Expected TTK optima", { timeout: 900_000, tags: ["exhaustive"] }, () => {
        let seed = 20261125;
        const random = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 0x1_0000_0000;
        };
        const shuffled = <T,>(items: T[]): T[] => {
            const result = [...items];
            for (let index = result.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(random() * (index + 1));
                [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
            }
            return result;
        };
        const scenarios = [
            { weaponName: "Braton Prime", faction: "Grineer", target: { health: 65_000, shields: 0, overguard: 0, armor: 2_400 }, mode: "realistic" as const, warframeArmor: 1_500, energyPercent: 100 },
            { weaponName: "Lex Prime", faction: "Corpus", target: { health: 36_000, shields: 44_000, overguard: 0, armor: 0 }, mode: "initial" as const, warframeArmor: 1_500, energyPercent: 75 },
            { weaponName: "Cedo", faction: "Grineer", target: { health: 140_000, shields: 0, overguard: 0, armor: 1_800 }, mode: "realistic" as const, warframeArmor: 1_500, energyPercent: 50 },
            { weaponName: "Broken War", faction: "Infested", target: { health: 95_000, shields: 0, overguard: 0, armor: 300 }, mode: "fullyStacked" as const, warframeArmor: 0, energyPercent: 100 },
        ];

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeTruthy();
            const attacks = weapon!.attacks.filter((attack) =>
                !attack.modelLimitation && !attack.autoSpoolTimingLimitation,
            );
            expect(attacks.length, `${scenario.weaponName} supported attack profiles`).toBeGreaterThan(0);
            const attack = attacks[Math.floor(random() * attacks.length)]!;
            const scoringWeapon = withSelectedAttack(weapon!, weapon!.attacks.indexOf(attack));
            const candidatePool = [...new Map(
                filterBuilderExpertVariants(getModsForWeapon(weapon!))
                    .filter((mod) => mod.isPveEligible !== false && mod.hasDamageEffect && !mod.isAura && mod.fusionLimit > 0)
                    .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => Array.from({ length: Math.min(3, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
                        getUnmodeledDamageEffectLines(mod, rank).length === 0 &&
                        getUnmodeledScoringEffectLines(
                            mod.effectsByRank[rank] ?? mod.effect,
                        ).length === 0
                    ))
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const candidates = shuffled(candidatePool).slice(0, 3);
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} candidate pool`).toBe(3);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(3, mod.fusionLimit)),
            ]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const elementOrderSensitiveModNames = getElementOrderSensitiveModNames(
                candidates,
                ownedModMaxRankByUniqueName,
            );

            const capacityConfig = {
                weaponRank: 10,
                hasCatalyst: false,
                masteryRank: 10,
                canOverLevel: weapon!.canOverLevel,
            };
            const slotCount = 2;
            const slotPolarities = weapon!.polarities.slice(0, slotCount);
            const maxFormaCount = scenarioIndex % 2;
            const conditionalState: ConditionalState = { mode: scenario.mode };
            const energyContext = {
                warframeMaxEnergy: 1_000,
                warframeEnergyPercent: scenario.energyPercent,
            };
            const arcaneCandidates = getArcanesForWeapon(weapon!);
            const arcaneOptions = [
                { arcane: null as ArcaneEntry | null, rank: 0, effect: null as Partial<ModEffect> | null },
                ...arcaneCandidates.flatMap((arcane) =>
                    Array.from({ length: arcane.maxRank + 1 }, (_, rank) => ({
                        arcane,
                        rank,
                        effect: getArcaneEffectAtRank(arcane, rank, scenario.warframeArmor, true, energyContext),
                    })).filter((option) => option.effect && Object.keys(option.effect).length > 0 &&
                        getUnmodeledScoringEffectLines(option.effect).length === 0),
                ),
            ];
            const score = (effects: (ModEffect | null)[], arcaneEffect: Partial<ModEffect> | null) =>
                debugScoreExpectedEncounter(
                    scoringWeapon,
                    effects,
                    scenario.faction,
                    scenario.target,
                    conditionalState,
                    arcaneEffect,
                );
            let exhaustiveBest = score([], null);
            let bestRank = rankExpectedEncounter(exhaustiveBest.timeToKillSeconds, exhaustiveBest.damagePerSecond);
            let legalRankedLoadoutCount = 0;
            let exactArcaneScoreCount = 0;
            const scoreRanks = (ordered: ModEntry[], ranks: number[], index: number) => {
                if (index < ordered.length) {
                    const maxRank = ownedModMaxRankByUniqueName[ordered[index].uniqueName];
                    for (let rank = 0; rank <= maxRank; rank++) {
                        ranks[index] = rank;
                        scoreRanks(ordered, ranks, index + 1);
                    }
                    return;
                }

                const placement = assignModsToSlots(
                    ordered,
                    ranks,
                    slotPolarities,
                    slotCount,
                    true,
                    maxFormaCount,
                );
                if (placement.slotMods.filter(Boolean).length !== ordered.length) return;
                const capacity = computeCapacity(
                    capacityConfig,
                    placement.resultPolarities.map((polarity) => ({ polarity })),
                    placement.slotMods,
                    placement.slotRanks,
                );
                if (capacity.overCapacity) return;

                legalRankedLoadoutCount++;
                const effects = placement.slotMods.map((mod, slotIndex) => {
                    if (!mod) return null;
                    const rank = placement.slotRanks[slotIndex] ?? mod.fusionLimit;
                    return mod.effectsByRank[rank] ?? mod.effect;
                });
                for (const option of arcaneOptions) {
                    exactArcaneScoreCount++;
                    const candidate = score(effects, option.effect);
                    const candidateRank = rankExpectedEncounter(
                        candidate.timeToKillSeconds,
                        candidate.damagePerSecond,
                    );
                    if (candidateRank > bestRank) {
                        exhaustiveBest = candidate;
                        bestRank = candidateRank;
                    }
                }
            };
            const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
                scoreRanks(ordered, Array(ordered.length).fill(0), 0);
                if (ordered.length >= slotCount) return;
                for (let index = 0; index < remaining.length; index++) {
                    const candidate = remaining[index];
                    // Keep every rank, candidate set, and elemental order while
                    // avoiding duplicate permutations for order-independent mods.
                    if (!keepsCanonicalElementOrder(ordered, candidate, elementOrderSensitiveModNames)) continue;
                    if (ordered.some((mod) =>
                        mod.uniqueName === candidate.uniqueName ||
                        (candidate.incompatibilityGroup && mod.incompatibilityGroup === candidate.incompatibilityGroup)
                    )) continue;
                    enumerate(
                        [...remaining.slice(0, index), ...remaining.slice(index + 1)],
                        [...ordered, candidate],
                    );
                }
            };
            enumerate(candidates, []);
            expect(legalRankedLoadoutCount, `${scenario.weaponName} seed ${scenarioIndex} legal ranked subsets`)
                .toBeGreaterThan(0);
            expect(exactArcaneScoreCount, `${scenario.weaponName} seed ${scenarioIndex} exact Arcane scores`)
                .toBeGreaterThan(legalRankedLoadoutCount);

            const result = optimizeBuild(weapon!, candidates, "timeToKill", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride: scenario.target,
                conditionalState,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: maxFormaCount > 0,
                maxFormaCount,
                allowNonMaxRank: true,
                ownedModUniqueNames,
                ownedModMaxRankByUniqueName,
                optimizeExilus: false,
                optimizeArcane: true,
                arcaneCandidates,
                warframeArmor: scenario.warframeArmor,
                ...energyContext,
                buildForAttack: attack,
            });
            const resultEffects = result.slots.map((mod, slotIndex) => {
                if (!mod) return null;
                const rank = result.slotRanks[slotIndex] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            const resultArcaneEffect = result.arcane
                ? getArcaneEffectAtRank(result.arcane, result.arcaneRank, scenario.warframeArmor, true, energyContext)
                : null;
            const optimizedScore = score(resultEffects, resultArcaneEffect);
            const optimizedRank = rankExpectedEncounter(
                optimizedScore.timeToKillSeconds,
                optimizedScore.damagePerSecond,
            );
            const formaUsed = countPolarityChanges(slotPolarities, result.slotPolarities.slice(0, slotCount));

            expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} capacity`).toBe(true);
            expect(formaUsed, `${scenario.weaponName} seed ${scenarioIndex} Forma budget`).toBeLessThanOrEqual(maxFormaCount);
            for (const [slotIndex, mod] of result.slots.entries()) {
                if (!mod) continue;
                expect(result.slotRanks[slotIndex], `${scenario.weaponName} seed ${scenarioIndex} owned rank`)
                    .toBeLessThanOrEqual(ownedModMaxRankByUniqueName[mod.uniqueName]);
            }
            expect(optimizedRank, `${scenario.weaponName} seed ${scenarioIndex} exact ranked TTK`)
                .toBeCloseTo(bestRank, 8);
            expect(optimizedScore.timeToKillSeconds, `${scenario.weaponName} seed ${scenarioIndex} TTK`)
                .toBe(exhaustiveBest.timeToKillSeconds);
            expect(optimizedScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} DPS`)
                .toBeCloseTo(exhaustiveBest.damagePerSecond, 8);
        }
    });


    it("matches a seeded six-mod, four- and five-slot R1-owned Expected TTK and 5s DPS oracle across weapon classes", { timeout: 900000, tags: ["exhaustive"] }, () => {
        let seed = 20261153;
        const random = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 0x1_0000_0000;
        };
        const shuffled = <T,>(items: T[]): T[] => {
            const result = [...items];
            for (let index = result.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(random() * (index + 1));
                [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
            }
            return result;
        };
        const baseScenarios = [
            { weaponName: "Braton Prime", faction: "Grineer", target: { health: 82_000, shields: 0, overguard: 0, armor: 2_700 }, mode: "realistic" as const },
            { weaponName: "Lex Prime", faction: "Corpus", target: { health: 42_000, shields: 58_000, overguard: 0, armor: 0 }, mode: "initial" as const },
            { weaponName: "Cedo", faction: "Grineer", target: { health: 155_000, shields: 0, overguard: 0, armor: 2_100 }, mode: "realistic" as const },
            { weaponName: "Broken War", faction: "Infested", target: { health: 108_000, shields: 0, overguard: 0, armor: 300 }, mode: "fullyStacked" as const },
        ];
        const scenarios = [
            ...baseScenarios.map((scenario) => ({ ...scenario, slotCount: 4 })),
            ...baseScenarios.map((scenario) => ({ ...scenario, slotCount: 5 })),
        ];

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeTruthy();
            const attacks = weapon!.attacks.filter((attack) =>
                !attack.modelLimitation && !attack.autoSpoolTimingLimitation,
            );
            expect(attacks.length, scenario.weaponName + " supported attack profiles").toBeGreaterThan(0);
            const attack = attacks[Math.floor(random() * attacks.length)]!;
            const scoringWeapon = withSelectedAttack(weapon!, weapon!.attacks.indexOf(attack));
            const candidatePool = [...new Map(
                filterBuilderExpertVariants(getModsForWeapon(weapon!))
                    .filter((mod) => mod.isPveEligible !== false && mod.hasDamageEffect && !mod.isAura && mod.fusionLimit > 0)
                    .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => Array.from({ length: Math.min(1, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
                        getUnmodeledDamageEffectLines(mod, rank).length === 0 &&
                        getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length === 0
                    ))
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const candidates: ModEntry[] = [];
            for (const mod of shuffled(candidatePool)) {
                if (candidates.some((selected) =>
                    mod.incompatibilityGroup && selected.incompatibilityGroup === mod.incompatibilityGroup
                )) continue;
                candidates.push(mod);
                if (candidates.length === 6) break;
            }
            expect(candidates.length, scenario.weaponName + " seeded six-mod candidate pool").toBe(6);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                1,
            ]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const hasElementalContributionAtOwnedRank = (mod: ModEntry) => [0, 1].some((rank) => {
                const effect = mod.effectsByRank[rank] ?? mod.effect;
                const hasDirectElement = (effect.heatBonus ?? 0) > 0 ||
                    (effect.coldBonus ?? 0) > 0 ||
                    (effect.electricityBonus ?? 0) > 0 ||
                    (effect.toxinBonus ?? 0) > 0;
                return hasDirectElement || (effect.conditionalEffects ?? []).some((conditional) =>
                    (conditional.stats.heatBonus ?? 0) > 0 ||
                    (conditional.stats.coldBonus ?? 0) > 0 ||
                    (conditional.stats.electricityBonus ?? 0) > 0 ||
                    (conditional.stats.toxinBonus ?? 0) > 0,
                );
            });
            const elementOrderSensitiveModNames = new Set(
                candidates
                    .filter(hasElementalContributionAtOwnedRank)
                    .map((mod) => mod.uniqueName),
            );
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: false,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            const { slotCount } = scenario;
            const slotPolarities = weapon!.polarities.slice(0, slotCount);
            const maxFormaCount = scenarioIndex % 2;
            const conditionalState: ConditionalState = { mode: scenario.mode };
            const windowTarget = {
                ...scenario.target,
                health: 1_000_000,
                shields: scenario.faction === "Corpus" ? 1_000_000 : 0,
            };
            const score = (effects: (ModEffect | null)[]) =>
                debugScoreExpectedEncounter(
                    scoringWeapon,
                    effects,
                    scenario.faction,
                    scenario.target,
                    conditionalState,
                    null,
                );
            const scoreWindow = (effects: (ModEffect | null)[]) =>
                debugEvaluateStrictFixedWindowDps(
                    scoringWeapon,
                    effects,
                    scenario.faction,
                    windowTarget,
                    conditionalState,
                    null,
                );
            let exhaustiveBest = score([]);
            let bestRank = rankExpectedEncounter(exhaustiveBest.timeToKillSeconds, exhaustiveBest.damagePerSecond);
            let exhaustiveBestWindow = scoreWindow([]);
            let bestWindowDps = exhaustiveBestWindow.damagePerSecond;
            let legalLoadoutCount = 0;
            let maximumLegalSlotCount = 0;
            let exactScoreCount = 0;
            const scoreRanks = (ordered: ModEntry[], ranks: number[], index: number) => {
                if (index < ordered.length) {
                    const maxRank = ownedModMaxRankByUniqueName[ordered[index].uniqueName];
                    for (let rank = 0; rank <= maxRank; rank++) {
                        ranks[index] = rank;
                        scoreRanks(ordered, ranks, index + 1);
                    }
                    return;
                }

                const placement = assignModsToSlots(
                    ordered,
                    ranks,
                    slotPolarities,
                    slotCount,
                    true,
                    maxFormaCount,
                );
                if (placement.slotMods.filter(Boolean).length !== ordered.length) return;
                const capacity = computeCapacity(
                    capacityConfig,
                    placement.resultPolarities.map((polarity) => ({ polarity })),
                    placement.slotMods,
                    placement.slotRanks,
                );
                if (capacity.overCapacity) return;

                legalLoadoutCount++;
                maximumLegalSlotCount = Math.max(maximumLegalSlotCount, ordered.length);
                const effects = placement.slotMods.map((mod, slotIndex) => {
                    if (!mod) return null;
                    const rank = placement.slotRanks[slotIndex] ?? mod.fusionLimit;
                    return mod.effectsByRank[rank] ?? mod.effect;
                });
                exactScoreCount++;
                const candidate = score(effects);
                const candidateRank = rankExpectedEncounter(candidate.timeToKillSeconds, candidate.damagePerSecond);
                if (candidateRank > bestRank) {
                    exhaustiveBest = candidate;
                    bestRank = candidateRank;
                }
                const windowCandidate = scoreWindow(effects);
                if (windowCandidate.damagePerSecond > bestWindowDps) {
                    exhaustiveBestWindow = windowCandidate;
                    bestWindowDps = windowCandidate.damagePerSecond;
                }
            };
            const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
                scoreRanks(ordered, Array(ordered.length).fill(0), 0);
                if (ordered.length >= slotCount) return;
                for (let index = 0; index < remaining.length; index++) {
                    const candidate = remaining[index];
                    if (!elementOrderSensitiveModNames.has(candidate.uniqueName)) {
                        let lastOrderIndependent: ModEntry | undefined;
                        for (let orderedIndex = ordered.length - 1; orderedIndex >= 0; orderedIndex--) {
                            const previous = ordered[orderedIndex];
                            if (!elementOrderSensitiveModNames.has(previous.uniqueName)) {
                                lastOrderIndependent = previous;
                                break;
                            }
                        }
                        if (lastOrderIndependent && lastOrderIndependent.uniqueName.localeCompare(candidate.uniqueName) > 0) continue;
                    }
                    if (ordered.some((mod) =>
                        mod.uniqueName === candidate.uniqueName ||
                        (candidate.incompatibilityGroup && mod.incompatibilityGroup === candidate.incompatibilityGroup)
                    )) continue;
                    enumerate(
                        [...remaining.slice(0, index), ...remaining.slice(index + 1)],
                        [...ordered, candidate],
                    );
                }
            };
            enumerate(candidates, []);
            expect(legalLoadoutCount, scenario.weaponName + " legal ranked loadouts").toBeGreaterThan(0);
            expect(maximumLegalSlotCount, scenario.weaponName + ` legal ${slotCount}-slot ranked loadout`).toBe(slotCount);
            expect(exactScoreCount, scenario.weaponName + " exact ranked loadout scores").toBe(legalLoadoutCount);
            expect(exhaustiveBestWindow.damageInWindow, scenario.weaponName + " uncapped five-second damage")
                .toBeLessThan(windowTarget.health + windowTarget.shields);

            const result = optimizeBuild(weapon!, candidates, "timeToKill", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride: scenario.target,
                conditionalState,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: maxFormaCount > 0,
                maxFormaCount,
                allowNonMaxRank: true,
                ownedModUniqueNames,
                ownedModMaxRankByUniqueName,
                optimizeExilus: false,
                optimizeArcane: false,
                buildForAttack: attack,
            });
            const resultEffects = result.slots.map((mod, slotIndex) => {
                if (!mod) return null;
                const rank = result.slotRanks[slotIndex] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            const optimizedScore = score(resultEffects);
            const optimizedRank = rankExpectedEncounter(optimizedScore.timeToKillSeconds, optimizedScore.damagePerSecond);
            const formaUsed = countPolarityChanges(slotPolarities, result.slotPolarities.slice(0, slotCount));

            expect(result.capacityValid, scenario.weaponName + " TTK capacity").toBe(true);
            expect(formaUsed, scenario.weaponName + " TTK Forma budget").toBeLessThanOrEqual(maxFormaCount);
            for (const [slotIndex, mod] of result.slots.entries()) {
                if (!mod) continue;
                expect(result.slotRanks[slotIndex], scenario.weaponName + " TTK owned rank")
                    .toBeLessThanOrEqual(ownedModMaxRankByUniqueName[mod.uniqueName]);
            }
            expect(optimizedRank, scenario.weaponName + ` exact ranked ${slotCount}-slot TTK`)
                .toBeCloseTo(bestRank, 8);
            expectTtkCloseTo(optimizedScore.timeToKillSeconds, exhaustiveBest.timeToKillSeconds, scenario.weaponName + " TTK");
            expect(optimizedScore.damagePerSecond, scenario.weaponName + " TTK DPS")
                .toBeCloseTo(exhaustiveBest.damagePerSecond, 8);

            const windowResult = optimizeBuild(weapon!, candidates, "windowDps", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride: windowTarget,
                conditionalState,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: maxFormaCount > 0,
                maxFormaCount,
                allowNonMaxRank: true,
                ownedModUniqueNames,
                ownedModMaxRankByUniqueName,
                optimizeExilus: false,
                optimizeArcane: false,
                buildForAttack: attack,
            });
            const windowEffects = windowResult.slots.map((mod, slotIndex) => {
                if (!mod) return null;
                const rank = windowResult.slotRanks[slotIndex] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            const optimizedWindowScore = scoreWindow(windowEffects);
            const windowFormaUsed = countPolarityChanges(slotPolarities, windowResult.slotPolarities.slice(0, slotCount));

            expect(windowResult.capacityValid, scenario.weaponName + " 5s capacity").toBe(true);
            expect(windowFormaUsed, scenario.weaponName + " 5s Forma budget").toBeLessThanOrEqual(maxFormaCount);
            for (const [slotIndex, mod] of windowResult.slots.entries()) {
                if (!mod) continue;
                expect(windowResult.slotRanks[slotIndex], scenario.weaponName + " 5s owned rank")
                    .toBeLessThanOrEqual(ownedModMaxRankByUniqueName[mod.uniqueName]);
            }
            expect(optimizedWindowScore.damagePerSecond, scenario.weaponName + ` exact ranked ${slotCount}-slot 5s DPS`)
                .toBeCloseTo(bestWindowDps, 8);
            expect(optimizedWindowScore.damageInWindow, scenario.weaponName + " 5s total damage")
                .toBeCloseTo(exhaustiveBestWindow.damageInWindow, 8);
            if (process.env.TENNO_HUB_ORACLE_REPORT === "1") {
                console.info(JSON.stringify({
                    seed: 20261153,
                    slotCount,
                    weapon: scenario.weaponName,
                    attack: attack.name,
                    faction: scenario.faction,
                    state: scenario.mode,
                    maxFormaCount,
                    candidateMods: candidates.map((mod) => mod.name),
                    exactLegalRankedLoadouts: legalLoadoutCount,
                    expectedTtkSeconds: optimizedScore.timeToKillSeconds,
                    expectedTtkDamagePerSecond: optimizedScore.damagePerSecond,
                    fiveSecondAverageDps: optimizedWindowScore.damagePerSecond,
                    fiveSecondDamage: optimizedWindowScore.damageInWindow,
                }));
            }
        }
    });
});

describe("Acid Shells bounded Burst group scoring", () => {

    it("matches four seeded randomized two-slot R0–R2 owned-rank winners", { timeout: 120_000, tags: ["exhaustive"] }, () => {
        let seed = 20261172;
        const random = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 0x1_0000_0000;
        };
        const shuffled = <T,>(items: T[]): T[] => {
            const result = [...items];
            for (let index = result.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(random() * (index + 1));
                [result[index], result[swapIndex]] = [result[swapIndex]!, result[index]!];
            }
            return result;
        };
        const scenarios = [
            { faction: "Grineer", neighborCount: 1, averageDistance: 0.3, steelPath: false },
            { faction: "Corpus", neighborCount: 2, averageDistance: 1.1, steelPath: true },
            { faction: "Infested", neighborCount: 3, averageDistance: 2.0, steelPath: false },
            { faction: "Grineer", neighborCount: 4, averageDistance: 2.4, steelPath: true },
        ] as const;

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const sobek = getWeaponCatalog().find((weapon) => weapon.name === "Sobek")!;
            const normalAttack = withSelectedAttack(sobek, sobek.attacks.findIndex((attack) => attack.name === "Normal Attack"));
            const acidShells = getModsForWeapon(normalAttack).find((mod) => mod.name === "Acid Shells")!;
            const baseStats = calculateBuild(normalAttack, [], scenario.faction).modded;
            const expectedDirectHit = Object.values(baseStats.damageBreakdown).reduce((total, amount) => total + amount, 0) *
                baseStats.damageWeightedMultishot * avgHitDamageMultiplier(baseStats.critChance, baseStats.critMultiplier);
            const healthBeforeSteelPath = expectedDirectHit * (scenario.steelPath ? 0.18 + random() * 0.12 : 0.45 + random() * 0.3);
            const targetProfileOverride = {
                health: healthBeforeSteelPath * (scenario.steelPath ? 2.5 : 1),
                shields: 0,
                overguard: 0,
                armor: 0,
                nearbyAcidShellsEnemyCount: scenario.neighborCount,
                nearbyAcidShellsAverageDistanceMeters: scenario.averageDistance,
                acidShellsMaxHealthBeforeSteelPath: healthBeforeSteelPath,
                isSteelPathTarget: scenario.steelPath,
            };
            const scoringContext = {
                selectedWeaponName: normalAttack.name,
                selectedAttackName: normalAttack.selectedAttackName,
                selectedAttackTrigger: normalAttack.trigger,
                selectedAttackIsAreaDamage: normalAttack.selectedAttackIsAreaDamage,
                targetFaction: scenario.faction,
                targetHasOverguard: false,
                targetHasShields: false,
                selectedAcidShellsEnemyCount: scenario.neighborCount,
                selectedAcidShellsAverageDistanceMeters: scenario.averageDistance,
                selectedTargetIsSteelPath: scenario.steelPath,
                selectedGoal: "burst",
            };
            const fullyModeledPool = [...new Map(
                filterBuilderExpertVariants(getModsForWeapon(normalAttack))
                    .filter((mod) => mod.uniqueName !== acidShells.uniqueName && mod.isPveEligible !== false &&
                        mod.hasDamageEffect && !mod.isAura && mod.fusionLimit > 0)
                    .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
                        getUnmodeledDamageEffectLines(mod, rank, scoringContext).length === 0 &&
                        getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length === 0
                    ))
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const otherMods: ModEntry[] = [];
            for (const mod of shuffled(fullyModeledPool)) {
                if (otherMods.some((selected) => selected.incompatibilityGroup === mod.incompatibilityGroup)) continue;
                otherMods.push(mod);
                if (otherMods.length === 2) break;
            }
            const candidates = [acidShells, ...otherMods];
            expect(candidates.length, `seed ${scenarioIndex} candidate pool`).toBe(3);

            const ownedRankCountsByUniqueName: Record<string, Record<string, number>> = {};
            const allowedRanksByUniqueName = new Map<string, number[]>();
            for (const mod of candidates) {
                const possibleRanks = Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank);
                const ownedRanks = possibleRanks.filter(() => random() < 0.7);
                if (ownedRanks.length === 0) ownedRanks.push(possibleRanks[Math.floor(random() * possibleRanks.length)]!);
                ownedRankCountsByUniqueName[mod.uniqueName] = Object.fromEntries(ownedRanks.map((rank) => [String(rank), 1]));
                const optimizerRanks = ownedRanks.filter((rank) => mod.name === "Acid Shells"
                    ? scenario.averageDistance < (mod.effectsByRank[rank]?.acidShellsRadiusMeters ?? 0)
                    : getUnmodeledDamageEffectLines(mod, rank, scoringContext).length === 0);
                allowedRanksByUniqueName.set(mod.uniqueName, optimizerRanks);
            }
            const slotCount = 2;
            const slotPolarities = Array.from({ length: slotCount }, (_, index) => normalAttack.polarities[index] ?? "");
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: normalAttack.canOverLevel,
            };
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            let legalRankedLoadoutCount = 0;
            let bestScore = 0;
            const scoreEffects = (effects: (ModEffect | null)[]) => debugScoreBuild(
                normalAttack,
                effects,
                "burst",
                scenario.faction,
                null,
                targetProfileOverride,
            );
            const scoreRanks = (ordered: ModEntry[], ranks: number[], index: number) => {
                if (index < ordered.length) {
                    const options = allowedRanksByUniqueName.get(ordered[index]!.uniqueName) ?? [];
                    for (const rank of options) {
                        ranks[index] = rank;
                        scoreRanks(ordered, ranks, index + 1);
                    }
                    return;
                }
                const placement = assignModsToSlots(ordered, ranks, slotPolarities, slotCount, true, 0);
                if (placement.slotMods.filter(Boolean).length !== ordered.length) return;
                const capacity = computeCapacity(
                    capacityConfig,
                    placement.resultPolarities.map((polarity) => ({ polarity })),
                    placement.slotMods,
                    placement.slotRanks,
                );
                if (capacity.overCapacity) return;
                legalRankedLoadoutCount++;
                const effects = placement.slotMods.map((mod, slotIndex) => {
                    if (!mod) return null;
                    const rank = placement.slotRanks[slotIndex] ?? mod.fusionLimit;
                    return mod.effectsByRank[rank] ?? mod.effect;
                });
                bestScore = Math.max(bestScore, scoreEffects(effects));
            };
            const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
                scoreRanks(ordered, Array(ordered.length).fill(0), 0);
                if (ordered.length >= slotCount) return;
                for (let index = 0; index < remaining.length; index++) {
                    const candidate = remaining[index]!;
                    if (ordered.some((mod) => mod.uniqueName === candidate.uniqueName ||
                        (candidate.incompatibilityGroup && mod.incompatibilityGroup === candidate.incompatibilityGroup))) continue;
                    enumerate([...remaining.slice(0, index), ...remaining.slice(index + 1)], [...ordered, candidate]);
                }
            };
            enumerate(candidates, []);
            expect(legalRankedLoadoutCount, `seed ${scenarioIndex} legal ranked loadouts`).toBeGreaterThan(10);

            const optimized = optimizeBuild(normalAttack, candidates, "burst", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: false,
                allowNonMaxRank: true,
                ownedModUniqueNames,
                ownedModRankCountsByUniqueName: ownedRankCountsByUniqueName,
                optimizeExilus: false,
                optimizeArcane: false,
            });
            const optimizedEffects = optimized.slots.map((mod, slotIndex) => {
                if (!mod) return null;
                const rank = optimized.slotRanks[slotIndex] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            expect(optimized.capacityValid, `seed ${scenarioIndex} capacity`).toBe(true);
            expect(
                scoreEffects(optimizedEffects),
                `seed ${scenarioIndex} sampled-pool winner; optimized=${optimized.slots.map((mod, index) =>
                    mod ? `${mod.name}@R${optimized.slotRanks[index]}` : "empty").join(", ")}; allowed=${JSON.stringify(Object.fromEntries(allowedRanksByUniqueName))}; candidates=${candidates.map((mod) => mod.name).join(", ")}`,
            ).toBeCloseTo(bestScore, 8);
        }
    });
});
