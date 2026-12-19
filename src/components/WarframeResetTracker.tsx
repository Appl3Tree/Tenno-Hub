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
    fetchWorldState,
    isWorldStateEntryActive,
    sortieCompletionKey,
} from "../lib/worldStateCache";
import { useWorldStateData } from "../lib/useWorldStateData";
import { WorkspacePanel, WorkspaceSegmented, WorkspaceSegmentedButton } from "./workspace/WorkspaceChrome";
import DailyAllowanceSummary from "./account/DailyAllowanceSummary";
import {
    BUCKET_LABEL,
    BUCKET_ORDER,
    COMPLETED_KEY,
    EMPTY_WORLD_STATE_ACTIVITY_INSTANCES,
    NETRACELLS_TASK_ID,
    RELAY_FACTION_IDS,
    TEMPORAL_ARCHIMEDEA_TASK_ID,
    URG_BAR,
    URG_BORDER_L,
    URG_COUNTDOWN,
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
    buildCalendarTaskEvents,
    calendarRange,
    dynamicTaskInstanceKey,
    fmtAbs,
    fmtMs,
    getBaroStatus,
    getCalendarTaskState,
    getCompletedTaskCount,
    getCurrentKeys,
    getEligibleTasks,
    getNextResets,
    getRotationNextReset,
    getTaskRenderState,
    isTemporalArchimedeaAutoBlocked,
    loadState,
    saveState,
    syncResets,
    urgTier,
} from "./resetTracker/resetTrackerTime";
import { buildWorldStateHints } from "./resetTracker/resetTrackerWorldStateHints";
import { ConclavePanel, CustomizePanel, TaskPanel } from "./resetTracker/resetTrackerPanels";
import {
    CalendarAgenda,
    CalendarDetailModal,
} from "./resetTracker/resetTrackerCalendar";

// ─── Main component ─────────────────────────────────────────────────────────────

