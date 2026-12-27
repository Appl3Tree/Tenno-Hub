import { type BuildMathSection, type BuildMathBreakdown, type BuildExportPayload, type MeleeDpsInputState, type OptimizeMode, fmt, averageDamageLabel, actionRateLabel } from "./modBuilderExport";
import { getWeaponDisplayName, usesMeleeDamageModel, type WeaponEntry } from "../../domain/catalog/weaponCatalog";
import { getTargetProfileAssumptions, type OptimizeGoal, type TargetProfileAssumptions, type TargetProfileOverride } from "../../domain/logic/buildOptimizer";
import { calculateBuild, calculateBuildForExpectedEncounter, calculateMeleeAverageDps, DEFAULT_CONDITIONAL_STATE, estimateConditionalStackFactor, estimateConditionalUptime, estimateNonCriticalNoStatusHitGroupProbability, withoutBurstOnlyConditionalAssumptions, type ConditionalState, type ModdedWeaponStats } from "../../domain/logic/damageCalc";
import {
    simulateExpectedWeaponEncounter,
    type ExpectedWeaponEncounterInput,
    type ExpectedWeaponEncounterResult,
} from "../../domain/logic/targetDamage";
import type { OptimizeResponse, SimulateEncounterRequest } from "../../workers/optimizerProtocol";
import { type ModEntry, type ModEffect, emptyEffect } from "../../domain/catalog/modCatalog";
import { type ArcaneEntry } from "../../domain/catalog/arcaneCatalog";
import { getArcaneEffectAtRank } from "../../domain/logic/arcaneEffects";
import { normalizeElectricGasNeighborCounts, type StatusDamageType } from "../../domain/logic/damageRuleset";
import { type ExternalStatusType } from "../../domain/logic/uniqueStatusRules";
import {
    BEAST_CLAW_CONDITIONING_WIKI_URL,
    BEAST_CLAW_ELEMENTAL_CONVERSION_WIKI_URL,
    actionUnitLabel,
    applyWeaponConfig,
    describeLastShotMagazineInactiveReason,
    displayMagazineValue,
    getHighestSelectedIncarnonTier,
    getTargetHitLocationProfile,
    hasBurstOnlyConditionalAssumption,
    sumEffects,
    type BuildCfg,
} from "./modBuilderHelpers";
import { WIKI_MELEE_STANCE_SOURCE_URL, WIKI_MELEE_STANCE_VERIFIED_AT } from "../../domain/catalog/meleeStanceCombos";

const ENCOUNTER_SIM_TIMEOUT_MS = 15_000;

class EncounterSimCancelledError extends Error {
    constructor(reason: "disposed" | "superseded") {
        super(`Encounter simulation ${reason}.`);
        this.name = "EncounterSimCancelledError";
    }
}

export function isEncounterSimCancelledError(error: unknown): boolean {
    return error instanceof EncounterSimCancelledError;
}

type EncounterPriority = "preview" | "analysis";

type EncounterJob = {
    input: ExpectedWeaponEncounterInput;
    priority: EncounterPriority;
    deadlineAtMs?: number;
    createDeadlineError?: () => Error;
    queueTimer?: ReturnType<typeof setTimeout>;
    resolve: (result: ExpectedWeaponEncounterResult) => void;
    reject: (error: unknown) => void;
};

let encounterSimWorker: Worker | undefined;
let encounterSimSeq = 0;
let activeEncounter: (EncounterJob & { id: number; timer: ReturnType<typeof setTimeout> }) | undefined;
let queuedEncounter: EncounterJob | undefined;

function terminateEncounterWorker(): void {
    const worker = encounterSimWorker;
    if (!worker) return;
    encounterSimWorker = undefined;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
}

function takeActiveEncounter() {
    const job = activeEncounter;
    activeEncounter = undefined;
    if (job) clearTimeout(job.timer);
    return job;
}

function takeQueuedEncounter(): EncounterJob | undefined {
    const job = queuedEncounter;
    queuedEncounter = undefined;
    if (job?.queueTimer !== undefined) clearTimeout(job.queueTimer);
    return job;
}

export function disposeEncounterSimWorker(): void {
    const error = new EncounterSimCancelledError("disposed");
    terminateEncounterWorker();
    takeActiveEncounter()?.reject(error);
    takeQueuedEncounter()?.reject(error);
}

function resetFailedEncounter(error: unknown): void {
    terminateEncounterWorker();
    takeActiveEncounter()?.reject(error);
    dispatchEncounter();
}

function createEncounterWorker(): Worker {
    const worker = new Worker(
        new URL("../../workers/buildOptimizer.worker.ts", import.meta.url),
        { type: "module" },
    );
    worker.onmessage = (event: MessageEvent<OptimizeResponse>) => {
        if (worker !== encounterSimWorker || activeEncounter?.id !== event.data.id) return;
        const job = takeActiveEncounter()!;
        if (event.data.error) job.reject(new Error(event.data.error));
        else if (event.data.encounterResult) job.resolve(event.data.encounterResult);
        else job.reject(new Error("The encounter worker returned no result."));
        dispatchEncounter();
    };
    worker.onerror = (event) => resetFailedEncounter(new Error(event.message || "The encounter worker failed."));
    worker.onmessageerror = () => resetFailedEncounter(new Error("The encounter worker returned an unreadable result."));
    return worker;
}

function dispatchEncounter(): void {
    while (!activeEncounter && queuedEncounter) {
        const job = takeQueuedEncounter()!;
        const remainingDeadlineMs = job.deadlineAtMs === undefined ? undefined : job.deadlineAtMs - Date.now();
        if (remainingDeadlineMs !== undefined && remainingDeadlineMs <= 0) {
            job.reject(job.createDeadlineError?.() ?? new Error("Encounter simulation timed out."));
            continue;
        }
        const id = ++encounterSimSeq;
        try {
            const worker = encounterSimWorker ??= createEncounterWorker();
            const budgetMs = remainingDeadlineMs === undefined
                ? ENCOUNTER_SIM_TIMEOUT_MS
                : Math.min(ENCOUNTER_SIM_TIMEOUT_MS, remainingDeadlineMs);
            const timeoutError = () =>
                remainingDeadlineMs !== undefined && remainingDeadlineMs <= ENCOUNTER_SIM_TIMEOUT_MS
                    ? (job.createDeadlineError?.() ?? new Error("Encounter simulation timed out."))
                    : new Error("Encounter simulation timed out.");
            const timer = setTimeout(() => {
                if (activeEncounter?.id === id) resetFailedEncounter(timeoutError());
            }, budgetMs);
            activeEncounter = { ...job, id, timer };
            const { statusImmuneTypes } = job.input;
            const request: SimulateEncounterRequest = {
                id,
                kind: "simulateEncounter",
                encounterInput: statusImmuneTypes && !Array.isArray(statusImmuneTypes) && !(statusImmuneTypes instanceof Set)
                    ? { ...job.input, statusImmuneTypes: [...statusImmuneTypes] }
                    : job.input,
            };
            worker.postMessage(request);
        } catch (error) {
            terminateEncounterWorker();
            takeActiveEncounter();
            job.reject(error);
        }
        return;
    }
}
export function simulateExpectedWeaponEncounterAsync(
    input: ExpectedWeaponEncounterInput,
    priority: EncounterPriority = "preview",
    deadlineOptions?: { deadlineAtMs?: number; createDeadlineError?: () => Error },
): Promise<ExpectedWeaponEncounterResult> {
    if (typeof Worker === "undefined") {
        return Promise.reject(new Error("Encounter simulation requires a Web Worker."));
    }
    const deadlineAtMs = deadlineOptions?.deadlineAtMs;
    const createDeadlineError = deadlineOptions?.createDeadlineError;
    if (deadlineAtMs !== undefined && Date.now() >= deadlineAtMs) {
        return Promise.reject(createDeadlineError?.() ?? new Error("Encounter simulation timed out."));
    }
    // Post-optimization analysis must not evict the user's current preview.
    if (priority === "analysis" && queuedEncounter?.priority === "preview") {
        return Promise.reject(new EncounterSimCancelledError("superseded"));
    }
    return new Promise((resolve, reject) => {
        takeQueuedEncounter()?.reject(new EncounterSimCancelledError("superseded"));
        const job: EncounterJob = { input, priority, deadlineAtMs, createDeadlineError, resolve, reject };
        if (deadlineAtMs !== undefined) {
            job.queueTimer = setTimeout(() => {
                if (queuedEncounter === job) {
                    queuedEncounter = undefined;
                    job.reject(createDeadlineError?.() ?? new Error("Encounter simulation timed out."));
                }
            }, Math.max(0, deadlineAtMs - Date.now()));
        }
        queuedEncounter = job;
        dispatchEncounter();
    });
}

/** Value key for an encounter, independent of catalog size and object identity. */
export function buildCompactEncounterKey(input: {
    weaponId: string;
    attackIndex: number;
    slots: readonly (ModEntry | null)[];
    ranks: readonly number[];
    arcane: Pick<ArcaneEntry, "uniqueName"> | null;
    arcaneRank: number;
    targetFaction: string;
    target?: TargetProfileOverride;
    statusImmuneTypes: readonly StatusDamageType[];
    conditional: ConditionalState;
    configuration: readonly (string | number | boolean | undefined)[];
}): string {
    return JSON.stringify([
        input.weaponId,
        input.attackIndex,
        input.slots.map((mod, index) => {
            if (!mod) return null;
            const rank = input.ranks[index] ?? mod.fusionLimit;
            if (!mod.uniqueName.startsWith("__riven_inventory_")) return [mod.uniqueName, rank];
            // An edited custom Riven retains its inventory ID. Include only its
            // nonempty selected-rank effect, not its display text or rank table.
            const effect = mod.effectsByRank[rank] ?? mod.effect;
            return [mod.uniqueName, rank, Object.fromEntries(Object.entries(effect).filter(([, value]) =>
                value && (typeof value !== "object" || Object.keys(value).length > 0)))];
        }),
        input.arcane ? [input.arcane.uniqueName, input.arcaneRank] : null,
        input.targetFaction,
        input.target,
        input.statusImmuneTypes,
        input.conditional,
        input.configuration,
    ], (_key, value: unknown) => {
        if (value instanceof Set) return [...value];
        if (value && typeof value === "object" && !Array.isArray(value)) {
            return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
        }
        return value;
    });
}
export type BuilderTargetEncounterOptions = {
    targetAssumptions: TargetProfileAssumptions;
    targetFaction: string;
    targetProfileOverride?: TargetProfileOverride | null;
    statusImmuneTypes: Iterable<StatusDamageType>;
    externalStatusTypeCount: number;
    externalStatusTypes: readonly ExternalStatusType[];
    conditionalState: ConditionalState;
};

export function buildBuilderTargetEncounterInput(
    weapon: WeaponEntry,
    stats: ModdedWeaponStats,
    options: BuilderTargetEncounterOptions,
): ExpectedWeaponEncounterInput {
    const {
        targetAssumptions,
        targetFaction,
        targetProfileOverride,
        statusImmuneTypes,
        externalStatusTypeCount,
        externalStatusTypes,
        conditionalState,
    } = options;
    return {
        damageByType: stats.damageBreakdownBeforePerStatus,
        rawDamageByType: stats.rawDamageBreakdownBeforePerStatus,
        baseDamageTotal: stats.baseDamageTotal,
        hitLocation: stats.hitLocation,
        health: targetAssumptions.health,
        shields: targetAssumptions.shields,
        overguard: targetAssumptions.overguard,
        maxShields: targetAssumptions.shields,
        maxOverguard: targetAssumptions.overguard,
        armor: targetAssumptions.armor,
        baseArmorValue: targetProfileOverride?.armorBaseValue ?? targetAssumptions.armor,
        armorLevelMultiplier: targetProfileOverride?.armorLevelMultiplier ?? 1,
        shatteringImpactBaseArmorPerHit: stats.shatteringImpactBaseArmorPerHit,
        faction: targetFaction,
        factionDamageBonus: stats.factionDamageBonus,
        toxinBypassesShields: targetAssumptions.toxinBypassesShields,
        enemyShieldGateHitMode: targetProfileOverride?.enemyShieldGateHitMode,
        damageRampRule: weapon.selectedAttackDamageRamp,
        critChance: stats.critChance,
        critMultiplier: stats.critMultiplier,
        critTierEnhancementChance: stats.vigilanteCritTierEnhancementChance,
        nonCriticalHitDamageProcs: stats.nonCriticalHitDamageProcs,
        expectedProjectiles: stats.multishot,
        expectedDamageMultiplier: stats.damageWeightedMultishot,
        singleProjectileDamageBonus: stats.singleProjectileDamageBonus,
        initialAttackDelaySeconds: stats.initialAttackDelaySeconds,
        attackIntervalSeconds: 1 / Math.max(0.0001, stats.fireRate),
        autoSpoolCadenceRule: weapon.selectedAttackAutoSpoolCadence,
        autoSpoolShotSequenceRule: weapon.selectedAttackAutoSpoolShotSequence,
        shotsPerMagazine: stats.finiteShotsPerMag,
        attackCountLimit: !stats.ammoGateSatisfied
            ? 0
            : weapon.selectedAttackIsIncarnon && weapon.selectedAttackIncarnonAmmoCapacity !== undefined
                ? stats.finiteShotsPerMag
                : undefined,
        infiniteAmmoActive: stats.infiniteAmmoActive,
        firstShotMagazineDamageBonus: stats.firstShotMagazineDamageBonus,
        lastShotMagazineDamageBonus: stats.lastShotMagazineDamageBonus,
        reloadDurationSeconds: weapon.weaponType.trim().toLowerCase() === "bow" ? 0 : stats.reloadTimeWithoutDirectHitBuff,
        directHitReloadSpeedRule: stats.directHitReloadSpeedRule,
        ...stats.burstTiming,
        statusDurationMultiplier: stats.statusDurationMultiplier,
        ...(stats.nightwatchNapalm ? {
            nightwatchNapalm: {
                directDamagePerProjectilePerTick: stats.nightwatchNapalm.directDamagePerProjectilePerTick,
                heatProcChancePerTick: stats.nightwatchNapalm.heatProcChancePerTick,
                heatStatusDurationSeconds: stats.nightwatchNapalm.heatStatusDurationSeconds,
                heatDotDamagePerProcPerTick: stats.nightwatchNapalm.heatDotDamagePerProcPerTick,
                heatDotAccumulatorDamagePerTick: stats.nightwatchNapalm.heatDotAccumulatorDamagePerTick,
                heatDotDamagePerProcPerTickWhenExternallyInherited:
                    stats.nightwatchNapalm.heatDotDamagePerProcPerTickWhenExternallyInherited,
                heatDotAccumulatorDamagePerTickWhenExternallyInherited:
                    stats.nightwatchNapalm.heatDotAccumulatorDamagePerTickWhenExternallyInherited,
            },
        } : {}),
        attachedAttackDamageSequence: stats.attachedAttackDamageSequence,
        targetStatusDamageVulnerabilityBonus: stats.targetStatusDamageVulnerabilityBonus,
        initialHeatStatusPresenceProbability: conditionalState.externalHeatStatusPresenceProbability,
        dotDamagePerAttackByType: stats.dotDamagePerShotByType,
        dotDamagePerApplicationByType: Object.fromEntries(
            Object.entries(stats.dotDamagePerShotByType).flatMap(([rawType, damagePerAttack]) => {
                const type = rawType as StatusDamageType;
                const applications = stats.averageProcsPerShot * (stats.procChanceByType[type] ?? 0);
                return applications > 0 ? [[type, damagePerAttack / applications]] : [];
            }),
        ) as Partial<Record<StatusDamageType, number>>,
        heatDotTickDamagePerProc: stats.dotTickDamagePerProcBeforeConditionOverloadByType.heat,
        heatDotAccumulatorDamagePerTick: stats.dotTickAccumulatorDamageByType.heat,
        heatDotTickDamagePerProcWhenExternallyInherited:
            stats.heatDotTickDamagePerProcWhenExternallyInherited,
        heatDotAccumulatorDamagePerTickWhenExternallyInherited:
            stats.heatDotAccumulatorDamagePerTickWhenExternallyInherited,
        dotSeedDamagePerApplicationByType: stats.dotDamagePerApplicationSeedByType,
        dotAccumulatorDamagePerApplicationByType: stats.dotDamagePerApplicationAccumulatorByType,
        statusProcWeightsByType: stats.damageBreakdownBeforePerStatus,
        statusRollsPerAttack: stats.multishot * stats.statusChance,
        forcedStatusApplicationsPerAttackByType: stats.unfilteredExtraProcsPerShot as Partial<Record<StatusDamageType, number>>,
        guaranteedForcedStatusApplicationsPerAttackByType: stats.guaranteedForcedProcsPerShot,
        statusImmuneTypes,
        statusStackCaps: targetProfileOverride?.statusStackCaps,
        blastStackHitDamagePerProc: stats.blastStackHitDamagePerProcBeforeConditionOverload,
        nearbyBlastEnemyCount: targetProfileOverride?.nearbyBlastEnemyCount,
        nearbyElectricGasEnemyCount: targetProfileOverride?.nearbyEnemyCount,
        nearbyGasOuterEnemyCount: targetProfileOverride?.nearbyGasOuterEnemyCount,
        magneticBreakElectricSourceMultiplier: stats.magneticBreakElectricSourceMultiplier,
        directDamagePerStatusBonus: stats.directDamagePerStatusBonus,
        conditionOverloadDamagePerStatusBonus: stats.conditionOverloadApplies
            ? stats.conditionOverloadDamagePerStatusBonus
            : 0,
        externalConditionOverloadStatusTypeCount: externalStatusTypeCount,
        externalStatusTypes,
        uniqueStatusProcsPerAttack: weapon.uniqueStatusProcs,
        intrinsicDamagePerStatusBonus: stats.intrinsicDamagePerStatusBonus,
        intrinsicDamagePerStatusMode: stats.intrinsicDamagePerStatusMode,
        totalDamageBonus: stats.totalDamageBonus,
        timedConditionalDamageStacks: stats.timedConditionalDamageStacks,
    };
}

