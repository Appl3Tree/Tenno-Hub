import { useState } from "react";
import type { WorldStateData } from "../../lib/worldStateCache";
import {
    BUCKET_LABEL,
    NETRACELLS_TASK_ID,
    URG_TITLE,
    type Bucket,
    type TaskDef,
    type TimeMode,
} from "./resetTrackerData";
import {
    fmtAbs,
    fmtFixedUTC,
    getBucketSub,
    getCompletedTaskCount,
    getTaskDeadlineLine,
    getTaskDescription,
    getTaskRenderState,
} from "./resetTrackerTime";
export function CheckIcon() {
    return (
        <svg className="w-3 h-3 text-emerald-400" viewBox="0 0 24 24" fill="none">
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
}: {
    runs: number;
    onChange: (n: number) => void;
    description: string;
}) {
    const done = runs >= 5;
    return (
        <div
            className={[
                "flex items-start gap-2.5 px-3 py-2.5 rounded-xl border transition-colors w-full",
                done
                    ? "border-emerald-900/30 bg-emerald-950/10"
                    : "border-transparent hover:border-slate-700 hover:bg-slate-900/50",
            ].join(" ")}
        >
            <div
                className={[
                    "flex-shrink-0 w-4 h-4 mt-0.5 rounded border flex items-center justify-center",
                    done ? "border-emerald-800 bg-emerald-950/30" : "border-slate-600 bg-slate-900",
                ].join(" ")}
            >
                {done && <CheckIcon />}
            </div>
            <div className="min-w-0 flex-1">
                <div className={`text-sm font-medium leading-tight ${done ? "text-emerald-500" : "text-[color:var(--wf-text)]"}`}>
                    Netracells
                </div>
                <div className="text-xs text-[color:var(--wf-text-dim)] mt-0.5 leading-snug">{description}</div>
                <div className="flex items-center gap-1.5 mt-1.5">
                    {Array.from({ length: 5 }, (_, i) => {
                        const filled = i < runs;
                        return (
                            <button
                                key={i}
                                title={`${i + 1} / 5`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onChange(filled && i === runs - 1 ? runs - 1 : i + 1);
                                }}
                                className={[
                                    "w-5 h-5 rounded-full border text-[10px] font-semibold transition-all flex items-center justify-center",
                                    filled
                                        ? "border-emerald-700 bg-emerald-800 text-emerald-200 hover:bg-emerald-700"
                                        : "border-slate-600 bg-slate-900 text-[color:var(--wf-text-dim)] hover:border-slate-400 hover:text-[color:var(--wf-text-muted)]",
                                ].join(" ")}
                            >
                                {i + 1}
                            </button>
                        );
                    })}
                    <span className={`ml-1 text-xs tabular-nums ${done ? "text-emerald-400" : "text-[color:var(--wf-text-dim)]"}`}>
                        {runs}/5
                    </span>
                </div>
            </div>
        </div>
    );
}

