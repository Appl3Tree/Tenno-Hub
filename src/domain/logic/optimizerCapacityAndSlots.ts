import type { WeaponEntry } from "../catalog/weaponCatalog";
import type { ModEntry, ModEffect } from "../catalog/modCatalog";
import {
    emptyEffect,
    getUnmodeledDamageEffectLines,
    isAcidShellsBurstContextSupported,
    isCombustionBeamBurstContextSupported,
    isThermomagneticShellsBurstContextSupported,
    isVulcanBlitzBurstContextSupported,
    ACID_SHELLS_MOD_PATH,
    AMALGAM_JAVLOK_MAGAZINE_WARP_MOD_PATH,
    AMALGAM_RIPKAS_TRUE_STEEL_MOD_PATH,
    BHISAJ_BAL_MOD_PATH,
    COMBUSTION_BEAM_MOD_PATH,
    CRITICAL_MUTATION_MOD_PATH,
    FLUX_OVERDRIVE_MOD_PATH,
    PRECISION_STRIKE_MOD_PATH,
    SENTIENT_BARRAGE_MOD_PATH,
    THERMAGNETIC_SHELLS_MOD_PATH,
    VILE_DISCHARGE_MOD_PATH,
    VULCAN_BLITZ_MOD_PATH,
    NECROPHAGIC_VIGOR_MOD_PATH,
} from "../catalog/modEffectUtils";
import { ENERGY_CHANNEL_MOD_PATH, isVolatileVariantDirectSequenceContextSupported, VOLATILE_VARIANT_MOD_PATH } from "../catalog/modEffectUtils";
import { isSpontaneousSingularityBurstContextSupported, SPONTANEOUS_SINGULARITY_MOD_PATH } from "../catalog/modEffectUtils";
import {
    normalizeCriticalPrecisionHeadshotProjectiles,
    normalizeCriticalMutationPriorKills,
    normalizeBattacorAltFireChargeCount,
    normalizeDeadlyManeuversShotsRemaining,
    normalizeNecrophagicVigorHealthDrained,
    withoutBurstOnlyConditionalAssumptions,
    type ConditionalState,
} from "./damageCalc";
import {
    effectiveDrain,
    fitsWithinCapacity,
    totalModCapacity,
    type CapacityConfig,
} from "./capacityCalc";
import { normalizeExternalStatusTypes } from "./uniqueStatusRules";
import type { OptimizeGoal, OptimizerOptions, TargetProfileOverride } from "./optimizerTargetProfiles";
import {
    getTargetProfileAssumptions,
    normalizeAcidShellsAverageDistanceMeters,
    normalizeAcidShellsEnemyCount,
    normalizeCombustionBeamAverageDistanceMeters,
    normalizeCombustionBeamEnemyCount,
    normalizeSwipeTargetCount,
    normalizeThermomagneticShellsAverageDistanceMeters,
    normalizeThermomagneticShellsEnemyCount,
    normalizeVulcanBlitzAverageDistanceMeters,
    normalizeVulcanBlitzEnemyCount,
} from "./optimizerTargetProfiles";
import { scoreEffectsCore } from "./optimizerScoring";

// ── Capacity ──────────────────────────────────────────────────────────────────

export function fitsCapacity(
    slots: (ModEntry | null)[],
    ranks: (number | undefined)[],
    cfg: CapacityConfig,
    pols: string[],
    extraCapacitySlots: OptimizerOptions["extraCapacitySlots"] = [],
): boolean {
    return fitsWithinCapacity(cfg, pols, slots, ranks, extraCapacitySlots);
}

export function fitsReassignableCapacity(
    mods: ModEntry[],
    ranks: number[],
    slotCount: number,
    opts: OptimizerOptions,
): boolean {
    if (!opts.capacityConfig) return true;
    const defaults = [...(opts.defaultSlotPolarities ?? opts.slotPolarities ?? [])];
    while (defaults.length < slotCount) defaults.push("");
    const assignment = assignModsToSlots(mods, ranks, defaults, slotCount, true);
    const polarities = minimizePolaritiesByCapacity(
        defaults,
        assignment.slotMods,
        assignment.slotRanks,
        opts.capacityConfig,
        opts.extraCapacitySlots ?? [],
        undefined,
        opts.maxFormaCount,
        opts.lockedSlotMask ?? [],
    ).mainPolarities;
    return fitsCapacity(
        assignment.slotMods,
        assignment.slotRanks,
        opts.capacityConfig,
        polarities,
        opts.extraCapacitySlots,
    );
}

// ── Optimal polarity for a mod in a slot ─────────────────────────────────────
// When allowForma is true, we can set any polarity. The cheapest is always
// to match the mod's own polarity (halves drain). For auras we want matching too.

export function bestPolarity(mod: ModEntry): string {
    return mod.polarity ?? "";
}

// ── Candidate list ────────────────────────────────────────────────────────────

export interface Candidate { mod: ModEntry; rank: number; groupBit?: bigint; }

