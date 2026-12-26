import { useId, useMemo, useRef, useState } from "react";
import type { CalendarEvent, WorldStateData } from "../../lib/worldStateCache";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";
import { calendarEventCompletionKey } from "../../domain/logic/calendarCompletionKey";
import { useTrackerStore } from "../../store/store";

const EMPTY_DONE_ACTIVITIES: string[] = [];

export function WsChip({ children, color = "text-[color:var(--wf-text-muted)]", bg = "bg-[color:var(--wf-surface-2)]", border = "border-[color:var(--wf-border-strong)]" }: {
    children: React.ReactNode; color?: string; bg?: string; border?: string;
}) {
    return (
        <span className={`inline-block rounded-full border px-1.5 py-px text-[11px] font-medium leading-tight ${color} ${bg} ${border}`}>
            {children}
        </span>
    );
}

// ─── Calendar helpers + modal ────────────────────────────────────────────────────

function CalEventCard({
    ev,
    done,
    onToggle,
}: {
    ev: CalendarEvent;
    done?: boolean;
    onToggle?: () => void;
}) {
    const meta = CAL_EVENT_META[ev.type];

    // Birthday days: show a cake and name only — no gameplay detail to display
    if (ev.type === "Birthday") {
        return (
            <div className="rounded-lg border border-pink-500/35 bg-pink-500/10 px-3 py-2.5 flex items-center gap-2.5">
                <span className="text-xl leading-none">🎂</span>
                <div className="text-sm text-[color:var(--wf-text-strong)] font-medium">{ev.title}</div>
            </div>
        );
    }

    return (
        <div className={[
            "rounded-lg border px-3 py-2.5 transition-colors",
            done
                ? "border-emerald-600/40 bg-emerald-500/10"
                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]",
        ].join(" ")}>
            {/* Category label */}
            <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-1.5">
                    <div className={`w-2 h-2 rounded-full shrink-0 ${meta?.dot ?? "bg-[color:var(--wf-text-dim)]"}`} />
                    <div className={`text-xs font-semibold ${meta?.textColor ?? "text-[color:var(--wf-text-muted)]"}`}>{meta?.label ?? (ev.type || "Event")}</div>
                </div>
                {onToggle && (
                    <button
                        type="button"
                        onClick={onToggle}
                        aria-pressed={Boolean(done)}
                        className={[
                            "min-h-8 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                            done
                                ? "border-emerald-600/50 bg-emerald-500/15 text-[color:var(--wf-success)]"
                                : "border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                        ].join(" ")}
                    >
                        {done ? "✓ Done" : "Mark done"}
                    </button>
                )}
            </div>

            {/* Title — what the challenge/override is called */}
            {ev.title && (
                <div className={["text-sm font-medium leading-snug", done ? "text-[color:var(--wf-text-muted)] line-through" : "text-[color:var(--wf-text-strong)]"].join(" ")}>
                    {ev.title}
                </div>
            )}

            {/* Description — what the player actually has to do, or what the override does */}
            {ev.description && <div className="text-xs text-[color:var(--wf-text-muted)] mt-1 leading-snug">{ev.description}</div>}

            {/* Reward */}
            {ev.reward && (
                <div className="mt-2 flex items-center gap-1.5">
                    <span className="text-[10px] text-[color:var(--wf-text-dim)]">Reward:</span>
                    <span className="text-[10px] text-[color:var(--wf-warning)] font-medium">{ev.reward}</span>
                </div>
            )}
        </div>
    );
}

const CAL_EVENT_META: Record<string, { dot: string; label: string; textColor: string }> = {
    "To Do":      { dot: "bg-sky-500",    label: "To Do",      textColor: "text-[color:var(--wf-info)]"        },
    "Big Prize!": { dot: "bg-amber-500",  label: "Big Prize!", textColor: "text-[color:var(--wf-warning)]"     },
    "Override":   { dot: "bg-violet-500", label: "Override",   textColor: "text-[color:var(--wf-accent-text)]" },
    "Birthday":   { dot: "bg-pink-500",   label: "Birthday",   textColor: "text-[color:var(--wf-text-strong)]" },
};

type CalEntry = { dayIndex: number; date: Date; events: CalendarEvent[] };
type MonthGroup = { key: string; label: string; startDow: number; daysInMonth: number; entries: Map<number, CalEntry> };

function parseCalDate(dateStr: string): Date | null {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? null : d;
}

function groupCalendarByMonth(days: NonNullable<WorldStateData["calendar"]>["days"]): MonthGroup[] {
    const groups = new Map<string, MonthGroup>();
    days.forEach((day, idx) => {
        const d = parseCalDate(day.date);
        if (!d) return;
        const year = d.getUTCFullYear();
        const month = d.getUTCMonth();
        const key = `${year}-${String(month + 1).padStart(2, "0")}`;
        if (!groups.has(key)) {
            const firstOfMonth = new Date(Date.UTC(year, month, 1));
            const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
            const label = firstOfMonth.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
            groups.set(key, { key, label, startDow: firstOfMonth.getUTCDay(), daysInMonth, entries: new Map() });
        }
        groups.get(key)!.entries.set(d.getUTCDate(), { dayIndex: idx, date: d, events: Array.isArray(day.events) ? day.events : [] });
    });
    return Array.from(groups.values()).sort((a, b) => a.key.localeCompare(b.key));
}

const DOW_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export function TrackerCalendarModal({ calendar, onClose }: {
    calendar: NonNullable<WorldStateData["calendar"]>;
    onClose: () => void;
}) {
    const doneActivityInstances = useTrackerStore(
        (s) => s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_DONE_ACTIVITIES,
    );
    const setActivityDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const closeBtnRef = useRef<HTMLButtonElement | null>(null);
    const titleId = useId();
    useAccessibleDialog({ isOpen: true, onClose, dialogRef, initialFocusRef: closeBtnRef });
    const [selectedEntry, setSelectedEntry] = useState<CalEntry | null>(null);
    const months = useMemo(() => groupCalendarByMonth(calendar.days ?? []), [calendar.days]);
    const todayDayIndex = calendar.currentDay !== undefined ? Number(calendar.currentDay) : -1;
    const seasonSubtitle = [
        calendar.season ? `${calendar.season} Season` : null,
        calendar.yearIteration !== undefined ? `Year Iteration ${calendar.yearIteration}` : null,
    ]
        .filter(Boolean)
        .join(" · ");

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" aria-hidden="true" />
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                className="relative z-10 rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between px-5 py-4 border-b border-[color:var(--wf-border-subtle)] sticky top-0 bg-[color:var(--wf-surface-dialog)] z-10">
                    <div>
                        <h2 id={titleId} className="text-base font-semibold text-[color:var(--wf-text-strong)]">
                            1999 Calendar{seasonSubtitle ? ` · ${seasonSubtitle}` : " Season"}
                        </h2>
                        <div className="text-xs text-[color:var(--wf-text-dim)] mt-0.5">Weekly challenges, prizes, and Hex Override choices</div>
                    </div>
                    <button
                        ref={closeBtnRef}
                        type="button"
                        aria-label="Close 1999 Calendar dialog"
                        onClick={onClose}
                        className="min-h-11 min-w-11 flex items-center justify-center text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)] p-1 rounded-lg hover:bg-[color:var(--wf-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none">
                            <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        </svg>
                    </button>
                </div>

                {/* Legend */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2.5 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)]">
                    {Object.entries(CAL_EVENT_META).filter(([key]) => key !== "Birthday").map(([key, meta]) => (
                        <div key={key} className="flex items-center gap-1.5 whitespace-nowrap">
                            <div className={`w-2 h-2 shrink-0 rounded-full ${meta.dot}`} />
                            <span className={`text-[11px] font-medium ${meta.textColor}`}>{meta.label}</span>
                        </div>
                    ))}
                    <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="text-[11px] leading-none">🎂</span>
                        <span className="text-[11px] font-medium text-[color:var(--wf-text-strong)]">Birthday</span>
                    </div>
                    <span className="ml-auto text-[11px] text-[color:var(--wf-text-dim)]">Click a day for details</span>
                </div>

                {/* Content: calendar grids + side detail panel */}
                <div className="flex flex-col md:flex-row flex-1 min-h-0 overflow-hidden">

                    {/* Month grids — scrollable */}
                    <div className="flex-1 p-5 overflow-y-auto">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                            {months.map((month) => (
                                <div key={month.key}>
                                    <div className="text-sm font-semibold text-[color:var(--wf-text)] mb-3">{month.label}</div>
                                    <div className="grid grid-cols-7 mb-1">
                                        {DOW_LABELS.map((l) => (
                                            <div key={l} className="text-center text-[10px] text-[color:var(--wf-text-dim)] font-medium py-1">{l}</div>
                                        ))}
                                    </div>
                                    <div className="grid grid-cols-7 gap-0.5">
                                        {Array.from({ length: month.startDow }, (_, i) => (
                                            <div key={`blank-${i}`} />
                                        ))}
                                        {Array.from({ length: month.daysInMonth }, (_, i) => {
                                            const dayNum = i + 1;
                                            const entry = month.entries.get(dayNum);
                                            const isToday = entry?.dayIndex === todayDayIndex;
                                            const isSelected = selectedEntry != null && selectedEntry.dayIndex === entry?.dayIndex;
                                            const eventKeys = entry ? entry.events.map((ev) => ev.type) : [];
                                            return (
                                                <button
                                                    key={dayNum}
                                                    onClick={() => entry && setSelectedEntry(isSelected ? null : entry)}
                                                    disabled={!entry}
                                                    className={[
                                                        "relative flex flex-col items-center rounded-lg py-1 px-0.5 min-h-[40px] transition-colors",
                                                        entry ? "hover:bg-[color:var(--wf-hover)] cursor-pointer" : "cursor-default",
                                                        isToday ? "ring-1 ring-blue-500/60 bg-[color:var(--wf-surface-2)]" : "",
                                                        isSelected ? "bg-[color:var(--wf-surface-strong)] ring-1 ring-slate-500" : "",
                                                    ].join(" ")}
                                                >
                                                    <span className={`text-[11px] font-medium ${isToday ? "text-blue-300" : entry ? "text-[color:var(--wf-text)]" : "text-[color:var(--wf-text-dim)]"}`}>
                                                        {dayNum}
                                                    </span>
                                                    {eventKeys.length > 0 && (
                                                        <div className="flex gap-0.5 mt-0.5 flex-wrap justify-center">
                                                            {eventKeys.map((k, ki) =>
                                                                k === "Birthday"
                                                                    ? <span key={ki} className="text-[9px] leading-none">🎂</span>
                                                                    : <div key={ki} className={`w-1.5 h-1.5 rounded-full ${CAL_EVENT_META[k]?.dot ?? "bg-[color:var(--wf-text-dim)]"}`} />
                                                            )}
                                                        </div>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Day detail — side panel on desktop, below on mobile */}
                    <div className={[
                        "md:w-72 shrink-0 overflow-y-auto border-[color:var(--wf-border-subtle)]",
                        selectedEntry ? "block border-t md:border-t-0 md:border-l" : "hidden md:flex md:border-l",
                    ].join(" ")}>
                        {selectedEntry ? (
                            <div className="p-4">
                                <div className="text-xs font-medium text-[color:var(--wf-text-muted)] mb-3">
                                    {selectedEntry.date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}
                                </div>
                                <div className="space-y-2">
                                    {selectedEntry.events.map((ev, i) => {
                                        const scopedKey = calendarEventCompletionKey(calendar, selectedEntry.dayIndex, i);
                                        const isDone = doneActivityInstances.includes(scopedKey);
                                        const completable = ev.type === "To Do" || ev.type === "Big Prize!";
                                        return (
                                            <CalEventCard
                                                key={scopedKey}
                                                ev={ev}
                                                done={completable ? isDone : false}
                                                onToggle={completable ? () => setActivityDone(scopedKey, !isDone) : undefined}
                                            />
                                        );
                                    })}
                                </div>
                            </div>
                        ) : (
                            <div className="flex-1 flex items-center justify-center text-xs text-[color:var(--wf-text-dim)] p-6 text-center">
                                Click a day to see event details
                            </div>
                        )}
                    </div>

                </div>
            </div>
        </div>
    );
}

export function CalendarHint({ calendar }: { calendar: NonNullable<WorldStateData["calendar"]> }) {
    const [open, setOpen] = useState(false);

    return (
        <>
            <div className="mt-1.5 flex items-center">
                <button
                    onClick={(e) => { e.stopPropagation(); setOpen(true); }}
                    type="button"
                    className="ml-auto flex items-center gap-1 text-[11px] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)] border border-[color:var(--wf-border-strong)] hover:border-[color:var(--wf-border-accent)] rounded px-2 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                >
                    <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none">
                        <rect x="3" y="4" width="18" height="18" rx="2" stroke="currentColor" strokeWidth="1.75" />
                        <path d="M16 2v4M8 2v4M3 10h18" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                    </svg>
                    View calendar
                </button>
            </div>
            {open && <TrackerCalendarModal calendar={calendar} onClose={() => setOpen(false)} />}
        </>
    );
}