// Renders a flat list of tasks for a single sub-section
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
}: {
    tasks: TaskDef[];
    completedIds: string[];
    onToggle: (id: string) => void;
    netracellRuns?: number;
    onNetracellChange?: (n: number) => void;
    timeMode: TimeMode;
    worldState: WorldStateData | null;
    now: Date;
    inlineHints?: Record<string, React.ReactNode>;
    expandableHints?: Record<string, React.ReactNode>;
}) {
    const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
    const runs = netracellRuns ?? 0;

    const toggleExpand = (id: string) => {
        setExpandedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const pending = tasks.filter((t) => getTaskRenderState(t, completedIds, runs) === "pending");
    const completed = tasks.filter((t) => getTaskRenderState(t, completedIds, runs) !== "pending");
    const expandableTaskIds = tasks.filter(t => !!expandableHints?.[t.id]).map(t => t.id);

    if (tasks.length === 0) {
        return (
            <div className="px-3 py-4 text-sm text-[color:var(--wf-text-dim)] text-center">
                No tasks unlocked for this window
            </div>
        );
    }

    const renderTaskBody = (
        t: TaskDef,
        description: string,
        labelClass: string,
        checkboxNode: React.ReactNode,
        outerClass: string,
        deadlineLine: string | null,
        onClickToggle?: () => void,
    ) => {
        const hasExpandable = !!expandableHints?.[t.id];
        const isExpanded = expandedIds.has(t.id);
        const hasInline = !!inlineHints?.[t.id];

        return (
            <div key={t.id} className={`rounded-xl border transition-colors w-full overflow-hidden ${outerClass}`}>
                <div className="flex items-start">
                    {onClickToggle ? (
                        <button
                            className="flex items-start gap-2.5 flex-1 min-w-0 px-3 py-2.5 text-left"
                            onClick={onClickToggle}
                        >
                            {checkboxNode}
                            <div className="min-w-0 flex-1">
                                <div className={`text-sm font-medium leading-tight ${labelClass}`}>{t.label}</div>
                                <div className="text-xs text-[color:var(--wf-text-dim)] mt-0.5 leading-snug">{description}</div>
                                {deadlineLine && <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-1">{deadlineLine}</div>}
                            </div>
                        </button>
                    ) : (
                        <div className="flex items-start gap-2.5 flex-1 min-w-0 px-3 py-2.5">
                            {checkboxNode}
                            <div className="min-w-0 flex-1">
                                <div className={`text-sm font-medium leading-tight ${labelClass}`}>{t.label}</div>
                                <div className="text-xs text-[color:var(--wf-text-dim)] mt-0.5 leading-snug">{description}</div>
                                {deadlineLine && <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-1">{deadlineLine}</div>}
                            </div>
                        </div>
                    )}
                    {hasExpandable && (
                        <button
                            onClick={(e) => { e.stopPropagation(); toggleExpand(t.id); }}
                            className="flex-shrink-0 px-2 py-3 text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text-muted)] transition-colors self-start"
                            title={isExpanded ? "Hide details" : "Show details"}
                        >
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-150 ${isExpanded ? "rotate-180" : ""}`} />
                        </button>
                    )}
                </div>
                {hasInline && (
                    <div className="px-3 pb-2.5">
                        {inlineHints![t.id]}
                    </div>
                )}
                {hasExpandable && isExpanded && (
                    <div className="px-3 pb-2.5 pt-1.5 border-t border-slate-800/60">
                        {expandableHints![t.id]}
                    </div>
                )}
            </div>
        );
    };

    return (
        <div className="space-y-2">
            {expandableTaskIds.length > 0 && (
                <div className="flex justify-end gap-2 px-1">
                    <button
                        onClick={() => setExpandedIds(new Set(expandableTaskIds))}
                        className="text-[10px] rounded-full border border-slate-700 px-2.5 py-1 text-[color:var(--wf-text-muted)] hover:border-slate-500 hover:text-[color:var(--wf-text)] transition-colors"
                    >
                        Expand All
                    </button>
                    <button
                        onClick={() => setExpandedIds(new Set())}
                        className="text-[10px] rounded-full border border-slate-700 px-2.5 py-1 text-[color:var(--wf-text-muted)] hover:border-slate-500 hover:text-[color:var(--wf-text)] transition-colors"
                    >
                        Collapse All
                    </button>
                </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1">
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
                        />
                    );
                }

                return renderTaskBody(
                    t,
                    description,
                    "text-[color:var(--wf-text)]",
                    <div className="flex-shrink-0 w-4 h-4 mt-0.5 rounded border border-slate-600 bg-slate-900" />,
                    "border-transparent hover:border-slate-700 hover:bg-slate-900/50",
                    deadlineLine,
                    () => onToggle(t.id),
                );
            })}

            {completed.length > 0 && (
                <div className="col-span-full flex items-center gap-3 py-1 px-1">
                    <div className="flex-1 h-px bg-slate-800" />
                    <span className="text-[11px] text-[color:var(--wf-text-dim)]">Completed · {completed.length}</span>
                    <div className="flex-1 h-px bg-slate-800" />
                </div>
            )}

            {completed.map((t) => {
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
                        />
                    );
                }

                if (state === "auto_blocked") {
                    return renderTaskBody(
                        t,
                        description,
                        "text-amber-300 line-through",
                        <div className="flex-shrink-0 w-4 h-4 mt-0.5 rounded border border-amber-800/50 bg-amber-950/20 flex items-center justify-center">
                            <svg className="w-3 h-3 text-amber-400" viewBox="0 0 24 24" fill="none">
                                <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
                            </svg>
                        </div>,
                        "border-amber-900/30 bg-amber-950/10 opacity-80",
                        deadlineLine,
                        undefined, // no toggle
                    );
                }

                return renderTaskBody(
                    t,
                    description,
                    "text-emerald-500",
                    <div className="flex-shrink-0 w-4 h-4 mt-0.5 rounded border border-emerald-800 bg-emerald-950/30 flex items-center justify-center">
                        <CheckIcon />
                    </div>,
                    "border-emerald-900/30 bg-emerald-950/10 opacity-70 hover:opacity-100",
                    deadlineLine,
                    () => onToggle(t.id),
                );
            })}
            </div>
        </div>
    );
}

// Standard single-bucket task panel (primary, secondary, weekly)
export function TaskPanel({
    bucket,
    tasks,
    completedIds,
    tier,
    onToggle,
    onClear,
    timeMode,
    worldState,
    now,
    netracellRuns,
    onNetracellChange,
    inlineHints,
    expandableHints,
}: {
    bucket: Bucket;
    tasks: TaskDef[];
    completedIds: string[];
    tier: string;
    onToggle: (id: string) => void;
    onClear: () => void;
    timeMode: TimeMode;
    worldState: WorldStateData | null;
    now: Date;
    netracellRuns?: number;
    onNetracellChange?: (n: number) => void;
    inlineHints?: Record<string, React.ReactNode>;
    expandableHints?: Record<string, React.ReactNode>;
}) {
    const runs = netracellRuns ?? 0;
    const done = getCompletedTaskCount(tasks, completedIds, runs);
    const allDone = tasks.length > 0 && done === tasks.length;

    return (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/40 overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 bg-slate-950/60">
                <div>
                    <div className={`text-xs font-semibold uppercase tracking-wider ${URG_TITLE[tier]}`}>
                        {BUCKET_LABEL[bucket]}
                    </div>
                    <div className="text-xs text-[color:var(--wf-text-dim)] mt-0.5">{getBucketSub(timeMode)[bucket]}</div>
                </div>
                <div className="flex items-center gap-2">
                    <span className={`text-xs px-2 py-0.5 rounded-full border ${allDone ? "border-emerald-800 text-emerald-400" : "border-slate-700 text-[color:var(--wf-text-muted)]"}`}>
                        {done}/{tasks.length}
                    </span>
                    <button
                        className="text-xs text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)] border border-slate-700 hover:border-slate-600 rounded px-2 py-0.5 transition-colors"
                        onClick={onClear}
                    >
                        Clear
                    </button>
                </div>
            </div>
            {tasks.length === 0 ? (
                <div className="px-4 py-6 text-sm text-[color:var(--wf-text-dim)] text-center">No tasks unlocked for this reset window</div>
            ) : (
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
                    />
                </div>
            )}
        </div>
    );
}

// Conclave panel — renders two internal sections: Daily and Weekly
export function ConclavePanel({
    dailyTasks,
    weeklyTasks,
    completedDailyIds,
    completedWeeklyIds,
    tier,
    nextDailyReset,
    nextWeeklyReset,
    timeMode,
    onToggleDaily,
    onToggleWeekly,
    onClearDaily,
    onClearWeekly,
    inlineHints,
    expandableHints,
}: {
    dailyTasks: TaskDef[];
    weeklyTasks: TaskDef[];
    completedDailyIds: string[];
    completedWeeklyIds: string[];
    tier: string;
    nextDailyReset: Date;
    nextWeeklyReset: Date;
    timeMode: TimeMode;
    onToggleDaily: (id: string) => void;
    onToggleWeekly: (id: string) => void;
    onClearDaily: () => void;
    onClearWeekly: () => void;
    inlineHints?: Record<string, React.ReactNode>;
    expandableHints?: Record<string, React.ReactNode>;
}) {
    const dailyDone = getCompletedTaskCount(dailyTasks, completedDailyIds, 0);
    const weeklyDone = getCompletedTaskCount(weeklyTasks, completedWeeklyIds, 0);
    const totalDone = dailyDone + weeklyDone;
    const totalTasks = dailyTasks.length + weeklyTasks.length;
    const allDone = totalTasks > 0 && totalDone === totalTasks;

    return (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/40 overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 bg-slate-950/60">
                <div>
                    <div className={`text-xs font-semibold uppercase tracking-wider ${URG_TITLE[tier]}`}>
                        Conclave
                    </div>
                    <div className="text-xs text-[color:var(--wf-text-dim)] mt-0.5">Daily 16:00 UTC · Weekly Fri 00:00 UTC</div>
                </div>
                <span className={`text-xs px-2 py-0.5 rounded-full border ${allDone ? "border-emerald-800 text-emerald-400" : "border-slate-700 text-[color:var(--wf-text-muted)]"}`}>
                    {totalDone}/{totalTasks}
                </span>
            </div>

            <div className="p-3 flex flex-col gap-4">
                <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                        <div>
                            <span className="text-xs font-semibold text-[color:var(--wf-text)]">Daily</span>
                            <span className="ml-2 text-xs text-[color:var(--wf-text-dim)]">resets {fmtAbs(nextDailyReset, timeMode)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="text-xs text-[color:var(--wf-text-dim)]">{dailyDone}/{dailyTasks.length}</span>
                            <button
                                className="text-xs text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)] border border-slate-700 hover:border-slate-600 rounded px-2 py-0.5 transition-colors"
                                onClick={onClearDaily}
                            >
                                Clear
                            </button>
                        </div>
                    </div>
                    <TaskList tasks={dailyTasks} completedIds={completedDailyIds} onToggle={onToggleDaily} timeMode={timeMode} worldState={null} now={nextDailyReset} inlineHints={inlineHints} expandableHints={expandableHints} />
                </div>

                <div className="h-px bg-slate-800" />

                <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                        <div>
                            <span className="text-xs font-semibold text-[color:var(--wf-text)]">Weekly</span>
                            <span className="ml-2 text-xs text-[color:var(--wf-text-dim)]">resets {fmtAbs(nextWeeklyReset, timeMode)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="text-xs text-[color:var(--wf-text-dim)]">{weeklyDone}/{weeklyTasks.length}</span>
                            <button
                                className="text-xs text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)] border border-slate-700 hover:border-slate-600 rounded px-2 py-0.5 transition-colors"
                                onClick={onClearWeekly}
                            >
                                Clear
                            </button>
                        </div>
                    </div>
                    <TaskList tasks={weeklyTasks} completedIds={completedWeeklyIds} onToggle={onToggleWeekly} timeMode={timeMode} worldState={null} now={nextWeeklyReset} inlineHints={inlineHints} expandableHints={expandableHints} />
                </div>
            </div>
        </div>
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
        { key: "eight_hour", label: BUCKET_LABEL.eight_hour, sub: bucketSub.eight_hour, tasks: eligibleTasks.filter((t) => t.bucket === "eight_hour") },
        { key: "secondary_daily", label: BUCKET_LABEL.secondary_daily, sub: bucketSub.secondary_daily, tasks: eligibleTasks.filter((t) => t.bucket === "secondary_daily") },
        { key: "weekly_monday", label: BUCKET_LABEL.weekly_monday, sub: bucketSub.weekly_monday, tasks: eligibleTasks.filter((t) => t.bucket === "weekly_monday") },
        { key: "four_day", label: BUCKET_LABEL.four_day, sub: bucketSub.four_day, tasks: eligibleTasks.filter((t) => t.bucket === "four_day") },
        { key: "rotation", label: BUCKET_LABEL.rotation, sub: bucketSub.rotation, tasks: eligibleTasks.filter((t) => t.bucket === "rotation") },
        { key: "conclave", label: "Conclave", sub: `Daily ${fmtFixedUTC(16, 0, timeMode)} · Weekly Fri`, tasks: eligibleTasks.filter((t) => t.bucket === "conclave") },
    ].filter((g) => g.tasks.length > 0);

    return (
        <div className="rounded-2xl border border-slate-700 bg-slate-900/50 p-4 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <div className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Customize visible tasks</div>
                    <div className="text-xs text-[color:var(--wf-text-muted)] mt-1">Uncheck tasks you never want to see. Changes are saved automatically.</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    {hiddenCount > 0 && (
                        <button
                            className="text-xs border border-slate-600 text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)] hover:border-slate-500 rounded px-2.5 py-1 transition-colors"
                            onClick={onShowAll}
                        >
                            Show all ({hiddenCount} hidden)
                        </button>
                    )}
                    {visibleCount > 0 && (
                        <button
                            className="text-xs border border-slate-600 text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)] hover:border-slate-500 rounded px-2.5 py-1 transition-colors"
                            onClick={onHideAll}
                        >
                            Hide all
                        </button>
                    )}
                </div>
            </div>

            {groups.map(({ key, label, sub, tasks }) => (
                <div key={key}>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-text-dim)] mb-2">
                        {label}
                        {sub && <span className="ml-1.5 normal-case tracking-normal font-normal text-[color:var(--wf-text-dim)]">{sub}</span>}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1">
                        {tasks.map((t) => {
                            const hidden = hiddenTaskIds.includes(t.id);
                            return (
                                <button
                                    key={t.id}
                                    onClick={() => onToggle(t.id)}
                                    className={[
                                        "flex items-start gap-2.5 px-3 py-2.5 rounded-xl border text-left w-full transition-all",
                                        hidden
                                            ? "border-slate-800 bg-slate-950/20 opacity-40 hover:opacity-70"
                                            : "border-slate-700 bg-slate-800/30 hover:bg-slate-800/50",
                                    ].join(" ")}
                                >
                                    <div
                                        className={[
                                            "flex-shrink-0 w-4 h-4 mt-0.5 rounded border flex items-center justify-center transition-colors",
                                            hidden ? "border-slate-700 bg-slate-900" : "border-slate-400 bg-slate-600",
                                        ].join(" ")}
                                    >
                                        {!hidden && (
                                            <svg className="w-2.5 h-2.5 text-[color:var(--wf-text-strong)]" viewBox="0 0 24 24" fill="none">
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
                                        <div className="text-xs text-[color:var(--wf-text-dim)] mt-0.5 leading-snug">{t.description}</div>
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
