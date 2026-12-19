import { describe, expect, it } from "vitest";
import { getArcanesForWeapon } from "../../catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "../arcaneEffects";
import { buildIncarnonCandidateConfigs, getIncarnonRecordForWeapon, resolveIncarnonState, selectIncarnonSearchShortlist } from "../../catalog/incarnonCatalog";
import { filterBuilderExpertVariants, getModsForWeapon, getUnmodeledDamageEffectLines, type ModEffect, type ModEntry } from "../../catalog/modCatalog";
import { getUnmodeledScoringEffectLines, SENTIENT_BARRAGE_MOD_PATH } from "../../catalog/modEffectUtils";
import { getWeaponCatalog, withSelectedAttack } from "../../catalog/weaponCatalog";
import { assignModsToSlots, debugEvaluateFixedWindowDps, debugScoreBuild, debugScoreExpectedEncounter, getBeamStateSignature, optimizeBuild, rankExpectedEncounter, scoreOptimizerResultForConfiguration } from "../buildOptimizer";
import { computeCapacity, countPolarityChanges } from "../capacityCalc";
import { type ConditionalState } from "../damageCalc";
import { expectTtkCloseTo, debugEvaluateStrictFixedWindowDps, getElementOrderSensitiveModNames, keepsCanonicalElementOrder, optimizeCatalogWindowFixture, expectStrictWindowRescore } from "./buildOptimizerTestHelpers";

