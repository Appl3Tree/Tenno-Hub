import { useMemo, useState } from "react";
import { WorkspaceAction, WorkspaceHero, WorkspacePanel, WorkspaceSection, WorkspaceSegmented, WorkspaceSegmentedButton, WorkspaceStat } from "../components/workspace/WorkspaceChrome";
import { InfoHint } from "../ui/components/InfoHint";
import { buildSearchDetailHash } from "../domain/search/searchDetailHash";
import { computeMasteryPlannerSummary, type MasteryPlannerCategory } from "../domain/logic/masteryPlanner";
import { formatMasteryRankLabel } from "../domain/logic/masteryEngine";
import { useTrackerStore } from "../store/store";

type PlannerTab = "level" | "craft" | "almost" | "all";

function formatXp(value: number): string { return `${value.toLocaleString()} XP`; }

export default function Mastery() {
    const state = useTrackerStore((store) => store.state);
    const addGoalCatalog = useTrackerStore((store) => store.addGoalCatalog);
    const setMastered = useTrackerStore((store) => store.setMastered);
    const [tab, setTab] = useState<PlannerTab>("level");
    const [category, setCategory] = useState<MasteryPlannerCategory | "All">("All");
    const [search, setSearch] = useState("");
    const [mrEligibleOnly, setMrEligibleOnly] = useState(false);
    const [hideVaulted, setHideVaulted] = useState(false);
    const summary = useMemo(() => computeMasteryPlannerSummary(state, { category, search, mrEligibleOnly, hideVaulted }), [state, category, search, mrEligibleOnly, hideVaulted]);
    const mastery = summary.mastery;
    const currentLabel = formatMasteryRankLabel(mastery.effectiveMr);
    const nextLabel = mastery.isMaxRank ? "Max" : formatMasteryRankLabel(mastery.effectiveMr + 1);
    const progressWidth = `${Math.round(mastery.progressFraction * 100)}%`;
    const items = tab === "level" ? summary.levelUpNow : tab === "craft" ? summary.craftRightNow : tab === "almost" ? summary.almostReady : summary.allUnmastered;
    const goals = state.goals ?? [];
    const goalIds = new Set(goals.filter((goal) => goal.type === "item" && goal.isActive !== false).map((goal) => goal.catalogId));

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

            <WorkspaceSection title="Mastery Actions" subtitle="Level owned equipment first, then use foundry-ready recommendations.">
                <div className="flex flex-wrap items-center gap-3">
                    <WorkspaceSegmented>
                        <WorkspaceSegmentedButton active={tab === "level"} onClick={() => setTab("level")}>Level Up Now ({summary.levelUpNow.length})</WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton active={tab === "craft"} onClick={() => setTab("craft")}>Ready to craft ({summary.craftRightNow.length})</WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton active={tab === "almost"} onClick={() => setTab("almost")}>Almost Ready ({summary.almostReady.length})</WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton active={tab === "all"} onClick={() => setTab("all")}>All Unmastered ({summary.allUnmastered.length})</WorkspaceSegmentedButton>
                    </WorkspaceSegmented>
                    <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search equipment" aria-label="Search equipment" className="min-w-[180px] flex-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-sm text-[color:var(--wf-text)] outline-none focus:border-[color:var(--wf-accent-primary)]" />
                    <span className="inline-flex items-center gap-1.5 text-xs text-[color:var(--wf-text-muted)]">
                        <label className="flex items-center gap-2">
                            <input type="checkbox" checked={mrEligibleOnly} onChange={(event) => setMrEligibleOnly(event.target.checked)} /> MR eligible
                        </label>
                        <InfoHint label="About MR eligible filter">
                            Only show equipment whose Mastery Rank requirement you already meet.
                        </InfoHint>
                    </span>

                    <label className="flex items-center gap-2 text-xs text-[color:var(--wf-text-muted)]"><input type="checkbox" checked={hideVaulted} onChange={(event) => setHideVaulted(event.target.checked)} /> Hide vaulted</label>
                </div>
                <div className="mt-4 grid gap-2">
                    {items.length === 0 && <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] p-6 text-center text-sm text-[color:var(--wf-text-muted)]">No items match this view.</div>}
                    {items.map((item) => {
                        const locked = item.masteryReq > mastery.effectiveMr;
                        const pinned = goalIds.has(item.catalogId);
                        const missing = item.recipe?.missing[0];
                        return <div key={item.catalogId} className="flex flex-wrap items-center gap-3 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-3">
                            <div className="min-w-[180px] flex-1">
                                <button type="button" className="text-left font-medium text-[color:var(--wf-text-strong)] hover:text-[color:var(--wf-accent-primary)]" onClick={() => { window.location.hash = buildSearchDetailHash({ kind: "item", id: item.catalogId }); }}>{item.name}</button>
                                <div className="mt-1 flex flex-wrap gap-2 text-xs tabular-nums text-[color:var(--wf-text-muted)]"><span>{item.category}</span><span>+{item.xp.toLocaleString()} XP</span>{locked && <span className="rounded-full border border-[color:var(--wf-border-subtle)] px-2 py-0.5">MR {item.masteryReq} lock</span>}{missing && <span>Missing {missing.quantity}× {missing.name}</span>}</div>
                            </div>
                            <WorkspaceAction onClick={() => addGoalCatalog(item.catalogId, 1, "item")} disabled={pinned}>{pinned ? "Pinned" : "Pin as Goal"}</WorkspaceAction>
                            <WorkspaceAction variant="primary" onClick={() => setMastered(item.catalogId, true)}>Mark Mastered</WorkspaceAction>
                        </div>;
                    })}
                </div>
            </WorkspaceSection>
        </div>
    );
}
