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
    explainBuildAsync,
    FIXED_WINDOW_DPS_SECONDS,
    isFiniteObjectiveBetter,
    optimizeBuild,
    scoreOptimizerResultForConfiguration,
    type BuildReasoning,
    type OptimizeGoal,
    type TargetProfileOverride,
} from "../../domain/logic/buildOptimizer";
import { decodeEquipmentFeatures } from "../../domain/account/equippedObservations";
import { effectiveDrain, maxWeaponRank, type CapacityConfig } from "../../domain/logic/capacityCalc";
import {
    normalizeBattacorAltFireChargeCount,
    type ConditionalState,
    type MeleeAverageDpsParameters,
} from "../../domain/logic/damageCalc";
import type { StatusDamageType } from "../../domain/logic/damageRuleset";
import { findSupportedTennokaiAttackPair } from "../../domain/logic/tennokaiTimeline";
import type { ExternalStatusType } from "../../domain/logic/uniqueStatusRules";
import { DEFAULT_OPTIMIZER_TIMEOUT_MS } from "../../workers/optimizerProtocol";
import {
    getOptimizerWorkerCount,
    OptimizerResultCache,
    OptimizerTimeoutError,
    OptimizerWorkerPool,
} from "../../workers/optimizerWorkerPool";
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
import { buildMathBreakdown, estimateGalvanizedPerStatusKillRateAsync, isEncounterSimCancelledError } from "./modBuilderMath";

export interface ImportedEquipmentFeaturesLike {
    hasCatalyst?: boolean;
    hasCatalystOrReactor?: boolean;
    hasExilusAdapter?: boolean;
}

export function resolveImportedWeaponUpgradeState(params: {
    canOverLevel: boolean;
    currentWeaponRank: number;
    currentHasCatalyst: boolean;
    currentHasExilus: boolean;
    polarizedCount?: number;
    features?: number | ImportedEquipmentFeaturesLike;
}): {
    weaponRank: number;
    hasCatalyst: boolean;
    hasExilus: boolean;
} {
    const {
        canOverLevel,
        currentWeaponRank,
        currentHasCatalyst,
        currentHasExilus,
        polarizedCount,
        features,
    } = params;

    const weaponMaxRank = maxWeaponRank(canOverLevel);
    const nextWeaponRank =
        weaponMaxRank === 40 &&
        typeof polarizedCount === "number" &&
        Number.isFinite(polarizedCount) &&
        polarizedCount > 0
            ? Math.min(40, 30 + 2 * Math.min(5, Math.floor(polarizedCount)))
            : currentWeaponRank;

    let importedHasCatalyst = false;
    let importedHasExilus = false;
    if (typeof features === "number") {
        const decoded = decodeEquipmentFeatures(features);
        importedHasCatalyst = decoded.hasCatalystOrReactor;
        importedHasExilus = decoded.hasExilusAdapter;
    } else if (features && typeof features === "object") {
        importedHasCatalyst = features.hasCatalyst === true || features.hasCatalystOrReactor === true;
        importedHasExilus = features.hasExilusAdapter === true;
    }

    return {
        weaponRank: nextWeaponRank,
        hasCatalyst: currentHasCatalyst || importedHasCatalyst,
        hasExilus: currentHasExilus || importedHasExilus,
    };
}

let sharedOptimizerPool: OptimizerWorkerPool | null = null;
let optimizeRunGeneration = 0;

export function computePostApplyOptimizerSignature(
    baseSignature: string,
    applied: {
        buildCfg: BuildCfg;
        slots: readonly (ModEntry | null)[];
        ranks: readonly number[];
        slotPols: readonly string[];
        stanceMod: ModEntry | null;
        stanceRank: number;
        stancePol: string;
        hasExilus: boolean;
        exilusMod: ModEntry | null;
        exilusRank: number;
        exilusPol: string;
        arcane1: ArcaneEntry | null;
        arcane1Rank: number;
        includeArcaneStats: boolean;
    },
): string {
    try {
        const parsed: unknown = JSON.parse(baseSignature);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return baseSignature;
        }
        return JSON.stringify({
            ...parsed,
            buildCfg: applied.buildCfg,
            slots: applied.slots.map((mod) => mod?.uniqueName ?? null),
            ranks: [...applied.ranks],
            slotPols: [...applied.slotPols],
            stance: [applied.stanceMod?.uniqueName, applied.stanceRank, applied.stancePol],
            exilus: [applied.hasExilus, applied.exilusMod?.uniqueName, applied.exilusRank, applied.exilusPol],
            arcane: [applied.arcane1?.uniqueName, applied.arcane1Rank, applied.includeArcaneStats],
        });
    } catch {
        return baseSignature;
    }
}

