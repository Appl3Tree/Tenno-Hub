import { useId, useRef } from "react";
import type { WorldStateData } from "../../lib/worldStateCache";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";
import {
    BUCKET_LABEL,
    NETRACELLS_TASK_ID,
    WINDOW_MS,
    type Bucket,
    type CalendarScale,
    type TaskDef,
    type TaskRenderState,
    type TimeMode,
} from "./resetTrackerData";
import {
    addUtcDays,
    calendarRange,
    fmtAbs,
    fmtMs,
    getDisplayTimezone,
    getTaskDeadlineLine,
    isCalendarTaskEventCurrent,
    type CalendarTaskEvent,
} from "./resetTrackerTime";
import { CheckIcon } from "./resetTrackerPanels";

const MIN_TIMELINE_SPAN_WIDTH = 56; // Two independent 24px targets, with room for borders and spacing.
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)]";

const CALENDAR_ACCENT: Record<Bucket, { bar: string; fill: string }> = {
    primary_daily: { bar: "bg-emerald-400", fill: "bg-emerald-400/18 border-emerald-400/25" },
    eight_hour: { bar: "bg-amber-400", fill: "bg-amber-400/18 border-amber-400/25" },
    secondary_daily: { bar: "bg-sky-400", fill: "bg-sky-400/18 border-sky-400/25" },
    weekly_monday: { bar: "bg-fuchsia-400", fill: "bg-fuchsia-400/15 border-fuchsia-400/25" },
    four_day: { bar: "bg-orange-400", fill: "bg-orange-400/18 border-orange-400/25" },
    rotation: { bar: "bg-rose-400", fill: "bg-rose-400/18 border-rose-400/25" },
    conclave: { bar: "bg-violet-400", fill: "bg-violet-400/18 border-violet-400/25" },
};

function completionDisabledReason(event: CalendarTaskEvent, now: Date, state: TaskRenderState): string | undefined {
    if (!isCalendarTaskEventCurrent(event, now)) return "Only the current window can be marked complete.";
    if (event.task.id === NETRACELLS_TASK_ID) return "Adjust from the tracker counter.";
    return state === "auto_blocked" ? "Not enough Search Pulses remain." : undefined;
}

function formatTimelineTime(date: Date, timeMode: TimeMode): string {
    if (timeMode === "utc") {
        return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" });
    }
    return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: getDisplayTimezone() });
}

