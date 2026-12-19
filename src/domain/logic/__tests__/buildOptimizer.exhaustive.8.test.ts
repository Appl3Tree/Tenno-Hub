import { describe, expect, it } from "vitest";
import { filterBuilderExpertVariants, getModsForWeapon, getUnmodeledDamageEffectLines, type ModEffect, type ModEntry } from "../../catalog/modCatalog";
import { getUnmodeledScoringEffectLines } from "../../catalog/modEffectUtils";
import { getWeaponCatalog, withSelectedAttack } from "../../catalog/weaponCatalog";
import { assignModsToSlots, debugScoreBuild, debugScoreExpectedEncounter, optimizeBuild, rankExpectedEncounter, scoreOptimizerResultForConfiguration } from "../buildOptimizer";
import { computeCapacity, countPolarityChanges } from "../capacityCalc";
import { avgHitDamageMultiplier, calculateBuild, type ConditionalState } from "../damageCalc";
import { getElementOrderSensitiveModNames, keepsCanonicalElementOrder, optimizeCatalogWindowFixture, expectStrictWindowRescore } from "./buildOptimizerTestHelpers";

describe("mixed-defense elemental pair refinement", () => {

    it("recovers a coordinated primary and combined element replacement", { timeout: 360_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Gram Prime")!;
        const result = optimizeBuild(weapon, null, "windowDps", 8, {
            targetFaction: "Corpus",
            targetProfileOverride: { description: "Mixed Corpus", health: 2e9, shields: 5e5, overguard: 5e5, armor: 300 },
            conditionalState: { mode: "realistic" },
            capacityConfig: { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false },
            slotPolarities: weapon.polarities, defaultSlotPolarities: weapon.polarities,
            allowCatalyst: true, allowForma: true, maxFormaCount: 3,
        });
        expect(result.capacityValid).toBe(true);
        expect(result.windowDpsScore).toBeGreaterThanOrEqual(59_862.38);
    });
});

