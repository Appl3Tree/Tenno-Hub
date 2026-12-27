import { useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { WorkspaceAction, WorkspaceConfirmModal, WorkspaceHero, WorkspacePanel, WorkspaceSection, WorkspaceSegmented, WorkspaceSegmentedButton, WorkspaceStat } from "../components/workspace/WorkspaceChrome";
import { CatalogThumb } from "../components/media/CatalogThumb";
import { VeteranProgressionOverlay } from "../components/VeteranProgressionOverlay";
import { InfoHint } from "../ui/components/InfoHint";
import { openSearchDetailFromWorkspace } from "../domain/search/searchDetailNavigation";
import { computeMasteryPlannerSummary, countMasteryOverrides, type MasteryOverrideCounts, type MasteryPlannerCategory, type MasteryPlannerItem } from "../domain/logic/masteryPlanner";
import { MAX_MR, formatMasteryRankLabel } from "../domain/logic/masteryEngine";
import { useTrackerStore } from "../store/store";

type PlannerTab = "level" | "craft" | "almost" | "all";

type MasteryOverride = MasteryOverrideCounts & {
    items: readonly MasteryPlannerItem[];
    clearSelection: boolean;
};

function formatXp(value: number): string { return `${value.toLocaleString()} XP`; }

export default function Mastery() {
    const {
        masteryRank,
        mastered,
        overLevelMastered,
        xpByItem,
        inventoryCounts,
        rawGoals,
        nodeCompleted,
        steelPathNodeCompleted,
        railjackIntrinsics,
        duviriIntrinsics,
        addGoalCatalog,
        setMastered,
        setOverLevelMastered,
    } = useTrackerStore(
        useShallow((store) => ({
            masteryRank: store.state.player.masteryRank,
            mastered: store.state.mastery.mastered,
            overLevelMastered: store.state.mastery.overLevelMastered,
            xpByItem: store.state.mastery.xpByItem,
            inventoryCounts: store.state.inventory.counts,
            rawGoals: store.state.goals,
            nodeCompleted: store.state.missions.nodeCompleted,
            steelPathNodeCompleted: store.state.missions.steelPathNodeCompleted,
            railjackIntrinsics: store.state.intrinsics?.railjack,
            duviriIntrinsics: store.state.intrinsics?.duviri,
            addGoalCatalog: store.addGoalCatalog,
            setMastered: store.setMastered,
            setOverLevelMastered: store.setOverLevelMastered,
        })),
    );
    const [tab, setTab] = useState<PlannerTab>("level");
    const [category, setCategory] = useState<MasteryPlannerCategory | "All">("All");
    const [search, setSearch] = useState("");
    const [mrEligibleOnly, setMrEligibleOnly] = useState(false);
    const [hideVaulted, setHideVaulted] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const [pendingOverride, setPendingOverride] = useState<MasteryOverride | null>(null);
    const summary = useMemo(
        () =>
            computeMasteryPlannerSummary(
                {
                    player: { masteryRank },
                    mastery: { mastered, overLevelMastered, xpByItem },
                    inventory: { counts: inventoryCounts },
                    goals: rawGoals,
                    missions: { nodeCompleted, steelPathNodeCompleted },
                    intrinsics: { railjack: railjackIntrinsics, duviri: duviriIntrinsics },
                },
                { category, search, mrEligibleOnly, hideVaulted },
            ),
        [
            masteryRank,
            mastered,
            overLevelMastered,
            xpByItem,
            inventoryCounts,
            rawGoals,
            nodeCompleted,
            steelPathNodeCompleted,
            railjackIntrinsics,
            duviriIntrinsics,
            category,
            search,
            mrEligibleOnly,
            hideVaulted,
        ],
    );
    const mastery = summary.mastery;
    const nextLabel = mastery.isMaxRank ? "Tracking ceiling" : formatMasteryRankLabel(mastery.effectiveMr + 1);
    const progressWidth = `${Math.round(mastery.progressFraction * 100)}%`;
    const items = tab === "level" ? summary.levelUpNow : tab === "craft" ? summary.craftRightNow : tab === "almost" ? summary.almostReady : summary.allUnmastered;
    const goals = rawGoals ?? [];
    const goalIds = new Set(goals.filter((goal) => goal.type === "item" && goal.isActive !== false).map((goal) => goal.catalogId));
    const visibleSelectedItems = items.filter((item) => selectedIds.has(item.catalogId));
    const selectedCount = visibleSelectedItems.length;

    function toggleSelected(catalogId: string) {
        setSelectedIds((previous) => {
            const next = new Set(previous);
            if (next.has(catalogId)) next.delete(catalogId);
            else next.add(catalogId);
            return next;
        });
    }

    function applyMastery(targets: readonly MasteryPlannerItem[], clearSelection: boolean) {
        for (const item of targets) {
            if (item.usesOverLevelMastery) setOverLevelMastered(item.catalogId, true);
            else setMastered(item.catalogId, true);
        }
        if (clearSelection) setSelectedIds(new Set());
    }

    function requestMarkMastered(targets: readonly MasteryPlannerItem[], clearSelection = false) {
        const counts = countMasteryOverrides(targets, mastery.effectiveMr);
        if (counts.unowned || counts.mrLocked) {
            setPendingOverride({ items: targets, clearSelection, ...counts });
        } else {
            applyMastery(targets, clearSelection);
        }
    }

    function selectVisible() {
        setSelectedIds((previous) => {
            const next = new Set(previous);
            items.forEach((item) => next.add(item.catalogId));
            return next;
        });
    }

    return (
        <div className="flex flex-col gap-6 pb-8">
            <WorkspaceHero eyebrow="Progression" title="Mastery Rank Planner" description="Turn owned gear and foundry stock into your next-rank path." stats={<>
                <WorkspaceStat label="Current Rank" value={summary.masteryRankLabel} hint={`${mastery.totalXp.toLocaleString()} tracked XP`} />
                <WorkspaceStat label="Estimated XP to Next Rank" value={mastery.isMaxRank ? "Tracking ceiling" : mastery.xpRemainingToNextRank.toLocaleString()} />
                <WorkspaceStat label="Owned, not mastered" value={summary.ownedUnmasteredCount} />
                <WorkspaceStat label="Ready to craft" value={summary.craftRightNowCount} />
            </>} />

            <WorkspacePanel className="p-4 sm:p-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">Rank progression</div>
                        <div className="mt-1 flex items-center gap-2 text-lg font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                            <span>{summary.masteryRankLabel}</span>
                            <svg className="h-4 w-4 text-[color:var(--wf-accent-gold)]" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                <path d="M3 8h10m0 0-3.5-3.5M13 8l-3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                            <span className="text-[color:var(--wf-text-muted)]">{nextLabel}</span>
                        </div>
                    </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                    This tracked progression estimate uses tracked mastered items, imported equipment XP, Star Chart completions, and Intrinsics ranks.
                    Equipment category caps are approximate; the planner tracks progression through {formatMasteryRankLabel(MAX_MR)}.
                </p>
                <div className="mt-4 h-3 overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)]" role="progressbar" aria-label="Tracked Mastery Rank progression" aria-valuenow={Math.round(mastery.progressFraction * 100)} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-[color:var(--wf-accent-primary)] transition-[width]" style={{ width: progressWidth }} />
                </div>
                {mastery.breakdown && <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-[color:var(--wf-text-muted)] sm:grid-cols-4">
                    <div>Equipment <span className="font-mono text-[color:var(--wf-text)]">{mastery.breakdown.equipment.toLocaleString()}</span></div>
                    <div>Star Chart <span className="font-mono text-[color:var(--wf-text)]">{(mastery.breakdown.starChartNormal + mastery.breakdown.starChartSteelPath).toLocaleString()}</span></div>
                    <div>Railjack <span className="font-mono text-[color:var(--wf-text)]">{mastery.breakdown.railjackIntrinsics.toLocaleString()}</span></div>
                    <div>Duviri <span className="font-mono text-[color:var(--wf-text)]">{mastery.breakdown.duviriIntrinsics.toLocaleString()}</span></div>
                </div>}
                {mastery.totalXp === 0 && masteryRank == null && <div className="mt-3 rounded-xl border border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] px-3 py-2 text-sm text-[color:var(--wf-accent-text)]">Import your profile or mark mastered items below to start a tracked progression estimate.</div>}
            </WorkspacePanel>

            <VeteranProgressionOverlay variant="mastery-summary" />

            <WorkspaceSection title="Category Completion" subtitle="Select a category to focus the action lists below.">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                    {summary.categories.map((entry) => (
                        <button key={entry.category} type="button" onClick={() => setCategory(category === entry.category ? "All" : entry.category)} aria-pressed={category === entry.category} className={`rounded-xl border p-3 text-left transition-colors ${category === entry.category ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] hover:bg-[color:var(--wf-hover)]"}`}>
                            <div className="text-xs font-semibold text-[color:var(--wf-text-strong)]">{entry.category}</div>
                            <div className="mt-1 text-sm tabular-nums text-[color:var(--wf-text-muted)]">{entry.masteredCount}/{entry.totalMasterableCount} mastered</div>
                            <div className="mt-1 text-xs tabular-nums text-[color:var(--wf-text-dim)]">{formatXp(entry.remainingXp)} remaining</div>
                        </button>
                    ))}
                </div>
            </WorkspaceSection>

            <WorkspaceSection title="Mastery Actions" subtitle="Level owned equipment first, then select items for batch completion or open their full Codex dossier.">
                        <div className="flex flex-wrap items-center gap-3">
                            <WorkspaceSegmented className="max-w-full flex-wrap">
                                <WorkspaceSegmentedButton className="min-h-11" active={tab === "level"} onClick={() => setTab("level")}>Level Up Now ({summary.levelUpNow.length})</WorkspaceSegmentedButton>
                                <WorkspaceSegmentedButton className="min-h-11" active={tab === "craft"} onClick={() => setTab("craft")}>Ready to craft ({summary.craftRightNow.length})</WorkspaceSegmentedButton>
                                <WorkspaceSegmentedButton className="min-h-11" active={tab === "almost"} onClick={() => setTab("almost")}>Almost Ready ({summary.almostReady.length})</WorkspaceSegmentedButton>
                                <WorkspaceSegmentedButton className="min-h-11" active={tab === "all"} onClick={() => setTab("all")}>All Unmastered ({summary.allUnmastered.length})</WorkspaceSegmentedButton>
                            </WorkspaceSegmented>
                            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search equipment" aria-label="Search equipment" className="min-h-11 w-full min-w-0 flex-1 rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-3 py-2 text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] outline-none focus:border-[color:var(--wf-accent-primary)] sm:w-auto sm:min-w-[180px]" />
                            <span className="inline-flex min-h-11 items-center gap-1.5 text-xs text-[color:var(--wf-text-muted)]">
                                <label className="flex min-h-11 cursor-pointer items-center gap-2">
                                    <input type="checkbox" className="h-4 w-4 accent-[var(--wf-accent-primary)]" checked={mrEligibleOnly} onChange={(event) => setMrEligibleOnly(event.target.checked)} /> MR eligible
                                </label>
                                <InfoHint label="About MR eligible filter">
                                    Only show equipment whose Mastery Rank requirement you already meet.
                                </InfoHint>
                            </span>

                            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-[color:var(--wf-text-muted)]">
                                <input type="checkbox" className="h-4 w-4 accent-[var(--wf-accent-primary)]" checked={hideVaulted} onChange={(event) => setHideVaulted(event.target.checked)} /> Hide vaulted
                            </label>
                        </div>

                        {items.length > 0 && (
                            <div className="sticky top-0 z-10 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]/95 px-3 py-2 backdrop-blur-sm">
                                <div className="text-xs font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                                    {selectedCount} selected
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <WorkspaceAction className="min-h-11" onClick={selectVisible}>
                                        Select visible
                                    </WorkspaceAction>
                                    <WorkspaceAction className="min-h-11" onClick={() => setSelectedIds(new Set())} disabled={selectedCount === 0}>
                                        Clear
                                    </WorkspaceAction>
                                    <WorkspaceAction variant="primary" className="min-h-11" onClick={() => requestMarkMastered(visibleSelectedItems, true)} disabled={selectedCount === 0}>
                                        Mark {selectedCount} Mastered
                                    </WorkspaceAction>
                                </div>
                            </div>
                        )}

                        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                            {items.length === 0 && <div className="col-span-full rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] p-6 text-center text-sm text-[color:var(--wf-text-muted)]">No items match this view.</div>}
                            {items.map((item) => {
                                const locked = item.masteryReq > mastery.effectiveMr;
                                const pinned = goalIds.has(item.catalogId);
                                const missing = item.recipe?.missing[0];
                                const checked = selectedIds.has(item.catalogId);
                                return (
                                    <div
                                        key={item.catalogId}
                                        className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 transition-colors hover:border-[color:var(--wf-border-strong)]"
                                    >
                                        <div className="flex items-start gap-2.5">
                                            <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-[color:var(--wf-hover)]">
                                                <input
                                                    type="checkbox"
                                                    aria-label={`Select ${item.name}`}
                                                    checked={checked}
                                                    onChange={() => toggleSelected(item.catalogId)}
                                                    className="h-4 w-4 accent-[var(--wf-accent-primary)]"
                                                />
                                            </label>
                                            <CatalogThumb
                                                catalogId={String(item.catalogId)}
                                                name={item.name}
                                                size="md"
                                                className="mt-1 shrink-0"
                                            />
                                            <div className="min-w-0 flex-1">
                                                <button
                                                    type="button"
                                                    className="min-h-11 w-full text-left font-medium text-[color:var(--wf-text-strong)] hover:text-[color:var(--wf-accent-primary)]"
                                                    onClick={() => {
                                                        openSearchDetailFromWorkspace({ kind: "item", id: item.catalogId });
                                                    }}
                                                >
                                                    {item.name}
                                                </button>
                                                <div className="flex flex-wrap gap-1.5 text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                                                    <span>{item.category}</span>
                                                    <span className="rounded-full border border-[color:var(--wf-border-subtle)] px-2 py-0.5">
                                                        R30{item.maxRank === 30 ? " max" : ""} · {formatXp(item.xp * 30 / item.maxRank)}
                                                    </span>
                                                    {item.maxRank === 40 && (
                                                        <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[color:var(--wf-accent-text)]">
                                                            R40 max · {formatXp(item.xp)} · 5 Forma
                                                        </span>
                                                    )}
                                                    {item.requiresGilding && <span>Gilding required</span>}
                                                    {item.category === "Vehicles" && <span>No gilding required</span>}
                                                    {item.ownedCount <= 0 && <span>Unowned</span>}
                                                    {item.isVaulted && <span>Vaulted</span>}
                                                    {locked && (
                                                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] px-2 py-0.5">
                                                            MR {item.masteryReq} lock
                                                        </span>
                                                    )}
                                                    {missing && <span>Missing {missing.quantity}× {missing.name}</span>}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[color:var(--wf-border-subtle)] pt-2.5">
                                            <WorkspaceAction className="min-h-11" onClick={() => addGoalCatalog(item.catalogId, 1, "item")} disabled={pinned}>
                                                {pinned ? "Pinned" : "Pin as Goal"}
                                            </WorkspaceAction>
                                            <WorkspaceAction variant="primary" className="min-h-11" onClick={() => requestMarkMastered([item])}>
                                                Mark Mastered
                                            </WorkspaceAction>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </WorkspaceSection>
            {pendingOverride && (
                <WorkspaceConfirmModal
                    open
                    title="Confirm manual mastery override"
                    message={`${pendingOverride.unowned} unowned · ${pendingOverride.mrLocked} MR-locked (an item can count in both). This marks ${pendingOverride.items.length === 1 ? pendingOverride.items[0].name : `${pendingOverride.items.length} items`} as mastered for your tracked estimate. It does not verify mastery or change ownership.`}
                    confirmLabel="Mark Mastered"
                    onCancel={() => setPendingOverride(null)}
                    onConfirm={() => {
                        applyMastery(pendingOverride.items, pendingOverride.clearSelection);
                        setPendingOverride(null);
                    }}
                />
            )}
        </div>
    );
}
