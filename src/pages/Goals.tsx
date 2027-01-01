// Goals page — shell component.
// Heavy rendering lives in ./goals/ subdirectory:
//   goalsUtils.ts      — constants and display helpers
//   GoalsTreeView.tsx  — shared-plan tree and crafting modal
//   GoalCard.tsx       — individual goal expansion card

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { CatalogThumb } from "../components/media/CatalogThumb";
import { ItemAcquisitionMethods } from "../components/acquisition/ItemAcquisitionMethods";
import { useTrackerStore } from "../store/store";
import { useShallow } from "zustand/react/shallow";
import { getCanonicalCatalogId } from "../domain/catalog/catalogIdentity";
import { buildRequirementsSnapshot, type SyndicateScopeMode } from "../domain/logic/requirementEngine";
import { buildGoalLeafPlan, includeSyndicateSacrifices, normalizeSharedCatalogGoals } from "../domain/logic/goalLeafPlan";
import type { UserGoalV1 } from "../domain/models/userState";
import { useWorldStateData } from "../lib/useWorldStateData";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { FULL_CATALOG, type CatalogId } from "../domain/catalog/loadFullCatalog";
import { isRecordGoalEligible } from "../domain/catalog/acquisitionEligibility";
import { CARD_STYLE, EMPTY_OBJ, EMPTY_ARR, type GoalsTab, safeInt } from "./goals/goalsUtils";
import { GoalCard } from "./goals/GoalCard";
import { GoalsBulkDialog } from "./goals/GoalsBulkDialog";
import {
    applyGoalsBulkPreview,
    buildGoalsBulkPreview,
    type GoalBulkOperation,
    type GoalBulkRow,
    type GoalBulkScope,
    type GoalsBulkPreview,
    type GoalsBulkSelection,
    type GoalsBulkUndo,
} from "./goals/goalsBulk";
import { getStorageScopeEpoch } from "../store/scopedStorageCore";
import { WorkspaceAction, WorkspaceCommandBar, WorkspaceFilterBar, WorkspaceFilterGroup, WorkspaceHero, WorkspacePillButton, WorkspaceSection, WorkspaceSegmented, WorkspaceSegmentedButton, WorkspaceStat } from "../components/workspace/WorkspaceChrome";
import { openSearchDetailFromWorkspace } from "../domain/search/searchDetailNavigation";
import { getSearchDetailRefForCatalogId } from "../domain/search/catalogDetailRef";
import { getGoalCatalogKindForCatalogId, getOwnedCountForCatalogId } from "../domain/goals/catalogGoals";
import { buildCatalogSharedRequirementPlan, resolveCatalogPendingCrafts } from "../domain/logic/sharedRequirementCatalog";
import type { RequirementPlanNode } from "../domain/logic/sharedRequirementEngine";
import { canShowFarmingCatalogItem } from "../domain/logic/farmingPlannerAccess";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";

const EMPTY_NUMBER_MAP: Record<string, number> = {};
const EMPTY_GOALS: UserGoalV1[] = [];
const EMPTY_INVENTORY = {};

function PillButton(props: { label: string; active: boolean; onClick: () => void }) {
    return <WorkspacePillButton label={props.label} active={props.active} onClick={props.onClick} className="min-h-10" />;
}

// Inline count editor for requirements items — updates the shared inventory counts.
function InlineCountEditor(props: { catalogId: string; itemName: string; have: number; totalNeed: number }) {
    const setCount = useTrackerStore((s) => s.setCount);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState("");

    function commit() {
        const n = parseInt(draft, 10);
        if (!isNaN(n) && n >= 0) setCount(props.catalogId, n);
        setEditing(false);
    }

    if (editing) {
        return (
            <div className="flex items-center gap-1">
                <input
                    autoFocus
                    type="number"
                    min={0}
                    aria-label={`Owned count for ${props.itemName}`}
                    className="min-h-10 w-20 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-2 py-1 text-xs font-mono text-[color:var(--wf-text-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setEditing(false); }}
                    onBlur={commit}
                />
                <span className="text-[11px] text-[color:var(--wf-text-dim)]">/ {props.totalNeed.toLocaleString()}</span>
            </div>
        );
    }

    return (
        <button
            type="button"
            aria-label={`Update owned count for ${props.itemName} (${props.have.toLocaleString()} of ${props.totalNeed.toLocaleString()})`}
            className="group inline-flex min-h-10 items-center gap-1 rounded-lg px-2 transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
            onClick={() => { setDraft(String(props.have)); setEditing(true); }}
            title="Click to update your count"
        >
            <span className="text-[11px] text-[color:var(--wf-text-muted)] font-mono group-hover:text-[color:var(--wf-text)] transition-colors">
                {props.have.toLocaleString()} / {props.totalNeed.toLocaleString()}
            </span>
            <svg className="w-3 h-3 text-[color:var(--wf-text-disabled)] group-hover:text-[color:var(--wf-text-muted)] transition-colors" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
            </svg>
        </button>
    );
}