export default function WarframeResetTracker() {
    const completedPrereqs = useTrackerStore((s) => s.state.prereqs.completed);
    const syndicates = useTrackerStore((s) => s.state.syndicates);
    const setNightwaveChallengesDone = useTrackerStore((s) => s.setNightwaveChallengesDone);
    const doneWorldStateActivityInstances = useTrackerStore((s) => s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_WORLD_STATE_ACTIVITY_INSTANCES);
    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);

    const [rc, setRc] = useState<RCState>(() => loadState());
    const [now, setNow] = useState(() => new Date());
    const [showHelp, setHelp] = useState(false);
    const [showCustomize, setCustomize] = useState(false);
    const [selected, setSel] = useState<Bucket>("primary_daily");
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
            completedWeeklyMondayTaskIds: migratedIds.has("archon_hunt")
                ? prev.completedWeeklyMondayTaskIds.filter((id) => id !== "archon_hunt")
                : prev.completedWeeklyMondayTaskIds,
            completedRotationTaskInstanceKeys: Object.fromEntries(
                Object.entries(prev.completedRotationTaskInstanceKeys).filter(                ([id]) => id !== "arbitration" || !migratedIds.has("arbitration"))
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
        const id = setInterval(tick, 1000);
        return () => clearInterval(id);
    }, []);

    const nextResets = useMemo(() => getNextResets(now), [now]);
    const baro = useMemo(() => getBaroStatus(now, wsData), [now, wsData]);

    const completedIds = useMemo((): Record<Exclude<Bucket, "conclave">, string[]> & { conclave_daily: string[]; conclave_weekly: string[] } => {
        const keys = getCurrentKeys(now);
        const get = (rk: keyof RCState, ck: keyof RCState, key: string) => rc[rk] === key ? (rc[ck] as string[]) : [];
        const activeSortieKey = wsData?.sortie && isWorldStateEntryActive(wsData.sortie, now.getTime()) ? sortieCompletionKey(wsData.sortie) : null;
        const activeArchonHuntKey = wsData?.archonHunt && isWorldStateEntryActive(wsData.archonHunt, now.getTime()) ? archonHuntCompletionKey(wsData.archonHunt) : null;
        const secondaryDaily = get("secondaryDailyResetKey", "completedSecondaryDailyTaskIds", keys.secondary_daily);
        const weeklyMonday = get("weeklyMondayResetKey", "completedWeeklyMondayTaskIds", keys.weekly_monday);
        return {
            primary_daily: get("primaryDailyResetKey", "completedPrimaryDailyTaskIds", keys.primary_daily),
            eight_hour: get("eightHourResetKey", "completedEightHourTaskIds", keys.eight_hour),
            secondary_daily: activeSortieKey && doneWorldStateActivityInstances.includes(activeSortieKey)
                ? [...new Set([...secondaryDaily, "sortie_set"])]
                : secondaryDaily,
            weekly_monday: activeArchonHuntKey && doneWorldStateActivityInstances.includes(activeArchonHuntKey)
                ? [...new Set([...weeklyMonday, "archon_hunt"])]
                : weeklyMonday,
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
    const conclaveTotalDone = getCompletedTaskCount(conclaveDaily, completedIds.conclave_daily, 0)
        + getCompletedTaskCount(conclaveWeekly, completedIds.conclave_weekly, 0);

    const eligibleByBucket = useMemo(() => ({
        primary_daily: eligibleTasks.filter((t) => t.bucket === "primary_daily"),
        eight_hour: eligibleTasks.filter((t) => t.bucket === "eight_hour"),
        secondary_daily: eligibleTasks.filter((t) => t.bucket === "secondary_daily"),
        weekly_monday: eligibleTasks.filter((t) => t.bucket === "weekly_monday"),
        four_day: eligibleTasks.filter((t) => t.bucket === "four_day"),
        rotation: eligibleTasks.filter((t) => t.bucket === "rotation"),
        conclave: eligibleTasks.filter((t) => t.bucket === "conclave"),
    }), [eligibleTasks]);

    const isBucketFullyHidden = useCallback((b: Bucket): boolean => {
        const eligible = eligibleByBucket[b];
        if (eligible.length === 0) return false;
        return eligible.every((t) => rc.hiddenTaskIds.includes(t.id));
    }, [eligibleByBucket, rc.hiddenTaskIds]);

    const visibleBuckets = useMemo(
        () => BUCKET_ORDER.filter((b) => !isBucketFullyHidden(b)),
        [isBucketFullyHidden]
    );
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

    const effectiveSelectedBucket = visibleBuckets.includes(selected)
        ? selected
        : (visibleBuckets[0] ?? "primary_daily");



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
            toggleStandard(id, "completedPrimaryDailyTaskIds");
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
    }, [toggleStandard, wsData, now, completedIds, rotationCompletedIds, setWorldStateActivityInstanceDone, setNightwaveChallengesDone]);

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
    }, [wsData, now, setWorldStateActivityInstanceDone]);
    const clearRotation = useCallback(() => {
        setRc((p) => ({ ...p, completedRotationTaskInstanceKeys: {} }));
        if (wsData?.arbitration && isWorldStateEntryActive(wsData.arbitration, now.getTime())) {
            const key = arbitrationCompletionKey(wsData.arbitration);
            if (key) setWorldStateActivityInstanceDone(key, false);
        }
    }, [wsData, now, setWorldStateActivityInstanceDone]);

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

    return (
        <WorkspacePanel className="flex flex-col gap-4 p-4">
            <DailyAllowanceSummary />
            <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0 flex-1">
                    <div className="text-lg font-semibold">Reset Tracker</div>
                    <div className="text-sm text-[color:var(--wf-text-muted)] mt-1">
                        {layoutMode === "tracker"
                            ? "Click a timer to view its tasks · completed tasks sink to bottom · auto-clears on rollover"
                            : "A planning view for daily, weekly, monthly, and live rotations with a persistent now-line for what is ending soon."}
                    </div>
                </div>
                <div className="flex max-w-full flex-wrap items-center gap-2">
                    <WorkspaceSegmented className="max-w-full text-xs">
                        <WorkspaceSegmentedButton active={layoutMode === "tracker"} onClick={() => setLayoutMode("tracker")} className="px-3 py-1.5 font-medium">Tracker</WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton active={layoutMode === "calendar"} onClick={() => setLayoutMode("calendar")} className="px-3 py-1.5 font-medium">Calendar</WorkspaceSegmentedButton>
                    </WorkspaceSegmented>
                    <button
                        className={["shrink-0 whitespace-nowrap text-xs font-medium border rounded px-3 py-1.5 transition-colors", showCustomize ? "bg-slate-700 border-slate-600 text-[color:var(--wf-text-strong)]" : "border-slate-700 text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)] hover:border-slate-500"].join(" ")}
                        onClick={() => {
                            setCustomize((v) => !v);
                            setHelp(false);
                        }}
                    >
                        Customize
                        {rc.hiddenTaskIds.length > 0 && (
                            <span className="ml-1.5 rounded-full bg-slate-600 px-1.5 py-0.5 text-[10px] text-[color:var(--wf-text)]">
                                {rc.hiddenTaskIds.length} hidden
                            </span>
                        )}
                    </button>
                    <button
                        className={["h-9 w-9 shrink-0 rounded-full border text-xs flex items-center justify-center transition-colors", showHelp ? "bg-slate-700 border-slate-600 text-[color:var(--wf-text-strong)]" : "border-slate-700 text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)] hover:border-slate-500"].join(" ")}
                        onClick={() => {
                            setHelp((v) => !v);
                            setCustomize(false);
                        }}
                    >
                        ?
                    </button>
                    <WorkspaceSegmented className="max-w-full text-xs">
                        <WorkspaceSegmentedButton active={rc.timeMode === "utc"} onClick={() => setMode("utc")} className="px-3 py-1.5 font-medium">UTC</WorkspaceSegmentedButton>
                        <WorkspaceSegmentedButton active={rc.timeMode === "local"} onClick={() => setMode("local")} className="px-3 py-1.5 font-medium">Local</WorkspaceSegmentedButton>
                    </WorkspaceSegmented>
                </div>
            </div>

            {baro.present && (
                <div className="rounded-xl border border-amber-600/60 bg-amber-950/30 px-4 py-3 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                        <span className="relative flex-shrink-0 flex h-3 w-3">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                            <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500" />
                        </span>
                        <div className="min-w-0">
                            <div className="text-sm font-semibold text-amber-300">
                                {baro.source === "api"
                                    ? `Baro Ki'Teer — ${baro.location || "at a Relay"}`
                                    : "Predicted Baro Ki'Teer visit"}
                            </div>
                            <div className="text-xs text-amber-500/80 mt-0.5">
                                {baro.source === "api" ? "Live World State schedule" : baro.detail}
                            </div>
                        </div>
                    </div>
                    <div className="text-right shrink-0">
                        <div className="text-xs text-amber-500/70 uppercase tracking-wider font-medium">Leaves in</div>
                        <div className="text-lg font-semibold tabular-nums text-amber-300 leading-tight">
                            {baro.timeLeftMs == null ? "Time unavailable" : fmtMs(baro.timeLeftMs)}
                        </div>
                    </div>
                </div>
            )}

            {!anyPledged && (
                <div className="rounded-xl border border-slate-700 bg-slate-900/30 px-4 py-2.5 text-xs text-[color:var(--wf-text-muted)]">
                    <span className="text-[color:var(--wf-text)] font-medium">Tip:</span>{" "}
                    All 6 relay faction standing tasks are shown because no pledge is set.
                    Mark your pledged faction(s) on the <span className="text-[color:var(--wf-text)]">Syndicates</span> page to show only those here.
                </div>
            )}

            {showHelp && (
                <div className="rounded-xl border border-slate-700 bg-slate-900/40 px-4 py-3 text-sm text-[color:var(--wf-text-muted)] leading-relaxed">
                    Each bucket auto-clears when its window rolls over. Countdown colors shift from{" "}
                    <span className="text-emerald-400 font-medium">green</span> →{" "}
                    <span className="text-amber-400 font-medium">amber</span> →{" "}
                    <span className="text-red-400 font-medium">red</span>{" "}
                    as the reset approaches (35% and 10% thresholds). The 8-hour bucket rotates at 00:00, 08:00, and 16:00 UTC.
                    Conclave runs its own daily reset at 16:00 UTC and a weekly reset every Friday. The Rotations bucket follows live world-state expiries for things like Arbitration, Kuva, Baro, and Varzia. Relay faction standing filters to your pledged faction(s).
                    Use <strong className="text-[color:var(--wf-text)]">Customize</strong> to permanently hide tasks — if you hide
                    every task in a bucket, that timer card is suppressed entirely.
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
                    <div className={`grid gap-3 ${visibleBuckets.length >= 4 ? "grid-cols-2 lg:grid-cols-4" : visibleBuckets.length === 3 ? "grid-cols-2 lg:grid-cols-3" : visibleBuckets.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
                        {visibleBuckets.map((b) => {
                            const isConclave = b === "conclave";
                            const isRotation = b === "rotation";
                            const bucketTasks = isConclave ? [] : byBucket(b as Exclude<Bucket, "conclave">);
                            const tasks = isConclave ? conclaveTotalTasks : bucketTasks.length;
                            const done = isConclave
                                ? conclaveTotalDone
                                : getCompletedTaskCount(bucketTasks, (isRotation ? rotationCompletedIds : completedIds[b as Exclude<Bucket, "conclave">]) as string[], rc.netracellRuns);
                            const pct = tasks > 0 ? Math.round((done / tasks) * 100) : 0;
                            const ms = msFor(b);
                            const tier = tierFor(b);
                            const allDone = tasks > 0 && done === tasks;

                            const pendingTasks = isConclave
                                ? [
                                    ...conclaveDaily.filter((t) => getTaskRenderState(t, completedIds.conclave_daily, 0) === "pending"),
                                    ...conclaveWeekly.filter((t) => getTaskRenderState(t, completedIds.conclave_weekly, 0) === "pending"),
                                ]
                                : bucketTasks.filter((t) => getTaskRenderState(t, (isRotation ? rotationCompletedIds : completedIds[b as Exclude<Bucket, "conclave">]) as string[], rc.netracellRuns) === "pending");

                            return (
                                <button
                                    key={b}
                                    onClick={() => setSel(b)}
                                    className={["rounded-xl border-l-[3px] p-3 text-left transition-all", URG_BORDER_L[tier], effectiveSelectedBucket === b ? "border border-slate-600 bg-slate-900" : "border border-slate-800 bg-slate-950/40 hover:border-slate-700 hover:bg-slate-900/60"].join(" ")}
                                >
                                    <div className="text-[10px] font-semibold uppercase tracking-widest text-[color:var(--wf-text-dim)]">
                                        {BUCKET_LABEL[b]}
                                    </div>
                                    <div className={`text-xl font-semibold mt-1.5 tabular-nums ${URG_COUNTDOWN[tier]}`}>
                                        {fmtMs(ms)}
                                    </div>
                                    <div className="text-[11px] text-[color:var(--wf-text-dim)] mt-0.5">
                                        {isConclave ? `Next daily ${fmtAbs(nextResets.conclave_daily, rc.timeMode)}` : isRotation ? fmtAbs(rotationNextReset, rc.timeMode) : fmtAbs(nextResets[b], rc.timeMode)}
                                    </div>
                                    <div className="flex items-center gap-2 mt-2">
                                        <div className="flex-1 h-1 rounded-full bg-slate-800 overflow-hidden">
                                            <div className={`h-full rounded-full transition-all ${URG_BAR[tier]}`} style={{ width: `${pct}%` }} />
                                        </div>
                                        <span className={`text-[11px] tabular-nums ${allDone ? "text-emerald-400" : "text-[color:var(--wf-text-dim)]"}`}>
                                            {done}/{tasks}
                                        </span>
                                    </div>
                                    {allDone ? (
                                        <div className="text-[10px] text-emerald-600 mt-1.5 leading-tight">All done</div>
                                    ) : pendingTasks.length > 0 && (
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-1.5 leading-tight truncate">
                                            {pendingTasks.slice(0, 2).map((t) => t.label).join(" · ")}
                                            {pendingTasks.length > 2 && <span> +{pendingTasks.length - 2}</span>}
                                        </div>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    {effectiveSelectedBucket === "conclave" ? (
                        <ConclavePanel
                            dailyTasks={conclaveDaily}
                            weeklyTasks={conclaveWeekly}
                            completedDailyIds={completedIds.conclave_daily}
                            completedWeeklyIds={completedIds.conclave_weekly}
                            tier={tierFor("conclave")}
                            nextDailyReset={nextResets.conclave_daily}
                            nextWeeklyReset={nextResets.conclave_weekly}
                            timeMode={rc.timeMode}
                            onToggleDaily={(id) => toggleStandard(id, "completedConclaveDailyTaskIds")}
                            onToggleWeekly={(id) => toggleStandard(id, "completedConclaveWeeklyTaskIds")}
                            onClearDaily={() => clearBucket("completedConclaveDailyTaskIds")}
                            onClearWeekly={() => clearBucket("completedConclaveWeeklyTaskIds")}
                            inlineHints={wsInlineHints}
                            expandableHints={wsExpandableHints}
                        />
                    ) : (
                        <TaskPanel
                            bucket={effectiveSelectedBucket}
                            tasks={byBucket(effectiveSelectedBucket as Exclude<Bucket, "conclave">)}
                            completedIds={(effectiveSelectedBucket === "rotation" ? rotationCompletedIds : completedIds[effectiveSelectedBucket as Exclude<Bucket, "conclave">]) as string[]}
                            tier={tierFor(effectiveSelectedBucket)}
                            onToggle={(id) => toggle(id, effectiveSelectedBucket)}
                            onClear={() => effectiveSelectedBucket === "weekly_monday" ? clearWeeklyMonday() : effectiveSelectedBucket === "rotation" ? clearRotation() : clearBucket(COMPLETED_KEY[effectiveSelectedBucket as Exclude<Bucket, "conclave" | "rotation">]!)}
                            timeMode={rc.timeMode}
                            worldState={wsData}
                            now={now}
                            netracellRuns={rc.netracellRuns}
                            onNetracellChange={(n) => setRc((p) => ({ ...p, netracellRuns: n }))}
                            inlineHints={wsInlineHints}
                            expandableHints={wsExpandableHints}
                        />
                    )}
                </>
            ) : (
                <div className="space-y-4">
                    <div className="rounded-[30px] border border-slate-800 bg-[radial-gradient(circle_at_top_left,rgba(251,191,36,0.09),transparent_34%),linear-gradient(180deg,rgba(2,6,23,0.98),rgba(15,23,42,0.95))] p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                            <div>
                                <div className="text-[11px] uppercase tracking-[0.24em] text-[color:var(--wf-text-dim)]">Operations Calendar</div>
                                <div className="mt-2 text-3xl font-semibold text-[color:var(--wf-text-strong)]">{calendarWindow.label}</div>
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
                                <div className="flex items-center gap-1 rounded-full border border-slate-700 bg-slate-950/30 p-1">
                                    <button
                                        className="rounded-full px-3 py-1.5 text-xs text-[color:var(--wf-text)] transition-colors hover:bg-slate-800 hover:text-[color:var(--wf-text-strong)]"
                                        onClick={() => moveCalendarAnchor(-1)}
                                    >
                                        Prev
                                    </button>
                                    <button
                                        className="rounded-full bg-amber-400/10 px-3 py-1.5 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-400/20"
                                        onClick={() => setCalendarAnchor(new Date())}
                                    >
                                        Today
                                    </button>
                                    <button
                                        className="rounded-full px-3 py-1.5 text-xs text-[color:var(--wf-text)] transition-colors hover:bg-slate-800 hover:text-[color:var(--wf-text-strong)]"
                                        onClick={() => moveCalendarAnchor(1)}
                                    >
                                        Next
                                    </button>
                                </div>
                            </div>
                        </div>
                        <div className="mt-4 rounded-[28px] bg-slate-950/20 p-1">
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
