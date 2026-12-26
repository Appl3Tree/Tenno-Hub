import { useState, type ReactNode } from "react";
import type { WorldStateData } from "../../lib/worldStateCache";
import { InfoHint } from "../../ui/components/InfoHint";
import {
    BUCKET_LABEL,
    NETRACELLS_TASK_ID,
    URG_BAR,
    URG_BORDER_L,
    URG_COUNTDOWN,
    type Bucket,
    type TaskDef,
    type TimeMode,
} from "./resetTrackerData";
import {
    fmtAbs,
    fmtFixedUTC,
    fmtMs,
    getBucketSub,
    getCompletedTaskCount,
    getTaskDeadlineLine,
    getTaskDescription,
    getTaskRenderState,
} from "./resetTrackerTime";

export function CheckIcon() {
    return (
        <svg className="h-3 w-3 text-[color:var(--wf-success)]" viewBox="0 0 24 24" fill="none">
            <path d="M20 6L9 17l-5-5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

function ChevronDown({ className }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none">
            <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

function NetracellCounter({
    runs,
    onChange,
    description,
    resetScheduleLabel,
}: {
    runs: number;
    onChange: (n: number) => void;
    description: string;
    resetScheduleLabel?: string;
}) {
    const done = runs >= 5;

    return (
        <div
            className={[
                "rounded-lg transition-colors",
                done ? "bg-[color:var(--wf-success-soft)]/50" : "hover:bg-[color:var(--wf-hover)]",
            ].join(" ")}
        >
            <div className="flex min-w-0 items-center justify-between gap-2 px-2.5 py-1.5">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <div
                        className={[
                            "flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border",
                            done
                                ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)]"
                                : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)]",
                        ].join(" ")}
                    >
                        {done && <CheckIcon />}
                    </div>
                    <span
                        className={[
                            "truncate text-[13px] font-medium leading-snug",
                            done ? "text-[color:var(--wf-success)] line-through opacity-80" : "text-[color:var(--wf-text)]",
                        ].join(" ")}
                    >
                        Netracells
                    </span>
                </div>

                <div className="flex flex-shrink-0 items-center gap-1.5">
                    <div className="flex items-center gap-1" role="group" aria-label="Netracell runs">
                        {Array.from({ length: 5 }, (_, i) => {
                            const filled = i < runs;
                            return (
                                <button
                                    key={i}
                                    type="button"
                                    title={`${i + 1} / 5 runs`}
                                    aria-label={`Set Netracells to ${i + 1} of 5 runs`}
                                    aria-pressed={filled}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onChange(filled && i === runs - 1 ? runs - 1 : i + 1);
                                    }}
                                    className={[
                                        "inline-flex h-6 w-6 min-h-6 min-w-6 items-center justify-center rounded-full border text-[10px] font-semibold transition-colors",
                                        filled
                                            ? "border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-dim)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text)]",
                                    ].join(" ")}
                                >
                                    {i + 1}
                                </button>
                            );
                        })}
                        <span
                            className={[
                                "ml-0.5 text-[11px] font-medium tabular-nums",
                                done ? "text-[color:var(--wf-success)]" : "text-[color:var(--wf-text-muted)]",
                            ].join(" ")}
                        >
                            {runs}/5
                        </span>
                    </div>

                    <InfoHint label="About Netracells">
                        <div className="space-y-1">
                            <p className="text-[color:var(--wf-text)]">{description}</p>
                            {resetScheduleLabel && (
                                <p className="text-[10px] text-[color:var(--wf-text-dim)]">Resets {resetScheduleLabel}</p>
                            )}
                        </div>
                    </InfoHint>
                </div>
            </div>
        </div>
    );
}