export function simulateBuilderTargetEncounter(
    weapon: WeaponEntry,
    stats: ReturnType<typeof calculateBuild>["modded"],
    options: BuilderTargetEncounterOptions,
): ReturnType<typeof simulateExpectedWeaponEncounter> {
    return simulateExpectedWeaponEncounter(buildBuilderTargetEncounterInput(weapon, stats, options));
}

export function estimateGalvanizedPerStatusKillRate(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | undefined,
    conditionalState: ConditionalState,
    externalStatusTypeCount: number,
    externalStatusTypes: readonly ExternalStatusType[],
    statusImmuneTypes?: Iterable<StatusDamageType>,
): number | undefined {
    const hasGalvanizedPerStatusKillEffect = effects.some((effect) =>
        effect?.conditionalEffects?.some((conditional) =>
            conditional.trigger === "onKill" && (conditional.stats.directDamagePerStatusBonus ?? 0) > 0,
        ) === true,
    );
    if (
        !hasGalvanizedPerStatusKillEffect ||
        weapon.selectedAttackIsAreaDamage === true ||
        conditionalState.mode !== "realistic"
    ) return undefined;
    if (weapon.selectedAttackAutoSpoolTimingLimitation) return 0;

    const targetAssumptions = getTargetProfileAssumptions(targetFaction, targetProfileOverride);
    if (
        targetAssumptions.overguard > 0 &&
        effects.some((effect) => (effect?.sentientIncisionDamageBonus ?? 0) > 0)
    ) return 0;
    const effectiveStatusImmunities = statusImmuneTypes ?? targetAssumptions.statusImmuneTypes;
    const finiteConditionalState = withoutBurstOnlyConditionalAssumptions(conditionalState) ?? conditionalState;
    const simulateAtKillRate = (killRate: number) => {
        const metrics = calculateBuildForExpectedEncounter(weapon, effects, targetFaction, {
            conditionalState: finiteConditionalState,
            targetHasOverguard: targetAssumptions.overguard > 0,
            statusImmuneTypes: effectiveStatusImmunities,
            statusStackCaps: targetProfileOverride?.statusStackCaps ?? targetAssumptions.statusStackCaps,
            hitLocation: getTargetHitLocationProfile(targetFaction, targetProfileOverride),
            targetStatusState: "initial",
            expectedKillRatePerSecond: killRate,
        });
        return simulateBuilderTargetEncounter(weapon, metrics.modded, {
            targetAssumptions,
            targetFaction,
            targetProfileOverride,
            statusImmuneTypes: effectiveStatusImmunities,
            externalStatusTypeCount,
            externalStatusTypes,
            conditionalState: finiteConditionalState,
        });
    };

    const noGalvanizedStacksEncounter = simulateAtKillRate(0);
    let expectedKillRatePerSecond = noGalvanizedStacksEncounter.timeToKillSeconds &&
        noGalvanizedStacksEncounter.timeToKillSeconds > 0
        ? 1 / noGalvanizedStacksEncounter.timeToKillSeconds
        : 0;
    for (let iteration = 0; iteration < 3 && expectedKillRatePerSecond > 0; iteration++) {
        const encounter = simulateAtKillRate(expectedKillRatePerSecond);
        const nextKillRatePerSecond = encounter.timeToKillSeconds && encounter.timeToKillSeconds > 0
            ? 1 / encounter.timeToKillSeconds
            : 0;
        if (nextKillRatePerSecond <= expectedKillRatePerSecond * (1 + 1e-6)) break;
        expectedKillRatePerSecond = nextKillRatePerSecond;
    }
    return expectedKillRatePerSecond;
}

export async function estimateGalvanizedPerStatusKillRateAsync(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    targetFaction: string,
    targetProfileOverride: TargetProfileOverride | undefined,
    conditionalState: ConditionalState,
    externalStatusTypeCount: number,
    externalStatusTypes: readonly ExternalStatusType[],
    statusImmuneTypes?: Iterable<StatusDamageType>,
    isCancelled?: () => boolean,
    priority: EncounterPriority = "preview",
    deadlineOptions?: { deadlineAtMs?: number; createDeadlineError?: () => Error },
): Promise<number | undefined> {
    const hasGalvanizedPerStatusKillEffect = effects.some((effect) =>
        effect?.conditionalEffects?.some((conditional) =>
            conditional.trigger === "onKill" && (conditional.stats.directDamagePerStatusBonus ?? 0) > 0,
        ) === true,
    );
    if (
        !hasGalvanizedPerStatusKillEffect ||
        weapon.selectedAttackIsAreaDamage === true ||
        conditionalState.mode !== "realistic"
    ) return undefined;
    if (weapon.selectedAttackAutoSpoolTimingLimitation) return 0;

    const targetAssumptions = getTargetProfileAssumptions(targetFaction, targetProfileOverride);
    if (
        targetAssumptions.overguard > 0 &&
        effects.some((effect) => (effect?.sentientIncisionDamageBonus ?? 0) > 0)
    ) return 0;
    const effectiveStatusImmunities = statusImmuneTypes ?? targetAssumptions.statusImmuneTypes;
    const finiteConditionalState = withoutBurstOnlyConditionalAssumptions(conditionalState) ?? conditionalState;
    const deadlineAtMs = deadlineOptions?.deadlineAtMs;
    const makeDeadlineError = () => deadlineOptions?.createDeadlineError?.() ?? new Error("Encounter simulation timed out.");
    const yieldFrame = () =>
        new Promise<void>((resolve, reject) => {
            if (deadlineAtMs !== undefined && Date.now() >= deadlineAtMs) {
                reject(makeDeadlineError());
                return;
            }
            if (typeof requestAnimationFrame !== "function") {
                setTimeout(() => {
                    if (deadlineAtMs !== undefined && Date.now() >= deadlineAtMs) reject(makeDeadlineError());
                    else resolve();
                }, 0);
                return;
            }
            if (deadlineAtMs === undefined) {
                requestAnimationFrame(() => setTimeout(resolve, 0));
                return;
            }
            let settleTimer: ReturnType<typeof setTimeout> | undefined;
            const frame = requestAnimationFrame(() => {
                settleTimer = setTimeout(() => {
                    clearTimeout(deadlineTimer);
                    if (Date.now() >= deadlineAtMs) reject(makeDeadlineError());
                    else resolve();
                }, 0);
            });
            const deadlineTimer = setTimeout(() => {
                if (settleTimer === undefined) {
                    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
                } else {
                    clearTimeout(settleTimer);
                }
                reject(makeDeadlineError());
            }, Math.max(0, deadlineAtMs - Date.now()));
        });
    const simulateAtKillRateAsync = (killRate: number) => {
        const metrics = calculateBuildForExpectedEncounter(weapon, effects, targetFaction, {
            conditionalState: finiteConditionalState,
            targetHasOverguard: targetAssumptions.overguard > 0,
            statusImmuneTypes: effectiveStatusImmunities,
            statusStackCaps: targetProfileOverride?.statusStackCaps ?? targetAssumptions.statusStackCaps,
            hitLocation: getTargetHitLocationProfile(targetFaction, targetProfileOverride),
            targetStatusState: "initial",
            expectedKillRatePerSecond: killRate,
        });
        return simulateExpectedWeaponEncounterAsync(buildBuilderTargetEncounterInput(weapon, metrics.modded, {
            targetAssumptions,
            targetFaction,
            targetProfileOverride,
            statusImmuneTypes: effectiveStatusImmunities,
            externalStatusTypeCount,
            externalStatusTypes,
            conditionalState: finiteConditionalState,
        }), priority, deadlineOptions);
    };

    await yieldFrame();
    if (isCancelled?.()) return undefined;
    const noGalvanizedStacksEncounter = await simulateAtKillRateAsync(0);
    if (isCancelled?.()) return undefined;
    let expectedKillRatePerSecond = noGalvanizedStacksEncounter.timeToKillSeconds &&
        noGalvanizedStacksEncounter.timeToKillSeconds > 0
        ? 1 / noGalvanizedStacksEncounter.timeToKillSeconds
        : 0;
    for (let iteration = 0; iteration < 3 && expectedKillRatePerSecond > 0; iteration++) {
        const encounter = await simulateAtKillRateAsync(expectedKillRatePerSecond);
        if (isCancelled?.()) return undefined;
        const nextKillRatePerSecond = encounter.timeToKillSeconds && encounter.timeToKillSeconds > 0
            ? 1 / encounter.timeToKillSeconds
            : 0;
        if (nextKillRatePerSecond <= expectedKillRatePerSecond * (1 + 1e-6)) break;
        expectedKillRatePerSecond = nextKillRatePerSecond;
    }
    return expectedKillRatePerSecond;
}
const BUILD_MATH_PRIMARY_ELEMENTS = ["heat", "cold", "electricity", "toxin"] as const;
const BUILD_MATH_COMBINED_ELEMENTS: Record<string, string> = {
    "cold+electricity": "magnetic",
    "electricity+cold": "magnetic",
    "heat+cold": "blast",
    "cold+heat": "blast",
    "heat+electricity": "radiation",
    "electricity+heat": "radiation",
    "heat+toxin": "gas",
    "toxin+heat": "gas",
    "cold+toxin": "viral",
    "toxin+cold": "viral",
    "electricity+toxin": "corrosive",
    "toxin+electricity": "corrosive",
};

export function roundQuantizedValue(value: number, quantum: number) {
    if (quantum <= 0) return value;
    return Math.round(value / quantum) * quantum;
}

export function buildCombinedRawBreakdown(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
) {
    const totals = sumEffects(effects);
    const baseDamage = weapon.damage.total;
    const moddedBaseDamage = baseDamage * (1 + totals.damageBonus);
    const physicalDamageConversion = effects.find((effect) => effect?.physicalDamageConversion)?.physicalDamageConversion;
    const elementalDamageConversion = effects.find((effect) => effect?.elementalDamageConversion)?.elementalDamageConversion;
    const basePhysicalDamage = weapon.damage.impact + weapon.damage.puncture + weapon.damage.slash;
    const physicalBaseByType = physicalDamageConversion
        ? {
            impact: physicalDamageConversion === "impact" ? basePhysicalDamage : 0,
            puncture: physicalDamageConversion === "puncture" ? basePhysicalDamage : 0,
            slash: physicalDamageConversion === "slash" ? basePhysicalDamage : 0,
        }
        : {
            impact: weapon.damage.impact,
            puncture: weapon.damage.puncture,
            slash: weapon.damage.slash,
        };
    const physicalRaw = {
        impact: physicalBaseByType.impact * (1 + totals.impactBonus) * (1 + totals.damageBonus),
        puncture: physicalBaseByType.puncture * (1 + totals.punctureBonus) * (1 + totals.damageBonus),
        slash: physicalBaseByType.slash * (1 + totals.slashBonus) * (1 + totals.damageBonus),
    };
    const queue: Array<{ type: string; value: number; order: number }> = [];
    effects.forEach((effect, index) => {
        if (!effect) return;
        for (const [entryIndex, key] of BUILD_MATH_PRIMARY_ELEMENTS.entries()) {
            const bonus = effect[`${key}Bonus` as const];
            if (bonus) queue.push({ type: elementalDamageConversion ?? key, value: baseDamage * bonus * (1 + totals.damageBonus), order: (index * 10) + entryIndex });
        }
    });
    let order = effects.length * 10;
    for (const key of ["magnetic", "radiation", "viral", "corrosive", "gas", "blast", "void", "tau", "true"] as const) {
        const bonus = totals[`${key}Bonus` as const];
        if (bonus) queue.push({ type: key, value: baseDamage * bonus * (1 + totals.damageBonus), order: order++ });
    }

    const merged = new Map<string, { value: number; order: number }>();
    for (const entry of queue) {
        const existing = merged.get(entry.type);
        if (existing) {
            existing.value += entry.value;
            existing.order = Math.min(existing.order, entry.order);
        } else {
            merged.set(entry.type, { value: entry.value, order: entry.order });
        }
    }

    const ordered = [...merged.entries()]
        .map(([type, meta]) => ({ type, value: meta.value, order: meta.order }))
        .sort((a, b) => a.order - b.order);

    const combined: Record<string, number> = {
        impact: physicalRaw.impact,
        puncture: physicalRaw.puncture,
        slash: physicalRaw.slash,
        heat: 0,
        cold: 0,
        electricity: 0,
        toxin: 0,
        blast: 0,
        radiation: 0,
        gas: 0,
        magnetic: 0,
        viral: 0,
        corrosive: 0,
        void: 0,
        tau: 0,
        true: 0,
    };

    let index = 0;
    while (index < ordered.length) {
        const current = ordered[index];
        const next = ordered[index + 1];
        if (next) {
            const combo = BUILD_MATH_COMBINED_ELEMENTS[`${current.type}+${next.type}`];
            if (combo) {
                combined[combo] += current.value + next.value;
                index += 2;
                continue;
            }
        }
        combined[current.type] += current.value;
        index += 1;
    }

    return { moddedBaseDamage, physicalRaw, orderedElementQueue: ordered, combined };
}

export function capitalizeDamageType(value: string) {
    return value ? value[0].toUpperCase() + value.slice(1) : value;
}

export function formatSourceList(values: string[]) {
    const unique = [...new Set(values.filter(Boolean))];
    if (unique.length === 0) return "this build";
    if (unique.length === 1) return unique[0];
    if (unique.length === 2) return `${unique[0]} and ${unique[1]}`;
    return `${unique.slice(0, -1).join(", ")}, and ${unique[unique.length - 1]}`;
}

export function sanitizeDamageSourceLabel(value: string) {
    return value
        .replace(/\s*\(slot \d+\)$/i, "")
        .replace(/\s*\(exilus\)$/i, "")
        .replace(/\s*\(arcane\)$/i, "")
        .replace(/\s*\(stance\)$/i, "")
        .replace(/\s*\(built-in\)$/i, "");
}

