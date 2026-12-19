import { describe, expect, it } from "vitest";
import { getArcanesForWeapon } from "../../catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "../arcaneEffects";
import { buildIncarnonCandidateConfigs, getIncarnonRecordForWeapon, resolveIncarnonState, selectIncarnonSearchShortlist } from "../../catalog/incarnonCatalog";
import { filterBuilderExpertVariants, getModsForWeapon, getUnmodeledDamageEffectLines, type ModEffect, type ModEntry } from "../../catalog/modCatalog";
import { getUnmodeledScoringEffectLines } from "../../catalog/modEffectUtils";
import { getWeaponCatalog, withSelectedAttack } from "../../catalog/weaponCatalog";
import { assignModsToSlots, debugScoreBuild, debugScoreExpectedEncounter, optimizeBuild, rankExpectedEncounter, scoreOptimizerResultForConfiguration } from "../buildOptimizer";
import { computeCapacity, countPolarityChanges } from "../capacityCalc";
import { type ConditionalState } from "../damageCalc";
import { expectTtkCloseTo, getElementOrderSensitiveModNames, keepsCanonicalElementOrder, optimizeCatalogWindowFixture, expectStrictWindowRescore } from "./buildOptimizerTestHelpers";

describe("Tennokai Cycle DPS objective", () => {

    it("matches seeded four-slot R0–R2 exact Tennokai winners with Relentless Combination", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Broken War", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
            { weapon: "Gram Prime", faction: "Corpus", target: { health: 250_000, shields: 250_000, overguard: 0, armor: 0 } },
            { weapon: "Lesion", faction: "Infested", target: { health: 250_000, shields: 0, overguard: 0, armor: 0 } },
            { weapon: "Nikana Prime", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
        ];
        let seed = 20261164;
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
                    weapon!.polarities.slice(0, 4),
                    4,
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
                if (selected.length >= 4) return;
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

            const optimized = optimizeBuild(weapon!, sampledMods, "tennokaiDps", 4, {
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

    it("selects the audited locally stable Braton Prime multishot build for the fixed window", { timeout: 600000, tags: ["exhaustive"] }, () => {
        const { result, weapon } = optimizeCatalogWindowFixture("Braton Prime", "Normal Attack");

        expect(result.capacityValid).toBe(true);
        // The armor cap changes the winning build's score. Keep the audited
        // quality floor while allowing equivalent legal slot arrangements.
        expect(result.windowDpsScore).toBeGreaterThanOrEqual(74_861.89781072951 - 1e-6);
        expectStrictWindowRescore(result, weapon, "Grineer", {
            health: 2_000_000, shields: 0, overguard: 0, armor: 3_000,
        });
    });


    it("finds the fixed-window damage ceiling for Acceltra Prime on mixed Corpus pools", { timeout: 900_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000, shields: 500_000, overguard: 500_000, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Acceltra Prime",
            "Rocket Explosion",
            "Corpus",
            target,
        );

        expect(result.capacityValid).toBe(true);
        // The starting pools total 3,000,000 damage, so 600,000 DPS is the
        // exact upper bound for a five-second single-target window.
        expect(result.windowDpsScore).toBeCloseTo(600_000, 6);
        expect(result.encounterTimeToKillSeconds).toBeLessThan(5);
        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("returns a strict-window score for a baseline Laetum build", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000, shields: 0, overguard: 0, armor: 3_000 };
        const { result, weapon } = optimizeCatalogWindowFixture("Laetum", "Normal Attack");

        expectStrictWindowRescore(result, weapon, "Grineer", target);
    });


    it("keeps the extra Overguard pair-candidate family available to first-round refinement", { timeout: 180_000, tags: ["exhaustive"] }, () => {
        const overguardTarget = { health: 2_000_000_000, shields: 0, overguard: 1_000_000, armor: 3_000 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Helstrum",
            "Explosion",
            "Orokin",
            overguardTarget,
        );

        expect(result.capacityValid).toBe(true);
        expect(result.windowDpsScore).toBeGreaterThan(974.694229855026);
        expectStrictWindowRescore(result, weapon, "Orokin", overguardTarget);
    });
});

describe("build optimizer scoring", () => {

    it("optimizes Laetum mixed-defense Expected TTK with discrete pool scoring", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Laetum");
        expect(weapon).toBeTruthy();
        const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Normal Attack");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const attack = weapon!.attacks[attackIndex]!;
        const target = { health: 2_000_000, shields: 500_000, overguard: 500_000, armor: 300 };
        const conditionalState = { mode: "realistic" as const };
        const candidates = filterBuilderExpertVariants(getModsForWeapon(weapon!));
        const result = optimizeBuild(weapon!, candidates, "timeToKill", 8, {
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
        expect(independentlyScored.timeToKillSeconds!).toBeLessThanOrEqual(4 + 1e-8);
    });


    it("keeps chained elemental and critical-status transitions in mixed-defense TTK", { timeout: 120000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Tenet Envoy");
        expect(weapon).toBeTruthy();
        const attackIndex = weapon!.attacks.findIndex((entry) => entry.name === "Rocket Explosion");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const attack = weapon!.attacks[attackIndex]!;
        const target = { health: 2_000_000, shields: 500_000, overguard: 500_000, armor: 300 };
        const conditionalState = { mode: "realistic" as const };
        const result = optimizeBuild(weapon!, filterBuilderExpertVariants(getModsForWeapon(weapon!)), "timeToKill", 8, {
            targetFaction: "Corpus",
            targetProfileOverride: target,
            conditionalState,
            capacityConfig: {
                weaponRank: weapon!.canOverLevel ? 40 : 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            },
            slotPolarities: weapon!.polarities,
            defaultSlotPolarities: weapon!.polarities,
            allowCatalyst: true,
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
        expect(independentlyScored.timeToKillSeconds!).toBeLessThanOrEqual(6.1705770450221955 + 1e-8);
    });


    it("scores alternate Incarnon paths with the finite Expected TTK objective", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            {
                weaponName: "Braton Prime",
                attackPattern: /incarnon form/i,
                candidateCount: 18,
                modNames: ["Serration", "Split Chamber", "Malignant Force", "Rime Rounds"],
                arcaneNames: ["Primary Bulwark", "Primary Overcharge"],
                energyContext: { warframeMaxEnergy: 1_000, warframeEnergyPercent: 100 },
            },
            {
                weaponName: "Torid",
                attackPattern: /incarnon form/i,
                candidateCount: 18,
                modNames: ["Serration", "Split Chamber", "Malignant Force", "Rime Rounds"],
                arcaneNames: [],
            },
            {
                weaponName: "Vasto Prime",
                attackPattern: /incarnon form/i,
                candidateCount: 18,
                modNames: ["Galvanized Diffusion", "Hornet Strike", "Pathogen Rounds", "Target Cracker"],
                arcaneNames: ["Secondary Merciless", "Secondary Deadhead"],
            },
            {
                weaponName: "Laetum",
                attackPattern: /incarnon form/i,
                candidateCount: 81,
                modNames: ["Hornet Strike", "Barrel Diffusion", "Pistol Pestilence", "Frostbite"],
                arcaneNames: [],
            },
            {
                weaponName: "Praedos",
                attackPattern: /^normal attack$/i,
                candidateCount: 81,
                modNames: ["Primed Pressure Point", "Blood Rush", "Organ Shatter", "Condition Overload"],
                arcaneNames: [],
            },
        ] as const;

        const targetFaction = "Grineer";
        const target = { health: 83818, shields: 0, overguard: 0, armor: 2700 };
        const conditionalState = { mode: "initial" as const };

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeTruthy();
            const selectedAttackIdx = weapon!.attacks.findIndex((attack) => scenario.attackPattern.test(attack.name));
            expect(selectedAttackIdx, scenario.weaponName).toBeGreaterThanOrEqual(0);
            const record = getIncarnonRecordForWeapon(weapon!);
            expect(record, scenario.weaponName).toBeTruthy();
            const incarnonCandidates = buildIncarnonCandidateConfigs(record!, {}, true);
            expect(incarnonCandidates, scenario.weaponName).toHaveLength(scenario.candidateCount);

            const candidates = scenario.modNames.map((name) => {
                const mod = filterBuilderExpertVariants(getModsForWeapon(weapon!)).find((entry) => entry.name === name);
                expect(mod, `${scenario.weaponName}: ${name}`).toBeTruthy();
                return mod!;
            });
            const arcaneCandidates = scenario.arcaneNames.map((name) => {
                const arcane = getArcanesForWeapon(weapon!).find((entry) => entry.name === name);
                expect(arcane, `${scenario.weaponName}: ${name}`).toBeTruthy();
                return arcane!;
            });
            const energyContext = "energyContext" in scenario ? scenario.energyContext : {};
            const slotPolarities = weapon!.polarities.slice(0, 3);
            const baseline = optimizeBuild(weapon!, candidates, "timeToKill", 3, {
                targetFaction,
                targetProfileOverride: target,
                capacityConfig: {
                    weaponRank: 30,
                    hasCatalyst: true,
                    masteryRank: 30,
                    canOverLevel: weapon!.canOverLevel,
                },
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: false,
                optimizeExilus: false,
                optimizeArcane: arcaneCandidates.length > 0,
                arcaneCandidates,
                warframeArmor: 1_500,
                ...energyContext,
                buildForAttack: weapon!.attacks[selectedAttackIdx],
                conditionalState,
            });
            expect(baseline.capacityValid, scenario.weaponName).toBe(true);

            const scored = incarnonCandidates.map((candidate) => {
                const state = resolveIncarnonState(weapon!, selectedAttackIdx, candidate);
                const score = scoreOptimizerResultForConfiguration({
                    weapon: state.weapon,
                    result: baseline,
                    goal: "timeToKill",
                    targetFaction,
                    selectedAttackIdx,
                    targetProfileOverride: target,
                    conditionalState,
                    preEquippedEffects: state.activeEffects,
                    warframeArmor: 1_500,
                    ...energyContext,
                    useFiniteEncounterResult: false,
                });
                const effects = [
                    ...state.activeEffects,
                    ...baseline.slots.map((mod, index) => {
                        if (!mod) return null;
                        const rank = baseline.slotRanks[index] ?? mod.fusionLimit;
                        return mod.effectsByRank[rank] ?? mod.effect;
                    }),
                ];
                const exact = debugScoreExpectedEncounter(
                    withSelectedAttack(state.weapon, selectedAttackIdx),
                    effects,
                    targetFaction,
                    target,
                    conditionalState,
                    baseline.arcane
                        ? getArcaneEffectAtRank(baseline.arcane, baseline.arcaneRank, 1_500, true, energyContext)
                        : null,
                );
                expect(score).toBe(rankExpectedEncounter(exact.timeToKillSeconds, exact.damagePerSecond));
                const signature = Object.entries(candidate.selectedOptionsByTier)
                    .sort(([left], [right]) => Number(left) - Number(right))
                    .map(([tier, option]) => `${tier}:${option}`)
                    .join("|");
                expect(Number.isFinite(score), `${scenario.weaponName}: ${signature}`).toBe(true);
                return { signature, score };
            });
            const exactBestScore = Math.max(...scored.map((entry) => entry.score));
            const selected = selectIncarnonSearchShortlist(scored, [], 3);
            expect(selected[0]?.score, scenario.weaponName).toBe(exactBestScore);
            if (scenario.weaponName === "Braton Prime") {
                expect(new Set(scored.map((entry) => entry.score)).size).toBeGreaterThan(1);
            }
        }
    });


    it("does not lose the selected objective when candidates or Forma options expand", { timeout: 60000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Braton Prime");
        expect(weapon).toBeTruthy();
        const compatible = getModsForWeapon(weapon!);
        const baseNames = new Set(["Serration", "Split Chamber", "Vital Sense", "Hellfire"]);
        const baseCandidates = compatible.filter((mod) => baseNames.has(mod.name) && !/\/Beginner\//i.test(mod.uniqueName));
        const addedMod = compatible.find((mod) => mod.name === "Point Strike" && !/\/Beginner\//i.test(mod.uniqueName));
        expect(baseCandidates).toHaveLength(baseNames.size);
        expect(addedMod).toBeTruthy();

        const capacityConfig = {
            weaponRank: 30,
            hasCatalyst: true,
            masteryRank: 22,
            canOverLevel: weapon!.canOverLevel,
        };
        const score = (result: ReturnType<typeof optimizeBuild>) => debugScoreBuild(
            weapon!,
            result.slots.map((mod, index) => {
                if (!mod) return null;
                const rank = result.slotRanks[index] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            }),
            "burst",
            "Grineer",
        );
        const commonOptions = {
            targetFaction: "Grineer",
            capacityConfig,
            slotPolarities: weapon!.polarities,
            defaultSlotPolarities: weapon!.polarities,
        };

        const withoutExtraChoice = optimizeBuild(weapon!, baseCandidates, "burst", 3, commonOptions);
        const withExtraChoice = optimizeBuild(weapon!, [...baseCandidates, addedMod!], "burst", 3, commonOptions);
        const withForma = optimizeBuild(weapon!, baseCandidates, "burst", 3, {
            ...commonOptions,
            allowForma: true,
            maxFormaCount: 3,
        });

        expect(withoutExtraChoice.capacityValid).toBe(true);
        expect(withExtraChoice.capacityValid).toBe(true);
        expect(withForma.capacityValid).toBe(true);
        expect(score(withExtraChoice)).toBeGreaterThanOrEqual(score(withoutExtraChoice) - 1e-8);
        expect(score(withForma)).toBeGreaterThanOrEqual(score(withoutExtraChoice) - 1e-8);
    });


    it("matches a seeded four-mod, three-slot ranked Expected TTK oracle with an empty Arcane slot", { timeout: 300000, tags: ["exhaustive"] }, () => {
        let seed = 20261126;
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
            { weaponName: "Lex Prime", faction: "Corpus", target: { health: 15_000, shields: 15_000, overguard: 0, armor: 0 }, mode: "realistic" as const, warframeArmor: 1_500, energyPercent: 75 },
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
            const candidates = shuffled(candidatePool).slice(0, 4);
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} candidate pool`).toBe(4);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(2, mod.fusionLimit)),
            ]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const capacityConfig = {
                weaponRank: 10,
                hasCatalyst: false,
                masteryRank: 10,
                canOverLevel: weapon!.canOverLevel,
            };
            const slotCount = 3;
            const slotPolarities = weapon!.polarities.slice(0, slotCount);
            const maxFormaCount = 1;
            const conditionalState: ConditionalState = { mode: scenario.mode };
            const energyContext = {
                warframeMaxEnergy: 1_000,
                warframeEnergyPercent: scenario.energyPercent,
            };
            const arcaneOptions = [{ arcane: null, rank: 0, effect: null }];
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
            let maximumLegalSlotCount = 0;
            let exactScoreCount = 0;
            const elementOrderSensitiveModNames = getElementOrderSensitiveModNames(
                candidates,
                ownedModMaxRankByUniqueName,
            );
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
                maximumLegalSlotCount = Math.max(maximumLegalSlotCount, ordered.length);
                const effects = placement.slotMods.map((mod, slotIndex) => {
                    if (!mod) return null;
                    const rank = placement.slotRanks[slotIndex] ?? mod.fusionLimit;
                    return mod.effectsByRank[rank] ?? mod.effect;
                });
                for (const option of arcaneOptions) {
                    exactScoreCount++;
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
                    // Preserve each candidate set, owned-rank choice, and elemental order.
                    // Non-element permutations share the same score and slot-assignment result.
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
            expect(maximumLegalSlotCount, `${scenario.weaponName} seed ${scenarioIndex} legal three-mod loadout`)
                .toBe(3);
            expect(exactScoreCount, `${scenario.weaponName} seed ${scenarioIndex} exact legal loadout scores`)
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
            expect(optimizedRank, `${scenario.weaponName} seed ${scenarioIndex} exact ranked three-slot TTK`)
                .toBeCloseTo(bestRank, 8);
            expectTtkCloseTo(
                optimizedScore.timeToKillSeconds,
                exhaustiveBest.timeToKillSeconds,
                `${scenario.weaponName} seed ${scenarioIndex} TTK`,
            );
            expect(optimizedScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} DPS`)
                .toBeCloseTo(exhaustiveBest.damagePerSecond, 8);
        }
    });

    it("matches seeded five-mod, five-slot R1-owned Expected TTK oracles across weapon classes", { timeout: 900_000, tags: ["exhaustive"] }, () => {
        let seed = 20261136;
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
            { weaponName: "Braton Prime", faction: "Grineer", target: { health: 70_000, shields: 0, overguard: 0, armor: 2_400 }, mode: "realistic" as const },
            { weaponName: "Lex Prime", faction: "Corpus", target: { health: 36_000, shields: 44_000, overguard: 0, armor: 0 }, mode: "initial" as const },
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
                    .filter((mod) => Array.from({ length: Math.min(3, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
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
                Math.min(1, mod.fusionLimit),
            ]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const capacityConfig = {
                weaponRank: 10,
                hasCatalyst: true,
                masteryRank: 10,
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
            expect(optimizedRank, `${scenario.weaponName} seed ${scenarioIndex} exact ranked five-slot TTK`)
                .toBeCloseTo(bestRank, 8);
            expect(optimizedScore.timeToKillSeconds, `${scenario.weaponName} seed ${scenarioIndex} TTK`)
                .toBe(exhaustiveBest.timeToKillSeconds);
            expect(optimizedScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} DPS`)
                .toBeCloseTo(exhaustiveBest.damagePerSecond, 8);
        }
    });


    it("matches seeded five-mod, five-slot mixed R1-R3-owned Expected TTK oracles across weapon classes", { timeout: 1_200_000, tags: ["exhaustive"] }, () => {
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
            { weaponName: "Braton Prime", faction: "Grineer", target: { health: 70_000, shields: 0, overguard: 0, armor: 2_400 }, mode: "realistic" as const },
            { weaponName: "Lex Prime", faction: "Corpus", target: { health: 36_000, shields: 44_000, overguard: 0, armor: 0 }, mode: "initial" as const },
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
                    .filter((mod) => mod.isPveEligible !== false && mod.hasDamageEffect && !mod.isAura && mod.fusionLimit >= 3)
                    .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => Array.from({ length: Math.min(3, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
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
            const sampledOwnedCaps = shuffled([1, 2, 3, 2, 3]);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod, index) => [
                mod.uniqueName,
                Math.min(sampledOwnedCaps[index], mod.fusionLimit),
            ]));
            expect(Object.values(ownedModMaxRankByUniqueName).sort((left, right) => left - right))
                .toEqual([1, 2, 2, 3, 3]);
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
});

describe("seeded Necrophagic Vigor Burst optimizer oracle", () => {
    it("matches exhaustive two-slot owned-rank winners across Hema targets and drain snapshots", { timeout: 120_000, tags: ["exhaustive"] }, () => {
        let seed = 20261176;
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
            { faction: "Grineer", health: 12_000, armor: 300, healthDrained: 360, rankCap: 2 },
            { faction: "Corpus", health: 48_000, armor: 0, healthDrained: 720, rankCap: 5 },
            { faction: "Infested", health: 180_000, armor: 1_200, healthDrained: 140, rankCap: 3 },
            { faction: "Corrupted", health: 72_000, armor: 500, healthDrained: 520, rankCap: 5 },
        ] as const;
        const baseHema = getWeaponCatalog().find((weapon) => weapon.name === "Hema")!;
        const attackIndex = baseHema.attacks.findIndex((attack) => attack.name === "Normal Attack");
        const hema = withSelectedAttack(baseHema, attackIndex);
        const necrophagicVigor = getModsForWeapon(hema).find((mod) => mod.name === "Necrophagic Vigor")!;

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const conditionalState: ConditionalState = {
                mode: "initial",
                necrophagicVigorHealthDrained: scenario.healthDrained,
            };
            const targetProfileOverride = {
                health: scenario.health,
                shields: 0,
                armor: scenario.armor,
                overguard: 0,
            };
            const scoringContext = {
                selectedWeaponName: hema.name,
                selectedAttackName: hema.selectedAttackName,
                selectedAttackTrigger: hema.trigger,
                selectedAttackIsAreaDamage: hema.selectedAttackIsAreaDamage,
                targetFaction: scenario.faction,
                selectedGoal: "burst",
                necrophagicVigorHealthDrained: scenario.healthDrained,
            };
            const ordinaryPool = [...new Map(
                filterBuilderExpertVariants(getModsForWeapon(hema))
                    .filter((mod) => mod.uniqueName !== necrophagicVigor.uniqueName && mod.isPveEligible !== false &&
                        mod.hasDamageEffect && !mod.isAura && mod.fusionLimit > 0)
                    .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => Array.from({ length: Math.min(scenario.rankCap, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
                        getUnmodeledDamageEffectLines(mod, rank, scoringContext).length === 0 &&
                        getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length === 0
                    ))
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const candidates = [necrophagicVigor, ...shuffled(ordinaryPool).slice(0, 2)];
            expect(candidates.length, `seed ${scenarioIndex} candidate pool`).toBe(3);

            const ownedModRankCountsByUniqueName: Record<string, Record<string, number>> = {};
            const ownedRanksByUniqueName = new Map<string, number[]>();
            for (const mod of candidates) {
                const possibleRanks = Array.from({ length: Math.min(scenario.rankCap, mod.fusionLimit) + 1 }, (_, rank) => rank);
                const ownedRanks = possibleRanks.filter(() => random() < 0.7);
                if (ownedRanks.length === 0) ownedRanks.push(possibleRanks[Math.floor(random() * possibleRanks.length)]!);
                ownedModRankCountsByUniqueName[mod.uniqueName] = Object.fromEntries(ownedRanks.map((rank) => [String(rank), 1]));
                ownedRanksByUniqueName.set(mod.uniqueName, ownedRanks);
            }

            const slotCount = 2;
            const slotPolarities = hema.polarities.slice(0, slotCount);
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: hema.canOverLevel,
            };
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const scoreEffects = (effects: (ModEffect | null)[]) => debugScoreBuild(
                hema,
                effects,
                "burst",
                scenario.faction,
                null,
                targetProfileOverride,
                conditionalState,
            );
            let bestScore = scoreEffects([]);
            let legalRankedLoadoutCount = 0;
            const scoreRanks = (ordered: ModEntry[], ranks: number[], index: number) => {
                if (index < ordered.length) {
                    const ownedRanks = ownedRanksByUniqueName.get(ordered[index]!.uniqueName) ?? [];
                    for (const rank of ownedRanks) {
                        ranks[index] = rank;
                        scoreRanks(ordered, ranks, index + 1);
                    }
                    return;
                }

                const placement = assignModsToSlots(ordered, ranks, slotPolarities, slotCount, false);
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
            const eligibleCandidates = scenario.healthDrained > 0
                ? candidates
                : candidates.filter((mod) => mod.uniqueName !== necrophagicVigor.uniqueName);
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
            enumerate(eligibleCandidates, []);
            expect(legalRankedLoadoutCount, `seed ${scenarioIndex} legal owned-rank loadouts`).toBeGreaterThan(0);

            const optimized = optimizeBuild(hema, candidates, "burst", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride,
                conditionalState,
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
            expect(optimized.capacityValid, `seed ${scenarioIndex} capacity`).toBe(true);
            for (const [slotIndex, mod] of optimized.slots.entries()) {
                if (!mod) continue;
                expect(ownedRanksByUniqueName.get(mod.uniqueName), `seed ${scenarioIndex} owned rank for ${mod.name}`)
                    .toContain(optimized.slotRanks[slotIndex]);
            }
            expect(scoreEffects(optimizedEffects), `seed ${scenarioIndex} exact sampled-pool winner`)
                .toBeCloseTo(bestScore, 8);
        }
    });
});