export function getBlockingOptimizerEffectLines(
    mod: ModEntry,
    rank: number,
    context: Parameters<typeof getUnmodeledDamageEffectLines>[2],
): string[] {
    const effect = mod.effectsByRank[rank] ?? mod.effect;
    if (mod.path === ENERGY_CHANNEL_MOD_PATH) {
        return ["Energy Channel has no verified damage-type or target-pool model. Its manual raw next-hit Burst estimate is excluded from Auto Optimize."];
    }
    if ((effect.liftedComboCountChanceBonus ?? 0) > 0 &&
        (context?.selectedGoal !== "tennokaiDps" || context.targetHasLiftedStatus !== true)) {
        return ["Enduring Strike is eligible for Auto Optimize only for Tennokai Cycle DPS with Lifted selected as an external target status."];
    }
    const hasBlockingComboCountChance = (effect.blockingComboCountChanceBonus ?? 0) > 0;
    if (hasBlockingComboCountChance &&
        mod.path !== AMALGAM_JAVLOK_MAGAZINE_WARP_MOD_PATH &&
        (context?.selectedGoal !== "tennokaiDps" ||
            (context.selectedTennokaiBlockedHitsBetweenHeavy ?? 0) <= 0)) {
        return [(mod.name || "This mod") + " is eligible for Auto Optimize only for Tennokai Cycle DPS with at least one successful blocked enemy attack entered per cycle."];
    }
    const separateRipkasShotgunEffect = mod.path === AMALGAM_RIPKAS_TRUE_STEEL_MOD_PATH &&
        context?.selectedWeaponName === "Ripkas";
    const supportedVulcanBlitzBurst = mod.path === VULCAN_BLITZ_MOD_PATH &&
        isVulcanBlitzBurstContextSupported(effect, context);
    const supportedAcidShellsBurst = mod.path === ACID_SHELLS_MOD_PATH &&
        isAcidShellsBurstContextSupported(effect, context);
    const supportedThermomagneticShellsBurst = mod.path === THERMAGNETIC_SHELLS_MOD_PATH &&
        isThermomagneticShellsBurstContextSupported(effect, context);
    const supportedCombustionBeamBurst = mod.path === COMBUSTION_BEAM_MOD_PATH &&
        isCombustionBeamBurstContextSupported(effect, context);
    const supportedVolatileVariantSequence = mod.path === VOLATILE_VARIANT_MOD_PATH &&
        isVolatileVariantDirectSequenceContextSupported(context);
    const supportedSpontaneousSingularityBurst = mod.path === SPONTANEOUS_SINGULARITY_MOD_PATH &&
        isSpontaneousSingularityBurstContextSupported(effect, context);
    const linkedJavlokComboBoundary = mod.path === AMALGAM_JAVLOK_MAGAZINE_WARP_MOD_PATH;
    return getUnmodeledDamageEffectLines(mod, rank, context).filter((line) =>
        !(mod.path === FLUX_OVERDRIVE_MOD_PATH && line.startsWith("Flux Overdrive's rank-table fixed additive Status Chance bonus is scored;")) &&
        !line.includes("does not change the score; its opportunity-window bonus is modeled.") &&
        !(separateRipkasShotgunEffect && /Reload Speed on Shotguns|separate Shotgun equipment|Gore Chance is a utility effect/i.test(line)) &&
        !(supportedVulcanBlitzBurst && mod.path === VULCAN_BLITZ_MOD_PATH) &&
        !(supportedAcidShellsBurst && mod.path === ACID_SHELLS_MOD_PATH) &&
        !(supportedThermomagneticShellsBurst && mod.path === THERMAGNETIC_SHELLS_MOD_PATH) &&
        !(supportedCombustionBeamBurst && mod.path === COMBUSTION_BEAM_MOD_PATH) &&
        !(supportedVolatileVariantSequence && mod.path === VOLATILE_VARIANT_MOD_PATH) &&
        !(supportedSpontaneousSingularityBurst && mod.path === SPONTANEOUS_SINGULARITY_MOD_PATH) &&
        !(linkedJavlokComboBoundary && (
            /Combo Count Chance while Blocking with a Shield/i.test(line) ||
            line.includes("Amalgam Javlok Magazine Warp's rank-scaled Magazine Capacity applies to Javlok.")
        )) &&
        !line.includes("Guardian Derision's blocking taunt changes enemy targeting") &&
        !(mod.path === BHISAJ_BAL_MOD_PATH && line.startsWith("Bhisaj-Bal R") && line.includes("Status Chance remains eligible for scoring and Auto Optimize.")) &&
        !(context?.selectedGoal === "tennokaiDps" &&
            mod.path === "/Lotus/Upgrades/EmpoweredHeavyMelee/CursedSyndicateEmpoweredHeavyMeleeMod" &&
            line.includes("scores are target-damage-only.")),
    );
}

