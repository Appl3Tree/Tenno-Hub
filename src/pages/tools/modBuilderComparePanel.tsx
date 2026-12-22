import { useMemo } from "react";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { WorkspaceAction, WorkspacePanel, WorkspaceStat } from "../../components/workspace/WorkspaceChrome";
import type { ArcaneEntry } from "../../domain/catalog/arcaneCatalog";
import { emptyEffect, type ModEffect, type ModEntry } from "../../domain/catalog/modCatalog";
import { supportsStanceLikeMods, type WeaponEntry } from "../../domain/catalog/weaponCatalog";
import { getArcaneEffectAtRank } from "../../domain/logic/arcaneEffects";
import { getTargetProfileAssumptions, scoreStrictFixedWindowDps, type TargetProfileOverride } from "../../domain/logic/buildOptimizer";
import { computeCapacity, countPolarityChanges, type CapacityConfig } from "../../domain/logic/capacityCalc";
import { calculateBuild, calculateBuildForExpectedEncounter, withoutBurstOnlyConditionalAssumptions, type ConditionalState } from "../../domain/logic/damageCalc";
import type { StatusDamageType } from "../../domain/logic/damageRuleset";
import type { ExternalStatusType } from "../../domain/logic/uniqueStatusRules";
import type { SavedBuild } from "../../domain/models/userState";
import {
    SLOT_COUNT,
    applyWeaponConfig,
    getBuilderDisplayModName,
    getHighestSelectedIncarnonTier,
    getTargetHitLocationProfile,
    hasBurstOnlyConditionalAssumption,
    type BuildCfg,
    type ValenceElement,
} from "./modBuilderHelpers";
import { estimateGalvanizedPerStatusKillRate, simulateBuilderTargetEncounter } from "./modBuilderMath";

export interface ModBuilderBuildSnapshot {
    id: string;
    label: string;
    slots: (ModEntry | null)[];
    ranks: number[];
    slotPols: string[];
    stanceMod: ModEntry | null;
    stanceRank: number;
    stancePol: string;
    hasExilus: boolean;
    exilusMod: ModEntry | null;
    exilusRank: number;
    exilusPol: string;
    arcane1: ArcaneEntry | null;
    arcane1Rank: number;
    buildCfg: BuildCfg;
}

export interface ModBuilderCompareMetrics {
    burstDps: number | null;
    sustainedDps: number | null;
    fiveSecondAverageDps: number | null;
    expectedTtkSeconds: number | null;
    formaCount: number;
    capacityUsed: number;
    capacityTotal: number;
}

export interface ModBuilderCompareSlotItem {
    key: string;
    name: string;
    rank: number;
    catalogId?: string;
    entityKind: "mod" | "arcane";
    customWeaponId?: string;
    customWeaponName?: string;
}

export interface ModBuilderCompareSnapshot {
    label: string;
    metrics: ModBuilderCompareMetrics;
    items: ModBuilderCompareSlotItem[];
}

export interface ModBuilderCompareContext {
    weapon: WeaponEntry;
    selectedAttackIdx: number;
    includeArcaneStats: boolean;
    warframeArmor: number | undefined;
    arcaneEnergyContext: { warframeMaxEnergy?: number; warframeEnergyPercent?: number };
    factionOn: boolean;
    faction: string;
    targetProfileOverride: TargetProfileOverride | undefined;
    conditionalState: ConditionalState;
    targetStatusImmunities: StatusDamageType[];
    externalStatusTypeCount: number;
    externalStatusTypes: ExternalStatusType[];
    scoreUnavailable: boolean;
    sustainedUnavailable: boolean;
    finiteUnavailable: boolean;
}

export interface ModBuilderComparePanelProps {
    context: ModBuilderCompareContext;
    buildA: ModBuilderBuildSnapshot;
    candidatesB: ModBuilderBuildSnapshot[];
    selectedBuildBId: string;
    onSelectBuildB: (id: string) => void;
    onApplyBuildB: (snapshot: ModBuilderBuildSnapshot) => void;
    onSwapBuilds?: (snapshot: ModBuilderBuildSnapshot) => void;
    onClose: () => void;
}