describe("Tennokai Cycle DPS objective", () => {

    it("matches seeded three-slot R0–R3 exact winners with Relentless Combination", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            { weapon: "Broken War", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
            { weapon: "Gram Prime", faction: "Corpus", target: { health: 250_000, shields: 250_000, overguard: 0, armor: 0 } },
            { weapon: "Lesion", faction: "Infested", target: { health: 250_000, shields: 0, overguard: 0, armor: 0 } },
            { weapon: "Nikana Prime", faction: "Grineer", target: { health: 250_000, shields: 0, overguard: 0, armor: 3_000 } },
        ];
        let seed = 20261163;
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
                1 + Math.floor(random() * Math.min(3, mod.fusionLimit)),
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
                    const group = mod.incompatibilityGroup;
                    if (group && selected.some((entry) => entry.mod.incompatibilityGroup === group)) continue;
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

    it("retains a sampled faction and Status Chance pair for mixed-pool windows", { timeout: 180_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 500_000, overguard: 500_000, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Torid",
            "Grenade Impact",
            "Corpus",
            target,
        );

        expect(result.capacityValid).toBe(true);
        expect(result.windowDpsScore).toBeGreaterThanOrEqual(39_365.29640165876 - 1e-7);
        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("uses a maintained Custom stack snapshot when optimizing fixed-window builds", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000, shields: 0, overguard: 0, armor: 3_000 };
        const conditionalState: ConditionalState = { mode: "custom", externalStacks: 5 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Braton Prime",
            "Normal Attack",
            "Grineer",
            target,
            conditionalState,
        );
        const independentScore = debugEvaluateFixedWindowDps(
            weapon,
            result.slots.map((mod, index) => mod
                ? mod.effectsByRank[result.slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
                : null),
            "Grineer",
            target,
            conditionalState,
            undefined,
            { includeStrictWindowBreakdown: true },
        );

        expect(result.capacityValid).toBe(true);
        expect(result.slots.some((mod) => mod?.name === "Galvanized Chamber")).toBe(true);
        expect(independentScore.strictWindowBreakdown?.damagePerSecond).toBeCloseTo(result.windowDpsScore!, 8);
        expect(independentScore.strictWindowBreakdown?.damageInWindow).toBeCloseTo(result.windowDpsDamage!, 8);
    });
});

describe("build optimizer scoring", () => {

    it("keeps the improved full-pool finite-TTK score with on-reload fire-rate candidates", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Braton Prime");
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
        expect(independentlyScored.timeToKillSeconds).toBeLessThan(2.119474794146);
    });


    it("keeps a better elemental/base-damage replacement slot in full-pool finite-TTK refinement", { timeout: 60000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Cedo");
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
        expect(independentlyScored.timeToKillSeconds!).toBeLessThanOrEqual(3.077209996270048 + 1e-8);
    });


    it("retains cross-class Expected TTK scores when Galvanized cadence affects shortlist ranking", { timeout: 120000, tags: ["exhaustive"] }, () => {
        const profiles = [
            { weaponName: "Nataruk", attackName: "Perfect Shot", maximumTtkSeconds: 2.3052605635735737 },
            { weaponName: "Torid", attackName: "Grenade Impact", maximumTtkSeconds: 4.754385964912281 },
        ];
        const target = { health: 100000, shields: 0, overguard: 0, armor: 3000 };
        const conditionalState = { mode: "realistic" as const };

        for (const profile of profiles) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === profile.weaponName);
            expect(weapon).toBeTruthy();
            const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === profile.attackName);
            expect(attackIndex).toBeGreaterThanOrEqual(0);
            const attack = weapon!.attacks[attackIndex]!;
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
            expect(result.encounterTimeToKillSeconds).toBe(independentlyScored.timeToKillSeconds);
            expect(independentlyScored.timeToKillSeconds).not.toBeNull();
            expect(independentlyScored.timeToKillSeconds).toBeLessThanOrEqual(profile.maximumTtkSeconds + 1e-8);
        }
    });


    it("optimizes Torid against the fixed Grineer target with its attached cloud stream", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Torid");
        expect(weapon).toBeTruthy();
        const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Grenade Impact");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const attack = weapon!.attacks[attackIndex]!;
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
        const independentlyScoredTtk = independentlyScored.timeToKillSeconds ?? Number.NaN;

        expect(result.capacityValid).toBe(true);
        expect(countPolarityChanges(weapon!.polarities, result.slotPolarities)).toBeLessThanOrEqual(3);
        expect(result.encounterTimeToKillSeconds).toBe(independentlyScored.timeToKillSeconds);
        expect(independentlyScoredTtk).toBeLessThan(5);
    });


    it("keeps the best Laetum evolution path in the refinement shortlist after path-specific optimization", { timeout: 1_800_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Laetum");
        expect(weapon).toBeTruthy();
        const selectedAttackIdx = weapon!.attacks.findIndex((attack) => /^normal attack$/i.test(attack.name));
        expect(selectedAttackIdx).toBeGreaterThanOrEqual(0);
        const record = getIncarnonRecordForWeapon(weapon!);
        expect(record).toBeTruthy();
        const configs = buildIncarnonCandidateConfigs(record!, {}, true);
        expect(configs).toHaveLength(81);

        const candidateNames = ["Barrel Diffusion", "Frostbite", "Hornet Strike", "Pistol Pestilence"];
        const candidates = candidateNames.map((name) => {
            const mod = filterBuilderExpertVariants(getModsForWeapon(weapon!)).find((entry) => entry.name === name);
            expect(mod, name).toBeTruthy();
            return mod!;
        });
        const arcaneNames = ["Secondary Deadhead", "Secondary Merciless"];
        const arcaneCandidates = arcaneNames.map((name) => {
            const arcane = getArcanesForWeapon(weapon!).find((entry) => entry.name === name);
            expect(arcane, name).toBeTruthy();
            return arcane!;
        });
        const target = { health: 83818, shields: 0, overguard: 0, armor: 2700 };
        const targetFaction = "Grineer";
        const conditionalState = { mode: "initial" as const };
        const slotPolarities = weapon!.polarities.slice(0, 3);
        const optimizerOptions = {
            targetFaction,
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
            optimizeExilus: false,
            optimizeArcane: true,
            arcaneCandidates,
            warframeArmor: 1500,
        };
        const baselineConfig = { unlockedTier: 0, selectedOptionsByTier: {} } as const;
        const signature = (config: typeof baselineConfig | (typeof configs)[number]) => Object.entries(config.selectedOptionsByTier)
            .sort(([left], [right]) => Number(left) - Number(right))
            .map(([tier, option]) => `${tier}:${option}`)
            .join("|");
        const run = (config: typeof baselineConfig | (typeof configs)[number]) => {
            const state = resolveIncarnonState(weapon!, selectedAttackIdx, config);
            const result = optimizeBuild(state.weapon, candidates, "timeToKill", 3, {
                ...optimizerOptions,
                buildForAttack: state.weapon.attacks[selectedAttackIdx] ?? null,
                preEquippedEffects: state.activeEffects,
            });
            expect(result.capacityValid, signature(config) || "baseline").toBe(true);
            return { config, state, result };
        };
        const score = (evaluated: ReturnType<typeof run>, fallback?: ReturnType<typeof run>) => scoreOptimizerResultForConfiguration({
            weapon: evaluated.state.weapon,
            result: evaluated.result,
            goal: "timeToKill",
            targetFaction,
            selectedAttackIdx,
            targetProfileOverride: target,
            conditionalState,
            preEquippedEffects: evaluated.state.activeEffects,
            warframeArmor: 1500,
            useFiniteEncounterResult: !fallback,
        });

        const baseline = run(baselineConfig);
        const screened = configs.map((config) => {
            const state = resolveIncarnonState(weapon!, selectedAttackIdx, config);
            const signatureValue = signature(config);
            return {
                signature: signatureValue,
                path: config.selectedOptionsByTier,
                candidate: config,
                score: score({ config, state, result: baseline.result }, baseline),
            };
        });
        const shortlist = selectIncarnonSearchShortlist(screened, [], 2);
        expect(shortlist).toHaveLength(2);

        const optimizedPaths = [baseline, ...configs.map(run)];
        const fullWinner = optimizedPaths.reduce((best, current) =>
            score(current) > score(best) ? current : best,
        );
        const shortlistSignatures = new Set([signature(baselineConfig), ...shortlist.map((entry) => entry.signature)]);
        const shortlistWinner = optimizedPaths
            .filter((entry) => shortlistSignatures.has(signature(entry.config)))
            .reduce((best, current) => score(current) > score(best) ? current : best);

        expect(score(shortlistWinner)).toBe(score(fullWinner));
        expect(shortlistWinner.result.encounterTimeToKillSeconds).toBe(fullWinner.result.encounterTimeToKillSeconds);
        expect(shortlistWinner.result.capacityValid).toBe(true);
    });


    it("drops a rank-zero Cedo mod when its removal improves finite Expected TTK", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Cedo");
        expect(weapon).toBeTruthy();
        const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Alt-Fire Glaive");
        expect(attackIndex).toBeGreaterThanOrEqual(0);
        const scoringWeapon = withSelectedAttack(weapon!, attackIndex);
        const candidateCatalog = [...new Map(
            filterBuilderExpertVariants(getModsForWeapon(weapon!))
                .filter((mod) => mod.isPveEligible !== false && mod.hasDamageEffect && !mod.isAura && mod.fusionLimit > 0)
                .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                .filter((mod) => Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
                    getUnmodeledDamageEffectLines(mod, rank).length === 0 &&
                    getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length === 0
                ))
                .map((mod) => [mod.uniqueName, mod] as const),
        ).values()];
        const candidates = ["Contagious Spread", "Incendiary Coat", "Shredder", "Blaze"].map((name) => {
            const mod = candidateCatalog.find((entry) => entry.name === name);
            expect(mod, name).toBeTruthy();
            return mod!;
        });
        const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
            mod.uniqueName,
            mod.name === "Blaze" ? 2 : 1,
        ]));
        const slotCount = 3;
        const slotPolarities = weapon!.polarities.slice(0, slotCount);
        const target = { health: 155_000, shields: 0, overguard: 0, armor: 1_800 };
        const energyContext = { warframeMaxEnergy: 1_000, warframeEnergyPercent: 50 };
        const arcaneCandidates = getArcanesForWeapon(weapon!);
        const result = optimizeBuild(weapon!, candidates, "timeToKill", slotCount, {
            targetFaction: "Grineer",
            targetProfileOverride: target,
            conditionalState: { mode: "realistic" },
            capacityConfig: {
                weaponRank: 10,
                hasCatalyst: false,
                masteryRank: 10,
                canOverLevel: weapon!.canOverLevel,
            },
            slotPolarities,
            defaultSlotPolarities: slotPolarities,
            allowForma: true,
            maxFormaCount: 1,
            allowNonMaxRank: true,
            ownedModUniqueNames: new Set(candidates.map((mod) => mod.uniqueName)),
            ownedModMaxRankByUniqueName,
            optimizeExilus: false,
            optimizeArcane: true,
            arcaneCandidates,
            warframeArmor: 1_500,
            ...energyContext,
            buildForAttack: scoringWeapon.attacks[attackIndex],
        });
        const effects = result.slots.map((mod, index) => {
            if (!mod) return null;
            const rank = result.slotRanks[index] ?? mod.fusionLimit;
            return mod.effectsByRank[rank] ?? mod.effect;
        });
        const arcaneEffect = result.arcane
            ? getArcaneEffectAtRank(result.arcane, result.arcaneRank, 1_500, true, energyContext)
            : null;
        const exact = debugScoreExpectedEncounter(
            scoringWeapon,
            effects,
            "Grineer",
            target,
            { mode: "realistic" },
            arcaneEffect,
        );

        expect(result.capacityValid).toBe(true);
        expect(countPolarityChanges(slotPolarities, result.slotPolarities.slice(0, slotCount))).toBeLessThanOrEqual(1);
        expect(result.arcane?.name).toBe("Primary Bulwark");
        expect(exact.timeToKillSeconds).not.toBeNull();
        expect(exact.timeToKillSeconds!).toBeLessThanOrEqual(142);
        expect(result.slots.some((mod) => mod?.name === "Shredder")).toBe(false);
        expect(result.slots.some((mod) => mod?.name === "Blaze")).toBe(true);
        expect(result.slots.some((mod) => mod?.name === "Incendiary Coat")).toBe(true);
    });


    it("matches a seeded five-mod, three-slot rank-limited Expected TTK oracle across weapon classes", { timeout: 900000, tags: ["exhaustive"] }, () => {
        let seed = 20261128;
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
            const candidates = shuffled(candidatePool).slice(0, 5);
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} candidate pool`).toBe(5);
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
            const scoredLoadoutSignatures = new Set<string>();
            const scoreRanks = (ordered: ModEntry[], ranks: number[], index: number) => {
                if (index < ordered.length) {
                    const maxRank = ownedModMaxRankByUniqueName[ordered[index].uniqueName];
                    for (let rank = 0; rank <= maxRank; rank++) {
                        ranks[index] = rank;
                        scoreRanks(ordered, ranks, index + 1);
                    }
                    return;
                }

                // Keep every owned rank and elemental sequence, but avoid scoring
                // duplicate permutations of order-independent mods.
                const signature = getBeamStateSignature(ordered, ranks, true);
                if (scoredLoadoutSignatures.has(signature)) return;
                scoredLoadoutSignatures.add(signature);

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


    it("matches seeded eight-mod, five-slot max-rank Expected TTK and 5s DPS oracles across weapon classes", { timeout: 900000, tags: ["exhaustive"] }, () => {
        let seed = 20261133;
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
            const candidates = shuffled(candidatePool).slice(0, 8);
            expect(candidates.length, `${scenario.weaponName} seed ${scenarioIndex} candidate pool`).toBe(8);
            const elementOrderSensitiveModNames = getElementOrderSensitiveModNames(
                candidates,
                Object.fromEntries(candidates.map((mod) => [mod.uniqueName, mod.fusionLimit])),
            );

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
                scoreLoadout(ordered);
                if (ordered.length >= slotCount) return;
                for (let index = 0; index < remaining.length; index++) {
                    const candidate = remaining[index];
                    // Preserve every candidate set and elemental order while avoiding
                    // repeated scores for permutations of order-independent mods.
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
            expect(legalLoadoutCount, `${scenario.weaponName} seed ${scenarioIndex} legal loadouts`)
                .toBeGreaterThan(0);
            expect(maximumLegalSlotCount, `${scenario.weaponName} seed ${scenarioIndex} five-slot loadout`)
                .toBe(5);
            expect(exactScoreCount, `${scenario.weaponName} seed ${scenarioIndex} exact scores`)
                .toBe(legalLoadoutCount);
            expect(exhaustiveBestWindow.damageInWindow, `${scenario.weaponName} seed ${scenarioIndex} uncapped 5s damage`)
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
            const optimizedRank = rankExpectedEncounter(optimizedScore.timeToKillSeconds, optimizedScore.damagePerSecond);
            const formaUsed = countPolarityChanges(slotPolarities, result.slotPolarities.slice(0, slotCount));

            expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} capacity`).toBe(true);
            expect(formaUsed, `${scenario.weaponName} seed ${scenarioIndex} Forma budget`).toBeLessThanOrEqual(maxFormaCount);
            for (const [slotIndex, mod] of result.slots.entries()) {
                if (!mod) continue;
                expect(result.slotRanks[slotIndex], `${scenario.weaponName} seed ${scenarioIndex} max rank`)
                    .toBe(mod.fusionLimit);
            }
            expect(optimizedRank, `${scenario.weaponName} seed ${scenarioIndex} exact five-slot TTK`)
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
                allowNonMaxRank: false,
                optimizeExilus: false,
                optimizeArcane: false,
                buildForAttack: attack,
            });
            const windowResultEffects = windowResult.slots.map((mod, slotIndex) => {
                if (!mod) return null;
                const rank = windowResult.slotRanks[slotIndex] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            const optimizedWindowScore = scoreWindow(windowResultEffects);
            const windowFormaUsed = countPolarityChanges(slotPolarities, windowResult.slotPolarities.slice(0, slotCount));

            expect(windowResult.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} 5s capacity`).toBe(true);
            expect(windowFormaUsed, `${scenario.weaponName} seed ${scenarioIndex} 5s Forma budget`)
                .toBeLessThanOrEqual(maxFormaCount);
            for (const [slotIndex, mod] of windowResult.slots.entries()) {
                if (!mod) continue;
                expect(windowResult.slotRanks[slotIndex], `${scenario.weaponName} seed ${scenarioIndex} 5s max rank`)
                    .toBe(mod.fusionLimit);
            }
            expect(optimizedWindowScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} exact five-slot 5s Avg DPS`)
                .toBeCloseTo(bestWindowDps, 8);
            expect(optimizedWindowScore.damageInWindow, `${scenario.weaponName} seed ${scenarioIndex} 5s total damage`)
                .toBeCloseTo(exhaustiveBestWindow.damageInWindow, 8);
        }
    });
});