function normalizeOptimizerVariantPath(path: string): string {
    return path
        .replace(/\/(Beginner|Intermediate|Expert)\//g, "/")
        .replace(/(Beginner|Intermediate|Expert)$/g, "");
}

function getOptimizerVariantTier(path: string): "flawed" | "standard" {
    return /\/beginner\//i.test(path) || /Beginner$/i.test(path) ? "flawed" : "standard";
}

export function getAllowedOwnedModRanks(mod: ModEntry, opts: OptimizerOptions): number[] {
    const exactRankCounts = opts.ownedModRankCountsByUniqueName?.[mod.uniqueName];
    if (exactRankCounts !== undefined) {
        const ownedRanks = [...new Set(Object.entries(exactRankCounts)
            .filter(([rawRank, count]) => {
                const rank = Number(rawRank);
                return Number.isInteger(rank) && rank >= 0 && rank <= mod.fusionLimit && Number.isFinite(count) && count > 0;
            })
            .map(([rawRank]) => Number(rawRank)))].sort((left, right) => left - right);
        if (opts.allowNonMaxRank) return ownedRanks;
        return ownedRanks.length > 0 ? [ownedRanks[ownedRanks.length - 1]] : [];
    }

    const maximumRank = Math.max(0, Math.min(
        mod.fusionLimit,
        opts.ownedModMaxRankByUniqueName?.[mod.uniqueName] ?? mod.fusionLimit,
    ));
    return opts.allowNonMaxRank
        ? Array.from({ length: maximumRank + 1 }, (_, rank) => rank)
        : [maximumRank];
}

export function buildCandidates(allMods: ModEntry[], goal: OptimizeGoal, opts: OptimizerOptions, weapon: WeaponEntry): Candidate[] {
    const { ownedModUniqueNames, excludedModUniqueNames, targetFaction = "", lockedIncompatibilityGroups, lockedUniqueNames } = opts;
    const scoringTargetAssumptions = getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride);
    const scoringEffectContext = {
        headIsWeakPoint: scoringTargetAssumptions.headIsWeakPoint,
        selectedAttackName: weapon.selectedAttackName,
        selectedAttackTrigger: weapon.trigger,
        selectedAttackIsAreaDamage: weapon.selectedAttackIsAreaDamage,
        targetFaction,
        targetHasOverguard: scoringTargetAssumptions.overguard > 0,
        targetHasShields: scoringTargetAssumptions.shields > 0,
        selectedAttackUsesSlamDamageBonus: weapon.selectedAttackUsesSlamDamageBonus === true,
        selectedWeaponName: weapon.name,
        selectedAttackHeadshotRate: scoringTargetAssumptions.headshotHitRate,
        deadlyManeuversShotsRemaining: normalizeDeadlyManeuversShotsRemaining(opts.conditionalState?.deadlyManeuversShotsRemaining),
        criticalPrecisionHeadshotProjectiles: normalizeCriticalPrecisionHeadshotProjectiles(
            opts.conditionalState?.criticalPrecisionHeadshotProjectiles,
        ),
        unseenDreadInvisibilityActive: opts.conditionalState?.unseenDreadInvisibilityActive === true,
        criticalMutationPriorKills: normalizeCriticalMutationPriorKills(opts.conditionalState?.criticalMutationPriorKills),
        necrophagicVigorHealthDrained: normalizeNecrophagicVigorHealthDrained(opts.conditionalState?.necrophagicVigorHealthDrained),
        battacorAltFireChargeCount: normalizeBattacorAltFireChargeCount(opts.conditionalState?.battacorAltFireChargeCount),
        sentientBarrageNextDischargeReady: opts.conditionalState?.sentientBarrageNextDischargeReady === true,
        targetHasLiftedStatus: normalizeExternalStatusTypes(opts.conditionalState?.externalStatusTypes).includes("lifted"),
        strainInfectionCystsAtImpact: opts.conditionalState?.strainInfectionCystsAtImpact,
        selectedTennokaiBlockedHitsBetweenHeavy: opts.conditionalState?.tennokaiBlockedHitsBetweenHeavy ?? 0,
        selectedSwipeTargetCount: weapon.tags.includes("KAVAT_WEAPON")
            ? normalizeSwipeTargetCount(opts.targetProfileOverride?.nearbySwipeTargetCount)
            : 0,
        selectedVulcanBlitzEnemyCount: weapon.name === "Jat Kittag"
            ? normalizeVulcanBlitzEnemyCount(opts.targetProfileOverride?.nearbyVulcanBlitzEnemyCount)
            : 0,
        selectedVulcanBlitzAverageDistanceMeters: weapon.name === "Jat Kittag"
            ? normalizeVulcanBlitzAverageDistanceMeters(opts.targetProfileOverride?.nearbyVulcanBlitzAverageDistanceMeters)
            : 0,
        selectedAcidShellsEnemyCount: weapon.name === "Sobek" || weapon.name === "Kuva Sobek"
            ? normalizeAcidShellsEnemyCount(opts.targetProfileOverride?.nearbyAcidShellsEnemyCount)
            : 0,
        selectedAcidShellsAverageDistanceMeters: weapon.name === "Sobek" || weapon.name === "Kuva Sobek"
            ? normalizeAcidShellsAverageDistanceMeters(opts.targetProfileOverride?.nearbyAcidShellsAverageDistanceMeters)
            : 0,
        selectedThermomagneticShellsEnemyCount: ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name)
            ? normalizeThermomagneticShellsEnemyCount(opts.targetProfileOverride?.nearbyThermomagneticShellsEnemyCount)
            : 0,
        selectedThermomagneticShellsAverageDistanceMeters: ["Detron", "Mara Detron", "Tenet Detron"].includes(weapon.name)
            ? normalizeThermomagneticShellsAverageDistanceMeters(opts.targetProfileOverride?.nearbyThermomagneticShellsAverageDistanceMeters)
            : 0,
        selectedWeaponHasBeamCompatibility: weapon.tags.includes("BEAM"),
        selectedCombustionBeamEnemyCount: weapon.tags.includes("BEAM")
            ? normalizeCombustionBeamEnemyCount(opts.targetProfileOverride?.nearbyCombustionBeamEnemyCount)
            : 0,
        selectedCombustionBeamAverageDistanceMeters: weapon.tags.includes("BEAM")
            ? normalizeCombustionBeamAverageDistanceMeters(opts.targetProfileOverride?.nearbyCombustionBeamAverageDistanceMeters)
            : 0,
        selectedTargetIsSteelPath: opts.targetProfileOverride?.isSteelPathTarget === true,
        selectedGoal: goal,
    };
    const precisionStrikeCanScore = goal === "scaling" || goal === "timeToKill" || goal === "windowDps";
    const hasPrecisionStrikeEffect = (mod: ModEntry): boolean => mod.path === PRECISION_STRIKE_MOD_PATH;
    const isDreadfulKillshot = (mod: ModEntry): boolean => mod.effectsByRank.some((effect) =>
        (effect.dreadfulKillshotDamageAndStatusPer75Health ?? 0) > 0,
    );
    const isDeadlyManeuvers = (mod: ModEntry): boolean => mod.effectsByRank.some((effect) =>
        (effect.deadlyManeuversHeadshotCritChanceBonus ?? 0) > 0,
    );
    const isCriticalPrecision = (mod: ModEntry): boolean => mod.effectsByRank.some((effect) =>
        (effect.criticalPrecisionCritChancePerHeadshot ?? 0) > 0,
    );
    const isUnseenDread = (mod: ModEntry): boolean => mod.effectsByRank.some((effect) =>
        (effect.unseenDreadCritDamageBonus ?? 0) > 0,
    );
    const isCriticalMutation = (mod: ModEntry): boolean => mod.path === CRITICAL_MUTATION_MOD_PATH;
    const isNecrophagicVigor = (mod: ModEntry): boolean => mod.path === NECROPHAGIC_VIGOR_MOD_PATH;
    const deadlyManeuversCanScore = goal === "burst" &&
        (weapon.name === "Magnus" || weapon.name === "Magnus Prime") &&
        weapon.selectedAttackIsAreaDamage !== true &&
        scoringTargetAssumptions.headshotHitRate > 0 &&
        normalizeDeadlyManeuversShotsRemaining(opts.conditionalState?.deadlyManeuversShotsRemaining) > 0;
    const criticalPrecisionCanScore = goal === "burst" && weapon.trigger === "Burst" && weapon.selectedAttackIsAreaDamage === false &&
        ((weapon.name === "Tiberon" && weapon.selectedAttackName === "Normal Attack") ||
            (weapon.name === "Tiberon Prime" && weapon.selectedAttackName === "Burst")) &&
        normalizeCriticalPrecisionHeadshotProjectiles(opts.conditionalState?.criticalPrecisionHeadshotProjectiles) > 0;
    const unseenDreadCanScore = goal === "burst" && weapon.name === "Dread" &&
        weapon.selectedAttackIsAreaDamage === false && opts.conditionalState?.unseenDreadInvisibilityActive === true;
    const criticalMutationCanScore = goal === "burst" &&
        (weapon.name === "Catabolyst" || weapon.name === "Coda Catabolyst") &&
        weapon.selectedAttackName === "Primary" && weapon.selectedAttackIsAreaDamage === false &&
        normalizeCriticalMutationPriorKills(opts.conditionalState?.criticalMutationPriorKills) > 0;
    const necrophagicVigorCanScore = goal === "burst" &&
        (weapon.name === "Hema" || weapon.name === "Coda Hema") &&
        weapon.selectedAttackIsAreaDamage !== true &&
        normalizeNecrophagicVigorHealthDrained(opts.conditionalState?.necrophagicVigorHealthDrained) > 0;
    const sentientBarrageCanScore = goal === "burst" && weapon.name === "Battacor" &&
        weapon.selectedAttackName === "Secondary Fire" && weapon.selectedAttackIsAreaDamage === false &&
        normalizeBattacorAltFireChargeCount(opts.conditionalState?.battacorAltFireChargeCount) > 0 &&
        opts.conditionalState?.sentientBarrageNextDischargeReady === true;
    const isSentientBarrage = (mod: ModEntry): boolean => mod.path === SENTIENT_BARRAGE_MOD_PATH;
    const isSentientIncision = (mod: ModEntry): boolean => mod.effectsByRank.some((effect) =>
        (effect.sentientIncisionDamageBonus ?? 0) > 0,
    );
    const sentientIncisionBlockedByOverguard = (mod: ModEntry): boolean =>
        goal !== "burst" && scoringEffectContext.targetHasOverguard === true && isSentientIncision(mod);
    const hasSupportedDamageRank = (mod: ModEntry): boolean =>
        !sentientIncisionBlockedByOverguard(mod) && mod.hasDamageEffect && (goal === "burst" || !isDreadfulKillshot(mod)) &&
        (!isDeadlyManeuvers(mod) || deadlyManeuversCanScore) &&
        (!isCriticalPrecision(mod) || criticalPrecisionCanScore) &&
        (!isUnseenDread(mod) || unseenDreadCanScore) &&
        (!isCriticalMutation(mod) || criticalMutationCanScore) &&
        (!isNecrophagicVigor(mod) || necrophagicVigorCanScore) &&
        (!isSentientBarrage(mod) || sentientBarrageCanScore) &&
        (precisionStrikeCanScore || !hasPrecisionStrikeEffect(mod)) &&
        getAllowedOwnedModRanks(mod, opts).some((rank) => getBlockingOptimizerEffectLines(mod, rank, scoringEffectContext).length === 0);
    const familyHasStandard = new Set<string>();
    for (const mod of allMods) {
        if (!hasSupportedDamageRank(mod)) continue;
        if (mod.isAura) continue;
        if (excludedModUniqueNames?.has(mod.uniqueName)) continue;
        if (ownedModUniqueNames && !ownedModUniqueNames.has(mod.uniqueName)) continue;
        if (lockedIncompatibilityGroups?.has(mod.incompatibilityGroup)) continue;
        if (lockedUniqueNames?.has(mod.uniqueName)) continue;
        if (mod.effect.targetFaction && !targetFaction) continue;
        if (mod.effect.targetFaction &&
            mod.effect.targetFaction.toLowerCase() !== targetFaction.toLowerCase()) continue;
        if (getOptimizerVariantTier(mod.path) !== "standard") continue;
        familyHasStandard.add(normalizeOptimizerVariantPath(mod.path));
    }
    const out: Candidate[] = [];
    for (const mod of allMods) {
        // A zero-effect parse is not a neutral optimizer choice: it means the
        // catalog effect is unsupported, so scoring it would silently omit stats.
        if (!mod.hasDamageEffect) continue;
        if (goal !== "burst" && isDreadfulKillshot(mod)) continue;
        if (isDeadlyManeuvers(mod) && !deadlyManeuversCanScore) continue;
        if (isCriticalMutation(mod) && !criticalMutationCanScore) continue;
        if (isNecrophagicVigor(mod) && !necrophagicVigorCanScore) continue;
        if (!precisionStrikeCanScore && hasPrecisionStrikeEffect(mod)) continue;
        if (mod.isAura) continue; // auras go in the aura slot, not regular slots
        if (sentientIncisionBlockedByOverguard(mod)) continue;
        if (excludedModUniqueNames?.has(mod.uniqueName)) continue;
        if (ownedModUniqueNames && !ownedModUniqueNames.has(mod.uniqueName)) continue;
        if (lockedIncompatibilityGroups?.has(mod.incompatibilityGroup)) continue;
        if (lockedUniqueNames?.has(mod.uniqueName)) continue;
        if (mod.effect.targetFaction && !targetFaction) continue;
        if (mod.effect.targetFaction &&
            mod.effect.targetFaction.toLowerCase() !== targetFaction.toLowerCase()) continue;
        const familyKey = normalizeOptimizerVariantPath(mod.path);
        if (getOptimizerVariantTier(mod.path) === "flawed" && familyHasStandard.has(familyKey)) continue;
        for (const rank of getAllowedOwnedModRanks(mod, opts).sort((a, b) => b - a)) {
            if (getBlockingOptimizerEffectLines(mod, rank, scoringEffectContext).length > 0) continue;
            out.push({ mod, rank });
        }
    }
    return out;
}