// eslint-disable-next-line react-refresh/only-export-components
export function savedBuildToCompareSnapshot(
    build: SavedBuild,
    weapon: WeaponEntry,
    compatMods: ModEntry[],
    stanceMods: ModEntry[],
    weaponArcanes: ArcaneEntry[],
    masteryRank: number,
    fallbackCfg: BuildCfg,
): ModBuilderBuildSnapshot {
    const mods = build.slotModUniqueNames.map((un) => compatMods.find((m) => m.uniqueName === un) ?? null);
    const slots = [...mods, ...Array(SLOT_COUNT).fill(null)].slice(0, SLOT_COUNT) as (ModEntry | null)[];
    const ranks = slots.map((mod, idx) => (mod ? (build.slotRanks?.[idx] ?? mod.fusionLimit) : 0));
    const slotPols = [...build.slotPolarities, ...Array(SLOT_COUNT).fill("")].slice(0, SLOT_COUNT);
    const stanceMod = build.stanceModUniqueName ? stanceMods.find((m) => m.uniqueName === build.stanceModUniqueName) ?? null : null;
    const stanceRank = stanceMod ? (build.stanceRank ?? stanceMod.fusionLimit) : 0;
    const stancePol = build.stancePol ?? weapon.stancePolarity ?? "";
    const exilusMod = build.exilusModUniqueName ? compatMods.find((m) => m.uniqueName === build.exilusModUniqueName) ?? null : null;
    const exilusRank = exilusMod ? (build.exilusRank ?? exilusMod.fusionLimit) : 0;
    const arcane1 = build.arcane1UniqueName ? weaponArcanes.find((a) => a.uniqueName === build.arcane1UniqueName) ?? null : null;
    const arcane1Rank = arcane1 ? (build.arcane1Rank ?? 0) : 0;
    const incarnonSelected = build.incarnonSelectedOptionsByTier ?? fallbackCfg.incarnonSelectedOptionsByTier;
    return {
        id: `saved:${build.id}`,
        label: build.name,
        slots,
        ranks,
        slotPols,
        stanceMod,
        stanceRank,
        stancePol,
        hasExilus: build.hasExilus ?? Boolean(exilusMod),
        exilusMod,
        exilusRank,
        exilusPol: build.exilusPol ?? "",
        arcane1,
        arcane1Rank,
        buildCfg: {
            weaponRank: build.weaponRank,
            hasCatalyst: build.hasCatalyst,
            masteryRank,
            valenceBonusPct: build.valenceBonusPct ?? fallbackCfg.valenceBonusPct,
            valenceElement: (build.valenceElement as ValenceElement | undefined) ?? fallbackCfg.valenceElement,
            optimizeValenceElement: build.optimizeValenceElement ?? false,
            incarnonUnlockedTier: getHighestSelectedIncarnonTier(incarnonSelected) || build.incarnonUnlockedTier || 0,
            incarnonSelectedOptionsByTier: incarnonSelected,
            optimizeIncarnonSelections: build.optimizeIncarnonSelections ?? false,
        },
    };
}

