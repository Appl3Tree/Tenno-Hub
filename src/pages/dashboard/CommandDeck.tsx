import { lazy, Suspense, useMemo, useState, type KeyboardEvent } from "react";
import DashboardWeeklyInitiative from "../../components/DashboardWeeklyInitiative";
import DailyChecklist from "../../components/DailyChecklist";
import WarframeResetTracker from "../../components/WarframeResetTracker";
import { WorkspaceAction } from "../../components/workspace/WorkspaceChrome";
import {
    buildExplainableSessionPlan,
    type SessionWindowMinutes,
} from "../../domain/logic/sessionPlanner";
import { InfoHint } from "../../ui/components/InfoHint";
import type { DashboardData, DashboardFeaturedItem } from "./useDashboardData";

const DashboardProgressionSection = lazy(() => import("../../components/DashboardProgressionSection"));
const DashboardMasteryStrip = lazy(() => import("../../components/DashboardMasteryStrip"));

type DeckTabKey = "resets" | "progression" | "mastery" | "checklist";
type CraftSubFilter = "all" | "Level Up" | "Craft Ready" | "1 Piece Left";

const DECK_TABS: ReadonlyArray<{ key: DeckTabKey; label: string }> = [
    { key: "resets", label: "Resets" },
    { key: "progression", label: "Progression" },
    { key: "mastery", label: "Mastery" },
    { key: "checklist", label: "Today" },
];

function ItemThumb({ item }: { item: DashboardFeaturedItem }) {
    const [failed, setFailed] = useState(false);

    return (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-xs font-semibold text-[color:var(--wf-accent-gold)]">
            {item.imageUrl && !failed ? (
                <img
                    src={item.imageUrl}
                    alt=""
                    loading="lazy"
                    onError={() => setFailed(true)}
                    className="h-full w-full object-cover"
                />
            ) : (
                item.category.slice(0, 1).toUpperCase()
            )}
        </span>
    );
}

