import { useEffect, useId, useRef, useState } from "react";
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
    dynamicTaskNextReset,
    fmtAbs,
    fmtMs,
    getDisplayTimezone,
    getNextResets,
    getTaskDeadlineLine,
    type CalendarTaskEvent,
} from "./resetTrackerTime";
import { CheckIcon } from "./resetTrackerPanels";

type VisibleCalendarTaskEvent = CalendarTaskEvent & {
    continuesBefore: boolean;
    continuesAfter: boolean;
};

const CALENDAR_ACCENT: Record<Bucket, { bar: string; fill: string; muted: string }> = {
    primary_daily: { bar: "bg-emerald-400", fill: "bg-emerald-400/18 border-emerald-400/25", muted: "text-emerald-200" },
    eight_hour: { bar: "bg-amber-400", fill: "bg-amber-400/18 border-amber-400/25", muted: "text-amber-100" },
    secondary_daily: { bar: "bg-sky-400", fill: "bg-sky-400/18 border-sky-400/25", muted: "text-sky-100" },
    weekly_monday: { bar: "bg-fuchsia-400", fill: "bg-fuchsia-400/15 border-fuchsia-400/25", muted: "text-fuchsia-100" },
    four_day: { bar: "bg-orange-400", fill: "bg-orange-400/18 border-orange-400/25", muted: "text-orange-100" },
    rotation: { bar: "bg-rose-400", fill: "bg-rose-400/18 border-rose-400/25", muted: "text-rose-100" },
    conclave: { bar: "bg-violet-400", fill: "bg-violet-400/18 border-violet-400/25", muted: "text-violet-100" },
};

function clipEventToRange(event: CalendarTaskEvent, startAt: Date, endAt: Date): CalendarTaskEvent | null {
    const clippedStart = new Date(Math.max(event.startAt.getTime(), startAt.getTime()));
    const clippedEnd = new Date(Math.min(event.endAt.getTime(), endAt.getTime()));
    if (clippedEnd.getTime() <= clippedStart.getTime()) return null;
    return { ...event, startAt: clippedStart, endAt: clippedEnd };
}

