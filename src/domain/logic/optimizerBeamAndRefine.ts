import type { WeaponEntry } from "../catalog/weaponCatalog";
import type { ModEntry, ModEffect } from "../catalog/modCatalog";
import { VILE_DISCHARGE_MOD_PATH } from "../catalog/modEffectUtils";
import type { ArcaneEntry } from "../catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "./arcaneEffects";
import {
    normalizeCriticalPrecisionHeadshotProjectiles,
    normalizeCriticalMutationPriorKills,
    normalizeBattacorAltFireChargeCount,
    normalizeDeadlyManeuversShotsRemaining,
    normalizeNecrophagicVigorHealthDrained,
} from "./damageCalc";
import { effectiveDrain, totalModCapacity } from "./capacityCalc";
import { normalizeExternalStatusTypes } from "./uniqueStatusRules";
import type { BeamState, Candidate } from "./optimizerCapacityAndSlots";
import {
    TENNOKAI_SEARCH_CANDIDATE_LIMIT,
    VILE_DISCHARGE_SEARCH_CANDIDATE_LIMIT,
    assignModsToSlots,
    beamStateSignature,
    beamThemeSignature,
    bestPolarity,
    buildCandidates,
    chooseCandidateCombos,
    chooseIndexCombos,
    fitsCapacity,
    fitsReassignableCapacity,
    getAllowedOwnedModRanks,
    getBeamStateSignature,
    getBlockingOptimizerEffectLines,
    getCapacityAwarePolarities,
    hasPrimaryElementContribution,
    minimizePolaritiesByCapacity,
    shortlistTennokaiCandidates,
    shortlistVileDischargeCandidates,
} from "./optimizerCapacityAndSlots";
import {
    ARCANE_MOD_JOINT_REFINE_PASSES,
    EXPECTED_ENCOUNTER_SEED_LIMIT,
    WINDOW_DPS_ENCOUNTER_SEED_LIMIT,
    refineBuildByExpectedEncounter,
} from "./optimizerEncounterSearch";
import type { OptimizeGoal, OptimizeResult, OptimizerOptions } from "./optimizerTargetProfiles";
import {
    FIXED_WINDOW_DPS_SECONDS,
    getTargetProfileAssumptions,
    isFiniteEncounterGoal,
    isFiniteWindowDpsGoal,
    makeWeaponForAttack,
    normalizeArcaneEffect,
} from "./optimizerTargetProfiles";
import {
    expectedEncounterScoreForEffects,
    isExpectedEncounterBetter,
    isFiniteObjectiveBetter,
    optimizeArcaneSlot,
    resultUsesAnyNonMaxed,
    scoreEffects,
    scoreOptimizeResult,
    scoreSlots,
} from "./optimizerScoring";

// ── Beam search ───────────────────────────────────────────────────────────────
// Scores each candidate set using the REAL slot polarities (or optimal forma
// polarities if allowForma is set) — this avoids over-conservative capacity
// rejection that was killing builds with polarity-matched mods.

// The optimizer needs enough search breadth to preserve synergistic element packages
// such as Viral + faction damage + status support, even when their partial builds look
// weaker than crit/heat-heavy shells early in the search.
const BEAM_WIDTH = 512;

const BEAM_WIDTH_PER_FILLED_COUNT = 128;

const BEAM_WIDTH_PER_THEME = 48;

// Fixed-window DPS has a bounded exact refinement pass after this proxy beam.
// Keep its lower beam separate from Expected TTK until both objectives pass the
// full exact-winner and local-neighborhood checks at the same reduced breadth.
const WINDOW_DPS_BEAM_WIDTH = 512;

const WINDOW_DPS_BEAM_WIDTH_PER_FILLED_COUNT = 128;

const WINDOW_DPS_BEAM_WIDTH_PER_THEME = 48;

const COMBO_REFINE_SHORTLIST = 10;

const COMBO_REFINE_MAX_SWAPS = 3;