// eslint-disable-next-line react-refresh/only-export-components
export function computeCompareSnapshot(
    snapshot: ModBuilderBuildSnapshot,
    context: ModBuilderCompareContext,
): ModBuilderCompareSnapshot {
    const {
        weapon,
        selectedAttackIdx,
        includeArcaneStats,
        warframeArmor,
        arcaneEnergyContext,
        factionOn,
        faction,
        targetProfileOverride,
        conditionalState,
        targetStatusImmunities,
        externalStatusTypeCount,
        externalStatusTypes,
        scoreUnavailable,
        sustainedUnavailable,
        finiteUnavailable,
    } = context;
    const targetFaction = factionOn ? faction : "";
    const weaponState = applyWeaponConfig(weapon, selectedAttackIdx, snapshot.buildCfg);
    const calcWeapon = weaponState.selectedWeapon;

    const includesStance = supportsStanceLikeMods(weapon);
    const allSlots: (ModEntry | null)[] = [
        ...(includesStance && snapshot.stanceMod ? [snapshot.stanceMod] : []),
        ...snapshot.slots,
        ...(snapshot.hasExilus ? [snapshot.exilusMod] : []),
    ];
    const allPols: string[] = [
        ...(includesStance && snapshot.stanceMod ? [snapshot.stancePol] : []),
        ...snapshot.slotPols,
        ...(snapshot.hasExilus ? [snapshot.exilusPol] : []),
    ];
    const allRanks: number[] = [
        ...(includesStance && snapshot.stanceMod ? [snapshot.stanceRank] : []),
        ...snapshot.ranks,
        ...(snapshot.hasExilus ? [snapshot.exilusRank] : []),
    ];

    const defaultMainPolarities = [...weapon.polarities];
    while (defaultMainPolarities.length < SLOT_COUNT) defaultMainPolarities.push("");
    const includesExilus = snapshot.hasExilus || Boolean(snapshot.exilusMod);
    const formaCount = countPolarityChanges(
        [
            ...defaultMainPolarities,
            ...(includesStance ? [weapon.stancePolarity ?? ""] : []),
            ...(includesExilus ? [""] : []),
        ],
        [
            ...snapshot.slotPols,
            ...(includesStance ? [snapshot.stancePol] : []),
            ...(includesExilus ? [snapshot.exilusPol] : []),
        ],
    );

    const capacityCfg: CapacityConfig = {
        weaponRank: snapshot.buildCfg.weaponRank,
        hasCatalyst: snapshot.buildCfg.hasCatalyst,
        masteryRank: snapshot.buildCfg.masteryRank,
        canOverLevel: weapon.canOverLevel ?? false,
    };
    const capacity = computeCapacity(capacityCfg, allPols.map((polarity) => ({ polarity })), allSlots, allRanks);
    const capacityTotal = capacity.totalCapacity + capacity.auraGrant;
    const capacityUsed = capacityTotal - capacity.remainingCapacity;

    const baseEffects: (ModEffect | null)[] = [
        ...weaponState.activeIncarnonEffects,
        ...allSlots.map((mod, idx) => (mod ? (mod.effectsByRank[allRanks[idx] ?? mod.fusionLimit] ?? mod.effect) : null)),
    ];
    const arcaneEffect = includeArcaneStats && snapshot.arcane1
        ? getArcaneEffectAtRank(snapshot.arcane1, snapshot.arcane1Rank, warframeArmor, true, arcaneEnergyContext)
        : null;
    const effects: (ModEffect | null)[] = arcaneEffect
        ? [...baseEffects, { ...emptyEffect(), ...arcaneEffect, conditionalEffects: [...(arcaneEffect.conditionalEffects ?? [])] }]
        : baseEffects;

    const targetAssumptions = getTargetProfileAssumptions(targetFaction, targetProfileOverride);
    const hitLocation = getTargetHitLocationProfile(targetFaction, targetProfileOverride);
    const calcOptions = {
        conditionalState,
        isEximusTarget: targetProfileOverride?.isEximusTarget,
        targetHasOverguard: targetAssumptions.overguard > 0,
        statusImmuneTypes: targetStatusImmunities,
        statusStackCaps: targetProfileOverride?.statusStackCaps,
        hitLocation,
    };
    const activeMetrics = calculateBuild(calcWeapon, effects, targetFaction, calcOptions);
    const finiteMetrics = hasBurstOnlyConditionalAssumption(conditionalState)
        ? calculateBuild(calcWeapon, effects, targetFaction, {
            ...calcOptions,
            conditionalState: withoutBurstOnlyConditionalAssumptions(conditionalState) ?? conditionalState,
        })
        : activeMetrics;

    let expectedTtkSeconds: number | null = null;
    let fiveSecondAverageDps: number | null = null;
    if (!finiteUnavailable && !calcWeapon.selectedAttackAutoSpoolTimingLimitation) {
        const expectedKillRatePerSecond = estimateGalvanizedPerStatusKillRate(
            calcWeapon,
            effects,
            targetFaction,
            targetProfileOverride,
            conditionalState,
            externalStatusTypeCount,
            externalStatusTypes,
            targetStatusImmunities,
        );
        const encounterMetrics = calculateBuildForExpectedEncounter(calcWeapon, effects, targetFaction, {
            conditionalState,
            targetHasOverguard: targetAssumptions.overguard > 0,
            statusImmuneTypes: targetStatusImmunities,
            statusStackCaps: targetProfileOverride?.statusStackCaps,
            hitLocation,
            targetStatusState: "initial",
            ...(Number.isFinite(expectedKillRatePerSecond) ? { expectedKillRatePerSecond } : {}),
        });
        const encounter = simulateBuilderTargetEncounter(calcWeapon, encounterMetrics.modded, {
            targetAssumptions,
            targetFaction,
            targetProfileOverride,
            statusImmuneTypes: targetStatusImmunities,
            externalStatusTypeCount,
            externalStatusTypes,
            conditionalState,
        });
        expectedTtkSeconds = encounter.timeToKillSeconds;
        const windowScore = scoreStrictFixedWindowDps(
            calcWeapon,
            baseEffects,
            targetFaction,
            targetProfileOverride,
            conditionalState,
            arcaneEffect,
        );
        fiveSecondAverageDps = Number.isFinite(windowScore) ? windowScore : null;
    }

    const weaponCatalogId = `items:${weapon.sourceUniqueName ?? weapon.uniqueName}`;
    const toModCompareItem = (mod: ModEntry, rank: number): ModBuilderCompareSlotItem =>
        mod.compatBucket === "Riven"
            ? {
                key: mod.uniqueName,
                name: getBuilderDisplayModName(mod),
                rank,
                catalogId: mod.path.startsWith("__riven_") ? undefined : `rivens:${mod.path}`,
                entityKind: "mod",
                customWeaponId: weaponCatalogId,
                customWeaponName: weapon.name,
            }
            : {
                key: mod.uniqueName,
                name: getBuilderDisplayModName(mod),
                rank,
                catalogId: `mods:${mod.path}`,
                entityKind: "mod",
            };

    const items: ModBuilderCompareSlotItem[] = [];
    if (includesStance && snapshot.stanceMod) {
        items.push(toModCompareItem(snapshot.stanceMod, snapshot.stanceRank));
    }
    snapshot.slots.forEach((mod, idx) => {
        if (mod) items.push(toModCompareItem(mod, snapshot.ranks[idx] ?? mod.fusionLimit));
    });
    if (snapshot.hasExilus && snapshot.exilusMod) {
        items.push(toModCompareItem(snapshot.exilusMod, snapshot.exilusRank));
    }
    if (snapshot.arcane1) {
        items.push({
            key: snapshot.arcane1.uniqueName,
            name: snapshot.arcane1.name,
            rank: snapshot.arcane1Rank,
            catalogId: `items:${snapshot.arcane1.uniqueName}`,
            entityKind: "arcane",
        });
    }

    return {
        label: snapshot.label,
        metrics: {
            burstDps: scoreUnavailable ? null : activeMetrics.burstDPS,
            sustainedDps: sustainedUnavailable ? null : finiteMetrics.sustainedDPS,
            fiveSecondAverageDps,
            expectedTtkSeconds,
            formaCount,
            capacityUsed,
            capacityTotal,
        },
        items,
    };
}

