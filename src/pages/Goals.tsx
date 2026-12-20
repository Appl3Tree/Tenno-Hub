// Goals page — shell component.
// Heavy rendering lives in ./goals/ subdirectory:
//   goalsUtils.ts       — constants, cache, pure helpers
//   GoalsTreeView.tsx   — ZoomableTreeViewport + TreeNode + TreeStyles
//   GoalCard.tsx        — individual goal expansion card
//   GoalsModal.tsx      — full-screen overlay tree modal

import { useCallback, useMemo, useState } from "react";
import { ItemAcquisitionMethods } from "../components/acquisition/ItemAcquisitionMethods";
import type { ReactNode } from "react";
import { useTrackerStore } from "../store/store";
import { useShallow } from "zustand/react/shallow";
import { buildRequirementsSnapshot, type ItemRequirementLine, type SyndicateScopeMode } from "../domain/logic/requirementEngine";
import type { UserGoalV1 } from "../domain/models/userState";
import { useWorldStateData } from "../lib/useWorldStateData";
import { deriveCompletedMap } from "../domain/logic/syndicatePrereqs";
import { getItemRequirements } from "../catalog/items/itemRequirements";
import { FULL_CATALOG, type CatalogId } from "../domain/catalog/loadFullCatalog";
import { EMPTY_OBJ, EMPTY_ARR, type GoalRow, type GoalsTab, safeInt } from "./goals/goalsUtils";
import { createPortal } from "react-dom";
import { GoalCard } from "./goals/GoalCard";
import { TreeModal } from "./goals/GoalsModal";
import { GoalTreeInspector, TreeStyles } from "./goals/GoalsTreeView";
import { WorkspaceAction, WorkspaceCommandBar, WorkspaceEmptyState, WorkspaceFilterBar, WorkspaceFilterGroup, WorkspaceHero, WorkspacePillButton, WorkspaceSection, WorkspaceSegmented, WorkspaceSegmentedButton, WorkspaceSplitPane, WorkspaceStat } from "../components/workspace/WorkspaceChrome";
import { getOwnedCountForCatalogId } from "../domain/goals/catalogGoals";
import { buildCatalogSharedRequirementPlan, type SharedCatalogGoal } from "../domain/logic/sharedRequirementCatalog";
import type { RequirementPlanNode } from "../domain/logic/sharedRequirementEngine";
import { canShowFarmingCatalogItem } from "../domain/logic/farmingPlannerAccess";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";

const EMPTY_NUMBER_MAP: Record<string, number> = {};
const EMPTY_GOALS: UserGoalV1[] = [];

function Section(props: { title: string; subtitle?: string; children: ReactNode }) {
    return <WorkspaceSection title={props.title} subtitle={props.subtitle}>{props.children}</WorkspaceSection>;
}

function PillButton(props: { label: string; active: boolean; onClick: () => void }) {
    return <WorkspacePillButton label={props.label} active={props.active} onClick={props.onClick} />;
}

// Inline count editor for requirements items — updates the shared inventory counts.
function InlineCountEditor(props: { catalogId: string; have: number; totalNeed: number }) {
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
                    className="w-20 rounded border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-xs font-mono text-[color:var(--wf-text-strong)] focus:outline-none focus:border-[color:var(--wf-text-muted)]"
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
            className="flex items-center gap-1 group"
            onClick={() => { setDraft(String(props.have)); setEditing(true); }}
            title="Click to update your count"
        >
            <span className="text-[11px] text-[color:var(--wf-text-muted)] font-mono group-hover:text-[color:var(--wf-text)] transition-colors">
                {props.have.toLocaleString()} / {props.totalNeed.toLocaleString()}
            </span>
            <svg className="w-3 h-3 text-[color:var(--wf-text-disabled)] group-hover:text-[color:var(--wf-text-muted)] transition-colors" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
            </svg>
        </button>
    );
}

