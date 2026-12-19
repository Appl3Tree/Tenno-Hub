import { describe, expect, it } from "vitest";
import { getArcanesForWeapon } from "../../catalog/arcaneCatalog";
import type { ArcaneEntry } from "../../catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "../arcaneEffects";
import { filterBuilderExpertVariants, getModsForWeapon, getUnmodeledDamageEffectLines, type ModEffect, type ModEntry } from "../../catalog/modCatalog";
import { getUnmodeledScoringEffectLines } from "../../catalog/modEffectUtils";
import { getWeaponCatalog, withSelectedAttack } from "../../catalog/weaponCatalog";
import { emptyEffect } from "../../catalog/modCatalog";
import { assignModsToSlots, debugScoreBuild, debugScoreExpectedEncounter, optimizeBuild, rankExpectedEncounter, scoreOptimizerResultForConfiguration } from "../buildOptimizer";
import { computeCapacity, countPolarityChanges } from "../capacityCalc";
import { avgHitDamageMultiplier, calculateBuild, type ConditionalState } from "../damageCalc";
import { expectTtkCloseTo, debugEvaluateStrictFixedWindowDps, getElementOrderSensitiveModNames, keepsCanonicalElementOrder, optimizeCatalogWindowFixture, expectStrictWindowRescore } from "./buildOptimizerTestHelpers";

describe("mixed-defense elemental pair refinement", () => {
    it("closes the mixed-defense search after alternate seeds change the winning build", { timeout: 360_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Cedo")!;
        const result = optimizeBuild(weapon, null, "windowDps", 8, {
            targetFaction: "Corpus",
            targetProfileOverride: { description: "Mixed Corpus", health: 2e9, shields: 5e5, overguard: 5e5, armor: 300 },
            conditionalState: { mode: "realistic" },
            capacityConfig: { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false },
            slotPolarities: weapon.polarities, defaultSlotPolarities: weapon.polarities,
            allowCatalyst: true, allowForma: true, maxFormaCount: 3,
        });
        expect(result.capacityValid).toBe(true);
        expect(result.windowDpsScore).toBeGreaterThanOrEqual(262_459.90);
    });
});

describe("Tennokai Cycle DPS objective", () => {

    it("matches seeded two-slot R0–R1 exact winners with both combo chance mods", { timeout: 60_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Broken War", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
            { weapon: "Gram Prime", faction: "Corpus", target: { health: 250_000, shields: 250_000, overguard: 0, armor: 0 } },
            { weapon: "Lesion", faction: "Infested", target: { health: 250_000, shields: 0, overguard: 0, armor: 0 } },
            { weapon: "Nikana Prime", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
        ];
        let seed = 20261158;
        const random = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 0x1_0000_0000;
        };
        const candidateNames = [
            "Dreamer's Wrath",
            "Discipline's Merit",
            "Opportunity's Reach",
            "Organ Shatter",
            "Killing Blow",
            "Fury",
        ];

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((candidate) => candidate.name === scenario.weapon);
            expect(weapon, scenario.weapon).toBeDefined();
            const available = getModsForWeapon(weapon!);
            const byName = (name: string) => available.find((mod) => mod.name === name);
            const tennokaiEnabler = byName("Master's Edge");
            expect(tennokaiEnabler, `${scenario.weapon} Master's Edge`).toBeDefined();
            const comboChanceMods = [byName("Quickening"), byName("True Punishment")]
                .filter((mod): mod is ModEntry => mod !== undefined);
            expect(comboChanceMods, `${scenario.weapon} combo chance mods`).toHaveLength(2);
            const randomPool = candidateNames.map(byName).filter((mod): mod is ModEntry => mod !== undefined);
            const shuffled = [...randomPool];
            for (let index = shuffled.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(random() * (index + 1));
                [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
            }
            const sampledMods = [tennokaiEnabler!, ...comboChanceMods, ...shuffled.slice(0, 2)];
            const ownedRankCaps = Object.fromEntries(sampledMods.map((mod) => [mod.uniqueName, Math.floor(random() * 2)]));
            const conditionalState: ConditionalState = {
                mode: "initial",
                tennokaiRegularHitsBetweenHeavy: 9,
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
                capacityConfig: { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false },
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
            expect(exactScores.length, `${scenario.weapon} exact pool size`).toBeGreaterThan(10);
            expect(optimized.capacityValid, `${scenario.weapon} capacity`).toBe(true);
            expect(optimized.slots.some(Boolean), `${scenario.weapon} build`).toBe(true);
            expect(optimizerScore, `${scenario.weapon} sampled-pool winner`).toBeCloseTo(Math.max(...exactScores), 7);
        }
    });
});

