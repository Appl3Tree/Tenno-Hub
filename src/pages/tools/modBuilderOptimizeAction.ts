import type { MutableRefObject } from "react";
import {
    buildIncarnonCandidateConfigs,
    selectIncarnonSearchShortlist,
    type IncarnonCandidateConfig,
    type IncarnonWeaponRecord,
} from "../../domain/catalog/incarnonCatalog";
import { getArcanesForWeapon, type ArcaneEntry } from "../../domain/catalog/arcaneCatalog";
import { getWikiMeleeStanceCombo } from "../../domain/catalog/meleeStanceCombos";
import { type ModEffect, type ModEntry, emptyEffect } from "../../domain/catalog/modCatalog";
import { supportsStanceLikeMods, type WeaponEntry } from "../../domain/catalog/weaponCatalog";
import { getArcaneEffectAtRank } from "../../domain/logic/arcaneEffects";
import {
    explainBuild,
    FIXED_WINDOW_DPS_SECONDS,
    isFiniteObjectiveBetter,
    optimizeBuild,
    scoreOptimizerResultForConfiguration,
    type BuildReasoning,
    type OptimizeGoal,
    type TargetProfileOverride,
} from "../../domain/logic/buildOptimizer";
import { effectiveDrain, type CapacityConfig } from "../../domain/logic/capacityCalc";
import {
    normalizeBattacorAltFireChargeCount,
    type ConditionalState,
    type MeleeAverageDpsParameters,
} from "../../domain/logic/damageCalc";
import type { StatusDamageType } from "../../domain/logic/damageRuleset";
import { findSupportedTennokaiAttackPair } from "../../domain/logic/tennokaiTimeline";
import type { ExternalStatusType } from "../../domain/logic/uniqueStatusRules";
import { getOptimizerWorkerCount, OptimizerResultCache, OptimizerWorkerPool } from "../../workers/optimizerWorkerPool";
import type { BuildMathBreakdown, MeleeDpsInputState, OptimizeMode } from "./modBuilderExport";
import { GOAL_OPTIONS } from "./modBuilderExport";
import {
    applyWeaponConfig,
    getHighestSelectedIncarnonTier,
    INCARNON_PATH_REFINEMENT_LIMIT,
    makeSelectedAttackWeapon,
    shouldAutoInstallCatalyst,
    SLOT_COUNT,
    VALENCE_ELEMENTS,
    type BuildCfg,
    type ValenceElement,
} from "./modBuilderHelpers";
import { buildMathBreakdown, estimateGalvanizedPerStatusKillRate } from "./modBuilderMath";

export interface RunBuildOptimizationParams {
    weapon: WeaponEntry;
    selectedAttackIdx: number;
    goal: OptimizeGoal;
    battacorAltFireChargeCount: number;
    vileDischargeGoalAvailable: boolean;
    selectedAttackOutOfRange: boolean;
    onlyOwned: boolean;
    ownedSet: Set<string>;
    ownedModMaxRankByUniqueName: Record<string, number>;
    ownedModRankCountsByUniqueName: Record<string, Record<string, number>>;
    ownedArcaneUniqueNames: Set<string>;
    ownedArcaneMaxRankByUniqueName: Record<string, number>;
    meleeDpsGoalAvailable: boolean;
    meleeDpsInputs: MeleeDpsInputState | null;
    useCustomTargetStats: boolean;
    customTargetStats: { armor: number; health: number; shields: number; overguard: number };
    optimizerInputSignature: string;
    optimizerResultCacheRef: MutableRefObject<OptimizerResultCache | null>;
    optimizerPoolRef: MutableRefObject<OptimizerWorkerPool | null>;
    optimizerCancelledRef: MutableRefObject<boolean>;
    optimizerApplyingRef: MutableRefObject<boolean>;
    optimizerInputSignatureRef: MutableRefObject<string>;
    optimizeMode: OptimizeMode;
    optArcane: boolean;
    optExilus: boolean;
    slots: (ModEntry | null)[];
    ranks: number[];
    slotPols: string[];
    hasExilus: boolean;
    exilusMod: ModEntry | null;
    exilusRank: number;
    exilusPol: string;
    includeArcaneStats: boolean;
    arcane1: ArcaneEntry | null;
    arcane1Rank: number;
    warframeArmor: number | undefined;
    warframeMaxEnergy: number | undefined;
    warframeEnergyPercent: number | undefined;
    arcaneEnergyContext: { warframeMaxEnergy?: number; warframeEnergyPercent?: number };
    allowForma: boolean;
    maxFormaAllowed: number;
    formaCount: number;
    stanceMod: ModEntry | null;
    stanceRank: number;
    stancePol: string;
    stanceMods: ModEntry[];
    compatMods: ModEntry[];
    excluded: Set<string>;
    allowNonMax: boolean;
    allowCatalyst: boolean;
    factionOn: boolean;
    faction: string;
    targetProfileOverride: TargetProfileOverride | undefined;
    conditionalState: ConditionalState;
    capacityCfg: CapacityConfig;
    buildCfg: BuildCfg;
    incarnonRecord: IncarnonWeaponRecord | null | undefined;
    currentReasoningContextKey: string;
    externalStatusTypeCount: number;
    externalStatusTypes: ExternalStatusType[];
    targetStatusImmunities: StatusDamageType[];
    setOptimizerNotice: (value: string | null) => void;
    setOptimizerProgress: (value: string | null) => void;
    setOptimizing: (value: boolean) => void;
    setStanceMod: (mod: ModEntry | null) => void;
    setStanceRank: (rank: number) => void;
    setStancePol: (pol: string) => void;
    setBuildCfg: (updater: (prev: BuildCfg) => BuildCfg) => void;
    setHasExilus: (value: boolean) => void;
    setExilusMod: (mod: ModEntry | null) => void;
    setExilusRank: (rank: number) => void;
    setExilusPol: (pol: string) => void;
    setSlots: (slots: (ModEntry | null)[]) => void;
    setRanks: (ranks: number[]) => void;
    setSlotPols: (pols: string[]) => void;
    setArcane1: (arcane: ArcaneEntry | null) => void;
    setArcane1Rank: (rank: number) => void;
    setReasoning: (reasoning: BuildReasoning | null) => void;
    setReasoningContextAtOptimization: (key: string | null) => void;
    setReasoningMath: (math: BuildMathBreakdown | null) => void;
    /** Captures the active configuration before optimizer state is applied. */
    captureBeforeApply?: () => void;
}