function visibleEventForRange(event: CalendarTaskEvent, startAt: Date, endAt: Date): VisibleCalendarTaskEvent | null {
    const clipped = clipEventToRange(event, startAt, endAt);
    if (!clipped) return null;
    return {
        ...clipped,
        continuesBefore: event.startAt.getTime() < startAt.getTime(),
        continuesAfter: event.endAt.getTime() > endAt.getTime(),
    };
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
    onToggle,
    onOpenDetails,
    scrollLeft,
    viewportWidth,
    top,
    height,
    left,
    leftPx,
    width,
    widthPx,
    now,
    compact = false,
    muted = false,
}: {
    event: VisibleCalendarTaskEvent;
    selected: boolean;
    onToggle: (task: TaskDef) => void;
    onOpenDetails: (id: string) => void;
    scrollLeft: number;
    viewportWidth: number;
    top: number | string;
    height: number | string;
    left: string;
    leftPx: number;
    width: string;
    widthPx: number;
    now: Date;
    compact?: boolean;
    muted?: boolean;
}) {
    const accent = CALENDAR_ACCENT[event.task.bucket];
    const buttonWidth = compact ? 28 : 34;
    const buttonHeight = compact ? 24 : 30;
    const edgePad = 8;
    const canOpenDetails = event.endAt.getTime() >= now.getTime();
    const buttonLeft = Math.max(
        edgePad,
        Math.min(scrollLeft + viewportWidth - leftPx - buttonWidth - edgePad, Math.max(widthPx - buttonWidth - edgePad, edgePad))
    );
    const labelInset = Math.max(
        8,
        Math.min(
            Math.max(scrollLeft - leftPx + 8, 8),
            Math.max((canOpenDetails ? buttonLeft : widthPx) - 12, 8)
        )
    );
    return (
        <div
            role="button"
            tabIndex={0}
            onClick={() => onToggle(event.task)}
            onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onToggle(event.task);
                }
            }}
            className={[
                "absolute overflow-hidden border text-left shadow-[0_16px_40px_rgba(2,6,23,0.32)] transition-all",
                accent.fill,
                compact ? "px-2 py-1.5" : "px-2.5 py-2",
                muted ? "opacity-35 saturate-50" : "",
                "cursor-pointer",
                selected ? "z-20 ring-1 ring-slate-50/30 brightness-110" : "hover:z-10 hover:brightness-110",
                event.continuesBefore ? "rounded-l-none" : "rounded-l-2xl",
                event.continuesAfter ? "rounded-r-none" : "rounded-r-2xl",
            ].join(" ")}
            style={{ top, height, left, width }}
        >
            {canOpenDetails && (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        e.currentTarget.focus({ preventScroll: true });
                        onOpenDetails(event.id);
                    }}
                    className="absolute top-1.5 flex shrink-0 items-center justify-center rounded-[14px] border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-sm transition-all hover:border-[color:var(--wf-border-accent)] hover:bg-[color:var(--wf-hover)] hover:text-white"
                    style={{ left: buttonLeft, width: buttonWidth, height: buttonHeight }}
                    title="View details"
                    aria-label={`View details for ${event.task.label}`}
                >
                    <span className="pointer-events-none absolute inset-y-[5px] left-0 w-px bg-white/8" />
                    <span className="text-[15px] font-semibold leading-none">i</span>
                </button>
            )}
            <div
                className="absolute top-2"
                style={{
                    left: labelInset,
                    maxWidth: `${Math.max((canOpenDetails ? buttonLeft : widthPx) - labelInset - 8, 24)}px`,
                }}
            >
                <div className={`h-1 ${compact ? "w-8" : "w-10"} rounded-full ${accent.bar}`} />
                <div className={`mt-2 text-[11px] font-medium leading-tight ${compact ? "truncate whitespace-nowrap" : "truncate"} ${accent.muted}`}>
                    {event.task.label}
                </div>
                {!compact && (
                    <div className="mt-1 truncate text-[10px] text-[color:var(--wf-text)]/80">
                        {formatTimelineTime(event.startAt, "utc")} - {formatTimelineTime(event.endAt, "utc")} UTC
                    </div>
                )}
            </div>
        </div>
    );
}

