import { describe, expect, it } from "vitest";
import { filterBuilderExpertVariants, getModsForWeapon, getUnmodeledDamageEffectLines, type ModEffect, type ModEntry } from "../../catalog/modCatalog";
import { getUnmodeledScoringEffectLines } from "../../catalog/modEffectUtils";
import { getWeaponCatalog, withSelectedAttack } from "../../catalog/weaponCatalog";
import { emptyEffect } from "../../catalog/modCatalog";
import { assignModsToSlots, debugEvaluateFixedWindowDps, debugScoreBuild, debugScoreExpectedEncounter, optimizeBuild, rankExpectedEncounter } from "../buildOptimizer";
import { computeCapacity, countPolarityChanges } from "../capacityCalc";
import { type ConditionalState } from "../damageCalc";
import { expectTtkCloseTo, makeWeapon, debugEvaluateStrictFixedWindowDps, getElementOrderSensitiveModNames, keepsCanonicalElementOrder, optimizeCatalogWindowFixture, expectStrictWindowRescore } from "./buildOptimizerTestHelpers";

describe("fixed-window DPS objective", () => {

    it("returns a legal strict-window build for shielded Kuva Nukor", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 1_000_000, overguard: 0, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Kuva Nukor",
            "Normal Attack",
            "Corpus",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("returns a legal strict-window build for shielded Nataruk Perfect Shot", { timeout: 300_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 1_000_000, overguard: 0, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Nataruk",
            "Perfect Shot",
            "Corpus",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("returns an exact strict-window score for an explosive weapon", { timeout: 900_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000_000, shields: 1_000_000, overguard: 0, armor: 300 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Acceltra Prime",
            "Rocket Explosion",
            "Corpus",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("returns a strict-window score for a shielded heavy-slam build", { timeout: 600_000, tags: ["exhaustive"] }, () => {
        const target = { health: 2_000_000, shields: 2_000_000, overguard: 0, armor: 0 };
        const { result, weapon } = optimizeCatalogWindowFixture(
            "Arca Titron",
            "Heavy Slam Attack",
            "Corpus",
            target,
        );

        expectStrictWindowRescore(result, weapon, "Corpus", target);
    });


    it("retains sampled same-family and lock-interaction pair improvements for mixed defenses", { timeout: 180_000, tags: ["exhaustive"] }, () => {
        const mixedDefenseTarget = { health: 2_000_000_000, shields: 500_000, overguard: 500_000, armor: 300 };
        const cases = [
            { weapon: "Laetum", attack: "Normal Attack", sampledScore: 300_402.08700007 },
            { weapon: "Verglas Prime", attack: "Normal Attack", sampledScore: 185_674.67612489022 },
        ] as const;

        for (const fixture of cases) {
            const { result, weapon } = optimizeCatalogWindowFixture(
                fixture.weapon,
                fixture.attack,
                "Corpus",
                mixedDefenseTarget,
            );

            expect(result.capacityValid, fixture.weapon).toBe(true);
            expect(result.windowDpsScore, fixture.weapon).toBeGreaterThanOrEqual(fixture.sampledScore - 1e-7);
            expectStrictWindowRescore(result, weapon, "Corpus", mixedDefenseTarget);
        }
    });
});

describe("build optimizer scoring", () => {

    it("closes mixed-defense Expected TTK on an exact one-mod neighborhood", { timeout: 600000, tags: ["exhaustive"] }, () => {
        const weapon = getWeaponCatalog().find((entry) => entry.name === "Acceltra Prime");
        expect(weapon).toBeTruthy();
        const attackIndex = weapon!.attacks.findIndex((attack) => attack.name === "Rocket Explosion");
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
        expect(independentlyScored.timeToKillSeconds).toBeLessThanOrEqual(5.336842105263158);
    });


    it("matches the exhaustive finite-encounter optimum for a five-mod legal subset", { timeout: 120_000, tags: ["exhaustive"] }, () => {
        const weapon = makeWeapon({
            fireRate: 4,
            magazineSize: 40,
            reloadTime: 1.5,
        });
        const definitions = [
            ["Damage", { ...emptyEffect(), damageBonus: 0.4 }],
            ["Multishot", { ...emptyEffect(), multishotBonus: 0.6 }],
            ["Critical", { ...emptyEffect(), critChanceBonus: 0.5 }],
            ["Heat", { ...emptyEffect(), heatBonus: 0.7, statusChanceBonus: 0.2 }],
            ["Viral", { ...emptyEffect(), coldBonus: 0.4, toxinBonus: 0.4, statusChanceBonus: 0.5 }],
        ] as const;
        const candidates: ModEntry[] = definitions.map(([name, effect]) => ({
            uniqueName: `/Test/ExpectedTTK/${name}`,
            path: `/Test/ExpectedTTK/${name}`,
            name,
            compatBucket: "Rifle",
            rawCompatName: "Rifle",
            polarity: "",
            rarity: "Common",
            drain: 1,
            baseDrain: 1,
            fusionLimit: 0,
            statsLabel: "",
            statsTextByRank: [""],
            effectsByRank: [effect],
            effect,
            hasDamageEffect: true,
            isAura: false,
            isExilus: false,
            isStance: false,
            incompatibilityGroup: name,
            compatibilityTags: [],
            incompatibilityTags: [],
        }));
        const target = {
            health: 30000,
            shields: 80000,
            overguard: 0,
            armor: 2400,
            toxinBypassesShields: true,
        };
        const targetFaction = "Grineer";
        const betterEncounter = (
            candidate: ReturnType<typeof debugScoreExpectedEncounter>,
            incumbent: ReturnType<typeof debugScoreExpectedEncounter>,
        ) => candidate.timeToKillSeconds !== null
            ? incumbent.timeToKillSeconds === null || candidate.timeToKillSeconds < incumbent.timeToKillSeconds - 1e-9
            : incumbent.timeToKillSeconds === null && candidate.damagePerSecond > incumbent.damagePerSecond + 1e-9;

        let exhaustiveBest = debugScoreExpectedEncounter(weapon, [], targetFaction, target);
        const enumerate = (remaining: ModEntry[], ordered: ModEntry[]) => {
            const score = debugScoreExpectedEncounter(
                weapon,
                ordered.map((mod) => mod.effect),
                targetFaction,
                target,
            );
            if (betterEncounter(score, exhaustiveBest)) exhaustiveBest = score;
            if (ordered.length === 3) return;
            for (const candidate of remaining) {
                enumerate(
                    remaining.filter((entry) => entry !== candidate),
                    [...ordered, candidate],
                );
            }
        };
        enumerate(candidates, []);

        const capacityConfig = {
            weaponRank: 30,
            hasCatalyst: true,
            masteryRank: 30,
            canOverLevel: false,
        };
        const result = optimizeBuild(weapon, candidates, "timeToKill", 3, {
            targetFaction,
            targetProfileOverride: target,
            capacityConfig,
            slotPolarities: ["", "", ""],
            defaultSlotPolarities: ["", "", ""],
            allowForma: false,
            optimizeExilus: false,
            optimizeArcane: false,
        });
        const optimizedScore = debugScoreExpectedEncounter(
            weapon,
            result.slots.flatMap((mod, index) => mod ? [mod.effectsByRank[result.slotRanks[index]] ?? mod.effect] : []),
            targetFaction,
            target,
        );

        expect(result.capacityValid).toBe(true);
        expect(result.slots.filter(Boolean)).toHaveLength(3);
        expect(optimizedScore.timeToKillSeconds).toBe(exhaustiveBest.timeToKillSeconds);
        expect(optimizedScore.damagePerSecond).toBeCloseTo(exhaustiveBest.damagePerSecond, 8);
    });


    it("matches nine-candidate five-slot exhaustive legal-build oracles across representative attack modes", { timeout: 60000, tags: ["exhaustive"] }, () => {
        const scenarios = [
            {
                weaponName: "Braton Prime",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 4500, shields: 0, overguard: 0, armor: 950 },
                modNames: ["Serration", "Split Chamber", "Vital Sense", "Hellfire", "Malignant Force", "Point Strike", "Stormbringer", "Heavy Caliber", "Hunter Munitions"],
            },
            {
                weaponName: "Cedo",
                attackName: "Glaive Radial Attack",
                targetFaction: "Grineer",
                targetProfileOverride: {
                    health: 18000,
                    shields: 0,
                    overguard: 5000,
                    armor: 1300,
                    statusImmuneTypes: ["radiation"],
                    statusStackCaps: { cold: 4 },
                },
                modNames: ["Primed Point Blank", "Hell's Chamber", "Toxic Barrage", "Frigid Blast", "Primed Charged Shell", "Vigilante Armaments", "Galvanized Savvy", "Blaze", "Primed Ravage"],
            },
            {
                weaponName: "Phantasma Prime",
                attackName: "Plasma Bomb Explosion",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 12000, shields: 0, overguard: 0, armor: 1200 },
                modNames: ["Primed Point Blank", "Hell's Chamber", "Shotgun Barrage", "Frigid Blast", "Toxic Barrage", "Vigilante Armaments", "Galvanized Savvy", "Blaze", "Primed Ravage"],
            },
            {
                weaponName: "Phantasma Prime",
                attackName: "Beam",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 65000, shields: 0, overguard: 0, armor: 2400 },
                modNames: ["Primed Point Blank", "Hell's Chamber", "Shotgun Barrage", "Frigid Blast", "Toxic Barrage", "Vigilante Armaments", "Galvanized Savvy", "Blaze", "Primed Ravage"],
            },
            {
                weaponName: "Laetum",
                targetFaction: "Corpus",
                targetProfileOverride: { health: 7200, shields: 10800, overguard: 0, armor: 0, toxinBypassesShields: true },
                modNames: ["Hornet Strike", "Barrel Diffusion", "Lethal Torrent", "Primed Heated Charge", "Pistol Pestilence", "Galvanized Diffusion", "Primed Target Cracker", "Galvanized Shot", "Primed Pistol Gambit"],
            },
            {
                weaponName: "Rubico Prime",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 9000, shields: 0, overguard: 0, armor: 1800 },
                modNames: ["Serration", "Split Chamber", "Vital Sense", "Point Strike", "Stormbringer", "Primed Cryo Rounds", "Malignant Force", "Heavy Caliber", "Hunter Munitions"],
            },
            {
                weaponName: "Epitaph",
                attackName: "Charged Shot",
                targetFaction: "Corpus",
                targetProfileOverride: { health: 12500, shields: 25000, overguard: 0, armor: 0, toxinBypassesShields: true },
                modNames: ["Hornet Strike", "Barrel Diffusion", "Lethal Torrent", "Primed Heated Charge", "Pistol Pestilence", "Galvanized Diffusion", "Primed Target Cracker", "Deep Freeze", "Hemorrhage"],
            },
            {
                weaponName: "Acrid",
                attackName: "Normal Attack",
                targetFaction: "Corpus",
                targetProfileOverride: { health: 7200, shields: 10800, overguard: 0, armor: 0, toxinBypassesShields: true },
                modNames: ["Hornet Strike", "Barrel Diffusion", "Galvanized Diffusion", "Lethal Torrent", "Semi-Pistol Cannonade", "Primed Expel Corpus", "Pistol Elementalist", "Sure Shot", "Toxic Sequence"],
            },
            {
                weaponName: "Hystrix Prime",
                attackName: "Fire Quill",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 18000, shields: 0, overguard: 0, armor: 1300 },
                modNames: ["Hornet Strike", "Barrel Diffusion", "Galvanized Diffusion", "Lethal Torrent", "Primed Heated Charge", "Pistol Pestilence", "Ice Storm", "Pistol Elementalist", "Augur Seeker"],
            },
            {
                weaponName: "Broken War",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 45000, shields: 0, overguard: 0, armor: 1800 },
                modNames: ["Primed Pressure Point", "Blood Rush", "Weeping Wounds", "Organ Shatter", "Condition Overload", "Primed Reach", "Gladiator Might", "Shocking Touch", "Vicious Frost"],
            },
            {
                weaponName: "Gram Prime",
                attackName: "Heavy Slam Attack",
                targetFaction: "Grineer",
                targetProfileOverride: { health: 4000, shields: 0, overguard: 2000, armor: 500, statusStackCaps: { cold: 4 } },
                modNames: ["Primed Pressure Point", "Blood Rush", "Weeping Wounds", "Organ Shatter", "Condition Overload", "Primed Reach", "Gladiator Might", "Killing Blow", "Amalgam Organ Shatter"],
            },
        ] as const;

        for (const scenario of scenarios) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === scenario.weaponName);
            expect(weapon, scenario.weaponName).toBeTruthy();
            const candidates = scenario.modNames.map((name) => {
                const mod = filterBuilderExpertVariants(getModsForWeapon(weapon!)).find((entry) => entry.name === name);
                expect(mod, scenario.weaponName + ": " + name).toBeTruthy();
                return mod!;
            }).filter((mod) => getUnmodeledDamageEffectLines(mod, mod.fusionLimit).length === 0);
            const attackName = "attackName" in scenario ? scenario.attackName : undefined;
            const attack = attackName
                ? weapon!.attacks.find((entry) => entry.name === attackName)
                : undefined;
            expect(attackName ? attack : true, scenario.weaponName + ": attack").toBeTruthy();
            const scoringWeapon = attack
                ? withSelectedAttack(weapon!, weapon!.attacks.indexOf(attack))
                : weapon!;
            const capacityConfig = {
                weaponRank: 30,
                hasCatalyst: true,
                masteryRank: 30,
                canOverLevel: weapon!.canOverLevel,
            };
            let exhaustiveBest = debugScoreBuild(scoringWeapon, [], "burst", scenario.targetFaction, null, scenario.targetProfileOverride);
            let exhaustiveBestNames: string[] = [];
            const checkedPlacementKeys = new Set<string>();
            const hasElementContribution = (effect: Partial<Pick<ModEffect, "heatBonus" | "coldBonus" | "electricityBonus" | "toxinBonus">> | undefined) =>
                (effect?.heatBonus ?? 0) > 0 ||
                (effect?.coldBonus ?? 0) > 0 ||
                (effect?.electricityBonus ?? 0) > 0 ||
                (effect?.toxinBonus ?? 0) > 0;
            const isElementContributor = (mod: ModEntry) => {
                const effect = mod.effectsByRank[mod.fusionLimit] ?? mod.effect;
                return hasElementContribution(effect) ||
                    (effect.conditionalEffects ?? []).some((conditional) => hasElementContribution(conditional.stats));
            };
            const enumerate = (remaining: typeof candidates, ordered: typeof candidates) => {
                if (ordered.length > 0) {
                    // The capacity DP explores all placements for non-element mods, so their input order
                    // cannot change feasibility. Score order-sensitive elemental sequences separately,
                    // but visit each remaining non-element mod set only once.
                    const elementOrder = ordered.filter(isElementContributor).map((mod) => mod.uniqueName);
                    const nonElementSet = ordered.filter((mod) => !isElementContributor(mod)).map((mod) => mod.uniqueName).sort();
                    const placementKey = `${elementOrder.join("|")}::${nonElementSet.join("|")}`;
                    if (checkedPlacementKeys.has(placementKey)) return;
                    checkedPlacementKeys.add(placementKey);
                }
                const ranks = ordered.map((mod) => mod.fusionLimit);
                const placement = assignModsToSlots(ordered, ranks, weapon!.polarities, 5, false);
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
                    const score = debugScoreBuild(
                        scoringWeapon,
                        effects,
                        "burst",
                        scenario.targetFaction,
                        null,
                        scenario.targetProfileOverride,
                    );
                    if (score > exhaustiveBest) {
                        exhaustiveBest = score;
                        exhaustiveBestNames = placement.slotMods.flatMap((mod) => mod ? [mod.name] : []);
                    }
                }
                if (ordered.length >= 5) return;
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

            const optimized = optimizeBuild(weapon!, candidates, "burst", 5, {
                targetFaction: scenario.targetFaction,
                targetProfileOverride: scenario.targetProfileOverride,
                buildForAttack: attack,
                capacityConfig,
                slotPolarities: weapon!.polarities,
                defaultSlotPolarities: weapon!.polarities,
                optimizeExilus: false,
                optimizeArcane: false,
            });
            const optimizedEffects = optimized.slots.map((mod, index) => {
                if (!mod) return null;
                const rank = optimized.slotRanks[index] ?? mod.fusionLimit;
                return mod.effectsByRank[rank] ?? mod.effect;
            });
            const optimizedScore = debugScoreBuild(
                scoringWeapon,
                optimizedEffects,
                "burst",
                scenario.targetFaction,
                null,
                scenario.targetProfileOverride,
            );

            expect(optimized.capacityValid, scenario.weaponName).toBe(true);
            expect(optimizedScore, `${scenario.weaponName}: best proxy ${exhaustiveBestNames.join(", ")}; optimizer ${optimized.mods.map((mod) => mod.name).join(", ")}`).toBeCloseTo(exhaustiveBest, 7);
        }
    });


    it("matches seeded five-mod, five-slot R1-R2-owned Expected TTK oracles across weapon classes", { timeout: 900000, tags: ["exhaustive"] }, () => {
        let seed = 20261154;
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


    it("matches seeded Cedo and Broken War five-mod, five-slot mixed R1-R3-owned Expected TTK oracles", { timeout: 1200000, tags: ["exhaustive"] }, () => {
        let seed = 20261157;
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


    it("matches seeded four-mod, four-slot owned-rank Expected TTK and 5s DPS oracles across weapon classes", { timeout: 600000, tags: ["exhaustive"] }, () => {
        let seed = 20261149;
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
                if (candidates.length === 4) break;
            }
            expect(candidates.length, scenario.weaponName + " seeded candidate pool").toBe(4);
            const ownedModMaxRankByUniqueName = Object.fromEntries(candidates.map((mod) => [
                mod.uniqueName,
                1 + Math.floor(random() * Math.min(3, mod.fusionLimit)),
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


    it("matches a seeded six-mod, four-slot max-rank 5s Avg DPS oracle across weapon classes", { timeout: 300000, tags: ["exhaustive"] }, () => {
        let seed = 20261130;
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
            { weaponName: "Braton Prime", faction: "Grineer", target: { health: 1_000_000, shields: 0, overguard: 0, armor: 2_700 }, mode: "realistic" as const },
            { weaponName: "Lex Prime", faction: "Corpus", target: { health: 1_000_000, shields: 1_000_000, overguard: 0, armor: 0 }, mode: "initial" as const },
            { weaponName: "Cedo", faction: "Grineer", target: { health: 1_000_000, shields: 0, overguard: 0, armor: 2_100 }, mode: "realistic" as const },
            { weaponName: "Broken War", faction: "Infested", target: { health: 1_000_000, shields: 0, overguard: 0, armor: 300 }, mode: "fullyStacked" as const },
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
                debugEvaluateStrictFixedWindowDps(
                    scoringWeapon,
                    effects,
                    scenario.faction,
                    scenario.target,
                    conditionalState,
                    null,
                );
            let exhaustiveBest = score([]);
            let bestDps = exhaustiveBest.damagePerSecond;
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
                if (candidate.damagePerSecond > bestDps) {
                    exhaustiveBest = candidate;
                    bestDps = candidate.damagePerSecond;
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
            expect(exhaustiveBest.damageInWindow, `${scenario.weaponName} seed ${scenarioIndex} uncapped 5s damage`)
                .toBeLessThan(scenario.target.health + scenario.target.shields);

            const result = optimizeBuild(weapon!, candidates, "windowDps", slotCount, {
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
            const formaUsed = countPolarityChanges(slotPolarities, result.slotPolarities.slice(0, slotCount));

            expect(result.capacityValid, `${scenario.weaponName} seed ${scenarioIndex} capacity`).toBe(true);
            expect(formaUsed, `${scenario.weaponName} seed ${scenarioIndex} Forma budget`).toBeLessThanOrEqual(maxFormaCount);
            for (const [slotIndex, mod] of result.slots.entries()) {
                if (!mod) continue;
                expect(result.slotRanks[slotIndex], `${scenario.weaponName} seed ${scenarioIndex} max rank`)
                    .toBe(mod.fusionLimit);
            }
            expect(optimizedScore.damagePerSecond, `${scenario.weaponName} seed ${scenarioIndex} exact 5s Avg DPS`)
                .toBeCloseTo(bestDps, 8);
            expect(optimizedScore.damageInWindow, `${scenario.weaponName} seed ${scenarioIndex} 5s damage`)
                .toBeCloseTo(exhaustiveBest.damageInWindow, 8);
        }
    });
});

describe("seeded Burst and Scaling optimizer oracles", () => {

    it("matches exhaustive owned Volatile Variant ranks across randomized target snapshots", { timeout: 120_000, tags: ["exhaustive"] }, () => {
        let seed = 20261128;
        const random = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 0x1_0000_0000;
        };
        const factions = ["Grineer", "Corpus", "Infested", "Corrupted"];

        for (const weaponName of ["Sporothrix", "Coda Sporothrix"]) {
            const weapon = getWeaponCatalog().find((entry) => entry.name === weaponName);
            expect(weapon, weaponName).toBeTruthy();
            const mod = getModsForWeapon(weapon!).find((entry) => entry.name === "Volatile Variant");
            expect(mod, `${weaponName} Volatile Variant`).toBeTruthy();
            const attack = weapon!.attacks.find((entry) => entry.name === "Normal Attack");
            expect(attack, `${weaponName} Normal Attack`).toBeTruthy();
            const scoringWeapon = withSelectedAttack(weapon!, weapon!.attacks.indexOf(attack!));
            const maxOwnedRank = Math.min(mod!.fusionLimit, 5);

            for (let scenarioIndex = 0; scenarioIndex < 4; scenarioIndex++) {
                const targetFaction = factions[scenarioIndex];
                const targetProfileOverride = {
                    health: 4_000 + Math.floor(random() * 26_000),
                    shields: scenarioIndex % 2 === 0 ? 0 : 1_000 + Math.floor(random() * 8_000),
                    armor: [0, 150, 600, 1_200][Math.floor(random() * 4)],
                    overguard: scenarioIndex === 3 ? 800 + Math.floor(random() * 4_000) : 0,
                };
                const ownedRanks = Array.from({ length: maxOwnedRank + 1 }, (_, rank) => rank)
                    .filter(() => random() < 0.55);
                if (ownedRanks.length === 0) ownedRanks.push(Math.floor(random() * (maxOwnedRank + 1)));
                const rankCounts = Object.fromEntries(ownedRanks.map((rank) => [String(rank), 1 + Math.floor(random() * 3)]));

                for (const goal of ["burst", "scaling", "timeToKill", "windowDps"] as const) {
                    const result = optimizeBuild(scoringWeapon, [mod!], goal, 1, {
                        targetFaction,
                        targetProfileOverride,
                        allowForma: false,
                        allowNonMaxRank: true,
                        ownedModUniqueNames: new Set([mod!.uniqueName]),
                        ownedModMaxRankByUniqueName: { [mod!.uniqueName]: maxOwnedRank },
                        ownedModRankCountsByUniqueName: { [mod!.uniqueName]: rankCounts },
                        capacityConfig: { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: weapon!.canOverLevel },
                        slotPolarities: [weapon!.polarities[0] ?? ""],
                        defaultSlotPolarities: [weapon!.polarities[0] ?? ""],
                        optimizeExilus: false,
                        optimizeArcane: false,
                    });
                    const score = (rank: number | null) => {
                        const effects = rank === null ? [] : [mod!.effectsByRank[rank] ?? mod!.effect];
                        if (goal === "timeToKill") {
                            const encounter = debugScoreExpectedEncounter(
                                scoringWeapon,
                                effects,
                                targetFaction,
                                targetProfileOverride,
                            );
                            return rankExpectedEncounter(encounter.timeToKillSeconds, encounter.damagePerSecond);
                        }
                        if (goal === "windowDps") {
                            return debugEvaluateFixedWindowDps(
                                scoringWeapon,
                                effects,
                                targetFaction,
                                targetProfileOverride,
                                undefined,
                                undefined,
                                { includeStrictWindowBreakdown: true },
                            ).strictWindowBreakdown?.damagePerSecond ?? 0;
                        }
                        return debugScoreBuild(
                            scoringWeapon,
                            effects,
                            goal,
                            targetFaction,
                            null,
                            targetProfileOverride,
                        );
                    };
                    const exhaustiveBest = Math.max(score(null), ...ownedRanks.map(score));
                    const selectedSlot = result.slots.findIndex((entry) => entry?.uniqueName === mod!.uniqueName);
                    const optimizedScore = selectedSlot < 0 ? score(null) : score(result.slotRanks[selectedSlot] ?? maxOwnedRank);

                    expect(result.capacityValid, `${weaponName} seed ${scenarioIndex} ${goal} capacity`).toBe(true);
                    expect(optimizedScore, `${weaponName} seed ${scenarioIndex} ${goal} exact owned-rank winner`)
                        .toBeCloseTo(exhaustiveBest, 8);
                    if (selectedSlot >= 0) {
                        expect(ownedRanks).toContain(result.slotRanks[selectedSlot]);
                    }
                }
            }
        }
    });
});
