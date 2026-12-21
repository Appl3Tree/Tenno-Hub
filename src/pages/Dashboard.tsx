import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { WorkspacePanel } from "../components/workspace/WorkspaceChrome";
import { fmtMs, getBaroStatus, getNextResets } from "../components/resetTracker/resetTrackerTime";
import type { PageKey } from "../domain/models/userState";
import { useWorldStateNow, useWorldStateSnapshot } from "../lib/useWorldStateData";
import { fetchWorldState } from "../lib/worldStateCache";
import { useTrackerStore } from "../store/store";
import LiveOriginStrip from "./dashboard/LiveOriginStrip";
import MissionFocus from "./dashboard/MissionFocus";
import type { DashboardData } from "./dashboard/useDashboardData";

const LazyDashboardDataHydrator = lazy(() => import("./dashboard/DashboardHydratedLower"));
const LazyLiveActivitiesCard = lazy(() =>
    import("./dashboard/DashboardHydratedLower").then((mod) => ({ default: mod.LiveActivitiesCard })),
);
const LazyDashboardLowerSections = lazy(() =>
    import("./dashboard/DashboardHydratedLower").then((mod) => ({ default: mod.DashboardLowerSections })),
);

const EMPTY_STRINGS: readonly string[] = [];
const EMPTY_GOALS_SET = new Set<string>();
const NOOP = () => {};

