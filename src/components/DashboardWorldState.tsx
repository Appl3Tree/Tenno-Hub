import { useEffect, useMemo, useState } from "react";
import { fetchWorldState } from "../lib/worldStateCache";
import { useVisibleWorldActivitySummary } from "../lib/useVisibleWorldActivitySummary";
import { useWorldStateNow, useWorldStateSnapshot } from "../lib/useWorldStateData";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { useTrackerStore } from "../store/store";
import type { LiveOpportunity, LiveOpportunityInput } from "../domain/logic/liveOpportunities";
import { WorkspaceAction, WorkspacePanel } from "./workspace/WorkspaceChrome";

const EMPTY_COMPLETED: Record<string, boolean> = {};
const EMPTY_NODES: Record<string, boolean> = {};
const EMPTY_GOALS: never[] = [];

type BuildLiveOpportunitiesFn = (input: LiveOpportunityInput) => LiveOpportunity[];
let cachedBuildLiveOpportunities: BuildLiveOpportunitiesFn | null = null;

function opportunityButtonLabel(opportunity: LiveOpportunity): string {
    if (opportunity.targetPage === "relic_planner") return "Relic Planner";
    if (opportunity.targetPage === "requirements") return "Farming";
    if (opportunity.targetPage === "goals") return "Goals";
    return "World State";
}