// A single requirements-goals row with optional crafting ingredient expansion.
function ReqItemRow(props: { catalogId: CatalogId; name: string; totalNeed: number; have: number; remaining: number; syndicateLabel?: string }) {
    const { catalogId, name, totalNeed, have, remaining, syndicateLabel } = props;
    const [expanded, setExpanded] = useState(false);

    const ingredients = useMemo(() => {
        const comps = getItemRequirements(catalogId);
        if (!Array.isArray(comps) || comps.length === 0) return [];
        return comps
            .filter((c) => c?.catalogId && safeInt(c.count ?? 0, 0) > 0)
            .map((c) => {
                const cid = c.catalogId as CatalogId;
                const dispName = FULL_CATALOG.recordsById[cid]?.displayName ?? String(cid);
                return { catalogId: cid, name: dispName, count: safeInt(c.count ?? 0, 0) };
            });
    }, [catalogId]);

    const pct = totalNeed > 0 ? Math.min(100, Math.round((have / totalNeed) * 100)) : 0;
    const done = remaining === 0;

    return (
        <div className={["rounded-xl border bg-[color:var(--wf-surface-input)]/30 p-3", done ? "border-[color:var(--wf-border-subtle)]/40 opacity-60" : "border-[color:var(--wf-border-subtle)]"].join(" ")}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                        <div className="text-sm font-semibold break-words">{name}</div>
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
                        <InlineCountEditor catalogId={String(catalogId)} have={have} totalNeed={totalNeed} />
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <div className="text-xs font-mono text-[color:var(--wf-text-strong)] font-semibold text-right">
                        {remaining.toLocaleString()} left
                    </div>
                    {ingredients.length > 0 && (
                        <button
                            onClick={() => setExpanded((v) => !v)}
                            className="text-[10px] rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)] transition-colors"
                            title={expanded ? "Hide crafting ingredients" : "Show crafting ingredients"}
                        >
                            {expanded ? "▲ hide" : "▼ crafting"}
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
                            <span className="truncate">{ing.name}</span>
                            <span className="font-mono text-[color:var(--wf-text-muted)] shrink-0">×{ing.count.toLocaleString()}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export default function Goals() {
    const worldState = useWorldStateData();
    const { accessibilityMode, spoilerProtection } = useFarmingPlannerPreferences();
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const addGoalItem = useTrackerStore((s) => s.addGoalItem);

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
    const visiblePlanGoals = useMemo<SharedCatalogGoal[]>(() => (goals ?? [])
        .filter((goal) => goal && ["item", "mod", "arcane"].includes(goal.type)
            && canShowFarmingCatalogItem(String(goal.catalogId), completedPrereqs, spoilerProtection))
        .map((goal) => ({ id: String(goal.id), type: goal.type, catalogId: String(goal.catalogId),
            qty: goal.qty, isActive: goal.isActive !== false,
            ...("priority" in goal && typeof goal.priority === "number" ? { priority: goal.priority } : {}) })),
    [goals, completedPrereqs, spoilerProtection]);
    const planContext = useMemo(() => ({ inventory, completedPrereqs: effectiveCompletedPrereqs,
        explicitCompletedPrereqs: completedPrereqs, accessibilityMode, spoilerProtection,
        vaultTrader: worldState?.vaultTrader }),
    [inventory, effectiveCompletedPrereqs, completedPrereqs, accessibilityMode, spoilerProtection, worldState?.vaultTrader]);
    const goalRoots = useMemo(() => visiblePlanGoals.length === 0 ? new Map<string, RequirementPlanNode>() : new Map(
        buildCatalogSharedRequirementPlan({ ...planContext, goals: visiblePlanGoals })
            .goals.map((goal) => [goal.goalId, goal.root])), [planContext, visiblePlanGoals]);
    const previewInactiveGoal = useCallback((goalId: string) => {
        const goal = visiblePlanGoals.find((entry) => entry.id === goalId);
        return goal ? buildCatalogSharedRequirementPlan({ ...planContext, goals: [{ ...goal, isActive: true }] }).goals[0]?.root : undefined;
    }, [planContext, visiblePlanGoals]);

    const [tab, setTab] = useState<GoalsTab>("personal");
    const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
    const [selectedItemId, setSelectedItemId] = useState<CatalogId | null>(null);
    const [goalPickerOpen, setGoalPickerOpen] = useState(false);
    const [goalPickerSearch, setGoalPickerSearch] = useState("");
    const [fullscreenTreeOpen, setFullscreenTreeOpen] = useState(false);

    // Requirements Goals scope toggle
    const [reqScope, setReqScope] = useState<SyndicateScopeMode>("nextOnly");

    // Personal goals filter / sort state
    const [search, setSearch] = useState("");
    const [filterStatus, setFilterStatus] = useState<"all" | "active" | "inactive">("all");
    const [filterDone, setFilterDone] = useState<"all" | "remaining" | "done">("all");
    const [sortBy, setSortBy] = useState<"default" | "nameAZ" | "nameZA" | "mostRemaining" | "leastRemaining" | "mostProgress" | "leastProgress">("default");

    // Requirements-only snapshot — only computed when the tab needs it
    const needsRequirements = tab === "requirements" || tab === "total";
    const requirementsOnly = useMemo(() => {
        if (!needsRequirements) return { itemLines: [] as ItemRequirementLine[] };
        return buildRequirementsSnapshot({
            syndicates,
            goals: [],
            completedPrereqs: effectiveCompletedPrereqs,
            explicitCompletedPrereqs: completedPrereqs,
            inventory,
            accessibilityMode,
            spoilerProtection,
            vaultTrader: worldState?.vaultTrader,
            syndicateScope: reqScope
        });
    }, [needsRequirements, syndicates, effectiveCompletedPrereqs, completedPrereqs, inventory, reqScope, accessibilityMode, spoilerProtection, worldState?.vaultTrader]);

    // Sorted + filtered goal IDs — GoalCard fetches its own data from the store
    const { sortedGoalIds, totalGoalCount } = useMemo(() => {
        if (!Array.isArray(goals)) return { sortedGoalIds: [] as string[], totalGoalCount: 0 };

        const raw = goals
            .filter((g) => g && (g.type === "item" || g.type === "mod" || g.type === "arcane"))
            .filter((g) => canShowFarmingCatalogItem(String(g.catalogId), completedPrereqs, spoilerProtection))
            .map((g) => {
                const cid = String(g.catalogId) as CatalogId;
                const name = FULL_CATALOG.recordsById[cid]?.displayName ?? "Unknown item";
                const qty = Math.max(1, safeInt(g.qty ?? 1, 1));
                const have = getOwnedCountForCatalogId(cid, inventory);
                const remaining = Math.max(0, qty - have);
                return { id: String(g.id), isActive: g.isActive !== false, remaining, have, qty, name };
            });

        const totalGoalCount = raw.length;

        const searchLower = search.trim().toLowerCase();
        let filtered = raw;
        if (searchLower) filtered = filtered.filter((x) => x.name.toLowerCase().includes(searchLower));
        if (filterStatus !== "all") filtered = filtered.filter((x) => x.isActive === (filterStatus === "active"));
        if (filterDone !== "all") filtered = filtered.filter((x) => filterDone === "done" ? x.remaining === 0 : x.remaining > 0);

        filtered.sort((a, b) => {
            switch (sortBy) {
                case "nameAZ": return a.name.localeCompare(b.name);
                case "nameZA": return b.name.localeCompare(a.name);
                case "mostRemaining": return b.remaining - a.remaining || a.name.localeCompare(b.name);
                case "leastRemaining": return a.remaining - b.remaining || a.name.localeCompare(b.name);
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
                default:
                    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
                    if (a.remaining !== b.remaining) return b.remaining - a.remaining;
                    return a.name.localeCompare(b.name);
            }
        });

        return { sortedGoalIds: filtered.map((x) => x.id), totalGoalCount };
    }, [goals, inventory, search, filterStatus, filterDone, sortBy, completedPrereqs, spoilerProtection]);

    // Requirements goals lines (actionable items; remaining > 0 already filtered by engine)
    const goalPickerCandidates = useMemo(() => {
        const query = goalPickerSearch.trim().toLowerCase();
        if (!goalPickerOpen) return [];
        return Object.values(FULL_CATALOG.recordsById)
            .filter((record) => record.isDisplayable && (!query || record.displayName.toLowerCase().includes(query)))
            .sort((a, b) => a.displayName.localeCompare(b.displayName))
            .slice(0, 12);
    }, [goalPickerOpen, goalPickerSearch]);

    const requirementsLines = useMemo(() => {
        const base = requirementsOnly.itemLines.slice();
        base.sort((a, b) => {
            if (a.remaining !== b.remaining) return b.remaining - a.remaining;
            return a.name.localeCompare(b.name);
        });
        return base;
    }, [requirementsOnly.itemLines]);

    // Total / compiled goals
    const totalLines = useMemo<GoalRow[]>(() => {
        const map: Record<string, { catalogId: CatalogId; name: string; personalNeed: number; requirementsNeed: number }> = {};

        for (const g of visiblePlanGoals) {
            if (!g || g.isActive === false) continue;
            const cid = String(g.catalogId) as CatalogId;
            const qty = Math.max(1, safeInt(g.qty ?? 1, 1));

            const rec = FULL_CATALOG.recordsById[cid];
            const name = rec?.displayName ?? "Unknown item";

            if (!map[cid]) {
                map[cid] = { catalogId: cid, name, personalNeed: 0, requirementsNeed: 0 };
            }
            map[cid].personalNeed += qty;
        }

        for (const l of requirementsOnly.itemLines ?? []) {
            const cid = l.key;
            if (!canShowFarmingCatalogItem(String(cid), completedPrereqs, spoilerProtection)) continue;
            if (!map[cid]) {
                map[cid] = { catalogId: cid, name: l.name, personalNeed: 0, requirementsNeed: 0 };
            }
            map[cid].requirementsNeed += safeInt(l.totalNeed ?? 0, 0);
        }

        const out: GoalRow[] = Object.values(map).map((x) => {
            const have = getOwnedCountForCatalogId(x.catalogId, inventory);
            const totalNeed = x.personalNeed + x.requirementsNeed;
            const remaining = Math.max(0, totalNeed - have);

            return {
                catalogId: x.catalogId,
                name: x.name,
                personalNeed: x.personalNeed,
                requirementsNeed: x.requirementsNeed,
                totalNeed,
                have,
                remaining
            };
        });

        const filtered = out.filter((r) => r.totalNeed > 0);

        filtered.sort((a, b) => {
            if (a.remaining !== b.remaining) return b.remaining - a.remaining;
            return a.name.localeCompare(b.name);
        });

        return filtered;
    }, [visiblePlanGoals, requirementsOnly.itemLines, inventory, completedPrereqs, spoilerProtection]);

    const activeGoalCount = goals.filter((goal) => goal && goal.isActive !== false).length;
    const completedGoalCount = (goals ?? []).filter((goal) => {
        if (!goal) return false;
        const cid = String(goal.catalogId) as CatalogId;
        const qty = Math.max(1, safeInt(goal.qty ?? 1, 1));
        const have = getOwnedCountForCatalogId(cid, inventory);
        return have >= qty;
    }).length;
    const totalRemaining = totalLines.reduce((sum, line) => sum + line.remaining, 0);
    const selectedGoal = selectedGoalId ? goals.find((goal) => String(goal?.id) === selectedGoalId) : undefined;
    const selectedCatalogId = selectedGoal ? String(selectedGoal.catalogId) as CatalogId : selectedItemId ?? undefined;
    const selectedRoot = selectedGoalId ? goalRoots.get(selectedGoalId) : undefined;
    const selectedDisplayName = selectedCatalogId
        ? (FULL_CATALOG.recordsById[selectedCatalogId]?.displayName ?? "Goal inspector")
        : "Goal inspector";
    const inspector = selectedCatalogId ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {selectedRoot ? (
                <>
                    <div className="flex items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] px-3 py-2.5 sm:px-4">
                        <div className="min-w-0 truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{selectedDisplayName}</div>
                        <WorkspaceAction className="min-h-9 shrink-0 px-2.5 py-1 text-xs" onClick={() => setFullscreenTreeOpen(true)}>
                            Fullscreen Tree
                        </WorkspaceAction>
                    </div>
                    <GoalTreeInspector root={selectedRoot} />
                </>
            ) : (
                <WorkspaceEmptyState title="Dependency tree unavailable" description="This entry has no active personal plan root. Acquisition methods are still shown below." className="m-3" />
            )}
            <div className="border-t border-[color:var(--wf-border-subtle)] p-3 sm:p-4">
                <h3 className="mb-2 text-sm font-semibold text-[color:var(--wf-text-strong)]">Acquisition methods</h3>
                <ItemAcquisitionMethods catalogId={selectedCatalogId} defaultExpanded />
            </div>
        </div>
    ) : null;

    return (
        <div className="flex min-h-0 min-w-0 flex-col gap-3 lg:h-full">
            <TreeStyles />

            <WorkspaceHero
                eyebrow="Progression Workspace"
                title="Goals"
                description="Track personal objectives and the inventory pressure behind every progression goal."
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
                        <WorkspaceStat label="Tracked goals" value={totalGoalCount.toLocaleString()} hint="Stored personal targets" />
                        <WorkspaceStat label="Active" value={activeGoalCount.toLocaleString()} hint="Included in farming plan" />
                        <WorkspaceStat label="Completed" value={completedGoalCount.toLocaleString()} hint="Satisfied by inventory" />
                        <WorkspaceStat label="Remaining" value={totalRemaining.toLocaleString()} hint="Personal + requirements units" />
                    </>
                }
            />

            <WorkspaceSplitPane
                master={
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 lg:overflow-y-auto lg:pr-1">
                        <WorkspaceCommandBar>
                            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-accent-primary)]">Goal queue</span>
                                    <span className="text-xs text-[color:var(--wf-text-muted)]">Select a row to inspect its dependency tree and acquisition routes.</span>
                                </div>
                                <div className="relative flex items-center gap-2">
                                    <WorkspaceAction variant="primary" onClick={() => setGoalPickerOpen((value) => !value)}>Add goal</WorkspaceAction>
                                    {goalPickerOpen ? (
                                        <div className="wf-popover absolute right-0 top-full z-20 mt-2 w-[min(360px,calc(100vw-2rem))] rounded-2xl border p-3 shadow-[var(--wf-shadow-overlay)]">
                                            <input
                                                autoFocus
                                                type="search"
                                                value={goalPickerSearch}
                                                onChange={(event) => setGoalPickerSearch(event.target.value)}
                                                placeholder="Search catalog…"
                                                aria-label="Search catalog to add a goal"
                                                className="min-h-9 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 text-sm text-[color:var(--wf-text-strong)]"
                                            />
                                            <div className="mt-2 max-h-64 space-y-1 overflow-y-auto">
                                                {goalPickerCandidates.map((record) => (
                                                    <button
                                                        key={record.id}
                                                        type="button"
                                                        className="flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"
                                                        onClick={() => { addGoalItem(record.id, 1); setGoalPickerOpen(false); setGoalPickerSearch(""); }}
                                                    >
                                                        <span className="min-w-0 truncate font-medium">{record.displayName}</span>
                                                        <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">{record.categories[0] ?? "Item"}</span>
                                                    </button>
                                                ))}
                                                {goalPickerCandidates.length === 0 ? <div className="px-2 py-3 text-xs text-[color:var(--wf-text-muted)]">No catalog entries match.</div> : null}
                                            </div>
                                        </div>
                                    ) : null}
                                </div>
                                <WorkspaceSegmented>
                                    <WorkspaceSegmentedButton active={tab === "personal"} onClick={() => setTab("personal")}>Personal</WorkspaceSegmentedButton>
                                    <WorkspaceSegmentedButton active={tab === "requirements"} onClick={() => setTab("requirements")}>Requirements</WorkspaceSegmentedButton>
                                    <WorkspaceSegmentedButton active={tab === "total"} onClick={() => setTab("total")}>Combined</WorkspaceSegmentedButton>
                                </WorkspaceSegmented>
                            </div>
                        </WorkspaceCommandBar>

            {tab === "personal" && (
                <Section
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
                            className="flex-1 min-w-[160px] rounded-lg bg-[color:var(--wf-surface-soft)] border border-[color:var(--wf-border-subtle)] px-3 py-1.5 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)]"
                        />

                        {/* Active filter */}
                        <WorkspaceFilterGroup>
                        <WorkspaceSegmented>
                            {(["all", "active", "inactive"] as const).map((s) => (
                                <WorkspaceSegmentedButton
                                    key={s}
                                    onClick={() => setFilterStatus(s)}
                                    active={filterStatus === s}
                                    className="px-2.5 py-1"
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
                                    className="px-2.5 py-1"
                                >
                                    {s === "all" ? "All" : s === "remaining" ? "In Progress" : "Done"}
                                </WorkspaceSegmentedButton>
                            ))}
                        </WorkspaceSegmented>
                        </WorkspaceFilterGroup>

                        {/* Sort */}
                        <WorkspaceFilterGroup>
                            <select
                                value={sortBy}
                                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                                className="rounded-lg bg-[color:var(--wf-surface-soft)] border border-[color:var(--wf-border-subtle)] px-2.5 py-1.5 text-xs text-[color:var(--wf-text)]"
                            >
                                <option value="default">Active first</option>
                                <option value="nameAZ">Name A → Z</option>
                                <option value="nameZA">Name Z → A</option>
                                <option value="mostRemaining">Most remaining</option>
                                <option value="leastRemaining">Least remaining</option>
                                <option value="mostProgress">Most progress</option>
                                <option value="leastProgress">Least progress</option>
                            </select>
                        </WorkspaceFilterGroup>
                    </WorkspaceFilterBar>

                    {totalGoalCount === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/30 p-3 text-sm text-[color:var(--wf-text-muted)]">
                            No personal goals yet. Add them from Inventory.
                        </div>
                    ) : sortedGoalIds.length === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/30 p-3 text-sm text-[color:var(--wf-text-muted)]">
                            No goals match the current filters.{" "}
                            <button
                                className="underline text-[color:var(--wf-text)] hover:text-[color:var(--wf-text-strong)]"
                                onClick={() => { setSearch(""); setFilterStatus("all"); setFilterDone("all"); }}
                            >
                                Clear filters
                            </button>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {sortedGoalIds.map((goalId) => (
                                <GoalCard
                                    key={goalId}
                                    goalId={goalId}
                                    planRoot={goalRoots.get(goalId)}
                                    previewInactiveGoal={previewInactiveGoal}
                                    selected={selectedGoalId === goalId}
                                    onSelect={(goalId) => { setSelectedItemId(null); setSelectedGoalId(goalId); }}
                                />
                            ))}
                        </div>
                    )}
                </Section>
            )}

            {tab === "requirements" && (
                <Section
                    title="Syndicate sacrifices"
                    subtitle={`${requirementsLines.length.toLocaleString()} item${requirementsLines.length !== 1 ? "s" : ""} needed · ${reqScope === "allRemaining" ? "All remaining ranks" : "Next rank only"}`}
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
                        <div className="space-y-2">
                            {requirementsLines.map((l) => {
                                // Build a short label showing which syndicate(s) need this item.
                                const synLabels = l.sources
                                    .filter((s) => s.type === "syndicate")
                                    .map((s) => `${s.name} ${s.label}`)
                                    .filter((v: string, i: number, arr: string[]) => arr.indexOf(v) === i)
                                    .slice(0, 3)
                                    .join(" · ");
                                return (
                                    <div key={String(l.key)} onClick={() => { setSelectedGoalId(null); setSelectedItemId(l.key); }}>
                                        <ReqItemRow
                                            catalogId={l.key}
                                            name={l.name}
                                            totalNeed={l.totalNeed}
                                            have={l.have}
                                            remaining={l.remaining}
                                            syndicateLabel={synLabels || undefined}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </Section>
            )}

            {tab === "total" && (
                    <Section                     title="Combined shopping list" subtitle="Personal and requirements combined by item.">
                    {totalLines.length === 0 ? (
                        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/30 p-3 text-sm text-[color:var(--wf-text-muted)]">
                            No goals to compile yet.
                        </div>
                    ) : (
                        <>
                            <div className="space-y-2 md:hidden">
                                {totalLines.map((r) => (
                                    <button
                                        key={String(r.catalogId)}
                                        type="button"
                                        onClick={() => { setSelectedGoalId(null); setSelectedItemId(r.catalogId); }}
                                        className={[
                                            "w-full min-w-0 rounded-xl border p-3 text-left transition-colors",
                                            selectedItemId === r.catalogId
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                                        ].join(" ")}
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="min-w-0 truncate text-sm font-semibold text-[color:var(--wf-text-strong)]">{r.name}</span>
                                            <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[color:var(--wf-warning)]">
                                                {r.remaining.toLocaleString()} left
                                            </span>
                                        </div>
                                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-[color:var(--wf-text-muted)]">
                                            <span>Personal {r.personalNeed.toLocaleString()}</span>
                                            <span>Req {r.requirementsNeed.toLocaleString()}</span>
                                            <span>Have {r.have.toLocaleString()} / {r.totalNeed.toLocaleString()}</span>
                                        </div>
                                    </button>
                                ))}
                            </div>
                            <div className="hidden max-h-[70vh] overflow-auto rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/30 md:block">
                                <table className="w-full text-sm">
                                    <thead className="sticky top-0 bg-[color:var(--wf-surface-input)]/90">
                                        <tr className="border-b border-[color:var(--wf-border-subtle)]">
                                            <th className="text-left px-3 py-2 text-[color:var(--wf-text)] font-semibold">Item</th>
                                            <th className="text-right px-3 py-2 text-[color:var(--wf-text)] font-semibold">Personal</th>
                                            <th className="text-right px-3 py-2 text-[color:var(--wf-text)] font-semibold">Requirements</th>
                                            <th className="text-right px-3 py-2 text-[color:var(--wf-text)] font-semibold">Total</th>
                                            <th className="text-right px-3 py-2 text-[color:var(--wf-text)] font-semibold">Have</th>
                                            <th className="text-right px-3 py-2 text-[color:var(--wf-text)] font-semibold">Remaining</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {totalLines.map((r) => (
                                            <tr
                                                key={String(r.catalogId)}
                                                onClick={() => { setSelectedGoalId(null); setSelectedItemId(r.catalogId); }}
                                                className={[
                                                    "cursor-pointer border-b border-[color:var(--wf-border-subtle)]/70 transition-colors hover:bg-[color:var(--wf-hover)]",
                                                    selectedItemId === r.catalogId ? "bg-[color:var(--wf-selection)]" : "",
                                                ].join(" ")}
                                            >
                                                <td className="px-3 py-2 text-[color:var(--wf-text-strong)]">
                                                    <div className="font-semibold">{r.name}</div>
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono tabular-nums text-[color:var(--wf-text)]">{r.personalNeed.toLocaleString()}</td>
                                                <td className="px-3 py-2 text-right font-mono tabular-nums text-[color:var(--wf-text)]">{r.requirementsNeed.toLocaleString()}</td>
                                                <td className="px-3 py-2 text-right font-mono tabular-nums text-[color:var(--wf-text-strong)] font-semibold">{r.totalNeed.toLocaleString()}</td>
                                                <td className="px-3 py-2 text-right font-mono tabular-nums text-[color:var(--wf-text)]">{r.have.toLocaleString()}</td>
                                                <td className="px-3 py-2 text-right font-mono tabular-nums text-[color:var(--wf-text-strong)] font-semibold">{r.remaining.toLocaleString()}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </Section>
            )}
                    </div>
                }
                inspector={inspector}
                inspectorOpen={Boolean(selectedCatalogId)}
                inspectorTitle={selectedDisplayName}
                onCloseInspector={() => { setSelectedGoalId(null); setSelectedItemId(null); }}
                className="min-h-0"
                masterClassName="min-h-0"
                inspectorClassName="min-h-0"
            />
            {fullscreenTreeOpen && selectedRoot && createPortal(
                <TreeModal
                    isOpen={true}
                    title={selectedDisplayName}
                    subtitle={`Need ${selectedRoot.requested.toLocaleString()} · Have ${selectedRoot.owned.toLocaleString()} · Remaining ${selectedRoot.remaining.toLocaleString()}`}
                    onClose={() => setFullscreenTreeOpen(false)}
                    root={selectedRoot}
                />,
                document.body
            )}
        </div>
    );
}