function beamSearch(
    weapon: WeaponEntry,
    candidates: Candidate[],
    goal: OptimizeGoal,
    slotCount: number,
    opts: OptimizerOptions,
    useTennokaiSearchProxy = false,
    useVileDischargeSearchProxy = false,
): {
    mods: ModEntry[];
    ranks: number[];
    expectedEncounterSeeds: Array<{ mods: ModEntry[]; ranks: number[] }>;
    tennokaiSearchSeeds: Array<{ mods: ModEntry[]; ranks: number[] }>;
    vileDischargeSearchSeeds: Array<{ mods: ModEntry[]; ranks: number[] }>;
    scoreCache: Map<string, number>;
} {
    const {
        capacityConfig,
        targetFaction = "",
        allowForma = false,
        extraCapacitySlots = [],
        preEquippedEffects = [],
        lockedSlots = [],
        lockedSlotRanks = [],
    } = opts;
    const compactSlotSearch = !lockedSlots.some(Boolean);
    const compactFormaSearch = allowForma && compactSlotSearch;
    const compactCapacityCache = new Map<string, boolean>();
    const defaultPolarities = [...(opts.defaultSlotPolarities ?? opts.slotPolarities ?? [])];
    while (defaultPolarities.length < slotCount) defaultPolarities.push("");
    const availableForma = Math.max(0, opts.maxFormaCount ?? slotCount);
    const incompatibilityGroupBits = new Map<string, bigint>();
    let nextIncompatibilityGroupBit = 0n;
    const getIncompatibilityGroupBit = (group: string): bigint => {
        let bit = incompatibilityGroupBits.get(group);
        if (bit === undefined) {
            bit = 1n << nextIncompatibilityGroupBit;
            nextIncompatibilityGroupBit++;
            incompatibilityGroupBits.set(group, bit);
        }
        return bit;
    };
    for (const mod of lockedSlots) {
        if (mod) getIncompatibilityGroupBit(mod.incompatibilityGroup);
    }
    for (const candidate of candidates) {
        candidate.groupBit = getIncompatibilityGroupBit(candidate.mod.incompatibilityGroup);
    }
    let lockedGroupMask = 0n;
    for (const mod of lockedSlots) {
        if (mod) lockedGroupMask |= getIncompatibilityGroupBit(mod.incompatibilityGroup);
    }
    const capacityLimit = capacityConfig ? totalModCapacity(capacityConfig) : Number.POSITIVE_INFINITY;
    const fixedExtraCapacity = capacityConfig
        ? extraCapacitySlots.reduce((total, extra) => total + effectiveDrain(extra.mod, extra.polarity, extra.rank), 0)
        : 0;
    const scoreEffectsScratch: (ModEffect | null)[] = [];
    const beamWidth = useTennokaiSearchProxy
        ? 10
        : goal === "windowDps" ? WINDOW_DPS_BEAM_WIDTH : BEAM_WIDTH;
    const beamWidthPerFilledCount = useTennokaiSearchProxy
        ? 6
        : goal === "windowDps" ? WINDOW_DPS_BEAM_WIDTH_PER_FILLED_COUNT : BEAM_WIDTH_PER_FILLED_COUNT;
    const beamWidthPerTheme = useTennokaiSearchProxy
        ? 3
        : goal === "windowDps" ? WINDOW_DPS_BEAM_WIDTH_PER_THEME : BEAM_WIDTH_PER_THEME;
    const stateHasTennokaiEnablement = (state: BeamState) => state.mods.some((mod, index) => {
        if (!mod) return false;
        const rank = state.ranks[index] ?? mod.fusionLimit;
        return mod.effectsByRank[rank]?.tennokaiEnabled === true || mod.effect.tennokaiEnabled === true;
    }) || preEquippedEffects.some((effect) => effect?.tennokaiEnabled === true);

    const insertFormaSaving = (savings: number[], saving: number): number[] => {
        let insertAt = 0;
        while (insertAt < savings.length && savings[insertAt] >= saving) insertAt++;
        return [...savings.slice(0, insertAt), saving, ...savings.slice(insertAt)];
    };

    let initialCapacityUsed = fixedExtraCapacity;
    const initialFormaSavings: number[] = [];
    if (capacityConfig && allowForma) {
        for (let index = 0; index < lockedSlots.length; index++) {
            const mod = lockedSlots[index];
            if (!mod) continue;
            const rank = lockedSlotRanks[index] ?? mod.fusionLimit;
            const basePolarity = defaultPolarities[index] ?? "";
            initialCapacityUsed += effectiveDrain(mod, basePolarity, rank);
            const targetPolarity = mod.polarity ?? "";
            if (!targetPolarity || targetPolarity === basePolarity || opts.lockedSlotMask?.[index]) continue;
            const saving = effectiveDrain(mod, basePolarity, rank) - effectiveDrain(mod, targetPolarity, rank);
            if (saving > 0) initialFormaSavings.push(saving);
        }
        initialFormaSavings.sort((left, right) => right - left);
    }

    const fitsWithForma = (capacityUsed: number, formaSavings: number[]): boolean => {
        if (!capacityConfig) return true;
        if (capacityUsed <= capacityLimit) return true;
        let reducedCapacity = capacityUsed;
        for (let index = 0; index < Math.min(availableForma, formaSavings.length); index++) {
            reducedCapacity -= formaSavings[index];
            if (reducedCapacity <= capacityLimit) return true;
        }
        return false;
    };

    // Capacity checking for compact unlocked-slot states uses the same assignment
    // rules as final placement while preserving elemental mod order.
    const nonFormaPolarities = [...(opts.slotPolarities ?? [])];
    while (nonFormaPolarities.length < slotCount) nonFormaPolarities.push("");

    const fitsCompactedSet = (mods: (ModEntry | null)[], ranks: (number | undefined)[]): boolean => {
        const signature = getBeamStateSignature(mods, ranks, true);
        const cached = compactCapacityCache.get(signature);
        if (cached !== undefined) return cached;

        const selectedMods = mods.flatMap((mod) => mod ? [mod] : []);
        const selectedRanks = mods.flatMap((mod, index) => mod ? [ranks[index] ?? mod.fusionLimit] : []);
        let fits: boolean;
        if (allowForma) {
            fits = fitsReassignableCapacity(selectedMods, selectedRanks, slotCount, opts);
        } else {
            const assignment = assignModsToSlots(selectedMods, selectedRanks, nonFormaPolarities, slotCount, false);
            fits = fitsCapacity(
                assignment.slotMods,
                assignment.slotRanks,
                capacityConfig!,
                assignment.resultPolarities,
                extraCapacitySlots,
            );
        }
        compactCapacityCache.set(signature, fits);
        return fits;
    };

    let beam: BeamState[] = [{
        mods:      [...Array(slotCount).fill(null)].map((_, i) => lockedSlots[i] ?? null),
        ranks:     [...Array(slotCount).fill(undefined)].map((_, i) => lockedSlotRanks[i]),
        usedGroupMask: lockedGroupMask,
        score:     scoreSlots(
            weapon,
            [...Array(slotCount).fill(null)].map((_, i) => lockedSlots[i] ?? null),
            [...Array(slotCount).fill(undefined)].map((_, i) => lockedSlotRanks[i]),
            goal,
            targetFaction,
            undefined,
            preEquippedEffects,
            opts.conditionalState,
            opts.targetProfileOverride,
            scoreEffectsScratch,
            opts.meleeStanceCombo,
            useTennokaiSearchProxy,
            useVileDischargeSearchProxy,
        ),
        filledCount: lockedSlots.filter(Boolean).length,
        capacityUsed: initialCapacityUsed,
        formaSavings: initialFormaSavings,
        closed: false,
    }];

    for (let slotIdx = 0; slotIdx < slotCount; slotIdx++) {
        if (lockedSlots[slotIdx]) continue;
        const nextStates: BeamState[] = [];

        for (const state of beam) {
            if (state.closed) {
                nextStates.push(state);
                continue;
            }

            // Unlocked slots are assigned after mod selection. Search one compact
            // ordering for each selected set and preserve only elemental ordering,
            // instead of scoring every physical shuffle of order-independent mods.
            nextStates.push(compactSlotSearch ? { ...state, closed: true } : state);

            if (compactSlotSearch && state.mods.slice(0, slotIdx).some((mod) => !mod)) continue;

            // The nearest preceding order-independent mod is shared by every candidate
            // considered for this state. Resolve it once instead of allocating and
            // scanning a reversed slice for each non-element candidate.
            let lastOrderIndependentName: string | undefined;
            if (compactSlotSearch) {
                for (let index = slotIdx - 1; index >= 0; index--) {
                    const existing = state.mods[index];
                    if (!existing) continue;
                    const existingRank = state.ranks[index] ?? existing.fusionLimit;
                    if (!hasPrimaryElementContribution(existing.effectsByRank[existingRank] ?? existing.effect)) {
                        lastOrderIndependentName = existing.uniqueName;
                        break;
                    }
                }
            }

            for (const { mod, rank, groupBit } of candidates) {
                const candidateGroupBit = groupBit!;
                if ((state.usedGroupMask & candidateGroupBit) !== 0n) continue;

                const candidateEffect = mod.effectsByRank[rank] ?? mod.effect;
                if (compactSlotSearch && !hasPrimaryElementContribution(candidateEffect)) {
                    if (lastOrderIndependentName && lastOrderIndependentName.localeCompare(mod.uniqueName) > 0) continue;
                }

                const newMods  = [...state.mods];
                const newRanks = [...state.ranks];
                newMods[slotIdx]  = mod;
                newRanks[slotIdx] = rank;

                let capacityUsed = state.capacityUsed;
                let formaSavings = state.formaSavings;
                if (capacityConfig) {
                    if (allowForma) {
                        const basePolarity = defaultPolarities[slotIdx] ?? "";
                        capacityUsed += effectiveDrain(mod, basePolarity, rank);
                        const targetPolarity = mod.polarity ?? "";
                        if (targetPolarity && targetPolarity !== basePolarity && !opts.lockedSlotMask?.[slotIdx]) {
                            const saving = effectiveDrain(mod, basePolarity, rank) - effectiveDrain(mod, targetPolarity, rank);
                            if (saving > 0) formaSavings = insertFormaSaving(state.formaSavings, saving);
                        }
                    }
                    let fits = allowForma
                        ? fitsWithForma(capacityUsed, formaSavings)
                        : compactSlotSearch
                            ? fitsCompactedSet(newMods, newRanks)
                            : fitsCapacity(newMods, newRanks, capacityConfig, nonFormaPolarities, extraCapacitySlots);
                    if (compactFormaSearch) {
                        if (!fits) {
                            fits ||= fitsCompactedSet(newMods, newRanks);
                        }
                    }
                    if (!fits) continue;
                }

                nextStates.push({
                    mods: newMods,
                    ranks: newRanks,
                    usedGroupMask: state.usedGroupMask | candidateGroupBit,
                    score: Number.NaN,
                    filledCount: state.filledCount + 1,
                    capacityUsed,
                    formaSavings,
                    closed: false,
                });
            }
        }

        const deduped = new Map<string, BeamState>();
        for (const candidate of nextStates) {
            const signature = `${beamStateSignature(candidate, compactSlotSearch)};state:${candidate.closed ? "closed" : "open"}`;
            if (deduped.has(signature)) continue;
            if (!Number.isFinite(candidate.score)) {
                candidate.score = scoreSlots(
                    weapon,
                    candidate.mods,
                    candidate.ranks,
                    goal,
                    targetFaction,
                    undefined,
                    preEquippedEffects,
                    opts.conditionalState,
                    opts.targetProfileOverride,
                    scoreEffectsScratch,
                    opts.meleeStanceCombo,
                    useTennokaiSearchProxy,
                    useVileDischargeSearchProxy,
                );
            }
            deduped.set(signature, candidate);
        }

        const byFilledCount = new Map<number, BeamState[]>();
        for (const candidate of deduped.values()) {
            if (!byFilledCount.has(candidate.filledCount)) byFilledCount.set(candidate.filledCount, []);
            byFilledCount.get(candidate.filledCount)!.push(candidate);
        }

        const diversified: BeamState[] = [];
        for (const states of byFilledCount.values()) {
            states.sort((a, b) => b.score - a.score);
            diversified.push(...states.slice(0, beamWidthPerFilledCount));
        }

        const byTheme = new Map<string, BeamState[]>();
        for (const candidate of deduped.values()) {
            const signature = beamThemeSignature(candidate);
            if (!byTheme.has(signature)) byTheme.set(signature, []);
            byTheme.get(signature)!.push(candidate);
        }
        for (const states of byTheme.values()) {
            states.sort((a, b) => b.score - a.score);
            diversified.push(...states.slice(0, beamWidthPerTheme));
        }

        diversified.sort((a, b) => {
            if (useTennokaiSearchProxy) {
                const enablementDifference = Number(stateHasTennokaiEnablement(b)) - Number(stateHasTennokaiEnablement(a));
                if (enablementDifference !== 0) return enablementDifference;
            }
            return b.score - a.score;
        });
        beam = diversified.slice(0, beamWidth);
    }

    const best = beam[0];
    const resultMods: ModEntry[] = [];
    const resultRanks: number[] = [];
    for (let i = 0; i < slotCount; i++) {
        const m = best.mods[i];
        if (m) { resultMods.push(m); resultRanks.push(best.ranks[i] ?? m.fusionLimit); }
    }
    const expectedEncounterSeeds: Array<{ mods: ModEntry[]; ranks: number[] }> = [];
    const tennokaiSearchSeeds: Array<{ mods: ModEntry[]; ranks: number[] }> = [];
    const vileDischargeSearchSeeds: Array<{ mods: ModEntry[]; ranks: number[] }> = [];
    if (useTennokaiSearchProxy && beam.length > 0) {
        const maxFilledCount = Math.max(...beam.map((state) => state.filledCount));
        const finalists = beam.filter((state) => state.filledCount === maxFilledCount && stateHasTennokaiEnablement(state));
        const fallbackFinalists = finalists.length > 0
            ? finalists
            : beam.filter((state) => state.filledCount === maxFilledCount);
        for (const state of fallbackFinalists.slice(0, 10)) {
            tennokaiSearchSeeds.push({
                mods: state.mods.flatMap((mod) => mod ? [mod] : []),
                ranks: state.mods.flatMap((mod, index) => mod ? [state.ranks[index] ?? mod.fusionLimit] : []),
            });
        }
    }
    if (useVileDischargeSearchProxy && beam.length > 0) {
        const hasVileDischarge = (state: BeamState) => state.mods.some((mod) => mod?.path === VILE_DISCHARGE_MOD_PATH);
        const finalists = beam.filter(hasVileDischarge).sort((left, right) => right.score - left.score);
        for (const state of finalists.slice(0, 10)) {
            vileDischargeSearchSeeds.push({
                mods: state.mods.flatMap((mod) => mod ? [mod] : []),
                ranks: state.mods.flatMap((mod, index) => mod ? [state.ranks[index] ?? mod.fusionLimit] : []),
            });
        }
    }
    if (isFiniteEncounterGoal(goal) && !lockedSlots.some(Boolean) && beam.length > 1) {
        const encounterSeedLimit = goal === "windowDps"
            ? WINDOW_DPS_ENCOUNTER_SEED_LIMIT
            : EXPECTED_ENCOUNTER_SEED_LIMIT;
        const maxFilledCount = Math.max(...beam.map((state) => state.filledCount));
        const finalists = beam.filter((state) => state.filledCount === maxFilledCount);
        const seenBuilds = new Set<string>();
        const seenThemes = new Set<string>();
        const takeFinalist = (state: BeamState) => {
            const mods = state.mods.flatMap((mod) => mod ? [mod] : []);
            const ranks = state.mods.flatMap((mod, index) => mod ? [state.ranks[index] ?? mod.fusionLimit] : []);
            const signature = getBeamStateSignature(mods, ranks, true);
            if (seenBuilds.has(signature)) return;
            seenBuilds.add(signature);
            expectedEncounterSeeds.push({ mods, ranks });
        };
        // The beam already keeps high-scoring states from distinct effect themes.
        // Preserve that diversity for the exact encounter pass before filling any
        // remaining seed slots with the best unique proxy states.
        for (const state of finalists) {
            const theme = beamThemeSignature(state);
            if (seenThemes.has(theme)) continue;
            seenThemes.add(theme);
            takeFinalist(state);
            if (expectedEncounterSeeds.length >= encounterSeedLimit) break;
        }
        if (expectedEncounterSeeds.length < encounterSeedLimit) {
            for (const state of finalists) {
                takeFinalist(state);
                if (expectedEncounterSeeds.length >= encounterSeedLimit) break;
            }
        }
    }
    const scoreCache = new Map<string, number>();
    for (const state of beam) {
        const signature = getBeamStateSignature(state.mods, state.ranks, true);
        if (!scoreCache.has(signature)) scoreCache.set(signature, state.score);
    }
    return { mods: resultMods, ranks: resultRanks, expectedEncounterSeeds, tennokaiSearchSeeds, vileDischargeSearchSeeds, scoreCache };
}