function getOrCreateSharedOptimizerPool(): OptimizerWorkerPool {
    if (!sharedOptimizerPool || sharedOptimizerPool.isDisposed()) {
        sharedOptimizerPool = new OptimizerWorkerPool(
            () => new Worker(new URL("../../workers/buildOptimizer.worker.ts", import.meta.url), { type: "module" }),
            getOptimizerWorkerCount(typeof navigator !== "undefined" ? navigator.hardwareConcurrency : undefined),
        );
    }
    return sharedOptimizerPool;
}

export function cancelSharedOptimizerPool(reason = new Error("Optimization cancelled.")): void {
    optimizeRunGeneration += 1;
    if (sharedOptimizerPool && !sharedOptimizerPool.isDisposed()) {
        sharedOptimizerPool.resetOnCancel(reason);
    }
}

export function disposeSharedOptimizerPool(reason = new Error("Build optimizer was closed.")): void {
    optimizeRunGeneration += 1;
    if (sharedOptimizerPool) {
        sharedOptimizerPool.dispose(reason);
        sharedOptimizerPool = null;
    }
}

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
    timeoutMs?: number;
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
        timeoutMs = DEFAULT_OPTIMIZER_TIMEOUT_MS,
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
    const runGeneration = ++optimizeRunGeneration;
    const deadlineAtMs = Date.now() + timeoutMs;
    const isRunStale = () => optimizerCancelledRef.current || optimizeRunGeneration !== runGeneration;
    const checkDeadline = () => {
        if (Date.now() >= deadlineAtMs) throw new OptimizerTimeoutError(timeoutMs);
    };
    const updateProgress = (phaseLabel: string) => {
        if (!isRunStale()) setOptimizerProgress(phaseLabel);
    };

    optimizerCancelledRef.current = false;
    optimizerApplyingRef.current = false;
    optimizerInputSignatureRef.current = optimizerInputSignature;
    setOptimizerNotice(null);
    setOptimizerProgress("Preparing optimizer…");
    setOptimizing(true);
    let activePool: OptimizerWorkerPool | null = null;
    let buildApplied = false;
    try {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (isRunStale()) return;
        checkDeadline();
        const pool = getOrCreateSharedOptimizerPool();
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
            checkDeadline();
            return optimizerResultCacheRef.current!.run(task, () => pool.run(task, { timeoutMs, deadlineAtMs }));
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
        const resolveOwnedStanceRank = (mod: ModEntry, preferredRank?: number): number | undefined => {
            if (mod.isBuiltIn) return mod.fusionLimit;
            const ownedRanks = Object.entries(ownedModRankCountsByUniqueName[mod.uniqueName] ?? {})
                .filter(([, count]) => count > 0)
                .map(([rank]) => Number(rank))
                .filter(Number.isInteger)
                .sort((left, right) => left - right);
            if (preferredRank !== undefined && ownedRanks.includes(preferredRank)) return preferredRank;
            return ownedRanks[ownedRanks.length - 1];
        };
        const selectedStanceOwnedRank = stanceMod ? resolveOwnedStanceRank(stanceMod, stanceRank) : undefined;
        let optimizerStanceMod = onlyOwned && stanceMod && selectedStanceOwnedRank === undefined ? null : stanceMod;
        let optimizerStanceRank = optimizerStanceMod
            ? (optimizerStanceMod.isBuiltIn
                ? optimizerStanceMod.fusionLimit
                : onlyOwned ? selectedStanceOwnedRank ?? 0 : stanceRank)
            : 0;
        const keepSelectedMeleeStance = Boolean(
            goal === "meleeDps" &&
            optimizerStanceMod &&
            (!onlyOwned || optimizerStanceMod.isBuiltIn || ownedSet.has(optimizerStanceMod.uniqueName)),
        );
        if (supportsStanceLikeMods(weapon)) {
            if ((!fillMode || !optimizerStanceMod) && !keepSelectedMeleeStance) {
                const stanceCandidates = onlyOwned
                    ? stanceMods.filter((mod) => mod.isBuiltIn || (
                        ownedSet.has(mod.uniqueName) &&
                        resolveOwnedStanceRank(mod) !== undefined
                    ))
                    : stanceMods;
                const candidateStances = goal === "meleeDps"
                    ? stanceCandidates.filter((mod) => !!getWikiMeleeStanceCombo(mod.name))
                    : stanceCandidates;
                const stanceRankForCandidate = (mod: ModEntry): number => (
                    mod.isBuiltIn
                        ? mod.fusionLimit
                        : onlyOwned
                            ? resolveOwnedStanceRank(mod) ?? 0
                            : mod.fusionLimit
                );
                const bestStance = candidateStances.reduce<ModEntry | null>((best, current) => {
                    if (!best) return current;
                    const bestDrain = effectiveDrain(best, stancePol, stanceRankForCandidate(best));
                    const currentDrain = effectiveDrain(current, stancePol, stanceRankForCandidate(current));
                    return currentDrain < bestDrain ? current : best;
                }, null);
                optimizerStanceMod = bestStance;
                optimizerStanceRank = bestStance ? stanceRankForCandidate(bestStance) : 0;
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

        let postWorkerScoreQueue: Promise<void> = Promise.resolve();
        const yieldBetweenScores = (): Promise<void> => {
            const next = postWorkerScoreQueue.then(() => {
                if (isRunStale()) throw new Error("Optimization cancelled.");
                checkDeadline();
                return new Promise<void>((resolve, reject) => {
                    if (typeof requestAnimationFrame !== "function") {
                        setTimeout(resolve, 0);
                        return;
                    }
                    // A hidden tab may not deliver a frame. The worker has already
                    // replied, so the pool no longer has a timer for this wait.
                    let scoreTimer: ReturnType<typeof setTimeout> | undefined;
                    const frame = requestAnimationFrame(() => {
                        scoreTimer = setTimeout(() => {
                            clearTimeout(deadlineTimer);
                            resolve();
                        }, 0);
                    });
                    const deadlineTimer = setTimeout(() => {
                        if (scoreTimer === undefined) cancelAnimationFrame(frame);
                        else clearTimeout(scoreTimer);
                        reject(new OptimizerTimeoutError(timeoutMs));
                    }, deadlineAtMs - Date.now());
                });
            });
            postWorkerScoreQueue = next.catch(() => {});
            return next;
        };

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
                capacityConfig:   capacityCfg,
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

            await yieldBetweenScores();
            if (isRunStale()) throw new Error("Optimization cancelled.");
            checkDeadline();
            const computedScore = scoreOptimizerResult(
                weaponForOpt,
                attackIdxForObjective,
                appliedResult,
                [...weaponState.activeIncarnonEffects, ...lockedExternalEffects],
                true,
                optimizerMeleeStanceCombo,
            );

            return {
                weaponForOpt,
                atk,
                appliedResult,
                appliedCatalyst,
                baseExtraCapacitySlots,
                score: computedScore,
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
        updateProgress(`Evaluating ${valenceElementsToTry.length} baseline configuration(s)…`);
        const baselineRuns = await Promise.all(valenceElementsToTry.map(async (candidateElement) => {
            const run = await runOptimizeForConfig(candidateElement, currentIncarnonCandidate);
            evaluatedConfigs += 1;
            updateProgress(`Evaluated ${evaluatedConfigs} of ${valenceElementsToTry.length} baseline configuration(s)…`);
            return run;
        }));
        if (isRunStale() || optimizerPoolRef.current !== pool) return;
        checkDeadline();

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
            const totalIncarnonCandidates = incarnonCandidates.length * baselineRuns.length;
            updateProgress(`Screening ${totalIncarnonCandidates} Incarnon paths against the baseline builds…`);
            await new Promise((resolve) => setTimeout(resolve, 0));
            const screenedCandidates: Array<{
                signature: string;
                valenceElement: ValenceElement;
                incarnonCandidate: IncarnonCandidateConfig;
                score: number;
                path?: IncarnonCandidateConfig["selectedOptionsByTier"];
            }> = [];

            let screenedCount = 0;
            const SCREEN_YIELD_INTERVAL = 1;
            for (const baselineRun of baselineRuns) {
                for (const incarnonCandidate of incarnonCandidates) {
                    if (isRunStale()) return;
                    screenedCount += 1;
                    if (screenedCount % SCREEN_YIELD_INTERVAL === 0) {
                        updateProgress(`Screening Incarnon paths (${screenedCount} of ${totalIncarnonCandidates})…`);
                        await new Promise((resolve) => setTimeout(resolve, 0));
                        if (isRunStale()) return;
                    }
                    checkDeadline();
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
            if (isRunStale()) return;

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

            updateProgress(`Refining ${selectedForRefinement.length} evolution path(s)…`);
            const refinedRuns = await Promise.all(selectedForRefinement.map(async (candidate) => {
                const run = await runOptimizeForConfig(candidate.valenceElement, candidate.incarnonCandidate);
                evaluatedConfigs += 1;
                updateProgress(`Evaluated ${evaluatedConfigs} of ${baselineRuns.length + selectedForRefinement.length} configuration(s)…`);
                return run;
            }));
            if (isRunStale() || optimizerPoolRef.current !== pool) return;
            for (const run of refinedRuns) {
                if (isBetterRun(run, bestRun)) bestRun = run;
            }
        }
        if (isRunStale()) return;
        if (!bestRun || !bestRun.appliedResult.capacityValid) {
            setOptimizerNotice("No legal build fits the current capacity and locked-slot settings.");
            setOptimizerProgress(null);
            return;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (isRunStale()) return;
        checkDeadline();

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
        buildApplied = true;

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

        const shouldEnableCatalyst = Boolean(
            appliedCatalyst ||
            appliedResult.needsCatalyst ||
            (allowCatalyst && shouldAutoInstallCatalyst(capacityCfg, finalPolsForCap, finalSlotsForCap, finalRanksForCap, baseExtraCapacitySlots ?? [])),
        );
        const appliedBuildCfg: BuildCfg = {
            ...buildCfg,
            ...(weapon.isProgenitorWeapon && valenceElement !== buildCfg.valenceElement ? { valenceElement } : {}),
            ...(incarnonRecord ? { incarnonSelectedOptionsByTier } : {}),
            ...(shouldEnableCatalyst ? { hasCatalyst: true } : {}),
        };
        const clearedExilus = !optExilus && (!fillMode || !exilusMod);
        const appliedHasExilus = optExilus ? true : clearedExilus ? false : hasExilus;
        const appliedExilusMod = optExilus ? appliedResult.exilusMod : clearedExilus ? null : exilusMod;
        const appliedExilusRank = optExilus
            ? (appliedResult.exilusMod ? appliedResult.exilusRank : 0)
            : clearedExilus
                ? 0
                : exilusRank;
        const appliedExilusPol = allowForma
            ? exilusPolToApply
            : clearedExilus
                ? ""
                : exilusPol;

        const expectedAppliedSignature = computePostApplyOptimizerSignature(optimizerInputSignature, {
            buildCfg: appliedBuildCfg,
            slots: nextSlots,
            ranks: nextRanks,
            slotPols: allowForma ? slotPolsToApply : slotPols,
            stanceMod: baseExtraCapacitySlots?.[0] ? baseExtraCapacitySlots[0].mod : stanceMod,
            stanceRank: baseExtraCapacitySlots?.[0] ? baseExtraCapacitySlots[0].rank : stanceRank,
            stancePol: allowForma ? stancePolToApply : stancePol,
            hasExilus: appliedHasExilus,
            exilusMod: appliedExilusMod,
            exilusRank: appliedExilusRank,
            exilusPol: appliedExilusPol,
            arcane1: optimizeArcaneForRun && appliedResult.arcane ? appliedResult.arcane : arcane1,
            arcane1Rank: optimizeArcaneForRun && appliedResult.arcane ? appliedResult.arcaneRank : arcane1Rank,
            includeArcaneStats,
        });
        optimizerInputSignatureRef.current = expectedAppliedSignature;

        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        const settledPostApplySignature = optimizerInputSignatureRef.current;
        optimizerApplyingRef.current = false;
        const isPostApplyStale = () =>
            isRunStale() || optimizerInputSignatureRef.current !== settledPostApplySignature;
        if (isPostApplyStale()) return;
        checkDeadline();

        updateProgress("Computing build analysis…");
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
        const computedReasoning = await explainBuildAsync(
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
                deadlineAtMs,
                createDeadlineError: () => new OptimizerTimeoutError(timeoutMs),
            },
            isPostApplyStale,
        );
        if (isPostApplyStale() || !computedReasoning) return;
        checkDeadline();
        setReasoning(computedReasoning);
        setReasoningContextAtOptimization(currentReasoningContextKey);
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (isPostApplyStale()) return;
        checkDeadline();

        const mathWeapon = makeSelectedAttackWeapon(weaponForOpt, selectedAttackIdx);
        const reasoningKillRate = await estimateGalvanizedPerStatusKillRateAsync(
            mathWeapon,
            mathEffects,
            factionOn ? faction : "",
            targetProfileOverride,
            conditionalState,
            externalStatusTypeCount,
            externalStatusTypes,
            targetStatusImmunities,
            isPostApplyStale,
            "analysis",
            { deadlineAtMs, createDeadlineError: () => new OptimizerTimeoutError(timeoutMs) },
        );
        if (isPostApplyStale()) return;
        checkDeadline();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (isPostApplyStale()) return;
        checkDeadline();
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
        if (!isRunStale() && !isEncounterSimCancelledError(error)) {
            if (error instanceof OptimizerTimeoutError) {
                activePool?.resetOnCancel(error);
                if (buildApplied) {
                    const seconds = timeoutMs >= 1000
                        ? `${Number((timeoutMs / 1000).toFixed(timeoutMs % 1000 === 0 ? 0 : 1))}s`
                        : `${timeoutMs}ms`;
                    setOptimizerNotice(`Build applied, but post-apply analysis timed out after ${seconds}.`);
                    return;
                }
            }
            setOptimizerNotice(error instanceof Error ? error.message : String(error));
        }
    } finally {
        if (optimizeRunGeneration === runGeneration) {
            optimizerApplyingRef.current = false;
            setOptimizerProgress(null);
            if (optimizerPoolRef.current === activePool) {
                optimizerPoolRef.current = null;
            }
            setOptimizing(false);
        }
    }
}