// A single requirements-goals row with optional crafting ingredient expansion.
function ReqItemRow(props: { catalogId: CatalogId; name: string; totalNeed: number; have: number; remaining: number; pending?: number; syndicateLabel?: string }) {
    const { catalogId, name, totalNeed, have, remaining, pending = 0, syndicateLabel } = props;
    const [expanded, setExpanded] = useState(false);
    const [ingredients, setIngredients] = useState<Array<{ catalogId: CatalogId; name: string; count: number }>>([]);

    useEffect(() => {
        let cancelled = false;
        void import("../catalog/items/itemRequirements")
            .then((mod) => {
                if (cancelled) return;
                const comps = mod.getItemRequirements(catalogId);
                if (!Array.isArray(comps) || comps.length === 0) {
                    setIngredients([]);
                    return;
                }
                setIngredients(
                    comps
                        .filter((c) => c?.catalogId && safeInt(c.count ?? 0, 0) > 0)
                        .map((c) => {
                            const cid = c.catalogId as CatalogId;
                            const dispName = FULL_CATALOG.recordsById[cid]?.displayName ?? String(cid);
                            return { catalogId: cid, name: dispName, count: safeInt(c.count ?? 0, 0) };
                        }),
                );
            })
            .catch(() => {
                if (!cancelled) setIngredients([]);
            });
        return () => {
            cancelled = true;
        };
    }, [catalogId]);

    const pct = totalNeed > 0 ? Math.min(100, Math.round((have / totalNeed) * 100)) : 0;
    const done = remaining === 0;
    const detailRef = getSearchDetailRefForCatalogId(catalogId);

    return (
        <div className={["rounded-xl border bg-[color:var(--wf-surface-input)]/30 p-3", done ? "border-[color:var(--wf-border-subtle)]/40 opacity-60" : "border-[color:var(--wf-border-subtle)]"].join(" ")}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                        <CatalogThumb catalogId={String(catalogId)} name={name} size="sm" />
                        {detailRef ? (
                            <button
                                type="button"
                                onClick={() => openSearchDetailFromWorkspace(detailRef)}
                                className="min-h-6 min-w-6 text-left text-sm font-semibold break-words text-[color:var(--wf-accent-text)] hover:underline"
                            >
                                {name}
                            </button>
                        ) : (
                            <div className="text-sm font-semibold break-words">{name}</div>
                        )}
                        {done && <span className="text-[10px] text-[color:var(--wf-success)] font-mono">✓ done</span>}
                    </div>
                    {syndicateLabel && (
                        <div className="text-[11px] text-[color:var(--wf-text-dim)] mt-0.5">{syndicateLabel}</div>
                    )}
                    {/* Progress bar */}
                    <div className="mt-1.5 flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-[color:var(--wf-surface-strong)] overflow-hidden">
                            <div className="h-full rounded-full bg-[color:var(--wf-progress-fill)] transition-all" style={{ width: `${pct}%` }} />
                        </div>
                        <InlineCountEditor catalogId={String(catalogId)} itemName={name} have={have} totalNeed={totalNeed} />
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <div className="text-xs font-mono text-[color:var(--wf-text-strong)] font-semibold text-right">
                        {remaining.toLocaleString()} left
                        {pending > 0 && (
                            <div className="text-[11px] font-medium text-[color:var(--wf-info)]">
                                {pending.toLocaleString()} in Foundry
                            </div>
                        )}
                    </div>
                    {ingredients.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setExpanded((v) => !v)}
                            className="min-h-10 text-xs rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1 text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] transition-colors"
                            title={expanded ? "Hide crafting ingredients" : "Show crafting ingredients"}
                        >
                            {expanded ? "▲ Hide" : "▼ Crafting"}
                        </button>
                    )}
                </div>
            </div>

            <div className="mt-2"><ItemAcquisitionMethods catalogId={catalogId} defaultExpanded={false} /></div>
            {/* Flat ingredient list */}
            {expanded && ingredients.length > 0 && (
                <div className="mt-2 ml-4 space-y-1 border-l-2 border-[color:var(--wf-border-subtle)] pl-3">
                    {ingredients.map((ing) => (
                        <div key={String(ing.catalogId)} className="flex items-center justify-between gap-2 text-xs text-[color:var(--wf-text)]">
                            <div className="flex min-w-0 items-center gap-2">
                                <CatalogThumb catalogId={String(ing.catalogId)} name={ing.name} size="xs" />
                                <span className="truncate">{ing.name}</span>
                            </div>
                            <span className="font-mono text-[color:var(--wf-text-muted)] shrink-0">×{ing.count.toLocaleString()}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

const GOAL_PICKER_PREVIEW_LIMIT = 12;
const GOAL_PICKER_EXPANDED_CAP = 500;

type RemovedGoalUndoState = {
    goal: UserGoalV1;
    index: number;
    name: string;
};

export default function Goals() {
    const worldState = useWorldStateData();
    const { accessibilityMode, spoilerProtection } = useFarmingPlannerPreferences();
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const addGoalCatalog = useTrackerStore((s) => s.addGoalCatalog);
    const goalPickerPopoverId = useId();
    const addGoalButtonRef = useRef<HTMLButtonElement | null>(null);
    const goalPickerContainerRef = useRef<HTMLDivElement | null>(null);

    const { goals, syndicates, completedPrereqs, inventory, masteryRank, nodeCompletedMap, railjackIntrinsics } = useTrackerStore(
        useShallow((s) => ({
            goals: Array.isArray(s.state.goals) ? s.state.goals : EMPTY_GOALS,
            syndicates: s.state.syndicates ?? EMPTY_ARR,
            completedPrereqs: s.state.prereqs?.completed ?? EMPTY_OBJ,
            inventory: s.state.inventory,
            masteryRank: s.state.player?.masteryRank ?? null,
            nodeCompletedMap: s.state.missions?.nodeCompleted ?? EMPTY_OBJ,
            railjackIntrinsics: s.state.intrinsics?.railjack ?? EMPTY_NUMBER_MAP,
        }))
    );
    const inventoryCounts = useTrackerStore((s) => s.state.inventory.counts);
    const effectiveCompletedPrereqs = useMemo(
        () => deriveCompletedMap(completedPrereqs, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, inventoryCounts),
        [completedPrereqs, syndicates, masteryRank, nodeCompletedMap, railjackIntrinsics, inventoryCounts],
    );
    const [reqScope, setReqScope] = useState<SyndicateScopeMode>("nextOnly");
    const rankScopeLabel = reqScope === "allRemaining" ? "All remaining ranks" : "Next rank only";
    const visiblePlanGoals = useMemo(
        () => normalizeSharedCatalogGoals(goals, completedPrereqs, spoilerProtection),
        [goals, completedPrereqs, spoilerProtection],
    );
    const canShowPlanItem = useCallback((catalogId: string) => canShowFarmingCatalogItem(catalogId, completedPrereqs, spoilerProtection),
        [completedPrereqs, spoilerProtection]);
    // Keep gross sacrifices, even ones covered in isolation: the same stock can be needed by a recipe.
    const requirementsOnly = useMemo(() => buildRequirementsSnapshot({
        syndicates,
        goals: EMPTY_GOALS,
        completedPrereqs: EMPTY_OBJ,
        inventory: EMPTY_INVENTORY,
        syndicateScope: reqScope,
    }), [syndicates, reqScope]);
    const sacrificeLines = useMemo(() => requirementsOnly.itemLines.filter((line) => {
        const canonical = getCanonicalCatalogId(line.key);
        return canShowPlanItem(line.key) && (line.key === canonical || canShowPlanItem(canonical));
    }), [requirementsOnly.itemLines, canShowPlanItem]);
    const { goals: sharedPlanGoals, syndicateLabelsByGoalId } = useMemo(
        () => includeSyndicateSacrifices(visiblePlanGoals, sacrificeLines),
        [visiblePlanGoals, sacrificeLines],
    );
    const planContext = useMemo(() => ({ inventory, completedPrereqs: effectiveCompletedPrereqs,
        explicitCompletedPrereqs: completedPrereqs, accessibilityMode, spoilerProtection,
        syndicates: Object.fromEntries(syndicates.map((syndicate) => [syndicate.id, syndicate])),
        vaultTrader: worldState?.vaultTrader }),
    [inventory, effectiveCompletedPrereqs, completedPrereqs, accessibilityMode, spoilerProtection, syndicates, worldState?.vaultTrader]);
    const sharedPlan = useMemo(() => buildCatalogSharedRequirementPlan({ ...planContext, goals: sharedPlanGoals }),
        [planContext, sharedPlanGoals]);
    const goalRoots = useMemo(() => {
        const roots = new Map<string, RequirementPlanNode>();
        for (const { goalId, root } of sharedPlan.goals) {
            if (!syndicateLabelsByGoalId.has(goalId)) roots.set(goalId, root);
        }
        return roots;
    }, [sharedPlan, syndicateLabelsByGoalId]);
    const leafPlan = useMemo(() => buildGoalLeafPlan({ plan: sharedPlan, inventory, syndicateLabelsByGoalId, canShowItem: canShowPlanItem }),
        [sharedPlan, inventory, syndicateLabelsByGoalId, canShowPlanItem]);
    const previewInactiveGoal = useCallback((goalId: string) => {
        const goal = visiblePlanGoals.find((entry) => entry.id === goalId);
        return goal ? buildCatalogSharedRequirementPlan({ ...planContext, goals: [{ ...goal, isActive: true }] }).goals[0]?.root : undefined;
    }, [planContext, visiblePlanGoals]);

    const [tab, setTab] = useState<GoalsTab>("personal");
    const [goalPickerOpen, setGoalPickerOpen] = useState(false);
    const [goalPickerSearch, setGoalPickerSearch] = useState("");
    const [goalPickerShowAll, setGoalPickerShowAll] = useState(false);
    const [removedGoalUndo, setRemovedGoalUndo] = useState<RemovedGoalUndoState | null>(null);
    const [selectedGoalIds, setSelectedGoalIds] = useState<Set<string>>(() => new Set());
    const lastSelectedGoalIdRef = useRef<string | null>(null);
    const bulkMutatingRef = useRef(false);
    const bulkButtonRef = useRef<HTMLButtonElement | null>(null);
    const [bulkDialogState, setBulkDialogState] = useState<{
        selection: GoalsBulkSelection;
        initialScope: GoalBulkScope;
        initialOperation: GoalBulkOperation;
    } | null>(null);
    const [bulkUndo, setBulkUndo] = useState<GoalsBulkUndo | null>(null);
    const [bulkNotice, setBulkNotice] = useState<string | null>(null);

    const closeGoalPicker = useCallback((restoreFocus: boolean) => {
        setGoalPickerOpen(false);
        setGoalPickerSearch("");
        setGoalPickerShowAll(false);
        if (restoreFocus) {
            requestAnimationFrame(() => {
                addGoalButtonRef.current?.focus();
            });
        }
    }, []);

    useEffect(() => {
        if (!goalPickerOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeGoalPicker(true);
            }
        };
        const onPointerDown = (event: MouseEvent | TouchEvent) => {
            const container = goalPickerContainerRef.current;
            const target = event.target as Node | null;
            if (container && target && !container.contains(target)) {
                closeGoalPicker(false);
            }
        };
        document.addEventListener("keydown", onKeyDown);
        document.addEventListener("mousedown", onPointerDown);
        document.addEventListener("touchstart", onPointerDown, { passive: true });
        return () => {
            document.removeEventListener("keydown", onKeyDown);
            document.removeEventListener("mousedown", onPointerDown);
            document.removeEventListener("touchstart", onPointerDown);
        };
    }, [goalPickerOpen, closeGoalPicker]);

    useEffect(() => {
        return useTrackerStore.subscribe((next, prev) => {
            if (bulkMutatingRef.current) return;
            const prevGoals = Array.isArray(prev.state.goals) ? prev.state.goals : EMPTY_GOALS;
            const nextGoals = Array.isArray(next.state.goals) ? next.state.goals : EMPTY_GOALS;
            if (nextGoals.length === prevGoals.length - 1) {
                const nextIds = new Set(nextGoals.map((g) => g?.id));
                const removedIndex = prevGoals.findIndex((g) => g && !nextIds.has(g.id));
                if (removedIndex >= 0) {
                    const removed = prevGoals[removedIndex];
                    if (removed) {
                        const cid = String(removed.catalogId) as CatalogId;
                        const itemName = FULL_CATALOG.recordsById[cid]?.displayName ?? String(removed.catalogId);
                        setBulkUndo(null);
                        setBulkNotice(null);
                        setRemovedGoalUndo({
                            goal: structuredClone(removed),
                            index: removedIndex,
                            name: itemName,
                        });
                    }
                }
            }
        });
    }, []);

    const handleUndoRemoveGoal = useCallback(() => {
        if (!removedGoalUndo) return;
        useTrackerStore.getState().restoreRemovedGoal(removedGoalUndo.goal, removedGoalUndo.index);
        setRemovedGoalUndo(null);
    }, [removedGoalUndo]);

    // Personal goals filter / sort state
    const [search, setSearch] = useState("");
    const [filterStatus, setFilterStatus] = useState<"all" | "active" | "inactive">("all");
    const [filterDone, setFilterDone] = useState<"all" | "remaining" | "done">("all");
    const [sortBy, setSortBy] = useState<"default" | "activeFirst" | "nameAZ" | "nameZA" | "mostRemaining" | "leastRemaining" | "mostProgress" | "leastProgress">("default");

    const { personalRows, goalNamesById, activeGoalCount, completedGoalCount } = useMemo(() => {
        const goalNamesById = new Map<string, string>();
        let activeGoalCount = 0;
        let completedGoalCount = 0;
        const personalRows = [];
        for (const goal of visiblePlanGoals) {
            const cid = goal.catalogId as CatalogId;
            const name = FULL_CATALOG.recordsById[cid]?.displayName ?? "Unknown item";
            const qty = Math.max(1, safeInt(goal.qty, 1));
            const root = goalRoots.get(goal.id);
            const have = root?.owned ?? getOwnedCountForCatalogId(cid, inventory);
            const remaining = Math.max(0, qty - have);
            const remainingToGet = Math.max(0, remaining - (root?.pending ?? 0));
            if (goal.isActive) activeGoalCount += 1;
            if (remaining === 0) completedGoalCount += 1;
            goalNamesById.set(goal.id, name);
            personalRows.push({ id: goal.id, catalogId: goal.catalogId, orderIndex: personalRows.length, explicitPriority: goal.priority ?? 0, isActive: goal.isActive, isDone: remaining === 0, remaining, remainingToGet, have, qty, name });
        }
        return { personalRows, goalNamesById, activeGoalCount, completedGoalCount };
    }, [visiblePlanGoals, goalRoots, inventory]);
    const totalGoalCount = personalRows.length;

    // Only the personal cards respond to the search, filters, and sort.
    const sortedGoalIds = useMemo(() => {
        const searchLower = search.trim().toLowerCase();
        const filtered = personalRows.filter((row) =>
            (!searchLower || row.name.toLowerCase().includes(searchLower))
            && (filterStatus === "all" || row.isActive === (filterStatus === "active"))
            && (filterDone === "all" || (row.remaining === 0) === (filterDone === "done")),
        );

        filtered.sort((a, b) => {
            switch (sortBy) {
                case "nameAZ": return a.name.localeCompare(b.name);
                case "nameZA": return b.name.localeCompare(a.name);
                case "mostRemaining": return b.remainingToGet - a.remainingToGet || b.remaining - a.remaining || a.name.localeCompare(b.name);
                case "leastRemaining": return a.remainingToGet - b.remainingToGet || a.remaining - b.remaining || a.name.localeCompare(b.name);
                case "mostProgress": {
                    const pa = a.qty > 0 ? a.have / a.qty : 1;
                    const pb = b.qty > 0 ? b.have / b.qty : 1;
                    return pb - pa || a.name.localeCompare(b.name);
                }
                case "leastProgress": {
                    const pa = a.qty > 0 ? a.have / a.qty : 1;
                    const pb = b.qty > 0 ? b.have / b.qty : 1;
                    return pa - pb || a.name.localeCompare(b.name);
                }
                case "activeFirst":
                    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
                    if (a.remainingToGet !== b.remainingToGet) return b.remainingToGet - a.remainingToGet;
                    if (a.remaining !== b.remaining) return b.remaining - a.remaining;
                    return a.name.localeCompare(b.name);
                default:
                    return (b.explicitPriority - a.explicitPriority) || (a.orderIndex - b.orderIndex);
            }
        });

        return filtered.map((row) => row.id);
    }, [personalRows, search, filterStatus, filterDone, sortBy]);

    const displayedGoalIdSet = useMemo(
        () => (selectedGoalIds.size === 0 ? null : new Set(sortedGoalIds)),
        [sortedGoalIds, selectedGoalIds.size],
    );

    // Keep selection scoped strictly to currently displayed goals so hidden/filtered goals are never acted on unintentionally.
    useEffect(() => {
        if (!displayedGoalIdSet) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSelectedGoalIds((current) => {
            if (current.size === 0) return current;
            const next = new Set<string>();
            for (const id of current) {
                if (displayedGoalIdSet.has(id)) next.add(id);
            }
            return next.size === current.size ? current : next;
        });
    }, [displayedGoalIdSet]);

    const selectedDisplayedCount = useMemo(() => {
        if (!displayedGoalIdSet || selectedGoalIds.size === 0) return 0;
        let count = 0;
        for (const id of selectedGoalIds) {
            if (displayedGoalIdSet.has(id)) count += 1;
        }
        return count;
    }, [selectedGoalIds, displayedGoalIdSet]);

    const allDisplayedSelected =
        sortedGoalIds.length > 0 && selectedDisplayedCount === sortedGoalIds.length;
    const someDisplayedSelected =
        selectedDisplayedCount > 0 && !allDisplayedSelected;

    const toggleAllDisplayedGoals = useCallback((checked: boolean) => {
        setSelectedGoalIds(() => (checked ? new Set(sortedGoalIds) : new Set()));
        lastSelectedGoalIdRef.current = null;
    }, [sortedGoalIds]);

    const toggleGoalSelected = useCallback((goalId: string, checked: boolean, shiftKey: boolean) => {
        setSelectedGoalIds((current) => {
            const next = new Set(current);
            const anchorId = lastSelectedGoalIdRef.current;
            if (shiftKey && anchorId && anchorId !== goalId) {
                const start = sortedGoalIds.indexOf(anchorId);
                const end = sortedGoalIds.indexOf(goalId);
                if (start >= 0 && end >= 0) {
                    const [lo, hi] = start < end ? [start, end] : [end, start];
                    for (let i = lo; i <= hi; i += 1) {
                        const id = sortedGoalIds[i];
                        if (!id) continue;
                        if (checked) next.add(id);
                        else next.delete(id);
                    }
                    return next;
                }
            }
            if (checked) next.add(goalId);
            else next.delete(goalId);
            return next;
        });
        lastSelectedGoalIdRef.current = goalId;
    }, [sortedGoalIds]);

    const bulkRows = useMemo<GoalBulkRow[]>(
        () => personalRows.map((row) => ({
            id: row.id,
            catalogId: row.catalogId,
            name: row.name,
            qty: row.qty,
            isActive: row.isActive,
            isDone: row.isDone,
            have: row.have,
            remaining: row.remaining,
        })),
        [personalRows],
    );

    const buildCurrentBulkSelection = useCallback((): GoalsBulkSelection => ({
        allRows: bulkRows,
        filteredIds: sortedGoalIds,
        selectedIds: new Set(selectedGoalIds),
        snapshotInventory: inventory,
        inventoryDependentFilter: filterDone !== "all",
        scopeEpoch: getStorageScopeEpoch(),
    }), [bulkRows, sortedGoalIds, selectedGoalIds, inventory, filterDone]);

    const executeGoalsBulk = useCallback((preview: GoalsBulkPreview): GoalsBulkUndo | null => {
        bulkMutatingRef.current = true;
        try {
            return applyGoalsBulkPreview(preview);
        } finally {
            bulkMutatingRef.current = false;
        }
    }, []);

    const finishBulkApply = useCallback((undo: GoalsBulkUndo) => {
        setRemovedGoalUndo(null);
        setBulkUndo(undo);
        setBulkNotice(undo.summary);
        setSelectedGoalIds(new Set());
        lastSelectedGoalIdRef.current = null;
        setBulkDialogState(null);
    }, []);

    const openBulkDialog = useCallback((initialScope?: GoalBulkScope, initialOperation: GoalBulkOperation = "remove") => {
        const selection = buildCurrentBulkSelection();
        const scope = initialScope ?? (selection.selectedIds.size > 0 ? "selected" : "filtered");
        setBulkDialogState({ selection, initialScope: scope, initialOperation });
    }, [buildCurrentBulkSelection]);

    const runQuickSelectedBulk = useCallback((operation: "activate" | "deactivate") => {
        const selection = buildCurrentBulkSelection();
        if (selection.selectedIds.size === 0) return;
        const snapshot = useTrackerStore.getState().state.goals;
        const preview = buildGoalsBulkPreview(selection, snapshot, "selected", operation, null);
        if (preview.changes.length === 0) {
            setRemovedGoalUndo(null);
            setBulkUndo(null);
            setBulkNotice(
                operation === "activate"
                    ? "All selected eligible goals are already active."
                    : "All selected goals are already inactive.",
            );
            return;
        }
        const undo = executeGoalsBulk(preview);
        if (undo) finishBulkApply(undo);
    }, [buildCurrentBulkSelection, executeGoalsBulk, finishBulkApply]);

    const handleUndoBulkGoals = useCallback(() => {
        if (!bulkUndo) return;
        bulkMutatingRef.current = true;
        let restored = false;
        try {
            restored = bulkUndo.restore();
        } finally {
            bulkMutatingRef.current = false;
        }
        setBulkUndo(null);
        setBulkNotice(
            restored
                ? "Restored the previous goals snapshot."
                : "Cannot undo: goals have changed since that bulk action.",
        );
    }, [bulkUndo]);

    const selectedStatusCounts = useMemo(() => {
        let active = 0;
        let inactive = 0;
        if (selectedDisplayedCount === 0) return { active, inactive };
        for (const row of personalRows) {
            if (!selectedGoalIds.has(row.id)) continue;
            if (row.isActive) active += 1;
            else inactive += 1;
        }
        return { active, inactive };
    }, [personalRows, selectedGoalIds, selectedDisplayedCount]);

    const moveGoalPriority = useCallback((goalId: string, direction: -1 | 1) => {
        if (sortBy !== "default") return;
        const visibleIdx = sortedGoalIds.indexOf(goalId);
        const targetIdx = visibleIdx + direction;
        if (visibleIdx < 0 || targetIdx < 0 || targetIdx >= sortedGoalIds.length) return;
        const targetGoalId = sortedGoalIds[targetIdx];
        if (!targetGoalId) return;
        useTrackerStore.getState().reorderGoalPriority(goalId, targetGoalId);
    }, [sortedGoalIds, sortBy]);

    const goalPickerMatches = useMemo(() => {
        if (!goalPickerOpen) return [];
        const query = goalPickerSearch.trim().toLowerCase();
        return Object.values(FULL_CATALOG.recordsById)
            .filter(
                (record) =>
                    record.isDisplayable
                    && canShowFarmingCatalogItem(String(record.id), completedPrereqs, spoilerProtection)
                    && (!query || record.displayName.toLowerCase().includes(query))
                    && isRecordGoalEligible(record.id),
            )
            .sort((a, b) => a.displayName.localeCompare(b.displayName));
    }, [goalPickerOpen, goalPickerSearch, completedPrereqs, spoilerProtection]);

    const goalPickerCandidates = useMemo(() => {
        if (!goalPickerShowAll) {
            return goalPickerMatches.slice(0, GOAL_PICKER_PREVIEW_LIMIT);
        }
        return goalPickerSearch.trim().length > 0
            ? goalPickerMatches
            : goalPickerMatches.slice(0, GOAL_PICKER_EXPANDED_CAP);
    }, [goalPickerMatches, goalPickerSearch, goalPickerShowAll]);

    const requirementsLines = useMemo(() => {
        if (tab !== "requirements") return [];
        const pendingById = new Map<string, number>();
        for (const craft of resolveCatalogPendingCrafts({
            inventory,
            completedPrereqs: effectiveCompletedPrereqs,
            explicitCompletedPrereqs: completedPrereqs,
            spoilerProtection,
        }) ?? []) {
            const canonical = getCanonicalCatalogId(craft.itemId);
            pendingById.set(canonical, (pendingById.get(canonical) ?? 0) + craft.quantity);
        }
        const missing = [];
        for (const line of sacrificeLines) {
            const have = getOwnedCountForCatalogId(line.key, inventory);
            if (have < line.totalNeed) {
                const pending = Math.min(line.totalNeed - have, pendingById.get(getCanonicalCatalogId(line.key)) ?? 0);
                missing.push({ ...line, have, pending, remaining: line.totalNeed - have });
            }
        }
        return missing.sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name));
    }, [tab, sacrificeLines, inventory, effectiveCompletedPrereqs, completedPrereqs, spoilerProtection]);

    return (
        <div className="mx-auto flex w-full max-w-[1760px] min-w-0 flex-col gap-3">
            {bulkDialogState && (
                <GoalsBulkDialog
                    selection={bulkDialogState.selection}
                    initialScope={bulkDialogState.initialScope}
                    initialOperation={bulkDialogState.initialOperation}
                    returnFocusRef={bulkButtonRef}
                    onCancel={() => setBulkDialogState(null)}
                    onExecute={executeGoalsBulk}
                    onApply={finishBulkApply}
                />
            )}

            <WorkspaceHero
                eyebrow="Progression Workspace"
                title="Goals"
                description="Track personal targets, syndicate sacrifices, and the Foundry materials they share."
                actions={
                    <>
                        <WorkspaceAction onClick={() => setActivePage("inventory")}>
                            Open Inventory
                        </WorkspaceAction>
                        <WorkspaceAction variant="primary" onClick={() => setActivePage("requirements")}>
                            Open Farming
                        </WorkspaceAction>
                    </>
                }
                stats={
                    <>
                        <WorkspaceStat label="Tracked goals" value={totalGoalCount.toLocaleString()} hint="Visible personal targets" />
                        <WorkspaceStat label="Active" value={activeGoalCount.toLocaleString()} hint="Active personal targets" />
                        <WorkspaceStat label="Completed" value={completedGoalCount.toLocaleString()} hint="Personal targets satisfied by inventory" />
                        <WorkspaceStat label="Remaining" value={leafPlan.totalRemaining.toLocaleString()} hint="Missing Foundry leaf units" />
                    </>
                }
            />

            <div className="flex min-w-0 flex-col gap-3">
                        <WorkspaceCommandBar>
                            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-accent-primary)]">Goal queue</span>
                                    <span className="text-xs text-[color:var(--wf-text-muted)]">Open Crafting Tree on any goal for full-width breakdowns and missing resources.</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <div ref={goalPickerContainerRef} className="relative flex items-center gap-2">
                                        <button
                                            ref={addGoalButtonRef}
                                            type="button"
                                            aria-expanded={goalPickerOpen}
                                            aria-haspopup="dialog"
                                            aria-controls={goalPickerOpen ? goalPickerPopoverId : undefined}
                                            onClick={() => {
                                                if (goalPickerOpen) {
                                                    closeGoalPicker(false);
                                                } else {
                                                    setGoalPickerOpen(true);
                                                }
                                            }}
                                            className="min-h-11 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-2 text-sm font-medium text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            Add goal
                                        </button>
                                        {goalPickerOpen ? (
                                            <div
                                                id={goalPickerPopoverId}
                                                role="dialog"
                                                aria-label="Add goal from catalog"
                                                className="wf-popover absolute left-0 sm:left-auto sm:right-0 top-full z-20 mt-2 w-[min(380px,calc(100vw-2rem))] rounded-2xl border p-3 shadow-[var(--wf-shadow-overlay)]"
                                            >
                                                <input
                                                    autoFocus
                                                    type="search"
                                                    value={goalPickerSearch}
                                                    onChange={(event) => {
                                                        setGoalPickerSearch(event.target.value);
                                                        setGoalPickerShowAll(false);
                                                    }}
                                                    placeholder="Search items, mods, or arcanes…"
                                                    aria-label="Search catalog to add a goal"
                                                    className="min-h-10 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 text-sm text-[color:var(--wf-text-strong)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                />
                                                {goalPickerMatches.length > 0 ? (
                                                    <div className="mt-2 flex items-center justify-between gap-2 px-1 text-[11px] text-[color:var(--wf-text-muted)]">
                                                        <span>
                                                            Showing {goalPickerCandidates.length.toLocaleString()} of {goalPickerMatches.length.toLocaleString()} matches
                                                        </span>
                                                        {goalPickerMatches.length > GOAL_PICKER_PREVIEW_LIMIT ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => setGoalPickerShowAll((prev) => !prev)}
                                                                className="min-h-6 rounded px-1.5 py-0.5 font-medium text-[color:var(--wf-accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                            >
                                                                {goalPickerShowAll
                                                                    ? `Show first ${GOAL_PICKER_PREVIEW_LIMIT}`
                                                                    : "Show all"}
                                                            </button>
                                                        ) : null}
                                                    </div>
                                                ) : null}
                                                <div className="mt-1.5 max-h-64 space-y-1 overflow-y-auto">
                                                    {goalPickerCandidates.map((record) => {
                                                        const kind = getGoalCatalogKindForCatalogId(record.id);
                                                        const kindBadge = kind === "arcane" ? "Arcane" : kind === "mod" ? "Mod" : (record.categories[0] ?? "Item");
                                                        return (
                                                            <button
                                                                key={record.id}
                                                                type="button"
                                                                className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                                onClick={() => {
                                                                    addGoalCatalog(record.id, 1, kind);
                                                                    closeGoalPicker(true);
                                                                }}
                                                            >
                                                                <span className="flex min-w-0 items-center gap-2">
                                                                    <CatalogThumb catalogId={String(record.id)} entityKind={kind} name={record.displayName} size="xs" />
                                                                    <span className="min-w-0 truncate font-medium">{record.displayName}</span>
                                                                </span>
                                                                <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">{kindBadge}</span>
                                                            </button>
                                                        );
                                                    })}
                                                    {goalPickerCandidates.length === 0 ? <div className="px-2 py-3 text-xs text-[color:var(--wf-text-muted)]">No catalog entries match.</div> : null}
                                                </div>
                                            </div>
                                        ) : null}
                                    </div>
                                    <WorkspaceSegmented>
                                        <WorkspaceSegmentedButton className="min-h-10" active={tab === "personal"} onClick={() => setTab("personal")}>Personal</WorkspaceSegmentedButton>
                                        <WorkspaceSegmentedButton className="min-h-10" active={tab === "requirements"} onClick={() => setTab("requirements")}>Requirements</WorkspaceSegmentedButton>
                                        <WorkspaceSegmentedButton className="min-h-10" active={tab === "combined"} onClick={() => setTab("combined")}>Combined</WorkspaceSegmentedButton>
                                    </WorkspaceSegmented>
                                </div>
                            </div>
                        </WorkspaceCommandBar>

            {bulkNotice ? (
                <div
                    role="status"
                    aria-live="polite"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-1)] px-4 py-2.5 text-sm text-[color:var(--wf-text-strong)] shadow-[var(--wf-shadow-panel)]"
                >
                    <span>{bulkNotice}</span>
                    <div className="flex items-center gap-2">
                        {bulkUndo ? (
                            <button
                                type="button"
                                onClick={handleUndoBulkGoals}
                                className="min-h-11 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Undo bulk change
                            </button>
                        ) : null}
                        <button
                            type="button"
                            aria-label="Dismiss bulk goal notification"
                            onClick={() => {
                                setBulkNotice(null);
                                setBulkUndo(null);
                            }}
                            className="min-h-11 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Dismiss
                        </button>
                    </div>
                </div>
            ) : null}

            {removedGoalUndo ? (
                <div
                    role="status"
                    aria-live="polite"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-1)] px-4 py-2.5 text-sm text-[color:var(--wf-text-strong)] shadow-[var(--wf-shadow-panel)]"
                >
                    <span>
                        Removed goal <strong className="font-semibold">{removedGoalUndo.name}</strong>.
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleUndoRemoveGoal}
                            className="min-h-11 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Undo
                        </button>
                        <button
                            type="button"
                            aria-label="Dismiss removed goal notification"
                            onClick={() => setRemovedGoalUndo(null)}
                            className="min-h-11 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Dismiss
                        </button>
                    </div>
                </div>
            ) : null}

            {tab === "personal" && (
                <WorkspaceSection
                    title="Personal Goals"
                    subtitle={
                        search.trim() || filterStatus !== "all" || filterDone !== "all"
                            ? `Showing ${sortedGoalIds.length.toLocaleString()} of ${totalGoalCount.toLocaleString()} goals`
                            : `${totalGoalCount.toLocaleString()} goals (includes inactive)`
                    }
                >
                    {/* Search + filter + sort bar */}
                    <WorkspaceFilterBar className="mb-3">
                        <input
                            type="search"
                            aria-label="Search personal goals"
                            placeholder="Search by name…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="min-h-10 flex-1 min-w-[160px] rounded-lg bg-[color:var(--wf-surface-soft)] border border-[color:var(--wf-border-subtle)] px-3 py-1.5 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)]"
                        />

                        {/* Active filter */}
                        <WorkspaceFilterGroup>
                        <WorkspaceSegmented>
                            {(["all", "active", "inactive"] as const).map((s) => (
                                <WorkspaceSegmentedButton
                                    key={s}
                                    onClick={() => setFilterStatus(s)}
                                    active={filterStatus === s}
                                    className="min-h-10 px-2.5 py-1"
                                >
                                    {s === "all" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
                                </WorkspaceSegmentedButton>
                            ))}
                        </WorkspaceSegmented>

                        {/* Done filter */}
                        <WorkspaceSegmented>
                            {(["all", "remaining", "done"] as const).map((s) => (
                                <WorkspaceSegmentedButton
                                    key={s}
                                    onClick={() => setFilterDone(s)}
                                    active={filterDone === s}
                                    className="min-h-10 px-2.5 py-1"
                                >
                                    {s === "all" ? "All" : s === "remaining" ? "In Progress" : "Done"}
                                </WorkspaceSegmentedButton>
                            ))}
                        </WorkspaceSegmented>
                        </WorkspaceFilterGroup>

                        {/* Sort */}
                        <WorkspaceFilterGroup>
                            <select
                                aria-label="Sort personal goals"
                                value={sortBy}
                                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                                className="min-h-10 rounded-lg bg-[color:var(--wf-surface-soft)] border border-[color:var(--wf-border-subtle)] px-2.5 py-1.5 text-xs text-[color:var(--wf-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                <option value="default">Priority order</option>
                                <option value="activeFirst">Active first</option>
                                <option value="nameAZ">Name A → Z</option>
                                <option value="nameZA">Name Z → A</option>
                                <option value="mostRemaining">Most remaining</option>
                                <option value="leastRemaining">Least remaining</option>
                                <option value="mostProgress">Most progress</option>
                                <option value="leastProgress">Least progress</option>
                            </select>
                        </WorkspaceFilterGroup>
                    </WorkspaceFilterBar>

                    {totalGoalCount > 0 && (
                        <div
                            aria-label="Bulk goal actions"
                            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2"
                        >
                            <div className="flex flex-wrap items-center gap-2">
                                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-xs font-medium text-[color:var(--wf-text-strong)] sm:min-h-8">
                                    <input
                                        type="checkbox"
                                        aria-label="Select all matching goals"
                                        checked={allDisplayedSelected}
                                        disabled={sortedGoalIds.length === 0}
                                        ref={(element) => {
                                            if (element) element.indeterminate = someDisplayedSelected;
                                        }}
                                        onChange={(event) => toggleAllDisplayedGoals(event.target.checked)}
                                        className="h-4 w-4 cursor-pointer accent-[color:var(--wf-accent-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)]"
                                    />
                                    <span className="tabular-nums">
                                        {selectedDisplayedCount.toLocaleString()} of {sortedGoalIds.length.toLocaleString()} selected
                                    </span>
                                </label>
                                {selectedDisplayedCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => toggleAllDisplayedGoals(false)}
                                        className="min-h-11 rounded-lg px-2 text-xs text-[color:var(--wf-text-muted)] underline hover:text-[color:var(--wf-text-strong)] sm:min-h-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        Clear
                                    </button>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                                {selectedDisplayedCount > 0 ? (
                                    <>
                                        {selectedStatusCounts.inactive > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => runQuickSelectedBulk("activate")}
                                                className="min-h-11 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] sm:min-h-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                Set Active
                                            </button>
                                        )}
                                        {selectedStatusCounts.active > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => runQuickSelectedBulk("deactivate")}
                                                className="min-h-11 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] sm:min-h-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            >
                                                Set Inactive
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            aria-haspopup="dialog"
                                            onClick={() => openBulkDialog("selected", "remove")}
                                            className="min-h-11 rounded-lg border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] px-2.5 text-xs font-semibold text-[color:var(--wf-danger)] hover:brightness-110 sm:min-h-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            Remove ({selectedDisplayedCount.toLocaleString()})
                                        </button>
                                    </>
                                ) : completedGoalCount > 0 ? (
                                    <button
                                        type="button"
                                        aria-haspopup="dialog"
                                        onClick={() => openBulkDialog("completed", "remove")}
                                        className="min-h-11 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] sm:min-h-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        Remove completed ({completedGoalCount.toLocaleString()})
                                    </button>
                                ) : null}
                                <button
                                    ref={bulkButtonRef}
                                    type="button"
                                    aria-haspopup="dialog"
                                    onClick={() => openBulkDialog()}
                                    className="min-h-11 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)] sm:min-h-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    {selectedDisplayedCount > 0 ? "More bulk actions…" : "Bulk actions"}
                                </button>
                            </div>
                        </div>
                    )}

                    {totalGoalCount === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/30 p-3 text-sm text-[color:var(--wf-text-muted)]">
                            No personal goals yet. Add them from Inventory.
                        </div>
                    ) : sortedGoalIds.length === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/30 p-3 text-sm text-[color:var(--wf-text-muted)]">
                            No goals match the current filters.{" "}
                            <button
                                type="button"
                                className="min-h-6 underline text-[color:var(--wf-text)] hover:text-[color:var(--wf-text-strong)]"
                                onClick={() => { setSearch(""); setFilterStatus("all"); setFilterDone("all"); }}
                            >
                                Clear filters
                            </button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                            {sortedGoalIds.map((goalId, index) => {
                                const goalName = goalNamesById.get(goalId) ?? "goal";
                                const isFirst = index === 0;
                                const isLast = index === sortedGoalIds.length - 1;
                                return (
                                    <div key={goalId} className="flex flex-col gap-1.5">
                                        {sortedGoalIds.length > 1 && sortBy === "default" ? (
                                            <div className="flex items-center justify-between gap-2 px-1">
                                                <span className="font-mono text-[11px] text-[color:var(--wf-text-dim)]">
                                                    Priority #{index + 1}
                                                </span>
                                                <div className="flex items-center gap-1" role="group" aria-label={`Reorder ${goalName} priority`}>
                                                    <button
                                                        type="button"
                                                        disabled={isFirst}
                                                        aria-label={`Move ${goalName} up in priority`}
                                                        onClick={() => moveGoalPriority(goalId, -1)}
                                                        className="inline-flex min-h-11 sm:min-h-8 items-center justify-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                    >
                                                        ↑ Up
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={isLast}
                                                        aria-label={`Move ${goalName} down in priority`}
                                                        onClick={() => moveGoalPriority(goalId, 1)}
                                                        className="inline-flex min-h-11 sm:min-h-8 items-center justify-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                    >
                                                        ↓ Down
                                                    </button>
                                                </div>
                                            </div>
                                        ) : null}
                                        <GoalCard
                                            goalId={goalId}
                                            planRoot={goalRoots.get(goalId)}
                                            previewInactiveGoal={previewInactiveGoal}
                                            selected={selectedGoalIds.has(goalId)}
                                            onToggleSelected={toggleGoalSelected}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </WorkspaceSection>
            )}

            {tab === "requirements" && (
                <WorkspaceSection
                    title="Syndicate sacrifices"
                    subtitle={`${requirementsLines.length.toLocaleString()} item${requirementsLines.length !== 1 ? "s" : ""} needed · ${rankScopeLabel}`}
                >
                    {/* Scope toggle */}
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                        <span className="text-xs text-[color:var(--wf-text-dim)] font-medium">Rank scope:</span>
                        <PillButton
                            label="Next rank only"
                            active={reqScope === "nextOnly"}
                            onClick={() => setReqScope("nextOnly")}
                        />
                        <PillButton
                            label="All remaining ranks"
                            active={reqScope === "allRemaining"}
                            onClick={() => setReqScope("allRemaining")}
                        />
                    </div>

                    {requirementsLines.length === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/30 p-3 text-sm text-[color:var(--wf-text-muted)]">
                            No requirements right now. Make sure syndicates are configured on the Syndicates page.
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                            {requirementsLines.map((l) => {
                                // Build a short label showing which syndicate(s) need this item.
                                const synLabels = l.sources
                                    .filter((s) => s.type === "syndicate")
                                    .map((s) => `${s.name} ${s.label}`)
                                    .filter((v: string, i: number, arr: string[]) => arr.indexOf(v) === i)
                                    .slice(0, 3)
                                    .join(" · ");
                                return (
                                    <div key={String(l.key)}>
                                        <ReqItemRow
                                            catalogId={l.key}
                                            name={l.name}
                                            totalNeed={l.totalNeed}
                                            have={l.have}
                                            remaining={l.remaining}
                                            pending={l.pending}
                                            syndicateLabel={synLabels || undefined}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </WorkspaceSection>
            )}

            {tab === "combined" && (
                <WorkspaceSection
                    title="Combined Foundry materials"
                    subtitle={`Missing materials, blueprints, and parts for active personal goals and syndicate sacrifices. Shared inventory · ${rankScopeLabel}`}
                    actions={<WorkspaceAction className="min-h-10" variant="primary" onClick={() => setActivePage("requirements")}>View Farming routes</WorkspaceAction>}
                >
                    {leafPlan.lines.length === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/30 p-3 text-sm text-[color:var(--wf-text-muted)]">
                            No leaf items are missing for the active goals and selected syndicate ranks.
                        </div>
                    ) : (
                        <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                            {leafPlan.lines.map((line) => {
                                const detailRef = getSearchDetailRefForCatalogId(line.catalogId);
                                return (
                                    <li key={line.catalogId} style={CARD_STYLE} className="min-w-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex min-w-0 items-center gap-2">
                                                <CatalogThumb catalogId={line.catalogId} name={line.name} size="sm" />
                                                {detailRef ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => openSearchDetailFromWorkspace(detailRef)}
                                                        className="min-h-10 min-w-6 break-words rounded-md text-left text-sm font-semibold text-[color:var(--wf-accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                                    >
                                                        {line.name}
                                                    </button>
                                                ) : (
                                                    <span className="break-words text-sm font-semibold text-[color:var(--wf-text-strong)]">{line.name}</span>
                                                )}
                                            </div>
                                            <strong className="font-mono text-xs tabular-nums text-[color:var(--wf-warning)]">{line.remaining.toLocaleString()} missing</strong>
                                        </div>
                                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                                            <span>Have {line.have.toLocaleString()} of {line.totalNeed.toLocaleString()}</span>
                                            {line.personalLeafNeed > 0 && <span>Personal {line.personalLeafNeed.toLocaleString()}</span>}
                                            {line.syndicateNeed > 0 && <span>Sacrifices {line.syndicateNeed.toLocaleString()}</span>}
                                        </div>
                                        <p className="mt-1 break-words text-xs text-[color:var(--wf-text-muted)]">Used by: {line.usedBy.join(" · ")}</p>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </WorkspaceSection>
            )}
            </div>
        </div>
    );
}