function refineBuildSet(
    weapon: WeaponEntry,
    selectedMods: ModEntry[],
    selectedRanks: number[],
    candidates: Candidate[],
    goal: OptimizeGoal,
    opts: OptimizerOptions,
    extraEffects: (ModEffect | null)[] = [],
    arcaneEffect?: Partial<ModEffect> | null,
    sharedScoreCache?: Map<string, number>,
): { mods: ModEntry[]; ranks: number[] } {
    const {
        slotPolarities = [],
        targetFaction = "",
        allowForma = false,
        capacityConfig,
        preEquippedEffects = [],
    } = opts;

    let mods = [...selectedMods];
    let ranks = [...selectedRanks];
    const padded = [...slotPolarities];
    while (padded.length < mods.length) padded.push("");

    const scoreCache = sharedScoreCache ?? new Map<string, number>();
    const scoreCurrent = (modsToScore: ModEntry[], ranksToScore: number[]) => {
        const key = getBeamStateSignature(modsToScore, ranksToScore, true);
        const cached = scoreCache.get(key);
        if (cached !== undefined) return cached;
        const effects = modsToScore.map((mod, index) => mod.effectsByRank[ranksToScore[index]] ?? mod.effect);
        const score = scoreEffects(weapon, [...preEquippedEffects, ...effects, ...extraEffects], goal, targetFaction, arcaneEffect, opts.targetProfileOverride, opts.conditionalState, opts.meleeStanceCombo);
        scoreCache.set(key, score);
        return score;
    };

    let improved = true;
    while (improved) {
        improved = false;
        let bestScore = scoreCurrent(mods, ranks);
        let bestMods = mods;
        let bestRanks = ranks;

        const presentGroups = new Set(mods.map(mod => mod.incompatibilityGroup));
        const presentNames = new Set(mods.map(mod => mod.uniqueName));

        for (let replaceIdx = 0; replaceIdx < mods.length; replaceIdx++) {
            const replaced = mods[replaceIdx];
            const baseGroups = new Set(presentGroups);
            baseGroups.delete(replaced.incompatibilityGroup);
            const baseNames = new Set(presentNames);
            baseNames.delete(replaced.uniqueName);

            for (const candidate of candidates) {
                if (baseGroups.has(candidate.mod.incompatibilityGroup)) continue;
                if (baseNames.has(candidate.mod.uniqueName)) continue;

                const trialMods = [...mods];
                const trialRanks = [...ranks];
                trialMods[replaceIdx] = candidate.mod;
                trialRanks[replaceIdx] = candidate.rank;

                const { slotMods, slotRanks, resultPolarities } = assignModsToSlots(
                    trialMods,
                    trialRanks,
                    padded,
                    trialMods.length,
                    allowForma,
                );

                const capPolarities = allowForma
                    ? getCapacityAwarePolarities(slotMods, slotRanks, trialMods.length, opts).mainPolarities
                    : resultPolarities;
                if (capacityConfig && !fitsCapacity(slotMods, slotRanks, capacityConfig, capPolarities, opts.extraCapacitySlots)) continue;

                const compactMods = slotMods.filter((mod): mod is ModEntry => !!mod);
                const compactRanks = slotMods.flatMap((mod, index) => (mod ? [slotRanks[index]] : []));
                const trialScore = scoreCurrent(compactMods, compactRanks);
                if (trialScore > bestScore) {
                    bestScore = trialScore;
                    bestMods = compactMods;
                    bestRanks = compactRanks;
                    improved = true;
                }
            }
        }

        mods = bestMods;
        ranks = bestRanks;
    }

    return { mods, ranks };
}

function fillEmptySlots(
    weapon: WeaponEntry,
    selectedMods: ModEntry[],
    selectedRanks: number[],
    candidates: Candidate[],
    goal: OptimizeGoal,
    slotCount: number,
    opts: OptimizerOptions,
    extraEffects: (ModEffect | null)[] = [],
    arcaneEffect?: Partial<ModEffect> | null,
): { mods: ModEntry[]; ranks: number[] } {
    const {
        slotPolarities = [],
        targetFaction = "",
        allowForma = false,
        capacityConfig,
        preEquippedEffects = [],
    } = opts;

    let mods = [...selectedMods];
    let ranks = [...selectedRanks];
    const padded = [...slotPolarities];
    while (padded.length < slotCount) padded.push("");

    const scoreCache = new Map<string, number>();
    const scoreCurrent = (modsToScore: ModEntry[], ranksToScore: number[]) => {
        const key = getBeamStateSignature(modsToScore, ranksToScore, true);
        const cached = scoreCache.get(key);
        if (cached !== undefined) return cached;
        const effects = modsToScore.map((mod, index) => mod.effectsByRank[ranksToScore[index]] ?? mod.effect);
        const score = scoreEffects(weapon, [...preEquippedEffects, ...effects, ...extraEffects], goal, targetFaction, arcaneEffect, opts.targetProfileOverride, opts.conditionalState, opts.meleeStanceCombo);
        scoreCache.set(key, score);
        return score;
    };

    let improved = true;
    while (improved && mods.length < slotCount) {
        improved = false;
        const presentGroups = new Set(mods.map(mod => mod.incompatibilityGroup));
        const presentNames = new Set(mods.map(mod => mod.uniqueName));
        const baseScore = scoreCurrent(mods, ranks);
        let bestScore = baseScore;
        let bestMods = mods;
        let bestRanks = ranks;

        for (const candidate of candidates) {
            if (presentGroups.has(candidate.mod.incompatibilityGroup)) continue;
            if (presentNames.has(candidate.mod.uniqueName)) continue;

            const trialMods = [...mods, candidate.mod];
            const trialRanks = [...ranks, candidate.rank];
            const { slotMods, slotRanks, resultPolarities } = assignModsToSlots(
                trialMods,
                trialRanks,
                padded,
                slotCount,
                allowForma,
            );

            const capPolarities = allowForma
                ? getCapacityAwarePolarities(slotMods, slotRanks, slotCount, opts).mainPolarities
                : resultPolarities;
            if (capacityConfig && !fitsCapacity(slotMods, slotRanks, capacityConfig, capPolarities, opts.extraCapacitySlots)) continue;

            const compactMods = slotMods.filter((mod): mod is ModEntry => !!mod);
            const compactRanks = slotMods.flatMap((mod, index) => (mod ? [slotRanks[index]] : []));
            const trialScore = scoreCurrent(compactMods, compactRanks);
            if (trialScore > bestScore) {
                bestScore = trialScore;
                bestMods = compactMods;
                bestRanks = compactRanks;
                improved = true;
            }
        }

        mods = bestMods;
        ranks = bestRanks;
    }

    return { mods, ranks };
}