describe("Tennokai Cycle DPS objective", () => {

    it("matches seeded two-slot R0–R2 Tennokai winners with successful block events", { timeout: 60_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Broken War", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
            { weapon: "Gram Prime", faction: "Corpus", target: { health: 250_000, shields: 250_000, overguard: 0, armor: 0 } },
            { weapon: "Lesion", faction: "Infested", target: { health: 250_000, shields: 0, overguard: 0, armor: 0 } },
            { weapon: "Nikana Prime", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
        ];
        let seed = 20261169;
        const random = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 0x1_0000_0000;
        };
        const candidateNames = ["Quickening", "True Punishment", "Organ Shatter", "Fury"];
        const capacityConfig = { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false };

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((candidate) => candidate.name === scenario.weapon);
            expect(weapon, scenario.weapon).toBeDefined();
            const available = getModsForWeapon(weapon!);
            const byName = (name: string) => available.find((mod) => mod.name === name);
            const tennokaiEnabler = byName("Master's Edge");
            const guardianDerision = byName("Guardian Derision");
            expect(tennokaiEnabler, `${scenario.weapon} Master's Edge`).toBeDefined();
            expect(guardianDerision, `${scenario.weapon} Guardian Derision`).toBeDefined();
            const shuffled = candidateNames.map(byName).filter((mod): mod is ModEntry => mod !== undefined);
            for (let index = shuffled.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(random() * (index + 1));
                [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
            }
            const sampledMods = [tennokaiEnabler!, guardianDerision!, ...shuffled.slice(0, 3)];
            const ownedRankCaps = Object.fromEntries(sampledMods.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(2, mod.fusionLimit)),
            ]));
            const conditionalState: ConditionalState = {
                mode: "initial",
                tennokaiRegularHitsBetweenHeavy: 1 + Math.floor(random() * 20),
                tennokaiBlockedHitsBetweenHeavy: 1 + Math.floor(random() * 8),
            };
            const scoringContext = {
                selectedGoal: "tennokaiDps",
                selectedWeaponName: weapon!.name,
                selectedTennokaiBlockedHitsBetweenHeavy: conditionalState.tennokaiBlockedHitsBetweenHeavy,
            };
            const rankOptions = new Map(sampledMods.map((mod) => [
                mod.uniqueName,
                Array.from({ length: ownedRankCaps[mod.uniqueName] + 1 }, (_, rank) => rank).filter((rank) =>
                    getUnmodeledDamageEffectLines(mod, rank, scoringContext).every((line) =>
                        line.includes("does not change the score; its opportunity-window bonus is modeled.") ||
                        line.includes("Guardian Derision's blocking taunt changes enemy targeting"),
                    ),
                ),
            ]));
            const exactScores: number[] = [];
            const visit = (nextIndex: number, selected: Array<{ mod: ModEntry; rank: number }>) => {
                exactScores.push(debugScoreBuild(
                    weapon!,
                    selected.map(({ mod, rank }) => mod.effectsByRank[rank] ?? mod.effect),
                    "tennokaiDps",
                    scenario.faction,
                    null,
                    scenario.target,
                    conditionalState,
                ));
                if (selected.length >= 2) return;
                for (let index = nextIndex; index < sampledMods.length; index++) {
                    const mod = sampledMods[index];
                    if (selected.some((entry) => entry.mod.incompatibilityGroup === mod.incompatibilityGroup)) continue;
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
            expect(exactScores.length, `${scenario.weapon} exact pool size`).toBeGreaterThan(20);
            expect(optimized.capacityValid, `${scenario.weapon} capacity`).toBe(true);
            expect(optimizerScore, `${scenario.weapon} sampled-pool winner`).toBeCloseTo(Math.max(...exactScores), 7);
        }
    });


    it("matches seeded five-slot R0–R2 exact Tennokai winners across four melee targets", { timeout: 480_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Broken War", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
            { weapon: "Gram Prime", faction: "Corpus", target: { health: 250_000, shields: 250_000, overguard: 0, armor: 0 } },
            { weapon: "Lesion", faction: "Infested", target: { health: 250_000, shields: 0, overguard: 0, armor: 0 } },
            { weapon: "Nikana Prime", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
        ];
        let seed = 20261165;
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
            const relentless = byName("Relentless Combination");
            expect(mastersEdge, `${scenario.weapon} Master's Edge`).toBeDefined();
            expect(relentless, `${scenario.weapon} Relentless Combination`).toBeDefined();
            const shuffled = candidateNames.map(byName).filter((mod): mod is ModEntry => mod !== undefined);
            for (let index = shuffled.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(random() * (index + 1));
                [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
            }
            const sampledMods = [mastersEdge!, relentless!, ...shuffled.slice(0, 3)];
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
                const placement = assignModsToSlots(
                    selected.map(({ mod }) => mod),
                    selected.map(({ rank }) => rank),
                    weapon!.polarities.slice(0, 5),
                    5,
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
                if (selected.length >= 5) return;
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

            const optimized = optimizeBuild(weapon!, sampledMods, "tennokaiDps", 5, {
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

            expect(exactScores.length, `${scenario.weapon} exact pool size`).toBeGreaterThan(100);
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

    it("returns an exact strict-window score at the configured attack distance", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 1_000_000, overguard: 0, armor: 300 };
        const state = { mode: "realistic" as const, targetDistanceMeters: 250, attackFalloffDistanceMeters: 250 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Mausolon (Archwing)",
            "Auto",
            "Corpus",
            target,
            state,
        );

        expectStrictWindowRescore(result, weapon, "Corpus", target, state);
    });


    it("returns a strict-window score for a magnetic shield target pool", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 1_000_000, overguard: 0, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Kuva Ogris",
            "Rocket Explosion",
            "Corpus",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("returns strict-window scores for Overguard target pools", { timeout: 900_000, tags: ["exhaustive"] }, () => {
        const overguardTarget = { health: 2_000_000_000, shields: 0, overguard: 1_000_000, armor: 3_000 };

        const { result: laetum, weapon: laetumWeapon } = optimizeCatalogWindowFixture(
            "Laetum",
            "Normal Attack",
            "Orokin",
            overguardTarget,
        );
        expectStrictWindowRescore(laetum, laetumWeapon, "Orokin", overguardTarget);

        const { result: soma, weapon: somaWeapon } = optimizeCatalogWindowFixture(
            "Soma Prime",
            "Fully Spooled",
            "Orokin",
            overguardTarget,
        );
        expectStrictWindowRescore(soma, somaWeapon, "Orokin", overguardTarget);

        const { result: ogris, weapon: ogrisWeapon } = optimizeCatalogWindowFixture(
            "Kuva Ogris",
            "Rocket Explosion",
            "Orokin",
            overguardTarget,
        );
        expectStrictWindowRescore(ogris, ogrisWeapon, "Orokin", overguardTarget);
    });
});

describe("build optimizer scoring", () => {

    it("matches seeded Vile Discharge optimizer winners across four target strata", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { faction: "Grineer", target: { health: 100_000, shields: 0, overguard: 0, armor: 3_000 } },
            { faction: "Corpus", target: { health: 100_000, shields: 50_000, overguard: 0, armor: 0 } },
            { faction: "Infested", target: { health: 120_000, shields: 0, overguard: 0, armor: 0 } },
            { faction: "Orokin", target: { health: 100_000, shields: 20_000, overguard: 0, armor: 1_000 } },
        ];
        let seed = 20261166;
        const random = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 0x1_0000_0000;
        };
        const baseWeapon = getWeaponCatalog().find((weapon) => weapon.name === "Embolist");
        expect(baseWeapon).toBeDefined();
        const attackIndex = baseWeapon!.attacks.findIndex((attack) => attack.name === "Normal Attack");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const weapon = withSelectedAttack(baseWeapon!, attackIndex);
        const available = getModsForWeapon(weapon);
        const byName = (name: string) => available.find((mod) => mod.name === name);
        const vileDischarge = byName("Vile Discharge");
        expect(vileDischarge).toBeDefined();
        const candidateNames = [
            "Hornet Strike",
            "Barrel Diffusion",
            "Lethal Torrent",
            "Pistol Pestilence",
            "Pistol Gambit",
            "Target Cracker",
            "Jolt",
            "Pistol Elementalist",
        ];
        const randomCandidates = candidateNames.map(byName).filter((mod): mod is ModEntry => mod !== undefined);
        const scoringContext = {
            selectedGoal: "vileDischargeDps",
            selectedWeaponName: "Embolist",
            selectedAttackName: "Normal Attack",
        };
        const conditionalState: ConditionalState = { mode: "initial" };

        for (const scenario of scenarios) {
            const shuffled = [...randomCandidates];
            for (let index = shuffled.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(random() * (index + 1));
                [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
            }
            const nearbyEnemyCount = Math.floor(random() * 3);
            const nearbyGasOuterEnemyCount = Math.floor(random() * 3);
            const targetProfileOverride = {
                ...scenario.target,
                nearbyEnemyCount,
                nearbyGasOuterEnemyCount,
            };
            const sampledMods = [vileDischarge!, ...shuffled.slice(0, 3)];
            const ownedRankCaps = Object.fromEntries(sampledMods.map((mod) => [mod.uniqueName, Math.floor(random() * 2)]));
            const rankOptions = new Map(sampledMods.map((mod) => [
                mod.uniqueName,
                Array.from({ length: ownedRankCaps[mod.uniqueName] + 1 }, (_, rank) => rank).filter((rank) =>
                    getUnmodeledDamageEffectLines(mod, rank, scoringContext).length === 0,
                ),
            ]));
            const exactScores: number[] = [];
            const visit = (nextIndex: number, selected: Array<{ mod: ModEntry; rank: number }>) => {
                if (selected.some(({ mod }) => mod.uniqueName === vileDischarge!.uniqueName)) {
                    exactScores.push(debugScoreBuild(
                        weapon,
                        selected.map(({ mod, rank }) => mod.effectsByRank[rank] ?? mod.effect),
                        "vileDischargeDps",
                        scenario.faction,
                        null,
                        targetProfileOverride,
                        conditionalState,
                    ));
                }
                if (selected.length >= 2) return;
                for (let index = nextIndex; index < sampledMods.length; index++) {
                    const mod = sampledMods[index];
                    if (selected.some((entry) => entry.mod.incompatibilityGroup === mod.incompatibilityGroup)) continue;
                    for (const rank of rankOptions.get(mod.uniqueName) ?? []) {
                        visit(index + 1, [...selected, { mod, rank }]);
                    }
                }
            };
            visit(0, []);

            const optimized = optimizeBuild(weapon, sampledMods, "vileDischargeDps", 2, {
                targetFaction: scenario.faction,
                targetProfileOverride,
                conditionalState,
                allowNonMaxRank: true,
                ownedModMaxRankByUniqueName: ownedRankCaps,
                allowForma: false,
                capacityConfig: { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false },
            });
            const optimizerScore = scoreOptimizerResultForConfiguration({
                weapon,
                result: optimized,
                goal: "vileDischargeDps",
                targetFaction: scenario.faction,
                selectedAttackIdx: attackIndex,
                targetProfileOverride,
                conditionalState,
            });
            expect(exactScores.length, `${scenario.faction} exact pool size`).toBeGreaterThan(1);
            expect(optimized.capacityValid, `${scenario.faction} capacity`).toBe(true);
            expect(optimized.slots.some((mod) => mod?.uniqueName === vileDischarge!.uniqueName), `${scenario.faction} enabler`).toBe(true);
            expect(optimizerScore, `${scenario.faction} sampled-pool winner`).toBeCloseTo(Math.max(...exactScores), 7);
        }
    });


    it("retains a competitive multi-element build in mixed-defense Expected TTK", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Broken War");
        expect(weapon).toBeTruthy();
        const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Normal Attack");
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
        expect(independentlyScored.timeToKillSeconds!).toBeLessThanOrEqual(28 + 1e-8);
    });


    it("matches seeded Cedo and Broken War five-mod, five-slot R1-R2-owned Expected TTK oracles", { timeout: 900000, tags: ["exhaustive"] }, () => {
        let seed = 20261155;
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
            { weaponName: "Cedo", faction: "Grineer", target: { health: 140_000, shields: 0, overguard: 0, armor: 1_800 }, mode: "realistic" as const },
            { weaponName: "Broken War", faction: "Infested", target: { health: 95_000, shields: 0, overguard: 0, armor: 300 }, mode: "fullyStacked" as const },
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
                    .filter((mod) => Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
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
                if (candidates.length === 5) break;
            }
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} compatible candidate pool`).toBe(5);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                Math.min(2, mod.fusionLimit),
            ]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            const slotCount = 5;
            const slotPolarities = weapon!.polarities.slice(0, slotCount);
            const maxFormaCount = scenarioIndex % 2;
            const conditionalState: ConditionalState = { mode: scenario.mode };
            const score = (effects: (ModEffect | null)[]) =>
                debugScoreExpectedEncounter(
                    scoringWeapon,
                    effects,
                    scenario.faction,
                    scenario.target,
                    conditionalState,
                    null,
                );
            let exhaustiveBest = score([]);
            let bestRank = rankExpectedEncounter(exhaustiveBest.timeToKillSeconds, exhaustiveBest.damagePerSecond);
            let legalRankedLoadoutCount = 0;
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

                const placement = assignModsToSlots(ordered, ranks, slotPolarities, slotCount, true, maxFormaCount);
                if (placement.slotMods.filter(Boolean).length !== ordered.length) return;
                const capacity = computeCapacity(
                    capacityConfig,
                    placement.resultPolarities.map((polarity) => ({ polarity })),
                    placement.slotMods,
                    placement.slotRanks,
                );
                if (capacity.overCapacity) return;

                legalRankedLoadoutCount++;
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
            };
            const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
                scoreRanks(ordered, Array(ordered.length).fill(0), 0);
                if (ordered.length >= slotCount) return;
                for (let index = 0; index < remaining.length; index++) {
                    const candidate = remaining[index];
                    // Preserve every candidate set, owned-rank choice, and elemental-mod order.
                    // Only permutations of order-independent mods share a score and placement outcome.
                    if (!keepsCanonicalElementOrder(
                        ordered,
                        candidate,
                        getElementOrderSensitiveModNames(candidates, ownedModMaxRankByUniqueName),
                    )) continue;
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
            expect(legalRankedLoadoutCount, `${scenario.weaponName} seed ${scenarioIndex} legal ranked loadouts`)
                .toBeGreaterThan(0);
            expect(maximumLegalSlotCount, `${scenario.weaponName} seed ${scenarioIndex} five-slot loadout`)
                .toBe(5);
            expect(exactScoreCount, `${scenario.weaponName} seed ${scenarioIndex} exact legal ranked scores`)
                .toBe(legalRankedLoadoutCount);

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

            expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} capacity`).toBe(true);
            expect(formaUsed, `${scenario.weaponName} seed ${scenarioIndex} Forma budget`).toBeLessThanOrEqual(maxFormaCount);
            for (const [slotIndex, mod] of result.slots.entries()) {
                if (!mod) continue;
                expect(result.slotRanks[slotIndex], `${scenario.weaponName} seed ${scenarioIndex} owned rank`)
                    .toBeLessThanOrEqual(ownedModMaxRankByUniqueName[mod.uniqueName]);
            }
            expect(optimizedRank, `${scenario.weaponName} seed ${scenarioIndex} exact ranked five-slot TTK`)
                .toBeCloseTo(bestRank, 8);
            expect(optimizedScore.timeToKillSeconds, `${scenario.weaponName} seed ${scenarioIndex} TTK`)
                .toBe(exhaustiveBest.timeToKillSeconds);
            expect(optimizedScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} DPS`)
                .toBeCloseTo(exhaustiveBest.damagePerSecond, 8);
        }
    });


    it("matches a seeded six-mod, four-slot max-rank Expected TTK oracle across weapon classes", { timeout: 1200000, tags: ["exhaustive"] }, () => {
        let seed = 20261129;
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
            { weaponName: "Braton Prime", faction: "Grineer", target: { health: 82_000, shields: 0, overguard: 0, armor: 2_700 }, mode: "realistic" as const },
            { weaponName: "Lex Prime", faction: "Corpus", target: { health: 42_000, shields: 58_000, overguard: 0, armor: 0 }, mode: "initial" as const },
            { weaponName: "Cedo", faction: "Grineer", target: { health: 155_000, shields: 0, overguard: 0, armor: 2_100 }, mode: "realistic" as const },
            { weaponName: "Broken War", faction: "Infested", target: { health: 108_000, shields: 0, overguard: 0, armor: 300 }, mode: "fullyStacked" as const },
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
                    .filter((mod) => Array.from({ length: mod.fusionLimit + 1 }, (_, rank) => rank).every((rank) =>
                        getUnmodeledDamageEffectLines(mod, rank).length === 0 &&
                        getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length === 0
                    ))
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const candidates = shuffled(candidatePool).slice(0, 6);
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} candidate pool`).toBe(6);

            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            const slotCount = 4;
            const slotPolarities = weapon!.polarities.slice(0, slotCount);
            const maxFormaCount = scenarioIndex % 2;
            const conditionalState: ConditionalState = { mode: scenario.mode };
            const score = (effects: (ModEffect | null)[]) =>
                debugScoreExpectedEncounter(
                    scoringWeapon,
                    effects,
                    scenario.faction,
                    scenario.target,
                    conditionalState,
                    null,
                );
            let exhaustiveBest = score([]);
            let bestRank = rankExpectedEncounter(exhaustiveBest.timeToKillSeconds, exhaustiveBest.damagePerSecond);
            let legalLoadoutCount = 0;
            let maximumLegalSlotCount = 0;
            let exactScoreCount = 0;
            const scoreLoadout = (ordered: ModEntry[]) => {
                const placement = assignModsToSlots(
                    ordered,
                    ordered.map((mod) => mod.fusionLimit),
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
                const candidateRank = rankExpectedEncounter(
                    candidate.timeToKillSeconds,
                    candidate.damagePerSecond,
                );
                if (candidateRank > bestRank) {
                    exhaustiveBest = candidate;
                    bestRank = candidateRank;
                }
            };
            const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
                scoreLoadout(ordered);
                if (ordered.length >= slotCount) return;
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
            expect(legalLoadoutCount, `${scenario.weaponName} seed ${scenarioIndex} legal loadouts`)
                .toBeGreaterThan(0);
            expect(maximumLegalSlotCount, `${scenario.weaponName} seed ${scenarioIndex} four-mod loadout`)
                .toBe(4);
            expect(exactScoreCount, `${scenario.weaponName} seed ${scenarioIndex} exact scores`)
                .toBe(legalLoadoutCount);

            const result = optimizeBuild(weapon!, candidates, "timeToKill", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride: scenario.target,
                conditionalState,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: maxFormaCount > 0,
                maxFormaCount,
                allowNonMaxRank: false,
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
            const optimizedRank = rankExpectedEncounter(
                optimizedScore.timeToKillSeconds,
                optimizedScore.damagePerSecond,
            );
            const formaUsed = countPolarityChanges(slotPolarities, result.slotPolarities.slice(0, slotCount));

            expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} capacity`).toBe(true);
            expect(formaUsed, `${scenario.weaponName} seed ${scenarioIndex} Forma budget`).toBeLessThanOrEqual(maxFormaCount);
            for (const [slotIndex, mod] of result.slots.entries()) {
                if (!mod) continue;
                expect(result.slotRanks[slotIndex], `${scenario.weaponName} seed ${scenarioIndex} max rank`)
                    .toBe(mod.fusionLimit);
            }
            expect(optimizedRank, `${scenario.weaponName} seed ${scenarioIndex} exact four-slot TTK`)
                .toBeCloseTo(bestRank, 8);
            expect(optimizedScore.timeToKillSeconds, `${scenario.weaponName} seed ${scenarioIndex} TTK`)
                .toBe(exhaustiveBest.timeToKillSeconds);
            expect(optimizedScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} DPS`)
                .toBeCloseTo(exhaustiveBest.damagePerSecond, 8);
        }
    });


    it("selects Vigilante Supplies for its modeled set bonus and skips other unscored Exilus utility", { timeout: 60_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find(w => w.name === "Acceltra Prime");
        expect(weapon).toBeTruthy();

        const result = optimizeBuild(weapon!, null, "scaling", 8, {
            targetFaction: "Grineer",
            capacityConfig: {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 22,
                canOverLevel: weapon!.canOverLevel,
            },
            slotPolarities: weapon!.polarities,
            defaultSlotPolarities: weapon!.polarities,
            allowCatalyst: true,
            allowForma: true,
            optimizeExilus: true,
            exilusPolarity: "",
            optimizeArcane: true,
            buildForAttack: weapon!.attacks[0],
        });

        expect(result.exilusMod?.name).toBe("Vigilante Supplies");
        expect(result.capacityValid).toBe(true);
    });
});

