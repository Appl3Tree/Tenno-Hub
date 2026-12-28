import { useEffect, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { CatalogThumb } from "../../components/media/CatalogThumb";
import { WorkspacePanel } from "../../components/workspace/WorkspaceChrome";
import { type WeaponCategory, type WeaponEntry, getWeaponCatalog, getWeaponDisplayName } from "../../domain/catalog/weaponCatalog";
import { getArcanesForWeapon, type ArcaneEntry } from "../../domain/catalog/arcaneCatalog";
import { type ModEntry, type ModEffect, emptyEffect, getUnmodeledDamageEffectLines, sortBuilderModsForDisplay } from "../../domain/catalog/modCatalog";
import { getArcaneEffectAtRank } from "../../domain/logic/arcaneEffects";
import { calculateBuild, withoutBurstOnlyConditionalAssumptions, type ConditionalState } from "../../domain/logic/damageCalc";
import { getTargetProfileAssumptions, type TargetProfileOverride } from "../../domain/logic/buildOptimizer";
import { getSentientIncisionDamageType } from "../../domain/logic/sentientIncision";
import { type SavedBuild, type SavedBuildPlannerConfig } from "../../domain/models/userState";
import { getModRankInventorySnapshot } from "../../domain/logic/modInventory";
import ModRankInventoryEditor from "../../components/ModRankInventoryEditor";
import { getHighestOwnedArcaneRankWithFallback } from "../../domain/logic/arcaneInventory";
import { effectiveDrain } from "../../domain/logic/capacityCalc";
import { getIncarnonRecordForWeapon } from "../../domain/catalog/incarnonCatalog";
import { useTrackerStore } from "../../store/store";
import { averageDamageLabel, actionRateLabel, fmt } from "./modBuilderExport";
import {
    EMPTY_ARCANE_RANKS,
    EMPTY_COUNTS,
    EMPTY_MOD_RANK_COUNTS,
    EMPTY_MOD_RANKS,
    EMPTY_MOD_UNKNOWN_RANK_COUNTS,
    EMPTY_SAVED_BUILDS,
    POLARITY_OPTS,
    PolarityIcon,
    WEAPON_FILTER_OPTIONS,
    applyWeaponConfig,
    getBuilderDisplayModName,
    getHighestSelectedIncarnonTier,
    getTargetHitLocationProfile,
    hasBurstOnlyConditionalAssumption,
    normalizeArcaneDisplayText,
    uid,
    type BuildCfg,
    type ValenceElement,
} from "./modBuilderHelpers";
import {
    ACID_SHELLS_MOD_PATH,
    THERMAGNETIC_SHELLS_MOD_PATH,
    VULCAN_BLITZ_MOD_PATH,
    getUnmodeledDamageEffectBadgeLabel,
    getUnmodeledDamageEffectSourceUrl,
    getUnmodeledScoringEffectLines,
    isAcidShellsBurstContextSupported,
    isThermomagneticShellsBurstContextSupported,
    isVulcanBlitzBurstContextSupported,
} from "../../domain/catalog/modEffectUtils";
import { SHARED_BUILD_V1_SCOPE, SHARED_BUILD_V2_SCOPE } from "./modBuilderShare";

const ACTION_FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-accent-primary)]";
const ACTION_BUTTON = `min-h-11 rounded-lg px-2.5 text-xs transition-colors hover:bg-[color:var(--wf-hover)] ${ACTION_FOCUS}`;
const INPUT_STYLE = `min-h-11 w-full rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-2.5 text-xs text-[color:var(--wf-text)] ${ACTION_FOCUS}`;
const PICKER_PANEL = "wf-popover absolute top-full z-50 mt-1 rounded-xl border shadow-xl";

function useDisclosure() {
    const [open, setOpen] = useState(false);
    const panelId = useId();
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const pointerInsideRef = useRef(false);
    useEffect(() => {
        if (!open) {
            pointerInsideRef.current = false;
            return;
        }
        const closeOnOutsidePointer = (event: PointerEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) {
                pointerInsideRef.current = false;
                setOpen(false);
            }
        };
        const clearPointerInside = () => {
            pointerInsideRef.current = false;
        };
        document.addEventListener("pointerdown", closeOnOutsidePointer);
        window.addEventListener("pointerup", clearPointerInside);
        window.addEventListener("pointercancel", clearPointerInside);
        return () => {
            pointerInsideRef.current = false;
            document.removeEventListener("pointerdown", closeOnOutsidePointer);
            window.removeEventListener("pointerup", clearPointerInside);
            window.removeEventListener("pointercancel", clearPointerInside);
        };
    }, [open]);
    function closeAndRestoreFocus() {
        pointerInsideRef.current = false;
        triggerRef.current?.focus();
        setOpen(false);
    }
    return {
        open,
        panelId,
        closeAndRestoreFocus,
        trigger: {
            ref: triggerRef,
            "aria-expanded": open,
            "aria-controls": open ? panelId : undefined,
            onClick: () => setOpen((previous) => !previous),
        },
        root: {
            ref: rootRef,
            onPointerDownCapture: () => {
                pointerInsideRef.current = true;
            },
            onBlur: (event: FocusEvent<HTMLDivElement>) => {
                if (!open) return;
                const next = event.relatedTarget as Node | null;
                if (next && event.currentTarget.contains(next)) return;
                if (!next && pointerInsideRef.current) return;
                setOpen(false);
            },
            onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
                if (!open || event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                closeAndRestoreFocus();
            },
        },
    };
}

export function PolarityPicker({ value, slotName, onChange }: { value: string; slotName: string; onChange: (p: string) => void }) {
    const picker = useDisclosure();
    return (
        <div className="relative" {...picker.root}>
            <button type="button" {...picker.trigger}
                className={`${ACTION_BUTTON} flex min-w-11 items-center justify-center border border-[color:var(--wf-border-strong)]`}
                aria-label={`Change ${slotName} polarity`}
                title={`Current polarity: ${POLARITY_OPTS.find((option) => option.key === value)?.label ?? value}`}>
                {value ? <PolarityIcon polarity={value} className="w-3.5 h-3.5" /> : <span aria-hidden="true" className="text-[color:var(--wf-text-disabled)]">○</span>}
            </button>
            {picker.open && (
                <div id={picker.panelId} className={`${PICKER_PANEL} left-0 w-32 p-1`}>
                    {POLARITY_OPTS.map(option => (
                        <button type="button" key={option.key} aria-pressed={option.key === value}
                            onClick={() => { onChange(option.key); picker.closeAndRestoreFocus(); }}
                            className={`${ACTION_BUTTON} flex w-full items-center gap-2 ${option.key === value ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]" : ""}`}>
                            <span aria-hidden="true" className="flex w-5 justify-center">
                                {option.key ? <PolarityIcon polarity={option.key} className="w-3.5 h-3.5" /> : "○"}
                            </span>
                            {option.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

function SlotRankPicker({ name, rank, maxRank, onChange }: { name: string; rank: number; maxRank: number; onChange: (rank: number) => void }) {
    const picker = useDisclosure();
    const sliderRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (picker.open) sliderRef.current?.focus();
    }, [picker.open]);
    return (
        <div className="relative" {...picker.root}>
            <button type="button" {...picker.trigger} aria-label={`Change rank for ${name}`}
                className={`${ACTION_BUTTON} border border-[color:var(--wf-border-strong)] font-mono text-[color:var(--wf-text)]`}>
                Rank {rank}/{maxRank}
            </button>
            {picker.open && (
                <div id={picker.panelId} className={`${PICKER_PANEL} left-0 w-40 px-3`}>
                    <input ref={sliderRef} aria-label={`${name} rank`} type="range" min={0} max={maxRank} value={rank}
                        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
                        className={`block min-h-11 w-full cursor-pointer accent-blue-500 ${ACTION_FOCUS}`} />
                </div>
            )}
        </div>
    );
}

export function OptimizerProgress({ phase }: { phase: string }) {
    const [startedAt] = useState(Date.now);
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setElapsedSeconds((Date.now() - startedAt) / 1000), 500);
        return () => clearInterval(timer);
    }, [startedAt]);
    return (
        <div className="mt-2 text-right text-[11px] text-[color:var(--wf-text-muted)]">
            <span role="status">{phase}</span>
            {elapsedSeconds >= 1 && <span aria-hidden="true"> ({elapsedSeconds.toFixed(1)}s)</span>}
        </div>
    );
}

export function BuildShareDisclosure({ canCopyLink, customRivenSlotted, canExport, copyingImage, imageCopied, jsonCopied, feedback, onCopyLink, onImport, onShareImage, onCopyJson }: {
    canCopyLink: boolean;
    customRivenSlotted: boolean;
    canExport: boolean;
    copyingImage: boolean;
    imageCopied: boolean;
    jsonCopied: boolean;
    feedback: string | null;
    onCopyLink: () => void;
    onImport: (code: string) => Promise<boolean>;
    onShareImage: () => void;
    onCopyJson: () => void;
}) {
    const disclosure = useDisclosure();
    const [importOpen, setImportOpen] = useState(false);
    const [code, setCode] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);
    const importId = useId();
    useEffect(() => {
        if (disclosure.open && importOpen) inputRef.current?.focus();
    }, [disclosure.open, importOpen]);
    const actionClass = `${ACTION_BUTTON} w-full text-left text-[color:var(--wf-text)] disabled:opacity-40`;
    return (
        <div className="relative" {...disclosure.root}>
            <button type="button" {...disclosure.trigger} className={`${ACTION_BUTTON} rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)]`}
                onClick={() => { setImportOpen(false); disclosure.trigger.onClick(); }}>
                Share / Export <span aria-hidden="true">{disclosure.open ? "▴" : "▾"}</span>
            </button>
            {disclosure.open && (
                <div id={disclosure.panelId} className="wf-popover z-50 mt-1 w-72 max-w-[calc(100vw-3rem)] rounded-xl border p-2 shadow-xl sm:absolute sm:right-0 sm:top-full">
                    <p className="px-2.5 py-1 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">{SHARED_BUILD_V2_SCOPE}</p>
                    {customRivenSlotted && <p className="px-2.5 py-1 text-xs text-amber-300">Remove the custom Riven to copy a share link.</p>}
                    <button type="button" onClick={onCopyLink} disabled={!canCopyLink || customRivenSlotted} className={actionClass}>Copy Share Link</button>
                    <button type="button" onClick={() => setImportOpen((previous) => !previous)} aria-expanded={importOpen}
                        aria-controls={importOpen ? importId : undefined} className={actionClass}>Import Code</button>
                    {importOpen && (
                        <form id={importId} className="space-y-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2"
                            onSubmit={(event) => {
                                event.preventDefault();
                                void onImport(code).then((loaded) => {
                                    if (!loaded) return;
                                    setCode("");
                                    setImportOpen(false);
                                    disclosure.closeAndRestoreFocus();
                                });
                            }}>
                            <label className="block text-xs text-[color:var(--wf-text)]" htmlFor={`${importId}-input`}>Paste share link or code</label>
                            <input id={`${importId}-input`} ref={inputRef} value={code} onChange={(event) => setCode(event.currentTarget.value)} className={INPUT_STYLE} />
                            <button type="submit" disabled={!code.trim()} className={`${actionClass} border border-[color:var(--wf-accent-primary)]`}>Load Build</button>
                        </form>
                    )}
                    {feedback && <p role="status" className="px-2.5 py-1 text-xs text-[color:var(--wf-text)]">{feedback}</p>}
                    <button type="button" onClick={onShareImage} disabled={!canExport || copyingImage} className={actionClass}>
                        {copyingImage ? "Generating Image…" : imageCopied ? "Shared Build Image" : "Share Build Image"}
                    </button>
                    <button type="button" onClick={onCopyJson} disabled={!canExport} className={actionClass}>
                        {jsonCopied ? "Copied Build JSON" : "Copy Build JSON"}
                    </button>
                </div>
            )}
        </div>
    );
}

export function SharedBuildNotice({ version, weaponName, hasMissingSelections, onDismiss, onSaveCopy }: {
    version: 1 | 2;
    weaponName: string;
    hasMissingSelections: boolean;
    onDismiss: () => void;
    onSaveCopy: () => void;
}) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3 text-sm text-[color:var(--wf-text)]">
            <div role="status" className="max-w-2xl">
                <p>Viewing shared build ({weaponName})</p>
                <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">{version === 1 ? SHARED_BUILD_V1_SCOPE : SHARED_BUILD_V2_SCOPE}</p>
                {hasMissingSelections && <p className="mt-1 text-xs text-amber-300">Some shared selections are not available in this catalog and were not loaded.</p>}
            </div>
            <div className="flex flex-wrap gap-2">
                <button type="button" onClick={onDismiss} className={`${ACTION_BUTTON} border border-[color:var(--wf-border-subtle)]`}>Dismiss</button>
                <button type="button" onClick={onSaveCopy} className={`${ACTION_BUTTON} border border-[color:var(--wf-accent-primary)] text-[color:var(--wf-accent-text)]`}>Save Copy to My Builds</button>
            </div>
        </div>
    );
}