describe("Battacor Sentient Barrage optimizer scope", () => {

    it("matches four seeded randomized two-slot rank-limited pools across target factions and charge snapshots", { timeout: 120_000, tags: ["exhaustive"] }, () => {
        let seed = 20261170;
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
        const battacor = getWeaponCatalog().find((weapon) => weapon.name === "Battacor")!;
        const altFire = withSelectedAttack(battacor, battacor.attacks.findIndex((attack) => attack.name === "Secondary Fire"));
        const sentientBarrage = getModsForWeapon(battacor).find((mod) => mod.path === SENTIENT_BARRAGE_MOD_PATH)!;
        const scenarios = [
            { faction: "Grineer", charges: 1, rankCap: 1 },
            { faction: "Corpus", charges: 2, rankCap: 2 },
            { faction: "Infested", charges: 3, rankCap: 1 },
            { faction: "Corrupted", charges: 3, rankCap: 2 },
        ] as const;

        for (const [scenarioIndex, scenario] of scenarios.entries()) {
            const conditionalState: ConditionalState = {
                mode: "realistic",
                battacorAltFireChargeCount: scenario.charges,
                sentientBarrageNextDischargeReady: true,
            };
            const scoringContext = {
                selectedWeaponName: altFire.name,
                selectedAttackName: altFire.selectedAttackName,
                selectedAttackTrigger: altFire.trigger,
                selectedAttackIsAreaDamage: altFire.selectedAttackIsAreaDamage,
                selectedGoal: "burst",
                targetFaction: scenario.faction,
                battacorAltFireChargeCount: scenario.charges,
                sentientBarrageNextDischargeReady: true,
            };
            const ordinaryPool = [...new Map(
                filterBuilderExpertVariants(getModsForWeapon(battacor))
                    .filter((mod) => mod.path !== SENTIENT_BARRAGE_MOD_PATH && mod.isPveEligible !== false && mod.hasDamageEffect && !mod.isAura && mod.fusionLimit > 0)
                    .filter((mod) => !/(?:^|\/)(?:beginner|flawed)(?:\/|$)/i.test(mod.path))
                    .filter((mod) => !mod.effect.targetFaction || mod.effect.targetFaction.toLowerCase() === scenario.faction.toLowerCase())
                    .filter((mod) => Array.from({ length: Math.min(2, mod.fusionLimit) + 1 }, (_, rank) => rank).every((rank) =>
                        getUnmodeledDamageEffectLines(mod, rank, scoringContext).length === 0 &&
                        getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length === 0
                    ))
                    .map((mod) => [mod.uniqueName, mod] as const),
            ).values()];
            const candidates = [sentientBarrage, ...shuffled(ordinaryPool).slice(0, 3)];
            expect(candidates.length, `seed ${scenarioIndex} candidate pool`).toBe(4);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                mod === sentientBarrage
                    ? scenario.rankCap
                    : Math.floor(random() * (Math.min(2, mod.fusionLimit) + 1)),
            ]));
            const ownedModUniqueNames = new Set(candidates.map((mod) => mod.uniqueName));
            const slotCount = 2;
            const score = (effects: (ModEffect | null)[]) =>
                debugScoreBuild(altFire, effects, "burst", scenario.faction, null, undefined, conditionalState);
            let bestScore = score([]);
            let legalRankedLoadoutCount = 0;
            const scoreRanks = (ordered: ModEntry[], ranks: number[], index: number) => {
                if (index < ordered.length) {
                    const mod = ordered[index]!;
                    const maximumRank = ownedModMaxRankByUniqueName[mod.uniqueName]!;
                    for (let rank = 0; rank <= maximumRank; rank++) {
                        if (getUnmodeledDamageEffectLines(mod, rank, scoringContext).length > 0) continue;
                        if (getUnmodeledScoringEffectLines(mod.effectsByRank[rank] ?? mod.effect).length > 0) continue;
                        ranks[index] = rank;
                        scoreRanks(ordered, ranks, index + 1);
                    }
                    return;
                }
                const placed = assignModsToSlots(ordered, ranks, ["", ""], slotCount, false);
                if (placed.slotMods.filter(Boolean).length !== ordered.length) return;
                legalRankedLoadoutCount++;
                const effects = placed.slotMods.map((mod, slotIndex) => {
                    if (!mod) return null;
                    const rank = placed.slotRanks[slotIndex] ?? mod.fusionLimit;
                    return mod.effectsByRank[rank] ?? mod.effect;
                });
                bestScore = Math.max(bestScore, score(effects));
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
            expect(legalRankedLoadoutCount, `seed ${scenarioIndex} legal ranked loadouts`).toBeGreaterThan(0);

            const result = optimizeBuild(altFire, candidates, "burst", slotCount, {
                targetFaction: scenario.faction,
                conditionalState,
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
            expect(result.capacityValid, `seed ${scenarioIndex} capacity`).toBe(true);
            expect(score(resultEffects), `seed ${scenarioIndex} exact winner`)
                .toBeCloseTo(bestScore, 8);
        }
    });
});