describe("seeded Combustion Beam group optimizer oracle", () => {
    it("matches exact two-slot R0–R2 owned-rank winners across Beam weapons and factions", { timeout: 120_000, tags: ["exhaustive"] }, () => {
        let seed = 20261173;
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
            { weaponName: "Amprex", faction: "Grineer" },
            { weaponName: "Ignis Wraith", faction: "Corpus" },
            { weaponName: "Tenet Flux Rifle", faction: "Infested" },
            { weaponName: "Glaxion Vandal", faction: "Corrupted" },
        ] as const;

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const weapon = getWeaponCatalog().find((candidate) => candidate.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeDefined();
            expect(weapon!.tags, `${scenario.weaponName} Beam tag`).toContain("BEAM");
            const normalAttack = withSelectedAttack(weapon!, weapon!.attacks.findIndex((attack) => attack.name === "Normal Attack"));
            expect(normalAttack.selectedAttackIsAreaDamage, `${scenario.weaponName} direct attack`).toBe(false);
            const compatibleMods = getModsForWeapon(normalAttack);
            const combustionBeam = compatibleMods.find((mod) => mod.name === "Combustion Beam");
            expect(combustionBeam, `${scenario.weaponName} Combustion Beam`).toBeDefined();

            const baseStats = calculateBuild(normalAttack, [], scenario.faction).modded;
            const expectedDirectHit = Object.values(baseStats.damageBreakdown).reduce((total, amount) => total + amount, 0) *
                baseStats.damageWeightedMultishot * avgHitDamageMultiplier(baseStats.critChance, baseStats.critMultiplier);
            const neighborCount = 1 + Math.floor(random() * 4);
            const averageDistance = 0.2 + random() * 2.4;
            const targetProfileOverride = {
                health: expectedDirectHit * (0.3 + random() * 0.45),
                shields: 0,
                overguard: 0,
                armor: 0,
                nearbyCombustionBeamEnemyCount: neighborCount,
                nearbyCombustionBeamAverageDistanceMeters: averageDistance,
            };
            const scoringContext = {
                selectedWeaponName: normalAttack.name,
                selectedAttackName: normalAttack.selectedAttackName,
                selectedAttackTrigger: normalAttack.trigger,
                selectedAttackIsAreaDamage: normalAttack.selectedAttackIsAreaDamage,
                selectedWeaponHasBeamCompatibility: true,
                targetFaction: scenario.faction,
                targetHasOverguard: false,
                targetHasShields: false,
                selectedCombustionBeamEnemyCount: neighborCount,
                selectedCombustionBeamAverageDistanceMeters: averageDistance,
                selectedGoal: "burst",
            };
            const fullyModeledPool = [...new Map(
                filterBuilderExpertVariants(compatibleMods)
                    .filter((mod) => mod.uniqueName !== combustionBeam!.uniqueName && mod.isPveEligible !== false &&
                        mod.hasDamageEffect && !mod.isAura && mod.fusionLimit > 0)
                    .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
                        getUnmodeledDamageEffectLines(mod, rank, scoringContext).length === 0 &&
                        getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect, scoringContext).length === 0
                    ))
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const otherMods: ModEntry[] = [];
            for (const mod of shuffled(fullyModeledPool)) {
                if (otherMods.some((selected) => selected.incompatibilityGroup && selected.incompatibilityGroup === mod.incompatibilityGroup)) continue;
                otherMods.push(mod);
                if (otherMods.length === 2) break;
            }
            const candidates = [combustionBeam!, ...otherMods];
            expect(candidates, `${scenario.weaponName} sampled candidate pool`).toHaveLength(3);

            const ownedModRankCountsByUniqueName: Record<string, Record<string, number>> = {};
            const allowedRanksByUniqueName = new Map<string, number[]>();
            for (const mod of candidates) {
                const possibleRanks = Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank);
                const ownedRanks = possibleRanks.filter(() => random() < 0.75);
                if (ownedRanks.length === 0) ownedRanks.push(possibleRanks[Math.floor(random() * possibleRanks.length)]!);
                ownedModRankCountsByUniqueName[mod.uniqueName] = Object.fromEntries(ownedRanks.map((rank) => [String(rank), 1]));
                allowedRanksByUniqueName.set(mod.uniqueName, ownedRanks);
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
                    for (const rank of allowedRanksByUniqueName.get(ordered[index]!.uniqueName) ?? []) {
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
            expect(legalRankedLoadoutCount, `${scenario.weaponName} seed ${scenarioIndex} legal rank assignments`).toBeGreaterThan(0);

            const optimized = optimizeBuild(normalAttack, candidates, "burst", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: false,
                allowNonMaxRank: true,
                ownedModUniqueNames,
                ownedModRankCountsByUniqueName,
                optimizeExilus: false,
                optimizeArcane: false,
            });
            const optimizedEffects = optimized.slots.map((mod, slotIndex) => {
                if (!mod) return null;
                const rank = optimized.slotRanks[slotIndex] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            expect(optimized.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} capacity`).toBe(true);
            for (const [slotIndex, mod] of optimized.slots.entries()) {
                if (!mod) continue;
                expect(allowedRanksByUniqueName.get(mod.uniqueName), `${scenario.weaponName} selected owned rank`)
                    .toContain(optimized.slotRanks[slotIndex]);
            }
            expect(scoreEffects(optimizedEffects), `${scenario.weaponName} seed ${scenarioIndex} exact sampled-pool score`)
                .toBeCloseTo(bestScore, 8);
        }
    });
});

describe("seeded Burst and Scaling optimizer oracles", () => {

    it("matches four randomized, rank-limited three-slot pools for both objectives", { timeout: 300000, tags: ["exhaustive"] }, () => {
        let seed = 20261156;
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
            { weaponName: "Braton Prime", faction: "Grineer", mode: "realistic" as const },
            { weaponName: "Lex Prime", faction: "Corpus", mode: "initial" as const },
            { weaponName: "Cedo", faction: "Grineer", mode: "realistic" as const },
            { weaponName: "Broken War", faction: "Infested", mode: "fullyStacked" as const },
        ];

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeTruthy();
            const attacks = weapon!.attacks.filter((attack) =>
                !attack.modelLimitation && !attack.autoSpoolTimingLimitation,
            );
            expect(attacks.length, `${scenario.weaponName} supported attacks`).toBeGreaterThan(0);
            const attack = attacks[Math.floor(random() * attacks.length)]!;
            const scoringWeapon = withSelectedAttack(weapon!, weapon!.attacks.indexOf(attack));
            const candidatePool = [...new Map(
                filterBuilderExpertVariants(getModsForWeapon(weapon!))
                    .filter((mod) => mod.isPveEligible !== false && mod.hasDamageEffect && !mod.isAura && mod.fusionLimit > 0)
                    .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
                        getUnmodeledDamageEffectLines(mod, rank).length === 0 &&
                        getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length === 0
                    ))
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const candidates = shuffled(candidatePool).slice(0, 4);
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} candidate pool`).toBe(4);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(2, mod.fusionLimit)),
            ]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            const slotCount = 3;
            const slotPolarities = weapon!.polarities.slice(0, slotCount);
            const maxFormaCount = scenarioIndex % 2;
            const conditionalState: ConditionalState = { mode: scenario.mode };
            const score = (goal: "burst" | "scaling", effects: (ModEffect | null)[]) =>
                debugScoreBuild(scoringWeapon, effects, goal, scenario.faction, null, undefined, conditionalState);
            const bestScores = {
                burst: score("burst", []),
                scaling: score("scaling", []),
            };
            let legalRankedLoadoutCount = 0;
            let maximumLegalSlotCount = 0;
            const scoreRanks = (ordered: ModEntry[], ranks: number[], index: number) => {
                if (index < ordered.length) {
                    const maxRank = ownedModMaxRankByUniqueName[ordered[index].uniqueName];
                    for (let rank = 0; rank <= maxRank; rank++) {
                        ranks[index] = rank;
                        scoreRanks(ordered, ranks, index + 1);
                    }
                    return;
                }

                const placement = assignModsToSlots(ordered, ranks, slotPolarities, slotCount, true, maxFormaCount);
                if (placement.slotMods.filter(Boolean).length !== ordered.length) return;
                const capacity = computeCapacity(
                    capacityConfig,
                    placement.resultPolarities.map((polarity) => ({ polarity })),
                    placement.slotMods,
                    placement.slotRanks,
                );
                if (capacity.overCapacity) return;

                legalRankedLoadoutCount++;
                maximumLegalSlotCount = Math.max(maximumLegalSlotCount, ordered.length);
                const effects = placement.slotMods.map((mod, slotIndex) => {
                    if (!mod) return null;
                    const rank = placement.slotRanks[slotIndex] ?? mod.fusionLimit;
                    return mod.effectsByRank[rank] ?? mod.effect;
                });
                bestScores.burst = Math.max(bestScores.burst, score("burst", effects));
                bestScores.scaling = Math.max(bestScores.scaling, score("scaling", effects));
            };
            const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
                scoreRanks(ordered, Array(ordered.length).fill(0), 0);
                if (ordered.length >= slotCount) return;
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
            expect(legalRankedLoadoutCount, `${scenario.weaponName} seed ${scenarioIndex} legal ranked loadouts`)
                .toBeGreaterThan(0);
            expect(maximumLegalSlotCount, `${scenario.weaponName} seed ${scenarioIndex} three-mod loadout`)
                .toBe(slotCount);

            for (const goal of ["burst", "scaling"] as const) {
                const result = optimizeBuild(weapon!, candidates, goal, slotCount, {
                    targetFaction: scenario.faction,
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
                const optimizedScore = score(goal, resultEffects);
                const formaUsed = countPolarityChanges(slotPolarities, result.slotPolarities.slice(0, slotCount));

                expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} ${goal} capacity`).toBe(true);
                expect(formaUsed, `${scenario.weaponName} seed ${scenarioIndex} ${goal} Forma budget`).toBeLessThanOrEqual(maxFormaCount);
                for (const [slotIndex, mod] of result.slots.entries()) {
                    if (!mod) continue;
                    expect(result.slotRanks[slotIndex], `${scenario.weaponName} seed ${scenarioIndex} ${goal} owned rank`)
                        .toBeLessThanOrEqual(ownedModMaxRankByUniqueName[mod.uniqueName]);
                }
                expect(optimizedScore, `${scenario.weaponName} seed ${scenarioIndex} exact ${goal} score`)
                    .toBeCloseTo(bestScores[goal], 8);
            }
        }
    });
});