function UnlockSpotlight({ data }: { data: DashboardData }) {
    const step = data.actionableSteps[0] ?? data.progressionSteps[0];

    return (
        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] pb-3">
                <div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">
                        Next unlock spotlight
                    </div>
                    <h3 className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)]">
                        {step ? step.title : "Progression clear"}
                    </h3>
                </div>
                <span className="font-mono text-xs tabular-nums text-[color:var(--wf-accent-text)]">
                    {step
                        ? `${data.actionableSteps.length} actionable · ${data.progressionSteps.length} total`
                        : "0 blockers"}
                </span>
            </div>

            {step ? (
                <div className="mt-3.5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
                    <div>
                        <p className="text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                            {step.description}
                        </p>
                        {step.tags.length > 0 && (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                                {step.tags.slice(0, 3).map((tag) => (
                                    <span
                                        key={tag}
                                        className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 text-[10px] font-semibold text-[color:var(--wf-accent-text)]"
                                    >
                                        {tag}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[color:var(--wf-text-muted)]">
                            <span>Status</span>
                            <span
                                className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                    step.blocked
                                        ? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]"
                                        : "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                }`}
                            >
                                {step.blocked ? "Blocked" : "Ready now"}
                            </span>
                        </div>
                        <div className="mt-3 flex gap-2">
                            {!step.blocked && (
                                <button
                                    type="button"
                                    onClick={() => data.completePrereq(step.prereqId)}
                                    className="flex-1 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)]"
                                >
                                    Mark Done
                                </button>
                            )}
                            <WorkspaceAction
                                onClick={() => data.navigateTo("prereqs")}
                                className="px-2.5 py-1.5 text-xs"
                            >
                                Details
                            </WorkspaceAction>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-[color:var(--wf-text-muted)]">
                        No immediate prerequisite blockers. Review goals or explore new mastery targets.
                    </p>
                    <WorkspaceAction
                        onClick={() => data.navigateTo("prereqs")}
                        className="px-3 py-1.5 text-xs"
                    >
                        Details
                    </WorkspaceAction>
                </div>
            )}
        </div>
    );
}

function CraftAndMasteryPanel({ data }: { data: DashboardData }) {
    const [craftFilter, setCraftFilter] = useState<CraftSubFilter>("all");
    const visibleItems = data.featuredItems.filter(
        (item) => craftFilter === "all" || item.statusLabel === craftFilter,
    );

    return (
        <div className="space-y-4">
            <Suspense
                fallback={
                    <div
                        className="min-h-24 animate-pulse rounded-xl bg-[color:var(--wf-surface-soft)]"
                        aria-busy="true"
                    />
                }
            >
                <DashboardMasteryStrip onOpenMastery={() => data.navigateTo("mastery")} />
            </Suspense>

            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <div>
                        <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">
                            Ready to build &amp; master
                        </div>
                        <div className="mt-0.5 text-sm font-semibold text-[color:var(--wf-text-strong)]">
                            Priority mastery items
                        </div>
                    </div>

                    {data.isSampleMasteryPreview ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                            Sample preview
                            <InfoHint label="About sample preview">
                                Import your profile to see your own foundry and mastery items.
                            </InfoHint>
                        </span>
                    ) : (
                        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter mastery items">
                            {(["all", "Level Up", "Craft Ready", "1 Piece Left"] as const).map((filterKey) => (
                                <button
                                    key={filterKey}
                                    type="button"
                                    onClick={() => setCraftFilter(filterKey)}
                                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                        craftFilter === filterKey
                                            ? "border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                            : "border border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]"
                                    }`}
                                >
                                    {filterKey === "all" ? "All Priority" : filterKey}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {visibleItems.length > 0 ? (
                    <div className="divide-y divide-[color:var(--wf-border-subtle)] border-t border-[color:var(--wf-border-subtle)]">
                        {visibleItems.map((item) => (
                            <div
                                key={item.catalogId}
                                className="flex flex-wrap items-center gap-3 py-2.5 text-xs"
                            >
                                <ItemThumb item={item} />
                                <div className="min-w-0 flex-1">
                                    <div className="truncate font-semibold text-[color:var(--wf-text-strong)]">
                                        {item.name}
                                    </div>
                                    <div className="truncate text-[11px] text-[color:var(--wf-text-muted)]">
                                        {item.category} · MR {item.masteryReq} · {item.detailText}
                                    </div>
                                </div>
                                <span className="hidden font-mono text-[11px] tabular-nums text-[color:var(--wf-accent-gold)] sm:block">
                                    +{item.xp.toLocaleString()} XP
                                </span>
                                <span className="shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--wf-text)]">
                                    {item.statusLabel}
                                </span>
                                <div className="flex shrink-0 items-center gap-1.5">
                                    {!item.isPreview && !item.isGoalPinned && (
                                        <button
                                            type="button"
                                            onClick={() => data.pinGoal(item.catalogId)}
                                            className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-1 text-[11px] font-semibold text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                                        >
                                            + Goal
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() =>
                                            item.isPreview
                                                ? data.navigateTo("mastery")
                                                : data.inspectCatalogItem(item.catalogId)
                                        }
                                        className="rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)]"
                                    >
                                        {item.isPreview ? "Planner" : "Inspect"}
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] px-3 py-4 text-center text-xs text-[color:var(--wf-text-muted)]">
                        No mastery items match this filter.
                    </div>
                )}
            </div>
        </div>
    );
}

const SESSION_WINDOWS: ReadonlyArray<SessionWindowMinutes> = [15, 30, 60];

function SessionPlannerPanel({ data }: { data: DashboardData }) {
    const [budgetMinutes, setBudgetMinutes] = useState<SessionWindowMinutes>(30);

    const plan = useMemo(
        () =>
            buildExplainableSessionPlan({
                budgetMinutes,
                worldStateAvailable: Boolean(data.worldData && !data.worldError),
                opportunities: data.opportunities,
                actionableUnlocks: data.actionableSteps,
                activeGoals: data.activeGoals,
                featuredMastery: data.featuredItems,
                allowances: data.allowances,
                dailyTasksRemaining: Math.max(0, data.resets.dailyTasksTotal - data.resets.dailyTasksDone),
                weeklyTasksRemaining: Math.max(0, data.resets.weeklyTasksTotal - data.resets.weeklyTasksDone),
                dailyCountdown: data.resets.dailyCountdown,
                weeklyCountdown: data.resets.weeklyCountdown,
            }),
        [
            budgetMinutes,
            data.worldData,
            data.worldError,
            data.opportunities,
            data.actionableSteps,
            data.activeGoals,
            data.featuredItems,
            data.allowances,
            data.resets.dailyTasksTotal,
            data.resets.dailyTasksDone,
            data.resets.weeklyTasksTotal,
            data.resets.weeklyTasksDone,
            data.resets.dailyCountdown,
            data.resets.weeklyCountdown,
        ],
    );

    return (
        <div
            data-testid="session-planner-panel"
            className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/55 px-3 py-3 sm:px-4"
        >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                        Time-Budgeted Session Planner
                    </div>
                    <p className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                        Accessible high-leverage sequence (~{plan.totalEstimatedMinutes}m of {plan.budgetMinutes}m window)
                    </p>
                </div>

                <div
                    role="group"
                    aria-label="Session Duration Selector"
                    className="inline-flex items-center gap-1 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-1"
                >
                    {SESSION_WINDOWS.map((mins) => {
                        const selected = budgetMinutes === mins;
                        return (
                            <button
                                key={mins}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => setBudgetMinutes(mins)}
                                className={`min-h-8 rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-7 ${
                                    selected
                                        ? "border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                        : "border border-transparent text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]"
                                }`}
                            >
                                {mins}m
                            </button>
                        );
                    })}
                </div>
            </div>

            {plan.statusNotice && (
                <div className="mt-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-[11px] text-[color:var(--wf-text-muted)]">
                    {plan.statusNotice}
                </div>
            )}

            <ol className="mt-2.5 grid gap-2 lg:grid-cols-2">
                {plan.selectedSteps.map((step, idx) => (
                    <li
                        key={step.id}
                        className="flex flex-col justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3"
                    >
                        <div>
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                        {idx + 1}. {step.title}
                                    </div>
                                    <div className="mt-0.5 truncate text-[11px] text-[color:var(--wf-text-muted)]">
                                        {step.subtitle}
                                    </div>
                                </div>
                                <span className="shrink-0 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[color:var(--wf-accent-text)]">
                                    ~{step.estimatedMinutes}m
                                </span>
                            </div>
                            <p className="mt-1.5 text-[11px] leading-relaxed text-[color:var(--wf-text)]">
                                {step.whyNow}
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--wf-border-subtle)]/60 pt-2">
                            <span className="text-[10px] text-[color:var(--wf-text-dim)]">
                                {step.assumptionNote}
                            </span>
                            <WorkspaceAction
                                onClick={() => data.navigateTo(step.targetPage)}
                                className="px-2.5 py-1 text-[11px]"
                            >
                                {step.launchLabel}
                            </WorkspaceAction>
                        </div>
                    </li>
                ))}
            </ol>
        </div>
    );
}

export default function CommandDeck({
    data,
    onRequestCatalogEnrichment,
}: {
    data: DashboardData;
    onRequestCatalogEnrichment?: () => void;
}) {
    const [tab, setTab] = useState<DeckTabKey>("resets");

    function selectTab(nextTab: DeckTabKey) {
        setTab(nextTab);
        if (nextTab === "mastery" || nextTab === "progression") {
            onRequestCatalogEnrichment?.();
        }
    }

    const tabBadges: Record<DeckTabKey, string> = {
        resets:
            data.resets.dailyTasksTotal > 0
                ? `${data.resets.dailyTasksDone}/${data.resets.dailyTasksTotal}`
                : "Live",
        progression:
            data.actionableSteps.length > 0 ? String(data.actionableSteps.length) : "Clear",
        mastery: String(data.featuredItems.length),
        checklist:
            data.todayTasks.length > 0
                ? `${data.completedTodayCount}/${data.todayTasks.length}`
                : "Open",
    };

    function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
        let nextIndex: number | null = null;
        if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % DECK_TABS.length;
        else if (event.key === "ArrowLeft") nextIndex = (currentIndex + DECK_TABS.length - 1) % DECK_TABS.length;
        else if (event.key === "Home") nextIndex = 0;
        else if (event.key === "End") nextIndex = DECK_TABS.length - 1;
        if (nextIndex === null) return;

        event.preventDefault();
        const nextKey = DECK_TABS[nextIndex].key;
        selectTab(nextKey);
        document.getElementById(`dashboard-tab-${nextKey}`)?.focus();
    }

    return (
        <section
            aria-label="Today's plan"
            className="overflow-hidden rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] shadow-[var(--wf-shadow-panel)]"
        >
            <div className="h-[2px] bg-[color:var(--wf-accent-primary)]" />

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] px-3 py-2.5 sm:px-4">
                <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                    Today&apos;s Plan
                </h2>

                <div role="tablist" aria-label="Today's plan tabs" className="flex flex-wrap items-center gap-1">
                    {DECK_TABS.map((item, index) => {
                        const active = tab === item.key;
                        return (
                            <button
                                key={item.key}
                                id={`dashboard-tab-${item.key}`}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                aria-controls={`dashboard-panel-${item.key}`}
                                tabIndex={active ? 0 : -1}
                                onClick={() => selectTab(item.key)}
                                onKeyDown={(event) => handleTabKeyDown(event, index)}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                                    active
                                        ? "border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                        : "border border-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                }`}
                            >
                                <span>{item.label}</span>
                                <span className="rounded-full bg-[color:var(--wf-surface-strong)] px-1.5 py-px font-mono text-[10px] tabular-nums">
                                    {tabBadges[item.key]}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            <SessionPlannerPanel data={data} />

            <div
                id={`dashboard-panel-${tab}`}
                role="tabpanel"
                aria-labelledby={`dashboard-tab-${tab}`}
                className="space-y-4 p-3 sm:p-4"
            >
                {tab === "resets" && (
                    <>
                        <WarframeResetTracker />
                        <DashboardWeeklyInitiative onImport={() => data.navigateTo("imports")} />
                    </>
                )}

                {tab === "progression" && (
                    <>
                        <UnlockSpotlight data={data} />
                        <Suspense
                            fallback={
                                <div
                                    className="min-h-40 animate-pulse rounded-xl bg-[color:var(--wf-surface-soft)]"
                                    aria-busy="true"
                                />
                            }
                        >
                            <DashboardProgressionSection onNavigate={(page) => data.navigateTo(page)} />
                        </Suspense>
                    </>
                )}

                {tab === "mastery" && <CraftAndMasteryPanel data={data} />}

                {tab === "checklist" && <DailyChecklist expanded embedded />}
            </div>
        </section>
    );
}