function formatMetric(value: number | null | undefined, unit = "", decimals = 1): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return "—";
    return `${value.toLocaleString("en-US", { maximumFractionDigits: decimals })}${unit}`;
}

function formatSignedDelta(value: number | null | undefined, unit = "", decimals = 1): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return "—";
    const sign = value > 0 ? "+" : "";
    return `${sign}${value.toLocaleString("en-US", { maximumFractionDigits: decimals })}${unit}`;
}

function deltaPercent(a: number | null | undefined, b: number | null | undefined): number | null {
    if (a === null || a === undefined || b === null || b === undefined || !Number.isFinite(a) || !Number.isFinite(b) || a === 0) return null;
    return ((b - a) / Math.abs(a)) * 100;
}

function deltaChipClasses(delta: number | null, lowerIsBetter = false): string {
    if (delta === null || Math.abs(delta) < 1e-6) {
        return "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]";
    }
    const favorable = lowerIsBetter ? delta < 0 : delta > 0;
    return favorable
        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
        : "border-rose-500/40 bg-rose-500/10 text-rose-500";
}

function computeSlotDiffs(a: ModBuilderCompareSnapshot, b: ModBuilderCompareSnapshot) {
    const mapA = new Map<string, ModBuilderCompareSlotItem>();
    const mapB = new Map<string, ModBuilderCompareSlotItem>();
    for (const item of a.items) {
        const existing = mapA.get(item.key);
        if (!existing || item.rank > existing.rank) mapA.set(item.key, item);
    }
    for (const item of b.items) {
        const existing = mapB.get(item.key);
        if (!existing || item.rank > existing.rank) mapB.set(item.key, item);
    }

    const chips: Array<{ id: string; text: string; tone: "added" | "removed" | "rank"; item: ModBuilderCompareSlotItem }> = [];
    for (const [key, itemB] of mapB) {
        const itemA = mapA.get(key);
        if (!itemA) {
            chips.push({ id: `add:${key}`, text: `+${itemB.name} R${itemB.rank}`, tone: "added", item: itemB });
        } else if (itemB.rank !== itemA.rank) {
            const rankDelta = itemB.rank - itemA.rank;
            chips.push({ id: `rank:${key}`, text: `${itemB.name} ${rankDelta > 0 ? "+" : ""}${rankDelta} Rank`, tone: "rank", item: itemB });
        }
    }
    for (const [key, itemA] of mapA) {
        if (!mapB.has(key)) {
            chips.push({ id: `rem:${key}`, text: `-${itemA.name}`, tone: "removed", item: itemA });
        }
    }
    return chips;
}