export function buildDamageTypeSourceDescriptions(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    sourceLabels: string[],
) {
    const totals = sumEffects(effects);
    const baseDamage = weapon.damage.total;
    const descriptions: Record<string, string> = {};
    const primaryEntries: Array<{ type: string; value: number; order: number; sources: string[] }> = [];

    effects.forEach((effect, index) => {
        if (!effect) return;
        const sourceLabel = sanitizeDamageSourceLabel(sourceLabels[index] ?? "this build");
        const elementalDamageConversion = effects.find((entry) => entry?.elementalDamageConversion)?.elementalDamageConversion;
        for (const [entryIndex, key] of BUILD_MATH_PRIMARY_ELEMENTS.entries()) {
            const bonus = effect[`${key}Bonus` as const];
            if (bonus) {
                primaryEntries.push({
                    type: elementalDamageConversion ?? key,
                    value: baseDamage * bonus * (1 + totals.damageBonus),
                    order: (index * 10) + entryIndex,
                    sources: [sourceLabel],
                });
            }
        }
        for (const key of ["magnetic", "radiation", "viral", "corrosive", "gas", "blast", "void", "tau", "true"] as const) {
            const bonus = effect[`${key}Bonus` as const];
            if (!bonus) continue;
            descriptions[key] = `${capitalizeDamageType(key)} is added directly by ${sourceLabel}.`;
        }
    });

    const collapsed = [...primaryEntries.reduce((map, entry) => {
        const existing = map.get(entry.type);
        if (existing) {
            existing.value += entry.value;
            existing.order = Math.min(existing.order, entry.order);
            existing.sources.push(...entry.sources);
        } else {
            map.set(entry.type, { ...entry, sources: [...entry.sources] });
        }
        return map;
    }, new Map<string, { type: string; value: number; order: number; sources: string[] }>()).values()].sort((a, b) => a.order - b.order);

    let index = 0;
    while (index < collapsed.length) {
        const current = collapsed[index];
        const next = collapsed[index + 1];
        if (next) {
            const combo = BUILD_MATH_COMBINED_ELEMENTS[`${current.type}+${next.type}`];
            if (combo) {
                descriptions[combo] = `${capitalizeDamageType(combo)} comes from ${capitalizeDamageType(current.type)} provided by ${formatSourceList(current.sources)} combining with ${capitalizeDamageType(next.type)} provided by ${formatSourceList(next.sources)}.`;
                index += 2;
                continue;
            }
        }
        descriptions[current.type] = `${capitalizeDamageType(current.type)} is provided by ${formatSourceList(current.sources)}.`;
        index += 1;
    }

    const physicalDamageConversion = effects.find((effect) => effect?.physicalDamageConversion)?.physicalDamageConversion;
    if (physicalDamageConversion) {
        const conversionSourceIndex = effects.findIndex((effect) => Boolean(effect?.physicalDamageConversion));
        const conversionSource = sanitizeDamageSourceLabel(sourceLabels[conversionSourceIndex] ?? "the Conditioning mod");
        descriptions[physicalDamageConversion] = `Base Impact, Puncture, and Slash damage is converted to ${capitalizeDamageType(physicalDamageConversion)} by ${conversionSource}; elemental damage is unchanged.`;
    } else {
        for (const key of ["impact", "puncture", "slash"] as const) {
            if (weapon.damage[key] > 0) descriptions[key] = `${capitalizeDamageType(key)} comes from the weapon's base physical damage.`;
        }
    }

    const elementalDamageConversion = effects.find((effect) => effect?.elementalDamageConversion)?.elementalDamageConversion;
    if (elementalDamageConversion) {
        const conversionSourceIndex = effects.findIndex((effect) => Boolean(effect?.elementalDamageConversion));
        const conversionSource = sanitizeDamageSourceLabel(sourceLabels[conversionSourceIndex] ?? "the Claws conversion mod");
        descriptions[elementalDamageConversion] = `Primary elemental damage is converted to ${capitalizeDamageType(elementalDamageConversion)} by ${conversionSource}; secondary elemental damage remains separate.`;
    }

    return descriptions;
}