function comboRefineBuildSet(
    weapon: WeaponEntry,
    selectedMods: ModEntry[],
    selectedRanks: number[],
    candidates: Candidate[],
    goal: OptimizeGoal,
    opts: OptimizerOptions,
    extraEffects: (ModEffect | null)[] = [],
    arcaneEffect?: Partial<ModEffect> | null,
    sharedScoreCache?: Map<string, number>,
): { mods: ModEntry[]; ranks: number[] } {
    const {
        slotPolarities = [],
        targetFaction = "",
        allowForma = false,
        capacityConfig,
        preEquippedEffects = [],
    } = opts;

    if (selectedMods.length === 0 || candidates.length === 0) {
        return { mods: selectedMods, ranks: selectedRanks };
    }

    const padded = [...slotPolarities];
    while (padded.length < Math.max(selectedMods.length, 8)) padded.push("");

    const scoreCache = sharedScoreCache ?? new Map<string, number>();
    const scoreCurrent = (modsToScore: ModEntry[], ranksToScore: number[]) => {
        const key = getBeamStateSignature(modsToScore, ranksToScore, true);
        const cached = scoreCache.get(key);
        if (cached !== undefined) return cached;
        const effects = modsToScore.map((mod, index) => mod.effectsByRank[ranksToScore[index]] ?? mod.effect);
        const score = scoreEffects(weapon, [...preEquippedEffects, ...effects, ...extraEffects], goal, targetFaction, arcaneEffect, opts.targetProfileOverride, opts.conditionalState, opts.meleeStanceCombo);
        scoreCache.set(key, score);
        return score;
    };

    let mods = [...selectedMods];
    let ranks = [...selectedRanks];

    let improved = true;
    while (improved) {
        improved = false;
        const currentScore = scoreCurrent(mods, ranks);
        const presentNames = new Set(mods.map((mod) => mod.uniqueName));

        const shortlist = candidates
            .filter(({ mod }) => !presentNames.has(mod.uniqueName))
            .map((candidate) => {
                let bestReplacementScore = -Infinity;
                for (let replaceIndex = 0; replaceIndex < mods.length; replaceIndex++) {
                    const trialMods = [...mods];
                    const trialRanks = [...ranks];
                    trialMods[replaceIndex] = candidate.mod;
                    trialRanks[replaceIndex] = candidate.rank;
                    const { slotMods, slotRanks, resultPolarities } = assignModsToSlots(
                        trialMods,
                        trialRanks,
                        padded,
                        Math.max(mods.length, trialMods.length),
                        allowForma,
                    );
                    const capPolarities = allowForma
                        ? getCapacityAwarePolarities(slotMods, slotRanks, Math.max(mods.length, trialMods.length), opts).mainPolarities
                        : resultPolarities;
                    if (capacityConfig && !fitsCapacity(slotMods, slotRanks, capacityConfig, capPolarities, opts.extraCapacitySlots)) {
                        continue;
                    }
                    const compactMods = slotMods.filter((mod): mod is ModEntry => !!mod);
                    const compactRanks = slotMods.flatMap((mod, index) => (mod ? [slotRanks[index]] : []));
                    bestReplacementScore = Math.max(bestReplacementScore, scoreCurrent(compactMods, compactRanks));
                }
                return { candidate, candidateScore: bestReplacementScore };
            })
            .filter((entry) => Number.isFinite(entry.candidateScore))
            .sort((a, b) => b.candidateScore - a.candidateScore)
            .slice(0, COMBO_REFINE_SHORTLIST)
            .map((entry) => entry.candidate);

        if (!shortlist.length) break;

        let bestScore = currentScore;
        let bestMods = mods;
        let bestRanks = ranks;

        for (let swapCount = 1; swapCount <= Math.min(COMBO_REFINE_MAX_SWAPS, mods.length, shortlist.length); swapCount++) {
            const removeCombos = chooseIndexCombos(mods.length, swapCount);
            const addCombos = chooseCandidateCombos(shortlist, swapCount);

            for (const removeIndexes of removeCombos) {
                const removeSet = new Set(removeIndexes);
                const keptMods = mods.filter((_, index) => !removeSet.has(index));
                const keptRanks = ranks.filter((_, index) => !removeSet.has(index));
                const keptNames = new Set(keptMods.map((mod) => mod.uniqueName));
                const keptGroups = new Set(keptMods.map((mod) => mod.incompatibilityGroup));

                for (const addCombo of addCombos) {
                    let valid = true;
                    const trialMods = [...keptMods];
                    const trialRanks = [...keptRanks];
                    const localNames = new Set(keptNames);
                    const localGroups = new Set(keptGroups);

                    for (const candidate of addCombo) {
                        if (localNames.has(candidate.mod.uniqueName) || localGroups.has(candidate.mod.incompatibilityGroup)) {
                            valid = false;
                            break;
                        }
                        localNames.add(candidate.mod.uniqueName);
                        localGroups.add(candidate.mod.incompatibilityGroup);
                        trialMods.push(candidate.mod);
                        trialRanks.push(candidate.rank);
                    }
                    if (!valid) continue;

                    const { slotMods, slotRanks, resultPolarities } = assignModsToSlots(
                        trialMods,
                        trialRanks,
                        padded,
                        Math.max(mods.length, trialMods.length),
                        allowForma,
                    );

                    const capPolarities = allowForma
                        ? getCapacityAwarePolarities(slotMods, slotRanks, Math.max(mods.length, trialMods.length), opts).mainPolarities
                        : resultPolarities;
                    if (capacityConfig && !fitsCapacity(slotMods, slotRanks, capacityConfig, capPolarities, opts.extraCapacitySlots)) continue;

                    const compactMods = slotMods.filter((mod): mod is ModEntry => !!mod);
                    const compactRanks = slotMods.flatMap((mod, index) => (mod ? [slotRanks[index]] : []));
                    const trialScore = scoreCurrent(compactMods, compactRanks);
                    if (trialScore > bestScore + 1e-9) {
                        bestScore = trialScore;
                        bestMods = compactMods;
                        bestRanks = compactRanks;
                    }
                }
            }
        }

        if (bestScore > currentScore + 1e-9) {
            mods = bestMods;
            ranks = bestRanks;
            improved = true;
        }
    }

    return { mods, ranks };
}

// ── Exilus optimization ───────────────────────────────────────────────────────

function optimizeExilusSlot(
    weapon: WeaponEntry,
    allMods: ModEntry[],
    mainSlots: (ModEntry | null)[],
    mainSlotRanks: number[],
    mainSlotPolarities: string[],
    mainBuildEffects: (import("../catalog/modCatalog").ModEffect | null)[],
    goal: OptimizeGoal,
    targetFaction: string,
    exilusPolarity: string,
    opts: OptimizerOptions,
    arcaneEffect: Partial<ModEffect> | null = null,
    allowMoveMain = true,
): { mod: ModEntry | null; rank: number; polarity: string; movedMainIndex?: number } {
    const eligibleExilus = allMods.filter(m =>
        m.hasDamageEffect &&
        m.isExilus &&
        !m.isAura &&
        !(opts.excludedModUniqueNames?.has(m.uniqueName)) &&
        (!opts.ownedModUniqueNames || opts.ownedModUniqueNames.has(m.uniqueName))
    );
    if (!eligibleExilus.length) return { mod: null, rank: 0, polarity: exilusPolarity };

    const evaluate = (effects: (ModEffect | null)[]) => {
        const allEffects = [...(opts.preEquippedEffects ?? []), ...effects,
            ...(arcaneEffect ? [normalizeArcaneEffect(arcaneEffect)] : [])];
        if (isFiniteEncounterGoal(goal)) {
            return expectedEncounterScoreForEffects(
                weapon, allEffects, targetFaction, opts.targetProfileOverride, opts.conditionalState,
                isFiniteWindowDpsGoal(goal) ? FIXED_WINDOW_DPS_SECONDS : undefined,
            );
        }
        return {
            score: scoreEffects(weapon, allEffects, goal, targetFaction, null, opts.targetProfileOverride, opts.conditionalState, opts.meleeStanceCombo),
            timeToKillSeconds: null,
        };
    };
    const baseScore = evaluate(mainBuildEffects);
    let bestImprovingMod: ModEntry | null = null;
    let bestImprovingRank = 0;
    let bestImprovingPolarity = exilusPolarity;
    let bestImprovingScore = baseScore;
    let movedMainIndex: number | undefined;

    for (const mod of eligibleExilus) {
        // Exilus mods can occupy a main slot. Move an unlocked copy to the
        // Exilus slot before testing it, so the main slot can be refilled.
        const installedIndex = mainSlots.findIndex((installed) => installed &&
            (installed.uniqueName === mod.uniqueName || installed.incompatibilityGroup === mod.incompatibilityGroup));
        if (installedIndex >= 0 && (!allowMoveMain || opts.lockedSlots?.[installedIndex])) continue;
        const trialSlots = [...mainSlots];
        const trialRanks = [...mainSlotRanks];
        const trialEffects = [...mainBuildEffects];
        if (installedIndex >= 0) {
            trialSlots[installedIndex] = null;
            trialRanks[installedIndex] = 0;
            trialEffects[installedIndex] = null;
        }
        const allowedRanks = getAllowedOwnedModRanks(mod, opts).sort((left, right) => right - left);
        for (const r of allowedRanks) {
            if (getBlockingOptimizerEffectLines(mod, r, {
                headIsWeakPoint: getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride).headIsWeakPoint,
                selectedAttackName: weapon.selectedAttackName,
                selectedAttackTrigger: weapon.trigger,
                selectedAttackIsAreaDamage: weapon.selectedAttackIsAreaDamage,
                targetFaction,
                targetHasOverguard: getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride).overguard > 0,
                selectedAttackUsesSlamDamageBonus: weapon.selectedAttackUsesSlamDamageBonus === true,
                selectedWeaponName: weapon.name,
                selectedAttackHeadshotRate: getTargetProfileAssumptions(targetFaction, opts.targetProfileOverride).headshotHitRate,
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
                selectedGoal: goal,
            }).length > 0) continue;
            const candidatePolarity = opts.allowForma && opts.capacityConfig ? bestPolarity(mod) : exilusPolarity;
            let selectedPolarity = candidatePolarity;
            if (opts.capacityConfig) {
                const capSlots = trialSlots;
                const capRanks = trialRanks;
                const cappedPolarities = opts.allowForma
                    ? getCapacityAwarePolarities(
                        trialSlots,
                        trialRanks,
                        trialSlots.length,
                        opts,
                        { mod, rank: r, basePolarity: exilusPolarity },
                    )
                    : { mainPolarities: [...mainSlotPolarities], exilusPolarity: candidatePolarity };
                const capPols = cappedPolarities.mainPolarities;
                selectedPolarity = cappedPolarities.exilusPolarity;
                const capExtraSlots = [
                    ...(opts.extraCapacitySlots ?? []),
                    { mod, rank: r, polarity: cappedPolarities.exilusPolarity },
                ];
                if (!fitsCapacity(capSlots, capRanks, opts.capacityConfig, capPols, capExtraSlots)) continue;
            }
            const e = mod.effectsByRank[r] ?? mod.effect;
            const s = evaluate([...trialEffects, e]);
            const improves = isFiniteEncounterGoal(goal)
                ? isFiniteObjectiveBetter(goal, s, bestImprovingScore)
                : s.score > bestImprovingScore.score + Math.max(1e-9, Math.abs(bestImprovingScore.score) * 1e-12);
            const sameBuildMoved = installedIndex >= 0 && bestImprovingMod === null &&
                mainSlots[installedIndex]?.uniqueName === mod.uniqueName && mainSlotRanks[installedIndex] === r &&
                Math.abs(s.score - baseScore.score) <= Math.max(1e-9, Math.abs(baseScore.score) * 1e-12) &&
                (s.timeToKillSeconds === baseScore.timeToKillSeconds ||
                    (s.timeToKillSeconds !== null && baseScore.timeToKillSeconds !== null &&
                        Math.abs(s.timeToKillSeconds - baseScore.timeToKillSeconds) <= 1e-9));
            if (improves || sameBuildMoved) {
                bestImprovingScore = s;
                bestImprovingMod = mod;
                bestImprovingRank = r;
                bestImprovingPolarity = selectedPolarity;
                movedMainIndex = installedIndex >= 0 ? installedIndex : undefined;
            }

        }
    }
    return { mod: bestImprovingMod, rank: bestImprovingRank, polarity: bestImprovingPolarity, movedMainIndex };
}

