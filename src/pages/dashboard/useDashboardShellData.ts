import { useCallback, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { PREREQ_REGISTRY } from "../../catalog/prereqs/prereqRegistry";
import {
    fmtMs,
    getBaroStatus,
    getCompletedTaskCount,
    getEligibleTasks,
    getNextResets,
    loadState as loadResetState,
    syncResets,
} from "../../components/resetTracker/resetTrackerTime";
import { getDailyAllowanceProgress } from "../../domain/account/dailyAllowances";
import { computeIntrinsicsMasteryXp, computeMasteryResult, formatMasteryRankLabel } from "../../domain/logic/masteryEngine";
import type { MasteryPlannerSummary } from "../../domain/logic/masteryPlanner";
import type { ProgressionStep } from "../../domain/logic/plannerEngine";
import { deriveCompletedMap, isAutoTrackedPrereq } from "../../domain/logic/syndicatePrereqs";
import { computeUnlockGraphSnapshot, describeUnlockNodeMissingLabels } from "../../domain/logic/unlockGraph";
import { buildSearchDetailHash } from "../../domain/search/searchDetailHash";
import { toYMD } from "../../domain/ymd";
import { useVisibleWorldActivitySummary } from "../../lib/useVisibleWorldActivitySummary";
import { useWorldStateNow, useWorldStateSnapshot } from "../../lib/useWorldStateData";
import { fetchWorldState } from "../../lib/worldStateCache";
import { useTrackerStore } from "../../store/store";
import type { DashboardCircuitHighlight, DashboardData, DashboardFeaturedItem, DashboardGoalSummary } from "./useDashboardData";

const EMPTY_COMPLETED: Record<string, boolean> = {};
const EMPTY_NODES: Record<string, boolean> = {};
const EMPTY_GOALS: never[] = [];
const EMPTY_TASKS: never[] = [];
const EMPTY_SYNDICATES: never[] = [];
const EMPTY_COUNTS: Record<string, number> = {};
const EMPTY_XP_BY_ITEM: Record<string, number> = {};
const EMPTY_INTRINSICS: Record<string, number> = {};
const EMPTY_DONE_INSTANCES: string[] = [];

const KNOWN_INTERNAL_GOAL_LABELS: Readonly<Record<string, string>> = {
    Anti: "Nova",
    AntiMatter: "Nova",
    Alchemist: "Lavos",
    Ninja: "Ash",
    Berserker: "Valkyr",
    Paladin: "Oberon",
    Pirate: "Hydroid",
    Harlequin: "Mirage",
    Magician: "Limbo",
    Cowgirl: "Mesa",
    Dragon: "Chroma",
    YinYang: "Equinox",
    Brawler: "Atlas",
    MonkeyKing: "Wukong",
    Ranger: "Ivara",
    Sandman: "Inaros",
    Fairy: "Titania",
    Infestation: "Nidus",
    Bard: "Octavia",
    Priest: "Harrow",
    Glass: "Gara",
    Wraith: "Sevagoth",
    Werewolf: "Voruna",
    Hoplite: "Styanax",
    Geode: "Citrine",
    PaxDuviricus: "Kullervo",
    ConcreteFrame: "Qorvex",
    Pagemaster: "Dante",
    BrokenFrame: "Xaku",
    Odalisk: "Protea",
    Runner: "Gauss",
    Devourer: "Grendel",
    IronFrame: "Hildryn",
    Pacifist: "Baruuk",
    DemonFrame: "Uriel",
};

const SHELL_PREVIEW_ITEMS: ReadonlyArray<Omit<DashboardFeaturedItem, "isGoalPinned"> & { catalogId: string }> = [
    {
        catalogId: "items:/Lotus/Powersuits/Volt/VoltPrime",
        name: "Volt Prime",
        category: "Warframes",
        xp: 6000,
        masteryReq: 0,
        statusLabel: "Preview",
        detailText: "Sample preview · 6,000 MR XP",
        isPreview: true,
    },
    {
        catalogId: "items:/Lotus/Weapons/Sentients/SentBow/SentBowWeapon",
        name: "Nataruk",
        category: "Primary",
        xp: 3000,
        masteryReq: 0,
        statusLabel: "Preview",
        detailText: "Sample preview · New War reward",
        isPreview: true,
    },
    {
        catalogId: "items:/Lotus/Weapons/Tenno/Zariman/Pistols/HeavyPistol/ZarimanHeavyPistol",
        name: "Laetum",
        category: "Secondary",
        xp: 3000,
        masteryReq: 14,
        statusLabel: "Preview",
        detailText: "Sample preview · Zariman Incarnon",
        isPreview: true,
    },
    {
        catalogId: "items:/Lotus/Weapons/Tenno/Melee/Glaives/LightGlaive/PrimeLightGlaiveWeapon",
        name: "Glaive Prime",
        category: "Melee",
        xp: 3000,
        masteryReq: 10,
        statusLabel: "Preview",
        detailText: "Sample preview · Prime Resurgence",
        isPreview: true,
    },
];

function humanizeGoalCatalogId(catalogId: string): string {
    const clean = catalogId.replace(/^[a-z]+:/i, "");
    const tail = clean.split("/").filter(Boolean).pop() ?? clean;
    if (KNOWN_INTERNAL_GOAL_LABELS[tail]) {
        return KNOWN_INTERNAL_GOAL_LABELS[tail]!;
    }
    return tail
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/_/g, " ")
        .trim() || "Pinned Goal";
}

