import { describe, expect, it } from "vitest";
import { getArcanesForWeapon } from "../../catalog/arcaneCatalog";
import type { ArcaneEntry } from "../../catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "../arcaneEffects";
import { resolveIncarnonState } from "../../catalog/incarnonCatalog";
import { filterBuilderExpertVariants, getModsForWeapon, getUnmodeledDamageEffectLines, type ModEffect, type ModEntry } from "../../catalog/modCatalog";
import { getUnmodeledScoringEffectLines } from "../../catalog/modEffectUtils";
import { getWeaponCatalog, getWeaponDisplayName, withSelectedAttack } from "../../catalog/weaponCatalog";
import { assignModsToSlots, debugScoreBuild, debugScoreExpectedEncounter, getBeamStateSignature, optimizeBuild, rankExpectedEncounter, scoreOptimizerResultForConfiguration } from "../buildOptimizer";
import { computeCapacity, countPolarityChanges } from "../capacityCalc";
import { type ConditionalState } from "../damageCalc";
import { expectTtkCloseTo, optimizeCatalogWindowFixture, expectStrictWindowRescore } from "./buildOptimizerTestHelpers";

describe("Tennokai Cycle DPS objective", () => {

    it("matches seeded three-slot R1–R3 exact winners across melee weapon and faction strata", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Broken War", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
            { weapon: "Gram Prime", faction: "Corpus", target: { health: 250_000, shields: 250_000, overguard: 0, armor: 0 } },
            { weapon: "Lesion", faction: "Infested", target: { health: 250_000, shields: 0, overguard: 0, armor: 0 } },
            { weapon: "Nikana Prime", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
        ];
        let seed = 20261161;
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
        const capacityConfig = { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false };

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((candidate) => candidate.name === scenario.weapon);
            expect(weapon, scenario.weapon).toBeDefined();
            const available = getModsForWeapon(weapon!);
            const byName = (name: string) => available.find((mod) => mod.name === name);
            const tennokaiEnabler = byName("Master's Edge");
            expect(tennokaiEnabler, `${scenario.weapon} Master's Edge`).toBeDefined();
            const randomPool = candidateNames.map(byName).filter((mod): mod is ModEntry => mod !== undefined);
            const shuffled = [...randomPool];
            for (let index = shuffled.length - 1; index > 0; index--) {
                const swapIndex = Math.floor(random() * (index + 1));
                [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
            }
            const sampledMods = [tennokaiEnabler!, ...shuffled.slice(0, 4)];
            const ownedRankCaps = Object.fromEntries(sampledMods.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(3, mod.fusionLimit)),
            ]));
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
                const orderedMods = selected.map(({ mod }) => mod);
                const placement = assignModsToSlots(
                    orderedMods,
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

            expect(exactScores.length, `${scenario.weapon} exact pool size`).toBeGreaterThan(50);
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

    it("runs the exact fixed-window closeout after mixed-pool proxy convergence", { timeout: 240_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000, shields: 500_000, overguard: 500_000, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Kuva Ogris",
            "Rocket Explosion",
            "Corpus",
            target,
        );

        expect(result.capacityValid).toBe(true);
        expect(result.windowDpsScore).toBeGreaterThanOrEqual(320_730.76306236035 - 1e-6);
        expect(result.windowDpsScore).toBeGreaterThan(261_756.27451250004);
        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("returns an exact strict-window score for a shield-heavy Incarnon secondary", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 1_000_000, overguard: 0, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Laetum",
            "Normal Attack",
            "Corpus",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("beats the sampled status-damage and critical pair on shield-only pools", { timeout: 90_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 1_000_000, overguard: 0, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Kuva Nukor",
            "Normal Attack",
            "Corpus",
            target,
        );

        expect(result.capacityValid).toBe(true);
        expect(result.mods.some((mod) => mod.name === "Pistol Elementalist")).toBe(true);
        expect(result.windowDpsScore).toBeGreaterThanOrEqual(364_810.59854782943 - 1e-7);
        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });
});

describe("build optimizer scoring", () => {

    it("retains a fast legal finite-TTK build with tempo candidates", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Braton Prime");
        expect(weapon).toBeTruthy();
        const candidates = filterBuilderExpertVariants(getModsForWeapon(weapon!));

        const arcane = getArcanesForWeapon(weapon!).find((entry) => entry.name === "Primary Overcharge");
        expect(arcane).toBeTruthy();
        const target = {
            health: 83_818,
            shields: 0,
            overguard: 0,
            armor: 2_700,
            toxinBypassesShields: true,
        };
        const conditionalState = { mode: "fullyStacked" as const };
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
            optimizeArcane: true,
            arcaneCandidates: [arcane!],
            warframeMaxEnergy: 1_000,
            warframeEnergyPercent: 100,
            optimizeExilus: false,
            buildForAttack: weapon!.attacks[0] ?? null,
        });
        const selectedNames = result.slots.flatMap((mod) => mod ? [mod.name] : []);
        const effects = result.slots.flatMap((mod, index) => mod
            ? [mod.effectsByRank[result.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect]
            : []);
        const arcaneEffect = result.arcane
            ? getArcaneEffectAtRank(result.arcane, result.arcaneRank, undefined, false, {
                warframeMaxEnergy: 1_000,
                warframeEnergyPercent: 100,
            })
            : null;
        const independentlyScored = debugScoreExpectedEncounter(
            withSelectedAttack(weapon!, 0),
            effects,
            "Grineer",
            target,
            conditionalState,
            arcaneEffect,
        );
        const bestFinalListArcaneScore = Math.max(...Array.from(
            { length: arcane!.maxRank + 1 },
            (_, rank) => {
                const effect = getArcaneEffectAtRank(arcane!, rank, undefined, true, {
                    warframeMaxEnergy: 1_000,
                    warframeEnergyPercent: 100,
                });
                const encounter = debugScoreExpectedEncounter(
                    withSelectedAttack(weapon!, 0),
                    effects,
                    "Grineer",
                    target,
                    conditionalState,
                    effect,
                );
                return rankExpectedEncounter(encounter.timeToKillSeconds, encounter.damagePerSecond);
            },
        ));
        const selectedFinalListArcaneScore = rankExpectedEncounter(
            independentlyScored.timeToKillSeconds,
            independentlyScored.damagePerSecond,
        );

        expect(result.capacityValid).toBe(true);
        expect(countPolarityChanges(weapon!.polarities, result.slotPolarities)).toBeLessThanOrEqual(3);
        expect(selectedNames).toContain("Vile Acceleration");
        expect(result.encounterTimeToKillSeconds).toBe(independentlyScored.timeToKillSeconds);
        expect(result.encounterTimeToKillSeconds).toBeLessThan(0.60);
        expect(selectedFinalListArcaneScore).toBeCloseTo(bestFinalListArcaneScore, 12);
    });


    it("uses the final Expected TTK pass for a Mausolon Archwing critical replacement", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => getWeaponDisplayName(entry) === "Mausolon (Archwing)");
        expect(weapon).toBeTruthy();
        const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Auto");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const attack = weapon!.attacks[attackIndex]!;
        const target = { health: 100000, shields: 0, overguard: 0, armor: 3000 };
        const conditionalState = { mode: "realistic" as const };
        const candidates = filterBuilderExpertVariants(getModsForWeapon(weapon!));
        const slotPolarities = Array.from({ length: 8 }, (_, index) => weapon!.polarities[index] ?? "");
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
            slotPolarities,
            defaultSlotPolarities: slotPolarities,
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
        expect(countPolarityChanges(slotPolarities, result.slotPolarities)).toBeLessThanOrEqual(3);
        expect(result.encounterTimeToKillSeconds).toBe(independentlyScored.timeToKillSeconds);
        expect(independentlyScored.timeToKillSeconds).not.toBeNull();
        expect(independentlyScored.timeToKillSeconds!).toBeLessThanOrEqual(1.0109306880647 + 1e-8);
    });


    it("matches exhaustive joint Expected TTK mod-and-Arcane optima across eight weapon attack profiles including partial Galvanized stacks", { timeout: 300000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            {
                weaponName: "Perigale Prime",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 50000, shields: 0, overguard: 0, armor: 1800 },
                modNames: ["Serration", "Split Chamber", "Vital Sense", "Malignant Force", "Heavy Caliber", "Hunter Munitions", "Point Strike"],
                arcaneNames: ["Primary Merciless", "Primary Deadhead"],
                slotCount: 5,
            },
            {
                weaponName: "Cedo",
                attackName: "Glaive Radial Attack",
                targetFaction: "Grineer",
                targetProfileOverride: {
                    health: 22000,
                    shields: 1500,
                    overguard: 3500,
                    armor: 1400,
                    statusStackCaps: { cold: 4 },
                },
                modNames: ["Primed Point Blank", "Hell's Chamber", "Toxic Barrage", "Frigid Blast", "Primed Charged Shell", "Vigilante Armaments"],
                arcaneNames: ["Primary Merciless", "Primary Frostbite"],
            },
            {
                weaponName: "Phantasma Prime",
                attackName: "Plasma Bomb Explosion",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 18000, shields: 0, overguard: 0, armor: 1300 },
                modNames: ["Primed Point Blank", "Hell's Chamber", "Toxic Barrage", "Frigid Blast", "Blaze", "Vigilante Armaments"],
                arcaneNames: ["Primary Merciless", "Primary Frostbite"],
            },
            {
                weaponName: "Acrid",
                attackName: "Normal Attack",
                targetFaction: "Corpus",
                targetProfileOverride: {
                    health: 7200,
                    shields: 10800,
                    overguard: 0,
                    armor: 0,
                    toxinBypassesShields: true,
                },
                modNames: ["Hornet Strike", "Barrel Diffusion", "Galvanized Diffusion", "Pistol Pestilence", "Lethal Torrent", "Pistol Elementalist"],
                arcaneNames: ["Secondary Merciless", "Secondary Encumber"],
            },
            {
                weaponName: "Gram Prime",
                attackName: "Heavy Slam Attack",
                targetFaction: "Grineer",
                targetProfileOverride: {
                    health: 28000,
                    shields: 0,
                    overguard: 2500,
                    armor: 1100,
                    statusStackCaps: { cold: 4 },
                },
                modNames: ["Primed Pressure Point", "Blood Rush", "Organ Shatter", "Condition Overload", "Primed Reach", "Gladiator Might"],
                arcaneNames: ["Melee Animosity", "Melee Exposure"],
            },
            {
                weaponName: "Vasto Prime",
                attackName: "Incarnon Form",
                incarnonForm: true,
                targetFaction: "Grineer",
                targetProfileOverride: { health: 83818, shields: 0, overguard: 0, armor: 2700 },
                modNames: ["Galvanized Diffusion", "Hornet Strike", "Pathogen Rounds", "Target Cracker", "Pistol Pestilence", "Primed Heated Charge"],
                arcaneNames: ["Secondary Merciless", "Secondary Deadhead"],
            },
            {
                weaponName: "Cedo",
                attackName: "Normal Attack",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 22000, shields: 1500, overguard: 3500, armor: 1400 },
                conditionalState: { mode: "realistic" },
                modNames: ["Galvanized Savvy", "Primed Point Blank", "Hell's Chamber", "Toxic Barrage"],
                arcaneNames: ["Primary Frostbite"],
                slotCount: 3,
            },
            {
                weaponName: "Cedo",
                attackName: "Normal Attack",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 100000, shields: 0, overguard: 0, armor: 3000 },
                conditionalState: { mode: "realistic" },
                modNames: ["Galvanized Savvy", "Primed Point Blank", "Toxic Barrage", "Primed Charged Shell"],
                arcaneNames: ["Primary Frostbite"],
                slotCount: 3,
            },
        ] as const;
        const betterEncounter = (
            candidate: ReturnType<typeof debugScoreExpectedEncounter>,
            incumbent: ReturnType<typeof debugScoreExpectedEncounter>,
        ) => candidate.timeToKillSeconds !== null
            ? incumbent.timeToKillSeconds === null ||
                candidate.timeToKillSeconds < incumbent.timeToKillSeconds - 1e-9 ||
                (Math.abs(candidate.timeToKillSeconds - incumbent.timeToKillSeconds) <= 1e-9 &&
                    candidate.damagePerSecond > incumbent.damagePerSecond + 1e-9)
            : incumbent.timeToKillSeconds === null && candidate.damagePerSecond > incumbent.damagePerSecond + 1e-9;

        for (const scenario of scenarios) {
            const slotCount = "slotCount" in scenario ? scenario.slotCount : 4;
            const conditionalState = "conditionalState" in scenario ? scenario.conditionalState : undefined;
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeTruthy();
            const candidates = scenario.modNames.map((name) => {
                const mod = filterBuilderExpertVariants(getModsForWeapon(weapon!)).find((entry) =>
                    entry.name === name && !/\/beginner\//i.test(entry.path),
                );
                expect(mod, `${scenario.weaponName}: ${name}`).toBeTruthy();
                return mod!;
            });
            const arcaneCandidates = scenario.arcaneNames.map((name) => {
                const arcane = getArcanesForWeapon(weapon!).find((entry) => entry.name === name);
                expect(arcane, `${scenario.weaponName}: ${name}`).toBeTruthy();
                return arcane!;
            });
            const arcaneOptions = [
                { arcane: null, rank: 0, effect: null },
                ...arcaneCandidates.flatMap((arcane) =>
                    Array.from({ length: arcane.maxRank + 1 }, (_, rank) => ({
                        arcane,
                        rank,
                        effect: getArcaneEffectAtRank(arcane, rank, 1500, true),
                    })).filter((option) => option.effect),
                ),
            ];
            const attackName = "attackName" in scenario ? scenario.attackName : undefined;
            const attack = attackName
                ? weapon!.attacks.find((entry) => entry.name === attackName)
                : undefined;
            expect(attackName ? attack : true, `${scenario.weaponName}: attack`).toBeTruthy();
            const attackIndex = attack ? weapon!.attacks.indexOf(attack) : -1;
            const scoringBaseWeapon = attack && "incarnonForm" in scenario
                ? resolveIncarnonState(weapon!, attackIndex, { unlockedTier: 1, selectedOptionsByTier: {} }).weapon
                : weapon!;
            const scoringWeapon = attack
                ? withSelectedAttack(scoringBaseWeapon, attackIndex)
                : scoringBaseWeapon;
            const optimizerAttack = attack ? scoringBaseWeapon.attacks[attackIndex] ?? null : null;
            if (
                scenario.weaponName === "Cedo" &&
                "conditionalState" in scenario &&
                scenario.targetProfileOverride.health === 100000
            ) {
                const partialStackEffects = ["Galvanized Savvy", "Toxic Barrage", "Primed Charged Shell"].map((name) => {
                    const mod = candidates.find((candidate) => candidate.name === name)!;
                    return mod.effectsByRank[mod.fusionLimit] ?? mod.effect;
                });
                const partialStackArcane = arcaneOptions.find((option) =>
                    option.arcane?.name === "Primary Frostbite" && option.rank === 5,
                )?.effect;
                const partialStackScore = debugScoreExpectedEncounter(
                    scoringWeapon,
                    partialStackEffects,
                    scenario.targetFaction,
                    scenario.targetProfileOverride,
                    conditionalState,
                    partialStackArcane,
                );
                // Galvanized Savvy caps at two stacks and lasts 20s; a >20s cycle keeps its modeled average below one stack.
                expect(partialStackScore.timeToKillSeconds).toBeGreaterThan(20);
            }
            if ("incarnonForm" in scenario) {
                expect(scoringWeapon.selectedAttackIncarnonAmmoCapacity, scenario.weaponName).toBe(24);
            }
            const slotPolarities = Array.from({ length: slotCount }, (_, index) => weapon!.polarities[index] ?? "");
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: false,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            let exhaustiveBest = debugScoreExpectedEncounter(
                scoringWeapon,
                [],
                scenario.targetFaction,
                scenario.targetProfileOverride,
                conditionalState,
            );
            const enumerate = (remaining: typeof candidates, ordered: typeof candidates) => {
                const ranks = ordered.map((mod) => mod.fusionLimit);
                const placement = assignModsToSlots(ordered, ranks, slotPolarities, slotCount, true, 3);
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
                        const score = debugScoreExpectedEncounter(
                            scoringWeapon,
                            effects,
                            scenario.targetFaction,
                            scenario.targetProfileOverride,
                            conditionalState,
                            option.effect,
                        );
                        if (betterEncounter(score, exhaustiveBest)) exhaustiveBest = score;
                    }
                }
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

            const optimized = optimizeBuild(scoringBaseWeapon, candidates, "timeToKill", slotCount, {
                targetFaction: scenario.targetFaction,
                targetProfileOverride: scenario.targetProfileOverride,
                conditionalState,
                buildForAttack: optimizerAttack,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: true,
                maxFormaCount: 3,
                optimizeExilus: false,
                optimizeArcane: true,
                arcaneCandidates,
                warframeArmor: 1500,
            });
            const optimizedEffects = optimized.slots.map((mod, index) => {
                if (!mod) return null;
                const rank = optimized.slotRanks[index] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            const optimizedScore = debugScoreExpectedEncounter(
                scoringWeapon,
                optimizedEffects,
                scenario.targetFaction,
                scenario.targetProfileOverride,
                conditionalState,
                optimized.arcane
                    ? getArcaneEffectAtRank(optimized.arcane, optimized.arcaneRank, 1500, true)
                    : null,
            );

            expect(optimized.capacityValid, scenario.weaponName).toBe(true);
            expect(countPolarityChanges(slotPolarities, optimized.slotPolarities), scenario.weaponName)
                .toBeLessThanOrEqual(3);
            expectTtkCloseTo(
                optimizedScore.timeToKillSeconds,
                exhaustiveBest.timeToKillSeconds,
                `${scenario.weaponName}: optimizer TTK should match the exhaustive legal subset`,
            );
            expect(optimizedScore.damagePerSecond, scenario.weaponName)
                .toBeCloseTo(exhaustiveBest.damagePerSecond, 8);
        }
    });


    it("matches seeded exhaustive three-slot mod-and-Arcane optima across weapon classes", { timeout: 3_600_000, tags: ["exhaustive"] }, () => {
        let seed = 20261122;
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
            { weaponName: "Braton Prime", faction: "Grineer", target: { health: 55_000, shields: 0, overguard: 0, armor: 2_400 }, mode: "realistic" as const, warframeArmor: 1_500, energyPercent: 100 },
            { weaponName: "Lex Prime", faction: "Corpus", target: { health: 24_000, shields: 30_000, overguard: 0, armor: 0 }, mode: "initial" as const, warframeArmor: 1_500, energyPercent: 100 },
            { weaponName: "Cedo", faction: "Grineer", target: { health: 90_000, shields: 0, overguard: 0, armor: 1_800 }, mode: "realistic" as const, warframeArmor: 1_500, energyPercent: 75 },
            { weaponName: "Broken War", faction: "Infested", target: { health: 80_000, shields: 0, overguard: 0, armor: 300 }, mode: "initial" as const, warframeArmor: 1_500, energyPercent: 50 },
        ];

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeTruthy();
            const attacks = weapon!.attacks.filter((attack) =>
                !attack.modelLimitation && !attack.autoSpoolTimingLimitation,
            );
            expect(attacks.length, `${scenario.weaponName} supported attack profiles`).toBeGreaterThan(0);
            const attack = attacks[Math.floor(random() * attacks.length)];
            const scoringWeapon = withSelectedAttack(weapon!, weapon!.attacks.indexOf(attack));
            const candidatePool = [...new Map(
                filterBuilderExpertVariants(getModsForWeapon(weapon!))
                    .filter((mod) => mod.isPveEligible !== false && mod.hasDamageEffect && !mod.isAura)
                    .filter((mod) => !/\/(?:beginner|flawed)\//i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => getUnmodeledDamageEffectLines(mod, mod.fusionLimit).length === 0)
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const candidates = shuffled(candidatePool).slice(0, 5);
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} candidate pool`).toBe(5);

            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            const slotCount = 3;
            const slotPolarities = weapon!.polarities.slice(0, slotCount);
            const conditionalState = { mode: scenario.mode };
            const energyContext = {
                warframeMaxEnergy: 1_000,
                warframeEnergyPercent: scenario.energyPercent,
            };
            const arcaneOptions = [
                { arcane: null as ArcaneEntry | null, rank: 0, effect: null as Partial<ModEffect> | null },
                ...getArcanesForWeapon(weapon!).flatMap((arcane) =>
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
            let legalLoadoutCount = 0;
            let exactArcaneScoreCount = 0;
            const scoredLoadoutSignatures = new Set<string>();
            const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
                const ranks = ordered.map((mod) => mod.fusionLimit);
                // Score one representative for each set and elemental order. The
                // optimizer treats non-element mod permutations as equivalent.
                const signature = getBeamStateSignature(ordered, ranks, true);
                if (!scoredLoadoutSignatures.has(signature)) {
                    scoredLoadoutSignatures.add(signature);
                    const placement = assignModsToSlots(ordered, ranks, slotPolarities, slotCount, false);
                    if (placement.slotMods.filter(Boolean).length === ordered.length) {
                        const capacity = computeCapacity(
                            capacityConfig,
                            placement.resultPolarities.map((polarity) => ({ polarity })),
                            placement.slotMods,
                            placement.slotRanks,
                        );
                        if (!capacity.overCapacity) {
                            legalLoadoutCount++;
                            const effects = placement.slotMods.map((mod, index) => {
                                if (!mod) return null;
                                const rank = placement.slotRanks[index] ?? mod.fusionLimit;
                                return mod.effectsByRank[rank] ?? mod.effect;
                            });
                            for (const option of arcaneOptions) {
                                exactArcaneScoreCount++;
                                const encounter = score(effects, option.effect);
                                const encounterRank = rankExpectedEncounter(
                                    encounter.timeToKillSeconds,
                                    encounter.damagePerSecond,
                                );
                                if (encounterRank > bestRank) {
                                    exhaustiveBest = encounter;
                                    bestRank = encounterRank;
                                }
                            }
                        }
                    }
                }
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
            expect(legalLoadoutCount, `${scenario.weaponName} seed ${scenarioIndex} legal subsets`).toBeGreaterThan(0);
            expect(exactArcaneScoreCount, `${scenario.weaponName} seed ${scenarioIndex} exact scores`)
                .toBeGreaterThan(legalLoadoutCount);

            const result = optimizeBuild(weapon!, candidates, "timeToKill", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride: scenario.target,
                conditionalState,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: false,
                optimizeExilus: false,
                optimizeArcane: true,
                arcaneCandidates: getArcanesForWeapon(weapon!),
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
            const optimizedRank = rankExpectedEncounter(
                optimizedScore.timeToKillSeconds,
                optimizedScore.damagePerSecond,
            );

            expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} capacity`).toBe(true);
            expect(optimizedRank, `${scenario.weaponName} seed ${scenarioIndex} ranked objective`).toBe(bestRank);
            expect(optimizedScore.timeToKillSeconds, `${scenario.weaponName} seed ${scenarioIndex} TTK`)
                .toBe(exhaustiveBest.timeToKillSeconds);
            if (exhaustiveBest.timeToKillSeconds === null) {
                expect(optimizedScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} DPS`)
                    .toBeCloseTo(exhaustiveBest.damagePerSecond, 8);
            }
        }
    });


    it("finds a viral-oriented scaling build for Nataruk against Grineer", { timeout: 60_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find(w => w.name === "Nataruk");
        expect(weapon).toBeTruthy();

        const attack = weapon!.attacks.find(a => a.name === "Perfect Shot");
        expect(attack).toBeTruthy();

        const result = optimizeBuild(weapon!, null, "scaling", 8, {
            targetFaction: "Grineer",
            allowForma: true,
            maxFormaCount: 9,
            optimizeArcane: true,
            buildForAttack: attack!,
        });

        const modNames = result.slots.map(mod => mod?.name).filter(Boolean);
        expect(modNames.some(name => name === "Primed Cryo Rounds" || name === "Cryo Rounds" || name === "Rime Rounds")).toBe(true);
        expect(modNames.some(name => name === "Infected Clip" || name === "Malignant Force")).toBe(true);
        expect(modNames.some(name => name === "Thermite Rounds" || name === "Hellfire")).toBe(true);
        expect(modNames).not.toContain("Radiated Reload");
        expect(result.capacityValid).toBe(true);

        const scoringWeapon = withSelectedAttack(weapon!, weapon!.attacks.indexOf(attack!));
        const optimizedEffects = result.slots.map((mod, index) => mod
            ? mod.effectsByRank[result.slotRanks[index]] ?? mod.effect
            : null);
        expect(debugScoreBuild(scoringWeapon, optimizedEffects, "scaling", "Grineer"))
            .toBeGreaterThan(debugScoreBuild(scoringWeapon, [], "scaling", "Grineer"));
    });
});

describe("seeded Swipe group optimizer oracle", () => {
    it("matches exact two-slot rank-limited winners across Kavat claws and entered group sizes", { timeout: 120_000, tags: ["exhaustive"] }, () => {
        let seed = 20261168;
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
            { weaponName: "Smeeta Claws", faction: "Grineer", targetCount: 1 },
            { weaponName: "Adarza Claws", faction: "Corpus", targetCount: 2 },
            { weaponName: "Vasca Claws", faction: "Infested", targetCount: 3 },
            { weaponName: "Smeeta Claws", faction: "Grineer", targetCount: 4 },
        ];

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeTruthy();
            expect(weapon!.tags).toContain("KAVAT_WEAPON");
            const swipe = getModsForWeapon(weapon!).find((mod) => mod.name === "Swipe");
            expect(swipe, `${scenario.weaponName} Swipe`).toBeDefined();
            const scoringWeapon = weapon!;
            const targetProfileOverride = { nearbySwipeTargetCount: scenario.targetCount };
            const conditionalState: ConditionalState = { mode: "realistic" };
            const scoringContext = {
                selectedAttackName: scoringWeapon.selectedAttackName,
                selectedAttackTrigger: scoringWeapon.trigger,
                selectedAttackIsAreaDamage: scoringWeapon.selectedAttackIsAreaDamage,
                targetFaction: scenario.faction,
                targetHasOverguard: false,
                selectedWeaponName: scoringWeapon.name,
                selectedSwipeTargetCount: scenario.targetCount,
            };
            const fullyModeledPool = [...new Map(
                filterBuilderExpertVariants(getModsForWeapon(weapon!))
                    .filter((mod) => mod.uniqueName !== swipe!.uniqueName && mod.isPveEligible !== false && mod.hasDamageEffect && !mod.isAura && mod.fusionLimit > 0)
                    .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
                        (["burst", "scaling"] as const).every((selectedGoal) =>
                            getUnmodeledDamageEffectLines(mod, rank, { ...scoringContext, selectedGoal }).length === 0
                        ) && getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length === 0
                    ))
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const candidates = [swipe!, ...shuffled(fullyModeledPool).slice(0, 3)];
            expect(candidates.length, `${scenario.weaponName} sampled-pool size`).toBe(4);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                Math.floor(random() * (Math.min(2, mod.fusionLimit) + 1)),
            ]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const slotCount = 2;
            const slotPolarities = weapon!.polarities.slice(0, slotCount);
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            let legalRankedLoadoutCount = 0;
            let maximumLegalSlotCount = 0;
            const bestScores = { burst: 0, scaling: 0 };
            const score = (goal: "burst" | "scaling", effects: (ModEffect | null)[]) =>
                debugScoreBuild(
                    scoringWeapon,
                    effects,
                    goal,
                    scenario.faction,
                    null,
                    targetProfileOverride,
                    conditionalState,
                );
            const scoreRanks = (ordered: ModEntry[], ranks: number[], index: number) => {
                if (index < ordered.length) {
                    const maxRank = ownedModMaxRankByUniqueName[ordered[index]!.uniqueName]!;
                    for (let rank = 0; rank <= maxRank; rank++) {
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
                bestScores.burst = Math.max(bestScores.burst, score("burst", effects));
                bestScores.scaling = Math.max(bestScores.scaling, score("scaling", effects));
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
            expect(legalRankedLoadoutCount, `${scenario.weaponName} seed ${scenarioIndex} legal ranked loadouts`).toBeGreaterThan(0);
            expect(maximumLegalSlotCount, `${scenario.weaponName} seed ${scenarioIndex} two-mod loadout`).toBe(slotCount);

            for (const goal of ["burst", "scaling"] as const) {
                const result = optimizeBuild(weapon!, candidates, goal, slotCount, {
                    targetFaction: scenario.faction,
                    conditionalState,
                    targetProfileOverride,
                    capacityConfig,
                    slotPolarities,
                    defaultSlotPolarities: slotPolarities,
                    allowForma: false,
                    allowNonMaxRank: true,
                    ownedModUniqueNames,
                    ownedModMaxRankByUniqueName,
                    optimizeExilus: false,
                    optimizeArcane: false,
                });
                const resultEffects = result.slots.map((mod, slotIndex) => {
                    if (!mod) return null;
                    const rank = result.slotRanks[slotIndex] ?? mod.fusionLimit;
                    return mod.effectsByRank[rank] ?? mod.effect;
                });
                const optimizedScore = score(goal, resultEffects);
                expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} ${goal} capacity`).toBe(true);
                for (const [slotIndex, mod] of result.slots.entries()) {
                    if (!mod) continue;
                    expect(result.slotRanks[slotIndex], `${scenario.weaponName} seed ${scenarioIndex} ${goal} owned rank`)
                        .toBeLessThanOrEqual(ownedModMaxRankByUniqueName[mod.uniqueName]!);
                }
                expect(optimizedScore, `${scenario.weaponName} seed ${scenarioIndex} exact ${goal} score`)
                    .toBeCloseTo(bestScores[goal], 8);
            }
        }
    });
});