// ── Stat Badge ────────────────────────────────────────────────────────────────

export function StatBadge({ label, value, sub, highlight, tooltip, icon }: {
    label: string; value: string; sub?: string; highlight?: boolean; tooltip?: string; icon?: string;
}) {
    const [show, setShow] = useState(false);
    return (
        <div className={["rounded-lg border px-3 py-2 relative select-none",
            highlight ? "border-amber-700/50 bg-amber-950/20" : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)]",
            tooltip ? "cursor-help" : ""].join(" ")}
            onMouseEnter={() => tooltip && setShow(true)}
            onMouseLeave={() => setShow(false)}>
            <div className="text-[10px] uppercase tracking-wide text-[color:var(--wf-text-dim)] flex items-center gap-1">
                {icon && <img src={icon} alt="" className="w-3.5 h-3.5 shrink-0" />}
                {label}{tooltip && <span className="text-[color:var(--wf-text-disabled)] text-[8px]">?</span>}
            </div>
            <div className={["text-sm font-semibold mt-0.5", highlight ? "text-amber-300" : "text-[color:var(--wf-text-strong)]"].join(" ")}>{value}</div>
            {sub && <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">{sub}</div>}
            {show && tooltip && (
                <div className="absolute bottom-full left-0 mb-1.5 z-50 w-60 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-[11px] text-[color:var(--wf-text)] shadow-xl leading-relaxed pointer-events-none whitespace-pre-line">
                    {tooltip}
                </div>
            )}
        </div>
    );
}

export function GoalChip({ label, desc, active, onClick }: {
    label: string; desc: string; active: boolean; onClick: () => void;
}) {
    const [show, setShow] = useState(false);
    return (
        <div
            className="relative"
            onMouseEnter={() => setShow(true)}
            onMouseLeave={() => setShow(false)}
        >
            <button
                onClick={onClick}
                className={[
                    "rounded-full px-2.5 py-1 text-[11px] border transition-colors",
                    active ? "bg-[color:var(--wf-text-strong)] text-[color:var(--wf-bg-app)] border-[color:var(--wf-text-strong)]" : "bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text)] border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-surface-1)]",
                ].join(" ")}
            >
                {label}
            </button>
            {show && (
                <div className="absolute right-0 top-full z-[80] mt-2 w-64 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-[11px] leading-relaxed text-[color:var(--wf-text)] shadow-xl">
                    {desc}
                </div>
            )}
        </div>
    );
}

export function CapBar({ used, total, over }: { used: number; total: number; over: boolean }) {
    const pct = total > 0 ? Math.min(100, (used / total) * 100) : 0;
    return (
        <div className="h-1.5 w-full rounded-full bg-[color:var(--wf-surface-strong)] overflow-hidden">
            <div className={["h-full rounded-full transition-all",
                over ? "bg-red-500" : pct > 85 ? "bg-amber-500" : "bg-blue-500"].join(" ")}
                style={{ width: `${pct}%` }} />
        </div>
    );
}

// ── Mod Slot ──────────────────────────────────────────────────────────────────

export interface SlotProps {
    index: number; label?: string;
    headIsWeakPoint?: boolean;
    selectedAttackName?: string;
    selectedAttackTrigger?: string;
    selectedAttackIsAreaDamage?: boolean;
    targetFaction?: string;
    targetHasOverguard?: boolean;
    targetHasShields?: boolean;
    selectedAttackUsesSlamDamageBonus?: boolean;
    selectedWeaponId?: string;
    selectedWeaponName?: string;
    selectedAttackHeadshotRate?: number;
    deadlyManeuversShotsRemaining?: number;
    criticalPrecisionHeadshotProjectiles?: number;
    unseenDreadInvisibilityActive?: boolean;
    criticalMutationPriorKills?: number;
    necrophagicVigorHealthDrained?: number;
    battacorAltFireChargeCount?: number;
    sentientBarrageNextDischargeReady?: boolean;
    strainInfectionCystsAtImpact?: number;
    selectedSwipeTargetCount?: number;
    selectedVulcanBlitzEnemyCount?: number;
    selectedVulcanBlitzAverageDistanceMeters?: number;
    selectedAcidShellsEnemyCount?: number;
    selectedAcidShellsAverageDistanceMeters?: number;
    selectedThermomagneticShellsEnemyCount?: number;
    selectedThermomagneticShellsAverageDistanceMeters?: number;
    selectedCombustionBeamEnemyCount?: number;
    selectedCombustionBeamAverageDistanceMeters?: number;
    selectedTargetIsSteelPath?: boolean;
    selectedTennokaiBlockedHitsBetweenHeavy?: number;
    selectedGoal?: string;
    mod: ModEntry | null; rank: number; slotPolarity: string;
    compatMods: ModEntry[]; usedGroups: Set<string>;
    ownedUniqueNames: Set<string>; onlyOwned: boolean; isExilusSlot?: boolean;
    excluded: Set<string>;
    onChange: (i: number, m: ModEntry | null) => void;
    onRankChange: (i: number, r: number) => void;
    onPolarityChange: (i: number, p: string) => void;
    onToggleExclude: (uniqueName: string) => void;
    effDrain: number;
    compactEmpty?: boolean;
    locked?: boolean;
    draggable?: boolean;
    isDragOver?: boolean;
    onDragStartSlot?: () => void;
    onDragEndSlot?: () => void;
    onDragOverSlot?: () => void;
    onDropSlot?: () => void;
}

function getModThumbProps(
    mod: ModEntry,
    selectedWeaponId?: string,
    selectedWeaponName?: string,
): {
    catalogId?: string;
    entityKind: "mod";
    customWeaponId?: string;
    customWeaponName?: string;
    name: string;
} {
    const displayName = getBuilderDisplayModName(mod);
    if (mod.compatBucket === "Riven") {
        return {
            catalogId: mod.path.startsWith("__riven_") ? undefined : `rivens:${mod.path}`,
            entityKind: "mod",
            customWeaponId: selectedWeaponId,
            customWeaponName: selectedWeaponName,
            name: displayName,
        };
    }
    return {
        catalogId: `mods:${mod.path}`,
        entityKind: "mod",
        name: displayName,
    };
}

