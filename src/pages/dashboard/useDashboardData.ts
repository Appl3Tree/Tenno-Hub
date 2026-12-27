// Shared data model for the production Orbital Command dashboard.

import { useCallback, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { getDailyAllowanceProgress, type DailyAllowanceProgress } from "../../domain/account/dailyAllowances";
import { getCanonicalCatalogId } from "../../domain/catalog/catalogIdentity";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { getOwnedCountForGoal } from "../../domain/goals/catalogGoals";
import { buildLiveOpportunities, type LiveOpportunity } from "../../domain/logic/liveOpportunities";
import { computeMasteryPlannerSummary, type MasteryPlannerItem, type MasteryPlannerSummary } from "../../domain/logic/masteryPlanner";
import { buildProgressionPlan, type ProgressionStep } from "../../domain/logic/plannerEngine";
import { deriveCompletedMap } from "../../domain/logic/syndicatePrereqs";
import type { PageKey } from "../../domain/models/userState";
import { buildSearchDetailHash } from "../../domain/search/searchDetailHash";
import { toYMD } from "../../domain/ymd";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { useVisibleWorldActivitySummary } from "../../lib/useVisibleWorldActivitySummary";
import { useWorldStateNow, useWorldStateSnapshot } from "../../lib/useWorldStateData";
import {
    alertCompletionKey,
    eventCompletionKey,
    fetchWorldState,
    type NightwaveAct,
    type ProcessedInvasion,
    type WorldStateAlert,
    type WorldStateData,
    type WsEvent,
} from "../../lib/worldStateCache";
import { useTrackerStore } from "../../store/store";
import {
    fmtMs,
    getBaroStatus,
    getCompletedTaskCount,
    getEligibleTasks,
    getNextResets,
    loadState as loadResetState,
    syncResets,
} from "../../components/resetTracker/resetTrackerTime";
export interface DashboardFeaturedItem {
    catalogId: string;
    name: string;
    category: string;
    xp: number;
    masteryReq: number;
    statusLabel: "Level Up" | "Craft Ready" | "1 Piece Left" | "Preview";
    detailText: string;
    isPreview: boolean;
    isGoalPinned: boolean;
}

export interface DashboardCircuitHighlight {
    normalChoices: string[];
    hardChoices: string[];
}

export interface DashboardGoalSummary {
    id: string;
    catalogId: string;
    name: string;
    targetQty: number;
    ownedQty: number;
    remainingQty: number;
}

export interface DashboardData {
    now: number;
    isNewPlayer: boolean;
    hasImportedProfile: boolean;
    masteryRankLabel: string;
    effectiveMr: number;
    progressPercent: number;
    xpRemainingToNextRank: number;
    isMaxRank: boolean;
    totalXp: number;
    masterySummary: MasteryPlannerSummary;
    featuredItems: DashboardFeaturedItem[];
    isSampleMasteryPreview: boolean;
    progressionSteps: ProgressionStep[];
    actionableSteps: ProgressionStep[];
    activeGoalCount: number;
    activeGoals: DashboardGoalSummary[];
    goalIds: Set<string>;
    opportunities: LiveOpportunity[];
    worldActivityCount: number;
    worldData: WorldStateData | null;
    worldFetchedAt: number | null;
    worldLoading: boolean;
    worldRefreshing: boolean;
    worldError: string | null;
    visibleAlerts: WorldStateAlert[];
    visibleEvents: WsEvent[];
    visibleInvasions: ProcessedInvasion[];
    visibleNightwave: NightwaveAct[];
    doneWorldStateActivityInstances: ReadonlyArray<string>;
    doneInvasions: ReadonlyArray<string>;
    doneNightwaveChallenges: ReadonlyArray<string>;
    doneEventInstances: ReadonlyArray<string>;
    toggleInvasionDone: (id: string) => void;
    toggleNightwaveChallengeDone: (id: string) => void;
    toggleEventInstanceDone: (key: string) => void;
    circuit: DashboardCircuitHighlight;
    baroStatus: BaroStatus;
    resets: {
        dailyCountdown: string;
        eightHourCountdown: string;
        sortieCountdown: string;
        weeklyCountdown: string;
        dailyTasksDone: number;
        dailyTasksTotal: number;
        weeklyTasksDone: number;
        weeklyTasksTotal: number;
    };
    dailyStandingCap: number;
    allowances: DailyAllowanceProgress[];
    todayTasks: Array<{
        id: string;
        label: string;
        isDone: boolean;
        syndicate?: string;
        details?: string;
    }>;
    completedTodayCount: number;
    navigateTo: (page: PageKey) => void;
    inspectCatalogItem: (catalogId: string) => void;
    addTask: (label: string) => void;
    toggleTask: (taskId: string) => void;
    deleteTask: (taskId: string) => void;
    completePrereq: (prereqId: string) => void;
    pinGoal: (catalogId: string) => void;
    refreshWorldState: () => void;
}

const EMPTY_COMPLETED: Record<string, boolean> = {};
const EMPTY_NODES: Record<string, boolean> = {};
const EMPTY_GOALS: never[] = [];
const EMPTY_TASKS: never[] = [];
const EMPTY_SYNDICATES: never[] = [];
const EMPTY_COUNTS: Record<string, number> = {};
const EMPTY_DONE_INSTANCES: string[] = [];

export type BaroStatus = {
    present: boolean;
    label: string;
    detail: string;
    timeLeftMs: number | null;
    timeUntilMs: number;
    location: string;
    source: "api" | "prediction";
};
const EMPTY_INTRINSICS: Record<string, number> = {};

const SAMPLE_PREVIEW_SPECS: ReadonlyArray<{
    fallbackName: string;
    category: string;
    xp: number;
    masteryReq: number;
    detailText: string;
}> = [
    { fallbackName: "Volt Prime", category: "Warframes", xp: 6000, masteryReq: 0, detailText: "Sample preview · 6,000 MR XP" },
    { fallbackName: "Nataruk", category: "Primary", xp: 3000, masteryReq: 0, detailText: "Sample preview · New War reward" },
    { fallbackName: "Laetum", category: "Secondary", xp: 3000, masteryReq: 14, detailText: "Sample preview · Zariman Incarnon" },
    { fallbackName: "Glaive Prime", category: "Melee", xp: 3000, masteryReq: 10, detailText: "Sample preview · Prime Resurgence" },
];

function buildSamplePreviewItems(goalIds: Set<string>): DashboardFeaturedItem[] {
    return SAMPLE_PREVIEW_SPECS.map((spec) => {
        const candidateIds = FULL_CATALOG.nameIndex[spec.fallbackName.toLowerCase()] ?? [];
        const catalogId = candidateIds.find((id) => id.startsWith("items:")) ?? candidateIds[0] ?? `preview:${spec.fallbackName}`;
        const record = FULL_CATALOG.recordsById[catalogId as CatalogId];
        return {
            catalogId,
            name: record?.displayName ?? spec.fallbackName,
            category: spec.category,
            xp: spec.xp,
            masteryReq: spec.masteryReq,
            statusLabel: "Preview",
            detailText: spec.detailText,
            isPreview: true,
            isGoalPinned: goalIds.has(catalogId),
        };
    });
}

function toFeaturedItem(
    item: MasteryPlannerItem,
    statusLabel: DashboardFeaturedItem["statusLabel"],
    detailText: string,
    goalIds: Set<string>,
): DashboardFeaturedItem {
    return {
        catalogId: item.catalogId,
        name: item.name,
        category: item.category,
        xp: item.xp,
        masteryReq: item.masteryReq,
        statusLabel,
        detailText,
        isPreview: false,
        isGoalPinned: goalIds.has(item.catalogId),
    };
}

export function useDashboardData(): DashboardData {

    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const upsertDailyTask = useTrackerStore((s) => s.upsertDailyTask);
    const toggleDailyTask = useTrackerStore((s) => s.toggleDailyTask);
    const deleteDailyTask = useTrackerStore((s) => s.deleteDailyTask);
    const setPrereqCompleted = useTrackerStore((s) => s.setPrereqCompleted);
    const addGoalCatalog = useTrackerStore((s) => s.addGoalCatalog);
    const toggleInvasionDone = useTrackerStore((s) => s.toggleInvasionDone);
    const toggleNightwaveChallengeDone = useTrackerStore((s) => s.toggleNightwaveChallengeDone);
    const toggleEventInstanceDone = useTrackerStore((s) => s.toggleEventInstanceDone);

    const storeSlice = useTrackerStore(
        useShallow((s) => ({
            masteryRank: s.state.player?.masteryRank ?? null,
            goals: s.state.goals ?? EMPTY_GOALS,
            dailyTasks: s.state.dailyTasks ?? EMPTY_TASKS,
            syndicates: s.state.syndicates ?? EMPTY_SYNDICATES,
            completedPrereqs: s.state.prereqs?.completed ?? EMPTY_COMPLETED,
            nodeCompleted: s.state.missions?.nodeCompleted ?? EMPTY_NODES,
            steelPathNodeCompleted: s.state.missions?.steelPathNodeCompleted ?? EMPTY_NODES,
            inventory: s.state.inventory,
            inventoryCounts: s.state.inventory?.counts ?? EMPTY_COUNTS,
            railjackIntrinsics: s.state.intrinsics?.railjack ?? EMPTY_INTRINSICS,
            duviriIntrinsics: s.state.intrinsics?.duviri ?? EMPTY_INTRINSICS,
            mastery: s.state.mastery,
            accountObservations: s.state.accountObservations,
            doneWorldStateActivityInstances:
                s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_DONE_INSTANCES,
            doneInvasions: s.state.worldState?.doneInvasions ?? EMPTY_DONE_INSTANCES,
            doneNightwaveChallenges: s.state.worldState?.doneNightwaveChallenges ?? EMPTY_DONE_INSTANCES,
            doneEventInstances: s.state.worldState?.doneEventInstances ?? EMPTY_DONE_INSTANCES,
            hiddenWorldStateCategories: s.state.ui.hiddenWorldStateCategories ?? EMPTY_DONE_INSTANCES,
        })),
    );

    const { spoilerProtection } = useFarmingPlannerPreferences();
    const { data: worldData, fetchedAt, isLoading, isRefreshing, error } = useWorldStateSnapshot();
    const now = useWorldStateNow(60_000);
    const activitySummary = useVisibleWorldActivitySummary(worldData, now);


    const masterySummary = useMemo(
        () =>
            computeMasteryPlannerSummary({
                player: { masteryRank: storeSlice.masteryRank },
                mastery: storeSlice.mastery,
                inventory: storeSlice.inventory,
                missions: { nodeCompleted: storeSlice.nodeCompleted, steelPathNodeCompleted: storeSlice.steelPathNodeCompleted },
                intrinsics: { railjack: storeSlice.railjackIntrinsics, duviri: storeSlice.duviriIntrinsics },
            }),
        [storeSlice.inventory, storeSlice.mastery, storeSlice.masteryRank, storeSlice.nodeCompleted, storeSlice.steelPathNodeCompleted, storeSlice.railjackIntrinsics, storeSlice.duviriIntrinsics],
    );

    const activeGoals = useMemo<DashboardGoalSummary[]>(() => {
        return storeSlice.goals
            .map((goal, orderIndex) => ({
                goal,
                orderIndex,
                explicitPriority:
                    goal && typeof goal.priority === "number" && Number.isFinite(goal.priority)
                        ? Math.max(0, Math.floor(goal.priority))
                        : 0,
            }))
            .filter(({ goal }) => goal && goal.isActive !== false && goal.catalogId)
            .sort((a, b) => (b.explicitPriority - a.explicitPriority) || (a.orderIndex - b.orderIndex))
            .map(({ goal }) => {
                const canonicalId = getCanonicalCatalogId(goal.catalogId);
                const record =
                    FULL_CATALOG.recordsById[goal.catalogId as CatalogId] ??
                    FULL_CATALOG.recordsById[canonicalId as CatalogId];
                const fallbackName = goal.catalogId.split("/").pop() || "Unnamed Goal";
                const targetQty = Math.max(1, Number(goal.qty) || 1);
                const ownedQty = getOwnedCountForGoal(goal, storeSlice.inventory);
                return {
                    id: goal.id,
                    catalogId: goal.catalogId,
                    name: record?.displayName ?? fallbackName,
                    targetQty,
                    ownedQty,
                    remainingQty: Math.max(0, targetQty - ownedQty),
                };
            });
    }, [storeSlice.goals, storeSlice.inventory]);

    const goalIds = useMemo(
        () => new Set(activeGoals.map((goal) => goal.catalogId)),
        [activeGoals],
    );

    const featuredItems = useMemo(() => {
        const list: DashboardFeaturedItem[] = [];
        const seen = new Set<string>();

        for (const item of masterySummary.levelUpNow.slice(0, 4)) {
            if (seen.has(item.catalogId)) continue;
            seen.add(item.catalogId);
            list.push(
                toFeaturedItem(
                    item,
                    "Level Up",
                    `Owned · +${item.xp.toLocaleString()} XP`,
                    goalIds,
                ),
            );
        }

        for (const item of masterySummary.craftRightNow.slice(0, 4)) {
            if (seen.has(item.catalogId) || list.length >= 6) continue;
            seen.add(item.catalogId);
            list.push(
                toFeaturedItem(
                    item,
                    "Craft Ready",
                    `All parts ready · +${item.xp.toLocaleString()} XP`,
                    goalIds,
                ),
            );
        }

        for (const item of masterySummary.almostReady.slice(0, 4)) {
            if (seen.has(item.catalogId) || list.length >= 6) continue;
            seen.add(item.catalogId);
            const missingName = item.recipe?.missing[0]?.name ?? "1 component";
            list.push(
                toFeaturedItem(
                    item,
                    "1 Piece Left",
                    `Needs ${missingName}`,
                    goalIds,
                ),
            );
        }

        return list;
    }, [goalIds, masterySummary.almostReady, masterySummary.craftRightNow, masterySummary.levelUpNow]);

    const isSampleMasteryPreview = featuredItems.length === 0;
    const resolvedFeaturedItems = useMemo(
        () => (featuredItems.length > 0 ? featuredItems : buildSamplePreviewItems(goalIds)),
        [featuredItems, goalIds],
    );

    const mergedPrereqs = useMemo(
        () =>
            deriveCompletedMap(
                storeSlice.completedPrereqs,
                storeSlice.syndicates,
                storeSlice.masteryRank,
                storeSlice.nodeCompleted,
                storeSlice.railjackIntrinsics,
                storeSlice.inventoryCounts,
            ),
        [
            storeSlice.completedPrereqs,
            storeSlice.inventoryCounts,
            storeSlice.masteryRank,
            storeSlice.nodeCompleted,
            storeSlice.railjackIntrinsics,
            storeSlice.syndicates,
        ],
    );

    const progressionSteps = useMemo(() => {
        try {
            const syndicateRankById = Object.fromEntries(
                storeSlice.syndicates.map((syndicate) => [syndicate.id, syndicate.rank]),
            );
            return (
                buildProgressionPlan(mergedPrereqs, {
                    masteryRank: storeSlice.masteryRank,
                    nodeCompletedMap: storeSlice.nodeCompleted,
                    inventoryCounts: storeSlice.inventoryCounts,
                    railjackIntrinsics: storeSlice.railjackIntrinsics,
                    syndicateRankById,
                }).steps ?? []
            ).filter((step) => step.id !== "planner_error_no_steps");
        } catch {
            return [];
        }
    }, [
        mergedPrereqs,
        storeSlice.inventoryCounts,
        storeSlice.masteryRank,
        storeSlice.nodeCompleted,
        storeSlice.railjackIntrinsics,
        storeSlice.syndicates,
    ]);

    const actionableSteps = useMemo(
        () => progressionSteps.filter((step) => !step.blocked),
        [progressionSteps],
    );

    const opportunities = useMemo(() => {
        if (!worldData) return [];
        const raw = buildLiveOpportunities({
            snapshot: { data: worldData, fetchedAt, isLoading, isRefreshing, error },
            now,
            goals: storeSlice.goals,
            inventory: storeSlice.inventory,
            completedPrereqs: storeSlice.completedPrereqs,
            starChartCompletedNodes: storeSlice.nodeCompleted,
            spoilerProtectionEnabled: spoilerProtection,
            masteryRank: storeSlice.masteryRank,
        });
        const hiddenCategories = new Set(storeSlice.hiddenWorldStateCategories);
        const doneInvasions = new Set(storeSlice.doneInvasions);
        const doneActivities = new Set(storeSlice.doneWorldStateActivityInstances);
        const doneEvents = new Set(storeSlice.doneEventInstances);
        const doneAlertIds = new Set(
            activitySummary.alerts
                .filter((alert) => {
                    const key = alertCompletionKey(alert);
                    return Boolean(key && doneActivities.has(key));
                })
                .map((alert) => alert.id),
        );
        const doneEventIds = new Set(
            activitySummary.events
                .filter((event) => {
                    const key = eventCompletionKey(event);
                    return Boolean(key && doneEvents.has(key));
                })
                .map((event) => event.id),
        );
        return raw.filter((opp) => {
            if (opp.id.startsWith("invasion:")) {
                return !hiddenCategories.has("invasions") && !doneInvasions.has(opp.id.slice("invasion:".length));
            }
            if (opp.id.startsWith("alert:")) {
                return !hiddenCategories.has("alerts") && !doneAlertIds.has(opp.id.slice("alert:".length));
            }
            if (opp.id.startsWith("event:")) {
                return !hiddenCategories.has("events") && !doneEventIds.has(opp.id.slice("event:".length));
            }
            if (opp.id.startsWith("baro:") && hiddenCategories.has("baro")) return false;
            if (opp.id.startsWith("varzia:") && hiddenCategories.has("varzia")) return false;
            return true;
        });
    }, [
        activitySummary.alerts,
        activitySummary.events,
        error,
        fetchedAt,
        isLoading,
        isRefreshing,
        now,
        spoilerProtection,
        storeSlice.completedPrereqs,
        storeSlice.doneEventInstances,
        storeSlice.doneInvasions,
        storeSlice.doneWorldStateActivityInstances,
        storeSlice.goals,
        storeSlice.hiddenWorldStateCategories,
        storeSlice.inventory,
        storeSlice.masteryRank,
        storeSlice.nodeCompleted,
        worldData,
    ]);

    const circuit = useMemo<DashboardCircuitHighlight>(() => {
        const groups = worldData?.duviriCycle?.choices ?? [];
        const normal =
            groups.find(
                (g) =>
                    g.category === "normal" ||
                    g.categoryKey?.toLowerCase().includes("normal"),
            )?.choices ?? [];
        const hard =
            groups.find(
                (g) =>
                    g.category === "hard" ||
                    g.categoryKey?.toLowerCase().includes("hard"),
            )?.choices ?? [];
        return {
            normalChoices: normal.slice(0, 3),
            hardChoices: hard.slice(0, 5),
        };
    }, [worldData]);

    const baroStatus = useMemo(() => getBaroStatus(new Date(now), worldData), [now, worldData]);

    const resets = useMemo(() => {
        const nowDate = new Date(now);
        const nextResets = getNextResets(nowDate);
        const synced = syncResets(loadResetState(), nowDate);
        const eligible = getEligibleTasks(mergedPrereqs, storeSlice.syndicates, worldData);
        const dailyTasks = eligible.filter((task) => task.bucket === "primary_daily");
        const weeklyTasks = eligible.filter((task) => task.bucket === "weekly_monday");

        return {
            dailyCountdown: fmtMs(nextResets.primary_daily.getTime() - now),
            eightHourCountdown: fmtMs(nextResets.eight_hour.getTime() - now),
            sortieCountdown: fmtMs(nextResets.secondary_daily.getTime() - now),
            weeklyCountdown: fmtMs(nextResets.weekly_monday.getTime() - now),
            dailyTasksDone: getCompletedTaskCount(
                dailyTasks,
                synced.completedPrimaryDailyTaskIds,
                synced.netracellRuns,
            ),
            dailyTasksTotal: dailyTasks.length,
            weeklyTasksDone: getCompletedTaskCount(
                weeklyTasks,
                synced.completedWeeklyMondayTaskIds,
                synced.netracellRuns,
            ),
            weeklyTasksTotal: weeklyTasks.length,
        };
    }, [mergedPrereqs, now, storeSlice.syndicates, worldData]);

    const allowances = useMemo(
        () => getDailyAllowanceProgress(storeSlice.accountObservations, storeSlice.masteryRank, new Date(now)),
        [now, storeSlice.accountObservations, storeSlice.masteryRank],
    );

    const todayYmd = toYMD(new Date(now));
    const todayTasks = useMemo(
        () => (storeSlice.dailyTasks ?? []).filter((task) => task.dateYmd === todayYmd),
        [storeSlice.dailyTasks, todayYmd],
    );
    const completedTodayCount = useMemo(
        () => todayTasks.filter((task) => task.isDone).length,
        [todayTasks],
    );

    const hasOwnedItems = useMemo(
        () => Object.values(storeSlice.inventoryCounts).some((count) => Number(count) > 0),
        [storeSlice.inventoryCounts],
    );
    const hasImportedProfile = Boolean(storeSlice.accountObservations) || storeSlice.masteryRank != null || hasOwnedItems;
    const isNewPlayer =
        storeSlice.masteryRank == null &&
        storeSlice.syndicates.length === 0 &&
        Object.keys(storeSlice.completedPrereqs).length === 0;

    const addTask = useCallback(
        (label: string) => {
            const trimmed = label.trim();
            if (!trimmed) return;
            upsertDailyTask(todayYmd, trimmed);
        },
        [todayYmd, upsertDailyTask],
    );

    const inspectCatalogItem = useCallback((catalogId: string) => {
        if (catalogId.startsWith("preview:")) {
            setActivePage("mastery");
            return;
        }
        window.location.hash = buildSearchDetailHash({ kind: "item", id: catalogId });
    }, [setActivePage]);

    const pinGoal = useCallback(
        (catalogId: string) => {
            if (catalogId.startsWith("preview:")) {
                setActivePage("goals");
                return;
            }
            addGoalCatalog(catalogId, 1, "item");
        },
        [addGoalCatalog, setActivePage],
    );

    const completePrereq = useCallback(
        (prereqId: string) => {
            setPrereqCompleted(prereqId, true);
        },
        [setPrereqCompleted],
    );

    const refreshWorldState = useCallback(() => {
        void fetchWorldState(true).catch(() => {});
    }, []);

    const effectiveMr = masterySummary.mastery.effectiveMr;
    const masteryRankLabel =
        storeSlice.masteryRank == null && masterySummary.mastery.totalXp === 0
            ? "Unranked"
            : masterySummary.masteryRankLabel;
    const progressPercent = Math.round(masterySummary.mastery.progressFraction * 100);
    const xpRemainingToNextRank = masterySummary.mastery.xpRemainingToNextRank;
    const isMaxRank = masterySummary.mastery.isMaxRank;
    const totalXp = masterySummary.mastery.totalXp;
    const activeGoalCount = activeGoals.length;
    const dailyStandingCap = 16_000 + 500 * effectiveMr;

    return useMemo(
        () => ({
            now,
            isNewPlayer,
            hasImportedProfile,
            masteryRankLabel,
            effectiveMr,
            progressPercent,
            xpRemainingToNextRank,
            isMaxRank,
            totalXp,
            masterySummary,
            featuredItems: resolvedFeaturedItems,
            isSampleMasteryPreview,
            progressionSteps,
            actionableSteps,
            activeGoalCount,
            activeGoals,
            goalIds,
            opportunities,
            worldActivityCount: activitySummary.remainingTotal,
            worldData,
            worldFetchedAt: fetchedAt,
            worldLoading: isLoading,
            worldRefreshing: isRefreshing,
            worldError: error,
            visibleAlerts: activitySummary.alerts,
            visibleEvents: activitySummary.events,
            visibleInvasions: activitySummary.invasions,
            visibleNightwave: activitySummary.nightwave,
            doneWorldStateActivityInstances: storeSlice.doneWorldStateActivityInstances,
            doneInvasions: storeSlice.doneInvasions,
            doneNightwaveChallenges: storeSlice.doneNightwaveChallenges,
            doneEventInstances: storeSlice.doneEventInstances,
            toggleInvasionDone,
            toggleNightwaveChallengeDone,
            toggleEventInstanceDone,
            circuit,
            baroStatus,
            resets,
            dailyStandingCap,
            allowances,
            todayTasks,
            completedTodayCount,
            navigateTo: setActivePage,
            inspectCatalogItem,
            addTask,
            toggleTask: toggleDailyTask,
            deleteTask: deleteDailyTask,
            completePrereq,
            pinGoal,
            refreshWorldState,
        }),
        [
            now,
            isNewPlayer,
            hasImportedProfile,
            masteryRankLabel,
            effectiveMr,
            progressPercent,
            xpRemainingToNextRank,
            isMaxRank,
            totalXp,
            masterySummary,
            resolvedFeaturedItems,
            isSampleMasteryPreview,
            progressionSteps,
            actionableSteps,
            activeGoalCount,
            activeGoals,
            goalIds,
            opportunities,
            activitySummary.remainingTotal,
            activitySummary.alerts,
            activitySummary.events,
            activitySummary.invasions,
            activitySummary.nightwave,
            worldData,
            fetchedAt,
            isLoading,
            isRefreshing,
            error,
            storeSlice.doneWorldStateActivityInstances,
            storeSlice.doneInvasions,
            storeSlice.doneNightwaveChallenges,
            storeSlice.doneEventInstances,
            toggleInvasionDone,
            toggleNightwaveChallengeDone,
            toggleEventInstanceDone,
            circuit,
            baroStatus,
            resets,
            dailyStandingCap,
            allowances,
            todayTasks,
            completedTodayCount,
            setActivePage,
            inspectCatalogItem,
            addTask,
            toggleDailyTask,
            deleteDailyTask,
            completePrereq,
            pinGoal,
            refreshWorldState,
        ],
    );
}