export default function DashboardWorldState({ onOpen }: { onOpen: () => void }) {
    const { data, fetchedAt, isLoading, isRefreshing, error } = useWorldStateSnapshot();
    const now = useWorldStateNow();
    const activities = useVisibleWorldActivitySummary(data, now);
    const activityCount = activities.remainingTotal;
    const setActivePage = useTrackerStore((state) => state.setActivePage);
    const goals = useTrackerStore((state) => state.state.goals ?? EMPTY_GOALS);
    const inventory = useTrackerStore((state) => state.state.inventory);
    const completedPrereqs = useTrackerStore((state) => state.state.prereqs?.completed ?? EMPTY_COMPLETED);
    const starChartCompletedNodes = useTrackerStore((state) => state.state.missions?.nodeCompleted ?? EMPTY_NODES);
    const masteryRank = useTrackerStore((state) => state.state.player?.masteryRank ?? null);
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const [buildOpps, setBuildOpps] = useState<BuildLiveOpportunitiesFn | null>(() => cachedBuildLiveOpportunities);

    useEffect(() => {
        if (cachedBuildLiveOpportunities || !data) return;
        let cancelled = false;
        void import("../domain/logic/liveOpportunities").then((mod) => {
            cachedBuildLiveOpportunities = mod.buildLiveOpportunities;
            if (!cancelled) setBuildOpps(() => mod.buildLiveOpportunities);
        });
        return () => { cancelled = true; };
    }, [data]);

    const hasActiveGoals = useMemo(() => goals.some((goal) => goal.isActive !== false), [goals]);

    const opportunities = useMemo(() => {
        if (!data || !buildOpps) return [];
        return buildOpps({
            snapshot: { data, fetchedAt, isLoading, isRefreshing, error },
            now,
            goals,
            inventory,
            completedPrereqs,
            starChartCompletedNodes,
            spoilerProtectionEnabled: spoilerProtection,
            masteryRank,
        });
    }, [buildOpps, completedPrereqs, data, error, fetchedAt, goals, inventory, isLoading, isRefreshing, masteryRank, now, spoilerProtection, starChartCompletedNodes]);

    const preview = opportunities.slice(0, 3);
    const hasPersonalizedMatches = preview.some((opportunity) =>
        opportunity.matchReasons.some((reason) => reason.startsWith("Goal match") || reason.includes("goal relic") || reason.startsWith("Unowned")));

    const openOpportunity = (opportunity: LiveOpportunity) => {
        if (opportunity.targetPage === "world_state") onOpen();
        else setActivePage(opportunity.targetPage);
    };

    return (
        <WorkspacePanel className="p-4 sm:p-5" aria-labelledby="dashboard-world-state-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--wf-accent-primary)]">Live game state</div>
                    <h2 id="dashboard-world-state-title" className="mt-1 text-lg font-semibold text-[color:var(--wf-text-strong)]">Current opportunities</h2>
                    <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                        {data ? `${activityCount} active activities` : isLoading ? "Connecting to World State…" : "World State is unavailable."}
                        {fetchedAt ? ` · fetched ${new Date(fetchedAt).toLocaleTimeString()}` : ""}
                        {data?.alertsApiTimestamp && <span className="block">Alerts API {new Date(data.alertsApiTimestamp).toLocaleString()}</span>}
                    </p>
                </div>
                <div className="flex gap-2">
                    <WorkspaceAction onClick={() => { void fetchWorldState(true).catch(() => {}); }} disabled={isLoading || isRefreshing}>
                        {isLoading || isRefreshing ? "Refreshing…" : "Refresh"}
                    </WorkspaceAction>
                    <WorkspaceAction onClick={onOpen}>Open World State</WorkspaceAction>
                </div>
            </div>

            {error && (
                <div className="mt-3 rounded-lg border border-[color:var(--wf-warning)] bg-[color:var(--wf-warning-soft)] px-3 py-2 text-xs text-[color:var(--wf-warning)]">
                    {data?.officialFallback ? error : "Showing the last successful snapshot; refresh failed."}
                </div>
            )}

            {preview.length > 0 ? (
                <>
                    <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {preview.map((opportunity) => (
                            <li key={opportunity.id} className="flex min-w-0 flex-col justify-between rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5">
                                <div>
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="truncate text-xs font-medium text-[color:var(--wf-text-strong)]">{opportunity.title}</div>
                                            <div className="mt-0.5 truncate text-[10px] text-[color:var(--wf-text-muted)]">{opportunity.subtitle}</div>
                                        </div>
                                        <span className={[
                                            "shrink-0 rounded-full border px-1.5 py-px text-[9px] font-semibold",
                                            opportunity.accessState === "ready"
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-accent-text)]"
                                                : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-dim)]",
                                        ].join(" ")}>{opportunity.accessState === "ready" ? "Ready now" : "Locked"}</span>
                                    </div>
                                    <div className="mt-2 flex flex-wrap gap-1">
                                        {opportunity.matchReasons.slice(0, 2).map((reason) => (
                                            <span key={reason} className="rounded-full bg-[color:var(--wf-hover)] px-1.5 py-px text-[9px] text-[color:var(--wf-text-muted)]">{reason}</span>
                                        ))}
                                    </div>
                                </div>
                                <WorkspaceAction
                                    className="mt-2.5 w-full px-2 py-1 text-[10px]"
                                    onClick={() => openOpportunity(opportunity)}
                                    disabled={opportunity.accessState === "locked"}
                                    title={opportunity.lockReason}
                                >
                                    {opportunity.accessState === "locked" ? opportunity.lockReason ?? "Locked" : `Open ${opportunityButtonLabel(opportunity)}`}
                                </WorkspaceAction>
                            </li>
                        ))}
                    </ul>
                    {!hasActiveGoals && !hasPersonalizedMatches && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/50 px-3 py-2 text-[11px] text-[color:var(--wf-text-muted)]">
                            <span>Showing top general live activities. Pin active goals to match relics, invasions, and Baro stock to your plan.</span>
                            <WorkspaceAction className="px-2 py-1 text-[10px]" onClick={() => setActivePage("goals")}>Pin Goals</WorkspaceAction>
                        </div>
                    )}
                </>
            ) : data && !buildOpps ? (
                <div className="mt-4 text-xs text-[color:var(--wf-text-muted)]">Analyzing live opportunities…</div>
            ) : data ? (
                <div className="mt-4 rounded-lg border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/50 px-3 py-3 text-xs text-[color:var(--wf-text-muted)]">
                    No active alerts, fissures, or limited-time events right now. Check World State for cycles and rotations.
                </div>
            ) : null}
        </WorkspacePanel>
    );
}
