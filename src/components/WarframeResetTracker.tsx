// ===== FILE: src/components/WarframeResetTracker.tsx =====
//
// Self-contained reset tracker. Persists via localStorage key "wfpt:resetChecklist".
// The checklist remains local for ordinary reset tasks; World State-backed task
// completions are shared with the profile store so the World State page stays in sync.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTrackerStore } from "../store/store";
import type { SyndicateId } from "../domain/ids/syndicateIds";
import {
    archonHuntCompletionKey,
    arbitrationCompletionKey,
    descendiaCompletionKey,
    fetchWorldState,
    getDescendiaRotationToken,
    isWorldStateEntryActive,
    sortieCompletionKey,
} from "../lib/worldStateCache";
import { useWorldStateData } from "../lib/useWorldStateData";
import { WorkspacePanel, WorkspaceSegmented, WorkspaceSegmentedButton } from "./workspace/WorkspaceChrome";
import DailyAllowanceSummary from "./account/DailyAllowanceSummary";
import {
    BUCKET_LABEL,
    COMPLETED_KEY,
    EMPTY_WORLD_STATE_ACTIVITY_INSTANCES,
    NETRACELLS_TASK_ID,
    RELAY_FACTION_IDS,
    TEMPORAL_ARCHIMEDEA_TASK_ID,
    type Bucket,
    type CalendarScale,
    type RCState,
    type TaskDef,
    type TaskRenderState,
    type TimeMode,
    type TrackerLayoutMode,
} from "./resetTracker/resetTrackerData";
import {
    addUtcDays,
    applyDailyAllowanceAutoChecks,
    buildCalendarTaskEvents,
    calendarRange,
    dynamicTaskInstanceKey,
    fmtMs,
    getBaroStatus,
    getCalendarTaskState,
    getCompletedTaskCount,
    getCurrentKeys,
    getDailyAllowanceStatusByTask,
    getEligibleTasks,
    getNextResets,
    getRotationNextReset,
    isTemporalArchimedeaAutoBlocked,
    loadState,
    saveState,
    syncResets,
    togglePrimaryDailyTaskWithAllowance,
    urgTier,
} from "./resetTracker/resetTrackerTime";
import { buildWorldStateHints } from "./resetTracker/resetTrackerWorldStateHints";
import { ConclavePanel, CustomizePanel, TaskPanel } from "./resetTracker/resetTrackerPanels";
import {
    CalendarAgenda,
    CalendarDetailModal,
} from "./resetTracker/resetTrackerCalendar";

type ScopeFilter = "all" | "daily" | "weekly" | "rotations";

const LEFT_BOARD_BUCKETS: Bucket[] = ["primary_daily", "secondary_daily", "eight_hour"];
const RIGHT_BOARD_BUCKETS: Bucket[] = ["weekly_monday", "rotation", "four_day", "conclave"];

const SCOPE_OPTIONS: Array<{ id: ScopeFilter; label: string }> = [
    { id: "all", label: "All" },
    { id: "daily", label: "Daily" },
    { id: "weekly", label: "Weekly" },
    { id: "rotations", label: "Rotations" },
];

function bucketMatchesScope(bucket: Bucket, scope: ScopeFilter): boolean {
    if (scope === "all") return true;
    if (scope === "daily") return bucket === "primary_daily" || bucket === "secondary_daily" || bucket === "eight_hour";
    if (scope === "weekly") return bucket === "weekly_monday" || bucket === "four_day" || bucket === "conclave";
    return bucket === "rotation";
}

// ─── Main component ─────────────────────────────────────────────────────────────