// ── Public API ────────────────────────────────────────────────────────────────

function optimizeBuildInternal(
    weapon: WeaponEntry,
    availableMods: ModEntry[] | null,
    goal: OptimizeGoal,
    slotCount: number,
    opts: OptimizerOptions = {},
): OptimizeResult {
    if (!availableMods) availableMods = [];

    const {
        slotPolarities = [],
        defaultSlotPolarities = slotPolarities,
        targetFaction = "",
        allowCatalyst = false,
        allowForma = false,
        optimizeExilus = false,
        exilusPolarity = "",
        optimizeArcane = false,
        buildForAttack: requestedBuildForAttack,
        lockedSlots = [],
        lockedSlotRanks = [],
        preEquippedEffects = [],
    } = opts;
    const buildForAttack = requestedBuildForAttack ?? (
        goal === "vileDischargeDps" && weapon.name === "Embolist"
            ? weapon.attacks.find((attack) => attack.name === "Normal Attack") ?? null
            : null
    );

    // Score against the selected attack if specified
    const scoringWeapon = makeWeaponForAttack(weapon, buildForAttack);

    // Resolve effective capacity config
    let capCfg = opts.capacityConfig;
    if (capCfg && allowCatalyst && !capCfg.hasCatalyst) {
        capCfg = { ...capCfg, hasCatalyst: true };
    }

    // Effective options used inside beam search
    const effectiveOpts: OptimizerOptions = { ...opts, capacityConfig: capCfg };

    const allCandidates = buildCandidates(
        availableMods,
        goal,
        effectiveOpts,
        goal === "vileDischargeDps" ? scoringWeapon : weapon,
    );
    const useTennokaiSearchProxy = goal === "tennokaiDps" && allCandidates.length > TENNOKAI_SEARCH_CANDIDATE_LIMIT;
    const useVileDischargeSearchProxy = goal === "vileDischargeDps" &&
        allCandidates.length > VILE_DISCHARGE_SEARCH_CANDIDATE_LIMIT;
    let candidates = useTennokaiSearchProxy
        ? shortlistTennokaiCandidates(
            allCandidates,
            scoringWeapon,
            targetFaction,
            opts.targetProfileOverride,
            opts.conditionalState,
            preEquippedEffects,
        )
        : useVileDischargeSearchProxy
            ? shortlistVileDischargeCandidates(
                allCandidates,
                scoringWeapon,
                targetFaction,
                opts.targetProfileOverride,
                opts.conditionalState,
                preEquippedEffects,
            )
            : allCandidates;
    const hasLockedMainSlots = lockedSlots.some(Boolean);

    // Phase 1: Beam search — find best set of mods
    const initial = beamSearch(
        scoringWeapon,
        candidates,
        goal,
        slotCount,
        effectiveOpts,
        useTennokaiSearchProxy,
        useVileDischargeSearchProxy,
    );
    let mods = initial.mods;
    let ranks = initial.ranks;
    if (useTennokaiSearchProxy && initial.tennokaiSearchSeeds.length > 0) {
        let bestSeedScore = Number.NEGATIVE_INFINITY;
        for (const seed of initial.tennokaiSearchSeeds) {
            const seedEffects = [
                ...preEquippedEffects,
                ...seed.mods.map((mod, index) => mod.effectsByRank[seed.ranks[index]] ?? mod.effect),
            ];
            const score = scoreEffects(
                scoringWeapon,
                seedEffects,
                goal,
                targetFaction,
                undefined,
                opts.targetProfileOverride,
                opts.conditionalState,
                opts.meleeStanceCombo,
            );
            if (score > bestSeedScore) {
                bestSeedScore = score;
                mods = seed.mods;
                ranks = seed.ranks;
            }
        }
    }
    if (useVileDischargeSearchProxy && initial.vileDischargeSearchSeeds.length > 0) {
        let bestSeedScore = Number.NEGATIVE_INFINITY;
        for (const seed of initial.vileDischargeSearchSeeds) {
            const seedEffects = [
                ...preEquippedEffects,
                ...seed.mods.map((mod, index) => mod.effectsByRank[seed.ranks[index]] ?? mod.effect),
            ];
            const score = scoreEffects(
                scoringWeapon,
                seedEffects,
                goal,
                targetFaction,
                undefined,
                opts.targetProfileOverride,
                opts.conditionalState,
                opts.meleeStanceCombo,
            );
            if (score > bestSeedScore) {
                bestSeedScore = score;
                mods = seed.mods;
                ranks = seed.ranks;
            }
        }
    }
    if (!hasLockedMainSlots && !isFiniteEncounterGoal(goal) && goal !== "tennokaiDps") {
        ({ mods, ranks } = refineBuildSet(
            scoringWeapon,
            mods,
            ranks,
            candidates,
            goal,
            effectiveOpts,
            [],
            undefined,
            useVileDischargeSearchProxy ? undefined : initial.scoreCache,
        ));
        ({ mods, ranks } = comboRefineBuildSet(
            scoringWeapon,
            mods,
            ranks,
            candidates,
            goal,
            effectiveOpts,
            [],
            undefined,
            useVileDischargeSearchProxy ? undefined : initial.scoreCache,
        ));
    }

    // Phase 2: Assign mods to slots with polarity awareness
    const padded = [...slotPolarities];
    while (padded.length < slotCount) padded.push("");
    const paddedDefaults = [...defaultSlotPolarities];
    while (paddedDefaults.length < slotCount) paddedDefaults.push("");
    const assignmentPolarities = allowForma ? paddedDefaults : padded;

    const assigned = hasLockedMainSlots
        ? {
            slotMods: [...Array(slotCount).fill(null)].map((_, i) => lockedSlots[i] ?? null),
            slotRanks: [...Array(slotCount).fill(0)].map((_, i) => lockedSlots[i] ? (lockedSlotRanks[i] ?? lockedSlots[i]!.fusionLimit) : 0),
            resultPolarities: [...assignmentPolarities],
        }
        : assignModsToSlots(mods, ranks, assignmentPolarities, slotCount, allowForma, effectiveOpts.maxFormaCount);
    const slotMods = assigned.slotMods;
    const slotRanks = assigned.slotRanks;
    const resultPolarities = assigned.resultPolarities;
    if (hasLockedMainSlots) {
        const unlockedMods = mods.flatMap((mod, index) => (mod && !lockedSlots[index] ? [mod] : []));
        const unlockedRanks = mods.flatMap((mod, index) => (mod && !lockedSlots[index] ? [ranks[index]] : []));
        for (let i = 0; i < slotCount; i++) {
            if (lockedSlots[i]) continue;
            const nextMod = unlockedMods.shift() ?? null;
            const nextRank = unlockedRanks.shift() ?? 0;
            slotMods[i] = nextMod;
            slotRanks[i] = nextMod ? nextRank : 0;
        }
    }
    let finalPolarities = allowForma
        ? minimizePolaritiesByCapacity(
            paddedDefaults,
            slotMods,
            slotRanks,
            capCfg,
            effectiveOpts.extraCapacitySlots ?? [],
            undefined,
            effectiveOpts.maxFormaCount,
            effectiveOpts.lockedSlotMask ?? [],
        ).mainPolarities
        : resultPolarities;

    // Capacity constrained candidate search makes post-selection mod removal unnecessary.

    // Phase 4: Exilus slot optimization
    const mainEffects = slotMods.map((m, i) => {
        if (!m) return null;
        const r = slotRanks[i] ?? m.fusionLimit;
        return m.effectsByRank[r] ?? m.effect;
    });

    let exilusMod: ModEntry | null = null;
    let exilusRank = 0;
    let finalExilusPolarity = exilusPolarity;
    if (optimizeExilus) {
        const ex = optimizeExilusSlot(
            scoringWeapon, availableMods, slotMods, slotRanks, finalPolarities, mainEffects,
            goal, targetFaction, exilusPolarity, effectiveOpts, null, !hasLockedMainSlots,
        );
        exilusMod = ex.mod;
        exilusRank = ex.rank;
        finalExilusPolarity = ex.polarity;
        if (exilusMod) {
            if (ex.movedMainIndex !== undefined) {
                const moved = slotMods[ex.movedMainIndex];
                slotMods[ex.movedMainIndex] = null;
                slotRanks[ex.movedMainIndex] = 0;
                mainEffects[ex.movedMainIndex] = null;
                const retained = mods.flatMap((mod, index) => mod.uniqueName === moved?.uniqueName ||
                    mod.incompatibilityGroup === moved?.incompatibilityGroup ? [] : [{ mod, rank: ranks[index] }]);
                mods = retained.map((entry) => entry.mod);
                ranks = retained.map((entry) => entry.rank);
            }
            // Subsequent main-slot refinement must not install a second copy
            // or another mod from the Exilus mod's incompatibility group.
            const selectedExilus = exilusMod;
            candidates = candidates.filter(({ mod }) => mod.uniqueName !== selectedExilus.uniqueName &&
                mod.incompatibilityGroup !== selectedExilus.incompatibilityGroup);
        }
    }

    let contextualCapacitySlots = exilusMod
        ? [
            ...(effectiveOpts.extraCapacitySlots ?? []),
            { mod: exilusMod, rank: exilusRank, polarity: finalExilusPolarity },
        ]
        : (effectiveOpts.extraCapacitySlots ?? []);
    const getContextualOptions = (): OptimizerOptions => {
        const exilusFormaUsed = exilusMod && finalExilusPolarity !== exilusPolarity ? 1 : 0;
        return {
            ...effectiveOpts,
            maxFormaCount: effectiveOpts.maxFormaCount === undefined
                ? undefined
                : Math.max(0, effectiveOpts.maxFormaCount - exilusFormaUsed),
            extraCapacitySlots: contextualCapacitySlots,
        };
    };
    let contextualOpts = getContextualOptions();

    // Exilus selection checks capacity together with all main and stance slots.

    // Phase 5: Arcane optimization
    let arcane: ArcaneEntry | null = null;
    let arcaneRank = 0;
    if (optimizeArcane && !isFiniteEncounterGoal(goal)) {
        const allEffects = exilusMod
            ? [...preEquippedEffects, ...mainEffects, exilusMod.effectsByRank[exilusRank] ?? exilusMod.effect]
            : [...preEquippedEffects, ...mainEffects];
        const arc = optimizeArcaneSlot(scoringWeapon, allEffects, goal, targetFaction, effectiveOpts);
        arcane = arc.arcane;
        arcaneRank = arc.rank;
    }
    // Expected TTK needs the exact finite encounter to rank Arcanes. Defer
    // that expensive sweep until after mod refinement so it runs on the final
    // candidate list instead of repeating it on proxy-stage builds.

    const contextualExtraEffects: (ModEffect | null)[] = [];
    if (exilusMod) contextualExtraEffects.push(exilusMod.effectsByRank[exilusRank] ?? exilusMod.effect);
    let contextualArcaneEffect = arcane
        ? getArcaneEffectAtRank(arcane, arcaneRank, effectiveOpts.warframeArmor, true, {
            warframeMaxEnergy: effectiveOpts.warframeMaxEnergy,
            warframeEnergyPercent: effectiveOpts.warframeEnergyPercent,
        })
        : null;

    if (!hasLockedMainSlots) {
        if (!isFiniteEncounterGoal(goal) && goal !== "tennokaiDps") {
            const refinedWithContext = refineBuildSet(
                scoringWeapon,
                slotMods.filter((m): m is ModEntry => !!m),
                slotMods.flatMap((m, i) => (m ? [slotRanks[i]] : [])),
                candidates,
                goal,
                contextualOpts,
                contextualExtraEffects,
                contextualArcaneEffect,
            );
            const filledWithContext = fillEmptySlots(
                scoringWeapon,
                refinedWithContext.mods,
                refinedWithContext.ranks,
                candidates,
                goal,
                slotCount,
                contextualOpts,
                contextualExtraEffects,
                contextualArcaneEffect,
            );
            const comboRefinedWithContext = comboRefineBuildSet(
                scoringWeapon,
                filledWithContext.mods,
                filledWithContext.ranks,
                candidates,
                goal,
                contextualOpts,
                contextualExtraEffects,
                contextualArcaneEffect,
            );
            mods = comboRefinedWithContext.mods;
            ranks = comboRefinedWithContext.ranks;
        }
    } else {
        mods = slotMods.filter((m, i): m is ModEntry => !!m && !lockedSlots[i]);
        ranks = slotMods.flatMap((m, i) => (m && !lockedSlots[i] ? [slotRanks[i]] : []));
    }

    const reassigned = hasLockedMainSlots
        ? {
            slotMods: [...slotMods],
            slotRanks: [...slotRanks],
            resultPolarities: [...resultPolarities],
        }
        : assignModsToSlots(mods, ranks, assignmentPolarities, slotCount, allowForma, contextualOpts.maxFormaCount);
    const minimizedFinalPolarities = allowForma
        ? minimizePolaritiesByCapacity(
            paddedDefaults,
            reassigned.slotMods,
            reassigned.slotRanks,
            capCfg,
            effectiveOpts.extraCapacitySlots ?? [],
            exilusMod ? { mod: exilusMod, rank: exilusRank, basePolarity: exilusPolarity } : undefined,
            effectiveOpts.maxFormaCount,
            effectiveOpts.lockedSlotMask ?? [],
        )
        : { mainPolarities: reassigned.resultPolarities, exilusPolarity: finalExilusPolarity };
    const reassignedPolarities = minimizedFinalPolarities.mainPolarities;
    if (allowForma && exilusMod) {
        finalExilusPolarity = minimizedFinalPolarities.exilusPolarity;
    }
    contextualCapacitySlots = exilusMod
        ? [
            ...(effectiveOpts.extraCapacitySlots ?? []),
            { mod: exilusMod, rank: exilusRank, polarity: finalExilusPolarity },
        ]
        : (effectiveOpts.extraCapacitySlots ?? []);
    contextualOpts = getContextualOptions();
    for (let i = 0; i < slotCount; i++) {
        slotMods[i] = reassigned.slotMods[i];
        slotRanks[i] = reassigned.slotRanks[i];
        finalPolarities[i] = reassignedPolarities[i];
    }

    // Final assignment preserves the selected mod order and uses the same capacity-aware rules.

    const scoreFinalMainSlots = (trialSlots: (ModEntry | null)[], trialRanks: number[]) =>
        scoreSlots(
            scoringWeapon,
            trialSlots,
            trialRanks,
            goal,
            targetFaction,
            contextualArcaneEffect,
            contextualExtraEffects,
            effectiveOpts.conditionalState,
            effectiveOpts.targetProfileOverride,
            undefined,
            effectiveOpts.meleeStanceCombo,
        );

    let greedyImproved = !isFiniteEncounterGoal(goal) && goal !== "tennokaiDps";
    while (greedyImproved && slotMods.some((mod) => !mod)) {
        greedyImproved = false;
        const baseScore = scoreFinalMainSlots(slotMods, slotRanks);
        let bestCandidate: {
            slotIndex: number;
            mod: ModEntry;
            rank: number;
            score: number;
            polarities: string[];
            exilusPolarity: string;
        } | null = null;

        const presentGroups = new Set(slotMods.filter((mod): mod is ModEntry => !!mod).map((mod) => mod.incompatibilityGroup));
        const presentNames = new Set(slotMods.filter((mod): mod is ModEntry => !!mod).map((mod) => mod.uniqueName));
        const emptyIndexes = slotMods.flatMap((mod, index) => (mod ? [] : [index]));

        for (const candidate of candidates) {
            if (presentGroups.has(candidate.mod.incompatibilityGroup)) continue;
            if (presentNames.has(candidate.mod.uniqueName)) continue;

            for (const slotIndex of emptyIndexes) {
                const trialSlots = [...slotMods];
                const trialRanks = [...slotRanks];
                trialSlots[slotIndex] = candidate.mod;
                trialRanks[slotIndex] = candidate.rank;

                let trialPolarities = [...finalPolarities];
                let trialExilusPolarity = finalExilusPolarity;
                if (allowForma) {
                    const minimized = minimizePolaritiesByCapacity(
                        paddedDefaults,
                        trialSlots,
                        trialRanks,
                        capCfg,
                        effectiveOpts.extraCapacitySlots ?? [],
                        exilusMod ? { mod: exilusMod, rank: exilusRank, basePolarity: exilusPolarity } : undefined,
                        effectiveOpts.maxFormaCount,
                        effectiveOpts.lockedSlotMask ?? [],
                    );
                    trialPolarities = minimized.mainPolarities;
                    trialExilusPolarity = exilusMod ? minimized.exilusPolarity : "";
                }

                const trialExtraCapacitySlots = exilusMod
                    ? [
                        ...(effectiveOpts.extraCapacitySlots ?? []),
                        { mod: exilusMod, rank: exilusRank, polarity: trialExilusPolarity },
                    ]
                    : (effectiveOpts.extraCapacitySlots ?? []);

                if (capCfg && !fitsCapacity(trialSlots, trialRanks, capCfg, trialPolarities, trialExtraCapacitySlots)) continue;

                const trialScore = scoreFinalMainSlots(trialSlots, trialRanks);
                if (trialScore <= baseScore + 1e-9) continue;

                if (!bestCandidate || trialScore > bestCandidate.score + 1e-9) {
                    bestCandidate = {
                        slotIndex,
                        mod: candidate.mod,
                        rank: candidate.rank,
                        score: trialScore,
                        polarities: trialPolarities,
                        exilusPolarity: trialExilusPolarity,
                    };
                }
            }
        }

        if (bestCandidate) {
            slotMods[bestCandidate.slotIndex] = bestCandidate.mod;
            slotRanks[bestCandidate.slotIndex] = bestCandidate.rank;
            finalPolarities = bestCandidate.polarities;
            finalExilusPolarity = exilusMod ? bestCandidate.exilusPolarity : "";
            greedyImproved = true;
        }
    }
    contextualCapacitySlots = exilusMod
        ? [
            ...(effectiveOpts.extraCapacitySlots ?? []),
            { mod: exilusMod, rank: exilusRank, polarity: finalExilusPolarity },
        ]
        : (effectiveOpts.extraCapacitySlots ?? []);
    contextualOpts = getContextualOptions();

    const effectsForCurrentSlots = () => [
        ...preEquippedEffects,
        ...slotMods.map((mod, index) => mod
            ? mod.effectsByRank[slotRanks[index] ?? mod.fusionLimit] ?? mod.effect
            : null),
        ...contextualExtraEffects,
    ];
    const setArcane = (selection: { arcane: ArcaneEntry | null; rank: number }) => {
        arcane = selection.arcane;
        arcaneRank = selection.rank;
        contextualArcaneEffect = arcane
            ? getArcaneEffectAtRank(arcane, arcaneRank, effectiveOpts.warframeArmor, true, {
                warframeMaxEnergy: effectiveOpts.warframeMaxEnergy,
                warframeEnergyPercent: effectiveOpts.warframeEnergyPercent,
            })
            : null;
    };
    const refineCurrentSlotsWithArcane = () => {
        const refined = refineBuildSet(
            scoringWeapon,
            slotMods.filter((mod): mod is ModEntry => !!mod),
            slotMods.flatMap((mod, index) => mod ? [slotRanks[index]] : []),
            candidates,
            goal,
            contextualOpts,
            contextualExtraEffects,
            contextualArcaneEffect,
        );
        const filled = fillEmptySlots(
            scoringWeapon,
            refined.mods,
            refined.ranks,
            candidates,
            goal,
            slotCount,
            contextualOpts,
            contextualExtraEffects,
            contextualArcaneEffect,
        );
        const comboRefined = comboRefineBuildSet(
            scoringWeapon,
            filled.mods,
            filled.ranks,
            candidates,
            goal,
            contextualOpts,
            contextualExtraEffects,
            contextualArcaneEffect,
        );
        mods = comboRefined.mods;
        ranks = comboRefined.ranks;
        const reassignedMods = assignModsToSlots(
            mods,
            ranks,
            assignmentPolarities,
            slotCount,
            allowForma,
            contextualOpts.maxFormaCount,
        );
        const minimized = allowForma
            ? minimizePolaritiesByCapacity(
                paddedDefaults,
                reassignedMods.slotMods,
                reassignedMods.slotRanks,
                capCfg,
                contextualOpts.extraCapacitySlots ?? [],
                undefined,
                contextualOpts.maxFormaCount,
                effectiveOpts.lockedSlotMask ?? [],
            )
            : { mainPolarities: reassignedMods.resultPolarities, exilusPolarity: finalExilusPolarity };
        for (let index = 0; index < slotCount; index++) {
            slotMods[index] = reassignedMods.slotMods[index];
            slotRanks[index] = reassignedMods.slotRanks[index];
            finalPolarities[index] = minimized.mainPolarities[index] ?? "";
        }
    };

    // For proxy objectives, Arcane choice and mod refinement use the same score
    // function. Reconcile them after slot placement and the final empty-slot pass.
    if (!isFiniteEncounterGoal(goal) && goal !== "tennokaiDps" && optimizeArcane && !hasLockedMainSlots) {
        for (let pass = 0; pass < ARCANE_MOD_JOINT_REFINE_PASSES; pass++) {
            const selectedArcane = optimizeArcaneSlot(
                scoringWeapon,
                effectsForCurrentSlots(),
                goal,
                targetFaction,
                effectiveOpts,
            );
            const arcaneChanged = selectedArcane.arcane?.uniqueName !== arcane?.uniqueName ||
                selectedArcane.rank !== arcaneRank;
            setArcane(selectedArcane);
            if (!arcaneChanged) break;
            refineCurrentSlotsWithArcane();
        }
        // The last legal refinement can expose a better Arcane. The bounded
        // loop ends with the best Arcane for the exact mod list being returned.
        setArcane(optimizeArcaneSlot(
            scoringWeapon,
            effectsForCurrentSlots(),
            goal,
            targetFaction,
            effectiveOpts,
        ));
    }

    let encounterScore: number | undefined;
    let encounterTimeToKillSeconds: number | null | undefined;
    let encounterRefined: boolean | undefined;
    let encounterCandidatesEvaluated: number | undefined;
    let windowDpsScore: number | undefined;
    const encounterSeeds = exilusMod
        ? initial.expectedEncounterSeeds.filter((seed) => seed.mods.every((mod) =>
            mod.uniqueName !== exilusMod!.uniqueName && mod.incompatibilityGroup !== exilusMod!.incompatibilityGroup))
        : initial.expectedEncounterSeeds;
    if (isFiniteEncounterGoal(goal)) {
        const encounterRefinement = refineBuildByExpectedEncounter(
            scoringWeapon,
            slotMods,
            slotRanks,
            finalPolarities,
            candidates,
            goal,
            contextualOpts,
            contextualExtraEffects,
            contextualArcaneEffect,
            contextualOpts.extraCapacitySlots ?? [],
            encounterSeeds,
        );
        for (let index = 0; index < slotCount; index++) {
            slotMods[index] = encounterRefinement.slots[index] ?? null;
            slotRanks[index] = slotMods[index] ? encounterRefinement.ranks[index] ?? slotMods[index]!.fusionLimit : 0;
        }
        finalPolarities = encounterRefinement.polarities;
        if (goal === "timeToKill") encounterScore = encounterRefinement.score;
        else windowDpsScore = encounterRefinement.score;
        encounterTimeToKillSeconds = encounterRefinement.timeToKillSeconds;
        encounterRefined = encounterRefinement.refined;
        encounterCandidatesEvaluated = encounterRefinement.candidatesEvaluated;
    }

    // Alternate the exact finite-encounter Arcane choice with legal one-mod
    // refinement. An Arcane can change which replacement is best, and that
    // replacement can in turn change the best Arcane.
    if (isFiniteEncounterGoal(goal) && optimizeArcane) {
        for (let pass = 0; pass < ARCANE_MOD_JOINT_REFINE_PASSES; pass++) {
            const selectedArcane = optimizeArcaneSlot(
                scoringWeapon,
                effectsForCurrentSlots(),
                goal,
                targetFaction,
                effectiveOpts,
            );
            const arcaneChanged = selectedArcane.arcane?.uniqueName !== arcane?.uniqueName ||
                selectedArcane.rank !== arcaneRank;
            setArcane(selectedArcane);
            if (!arcaneChanged) break;

            const encounterRefinement = refineBuildByExpectedEncounter(
                scoringWeapon,
                slotMods,
                slotRanks,
                finalPolarities,
                candidates,
                goal,
                contextualOpts,
                contextualExtraEffects,
                contextualArcaneEffect,
                contextualOpts.extraCapacitySlots ?? [],
                encounterSeeds,
            );
            for (let index = 0; index < slotCount; index++) {
                slotMods[index] = encounterRefinement.slots[index] ?? null;
                slotRanks[index] = slotMods[index]
                    ? encounterRefinement.ranks[index] ?? slotMods[index]!.fusionLimit
                    : 0;
            }
            finalPolarities = encounterRefinement.polarities;
            if (goal === "timeToKill") encounterScore = encounterRefinement.score;
            else windowDpsScore = encounterRefinement.score;
            encounterTimeToKillSeconds = encounterRefinement.timeToKillSeconds;
            encounterRefined = encounterRefined || encounterRefinement.refined;
            encounterCandidatesEvaluated = (encounterCandidatesEvaluated ?? 0) + encounterRefinement.candidatesEvaluated;
        }

        // Recheck after the bounded loop because its last mod replacement may
        // have changed the best Arcane. Keep the Arcane optimal for the reported
        // list even if the search reaches its pass limit before a fixed point.
        setArcane(optimizeArcaneSlot(
            scoringWeapon,
            effectsForCurrentSlots(),
            goal,
            targetFaction,
            effectiveOpts,
        ));
        // A time-zero kill is already the objective's lower bound; when no
        // Arcane was selected, the earlier exact score is still the final one.
        if (goal !== "timeToKill" || !(arcane === null && encounterTimeToKillSeconds !== null &&
            encounterTimeToKillSeconds !== undefined && encounterTimeToKillSeconds <= 1e-9)) {
            const finalEncounterEffects = contextualArcaneEffect
                ? [...effectsForCurrentSlots(), normalizeArcaneEffect(contextualArcaneEffect)]
                : effectsForCurrentSlots();
            const finalEncounter = expectedEncounterScoreForEffects(
                scoringWeapon,
                finalEncounterEffects,
                targetFaction,
                effectiveOpts.targetProfileOverride,
                effectiveOpts.conditionalState,
                isFiniteWindowDpsGoal(goal) ? FIXED_WINDOW_DPS_SECONDS : undefined,
            );
            if (goal === "timeToKill") encounterScore = finalEncounter.score;
            else windowDpsScore = finalEncounter.score;
            encounterTimeToKillSeconds = finalEncounter.timeToKillSeconds;
            encounterCandidatesEvaluated = (encounterCandidatesEvaluated ?? 0) + 1;
        }
    }

    // Main-slot refinement and Arcane selection can change the value of the
    // Exilus slot. Recheck it against the final build and the same objective.
    if (isFiniteEncounterGoal(goal) && optimizeExilus) {
        const finalMainEffects = slotMods.map((mod, index) => mod
            ? mod.effectsByRank[slotRanks[index] ?? mod.fusionLimit] ?? mod.effect : null);
        const selection = optimizeExilusSlot(
            scoringWeapon, availableMods, slotMods, slotRanks, finalPolarities, finalMainEffects,
            goal, targetFaction, exilusPolarity, effectiveOpts, contextualArcaneEffect, false,
        );
        exilusMod = selection.mod;
        exilusRank = selection.rank;
        finalExilusPolarity = selection.polarity;
        if (allowForma && capCfg) {
            const minimized = minimizePolaritiesByCapacity(
                paddedDefaults, slotMods, slotRanks, capCfg, effectiveOpts.extraCapacitySlots ?? [],
                exilusMod ? { mod: exilusMod, rank: exilusRank, basePolarity: exilusPolarity } : undefined,
                effectiveOpts.maxFormaCount, effectiveOpts.lockedSlotMask ?? [],
            );
            finalPolarities = minimized.mainPolarities;
            finalExilusPolarity = minimized.exilusPolarity;
        }
        contextualExtraEffects.length = 0;
        if (exilusMod) contextualExtraEffects.push(exilusMod.effectsByRank[exilusRank] ?? exilusMod.effect);
        contextualCapacitySlots = exilusMod
            ? [...(effectiveOpts.extraCapacitySlots ?? []), { mod: exilusMod, rank: exilusRank, polarity: finalExilusPolarity }]
            : (effectiveOpts.extraCapacitySlots ?? []);
        contextualOpts = getContextualOptions();
        if (optimizeArcane) {
            setArcane(optimizeArcaneSlot(scoringWeapon, effectsForCurrentSlots(), goal, targetFaction, effectiveOpts));
        }
        const finalEffects = contextualArcaneEffect
            ? [...effectsForCurrentSlots(), normalizeArcaneEffect(contextualArcaneEffect)] : effectsForCurrentSlots();
        const finalEncounter = expectedEncounterScoreForEffects(
            scoringWeapon, finalEffects, targetFaction, effectiveOpts.targetProfileOverride,
            effectiveOpts.conditionalState, isFiniteWindowDpsGoal(goal) ? FIXED_WINDOW_DPS_SECONDS : undefined,
        );
        if (goal === "timeToKill") encounterScore = finalEncounter.score;
        else windowDpsScore = finalEncounter.score;
        encounterTimeToKillSeconds = finalEncounter.timeToKillSeconds;
    }

    const originalCapCfg = opts.capacityConfig;
    const finalCapacitySlots = exilusMod
        ? [
            ...(effectiveOpts.extraCapacitySlots ?? []),
            { mod: exilusMod, rank: exilusRank, polarity: finalExilusPolarity },
        ]
        : (effectiveOpts.extraCapacitySlots ?? []);
    const capacityValid =
        !capCfg || fitsCapacity(slotMods, slotRanks, capCfg, finalPolarities, finalCapacitySlots);
    const needsCatalyst =
        !!(
            allowCatalyst &&
            originalCapCfg &&
            !originalCapCfg.hasCatalyst &&
            !fitsCapacity(slotMods, slotRanks, originalCapCfg, finalPolarities, finalCapacitySlots) &&
            fitsCapacity(slotMods, slotRanks, { ...originalCapCfg, hasCatalyst: true }, finalPolarities, finalCapacitySlots)
        );

    return {
        mods: slotMods.filter((m): m is ModEntry => m !== null),
        ranks: slotRanks.filter((_, i) => slotMods[i] !== null),
        slots: slotMods,
        slotRanks,
        slotPolarities: finalPolarities,
        needsCatalyst,
        capacityValid,
        exilusMod,
        exilusRank,
        exilusPolarity: exilusMod ? finalExilusPolarity : "",
        arcane,
        arcaneRank,
        ...(goal === "timeToKill"
            ? {
                encounterScore,
                encounterTimeToKillSeconds,
                encounterRefined,
                encounterCandidatesEvaluated,
            }
            : goal === "windowDps"
                ? {
                    windowDpsScore,
                    windowDpsDamage: windowDpsScore === undefined
                        ? undefined
                        : windowDpsScore * FIXED_WINDOW_DPS_SECONDS,
                    encounterTimeToKillSeconds,
                    encounterRefined,
                    encounterCandidatesEvaluated,
                }
                : {}),
    };
}