// Renders a compact list of 1-line task rows for a single reset window or sub-section
export function TaskList({
    tasks,
    completedIds,
    onToggle,
    netracellRuns,
    onNetracellChange,
    timeMode,
    worldState,
    now,
    inlineHints,
    expandableHints,
    hideCompleted = false,
    showAllDetails = false,
    resetScheduleLabel,
}: {
    tasks: TaskDef[];
    completedIds: string[];
    onToggle: (id: string) => void;
    netracellRuns?: number;
    onNetracellChange?: (n: number) => void;
    timeMode: TimeMode;
    worldState: WorldStateData | null;
    now: Date;
    inlineHints?: Record<string, ReactNode>;
    expandableHints?: Record<string, ReactNode>;
    hideCompleted?: boolean;
    showAllDetails?: boolean;
    resetScheduleLabel?: string;
}) {
    const [detailOverrides, setDetailOverrides] = useState<{ base: boolean; map: Record<string, boolean> }>({
        base: showAllDetails,
        map: {},
    });
    const runs = netracellRuns ?? 0;

    const toggleExpand = (id: string) => {
        setDetailOverrides((prev) => {
            const currentMap = prev.base === showAllDetails ? prev.map : {};
            const current = currentMap[id] ?? showAllDetails;
            return {
                base: showAllDetails,
                map: { ...currentMap, [id]: !current },
            };
        });
    };


    const pending = tasks.filter((t) => getTaskRenderState(t, completedIds, runs) === "pending");
    const completed = tasks.filter((t) => getTaskRenderState(t, completedIds, runs) !== "pending");

    if (tasks.length === 0) {
        return (
            <div className="px-3 py-4 text-center text-xs text-[color:var(--wf-text-dim)]">
                No tasks available in this window
            </div>
        );
    }

    const renderTaskRow = (
        t: TaskDef,
        state: "pending" | "completed" | "auto_blocked",
        description: string,
        deadlineLine: string | null,
        onClickToggle?: () => void,
    ) => {
        const hasExpandable = !!expandableHints?.[t.id];
        const isExpanded = (detailOverrides.base === showAllDetails ? detailOverrides.map[t.id] : undefined) ?? showAllDetails;
        const hasInline = !!inlineHints?.[t.id];

        const rowSurfaceClass = state === "completed"
            ? "bg-[color:var(--wf-success-soft)]/50 opacity-85 hover:opacity-100"
            : state === "auto_blocked"
                ? "bg-[color:var(--wf-warning-soft)]/45 opacity-85"
                : "hover:bg-[color:var(--wf-hover)]";

        const labelClass = state === "completed"
            ? "text-[color:var(--wf-success)] line-through"
            : state === "auto_blocked"
                ? "text-[color:var(--wf-warning)] line-through"
                : "text-[color:var(--wf-text)]";

        const checkboxNode = state === "completed" ? (
            <div className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border border-[color:var(--wf-success)]/60 bg-[color:var(--wf-success-soft)]">
                <CheckIcon />
            </div>
        ) : state === "auto_blocked" ? (
            <div className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border border-[color:var(--wf-warning)]/60 bg-[color:var(--wf-warning-soft)]">
                <svg className="h-3 w-3 text-[color:var(--wf-warning)]" viewBox="0 0 24 24" fill="none">
                    <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
                </svg>
            </div>
        ) : (
            <div className="h-4 w-4 flex-shrink-0 rounded border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)]" />
        );

        const timingNote = deadlineLine ?? (resetScheduleLabel ? `Resets ${resetScheduleLabel}` : null);

        return (
            <div key={t.id} className={`rounded-lg transition-colors ${rowSurfaceClass}`}>
                <div className="flex min-w-0 items-center justify-between gap-2 px-2.5 py-1.5">
                    {onClickToggle ? (
                        <button
                            type="button"
                            className="flex min-h-6 min-w-0 flex-1 items-center gap-2.5 text-left"
                            onClick={onClickToggle}
                        >
                            {checkboxNode}
                            <span className={`truncate text-[13px] font-medium leading-snug ${labelClass}`}>
                                {t.label}
                            </span>
                        </button>
                    ) : (
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            {checkboxNode}
                            <span className={`truncate text-[13px] font-medium leading-snug ${labelClass}`}>
                                {t.label}
                            </span>
                        </div>
                    )}

                    <div className="flex flex-shrink-0 items-center gap-1.5">
                        {hasInline && (
                            <div className="flex-shrink-0 [&>div]:mt-0">
                                {inlineHints![t.id]}
                            </div>
                        )}

                        {deadlineLine && (
                            <span className="hidden sm:inline-flex items-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)] tabular-nums">
                                {deadlineLine}
                            </span>
                        )}

                        <InfoHint label={`About ${t.label}`}>
                            <div className="space-y-1">
                                <p className="text-[color:var(--wf-text)]">{description}</p>
                                {timingNote && (
                                    <p className="text-[10px] text-[color:var(--wf-text-dim)]">{timingNote}</p>
                                )}
                            </div>
                        </InfoHint>

                        {hasExpandable && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    toggleExpand(t.id);
                                }}
                                aria-expanded={isExpanded}
                                aria-label={isExpanded ? `Hide details for ${t.label}` : `Show details for ${t.label}`}
                                title={isExpanded ? "Hide details" : "Show details"}
                                className="inline-flex h-6 w-6 min-h-6 min-w-6 items-center justify-center rounded-md text-[color:var(--wf-text-dim)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                            >
                                <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-150 ${isExpanded ? "rotate-180" : ""}`} />
                            </button>
                        )}
                    </div>
                </div>

                {hasExpandable && isExpanded && (
                    <div className="ml-6 border-t border-[color:var(--wf-border-subtle)] px-2.5 pb-2 pt-1.5">
                        {expandableHints![t.id]}
                    </div>
                )}
            </div>
        );
    };

    const visibleCompleted = hideCompleted ? [] : completed;

    return (
        <div className="space-y-0.5">
            {pending.map((t) => {
                const description = getTaskDescription(t, completedIds, runs);
                const deadlineLine = getTaskDeadlineLine(t, worldState, timeMode, now);

                if (t.id === NETRACELLS_TASK_ID && netracellRuns !== undefined && onNetracellChange) {
                    return (
                        <NetracellCounter
                            key={t.id}
                            runs={netracellRuns}
                            onChange={onNetracellChange}
                            description={description}
                            resetScheduleLabel={resetScheduleLabel}
                        />
                    );
                }

                return renderTaskRow(t, "pending", description, deadlineLine, () => onToggle(t.id));
            })}

            {pending.length > 0 && visibleCompleted.length > 0 && (
                <div className="flex items-center gap-2 px-2.5 py-1">
                    <div className="h-px flex-1 bg-[color:var(--wf-border-subtle)]" />
                    <span className="text-[10px] font-medium text-[color:var(--wf-text-dim)] tabular-nums">
                        Completed · {visibleCompleted.length}
                    </span>
                    <div className="h-px flex-1 bg-[color:var(--wf-border-subtle)]" />
                </div>
            )}

            {visibleCompleted.map((t) => {
                const state = getTaskRenderState(t, completedIds, runs);
                const description = getTaskDescription(t, completedIds, runs);
                const deadlineLine = getTaskDeadlineLine(t, worldState, timeMode, now);

                if (t.id === NETRACELLS_TASK_ID && netracellRuns !== undefined && onNetracellChange) {
                    return (
                        <NetracellCounter
                            key={t.id}
                            runs={netracellRuns}
                            onChange={onNetracellChange}
                            description={description}
                            resetScheduleLabel={resetScheduleLabel}
                        />
                    );
                }

                return renderTaskRow(
                    t,
                    state,
                    description,
                    deadlineLine,
                    state === "auto_blocked" ? undefined : () => onToggle(t.id),
                );
            })}
        </div>
    );
}

// Unified reset window card for standard buckets
export function TaskPanel({
    bucket,
    title,
    tasks,
    completedIds,
    tier,
    nextReset,
    msRemaining,
    onToggle,
    onClear,
    timeMode,
    worldState,
    now,
    netracellRuns,
    onNetracellChange,
    inlineHints,
    expandableHints,
    hideCompleted = false,
    showAllDetails = false,
}: {
    bucket: Bucket;
    title?: string;
    tasks: TaskDef[];
    completedIds: string[];
    tier: string;
    nextReset: Date;
    msRemaining: number;
    onToggle: (id: string) => void;
    onClear: () => void;
    timeMode: TimeMode;
    worldState: WorldStateData | null;
    now: Date;
    netracellRuns?: number;
    onNetracellChange?: (n: number) => void;
    inlineHints?: Record<string, ReactNode>;
    expandableHints?: Record<string, ReactNode>;
    hideCompleted?: boolean;
    showAllDetails?: boolean;
}) {
    const runs = netracellRuns ?? 0;
    const done = getCompletedTaskCount(tasks, completedIds, runs);
    const allDone = tasks.length > 0 && done === tasks.length;
    const pct = tasks.length > 0 ? Math.round((done / tasks.length) * 100) : 0;

    const autoCollapsed = hideCompleted && allDone;
    const [collapseState, setCollapseState] = useState<{ manual: boolean; peekKey: boolean; peek: boolean }>({
        manual: false,
        peekKey: autoCollapsed,
        peek: false,
    });
    const isPeeking = collapseState.peekKey === autoCollapsed ? collapseState.peek : false;
    const isCollapsed = autoCollapsed ? !isPeeking : collapseState.manual;

    const toggleCollapsed = () => {
        if (autoCollapsed) {
            setCollapseState((prev) => ({
                ...prev,
                peekKey: autoCollapsed,
                peek: !(prev.peekKey === autoCollapsed ? prev.peek : false),
            }));
        } else {
            setCollapseState((prev) => ({
                ...prev,
                manual: !prev.manual,
            }));
        }
    };

    const windowTitle = title ?? BUCKET_LABEL[bucket];
    const absReset = fmtAbs(nextReset, timeMode);
    const scheduleSub = getBucketSub(timeMode)[bucket];

    return (
        <section
            aria-label={windowTitle}
            className={[
                "rounded-2xl border border-[color:var(--wf-border-subtle)] border-l-[3px] bg-[color:var(--wf-surface-1)] shadow-[var(--wf-shadow-panel)] transition-colors",
                URG_BORDER_L[tier],
            ].join(" ")}
        >
            <div
                className={[
                    "flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5 bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5",
                    isCollapsed ? "rounded-2xl" : "rounded-t-2xl border-b border-[color:var(--wf-border-subtle)]",
                ].join(" ")}
            >
                <div className="flex min-w-0 items-center gap-2">
                    <button
                        type="button"
                        onClick={toggleCollapsed}
                        aria-expanded={!isCollapsed}
                        className="group inline-flex min-h-[26px] min-w-0 items-center gap-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        <ChevronDown
                            className={[
                                "h-3.5 w-3.5 flex-shrink-0 text-[color:var(--wf-text-dim)] transition-transform duration-150 group-hover:text-[color:var(--wf-text-strong)]",
                                isCollapsed ? "-rotate-90" : "",
                            ].join(" ")}
                        />
                        <span className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)] group-hover:text-[color:var(--wf-accent-text)] transition-colors">
                            {windowTitle}
                        </span>
                    </button>

                    <span
                        title={`Resets ${absReset} (${scheduleSub})`}
                        className={[
                            "inline-flex flex-shrink-0 items-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                            URG_COUNTDOWN[tier],
                        ].join(" ")}
                    >
                        {fmtMs(msRemaining)}
                    </span>
                </div>

                <div className="flex flex-shrink-0 items-center gap-2">
                    {allDone ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-success)] tabular-nums">
                            ✓ {isCollapsed ? `${done}/${tasks.length} Done` : "Done"}
                        </span>
                    ) : (
                        <div className="flex items-center gap-1.5">
                            <div className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)] sm:block">
                                <div
                                    className={`h-full rounded-full transition-all ${URG_BAR[tier]}`}
                                    style={{ width: `${pct}%` }}
                                />
                            </div>
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-muted)] tabular-nums">
                                {done}/{tasks.length}
                            </span>
                        </div>
                    )}

                    {done > 0 && (
                        <button
                            type="button"
                            onClick={onClear}
                            className="inline-flex min-h-6 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                        >
                            Clear
                        </button>
                    )}
                </div>
            </div>

            {!isCollapsed && (
                <div className="p-2">
                    <TaskList
                        tasks={tasks}
                        completedIds={completedIds}
                        onToggle={onToggle}
                        netracellRuns={netracellRuns}
                        onNetracellChange={onNetracellChange}
                        timeMode={timeMode}
                        worldState={worldState}
                        now={now}
                        inlineHints={inlineHints}
                        expandableHints={expandableHints}
                        hideCompleted={autoCollapsed && isPeeking ? false : hideCompleted}
                        showAllDetails={showAllDetails}
                        resetScheduleLabel={absReset}
                    />
                </div>
            )}
        </section>
    );
}

// Conclave panel — unified card with Daily and Weekly sub-headers inside
export function ConclavePanel({
    dailyTasks,
    weeklyTasks,
    completedDailyIds,
    completedWeeklyIds,
    tier,
    nextDailyReset,
    nextWeeklyReset,
    msRemaining,
    timeMode,
    onToggleDaily,
    onToggleWeekly,
    onClearDaily,
    onClearWeekly,
    onClearAll,
    inlineHints,
    expandableHints,
    hideCompleted = false,
    showAllDetails = false,
}: {
    dailyTasks: TaskDef[];
    weeklyTasks: TaskDef[];
    completedDailyIds: string[];
    completedWeeklyIds: string[];
    tier: string;
    nextDailyReset: Date;
    nextWeeklyReset: Date;
    msRemaining: number;
    timeMode: TimeMode;
    onToggleDaily: (id: string) => void;
    onToggleWeekly: (id: string) => void;
    onClearDaily: () => void;
    onClearWeekly: () => void;
    onClearAll?: () => void;
    inlineHints?: Record<string, ReactNode>;
    expandableHints?: Record<string, ReactNode>;
    hideCompleted?: boolean;
    showAllDetails?: boolean;
}) {
    const dailyDone = getCompletedTaskCount(dailyTasks, completedDailyIds, 0);
    const weeklyDone = getCompletedTaskCount(weeklyTasks, completedWeeklyIds, 0);
    const totalDone = dailyDone + weeklyDone;
    const totalTasks = dailyTasks.length + weeklyTasks.length;
    const allDone = totalTasks > 0 && totalDone === totalTasks;
    const pct = totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0;

    const autoCollapsed = hideCompleted && allDone;
    const [collapseState, setCollapseState] = useState<{ manual: boolean; peekKey: boolean; peek: boolean }>({
        manual: false,
        peekKey: autoCollapsed,
        peek: false,
    });
    const isPeeking = collapseState.peekKey === autoCollapsed ? collapseState.peek : false;
    const isCollapsed = autoCollapsed ? !isPeeking : collapseState.manual;

    const toggleCollapsed = () => {
        if (autoCollapsed) {
            setCollapseState((prev) => ({
                ...prev,
                peekKey: autoCollapsed,
                peek: !(prev.peekKey === autoCollapsed ? prev.peek : false),
            }));
        } else {
            setCollapseState((prev) => ({
                ...prev,
                manual: !prev.manual,
            }));
        }
    };

    const effectiveHideCompleted = autoCollapsed && isPeeking ? false : hideCompleted;
    const dailyAllDone = dailyTasks.length > 0 && dailyDone === dailyTasks.length;
    const weeklyAllDone = weeklyTasks.length > 0 && weeklyDone === weeklyTasks.length;

    const handleClearAll = () => {
        if (onClearAll) {
            onClearAll();
            return;
        }
        onClearDaily();
        onClearWeekly();
    };

    return (
        <section
            aria-label="Conclave"
            className={[
                "rounded-2xl border border-[color:var(--wf-border-subtle)] border-l-[3px] bg-[color:var(--wf-surface-1)] shadow-[var(--wf-shadow-panel)] transition-colors",
                URG_BORDER_L[tier],
            ].join(" ")}
        >
            <div
                className={[
                    "flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5 bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5",
                    isCollapsed ? "rounded-2xl" : "rounded-t-2xl border-b border-[color:var(--wf-border-subtle)]",
                ].join(" ")}
            >
                <div className="flex min-w-0 items-center gap-2">
                    <button
                        type="button"
                        onClick={toggleCollapsed}
                        aria-expanded={!isCollapsed}
                        className="group inline-flex min-h-[26px] min-w-0 items-center gap-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        <ChevronDown
                            className={[
                                "h-3.5 w-3.5 flex-shrink-0 text-[color:var(--wf-text-dim)] transition-transform duration-150 group-hover:text-[color:var(--wf-text-strong)]",
                                isCollapsed ? "-rotate-90" : "",
                            ].join(" ")}
                        />
                        <span className="truncate text-sm font-semibold text-[color:var(--wf-text-strong)] group-hover:text-[color:var(--wf-accent-text)] transition-colors">
                            Conclave
                        </span>
                    </button>

                    <span
                        title={`Daily ${fmtAbs(nextDailyReset, timeMode)} · Weekly ${fmtAbs(nextWeeklyReset, timeMode)}`}
                        className={[
                            "inline-flex flex-shrink-0 items-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                            URG_COUNTDOWN[tier],
                        ].join(" ")}
                    >
                        {fmtMs(msRemaining)}
                    </span>
                </div>

                <div className="flex flex-shrink-0 items-center gap-2">
                    {allDone ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--wf-success)] tabular-nums">
                            ✓ {isCollapsed ? `${totalDone}/${totalTasks} Done` : "Done"}
                        </span>
                    ) : (
                        <div className="flex items-center gap-1.5">
                            <div className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-[color:var(--wf-progress-track)] sm:block">
                                <div
                                    className={`h-full rounded-full transition-all ${URG_BAR[tier]}`}
                                    style={{ width: `${pct}%` }}
                                />
                            </div>
                            <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-muted)] tabular-nums">
                                {totalDone}/{totalTasks}
                            </span>
                        </div>
                    )}

                    {totalDone > 0 && (
                        <button
                            type="button"
                            onClick={handleClearAll}
                            className="inline-flex min-h-6 items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                        >
                            Clear
                        </button>
                    )}
                </div>
            </div>

            {!isCollapsed && (
                <div className="flex flex-col gap-2.5 p-2.5">
                    {dailyTasks.length > 0 && (
                        <div>
                            <div className="mb-1 flex items-center justify-between gap-2 px-1.5">
                                <div className="flex min-w-0 items-center gap-2">
                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-text-muted)]">
                                        Daily
                                    </span>
                                    <span className="truncate text-[11px] text-[color:var(--wf-text-dim)]">
                                        {fmtAbs(nextDailyReset, timeMode)}
                                    </span>
                                </div>
                                <div className="flex flex-shrink-0 items-center gap-1.5">
                                    {effectiveHideCompleted && dailyAllDone ? (
                                        <span className="text-[11px] font-medium text-[color:var(--wf-success)] tabular-nums">
                                            ✓ {dailyDone}/{dailyTasks.length} Done
                                        </span>
                                    ) : (
                                        <span className="text-[11px] text-[color:var(--wf-text-dim)] tabular-nums">
                                            {dailyDone}/{dailyTasks.length}
                                        </span>
                                    )}
                                    {dailyDone > 0 && (
                                        <button
                                            type="button"
                                            onClick={onClearDaily}
                                            className="inline-flex min-h-6 items-center rounded px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                        >
                                            Clear
                                        </button>
                                    )}
                                </div>
                            </div>
                            {!(effectiveHideCompleted && dailyAllDone) && (
                                <TaskList
                                    tasks={dailyTasks}
                                    completedIds={completedDailyIds}
                                    onToggle={onToggleDaily}
                                    timeMode={timeMode}
                                    worldState={null}
                                    now={nextDailyReset}
                                    inlineHints={inlineHints}
                                    expandableHints={expandableHints}
                                    hideCompleted={effectiveHideCompleted}
                                    showAllDetails={showAllDetails}
                                    resetScheduleLabel={fmtAbs(nextDailyReset, timeMode)}
                                />
                            )}
                        </div>
                    )}

                    {dailyTasks.length > 0 && weeklyTasks.length > 0 && (
                        <div className="h-px bg-[color:var(--wf-border-subtle)]" />
                    )}

                    {weeklyTasks.length > 0 && (
                        <div>
                            <div className="mb-1 flex items-center justify-between gap-2 px-1.5">
                                <div className="flex min-w-0 items-center gap-2">
                                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-text-muted)]">
                                        Weekly
                                    </span>
                                    <span className="truncate text-[11px] text-[color:var(--wf-text-dim)]">
                                        {fmtAbs(nextWeeklyReset, timeMode)}
                                    </span>
                                </div>
                                <div className="flex flex-shrink-0 items-center gap-1.5">
                                    {effectiveHideCompleted && weeklyAllDone ? (
                                        <span className="text-[11px] font-medium text-[color:var(--wf-success)] tabular-nums">
                                            ✓ {weeklyDone}/{weeklyTasks.length} Done
                                        </span>
                                    ) : (
                                        <span className="text-[11px] text-[color:var(--wf-text-dim)] tabular-nums">
                                            {weeklyDone}/{weeklyTasks.length}
                                        </span>
                                    )}
                                    {weeklyDone > 0 && (
                                        <button
                                            type="button"
                                            onClick={onClearWeekly}
                                            className="inline-flex min-h-6 items-center rounded px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                        >
                                            Clear
                                        </button>
                                    )}
                                </div>
                            </div>
                            {!(effectiveHideCompleted && weeklyAllDone) && (
                                <TaskList
                                    tasks={weeklyTasks}
                                    completedIds={completedWeeklyIds}
                                    onToggle={onToggleWeekly}
                                    timeMode={timeMode}
                                    worldState={null}
                                    now={nextWeeklyReset}
                                    inlineHints={inlineHints}
                                    expandableHints={expandableHints}
                                    hideCompleted={effectiveHideCompleted}
                                    showAllDetails={showAllDetails}
                                    resetScheduleLabel={fmtAbs(nextWeeklyReset, timeMode)}
                                />
                            )}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}

// Customize panel — grouped by bucket, with Conclave shown as its own group
export function CustomizePanel({
    eligibleTasks,
    hiddenTaskIds,
    timeMode,
    onToggle,
    onShowAll,
    onHideAll,
}: {
    eligibleTasks: TaskDef[];
    hiddenTaskIds: string[];
    timeMode: TimeMode;
    onToggle: (id: string) => void;
    onShowAll: () => void;
    onHideAll: () => void;
}) {
    const hiddenCount = eligibleTasks.filter((t) => hiddenTaskIds.includes(t.id)).length;
    const visibleCount = eligibleTasks.filter((t) => !hiddenTaskIds.includes(t.id)).length;

    type Group = { key: string; label: string; sub?: string; tasks: TaskDef[] };
    const bucketSub = getBucketSub(timeMode);
    const groups: Group[] = [
        { key: "primary_daily", label: BUCKET_LABEL.primary_daily, sub: bucketSub.primary_daily, tasks: eligibleTasks.filter((t) => t.bucket === "primary_daily") },
        { key: "secondary_daily", label: "Morning / Sortie Reset", sub: bucketSub.secondary_daily, tasks: eligibleTasks.filter((t) => t.bucket === "secondary_daily") },
        { key: "eight_hour", label: BUCKET_LABEL.eight_hour, sub: bucketSub.eight_hour, tasks: eligibleTasks.filter((t) => t.bucket === "eight_hour") },
        { key: "weekly_monday", label: BUCKET_LABEL.weekly_monday, sub: bucketSub.weekly_monday, tasks: eligibleTasks.filter((t) => t.bucket === "weekly_monday") },
        { key: "rotation", label: BUCKET_LABEL.rotation, sub: bucketSub.rotation, tasks: eligibleTasks.filter((t) => t.bucket === "rotation") },
        { key: "four_day", label: BUCKET_LABEL.four_day, sub: bucketSub.four_day, tasks: eligibleTasks.filter((t) => t.bucket === "four_day") },
        { key: "conclave", label: "Conclave", sub: `Daily ${fmtFixedUTC(16, 0, timeMode)} · Weekly Fri`, tasks: eligibleTasks.filter((t) => t.bucket === "conclave") },
    ].filter((g) => g.tasks.length > 0);

    return (
        <div className="flex flex-col gap-4 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Choose which tasks to show</div>
                    <div className="mt-1 text-xs text-[color:var(--wf-text-muted)]">Hidden tasks stay hidden until you show them again.</div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    {hiddenCount > 0 && (
                        <button
                            type="button"
                            className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                            onClick={onShowAll}
                        >
                            Show all ({hiddenCount} hidden)
                        </button>
                    )}
                    {visibleCount > 0 && (
                        <button
                            type="button"
                            className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1 text-xs font-medium text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]"
                            onClick={onHideAll}
                        >
                            Hide all
                        </button>
                    )}
                </div>
            </div>

            {groups.map(({ key, label, sub, tasks }) => (
                <div key={key}>
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-text-dim)]">
                        {label}
                        {sub && <span className="ml-1.5 font-normal normal-case tracking-normal text-[color:var(--wf-text-dim)]">{sub}</span>}
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                        {tasks.map((t) => {
                            const hidden = hiddenTaskIds.includes(t.id);
                            return (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => onToggle(t.id)}
                                    className={[
                                        "flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors",
                                        hidden
                                            ? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]/40 opacity-50 hover:opacity-80"
                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                                    ].join(" ")}
                                >
                                    <div
                                        className={[
                                            "mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border transition-colors",
                                            hidden
                                                ? "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]"
                                                : "border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)]",
                                        ].join(" ")}
                                    >
                                        {!hidden && (
                                            <svg className="h-2.5 w-2.5 text-[color:var(--wf-selection-text)]" viewBox="0 0 24 24" fill="none">
                                                <path d="M20 6L9 17l-5-5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                                            </svg>
                                        )}
                                    </div>
                                    <div className="min-w-0">
                                        <div className={`text-sm font-medium leading-tight ${hidden ? "text-[color:var(--wf-text-dim)] line-through" : "text-[color:var(--wf-text)]"}`}>
                                            {t.label}
                                            {t.conclaveSub && (
                                                <span className="ml-1.5 text-[10px] font-normal text-[color:var(--wf-text-dim)]">
                                                    {t.conclaveSub === "conclave_daily" ? "daily" : "weekly"}
                                                </span>
                                            )}
                                        </div>
                                        <div className="mt-0.5 text-xs leading-snug text-[color:var(--wf-text-dim)]">{t.description}</div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            ))}
        </div>
    );
}