// Expose the same eligibility rules to independent optimizer audit scripts.
export function debugGetOptimizerCandidates(weapon: WeaponEntry, mods: ModEntry[], goal: OptimizeGoal, opts: OptimizerOptions) {
    return buildCandidates(mods, goal, opts, weapon).map(({ mod, rank }) => ({ mod, rank }));
}

export const TENNOKAI_SEARCH_CANDIDATE_LIMIT = 24;

export const VILE_DISCHARGE_SEARCH_CANDIDATE_LIMIT = 24;

export function shortlistTennokaiCandidates(
    candidates: Candidate[],
    weapon: WeaponEntry,
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | undefined,
    conditionalState: ConditionalState | undefined,
    preEquippedEffects: (ModEffect | null)[],
): Candidate[] {
    const groups = new Map<string, { candidates: Candidate[]; bestScore: number; bestCandidate: Candidate; enablesTennokai: boolean }>();
    const hasEnablement = preEquippedEffects.some((effect) => effect?.tennokaiEnabled === true);
    for (const candidate of candidates) {
        const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
        const effects = [...preEquippedEffects, effect];
        if (!hasEnablement && !effect.tennokaiEnabled) {
            effects.push({ ...emptyEffect(), tennokaiEnabled: true });
        }
        const score = scoreEffectsCore(
            weapon,
            effects,
            "tennokaiDps",
            targetFaction,
            null,
            targetProfileOverride,
            withoutBurstOnlyConditionalAssumptions(conditionalState),
            undefined,
            0,
            1,
        ).score;
        const existing = groups.get(candidate.mod.uniqueName);
        if (existing) {
            existing.candidates.push(candidate);
            existing.enablesTennokai ||= effect.tennokaiEnabled === true;
            if (score > existing.bestScore) {
                existing.bestScore = score;
                existing.bestCandidate = candidate;
            }
        } else {
            groups.set(candidate.mod.uniqueName, {
                candidates: [candidate],
                bestScore: score,
                bestCandidate: candidate,
                enablesTennokai: effect.tennokaiEnabled === true,
            });
        }
    }
    const rankedGroups = [...groups.entries()].map(([uniqueName, group]) => ({ uniqueName, ...group }))
        .sort((left, right) => right.bestScore - left.bestScore || left.uniqueName.localeCompare(right.uniqueName));
    const selected = new Map<string, typeof rankedGroups[number]>();
    const addGroup = (group: typeof rankedGroups[number] | undefined) => {
        if (!group || selected.size >= TENNOKAI_SEARCH_CANDIDATE_LIMIT) return;
        selected.set(group.uniqueName, group);
    };

    // Keep every supported opportunity mod represented before filling the
    // shortlist with high-scoring general damage mods.
    for (const group of rankedGroups.filter((candidate) => candidate.enablesTennokai)) addGroup(group);

    // Keep one leading candidate from each independent damage theme so the
    // reduced beam still sees elemental, critical, and faction alternatives.
    const themeLeaders = new Map<string, typeof rankedGroups[number]>();
    for (const group of rankedGroups) {
        const theme = beamThemeSignature({ mods: [group.bestCandidate.mod], ranks: [group.bestCandidate.rank] });
        const previous = themeLeaders.get(theme);
        if (!previous || group.bestScore > previous.bestScore) themeLeaders.set(theme, group);
    }
    for (const group of [...themeLeaders.values()].sort((left, right) => right.bestScore - left.bestScore)) addGroup(group);
    for (const group of rankedGroups) addGroup(group);

    const shortlisted: Candidate[] = [];
    for (const group of selected.values()) {
        const variants = [...group.candidates];
        const ranks = [...variants].sort((left, right) => left.rank - right.rank);
        const best = group.bestCandidate;
        const selectedVariants = new Set<Candidate>([
            best,
            ranks[0],
            ranks[ranks.length - 1],
            ranks[Math.floor((ranks.length - 1) / 2)],
        ]);
        shortlisted.push(...selectedVariants);
    }
    return shortlisted;
}