export function buildMathBreakdown(
    weapon: WeaponEntry,
    effects: (ModEffect | null)[],
    targetFaction = "",
    conditionalState: ConditionalState = DEFAULT_CONDITIONAL_STATE,
    targetProfileOverride?: TargetProfileOverride,
    meleeDpsInputs?: MeleeDpsInputState | null,
    expectedKillRatePerSecond?: number,
    statusImmuneTypes?: Iterable<StatusDamageType>,
): BuildMathBreakdown {
    const totals = sumEffects(effects);
    const hasSuppressedPerStatusDirectHitBonus = weapon.selectedAttackIsAreaDamage === true && (
        effects.some((effect) => effect != null && (
            (effect.directDamagePerStatusBonus ?? 0) > 0 ||
            effect.conditionalEffects?.some((conditional) =>
                (conditional.stats.directDamagePerStatusBonus ?? 0) > 0,
            ) === true
        )) || (weapon.intrinsicDamagePerStatusBonus ?? 0) > 0
    );
    const result = calculateBuild(weapon, effects, targetFaction, {
        conditionalState,
        isEximusTarget: targetProfileOverride?.isEximusTarget,
        targetHasOverguard: getTargetProfileAssumptions(targetFaction, targetProfileOverride).overguard > 0,
        statusImmuneTypes: statusImmuneTypes ?? targetProfileOverride?.statusImmuneTypes,
        statusStackCaps: targetProfileOverride?.statusStackCaps,
        hitLocation: getTargetHitLocationProfile(targetFaction, targetProfileOverride),
        includeTimedConditionalHitStackDetails: true,
        ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
    });
    const stats = result.modded;
    const finiteConditionalState = withoutBurstOnlyConditionalAssumptions(conditionalState) ?? conditionalState;
    const finiteResult = hasBurstOnlyConditionalAssumption(conditionalState)
        ? calculateBuild(weapon, effects, targetFaction, {
            conditionalState: finiteConditionalState,
            isEximusTarget: targetProfileOverride?.isEximusTarget,
            targetHasOverguard: getTargetProfileAssumptions(targetFaction, targetProfileOverride).overguard > 0,
            statusImmuneTypes: statusImmuneTypes ?? targetProfileOverride?.statusImmuneTypes,
            statusStackCaps: targetProfileOverride?.statusStackCaps,
            hitLocation: getTargetHitLocationProfile(targetFaction, targetProfileOverride),
            includeTimedConditionalHitStackDetails: true,
            ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
        })
        : result;
    const finiteStats = finiteResult.modded;
    const meleeDpsBaseline = usesMeleeDamageModel(weapon.category) &&
        meleeDpsInputs != null
        ? calculateBuild(weapon, effects, targetFaction, {
            conditionalState: { mode: "initial" },
            isEximusTarget: targetProfileOverride?.isEximusTarget,
            targetHasOverguard: getTargetProfileAssumptions(targetFaction, targetProfileOverride).overguard > 0,
            statusImmuneTypes: statusImmuneTypes ?? targetProfileOverride?.statusImmuneTypes,
            statusStackCaps: targetProfileOverride?.statusStackCaps,
            hitLocation: getTargetHitLocationProfile(targetFaction, targetProfileOverride),
            targetStatusState: "initial",
        }).modded
        : null;
    const meleeAverageDps = meleeDpsBaseline && meleeDpsInputs
        ? calculateMeleeAverageDps(meleeDpsBaseline, {
            totalDamageMultiplier: meleeDpsInputs.totalDamageMultiplier,
            totalSlashProcMultiplier: meleeDpsInputs.totalSlashProcMultiplier,
            baseComboLengthSeconds: meleeDpsInputs.baseComboLengthSeconds,
        })
        : null;
    const ignoresReloadAndMagazine = !!weapon.isExalted || !!weapon.selectedAttackIsIncarnon;
    const baseDamage = weapon.damage.total;
    const baseDamageMultiplier = 1 + stats.totalDamageBonus;
    const conditionOverloadDamageBracket = 1 + stats.totalDamageBonus +
        (stats.conditionOverloadApplies
            ? stats.conditionOverloadDamagePerStatusBonus * stats.conditionOverloadStatusTypes
            : 0);
    const moddedBaseDamageBeforeConditionOverload = baseDamage * baseDamageMultiplier;
    const moddedBaseDamage = moddedBaseDamageBeforeConditionOverload * stats.conditionOverloadDamageMultiplier;
    const selectedAttackDamageMultiplier = stats.slamAttackDamageMultiplier * stats.meleeAttackComboDamageMultiplier;
    const moddedBaseDamageForQuantization = moddedBaseDamage * selectedAttackDamageMultiplier;
    const quantScale = (moddedBaseDamageForQuantization / 32) * (stats.directDamagePerStatusMultiplier || 1);
    const fireRateBonus = usesMeleeDamageModel(weapon.category) ? totals.attackSpeedBonus : totals.fireRateBonus;
    const chargeRateBonus = usesMeleeDamageModel(weapon.category) ? 0 : totals.chargeRateBonus;
    const attackDamageEquivalent = stats.damageWeightedMultishot + stats.singleProjectileDamageBonus;
    const quantizedShotDamage = stats.totalDamage * attackDamageEquivalent;
    const avgHitMultiplier = quantizedShotDamage > 0 ? stats.averageShotDamage / quantizedShotDamage : 1;
    const hasConditionalBonuses = effects.some(effect => (effect?.conditionalEffects?.length ?? 0) > 0);
    const damageUnit = actionUnitLabel(weapon.category);
    const avgDamageLabel = averageDamageLabel(weapon.category);
    const rateLabel = actionRateLabel(weapon.category);
    const conditionalEntries = effects.flatMap((effect) => effect?.conditionalEffects ?? []);
    let timedStackTraceIndex = 0;
    const unconditionalEffects = effects.map((effect) => effect ? { ...effect, conditionalEffects: [] } : effect);
    const baselineConditionalStats = calculateBuild(weapon, unconditionalEffects, targetFaction, {
        conditionalState,
        targetHasOverguard: getTargetProfileAssumptions(targetFaction, targetProfileOverride).overguard > 0,
    }).modded;
    const baselineRateForConditionals = baselineConditionalStats.fireRate;
    const baseMagazineForConditionals = baselineConditionalStats.magazineSize;
    const qualifyingHitGroupProbability = estimateNonCriticalNoStatusHitGroupProbability(
        stats.critChance,
        stats.statusChance,
        stats.multishot,
    );
    const rawBreakdown = buildCombinedRawBreakdown(weapon, effects);
    const nonZeroRawEntries = Object.entries(stats.rawDamageBreakdown).filter(([, value]) => value > 0);
    const quantizedLines = nonZeroRawEntries.map(([type, rawValue]) => {
        const ratio = quantScale > 0 ? rawValue / quantScale : 0;
        const roundedUnits = Math.round(ratio);
        const quantized = roundQuantizedValue(rawValue, quantScale);
        return `${type}: raw ${fmt(rawValue, 5)} ÷ scale ${fmt(quantScale, 5)} = ${fmt(ratio, 5)} → round ${roundedUnits} → ${fmt(quantized, 5)}`;
    });
    const procLines = Object.entries(stats.procChanceByType)
        .filter(([, value]) => (value ?? 0) > 0)
        .map(([type, value]) => {
            const damageValue = stats.damageBreakdown[type as keyof typeof stats.damageBreakdown] ?? 0;
            const share = stats.totalDamage > 0 ? damageValue / stats.totalDamage : 0;
            return `${type}: quantized damage ${fmt(damageValue, 5)} ÷ total ${fmt(stats.totalDamage, 5)} = ${fmt(share, 5)} → proc weight ${fmt((value ?? 0) * 100, 3)}%`;
        });
    const dotTypeLines = Object.entries(finiteStats.dotDamagePerShotByType)
        .filter(([, value]) => (value ?? 0) > 0)
        .map(([type, value]) => `${type}: DoT per ${damageUnit} ${fmt(value ?? 0, 5)} | DoT DPS ${fmt(finiteStats.dotDpsByType[type as keyof typeof finiteStats.dotDpsByType] ?? 0, 5)}`);
    const effectiveHeadshotRate = stats.hitLocation.canHeadshot === false
        ? 0
        : Math.max(0, Math.min(1, stats.hitLocation.headshotRate ?? 0));
    const hitLocationLines = [
        `Wiki hit-location profile = ${fmt(effectiveHeadshotRate * 100, 2)}% assumed headshots; body factor ${fmt(Math.max(0, 1 + (stats.hitLocation.bodyshotDamageBonus ?? 0)), 5)}, head location ${fmt(stats.hitLocation.headshotMultiplier ?? 1, 5)} × (1 + headshot bonus ${fmt(stats.headshotMultiplierBonus, 5)}) = ${fmt((stats.hitLocation.headshotMultiplier ?? 1) * Math.max(0, 1 + stats.headshotMultiplierBonus), 5)}, critical-headshot factor ${fmt(stats.hitLocation.criticalHeadshotMultiplier ?? 2, 5)}. Area/radial and non-firearm attacks use 0% headshots.`,
        ...(stats.deadlyManeuversHeadshotCritChanceBonus > 0
            ? [`Deadly Maneuvers Burst snapshot = ${stats.deadlyManeuversShotsRemaining} buffed shot(s) remain; rank bonus +${fmt(stats.deadlyManeuversHeadshotCritChanceBonus * 100, 0)}% applies multiplicatively after other bonuses (×${fmt(1 + stats.deadlyManeuversHeadshotCritChanceBonus, 0)}) to headshot Critical Chance. The next two shots are averaged at the configured ${fmt(effectiveHeadshotRate * 100, 2)}% headshot share. Dodge and shot history are not modeled. Wiki: https://wiki.warframe.com/w/Deadly_Maneuvers`]
            : []),
        ...(stats.criticalPrecisionCritChanceBonus > 0
            ? [`Critical Precision Burst snapshot = ${stats.criticalPrecisionHeadshotProjectiles} prior headshot projectiles × +${fmt(totals.criticalPrecisionCritChancePerHeadshot * 100, 1)}% base Critical Chance per projectile, capped at +500% = +${fmt(stats.criticalPrecisionCritChanceBonus * 100, 1)}% base Critical Chance. It adds to similar base Critical Chance mods. Missed-burst decay and shot history are not modeled. Wiki: https://wiki.warframe.com/w/Critical_Precision`]
            : []),
        ...(stats.unseenDreadCritDamageBonus > 0
            ? [`Unseen Dread Burst snapshot = Dread is invisible; +${fmt(totals.unseenDreadCritDamageBonus * 100, 0)}% Critical Damage. The three-enemy trigger and five-second duration/history are not modeled. Area coverage, finite TTK, and 5s DPS exclude this snapshot. Wiki: https://wiki.warframe.com/w/Unseen_Dread`]
            : []),
        ...(stats.criticalMutationBonus > 0
            ? [`Critical Mutation Burst snapshot = ${stats.criticalMutationPriorKills} prior kills × +${fmt(totals.criticalMutationCritChanceAndDamagePerKill * 100, 0)}% per kill, capped at +300% = +${fmt(stats.criticalMutationBonus * 100, 0)}% to base Critical Chance and Critical Damage. Stack changes, including reduction after a grenade hits fewer than three enemies, are not modeled; reload grenade rows, finite TTK, 5s DPS, and non-Burst objectives exclude this snapshot. Wiki: https://wiki.warframe.com/w/Critical_Mutation`]
            : []),
        `Status DoT seeds inherit the inducing hit's headshot multiplier; Meticulous Aim's bodyshot penalty is squared for Slash, Heat, Toxin, and Blast. Weak-point-only damage/critical bonuses remain unmodeled. Sources: https://wiki.warframe.com/w/Enemy_Body_Parts · https://wiki.warframe.com/w/Critical_Multiplier · https://wiki.warframe.com/w/Meticulous_Aim`,
    ];
    const nightwatchNapalmLines = stats.nightwatchNapalm ? [
        `Nightwatch Napalm: ${fmt(stats.nightwatchNapalm.directDamagePerProjectilePerTick, 5)} direct Heat damage per overlapping blaze tick × 6 ticks per ${damageUnit}; the first tick is immediate. Each tick rolls the Wiki's fixed ${(stats.nightwatchNapalm.heatProcChancePerTick * 100).toFixed(0)}% Heat proc chance independently of weapon Status Chance. Heat status lasts ${fmt(stats.nightwatchNapalm.heatStatusDurationSeconds, 3)}s after duration modifiers.`,
        `Napalm DPS = ${fmt(stats.nightwatchNapalm.directDamagePerSecond, 5)} direct tick damage/s + ${fmt(stats.nightwatchNapalm.heatStatusDamagePerSecond, 5)} steady-state Heat status damage/s. Assumes a stationary single target receives every blaze tick; spatial exposure, other on-tick effects (including Toxic Lash and Xata's Whisper), and crowd coverage are not modeled. Data: https://wiki.warframe.com/w/Nightwatch_Napalm`,
    ] : [];
    const attachedAttackDamageLines = stats.attachedAttackDamageSequence ? (() => {
        const { rule } = stats.attachedAttackDamageSequence;
        const eventTiming = rule.tickCount === 1
            ? `one linked component event at +${fmt(rule.firstTickDelaySeconds, 3)}s`
            : `${fmt(rule.tickCount, 0)} linked damage ticks at ${fmt(rule.tickIntervalSeconds, 3)}s intervals, first at +${fmt(rule.firstTickDelaySeconds, 3)}s`;
        const targetScope = rule.attachedToDirectTarget
            ? "The linked component also affects the directly struck target"
            : "The linked component does not affect the directly struck target";
        const stacking = rule.stacks ? "Linked events from separate attacks stack." : "Linked events from separate attacks do not stack.";
        const linkedStatusLine = stats.attachedAttackDamageSequence.profile.statusChance !== undefined
            ? `Linked ${rule.componentAttackName} Status Chance = ${fmt(stats.attachedAttackDamageSequence.profile.statusChance * 100, 3)}% per projectile; ${fmt(stats.attachedAttackDamageSequence.profile.statusRollsPerAttack, 3)} expected ordinary status rolls per event after multishot and component-specific modifiers.`
            : null;
        return [
            `${rule.componentAttackName} is linked to each direct hit: ${eventTiming}. ${targetScope}. ${stacking}`,
            ...(linkedStatusLine ? [linkedStatusLine] : []),
            `Finite scoring follows this linked sequence on one target. It excludes area coverage on other targets, environmental impacts away from the struck target, movement, and multi-target overlap. Source: ${rule.sourceUrl}${rule.tickCount > 1 ? " · https://wiki.warframe.com/w/Damage_over_Time#Weapons" : ""}`,
        ];
    })() : [];
    const damageRampLines = weapon.selectedAttackDamageRamp ? [
        `Verified attack ramp: ${fmt(weapon.selectedAttackDamageRamp.minimumDamageMultiplier * 100, 1)}% → 100% over ${fmt(weapon.selectedAttackDamageRamp.rampToFullSeconds, 3)}s; decay begins after ${fmt(weapon.selectedAttackDamageRamp.idleBeforeDecaySeconds, 3)}s idle and reaches minimum over ${fmt(weapon.selectedAttackDamageRamp.decayToMinimumSeconds, 3)}s.`,
        `Fresh-magazine average ramp multiplier = ${fmt(stats.freshMagazineDamageMultiplier, 6)}; steady repeating-cycle multiplier = ${fmt(stats.sustainedDamageMultiplier, 6)}. Ramp scales direct damage. Per-attack DoT/Blast seed scaling is a model assumption because the Wiki does not specify seed inheritance separately; status chance and proc weights stay unchanged.`,
    ] : [];
    const conditionalLines = conditionalEntries.map((conditional, index) => {
        const timedStackModel = conditional.trigger === "onNonCriticalNoStatusHit"
            ? stats.timedConditionalDamageStacks[timedStackTraceIndex++]
            : undefined;
        const conditionalQualifyingGroupProbability = timedStackModel?.qualifyingHitGroupProbability ?? qualifyingHitGroupProbability;
        const killStackContext = conditional.trigger === "onKill" &&
            (conditional.stats.directDamagePerStatusBonus ?? 0) > 0 &&
            Number.isFinite(expectedKillRatePerSecond)
            ? { expectedKillRatePerSecond }
            : undefined;
        const triggerContext = {
            headshotHitRate: stats.hitLocation.canHeadshot === false ? 0 : stats.hitLocation.headshotRate ?? 0,
            isEximusTarget: targetProfileOverride?.isEximusTarget === true,
            ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
            ...(killStackContext ?? {}),
        };
        const uptime = estimateConditionalUptime(
            conditional,
            baselineRateForConditionals,
            baseMagazineForConditionals,
            conditionalState,
            triggerContext,
        );
        const stackFactor = estimateConditionalStackFactor(
            conditional,
            baselineRateForConditionals,
            baseMagazineForConditionals,
            conditionalState,
            {
                ...triggerContext,
                qualifyingHitGroupProbability: conditionalQualifyingGroupProbability,
                qualifyingHitRatePerSecond: stats.fireRate * conditionalQualifyingGroupProbability,
            },
        );
        const combinedFactor = uptime * stackFactor;
        const statsApplied = Object.entries(conditional.stats)
            .filter(([, value]) => typeof value === "number" && value !== 0)
            .map(([key, value]) => `${key} ${fmt((value as number) * 100, 2)}%`)
            .join(", ");
        const triggerLabel = conditional.trigger.replace(/([A-Z])/g, " $1").toLowerCase();
        const targetStatusModel = conditional.requiredTargetStatusType
            ? ` target status ${conditional.requiredTargetStatusType} is ${uptime > 0 ? "assumed active for this scenario" : "not active in this scenario"}; its duration and renewal are not simulated.`
            : "";
        const eximusTargetModel = conditional.requiresEximusTarget
            ? ` requires an Eximus target (currently ${triggerContext.isEximusTarget ? "selected" : "not selected"}); weak-point-only triggers are not included. Source: https://wiki.warframe.com/w/Eximus_Advantage.`
            : "";
        const triggerModel = conditional.trigger === "onNonCriticalNoStatusHit"
            ? ` qualifying group chance ${fmt(conditionalQualifyingGroupProbability * 100, 5)}% from ${fmt(stats.critChance * 100, 2)}% crit, ${fmt(stats.statusChance * 100, 2)}% status, and ${fmt(stats.multishot, 3)} multishot; the steady-state estimate uses Poisson arrivals at ${fmt(stats.fireRate * conditionalQualifyingGroupProbability, 5)}/s and one-stack decay per full duration without a trigger. The finite encounter starts at ${timedStackModel?.initialStacks ?? 0} stacks and advances one qualifying attack group at a time. The model treats crit/status rolls as independent per projectile and averages fractional multishot as one extra-projectile chance. Target status immunities and forced weapon procs are applied; DoT ticks and externally applied statuses are excluded.`
            : "";
        const killCadenceModel = killStackContext
            ? ` identical-target kill interval ${expectedKillRatePerSecond! > 0 ? fmt(1 / expectedKillRatePerSecond!, 3) + "s" : "no modeled kills"}; the Wiki timeout removes one stack and resets its timer. The estimate uses a deterministic repeating-target cycle; it does not simulate per-enemy carryover or unrelated kill sources.`
            : "";
        const headshotTriggerModel = (conditional.minimumHeadshotPellets ?? 1) > 1
            ? ` requires at least ${conditional.minimumHeadshotPellets} headshot pellets; the configured headshot share is per direct hit and does not estimate pellet overlap. Realistic leaves it inactive. Custom/Fully Stacked assumes the buff is active in this scenario; its ${fmt(conditional.durationSeconds, 2)}s expiry and refresh timing are not simulated.`
            : conditional.trigger === "onHeadshot" || conditional.trigger === "onHeadshotKill"
                ? ` Wiki headshot-trigger estimate uses the configured ${(triggerContext.headshotHitRate * 100).toFixed(1)}% share of direct hits; ${conditional.trigger === "onHeadshot" ? "hit refreshes use Poisson arrivals over the listed duration" : Number.isFinite(expectedKillRatePerSecond) ? `expected kills at ${fmt(expectedKillRatePerSecond ?? 0, 4)}/s` : "headshot-kill uptime uses the documented 35% baseline scaled by headshot share"}.`
                : "";
        return `Conditional ${index + 1}: trigger ${triggerLabel}, duration ${fmt(conditional.durationSeconds, 2)}s, max stacks ${conditional.maxStacks}, aiming ${conditional.requiresAiming ? "yes" : "no"}, uptime ${fmt(uptime, 4)}, stack factor ${fmt(stackFactor, 4)}, combined factor ${fmt(combinedFactor, 4)}, stats [${statsApplied || "none"}]${targetStatusModel}${eximusTargetModel}${triggerModel}${killCadenceModel}${headshotTriggerModel}`;
    });
    if (conditionalEntries.some((conditional) => conditional.trigger === "onOcucorTendrilKill")) {
        const ocucorTendrilCondition = conditionalEntries.find((conditional) => conditional.trigger === "onOcucorTendrilKill")!;
        const modeledTendrils = estimateConditionalUptime(
            ocucorTendrilCondition,
            baselineRateForConditionals,
            baseMagazineForConditionals,
            conditionalState,
        ) * estimateConditionalStackFactor(
            ocucorTendrilCondition,
            baselineRateForConditionals,
            baseMagazineForConditionals,
            conditionalState,
        );
        conditionalLines.push(
            "Sentient Surge stack assumption = " + fmt(modeledTendrils, 2) +
            " active tendrils; Realistic uses the disclosed 70%-of-four heuristic. Wiki tendrils reset on reload or an empty magazine, but kill cadence/reset timing are not simulated; the finite encounter holds the selected stack estimate constant.",
        );
    }
    const selectedSpringLoadedBroadheadBonus = effects.reduce(
        (sum, effect) => sum + (effect?.springLoadedBroadheadDamageBonus ?? 0),
        0,
    );
    if (selectedSpringLoadedBroadheadBonus > 0) {
        const threshold = stats.singleProjectileDamageMinDistanceMeters;
        const targetDistance = Number.isFinite(conditionalState.targetDistanceMeters)
            ? conditionalState.targetDistanceMeters ?? null
            : null;
        const rangeState = targetDistance !== null
            ? fmt(targetDistance, 2) + "m " +
                (targetDistance > threshold ? "exceeds" : "does not exceed") +
                " the " + fmt(threshold, 2) + "m rank threshold"
            : "target distance is unset";
        conditionalLines.push(
            "Spring-Loaded Broadhead = +" + fmt(selectedSpringLoadedBroadheadBonus * 100, 2) +
            "% on one hit when the target is over " + fmt(threshold, 2) +
            "m away; " + rangeState + ", so the bonus is " +
            (stats.singleProjectileDamageBonus > 0 ? "active" : "inactive") +
            ". Direct damage and proc seeds receive the one-projectile share; DoT ticks do not apply the bonus a second time.",
        );
    }
    const rangeAdvantageCondition = conditionalEntries.find((conditional) =>
        conditional.trigger === "whileNoEnemyWithinRange",
    );
    if (rangeAdvantageCondition) {
        const targetDistance = Number.isFinite(conditionalState.targetDistanceMeters)
            ? conditionalState.targetDistanceMeters ?? null
            : null;
        const minimumDistance = rangeAdvantageCondition.minimumTargetDistanceMeters ?? 0;
        const active = estimateConditionalUptime(
            rangeAdvantageCondition,
            baselineRateForConditionals,
            baseMagazineForConditionals,
            conditionalState,
        ) > 0;
        conditionalLines.push(
            `Range Advantage = +${fmt((rangeAdvantageCondition.stats.damageBonus ?? 0) * 100, 2)}% additive Damage when no modeled enemy is within ${fmt(minimumDistance, 2)}m; target distance ${targetDistance === null ? "is unset" : `${fmt(targetDistance, 2)}m ${targetDistance > minimumDistance ? "exceeds" : "does not exceed"} the threshold`}, so the bonus is ${active ? "active" : "inactive"}. This single-target scenario does not account for unmodeled nearby enemies. Wiki: https://wiki.warframe.com/w/Range_Advantage`,
        );
    }
    const protonSnapCondition = conditionalEntries.find((conditional) =>
        conditional.trigger === "whileWallLatched" && (conditional.stats.toxinBonus ?? 0) > 0,
    );
    if (conditionalEntries.some((conditional) => conditional.trigger === "whileWallLatched")) {
        conditionalLines.push(
            `Wall Latch state = ${conditionalState.mode === "fullyStacked" || (conditionalState.mode === "custom" && (conditionalState.externalStacks ?? 0) > 0) ? "assumed active" : "inactive"}; the planner does not infer movement uptime.`,
        );
    }
    if (protonSnapCondition) {
        conditionalLines.push(
            `Proton Snap activation = hold Wall Latch for ${fmt(protonSnapCondition.activationDelaySeconds ?? 2, 2)}s; rank duration ${fmt(protonSnapCondition.durationSeconds, 2)}s. The selected scenario's wall-latch state is held static; latch cadence and expiration are not simulated.`,
        );
    }
    const motusSetupCondition = conditionalEntries.find((conditional) => conditional.trigger === "afterJumpLanding");
    if (motusSetupCondition) {
        const active = estimateConditionalUptime(
            motusSetupCondition,
            baselineRateForConditionals,
            baseMagazineForConditionals,
            conditionalState,
        ) > 0;
        conditionalLines.push(
            `Motus Setup jump-landing buff = ${active ? "assumed active" : "inactive"}; this selected rank lasts ${fmt(motusSetupCondition.durationSeconds, 2)}s. Jump activation, expiration, and refresh timing are not simulated; an active state is held static for this calculation. Wiki: https://wiki.warframe.com/w/Motus_Setup`,
        );
    }
    const gasNeighborCounts = normalizeElectricGasNeighborCounts(
        targetProfileOverride?.nearbyEnemyCount,
        targetProfileOverride?.nearbyGasOuterEnemyCount,
    );
    const hasExplicitTargetPools = !!targetProfileOverride && [
        targetProfileOverride.health,
        targetProfileOverride.shields,
        targetProfileOverride.overguard,
        targetProfileOverride.armor,
    ].some((value) => Number.isFinite(value));
    const customTargetLines = targetProfileOverride ? [
        ...(hasExplicitTargetPools ? [`Custom current-level target pools = Health ${fmt(targetProfileOverride.health ?? 0, 0)}, Shields ${fmt(targetProfileOverride.shields ?? 0, 0)}, Overguard ${fmt(targetProfileOverride.overguard ?? 0, 0)}, Armor ${fmt(targetProfileOverride.armor ?? 0, 0)}`] : []),
        ...(targetProfileOverride.description ? [targetProfileOverride.description] : []),
        ...(hasExplicitTargetPools ? [
            `Additional same-profile enemies inside the 3m Electric/Gas radius = ${gasNeighborCounts.innerCount}`,
            `Additional Gas neighbors in the 3–6m annulus = ${gasNeighborCounts.outerCount}`,
            `Additional same-profile enemies inside Blast's 5m radial = ${Math.max(0, Math.min(20, Math.floor(targetProfileOverride.nearbyBlastEnemyCount ?? 0)))}`,
            "Optimizer scoring uses the configured 0–3m neighbor count for Electricity/Gas and applies area-uniform 3–6m Gas coverage from the steady-state cloud radius. Blast cap-radial value uses Poisson arrivals during the scaled fuse; on-death radial value uses the primary-only score to estimate kill time and expected active Blast stacks over the shorter of that time and one fuse, with cap resets folded into the stack count. It assumes same-profile defenses and exposure; direct attacks, neighbor status histories, depleted neighbor pools, and chained deaths remain outside the score.",
            `Toxin bypasses Shields = ${targetProfileOverride.toxinBypassesShields === false ? "no" : "yes"}`,
            `Enemy Shield Gate hit mode = ${targetProfileOverride.enemyShieldGateHitMode ?? "body"}`,
            `Target status immunities = ${[...(targetProfileOverride.statusImmuneTypes ?? [])].join(", ") || "none"}`,
            `Target status stack caps = ${Object.entries(targetProfileOverride.statusStackCaps ?? {}).map(([type, cap]) => `${type} ${cap}`).join(", ") || "standard"}`,
            "The optimizer uses a fast expected pool-progress score, not the finite encounter. Blast cap and on-death radial collateral use Poisson stack-arrival estimates, with the primary target's modeled kill time kept separate from collateral. Neighbor status histories, pool depletion, gates, boss attenuation, and random outcomes are not simulated in its score.",
        ] : []),
        ...(targetProfileOverride.nearbySwipeTargetCount && targetProfileOverride.nearbySwipeTargetCount > 0 ? [
            `Swipe group input = ${Math.max(0, Math.min(4, Math.floor(targetProfileOverride.nearbySwipeTargetCount)))} additional same-profile targets actually hit per strike, capped by Swipe rank; Burst/Scaling apply a 0.8 follow-through proxy. Single-target TTK and 5s Avg DPS exclude this estimate.`,
        ] : []),
        ...(targetProfileOverride.nearbyVulcanBlitzEnemyCount && targetProfileOverride.nearbyVulcanBlitzEnemyCount > 0 ? [
            `Vulcan Blitz group input = ${Math.max(0, Math.min(20, Math.floor(targetProfileOverride.nearbyVulcanBlitzEnemyCount)))} same-profile neighbors at a mean center distance of ${Math.max(0, Math.min(6, targetProfileOverride.nearbyVulcanBlitzAverageDistanceMeters ?? 0)).toFixed(1)}m. Burst treats each Normal Attack event as a fresh same-profile primary killed by the expected direct hit, then scores one rank-radius/falloff Blast; neighbor depletion and explosion kills do not chain. Targets with Shields or Overguard are excluded. Single-target TTK, Scaling, and 5s Avg DPS exclude this estimate.`,
        ] : []),
        ...(targetProfileOverride.nearbyAcidShellsEnemyCount && targetProfileOverride.nearbyAcidShellsEnemyCount > 0 ? [
            `Acid Shells group input = ${Math.max(0, Math.min(20, Math.floor(targetProfileOverride.nearbyAcidShellsEnemyCount)))} same-profile neighbors at a mean center distance of ${Math.max(0, Math.min(15, targetProfileOverride.nearbyAcidShellsAverageDistanceMeters ?? 0)).toFixed(1)}m. Burst requires the expected direct Sobek Normal Attack hit to kill a fresh health-only primary, then applies one rank-radius/falloff explosion. It uses starting target Health as the Max Health proxy, or divides Steel Path Health by 2.5; line of sight is assumed, and neighbor depletion/chained deaths are excluded. Shields/Overguard, Scaling, finite TTK, and 5s Avg DPS remain outside this estimate.`,
        ] : []),
    ] : [];
    const fireRateExplanation = (() => {
        if (stats.fireRateLocked && !/^(?:semi|semi[- ]?auto)$/i.test(weapon.trigger.trim())
            && !(weapon.trigger === "Charge" && weapon.chargeTime)) {
            const fireRateModLockNote = "An equipped Cannonade mod locks Fire Rate to the weapon's unmodified value; positive and negative Fire Rate modifiers are ignored. Wiki: https://wiki.warframe.com/w/Cannonade_Mods";
            if (/^(?:semi|semi[- ]?auto)$/i.test(weapon.trigger.trim())) {
                return [
                    fireRateModLockNote,
                    `Semi-Auto effective fire rate = min(${fmt(Math.max(0.05, weapon.fireRate), 5)}, 10/s) = ${fmt(stats.fireRate, 5)}/s. The Wiki caps Semi-Auto weapons at 10 rounds/s and this estimate assumes perfect trigger cadence: https://wiki.warframe.com/w/Fire_Rate`,
                ];
            }
            return [fireRateModLockNote, `${rateLabel} remains at its base value of ${fmt(stats.fireRate, 5)}/s.`];
        }
        if (weapon.weaponType.trim().toLowerCase() === "bow") {
            const baseChargeTime = weapon.trigger === "Charge" ? Math.max(0, weapon.chargeTime ?? 0) : 0;
            const moddedChargeTime = baseChargeTime / Math.max(0.1, 1 + fireRateBonus);
            return [
                `Modded bow charge time = ${fmt(baseChargeTime, 5)} ÷ (1 + ${fmt(fireRateBonus * 100, 3)}%) = ${fmt(moddedChargeTime, 5)}s`,
                ignoresReloadAndMagazine
                    ? `Effective bow rate = 1 ÷ modded charge time (reload ignored) = ${fmt(stats.fireRate, 5)}/s`
                    : `Effective bow rate = 1 ÷ (modded charge time ${fmt(moddedChargeTime, 5)}s + modded reload ${fmt(stats.reloadTime, 5)}s) = ${fmt(stats.fireRate, 5)}/s`,
                baseChargeTime > 0
                    ? `Fresh bow shot rate excludes post-shot reload = 1 ÷ modded charge time = ${fmt(stats.burstFireRate, 5)}/s`
                    : `Fresh uncharged bow shot rate uses reload delay = ${fmt(stats.burstFireRate, 5)}/s`,
                "Bow repeating rate already includes post-shot reload, so magazine duty cycle stays at 1 and does not count that delay twice.",
                ...(stats.initialAttackDelaySeconds > 0
                    ? [`Finite encounters assume the bow starts uncharged; its first attack follows the ${fmt(stats.initialAttackDelaySeconds, 5)}s modded charge.`]
                    : []),
            ];
        }
        if (weapon.selectedAttackChargeAmmoPerSecond !== undefined && weapon.selectedAttackChargeAmmoPerSecond > 0) {
            return [
                `Effective ${rateLabel.toLowerCase()} = ${fmt(stats.fireRate, 5)}/s; the selected attack charges ${fmt(stats.ammoCostPerShot, 5)} ammo at ${fmt(weapon.selectedAttackChargeAmmoPerSecond, 5)} ammo/s.`,
                `Finite encounters assume the selected attack starts uncharged; the first event follows its ${fmt(stats.initialAttackDelaySeconds, 5)}s charge. Special kill gates and per-use recharge history remain unmodeled.`,
            ];
        }
        if (/^(?:semi|semi[- ]?auto)$/i.test(weapon.trigger.trim())) {
            const moddedFireRate = Math.max(0.05, weapon.fireRate * (1 + fireRateBonus));
            return [
                `${rateLabel} before the trigger limit = ${fmt(weapon.fireRate, 5)} × (1 + ${fmt(fireRateBonus * 100, 3)}%) = ${fmt(moddedFireRate, 5)}/s`,
                `Semi-Auto effective fire rate = min(${fmt(moddedFireRate, 5)}, 10/s) = ${fmt(stats.fireRate, 5)}/s. The WARFRAME Wiki caps Semi-Auto weapons at 10 rounds/s and this estimate assumes perfect trigger cadence: https://wiki.warframe.com/w/Fire_Rate`,
            ];
        }
        if (weapon.trigger === "Charge" && weapon.chargeTime) {
            const applicableFireRateBonus = stats.fireRateLocked ? 0 : fireRateBonus;
            const totalChargeRateBonus = applicableFireRateBonus + chargeRateBonus;
            const moddedChargeTime = weapon.chargeTime / Math.max(0.1, 1 + totalChargeRateBonus);
            const moddedPostChargeFireRate = Math.max(0.05, weapon.fireRate * (1 + applicableFireRateBonus));
            return [
                `Modded charge time = ${fmt(weapon.chargeTime, 5)}s ÷ (1 + Fire Rate ${fmt(applicableFireRateBonus * 100, 3)}% + Charge Rate ${fmt(chargeRateBonus * 100, 3)}%) = ${fmt(moddedChargeTime, 5)}s. The bonuses add for charge time; Charge Rate does not speed the post-charge firing interval. Wiki: https://wiki.warframe.com/w/Fire_Rate and https://wiki.warframe.com/w/Shell_Rush`,
                `Effective fire rate (Charge) = 1 ÷ (modded charge time ${fmt(moddedChargeTime, 5)}s + 1 ÷ modded fire rate ${fmt(moddedPostChargeFireRate, 5)}/s) = ${fmt(stats.fireRate, 5)}/s. Only source-linked rows are combined as components of the same attack; matching charge times alone do not imply a link.`,
                `Finite encounters assume the selected attack starts uncharged; its first event follows the ${fmt(stats.initialAttackDelaySeconds, 5)}s modded charge. Mausolon's separate five-kill alt-fire gate and repeat-charge history remain outside the model.`,
            ];
        }
        if (chargeRateBonus !== 0) {
            return [`Charge Rate has no effect on the selected attack because it has no sourced charge time. Wiki: https://wiki.warframe.com/w/Shell_Rush`];
        }
        if (weapon.selectedAttackAutoSpoolCadence) {
            const cadence = weapon.selectedAttackAutoSpoolCadence;
            const shotSequence = weapon.selectedAttackAutoSpoolShotSequence;
            return [
                `${rateLabel} = ${fmt(weapon.fireRate, 5)} × (1 + ${fmt(fireRateBonus * 100, 3)}%) = ${fmt(stats.fireRate, 5)}/s at full spool. Wiki theoretical weapon comparisons use the fully spooled Arsenal rate.`,
                `Finite attack timing starts with the first hit at 0s, then applies the Wiki cadence for ${cadence.roundsToFullRate} shots: ${fmt(cadence.startingRateFraction * 100, 3)}% starting rate + ${fmt(cadence.rateIncreasePerShotFraction * 100, 4)} percentage points per shot, capped at full rate. The model assumes the spool resets after an empty magazine; spool-down between trigger releases, accuracy/recoil changes, and miss probability are not simulated. Wiki: ${cadence.sourceUrl}`,
                ...(shotSequence ? [
                    `The finite sequence starts at 1 pellet and adds ${fmt(shotSequence.projectilesAddedPerShot, 0)} per consecutive shot, to ${fmt(shotSequence.maxProjectiles, 0)}. Per-pellet Status Chance scales inversely with pellet count. The Wiki gives the starting and fully spooled ammo costs, but not every intermediate cost: this model linearly scales the exact maximum cost of ${fmt(shotSequence.ammoCostAtMaximumProjectiles, 4)} ammo by pellet count, with a ${fmt(shotSequence.minimumAmmoCostPerShot, 0)}-ammo minimum. That interpolation is an inference, and fractional ammo carries across shots. The steady profile uses the Wiki's rounded ${fmt(shotSequence.fullySpooledMagazineAmmoCost ?? shotSequence.ammoCostAtMaximumProjectiles, 2)}-ammo cost and has ${fmt(stats.shotsPerMag, 0)} attacks per magazine; the finite from-rest sequence estimates ${fmt(stats.finiteShotsPerMag, 0)} attacks. Wiki: ${shotSequence.sourceUrl}`,
                ] : []),
            ];
        }
        if (weapon.selectedAttackAutoSpoolTimingLimitation) {
            const limitation = weapon.selectedAttackAutoSpoolTimingLimitation;
            return [
                `${rateLabel} = ${fmt(weapon.fireRate, 5)} × (1 + ${fmt(fireRateBonus * 100, 3)}%) = ${fmt(stats.fireRate, 5)}/s at full spool. Wiki theoretical weapon comparisons use the fully spooled Arsenal rate.`,
                `Finite attack timing and Expected TTK are unavailable for this Auto-Spool attack: ${limitation.reason} Wiki: ${limitation.sourceUrl}`,
            ];
        }
        return [
            `${rateLabel} = ${fmt(weapon.fireRate, 5)} × (1 + ${fmt(fireRateBonus * 100, 3)}%) = ${fmt(stats.fireRate, 5)}`,
            ...(stats.initialAttackDelaySeconds > 0
                ? [`Finite encounters assume an uncharged start; the first event follows the ${fmt(stats.initialAttackDelaySeconds, 5)}s source-backed charge.`]
                : []),
        ];
    })();
    const sections: BuildMathSection[] = [
        {
            title: "Inputs",
            lines: [
                `Weapon base damage total = ${fmt(baseDamage, 5)}`,
                `Base damage split = impact ${fmt(weapon.damage.impact, 5)}, puncture ${fmt(weapon.damage.puncture, 5)}, slash ${fmt(weapon.damage.slash, 5)}, heat ${fmt(weapon.damage.heat, 5)}, cold ${fmt(weapon.damage.cold, 5)}, electricity ${fmt(weapon.damage.electricity, 5)}, toxin ${fmt(weapon.damage.toxin, 5)}, blast ${fmt(weapon.damage.blast, 5)}, radiation ${fmt(weapon.damage.radiation, 5)}, gas ${fmt(weapon.damage.gas, 5)}, magnetic ${fmt(weapon.damage.magnetic, 5)}, viral ${fmt(weapon.damage.viral, 5)}, corrosive ${fmt(weapon.damage.corrosive, 5)}, void ${fmt(weapon.damage.void, 5)}, tau ${fmt(weapon.damage.tau, 5)}, true ${fmt(weapon.damage.true, 5)}`,
                `Base crit chance = ${fmt(weapon.critChance * 100, 5)}% | base crit multiplier = ${fmt(weapon.critMultiplier, 5)} | base status chance = ${fmt(weapon.statusChance * 100, 5)}%`,
                `${rateLabel} base = ${fmt(weapon.fireRate, 5)} | magazine base = ${displayMagazineValue(weapon, weapon.magazineSize)} | reload base = ${fmt(weapon.reloadTime, 5)}s | multishot base = ${fmt(weapon.multishot, 5)}`,
                `Conditional effects scenario = ${conditionalState.mode}${conditionalState.mode === "custom" ? ` (${conditionalState.externalStacks ?? 0} maintained stacks per effect)` : ""}`,
                ...(totals.strainInfectionCritDamagePerCyst > 0 && weapon.category === "Melee" && !weapon.isExalted
                    ? [`Strain Infection = +${fmt(totals.strainInfectionCritDamagePerCyst * 100, 3)}% Critical Damage per active cyst × ${stats.strainInfectionCystsAtImpact}/8 cysts at impact = +${fmt(stats.strainInfectionCritDamageBonus * 100, 3)}% Critical Damage for Burst scoring, with the selected count held static inside that calculation. Cyst growth, erosion timing, and average uptime are not modeled. Scaling, sustained/stance-average DPS, direct finite TTK, Expected TTK, and 5s Avg DPS exclude this assumption. Wiki: https://wiki.warframe.com/w/Strain_Infection`]
                    : []),
                ...(totals.strainFeverDamagePerCyst > 0 && weapon.category === "Companion" && weapon.tags.includes("HELMINTH_WEAPON")
                    ? [`Strain Fever = +${fmt(totals.strainFeverDamagePerCyst * 100, 3)}% Damage per active cyst × ${stats.strainInfectionCystsAtImpact}/8 cysts at impact = +${fmt(stats.strainFeverDamageBonus * 100, 3)}% additive Damage for Helminth Claws Burst scoring, with the selected count held static inside that calculation. Cyst growth, eruption timing, and average uptime are not modeled. Scaling, sustained DPS, finite TTK, Expected TTK, and 5s Avg DPS exclude this assumption. The planner follows the rank table and Update 37 correction; the Wiki's +240% note conflicts at eight cysts. Wiki: https://wiki.warframe.com/w/Strain_Fever`]
                    : []),
                ...(totals.dreadfulKillshotDamageAndStatusPer75Health > 0 && weapon.name === "Basmu"
                    ? [`Dreadful Killshot = +${fmt(totals.dreadfulKillshotDamageAndStatusPer75Health * 100, 0)}% per 75 current Warframe Health × ${Math.floor(stats.dreadfulKillshotCurrentHealth / 75)} health steps, rounded down to 20% increments and capped at 360% = +${fmt(stats.dreadfulKillshotBonus * 100, 0)}% additive Damage and Status Chance for this Burst snapshot. Current Health is held static; health buffs and damage taken are not simulated. Scaling, sustained/stance-average DPS, direct finite TTK, Expected TTK, and 5s Avg DPS exclude this assumption. Wiki: https://wiki.warframe.com/w/Dreadful_Killshot`]
                    : []),
                ...(totals.necrophagicVigorCritChanceAndDamagePer20HealthDrained > 0 &&
                    (weapon.name === "Hema" || weapon.name === "Coda Hema")
                    ? [`Necrophagic Vigor = +${fmt(totals.necrophagicVigorCritChanceAndDamagePer20HealthDrained * 100, 0)}% Critical Chance and Critical Damage per 20 Health drained × ${Math.floor(stats.necrophagicVigorHealthDrained / 20)} Health steps, capped at +360% each = +${fmt(stats.necrophagicVigorBonus * 100, 0)}% to both mod pools for this direct Burst snapshot. Health drain is entered from the prior reload; magazine refill and later Health changes are not simulated. This assumes solo/host play because the Wiki reports a non-host client bug. Finite TTK, Scaling, sustained DPS, and 5s Avg DPS exclude it. Wiki: https://wiki.warframe.com/w/Necrophagic_Vigor`]
                    : []),
                ...(stats.energyChannelNextHitBonusDamage > 0
                    ? [`Energy Channel = min(${fmt(stats.energyChannelEnergySpent, 1)} Energy × ${fmt(totals.energyChannelBonusDamagePerEnergy, 2)} raw damage per Energy, ${fmt(totals.energyChannelMaximumBonusDamage, 0)} rank cap) = +${fmt(stats.energyChannelNextHitBonusDamage, 2)} raw damage on one next-hit Burst event, added after crit weighting. The Wiki says Elemental Mods amplify it, but this raw estimate does not apply elemental scaling or target-pool mitigation because the damage type is not assigned. It is excluded from repeated-hit DPS, Scaling, finite TTK, sustained/5-second DPS, multi-hit/area scoring, and Auto Optimize. Wiki: https://wiki.warframe.com/w/Energy_Channel`]
                    : []),
                ...(stats.avengingTruthStoredDamage > 0
                    ? [`Avenging Truth = ${fmt(stats.avengingTruthIncomingDamageBlocked, 0)} assumed incoming damage blocked × ${fmt(totals.avengingTruthDamageAbsorptionFraction * 100, 0)}% at the selected rank = +${fmt(stats.avengingTruthStoredDamage, 2)} raw stored damage for this direct Heavy Attack Burst snapshot. The Wiki places it after base-damage mods and before elemental bonuses, and says combo multiplies it; this separate value does not apply those later steps or target mitigation and is excluded from target-aware scoring, finite TTK, sustained/5-second DPS, and Auto Optimize. Truth is also not modeled. Wiki: https://wiki.warframe.com/w/Avenging_Truth`]
                    : []),
        ...(stats.deadlyManeuversHeadshotCritChanceBonus > 0
            ? [`Deadly Maneuvers Burst = ${stats.deadlyManeuversShotsRemaining} remaining buffed shot(s) after a dodge; +${fmt(totals.deadlyManeuversHeadshotCritChanceBonus * 100, 0)}% headshot Critical Chance is multiplicative after other bonuses (×${fmt(1 + totals.deadlyManeuversHeadshotCritChanceBonus, 0)} on each buffed shot). Burst averages the next two shots using the configured headshot share. Dodge/shot history is not modeled; finite TTK and 5s Avg DPS exclude it. Wiki: https://wiki.warframe.com/w/Deadly_Maneuvers`]
            : []),
                ...(weapon.selectedAttackSlideCritMultiplierOverride !== undefined
                    ? [`Kinetic Killer = ${conditionalState.playerSlidingAtImpact ? "active: 4x base Critical Damage while sliding at impact" : "selected but inactive: player is not assumed sliding at impact"}; the contact state is held static for each scored attack.`]
                    : []),
                ...(weapon.selectedAttackName && weapon.selectedAttackIsAreaDamage === undefined
                    ? ["Attack area type is unverified: the source row has no shot_type and no Wiki classification is cataloged. The current direct-hit-only damage and single-target assumptions are shown for this attack."]
                    : []),
                ...(weapon.hasGaleForceAmmoPassive ? [
                    `Gale Force = ${stats.infiniteAmmoActive ? "assumed continuously maintained" : "not active"}; headshot/kill trigger and four-second refresh timing are not simulated.${stats.infiniteAmmoActive ? " Infinite ammo prevents reloads, and first-shot Chamber bonuses are already spent." : " Select Fully stacked or Custom with at least one maintained stack to model the active buff."}`,
                ] : []),
                targetFaction ? `Target faction used for damage modifiers = ${targetFaction}` : "No target faction damage modifier selected",
                ...(usesMeleeDamageModel(weapon.category)
                    ? [
                        "Melee combo multiplier = " + fmt(stats.meleeComboMultiplier, 0) + "x (explicit scenario input)",
                        ...(weapon.selectedAttackUsesMeleeComboMultiplier
                            ? [
                                "Selected heavy-attack combo damage multiplier = ×" + fmt(stats.meleeAttackComboDamageMultiplier, 0) + " (assumed active for each scored hit)",
                                "Estimated combo before this heavy attack = " + fmt(stats.meleeComboPointsBeforeHeavyAttack, 1) + " points; capped Heavy Attack Efficiency = " + fmt(stats.heavyAttackEfficiency * 100, 1) + "%.",
                                "After one heavy attack, estimated retained combo = " + fmt(stats.meleeComboPointsAfterHeavyAttack, 1) + " points (" + fmt(stats.meleeComboMultiplierAfterHeavyAttack, 0) + "× tier). The direct-hit TTK steps repeated Heavy Attacks and restores Initial Combo at 40 points/s; it excludes attack-generated combo. DPS, finite status encounter, and optimizer scoring still hold the starting tier.",
                            ]
                            : []),
                    ]
                    : []),
                ...(stats.singleProjectileDamageMinDistanceMeters > 0
                    ? ["Target distance = " + (Number.isFinite(conditionalState.targetDistanceMeters)
                        ? fmt(conditionalState.targetDistanceMeters ?? 0, 2) + "m"
                        : "unset")]
                    : []),
                ...(stats.attackDamageFalloff ? [
                    stats.attackDamageFalloff.distanceMeters === null
                        ? `Attack distance is unset; the score assumes full damage (×${fmt(stats.attackDamageFalloff.damageMultiplier, 4)}) and does not evaluate a hit-range cap.`
                        : `Attack distance ${fmt(stats.attackDamageFalloff.distanceMeters, 2)}m applies a ×${fmt(stats.attackDamageFalloff.damageMultiplier, 5)} damage multiplier${stats.attackDamageFalloff.startDistanceMeters !== null && stats.attackDamageFalloff.endDistanceMeters !== null
                            ? ` across ${fmt(stats.attackDamageFalloff.startDistanceMeters, 2)}–${fmt(stats.attackDamageFalloff.endDistanceMeters, 2)}m after ×${fmt(stats.attackDamageFalloff.falloffDistanceMultiplier, 4)} falloff-range scaling`
                            : " (no direct falloff profile listed)"}.`,
                    ...(stats.attackDamageFalloff.maximumRangeMeters !== null
                        ? [stats.attackDamageFalloff.maximumRangeBehavior === "hardHitCap"
                            ? `Wiki-listed ${fmt(stats.attackDamageFalloff.maximumRangeMeters, 2)}m hit cap is enforced.${stats.attackDamageFalloff.isOutOfRangeMiss ? " The entered attack is a miss; it applies no hit or linked-component effects." : stats.attackDamageFalloff.exceedsListedMaximumRange ? " The entered distance exceeds the listed range, but this profile's range remains informational." : ""}`
                            : `Wiki-listed maximum range = ${fmt(stats.attackDamageFalloff.maximumRangeMeters, 2)}m; this calculator does not treat farther attacks as misses.${stats.attackDamageFalloff.exceedsListedMaximumRange ? " The entered distance exceeds that listed range." : ""}`]
                        : []),
                    ...(stats.attackDamageFalloff.sourceUrl ? [`Falloff source = ${stats.attackDamageFalloff.sourceUrl}`] : []),
                    ...(stats.attackDamageFalloff.maximumRangeSourceUrl ? [`Range source = ${stats.attackDamageFalloff.maximumRangeSourceUrl}`] : []),
                    ...(stats.conditionOverloadApplies || stats.directDamagePerStatusBonus > 0
                        ? ["Wiki reports that Condition Overload/Galvanized additive damage can ignore falloff in some damage-bracket combinations; this score applies falloff uniformly."]
                        : []),
                ] : []),
                ...(stats.attachedAttackDamageSequence?.profile.attackDamageFalloff ? [
                    `Linked ${stats.attachedAttackDamageSequence.rule.componentAttackName} uses ${fmt(stats.attachedAttackDamageSequence.profile.attackDamageFalloff.distanceMeters ?? 0, 2)}m blast-center offset for its attached-target event (×${fmt(stats.attachedAttackDamageSequence.profile.attackDamageFalloff.damageMultiplier, 4)} falloff).`,
                    ...(stats.attachedAttackDamageSequence.profile.attackDamageFalloff.sourceUrl
                        ? [`Linked component falloff source = ${stats.attachedAttackDamageSequence.profile.attackDamageFalloff.sourceUrl}`]
                        : []),
                ] : []),
                ...customTargetLines,
            ],
        },
        {
            title: "Base Stats",
            lines: [
                `Base damage multiplier bracket = 1 + additive damage bonuses = 1 + ${fmt(stats.totalDamageBonus, 5)} = ${fmt(baseDamageMultiplier, 5)}`,
                `Crit chance = base ${fmt(weapon.critChance, 5)} × (1 + additive crit ${fmt(totals.critChanceBonus, 5)}) + combo-scaled crit ${fmt(stats.comboCritChancePerTier, 5)} per tier × ${fmt(Math.max(0, stats.meleeComboMultiplier - 1), 0)} tiers above 1x + final crit ${fmt(totals.finalCritChanceBonus, 5)} = ${fmt(stats.critChance, 5)} (${fmt(stats.critChance * 100, 3)}%)`,
                `Crit multiplier = quantized base ${fmt(stats.quantizedBaseCritMultiplier, 7)} × (1 + additive crit mult ${fmt(totals.critMultBonus, 5)}) + final crit mult ${fmt(totals.finalCritMultiplierBonus, 5)} = ${fmt(stats.critMultiplier, 7)}`,
                ...(weapon.category === "Primary"
                    ? [`Vigilante set = ${stats.vigilanteSetModCount} distinct pieces × 5% = ${fmt(stats.vigilanteCritTierEnhancementChance * 100, 1)}% chance to raise a landed Primary crit by one tier; expected crit tier = ${fmt(stats.averageCritTier, 5)}.`]
                    : []),
                ...(usesMeleeDamageModel(weapon.category)
                    ? [`Gladiator set = ${stats.gladiatorSetModCount} distinct pieces × 10% × ${fmt(Math.max(0, stats.meleeComboMultiplier - 1), 0)} combo tiers above 1x = ${fmt(stats.gladiatorCritChancePerComboTier * Math.max(0, stats.meleeComboMultiplier - 1) * 100, 1)}% relative melee Critical Chance on base.`]
                    : []),
                ...(stats.sacrificialSetModCount > 0
                    ? [`Sacrificial set = ${stats.sacrificialSetModCount}/2 selected mods${stats.sacrificialSetModCount === 2 && weapon.category === "Melee" ? "; each mod's listed Melee Damage, Critical Chance, and Sentient Damage bonus is increased by 25%" : "; both mods must be equipped on this melee weapon to activate the set bonus"}.`]
                    : []),
                ...(stats.niraSetModCount > 0
                    ? ["Nira's Set = " + stats.niraSetModCount + "/3 distinct pieces" + (stats.niraSetSlamDamageBonus > 0 ? "; +" + fmt(stats.niraSetSlamDamageBonus * 100, 0) + "% Slam Damage, additive with Seismic Wave, on this melee slam attack" : "; bonus inactive because the selected attack is not a melee slam") + "."]
                    : []),
                ...(weapon.selectedAttackBaseStatusChancePerCriticalChance !== undefined
                    ? [`Wiseman's Regard = +${fmt(stats.statusChanceFromCritChanceBonus * 100, 3)} percentage points base Status Chance (${fmt(weapon.selectedAttackBaseStatusChancePerCriticalChance * 100, 3)}% of current ${fmt(stats.critChance * 100, 3)}% Critical Chance, capped at ${fmt((weapon.selectedAttackBaseStatusChancePerCriticalChanceCap ?? 0) * 100, 3)}%).`]
                    : []),
                `Status chance = base ${fmt(weapon.statusChance, 5)}${weapon.selectedAttackBaseStatusChancePerCriticalChance !== undefined ? ` + Wiki crit-scaled base ${fmt(stats.statusChanceFromCritChanceBonus, 5)} = ${fmt(weapon.statusChance + stats.statusChanceFromCritChanceBonus, 5)}` : ""} × (1 + additive status ${fmt(totals.statusChanceBonus, 5)} + AoE-only additive status ${fmt(weapon.selectedAttackIsAreaDamage === true ? totals.areaDamageStatusChanceBonus : 0, 5)}${usesMeleeDamageModel(weapon.category) ? ` + combo status ${fmt(totals.comboStatusChanceBonus * Math.max(0, stats.meleeComboMultiplier - 1), 5)}` : ""}) + final status ${fmt(totals.finalStatusChanceBonus, 5)} = ${fmt(stats.statusChance, 5)} (${fmt(stats.statusChance * 100, 3)}%)`,
                stats.pelletHitEstimate
                    ? `Pellet coverage estimate = ${fmt(stats.pelletHitEstimate.pelletsFired, 5)} pellets; one idealized center hit + remaining pellets × uniform solid-angle target/cone ratio. Listed spread range ${fmt(stats.pelletHitEstimate.minimumExpectedHits, 5)}–${fmt(stats.pelletHitEstimate.maximumExpectedHits, 5)} expected hits; midpoint ${fmt(stats.pelletHitEstimate.nominalSpreadDegrees, 2)}° estimate ${fmt(stats.pelletHitEstimate.nominalExpectedHits, 5)} is used for manual damage/status scoring. This is not calibrated to exact game RNG or hitbox geometry.`
                    : `Multishot = base ${fmt(weapon.multishot, 5)} × (1 + additive multishot ${fmt(totals.multishotBonus, 5)}) = ${fmt(stats.multishot, 5)}`,
                ...(usesMeleeDamageModel(weapon.category)
                    ? ["Combo-scaled bonuses = " + fmt(totals.comboCritChanceBonus * Math.max(0, stats.meleeComboMultiplier - 1) * 100, 3) + "% crit chance; " + fmt(totals.comboStatusChanceBonus * Math.max(0, stats.meleeComboMultiplier - 1) * 100, 3) + "% status chance"]
                    : []),
                ...(hasConditionalBonuses ? ["Conditional/ramping effects use the selected state and documented realistic trigger estimates where applicable."] : []),
            ],
        },
        {
            title: "Damage Bonuses",
            lines: [
                ...(totals.sentientSurgeMagazineRefillPerKill > 0
                    ? ["Sentient Surge refills " + fmt(totals.sentientSurgeMagazineRefillPerKill * 100, 0) + "% of the magazine from reserve ammo per target eliminated; this refill is displayed but excluded from the single-target score."]
                    : []),
                `Damage bonus = ${fmt(totals.damageBonus * 100, 3)}% | impact bonus = ${fmt(totals.impactBonus * 100, 3)}% | puncture bonus = ${fmt(totals.punctureBonus * 100, 3)}% | slash bonus = ${fmt(totals.slashBonus * 100, 3)}%`,
                ...(totals.sentientIncisionDamageBonus > 0
                    ? [`Sentient Incision rank bonus = ${fmt(totals.sentientIncisionDamageBonus * 100, 3)}%; target-resolved channel = ${stats.sentientIncisionDamageType ?? "unresolved"} (Slam attacks are excluded).`]
                    : []),
                ...(stats.slamAttackDamageMultiplier > 1
                    ? [`Selected slam damage multiplier = ×${fmt(stats.slamAttackDamageMultiplier, 5)} (multiplicative Slam Damage category)`]
                    : []),
                `Primary element bonuses = heat ${fmt(totals.heatBonus * 100, 3)}%, cold ${fmt(totals.coldBonus * 100, 3)}%, electricity ${fmt(totals.electricityBonus * 100, 3)}%, toxin ${fmt(totals.toxinBonus * 100, 3)}%`,
                `Advanced element bonuses = magnetic ${fmt(totals.magneticBonus * 100, 3)}%, radiation ${fmt(totals.radiationBonus * 100, 3)}%, viral ${fmt(totals.viralBonus * 100, 3)}%, corrosive ${fmt(totals.corrosiveBonus * 100, 3)}%, void ${fmt(totals.voidBonus * 100, 3)}%, tau ${fmt(totals.tauBonus * 100, 3)}%, true ${fmt(totals.trueBonus * 100, 3)}%`,
                `Status damage bonus = ${fmt(totals.statusDamageBonus * 100, 3)}% | status duration bonus = ${fmt(totals.statusDurationBonus * 100, 3)}% | faction damage bonus tracked here = ${fmt(totals.factionDamageBonus * 100, 3)}% | effective mod direct damage per status = ${fmt(stats.directDamagePerStatusBonus * 100, 3)}% | effective intrinsic direct damage per status = ${fmt(stats.intrinsicDamagePerStatusBonus * 100, 3)}% (${stats.intrinsicDamagePerStatusMode})`,
                ...(stats.targetStatusDamageVulnerabilityBonus > 0
                    ? [`Burning Hate = +${fmt(stats.targetStatusDamageVulnerabilityBonus * 100, 3)}% permanent target Status Damage vulnerability after Hate damages a Heat-afflicted enemy; finite encounter starts with ${(conditionalState.externalHeatStatusPresenceProbability ?? 0) > 0 ? "external Heat" : "no external Heat"} and activates it only after a qualifying event.`]
                    : []),
                ...((conditionalState.externalHeatStatusPresenceProbability ?? 0) > 0
                    ? [`Heat Inherit assumes the external first Heat source has +${fmt((conditionalState.externalHeatElementalDamageBonus ?? 0) * 100, 2)}% Heat and +${fmt((conditionalState.externalHeatFactionDamageBonus ?? 0) * 100, 2)}% faction damage. Later Heat procs use those inherited bonuses while retaining their own base and Status Damage; direct hits are unchanged. The external source's own damage and armor-strip history are not simulated.`]
                    : []),
                `Condition Overload = ${fmt(stats.conditionOverloadDamagePerStatusBonus * 100, 3)}% additive base damage per active type × ${fmt(stats.conditionOverloadStatusTypes, 3)} expected types (named external: ${conditionalState.externalStatusTypes?.join(", ") || "none"}; legacy unnamed: ${conditionalState.externalStatusTypeCount ?? 0}); multiplier ${fmt(stats.conditionOverloadDamageMultiplier, 5)}.`,
            ],
        },
        {
            title: "Damage Construction",
            lines: [
                `Modded base damage = base total ${fmt(baseDamage, 5)} × damage bracket ${fmt(baseDamageMultiplier, 5)} = ${fmt(moddedBaseDamageBeforeConditionOverload, 5)}; Condition Overload adds ${fmt(moddedBaseDamage - moddedBaseDamageBeforeConditionOverload, 5)} = ${fmt(moddedBaseDamage, 5)}`,
                ...(stats.sentientIncisionDamageType && stats.sentientIncisionDamageBonus > 0
                    ? [`Sentient Incision adds ${fmt(stats.baseDamageTotal * stats.sentientIncisionDamageBonus, 5)} ${capitalizeDamageType(stats.sentientIncisionDamageType)} as a separate, non-combining channel after elemental combination. It does not increase the base-damage quantization scale or the matching Status Effect DoT seed. ${targetProfileOverride?.overguard && targetProfileOverride.overguard > 0 ? "This uses the initial Overguard Corrosive snapshot; later element switching is not part of finite or sustained scores." : ""} https://wiki.warframe.com/w/Sentient_Incision`]
                    : []),
                ...(selectedAttackDamageMultiplier !== 1
                    ? [`Selected attack damage multipliers = Slam Damage ${fmt(stats.slamAttackDamageMultiplier, 5)} × heavy-attack combo ${fmt(stats.meleeAttackComboDamageMultiplier, 5)} = ${fmt(selectedAttackDamageMultiplier, 5)}; quantization base = ${fmt(moddedBaseDamage, 5)} × ${fmt(selectedAttackDamageMultiplier, 5)} = ${fmt(moddedBaseDamageForQuantization, 5)}`]
                    : []),
                ...(hasSuppressedPerStatusDirectHitBonus
                    ? ["Wiki direct-hit rule: per-status mod and weapon damage bonuses do not affect this source-marked AoE attack."]
                    : []),
                ...(totals.conditionOverloadDamagePerStatusBonus > 0 && !stats.conditionOverloadApplies
                    ? ["Condition Overload is disabled for this selected source-marked area, slam, or glaive heavy-throw attack."]
                    : []),
                `Physical raw values before quantization = impact ${fmt(rawBreakdown.physicalRaw.impact, 5)}, puncture ${fmt(rawBreakdown.physicalRaw.puncture, 5)}, slash ${fmt(rawBreakdown.physicalRaw.slash, 5)}`,
                ...(stats.physicalDamageConversion
                    ? [`Wiki Conditioning rule: base Impact + Puncture + Slash damage converts to ${capitalizeDamageType(stats.physicalDamageConversion)}; elemental damage remains unchanged. ${BEAST_CLAW_CONDITIONING_WIKI_URL[stats.physicalDamageConversion]}`]
                    : []),
                ...(stats.elementalDamageConversion
                    ? [`Wiki Beast Claws rule: primary Heat/Cold/Electricity/Toxin damage converts to ${capitalizeDamageType(stats.elementalDamageConversion)}. Radiation/Magnetic and other secondary damage stay separate; the Wiki says Momentous Bond's bonus is not converted or mixed. ${BEAST_CLAW_ELEMENTAL_CONVERSION_WIKI_URL[stats.elementalDamageConversion]}`]
                    : []),
                `Element queue before combination = ${rawBreakdown.orderedElementQueue.map((entry) => `${entry.type} ${fmt(entry.value, 5)} (order ${entry.order})`).join(" | ") || "none"}`,
                `Combined base damage breakdown before Condition Overload and direct-only per-status bonuses = ${nonZeroRawEntries.map(([type, value]) => `${type} ${fmt(value, 5)}`).join(", ") || "none"}`,
                stats.directDamagePerStatusMultiplier !== 1
                    ? stats.intrinsicDamagePerStatusMode === "multiplicativeBase"
                        ? `Direct-hit-only per-status multiplier = (Condition Overload bracket ${fmt(conditionOverloadDamageBracket, 5)} × (1 + intrinsic ${fmt(stats.intrinsicDamagePerStatusBonus, 5)} × ${fmt(stats.intrinsicDamageStatusTypes, 3)} CO-style types) + mod per-status ${fmt(stats.directDamagePerStatusBonus, 5)} × ${fmt(stats.directDamageStatusTypes, 3)} Galvanized-eligible types) ÷ Condition Overload bracket = ${fmt(stats.directDamagePerStatusMultiplier, 5)}`
                        : `Direct-hit-only per-status multiplier = (Condition Overload bracket ${fmt(conditionOverloadDamageBracket, 5)} + mod per-status ${fmt(stats.directDamagePerStatusBonus, 5)} × ${fmt(stats.directDamageStatusTypes, 3)} Galvanized-eligible types + intrinsic ${fmt(stats.intrinsicDamagePerStatusBonus, 5)} × ${fmt(stats.intrinsicDamageStatusTypes, 3)} CO-style types) ÷ Condition Overload bracket = ${fmt(stats.directDamagePerStatusMultiplier, 5)}`
                    : "No direct-damage per-status multiplier applied",
            ],
        },
        {
            title: "Quantization",
            lines: [
                `Scale = direct-hit modded base damage, including selected attack multipliers, ÷ 32 = (${fmt(moddedBaseDamage, 5)} × ${fmt(selectedAttackDamageMultiplier, 5)} × ${fmt(stats.directDamagePerStatusMultiplier, 5)}) ÷ 32 = ${fmt(quantScale, 5)}`,
                `Per-type quantization follows Round(raw ÷ scale) × scale`,
                ...quantizedLines,
                `Quantized final breakdown = ${Object.entries(stats.damageBreakdown).filter(([, value]) => (value as number) > 0).map(([type, value]) => `${type} ${fmt(value as number, 5)}`).join(", ") || "none"}`,
                `Quantized total direct damage = ${fmt(stats.totalDamage, 5)}`,
                targetFaction ? `Target-matched faction mod multiplier = ×${fmt(1 + stats.factionDamageBonus, 5)} (${targetFaction})` : "No target faction selected",
            ],
        },
        {
            title: "Crit and DPS",
            lines: [
                `Arsenal Total Damage = unquantized damage construction × attack damage equivalent (damage-weighted multishot ${fmt(stats.damageWeightedMultishot, 5)} + one-hit bonus ${fmt(stats.singleProjectileDamageBonus, 5)}) = ${fmt(stats.arsenalDamage, 5)}`,
                `${stats.pelletHitEstimate ? "Expected pellet hits" : "Expected projectile count"} = ${fmt(stats.multishot, 5)} per ${damageUnit}; damage-weighted multiplier = ${fmt(stats.damageWeightedMultishot, 5)} (unique extra-projectile damage bonus ${fmt(stats.multishotDamageBonus * 100, 3)}%)`,
                `Quantized direct damage per ${damageUnit} = ${fmt(stats.totalDamage, 5)} × attack damage equivalent ${fmt(attackDamageEquivalent, 5)} = ${fmt(quantizedShotDamage, 5)}`,
                `Status DoT seed damage share = (damage-weighted multishot ${fmt(stats.damageWeightedMultishot, 5)} + one-hit bonus ${fmt(stats.singleProjectileDamageBonus, 5)}) ÷ multishot ${fmt(stats.multishot, 5)} = ${fmt(stats.multishot > 0 ? attackDamageEquivalent / stats.multishot : 1, 6)}; Spring-Loaded Broadhead enters the seed once and is not applied again to each DoT tick.`,
                `Average hit damage multiplier = expected direct damage ÷ quantized damage per ${damageUnit} = ${fmt(stats.averageShotDamage, 5)} ÷ ${fmt(quantizedShotDamage, 5)} = ${fmt(avgHitMultiplier, 6)}`,
                ...hitLocationLines,
                `Average crit multiplier cross-check = 1 + expected crit tier × (crit multiplier - 1) = 1 + ${fmt(stats.averageCritTier, 5)} × (${fmt(stats.critMultiplier, 5)} - 1) = ${fmt(1 + stats.averageCritTier * (stats.critMultiplier - 1), 6)}`,
                `Average direct damage per ${damageUnit} = quantized damage ${fmt(quantizedShotDamage, 5)} × average hit damage multiplier ${fmt(avgHitMultiplier, 6)} = ${fmt(stats.averageShotDamage, 5)}`,
                ...(stats.firstShotMagazineDamageBonus > 0
                    ? [
                        `First ammo-consuming shot after reload = ${fmt(stats.averageShotDamage, 5)} × ${fmt(stats.firstShotMagazineDamageMultiplier, 6)} = ${fmt(stats.averageShotDamage * stats.firstShotMagazineDamageMultiplier, 5)}`,
                        `Average magazine damage multiplier = 1 + first-shot bonus ${fmt(stats.firstShotMagazineDamageBonus, 5)} ÷ ${fmt(stats.shotsPerMag, 5)} shots = ${fmt(stats.magazineAverageDamageMultiplier, 6)}`,
                    ]
                    : []),
                ...(stats.lastShotMagazineRequestedDamageBonus > 0
                    ? stats.lastShotMagazineInactiveReason
                        ? [`Final-shot magazine bonus is inactive because ${describeLastShotMagazineInactiveReason(stats.lastShotMagazineInactiveReason)}.`]
                        : [
                            `Final ammo-consuming shot, one-hit bonus = ${fmt(stats.averageShotDamage, 5)} × ${fmt(stats.lastShotMagazineDamageMultiplier, 6)} = ${fmt(stats.averageShotDamage * stats.lastShotMagazineDamageMultiplier, 5)}`,
                            `The final-shot bonus is distributed over ${fmt(stats.damageWeightedMultishot, 5)} expected projectiles because only one hit receives it.`,
                        ]
                    : []),
                ...(stats.firstShotMagazineDamageBonus > 0 || stats.lastShotMagazineDamageBonus > 0
                    ? [
                        `Average magazine damage multiplier = 1 + (first-shot bonus ${fmt(stats.firstShotMagazineDamageBonus, 5)} + one-hit final-shot bonus ${fmt(stats.lastShotMagazineDamageMultiplier - 1, 5)}) ÷ ${fmt(stats.shotsPerMag, 5)} attacks = ${fmt(stats.magazineAverageDamageMultiplier, 6)}`,
                    ]
                    : []),
                ...fireRateExplanation,
                `Burst DPS = ${avgDamageLabel} ${fmt(stats.averageShotDamage, 5)} × fresh-mag attack rate ${fmt(stats.burstFireRate, 5)} × fresh-mag ramp ${fmt(stats.freshMagazineDamageMultiplier, 6)} × average magazine damage ${fmt(stats.magazineAverageDamageMultiplier, 6)} = ${fmt(result.burstDPS, 5)}`,
                ignoresReloadAndMagazine
                    ? `Sustained DPS = average damage ${fmt(finiteStats.averageShotDamage, 5)} × fire rate ${fmt(finiteStats.fireRate, 5)} × sustained ramp ${fmt(finiteStats.sustainedDamageMultiplier, 6)} because reload/magazine are ignored = ${fmt(finiteResult.sustainedDPS, 5)}`
                    : `Sustained DPS = average damage ${fmt(finiteStats.averageShotDamage, 5)} × fire rate ${fmt(finiteStats.fireRate, 5)} × magazine duty cycle ${fmt(finiteStats.magazineDutyCycle, 6)} × sustained ramp ${fmt(finiteStats.sustainedDamageMultiplier, 6)} × average magazine damage ${fmt(finiteStats.magazineAverageDamageMultiplier, 6)} = ${fmt(finiteResult.sustainedDPS, 5)}`,
                ...damageRampLines,
                ...(usesMeleeDamageModel(weapon.category)
                    ? meleeAverageDps && meleeDpsInputs
                        ? [
                            `Wiki ${meleeDpsInputs.comboType} combo damage multiplier = direct ${fmt(meleeDpsInputs.totalDamageMultiplier, 5)} + forced Slash ${fmt(meleeDpsInputs.totalSlashProcMultiplier, 5)} = ${fmt(meleeDpsInputs.totalDamageMultiplier + meleeDpsInputs.totalSlashProcMultiplier, 5)} (${meleeDpsInputs.comboName})`,
                            `Wiki direct combo damage = direct multiplier ${fmt(meleeDpsInputs.totalDamageMultiplier, 5)} × initial-state quantized hit damage ${fmt(meleeDpsBaseline?.totalDamage ?? 0, 5)} × expected hit multiplier ${fmt(meleeAverageDps.expectedHitDamageMultiplier, 6)} = ${fmt(meleeAverageDps.directDamage, 5)}`,
                            `Wiki forced Slash DoT = one-proc Slash tick ${fmt(meleeDpsBaseline?.slashDotTickDamagePerProc ?? 0, 5)} × combo-equivalent forced hits ${fmt(meleeAverageDps.forcedSlashProcEquivalentHits, 5)} × duration-adjusted ticks ${fmt(meleeAverageDps.slashTickCount, 0)} = ${fmt(meleeAverageDps.forcedSlashDamage, 5)}`,
                            `Average combo damage = direct ${fmt(meleeAverageDps.directDamage, 5)} + forced Slash DoT ${fmt(meleeAverageDps.forcedSlashDamage, 5)} = ${fmt(meleeAverageDps.averageHit, 5)}`,
                            `Stance average DPS = average hit ${fmt(meleeAverageDps.averageHit, 5)} × modded attack speed ${fmt(meleeDpsBaseline?.fireRate ?? 0, 5)} ÷ base combo length ${fmt(meleeDpsInputs.baseComboLengthSeconds, 5)}s = ${fmt(meleeAverageDps.averageDps, 5)}`,
                            `Data: Warframe Wiki Stance comparison table, checked ${WIKI_MELEE_STANCE_VERIFIED_AT}. Forced Slash uses the current Bleed tick model; physical/elemental mods do not increase that proc. Combo timing is approximate, stance physical-damage bonuses are omitted by the Wiki table, and target defenses/full hit sequences are not simulated.`,
                        ]
                        : ["Stance average DPS is unavailable because the selected stance has no timed Neutral combo in the Wiki reference table."]
                    : []),
                ...(!usesMeleeDamageModel(weapon.category) && !weapon.isExalted ? [
                    `Ordinary ammo efficiency = ${fmt(stats.ammoEfficiencyBonus * 100, 3)}% after additive bonuses and the 75% cap${weapon.selectedAttackIsIncarnon ? " (ignored in transformed Incarnon form)" : ""}${stats.infiniteAmmoActive ? "; Gale Force is modeled separately as maintained infinite ammo" : ""}`,
                    ...(weapon.selectedAttackChargeAmmoPerSecond && weapon.selectedAttackChargeDamageBaseAmmoCost ? [
                        `Charged attack damage = Wiki row damage × (${fmt(stats.ammoCostPerShot, 5)} ammo ÷ ${fmt(weapon.selectedAttackChargeDamageBaseAmmoCost, 5)}-ammo baseline) = ${fmt(stats.totalDamage, 5)}; charge time = ${fmt(stats.ammoCostPerShot, 5)} ÷ ${fmt(weapon.selectedAttackChargeAmmoPerSecond, 5)} ammo/s = ${fmt(stats.chargeTimeSeconds ?? 0, 5)}s.`,
                    ] : []),
                    ...(weapon.selectedAttackAmmoGate ? [
                        `Loaded-ammo gate = ${fmt(weapon.selectedAttackAmmoGate.minimumMagazineAmmoToFire, 0)} rounds; current magazine ${fmt(stats.magazineSize, 0)} ${stats.ammoGateSatisfied ? "meets" : "does not meet"} the requirement. The Wiki does not specify whether ammo efficiency lowers this trigger threshold; this model keeps the gate fixed and applies efficiency only to ammo spent.`,
                    ] : []),
                    stats.infiniteAmmoActive && stats.ammoGateSatisfied
                        ? "Shots per magazine = unbounded while the Gale Force buff is assumed active; no reload interruption is modeled."
                        : weapon.selectedAttackAmmoGate
                        ? stats.ammoGateSatisfied
                            ? `Shots per magazine = floor((${fmt(stats.magazineSize, 5)} - max(${fmt(weapon.selectedAttackAmmoGate.minimumMagazineAmmoToFire, 5)}, ${fmt(stats.ammoCostPerShot, 5)} × (1 - ${fmt(stats.ammoEfficiencyBonus, 5)}))) ÷ (${fmt(stats.ammoCostPerShot, 5)} × (1 - ${fmt(stats.ammoEfficiencyBonus, 5)}))) + 1 = ${fmt(stats.shotsPerMag, 0)}.`
                            : "Shots per magazine = 0 because current magazine capacity is below the loaded-ammo gate."
                        : weapon.selectedAttackAutoSpoolShotSequence
                        ? `Fully-spooled magazine attacks = ${fmt(stats.shotsPerMag, 0)} at ${fmt(weapon.selectedAttackAutoSpoolShotSequence.fullySpooledMagazineAmmoCost ?? weapon.selectedAttackAutoSpoolShotSequence.ammoCostAtMaximumProjectiles, 2)} ammo per attack. For finite attacks from rest, the sequence estimates ${fmt(stats.finiteShotsPerMag, 0)} shots before the next modeled ammo cost exceeds ${fmt(stats.magazineSize, 5)} capacity. Intermediate costs use the exact ${fmt(weapon.selectedAttackAutoSpoolShotSequence.ammoCostAtMaximumProjectiles, 4)}-ammo full-spool endpoint, are linearly interpolated by pellet count, have a ${fmt(weapon.selectedAttackAutoSpoolShotSequence.minimumAmmoCostPerShot, 0)}-ammo minimum, and carry fractional ammo between shots. This interpolation is an inference, not a Wiki per-shot table.`
                        : stats.ammoEfficiencyBonus > 0
                        ? `Shots per magazine = ceil(${fmt(stats.magazineSize, 5)} ÷ (${fmt(stats.ammoCostPerShot, 5)} × (1 - ${fmt(stats.ammoEfficiencyBonus, 5)}))) = ${fmt(stats.shotsPerMag, 5)}; ammo-efficiency fractional remainder is carried into the next shot.`
                        : `Shots per magazine = ${fmt(stats.magazineSize, 5)} ÷ (${fmt(stats.ammoCostPerShot, 5)} × (1 - ${fmt(stats.ammoEfficiencyBonus, 5)})) = ${fmt(stats.shotsPerMag, 5)}`,
                ] : []),
            ],
        },
        {
            title: "Status and DoT",
            lines: [
                `Average procs per ${damageUnit} = ordinary rolls (multishot ${fmt(stats.multishot, 5)} × status chance ${fmt(stats.statusChance, 5)}, with Tau's ${fmt(stats.tauStatusVulnerability * 100, 3)}% vulnerability applied to non-Tau effects) + forced/status-triggered extra procs = ${fmt(stats.averageProcsPerShot, 5)}`,
                ...procLines,
                `Expected stacks by type = ${Object.entries(stats.expectedStacksByType).filter(([, value]) => (value ?? 0) > 0).map(([type, value]) => `${type} ${fmt(value ?? 0, 5)}`).join(", ") || "none"}`,
                `DoT per ${damageUnit} total = ${fmt(finiteStats.dotDamagePerShot, 5)}`,
                `Steady-state DoT DPS estimate = expected status seed damage per second plus grouped-tick accumulator contribution = ${fmt(finiteStats.dotDps, 5)}`,
                ...dotTypeLines,
                ...nightwatchNapalmLines,
                ...attachedAttackDamageLines,
                `Derived status effects = Viral health bonus ${fmt(stats.viralHealthDamageBonus * 100, 5)}%, Heat armor strip ${fmt(stats.heatArmorStrip * 100, 5)}%, Corrosive armor strip ${fmt(stats.corrosiveArmorStrip * 100, 5)}%, Magnetic shield bonus ${fmt(stats.magneticShieldDamageBonus * 100, 5)}%, Radiation ally damage bonus ${fmt(stats.radiationAllyDamageBonus * 100, 5)}%, Cold slow ${fmt(stats.coldSlow * 100, 5)}%, Cold crit bonus ${fmt(stats.coldCritDamageBonus, 5)}, Puncture enemy damage reduction ${fmt(stats.punctureEnemyDamageReduction * 100, 5)}%, Puncture crit chance bonus ${fmt(stats.punctureCritChanceBonus * 100, 5)}%, Impact mercy threshold bonus ${fmt(stats.impactMercyThresholdBonus * 100, 5)}%, Tau status vulnerability ${fmt(stats.tauStatusVulnerability * 100, 5)}%`,
            ],
        },
        ...(conditionalLines.length ? [{
            title: "Conditional Assumptions",
            lines: conditionalLines,
        }] : []),
    ];

    return { sections };
}