function formatTimelineDate(date: Date): string {
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function TimelineSpan({
    event,
    selected,
    state,
    onToggle,
    onOpenDetails,
    top,
    height,
    leftPct,
    widthPct,
    continuesBefore,
    continuesAfter,
    now,
    compact,
}: {
    event: CalendarTaskEvent;
    selected: boolean;
    state: TaskRenderState;
    onToggle: (task: TaskDef) => void;
    onOpenDetails: (id: string) => void;
    top: number;
    height: number;
    leftPct: number;
    widthPct: number;
    continuesBefore: boolean;
    continuesAfter: boolean;
    now: Date;
    compact: boolean;
}) {
    const accent = CALENDAR_ACCENT[event.task.bucket];
    const disabledReason = completionDisabledReason(event, now, state);
    const current = isCalendarTaskEventCurrent(event, now);
    const completed = current && state === "completed";
    const label = `${event.task.label}, ${event.startAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
    return (
        <div
            className={[
                "absolute flex items-center border focus-within:z-20",
                accent.fill,
                selected ? "z-20 ring-1 ring-[color:var(--wf-selection-border)]" : "hover:z-10",
                continuesBefore ? "rounded-l-none" : "rounded-l-xl",
                continuesAfter ? "rounded-r-none" : "rounded-r-xl",
            ].join(" ")}
            style={{
                top, height,
                left: `min(${leftPct}%, calc(100% - ${MIN_TIMELINE_SPAN_WIDTH}px))`,
                width: `max(${widthPct}%, ${MIN_TIMELINE_SPAN_WIDTH}px)`,
            }}
        >
            <button
                type="button"
                disabled={Boolean(disabledReason)}
                title={disabledReason}
                aria-label={`Toggle completion for ${label}`}
                aria-pressed={current ? completed : undefined}
                onClick={() => onToggle(event.task)}
                className={`h-full min-w-6 flex-1 overflow-hidden rounded-l-[inherit] px-1.5 text-left text-[color:var(--wf-text-strong)] enabled:hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}
            >
                <span aria-hidden="true" className={`block h-1 w-8 max-w-full rounded-full ${accent.bar}`} />
                <span className={`mt-1 block truncate text-[11px] font-medium ${completed ? "line-through" : ""}`}>{event.task.label}</span>
                {!compact && (
                    <span className="block truncate text-[10px] text-[color:var(--wf-text-muted)]">
                        {formatTimelineTime(event.startAt, "utc")} - {formatTimelineTime(event.endAt, "utc")} UTC
                    </span>
                )}
            </button>
            <button
                type="button"
                onClick={() => onOpenDetails(event.id)}
                className={`sticky right-1 mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] text-xs font-semibold text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}
                title="View details"
                aria-label={`View details for ${label}`}
            >
                i
            </button>
        </div>
    );
}

function getCalendarTaskRows(events: CalendarTaskEvent[], now: Date, taskStateById: Record<string, TaskRenderState>): CalendarTaskEvent[] {
    const byTask = new Map<string, CalendarTaskEvent>();
    for (const event of events) {
        const previous = byTask.get(event.task.id);
        // Events are chronological. Prefer the current window, then the next one, then the last ended one.
        if (!previous || previous.endAt <= now) byTask.set(event.task.id, event);
    }
    return [...byTask.values()].sort((a, b) => {
        const aSettled = isCalendarTaskEventCurrent(a, now) && (taskStateById[a.task.id] ?? "pending") !== "pending";
        const bSettled = isCalendarTaskEventCurrent(b, now) && (taskStateById[b.task.id] ?? "pending") !== "pending";
        return Number(aSettled) - Number(bSettled)
            || a.endAt.getTime() - b.endAt.getTime()
            || WINDOW_MS[a.task.bucket] - WINDOW_MS[b.task.bucket]
            || a.task.label.localeCompare(b.task.label);
    });
}

function ScheduleCanvas({
    rangeStart,
    rangeEnd,
    scale,
    events,
    timeMode,
    selectedEventId,
    onToggleTask,
    onOpenDetails,
    now,
    taskStateById,
}: {
    rangeStart: Date;
    rangeEnd: Date;
    scale: CalendarScale;
    events: CalendarTaskEvent[];
    timeMode: TimeMode;
    selectedEventId: string | null;
    onToggleTask: (task: TaskDef) => void;
    onOpenDetails: (id: string) => void;
    now: Date;
    taskStateById: Record<string, TaskRenderState>;
}) {
    const startMs = rangeStart.getTime();
    const endMs = rangeEnd.getTime();
    const rangeEvents = events.filter((event) => event.startAt.getTime() < endMs && event.endAt.getTime() > startMs);
    const rows = getCalendarTaskRows(rangeEvents, now, taskStateById);
    const rowIndex = new Map(rows.map(({ task }, index) => [task.id, index]));
    const rangeMs = endMs - startMs;
    const rowHeight = scale === "month" ? 52 : 58;
    const plotHeight = Math.max(rows.length * rowHeight, 320);
    const nowLeft = now.getTime() >= rangeStart.getTime() && now.getTime() <= rangeEnd.getTime()
        ? ((now.getTime() - rangeStart.getTime()) / rangeMs) * 100
        : null;

    const header = (() => {
        if (scale === "day") {
            return Array.from({ length: 24 }, (_, hour) => new Date(rangeStart.getTime() + hour * 60 * 60 * 1000));
        }
        if (scale === "week") {
            return Array.from({ length: 7 }, (_, day) => addUtcDays(rangeStart, day));
        }
        const dayCount = Math.round((rangeEnd.getTime() - rangeStart.getTime()) / 86_400_000);
        return Array.from({ length: dayCount }, (_, day) => addUtcDays(rangeStart, day));
    })();

    // Each day holds three eight-hour windows side by side in the week/month views.
    const columnWidth = MIN_TIMELINE_SPAN_WIDTH * (scale === "day" ? 1 : 3);
    const headerTemplate = `repeat(${header.length}, minmax(${columnWidth}px, 1fr))`;
    const canvasMinWidth = header.length * columnWidth;

    const minorLines = scale === "week"
        ? Array.from({ length: 28 }, (_, i) => i / 28)
        : scale === "day"
            ? Array.from({ length: 24 }, (_, i) => i / 24)
            : Array.from({ length: header.length }, (_, i) => i / header.length);

    return (
        <div className="overflow-hidden rounded-[32px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
            <div className="grid grid-cols-[220px_minmax(0,1fr)]">
                <div className="border-r border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                    <div className="flex h-[78px] items-end border-b border-[color:var(--wf-border-subtle)] px-5 pb-4">
                        <div className="text-[11px] uppercase tracking-[0.24em] text-[color:var(--wf-text-dim)]">Reset Tasks</div>
                    </div>
                    {rows.map((event) => {
                        const { task } = event;
                        const current = isCalendarTaskEventCurrent(event, now);
                        const state = current ? taskStateById[task.id] ?? "pending" : "pending";
                        const disabledReason = completionDisabledReason(event, now, state);
                        return (
                            <div
                                key={task.id}
                                className="flex w-full items-center gap-2 border-b border-[color:var(--wf-border-subtle)] px-3 last:border-b-0"
                                style={{ height: rowHeight }}
                            >
                                <button
                                    type="button"
                                    aria-label={`Toggle completion for ${task.label}`}
                                    aria-pressed={current ? state === "completed" : undefined}
                                    className={[
                                        "flex h-6 w-6 shrink-0 items-center justify-center rounded border transition-colors disabled:opacity-60",
                                        FOCUS_RING,
                                        state === "completed"
                                            ? "border-[color:var(--wf-success)] bg-[color:var(--wf-success-soft)]"
                                            : state === "auto_blocked"
                                                ? "border-[color:var(--wf-warning)] bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                                : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] enabled:hover:border-[color:var(--wf-border-accent)]",
                                    ].join(" ")}
                                    onClick={() => onToggleTask(task)}
                                    disabled={Boolean(disabledReason)}
                                    title={disabledReason ?? (state === "completed" ? "Mark incomplete" : "Mark complete")}
                                >
                                    {state === "completed" && <CheckIcon />}
                                    {state === "auto_blocked" && <span aria-hidden="true" className="text-xs">/</span>}
                                </button>
                                <button
                                    type="button"
                                    aria-label={`View details for ${task.label}`}
                                    className={`min-h-6 min-w-6 flex-1 rounded-lg px-2 py-1 text-left hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}
                                    onClick={() => onOpenDetails(event.id)}
                                >
                                    <span className="block truncate text-sm font-medium text-[color:var(--wf-text-strong)]">{task.label}</span>
                                    <span className="block text-[11px] text-[color:var(--wf-text-muted)]">{BUCKET_LABEL[task.bucket]} · Details</span>
                                </button>
                            </div>
                        );
                    })}
                </div>
                <div className="overflow-x-auto">
                    <div style={{ minWidth: canvasMinWidth }}>
                        <div className="grid border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]" style={{ gridTemplateColumns: headerTemplate, height: 78 }}>
                        {header.map((tick) => (
                            <div key={tick.toISOString()} className="border-l border-[color:var(--wf-border-subtle)] px-2 py-4 text-center first:border-l-0">
                                {scale === "day" ? (
                                    <div className="pt-1 text-[10px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                                        {formatTimelineTime(tick, timeMode)}
                                    </div>
                                ) : scale === "week" ? (
                                    <div className="pt-1">
                                        <div className="text-[10px] uppercase tracking-[0.16em] text-[color:var(--wf-text-dim)]">
                                            {tick.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}
                                        </div>
                                        <div className="mt-1 text-sm font-medium text-[color:var(--wf-text-strong)]">{formatTimelineDate(tick)}</div>
                                    </div>
                                ) : (
                                    <div className="pt-1 text-[10px] text-[color:var(--wf-text-dim)]">{tick.getUTCDate()}</div>
                                )}
                            </div>
                        ))}
                        </div>
                        <div className="relative" style={{ height: plotHeight }}>
                        {minorLines.map((ratio, index) => (
                            <div
                                key={index}
                                className={`absolute bottom-0 top-0 ${scale === "week" && index % 4 === 0 ? "border-l border-[color:var(--wf-border-strong)]" : "border-l border-[color:var(--wf-border-subtle)]"}`}
                                style={{ left: `${ratio * 100}%` }}
                            />
                        ))}
                        {rows.map(({ task }, index) => (
                            <div
                                key={task.id}
                                className="absolute inset-x-0 border-t border-[color:var(--wf-border-subtle)]"
                                style={{ top: index * rowHeight }}
                            />
                        ))}
                        {nowLeft !== null && (
                            <div aria-hidden="true" className="pointer-events-none absolute bottom-0 top-0 z-20" style={{ left: `${nowLeft}%` }}>
                                <div className="absolute bottom-0 top-0 w-px bg-amber-300/90" />
                                <div className="absolute -left-[5px] top-3 h-3 w-3 rounded-full border-2 border-amber-300 bg-[color:var(--wf-surface-1)]" />
                            </div>
                        )}
                        {rangeEvents.map((event) => {
                            const eventStart = event.startAt.getTime();
                            const eventEnd = event.endAt.getTime();
                            const visibleStart = Math.max(startMs, eventStart);
                            const visibleEnd = Math.min(endMs, eventEnd);
                            return (
                                <TimelineSpan
                                    key={event.id}
                                    event={event}
                                    selected={selectedEventId === event.id}
                                    state={taskStateById[event.task.id] ?? "pending"}
                                    onToggle={onToggleTask}
                                    onOpenDetails={onOpenDetails}
                                    top={(rowIndex.get(event.task.id) ?? 0) * rowHeight + 8}
                                    height={rowHeight - 16}
                                    leftPct={(visibleStart - startMs) / rangeMs * 100}
                                    widthPct={(visibleEnd - visibleStart) / rangeMs * 100}
                                    continuesBefore={eventStart < startMs}
                                    continuesAfter={eventEnd > endMs}
                                    now={now}
                                    compact={scale !== "day"}
                                />
                            );
                        })}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export function CalendarAgenda({
    events,
    scale,
    anchor,
    timeMode,
    selectedEventId,
    onToggleTask,
    onOpenDetails,
    now,
    taskStateById,
}: {
    events: CalendarTaskEvent[];
    scale: CalendarScale;
    anchor: Date;
    timeMode: TimeMode;
    selectedEventId: string | null;
    onToggleTask: (task: TaskDef) => void;
    onOpenDetails: (id: string) => void;
    now: Date;
    taskStateById: Record<string, TaskRenderState>;
}) {
    if (events.length === 0) {
        return (
            <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-8 text-center text-sm text-[color:var(--wf-text-dim)]">
                No reset windows in this date range.
            </div>
        );
    }

    const { start, end } = calendarRange(anchor, scale);
    return (
        <ScheduleCanvas
            rangeStart={start}
            rangeEnd={end}
            scale={scale}
            events={events}
            timeMode={timeMode}
            selectedEventId={selectedEventId}
            onToggleTask={onToggleTask}
            onOpenDetails={onOpenDetails}
            now={now}
            taskStateById={taskStateById}
        />
    );
}