function getCalendarTaskRows(
    events: CalendarTaskEvent[],
    rangeStart: Date,
    rangeEnd: Date,
    now: Date,
    taskStateById: Record<string, TaskRenderState>,
    worldState: WorldStateData | null,
): TaskDef[] {
    const clipped = events
        .map((event) => clipEventToRange(event, rangeStart, rangeEnd))
        .filter((event): event is CalendarTaskEvent => !!event);
    return Array.from(new Map(clipped.map((event) => [event.task.id, event.task])).values()).sort((a, b) => {
        const aState = taskStateById[a.id] ?? "pending";
        const bState = taskStateById[b.id] ?? "pending";
        if (aState === "pending" && bState !== "pending") return -1;
        if (aState !== "pending" && bState === "pending") return 1;

        const taskNextReset = (task: TaskDef): number => {
            if (task.usesDynamicInstance) {
                return dynamicTaskNextReset(task.id, worldState, now)?.getTime() ?? Number.POSITIVE_INFINITY;
            }
            if (task.bucket === "rotation") {
                return Number.POSITIVE_INFINITY;
            }
            if (task.bucket === "conclave") {
                if (task.conclaveSub === "conclave_daily") {
                    return getNextResets(now).conclave_daily.getTime();
                }
                return getNextResets(now).conclave_weekly.getTime();
            }
            return getNextResets(now)[task.bucket].getTime();
        };

        const aNextEnd = taskNextReset(a);
        const bNextEnd = taskNextReset(b);

        if (aNextEnd !== bNextEnd) return aNextEnd - bNextEnd;
        if (WINDOW_MS[a.bucket] !== WINDOW_MS[b.bucket]) return WINDOW_MS[a.bucket] - WINDOW_MS[b.bucket];
        return a.label.localeCompare(b.label);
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
    worldState,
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
    worldState: WorldStateData | null;
}) {
    const [scrollLeft, setScrollLeft] = useState(0);
    const [viewportWidth, setViewportWidth] = useState(0);
    const clippedEvents = events
        .map((event) => visibleEventForRange(event, rangeStart, rangeEnd))
        .filter((event): event is VisibleCalendarTaskEvent => !!event);
    const rows = getCalendarTaskRows(clippedEvents, rangeStart, rangeEnd, now, taskStateById, worldState);
    const rowIndex = new Map(rows.map((task, index) => [task.id, index]));
    const rangeMs = rangeEnd.getTime() - rangeStart.getTime();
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

    const headerTemplate = scale === "day"
        ? "repeat(24, minmax(56px, 1fr))"
        : scale === "week"
            ? "repeat(7, minmax(120px, 1fr))"
            : `repeat(${header.length}, minmax(28px, 1fr))`;
    const canvasWidthPx = scale === "day"
        ? header.length * 56
        : scale === "week"
            ? header.length * 120
            : header.length * 28;
    const canvasMinWidth = `${canvasWidthPx}px`;

    const minorLines = scale === "week"
        ? Array.from({ length: 28 }, (_, i) => i / 28)
        : scale === "day"
            ? Array.from({ length: 24 }, (_, i) => i / 24)
            : Array.from({ length: header.length }, (_, i) => i / header.length);

    useEffect(() => {
        const syncViewport = () => {
            const el = document.getElementById("wf-reset-calendar-scroll");
            if (el) setViewportWidth(el.clientWidth);
        };
        syncViewport();
        window.addEventListener("resize", syncViewport);
        return () => window.removeEventListener("resize", syncViewport);
    }, []);

    return (
        <div className="overflow-hidden rounded-[32px] border border-[color:var(--wf-border-subtle)] bg-[linear-gradient(180deg,rgba(2,6,23,0.96),rgba(15,23,42,0.92))]">
            <div className="grid grid-cols-[220px_minmax(0,1fr)]">
                <div className="border-r border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]">
                    <div className="flex h-[78px] items-end border-b border-[color:var(--wf-border-subtle)] px-5 pb-4">
                        <div className="text-[11px] uppercase tracking-[0.24em] text-[color:var(--wf-text-dim)]">Reset Tasks</div>
                    </div>
                    {rows.map((task) => (
                        <div
                            key={task.id}
                            className={[
                                "flex h-[58px] w-full items-center gap-3 border-b border-[color:var(--wf-border-subtle)] px-5 last:border-b-0 hover:bg-[color:var(--wf-hover)]",
                                taskStateById[task.id] === "pending" ? "" : "opacity-45",
                            ].join(" ")}
                            style={{ height: rowHeight }}
                        >
                            <button
                                className={[
                                    "flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors",
                                    taskStateById[task.id] === "pending"
                                        ? "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] hover:border-[color:var(--wf-border-accent)]"
                                        : taskStateById[task.id] === "auto_blocked"
                                            ? "border-amber-800/60 bg-amber-950/20 text-amber-300"
                                            : "border-emerald-800 bg-emerald-950/30 text-emerald-300",
                                ].join(" ")}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleTask(task);
                                }}
                                disabled={task.id === NETRACELLS_TASK_ID}
                                title={task.id === NETRACELLS_TASK_ID ? "Adjust from the tracker counter" : taskStateById[task.id] === "pending" ? "Mark complete" : "Mark incomplete"}
                            >
                                {taskStateById[task.id] === "completed" && <CheckIcon />}
                                {taskStateById[task.id] === "auto_blocked" && <span className="text-xs">/</span>}
                            </button>
                            <button
                                type="button"
                                className="min-w-0 flex-1 py-1 text-left"
                                aria-label={`View details for ${task.label}`}
                                onClick={(e) => {
                                    const firstEvent = clippedEvents.find((event) => event.task.id === task.id);
                                    if (!firstEvent) return;
                                    e.currentTarget.focus({ preventScroll: true });
                                    onOpenDetails(firstEvent.id);
                                }}
                            >
                                <span className="block truncate text-sm font-medium text-[color:var(--wf-text-strong)]">{task.label}</span>
                                <span className="mt-1 block text-[11px] text-[color:var(--wf-text-dim)]">{BUCKET_LABEL[task.bucket]}</span>
                            </button>
                        </div>
                    ))}
                </div>
                <div
                    id="wf-reset-calendar-scroll"
                    className="overflow-x-auto"
                    onScroll={(e) => {
                        setScrollLeft(e.currentTarget.scrollLeft);
                        setViewportWidth(e.currentTarget.clientWidth);
                    }}
                >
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
                        {rows.map((task, index) => (
                            <div
                                key={task.id}
                                className="absolute inset-x-0 border-t border-[color:var(--wf-border-subtle)]"
                                style={{ top: index * rowHeight }}
                            />
                        ))}
                        {nowLeft !== null && (
                            <div className="absolute bottom-0 top-0 z-20" style={{ left: `${nowLeft}%` }}>
                                <div className="absolute bottom-0 top-0 w-px bg-amber-300/90" />
                                <div className="absolute -left-[5px] top-3 h-3 w-3 rounded-full border-2 border-amber-300 bg-[color:var(--wf-surface-1)]" />
                            </div>
                        )}
                        {clippedEvents.map((event) => {
                            const top = (rowIndex.get(event.task.id) ?? 0) * rowHeight + 8;
                            const leftPct = ((event.startAt.getTime() - rangeStart.getTime()) / rangeMs) * 100;
                            const widthPct = ((event.endAt.getTime() - event.startAt.getTime()) / rangeMs) * 100;
                            const leftPx = (leftPct / 100) * canvasWidthPx;
                            const widthPx = Math.max((widthPct / 100) * canvasWidthPx, scale === "month" ? 1.6 / 100 * canvasWidthPx : 2.4 / 100 * canvasWidthPx);
                            return (
                                <TimelineSpan
                                    key={event.id}
                                    event={event}
                                    selected={selectedEventId === event.id}
                                    onToggle={onToggleTask}
                                    onOpenDetails={onOpenDetails}
                                    scrollLeft={scrollLeft}
                                    viewportWidth={viewportWidth}
                                    top={top}
                                    height={rowHeight - 16}
                                    left={`${leftPct}%`}
                                    leftPx={leftPx}
                                    width={`${Math.max(widthPct, scale === "month" ? 1.6 : 2.4)}%`}
                                    widthPx={widthPx}
                                    now={now}
                                    compact={scale !== "day"}
                                    muted={taskStateById[event.task.id] !== "pending"}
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

function DayPlannerBoard(props: {
    start: Date;
    end: Date;
    events: CalendarTaskEvent[];
    timeMode: TimeMode;
    selectedEventId: string | null;
    onToggleTask: (task: TaskDef) => void;
    onOpenDetails: (id: string) => void;
    now: Date;
    taskStateById: Record<string, TaskRenderState>;
    worldState: WorldStateData | null;
}) {
    return <ScheduleCanvas rangeStart={props.start} rangeEnd={props.end} scale="day" events={props.events} timeMode={props.timeMode} selectedEventId={props.selectedEventId} onToggleTask={props.onToggleTask} onOpenDetails={props.onOpenDetails} now={props.now} taskStateById={props.taskStateById} worldState={props.worldState} />;
}

function WeekPlannerBoard(props: {
    rangeStart: Date;
    events: CalendarTaskEvent[];
    timeMode: TimeMode;
    selectedEventId: string | null;
    onToggleTask: (task: TaskDef) => void;
    onOpenDetails: (id: string) => void;
    now: Date;
    taskStateById: Record<string, TaskRenderState>;
    worldState: WorldStateData | null;
}) {
    return <ScheduleCanvas rangeStart={props.rangeStart} rangeEnd={addUtcDays(props.rangeStart, 7)} scale="week" events={props.events} timeMode={props.timeMode} selectedEventId={props.selectedEventId} onToggleTask={props.onToggleTask} onOpenDetails={props.onOpenDetails} now={props.now} taskStateById={props.taskStateById} worldState={props.worldState} />;
}

function MonthGanttBoard(props: {
    anchor: Date;
    events: CalendarTaskEvent[];
    timeMode: TimeMode;
    selectedEventId: string | null;
    onToggleTask: (task: TaskDef) => void;
    onOpenDetails: (id: string) => void;
    now: Date;
    taskStateById: Record<string, TaskRenderState>;
    worldState: WorldStateData | null;
}) {
    const start = new Date(Date.UTC(props.anchor.getUTCFullYear(), props.anchor.getUTCMonth(), 1));
    const end = new Date(Date.UTC(props.anchor.getUTCFullYear(), props.anchor.getUTCMonth() + 1, 1));
    return <ScheduleCanvas rangeStart={start} rangeEnd={end} scale="month" events={props.events} timeMode={props.timeMode} selectedEventId={props.selectedEventId} onToggleTask={props.onToggleTask} onOpenDetails={props.onOpenDetails} now={props.now} taskStateById={props.taskStateById} worldState={props.worldState} />;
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
    worldState,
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
    worldState: WorldStateData | null;
}) {
    if (scale === "day") {
        return (
            events.length === 0 ? (
                <div className="rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-4 py-8 text-center text-sm text-[color:var(--wf-text-dim)]">
                    No reset windows today.
                </div>
            ) : (
                <DayPlannerBoard
                    start={calendarRange(anchor, "day").start}
                    end={calendarRange(anchor, "day").end}
                    events={events}
                    timeMode={timeMode}
                    selectedEventId={selectedEventId}
                    onToggleTask={onToggleTask}
                    onOpenDetails={onOpenDetails}
                    now={now}
                    taskStateById={taskStateById}
                    worldState={worldState}
                />
            )
        );
    }

    if (scale === "week") {
        return (
            <WeekPlannerBoard
                rangeStart={calendarRange(anchor, "week").start}
                events={events}
                timeMode={timeMode}
                selectedEventId={selectedEventId}
                onToggleTask={onToggleTask}
                onOpenDetails={onOpenDetails}
                now={now}
                taskStateById={taskStateById}
                worldState={worldState}
            />
        );
    }

    return (
        <MonthGanttBoard
            anchor={anchor}
            events={events}
            timeMode={timeMode}
            selectedEventId={selectedEventId}
            onToggleTask={onToggleTask}
            onOpenDetails={onOpenDetails}
            now={now}
            taskStateById={taskStateById}
            worldState={worldState}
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

    const deadlineLine = getTaskDeadlineLine(event.task, worldState, timeMode, now);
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
                    <div className="flex shrink-0 items-center gap-2">
                        <button
                            type="button"
                            onClick={() => onToggleTask(event.task)}
                            disabled={event.task.id === NETRACELLS_TASK_ID}
                            className={[
                                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                                taskState === "pending"
                                    ? "border-[color:var(--wf-success)]/60 text-[color:var(--wf-success)] hover:bg-[color:var(--wf-success-soft)]"
                                    : taskState === "auto_blocked"
                                        ? "border-[color:var(--wf-warning)]/60 text-[color:var(--wf-warning)]"
                                        : "border-[color:var(--wf-border-strong)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                                event.task.id === NETRACELLS_TASK_ID ? "opacity-40 cursor-not-allowed" : "",
                            ].join(" ")}
                        >
                            {taskState === "pending" ? "Mark Complete" : taskState === "completed" ? "Mark Incomplete" : "Unavailable"}
                        </button>
                        <button
                            ref={closeBtnRef}
                            type="button"
                            onClick={onClose}
                            className="flex h-9 w-9 items-center justify-center rounded-full border border-[color:var(--wf-border-strong)] text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-accent)] hover:text-[color:var(--wf-text-strong)]"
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