export function buildExportPayload(args: {
    weapon: WeaponEntry | null;
    selectedAttackIdx: number;
    meleeDpsInputs: MeleeDpsInputState | null;
    goal: OptimizeGoal;
    conditionalState: ConditionalState;
    targetFaction: string | null;
    targetProfileOverride?: TargetProfileOverride;
    targetStatusImmunities: StatusDamageType[];
    buildCfg: BuildCfg;
    includeArcaneStats: boolean;
    slots: (ModEntry | null)[];
    ranks: number[];
    slotPols: string[];
    stanceMod: ModEntry | null;
    stanceRank: number;
    stancePol: string;
    formaCount: number;
    exilusEnabled: boolean;
    exilusMod: ModEntry | null;
    exilusRank: number;
    exilusPol: string;
    arcane: ArcaneEntry | null;
    arcaneRank: number;
    warframeArmor?: number;
    warframeMaxEnergy?: number;
    warframeEnergyPercent?: number;
    optimizeMode: OptimizeMode;
    respectCap: boolean;
    allowNonMax: boolean;
    onlyOwned: boolean;
    factionOn: boolean;
    allowCatalyst: boolean;
    allowForma: boolean;
    maxFormaAllowed: number;
    optExilus: boolean;
    optArcane: boolean;
    compatMods: ModEntry[];
    weaponArcanes: ArcaneEntry[];
    ownedSet: Set<string>;
    ownedModMaxRankByUniqueName: Record<string, number>;
    ownedModRankCountsByUniqueName: Record<string, Record<string, number>>;
    ownedModUnknownRankCountsByUniqueName: Record<string, number>;
    ownedArcaneUniqueNames: Set<string>;
    ownedArcaneMaxRankByUniqueName: Record<string, number>;
    excluded: Set<string>;
    precomputedExpectedKillRatePerSecond?: number | null;
}): BuildExportPayload | null {
    const {
        weapon, selectedAttackIdx, goal, conditionalState, targetFaction, targetProfileOverride, targetStatusImmunities, meleeDpsInputs, buildCfg, includeArcaneStats,
        slots, ranks, slotPols, stanceMod, stanceRank, stancePol, formaCount, exilusEnabled, exilusMod, exilusRank, exilusPol, arcane, arcaneRank,
        warframeArmor, warframeMaxEnergy, warframeEnergyPercent,
        optimizeMode, respectCap, allowNonMax, onlyOwned, factionOn, allowCatalyst, allowForma, maxFormaAllowed, optExilus, optArcane,
        compatMods, weaponArcanes, ownedSet, ownedModMaxRankByUniqueName, ownedModRankCountsByUniqueName,
        ownedModUnknownRankCountsByUniqueName, ownedArcaneUniqueNames, ownedArcaneMaxRankByUniqueName, excluded,
        precomputedExpectedKillRatePerSecond,
    } = args;
    if (!weapon) return null;

    const weaponState = applyWeaponConfig(weapon, selectedAttackIdx, buildCfg);
    const selectedAttack = weaponState.weaponWithIntrinsicOptions.attacks.length > 1
        ? weaponState.weaponWithIntrinsicOptions.attacks[selectedAttackIdx] ?? null
        : null;
    const calcWeapon = weaponState.selectedWeapon;

    const effects: (ModEffect | null)[] = [
        ...weaponState.activeIncarnonEffects,
        ...slots.map((m, i) => {
        if (!m) return null;
        const r = ranks[i] ?? m.fusionLimit;
        return m.effectsByRank[r] ?? m.effect;
        }),
    ];
    if (exilusEnabled && exilusMod) {
        effects.push(exilusMod.effectsByRank[exilusRank] ?? exilusMod.effect);
    }
    if (includeArcaneStats && arcane) {
        const ae = getArcaneEffectAtRank(arcane, arcaneRank, warframeArmor, true, { warframeMaxEnergy, warframeEnergyPercent });
        if (ae) effects.push({
            ...emptyEffect(),
            ...ae,
            conditionalEffects: [...(ae.conditionalEffects ?? [])],
        });
    }

    const expectedKillRatePerSecond =
        precomputedExpectedKillRatePerSecond === null
            ? undefined
            : precomputedExpectedKillRatePerSecond !== undefined
              ? precomputedExpectedKillRatePerSecond
              : estimateGalvanizedPerStatusKillRate(
                    calcWeapon,
                    effects,
                    targetFaction ?? "",
                    targetProfileOverride,
                    conditionalState,
                    conditionalState.externalStatusTypeCount ?? 0,
                    conditionalState.externalStatusTypes ?? [],
                    targetStatusImmunities,
                );

    const calculated = calculateBuild(calcWeapon, effects, targetFaction ?? "", {
        conditionalState,
        isEximusTarget: targetProfileOverride?.isEximusTarget,
        targetHasOverguard: getTargetProfileAssumptions(targetFaction ?? "", targetProfileOverride).overguard > 0,
        statusImmuneTypes: targetStatusImmunities,
        statusStackCaps: targetProfileOverride?.statusStackCaps,
        hitLocation: getTargetHitLocationProfile(targetFaction ?? "", targetProfileOverride),
        ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
    });
    const finiteCalculated = hasBurstOnlyConditionalAssumption(conditionalState)
        ? calculateBuild(calcWeapon, effects, targetFaction ?? "", {
            conditionalState: withoutBurstOnlyConditionalAssumptions(conditionalState) ?? conditionalState,
            isEximusTarget: targetProfileOverride?.isEximusTarget,
            targetHasOverguard: getTargetProfileAssumptions(targetFaction ?? "", targetProfileOverride).overguard > 0,
            statusImmuneTypes: targetStatusImmunities,
            statusStackCaps: targetProfileOverride?.statusStackCaps,
            hitLocation: getTargetHitLocationProfile(targetFaction ?? "", targetProfileOverride),
            ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
        })
        : calculated;
    const meleeDpsBaseline = usesMeleeDamageModel(weapon.category) &&
        meleeDpsInputs != null
        ? calculateBuild(calcWeapon, effects, targetFaction ?? "", {
            conditionalState: { mode: "initial" },
            isEximusTarget: targetProfileOverride?.isEximusTarget,
            targetHasOverguard: getTargetProfileAssumptions(targetFaction ?? "", targetProfileOverride).overguard > 0,
            statusImmuneTypes: targetStatusImmunities,
            statusStackCaps: targetProfileOverride?.statusStackCaps,
            hitLocation: getTargetHitLocationProfile(targetFaction ?? "", targetProfileOverride),
            targetStatusState: "initial",
        }).modded
        : null;
    const meleeAverageDps = meleeDpsBaseline && meleeDpsInputs
        ? calculateMeleeAverageDps(meleeDpsBaseline, {
            totalDamageMultiplier: meleeDpsInputs.totalDamageMultiplier,
            totalSlashProcMultiplier: meleeDpsInputs.totalSlashProcMultiplier,
            baseComboLengthSeconds: meleeDpsInputs.baseComboLengthSeconds,
        })
        : null;
    const calculatedWithMeleeDps = {
        ...calculated,
        sustainedDPS: finiteCalculated.sustainedDPS,
        modded: {
            ...calculated.modded,
            dotDamagePerShot: finiteCalculated.modded.dotDamagePerShot,
            dotDamagePerShotByType: finiteCalculated.modded.dotDamagePerShotByType,
            dotDps: finiteCalculated.modded.dotDps,
            dotDpsByType: finiteCalculated.modded.dotDpsByType,
        },
        meleeAverageDps: meleeAverageDps && meleeDpsInputs
            ? {
                totalDamageMultiplier: meleeDpsInputs.totalDamageMultiplier,
                totalSlashProcMultiplier: meleeDpsInputs.totalSlashProcMultiplier,
                baseComboLengthSeconds: meleeDpsInputs.baseComboLengthSeconds,
                directDamage: meleeAverageDps.directDamage,
                forcedSlashDamage: meleeAverageDps.forcedSlashDamage,
                forcedSlashProcEquivalentHits: meleeAverageDps.forcedSlashProcEquivalentHits,
                slashTickCount: meleeAverageDps.slashTickCount,
                averageHit: meleeAverageDps.averageHit,
                averageDps: meleeAverageDps.averageDps,
            }
            : null,
    };
    const math = buildMathBreakdown(
        calcWeapon,
        effects,
        targetFaction ?? "",
        conditionalState,
        targetProfileOverride ?? undefined,
        meleeDpsInputs,
        expectedKillRatePerSecond,
        targetStatusImmunities,
    );
    const ownedModsForExport = onlyOwned
        ? compatMods
            .filter((mod) => ownedSet.has(mod.uniqueName))
            .map((mod) => ({
                name: mod.name,
                uniqueName: mod.uniqueName,
                ownedMaxRank: ownedModMaxRankByUniqueName[mod.uniqueName] ?? mod.fusionLimit,
                ownedRankCounts: ownedModRankCountsByUniqueName[mod.uniqueName] ?? {},
                unrankedCopies: ownedModUnknownRankCountsByUniqueName[mod.uniqueName] ?? 0,
            }))
            .sort((a, b) => a.name.localeCompare(b.name) || a.uniqueName.localeCompare(b.uniqueName))
        : undefined;
    const ownedArcanesForExport = onlyOwned
        ? weaponArcanes
            .filter((arcane) => ownedArcaneUniqueNames.has(arcane.uniqueName))
            .map((arcane) => ({
                name: arcane.name,
                uniqueName: arcane.uniqueName,
                ownedMaxRank: ownedArcaneMaxRankByUniqueName[arcane.uniqueName] ?? arcane.maxRank,
            }))
            .sort((a, b) => a.name.localeCompare(b.name) || a.uniqueName.localeCompare(b.uniqueName))
        : undefined;
    const excludedModsForExport = excluded.size > 0
        ? compatMods
            .filter((mod) => excluded.has(mod.uniqueName))
            .map((mod) => ({
                name: mod.name,
                uniqueName: mod.uniqueName,
            }))
            .sort((a, b) => a.name.localeCompare(b.name) || a.uniqueName.localeCompare(b.uniqueName))
        : undefined;

    return {
        exportedAt: new Date().toISOString(),
        source: "tenno-hub/mod-builder",
        weapon: {
            name: getWeaponDisplayName(weapon),
            uniqueName: weapon.uniqueName,
            category: weapon.category,
            selectedAttack: selectedAttack?.name ?? null,
        },
        assumptions: {
            goal,
            targetFaction,
            targetProfileOverride,
            weaponRank: buildCfg.weaponRank,
            masteryRank: buildCfg.masteryRank,
            hasCatalyst: buildCfg.hasCatalyst,
            formaCount,
            valenceBonusPct: weapon.isProgenitorWeapon ? buildCfg.valenceBonusPct : undefined,
            valenceElement: weapon.isProgenitorWeapon ? buildCfg.valenceElement : null,
            optimizeValenceElement: weapon.isProgenitorWeapon ? buildCfg.optimizeValenceElement : undefined,
            incarnonUnlockedTier: weaponState.incarnonRecord ? getHighestSelectedIncarnonTier(buildCfg.incarnonSelectedOptionsByTier) : undefined,
            incarnonSelectedOptionsByTier: weaponState.incarnonRecord ? buildCfg.incarnonSelectedOptionsByTier : undefined,
            optimizeIncarnonSelections: weaponState.incarnonRecord ? buildCfg.optimizeIncarnonSelections : undefined,
            includeArcaneStats,
            warframeArmor,
            warframeMaxEnergy,
            warframeEnergyPercent,
            selectedAttackIdx,
            meleeStanceCombo: usesMeleeDamageModel(weapon.category) && meleeDpsInputs
                ? {
                    ...meleeDpsInputs,
                    sourceUrl: WIKI_MELEE_STANCE_SOURCE_URL,
                    verifiedAt: WIKI_MELEE_STANCE_VERIFIED_AT,
                }
                : null,
        },
        optimizer: {
            mode: optimizeMode,
            options: {
                respectCapacity: respectCap,
                allowNonMaxRank: allowNonMax,
                ownedOnly: onlyOwned,
                factionFocus: factionOn,
                allowCatalyst,
                allowForma,
                maxFormaAllowed,
                optimizeExilus: optExilus,
                optimizeArcane: optArcane,
                conditionalState,
            },
            pools: {
                compatibleMods: compatMods.length,
                compatibleArcanes: weaponArcanes.length,
                ownedMods: ownedModsForExport,
                ownedArcanes: ownedArcanesForExport,
                excludedMods: excludedModsForExport,
            },
        },
        build: {
            stance: {
                mod: stanceMod?.name ?? null,
                uniqueName: stanceMod?.uniqueName ?? null,
                rank: stanceMod ? stanceRank : 0,
                slotPolarity: stancePol,
                statsLabel: stanceMod ? (stanceMod.statsTextByRank[stanceRank] ?? stanceMod.statsLabel) : null,
            },
            slots: slots.map((m, i) => ({
                slot: i + 1,
                mod: m?.name ?? null,
                uniqueName: m?.uniqueName ?? null,
                rank: m ? (ranks[i] ?? m.fusionLimit) : 0,
                slotPolarity: slotPols[i] ?? "",
                modPolarity: m?.polarity ?? null,
                statsLabel: m ? (m.statsTextByRank[ranks[i] ?? m.fusionLimit] ?? m.statsLabel) : null,
            })),
            exilus: {
                enabled: exilusEnabled,
                mod: exilusMod?.name ?? null,
                uniqueName: exilusMod?.uniqueName ?? null,
                rank: exilusMod ? exilusRank : 0,
                slotPolarity: exilusPol,
                statsLabel: exilusMod ? (exilusMod.statsTextByRank[exilusRank] ?? exilusMod.statsLabel) : null,
            },
            arcane: {
                mod: arcane?.name ?? null,
                uniqueName: arcane?.uniqueName ?? null,
                rank: arcane ? arcaneRank : 0,
                statsLabel: arcane ? (arcane.statsByRank[arcaneRank] ?? arcane.statsLabel) : null,
            },
        },
        calculated: calculatedWithMeleeDps,
        math,
    };
}
