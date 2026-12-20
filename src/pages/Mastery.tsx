import { useMemo, useState } from "react";
import { ItemAcquisitionMethods } from "../components/acquisition/ItemAcquisitionMethods";
import { WorkspaceAction, WorkspaceHero, WorkspacePanel, WorkspaceSection, WorkspaceSegmented, WorkspaceSegmentedButton, WorkspaceSplitPane, WorkspaceStat } from "../components/workspace/WorkspaceChrome";
import { InfoHint } from "../ui/components/InfoHint";
import { buildSearchDetailHash } from "../domain/search/searchDetailHash";
import { FULL_CATALOG, type CatalogId } from "../domain/catalog/loadFullCatalog";
import { isOverLevelWeaponPath } from "./inventory/inventoryClassification";
import { computeMasteryPlannerSummary, type MasteryPlannerCategory } from "../domain/logic/masteryPlanner";
import { formatMasteryRankLabel } from "../domain/logic/masteryEngine";
import { useTrackerStore } from "../store/store";

type PlannerTab = "level" | "craft" | "almost" | "all";

function formatXp(value: number): string { return `${value.toLocaleString()} XP`; }

export default function Mastery() {
    const state = useTrackerStore((store) => store.state);
    const addGoalCatalog = useTrackerStore((store) => store.addGoalCatalog);
    const setMastered = useTrackerStore((store) => store.setMastered);
    const setOverLevelMastered = useTrackerStore((store) => store.setOverLevelMastered);
    const [tab, setTab] = useState<PlannerTab>("level");
    const [category, setCategory] = useState<MasteryPlannerCategory | "All">("All");
    const [search, setSearch] = useState("");
    const [mrEligibleOnly, setMrEligibleOnly] = useState(false);
    const [hideVaulted, setHideVaulted] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const [selectedCatalogId, setSelectedCatalogId] = useState<string | null>(null);
    const summary = useMemo(() => computeMasteryPlannerSummary(state, { category, search, mrEligibleOnly, hideVaulted }), [state, category, search, mrEligibleOnly, hideVaulted]);
    const mastery = summary.mastery;
    const currentLabel = formatMasteryRankLabel(mastery.effectiveMr);
    const nextLabel = mastery.isMaxRank ? "Max" : formatMasteryRankLabel(mastery.effectiveMr + 1);
    const progressWidth = `${Math.round(mastery.progressFraction * 100)}%`;
    const items = tab === "level" ? summary.levelUpNow : tab === "craft" ? summary.craftRightNow : tab === "almost" ? summary.almostReady : summary.allUnmastered;
    const goals = state.goals ?? [];
    const goalIds = new Set(goals.filter((goal) => goal.type === "item" && goal.isActive !== false).map((goal) => goal.catalogId));
    const selectedItem = selectedCatalogId ? items.find((item) => item.catalogId === selectedCatalogId) : undefined;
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

    function markItemMastered(item: typeof items[number], marked = true) {
        const record = FULL_CATALOG.recordsById[item.catalogId as CatalogId];
        const overlevel = item.isOverleveled || isOverLevelWeaponPath(record?.path ?? "");
        if (overlevel) setOverLevelMastered(item.catalogId, marked);
        else setMastered(item.catalogId, marked);
    }

    function markSelectedMastered() {
        visibleSelectedItems.forEach((item) => markItemMastered(item));
        setSelectedIds(new Set());
    }

    function selectVisible() {
        setSelectedIds((previous) => {
            const next = new Set(previous);
            items.forEach((item) => next.add(item.catalogId));
            return next;
        });
    }

    const inspector = selectedItem ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-accent-primary)]">Item dossier</div>
                    <h2 className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)]">{selectedItem.name}</h2>
                    <div className="mt-1 text-sm text-[color:var(--wf-text-muted)]">{selectedItem.category} · {formatXp(selectedItem.xp)} · MR {selectedItem.masteryReq}</div>
                </div>
                <button type="button" className="min-h-11 rounded-xl border border-[color:var(--wf-border-subtle)] px-3 text-sm text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]" onClick={() => setSelectedCatalogId(null)}>Close</button>
            </div>
            {selectedItem.recipe?.missing.length ? (
                <section className="mt-4 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3">
                    <h3 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Missing crafting ingredients</h3>
                    <ul className="mt-2 space-y-1 text-sm text-[color:var(--wf-text-muted)]">
                        {selectedItem.recipe.missing.map((part) => <li key={part.itemId}>{part.quantity}× {part.name}</li>)}
                    </ul>
                </section>
            ) : (
                <div className="mt-4 rounded-xl border border-[color:var(--wf-success)]/30 bg-[color:var(--wf-success-soft)] p-3 text-sm text-[color:var(--wf-success)]">Crafting requirements are recorded as complete or this item is already owned.</div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
                <WorkspaceAction onClick={() => addGoalCatalog(selectedItem.catalogId, 1, "item")} disabled={goalIds.has(selectedItem.catalogId)}>{goalIds.has(selectedItem.catalogId) ? "Pinned" : "Pin as Goal"}</WorkspaceAction>
                <WorkspaceAction variant="primary" onClick={() => markItemMastered(selectedItem)}>Mark Mastered</WorkspaceAction>
                <a href={buildSearchDetailHash({ kind: "item", id: selectedItem.catalogId })} className="inline-flex min-h-11 items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-sm font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]">Open full dossier</a>
            </div>
            <section className="mt-5 border-t border-[color:var(--wf-border-subtle)] pt-4">
                <h3 className="mb-3 text-sm font-semibold text-[color:var(--wf-text-strong)]">Acquisition methods</h3>
                <ItemAcquisitionMethods catalogId={selectedItem.catalogId} defaultExpanded />
            </section>
        </div>
    ) : null;

    return (
        <div className="flex flex-col gap-6 pb-8">
            <WorkspaceHero eyebrow="Progression" title="Mastery Rank Planner" description="Turn owned gear and foundry stock into your next-rank path." stats={<>
                <WorkspaceStat label="Current Rank" value={summary.masteryRankLabel} hint={`${mastery.totalXp.toLocaleString()} total XP`} />
                <WorkspaceStat label="XP to Next Rank" value={mastery.isMaxRank ? "Complete" : mastery.xpRemainingToNextRank.toLocaleString()} />
                <WorkspaceStat label="Owned, not mastered" value={summary.ownedUnmasteredCount} />
                <WorkspaceStat label="Ready to craft" value={summary.craftRightNowCount} />
            </>} />

            <WorkspacePanel className="p-4 sm:p-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">Rank progression</div>
                        <div className="mt-1 flex items-center gap-2 text-lg font-semibold tabular-nums text-[color:var(--wf-text-strong)]">
                            <span>{currentLabel}</span>
                            <svg className="h-4 w-4 text-[color:var(--wf-accent-gold)]" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                <path d="M3 8h10m0 0-3.5-3.5M13 8l-3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                            <span className="text-[color:var(--wf-text-muted)]">{nextLabel}</span>
                        </div>
                    </div>
                    {mastery.isMaxRank ? <div className="text-right text-sm tabular-nums text-[color:var(--wf-text-muted)]">Legendary progress continues beyond MR 30.</div> : null}
                </div>
                <div className="mt-4 h-3 overflow-hidden rounded-full bg-[color:var(--wf-surface-strong)]" role="progressbar" aria-valuenow={Math.round(mastery.progressFraction * 100)} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-[color:var(--wf-accent-primary)] transition-[width]" style={{ width: progressWidth }} />
                </div>
                {mastery.breakdown && <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-[color:var(--wf-text-muted)] sm:grid-cols-4">
                    <div>Equipment <span className="font-mono text-[color:var(--wf-text)]">{mastery.breakdown.equipment.toLocaleString()}</span></div>
                    <div>Star Chart <span className="font-mono text-[color:var(--wf-text)]">{(mastery.breakdown.starChartNormal + mastery.breakdown.starChartSteelPath).toLocaleString()}</span></div>
                    <div>Railjack <span className="font-mono text-[color:var(--wf-text)]">{mastery.breakdown.railjackIntrinsics.toLocaleString()}</span></div>
                    <div>Duviri <span className="font-mono text-[color:var(--wf-text)]">{mastery.breakdown.duviriIntrinsics.toLocaleString()}</span></div>
                </div>}
                {mastery.totalXp === 0 && state.player.masteryRank == null && <div className="mt-3 rounded-xl border border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] px-3 py-2 text-sm text-[color:var(--wf-accent-text)]">Import your profile or mark mastered items below to start an exact progression view.</div>}
            </WorkspacePanel>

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

            <WorkspaceSplitPane
                inspectorOpen={Boolean(selectedItem)}
                inspectorTitle={selectedItem ? `${selectedItem.name} · Dossier` : "Item Dossier"}
                onCloseInspector={() => setSelectedCatalogId(null)}
                inspector={inspector}
                master={
                    <WorkspaceSection title="Mastery Actions" subtitle="Level owned equipment first, then select items for batch completion or inspect their dossier.">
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
                                    <WorkspaceAction variant="primary" className="min-h-11" onClick={markSelectedMastered} disabled={selectedCount === 0}>
                                        Mark {selectedCount} Mastered
                                    </WorkspaceAction>
                                </div>
                            </div>
                        )}

                        <div className="mt-3 grid gap-2">
                            {items.length === 0 && <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] p-6 text-center text-sm text-[color:var(--wf-text-muted)]">No items match this view.</div>}
                            {items.map((item) => {
                                const locked = item.masteryReq > mastery.effectiveMr;
                                const pinned = goalIds.has(item.catalogId);
                                const missing = item.recipe?.missing[0];
                                const checked = selectedIds.has(item.catalogId);
                                const active = selectedItem?.catalogId === item.catalogId;
                                return (
                                    <div
                                        key={item.catalogId}
                                        className={[
                                            "flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors",
                                            active
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
                                        ].join(" ")}
                                    >
                                        <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-[color:var(--wf-hover)]">
                                            <input
                                                type="checkbox"
                                                aria-label={`Select ${item.name}`}
                                                checked={checked}
                                                onChange={() => toggleSelected(item.catalogId)}
                                                className="h-4 w-4 accent-[var(--wf-accent-primary)]"
                                            />
                                        </label>
                                        <div className="min-w-0 flex-1">
                                            <button
                                                type="button"
                                                className="min-h-11 w-full text-left font-medium text-[color:var(--wf-text-strong)] hover:text-[color:var(--wf-accent-primary)]"
                                                onClick={() => setSelectedCatalogId(item.catalogId)}
                                            >
                                                {item.name}
                                            </button>
                                            <div className="flex flex-wrap gap-2 text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                                                <span>{item.category}</span>
                                                <span>+{item.xp.toLocaleString()} XP</span>
                                                {item.isOverleveled && (
                                                    <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[color:var(--wf-accent-text)]">
                                                        Rank 40
                                                    </span>
                                                )}
                                                {locked && (
                                                    <span className="rounded-full border border-[color:var(--wf-border-subtle)] px-2 py-0.5">
                                                        MR {item.masteryReq} lock
                                                    </span>
                                                )}
                                                {missing && <span>Missing {missing.quantity}× {missing.name}</span>}
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <WorkspaceAction className="min-h-11" onClick={() => addGoalCatalog(item.catalogId, 1, "item")} disabled={pinned}>
                                                {pinned ? "Pinned" : "Pin as Goal"}
                                            </WorkspaceAction>
                                            <WorkspaceAction variant="primary" className="min-h-11" onClick={() => markItemMastered(item)}>
                                                Mark Mastered
                                            </WorkspaceAction>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </WorkspaceSection>
                }
            />
        </div>
    );
}
