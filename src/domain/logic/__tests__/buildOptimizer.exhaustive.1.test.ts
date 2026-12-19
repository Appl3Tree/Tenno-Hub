import { describe, expect, it } from "vitest";
import { getArcanesForWeapon } from "../../catalog/arcaneCatalog";
import type { ArcaneEntry } from "../../catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "../arcaneEffects";
import { filterBuilderExpertVariants, getModsForWeapon, getStancesForWeapon, getUnmodeledDamageEffectLines, type ModEffect, type ModEntry } from "../../catalog/modCatalog";
import { getUnmodeledScoringEffectLines } from "../../catalog/modEffectUtils";
import { getWeaponCatalog, withSelectedAttack } from "../../catalog/weaponCatalog";
import { assignModsToSlots, debugEvaluateExpectedEncounter, debugScoreBuild, debugScoreExpectedEncounter, optimizeBuild, rankExpectedEncounter } from "../buildOptimizer";
import { computeCapacity, countPolarityChanges } from "../capacityCalc";
import { type ConditionalState } from "../damageCalc";
import { debugEvaluateStrictFixedWindowDps, countFormaLikeUi, optimizeCatalogWindowFixture, expectStrictWindowRescore } from "./buildOptimizerTestHelpers";

describe("fixed-window DPS objective", () => {

    it("returns an exact strict-window score for a shield-heavy hybrid shotgun", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 1_000_000, overguard: 0, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Cedo",
            "Normal Attack",
            "Corpus",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("scores status damage in strict mixed-defense windows with the discrete pool model", { timeout: 90_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 500_000, overguard: 500_000, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Kuva Nukor",
            "Normal Attack",
            "Corpus",
            target,
        );

        expect(result.capacityValid).toBe(true);
        expect(result.windowDpsScore).toBeGreaterThanOrEqual(721_327.964512867 - 1e-6);
        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("retains sampled elemental/status and tempo/critical pairs for mixed defenses", { timeout: 360_000, tags: ["exhaustive"] }, () => {
        const target = {
            health: 2_000_000_000,
            shields: 500_000,
            overguard: 500_000,
            armor: 300,
            toxinBypassesShields: true,
        };
        const cases = [
            // The former Braton floor came from a Heavy Caliber build. That mod
            // is excluded while Accuracy's spread trade-off is unmodeled; use
            // the best current-eligible 256-pair sample as the quality floor.
            { weapon: "Braton Prime", attack: "Normal Attack", sampledScore: 88_652.86137235096 },
            { weapon: "Cedo", attack: "Normal Attack", sampledScore: 228_824.6958352276 },
        ] as const;

        for (const fixture of cases) {
            const { result, weapon } = optimizeCatalogWindowFixture(
                fixture.weapon,
                fixture.attack,
                "Corpus",
                target,
            );

            expect(result.capacityValid, fixture.weapon).toBe(true);
            expect(result.windowDpsScore, fixture.weapon).toBeGreaterThanOrEqual(fixture.sampledScore - 1e-7);
            expectStrictWindowRescore(result, weapon, "Corpus", target);
        }
    });
});

describe("build optimizer scoring", () => {

    it("keeps slot alternatives across outgoing effect families in melee Expected TTK refinement", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Gram Prime");
        expect(weapon).toBeDefined();
        const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Normal Attack");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const attack = weapon!.attacks[attackIndex];
        expect(attack).toBeDefined();
        const stance = getStancesForWeapon(weapon!).find((entry) => entry.name === "Rending Crane");
        expect(stance).toBeDefined();
        const target = { health: 100_000, shields: 0, overguard: 0, armor: 3_000 };
        const result = optimizeBuild(
            weapon!,
            filterBuilderExpertVariants(getModsForWeapon(weapon!)),
            "timeToKill",
            weapon!.baseSlotCount,
            {
                targetFaction: "Grineer",
                targetProfileOverride: target,
                conditionalState: { mode: "initial" },
                capacityConfig: {
                    weaponRank: 30,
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
                extraCapacitySlots: [{
                    mod: stance!,
                    rank: stance!.fusionLimit,
                    polarity: weapon!.stancePolarity ?? stance!.polarity ?? "",
                }],
            },
        );
        const scored = debugEvaluateExpectedEncounter(
            withSelectedAttack(weapon!, attackIndex),
            result.slots.map((mod, index) => mod
                ? mod.effectsByRank[result.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
                : null),
            "Grineer",
            target,
            { mode: "initial" },
        );

        expect(result.capacityValid).toBe(true);
        expect(countFormaLikeUi(
            weapon!,
            result.slotPolarities,
            weapon!.stancePolarity ?? "",
            result.exilusPolarity,
        )).toBeLessThanOrEqual(3);
        expect(scored.timeToKillSeconds).not.toBeNull();
        expect(scored.timeToKillSeconds!).toBeLessThanOrEqual(6.969777423779813 + 1e-8);
    });


    it("keeps the best finite-TTK fire-rate alternative with rank-limited inventory", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Helstrum");
        expect(weapon).toBeTruthy();
        const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Explosion");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const attack = weapon!.attacks[attackIndex]!;
        const target = { health: 100000, shields: 0, overguard: 0, armor: 3000 };
        const conditionalState = { mode: "realistic" as const };
        const candidates = filterBuilderExpertVariants(getModsForWeapon(weapon!));
        const vileAcceleration = candidates.find((mod) => mod.name === "Vile Acceleration");
        expect(vileAcceleration).toBeTruthy();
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
            ownedModRankCountsByUniqueName: { [vileAcceleration!.uniqueName]: { "3": 1 } },
            maxFormaCount: 3,
            optimizeArcane: false,
            optimizeExilus: false,
            buildForAttack: attack,
        });
        const selectedNames = result.mods.map((mod) => mod.name);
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
        expect(selectedNames).toContain("Spring-Loaded Chamber");
        expect(result.encounterTimeToKillSeconds).toBe(independentlyScored.timeToKillSeconds);
        expect(independentlyScored.timeToKillSeconds).not.toBeNull();
        expect(independentlyScored.timeToKillSeconds!).toBeLessThanOrEqual(59 + 1e-8);
    });


    it("scores optimized arcanes against final refined builds across weapon classes", { timeout: 180_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weaponName: "Braton Prime", targetFaction: "Grineer" },
            { weaponName: "Cedo", targetFaction: "Grineer" },
            { weaponName: "Laetum", targetFaction: "Corpus" },
            { weaponName: "Broken War", targetFaction: "Grineer" },
        ];

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeTruthy();

            const result = optimizeBuild(weapon!, null, "burst", 8, {
                targetFaction: scenario.targetFaction,
                capacityConfig: {
                    weaponRank: 30,
                    hasCatalyst: true,
                    masteryRank: 30,
                    canOverLevel: weapon!.canOverLevel,
                },
                slotPolarities: weapon!.polarities,
                defaultSlotPolarities: weapon!.polarities,
                allowCatalyst: true,
                allowForma: true,
                maxFormaCount: 3,
                optimizeExilus: true,
                optimizeArcane: true,
                buildForAttack: weapon!.attacks[0],
            });

            const effects = result.slots.map((mod, index) =>
                mod ? mod.effectsByRank[result.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect : null,
            );
            if (result.exilusMod) {
                effects.push(result.exilusMod.effectsByRank[result.exilusRank] ?? result.exilusMod.effect);
            }
            const scoreWithArcane = (effect: Partial<ModEffect> | null | undefined) =>
                debugScoreBuild(weapon!, effects, "burst", scenario.targetFaction, effect ?? null);

            let bestScore = scoreWithArcane(null);
            for (const arcane of getArcanesForWeapon(weapon!)) {
                for (let rank = 0; rank <= arcane.maxRank; rank++) {
                    const effect = getArcaneEffectAtRank(arcane, rank, undefined, true);
                    if (!effect || Object.keys(effect).length === 0) continue;
                    bestScore = Math.max(bestScore, scoreWithArcane(effect));
                }
            }

            const chosenEffect = result.arcane
                ? getArcaneEffectAtRank(result.arcane, result.arcaneRank, undefined, true)
                : null;
            expect(scoreWithArcane(chosenEffect), scenario.weaponName).toBeCloseTo(bestScore, 6);
            expect(result.capacityValid, scenario.weaponName).toBe(true);
        }
    });


    it("finds a coordinated mod-and-Arcane move exposed by the full-pool audit", { timeout: 120000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Braton Prime");
        expect(weapon).toBeTruthy();
        const candidateNames = ["Thermite Rounds", "Heavy Caliber", "Galvanized Chamber"];
        const catalogMods = filterBuilderExpertVariants(getModsForWeapon(weapon!));
        const candidates = candidateNames.map((name) => {
            const mod = catalogMods.find((entry) => entry.name === name);
            expect(mod, name).toBeTruthy();
            return mod!;
        });
        const targetFaction = "Grineer";
        const target = { health: 100_000, shields: 0, overguard: 0, armor: 3_000 };
        const conditionalState = { mode: "realistic" as const };
        const scoringWeapon = withSelectedAttack(weapon!, 0);
        const attack = weapon!.attacks[0] ?? null;
        const capacityConfig = {
            weaponRank: 30,
            hasCatalyst: true,
            masteryRank: 30,
            canOverLevel: weapon!.canOverLevel,
        };
        const slotCount = 2;
        const slotPolarities = weapon!.polarities.slice(0, slotCount);
        const energyContext = { warframeMaxEnergy: 1_000, warframeEnergyPercent: 100 };
        const arcanes = getArcanesForWeapon(weapon!);
        const arcaneOptions = [
            null,
            ...arcanes.flatMap((arcane) =>
                Array.from({ length: arcane.maxRank + 1 }, (_, rank) => ({
                    arcane,
                    rank,
                    effect: getArcaneEffectAtRank(arcane, rank, 1_500, true, energyContext),
                })).filter((option) => option.effect && Object.keys(option.effect).length > 0 &&
                    getUnmodeledScoringEffectLines(option.effect).length === 0),
            ),
        ];
        const score = (effects: (ModEffect | null)[], arcaneEffect: Partial<ModEffect> | null) =>
            debugScoreExpectedEncounter(
                scoringWeapon,
                effects,
                targetFaction,
                target,
                conditionalState,
                arcaneEffect,
            );
        let exhaustiveBest = score([], null);
        const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
            const ranks = ordered.map((mod) => mod.fusionLimit);
            const placement = assignModsToSlots(ordered, ranks, slotPolarities, slotCount, false);
            if (placement.slotMods.filter(Boolean).length === ordered.length) {
                const capacity = computeCapacity(
                    capacityConfig,
                    placement.resultPolarities.map((polarity) => ({ polarity })),
                    placement.slotMods,
                    placement.slotRanks,
                );
                if (!capacity.overCapacity) {
                    const effects = placement.slotMods.map((mod, index) => {
                        if (!mod) return null;
                        const rank = placement.slotRanks[index] ?? mod.fusionLimit;
                        return mod.effectsByRank[rank] ?? mod.effect;
                    });
                    for (const option of arcaneOptions) {
                        const effect = option
                            ? getArcaneEffectAtRank(option.arcane, option.rank, 1_500, true, energyContext)
                            : null;
                        const candidateScore = score(effects, effect);
                        if (rankExpectedEncounter(candidateScore.timeToKillSeconds, candidateScore.damagePerSecond) >
                            rankExpectedEncounter(exhaustiveBest.timeToKillSeconds, exhaustiveBest.damagePerSecond)) {
                            exhaustiveBest = candidateScore;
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

        const result = optimizeBuild(weapon!, candidates, "timeToKill", slotCount, {
            targetFaction,
            targetProfileOverride: target,
            conditionalState,
            capacityConfig,
            slotPolarities,
            defaultSlotPolarities: slotPolarities,
            allowForma: false,
            optimizeExilus: false,
            optimizeArcane: true,
            arcaneCandidates: arcanes,
            warframeArmor: 1_500,
            ...energyContext,
            buildForAttack: attack,
        });
        const resultEffects = result.slots.map((mod, index) => {
            if (!mod) return null;
            const rank = result.slotRanks[index] ?? mod.fusionLimit;
            return mod.effectsByRank[rank] ?? mod.effect;
        });
        const resultArcaneEffect = result.arcane
            ? getArcaneEffectAtRank(result.arcane, result.arcaneRank, 1_500, true, energyContext)
            : null;
        const resultScore = score(resultEffects, resultArcaneEffect);

        expect(result.capacityValid).toBe(true);
        expect(result.slots.flatMap((mod) => mod ? [mod.name] : [])).toContain("Galvanized Chamber");
        expect(result.arcane?.name).toBe("Primary Bulwark");
        expect(resultScore.timeToKillSeconds).toBe(exhaustiveBest.timeToKillSeconds);
    });


    it("matches seeded exhaustive joint mod-and-Arcane optima across weapon classes", { timeout: 3_600_000, tags: ["exhaustive"] }, () => {
        let seed = 20261121;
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
            { weaponName: "Braton Prime", faction: "Infested", target: { health: 120_000, shields: 0, overguard: 0, armor: 200 }, mode: "fullyStacked" as const, warframeArmor: 0, energyPercent: 50 },
            { weaponName: "Lex Prime", faction: "Corpus", target: { health: 24_000, shields: 30_000, overguard: 0, armor: 0 }, mode: "initial" as const, warframeArmor: 1_500, energyPercent: 100 },
            { weaponName: "Lex Prime", faction: "Grineer", target: { health: 100_000, shields: 0, overguard: 0, armor: 3_000 }, mode: "realistic" as const, warframeArmor: 0, energyPercent: 50 },
            { weaponName: "Cedo", faction: "Grineer", target: { health: 90_000, shields: 0, overguard: 0, armor: 1_800 }, mode: "realistic" as const, warframeArmor: 1_500, energyPercent: 75 },
            { weaponName: "Cedo", faction: "Corpus", target: { health: 35_000, shields: 35_000, overguard: 0, armor: 0 }, mode: "fullyStacked" as const, warframeArmor: 0, energyPercent: 100 },
            { weaponName: "Broken War", faction: "Infested", target: { health: 80_000, shields: 0, overguard: 0, armor: 300 }, mode: "initial" as const, warframeArmor: 1_500, energyPercent: 50 },
            { weaponName: "Broken War", faction: "Grineer", target: { health: 160_000, shields: 0, overguard: 0, armor: 2_700 }, mode: "fullyStacked" as const, warframeArmor: 0, energyPercent: 100 },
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
            const candidates = shuffled(candidatePool).slice(0, 4);
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} candidate pool`).toBe(4);

            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            const slotCount = 2;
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
            let legalLoadoutCount = 0;
            const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
                const ranks = ordered.map((mod) => mod.fusionLimit);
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
                            const encounter = score(effects, option.effect);
                            if (rankExpectedEncounter(encounter.timeToKillSeconds, encounter.damagePerSecond) >
                                rankExpectedEncounter(exhaustiveBest.timeToKillSeconds, exhaustiveBest.damagePerSecond)) {
                                exhaustiveBest = encounter;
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

            expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} capacity`).toBe(true);
            expect(optimizedScore.timeToKillSeconds, `${scenario.weaponName} seed ${scenarioIndex} TTK`)
                .toBe(exhaustiveBest.timeToKillSeconds);
            if (exhaustiveBest.timeToKillSeconds === null) {
                expect(optimizedScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} DPS`)
                    .toBeCloseTo(exhaustiveBest.damagePerSecond, 8);
            }
        }
    });


    it("matches a seeded exhaustive three-slot joint mod-and-Arcane oracle for 5s Avg DPS", { timeout: 300000, tags: ["exhaustive"] }, () => {
        let seed = 20261123;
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
            const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
                const ranks = ordered.map((mod) => mod.fusionLimit);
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
                            exhaustiveBest = Math.max(exhaustiveBest, score(effects, option.effect));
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
            expect(exactArcaneScoreCount, `${scenario.weaponName} seed ${scenarioIndex} exact Arcane scores`)
                .toBeGreaterThan(legalLoadoutCount);

            const result = optimizeBuild(weapon!, candidates, "windowDps", slotCount, {
                targetFaction: scenario.faction,
                targetProfileOverride: scenario.target,
                conditionalState,
                capacityConfig,
                slotPolarities,
                defaultSlotPolarities: slotPolarities,
                allowForma: false,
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

            expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} capacity`).toBe(true);
            expect(optimizedScore, `${scenario.weaponName} seed ${scenarioIndex} exact 5s Avg DPS`)
                .toBeCloseTo(exhaustiveBest, 7);
            expect(result.windowDpsScore, `${scenario.weaponName} seed ${scenarioIndex} reported score`)
                .toBeCloseTo(exhaustiveBest, 7);
        }
    });


    it("keeps Exilus-assisted Expected TTK builds within capacity and the total Forma cap", { timeout: 60000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weaponName: "Kuva Ogris", attackName: "Rocket Explosion" },
            { weaponName: "Nataruk", attackName: "Perfect Shot" },
        ];

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeTruthy();
            const attack = weapon!.attacks.find((entry) => entry.name === scenario.attackName);
            expect(attack, `${scenario.weaponName} / ${scenario.attackName}`).toBeTruthy();
            const capacityConfig = {
                weaponRank: weapon!.canOverLevel ? 40 : 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            const result = optimizeBuild(
                weapon!,
                filterBuilderExpertVariants(getModsForWeapon(weapon!)),
                "timeToKill",
                8,
                {
                    targetFaction: "Grineer",
                    capacityConfig,
                    slotPolarities: weapon!.polarities,
                    defaultSlotPolarities: weapon!.polarities,
                    allowCatalyst: true,
                    allowForma: true,
                    maxFormaCount: 3,
                    optimizeExilus: true,
                    exilusPolarity: "",
                    optimizeArcane: true,
                    arcaneCandidates: getArcanesForWeapon(weapon!),
                    buildForAttack: attack!,
                    conditionalState: { mode: "initial" },
                },
            );
            const capacity = computeCapacity(
                capacityConfig,
                [...result.slotPolarities.map((polarity) => ({ polarity })), { polarity: result.exilusPolarity }],
                [...result.slots, result.exilusMod],
                [...result.slotRanks, result.exilusMod ? result.exilusRank : 0],
            );

            expect(result.capacityValid, scenario.weaponName).toBe(true);
            expect(capacity.overCapacity, scenario.weaponName).toBe(false);
            expect(
                countFormaLikeUi(weapon!, result.slotPolarities, "", result.exilusPolarity),
                scenario.weaponName,
            ).toBeLessThanOrEqual(3);
        }
    });
});