/** Orbital Command dashboard: paints LiveOriginStrip + MissionFocus immediately for sub-second LCP while hydrating heavy catalog recommendations asynchronously. */
export default function Dashboard() {
    const [hydratedData, setHydratedData] = useState<DashboardData | null>(null);
    const [shouldHydrateLower, setShouldHydrateLower] = useState(false);
    const snapshot = useWorldStateSnapshot();

    useEffect(() => {
        const timerId = window.setTimeout(() => {
            setShouldHydrateLower(true);
        }, 350);
        return () => window.clearTimeout(timerId);
    }, []);
    const now = useWorldStateNow(60_000);

    const { masteryRank, accountId, importedAt, completedPrereqs, goals, activePageSet } = useTrackerStore(
        useShallow((s) => ({
            masteryRank: s.state.player?.masteryRank ?? null,
            accountId: s.state.player?.accountId ?? "",
            importedAt: s.state.accountObservations?.importedAt ?? null,
            completedPrereqs: s.state.prereqs?.completed ?? {},
            goals: s.state.goals ?? [],
            activePageSet: s.setActivePage,
        })),
    );
    const togglePrereqCompleted = useTrackerStore((s) => s.setPrereqCompleted);

    const navigateTo = useCallback((page: PageKey) => {
        activePageSet(page);
    }, [activePageSet]);

    const completePrereq = useCallback((prereqId: string) => {
        togglePrereqCompleted(prereqId, true);
    }, [togglePrereqCompleted]);

    const refreshWorldState = useCallback(() => {
        void fetchWorldState(true).catch(() => {});
    }, []);

    const shellData = useMemo<DashboardData>(() => {
        const effectiveMr = typeof masteryRank === "number" && Number.isFinite(masteryRank) ? Math.max(0, masteryRank) : 0;
        const completedCount = Object.values(completedPrereqs).filter(Boolean).length;
        const activeGoals = goals.filter((g) => g && g.isActive !== false);
        const hasImportedProfile = Boolean(importedAt || accountId);
        const isNewPlayer = effectiveMr === 0 && completedCount === 0 && activeGoals.length === 0 && !hasImportedProfile;
        const nowDate = new Date(now);
        const nextResets = getNextResets(nowDate);
        const baroStatus = getBaroStatus(nowDate, snapshot.data ?? null);

        return {
            now,
            isNewPlayer,
            hasImportedProfile,
            masteryRankLabel: `MR ${effectiveMr}`,
            effectiveMr,
            progressPercent: 0,
            xpRemainingToNextRank: 0,
            isMaxRank: effectiveMr >= 30,
            totalXp: 0,
            masterySummary: {
                ownedUnmasteredCount: 0,
                craftRightNowCount: 0,
                oneComponentAwayCount: 0,
                readyItems: [],
                craftReadyItems: [],
                almostReadyItems: [],
                samplePreviewItems: [],
            } as unknown as DashboardData["masterySummary"],
            featuredItems: [],
            isSampleMasteryPreview: false,
            progressionSteps: isNewPlayer
                ? []
                : [{ prereqId: "awakening", title: "Story & System Unlocks", category: "Quests", status: "ready" } as unknown as DashboardData["progressionSteps"][number]],
            actionableSteps: [],
            activeGoalCount: activeGoals.length,
            activeGoals: activeGoals.slice(0, 2).map((goal) => ({
                id: goal.id,
                catalogId: String(goal.catalogId),
                name: String(goal.catalogId).split("/").pop() ?? "Pinned Goal",
                targetQty: Math.max(1, goal.qty ?? 1),
                ownedQty: 0,
                remainingQty: Math.max(1, goal.qty ?? 1),
            })),
            goalIds: EMPTY_GOALS_SET,
            opportunities: [],
            worldActivityCount: 0,
            worldData: snapshot.data ?? null,
            worldFetchedAt: snapshot.fetchedAt,
            worldLoading: snapshot.isLoading,
            worldRefreshing: snapshot.isRefreshing,
            worldError: snapshot.error,
            visibleAlerts: [],
            visibleEvents: [],
            visibleInvasions: [],
            visibleNightwave: [],
            doneWorldStateActivityInstances: EMPTY_STRINGS,
            doneInvasions: EMPTY_STRINGS,
            doneNightwaveChallenges: EMPTY_STRINGS,
            doneEventInstances: EMPTY_STRINGS,
            toggleInvasionDone: NOOP,
            toggleNightwaveChallengeDone: NOOP,
            toggleEventInstanceDone: NOOP,
            circuit: { normalChoices: [], hardChoices: [] },
            baroStatus,
            resets: {
                dailyCountdown: fmtMs(nextResets.primary_daily.getTime() - now),
                eightHourCountdown: fmtMs(nextResets.eight_hour.getTime() - now),
                sortieCountdown: fmtMs(nextResets.secondary_daily.getTime() - now),
                weeklyCountdown: fmtMs(nextResets.weekly_monday.getTime() - now),
                dailyTasksDone: 0,
                dailyTasksTotal: 0,
                weeklyTasksDone: 0,
                weeklyTasksTotal: 0,
            },
            dailyStandingCap: 16_000 + 500 * effectiveMr,
            allowances: [],
            todayTasks: [],
            completedTodayCount: 0,
            navigateTo,
            inspectCatalogItem: NOOP,
            addTask: NOOP,
            toggleTask: NOOP,
            deleteTask: NOOP,
            completePrereq,
            pinGoal: NOOP,
            refreshWorldState,
        };
    }, [accountId, completePrereq, completedPrereqs, goals, importedAt, masteryRank, navigateTo, now, refreshWorldState, snapshot]);

    const activeData = hydratedData ?? shellData;

    return (
        <div className="mx-auto max-w-[1720px] space-y-4 pb-6">
            {shouldHydrateLower ? (
                <Suspense fallback={null}>
                    <LazyDashboardDataHydrator onData={setHydratedData} />
                </Suspense>
            ) : null}
            <LiveOriginStrip data={activeData} />
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
                <MissionFocus data={activeData} />
                {hydratedData ? (
                    <Suspense
                        fallback={
                            <WorkspacePanel className="min-h-[280px] p-4 sm:p-6">
                                <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                                    Live Activities
                                </div>
                                <div className="mt-2 text-sm text-[color:var(--wf-text-muted)]">
                                    Syncing live Origin System opportunities…
                                </div>
                            </WorkspacePanel>
                        }
                    >
                        <LazyLiveActivitiesCard data={hydratedData} />
                    </Suspense>
                ) : (
                    <WorkspacePanel className="min-h-[280px] p-4 sm:p-6">
                        <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                            Live Activities
                        </div>
                        <div className="mt-2 text-sm text-[color:var(--wf-text-muted)]">
                            Syncing live Origin System opportunities…
                        </div>
                    </WorkspacePanel>
                )}
            </div>
            {hydratedData ? (
                <Suspense fallback={null}>
                    <LazyDashboardLowerSections data={hydratedData} />
                </Suspense>
            ) : (
                <WorkspacePanel className="min-h-[260px] p-4 sm:p-6">
                    <div className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                        Command Deck
                    </div>
                    <div className="mt-2 text-sm text-[color:var(--wf-text-muted)]">
                        Preparing daily resets, session planner, and mastery spotlight…
                    </div>
                </WorkspacePanel>
            )}
        </div>
    );
}