export function ModSlot({ index, label, headIsWeakPoint, selectedAttackName, selectedAttackTrigger, selectedAttackIsAreaDamage, targetFaction, targetHasOverguard, targetHasShields, selectedAttackUsesSlamDamageBonus, selectedWeaponId, selectedWeaponName, selectedAttackHeadshotRate, deadlyManeuversShotsRemaining, criticalPrecisionHeadshotProjectiles, unseenDreadInvisibilityActive, criticalMutationPriorKills, necrophagicVigorHealthDrained, battacorAltFireChargeCount, sentientBarrageNextDischargeReady, strainInfectionCystsAtImpact, selectedSwipeTargetCount, selectedVulcanBlitzEnemyCount, selectedVulcanBlitzAverageDistanceMeters, selectedAcidShellsEnemyCount, selectedAcidShellsAverageDistanceMeters, selectedThermomagneticShellsEnemyCount, selectedThermomagneticShellsAverageDistanceMeters, selectedCombustionBeamEnemyCount, selectedCombustionBeamAverageDistanceMeters, selectedTargetIsSteelPath, selectedTennokaiBlockedHitsBetweenHeavy, selectedGoal, mod, rank, slotPolarity, compatMods, usedGroups,
    ownedUniqueNames, onlyOwned, isExilusSlot, excluded, onChange, onRankChange, onPolarityChange, onToggleExclude, effDrain, compactEmpty, locked,
    draggable, isDragOver, onDragStartSlot, onDragEndSlot, onDragOverSlot, onDropSlot }: SlotProps) {
    const picker = useDisclosure();
    const [query, setQuery] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (picker.open) inputRef.current?.focus();
    }, [picker.open]);

    const filtered = useMemo(() => {
        if (!picker.open) return [];
        const q = query.toLowerCase().trim();
        return sortBuilderModsForDisplay(compatMods.filter(m => {
            if (isExilusSlot && !m.isExilus) return false;
            if (usedGroups.has(m.incompatibilityGroup) && m.incompatibilityGroup !== mod?.incompatibilityGroup) return false;
            if (onlyOwned && ownedUniqueNames.size > 0 && !ownedUniqueNames.has(m.uniqueName)) return false;
            if (q && !getBuilderDisplayModName(m).toLowerCase().includes(q) && !m.statsLabel.toLowerCase().includes(q)) return false;
            return true;
        }));
    }, [picker.open, compatMods, usedGroups, mod, query, onlyOwned, ownedUniqueNames, isExilusSlot]);
    const slotName = label ?? `Slot ${index + 1}`;
    const modName = mod ? getBuilderDisplayModName(mod) : "";
    const currentStatsLabel = mod ? (mod.statsTextByRank[rank] ?? mod.statsLabel) : "";
    const scoringEffectContext = { headIsWeakPoint, selectedAttackName, selectedAttackTrigger, selectedAttackIsAreaDamage, targetFaction, targetHasOverguard, targetHasShields, selectedAttackUsesSlamDamageBonus, selectedWeaponName, selectedWeaponHasBeamCompatibility: compatMods.some((candidate) => candidate.name === "Combustion Beam"), selectedAttackHeadshotRate, deadlyManeuversShotsRemaining, criticalPrecisionHeadshotProjectiles, unseenDreadInvisibilityActive, criticalMutationPriorKills, necrophagicVigorHealthDrained, battacorAltFireChargeCount, sentientBarrageNextDischargeReady, strainInfectionCystsAtImpact, selectedSwipeTargetCount, selectedVulcanBlitzEnemyCount, selectedVulcanBlitzAverageDistanceMeters, selectedAcidShellsEnemyCount, selectedAcidShellsAverageDistanceMeters, selectedThermomagneticShellsEnemyCount, selectedThermomagneticShellsAverageDistanceMeters, selectedCombustionBeamEnemyCount, selectedCombustionBeamAverageDistanceMeters, selectedTargetIsSteelPath, selectedTennokaiBlockedHitsBetweenHeavy, selectedGoal };
    const currentUnmodeledDamageLines = mod ? getUnmodeledDamageEffectLines(mod, rank, scoringEffectContext) : [];
    const currentUnmodeledDamageSourceUrl = mod ? getUnmodeledDamageEffectSourceUrl(mod) : undefined;
    const currentVulcanBlitzEstimateActive = mod?.path === VULCAN_BLITZ_MOD_PATH &&
        isVulcanBlitzBurstContextSupported(mod.effectsByRank?.[rank] ?? mod.effect, scoringEffectContext);
    const currentAcidShellsEstimateActive = mod?.path === ACID_SHELLS_MOD_PATH &&
        isAcidShellsBurstContextSupported(mod.effectsByRank?.[rank] ?? mod.effect, scoringEffectContext);
    const currentThermomagneticShellsEstimateActive = mod?.path === THERMAGNETIC_SHELLS_MOD_PATH &&
        isThermomagneticShellsBurstContextSupported(mod.effectsByRank?.[rank] ?? mod.effect, scoringEffectContext);
    const currentGroupEstimateActive = currentVulcanBlitzEstimateActive || currentAcidShellsEstimateActive || currentThermomagneticShellsEstimateActive;

    const polMatch = Boolean(mod?.polarity && slotPolarity && (slotPolarity === mod.polarity || slotPolarity === "omni"));
    const polMismatch = Boolean(mod && slotPolarity && slotPolarity !== "omni" && slotPolarity !== mod.polarity);
    const drainBadge = mod ? (
        <span aria-label={effDrain < 0 ? `Grants ${-effDrain} capacity` : `Uses ${effDrain} capacity`}
            className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${effDrain < 0 || polMatch ? "text-green-400 bg-green-950/30" : polMismatch ? "text-amber-400 bg-amber-950/30" : "text-[color:var(--wf-text-muted)] bg-[color:var(--wf-surface-soft)]"}`}>
            {effDrain < 0 ? `+${-effDrain}` : effDrain}
        </span>
    ) : null;
    const summary = mod ? (
        <>
            <CatalogThumb {...getModThumbProps(mod, selectedWeaponId, selectedWeaponName)} size="sm" className="mt-0.5 shrink-0" />
            <span className="min-w-0 flex-1 space-y-0.5">
                <span className="line-clamp-2 break-words text-xs font-semibold leading-snug text-[color:var(--wf-text-strong)]">{modName}</span>
                {currentStatsLabel && (
                    <span className="line-clamp-2 break-words text-[11px] leading-snug text-[color:var(--wf-text-muted)]">{currentStatsLabel}</span>
                )}
                {(mod.compatBucket === "Riven" || mod.effect.targetFaction) && (
                    <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {mod.compatBucket === "Riven" && <span className="text-[10px] font-medium text-yellow-400">Riven</span>}
                        {mod.effect.targetFaction && <span className="text-[10px] font-medium text-orange-400">{mod.effect.targetFaction}</span>}
                    </span>
                )}
            </span>
        </>
    ) : (
        <span className="m-auto py-2 text-center text-xs text-[color:var(--wf-text-dim)]">
            + {label ? `Add ${label}` : "Add Mod"}
        </span>
    );
    const summaryClass = `flex w-full min-w-0 flex-1 items-start gap-2.5 px-2.5 py-2.5 text-left ${compactEmpty ? "min-h-[68px]" : "min-h-[82px]"}`;

    return (
        <div className="relative min-w-0 h-full" {...picker.root}>
            <div className={["flex h-full flex-col rounded-xl border transition-colors",
                isDragOver ? "border-sky-400/80 bg-sky-950/20" :
                polMismatch ? "border-amber-700/40 bg-[color:var(--wf-surface-1)]" :
                mod ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)]" :
                    "border-dashed border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)]"].join(" ")}
                onDragOver={(event) => {
                    if (!onDragOverSlot) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    onDragOverSlot();
                }}
                onDrop={(event) => {
                    if (!onDropSlot) return;
                    event.preventDefault();
                    onDropSlot();
                }}>
                <div className="flex items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)]/70 px-2.5 py-1.5">
                    <span className="truncate text-[10px] font-medium uppercase tracking-wider text-[color:var(--wf-text-dim)]">{slotName}</span>
                    <div className="flex shrink-0 items-center gap-1">
                        {locked && <span className="text-[9px] uppercase tracking-wide text-[color:var(--wf-text-dim)]">Fixed</span>}
                        {drainBadge}
                        {mod && !locked && (
                            <button type="button" aria-label={`Clear ${slotName}: ${modName}`} title={`Remove ${modName}`}
                                className={`flex h-7 w-7 items-center justify-center rounded-md text-xs text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] ${ACTION_FOCUS}`}
                                onClick={() => { onChange(index, null); picker.closeAndRestoreFocus(); }}>✕</button>
                        )}
                    </div>
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                    {locked ? <div className={summaryClass} title={mod && currentStatsLabel ? currentStatsLabel : undefined}>{summary}</div> : (
                        <button type="button" {...picker.trigger}
                            aria-label={mod ? `Change mod in ${slotName}: ${modName}` : label ? `Add ${label} mod` : `Add mod to ${slotName}`}
                            title={mod && currentStatsLabel ? `${modName} — ${currentStatsLabel}` : undefined}
                            className={`${summaryClass} relative hover:bg-[color:var(--wf-hover)] ${ACTION_FOCUS}`}
                            onClick={() => { setQuery(""); picker.trigger.onClick(); }}
                            draggable={draggable && Boolean(mod)}
                            onDragStart={draggable && mod ? (event) => {
                                event.dataTransfer.effectAllowed = "move";
                                event.dataTransfer.setData("text/plain", slotName);
                                onDragStartSlot?.();
                            } : undefined}
                            onDragEnd={onDragEndSlot}>
                            {summary}
                        </button>
                    )}
                    {mod && currentUnmodeledDamageLines.length > 0 && (
                        <p className="px-2.5 pb-2 text-[11px] leading-snug text-amber-300" title={currentUnmodeledDamageLines.join(" · ")}>
                            {currentGroupEstimateActive ? "Modeled group estimate" : getUnmodeledDamageEffectBadgeLabel(mod, "slot", scoringEffectContext)}
                            {currentUnmodeledDamageSourceUrl && (
                                <a href={currentUnmodeledDamageSourceUrl} target="_blank" rel="noreferrer"
                                    aria-label={`Open ${modName} source on WARFRAME Wiki`} className={`ml-1 underline underline-offset-2 ${ACTION_FOCUS}`}>
                                    Wiki source
                                </a>
                            )}
                        </p>
                    )}
                    {mod && !mod.hasDamageEffect && !mod.isBuiltIn && currentUnmodeledDamageLines.length === 0 && (
                        <p className="px-2.5 pb-2 text-[11px] leading-snug text-amber-300">No parsed damage effect; automatic optimization excludes this mod.</p>
                    )}
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-1.5 border-t border-[color:var(--wf-border-subtle)] p-2">
                    {locked ? (
                        <span title="Fixed slot polarity"><PolarityIcon polarity={slotPolarity} className="w-3.5 h-3.5" /></span>
                    ) : (
                        <PolarityPicker slotName={slotName} value={slotPolarity} onChange={(polarity) => onPolarityChange(index, polarity)} />
                    )}
                    {!locked && mod && mod.fusionLimit > 0 && (
                        <SlotRankPicker name={`${slotName}: ${modName}`} rank={rank} maxRank={mod.fusionLimit}
                            onChange={(nextRank) => onRankChange(index, nextRank)} />
                    )}
                </div>
            </div>

            {picker.open && !locked && (
                <div id={picker.panelId} className={`${PICKER_PANEL} w-72 max-w-[calc(100vw-4rem)] ${
                    isExilusSlot
                        ? "left-0 @[520px]:left-auto @[520px]:right-0 @[740px]:left-0 @[740px]:right-auto"
                        : `${index % 2 === 1 ? "right-0" : "left-0"} ${index % 4 >= 2 ? "@[840px]:left-auto @[840px]:right-0" : "@[840px]:left-0 @[840px]:right-auto"}`
                }`}>
                    <div className="border-b border-[color:var(--wf-border-subtle)] p-2">
                        <input ref={inputRef} type="search" aria-label={`Search mods for ${slotName}`} placeholder="Search mods…"
                            value={query} onChange={(event) => setQuery(event.currentTarget.value)} className={INPUT_STYLE} />
                    </div>
                    <div className="max-h-80 divide-y divide-[color:var(--wf-border-subtle)] overflow-y-auto">
                        {filtered.length === 0 && <p className="p-3 text-center text-xs text-[color:var(--wf-text-dim)]">No matching mods</p>}
                        {filtered.map((candidate) => {
                            const name = getBuilderDisplayModName(candidate);
                            const drain = effectiveDrain(candidate, slotPolarity);
                            const owned = ownedUniqueNames.size === 0 || ownedUniqueNames.has(candidate.uniqueName);
                            const isExcluded = excluded.has(candidate.uniqueName);
                            const unmodeled = getUnmodeledDamageEffectLines(candidate, candidate.fusionLimit, scoringEffectContext);
                            return (
                                <div key={candidate.uniqueName} className="flex items-start gap-1 p-1">
                                    <button type="button" aria-label={`Equip ${name} in ${slotName}`}
                                        className={`${ACTION_BUTTON} flex min-w-0 flex-1 items-start gap-1.5 py-2 text-left ${candidate.uniqueName === mod?.uniqueName ? "bg-[color:var(--wf-surface-soft)]" : ""}`}
                                        onClick={() => { onChange(index, candidate); picker.closeAndRestoreFocus(); }}>
                                        <CatalogThumb {...getModThumbProps(candidate, selectedWeaponId, selectedWeaponName)} size="xs" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block font-medium text-[color:var(--wf-text)]">{name}{!owned && " (unowned)"}</span>
                                            <span className="block text-[10px] text-[color:var(--wf-text-dim)]">{candidate.statsLabel || "—"}</span>
                                            {unmodeled.length > 0 && <span className="text-[10px] text-amber-300" title={unmodeled.join(" · ")}>{getUnmodeledDamageEffectBadgeLabel(candidate, "picker", scoringEffectContext)}</span>}
                                            {!candidate.hasDamageEffect && !candidate.isBuiltIn && unmodeled.length === 0 && <span className="text-[10px] text-amber-300">Effect not modeled</span>}
                                        </span>
                                        <span className="flex shrink-0 flex-col items-center gap-1 font-mono text-[10px] text-[color:var(--wf-text-muted)]">
                                            {candidate.polarity && <PolarityIcon polarity={candidate.polarity} className="h-3 w-3" />}
                                            {drain < 0 ? `+${-drain}` : drain}
                                        </span>
                                    </button>
                                    <button type="button" aria-pressed={isExcluded} aria-label={`Exclude ${name} from optimizer`}
                                        className={`${ACTION_BUTTON} shrink-0 border border-[color:var(--wf-border-strong)] ${isExcluded ? "border-red-700 bg-red-950/30 text-red-300" : "text-[color:var(--wf-text-muted)]"}`}
                                        onClick={() => onToggleExclude(candidate.uniqueName)}>
                                        {isExcluded ? "Excluded" : "Exclude"}
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}

// ── Arcane Slot ───────────────────────────────────────────────────────────────

export function ArcaneSlot({ label, headIsWeakPoint, arcane, rank, onChange, onRankChange, availableArcanes }: {
    label: string;
    headIsWeakPoint?: boolean;
    arcane: ArcaneEntry | null;
    rank: number;
    onChange: (a: ArcaneEntry | null) => void;
    onRankChange: (r: number) => void;
    availableArcanes: ArcaneEntry[];
}) {
    const picker = useDisclosure();
    const [query, setQuery] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (picker.open) inputRef.current?.focus();
    }, [picker.open]);

    const filtered = useMemo(() => {
        if (!picker.open) return [];
        const q = query.toLowerCase().trim();
        return q ? availableArcanes.filter((entry) => entry.name.toLowerCase().includes(q)) : availableArcanes;
    }, [picker.open, availableArcanes, query]);

    // Current stats at rank
    const statAtRank = arcane ? normalizeArcaneDisplayText(arcane.statsByRank[rank] ?? arcane.statsLabel) : null;
    const unmodeledSelectedEffectLines = arcane
        ? getUnmodeledScoringEffectLines(arcane.optimizerEffectByRank[rank] ?? arcane.permanentEffectByRank[rank], { headIsWeakPoint })
        : [];

    return (
        <div className="relative" {...picker.root}>
            <div className={`rounded-xl border border-[color:var(--wf-border-strong)] ${arcane ? "bg-[color:var(--wf-surface-1)]" : "border-dashed bg-[color:var(--wf-surface-input)]"}`}>
                <div className="flex items-start">
                    <button type="button" {...picker.trigger} aria-label={arcane ? `Change Arcane: ${arcane.name}` : "Add Arcane"}
                        className={`${ACTION_BUTTON} group relative flex min-h-[84px] min-w-0 flex-1 items-start gap-2 py-2.5 text-left`}
                        onClick={() => { setQuery(""); picker.trigger.onClick(); }}>
                        {arcane ? (
                            <>
                                <CatalogThumb catalogId={`items:${arcane.uniqueName}`} entityKind="arcane" name={arcane.name} size="sm" className="shrink-0" />
                                <span className="min-w-0 flex-1">
                                    <span className="block text-[9px] uppercase tracking-wide text-violet-300">{label}</span>
                                    <span className="block text-xs font-semibold text-[color:var(--wf-text-strong)]">{arcane.name}</span>
                                    <span className="line-clamp-2 text-[10px] text-[color:var(--wf-text-muted)]">{statAtRank}</span>
                                </span>
                                {!picker.open && <span aria-hidden="true" className="wf-popover pointer-events-none absolute left-0 top-full z-[60] hidden w-56 rounded-lg border p-2 text-[11px] text-[color:var(--wf-text)] group-hover:block group-focus-visible:block">{statAtRank}</span>}
                            </>
                        ) : <span className="m-auto text-[color:var(--wf-text-dim)]">+ Add Arcane</span>}
                    </button>
                    {arcane && (
                        <button type="button" aria-label={`Remove Arcane: ${arcane.name}`} title={`Remove ${arcane.name}`}
                            className={`${ACTION_BUTTON} min-w-11 text-[color:var(--wf-text-muted)]`}
                            onClick={() => { onChange(null); onRankChange(0); picker.closeAndRestoreFocus(); }}>✕</button>
                    )}
                </div>
                {arcane && arcane.maxRank > 0 && (
                    <div className="border-t border-[color:var(--wf-border-subtle)] p-2">
                        <SlotRankPicker name={`Arcane: ${arcane.name}`} rank={rank} maxRank={arcane.maxRank} onChange={onRankChange} />
                    </div>
                )}
            </div>

            {arcane && unmodeledSelectedEffectLines.length > 0 && (
                <p role="note" className="px-3 pb-2 text-[9px] leading-relaxed text-amber-300">
                    Not included in damage scoring: {unmodeledSelectedEffectLines.join(" · ")} Auto Optimize skips this Arcane for unsupported effects.
                </p>
            )}

            {picker.open && (
                <div id={picker.panelId} className={`${PICKER_PANEL} right-0 w-72 max-w-[calc(100vw-4rem)]`}>
                    <div className="border-b border-[color:var(--wf-border-subtle)] p-2">
                        <input ref={inputRef} type="search" aria-label="Search arcanes" placeholder="Search arcanes…"
                            value={query} onChange={(event) => setQuery(event.currentTarget.value)} className={INPUT_STYLE} />
                    </div>
                    <div className="max-h-80 divide-y divide-[color:var(--wf-border-subtle)] overflow-y-auto">
                        {filtered.length === 0 && <p className="p-3 text-center text-xs text-[color:var(--wf-text-dim)]">No arcanes found</p>}
                        {filtered.map((entry) => (
                            <button type="button" key={entry.uniqueName} aria-label={`Equip ${entry.name}`}
                                className={`${ACTION_BUTTON} w-full py-2 text-left ${entry.uniqueName === arcane?.uniqueName ? "bg-[color:var(--wf-surface-soft)]" : ""}`}
                                onClick={() => { onChange(entry); onRankChange(entry.maxRank); picker.closeAndRestoreFocus(); }}>
                                <span className="flex items-center gap-2">
                                    <CatalogThumb catalogId={`items:${entry.uniqueName}`} entityKind="arcane" name={entry.name} size="xs" />
                                    <span className="min-w-0 flex-1 font-medium text-[color:var(--wf-text)]">{entry.name}</span>
                                    <span className="shrink-0 text-[9px] text-violet-300">{entry.rarity}</span>
                                </span>
                                <span className="block text-[10px] text-[color:var(--wf-text-dim)]">{entry.statsLabel}</span>
                                {getUnmodeledScoringEffectLines(entry.optimizerEffectByRank[entry.maxRank] ?? entry.permanentEffectByRank[entry.maxRank], { headIsWeakPoint }).length > 0 && (
                                    <span className="block text-[9px] text-amber-300">Not all effects are included in scoring; Auto Optimize skips this Arcane for unsupported effects.</span>
                                )}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

// ── Weapon Selector ───────────────────────────────────────────────────────────

export function WeaponSelector({ selected, onSelect }: { selected: WeaponEntry | null; onSelect: (w: WeaponEntry) => void }) {
    const [query, setQuery] = useState("");
    const [cat, setCat] = useState<WeaponCategory | "All">("All");
    const [open, setOpen] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 50); }, [open]);
    useEffect(() => {
        if (!open) return;
        const h = (e: MouseEvent) => { if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false); };
        document.addEventListener("mousedown", h);
        return () => document.removeEventListener("mousedown", h);
    }, [open]);
    useEffect(() => {
        if (!open) return;
        const handleKeyDown = (event: globalThis.KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            triggerRef.current?.focus();
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [open]);
    const weapons  = useMemo(() => getWeaponCatalog(), []);
    const filtered = useMemo(() => {
        const q = query.toLowerCase();
        const matches = weapons.filter((weapon) => {
            if (cat !== "All" && weapon.category !== cat) return false;
            if (!q) return true;

            const haystacks = [
                getWeaponDisplayName(weapon),
                weapon.category,
                weapon.weaponType,
                weapon.variantLabel ?? "",
            ].map((value) => value.toLowerCase());
            return haystacks.some((value) => value.includes(q));
        });

        const ranked = matches.sort((a, b) => {
            if (!q) return a.name.localeCompare(b.name);
            const aName = getWeaponDisplayName(a).toLowerCase();
            const bName = getWeaponDisplayName(b).toLowerCase();
            const aStarts = aName.startsWith(q) ? 1 : 0;
            const bStarts = bName.startsWith(q) ? 1 : 0;
            if (aStarts !== bStarts) return bStarts - aStarts;

            const aWord = aName.split(/\s+/).some((part) => part.startsWith(q)) ? 1 : 0;
            const bWord = bName.split(/\s+/).some((part) => part.startsWith(q)) ? 1 : 0;
            if (aWord !== bWord) return bWord - aWord;

            const aIdx = aName.indexOf(q);
            const bIdx = bName.indexOf(q);
            if (aIdx !== bIdx) return aIdx - bIdx;

            return getWeaponDisplayName(a).localeCompare(getWeaponDisplayName(b));
        });

        return ranked.slice(0, 120);
    }, [weapons, query, cat]);
    const activeFilterLabel = WEAPON_FILTER_OPTIONS.find((option) => option.value === cat)?.label ?? "All Weapons";

    const selectedName = selected ? getWeaponDisplayName(selected) : null;
    return (
        <div className="relative min-w-0 h-full" ref={panelRef}>
            <button
                type="button"
                ref={triggerRef}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-controls="wf-weapon-selector-panel"
                title={selectedName ? `Change weapon (${selectedName})` : "Select a weapon"}
                onClick={() => setOpen(x => !x)}
                className={[
                    "flex h-full min-h-11 w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors",
                    selected
                        ? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                        : "border-dashed border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] hover:bg-[color:var(--wf-hover)]",
                    open ? "border-[color:var(--wf-accent-border)] ring-2 ring-[color:var(--wf-accent-primary)]/30" : "",
                    ACTION_FOCUS,
                ].join(" ")}
            >
                {selected && (
                    <CatalogThumb
                        catalogId={`items:${selected.sourceUniqueName ?? selected.uniqueName}`}
                        name={selectedName ?? selected.name}
                        size="xs"
                        className="shrink-0"
                    />
                )}
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                        <span className="truncate text-[9px] uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">Weapon</span>
                        {selected && (
                            <span className="truncate text-[10px] text-[color:var(--wf-text-dim)]">
                                · {selected.category}{selected.weaponType && selected.weaponType !== selected.category ? ` / ${selected.weaponType}` : ""}
                            </span>
                        )}
                        {selected?.canOverLevel && (
                            <span className="shrink-0 rounded-full border border-[color:var(--wf-warning)] bg-[color:var(--wf-warning-soft)] px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-warning)]">
                                Rank 40
                            </span>
                        )}
                    </div>
                    <div className="truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">
                        {selectedName ?? "Select a weapon…"}
                    </div>
                </div>
                <span aria-hidden="true" className="shrink-0 text-xs text-[color:var(--wf-text-dim)]">{open ? "▴" : "▾"}</span>
            </button>
            {open && (
                <div id="wf-weapon-selector-panel" role="dialog" aria-label="Choose a weapon" className="wf-popover absolute left-0 z-50 mt-2 w-[min(440px,calc(100vw-2rem))] overflow-hidden rounded-[22px] border backdrop-blur-xl">
                    <div className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-3">
                        <input ref={inputRef} type="text" placeholder="Search weapons, categories, or weapon types…" value={query}
                            aria-label="Search weapons"
                            onChange={e => setQuery(e.target.value)}
                            className="w-full rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-4 py-3 text-sm font-medium text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-disabled)] focus:outline-none focus:border-amber-400/50 focus:ring-2 focus:ring-amber-400/10" />
                        <div className="-mx-1 mt-3 overflow-x-auto pb-1">
                            <div role="group" aria-label="Weapon category" className="flex min-w-max gap-2 px-1">
                            {WEAPON_FILTER_OPTIONS.map((option) => (
                                <button key={option.value} aria-pressed={cat === option.value} onClick={() => setCat(option.value)}
                                    className={[
                                        "shrink-0 rounded-2xl border px-4 py-2.5 text-center text-[12px] font-semibold leading-none transition-all",
                                        cat === option.value
                                            ? "border-[color:var(--wf-text-strong)] bg-[color:var(--wf-text-strong)] text-[color:var(--wf-bg-app)] shadow-[0_10px_24px_rgba(255,255,255,0.08)]"
                                            : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-surface-1)]",
                                    ].join(" ")}>
                                    <span className="block whitespace-nowrap">{option.label}</span>
                                </button>
                            ))}
                        </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between text-[11px] text-[color:var(--wf-text-dim)]">
                            <span>{activeFilterLabel}</span>
                            <span>{filtered.length} match{filtered.length === 1 ? "" : "es"}</span>
                        </div>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-[color:var(--wf-border-subtle)]">
                        {filtered.length === 0 && (
                            <div className="px-4 py-8 text-center">
                                <div className="text-sm font-medium text-[color:var(--wf-text)]">No weapons matched that search.</div>
                                <div className="mt-1 text-xs text-[color:var(--wf-text-dim)]">Try a broader name, change the filter, or search by weapon type.</div>
                            </div>
                        )}
                        {filtered.map(w => (
                            <button key={w.uniqueName}
                                className={["w-full px-4 py-3 text-left transition-colors hover:bg-[color:var(--wf-surface-1)]",
                                    w.uniqueName === selected?.uniqueName ? "bg-[color:var(--wf-surface-1)]" : ""].join(" ")}
                                onClick={() => { onSelect(w); setOpen(false); setQuery(""); triggerRef.current?.focus(); }}>
                                <div className="flex items-start gap-3">
                                    <CatalogThumb
                                        catalogId={`items:${w.sourceUniqueName ?? w.uniqueName}`}
                                        name={getWeaponDisplayName(w)}
                                        size="xs"
                                        className="mt-0.5"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                            <span className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{getWeaponDisplayName(w)}</span>
                                            {w.attacks.length > 1 && <span className="rounded-full border border-blue-700/40 bg-blue-950/30 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-blue-300">{w.attacks.length} atk</span>}
                                        </div>
                                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[color:var(--wf-text-dim)]">
                                            <span>{w.weaponType}</span>
                                            {w.variantLabel && <>
                                                <span className="text-[color:var(--wf-text-disabled)]">/</span>
                                                <span>{w.variantLabel} profile</span>
                                            </>}
                                            <span className="text-[color:var(--wf-text-disabled)]">/</span>
                                            <span>{fmt(w.damage.total)} dmg</span>
                                            <span className="text-[color:var(--wf-text-disabled)]">/</span>
                                            <span>{fmt(w.critChance * 100, 1)}% cc</span>
                                            <span className="text-[color:var(--wf-text-disabled)]">/</span>
                                            <span>{fmt(w.statusChance * 100, 1)}% sc</span>
                                        </div>
                                    </div>
                                    <span className="shrink-0 rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-2 py-1 text-[10px] font-medium text-[color:var(--wf-text-muted)]">
                                        {w.category}
                                    </span>
                                </div>
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

// ── Exclusion List ────────────────────────────────────────────────────────────

export function ExclusionList({ weapon, allMods, excluded, onToggle }: {
    weapon?: WeaponEntry | null; allMods: ModEntry[]; excluded: Set<string>; onToggle: (uniqueName: string) => void;
}) {
    const [query, setQuery] = useState("");
    const weaponCatalogId = weapon ? `items:${weapon.sourceUniqueName ?? weapon.uniqueName}` : undefined;
    const filteredAll = useMemo(() => {
        const q = query.toLowerCase();
        return allMods.filter(m => !q || getBuilderDisplayModName(m).toLowerCase().includes(q)).slice(0, 60);
    }, [allMods, query]);

    return (
        <WorkspacePanel className="space-y-3 p-4">
            <div className="flex items-center justify-between">
                <div className="text-sm font-semibold">Excluded Mods</div>
                <span className="text-[10px] text-[color:var(--wf-text-disabled)]">{excluded.size} excluded · Excluded mods are never used by the optimizer</span>
            </div>
            <input type="text" placeholder="Search to add/remove exclusions…" value={query}
                onChange={e => setQuery(e.target.value)}
                className="w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-disabled)] focus:outline-none focus:border-[color:var(--wf-border-strong)]" />
            {excluded.size > 0 && (
                <div>
                    <div className="text-[10px] text-[color:var(--wf-text-disabled)] mb-1.5 uppercase tracking-wide">Currently excluded</div>
                    <div className="flex flex-wrap gap-1.5">
                        {[...excluded]
                            .map(uniqueName => allMods.find(mod => mod.uniqueName === uniqueName) ?? null)
                            .filter((mod): mod is ModEntry => !!mod)
                            .filter(mod => !query || getBuilderDisplayModName(mod).toLowerCase().includes(query.toLowerCase()))
                            .map(mod => (
                                <button type="button" key={mod.uniqueName} onClick={() => onToggle(mod.uniqueName)}
                                    aria-label={`Include ${getBuilderDisplayModName(mod)} in optimizer`}
                                    className={`${ACTION_BUTTON} inline-flex items-center gap-1.5 border border-red-700/60 bg-red-950/30 text-red-300`}>
                                <CatalogThumb {...getModThumbProps(mod, weaponCatalogId, weapon?.name)} size="xs" />
                                <span>✕ {getBuilderDisplayModName(mod)}</span>
                            </button>
                        ))}
                    </div>
                </div>
            )}
            {filteredAll.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded-lg border border-[color:var(--wf-border-subtle)] divide-y divide-[color:var(--wf-border-subtle)]/50">
                    {filteredAll.map(m => (
                        <button key={m.uniqueName} onClick={() => onToggle(m.uniqueName)}
                            className={["w-full flex items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[color:var(--wf-surface-soft)]",
                                excluded.has(m.uniqueName) ? "text-red-300 bg-red-950/10" : "text-[color:var(--wf-text)]"].join(" ")}>
                            <span className="w-4 shrink-0 text-center">{excluded.has(m.uniqueName) ? "✕" : "+"}</span>
                            <CatalogThumb {...getModThumbProps(m, weaponCatalogId, weapon?.name)} size="xs" />
                            {m.polarity && <PolarityIcon polarity={m.polarity} className="w-3 h-3 opacity-50 shrink-0" />}
                            <span className="flex-1 truncate">{getBuilderDisplayModName(m)}</span>
                            <span className="text-[color:var(--wf-text-disabled)] ml-auto shrink-0 truncate max-w-[120px]">{m.statsLabel.slice(0, 24)}</span>
                        </button>
                    ))}
                </div>
            )}
            {!query && excluded.size === 0 && (
                <div className="text-[11px] text-[color:var(--wf-text-disabled)] text-center py-1">Search above to exclude mods from the optimizer.</div>
            )}
        </WorkspacePanel>
    );
}

// ── Saved Builds ──────────────────────────────────────────────────────────────

export function SavedBuildsPanel({ weapon, selectedAttackIdx, scoreUnavailable, scoreUnavailableReason, targetHasOverguard, availableMods, currentSlots, currentRanks, currentPolarities, currentCfg,
    stanceMod, stanceRank, stancePol, exilusMod, exilusPol, arcane1, arcane1Rank, hasExilus,
    targetFaction, conditionalState, targetProfileOverride, plannerConfig, onLoad, onCompareWithActive }: {
    weapon: WeaponEntry | null;
    selectedAttackIdx: number;
    scoreUnavailable: boolean;
    scoreUnavailableReason?: string;
    targetHasOverguard: boolean;
    availableMods: ModEntry[];
    currentSlots: (ModEntry | null)[]; currentRanks: number[]; currentPolarities: string[];
    currentCfg: BuildCfg;
    stanceMod: ModEntry | null; stanceRank: number; stancePol: string;
    exilusMod: ModEntry | null; exilusPol: string;
    arcane1: ArcaneEntry | null; arcane1Rank: number;
    hasExilus: boolean;
    targetFaction: string;
    conditionalState: ConditionalState;
    targetProfileOverride?: TargetProfileOverride;
    plannerConfig: SavedBuildPlannerConfig;
    onLoad: (b: SavedBuild) => void;
    onCompareWithActive?: (b: SavedBuild) => void;
}) {
    const savedBuilds  = useTrackerStore(s => s.state.modBuilder?.savedBuilds ?? EMPTY_SAVED_BUILDS);
    const saveModBuild = useTrackerStore(s => s.saveModBuild);
    const deleteBuild  = useTrackerStore(s => s.deleteModBuild);
    const allMods      = useMemo(() => availableMods, [availableMods]);
    const panelArcanes = useMemo(() => weapon ? getArcanesForWeapon(weapon) : [], [weapon]);
    const [saveName, setSaveName] = useState("");
    const [saving, setSaving]     = useState(false);
    const [comparing, setComparing] = useState<Set<string>>(new Set());

    function handleSave() {
        if (!weapon || !saveName.trim()) return;
        saveModBuild({
            id: uid(), name: saveName.trim(),
            weaponUniqueName: weapon.uniqueName, weaponName: getWeaponDisplayName(weapon),
            slotModUniqueNames: currentSlots.map(m => m?.uniqueName ?? ""),
            slotRanks: [...currentRanks],
            stanceModUniqueName: stanceMod?.uniqueName,
            stanceRank,
            stancePol,
            slotPolarities: [...currentPolarities],
            weaponRank: currentCfg.weaponRank, hasCatalyst: currentCfg.hasCatalyst,
            valenceBonusPct: weapon.isProgenitorWeapon ? currentCfg.valenceBonusPct : undefined,
            valenceElement: weapon.isProgenitorWeapon ? currentCfg.valenceElement : undefined,
            optimizeValenceElement: weapon.isProgenitorWeapon ? currentCfg.optimizeValenceElement : undefined,
            incarnonUnlockedTier: getIncarnonRecordForWeapon(weapon) ? getHighestSelectedIncarnonTier(currentCfg.incarnonSelectedOptionsByTier) : undefined,
            incarnonSelectedOptionsByTier: getIncarnonRecordForWeapon(weapon) ? currentCfg.incarnonSelectedOptionsByTier : undefined,
            optimizeIncarnonSelections: getIncarnonRecordForWeapon(weapon) ? currentCfg.optimizeIncarnonSelections : undefined,
            hasExilus,
            exilusModUniqueName: exilusMod?.uniqueName,
            exilusPol,
            arcane1UniqueName: arcane1?.uniqueName, arcane1Rank,
            plannerConfig,
            createdAt: new Date().toISOString(),
        });
        setSaveName(""); setSaving(false);
    }

    const thisWeapon = savedBuilds.filter(b => weapon && b.weaponUniqueName === weapon.uniqueName);
    const others     = savedBuilds.filter(b => !weapon || b.weaponUniqueName !== weapon.uniqueName);
    const comparedBuilds = thisWeapon.filter(b => comparing.has(b.id));

    function toggleCompare(id: string) {
        setComparing(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }

    function buildSavedBuildEffects(build: SavedBuild): (ModEffect | null)[] {
        const effects: (ModEffect | null)[] = [];
        for (let i = 0; i < build.slotModUniqueNames.length; i++) {
            const uniqueName = build.slotModUniqueNames[i];
            if (!uniqueName) continue;
            const mod = allMods.find(m => m.uniqueName === uniqueName) ?? null;
            if (!mod) continue;
            const rank = build.slotRanks?.[i] ?? mod.fusionLimit;
            effects.push(mod.effectsByRank[rank] ?? mod.effect);
        }
        if (build.stanceModUniqueName) {
            const mod = allMods.find(m => m.uniqueName === build.stanceModUniqueName) ?? null;
            if (mod) {
                const rank = build.stanceRank ?? mod.fusionLimit;
                effects.push(mod.effectsByRank[rank] ?? mod.effect);
            }
        }
        if (build.hasExilus && build.exilusModUniqueName) {
            const mod = allMods.find(m => m.uniqueName === build.exilusModUniqueName) ?? null;
            if (mod) {
                const rank = build.exilusRank ?? mod.fusionLimit;
                effects.push(mod.effectsByRank[rank] ?? mod.effect);
            }
        }
        if (build.arcane1UniqueName) {
            const arcane = panelArcanes.find(a => a.uniqueName === build.arcane1UniqueName) ?? null;
            if (arcane) {
                const rank = build.arcane1Rank ?? arcane.maxRank;
                const ae = getArcaneEffectAtRank(arcane, rank, build.plannerConfig?.warframeArmor, true, {
                    warframeMaxEnergy: build.plannerConfig?.warframeMaxEnergy,
                    warframeEnergyPercent: build.plannerConfig?.warframeEnergyPercent,
                });
                if (ae) effects.push({
                    ...emptyEffect(),
                    ...ae,
                    conditionalEffects: [...(ae.conditionalEffects ?? [])],
                });
            }
        }
        return effects;
    }

    function buildCfgFromSavedBuild(build: SavedBuild): BuildCfg {
        const selectedOptionsByTier = build.incarnonSelectedOptionsByTier ?? currentCfg.incarnonSelectedOptionsByTier;
        return {
            weaponRank: build.weaponRank,
            hasCatalyst: build.hasCatalyst,
            masteryRank: currentCfg.masteryRank,
            valenceBonusPct: build.valenceBonusPct ?? currentCfg.valenceBonusPct,
            valenceElement: (build.valenceElement as ValenceElement | undefined) ?? currentCfg.valenceElement,
            optimizeValenceElement: build.optimizeValenceElement ?? false,
            incarnonUnlockedTier: getHighestSelectedIncarnonTier(selectedOptionsByTier) || build.incarnonUnlockedTier || currentCfg.incarnonUnlockedTier,
            incarnonSelectedOptionsByTier: selectedOptionsByTier,
            optimizeIncarnonSelections: build.optimizeIncarnonSelections ?? false,
        };
    }

    function comparisonRows(
        stats: ReturnType<typeof calculateBuild>,
        finiteStats: ReturnType<typeof calculateBuild> = stats,
        sentientIncisionUnsupportedTarget = false,
    ) {
        const category = weapon?.category ?? "Primary";
        const avgDamageLabel = averageDamageLabel(category);
        const rateLabel = actionRateLabel(category);
        const targetDamageUnavailable = scoreUnavailable || sentientIncisionUnsupportedTarget;
        const sentientIncisionTimelineLimited = targetHasOverguard && stats.modded.sentientIncisionDamageBonus > 0;
        const sustainedUnavailable = targetDamageUnavailable || sentientIncisionTimelineLimited;
        const rows: Array<[string, string]> = [
            ["Burst DPS", targetDamageUnavailable ? "Unavailable" : fmt(stats.burstDPS)],
            ["Sustained DPS", sustainedUnavailable ? "Unavailable" : fmt(finiteStats.sustainedDPS)],
            [targetDamageUnavailable ? `Reference ${avgDamageLabel}` : avgDamageLabel, fmt(stats.modded.averageShotDamage)],
            [targetDamageUnavailable ? "Reference Arsenal Total" : "Arsenal Total", fmt(stats.modded.arsenalDamage)],
            ["Crit Chance", `${fmt(stats.modded.critChance * 100, 1)}%`],
            ["Crit Mult", `${fmt(stats.modded.critMultiplier, 2)}x`],
            ["Crit Tier", `${fmt(stats.modded.averageCritTier, 2)}x`],
            ["Status", `${fmt(stats.modded.statusChance * 100, 1)}%`],
            ["Multishot", fmt(stats.modded.multishot, 2)],
            [rateLabel, fmt(stats.modded.fireRate, 2)],
            ["Avg Procs", fmt(stats.modded.averageProcsPerShot, 2)],
            ["DoT DPS", sustainedUnavailable ? "Unavailable" : fmt(finiteStats.modded.dotDps)],
        ];
        if (stats.modded.strainInfectionCritDamageBonus > 0 || stats.modded.strainFeverDamageBonus > 0) {
            rows.push(["Burst cyst assumption", `${stats.modded.strainInfectionCystsAtImpact}/8 at impact`]);
        }
        if (stats.modded.energyChannelNextHitBonusDamage > 0) {
            rows.push(["Energy Channel next-hit raw bonus", `+${fmt(stats.modded.energyChannelNextHitBonusDamage)} at ${fmt(stats.modded.energyChannelEnergySpent, 1)} Energy`]);
        }
        if (stats.modded.avengingTruthStoredDamage > 0) {
            rows.push(["Avenging Truth stored raw damage", `+${fmt(stats.modded.avengingTruthStoredDamage)} from ${fmt(stats.modded.avengingTruthIncomingDamageBlocked, 0)} blocked`]);
        }
        if (stats.modded.dreadfulKillshotBonus > 0) {
            rows.push(["Dreadful Killshot Burst bonus", `+${fmt(stats.modded.dreadfulKillshotBonus * 100, 0)}% at ${fmt(stats.modded.dreadfulKillshotCurrentHealth)} current Health`]);
        }
        if (stats.modded.necrophagicVigorBonus > 0) {
            rows.push(["Necrophagic Vigor Burst bonus", `+${fmt(stats.modded.necrophagicVigorBonus * 100, 0)}% Critical Chance and Critical Damage at ${fmt(stats.modded.necrophagicVigorHealthDrained)} Health drained`]);
        }
        if (stats.modded.deadlyManeuversHeadshotCritChanceBonus > 0) {
            rows.push(["Deadly Maneuvers Burst snapshot", `${stats.modded.deadlyManeuversShotsRemaining} buffed shot(s), ×${fmt(1 + stats.modded.deadlyManeuversHeadshotCritChanceBonus, 0)} headshot Critical Chance`]);
        }
        if (stats.modded.criticalPrecisionCritChanceBonus > 0) {
            rows.push(["Critical Precision Burst snapshot", `${stats.modded.criticalPrecisionHeadshotProjectiles} prior headshot projectiles, +${fmt(stats.modded.criticalPrecisionCritChanceBonus * 100, 1)}% base Critical Chance`]);
        }
        if (stats.modded.unseenDreadCritDamageBonus > 0) {
            rows.push(["Unseen Dread Burst snapshot", `invisible, +${fmt(stats.modded.unseenDreadCritDamageBonus * 100, 0)}% Critical Damage`]);
        }
                if (stats.modded.criticalMutationBonus > 0) {
                    rows.push(["Critical Mutation Burst snapshot", `${stats.modded.criticalMutationPriorKills} prior kills, +${fmt(stats.modded.criticalMutationBonus * 100, 0)}% Critical Chance and Critical Damage`]);
                }
        if (stats.modded.battacorAltFireChargeCount > 0) {
            rows.push(["Battacor Alt-Fire Burst snapshot", `${stats.modded.battacorAltFireChargeCount}/3 charges, ×${fmt(stats.modded.battacorAltFireChargeMultiplier, 0)} damage${stats.modded.sentientBarrageEquipped ? "; explosion suppressed" : "; includes same-target explosion"}`]);
        }
        if (stats.modded.sentientBarrageCritChanceAndDamageBonus > 0) {
            rows.push(["Sentient Barrage ready bonus", `+${fmt(stats.modded.sentientBarrageCritChanceAndDamageBonus * 100, 0)}% base Critical Chance and Critical Damage`]);
        }
        for (const [key, value] of Object.entries(stats.modded.rawDamageBreakdown)) {
            if ((value ?? 0) > 0) rows.push([key[0].toUpperCase() + key.slice(1), fmt(value ?? 0, 1)]);
        }
        return rows;
    }

    function sentientIncisionModelNote(
        stats: ReturnType<typeof calculateBuild>,
        unsupportedTarget = false,
    ): string | null {
        if (unsupportedTarget) {
            return "Sentient Incision has no supported target faction or active Overguard to select its adaptive element; this build's damage scores are unavailable.";
        }
        return targetHasOverguard && stats.modded.sentientIncisionDamageBonus > 0
            ? "Burst uses the initial Corrosive snapshot. Sustained and DoT scores are unavailable because the element changes when Overguard breaks."
            : null;
    }

    return (
        <WorkspacePanel className="space-y-3 p-4">
            <div className="flex items-center justify-between">
                <div className="text-sm font-semibold">Saved Builds</div>
                {weapon && <button onClick={() => setSaving(v => !v)} className="text-xs text-blue-400 hover:text-blue-300 transition-colors">{saving ? "Cancel" : "+ Save current"}</button>}
            </div>
            {scoreUnavailable && scoreUnavailableReason && (
                <p role="note" className="text-[10px] leading-relaxed text-amber-300">
                    Saved-build comparison scores are unavailable: {scoreUnavailableReason}
                </p>
            )}
            {saving && (
                <div className="flex gap-2">
                    <input type="text" placeholder="Build name…" value={saveName} onChange={e => setSaveName(e.target.value)}
                        onKeyDown={e => { if (e.key === "Enter") handleSave(); }}
                        className="flex-1 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-disabled)] focus:outline-none focus:border-[color:var(--wf-border-strong)]" />
                    <button onClick={handleSave} disabled={!saveName.trim()}
                        className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-600 disabled:opacity-40 transition-colors">Save</button>
                </div>
            )}
            {comparedBuilds.length > 1 && weapon && (
                <div className="rounded-xl border border-blue-900/40 bg-blue-950/10 p-3">
                    <div className="text-[10px] uppercase tracking-wide text-blue-300 mb-2">Side-by-side comparison</div>
                    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${comparedBuilds.length}, minmax(0, 1fr))` }}>
                        {comparedBuilds.map(b => {
                            const buildCfg = buildCfgFromSavedBuild(b);
                            const weaponState = applyWeaponConfig(weapon, selectedAttackIdx, buildCfg);
                            const effects = [...weaponState.activeIncarnonEffects, ...buildSavedBuildEffects(b)];
                            const hasSentientIncision = effects.some((effect) => (effect?.sentientIncisionDamageBonus ?? 0) > 0);
                            const sentientIncisionUnsupportedTarget = hasSentientIncision &&
                                weaponState.selectedWeapon.selectedAttackUsesSlamDamageBonus !== true &&
                                !getSentientIncisionDamageType(targetFaction, targetHasOverguard);
                            const options = { conditionalState, isEximusTarget: targetProfileOverride?.isEximusTarget, targetHasOverguard: getTargetProfileAssumptions(targetFaction, targetProfileOverride).overguard > 0, statusImmuneTypes: targetProfileOverride?.statusImmuneTypes, statusStackCaps: targetProfileOverride?.statusStackCaps, hitLocation: getTargetHitLocationProfile(targetFaction, targetProfileOverride) };
                            const stats = calculateBuild(
                                weaponState.selectedWeapon,
                                effects,
                                targetFaction,
                                options,
                            );
                            const finiteStats = hasBurstOnlyConditionalAssumption(conditionalState)
                                ? calculateBuild(weaponState.selectedWeapon, effects, targetFaction, {
                                    ...options,
                                    conditionalState: withoutBurstOnlyConditionalAssumptions(conditionalState) ?? conditionalState,
                                })
                                : stats;
                            return (
                                <div key={b.id} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] p-3 space-y-2">
                                    <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">{b.name}</div>
                                    {sentientIncisionModelNote(stats, sentientIncisionUnsupportedTarget) && (
                                        <p role="note" className="text-[10px] leading-relaxed text-amber-300">{sentientIncisionModelNote(stats, sentientIncisionUnsupportedTarget)}</p>
                                    )}
                                    <div className="space-y-1">
                                        {comparisonRows(stats, finiteStats, sentientIncisionUnsupportedTarget).map(([lbl, val]) => (
                                            <div key={lbl} className="flex justify-between gap-2 text-[11px]">
                                                <span className="text-[color:var(--wf-text-dim)]">{lbl}</span>
                                                <span className="font-mono text-[color:var(--wf-text)] text-right">{val}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
            {savedBuilds.length === 0 && <div className="text-[11px] text-[color:var(--wf-text-disabled)] text-center py-2">No saved builds yet.</div>}
            {thisWeapon.length > 0 && (
                <div className="space-y-1.5">
                    <div className="text-[10px] text-[color:var(--wf-text-dim)] uppercase tracking-wide">This weapon</div>
                    {thisWeapon.map(b => {
                        const stats = weapon ? (() => {
                            const buildCfg = buildCfgFromSavedBuild(b);
                            const weaponState = applyWeaponConfig(weapon, selectedAttackIdx, buildCfg);
                            const effects = [...weaponState.activeIncarnonEffects, ...buildSavedBuildEffects(b)];
                            const hasSentientIncision = effects.some((effect) => (effect?.sentientIncisionDamageBonus ?? 0) > 0);
                            const sentientIncisionUnsupportedTarget = hasSentientIncision &&
                                weaponState.selectedWeapon.selectedAttackUsesSlamDamageBonus !== true &&
                                !getSentientIncisionDamageType(targetFaction, targetHasOverguard);
                            const options = { conditionalState, isEximusTarget: targetProfileOverride?.isEximusTarget, targetHasOverguard: getTargetProfileAssumptions(targetFaction, targetProfileOverride).overguard > 0, statusImmuneTypes: targetProfileOverride?.statusImmuneTypes, statusStackCaps: targetProfileOverride?.statusStackCaps, hitLocation: getTargetHitLocationProfile(targetFaction, targetProfileOverride) };
                            const result = calculateBuild(weaponState.selectedWeapon, effects, targetFaction, options);
                            const finiteResult = hasBurstOnlyConditionalAssumption(conditionalState)
                                ? calculateBuild(weaponState.selectedWeapon, effects, targetFaction, {
                                    ...options,
                                    conditionalState: withoutBurstOnlyConditionalAssumptions(conditionalState) ?? conditionalState,
                                })
                                : result;
                            return { result, finiteResult, sentientIncisionUnsupportedTarget };
                        })() : null;
                        const weaponCatalogId = weapon ? `items:${weapon.sourceUniqueName ?? weapon.uniqueName}` : `items:${b.weaponUniqueName}`;
                        const savedMods = [
                            ...(b.stanceModUniqueName ? [b.stanceModUniqueName] : []),
                            ...b.slotModUniqueNames.filter(Boolean),
                            ...(b.hasExilus && b.exilusModUniqueName ? [b.exilusModUniqueName] : []),
                        ]
                            .map((un) => allMods.find((m) => m.uniqueName === un) ?? null)
                            .filter((m): m is ModEntry => m !== null);
                        const savedArcane = b.arcane1UniqueName
                            ? panelArcanes.find((a) => a.uniqueName === b.arcane1UniqueName) ?? null
                            : null;
                        return (
                            <div key={b.id} className={["rounded-lg border px-3 py-2",
                                comparing.has(b.id) ? "border-blue-700/50 bg-blue-950/10" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]"].join(" ")}>
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex min-w-0 items-center gap-2">
                                        <CatalogThumb catalogId={weaponCatalogId} name={b.weaponName} size="xs" />
                                        <div className="min-w-0">
                                            <div className="text-xs font-semibold text-[color:var(--wf-text)] truncate">{b.name}</div>
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">
                                                {b.slotModUniqueNames.filter(Boolean).length} mods · Rank {b.weaponRank}
                                                {b.hasCatalyst ? " · ◈" : ""}
                                                {b.hasExilus ? " · Exilus" : ""}
                                                {b.arcane1UniqueName ? " · Arcane" : ""}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex gap-1 shrink-0">
                                        {onCompareWithActive && (
                                            <button onClick={() => onCompareWithActive(b)} className="text-[10px] px-2 py-1 rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] transition-colors">
                                                Compare vs Active
                                            </button>
                                        )}
                                        <button onClick={() => toggleCompare(b.id)}
                                            className={["text-[10px] px-2 py-1 rounded border transition-colors",
                                                comparing.has(b.id) ? "border-blue-600 bg-blue-900/40 text-blue-300" : "border-[color:var(--wf-border-strong)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)]"].join(" ")}>
                                            {comparing.has(b.id) ? "Selected" : "Compare"}
                                        </button>
                                        <button onClick={() => onLoad(b)} className="text-[10px] px-2 py-1 rounded border border-[color:var(--wf-border-strong)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)] transition-colors">Load</button>
                                        <button type="button" aria-label={`Delete saved build ${b.name}`} onClick={() => deleteBuild(b.id)}
                                            className={`${ACTION_BUTTON} min-w-11 text-[color:var(--wf-text-muted)] hover:text-red-400`}>✕</button>
                                    </div>
                                </div>
                                {(savedMods.length > 0 || savedArcane) && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                        {savedMods.map((savedMod, idx) => (
                                            <CatalogThumb
                                                key={`${savedMod.uniqueName}-${idx}`}
                                                {...getModThumbProps(savedMod, weaponCatalogId, weapon?.name)}
                                                alt={getBuilderDisplayModName(savedMod)}
                                                size="xs"
                                            />
                                        ))}
                                        {savedArcane && (
                                            <CatalogThumb
                                                catalogId={`items:${savedArcane.uniqueName}`}
                                                entityKind="arcane"
                                                name={savedArcane.name}
                                                alt={savedArcane.name}
                                                size="xs"
                                            />
                                        )}
                                    </div>
                                )}
                                {comparing.has(b.id) && stats && (
                                    <>
                                        {sentientIncisionModelNote(stats.result, stats.sentientIncisionUnsupportedTarget) && (
                                            <p role="note" className="mt-2 text-[10px] leading-relaxed text-amber-300">{sentientIncisionModelNote(stats.result, stats.sentientIncisionUnsupportedTarget)}</p>
                                        )}
                                        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 mt-2 pt-2 border-t border-[color:var(--wf-border-subtle)]">
                                            {comparisonRows(stats.result, stats.finiteResult, stats.sentientIncisionUnsupportedTarget).slice(0, 12).map(([lbl, val]) => (
                                                <div key={lbl} className="flex items-center justify-between gap-2 text-[10px]">
                                                    <div className="text-[color:var(--wf-text-disabled)]">{lbl}</div>
                                                    <div className="font-mono text-blue-300 text-right">{val}</div>
                                                </div>
                                            ))}
                                        </div>
                                    </>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
            {others.length > 0 && (
                <div className="space-y-1.5">
                    <div className="text-[10px] text-[color:var(--wf-text-dim)] uppercase tracking-wide">Other weapons</div>
                    {others.map(b => (
                        <div key={b.id} className="flex items-center justify-between gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2">
                            <div className="flex min-w-0 items-center gap-2">
                                <CatalogThumb catalogId={`items:${b.weaponUniqueName}`} name={b.weaponName} size="xs" />
                                <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[color:var(--wf-text)] truncate">{b.name}</div>
                                    <div className="text-[10px] text-[color:var(--wf-text-dim)]">{b.weaponName} · {b.slotModUniqueNames.filter(Boolean).length} mods</div>
                                </div>
                            </div>
                            <button type="button" aria-label={`Delete saved build ${b.name}`} onClick={() => deleteBuild(b.id)}
                                className={`${ACTION_BUTTON} min-w-11 shrink-0 text-[color:var(--wf-text-muted)] hover:text-red-400`}>✕</button>
                        </div>
                    ))}
                </div>
            )}
        </WorkspacePanel>
    );
}

// ── Owned Mods ────────────────────────────────────────────────────────────────

export function OwnedModsPanel({ availableMods }: { availableMods: ModEntry[] }) {
    const inventoryCounts = useTrackerStore(s => s.state.inventory.counts ?? EMPTY_COUNTS);
    const inventoryModRanks = useTrackerStore(s => s.state.inventory.modRanks ?? EMPTY_MOD_RANKS);
    const inventoryModRankCounts = useTrackerStore(s => s.state.inventory.modRankCounts ?? EMPTY_MOD_RANK_COUNTS);
    const inventoryModUnknownRankCounts = useTrackerStore(s => s.state.inventory.modUnknownRankCounts ?? EMPTY_MOD_UNKNOWN_RANK_COUNTS);
    const setModCount = useTrackerStore(s => s.setModCount);
    const setModRankInventory = useTrackerStore(s => s.setModRankInventory);
    const [query, setQuery] = useState("");
    const allMods = useMemo(() => sortBuilderModsForDisplay(availableMods.filter(m => m.compatBucket !== "Riven")), [availableMods]);
    const ownedCountForMod = (path: string) => inventoryCounts[`mods:${path}`] ?? inventoryCounts[path] ?? 0;
    const filtered = useMemo(() => {
        const q = query.toLowerCase();
        return allMods.filter(m => !q || getBuilderDisplayModName(m).toLowerCase().includes(q));
    }, [allMods, query]);

    return (
        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] p-4 space-y-3">
            <div className="flex items-center justify-between">
                <div className="text-sm font-semibold">Owned Mods</div>
                <div className="flex gap-3 text-[10px]">
                    <button onClick={() => allMods.forEach(m => setModCount(m.path, 1, m.fusionLimit))} className="text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)]">All</button>
                    <button onClick={() => allMods.forEach(m => setModCount(m.path, 0))} className="text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)]">None</button>
                    <span className="text-[color:var(--wf-text-disabled)]">{allMods.filter(m => Number(ownedCountForMod(m.path)) > 0).length}/{allMods.length} owned</span>
                </div>
            </div>
            <input type="text" placeholder="Filter mods…" value={query} onChange={e => setQuery(e.target.value)}
                className="w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-disabled)] focus:outline-none focus:border-[color:var(--wf-border-strong)]" />
            <div className="max-h-64 overflow-y-auto rounded-lg border border-[color:var(--wf-border-subtle)] divide-y divide-[color:var(--wf-border-subtle)]/50">
                {filtered.map(m => {
                    const ownedCount = Number(ownedCountForMod(m.path));
                    const rankInventory = getModRankInventorySnapshot(
                        m.path,
                        ownedCount,
                        m.fusionLimit,
                        inventoryModRanks[m.path],
                        inventoryModRankCounts,
                        inventoryModUnknownRankCounts,
                    );
                    return (
                        <div key={m.uniqueName} className="flex flex-wrap items-center gap-2.5 px-3 py-1.5 hover:bg-[color:var(--wf-surface-soft)]">
                            <input type="checkbox" checked={ownedCount > 0}
                                onChange={() => setModCount(m.path, ownedCount > 0 ? 0 : 1, m.fusionLimit)}
                                className="accent-blue-500 shrink-0" aria-label={`Mark ${getBuilderDisplayModName(m)} owned`} />
                            <CatalogThumb catalogId={`mods:${m.path}`} entityKind="mod" name={getBuilderDisplayModName(m)} size="xs" />
                            <span className="shrink-0">
                                {m.polarity ? <PolarityIcon polarity={m.polarity} className="w-3.5 h-3.5 opacity-60" /> : <span className="text-[color:var(--wf-text-disabled)] text-xs">○</span>}
                            </span>
                            <div className="min-w-0 flex-1">
                                <div className="text-xs text-[color:var(--wf-text)] truncate">{getBuilderDisplayModName(m)}</div>
                                {m.statsLabel && <div className="text-[10px] text-[color:var(--wf-text-dim)] truncate">{m.statsLabel}</div>}
                            </div>
                            <ModRankInventoryEditor
                                maxRank={m.fusionLimit}
                                rankCounts={rankInventory.rankCounts}
                                unknownCount={rankInventory.unknownCount}
                                totalCount={rankInventory.totalCount}
                                onChange={(nextRanks, nextUnknown) => setModRankInventory(m.path, nextRanks, nextUnknown)}
                            />
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

export function OwnedArcanesPanel({ weapon }: { weapon: WeaponEntry | null }) {
    const inventoryArcaneRanks = useTrackerStore(s => s.state.inventory.arcaneRanks ?? EMPTY_ARCANE_RANKS);
    const inventoryArcaneRankCounts = useTrackerStore(s => s.state.inventory.arcaneRankCounts ?? EMPTY_ARCANE_RANKS);
    const inventoryArcaneUnknownCounts = useTrackerStore(s => s.state.inventory.arcaneUnknownRankCounts ?? EMPTY_COUNTS);
    const inventoryCounts = useTrackerStore(s => s.state.inventory.counts ?? EMPTY_COUNTS);
    const setArcaneRankInventory = useTrackerStore(s => s.setArcaneRankInventory);
    const [query, setQuery] = useState("");
    const allArcanes = useMemo(() => weapon ? getArcanesForWeapon(weapon) : [], [weapon]);
    const filtered = useMemo(() => {
        const q = query.toLowerCase();
        return allArcanes.filter(a => !q || a.name.toLowerCase().includes(q));
    }, [allArcanes, query]);

    return (
        <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] p-4 space-y-3">
            <div className="flex items-center justify-between">
                <div className="text-sm font-semibold">Owned Arcanes</div>
                <div className="text-[10px] text-[color:var(--wf-text-dim)]">Shared with Mods &amp; Arcanes inventory</div>
            </div>
            <input type="text" placeholder="Filter arcanes…" value={query} onChange={e => setQuery(e.target.value)}
                className="w-full rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] px-3 py-1.5 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-disabled)] focus:outline-none focus:border-[color:var(--wf-border-strong)]" />
            <div className="max-h-[28rem] overflow-y-auto rounded-lg border border-[color:var(--wf-border-subtle)] divide-y divide-[color:var(--wf-border-subtle)]/50">
                {filtered.map(arcane => {
                    const exactRankCounts = inventoryArcaneRankCounts[arcane.uniqueName];
                    const rankCounts = exactRankCounts ?? inventoryArcaneRanks[arcane.uniqueName] ?? {};
                    const unknownCount = Math.max(0, Math.floor(Number(inventoryArcaneUnknownCounts[arcane.uniqueName] ?? 0) || 0));
                    const fallbackCount = Number(inventoryCounts[`mods:${arcane.uniqueName}`] ?? inventoryCounts[arcane.uniqueName] ?? 0);
                    const highestOwnedRank = getHighestOwnedArcaneRankWithFallback(rankCounts, fallbackCount);
                    return (
                        <div key={arcane.uniqueName} className="px-3 py-3 space-y-2">
                            <div className="flex items-start justify-between gap-3">
                                <div className="flex min-w-0 items-center gap-2">
                                    <CatalogThumb catalogId={`items:${arcane.uniqueName}`} entityKind="arcane" name={arcane.name} size="sm" />
                                    <div className="min-w-0">
                                        <div className="text-xs text-[color:var(--wf-text)] truncate">{arcane.name}</div>
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)]">{highestOwnedRank === null ? "Not owned" : `Highest owned rank: R${highestOwnedRank}`}</div>
                                    </div>
                                </div>
                                <div className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">{arcane.rarity}</div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {Array.from({ length: arcane.maxRank + 1 }, (_, rank) => {
                                    const countAtRank = Math.max(0, Math.floor(Number(rankCounts[String(rank)] ?? 0) || 0));
                                    const isSelected = countAtRank > 0 || (highestOwnedRank === rank && Object.keys(rankCounts).length === 0);
                                    return (
                                        <button
                                            key={rank}
                                            className={[
                                                "rounded-lg border px-3 py-2 text-xs font-semibold transition-colors",
                                                isSelected
                                                    ? "border-emerald-700/60 bg-emerald-950/35 text-emerald-200"
                                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-surface-soft)]",
                                            ].join(" ")}
                                            onClick={() => {
                                                const nextCounts: Record<string, number> = { ...rankCounts };
                                                if (isSelected) {
                                                    delete nextCounts[String(rank)];
                                                } else {
                                                    nextCounts[String(rank)] = 1;
                                                }
                                                setArcaneRankInventory(arcane.uniqueName, nextCounts, unknownCount);
                                            }}
                                        >
                                            R{rank}{countAtRank > 1 ? ` ×${countAtRank}` : ""}
                                        </button>
                                    );
                                })}
                                <button
                                    className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text)]"
                                    onClick={() => setArcaneRankInventory(arcane.uniqueName, {}, 0)}
                                >
                                    Clear
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

export function InlineStatRow({ label, value, sub, tooltip, labelClassName }: {
    label: ReactNode;
    value: string;
    sub?: string;
    tooltip?: string;
    labelClassName?: string;
}) {
    const [show, setShow] = useState(false);
    return (
        <div
            className={["relative flex items-center justify-between gap-3", tooltip ? "cursor-help" : ""].join(" ")}
            onMouseEnter={() => tooltip && setShow(true)}
            onMouseLeave={() => setShow(false)}
        >
            <span className={["flex items-center gap-1", labelClassName ?? "text-sky-200/85"].join(" ")}>
                {label}
                {tooltip && <span className="text-[color:var(--wf-text-disabled)] text-[8px]">?</span>}
            </span>
            <div className="text-right">
                <div className="font-mono text-yellow-200">{value}</div>
                {sub && <div className="text-[10px] text-[color:var(--wf-text-dim)]">{sub}</div>}
            </div>
            {show && tooltip && (
                <div className="absolute bottom-full left-0 mb-1.5 z-50 w-60 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-2 text-[11px] text-[color:var(--wf-text)] shadow-xl leading-relaxed pointer-events-none whitespace-pre-line">
                    {tooltip}
                </div>
            )}
        </div>
    );
}