describe("fixed-window DPS objective", () => {

    it("retains the mixed-family pair improvement for shielded fixed windows", { timeout: 120_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000, shields: 500_000, overguard: 500_000, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Braton Prime",
            "Normal Attack",
            "Corpus",
            target,
        );
        expect(result.capacityValid).toBe(true);
        expect(result.windowDpsScore).toBeGreaterThanOrEqual(220_461.055 - 1e-3);
        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("returns an exact strict-window score for a shield-heavy rifle build", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 1_000_000, overguard: 0, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Braton Prime",
            "Normal Attack",
            "Corpus",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("returns a strict-window score for an Infested target pool", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const target = { health: 10_000_000, shields: 0, overguard: 0, armor: 0 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Kuva Ogris",
            "Rocket Explosion",
            "Infested",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Infested", target);
    });


    it("retains sampled critical pairs against pure Overguard pools", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 0, overguard: 1_000_000, armor: 3_000 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Verglas Prime",
            "Normal Attack",
            "Orokin",
            target,
        );

        expect(result.capacityValid).toBe(true);
        expect(result.windowDpsScore).toBeGreaterThanOrEqual(115_859.57655194844 - 1e-7);
        expectStrictWindowRescore(result, weapon, "Orokin", target);
    });
});

describe("build optimizer scoring", () => {
    it("matches the seeded Thermagnetic Shells owned-rank optimizer oracle 20261175", { timeout: 120000, tags: ["exhaustive"] }, () => {
        let seed = 20261175;
        const random = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 0x1_0000_0000;
        };
        const factions = ["Grineer", "Corpus", "Infested", "Corrupted"] as const;
        const distances = [0.4, 1.4, 2.8, 4.2] as const;
        const weaponNames = ["Detron", "Mara Detron", "Tenet Detron", "Detron"] as const;
        const scenarios = Array.from({ length: 4 }, (_, index) => ({
            faction: factions[index]!,
            distance: distances[index]!,
            weaponName: weaponNames[index]!,
            neighborCount: 1 + Math.floor(random() * 5),
            steelPath: index % 2 === 1,
            healthFactor: 0.78 + random() * 0.55,
            damageScale: 0.08 + random() * 0.14,
            critScale: 0.15 + random() * 0.35,
        }));

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const baseWeapon = getWeaponCatalog().find((candidate) => candidate.name === scenario.weaponName)!;
            const normalAttackIndex = baseWeapon.attacks.findIndex((attack) => attack.name === "Normal Attack");
            expect(normalAttackIndex, scenario.weaponName + " Normal Attack").toBeGreaterThanOrEqual(0);
            const normalAttack = withSelectedAttack(baseWeapon, normalAttackIndex);
            const thermomagneticShells = getModsForWeapon(baseWeapon).find((mod) => mod.name === "Thermagnetic Shells")!;
            const makeOracleMod = (suffix: string, scale: number, effectKey: "damageBonus" | "critChanceBonus"): ModEntry => {
                const effects = Array.from({ length: 4 }, (_, rank) => ({
                    ...emptyEffect(),
                    [effectKey]: rank * scale,
                }));
                return {
                    ...thermomagneticShells,
                    uniqueName: "/Test/ThermomagneticOracle/" + suffix,
                    path: "/Test/ThermomagneticOracle/" + suffix,
                    name: "Oracle " + suffix,
                    incompatibilityGroup: "Oracle " + suffix,
                    drain: 4,
                    baseDrain: 4,
                    fusionLimit: 3,
                    statsTextByRank: ["R0", "R1", "R2", "R3"],
                    unparsedStatsByRank: [[], [], [], []],
                    effectsByRank: effects,
                    effect: effects[3]!,
                    hasDamageEffect: true,
                    isAura: false,
                    isExilus: false,
                    isStance: false,
                    isPveEligible: true,
                    isBuiltIn: false,
                };
            };
            const damageMod = makeOracleMod("Damage", scenario.damageScale, "damageBonus");
            const criticalMod = makeOracleMod("Critical", scenario.critScale, "critChanceBonus");
            const candidates = [thermomagneticShells, damageMod, criticalMod];
            const baseStats = calculateBuild(normalAttack, [], scenario.faction).modded;
            const expectedDirectDamage = Object.values(baseStats.damageBreakdown).reduce((total, amount) => total + amount, 0) *
                baseStats.damageWeightedMultishot * avgHitDamageMultiplier(baseStats.critChance, baseStats.critMultiplier);
            const maxHealthProxy = expectedDirectDamage * scenario.healthFactor;
            const targetProfileOverride = {
                health: maxHealthProxy * (scenario.steelPath ? 2.5 : 1),
                shields: 0,
                overguard: 0,
                armor: 0,
                nearbyThermomagneticShellsEnemyCount: scenario.neighborCount,
                nearbyThermomagneticShellsAverageDistanceMeters: scenario.distance,
                isSteelPathTarget: scenario.steelPath,
            };
            const scoringContext = {
                selectedWeaponName: scenario.weaponName,
                selectedAttackName: normalAttack.selectedAttackName,
                selectedAttackTrigger: normalAttack.trigger,
                selectedAttackIsAreaDamage: normalAttack.selectedAttackIsAreaDamage,
                targetFaction: scenario.faction,
                targetHasOverguard: false,
                targetHasShields: false,
                selectedThermomagneticShellsEnemyCount: scenario.neighborCount,
                selectedThermomagneticShellsAverageDistanceMeters: scenario.distance,
                selectedTargetIsSteelPath: scenario.steelPath,
                selectedGoal: "burst",
            } as const;

            const ownedRankCountsByUniqueName: Record<string, Record<string, number>> = {};
            const allowedRanksByUniqueName = new Map<string, number[]>();
            for (const mod of candidates) {
                const possibleRanks = [0, 1, 2, 3];
                const ownedRanks = possibleRanks.filter(() => random() < 0.72);
                if (ownedRanks.length === 0) ownedRanks.push(possibleRanks[Math.floor(random() * possibleRanks.length)]!);
                ownedRankCountsByUniqueName[mod.uniqueName] = Object.fromEntries(ownedRanks.map((rank) => [String(rank), 1]));
                allowedRanksByUniqueName.set(mod.uniqueName, ownedRanks.filter((rank) =>
                    (mod.name === "Thermagnetic Shells"
                        ? scenario.distance < (mod.effectsByRank[rank]?.thermomagneticShellsRadiusMeters ?? 0)
                        : getUnmodeledDamageEffectLines(mod, rank, scoringContext).length === 0) &&
                    getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length === 0
                ));
            }
            const slotCount = 2;
            const slotPolarities = ["", ""];
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: normalAttack.canOverLevel,
            };
            const conditionalState: ConditionalState = { mode: "realistic" };
            const scoreEffects = (effects: (ModEffect | null)[]) => debugScoreBuild(
                normalAttack,
                effects,
                "burst",
                scenario.faction,
                null,
                targetProfileOverride,
                conditionalState,
            );
            let legalRankedLoadoutCount = 0;
            let bestScore = 0;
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
                    if (ordered.some((mod) =>
                        mod.uniqueName === candidate.uniqueName ||
                        (candidate.incompatibilityGroup && mod.incompatibilityGroup === candidate.incompatibilityGroup)
                    )) continue;
                    enumerate([...remaining.slice(0, index), ...remaining.slice(index + 1)], [...ordered, candidate]);
                }
            };
            enumerate(candidates, []);
            expect(legalRankedLoadoutCount, "seed " + scenarioIndex + " legal ranked builds").toBeGreaterThan(10);

            const optimized = optimizeBuild(normalAttack, candidates, "burst", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride,
                conditionalState,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: false,
                allowNonMaxRank: true,
                ownedModUniqueNames: new Set(candidates.map((mod) => mod.uniqueName)),
                ownedModRankCountsByUniqueName: ownedRankCountsByUniqueName,
                optimizeExilus: false,
                optimizeArcane: false,
            });
            const optimizedEffects = optimized.slots.map((mod, slotIndex) => {
                if (!mod) return null;
                const rank = optimized.slotRanks[slotIndex] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            expect(optimized.capacityValid, "seed " + scenarioIndex + " capacity").toBe(true);
            for (const [slotIndex, mod] of optimized.slots.entries()) {
                if (!mod) continue;
                const ownedRanks = Object.keys(ownedRankCountsByUniqueName[mod.uniqueName] ?? {}).map(Number);
                expect(ownedRanks, "seed " + scenarioIndex + " selected rank").toContain(optimized.slotRanks[slotIndex]);
            }
            expect(
                scoreEffects(optimizedEffects),
                "seed " + scenarioIndex + " exhaustive winner; build=" + optimized.slots.map((mod, index) =>
                    mod ? mod.name + "@R" + optimized.slotRanks[index] : "empty").join(", ") +
                    "; allowed=" + JSON.stringify(Object.fromEntries(allowedRanksByUniqueName)) +
                    "; candidateRanks=" + JSON.stringify(ownedRankCountsByUniqueName),
            ).toBeCloseTo(bestScore, 8);
        }
    });


    it("retains reload-triggered fire-rate replacements for finite TTK status-tail comparisons", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Helstrum");
        expect(weapon).toBeTruthy();
        const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Explosion");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const attack = weapon!.attacks[attackIndex]!;
        const target = { health: 100000, shields: 0, overguard: 0, armor: 3000 };
        const conditionalState = { mode: "realistic" as const };
        const result = optimizeBuild(weapon!, filterBuilderExpertVariants(getModsForWeapon(weapon!)), "timeToKill", 8, {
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
            buildForAttack: attack,
        });
        const effects = result.slots.map((mod, index) => mod
            ? mod.effectsByRank[result.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
            : null);
        const independentlyScored = debugScoreExpectedEncounter(
            withSelectedAttack(weapon!, attackIndex),
            effects,
            "Grineer",
            target,
            conditionalState,
        );

        expect(result.capacityValid).toBe(true);
        expect(countPolarityChanges(weapon!.polarities, result.slotPolarities)).toBeLessThanOrEqual(3);
        expect(result.mods.some((mod) => mod.name === "Spring-Loaded Chamber")).toBe(true);
        expect(result.encounterTimeToKillSeconds).toBe(independentlyScored.timeToKillSeconds);
        expect(independentlyScored.timeToKillSeconds).not.toBeNull();
        expect(independentlyScored.timeToKillSeconds!).toBeLessThanOrEqual(59 + 1e-8);
    });


    it("matches a seeded six-mod, three-slot rank-limited Expected TTK and five-second DPS oracle across weapon classes", { timeout: 2400000, tags: ["exhaustive"] }, () => {
        let seed = 20261137;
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
            { weaponName: "Braton Prime", faction: "Grineer", target: { health: 70_000, shields: 0, overguard: 0, armor: 2_400 }, mode: "realistic" as const, warframeArmor: 1_500, energyPercent: 100 },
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
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} candidate pool`).toBe(6);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(3, mod.fusionLimit)),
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
            const maxFormaCount = scenarioIndex % 2;
            const conditionalState: ConditionalState = { mode: scenario.mode };
            const windowTarget = {
                ...scenario.target,
                health: 1_000_000,
                shields: scenario.faction === "Corpus" ? 1_000_000 : 0,
            };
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
            const scoreWindow = (effects: (ModEffect | null)[], arcaneEffect: Partial<ModEffect> | null) =>
                debugEvaluateStrictFixedWindowDps(
                    scoringWeapon,
                    effects,
                    scenario.faction,
                    windowTarget,
                    conditionalState,
                    arcaneEffect,
                );
            let exhaustiveBest = score([], null);
            let bestRank = rankExpectedEncounter(exhaustiveBest.timeToKillSeconds, exhaustiveBest.damagePerSecond);
            let exhaustiveBestWindow = scoreWindow([], null);
            let bestWindowDps = exhaustiveBestWindow.damagePerSecond;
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
                    const windowCandidate = scoreWindow(effects, option.effect);
                    if (windowCandidate.damagePerSecond > bestWindowDps) {
                        exhaustiveBestWindow = windowCandidate;
                        bestWindowDps = windowCandidate.damagePerSecond;
                    }
                }
            };
            const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
                scoreRanks(ordered, Array(ordered.length).fill(0), 0);
                if (ordered.length >= slotCount) return;
                for (let index = 0; index < remaining.length; index++) {
                    const candidate = remaining[index];
                    // Preserve every candidate set, owned-rank choice, and elemental order.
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
            expect(exhaustiveBestWindow.damageInWindow, `${scenario.weaponName} seed ${scenarioIndex} uncapped five-second damage`)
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
            expect(optimizedScore.timeToKillSeconds, `${scenario.weaponName} seed ${scenarioIndex} TTK`)
                .toBe(exhaustiveBest.timeToKillSeconds);
            expect(optimizedScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} DPS`)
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
                warframeArmor: scenario.warframeArmor,
                ...energyContext,
                buildForAttack: attack,
            });
            const windowEffects = windowResult.slots.map((mod, slotIndex) => {
                if (!mod) return null;
                const rank = windowResult.slotRanks[slotIndex] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            const optimizedWindowScore = scoreWindow(windowEffects, null);
            const windowFormaUsed = countPolarityChanges(
                slotPolarities,
                windowResult.slotPolarities.slice(0, slotCount),
            );

            expect(windowResult.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} five-second capacity`).toBe(true);
            expect(windowFormaUsed, `${scenario.weaponName} seed ${scenarioIndex} five-second Forma budget`)
                .toBeLessThanOrEqual(maxFormaCount);
            for (const [slotIndex, mod] of windowResult.slots.entries()) {
                if (!mod) continue;
                expect(windowResult.slotRanks[slotIndex], `${scenario.weaponName} seed ${scenarioIndex} five-second owned rank`)
                    .toBeLessThanOrEqual(ownedModMaxRankByUniqueName[mod.uniqueName]);
            }
            expect(optimizedWindowScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} exact ranked three-slot five-second DPS`)
                .toBeCloseTo(bestWindowDps, 8);
            expect(optimizedWindowScore.damageInWindow, `${scenario.weaponName} seed ${scenarioIndex} five-second damage`)
                .toBeCloseTo(exhaustiveBestWindow.damageInWindow, 8);
        }
    });


    it("matches a seeded five-mod, four-slot owned-rank Expected TTK and 5s DPS oracle across weapon classes", { timeout: 900000, tags: ["exhaustive"] }, () => {
        let seed = 20261151;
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
            expect(attacks.length, scenario.weaponName + " supported attack profiles").toBeGreaterThan(0);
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
            expect(candidates.length, scenario.weaponName + " seeded five-mod candidate pool").toBe(5);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(2, mod.fusionLimit)),
            ]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: false,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            const slotCount = 4;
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
            expect(maximumLegalSlotCount, scenario.weaponName + " legal four-slot ranked loadout").toBe(4);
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
            expect(optimizedRank, scenario.weaponName + " exact ranked four-slot TTK")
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
            expect(optimizedWindowScore.damagePerSecond, scenario.weaponName + " exact ranked four-slot 5s DPS")
                .toBeCloseTo(bestWindowDps, 8);
            expect(optimizedWindowScore.damageInWindow, scenario.weaponName + " 5s total damage")
                .toBeCloseTo(exhaustiveBestWindow.damageInWindow, 8);
        }
    });


    it("matches seeded rank-limited joint mod, Arcane, and one-Forma 5s Avg DPS optima", { timeout: 300000, tags: ["exhaustive"] }, () => {
        let seed = 20261124;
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
            { weaponName: "Braton Prime", faction: "Grineer", target: { health: 1_000_000, shields: 0, overguard: 0, armor: 2_400 }, mode: "realistic" as const, warframeArmor: 1_500, energyPercent: 100 },
            { weaponName: "Lex Prime", faction: "Corpus", target: { health: 1_000_000, shields: 1_000_000, overguard: 0, armor: 0 }, mode: "initial" as const, warframeArmor: 1_500, energyPercent: 100 },
            { weaponName: "Cedo", faction: "Grineer", target: { health: 1_000_000, shields: 0, overguard: 0, armor: 1_800 }, mode: "realistic" as const, warframeArmor: 1_500, energyPercent: 75 },
            { weaponName: "Broken War", faction: "Infested", target: { health: 1_000_000, shields: 0, overguard: 0, armor: 300 }, mode: "fullyStacked" as const, warframeArmor: 0, energyPercent: 50 },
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
                    .filter((mod) => !/\/(?:beginner|flawed)\//i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => getUnmodeledDamageEffectLines(mod, mod.fusionLimit).length === 0)
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const candidates = shuffled(candidatePool).slice(0, 3);
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} candidate pool`).toBe(3);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(3, mod.fusionLimit)),
            ]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));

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
                debugEvaluateStrictFixedWindowDps(
                    scoringWeapon,
                    effects,
                    scenario.faction,
                    scenario.target,
                    conditionalState,
                    arcaneEffect,
                ).damagePerSecond;
            let exhaustiveBest = score([], null);
            let legalLoadoutCount = 0;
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

                legalLoadoutCount++;
                const effects = placement.slotMods.map((mod, slotIndex) => {
                    if (!mod) return null;
                    const rank = placement.slotRanks[slotIndex] ?? mod.fusionLimit;
                    return mod.effectsByRank[rank] ?? mod.effect;
                });
                for (const option of arcaneOptions) {
                    exactArcaneScoreCount++;
                    exhaustiveBest = Math.max(exhaustiveBest, score(effects, option.effect));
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
            expect(legalLoadoutCount, `${scenario.weaponName} seed ${scenarioIndex} legal ranked subsets`).toBeGreaterThan(0);
            expect(exactArcaneScoreCount, `${scenario.weaponName} seed ${scenarioIndex} exact Arcane scores`)
                .toBeGreaterThan(legalLoadoutCount);

            const result = optimizeBuild(weapon!, candidates, "windowDps", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride: scenario.target,
                conditionalState,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: true,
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
            const resultEffects = result.slots.map((mod, index) => {
                if (!mod) return null;
                const rank = result.slotRanks[index] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            const resultArcaneEffect = result.arcane
                ? getArcaneEffectAtRank(result.arcane, result.arcaneRank, scenario.warframeArmor, true, energyContext)
                : null;
            const optimizedScore = score(resultEffects, resultArcaneEffect);
            const formaUsed = countPolarityChanges(slotPolarities, result.slotPolarities.slice(0, slotCount));

            expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} capacity`).toBe(true);
            expect(formaUsed, `${scenario.weaponName} seed ${scenarioIndex} Forma budget`).toBeLessThanOrEqual(maxFormaCount);
            expect(optimizedScore, `${scenario.weaponName} seed ${scenarioIndex} exact ranked 5s Avg DPS`)
                .toBeCloseTo(exhaustiveBest, 7);
            expect(result.windowDpsScore, `${scenario.weaponName} seed ${scenarioIndex} reported score`)
                .toBeCloseTo(exhaustiveBest, 7);
        }
    });
});