export async function runBuildOptimization(params: RunBuildOptimizationParams): Promise<void> {
    const {
        weapon,
        selectedAttackIdx,
        goal,
        battacorAltFireChargeCount,
        vileDischargeGoalAvailable,
        selectedAttackOutOfRange,
        onlyOwned,
        ownedSet,
        ownedModMaxRankByUniqueName,
        ownedModRankCountsByUniqueName,
        ownedArcaneUniqueNames,
        ownedArcaneMaxRankByUniqueName,
        meleeDpsGoalAvailable,
        meleeDpsInputs,
        useCustomTargetStats,
        customTargetStats,
        optimizerInputSignature,
        optimizerResultCacheRef,
        optimizerPoolRef,
        optimizerCancelledRef,
        optimizerApplyingRef,
        optimizerInputSignatureRef,
        optimizeMode,
        optArcane,
        optExilus,
        slots,
        ranks,
        slotPols,
        hasExilus,
        exilusMod,
        exilusRank,
        exilusPol,
        includeArcaneStats,
        arcane1,
        arcane1Rank,
        warframeArmor,
        warframeMaxEnergy,
        warframeEnergyPercent,
        arcaneEnergyContext,
        allowForma,
        maxFormaAllowed,
        formaCount,
        stanceMod,
        stanceRank,
        stancePol,
        stanceMods,
        compatMods,
        excluded,
        allowNonMax,
        allowCatalyst,
        factionOn,
        faction,
        targetProfileOverride,
        conditionalState,
        capacityCfg,
        buildCfg,
        incarnonRecord,
        currentReasoningContextKey,
        externalStatusTypeCount,
        externalStatusTypes,
        targetStatusImmunities,
        setOptimizerNotice,
        setOptimizerProgress,
        setOptimizing,
        setStanceMod,
        setStanceRank,
        setStancePol,
        setBuildCfg,
        setHasExilus,
        setExilusMod,
        setExilusRank,
        setExilusPol,
        setSlots,
        setRanks,
        setSlotPols,
        setArcane1,
        setArcane1Rank,
        setReasoning,
        setReasoningContextAtOptimization,
        setReasoningMath,
        captureBeforeApply,
    } = params;

    if (weapon.name === "Battacor" && weapon.attacks[selectedAttackIdx]?.name === "Secondary Fire") {
        if (goal !== "burst") {
            setOptimizerNotice("Battacor Alt-Fire can be Auto Optimized only for direct single-target Burst. Finite TTK, sustained DPS, and 5s Avg DPS need charge history, which is not modeled.");
            return;
        }
        if (normalizeBattacorAltFireChargeCount(battacorAltFireChargeCount) <= 0) {
            setOptimizerNotice("Enter 1–3 current Battacor Alt-Fire charges before optimizing. Primary-fire kill and charge-refill history are not modeled.");
            return;
        }
    }
    if (goal === "vileDischargeDps" && !vileDischargeGoalAvailable) {
        setOptimizerNotice("Vile Discharge Cycle DPS requires the Embolist Normal Attack profile.");
        return;
    }
    const optimizerTennokaiAttackPair = goal === "tennokaiDps"
        ? findSupportedTennokaiAttackPair(weapon)
        : null;
    if (goal === "tennokaiDps" && !optimizerTennokaiAttackPair) {
        setOptimizerNotice("Tennokai Cycle DPS needs one supported Normal Attack plus a direct Heavy Attack or centered Heavy Slam row.");
        return;
    }
    if (selectedAttackOutOfRange && goal !== "tennokaiDps") {
        setOptimizerNotice("The selected attack misses at the configured distance. Move the target inside its hit limit before optimizing.");
        return;
    }
    if (onlyOwned && ownedSet.size === 0) return;
    const selectedAttackAutoSpoolLimitation = weapon.attacks[selectedAttackIdx]?.autoSpoolTimingLimitation;
    if ((goal === "timeToKill" || goal === "windowDps") && selectedAttackAutoSpoolLimitation) {
        setOptimizerNotice(
            `${goal === "timeToKill" ? "Expected TTK" : "5s Avg DPS"} is unavailable for ${weapon.attacks[selectedAttackIdx]?.name ?? weapon.name}: ` +
            `${selectedAttackAutoSpoolLimitation.reason} Wiki: ${selectedAttackAutoSpoolLimitation.sourceUrl}`,
        );
        return;
    }
    const selectedAttackBurstOnlyLimitation = weapon.attacks[selectedAttackIdx]?.burstOnlyModelLimitation;
    if (selectedAttackBurstOnlyLimitation && goal !== "burst") {
        setOptimizerNotice(
            `${GOAL_OPTIONS.find((option) => option.key === goal)?.label ?? goal} is unavailable for ${weapon.attacks[selectedAttackIdx]?.name ?? weapon.name}: ` +
            `${selectedAttackBurstOnlyLimitation.reason} Wiki: ${selectedAttackBurstOnlyLimitation.sourceUrl}`,
        );
        return;
    }
    const selectedAttackModelLimitation = weapon.attacks[selectedAttackIdx]?.modelLimitation;
    if (selectedAttackModelLimitation && goal !== "tennokaiDps") {
        setOptimizerNotice(
            `Auto Optimize is unavailable for ${weapon.attacks[selectedAttackIdx]?.name ?? weapon.name}: ` +
            `${selectedAttackModelLimitation.reason} Wiki: ${selectedAttackModelLimitation.sourceUrl}`,
        );
        return;
    }
    if (goal === "meleeDps" && (!meleeDpsGoalAvailable || !meleeDpsInputs)) {
        setOptimizerNotice("Select a melee stance with a Wiki Neutral-combo reference to optimize Wiki Stance DPS.");
        return;
    }
    if (useCustomTargetStats && customTargetStats.health + customTargetStats.shields + customTargetStats.overguard <= 0) {
        setOptimizerNotice("Enter a positive Health, Shields, or Overguard value for the custom target.");
        return;
    }
    optimizerCancelledRef.current = false;
    optimizerApplyingRef.current = false;
    optimizerInputSignatureRef.current = optimizerInputSignature;
    setOptimizerNotice(null);
    setOptimizerProgress("Preparing optimizer…");
    setOptimizing(true);
    await new Promise(r => setTimeout(r, 10));
    let activePool: OptimizerWorkerPool | null = null;
    try {
        if (optimizerCancelledRef.current) return;
        const pool = new OptimizerWorkerPool(
            () => new Worker(new URL("../../workers/buildOptimizer.worker.ts", import.meta.url), { type: "module" }),
            getOptimizerWorkerCount(navigator.hardwareConcurrency),
        );
        activePool = pool;
        optimizerPoolRef.current = pool;
        const optimizeInWorker = (
            candidateWeapon: WeaponEntry,
            candidateMods: ModEntry[],
            candidateGoal: OptimizeGoal,
            slotCount: number,
            options: NonNullable<Parameters<typeof optimizeBuild>[4]>,
        ) => {
            const task = {
                weapon: candidateWeapon,
                availableMods: candidateMods,
                goal: candidateGoal,
                slotCount,
                options,
            };
            return optimizerResultCacheRef.current!.run(task, () => pool.run(task));
        };
        const fillMode = optimizeMode === "fill";
        const optimizeArcaneForRun = optArcane && (!fillMode || !arcane1);
        const lockedMainSlots = fillMode ? [...slots] : Array(SLOT_COUNT).fill(null);
        const lockedMainRanks = fillMode ? [...ranks] : Array(SLOT_COUNT).fill(undefined);
        const lockedSlotMask = fillMode ? slots.map((mod) => !!mod) : Array(SLOT_COUNT).fill(false);
        const lockedExternalEffects: ModEffect[] = [];
        let lockedArcaneEffect: ModEffect | null = null;
        if (fillMode && hasExilus && exilusMod) {
            lockedExternalEffects.push(exilusMod.effectsByRank[exilusRank] ?? exilusMod.effect);
        }
        if (includeArcaneStats && arcane1 && !optimizeArcaneForRun) {
            const resolved = getArcaneEffectAtRank(arcane1, arcane1Rank, warframeArmor, true, arcaneEnergyContext);
            if (resolved) {
                lockedArcaneEffect = {
                    ...emptyEffect(),
                    ...resolved,
                    conditionalEffects: [...(resolved.conditionalEffects ?? [])],
                };
                lockedExternalEffects.push(lockedArcaneEffect);
            }
        }
        const lockedIncompatibilityGroups = fillMode
            ? new Set(slots.filter((mod): mod is ModEntry => !!mod).map((mod) => mod.incompatibilityGroup))
            : undefined;
        const lockedUniqueNames = fillMode
            ? new Set(slots.filter((mod): mod is ModEntry => !!mod).map((mod) => mod.uniqueName))
            : undefined;
        const availableFormaBudget = allowForma
            ? Math.max(0, maxFormaAllowed - formaCount)
            : maxFormaAllowed;
        const selectedStanceOwnedRanks = stanceMod
            ? Object.entries(ownedModRankCountsByUniqueName[stanceMod.uniqueName] ?? {})
                .filter(([, count]) => count > 0)
                .map(([rank]) => Number(rank))
                .filter(Number.isInteger)
                .sort((left, right) => left - right)
            : [];
        const selectedStanceOwnedRank = selectedStanceOwnedRanks.includes(stanceRank)
            ? stanceRank
            : selectedStanceOwnedRanks[selectedStanceOwnedRanks.length - 1];
        let optimizerStanceMod = onlyOwned && stanceMod && selectedStanceOwnedRank === undefined ? null : stanceMod;
        let optimizerStanceRank = optimizerStanceMod
            ? onlyOwned ? selectedStanceOwnedRank ?? 0 : stanceRank
            : 0;
        const keepSelectedMeleeStance = Boolean(
            goal === "meleeDps" &&
            optimizerStanceMod &&
            (!onlyOwned || ownedSet.has(optimizerStanceMod.uniqueName)),
        );
        if (supportsStanceLikeMods(weapon)) {
            if ((!fillMode || !optimizerStanceMod) && !keepSelectedMeleeStance) {
                const stanceCandidates = onlyOwned
                    ? stanceMods.filter((mod) => ownedSet.has(mod.uniqueName) &&
                        Object.values(ownedModRankCountsByUniqueName[mod.uniqueName] ?? {}).some((count) => count > 0))
                    : stanceMods;
                const candidateStances = goal === "meleeDps"
                    ? stanceCandidates.filter((mod) => !!getWikiMeleeStanceCombo(mod.name))
                    : stanceCandidates;
                const bestStance = candidateStances.reduce<ModEntry | null>((best, current) => {
                    if (!stancePol) return best;
                    if (!best) return current;
                    const bestDrain = effectiveDrain(best, stancePol, best.fusionLimit);
                    const currentDrain = effectiveDrain(current, stancePol, current.fusionLimit);
                    return currentDrain < bestDrain ? current : best;
                }, null);
                optimizerStanceMod = bestStance;
                optimizerStanceRank = bestStance
                    ? Math.min(bestStance.fusionLimit, ownedModMaxRankByUniqueName[bestStance.uniqueName] ?? bestStance.fusionLimit)
                    : 0;
            }
        }
        const optimizerMeleeStanceCombo = goal === "meleeDps" && optimizerStanceMod
            ? getWikiMeleeStanceCombo(optimizerStanceMod.name) ?? undefined
            : undefined;
        if (goal === "meleeDps" && !optimizerMeleeStanceCombo) {
            setOptimizerNotice("Wiki Stance DPS requires an owned stance with a Wiki Neutral-combo reference.");
            setOptimizerProgress(null);
            return;
        }

        const scoreOptimizerResult = (
            candidateWeapon: WeaponEntry,
            candidateAttackIdx: number,
            candidateResult: ReturnType<typeof optimizeBuild>,
            preEquippedEffects: ModEffect[],
            useFiniteEncounterResult = true,
            meleeStanceCombo?: MeleeAverageDpsParameters,
        ) => {
            return scoreOptimizerResultForConfiguration({
                weapon: candidateWeapon,
                result: candidateResult,
                goal,
                targetFaction: factionOn ? faction : "",
                selectedAttackIdx: candidateAttackIdx,
                targetProfileOverride,
                conditionalState,
                preEquippedEffects,
                includeExilus: optExilus,
                warframeArmor,
                warframeMaxEnergy,
                warframeEnergyPercent,
                useFiniteEncounterResult,
                meleeStanceCombo,
            });
        };

        const runOptimizeForConfig = async (
            valenceElement: ValenceElement,
            incarnonCandidate: IncarnonCandidateConfig,
        ) => {
            const attackIdxForObjective = goal === "tennokaiDps"
                ? optimizerTennokaiAttackPair!.regularAttackIndex
                : goal === "vileDischargeDps"
                    ? weapon.attacks.findIndex((attack) => attack.name === "Normal Attack")
                    : selectedAttackIdx;
            const candidateCfg: BuildCfg = {
                ...buildCfg,
                valenceElement,
                incarnonUnlockedTier: incarnonCandidate.unlockedTier,
                incarnonSelectedOptionsByTier: incarnonCandidate.selectedOptionsByTier,
            };
            const weaponState = applyWeaponConfig(weapon, attackIdxForObjective, candidateCfg);
            const weaponForOpt = weaponState.weaponWithIntrinsicOptions;
            const atk = goal === "vileDischargeDps"
                ? weaponForOpt.attacks[attackIdxForObjective] ?? null
                : weaponForOpt.attacks.length > 1
                    ? weaponForOpt.attacks[attackIdxForObjective]
                    : null;

            // If allowCatalyst, override capacityCfg to hasCatalyst:true
            const capForOpt = capacityCfg;

            const result = await optimizeInWorker(weaponForOpt, compatMods, goal, SLOT_COUNT, {
                ownedModUniqueNames:    onlyOwned ? ownedSet : undefined,
                ownedModMaxRankByUniqueName: onlyOwned ? ownedModMaxRankByUniqueName : undefined,
                ownedModRankCountsByUniqueName: onlyOwned ? ownedModRankCountsByUniqueName : undefined,
                ownedArcaneUniqueNames: onlyOwned ? ownedArcaneUniqueNames : undefined,
                ownedArcaneMaxRankByUniqueName: onlyOwned ? ownedArcaneMaxRankByUniqueName : undefined,
                excludedModUniqueNames: excluded.size > 0 ? excluded : undefined,
                allowNonMaxRank:  allowNonMax,
                targetFaction:    factionOn ? faction : "",
                targetProfileOverride,
                capacityConfig:   capForOpt,
                slotPolarities:   slotPols,
                defaultSlotPolarities: slotPols,
                allowCatalyst,
                allowForma,
                maxFormaCount: allowForma ? availableFormaBudget : undefined,
                optimizeExilus:   fillMode ? (optExilus && hasExilus && !exilusMod ? true : optExilus && !hasExilus) : optExilus,
                exilusPolarity:   exilusPol,
                optimizeArcane:   optimizeArcaneForRun,
                arcaneCandidates: optimizeArcaneForRun ? getArcanesForWeapon(weaponForOpt) : [],
                warframeArmor,
                warframeMaxEnergy,
                warframeEnergyPercent,
                buildForAttack:   atk,
                conditionalState,
                meleeStanceCombo: optimizerMeleeStanceCombo,
                extraCapacitySlots: supportsStanceLikeMods(weapon) && optimizerStanceMod
                    ? [{ mod: optimizerStanceMod, rank: optimizerStanceRank, polarity: stancePol }]
                    : undefined,
                preEquippedEffects: [...weaponState.activeIncarnonEffects, ...lockedExternalEffects],
                lockedSlots: fillMode ? lockedMainSlots : undefined,
                lockedSlotRanks: fillMode ? lockedMainRanks : undefined,
                lockedSlotMask: fillMode ? lockedSlotMask : undefined,
                lockedIncompatibilityGroups,
                lockedUniqueNames,
            });

            const appliedResult = result;
            const appliedCatalyst = buildCfg.hasCatalyst || result.needsCatalyst;
            const baseExtraCapacitySlots = supportsStanceLikeMods(weapon) && optimizerStanceMod
                ? [{ mod: optimizerStanceMod, rank: optimizerStanceRank, polarity: stancePol }]
                : undefined;

            return {
                weaponForOpt,
                atk,
                appliedResult,
                appliedCatalyst,
                baseExtraCapacitySlots,
                score: scoreOptimizerResult(weaponForOpt, attackIdxForObjective, appliedResult, [
                    ...weaponState.activeIncarnonEffects,
                    ...lockedExternalEffects,
                ], true, optimizerMeleeStanceCombo),
                valenceElement,
                incarnonSelectedOptionsByTier: incarnonCandidate.selectedOptionsByTier,
            };
        };

        const valenceElementsToTry = weapon.isProgenitorWeapon && buildCfg.valenceBonusPct > 0 && buildCfg.optimizeValenceElement && buildCfg.weaponRank >= 40
            ? VALENCE_ELEMENTS.map((entry) => entry.key)
            : [buildCfg.valenceElement];
        const incarnonCandidates = buildIncarnonCandidateConfigs(
            incarnonRecord ?? null,
            buildCfg.incarnonSelectedOptionsByTier,
            buildCfg.optimizeIncarnonSelections,
        );
        const currentIncarnonCandidate: IncarnonCandidateConfig = {
            unlockedTier: getHighestSelectedIncarnonTier(buildCfg.incarnonSelectedOptionsByTier),
            selectedOptionsByTier: { ...buildCfg.incarnonSelectedOptionsByTier },
        };
        const configSignature = (valenceElement: ValenceElement, candidate: IncarnonCandidateConfig) =>
            `${valenceElement}|${Object.entries(candidate.selectedOptionsByTier)
                .sort(([left], [right]) => Number(left) - Number(right))
                .map(([tier, option]) => `${tier}:${option}`)
                .join("|")}`;
        let evaluatedConfigs = 0;
        setOptimizerProgress(`Evaluating ${valenceElementsToTry.length} baseline configuration(s)…`);
        const baselineRuns = await Promise.all(valenceElementsToTry.map(async (candidateElement) => {
            const run = await runOptimizeForConfig(candidateElement, currentIncarnonCandidate);
            evaluatedConfigs += 1;
            setOptimizerProgress(`Evaluated ${evaluatedConfigs} of ${valenceElementsToTry.length} baseline configuration(s)…`);
            return run;
        }));
        if (optimizerCancelledRef.current || optimizerPoolRef.current !== pool) return;

        const isBetterRun = (
            run: Awaited<ReturnType<typeof runOptimizeForConfig>>,
            best: Awaited<ReturnType<typeof runOptimizeForConfig>>,
        ) => goal === "windowDps"
            ? isFiniteObjectiveBetter(goal,
                { score: run.score, timeToKillSeconds: run.appliedResult.encounterTimeToKillSeconds ?? null },
                { score: best.score, timeToKillSeconds: best.appliedResult.encounterTimeToKillSeconds ?? null })
            : run.score > best.score;
        let bestRun = baselineRuns.reduce<Awaited<ReturnType<typeof runOptimizeForConfig>> | null>(
            (best, run) => !best || isBetterRun(run, best) ? run : best,
            null,
        );
        if (!bestRun) {
            setOptimizerNotice("No legal build fits the current capacity and locked-slot settings.");
            setOptimizerProgress(null);
            return;
        }

        if (buildCfg.optimizeIncarnonSelections && incarnonCandidates.length > 0) {
            setOptimizerProgress(`Screening ${incarnonCandidates.length * baselineRuns.length} Incarnon paths against the baseline builds…`);
            await new Promise((resolve) => setTimeout(resolve, 0));
            const screenedCandidates: Array<{
                signature: string;
                valenceElement: ValenceElement;
                incarnonCandidate: IncarnonCandidateConfig;
                score: number;
                path?: IncarnonCandidateConfig["selectedOptionsByTier"];
            }> = [];

            for (const baselineRun of baselineRuns) {
                for (const incarnonCandidate of incarnonCandidates) {
                    if (optimizerCancelledRef.current) return;
                    if (configSignature(baselineRun.valenceElement, incarnonCandidate) === configSignature(
                        baselineRun.valenceElement,
                        { unlockedTier: getHighestSelectedIncarnonTier(baselineRun.incarnonSelectedOptionsByTier), selectedOptionsByTier: baselineRun.incarnonSelectedOptionsByTier },
                    )) continue;

                    const candidateCfg: BuildCfg = {
                        ...buildCfg,
                        valenceElement: baselineRun.valenceElement,
                        incarnonUnlockedTier: incarnonCandidate.unlockedTier,
                        incarnonSelectedOptionsByTier: incarnonCandidate.selectedOptionsByTier,
                    };
                    const candidateWeaponState = applyWeaponConfig(weapon, selectedAttackIdx, candidateCfg);
                    screenedCandidates.push({
                        signature: configSignature(baselineRun.valenceElement, incarnonCandidate),
                        valenceElement: baselineRun.valenceElement,
                        incarnonCandidate,
                        path: incarnonCandidate.selectedOptionsByTier,
                        score: scoreOptimizerResult(
                            candidateWeaponState.weaponWithIntrinsicOptions,
                            selectedAttackIdx,
                            baselineRun.appliedResult,
                            [...candidateWeaponState.activeIncarnonEffects, ...lockedExternalEffects],
                            false,
                        ),
                    });
                }
            }

            const baselineSignatures = baselineRuns.map((run) => configSignature(
                run.valenceElement,
                {
                    unlockedTier: getHighestSelectedIncarnonTier(run.incarnonSelectedOptionsByTier),
                    selectedOptionsByTier: run.incarnonSelectedOptionsByTier,
                },
            ));
            const selectedForRefinement = selectIncarnonSearchShortlist(
                screenedCandidates,
                baselineSignatures,
                INCARNON_PATH_REFINEMENT_LIMIT,
            );

            setOptimizerProgress(`Refining ${selectedForRefinement.length} evolution path(s)…`);
            const refinedRuns = await Promise.all(selectedForRefinement.map(async (candidate) => {
                const run = await runOptimizeForConfig(candidate.valenceElement, candidate.incarnonCandidate);
                evaluatedConfigs += 1;
                setOptimizerProgress(`Evaluated ${evaluatedConfigs} of ${baselineRuns.length + selectedForRefinement.length} configuration(s)…`);
                return run;
            }));
            if (optimizerCancelledRef.current || optimizerPoolRef.current !== pool) return;
            for (const run of refinedRuns) {
                if (isBetterRun(run, bestRun)) bestRun = run;
            }
        }
        if (optimizerCancelledRef.current) return;
        if (!bestRun || !bestRun.appliedResult.capacityValid) {
            setOptimizerNotice("No legal build fits the current capacity and locked-slot settings.");
            setOptimizerProgress(null);
            return;
        }
        captureBeforeApply?.();
        optimizerApplyingRef.current = true;
        const { weaponForOpt, atk, appliedResult, appliedCatalyst, baseExtraCapacitySlots, valenceElement, incarnonSelectedOptionsByTier } = bestRun;
        if (baseExtraCapacitySlots?.[0]) {
            setStanceMod(baseExtraCapacitySlots[0].mod);
            setStanceRank(baseExtraCapacitySlots[0].rank);
        }
        if (weapon.isProgenitorWeapon && valenceElement !== buildCfg.valenceElement) {
            setBuildCfg(p => ({ ...p, valenceElement }));
        }
        if (incarnonRecord) {
            setBuildCfg(p => ({ ...p, incarnonSelectedOptionsByTier }));
        }

        // Apply exilus mod if optimized
        if (optExilus) {
            setHasExilus(true);
            setExilusMod(appliedResult.exilusMod);
            setExilusRank(appliedResult.exilusMod ? appliedResult.exilusRank : 0);
        } else if (!fillMode || !exilusMod) {
            setHasExilus(false);
            setExilusMod(null);
            setExilusRank(0);
            setExilusPol("");
        }

        const finalSlotsForCap = [...appliedResult.slots, ...(optExilus ? [appliedResult.exilusMod] : [])];
        const finalRanksForCap = [...appliedResult.slotRanks, ...(optExilus ? [appliedResult.exilusMod ? appliedResult.exilusRank : 0] : [])];
        const finalPolsForCap  = [...appliedResult.slotPolarities, ...(optExilus ? [appliedResult.exilusPolarity] : [])];

        if (
            appliedCatalyst ||
            appliedResult.needsCatalyst ||
            (allowCatalyst && shouldAutoInstallCatalyst(capacityCfg, finalPolsForCap, finalSlotsForCap, finalRanksForCap, baseExtraCapacitySlots ?? []))
        ) {
            setBuildCfg(p => ({ ...p, hasCatalyst: true }));
        }

        // The optimizer starts from the polarities already installed on this
        // build. Apply its result directly so a re-optimization never erases
        // existing Forma or silently spends beyond the remaining budget.
        const slotPolsToApply = [...appliedResult.slotPolarities];
        const stancePolToApply = stancePol;
        const exilusPolToApply = appliedResult.exilusMod ? appliedResult.exilusPolarity : exilusPol;

        // Apply mod slots. In fill mode, occupied user slots stay authoritative.
        const nextSlots = (fillMode
            ? appliedResult.slots.map((mod, i) => (lockedSlotMask[i] ? slots[i] : mod))
            : [...appliedResult.slots]) as (ModEntry | null)[];
        const nextRanks = (fillMode
            ? appliedResult.slotRanks.map((rank, i) => (lockedSlotMask[i] ? (ranks[i] ?? 0) : rank))
            : [...appliedResult.slotRanks]) as number[];
        setSlots(nextSlots);
        setRanks(nextRanks);

        // Apply polarity changes from forma optimizer
        if (allowForma) {
            setSlotPols([...slotPolsToApply]);
            setStancePol(stancePolToApply);
            setExilusPol(exilusPolToApply);
        }

        // Apply arcane if optimized
        if (optimizeArcaneForRun && appliedResult.arcane) {
            setArcane1(appliedResult.arcane);
            setArcane1Rank(appliedResult.arcaneRank);
        }

        const optimizedWeaponState = applyWeaponConfig(weapon, selectedAttackIdx, {
            ...buildCfg,
            valenceElement,
            incarnonSelectedOptionsByTier,
        });
        const mathEffects: (ModEffect | null)[] = [
            ...optimizedWeaponState.activeIncarnonEffects,
            ...appliedResult.slots.map((m, i) => {
            if (!m) return null;
            const r = appliedResult.slotRanks[i] ?? m.fusionLimit;
            return m.effectsByRank[r] ?? m.effect;
            }),
        ];
        if (optExilus && appliedResult.exilusMod) {
            mathEffects.push(appliedResult.exilusMod.effectsByRank[appliedResult.exilusRank] ?? appliedResult.exilusMod.effect);
        }
        if (includeArcaneStats && optArcane && appliedResult.arcane) {
            const ae = getArcaneEffectAtRank(appliedResult.arcane, appliedResult.arcaneRank, warframeArmor, true, arcaneEnergyContext);
            if (ae) mathEffects.push({
                ...emptyEffect(),
                ...ae,
                conditionalEffects: [...(ae.conditionalEffects ?? [])],
            });
        }
        const explanationBaseEffects: (ModEffect | null)[] = [
            ...optimizedWeaponState.activeIncarnonEffects,
            ...lockedExternalEffects.filter((effect) => effect !== lockedArcaneEffect),
        ];
        if (optExilus && appliedResult.exilusMod) {
            explanationBaseEffects.push(appliedResult.exilusMod.effectsByRank[appliedResult.exilusRank] ?? appliedResult.exilusMod.effect);
        }
        const explanationArcaneEntry = optimizeArcaneForRun ? appliedResult.arcane : includeArcaneStats ? arcane1 : null;
        const explanationArcaneRank = optimizeArcaneForRun ? appliedResult.arcaneRank : arcane1Rank;
        const explanationArcane = explanationArcaneEntry
            ? getArcaneEffectAtRank(explanationArcaneEntry, explanationArcaneRank, warframeArmor, true, arcaneEnergyContext)
            : null;
        setReasoning(explainBuild(
            weaponForOpt,
            appliedResult.mods,
            appliedResult.ranks,
            goal,
            factionOn ? faction : "",
            atk,
            conditionalState,
            targetProfileOverride,
            {
                baseEffects: explanationBaseEffects,
                arcaneEffect: explanationArcane,
                arcaneName: explanationArcaneEntry?.name,
                arcaneRank: explanationArcaneEntry ? explanationArcaneRank : undefined,
                meleeStanceCombo: optimizerMeleeStanceCombo,
                objectiveEncounter: goal === "timeToKill" && appliedResult.encounterScore !== undefined
                    ? {
                        damagePerSecond: appliedResult.encounterScore,
                        timeToKillSeconds: appliedResult.encounterTimeToKillSeconds ?? null,
                        refined: appliedResult.encounterRefined ?? false,
                        candidatesEvaluated: appliedResult.encounterCandidatesEvaluated ?? 0,
                    }
                    : undefined,
                fixedWindowObjective: goal === "windowDps" && appliedResult.windowDpsScore !== undefined
                    ? {
                        damage: appliedResult.windowDpsDamage ?? appliedResult.windowDpsScore * FIXED_WINDOW_DPS_SECONDS,
                        damagePerSecond: appliedResult.windowDpsScore,
                        windowSeconds: FIXED_WINDOW_DPS_SECONDS,
                        timeToKillSeconds: appliedResult.encounterTimeToKillSeconds ?? null,
                        refined: appliedResult.encounterRefined ?? false,
                        candidatesEvaluated: appliedResult.encounterCandidatesEvaluated ?? 0,
                    }
                    : undefined,
            },
        ));
        setReasoningContextAtOptimization(currentReasoningContextKey);
        const mathWeapon = makeSelectedAttackWeapon(weaponForOpt, selectedAttackIdx);
        const reasoningKillRate = estimateGalvanizedPerStatusKillRate(
            mathWeapon,
            mathEffects,
            factionOn ? faction : "",
            targetProfileOverride,
            conditionalState,
            externalStatusTypeCount,
            externalStatusTypes,
            targetStatusImmunities,
        );
        setReasoningMath(buildMathBreakdown(
            mathWeapon,
            mathEffects,
            factionOn ? faction : "",
            conditionalState,
            targetProfileOverride,
            meleeDpsInputs,
            reasoningKillRate,
        ));
        setOptimizerProgress(null);
    } catch (error) {
        if (!optimizerCancelledRef.current) {
            setOptimizerNotice(error instanceof Error ? error.message : String(error));
            setOptimizerProgress(null);
        }
    } finally {
        activePool?.dispose();
        if (optimizerPoolRef.current === activePool || !optimizerPoolRef.current) {
            optimizerApplyingRef.current = false;
            optimizerPoolRef.current = null;
            setOptimizing(false);
        }
    }
}