export function CalendarDetailModal({
    event,
    open,
    onClose,
    timeMode,
    worldState,
    now,
    inlineHints,
    expandableHints,
    taskState,
    onToggleTask,
}: {
    event: CalendarTaskEvent | null;
    open: boolean;
    onClose: () => void;
    timeMode: TimeMode;
    worldState: WorldStateData | null;
    now: Date;
    inlineHints: Record<string, React.ReactNode>;
    expandableHints: Record<string, React.ReactNode>;
    taskState: TaskRenderState | null;
    onToggleTask: (task: TaskDef) => void;
}) {
    const titleId = useId();
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const closeBtnRef = useRef<HTMLButtonElement | null>(null);
    useAccessibleDialog({ isOpen: Boolean(open && event), onClose, dialogRef, initialFocusRef: closeBtnRef });

    if (!open || !event) return null;

    const deadlineLine = isCalendarTaskEventCurrent(event, now)
        ? getTaskDeadlineLine(event.task, worldState, timeMode, now)
        : null;
    const liveLabel = event.endAt.getTime() <= now.getTime()
        ? "Ended"
        : event.startAt.getTime() > now.getTime()
            ? `Starts in ${fmtMs(event.startAt.getTime() - now.getTime())}`
            : `Ends in ${fmtMs(event.endAt.getTime() - now.getTime())}`;

    return (
        <div className="wf-dialog-frame fixed inset-0 z-50 flex items-center justify-center">
            <div className="wf-modal-backdrop absolute inset-0 backdrop-blur-sm" aria-hidden="true" onClick={onClose} />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                className="wf-dialog relative z-10 max-h-full w-full max-w-3xl overflow-y-auto rounded-[32px] border bg-[color:var(--wf-surface-dialog)]"
            >
                <div className="flex flex-col items-start justify-between gap-4 border-b border-[color:var(--wf-border-subtle)] px-6 py-5 sm:flex-row">
                    <div className="min-w-0">
                        <div className="text-[11px] uppercase tracking-[0.24em] text-[color:var(--wf-text-dim)]">{event.bucketLabel}</div>
                        <h2 id={titleId} className="mt-2 text-2xl font-semibold text-[color:var(--wf-text-strong)] sm:text-3xl">{event.task.label}</h2>
                        <div className="mt-2 max-w-2xl text-sm leading-relaxed text-[color:var(--wf-text-muted)]">{event.task.description}</div>
                    </div>
                    <div className="flex items-center gap-2">
                        {taskState !== null && isCalendarTaskEventCurrent(event, now) && (
                            <button
                                type="button"
                                onClick={() => onToggleTask(event.task)}
                                disabled={Boolean(completionDisabledReason(event, now, taskState))}
                                title={completionDisabledReason(event, now, taskState)}
                                className={`min-h-9 rounded-full border border-[color:var(--wf-border-strong)] px-3 py-1.5 text-xs font-medium text-[color:var(--wf-text)] enabled:hover:bg-[color:var(--wf-hover)] disabled:opacity-60 ${FOCUS_RING}`}
                            >
                                {taskState === "pending" ? "Mark complete" : taskState === "completed" ? "Mark incomplete" : "Unavailable"}
                            </button>
                        )}
                        <button
                            ref={closeBtnRef}
                            type="button"
                            onClick={onClose}
                            className={`flex h-9 w-9 items-center justify-center rounded-full border border-[color:var(--wf-border-strong)] text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-text-strong)] ${FOCUS_RING}`}
                            aria-label="Close details"
                        >
                            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            </svg>
                        </button>
                    </div>
                </div>
                <div className="grid gap-6 px-6 py-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)]">
                    <div className="space-y-4">
                        {inlineHints[event.task.id] && (
                            <div className="rounded-[24px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
                                {inlineHints[event.task.id]}
                            </div>
                        )}
                        {expandableHints[event.task.id] && (
                            <div className="rounded-[24px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
                                {expandableHints[event.task.id]}
                            </div>
                        )}
                    </div>
                    <div className="rounded-[24px] border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-4">
                        <div className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--wf-text-dim)]">Availability</div>
                        <div className="mt-4 font-mono text-base text-[color:var(--wf-warning)]">{fmtAbs(event.startAt, timeMode)}</div>
                        <div className="font-mono text-base text-[color:var(--wf-text)]">{fmtAbs(event.endAt, timeMode)}</div>
                        <div className="mt-4 text-sm text-[color:var(--wf-text-muted)]">{liveLabel}</div>
                        <div className="mt-1 text-sm text-[color:var(--wf-text-dim)]">{deadlineLine ?? "Scheduled reset window"}</div>
                    </div>
                </div>
            </div>
        </div>
    );
}