export function shortlistVileDischargeCandidates(
    candidates: Candidate[],
    weapon: WeaponEntry,
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | undefined,
    conditionalState: ConditionalState | undefined,
    preEquippedEffects: (ModEffect | null)[],
): Candidate[] {
    const vileAnchor = candidates.find((candidate) => candidate.mod.path === VILE_DISCHARGE_MOD_PATH);
    if (!vileAnchor) return candidates;
    const vileAnchorEffect = vileAnchor.mod.effectsByRank[vileAnchor.rank] ?? vileAnchor.mod.effect;
    const groups = new Map<string, { candidates: Candidate[]; bestScore: number; bestCandidate: Candidate }>();
    for (const candidate of candidates) {
        const effect = candidate.mod.effectsByRank[candidate.rank] ?? candidate.mod.effect;
        const effects = candidate.mod.path === VILE_DISCHARGE_MOD_PATH
            ? [...preEquippedEffects, effect]
            : [...preEquippedEffects, vileAnchorEffect, effect];
        const score = scoreEffectsCore(
            weapon,
            effects,
            "vileDischargeDps",
            targetFaction,
            null,
            targetProfileOverride,
            withoutBurstOnlyConditionalAssumptions(conditionalState),
            undefined,
            0,
            4,
            1,
        ).score;
        const existing = groups.get(candidate.mod.uniqueName);
        if (existing) {
            existing.candidates.push(candidate);
            if (score > existing.bestScore) {
                existing.bestScore = score;
                existing.bestCandidate = candidate;
            }
        } else {
            groups.set(candidate.mod.uniqueName, {
                candidates: [candidate],
                bestScore: score,
                bestCandidate: candidate,
            });
        }
    }
    const rankedGroups = [...groups.entries()]
        .map(([uniqueName, group]) => ({ uniqueName, ...group }))
        .sort((left, right) => right.bestScore - left.bestScore || left.uniqueName.localeCompare(right.uniqueName));
    const selected = new Map<string, typeof rankedGroups[number]>();
    const addGroup = (group: typeof rankedGroups[number] | undefined) => {
        if (!group || selected.size >= VILE_DISCHARGE_SEARCH_CANDIDATE_LIMIT) return;
        selected.set(group.uniqueName, group);
    };
    addGroup(rankedGroups.find((group) => group.bestCandidate.mod.path === VILE_DISCHARGE_MOD_PATH));
    const themeLeaders = new Map<string, typeof rankedGroups[number]>();
    for (const group of rankedGroups) {
        const theme = beamThemeSignature({ mods: [group.bestCandidate.mod], ranks: [group.bestCandidate.rank] });
        const previous = themeLeaders.get(theme);
        if (!previous || group.bestScore > previous.bestScore) themeLeaders.set(theme, group);
    }
    for (const group of [...themeLeaders.values()].sort((left, right) => right.bestScore - left.bestScore)) addGroup(group);
    for (const group of rankedGroups) addGroup(group);

    const shortlisted: Candidate[] = [];
    for (const group of selected.values()) {
        const ranks = [...group.candidates].sort((left, right) => left.rank - right.rank);
        shortlisted.push(...new Set([
            group.bestCandidate,
            ranks[0],
            ranks[ranks.length - 1],
            ranks[Math.floor((ranks.length - 1) / 2)],
        ]));
    }
    return shortlisted;
}

// ── Polarity-aware slot assignment ────────────────────────────────────────────
// For each mod (sorted by savings potential: largest drain difference wins first pick),
// assign it to the unoccupied slot with the minimum effective drain.
// If allowForma, every slot can take any polarity — we just set the slot polarity
// to match the mod's own polarity for minimum cost.