export default function WarframeResetTracker() {
    const completedPrereqs = useTrackerStore((s) => s.state.prereqs.completed);
    const syndicates = useTrackerStore((s) => s.state.syndicates);
    const accountObservations = useTrackerStore((s) => s.state.accountObservations);
    const setNightwaveChallengesDone = useTrackerStore((s) => s.setNightwaveChallengesDone);
    const doneWorldStateActivityInstances = useTrackerStore((s) => s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_WORLD_STATE_ACTIVITY_INSTANCES);
    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);

    const [rc, setRc] = useState<RCState>(() => loadState());
    const [now, setNow] = useState(() => new Date());
    const [showHelp, setHelp] = useState(false);
    const [showCustomize, setCustomize] = useState(false);
    const [scope, setScope] = useState<ScopeFilter>("all");
    const [hideCompleted, setHideCompleted] = useState(false);
    const [showAllDetails, setShowAllDetails] = useState(false);
    const [layoutMode, setLayoutMode] = useState<TrackerLayoutMode>("tracker");
    const [calendarScale, setCalendarScale] = useState<CalendarScale>("week");
    const [calendarAnchor, setCalendarAnchor] = useState(() => new Date());
    const [selectedCalendarEventId, setSelectedCalendarEventId] = useState<string | null>(null);
    const wsData = useWorldStateData();

    useEffect(() => {
        saveState(rc);
    }, [rc]);

    // Re-read state if an external write (e.g. profile import) updates localStorage
    useEffect(() => {
        const handler = () => setRc(() => syncResets(loadState(), new Date()));
        window.addEventListener("wfpt:resetChecklist:external-update", handler);
        return () => window.removeEventListener("wfpt:resetChecklist:external-update", handler);
    }, []);

    // Migrate existing Reset Tracker checks for these world-state-backed tasks
    // into the shared profile state once their current rotation is known.
    useEffect(() => {
        const legacy: Array<{ key: string | null; id: string; bucket: Bucket }> = [
            {
                key: wsData?.sortie && isWorldStateEntryActive(wsData.sortie, now.getTime()) ? sortieCompletionKey(wsData.sortie) : null,
                id: "sortie_set",
                bucket: "secondary_daily",
            },
            {
                key: wsData?.archonHunt && isWorldStateEntryActive(wsData.archonHunt, now.getTime()) ? archonHuntCompletionKey(wsData.archonHunt) : null,
                id: "archon_hunt",
                bucket: "weekly_monday",
            },
            {
                key:
                    wsData?.descendiaRotation &&
                    (!wsData.descendiaRotation.expiry || isWorldStateEntryActive({ expiry: wsData.descendiaRotation.expiry }, now.getTime()))
                        ? descendiaCompletionKey(getDescendiaRotationToken(wsData.descendiaRotation), "normal", "full")
                        : null,
                id: "the_descendia_normal",
                bucket: "weekly_monday",
            },
            {
                key:
                    wsData?.descendiaRotation &&
                    (!wsData.descendiaRotation.expiry || isWorldStateEntryActive({ expiry: wsData.descendiaRotation.expiry }, now.getTime()))
                        ? descendiaCompletionKey(getDescendiaRotationToken(wsData.descendiaRotation), "sp", "full")
                        : null,
                id: "the_descendia_sp",
                bucket: "weekly_monday",
            },
            {
                key: wsData?.arbitration && isWorldStateEntryActive(wsData.arbitration, now.getTime()) ? arbitrationCompletionKey(wsData.arbitration) : null,
                id: "arbitration",
                bucket: "rotation",
            },
        ];
        const currentResetKeys = getCurrentKeys(now);
        const migrated = legacy.filter(({ key, id, bucket }) => {
            if (!key) return false;
            if (bucket === "secondary_daily") {
                return rc.secondaryDailyResetKey === currentResetKeys.secondary_daily && rc.completedSecondaryDailyTaskIds.includes(id);
            }
            if (bucket === "weekly_monday") {
                return rc.weeklyMondayResetKey === currentResetKeys.weekly_monday && rc.completedWeeklyMondayTaskIds.includes(id);
            }
            return dynamicTaskInstanceKey(id, wsData) != null && rc.completedRotationTaskInstanceKeys[id] === dynamicTaskInstanceKey(id, wsData);
        });
        if (migrated.length === 0) return;

        const migratedIds = new Set(migrated.map(({ id }) => id));
        for (const { key } of migrated) {
            if (key) setWorldStateActivityInstanceDone(key, true);
        }
        queueMicrotask(() => setRc((prev) => ({
            ...prev,
            completedSecondaryDailyTaskIds: migratedIds.has("sortie_set")
                ? prev.completedSecondaryDailyTaskIds.filter((id) => id !== "sortie_set")
                : prev.completedSecondaryDailyTaskIds,
            completedWeeklyMondayTaskIds: prev.completedWeeklyMondayTaskIds.filter(
                (id) =>
                    !(
                        (id === "archon_hunt" && migratedIds.has("archon_hunt")) ||
                        (id === "the_descendia_normal" && migratedIds.has("the_descendia_normal")) ||
                        (id === "the_descendia_sp" && migratedIds.has("the_descendia_sp"))
                    ),
            ),
            completedRotationTaskInstanceKeys: Object.fromEntries(
                Object.entries(prev.completedRotationTaskInstanceKeys).filter(([id]) => id !== "arbitration" || !migratedIds.has("arbitration"))
            ),
        })));
    }, [wsData, now, rc, setWorldStateActivityInstanceDone]);

    const lastResetKeysRef = useRef("");
    useEffect(() => {
        const tick = () => {
            const n = new Date();
            setNow(n);
            setRc((p) => syncResets(p, n));

            // Re-fetch world state whenever a tracked reset boundary is crossed
            const keys = getCurrentKeys(n);
            const keysStr = `${keys.primary_daily}|${keys.eight_hour}|${keys.secondary_daily}|${keys.weekly_monday}`;
            if (lastResetKeysRef.current && lastResetKeysRef.current !== keysStr) {
                void fetchWorldState(true).catch(() => {});
            }
            lastResetKeysRef.current = keysStr;
        };
        tick();
        const id = setInterval(() => {
            if (typeof document !== "undefined" && document.activeElement?.tagName === "INPUT") return;
            tick();
        }, 60_000);
        return () => clearInterval(id);
    }, []);

    const nextResets = useMemo(() => getNextResets(now), [now]);
    const baro = useMemo(() => getBaroStatus(now, wsData), [now, wsData]);

    const dailyAllowanceStatusByTask = useMemo(
        () => getDailyAllowanceStatusByTask(accountObservations, now),
        [accountObservations, now],
    );

    useEffect(() => {
        queueMicrotask(() => setRc((prev) => applyDailyAllowanceAutoChecks(prev, dailyAllowanceStatusByTask, now)));
    }, [dailyAllowanceStatusByTask, now]);

    const completedIds = useMemo((): Record<Exclude<Bucket, "conclave">, string[]> & { conclave_daily: string[]; conclave_weekly: string[] } => {
        const keys = getCurrentKeys(now);
        const get = (rk: keyof RCState, ck: keyof RCState, key: string) => rc[rk] === key ? (rc[ck] as string[]) : [];
        const activeSortieKey = wsData?.sortie && isWorldStateEntryActive(wsData.sortie, now.getTime()) ? sortieCompletionKey(wsData.sortie) : null;
        const activeArchonHuntKey = wsData?.archonHunt && isWorldStateEntryActive(wsData.archonHunt, now.getTime()) ? archonHuntCompletionKey(wsData.archonHunt) : null;
        const activeDescendiaToken =
            wsData?.descendiaRotation &&
            (!wsData.descendiaRotation.expiry || isWorldStateEntryActive({ expiry: wsData.descendiaRotation.expiry }, now.getTime()))
                ? getDescendiaRotationToken(wsData.descendiaRotation)
                : null;
        const activeDescendiaNormalKey = activeDescendiaToken ? descendiaCompletionKey(activeDescendiaToken, "normal", "full") : null;
        const activeDescendiaSpKey = activeDescendiaToken ? descendiaCompletionKey(activeDescendiaToken, "sp", "full") : null;
        const secondaryDaily = get("secondaryDailyResetKey", "completedSecondaryDailyTaskIds", keys.secondary_daily);
        const weeklyMonday = get("weeklyMondayResetKey", "completedWeeklyMondayTaskIds", keys.weekly_monday);
        const syncedWeeklyMonday = new Set(weeklyMonday);
        if (activeArchonHuntKey && doneWorldStateActivityInstances.includes(activeArchonHuntKey)) {
            syncedWeeklyMonday.add("archon_hunt");
        }
        if (activeDescendiaNormalKey && doneWorldStateActivityInstances.includes(activeDescendiaNormalKey)) {
            syncedWeeklyMonday.add("the_descendia_normal");
        }
        if (activeDescendiaSpKey && doneWorldStateActivityInstances.includes(activeDescendiaSpKey)) {
            syncedWeeklyMonday.add("the_descendia_sp");
        }
        return {
            primary_daily: get("primaryDailyResetKey", "completedPrimaryDailyTaskIds", keys.primary_daily),
            eight_hour: get("eightHourResetKey", "completedEightHourTaskIds", keys.eight_hour),
            secondary_daily: activeSortieKey && doneWorldStateActivityInstances.includes(activeSortieKey)
                ? [...new Set([...secondaryDaily, "sortie_set"])]
                : secondaryDaily,
            weekly_monday: [...syncedWeeklyMonday],
            four_day: get("fourDayResetKey", "completedFourDayTaskIds", keys.four_day),
            rotation: [],
            conclave_daily: get("conclaveDailyResetKey", "completedConclaveDailyTaskIds", keys.conclave_daily),
            conclave_weekly: get("conclaveWeeklyResetKey", "completedConclaveWeeklyTaskIds", keys.conclave_weekly),
        };
    }, [rc, now, wsData, doneWorldStateActivityInstances]);

    const { inline: wsInlineHints, expandable: wsExpandableHints } = useMemo(
        () => buildWorldStateHints(wsData),
        [wsData]
    );

    const eligibleTasks = useMemo(
        () => getEligibleTasks(completedPrereqs, syndicates, wsData),
        [completedPrereqs, syndicates, wsData]
    );

    const visibleTasks = useMemo(
        () => eligibleTasks.filter((t) => !rc.hiddenTaskIds.includes(t.id)),
        [eligibleTasks, rc.hiddenTaskIds]
    );

    const anyPledged = useMemo(
        () => syndicates.some((s) => s.pledged && RELAY_FACTION_IDS.has(s.id as SyndicateId)),
        [syndicates]
    );

    const byBucket = useCallback((b: Exclude<Bucket, "conclave">) => visibleTasks.filter((t) => t.bucket === b), [visibleTasks]);
    const conclaveDaily = useMemo(() => visibleTasks.filter((t) => t.bucket === "conclave" && t.conclaveSub === "conclave_daily"), [visibleTasks]);
    const conclaveWeekly = useMemo(() => visibleTasks.filter((t) => t.bucket === "conclave" && t.conclaveSub === "conclave_weekly"), [visibleTasks]);
    const rotationTasks = useMemo(() => visibleTasks.filter((t) => t.bucket === "rotation"), [visibleTasks]);
    const rotationNextReset = useMemo(() => getRotationNextReset(wsData, rotationTasks, now), [wsData, rotationTasks, now]);
    const rotationCompletedIds = useMemo(
        () => rotationTasks
            .filter((task) => {
                if (task.id === "arbitration") {
                    const key = wsData?.arbitration && isWorldStateEntryActive(wsData.arbitration, now.getTime())
                        ? arbitrationCompletionKey(wsData.arbitration)
                        : null;
                    return !!key && doneWorldStateActivityInstances.includes(key);
                }
                const instanceKey = dynamicTaskInstanceKey(task.id, wsData);
                return !!instanceKey && rc.completedRotationTaskInstanceKeys[task.id] === instanceKey;
            })
            .map((task) => task.id),
        [rotationTasks, wsData, now, doneWorldStateActivityInstances, rc.completedRotationTaskInstanceKeys]
    );
    const calendarTaskStateById = useMemo(
        () => Object.fromEntries(
            visibleTasks.map((task) => [
                task.id,
                getCalendarTaskState(task, completedIds, rotationCompletedIds, rc.netracellRuns),
            ])
        ) as Record<string, TaskRenderState>,
        [visibleTasks, completedIds, rotationCompletedIds, rc.netracellRuns]
    );

    const msFor = useCallback((b: Bucket): number => {
        if (b === "conclave") {
            const dms = Math.max(0, nextResets.conclave_daily.getTime() - now.getTime());
            const wms = Math.max(0, nextResets.conclave_weekly.getTime() - now.getTime());
            return Math.min(dms, wms);
        }
        if (b === "rotation") {
            return Math.max(0, rotationNextReset.getTime() - now.getTime());
        }
        return Math.max(0, nextResets[b].getTime() - now.getTime());
    }, [nextResets, rotationNextReset, now]);

    const tierFor = useCallback((b: Bucket) => urgTier(msFor(b), b), [msFor]);

    const conclaveTotalTasks = conclaveDaily.length + conclaveWeekly.length;

    const isBucketVisibleInBoard = useCallback((b: Bucket): boolean => {
        if (b === "conclave") return conclaveTotalTasks > 0;
        return byBucket(b).length > 0;
    }, [byBucket, conclaveTotalTasks]);

    const boardColumns = useMemo(() => {
        const visibleInScope = [...LEFT_BOARD_BUCKETS, ...RIGHT_BOARD_BUCKETS].filter(
            (b) => bucketMatchesScope(b, scope) && isBucketVisibleInBoard(b)
        );
        if (scope === "all") {
            return {
                left: LEFT_BOARD_BUCKETS.filter((b) => isBucketVisibleInBoard(b)),
                right: RIGHT_BOARD_BUCKETS.filter((b) => isBucketVisibleInBoard(b)),
            };
        }
        if (visibleInScope.length <= 1) {
            return { left: visibleInScope, right: [] as Bucket[] };
        }
        // When filtering to Daily or Weekly, place the main window on the left and companion windows on the right
        return {
            left: [visibleInScope[0]],
            right: visibleInScope.slice(1),
        };
    }, [scope, isBucketVisibleInBoard]);

    const scopedStats = useMemo(() => {
        let total = 0;
        let completed = 0;
        let expandable = 0;
        for (const task of visibleTasks) {
            if (!bucketMatchesScope(task.bucket, scope)) continue;
            total += 1;
            if (wsExpandableHints[task.id]) expandable += 1;
            if (task.bucket === "rotation") {
                if (rotationCompletedIds.includes(task.id)) completed += 1;
            } else if (task.bucket === "conclave") {
                const subDone = task.conclaveSub === "conclave_daily" ? completedIds.conclave_daily : completedIds.conclave_weekly;
                if (subDone.includes(task.id)) completed += 1;
            } else if (getCompletedTaskCount([task], completedIds[task.bucket], rc.netracellRuns) > 0) {
                completed += 1;
            }
        }
        return { total, completed, expandable };
    }, [visibleTasks, scope, wsExpandableHints, rotationCompletedIds, completedIds, rc.netracellRuns]);

    const calendarWindow = useMemo(
        () => calendarRange(calendarAnchor, calendarScale),
        [calendarAnchor, calendarScale]
    );
    const calendarEvents = useMemo(
        () => buildCalendarTaskEvents(visibleTasks, calendarWindow.start, calendarWindow.end, wsData, now),
        [visibleTasks, calendarWindow, wsData, now]
    );
    const selectedCalendarEvent = useMemo(
        () => selectedCalendarEventId ? (calendarEvents.find((event) => event.id === selectedCalendarEventId) ?? null) : null,
        [calendarEvents, selectedCalendarEventId]
    );

    const toggleStandard = useCallback((id: string, ck: keyof RCState) => {
        setRc((prev) => {
            const list = [...(prev[ck] as string[])];
            const idx = list.indexOf(id);
            if (idx >= 0) list.splice(idx, 1);
            else list.push(id);
            return { ...prev, [ck]: list };
        });
    }, []);

    const toggle = useCallback((id: string, bucket: Bucket) => {
        // When a nightwave reset task is toggled, sync the individual challenges in the Nightwave tracker
        if (id === "nightwave_daily" || id === "nightwave_weekly" || id === "nightwave_elite") {
            const activeChallenges = wsData?.nightwave?.activeChallenges ?? [];
            const challengeIds =
                id === "nightwave_daily"  ? activeChallenges.filter((a) => a.isDaily).map((a) => a.id) :
                id === "nightwave_weekly" ? activeChallenges.filter((a) => !a.isDaily && !a.isElite).map((a) => a.id) :
                                           activeChallenges.filter((a) => a.isElite).map((a) => a.id);
            const bucket2Key = bucket === "primary_daily" ? "completedPrimaryDailyTaskIds" as const : "completedWeeklyMondayTaskIds" as const;
            // Determine direction: if task is not yet done, we're marking it done
            const markingDone = !completedIds[bucket === "primary_daily" ? "primary_daily" : "weekly_monday"].includes(id);
            if (challengeIds.length > 0) setNightwaveChallengesDone(challengeIds, markingDone);
            toggleStandard(id, bucket2Key);
            return;
        }

        if (bucket === "primary_daily") {
            setRc((prev) => togglePrimaryDailyTaskWithAllowance(prev, id, dailyAllowanceStatusByTask, now));
            return;
        }

        if (bucket === "eight_hour") {
            toggleStandard(id, "completedEightHourTaskIds");
            return;
        }

        if (bucket === "secondary_daily") {
            if (id === "sortie_set") {
                const key = wsData?.sortie && isWorldStateEntryActive(wsData.sortie, now.getTime())
                    ? sortieCompletionKey(wsData.sortie)
                    : null;
                if (key) {
                    const markingDone = !completedIds.secondary_daily.includes(id);
                    setWorldStateActivityInstanceDone(key, markingDone);
                    setRc((prev) => ({
                        ...prev,
                        completedSecondaryDailyTaskIds: prev.completedSecondaryDailyTaskIds.filter((taskId) => taskId !== id),
                    }));
                    return;
                }
            }
            toggleStandard(id, "completedSecondaryDailyTaskIds");
            return;
        }

        if (bucket === "weekly_monday") {
            if (id === "archon_hunt") {
                const key = wsData?.archonHunt && isWorldStateEntryActive(wsData.archonHunt, now.getTime())
                    ? archonHuntCompletionKey(wsData.archonHunt)
                    : null;
                if (key) {
                    const markingDone = !completedIds.weekly_monday.includes(id);
                    setWorldStateActivityInstanceDone(key, markingDone);
                    setRc((prev) => ({
                        ...prev,
                        completedWeeklyMondayTaskIds: prev.completedWeeklyMondayTaskIds.filter((taskId) => taskId !== id),
                    }));
                    return;
                }
            }
            if (id === "the_descendia_normal" || id === "the_descendia_sp") {
                const activeDescendiaToken =
                    wsData?.descendiaRotation &&
                    (!wsData.descendiaRotation.expiry || isWorldStateEntryActive({ expiry: wsData.descendiaRotation.expiry }, now.getTime()))
                        ? getDescendiaRotationToken(wsData.descendiaRotation)
                        : null;
                if (activeDescendiaToken) {
                    const difficulty = id === "the_descendia_sp" ? "sp" : "normal";
                    const key = descendiaCompletionKey(activeDescendiaToken, difficulty, "full");
                    const markingDone = !completedIds.weekly_monday.includes(id);
                    setWorldStateActivityInstanceDone(key, markingDone);
                    setRc((prev) => ({
                        ...prev,
                        completedWeeklyMondayTaskIds: prev.completedWeeklyMondayTaskIds.filter((taskId) => taskId !== id),
                    }));
                    return;
                }
            }
            if (id === TEMPORAL_ARCHIMEDEA_TASK_ID) {
                setRc((prev) => {
                    const alreadyCompleted = prev.completedWeeklyMondayTaskIds.includes(TEMPORAL_ARCHIMEDEA_TASK_ID);
                    const autoBlocked = isTemporalArchimedeaAutoBlocked(prev.netracellRuns, prev.completedWeeklyMondayTaskIds);

                    if (autoBlocked) return prev;

                    if (alreadyCompleted) {
                        return {
                            ...prev,
                            completedWeeklyMondayTaskIds: prev.completedWeeklyMondayTaskIds.filter((taskId) => taskId !== TEMPORAL_ARCHIMEDEA_TASK_ID),
                            netracellRuns: Math.max(0, prev.netracellRuns - 2),
                        };
                    }

                    return {
                        ...prev,
                        completedWeeklyMondayTaskIds: [...prev.completedWeeklyMondayTaskIds, TEMPORAL_ARCHIMEDEA_TASK_ID],
                        netracellRuns: Math.min(5, prev.netracellRuns + 2),
                    };
                });
                return;
            }

            toggleStandard(id, "completedWeeklyMondayTaskIds");
            return;
        }

        if (bucket === "four_day") {
            toggleStandard(id, "completedFourDayTaskIds");
            return;
        }

        if (bucket === "rotation") {
            if (id === "arbitration") {
                const key = wsData?.arbitration && isWorldStateEntryActive(wsData.arbitration, now.getTime())
                    ? arbitrationCompletionKey(wsData.arbitration)
                    : null;
                if (key) {
                    const markingDone = !rotationCompletedIds.includes(id);
                    setWorldStateActivityInstanceDone(key, markingDone);
                    setRc((prev) => {
                        if (!prev.completedRotationTaskInstanceKeys.arbitration) return prev;
                        const next = { ...prev.completedRotationTaskInstanceKeys };
                        delete next.arbitration;
                        return { ...prev, completedRotationTaskInstanceKeys: next };
                    });
                    return;
                }
            }
            const instanceKey = dynamicTaskInstanceKey(id, wsData);
            if (!instanceKey) return;
            setRc((prev) => {
                const next = { ...prev.completedRotationTaskInstanceKeys };
                if (next[id] === instanceKey) delete next[id];
                else next[id] = instanceKey;
                return { ...prev, completedRotationTaskInstanceKeys: next };
            });
        }
    }, [toggleStandard, wsData, now, completedIds, rotationCompletedIds, setWorldStateActivityInstanceDone, setNightwaveChallengesDone, dailyAllowanceStatusByTask]);

    const clearBucket = useCallback((ck: keyof RCState) => {
        setRc((p) => ({ ...p, [ck]: [] }));
        if (ck === "completedSecondaryDailyTaskIds" && wsData?.sortie && isWorldStateEntryActive(wsData.sortie, now.getTime())) {
            const key = sortieCompletionKey(wsData.sortie);
            if (key) setWorldStateActivityInstanceDone(key, false);
        }
    }, [wsData, now, setWorldStateActivityInstanceDone]);

    const clearWeeklyMonday = useCallback(() => {
        setRc((p) => ({
            ...p,
            completedWeeklyMondayTaskIds: [],
            netracellRuns: 0,
        }));
        if (wsData?.archonHunt && isWorldStateEntryActive(wsData.archonHunt, now.getTime())) {
            const key = archonHuntCompletionKey(wsData.archonHunt);
            if (key) setWorldStateActivityInstanceDone(key, false);
        }
        if (
            wsData?.descendiaRotation &&
            (!wsData.descendiaRotation.expiry || isWorldStateEntryActive({ expiry: wsData.descendiaRotation.expiry }, now.getTime()))
        ) {
            const token = getDescendiaRotationToken(wsData.descendiaRotation);
            setWorldStateActivityInstanceDone(descendiaCompletionKey(token, "normal", "full"), false);
            setWorldStateActivityInstanceDone(descendiaCompletionKey(token, "sp", "full"), false);
        }
    }, [wsData, now, setWorldStateActivityInstanceDone]);

    const clearRotation = useCallback(() => {
        setRc((p) => ({ ...p, completedRotationTaskInstanceKeys: {} }));
        if (wsData?.arbitration && isWorldStateEntryActive(wsData.arbitration, now.getTime())) {
            const key = arbitrationCompletionKey(wsData.arbitration);
            if (key) setWorldStateActivityInstanceDone(key, false);
        }
    }, [wsData, now, setWorldStateActivityInstanceDone]);

    const clearConclaveAll = useCallback(() => {
        setRc((p) => ({
            ...p,
            completedConclaveDailyTaskIds: [],
            completedConclaveWeeklyTaskIds: [],
        }));
    }, []);

    const setMode = useCallback((m: TimeMode) => setRc((p) => ({ ...p, timeMode: m })), []);
    const toggleHidden = useCallback((id: string) => {
        setRc((prev) => {
            const list = [...prev.hiddenTaskIds];
            const idx = list.indexOf(id);
            if (idx >= 0) list.splice(idx, 1);
            else list.push(id);
            return { ...prev, hiddenTaskIds: list };
        });
    }, []);
    const showAll = useCallback(() => setRc((p) => ({ ...p, hiddenTaskIds: [] })), []);
    const hideAll = useCallback(() => setRc((p) => ({ ...p, hiddenTaskIds: eligibleTasks.map((t) => t.id) })), [eligibleTasks]);
    const moveCalendarAnchor = useCallback((direction: -1 | 1) => {
        setCalendarAnchor((prev) => {
            if (calendarScale === "day") {
                return addUtcDays(prev, direction);
            }
            if (calendarScale === "week") {
                return addUtcDays(prev, direction * 7);
            }
            return new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth() + direction, Math.min(prev.getUTCDate(), 28)));
        });
    }, [calendarScale]);
    const toggleCalendarTask = useCallback((task: TaskDef) => {
        if (task.id === NETRACELLS_TASK_ID) return;
        if (task.bucket === "conclave") {
            toggleStandard(task.id, task.conclaveSub === "conclave_daily" ? "completedConclaveDailyTaskIds" : "completedConclaveWeeklyTaskIds");
            return;
        }
        toggle(task.id, task.bucket);
    }, [toggle, toggleStandard]);

    const renderBucketCard = (b: Bucket) => {
        if (b === "conclave") {
            return (
                <ConclavePanel
                    key={b}
                    dailyTasks={conclaveDaily}
                    weeklyTasks={conclaveWeekly}
                    completedDailyIds={completedIds.conclave_daily}
                    completedWeeklyIds={completedIds.conclave_weekly}
                    tier={tierFor("conclave")}
                    nextDailyReset={nextResets.conclave_daily}
                    nextWeeklyReset={nextResets.conclave_weekly}
                    msRemaining={msFor("conclave")}
                    timeMode={rc.timeMode}
                    onToggleDaily={(id) => toggleStandard(id, "completedConclaveDailyTaskIds")}
                    onToggleWeekly={(id) => toggleStandard(id, "completedConclaveWeeklyTaskIds")}
                    onClearDaily={() => clearBucket("completedConclaveDailyTaskIds")}
                    onClearWeekly={() => clearBucket("completedConclaveWeeklyTaskIds")}
                    onClearAll={clearConclaveAll}
                    inlineHints={wsInlineHints}
                    expandableHints={wsExpandableHints}
                    hideCompleted={hideCompleted}
                    showAllDetails={showAllDetails}
                />
            );
        }

        return (
            <TaskPanel
                key={b}
                bucket={b}
                title={b === "secondary_daily" ? "Morning / Sortie Reset" : BUCKET_LABEL[b]}
                tasks={byBucket(b)}
                completedIds={b === "rotation" ? rotationCompletedIds : completedIds[b]}
                inlineHints={b === "primary_daily"
                    ? {
                        ...wsInlineHints,
                        ...Object.fromEntries(Object.entries(dailyAllowanceStatusByTask).map(([taskId, status]) => [
                            taskId,
                        <span className={["rounded-md border px-1.5 py-0.5 text-[10px] font-medium tabular-nums", status.remaining === 0
                            ? "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]"].join(" ")}>
                            {status.label}
                        </span>,
                        ])),
                    }
                    : wsInlineHints}
                tier={tierFor(b)}
                nextReset={b === "rotation" ? rotationNextReset : nextResets[b]}
                msRemaining={msFor(b)}
                onToggle={(id) => toggle(id, b)}
                onClear={() =>
                    b === "weekly_monday"
                        ? clearWeeklyMonday()
                        : b === "rotation"
                            ? clearRotation()
                            : clearBucket(COMPLETED_KEY[b]!)
                }
                timeMode={rc.timeMode}
                worldState={wsData}
                now={now}
                netracellRuns={b === "weekly_monday" ? rc.netracellRuns : undefined}
                onNetracellChange={b === "weekly_monday" ? (n) => setRc((p) => ({ ...p, netracellRuns: n })) : undefined}
                expandableHints={wsExpandableHints}
                hideCompleted={hideCompleted}
                showAllDetails={showAllDetails}
            />
        );
    };

    const hasAnyBoardBuckets = boardColumns.left.length > 0 || boardColumns.right.length > 0;

    return (
        <WorkspacePanel className="flex flex-col gap-3.5 p-4">
            <DailyAllowanceSummary />

            <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0 flex-1">
                    <div className="text-lg font-semibold text-[color:var(--wf-text-strong)]">Reset Tracker</div>
                    <div className="mt-0.5 text-sm text-[color:var(--wf-text-muted)]">
                        Track daily, weekly, and live rotation resets across every active window.
                    </div>
                </div>
                <div className="flex max-w-full flex-wrap items-center gap-2">
                    <WorkspaceSegmented className="max-w-full text-xs">
                        <WorkspaceSegmentedButton active={layoutMode === "tracker"} onClick={() => setLayoutMode("tracker")} className="px-3 py-1.5 font-medium">Tracker</WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton active={layoutMode === "calendar"} onClick={() => setLayoutMode("calendar")} className="px-3 py-1.5 font-medium">Calendar</WorkspaceSegmentedButton>
                    </WorkspaceSegmented>
                    <button
                        type="button"
                        aria-expanded={showCustomize}
                        className={[
                            "shrink-0 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors",
                            showCustomize
                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                        ].join(" ")}
                        onClick={() => {
                            setCustomize((v) => !v);
                            setHelp(false);
                        }}
                    >
                        Customize
                        {rc.hiddenTaskIds.length > 0 && (
                            <span className="ml-1.5 rounded-full bg-[color:var(--wf-surface-strong)] px-1.5 py-0.5 text-[10px] text-[color:var(--wf-text)] tabular-nums">
                                {rc.hiddenTaskIds.length} hidden
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        aria-expanded={showHelp}
                        aria-label="How timers work"
                        className={[
                            "shrink-0 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors",
                            showHelp
                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                        ].join(" ")}
                        onClick={() => {
                            setHelp((v) => !v);
                            setCustomize(false);
                        }}
                    >
                        How timers work
                    </button>
                    <WorkspaceSegmented className="max-w-full text-xs">
                        <WorkspaceSegmentedButton active={rc.timeMode === "utc"} onClick={() => setMode("utc")} className="px-3 py-1.5 font-medium">UTC</WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton active={rc.timeMode === "local"} onClick={() => setMode("local")} className="px-3 py-1.5 font-medium">Local</WorkspaceSegmentedButton>
                    </WorkspaceSegmented>
                </div>
            </div>

            {baro.present && (
                <div className="flex items-center justify-between gap-4 rounded-xl border border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="relative flex h-3 w-3 flex-shrink-0">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                            <span className="relative inline-flex h-3 w-3 rounded-full bg-amber-500" />
                        </span>
                        <div className="min-w-0">
                            <div className="text-sm font-semibold text-[color:var(--wf-warning)]">
                                {baro.source === "api"
                                    ? `Baro Ki'Teer — ${baro.location || "at a Relay"}`
                                    : "Predicted Baro Ki'Teer visit"}
                            </div>
                            <div className="mt-0.5 text-xs text-[color:var(--wf-text-muted)]">
                                {baro.source === "api" ? "Live World State schedule" : baro.detail}
                            </div>
                        </div>
                    </div>
                    <div className="shrink-0 text-right">
                        <div className="text-[10px] font-medium uppercase tracking-wider text-[color:var(--wf-text-muted)]">Leaves in</div>
                        <div className="text-base font-semibold leading-tight text-[color:var(--wf-warning)] tabular-nums">
                            {baro.timeLeftMs == null ? "Time unavailable" : fmtMs(baro.timeLeftMs)}
                        </div>
                    </div>
                </div>
            )}

            {!anyPledged && (
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-2 text-xs text-[color:var(--wf-text-muted)]">
                    <span className="font-medium text-[color:var(--wf-text)]">Tip:</span>{" "}
                    All 6 relay faction standing tasks are shown because no pledge is set.
                    Mark your pledged faction(s) on the <span className="text-[color:var(--wf-text)]">Syndicates</span> page to show only those here.
                </div>
            )}

            {showHelp && (
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-3 text-sm leading-relaxed text-[color:var(--wf-text-muted)]">
                    <ul className="list-disc space-y-1 pl-4">
                        <li>Each timer clears when its reset window rolls over.</li>
                        <li>Daily, weekly, eight-hour, and four-day windows use UTC or local time above.</li>
                        <li>Rotations follow live expiries for Arbitration, Kuva, Baro, and Varzia.</li>
                        <li>Use <strong className="text-[color:var(--wf-text-strong)]">Customize</strong> to choose which tasks to show.</li>
                    </ul>
                </div>
            )}

            {showCustomize && (
                <CustomizePanel
                    eligibleTasks={eligibleTasks}
                    hiddenTaskIds={rc.hiddenTaskIds}
                    timeMode={rc.timeMode}
                    onToggle={toggleHidden}
                    onShowAll={showAll}
                    onHideAll={hideAll}
                />
            )}

            {layoutMode === "tracker" ? (
                <>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-2">
                        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Reset scope filter">
                            {SCOPE_OPTIONS.map((opt) => {
                                const active = scope === opt.id;
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => setScope(opt.id)}
                                        className={[
                                            "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                                            active
                                                ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : "border-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]",
                                        ].join(" ")}
                                    >
                                        {opt.label}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                aria-pressed={hideCompleted}
                                onClick={() => setHideCompleted((v) => !v)}
                                className={[
                                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                                    hideCompleted
                                        ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                                ].join(" ")}
                            >
                                <span>Hide completed</span>
                                {scopedStats.completed > 0 && (
                                    <span
                                        className={[
                                            "rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums",
                                            hideCompleted
                                                ? "bg-[color:var(--wf-surface-strong)] text-[color:var(--wf-selection-text)]"
                                                : "bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-dim)]",
                                        ].join(" ")}
                                    >
                                        {scopedStats.completed}
                                    </span>
                                )}
                            </button>

                            <button
                                type="button"
                                aria-pressed={showAllDetails}
                                disabled={scopedStats.expandable === 0}
                                onClick={() => setShowAllDetails((v) => !v)}
                                title={scopedStats.expandable === 0 ? "No live expandable details in current view" : showAllDetails ? "Collapse all live task details" : "Expand all live task details"}
                                className={[
                                    "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                                    showAllDetails
                                        ? "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                                    scopedStats.expandable === 0 ? "cursor-not-allowed opacity-45" : "",
                                ].join(" ")}
                            >
                                <span>Details</span>
                                <svg
                                    className={`h-3 w-3 transition-transform duration-150 ${showAllDetails ? "rotate-180" : ""}`}
                                    viewBox="0 0 24 24"
                                    fill="none"
                                >
                                    <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                            </button>
                        </div>
                    </div>

                    {!hasAnyBoardBuckets ? (
                        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-8 text-center">
                            <div className="text-sm font-medium text-[color:var(--wf-text)]">No reset tasks visible in this view</div>
                            <div className="text-xs text-[color:var(--wf-text-muted)]">
                                Switch scope or show hidden tasks from Customize.
                            </div>
                            {rc.hiddenTaskIds.length > 0 && (
                                <button
                                    type="button"
                                    onClick={showAll}
                                    className="mt-1 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                                >
                                    Show all hidden tasks
                                </button>
                            )}
                        </div>
                    ) : boardColumns.right.length > 0 ? (
                        <div className="grid grid-cols-1 items-start gap-3.5 xl:grid-cols-2">
                            <div className="flex min-w-0 flex-col gap-3.5">
                                {boardColumns.left.map(renderBucketCard)}
                            </div>
                            <div className="flex min-w-0 flex-col gap-3.5">
                                {boardColumns.right.map(renderBucketCard)}
                            </div>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 items-start gap-3.5">
                            {boardColumns.left.map(renderBucketCard)}
                        </div>
                    )}
                </>
            ) : (
                <div className="space-y-4">
                    <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[color:var(--wf-border-subtle)] pb-4">
                            <div>
                                <div className="text-[11px] uppercase tracking-[0.24em] text-[color:var(--wf-text-dim)]">Operations Calendar</div>
                                <div className="mt-2 text-2xl font-semibold text-[color:var(--wf-text-strong)] sm:text-3xl">{calendarWindow.label}</div>
                                <div className="mt-1 max-w-2xl text-sm text-[color:var(--wf-text-muted)]">
                                    Plotted availability windows across the selected time range, with the live time marker showing what is active now and what expires next.
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <WorkspaceSegmented className="text-xs">
                                    <WorkspaceSegmentedButton active={calendarScale === "day"} onClick={() => setCalendarScale("day")} className="px-3 py-1.5 font-medium">Day</WorkspaceSegmentedButton>
                                    <WorkspaceSegmentedButton active={calendarScale === "week"} onClick={() => setCalendarScale("week")} className="px-3 py-1.5 font-medium">Week</WorkspaceSegmentedButton>
                                    <WorkspaceSegmentedButton active={calendarScale === "month"} onClick={() => setCalendarScale("month")} className="px-3 py-1.5 font-medium">Month</WorkspaceSegmentedButton>
                                </WorkspaceSegmented>
                                <div className="flex items-center gap-1 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-1">
                                    <button
                                        type="button"
                                        className="rounded-full px-3 py-1.5 text-xs text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                        onClick={() => moveCalendarAnchor(-1)}
                                    >
                                        Prev
                                    </button>
                                    <button
                                        type="button"
                                        className="rounded-full bg-[color:var(--wf-warning-soft)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-warning)] transition-colors hover:opacity-90"
                                        onClick={() => setCalendarAnchor(new Date())}
                                    >
                                        Today
                                    </button>
                                    <button
                                        type="button"
                                        className="rounded-full px-3 py-1.5 text-xs text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                        onClick={() => moveCalendarAnchor(1)}
                                    >
                                        Next
                                    </button>
                                </div>
                            </div>
                        </div>
                        <div className="mt-4 rounded-2xl bg-[color:var(--wf-surface-soft)] p-1">
                            <CalendarAgenda
                                events={calendarEvents}
                                scale={calendarScale}
                                anchor={calendarAnchor}
                                timeMode={rc.timeMode}
                                selectedEventId={selectedCalendarEvent?.id ?? null}
                                onToggleTask={toggleCalendarTask}
                                onOpenDetails={setSelectedCalendarEventId}
                                now={now}
                                taskStateById={calendarTaskStateById}
                                worldState={wsData}
                            />
                        </div>
                    </div>
                </div>
            )}

            <CalendarDetailModal
                event={selectedCalendarEvent}
                open={layoutMode === "calendar" && !!selectedCalendarEvent}
                onClose={() => setSelectedCalendarEventId(null)}
                timeMode={rc.timeMode}
                worldState={wsData}
                now={now}
                inlineHints={wsInlineHints}
                expandableHints={wsExpandableHints}
                taskState={selectedCalendarEvent ? calendarTaskStateById[selectedCalendarEvent.task.id] ?? null : null}
                onToggleTask={toggleCalendarTask}
            />

        </WorkspacePanel>
    );
}