export function optimizeBuildCore(
    weapon: WeaponEntry,
    availableMods: ModEntry[] | null,
    goal: OptimizeGoal,
    slotCount: number,
    opts: OptimizerOptions = {},
): OptimizeResult {
    if (weapon.name === "Battacor" && weapon.selectedAttackName === "Secondary Fire") {
        if (goal !== "burst") {
            throw new Error("Battacor Alt-Fire optimization is supported only for direct single-target Burst; charge history, finite TTK, sustained DPS, and 5s Avg DPS are not modeled.");
        }
        if (normalizeBattacorAltFireChargeCount(opts.conditionalState?.battacorAltFireChargeCount) <= 0) {
            throw new Error("Battacor Alt-Fire Burst optimization needs at least one current charge (1–3). Primary-fire kill and charge-refill history are not modeled.");
        }
    }
    const attackModelLimitation = opts.buildForAttack?.modelLimitation ?? weapon.selectedAttackModelLimitation;
    if (attackModelLimitation) {
        throw new Error(
            `Optimization is unavailable for ${weapon.selectedAttackName ?? opts.buildForAttack?.name ?? weapon.name}: ` +
            `${attackModelLimitation.reason} Wiki: ${attackModelLimitation.sourceUrl}`,
        );
    }

    const burstOnlyModelLimitation = opts.buildForAttack?.burstOnlyModelLimitation ??
        weapon.selectedAttackBurstOnlyModelLimitation;
    if (burstOnlyModelLimitation && goal !== "burst") {
        throw new Error(
            `Optimization is unavailable for ${weapon.selectedAttackName ?? opts.buildForAttack?.name ?? weapon.name} with ${goal}: ` +
            `${burstOnlyModelLimitation.reason} Wiki: ${burstOnlyModelLimitation.sourceUrl}`,
        );
    }

    const autoSpoolTimingLimitation = opts.buildForAttack?.autoSpoolTimingLimitation ??
        weapon.selectedAttackAutoSpoolTimingLimitation;
    if (isFiniteEncounterGoal(goal) && autoSpoolTimingLimitation) {
        const objectiveName = goal === "timeToKill" ? "Expected TTK" : "5s Avg DPS";
        throw new Error(
            `${objectiveName} is unavailable for ${weapon.selectedAttackName ?? opts.buildForAttack?.name ?? weapon.name}: ` +
            `${autoSpoolTimingLimitation.reason} Wiki: ${autoSpoolTimingLimitation.sourceUrl}`,
        );
    }

    const maxOnlyOpts: OptimizerOptions = { ...opts, allowNonMaxRank: false };
    const maxOnlyResult = optimizeBuildInternal(weapon, availableMods, goal, slotCount, maxOnlyOpts);

    if (!opts.allowNonMaxRank) return maxOnlyResult;

    const nonMaxResult = optimizeBuildInternal(weapon, availableMods, goal, slotCount, opts);
    if (!resultUsesAnyNonMaxed(nonMaxResult)) return maxOnlyResult;

    const scoreOptions = [
        opts.targetFaction ?? "",
        opts.buildForAttack,
        opts.conditionalState,
        opts.targetProfileOverride,
        opts.preEquippedEffects,
        opts.warframeArmor,
        opts.warframeMaxEnergy,
        opts.warframeEnergyPercent,
    ] as const;
    if (goal === "timeToKill" && maxOnlyResult.encounterScore !== undefined && nonMaxResult.encounterScore !== undefined) {
        return isExpectedEncounterBetter(
            {
                score: nonMaxResult.encounterScore,
                timeToKillSeconds: nonMaxResult.encounterTimeToKillSeconds ?? null,
            },
            {
                score: maxOnlyResult.encounterScore,
                timeToKillSeconds: maxOnlyResult.encounterTimeToKillSeconds ?? null,
            },
        ) ? nonMaxResult : maxOnlyResult;
    }
    const baseScore = scoreOptimizeResult(weapon, maxOnlyResult, goal, ...scoreOptions, opts.meleeStanceCombo);
    const nonMaxScore = scoreOptimizeResult(weapon, nonMaxResult, goal, ...scoreOptions, opts.meleeStanceCombo);
    return nonMaxScore > baseScore ? nonMaxResult : maxOnlyResult;
}