function assignModsToSlotsWithinFormaLimit(
    mods: ModEntry[],
    ranks: number[],
    slotPolarities: string[],
    slotCount: number,
    allowForma: boolean,
    maxFormaCount?: number,
): { slotMods: (ModEntry | null)[]; slotRanks: number[]; resultPolarities: string[] } {
    const slotMods:    (ModEntry | null)[] = Array(slotCount).fill(null);
    const slotRanks:   number[]            = Array(slotCount).fill(0);
    const resultPols:  string[]            = [...slotPolarities];
    while (resultPols.length < slotCount) resultPols.push("");
    const emptyResult = { slotMods, slotRanks, resultPolarities: resultPols };
    if (mods.length > slotCount || slotCount <= 0) return emptyResult;

    // Elemental mods keep their relative order because it determines combinations.
    // Other mods are interchangeable for damage, so the assignment may reorder them
    // to find a legal low-drain arrangement across the actual slot polarities.
    const elementalIndices: number[] = [];
    const otherIndices: number[] = [];
    for (let index = 0; index < mods.length; index++) {
        const rank = ranks[index] ?? mods[index].fusionLimit;
        const effect = mods[index].effectsByRank[rank] ?? mods[index].effect;
        if (hasPrimaryElementContribution(effect)) elementalIndices.push(index);
        else otherIndices.push(index);
    }
    if (otherIndices.length >= 31) return emptyResult;

    const allOtherMask = (1 << otherIndices.length) - 1;
    const maskWidth = allOtherMask + 1;
    const requestedFormaCount = Number.isFinite(maxFormaCount) ? Math.floor(maxFormaCount!) : slotCount;
    const formaLimit = allowForma ? Math.max(0, Math.min(slotCount, requestedFormaCount)) : 0;
    const formaWidth = formaLimit + 1;
    const stateCount = (slotCount + 1) * (elementalIndices.length + 1) * maskWidth * formaWidth;
    const visited = new Uint8Array(stateCount);
    const drainCost = new Float64Array(stateCount);
    const choiceKind = new Uint8Array(stateCount);
    const choiceModIndex = new Int16Array(stateCount);
    choiceKind.fill(255);
    choiceModIndex.fill(-1);
    const otherBitByModIndex = new Int16Array(mods.length);
    otherBitByModIndex.fill(-1);
    otherIndices.forEach((modIndex, bitIndex) => { otherBitByModIndex[modIndex] = bitIndex; });

    const slotBaseDrainCost = Array.from({ length: mods.length }, () => new Float64Array(slotCount));
    const slotFormaDrainCost = Array.from({ length: mods.length }, () => new Float64Array(slotCount));
    const slotCanForma = Array.from({ length: mods.length }, () => new Uint8Array(slotCount));
    for (let modIndex = 0; modIndex < mods.length; modIndex++) {
        const mod = mods[modIndex];
        const rank = ranks[modIndex] ?? mod.fusionLimit;
        for (let slot = 0; slot < slotCount; slot++) {
            const basePolarity = resultPols[slot] ?? "";
            slotBaseDrainCost[modIndex][slot] = effectiveDrain(mod, basePolarity, rank);
            const targetPolarity = mod.polarity ?? "";
            if (allowForma && targetPolarity && targetPolarity !== basePolarity) {
                slotCanForma[modIndex][slot] = 1;
                slotFormaDrainCost[modIndex][slot] = effectiveDrain(mod, targetPolarity, rank);
            }
        }
    }

    const stateKey = (slotIndex: number, elementIndex: number, otherMask: number, formsRemaining: number) =>
        ((slotIndex * (elementalIndices.length + 1) + elementIndex) * maskWidth + otherMask) * formaWidth + formsRemaining;

    const findPlacement = (slotIndex: number, elementIndex: number, otherMask: number, formsRemaining: number): boolean => {
        const key = stateKey(slotIndex, elementIndex, otherMask, formsRemaining);
        if (visited[key]) return Number.isFinite(drainCost[key]);
        visited[key] = 1;
        drainCost[key] = Number.POSITIVE_INFINITY;

        if (elementIndex >= elementalIndices.length && otherMask === allOtherMask) {
            drainCost[key] = 0;
            return true;
        }
        const remainingMods = elementalIndices.length - elementIndex + otherIndices.length - popCount(otherMask);
        if (slotIndex >= slotCount || remainingMods > slotCount - slotIndex) return false;

        const consider = (
            modIndex: number,
            nextElementIndex: number,
            nextOtherMask: number,
            kind: number,
            usesForma: boolean,
        ) => {
            const nextFormsRemaining = formsRemaining - (usesForma ? 1 : 0);
            if (nextFormsRemaining < 0 || !findPlacement(slotIndex + 1, nextElementIndex, nextOtherMask, nextFormsRemaining)) return;
            const tailKey = stateKey(slotIndex + 1, nextElementIndex, nextOtherMask, nextFormsRemaining);
            const slotDrain = usesForma ? slotFormaDrainCost[modIndex][slotIndex] : slotBaseDrainCost[modIndex][slotIndex];
            const nextDrainCost = drainCost[tailKey] + slotDrain;
            if (nextDrainCost < drainCost[key] - 1e-9) {
                drainCost[key] = nextDrainCost;
                choiceKind[key] = kind;
                choiceModIndex[key] = modIndex;
            }
        };

        // Preserve the old branch order on exact drain ties; among those options,
        // baseline polarity is considered before adding a Forma to a slot.
        if (findPlacement(slotIndex + 1, elementIndex, otherMask, formsRemaining)) {
            const skippedKey = stateKey(slotIndex + 1, elementIndex, otherMask, formsRemaining);
            drainCost[key] = drainCost[skippedKey];
            choiceKind[key] = 0;
        }
        if (elementIndex < elementalIndices.length) {
            const modIndex = elementalIndices[elementIndex];
            consider(modIndex, elementIndex + 1, otherMask, 1, false);
            if (slotCanForma[modIndex][slotIndex]) consider(modIndex, elementIndex + 1, otherMask, 2, true);
        }
        for (let otherIndex = 0; otherIndex < otherIndices.length; otherIndex++) {
            const bit = 1 << otherIndex;
            if ((otherMask & bit) !== 0) continue;
            const modIndex = otherIndices[otherIndex];
            consider(modIndex, elementIndex, otherMask | bit, 3, false);
            if (slotCanForma[modIndex][slotIndex]) consider(modIndex, elementIndex, otherMask | bit, 4, true);
        }
        return Number.isFinite(drainCost[key]);
    };

    if (!findPlacement(0, 0, 0, formaLimit)) return emptyResult;
    let slot = 0;
    let elementIndex = 0;
    let otherMask = 0;
    let formsRemaining = formaLimit;
    while (elementIndex < elementalIndices.length || otherMask !== allOtherMask) {
        const key = stateKey(slot, elementIndex, otherMask, formsRemaining);
        const kind = choiceKind[key];
        if (kind === 0) {
            slot++;
            continue;
        }
        const modIndex = choiceModIndex[key];
        const mod = mods[modIndex];
        slotMods[slot] = mod;
        slotRanks[slot] = ranks[modIndex] ?? mod.fusionLimit;
        const usesForma = kind === 2 || kind === 4;
        if (usesForma) {
            resultPols[slot] = mod.polarity ?? resultPols[slot] ?? "";
            formsRemaining--;
        }
        if (kind === 1 || kind === 2) elementIndex++;
        else otherMask |= 1 << otherBitByModIndex[modIndex];
        slot++;
    }

    return emptyResult;
}

export function assignModsToSlots(
    mods: ModEntry[],
    ranks: number[],
    slotPolarities: string[],
    slotCount: number,
    allowForma: boolean,
    maxFormaCount?: number,
): { slotMods: (ModEntry | null)[]; slotRanks: number[]; resultPolarities: string[] } {
    if (allowForma && maxFormaCount !== undefined) {
        return assignModsToSlotsWithinFormaLimit(mods, ranks, slotPolarities, slotCount, allowForma, maxFormaCount);
    }

    const slotMods: (ModEntry | null)[] = Array(slotCount).fill(null);
    const slotRanks: number[] = Array(slotCount).fill(0);
    const resultPolarities: string[] = [...slotPolarities];
    while (resultPolarities.length < slotCount) resultPolarities.push("");
    const emptyResult = { slotMods, slotRanks, resultPolarities };
    if (mods.length > slotCount || slotCount <= 0) return emptyResult;

    const elementalIndices: number[] = [];
    const otherIndices: number[] = [];
    for (let index = 0; index < mods.length; index++) {
        const rank = ranks[index] ?? mods[index].fusionLimit;
        const effect = mods[index].effectsByRank[rank] ?? mods[index].effect;
        if (hasPrimaryElementContribution(effect)) elementalIndices.push(index);
        else otherIndices.push(index);
    }
    if (otherIndices.length >= 31) return emptyResult;

    const allOtherMask = (1 << otherIndices.length) - 1;
    const maskWidth = allOtherMask + 1;
    const stateCount = (slotCount + 1) * (elementalIndices.length + 1) * maskWidth;
    const visited = new Uint8Array(stateCount);
    const formaCost = new Int16Array(stateCount);
    const drainCost = new Float64Array(stateCount);
    const choiceKind = new Uint8Array(stateCount);
    const choiceModIndex = new Int16Array(stateCount);
    const otherBitByModIndex = new Int16Array(mods.length);
    otherBitByModIndex.fill(-1);
    otherIndices.forEach((modIndex, bitIndex) => { otherBitByModIndex[modIndex] = bitIndex; });

    const slotFormaCost = Array.from({ length: mods.length }, () => new Int16Array(slotCount));
    const slotDrainCost = Array.from({ length: mods.length }, () => new Int16Array(slotCount));
    for (let modIndex = 0; modIndex < mods.length; modIndex++) {
        const mod = mods[modIndex];
        const rank = ranks[modIndex] ?? mod.fusionLimit;
        for (let slot = 0; slot < slotCount; slot++) {
            const basePolarity = resultPolarities[slot] ?? "";
            const assignedPolarity = allowForma && mod.polarity ? mod.polarity : basePolarity;
            slotFormaCost[modIndex][slot] = allowForma && assignedPolarity !== basePolarity ? 1 : 0;
            slotDrainCost[modIndex][slot] = effectiveDrain(mod, assignedPolarity, rank);
        }
    }

    const stateKey = (slotIndex: number, elementIndex: number, otherMask: number) =>
        (slotIndex * (elementalIndices.length + 1) + elementIndex) * maskWidth + otherMask;
    const findPlacement = (slotIndex: number, elementIndex: number, otherMask: number): boolean => {
        const key = stateKey(slotIndex, elementIndex, otherMask);
        if (visited[key]) return formaCost[key] >= 0;
        visited[key] = 1;
        formaCost[key] = -1;
        drainCost[key] = Number.POSITIVE_INFINITY;
        choiceModIndex[key] = -1;
        if (elementIndex >= elementalIndices.length && otherMask === allOtherMask) {
            formaCost[key] = 0;
            drainCost[key] = 0;
            return true;
        }
        const remainingMods = elementalIndices.length - elementIndex + otherIndices.length - popCount(otherMask);
        if (slotIndex >= slotCount || remainingMods > slotCount - slotIndex) return false;

        const consider = (modIndex: number, nextElementIndex: number, nextOtherMask: number, kind: number) => {
            if (!findPlacement(slotIndex + 1, nextElementIndex, nextOtherMask)) return;
            const tailKey = stateKey(slotIndex + 1, nextElementIndex, nextOtherMask);
            const nextFormaCost = formaCost[tailKey] + slotFormaCost[modIndex][slotIndex];
            const nextDrainCost = drainCost[tailKey] + slotDrainCost[modIndex][slotIndex];
            if (formaCost[key] < 0 || nextFormaCost < formaCost[key]
                || (nextFormaCost === formaCost[key] && nextDrainCost < drainCost[key])) {
                formaCost[key] = nextFormaCost;
                drainCost[key] = nextDrainCost;
                choiceKind[key] = kind;
                choiceModIndex[key] = modIndex;
            }
        };

        if (findPlacement(slotIndex + 1, elementIndex, otherMask)) {
            const skippedKey = stateKey(slotIndex + 1, elementIndex, otherMask);
            formaCost[key] = formaCost[skippedKey];
            drainCost[key] = drainCost[skippedKey];
            choiceKind[key] = 0;
        }
        if (elementIndex < elementalIndices.length) consider(elementalIndices[elementIndex], elementIndex + 1, otherMask, 1);
        for (let otherIndex = 0; otherIndex < otherIndices.length; otherIndex++) {
            const bit = 1 << otherIndex;
            if ((otherMask & bit) !== 0) continue;
            consider(otherIndices[otherIndex], elementIndex, otherMask | bit, 2);
        }
        return formaCost[key] >= 0;
    };

    if (!findPlacement(0, 0, 0)) return emptyResult;
    let slot = 0;
    let elementIndex = 0;
    let otherMask = 0;
    while (elementIndex < elementalIndices.length || otherMask !== allOtherMask) {
        const key = stateKey(slot, elementIndex, otherMask);
        const kind = choiceKind[key];
        if (kind === 0) { slot++; continue; }
        const modIndex = choiceModIndex[key];
        const mod = mods[modIndex];
        slotMods[slot] = mod;
        slotRanks[slot] = ranks[modIndex] ?? mod.fusionLimit;
        if (allowForma && mod.polarity) resultPolarities[slot] = mod.polarity;
        if (kind === 1) elementIndex++;
        else otherMask |= 1 << otherBitByModIndex[modIndex];
        slot++;
    }
    return emptyResult;
}