export function ModBuilderComparePanel({
    context,
    buildA,
    candidatesB,
    selectedBuildBId,
    onSelectBuildB,
    onApplyBuildB,
    onSwapBuilds,
    onClose,
}: ModBuilderComparePanelProps) {
    const selectedB = useMemo(
        () => candidatesB.find((candidate) => candidate.id === selectedBuildBId) ?? candidatesB[0] ?? null,
        [candidatesB, selectedBuildBId],
    );
    const snapshotA = useMemo(() => computeCompareSnapshot(buildA, context), [buildA, context]);
    const snapshotB = useMemo(
        () => (selectedB ? computeCompareSnapshot(selectedB, context) : null),
        [selectedB, context],
    );

    const rows = useMemo(() => {
        if (!snapshotB) return [];
        return [
            { label: "Burst DPS", a: snapshotA.metrics.burstDps, b: snapshotB.metrics.burstDps, unit: "", decimals: 0, percent: true, lowerIsBetter: false },
            { label: "Sustained DPS", a: snapshotA.metrics.sustainedDps, b: snapshotB.metrics.sustainedDps, unit: "", decimals: 0, percent: true, lowerIsBetter: false },
            { label: "5s Avg DPS", a: snapshotA.metrics.fiveSecondAverageDps, b: snapshotB.metrics.fiveSecondAverageDps, unit: "", decimals: 0, percent: true, lowerIsBetter: false },
            { label: "Expected TTK", a: snapshotA.metrics.expectedTtkSeconds, b: snapshotB.metrics.expectedTtkSeconds, unit: "s", decimals: 2, percent: true, lowerIsBetter: true },
            { label: "Forma count", a: snapshotA.metrics.formaCount, b: snapshotB.metrics.formaCount, unit: " Forma", decimals: 0, percent: false, lowerIsBetter: true },
            { label: "Capacity usage", a: snapshotA.metrics.capacityUsed, b: snapshotB.metrics.capacityUsed, unit: "", decimals: 0, percent: false, lowerIsBetter: true },
        ];
    }, [snapshotA, snapshotB]);

    const slotDiffs = useMemo(
        () => (snapshotB ? computeSlotDiffs(snapshotA, snapshotB) : []),
        [snapshotA, snapshotB],
    );

    return (
        <WorkspacePanel className="space-y-4 p-4" aria-labelledby="mod-builder-compare-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">
                        Compare A / B
                    </div>
                    <h2 id="mod-builder-compare-title" className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)]">
                        {snapshotA.label} vs {snapshotB ? snapshotB.label : "Select Build B"}
                    </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {candidatesB.length > 0 && (
                        <label className="flex items-center gap-2 text-xs text-[color:var(--wf-text-muted)]">
                            <span>Build B</span>
                            <select
                                value={selectedB?.id ?? ""}
                                onChange={(event) => onSelectBuildB(event.target.value)}
                                className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5 text-xs text-[color:var(--wf-text)]"
                            >
                                {candidatesB.map((candidate) => (
                                    <option key={candidate.id} value={candidate.id}>{candidate.label}</option>
                                ))}
                            </select>
                        </label>
                    )}
                    {selectedB && (
                        <WorkspaceAction
                            onClick={() => onApplyBuildB(selectedB)}
                            className="border-[color:var(--wf-accent-primary)] text-[color:var(--wf-accent-text)]"
                        >
                            Apply Build B to Active
                        </WorkspaceAction>
                    )}
                    {selectedB && onSwapBuilds && (
                        <WorkspaceAction onClick={() => onSwapBuilds(selectedB)}>
                            Swap A ↔ B
                        </WorkspaceAction>
                    )}
                    <WorkspaceAction onClick={onClose}>
                        Swap / Close Compare
                    </WorkspaceAction>
                </div>
            </div>

            {!snapshotB ? (
                <div className="rounded-2xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-6 text-center text-sm text-[color:var(--wf-text-muted)]">
                    Save a build for this weapon or run Auto Optimize to compare Build A against Build B.
                </div>
            ) : (
                <>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <WorkspaceStat
                            label="Build A · Current Active Build"
                            value={snapshotA.label}
                            hint={`${snapshotA.metrics.capacityUsed}/${snapshotA.metrics.capacityTotal} Capacity · ${snapshotA.metrics.formaCount} Forma`}
                        />
                        <WorkspaceStat
                            label="Build B · Comparison"
                            value={snapshotB.label}
                            hint={`${snapshotB.metrics.capacityUsed}/${snapshotB.metrics.capacityTotal} Capacity · ${snapshotB.metrics.formaCount} Forma`}
                        />
                    </div>

                    <div className="overflow-x-auto rounded-2xl border border-[color:var(--wf-border-subtle)]">
                        <table className="w-full min-w-[34rem] text-sm">
                            <thead className="bg-[color:var(--wf-surface-soft)] text-left text-[11px] uppercase tracking-[0.12em] text-[color:var(--wf-text-dim)]">
                                <tr>
                                    <th className="px-3 py-2">Metric</th>
                                    <th className="px-3 py-2 text-right">Build A</th>
                                    <th className="px-3 py-2 text-right">Build B</th>
                                    <th className="px-3 py-2 text-right">Delta (B vs A)</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[color:var(--wf-border-subtle)]">
                                {rows.map((metric) => {
                                    const difference =
                                        metric.a !== null && metric.b !== null && Number.isFinite(metric.a) && Number.isFinite(metric.b)
                                            ? metric.b - metric.a
                                            : null;
                                    const pct = metric.percent ? deltaPercent(metric.a, metric.b) : null;
                                    const chipText = pct !== null
                                        ? `${formatSignedDelta(pct, "%", 1)}${metric.unit ? ` (${formatSignedDelta(difference, metric.unit, metric.decimals)})` : ""}`
                                        : formatSignedDelta(difference, metric.unit, metric.decimals);
                                    return (
                                        <tr key={metric.label}>
                                            <th className="px-3 py-2 text-left font-medium text-[color:var(--wf-text)]">{metric.label}</th>
                                            <td className="px-3 py-2 text-right font-mono text-[color:var(--wf-text-muted)]">
                                                {formatMetric(metric.a, metric.unit, metric.decimals)}
                                            </td>
                                            <td className="px-3 py-2 text-right font-mono text-[color:var(--wf-text-strong)]">
                                                {formatMetric(metric.b, metric.unit, metric.decimals)}
                                            </td>
                                            <td className="px-3 py-2 text-right">
                                                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-xs ${deltaChipClasses(pct ?? difference, metric.lowerIsBetter)}`}>
                                                    {chipText}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    <div>
                        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                            Mod &amp; Arcane slot diff
                        </div>
                        {slotDiffs.length > 0 ? (
                            <div className="mt-2 flex flex-wrap gap-2">
                                {slotDiffs.map((diff) => (
                                    <span
                                        key={diff.id}
                                        className={[
                                            "inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-1 pr-2.5 text-xs font-medium",
                                            diff.tone === "added"
                                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                                                : diff.tone === "removed"
                                                    ? "border-rose-500/40 bg-rose-500/10 text-rose-500"
                                                    : "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]",
                                        ].join(" ")}
                                    >
                                        <CatalogThumb
                                            catalogId={diff.item.catalogId}
                                            entityKind={diff.item.entityKind}
                                            customWeaponId={diff.item.customWeaponId}
                                            customWeaponName={diff.item.customWeaponName}
                                            name={diff.item.name}
                                            size="xs"
                                        />
                                        <span>{diff.text}</span>
                                    </span>
                                ))}
                            </div>
                        ) : (
                            <div className="mt-2 text-sm text-[color:var(--wf-text-muted)]">No mod or arcane slot changes.</div>
                        )}
                    </div>
                </>
            )}
        </WorkspacePanel>
    );
}