function getOwnedGoalCountFast(catalogId: string, counts: Record<string, number>): number {
    const rawPath = catalogId.replace(/^[a-z]+:/i, "");
    const raw = counts[catalogId] ?? counts[rawPath] ?? 0;
    return Number.isFinite(raw) ? Math.max(0, Math.floor(Number(raw))) : 0;
}

export function useDashboardShellData(): DashboardData {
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
            inventoryCounts: s.state.inventory?.counts ?? EMPTY_COUNTS,
            railjackIntrinsics: s.state.intrinsics?.railjack ?? EMPTY_INTRINSICS,
            duviriIntrinsics: s.state.intrinsics?.duviri ?? EMPTY_INTRINSICS,
            masteredMap: s.state.mastery?.mastered ?? EMPTY_COMPLETED,
            accountObservations: s.state.accountObservations,
            doneWorldStateActivityInstances:
                s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_DONE_INSTANCES,
            doneInvasions: s.state.worldState?.doneInvasions ?? EMPTY_DONE_INSTANCES,
            doneNightwaveChallenges: s.state.worldState?.doneNightwaveChallenges ?? EMPTY_DONE_INSTANCES,
            doneEventInstances: s.state.worldState?.doneEventInstances ?? EMPTY_DONE_INSTANCES,
        })),
    );

    const { data: worldData, fetchedAt, isLoading, isRefreshing, error } = useWorldStateSnapshot();
    const now = useWorldStateNow(60_000);
    const activitySummary = useVisibleWorldActivitySummary(worldData, now);

    const mastery = useMemo(
        () =>
            computeMasteryResult({
                // Imported item XP is affinity. The hydrated planner converts it using per-item rank data.
                xpByItem: EMPTY_XP_BY_ITEM,
                masteryRank: storeSlice.masteryRank,
                breakdown: {
                    equipment: 0,
                    starChartNormal: 0,
                    starChartSteelPath: 0,
                    ...computeIntrinsicsMasteryXp(storeSlice.railjackIntrinsics, storeSlice.duviriIntrinsics),
                },
            }),
        [storeSlice.masteryRank, storeSlice.railjackIntrinsics, storeSlice.duviriIntrinsics],
    );

    const effectiveMr = mastery.effectiveMr;
    const masteryRankLabel =
        storeSlice.masteryRank == null && mastery.totalXp === 0
            ? "Unranked"
            : formatMasteryRankLabel(effectiveMr);
    const progressPercent = Math.round(mastery.progressFraction * 100);

    const ownedUnmasteredFastCount = useMemo(() => {
        let total = 0;
        for (const [key, qty] of Object.entries(storeSlice.inventoryCounts)) {
            if (!(Number(qty) > 0)) continue;
            if (!key.includes("/Powersuits/") && !key.includes("/Weapons/")) continue;
            const rawPath = key.replace(/^[a-z]+:/i, "");
            if (!storeSlice.masteredMap[key] && !storeSlice.masteredMap[`items:${rawPath}`] && !storeSlice.masteredMap[rawPath]) {
                total += 1;
            }
        }
        return total;
    }, [storeSlice.inventoryCounts, storeSlice.masteredMap]);

    const masterySummary = useMemo<MasteryPlannerSummary>(
        () => ({
            mastery,
            masteryRankLabel,
            categories: [],
            allUnmastered: [],
            levelUpNow: [],
            craftRightNow: [],
            almostReady: [],
            ownedUnmasteredCount: ownedUnmasteredFastCount,
            craftRightNowCount: 0,
        }),
        [mastery, masteryRankLabel, ownedUnmasteredFastCount],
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
            .sort((a, b) => b.explicitPriority - a.explicitPriority || a.orderIndex - b.orderIndex)
            .map(({ goal }) => {
                const rawGoal = goal as unknown as Record<string, unknown>;
                const explicitName =
                    (typeof rawGoal.name === "string" && rawGoal.name.trim()) ||
                    (typeof rawGoal.displayName === "string" && rawGoal.displayName.trim()) ||
                    (typeof rawGoal.itemName === "string" && rawGoal.itemName.trim()) ||
                    "";
                const targetQty = Math.max(1, Number(goal.qty) || 1);
                const ownedQty = getOwnedGoalCountFast(goal.catalogId, storeSlice.inventoryCounts);
                return {
                    id: goal.id,
                    catalogId: goal.catalogId,
                    name: explicitName || humanizeGoalCatalogId(goal.catalogId),
                    targetQty,
                    ownedQty,
                    remainingQty: Math.max(0, targetQty - ownedQty),
                };
            });
    }, [storeSlice.goals, storeSlice.inventoryCounts]);

    const goalIds = useMemo(() => new Set(activeGoals.map((goal) => goal.catalogId)), [activeGoals]);

    const featuredItems = useMemo<DashboardFeaturedItem[]>(
        () =>
            SHELL_PREVIEW_ITEMS.map((item) => ({
                ...item,
                isGoalPinned: goalIds.has(item.catalogId),
            })),
        [goalIds],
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

    const progressionSteps = useMemo<ProgressionStep[]>(() => {
        try {
            const syndicateRankById = Object.fromEntries(
                storeSlice.syndicates.map((syndicate) => [syndicate.id, syndicate.rank]),
            );
            const snap = computeUnlockGraphSnapshot(mergedPrereqs, PREREQ_REGISTRY, {
                masteryRank: storeSlice.masteryRank,
                nodeCompletedMap: storeSlice.nodeCompleted,
                inventoryCounts: storeSlice.inventoryCounts,
                railjackIntrinsics: storeSlice.railjackIntrinsics,
                syndicateRankById,
            });
            const candidates = [...snap.actionable, ...snap.blocked.slice(0, 6)];
            return candidates
                .filter((node) => !isAutoTrackedPrereq(node.id))
                .slice(0, 12)
                .map((node) => {
                    const def = snap.index[node.id];
                    const missingLabels = describeUnlockNodeMissingLabels(node, snap.index);
                    return {
                        id: `prereq:${node.id}`,
                        prereqId: node.id,
                        title: def?.label ?? String(node.id),
                        description: def?.description ?? "Complete this unlock to advance your Origin System progression.",
                        blocked: !node.unlocked,
                        missingPrereqs: node.missing,
                        missingLabels,
                        tags: [def?.category ?? "Progression"],
                    };
                });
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

    const circuit = useMemo<DashboardCircuitHighlight>(() => {
        const groups = worldData?.duviriCycle?.choices ?? [];
        const normal =
            groups.find((g) => g.category === "normal" || g.categoryKey?.toLowerCase().includes("normal"))
                ?.choices ?? [];
        const hard =
            groups.find((g) => g.category === "hard" || g.categoryKey?.toLowerCase().includes("hard"))
                ?.choices ?? [];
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
    const hasImportedProfile =
        Boolean(storeSlice.accountObservations) || storeSlice.masteryRank != null || hasOwnedItems;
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

    const inspectCatalogItem = useCallback(
        (catalogId: string) => {
            if (catalogId.startsWith("preview:")) {
                setActivePage("mastery");
                return;
            }
            window.location.hash = buildSearchDetailHash({ kind: "item", id: catalogId });
        },
        [setActivePage],
    );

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
            xpRemainingToNextRank: mastery.xpRemainingToNextRank,
            isMaxRank: mastery.isMaxRank,
            totalXp: mastery.totalXp,
            masterySummary,
            featuredItems,
            isSampleMasteryPreview: true,
            progressionSteps,
            actionableSteps,
            activeGoalCount,
            activeGoals,
            goalIds,
            opportunities: [],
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
            mastery.xpRemainingToNextRank,
            mastery.isMaxRank,
            mastery.totalXp,
            masterySummary,
            featuredItems,
            progressionSteps,
            actionableSteps,
            activeGoalCount,
            activeGoals,
            goalIds,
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