function popCount(value: number): number {
    let remaining = value;
    let count = 0;
    while (remaining !== 0) {
        remaining &= remaining - 1;
        count++;
    }
    return count;
}

export function minimizePolaritiesByCapacity(
    baseMainPolarities: string[],
    slotMods: (ModEntry | null)[],
    slotRanks: number[],
    capacityConfig?: CapacityConfig,
    extraCapacitySlots: Array<{ mod: ModEntry; rank: number; polarity: string }> = [],
    exilus?: { mod: ModEntry | null; rank: number; basePolarity: string },
    maxAdditionalPolarities?: number,
    lockedSlotMask: boolean[] = [],
): { mainPolarities: string[]; exilusPolarity: string } {
    const mainPolarities = [...baseMainPolarities];
    while (mainPolarities.length < slotMods.length) mainPolarities.push("");
    let exilusPolarity = exilus?.basePolarity ?? "";

    // Forma changes a specific slot. A polarity already present in another slot
    // cannot be moved for free, so capacity planning must preserve slot positions.
    if (!capacityConfig) return { mainPolarities, exilusPolarity };

    type FormaCandidate = {
        kind: "main" | "exilus";
        index: number;
        polarity: string;
        savings: number;
    };
    const candidates: FormaCandidate[] = [];
    for (let index = 0; index < slotMods.length; index++) {
        const mod = slotMods[index];
        const targetPolarity = mod?.polarity ?? "";
        if (!mod || !targetPolarity || lockedSlotMask[index] || targetPolarity === mainPolarities[index]) continue;
        const rank = slotRanks[index] ?? mod.fusionLimit;
        const savings = effectiveDrain(mod, mainPolarities[index], rank) - effectiveDrain(mod, targetPolarity, rank);
        if (savings > 0) candidates.push({ kind: "main", index, polarity: targetPolarity, savings });
    }
    if (exilus?.mod && exilus.mod.polarity && exilus.mod.polarity !== exilusPolarity) {
        const savings = effectiveDrain(exilus.mod, exilusPolarity, exilus.rank)
            - effectiveDrain(exilus.mod, exilus.mod.polarity, exilus.rank);
        if (savings > 0) candidates.push({ kind: "exilus", index: -1, polarity: exilus.mod.polarity, savings });
    }
    candidates.sort((left, right) => right.savings - left.savings);

    const capacitySlots = exilus?.mod
        ? [...extraCapacitySlots, { mod: exilus.mod, rank: exilus.rank, polarity: exilusPolarity }]
        : extraCapacitySlots;
    let usedCapacity = 0;
    for (let index = 0; index < slotMods.length; index++) {
        const mod = slotMods[index];
        if (!mod) continue;
        usedCapacity += effectiveDrain(mod, mainPolarities[index] ?? "", slotRanks[index] ?? mod.fusionLimit);
    }
    for (const slot of capacitySlots) {
        usedCapacity += effectiveDrain(slot.mod, slot.polarity, slot.rank);
    }
    const availableCapacity = totalModCapacity(capacityConfig);
    const formaLimit = Math.max(0, Math.min(candidates.length, maxAdditionalPolarities ?? candidates.length));
    let formsUsed = 0;
    for (const candidate of candidates) {
        if (usedCapacity <= availableCapacity || formsUsed >= formaLimit) break;
        usedCapacity -= candidate.savings;
        if (candidate.kind === "main") mainPolarities[candidate.index] = candidate.polarity;
        else exilusPolarity = candidate.polarity;
        formsUsed++;
    }

    return { mainPolarities, exilusPolarity };
}