describe("seeded Vulcan Blitz optimizer oracle", () => {
    it("matches exhaustive two-slot owned-rank winners across target factions, defenses, and neighbor distances", { timeout: 120_000, tags: ["exhaustive"] }, () => {
        let seed = 20261171;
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
            { faction: "Grineer", health: 80, armor: 0, neighborCount: 1, averageDistance: 0.4 },
            { faction: "Corpus", health: 125, armor: 0, neighborCount: 2, averageDistance: 1.2 },
            { faction: "Infested", health: 180, armor: 120, neighborCount: 3, averageDistance: 2.1 },
            { faction: "Grineer", health: 20_000, armor: 2_700, neighborCount: 4, averageDistance: 4.1 },
        ] as const;

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === "Jat Kittag");
            expect(weapon, "Jat Kittag").toBeTruthy();
            const normalAttackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Normal Attack");
            expect(normalAttackIndex).toBeGreaterThanOrEqual(0);
            const scoringWeapon = withSelectedAttack(weapon!, normalAttackIndex);
            const vulcanBlitz = getModsForWeapon(scoringWeapon).find((mod) => mod.name === "Vulcan Blitz");
            expect(vulcanBlitz).toBeDefined();
            const targetProfileOverride = {
                health: scenario.health,
                shields: 0,
                overguard: 0,
                armor: scenario.armor,
                nearbyVulcanBlitzEnemyCount: scenario.neighborCount,
                nearbyVulcanBlitzAverageDistanceMeters: scenario.averageDistance,
            };
            const scoringContext = {
                selectedWeaponName: scoringWeapon.name,
                selectedAttackName: scoringWeapon.selectedAttackName,
                selectedAttackTrigger: scoringWeapon.trigger,
                selectedAttackIsAreaDamage: scoringWeapon.selectedAttackIsAreaDamage,
                targetFaction: scenario.faction,
                targetHasOverguard: false,
                targetHasShields: false,
                selectedVulcanBlitzEnemyCount: scenario.neighborCount,
                selectedVulcanBlitzAverageDistanceMeters: scenario.averageDistance,
                selectedGoal: "burst",
            };
            const fullyModeledPool = [...new Map(
                filterBuilderExpertVariants(getModsForWeapon(scoringWeapon))
                    .filter((mod) => mod.uniqueName !== vulcanBlitz!.uniqueName && mod.isPveEligible !== false &&
                        mod.hasDamageEffect && !mod.isAura && mod.fusionLimit > 0)
                    .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
                        getUnmodeledDamageEffectLines(mod, rank, scoringContext).length === 0 &&
                        getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length === 0
                    ))
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const sampledOtherMods: ModEntry[] = [];
            for (const mod of shuffled(fullyModeledPool)) {
                if (sampledOtherMods.some((selected) => selected.incompatibilityGroup === mod.incompatibilityGroup)) continue;
                sampledOtherMods.push(mod);
                if (sampledOtherMods.length === 3) break;
            }
            const candidates = [vulcanBlitz!, ...sampledOtherMods];
            expect(candidates.length, `seed ${scenarioIndex} candidate pool`).toBe(4);

            const ownedRankCountsByUniqueName: Record<string, Record<string, number>> = {};
            const allowedRanksByUniqueName = new Map<string, number[]>();
            for (const mod of candidates) {
                const possibleRanks = Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank);
                const ownedRanks = possibleRanks.filter(() => random() < 0.65);
                if (ownedRanks.length === 0) ownedRanks.push(possibleRanks[Math.floor(random() * possibleRanks.length)]!);
                ownedRankCountsByUniqueName[mod.uniqueName] = Object.fromEntries(ownedRanks.map((rank) => [String(rank), 1]));
                const optimizerRanks = ownedRanks.filter((rank) => mod.name === "Vulcan Blitz"
                    ? scenario.averageDistance < (mod.effectsByRank[rank]?.vulcanBlitzRadiusMeters ?? 0)
                    : getUnmodeledDamageEffectLines(mod, rank, scoringContext).length === 0);
                allowedRanksByUniqueName.set(mod.uniqueName, optimizerRanks);
            }
            const slotCount = 2;
            const slotPolarities = scoringWeapon.polarities.slice(0, slotCount);
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: scoringWeapon.canOverLevel,
            };
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const conditionalState: ConditionalState = { mode: "realistic" };
            let legalRankedLoadoutCount = 0;
            let maximumLegalSlotCount = 0;
            let bestScore = 0;
            const scoreEffects = (effects: (ModEffect | null)[]) => debugScoreBuild(
                scoringWeapon,
                effects,
                "burst",
                scenario.faction,
                null,
                targetProfileOverride,
                conditionalState,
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
                maximumLegalSlotCount = Math.max(maximumLegalSlotCount, ordered.length);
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
            expect(legalRankedLoadoutCount, `seed ${scenarioIndex} legal ranked loadouts`).toBeGreaterThan(10);
            expect(maximumLegalSlotCount, `seed ${scenarioIndex} two-mod loadout`).toBe(slotCount);

            const optimized = optimizeBuild(scoringWeapon, candidates, "burst", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride,
                conditionalState,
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
            const optimizedScore = scoreEffects(optimizedEffects);
            expect(optimized.capacityValid, `seed ${scenarioIndex} capacity`).toBe(true);
            for (const [slotIndex, mod] of optimized.slots.entries()) {
                if (!mod) continue;
                const ownedRanks = Object.keys(ownedRankCountsByUniqueName[mod.uniqueName] ?? {}).map(Number);
                expect(ownedRanks, `seed ${scenarioIndex} selected ${mod.name} owned rank ${optimized.slotRanks[slotIndex]}`).toContain(optimized.slotRanks[slotIndex]);
            }
            expect(optimizedScore, `seed ${scenarioIndex} exhaustive Burst winner`).toBeCloseTo(bestScore, 8);
        }
    });
});