export function getCapacityAwarePolarities(
    slotMods: (ModEntry | null)[],
    slotRanks: number[],
    slotCount: number,
    opts: OptimizerOptions,
    exilus?: { mod: ModEntry | null; rank: number; basePolarity: string },
): { mainPolarities: string[]; exilusPolarity: string } {
    const paddedDefaults = [...(opts.defaultSlotPolarities ?? opts.slotPolarities ?? [])];
    while (paddedDefaults.length < slotCount) paddedDefaults.push("");
    if (!opts.allowForma) {
        const mainPolarities = [...(opts.slotPolarities ?? [])];
        while (mainPolarities.length < slotCount) mainPolarities.push("");
        return { mainPolarities, exilusPolarity: exilus?.basePolarity ?? (opts.exilusPolarity ?? "") };
    }
    return minimizePolaritiesByCapacity(
        paddedDefaults,
        slotMods,
        slotRanks,
        opts.capacityConfig,
        opts.extraCapacitySlots ?? [],
        exilus,
        opts.maxFormaCount,
        opts.lockedSlotMask ?? [],
    );
}

export interface BeamState {
    mods: (ModEntry | null)[];
    ranks: (number | undefined)[];
    usedGroupMask: bigint;
    score: number;
    filledCount: number;
    /** Running capacity before Forma reductions, including fixed extra slots. */
    capacityUsed: number;
    /** Descending per-slot capacity savings available by changing polarity. */
    formaSavings: number[];
    /** With Forma, compact slot search can stop filling once the first slot is left empty. */
    closed?: boolean;
}

export function hasPrimaryElementContribution(effect: ModEffect): boolean {
    const hasDirectElement = (effect.heatBonus ?? 0) > 0 ||
        (effect.coldBonus ?? 0) > 0 ||
        (effect.electricityBonus ?? 0) > 0 ||
        (effect.toxinBonus ?? 0) > 0;
    if (hasDirectElement) return true;
    return (effect.conditionalEffects ?? []).some((conditional) =>
        (conditional.stats.heatBonus ?? 0) > 0 ||
        (conditional.stats.coldBonus ?? 0) > 0 ||
        (conditional.stats.electricityBonus ?? 0) > 0 ||
        (conditional.stats.toxinBonus ?? 0) > 0,
    );
}

export function getBeamStateSignature(
    mods: (ModEntry | null)[],
    ranks: (number | undefined)[],
    allowForma: boolean,
): string {
    const elementOrder: string[] = [];
    const orderIndependentMods: string[] = [];
    const placedMods: string[] = [];

    for (let index = 0; index < mods.length; index++) {
        const mod = mods[index];
        if (!mod) {
            if (!allowForma) placedMods.push("_");
            continue;
        }

        const rank = ranks[index] ?? mod.fusionLimit;
        const token = `${mod.uniqueName}@${rank}`;
        const effect = mod.effectsByRank[rank] ?? mod.effect;
        const directElement = (effect.heatBonus ?? 0) > 0 ||
            (effect.coldBonus ?? 0) > 0 ||
            (effect.electricityBonus ?? 0) > 0 ||
            (effect.toxinBonus ?? 0) > 0;
        const conditionalElement = (effect.conditionalEffects ?? []).some((conditional) =>
            (conditional.stats.heatBonus ?? 0) > 0 ||
            (conditional.stats.coldBonus ?? 0) > 0 ||
            (conditional.stats.electricityBonus ?? 0) > 0 ||
            (conditional.stats.toxinBonus ?? 0) > 0,
        );

        if (directElement || conditionalElement) elementOrder.push(token);
        if (!directElement && !conditionalElement) orderIndependentMods.push(token);
        if (!allowForma) placedMods.push(token);
    }

    // Without Forma, slot placement can change whether a build fits capacity, so keep
    // physical positions. With Forma, non-element mods can be freely reassigned; only
    // the direct and conditional elemental sequences affect damage composition.
    if (!allowForma) return placedMods.join("|");
    return [
        `elements:${elementOrder.join(">")}`,
        `other:${orderIndependentMods.sort().join("|")}`,
    ].join(";");
}

export function beamStateSignature(state: BeamState, allowForma: boolean): string {
    return getBeamStateSignature(state.mods, state.ranks, allowForma);
}

export function beamThemeSignature(state: Pick<BeamState, "mods" | "ranks">): string {
    const tags = new Set<string>();
    for (let index = 0; index < state.mods.length; index++) {
        const mod = state.mods[index];
        if (!mod) continue;
        const rank = state.ranks[index] ?? mod.fusionLimit;
        const effect = mod.effectsByRank[rank] ?? mod.effect;
        if (effect.tennokaiEnabled) tags.add("tennokai");
        if ((effect.tennokaiOpportunityChanceBonus ?? 0) > 0 || (effect.tennokaiOpportunityEveryHits ?? 0) > 0) {
            tags.add("tennokai-opportunity");
        }
        if ((effect.coldBonus ?? 0) > 0) tags.add("cold");
        if ((effect.heatBonus ?? 0) > 0) tags.add("heat");
        if ((effect.toxinBonus ?? 0) > 0) tags.add("toxin");
        if ((effect.electricityBonus ?? 0) > 0) tags.add("electricity");
        if ((effect.viralBonus ?? 0) > 0) tags.add("viral");
        if ((effect.corrosiveBonus ?? 0) > 0) tags.add("corrosive");
        if ((effect.radiationBonus ?? 0) > 0) tags.add("radiation");
        if ((effect.gasBonus ?? 0) > 0) tags.add("gas");
        if ((effect.magneticBonus ?? 0) > 0) tags.add("magnetic");
        if ((effect.blastBonus ?? 0) > 0) tags.add("blast");
        if ((effect.factionDamageBonus ?? 0) > 0 && effect.targetFaction) tags.add(`faction:${effect.targetFaction.toLowerCase()}`);
        if ((effect.directDamagePerStatusBonus ?? 0) > 0) tags.add("per-status");
        if ((effect.conditionOverloadDamagePerStatusBonus ?? 0) > 0) tags.add("per-status");
        if (
            (effect.critChanceBonus ?? 0) > 0 ||
            (effect.heavyAttackCritChanceBonus ?? 0) > 0 ||
            (effect.slideAttackCritChanceBonus ?? 0) > 0 ||
            (effect.critMultBonus ?? 0) > 0 ||
            (effect.strainInfectionCritDamagePerCyst ?? 0) > 0 ||
            (effect.criticalMutationCritChanceAndDamagePerKill ?? 0) > 0
        ) tags.add("crit");
    }
    return [...tags].sort().join("|");
}

export function chooseIndexCombos(length: number, pick: number): number[][] {
    if (pick <= 0 || pick > length) return [];
    const results: number[][] = [];
    const current: number[] = [];
    const walk = (start: number) => {
        if (current.length === pick) {
            results.push([...current]);
            return;
        }
        for (let index = start; index < length; index++) {
            current.push(index);
            walk(index + 1);
            current.pop();
        }
    };
    walk(0);
    return results;
}

export function chooseCandidateCombos(candidates: Candidate[], pick: number): Candidate[][] {
    if (pick <= 0 || pick > candidates.length) return [];
    const results: Candidate[][] = [];
    const current: Candidate[] = [];
    const walk = (start: number) => {
        if (current.length === pick) {
            results.push([...current]);
            return;
        }
        for (let index = start; index < candidates.length; index++) {
            current.push(candidates[index]);
            walk(index + 1);
            current.pop();
        }
    };
    walk(0);
    return results;
}
