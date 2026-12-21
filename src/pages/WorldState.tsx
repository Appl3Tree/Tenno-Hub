// src/pages/WorldState.tsx
// World State page — tabbed layout: Overview | Fissures | Missions | Events
// Live world-state data from the community feed.

import { useEffect, useMemo, useState } from "react";
import { InfoHint } from "../ui/components/InfoHint";
import { useTrackerStore } from "../store/store";
import { WorkspaceAction, WorkspaceHero, WorkspacePillButton, WorkspaceSegmented, WorkspaceSegmentedButton, WorkspaceStat } from "../components/workspace/WorkspaceChrome";
import {
    fetchWorldState,
    alertCompletionKey,
    archonHuntCompletionKey,
    arbitrationCompletionKey,
    eventCompletionKey,
    getArchimedeaMeta,
    getCurrentNightwaveChallenges,
    getCurrentOrNextVoidTrader,
    getInvasionCompletionPercent,
    isWorldStateEntryActive,
    sortieCompletionKey,
    type WorldStateData,
    type Fissure,
    type WsCycle,
    type DuviriCycle,
    type Archimedea,
    type Calendar,
    type CalendarEvent,
    type Nightwave,
    type WorldStateRecord,
} from "../lib/worldStateCache";
import { useWorldStateNow, useWorldStateSnapshot } from "../lib/useWorldStateData";
import type { WorldStateCategoryKey } from "../domain/models/userState";
import { useVisibleWorldActivitySummary } from "../lib/useVisibleWorldActivitySummary";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { consumePendingWorldStateTarget } from "../lib/worldStateNavigation";
import { buildLiveOpportunities, buildWorldStateOpportunityIndex, isItemOwned, type WorldStateOpportunityIndex } from "../domain/logic/liveOpportunities";
import { WorldStatePulseRail } from "./worldState/WorldStatePulseRail";
import { WorldStateFissuresPanel } from "./worldState/WorldStateFissuresPanel";
import { WorldStateActivitiesPanel } from "./worldState/WorldStateActivitiesPanel";
import { WorldStateTradersPanel } from "./worldState/WorldStateTradersPanel";

const EMPTY_COMPLETION_IDS: string[] = [];
const EMPTY_BOOL_RECORD: Record<string, boolean> = {};
const EMPTY_GOAL_LIST: never[] = [];

function baroBadgeKey(itemName: string): string {
    return itemName.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function msToHms(ms: number): string {
    if (ms <= 0) return "Expired";
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    const d = Math.floor(h / 24);
    if (d > 0) return `${d}d ${String(h % 24).padStart(2, "0")}h ${String(m % 60).padStart(2, "0")}m`;
    if (h > 0) return `${h}h ${String(m % 60).padStart(2, "0")}m ${String(s % 60).padStart(2, "0")}s`;
    return `${String(m).padStart(2, "0")}m ${String(s % 60).padStart(2, "0")}s`;
}

function Countdown({ expiry, now, className }: { expiry: string; now: number; className?: string }) {
    return <span className={className}>{msToHms(new Date(expiry).getTime() - now)}</span>;
}

function formatAge(timestamp: string | number, now: number): string {
    const ageMs = Math.max(0, now - new Date(timestamp).getTime());
    const minutes = Math.floor(ageMs / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes}m ago`;
    return `${Math.floor(minutes / 60)}h ago`;
}
function OpportunityBadges({ badge }: { badge: WorldStateOpportunityIndex["byFissureId"][string] | undefined }) {
    if (!badge) return null;
    return (
        <span className="inline-flex flex-wrap items-center gap-1">
            {badge.labels.map((label) => (
                <span key={label} className="rounded-full border border-[color:var(--wf-selection-border)] bg-[color:var(--wf-selection)] px-1.5 py-px text-[9px] font-semibold text-[color:var(--wf-accent-text)]">
                    {label}
                </span>
            ))}
        </span>
    );
}

function WorldStateCompletionButton({ done, label, onToggle, compact = false }: {
    done: boolean;
    label: string;
    onToggle: () => void;
    compact?: boolean;
}) {
    const action = done ? "Mark as not done" : "Mark as done";
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-pressed={done}
            aria-label={`${action}: ${label}`}
            title={`${action}: ${label}`}
            className={[
                "shrink-0 rounded border transition-colors",
                compact ? "px-1 py-0.5 text-[10px]" : "px-1.5 py-1 text-xs",
                done
                    ? "border-[color:var(--wf-border-subtle)]/60 text-[color:var(--wf-text-disabled)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text)]"
                    : "border-transparent text-[color:var(--wf-text-disabled)] hover:border-emerald-800/50 hover:text-green-400",
            ].join(" ")}
        >
            {done ? "✕" : "✓"}
        </button>
    );
}

function CompletedActivitySummary({
    label,
    expiry,
    expiryLabel = "Ends",
    now,
    onUndo,
    trailing,
    embedded = false,
}: {
    label: string;
    expiry?: string;
    expiryLabel?: string;
    now: number;
    onUndo: () => void;
    trailing?: React.ReactNode;
    embedded?: boolean;
}) {
    return (
        <div
            className={[
                "flex items-center gap-2 px-3 py-2 bg-emerald-950/10",
                embedded ? "" : "rounded-xl border border-emerald-900/40",
            ].join(" ")}
        >
            <span className="text-green-500 text-sm shrink-0" aria-hidden="true">✓</span>
            <span className="min-w-0 flex-1 truncate text-xs text-[color:var(--wf-text-dim)] line-through">{label}</span>
            {trailing && <div className="shrink-0 flex items-center gap-1.5">{trailing}</div>}
            {expiry && <span className="shrink-0 text-[10px] text-[color:var(--wf-text-disabled)]">{expiryLabel && `${expiryLabel} `}<Countdown expiry={expiry} now={now} className="font-mono" /></span>}
            <WorldStateCompletionButton done label={label} onToggle={onUndo} compact />
        </div>
    );
}

function worldStateRecord(value: unknown): WorldStateRecord | null {
    return value && typeof value === "object" && !Array.isArray(value) ? value as WorldStateRecord : null;
}

function sourceDisplayName(value: unknown): string {
    if (typeof value !== "string") return "";
    const tail = value.split("/").filter(Boolean).at(-1) ?? value;
    return tail
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/_/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function recordText(record: WorldStateRecord | null, key: string): string {
    if (!record) return "";
    const value = record[key];
    if (typeof value === "string" || typeof value === "number") return String(value);
    const nested = worldStateRecord(value);
    if (!nested) return "";
    for (const candidate of ["name", "title", "description", "uniqueName"]) {
        const text = nested[candidate];
        if (typeof text === "string" && text) return sourceDisplayName(text);
    }
    return "";
}

function recordList(value: unknown): WorldStateRecord[] {
    return Array.isArray(value) ? value.map(worldStateRecord).filter((record): record is WorldStateRecord => !!record) : [];
}

// ── Visual lookups ─────────────────────────────────────────────────────────────

const CYCLE_VISUALS: Record<string, { label: string; color: string; dot: string }> = {
    day:     { label: "Day",             color: "text-amber-300",  dot: "bg-amber-400" },
    night:   { label: "Night",           color: "text-blue-300",   dot: "bg-blue-400" },
    warm:    { label: "Warm",            color: "text-orange-300", dot: "bg-orange-400" },
    cold:    { label: "Cold",            color: "text-cyan-300",   dot: "bg-cyan-400" },
    fass:    { label: "Fass",            color: "text-red-300",    dot: "bg-red-400" },
    vome:    { label: "Vome",            color: "text-violet-300", dot: "bg-violet-400" },
    grineer: { label: "Grineer Control", color: "text-red-300",    dot: "bg-red-400" },
    corpus:  { label: "Corpus Control",  color: "text-blue-300",   dot: "bg-blue-400" },
    anger:   { label: "Anger",           color: "text-red-300",    dot: "bg-red-400" },
    envy:    { label: "Envy",            color: "text-green-300",  dot: "bg-green-400" },
    fear:    { label: "Fear",            color: "text-violet-300", dot: "bg-violet-400" },
    joy:     { label: "Joy",             color: "text-yellow-300", dot: "bg-yellow-400" },
    sorrow:  { label: "Sorrow",          color: "text-[color:var(--wf-text)]",  dot: "bg-[color:var(--wf-text-disabled)]" },
    envy2:   { label: "Envy",            color: "text-teal-300",   dot: "bg-teal-400" },
};

function getVisual(state: string) {
    return CYCLE_VISUALS[state.toLowerCase()] ?? { label: state, color: "text-[color:var(--wf-text)]", dot: "bg-[color:var(--wf-text-disabled)]" };
}

const FACTION_COLORS: Record<string, string> = {
    Grineer:    "text-red-400",
    Corpus:     "text-blue-400",
    Infested:   "text-green-400",
    Infestation:"text-green-400",
    Corrupted:  "text-violet-400",
    Orokin:     "text-violet-400",
    Narmer:     "text-amber-400",
};

const TIER_COLORS: Record<string, string> = {
    Lith:    "bg-amber-900/40 text-amber-300 border-amber-700/50",
    Meso:    "bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] border-[color:var(--wf-border-subtle)]",
    Neo:     "bg-yellow-900/40 text-yellow-300 border-yellow-700/50",
    Axi:     "bg-violet-900/40 text-violet-300 border-violet-700/50",
    Requiem: "bg-red-900/40 text-red-300 border-red-700/50",
    Omnia:   "bg-pink-900/40 text-pink-300 border-pink-700/50",
};

const TIER_ORDER = ["Lith", "Meso", "Neo", "Axi", "Requiem", "Omnia"];

// ── Tab types ─────────────────────────────────────────────────────────────────

type Tab = "overview" | "fissures" | "missions" | "activities" | "traders";

// ── Overview tab ──────────────────────────────────────────────────────────────

function CycleCard({ name, cycle, nextLabel, now }: { name: string; cycle: WsCycle; nextLabel: string; now: number }) {
    const vis = getVisual(cycle.state);
    return (
        <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2.5 flex items-center justify-between gap-2">
            <div>
                <div className="text-[11px] text-[color:var(--wf-text-dim)] mb-0.5">{name}</div>
                <div className="flex items-center gap-1.5">
                    <span className={["w-2 h-2 rounded-full shrink-0", vis.dot].join(" ")} />
                    <span className={["text-sm font-semibold", vis.color].join(" ")}>{vis.label}</span>
                </div>
            </div>
            <div className="text-right">
                <div className="text-[10px] text-[color:var(--wf-text-dim)]">{nextLabel} in</div>
                <Countdown expiry={cycle.expiry} now={now} className="font-mono text-xs text-[color:var(--wf-text)]" />
            </div>
        </div>
    );
}

function DuviriCircuitPanel({ cycle }: { cycle: DuviriCycle }) {
    const normalGroup = cycle.choices.find((g) => g.category === "normal" || g.categoryKey?.includes("NORMAL"));
    const hardGroup   = cycle.choices.find((g) => g.category === "hard"   || g.categoryKey?.includes("HARD"));

    return (
        <div className="col-span-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/50 px-2.5 py-2 space-y-2">
            {normalGroup && (
                <div>
                    <div className="text-[10px] text-[color:var(--wf-text-dim)] mb-1">Normal — Warframe picks</div>
                    <div className="flex flex-wrap gap-1">
                        {normalGroup.choices.map((name, i) => (
                            <span key={i} className="rounded-full border border-blue-700/50 bg-blue-950/30 px-2 py-px text-[10px] text-blue-300 font-medium">
                                {name}
                            </span>
                        ))}
                    </div>
                </div>
            )}
            {hardGroup && (
                <div>
                    <div className="text-[10px] text-red-400/70 mb-1">Steel Path — Incarnon picks</div>
                    <div className="flex flex-wrap gap-1">
                        {hardGroup.choices.map((name, i) => (
                            <span key={i} className="rounded-full border border-red-700/50 bg-red-950/20 px-2 py-px text-[10px] text-red-300 font-medium">
                                {name}
                            </span>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

// ── 1999 Calendar modal ────────────────────────────────────────────────────────

const DOW_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const CAL_META: Record<string, { dot: string; label: string; textColor: string }> = {
    "To Do":      { dot: "bg-sky-400",    label: "To Do",      textColor: "text-sky-300"    },
    "Big Prize!": { dot: "bg-amber-400",  label: "Big Prize!", textColor: "text-amber-300"  },
    "Override":   { dot: "bg-violet-400", label: "Override",   textColor: "text-violet-300" },
    "Birthday":   { dot: "bg-pink-400",   label: "Birthday",   textColor: "text-pink-300"   },
};

type CalEntry = { dayIndex: number; date: Date; events: CalendarEvent[] };
type MonthGroup = { key: string; label: string; startDow: number; daysInMonth: number; entries: Map<number, CalEntry> };

function parseCalDate(dateStr: string): Date | null {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? null : d;
}

function groupCalendarByMonth(days: Calendar["days"]): MonthGroup[] {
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

function CalEventCard({ ev, done, onToggle }: { ev: CalendarEvent; done: boolean; onToggle: () => void }) {
    const meta = CAL_META[ev.type];
    if (ev.type === "Birthday") {
        return (
            <div className="rounded-lg border border-pink-900/40 bg-pink-950/20 px-3 py-2.5 flex items-center gap-2.5">
                <span className="text-xl leading-none">🎂</span>
                <div className="text-sm text-pink-200 font-medium">{ev.title}</div>
            </div>
        );
    }
    return (
        <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-input)]/60 px-3 py-2.5">
            <div className="flex items-center gap-1.5 mb-1.5">
                <div className={`w-2 h-2 rounded-full shrink-0 ${meta?.dot ?? "bg-[color:var(--wf-text-disabled)]"}`} />
                <div className={`text-xs font-semibold ${meta?.textColor ?? "text-[color:var(--wf-text-muted)]"}`}>{meta?.label ?? (ev.type || "Event")}</div>
            </div>
            {ev.title && <div className="text-sm text-[color:var(--wf-text)] font-medium leading-snug">{ev.title}</div>}
            {ev.description && <div className="text-xs text-[color:var(--wf-text-muted)] mt-1 leading-snug">{ev.description}</div>}
            {ev.reward && (
                <div className="mt-2 flex items-center gap-1.5">
                    <span className="text-[10px] text-[color:var(--wf-text-dim)]">Reward:</span>
                    <span className="text-[10px] text-amber-300 font-medium">{ev.reward}</span>
                </div>
            )}
            {ev.standing && (
                <div className="mt-1 text-[10px] text-cyan-300">Standing: {ev.standing}</div>
            )}
            {(ev.type === "To Do" || ev.type === "Big Prize!") && (
                <button
                    type="button"
                    onClick={onToggle}
                    className={`mt-2 rounded border px-1.5 py-0.5 text-[10px] transition-colors ${done
                        ? "border-emerald-700/50 bg-emerald-950/20 text-emerald-300"
                        : "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)]"}`}
                >
                    {done ? "✓ Done" : "To Do"}
                </button>
            )}
        </div>
    );
}


function CalendarModal({ calendar, onClose, doneActivityInstances, onToggleActivity }: {
    calendar: Calendar;
    onClose: () => void;
    doneActivityInstances: string[];
    onToggleActivity: (key: string, done: boolean) => void;
}) {
    const [selectedEntry, setSelectedEntry] = useState<CalEntry | null>(null);
    const months = useMemo(() => groupCalendarByMonth(calendar.days ?? []), [calendar.days]);
    const todayDayIndex = calendar.currentDay !== undefined ? Number(calendar.currentDay) : -1;

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                onClose();
            }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [onClose]);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
            <div
                role="dialog"
                aria-modal="true"
                aria-label="1999 Calendar"
                className="relative z-10 rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-input)] shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-4 border-b border-[color:var(--wf-border-subtle)] sticky top-0 bg-[color:var(--wf-surface-input)] z-10">
                    <div>
                        <div className="text-base font-semibold text-[color:var(--wf-text-strong)]">1999 Calendar</div>
                        {calendar.season && (
                            <div className="text-xs text-[color:var(--wf-text-dim)] mt-0.5">{calendar.season}</div>
                        )}
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close 1999 Calendar" className="min-h-10 min-w-10 flex items-center justify-center text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text)] p-1 rounded-lg hover:bg-[color:var(--wf-hover)] transition-colors">
                        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none">
                            <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        </svg>
                    </button>
                </div>

                {/* Legend */}
                <div className="flex flex-wrap items-center gap-3 sm:gap-5 px-4 sm:px-5 py-2.5 border-b border-[color:var(--wf-border-subtle)]/50 bg-[color:var(--wf-surface-input)]/80">
                    {Object.entries(CAL_META).filter(([key]) => key !== "Birthday").map(([key, meta]) => (
                        <div key={key} className="flex items-center gap-1.5">
                            <div className={`w-2 h-2 rounded-full ${meta.dot}`} />
                            <span className={`text-[11px] ${meta.textColor}`}>{meta.label}</span>
                        </div>
                    ))}
                    <div className="flex items-center gap-1.5">
                        <span className="text-[11px] leading-none">🎂</span>
                        <span className="text-[11px] text-pink-300">Birthday</span>
                    </div>
                    <span className="ml-auto text-[11px] text-[color:var(--wf-text-disabled)]">Click a day for details</span>
                </div>

                {/* Content: month grids + side detail panel */}
                <div className="flex flex-col md:flex-row flex-1 min-h-0 overflow-hidden">
                    {/* Month grids — scrollable */}
                    <div className="flex-1 p-5 overflow-y-auto">
                        {calendar.days.length === 0 ? (
                            <div className="text-xs text-[color:var(--wf-text-dim)] text-center py-8">No calendar data available.</div>
                        ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                                {months.map((month) => (
                                    <div key={month.key}>
                                        <div className="text-sm font-semibold text-[color:var(--wf-text)] mb-3">{month.label}</div>
                                        <div className="grid grid-cols-7 mb-1">
                                            {DOW_LABELS.map((l) => (
                                                <div key={l} className="text-center text-[10px] text-[color:var(--wf-text-disabled)] font-medium py-1">{l}</div>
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
                                                            isToday ? "ring-1 ring-[color:var(--wf-accent-primary)]/60 bg-[color:var(--wf-surface-strong)]" : "",
                                                            isSelected ? "bg-[color:var(--wf-selection)] ring-1 ring-[color:var(--wf-border-strong)]" : "",
                                                        ].join(" ")}
                                                    >
                                                        <span className={`text-[11px] font-medium ${isToday ? "text-blue-300" : entry ? "text-[color:var(--wf-text)]" : "text-[color:var(--wf-text-disabled)]"}`}>
                                                            {dayNum}
                                                        </span>
                                                        {eventKeys.length > 0 && (
                                                            <div className="flex gap-0.5 mt-0.5 flex-wrap justify-center">
                                                                {eventKeys.map((k, ki) =>
                                                                    k === "Birthday"
                                                                        ? <span key={ki} className="text-[9px] leading-none">🎂</span>
                                                                        : <div key={ki} className={`w-1.5 h-1.5 rounded-full ${CAL_META[k]?.dot ?? "bg-[color:var(--wf-text-disabled)]"}`} />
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
                        )}
                    </div>

                    {/* Day detail side panel */}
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
                                        const key = `calendar:${selectedEntry.dayIndex}:${i}`;
                                        return (
                                            <CalEventCard
                                                key={i}
                                                ev={ev}
                                                done={doneActivityInstances.includes(key)}
                                                onToggle={() => onToggleActivity(key, !doneActivityInstances.includes(key))}
                                            />
                                        );
                                    })}
                                </div>
                            </div>
                        ) : (
                            <div className="flex-1 flex items-center justify-center text-xs text-[color:var(--wf-text-disabled)] p-6 text-center">
                                Click a day to see event details
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

function PulseRailContent({ data }: { data: WorldStateData }) {
    const now = useWorldStateNow();
    const [calendarOpen, setCalendarOpen] = useState(false);
    const [circuitOpen, setCircuitOpen] = useState(false);
    const [baroScheduleOpen, setBaroScheduleOpen] = useState(false);
    const [sortieExpanded, setSortieExpanded] = useState(false);
    const [archonExpanded, setArchonExpanded] = useState(false);
    const [expandedArchs, setExpandedArchs] = useState<Record<string, boolean>>({});
    const doneActivityInstances = useTrackerStore((s) => s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_COMPLETION_IDS);
    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);
    const sortieKey = data.sortie ? sortieCompletionKey(data.sortie) : null;
    const archonHuntKey = data.archonHunt ? archonHuntCompletionKey(data.archonHunt) : null;
    const arbitrationKey = data.arbitration ? arbitrationCompletionKey(data.arbitration) : null;
    const sortieDone = !!sortieKey && doneActivityInstances.includes(sortieKey);
    const archonHuntDone = !!archonHuntKey && doneActivityInstances.includes(archonHuntKey);
    const arbitrationDone = !!arbitrationKey && doneActivityInstances.includes(arbitrationKey);

    const cycles: Array<{ name: string; cycle: WsCycle; nextLabel: string }> = [
        data.cetusCycle   && { name: "Cetus",         cycle: data.cetusCycle,   nextLabel: data.cetusCycle.state   === "day"  ? "Night" : "Day"  },
        data.vallisCycle  && { name: "Orb Vallis",    cycle: data.vallisCycle,  nextLabel: data.vallisCycle.state  === "warm" ? "Cold"  : "Warm" },
        data.cambionCycle && { name: "Cambion Drift", cycle: data.cambionCycle, nextLabel: data.cambionCycle.state === "fass" ? "Vome"  : "Fass" },
        data.zarimanCycle && { name: "Zariman",       cycle: data.zarimanCycle, nextLabel: "Next" },
        data.earthCycle   && { name: "Earth",         cycle: data.earthCycle,   nextLabel: data.earthCycle.state   === "day"  ? "Night" : "Day"  },
    ].filter(Boolean) as Array<{ name: string; cycle: WsCycle; nextLabel: string }>;

    const baroWindow = getCurrentOrNextVoidTrader(data.voidTraders, now);
    const baro = baroWindow?.trader ?? data.voidTrader;
    const baroActive = baroWindow ? baroWindow.active : (baro ? isWorldStateEntryActive(baro, now) : false);
    const varziaActive = data.vaultTrader ? isWorldStateEntryActive(data.vaultTrader, now) : false;
    const baroDue = baro && !baroActive && new Date(baro.activation).getTime() > now;

    const cp = data.constructionProgress;
    const activeArchs = data.archimedeas.filter((a) =>
        isWorldStateEntryActive({ expiry: a.endDate, expired: a.expired }, now),
    );
    const activeKuva = data.kuva.filter((mission) => isWorldStateEntryActive(mission, now));
    const kuvaFloodCount = activeKuva.filter((mission) => mission.isFlood).length;
    const activeSyndicates = data.syndicateMissions.filter((m) => isWorldStateEntryActive(m, now) && (m.jobs.length > 0 || m.nodes.length > 0));
    const descendia = worldStateRecord(data.descendia);
    const descendiaChallenges = recordList(descendia?.challenges);
    const initiative = worldStateRecord(data.clanWeeklyInitiative);
    const initiativeRewards = recordList(initiative?.rewwards ?? initiative?.rewards);
    const faceoff = worldStateRecord(data.faceoffBonus);
    const conclave = data.conclaveChallenges.filter((challenge) => isWorldStateEntryActive(challenge, now));
    const currentDeals = data.dailyDeals.filter((deal) => isWorldStateEntryActive(deal, now));
    const currentGlobalUpgrades = data.globalUpgrades.filter((upgrade) => isWorldStateEntryActive(upgrade, now));
    const sentientActive = !!(data.sentientOutposts && isWorldStateEntryActive(data.sentientOutposts, now));

    const hasPriorityMissions = Boolean(
        (data.sortie && isWorldStateEntryActive(data.sortie, now))
        || (data.archonHunt && isWorldStateEntryActive(data.archonHunt, now))
        || (data.arbitration && isWorldStateEntryActive(data.arbitration, now))
        || activeArchs.length > 0,
    );
    const hasSpecialRotations = Boolean(descendia || initiative || faceoff || conclave.length > 0);
    const hasNews = Boolean(data.news.length > 0 || (data.kinepage && typeof data.kinepage.message === "string"));
    const hasSecondary = activeKuva.length > 0 || activeSyndicates.length > 0 || hasSpecialRotations || hasNews;

    return (
        <div className="space-y-3">
            {calendarOpen && data.calendar && (
                <CalendarModal
                    calendar={data.calendar}
                    onClose={() => setCalendarOpen(false)}
                    doneActivityInstances={doneActivityInstances}
                    onToggleActivity={setWorldStateActivityInstanceDone}
                />
            )}

            {/* Open-world cycles — compact 2-col grid */}
            <section className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[11px] font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">Open-World Cycles</h2>
                    {data.calendar && (
                        <button
                            type="button"
                            onClick={() => setCalendarOpen(true)}
                            className="inline-flex items-center gap-1 rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text)] transition-colors"
                            title="1999 Calendar"
                        >
                            <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                            </svg>
                            1999 Calendar
                        </button>
                    )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                    {cycles.map(({ name, cycle, nextLabel }) => {
                        const vis = getVisual(cycle.state);
                        return (
                            <div
                                key={name}
                                className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5"
                            >
                                <div className="flex items-center justify-between gap-1">
                                    <span className="truncate text-[10px] text-[color:var(--wf-text-dim)]">{name}</span>
                                    <span className="shrink-0 text-[9px] text-[color:var(--wf-text-disabled)]">→ {nextLabel}</span>
                                </div>
                                <div className="mt-0.5 flex items-baseline justify-between gap-1.5">
                                    <span className="min-w-0 flex items-center gap-1.5">
                                        <span className={["w-1.5 h-1.5 rounded-full shrink-0", vis.dot].join(" ")} />
                                        <span className={["truncate text-xs font-semibold", vis.color].join(" ")}>{vis.label}</span>
                                    </span>
                                    <Countdown expiry={cycle.expiry} now={now} className="shrink-0 font-mono text-[11px] text-[color:var(--wf-text)]" />
                                </div>
                            </div>
                        );
                    })}

                    {data.duviriCycle && (() => {
                        const vis = getVisual(data.duviriCycle.state);
                        return (
                            <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5">
                                <div className="flex items-center justify-between gap-1">
                                    <span className="truncate text-[10px] text-[color:var(--wf-text-dim)]">Duviri</span>
                                    {data.duviriCycle.choices.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setCircuitOpen((v) => !v)}
                                            aria-expanded={circuitOpen}
                                            className="shrink-0 text-[10px] font-medium text-violet-400 hover:text-violet-300 transition-colors"
                                        >
                                            Circuit {circuitOpen ? "▾" : "▸"}
                                        </button>
                                    )}
                                </div>
                                <div className="mt-0.5 flex items-baseline justify-between gap-1.5">
                                    <span className="min-w-0 flex items-center gap-1.5">
                                        <span className={["w-1.5 h-1.5 rounded-full shrink-0", vis.dot].join(" ")} />
                                        <span className={["truncate text-xs font-semibold", vis.color].join(" ")}>{vis.label}</span>
                                    </span>
                                    <Countdown expiry={data.duviriCycle.expiry} now={now} className="shrink-0 font-mono text-[11px] text-[color:var(--wf-text)]" />
                                </div>
                            </div>
                        );
                    })()}

                    {circuitOpen && data.duviriCycle && data.duviriCycle.choices.length > 0 && (
                        <DuviriCircuitPanel cycle={data.duviriCycle} />
                    )}
                </div>

                {data.simaris && data.simaris.target && (
                    <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-1.5">
                            <span className={["w-1.5 h-1.5 rounded-full shrink-0", data.simaris.isTargetActive ? "bg-green-400" : "bg-[color:var(--wf-text-disabled)]"].join(" ")} />
                            <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">Simaris:</span>
                            <span className={["truncate text-xs font-semibold", data.simaris.isTargetActive ? "text-green-300" : "text-[color:var(--wf-text)]"].join(" ")}>
                                {data.simaris.target}
                            </span>
                        </div>
                        <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">
                            {data.simaris.isTargetActive ? "Active" : "Onslaught"}
                        </span>
                    </div>
                )}
            </section>

            {/* Active global boosters & Sentient Outpost (only rendered when live) */}
            {(currentGlobalUpgrades.length > 0 || sentientActive) && (
                <section className="space-y-1.5">
                    {currentGlobalUpgrades.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                            {currentGlobalUpgrades.map((g, i) => (
                                <div key={i} className="inline-flex items-center gap-2 rounded-lg border border-green-800/40 bg-green-950/20 px-2.5 py-1">
                                    <span className="text-[11px] font-semibold text-green-300">{g.desc || `${g.operationSymbol}${g.upgradeOperationValue} ${g.upgrade}`}</span>
                                    {g.expiry && <Countdown expiry={g.expiry} now={now} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />}
                                </div>
                            ))}
                        </div>
                    )}
                    {sentientActive && data.sentientOutposts && (
                        <div id="sentient-outpost" className="rounded-lg border border-rose-800/50 bg-rose-950/20 px-2.5 py-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-[11px] font-semibold text-rose-300">● Sentient Outpost</span>
                            {data.sentientOutposts.mission && (
                                <span className="text-[11px] text-[color:var(--wf-text)] truncate">
                                    {data.sentientOutposts.mission.type} · {data.sentientOutposts.mission.node}
                                </span>
                            )}
                            {data.sentientOutposts.expiry && (
                                <Countdown expiry={data.sentientOutposts.expiry} now={now} className="ml-auto font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                            )}
                        </div>
                    )}
                </section>
            )}

            {/* Priority Missions — single unified container */}
            {hasPriorityMissions && (
                <section className="space-y-1.5">
                    <h2 className="text-[11px] font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">Priority Missions</h2>
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 divide-y divide-[color:var(--wf-border-subtle)]/60 overflow-hidden">
                        {/* Daily Sortie */}
                        {data.sortie && isWorldStateEntryActive(data.sortie, now) && (
                            sortieDone ? (
                                <CompletedActivitySummary
                                    embedded
                                    label="Daily Sortie"
                                    expiry={data.sortie.expiry}
                                    expiryLabel="Resets"
                                    now={now}
                                    onUndo={() => { if (sortieKey) setWorldStateActivityInstanceDone(sortieKey, false); }}
                                />
                            ) : (
                                <div className="px-3 py-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Sortie</span>
                                            <span className={["truncate text-xs font-semibold", FACTION_COLORS[data.sortie.faction] ?? "text-[color:var(--wf-text)]"].join(" ")}>
                                                {data.sortie.boss}
                                            </span>
                                            <span className="shrink-0 text-[10px] text-[color:var(--wf-text-muted)]">{data.sortie.faction}</span>
                                        </div>
                                        <div className="shrink-0 flex items-center gap-1.5">
                                            <Countdown expiry={data.sortie.expiry} now={now} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                            {sortieKey && (
                                                <WorldStateCompletionButton
                                                    done={false}
                                                    label="Daily Sortie"
                                                    onToggle={() => setWorldStateActivityInstanceDone(sortieKey, true)}
                                                    compact
                                                />
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-1 flex items-center justify-between gap-2">
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className="truncate text-[10px] text-[color:var(--wf-text-dim)]">
                                                {data.sortie.variants.map((v) => v.missionType).join(" · ")}
                                            </span>
                                            {data.sortie.rewardPool && (
                                                <span className="shrink-0 rounded-full border border-amber-700/50 bg-amber-950/30 px-1.5 py-px text-[9px] text-amber-300">
                                                    {data.sortie.rewardPool}
                                                </span>
                                            )}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setSortieExpanded((v) => !v)}
                                            aria-expanded={sortieExpanded}
                                            className="shrink-0 text-[10px] font-medium text-[color:var(--wf-accent-text)] hover:underline"
                                        >
                                            {sortieExpanded ? "Hide ▾" : "Missions ▸"}
                                        </button>
                                    </div>
                                    {sortieExpanded && (
                                        <div className="mt-2 space-y-1.5 border-t border-[color:var(--wf-border-subtle)]/50 pt-2">
                                            {data.sortie.variants.map((v, i) => (
                                                <div key={i} className="rounded-lg border border-[color:var(--wf-border-subtle)]/80 bg-[color:var(--wf-surface-soft)]/40 px-2.5 py-1.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="min-w-0">
                                                            <div className="text-[11px] font-medium text-[color:var(--wf-text)]">{i + 1}. {v.missionType}</div>
                                                            <div className="text-[10px] text-[color:var(--wf-text-dim)] truncate">{v.node}</div>
                                                        </div>
                                                        {v.modifier && (
                                                            <span className="shrink-0 rounded-full border border-orange-700/50 bg-orange-950/20 px-1.5 py-px text-[9px] text-orange-300">
                                                                {v.modifier}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {v.modifierDescription && (
                                                        <div className="mt-1 text-[10px] leading-snug text-[color:var(--wf-text-muted)]">
                                                            {v.modifierDescription}
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )
                        )}

                        {/* Weekly Archon Hunt */}
                        {data.archonHunt && isWorldStateEntryActive(data.archonHunt, now) && (
                            archonHuntDone ? (
                                <CompletedActivitySummary
                                    embedded
                                    label="Weekly Archon Hunt"
                                    expiry={data.archonHunt.expiry}
                                    expiryLabel="Resets"
                                    now={now}
                                    onUndo={() => { if (archonHuntKey) setWorldStateActivityInstanceDone(archonHuntKey, false); }}
                                />
                            ) : (
                                <div className="px-3 py-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Archon</span>
                                            <span className={["truncate text-xs font-semibold", FACTION_COLORS[data.archonHunt.faction] ?? "text-[color:var(--wf-text)]"].join(" ")}>
                                                {data.archonHunt.boss}
                                            </span>
                                            <span className="shrink-0 text-[10px] text-[color:var(--wf-text-muted)]">{data.archonHunt.faction}</span>
                                        </div>
                                        <div className="shrink-0 flex items-center gap-1.5">
                                            <Countdown expiry={data.archonHunt.expiry} now={now} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                            {archonHuntKey && (
                                                <WorldStateCompletionButton
                                                    done={false}
                                                    label="Weekly Archon Hunt"
                                                    onToggle={() => setWorldStateActivityInstanceDone(archonHuntKey, true)}
                                                    compact
                                                />
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-1 flex items-center justify-between gap-2">
                                        <span className="min-w-0 truncate text-[10px] text-[color:var(--wf-text-dim)]">
                                            {data.archonHunt.missions.map((m) => m.type).join(" · ")}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setArchonExpanded((v) => !v)}
                                            aria-expanded={archonExpanded}
                                            className="shrink-0 text-[10px] font-medium text-[color:var(--wf-accent-text)] hover:underline"
                                        >
                                            {archonExpanded ? "Hide ▾" : "Missions ▸"}
                                        </button>
                                    </div>
                                    {archonExpanded && (
                                        <div className="mt-2 space-y-1 border-t border-[color:var(--wf-border-subtle)]/50 pt-2">
                                            {data.archonHunt.missions.map((m, i) => (
                                                <div key={i} className="flex items-center gap-2 rounded-lg border border-[color:var(--wf-border-subtle)]/80 bg-[color:var(--wf-surface-soft)]/40 px-2.5 py-1.5">
                                                    <span className="w-4 h-4 shrink-0 rounded-full bg-[color:var(--wf-surface-strong)] border border-[color:var(--wf-border-subtle)] flex items-center justify-center text-[9px] font-bold text-[color:var(--wf-text-muted)]">
                                                        {i + 1}
                                                    </span>
                                                    <div className="min-w-0">
                                                        <div className="text-[11px] font-medium text-[color:var(--wf-text)]">{m.type}</div>
                                                        <div className="text-[10px] text-[color:var(--wf-text-dim)] truncate">{m.node}</div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )
                        )}

                        {/* Arbitration */}
                        {data.arbitration && isWorldStateEntryActive(data.arbitration, now) && (
                            arbitrationDone ? (
                                <CompletedActivitySummary
                                    embedded
                                    label="Arbitration"
                                    expiry={data.arbitration.expiry}
                                    expiryLabel="Rotates"
                                    now={now}
                                    onUndo={() => { if (arbitrationKey) setWorldStateActivityInstanceDone(arbitrationKey, false); }}
                                />
                            ) : (
                                <div className="px-3 py-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">Arbi</span>
                                            <span className="truncate text-xs font-semibold text-[color:var(--wf-text)]">{data.arbitration.type}</span>
                                            {data.arbitration.isSteel && (
                                                <span className="shrink-0 rounded-full border border-red-700/50 bg-red-950/20 px-1.5 py-px text-[9px] font-bold text-red-300">SP</span>
                                            )}
                                        </div>
                                        <div className="shrink-0 flex items-center gap-1.5">
                                            <Countdown expiry={data.arbitration.expiry} now={now} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                            {arbitrationKey && (
                                                <WorldStateCompletionButton
                                                    done={false}
                                                    label="Arbitration"
                                                    onToggle={() => setWorldStateActivityInstanceDone(arbitrationKey, true)}
                                                    compact
                                                />
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px]">
                                        <span className="truncate text-[color:var(--wf-text-dim)]">{data.arbitration.node}</span>
                                        <span className="text-[color:var(--wf-text-disabled)]">·</span>
                                        <span className={["shrink-0 font-medium", FACTION_COLORS[data.arbitration.enemy] ?? "text-[color:var(--wf-text-muted)]"].join(" ")}>
                                            {data.arbitration.enemy}
                                        </span>
                                    </div>
                                </div>
                            )
                        )}

                        {/* Archimedeas — concise summaries with inline detail expand */}
                        {activeArchs.map((arch) => {
                            const meta = getArchimedeaMeta(arch.tag);
                            const isOpen = !!expandedArchs[arch.id];
                            const modCount = (arch.personalModifiers?.length ?? 0) + (arch.deviations?.length ?? 0) + (arch.risks?.length ?? 0);
                            return (
                                <div key={arch.id} className="px-3 py-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="min-w-0 flex items-center gap-1.5">
                                            <span className="truncate text-xs font-semibold text-[color:var(--wf-text-strong)]">{meta.title}</span>
                                            <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">{meta.hub}</span>
                                        </div>
                                        {arch.endDate && (
                                            <Countdown expiry={arch.endDate} now={now} className="shrink-0 font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                        )}
                                    </div>
                                    <div className="mt-1 flex items-center justify-between gap-2">
                                        <span className="min-w-0 truncate text-[10px] text-[color:var(--wf-text-dim)]">
                                            {arch.variants.map((v) => v.type).join(" · ")}
                                            {modCount > 0 ? ` (${modCount} mods)` : ""}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setExpandedArchs((prev) => ({ ...prev, [arch.id]: !prev[arch.id] }))}
                                            aria-expanded={isOpen}
                                            className="shrink-0 text-[10px] font-medium text-[color:var(--wf-accent-text)] hover:underline"
                                        >
                                            {isOpen ? "Hide ▾" : "Details ▸"}
                                        </button>
                                    </div>
                                    {isOpen && (
                                        <div className="mt-2 border-t border-[color:var(--wf-border-subtle)]/50 pt-2">
                                            <ArchimedeaDetails arch={arch} />
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}

            {/* Traders & Status — dense 2-col grid */}
            <section className="space-y-1.5">
                <h2 className="text-[11px] font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">Traders & Status</h2>
                <div className="grid grid-cols-2 gap-1.5">
                    {data.voidTrader && (
                        <div className={[
                            "min-w-0 rounded-lg border px-2.5 py-1.5",
                            baroActive
                                ? "border-amber-700/60 bg-amber-950/20"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35",
                        ].join(" ")}>
                            <div className="flex items-center justify-between gap-1">
                                <span className="truncate text-[10px] text-[color:var(--wf-text-dim)]">Baro Ki'Teer</span>
                                <span className={["shrink-0 text-[10px] font-semibold", baroActive ? "text-amber-300" : "text-[color:var(--wf-text-muted)]"].join(" ")}>
                                    {baroActive ? "● Here" : "○ Away"}
                                </span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[color:var(--wf-text)]">
                                {data.voidTrader.location || "Relay"}
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-[color:var(--wf-text-dim)]">
                                <span className="truncate">
                                    {baroActive
                                        ? <>Leaves <Countdown expiry={data.voidTrader.expiry} now={now} className="font-mono text-[color:var(--wf-text)]" /></>
                                        : baroDue
                                            ? <>In <Countdown expiry={data.voidTrader.activation} now={now} className="font-mono text-[color:var(--wf-text)]" /></>
                                            : "Scheduled"}
                                </span>
                                {baroActive && data.voidTrader.inventory.length > 0 && (
                                    <span className="shrink-0 text-amber-300 font-medium">{data.voidTrader.inventory.length}</span>
                                )}
                                {!baroActive && data.voidTrader.schedule.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setBaroScheduleOpen((v) => !v)}
                                        aria-expanded={baroScheduleOpen}
                                        className="shrink-0 text-[10px] text-amber-300/90 hover:underline"
                                    >
                                        {baroScheduleOpen ? "▾" : "▸"}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {data.vaultTrader && (
                        <div className={[
                            "min-w-0 rounded-lg border px-2.5 py-1.5",
                            varziaActive
                                ? "border-violet-700/60 bg-violet-950/20"
                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35",
                        ].join(" ")}>
                            <div className="flex items-center justify-between gap-1">
                                <span className="truncate text-[10px] text-[color:var(--wf-text-dim)]">Varzia</span>
                                <span className={["shrink-0 text-[10px] font-semibold", varziaActive ? "text-violet-300" : "text-[color:var(--wf-text-muted)]"].join(" ")}>
                                    {varziaActive ? "● Active" : "○ Off"}
                                </span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[color:var(--wf-text)]">
                                {data.vaultTrader.location || "Prime Resurgence"}
                            </div>
                            <div className="mt-0.5 truncate text-[10px] text-[color:var(--wf-text-dim)]">
                                {varziaActive && data.vaultTrader.expiry
                                    ? <>Ends <Countdown expiry={data.vaultTrader.expiry} now={now} className="font-mono text-[color:var(--wf-text)]" /></>
                                    : data.vaultTrader.activation && new Date(data.vaultTrader.activation).getTime() > now
                                        ? <>Next <Countdown expiry={data.vaultTrader.activation} now={now} className="font-mono text-[color:var(--wf-text)]" /></>
                                        : "Resurgence"}
                            </div>
                        </div>
                    )}

                    {baroScheduleOpen && !baroActive && data.voidTrader && data.voidTrader.schedule.length > 0 && (
                        <div className="col-span-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/45 px-2.5 py-1.5 space-y-0.5">
                            <div className="text-[10px] font-medium text-[color:var(--wf-text-muted)]">Upcoming Baro Stops</div>
                            {data.voidTrader.schedule.slice(0, 3).map((s, i) => (
                                <div key={i} className="flex items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text-dim)]">
                                    <span className="truncate text-[color:var(--wf-text-muted)]">{s.item || "Scheduled visit"}</span>
                                    <Countdown expiry={s.expiry} now={now} className="shrink-0 font-mono" />
                                </div>
                            ))}
                        </div>
                    )}

                    {data.steelPath?.currentReward && (!data.steelPath.expiry || isWorldStateEntryActive({ expiry: data.steelPath.expiry }, now)) && (
                        <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5">
                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">Steel Path Honor</div>
                            <div className="mt-0.5 truncate text-[11px] font-semibold text-[color:var(--wf-text)]">
                                {data.steelPath.currentReward.name}
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-[color:var(--wf-text-dim)]">
                                <span className="shrink-0">{data.steelPath.currentReward.cost} SE</span>
                                {data.steelPath.expiry && <Countdown expiry={data.steelPath.expiry} now={now} className="shrink-0 font-mono text-[color:var(--wf-text)]" />}
                            </div>
                        </div>
                    )}

                    {data.nightwave && (
                        <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5">
                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">Nightwave</div>
                            <div className="mt-0.5 truncate text-[11px] font-semibold text-blue-300">
                                Season {data.nightwave.season}
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px] text-[color:var(--wf-text-dim)]">
                                <span className="shrink-0">{getCurrentNightwaveChallenges(data.nightwave, now).length} acts</span>
                                <Countdown expiry={data.nightwave.expiry} now={now} className="shrink-0 font-mono text-[color:var(--wf-text)]" />
                            </div>
                        </div>
                    )}

                    {currentDeals.length > 0 && (
                        <div className="col-span-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0 flex items-center gap-1.5">
                                    <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)]">Darvo:</span>
                                    <span className="truncate text-[11px] font-semibold text-[color:var(--wf-text)]">{currentDeals[0].item}</span>
                                </div>
                                <div className="shrink-0 flex items-center gap-1.5 text-[10px]">
                                    <span className="text-green-400 font-semibold">{currentDeals[0].discount}% off</span>
                                    <span className="text-yellow-300">{currentDeals[0].salePrice.toLocaleString()} ◈</span>
                                </div>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-[color:var(--wf-text-dim)]">
                                <span>{currentDeals[0].sold}/{currentDeals[0].total} sold</span>
                                <Countdown expiry={currentDeals[0].expiry} now={now} className="font-mono text-[color:var(--wf-text)]" />
                            </div>
                        </div>
                    )}

                    {cp && (
                        <div className="col-span-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5">
                            <div className="grid grid-cols-2 gap-2.5">
                                {[
                                    { label: "Fomorian", value: cp.fomorianProgress, color: "bg-red-500/60", text: "text-red-400" },
                                    { label: "Razorback", value: cp.razorbackProgress, color: "bg-blue-500/60", text: "text-blue-400" },
                                    ...(parseFloat(cp.unknownProgress) > 0
                                        ? [{ label: "Unknown", value: cp.unknownProgress, color: "bg-[color:var(--wf-text-disabled)]/60", text: "text-[color:var(--wf-text-muted)]" }]
                                        : []),
                                ].map(({ label, value, color, text }) => (
                                    <div key={label} className="min-w-0">
                                        <div className="flex justify-between text-[10px] mb-0.5">
                                            <span className={text}>{label}</span>
                                            <span className="text-[color:var(--wf-text)] font-mono">{parseFloat(value).toFixed(1)}%</span>
                                        </div>
                                        <div className="h-1 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden">
                                            <div className={`h-full ${color} rounded-full`} style={{ width: `${Math.min(100, parseFloat(value))}%` }} />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </section>

            {/* Secondary Details — collapsible drawers so 1080p stays clutter-free while keeping every feed accessible */}
            {hasSecondary && (
                <section className="space-y-1.5">
                    <h2 className="text-[11px] font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider">Secondary Intel</h2>
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/25 divide-y divide-[color:var(--wf-border-subtle)]/60 overflow-hidden">
                        {activeKuva.length > 0 && (
                            <details className="group">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]/40 transition-colors">
                                    <span className="flex items-center gap-1.5 min-w-0">
                                        <span>Kuva Missions</span>
                                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] px-1.5 py-px text-[10px] text-[color:var(--wf-text-muted)]">{activeKuva.length}</span>
                                        {kuvaFloodCount > 0 && (
                                            <span className="rounded-full border border-violet-700/50 bg-violet-950/30 px-1.5 py-px text-[9px] font-semibold text-violet-300">
                                                {kuvaFloodCount} Flood
                                            </span>
                                        )}
                                    </span>
                                    <span className="text-[10px] text-[color:var(--wf-text-dim)] group-open:rotate-90 transition-transform">▸</span>
                                </summary>
                                <div className="px-3 pb-2.5 pt-1 space-y-1.5 border-t border-[color:var(--wf-border-subtle)]/40">
                                    {activeKuva.map((k, i) => (
                                        <div key={i} className={[
                                            "rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2",
                                            k.isFlood ? "border-violet-800/40 bg-violet-950/10" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35",
                                        ].join(" ")}>
                                            <div className="min-w-0">
                                                <div className={["text-[11px] font-medium", k.isFlood ? "text-violet-300" : "text-[color:var(--wf-text)]"].join(" ")}>
                                                    {k.isFlood ? "Kuva Flood" : "Kuva Siphon"} · {k.type}
                                                </div>
                                                <div className="text-[10px] text-[color:var(--wf-text-dim)] truncate">{k.node}</div>
                                            </div>
                                            <Countdown expiry={k.expiry} now={now} className="shrink-0 font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                        </div>
                                    ))}
                                </div>
                            </details>
                        )}

                        {activeSyndicates.length > 0 && (
                            <details className="group">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]/40 transition-colors">
                                    <span className="flex items-center gap-1.5 min-w-0">
                                        <span>Syndicate Bounties</span>
                                        <span className="rounded-full border border-[color:var(--wf-border-subtle)] px-1.5 py-px text-[10px] text-[color:var(--wf-text-muted)]">{activeSyndicates.length}</span>
                                    </span>
                                    <span className="text-[10px] text-[color:var(--wf-text-dim)] group-open:rotate-90 transition-transform">▸</span>
                                </summary>
                                <div className="px-2.5 pb-2.5 pt-2 border-t border-[color:var(--wf-border-subtle)]/40">
                                    <SyndicateBountiesSection missions={data.syndicateMissions} now={now} columns={1} showHeading={false} />
                                </div>
                            </details>
                        )}

                        {hasSpecialRotations && (
                            <details className="group">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]/40 transition-colors">
                                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                                        <span>Weekly & Special Rotations</span>
                                        <span className="truncate text-[10px] font-normal text-[color:var(--wf-text-dim)]">
                                            {[
                                                descendia && "Descendia",
                                                initiative && "Clan",
                                                faceoff && "Faceoff",
                                                conclave.length > 0 && `Conclave (${conclave.length})`,
                                            ].filter(Boolean).join(" · ")}
                                        </span>
                                    </span>
                                    <span className="text-[10px] text-[color:var(--wf-text-dim)] group-open:rotate-90 transition-transform">▸</span>
                                </summary>
                                <div className="px-2.5 pb-2.5 pt-2 space-y-2 border-t border-[color:var(--wf-border-subtle)]/40">
                                    {descendia && (
                                        <div className="rounded-lg border border-cyan-900/40 bg-cyan-950/10 px-2.5 py-2">
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <div className="text-xs font-semibold text-cyan-200">Descendia</div>
                                                    <div className="text-[10px] text-[color:var(--wf-text-muted)]">{descendiaChallenges.length} floor challenges</div>
                                                </div>
                                                {typeof descendia.expiry === "string" && <Countdown expiry={descendia.expiry} now={now} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />}
                                            </div>
                                            <details className="mt-1.5">
                                                <summary className="cursor-pointer text-[10px] text-cyan-300/80">View floor challenges</summary>
                                                <ol className="mt-1.5 space-y-1">
                                                    {descendiaChallenges.map((floor, index) => {
                                                        const auras = recordList(floor.auras).map((aura) => recordText(aura, "name")).filter(Boolean);
                                                        const specs = recordList(floor.specs).map((spec) => recordText(spec, "name")).filter(Boolean);
                                                        return (
                                                            <li key={`${String(floor.index ?? index)}:${String(floor.challengeKey ?? floor.challenge ?? index)}`} className="rounded border border-cyan-900/30 bg-[color:var(--wf-surface-input)]/20 px-2 py-1">
                                                                <div className="text-[10px] font-medium text-[color:var(--wf-text)]">{String(floor.index ?? index + 1)}. {String(floor.challenge ?? "Challenge")}</div>
                                                                {(auras.length > 0 || specs.length > 0) && <div className="mt-0.5 text-[9px] leading-snug text-[color:var(--wf-text-dim)]">{[...auras, ...specs].slice(0, 3).join(" · ")}</div>}
                                                            </li>
                                                        );
                                                    })}
                                                </ol>
                                            </details>
                                        </div>
                                    )}

                                    {initiative && (
                                        <div className="rounded-lg border border-indigo-900/40 bg-indigo-950/10 px-2.5 py-2">
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <div className="text-xs font-semibold text-indigo-200">Clan Weekly Initiative</div>
                                                    <div className="text-[10px] text-[color:var(--wf-text-muted)]">Week {String(initiative.week ?? "")} · {String(initiative.bonusRegion ?? "Bonus region")}</div>
                                                </div>
                                                {typeof initiative.expiry === "string" && <Countdown expiry={initiative.expiry} now={now} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />}
                                            </div>
                                            <ul className="mt-1.5 space-y-0.5">
                                                {initiativeRewards.map((reward, index) => (
                                                    <li key={`${String(reward.PointThreshold ?? index)}:${String(reward.Reward ?? index)}`} className="flex items-center justify-between gap-2 text-[10px]">
                                                        <span className="text-[color:var(--wf-text-muted)]">{Number(reward.PointThreshold || 0).toLocaleString()} pts</span>
                                                        <span className="truncate text-right text-[color:var(--wf-text)]">{Number(reward.ItemCount || 1)}× {sourceDisplayName(String(reward.Reward ?? "Reward"))}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}

                                    {faceoff && (
                                        <div className="rounded-lg border border-amber-900/40 bg-amber-950/10 px-2.5 py-2">
                                            <div className="text-xs font-semibold text-amber-200">Faceoff Bonus</div>
                                            {isWorldStateEntryActive(faceoff, now) && typeof faceoff.expiry === "string"
                                                ? <div className="mt-0.5 text-[10px] text-[color:var(--wf-text-muted)]">Active · ends <Countdown expiry={faceoff.expiry} now={now} className="font-mono text-[color:var(--wf-text)]" /></div>
                                                : typeof faceoff.next === "string" && <div className="mt-0.5 text-[10px] text-[color:var(--wf-text-muted)]">Next <Countdown expiry={faceoff.next} now={now} className="font-mono text-[color:var(--wf-text)]" /></div>}
                                        </div>
                                    )}

                                    {conclave.length > 0 && (
                                        <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 px-2.5 py-2">
                                            <div className="text-xs font-semibold text-[color:var(--wf-text)]">Conclave Challenges <span className="font-normal text-[color:var(--wf-text-dim)]">({conclave.length})</span></div>
                                            <ul className="mt-1.5 space-y-1">
                                                {conclave.slice(0, 4).map((challenge, index) => (
                                                    <li key={String(challenge.id ?? index)}>
                                                        <div className="text-[10px] font-medium text-[color:var(--wf-text)]">{String(challenge.title ?? "Challenge")}{typeof challenge.amount === "number" ? ` · ${challenge.amount}` : ""}</div>
                                                        {typeof challenge.description === "string" && <div className="text-[9px] leading-snug text-[color:var(--wf-text-dim)]">{challenge.description}</div>}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                </div>
                            </details>
                        )}

                        {hasNews && (
                            <details className="group">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]/40 transition-colors">
                                    <span className="flex items-center gap-1.5 min-w-0">
                                        <span className="shrink-0">News & Kinepage</span>
                                        {data.news.length > 0 && (
                                            <span className="shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] px-1.5 py-px text-[10px] text-[color:var(--wf-text-muted)]">{data.news.length}</span>
                                        )}
                                        {data.news[0]?.message && (
                                            <span className="truncate text-[10px] font-normal text-[color:var(--wf-text-dim)]">· {data.news[0].message}</span>
                                        )}
                                    </span>
                                    <span className="shrink-0 text-[10px] text-[color:var(--wf-text-dim)] group-open:rotate-90 transition-transform">▸</span>
                                </summary>
                                <div className="px-2.5 pb-2.5 pt-2 space-y-1.5 border-t border-[color:var(--wf-border-subtle)]/40">
                                    {data.kinepage && typeof data.kinepage.message === "string" && (
                                        <div className="rounded-lg border border-violet-900/40 bg-violet-950/10 px-2.5 py-2">
                                            <div className="text-[10px] font-semibold uppercase tracking-wider text-violet-300">Kinepage</div>
                                            <div className="mt-0.5 text-[11px] text-[color:var(--wf-text)]">{data.kinepage.message}</div>
                                            {typeof data.kinepage.timestamp === "string" && <div className="mt-0.5 text-[9px] text-[color:var(--wf-text-dim)]">{new Date(data.kinepage.timestamp).toLocaleString()}</div>}
                                        </div>
                                    )}
                                    {data.news.slice(0, 5).map((n, i) => (
                                        <a
                                            key={i}
                                            href={n.link || undefined}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="flex items-center gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/35 px-2.5 py-1.5 hover:bg-[color:var(--wf-hover)] transition-colors group/link"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-1">
                                                    {n.update && <span className="rounded border border-blue-700/50 bg-blue-950/30 px-1 py-px text-[9px] font-bold text-blue-300">UPDATE</span>}
                                                    {n.primeAccess && <span className="rounded border border-amber-700/50 bg-amber-950/30 px-1 py-px text-[9px] font-bold text-amber-300">PRIME</span>}
                                                    {n.stream && <span className="rounded border border-violet-700/50 bg-violet-950/30 px-1 py-px text-[9px] font-bold text-violet-300">STREAM</span>}
                                                    <span className="text-[11px] text-[color:var(--wf-text)] group-hover/link:text-[color:var(--wf-text-strong)] truncate">{n.message}</span>
                                                </div>
                                                {n.date && <div className="text-[9px] text-[color:var(--wf-text-dim)]">{new Date(n.date).toLocaleDateString()}</div>}
                                            </div>
                                            {n.link && (
                                                <svg className="w-3 h-3 shrink-0 text-[color:var(--wf-text-disabled)] group-hover/link:text-[color:var(--wf-text-muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
                                                </svg>
                                            )}
                                        </a>
                                    ))}
                                </div>
                            </details>
                        )}
                    </div>
                </section>
            )}
        </div>
    );
}

// ── Fissures tab ──────────────────────────────────────────────────────────────

function FissuresTab({ fissures, opportunityIndex, matchesOnly }: { fissures: Fissure[]; opportunityIndex: WorldStateOpportunityIndex; matchesOnly: boolean }) {
    const now = useWorldStateNow();
    const [tierFilter, setTierFilter] = useState<string>("All");
    const [showSteel,  setShowSteel]  = useState(true);
    const [showStorm,  setShowStorm]  = useState(true);

    const active = fissures.filter((f) => isWorldStateEntryActive(f, now));
    const tiers  = ["All", ...TIER_ORDER.filter((t) => active.some((f) => f.tier === t))];

    const shown = active
        .filter((f) => {
            if (tierFilter !== "All" && f.tier !== tierFilter) return false;
            if (matchesOnly && !opportunityIndex.byFissureId[f.id]) return false;
            if (!showSteel && f.isHard) return false;
            if (!showStorm && f.isStorm) return false;
            return true;
        })
        .sort((a, b) => a.tierNum - b.tierNum || new Date(a.expiry).getTime() - new Date(b.expiry).getTime());

    return (
        <div>
            <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="flex flex-wrap gap-1">
                    {tiers.map((t) => (
                        <button
                            key={t}
                            onClick={() => setTierFilter(t)}
                            className={[
                                "rounded-full border px-2 py-px text-[11px] font-semibold transition-colors",
                                tierFilter === t
                                    ? "bg-[color:var(--wf-selection-text)] text-[color:var(--wf-bg-app)] border-[color:var(--wf-selection-text)]"
                                    : t === "All"
                                        ? "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)]"
                                        : `${TIER_COLORS[t] ?? "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text)]"} bg-transparent hover:opacity-80`,
                            ].join(" ")}
                        >
                            {t}
                        </button>
                    ))}
                </div>
                <div className="ml-auto flex items-center gap-3">
                    <label className="flex items-center gap-1 cursor-pointer text-[11px] text-[color:var(--wf-text-muted)]">
                        <input type="checkbox" checked={showStorm} onChange={e => setShowStorm(e.target.checked)} className="rounded" />
                        Storm
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer text-[11px] text-[color:var(--wf-text-muted)]">
                        <input type="checkbox" checked={showSteel} onChange={e => setShowSteel(e.target.checked)} className="rounded" />
                        Steel Path
                    </label>
                </div>
            </div>

            <div className="text-[11px] text-[color:var(--wf-text-dim)] mb-2">{active.length} active fissures · showing {shown.length}</div>

            {shown.length === 0 ? (
                <div className="text-xs text-[color:var(--wf-text-dim)] py-4 text-center">No fissures match the current filter.</div>
            ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {shown.map((f) => {
                        const ageMs = f.activation ? now - new Date(f.activation).getTime() : 0;
                        const ageMins = ageMs > 0 ? Math.floor(ageMs / 60000) : null;
                        return (
                            <div key={f.id} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2.5 flex items-start gap-2.5">
                                <span className={["shrink-0 mt-0.5 rounded-full border px-1.5 py-px text-[10px] font-bold uppercase tracking-wide", TIER_COLORS[f.tier] ?? "border-[color:var(--wf-border-subtle)] text-[color:var(--wf-text-muted)]"].join(" ")}>
                                    {f.tier}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1 text-xs text-[color:var(--wf-text)] font-medium">
                                        {f.missionType}
                                        <OpportunityBadges badge={opportunityIndex.byFissureId[f.id]} />
                                        {f.isStorm && <span className="text-[10px] text-cyan-400 font-semibold">STORM</span>}
                                        {f.isHard  && <span className="text-[10px] text-red-400 font-semibold">SP</span>}
                                    </div>
                                    <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5 truncate">{f.node}</div>
                                    <div className="text-[10px] text-[color:var(--wf-text-dim)]">{f.enemy}</div>
                                    {ageMins !== null && ageMins >= 0 && (
                                        <div className="text-[10px] text-[color:var(--wf-text-disabled)] mt-0.5">
                                            up {ageMins >= 60 ? `${Math.floor(ageMins / 60)}h ${ageMins % 60}m` : `${ageMins}m`}
                                        </div>
                                    )}
                                </div>
                                <Countdown expiry={f.expiry} now={now} className="shrink-0 font-mono text-[10px] text-[color:var(--wf-text-muted)] text-right" />
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

// ── Archimedea card ────────────────────────────────────────────────────────────

function ArchimedeaDetails({ arch }: { arch: Archimedea }) {
    const meta = getArchimedeaMeta(arch.tag);
    const allModifiers = [
        ...(arch.personalModifiers ?? []),
        ...(arch.deviations ?? []),
        ...(arch.risks ?? []),
    ];

    return (
        <div className="space-y-2">
            <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-1.5 text-[10px] leading-relaxed text-[color:var(--wf-text-muted)]">
                <div>{meta.summary}</div>
                <div className="mt-0.5 text-[color:var(--wf-text-dim)]">Start: {meta.unlockHint}</div>
            </div>
            {arch.variants.length > 0 && (
                <div className="space-y-1">
                    {arch.variants.map((v, i) => (
                        <div key={i} className="rounded-lg border border-[color:var(--wf-border-subtle)]/80 bg-[color:var(--wf-surface-soft)]/40 px-2.5 py-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="text-[11px] font-medium text-[color:var(--wf-text-strong)]">{v.type}</div>
                                    <div className="text-[10px] text-[color:var(--wf-text-dim)] truncate">
                                        {v.node}{v.faction ? ` · ${v.faction}` : ""}
                                    </div>
                                </div>
                                {v.modifier && (
                                    <span className="shrink-0 rounded-full border border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] px-1.5 py-px text-[9px] font-medium text-[color:var(--wf-warning)]">
                                        {v.modifier}
                                    </span>
                                )}
                            </div>
                            {v.modifierDescription && (
                                <div className="mt-1 text-[10px] text-[color:var(--wf-text-muted)] border-t border-[color:var(--wf-border-subtle)]/50 pt-1 leading-snug">
                                    {v.modifierDescription}
                                </div>
                            )}
                            {v.risks && v.risks.length > 0 && (
                                <div className="mt-1 space-y-0.5 border-t border-[color:var(--wf-border-subtle)]/50 pt-1">
                                    {v.risks.map((risk, ri) => (
                                        <div key={ri} className="text-[10px] text-[color:var(--wf-text-muted)]">
                                            <span className="mr-1 inline-block rounded-full border border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] px-1.5 py-px text-[9px] font-medium text-[color:var(--wf-danger)]">
                                                {risk.tag}
                                            </span>
                                            {risk.description ? <span>{risk.description}</span> : null}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
            {allModifiers.length > 0 && (
                <div className="space-y-1">
                    <div className="text-[10px] text-[color:var(--wf-text-dim)]">Active Modifiers</div>
                    {allModifiers.map((m, i) => (
                        <div key={i} className="text-[10px] text-[color:var(--wf-text-muted)]">
                            <span className="mr-1 inline-block rounded-full border border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] px-1.5 py-px text-[9px] font-medium text-[color:var(--wf-info)]">
                                {m.tag}
                            </span>
                            {m.description ? <span>{m.description}</span> : null}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// ── Syndicate Bounties section ────────────────────────────────────────────────

function SyndicateBountiesSection({
    missions,
    now,
    columns = 2,
    showHeading = true,
}: {
    missions: WorldStateData["syndicateMissions"];
    now: number;
    columns?: 1 | 2;
    showHeading?: boolean;
}) {
    const [openSyndicates, setOpenSyndicates] = useState<Record<string, boolean>>({});
    const active = missions.filter((m) => isWorldStateEntryActive(m, now) && (m.jobs.length > 0 || m.nodes.length > 0));
    if (active.length === 0) return null;

    return (
        <div>
            {showHeading && (
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--wf-text-dim)]">
                    Open-World &amp; Syndicate Bounties ({active.length})
                </div>
            )}
            <div className={columns === 1 ? "grid grid-cols-1 gap-2" : "grid grid-cols-1 md:grid-cols-2 gap-3"}>
                {active.map((m) => {
                    const isOpen = !!openSyndicates[m.id || m.syndicate];
                    const key = m.id || m.syndicate;
                    return (
                        <div
                            key={key}
                            className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 overflow-hidden"
                        >
                            <button
                                type="button"
                                onClick={() => setOpenSyndicates((prev) => ({ ...prev, [key]: !prev[key] }))}
                                className="w-full flex items-center justify-between gap-2 px-4 py-2.5 bg-[color:var(--wf-surface-soft)]/40 hover:bg-[color:var(--wf-surface-soft)]/60 transition-colors text-left cursor-pointer"
                            >
                                <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[color:var(--wf-text)] truncate">{m.syndicate}</div>
                                    <div className="text-[10px] text-[color:var(--wf-text-dim)]">
                                        {m.jobs.length > 0 ? `${m.jobs.length} bounties` : `${m.nodes.length} nodes`}
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <Countdown expiry={m.expiry} now={now} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                    <span className="text-[10px] text-[color:var(--wf-text-dim)]">{isOpen ? "▾" : "▸"}</span>
                                </div>
                            </button>
                            {isOpen && (
                                <div className="p-3 space-y-2 border-t border-[color:var(--wf-border-subtle)]/60">
                                    {m.jobs.length > 0 ? (
                                        m.jobs.map((job, ji) => {
                                            const totalStanding = job.standingStages.reduce((sum, s) => sum + s, 0);
                                            const levelRange = job.enemyLevels.length >= 2
                                                ? `Lv ${job.enemyLevels[0]}–${job.enemyLevels[1]}`
                                                : null;
                                            return (
                                                <div
                                                    key={job.id || ji}
                                                    className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-2.5 py-2 space-y-1.5"
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-xs font-medium text-[color:var(--wf-text)] truncate">
                                                            {job.type || `Tier ${ji + 1}`}
                                                        </span>
                                                        <div className="flex items-center gap-1.5 shrink-0 text-[10px]">
                                                            {levelRange && (
                                                                <span className="rounded bg-[color:var(--wf-surface-soft)] px-1.5 py-px text-[color:var(--wf-text-dim)]">
                                                                    {levelRange}
                                                                </span>
                                                            )}
                                                            {totalStanding > 0 && (
                                                                <span className="rounded bg-cyan-950/30 border border-cyan-700/40 px-1.5 py-px text-cyan-300 font-mono">
                                                                    +{totalStanding.toLocaleString()}
                                                                </span>
                                                            )}
                                                            {job.minMR > 0 && (
                                                                <span className="rounded bg-[color:var(--wf-surface-soft)] px-1.5 py-px text-[color:var(--wf-text-dim)]">
                                                                    MR {job.minMR}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    {job.rewardPool.length > 0 && (
                                                        <div className="flex flex-wrap gap-1">
                                                            {job.rewardPool.slice(0, 6).map((reward, ri) => {
                                                                const isAya = /\baya\b/i.test(reward);
                                                                return (
                                                                    <span
                                                                        key={ri}
                                                                        className={`rounded px-1.5 py-px text-[10px] border ${
                                                                            isAya
                                                                                ? "border-amber-600/50 bg-amber-950/30 text-amber-300 font-medium"
                                                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/50 text-[color:var(--wf-text-muted)]"
                                                                        }`}
                                                                    >
                                                                        {reward}
                                                                    </span>
                                                                );
                                                            })}
                                                            {job.rewardPool.length > 6 && (
                                                                <span className="text-[10px] text-[color:var(--wf-text-dim)] px-1">
                                                                    +{job.rewardPool.length - 6} more
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })
                                    ) : (
                                        <div className="flex flex-wrap gap-1">
                                            {m.nodes.map((node, ni) => (
                                                <span
                                                    key={ni}
                                                    className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-2 py-0.5 text-[10px] text-[color:var(--wf-text-muted)]"
                                                >
                                                    {node}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}


// ── Nightwave section (with optimizer) ────────────────────────────────────────

const NIGHTWAVE_RANK_COST = 10_000;         // standing per rank
const NORA_CREDS_PER_PRESTIGE_RANK = 15;   // creds per prestige rank (ranks 31+); ranks 1–30 vary by season

function NightwaveSection({ nightwave }: { nightwave: Nightwave }) {
    const now = useWorldStateNow();
    const activeChallenges = getCurrentNightwaveChallenges(nightwave, now);
    const toggleNightwaveChallengeDone = useTrackerStore((s) => s.toggleNightwaveChallengeDone);
    const doneNightwaveChallenges = useTrackerStore((s) => s.state.worldState?.doneNightwaveChallenges ?? EMPTY_COMPLETION_IDS);
    const isNightwaveChallengeDone = (id: string) => doneNightwaveChallenges.includes(id);
    const [showOptimizer, setShowOptimizer] = useState(false);

    const sorted = activeChallenges.slice().sort((a, b) => {
        const aDone = isNightwaveChallengeDone(a.id) ? 1 : 0;
        const bDone = isNightwaveChallengeDone(b.id) ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        if (a.isElite !== b.isElite) return a.isElite ? -1 : 1;
        if (a.isPermanent !== b.isPermanent) return a.isPermanent ? 1 : -1;
        if (a.isDaily !== b.isDaily) return a.isDaily ? 1 : -1;
        return b.reputation - a.reputation;
    });

    const doneCount = sorted.filter((act) => isNightwaveChallengeDone(act.id)).length;
    const totalRep  = sorted.reduce((sum, act) => sum + act.reputation, 0);
    const earnedRep = sorted.filter((act) => isNightwaveChallengeDone(act.id)).reduce((sum, act) => sum + act.reputation, 0);

    // Optimizer: undone acts sorted by rep descending (highest value first)
    const undoneByRep = sorted
        .filter((a) => !isNightwaveChallengeDone(a.id))
        .sort((a, b) => b.reputation - a.reputation);
    const potentialRep   = undoneByRep.reduce((s, a) => s + a.reputation, 0);
    const potentialPrestigeCreds = Math.floor(potentialRep / NIGHTWAVE_RANK_COST) * NORA_CREDS_PER_PRESTIGE_RANK;

    return (
        <section>
            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-[color:var(--wf-border-subtle)]/60 bg-[color:var(--wf-surface-soft)]/40">
                    <div>
                        <div className="text-xs font-semibold text-[color:var(--wf-text)] uppercase tracking-wide">
                            Nightwave — Season {nightwave.season}
                            {nightwave.tag && <span className="normal-case font-normal text-[color:var(--wf-text-muted)] ml-1">· {nightwave.tag}</span>}
                        </div>
                        {nightwave.phase > 0 && (
                            <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">Phase {nightwave.phase + 1}</div>
                        )}
                    </div>
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => setShowOptimizer((v) => !v)}
                            className={[
                                "text-[10px] font-semibold uppercase tracking-wide px-2 py-1 rounded border transition-colors",
                                showOptimizer
                                    ? "border-amber-700/60 bg-amber-950/30 text-amber-300 hover:bg-amber-950/50"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text)] hover:border-[color:var(--wf-border-strong)]",
                            ].join(" ")}
                            title="Sort acts by reputation"
                        >
                            {showOptimizer ? "All Acts" : "Optimize"}
                        </button>
                        <div className="text-right">
                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">
                                Ends <Countdown expiry={nightwave.expiry} now={now} className="font-mono text-[color:var(--wf-text-muted)]" />
                            </div>
                        </div>
                    </div>
                </div>

                <div className="p-3">
                    {showOptimizer ? (
                        /* ── Optimizer view ── */
                        <div>
                            {/* Summary row */}
                            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px]">
                                <span className="text-[color:var(--wf-text-dim)]">{undoneByRep.length} acts remaining · {potentialRep.toLocaleString()} rep available</span>
                                <span className="font-semibold text-amber-300">
                                    ≈ {potentialPrestigeCreds} Nora's Creds (prestige rate)
                                </span>
                                <InfoHint label="How Nightwave acts are sorted">
    Sort by reputation to reach the next rank sooner; Cred rewards vary by season.
</InfoHint>
                            </div>
                            {undoneByRep.length === 0 ? (
                                <div className="text-xs text-[color:var(--wf-text-dim)] italic">All acts completed.</div>
                            ) : (
                                <div className="space-y-0">
                                    {(() => {
                                        let cumulative = 0;
                                        const rows: React.ReactNode[] = [];
                                        undoneByRep.forEach((act, idx) => {
                                            const prevCumulative = cumulative;
                                            cumulative += act.reputation;
                                            // Insert rank-up marker whenever we cross a 10k boundary
                                            const ranksBefore = Math.floor(prevCumulative / NIGHTWAVE_RANK_COST);
                                            const ranksAfter  = Math.floor(cumulative / NIGHTWAVE_RANK_COST);
                                            if (ranksAfter > ranksBefore) {
                                                for (let r = ranksBefore + 1; r <= ranksAfter; r++) {
                                                    rows.push(
                                                        <div key={`rank-${r}`} className="flex items-center gap-2 py-1 my-0.5">
                                                            <div className="flex-1 h-px bg-amber-800/40" />
                                                            <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-amber-400 px-1.5 py-0.5 rounded border border-amber-700/40 bg-amber-950/30">
                                                                Rank up → +{NORA_CREDS_PER_PRESTIGE_RANK} Nora's Creds (prestige)
                                                            </span>
                                                            <div className="flex-1 h-px bg-amber-800/40" />
                                                        </div>
                                                    );
                                                }
                                            }
                                            rows.push(
                                                <div key={act.id} className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-[color:var(--wf-hover)] transition-colors">
                                                    <span className="text-[10px] font-mono text-[color:var(--wf-text-disabled)] w-4 shrink-0">{idx + 1}.</span>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex flex-wrap items-center gap-1">
                                                            {act.isElite && <span className="rounded border border-amber-700/50 bg-amber-950/30 px-1 py-px text-[9px] font-bold text-amber-300">ELITE</span>}
                                                            {act.isDaily && !act.isPermanent && <span className="rounded border border-sky-700/50 bg-sky-950/30 px-1 py-px text-[9px] font-bold text-sky-300">DAILY</span>}
                                                            {!act.isDaily && !act.isElite && !act.isPermanent && <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] px-1 py-px text-[9px] font-bold text-[color:var(--wf-text-muted)]">WEEKLY</span>}
                                                            <span className="text-xs font-medium text-[color:var(--wf-text)]">{act.title}</span>
                                                        </div>
                                                        <div className="text-[10px] text-[color:var(--wf-text-dim)] truncate">{act.desc}</div>
                                                    </div>
                                                    <div className="shrink-0 text-right flex flex-col items-end gap-0.5">
                                                        <span className="text-xs font-bold text-blue-300">{act.reputation.toLocaleString()}</span>
                                                        <span className="text-[9px] text-[color:var(--wf-text-disabled)] font-mono">{cumulative.toLocaleString()} total</span>
                                                    </div>
                                                    <button
                                                        onClick={() => toggleNightwaveChallengeDone(act.id)}
                                                        className="shrink-0 text-[9px] text-[color:var(--wf-text-disabled)] hover:text-green-400 transition-colors px-0.5"
                                                        title="Mark as done"
                                                    >✓</button>
                                                </div>
                                            );
                                        });
                                        return rows;
                                    })()}
                                </div>
                            )}
                        </div>
                    ) : (
                        /* ── Normal view ── */
                        <div>
                            <div className="mb-2 flex items-center justify-between text-[10px] text-[color:var(--wf-text-dim)]">
                                <span>{doneCount}/{sorted.length} completed · {earnedRep.toLocaleString()}/{totalRep.toLocaleString()} rep earned</span>
                                {doneCount > 0 && (
                                    <button
                                        className="text-[color:var(--wf-text-disabled)] hover:text-[color:var(--wf-text-muted)] transition-colors"
                                        onClick={() => sorted.filter((a) => isNightwaveChallengeDone(a.id)).forEach((a) => toggleNightwaveChallengeDone(a.id))}
                                    >
                                        Clear all
                                    </button>
                                )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {sorted.map((act) => {
                                    const done = isNightwaveChallengeDone(act.id);
                                    const typeBadge = act.isElite
                                        ? <span className="rounded border border-amber-700/50 bg-amber-950/30 px-1 py-px text-[9px] font-bold text-amber-300">ELITE</span>
                                        : act.isPermanent
                                            ? <span className="rounded border border-teal-700/50 bg-teal-950/30 px-1 py-px text-[9px] font-bold text-teal-300">STANDING</span>
                                            : act.isDaily
                                                ? <span className="rounded border border-sky-700/50 bg-sky-950/30 px-1 py-px text-[9px] font-bold text-sky-300">DAILY</span>
                                                : <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] px-1 py-px text-[9px] font-bold text-[color:var(--wf-text-muted)]">WEEKLY</span>;
                                    if (done) {
                                        return <CompletedActivitySummary
                                            key={act.id}
                                            label={act.title}
                                            expiry={!act.isPermanent ? act.expiry : undefined}
                                            expiryLabel=""
                                            now={now}
                                            trailing={<>{typeBadge}<span className="text-[10px] text-[color:var(--wf-text-disabled)]">{act.reputation.toLocaleString()} rep</span></>}
                                            onUndo={() => toggleNightwaveChallengeDone(act.id)}
                                        />;
                                    }
                                    return (
                                        <div key={act.id} className={["rounded-lg border px-2.5 py-2 transition-colors", done ? "border-emerald-900/40 bg-emerald-950/10 opacity-60" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40"].join(" ")}>
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 flex items-start gap-1.5">
                                                    {done ? <span className="text-green-500 text-xs shrink-0 mt-0.5">✓</span> : null}
                                                    <div className="min-w-0">
                                                        <div className="flex flex-wrap items-center gap-1 mb-0.5">
                                                            {act.isElite && <span className="rounded border border-amber-700/50 bg-amber-950/30 px-1 py-px text-[9px] font-bold text-amber-300">ELITE</span>}
                                                            {act.isPermanent && <span className="rounded border border-teal-700/50 bg-teal-950/30 px-1 py-px text-[9px] font-bold text-teal-300">STANDING</span>}
                                                            {act.isDaily && !act.isPermanent && <span className="rounded border border-sky-700/50 bg-sky-950/30 px-1 py-px text-[9px] font-bold text-sky-300">DAILY</span>}
                                                            {!act.isDaily && !act.isElite && !act.isPermanent && <span className="rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-strong)] px-1 py-px text-[9px] font-bold text-[color:var(--wf-text-muted)]">WEEKLY</span>}
                                                            <span className={["text-xs font-medium", done ? "line-through text-[color:var(--wf-text-dim)]" : "text-[color:var(--wf-text)]"].join(" ")}>{act.title}</span>
                                                        </div>
                                                        <div className="text-[10px] text-[color:var(--wf-text-dim)]">{act.desc}</div>
                                                        {!act.isPermanent && act.expiry && (
                                                            <div className="text-[10px] text-[color:var(--wf-text-disabled)] mt-0.5">
                                                                <Countdown expiry={act.expiry} now={now} className="font-mono" />
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="shrink-0 text-right flex flex-col items-end gap-1">
                                                    <div className={["text-xs font-bold", done ? "text-emerald-600 line-through" : "text-blue-300"].join(" ")}>{act.reputation.toLocaleString()}</div>
                                                    <div className="text-[9px] text-[color:var(--wf-text-dim)]">rep</div>
                                                    <button
                                                        onClick={() => toggleNightwaveChallengeDone(act.id)}
                                                        className={["text-[9px] transition-colors px-0.5", done ? "text-[color:var(--wf-text-disabled)] hover:text-[color:var(--wf-text-muted)]" : "text-[color:var(--wf-text-disabled)] hover:text-green-400"].join(" ")}
                                                        title={done ? "Mark as not done" : "Mark as done"}
                                                    >{done ? "✕" : "✓"}</button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}

// ── Activities tab ────────────────────────────────────────────────────────────

function ActivitiesTab({ data, opportunityIndex, matchesOnly }: { data: WorldStateData; opportunityIndex: WorldStateOpportunityIndex; matchesOnly: boolean }) {
    const now = useWorldStateNow();
    const activitySummary = useVisibleWorldActivitySummary(data, now);
    const currentAlerts = matchesOnly ? activitySummary.alerts.filter((alert) => opportunityIndex.byActivityId[alert.id]) : activitySummary.alerts;
    const currentEvents = matchesOnly ? activitySummary.events.filter((event) => opportunityIndex.byActivityId[event.id]) : activitySummary.events;
    const currentNightwaveChallenges = activitySummary.nightwave;
    const processedInvasions = matchesOnly ? activitySummary.invasions.filter((invasion) => opportunityIndex.byInvasionId[invasion.id]) : activitySummary.invasions;
    const hasNightwave = currentNightwaveChallenges.length > 0;
    const hasEvents    = currentEvents.length > 0;
    const hasInvasions = processedInvasions.length > 0;
    const hasAcolytes  = data.persistentEnemies.length > 0;
    const toggleInvasionDone           = useTrackerStore((s) => s.toggleInvasionDone);
    const doneInvasions = useTrackerStore((s) => s.state.worldState?.doneInvasions ?? EMPTY_COMPLETION_IDS);
    const toggleEventInstanceDone = useTrackerStore((s) => s.toggleEventInstanceDone);
    const doneEventInstances = useTrackerStore((s) => s.state.worldState?.doneEventInstances ?? EMPTY_COMPLETION_IDS);
    const doneActivityInstances = useTrackerStore((s) => s.state.worldState?.doneWorldStateActivityInstances ?? EMPTY_COMPLETION_IDS);
    const setWorldStateActivityInstanceDone = useTrackerStore((s) => s.setWorldStateActivityInstanceDone);
    const hiddenWorldStateCategories = useTrackerStore((s) => s.state.ui.hiddenWorldStateCategories ?? EMPTY_COMPLETION_IDS);
    const isInvasionDone = (id: string) => doneInvasions.includes(id);

    return (
        <div className="space-y-4">
            {/* Nightwave challenges */}
            {hasNightwave && data.nightwave && <NightwaveSection nightwave={{ ...data.nightwave, activeChallenges: currentNightwaveChallenges }} />}

            {currentAlerts.length > 0 && !hiddenWorldStateCategories.includes("alerts" as WorldStateCategoryKey) && (
                <section>
                    <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider mb-2">Alerts ({currentAlerts.length})</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {currentAlerts.map((alert) => {
                            const completionKey = alertCompletionKey(alert);
                            const done = completionKey != null && doneActivityInstances.includes(completionKey);
                            const label = alert.description || alert.missionType || "Alert mission";
                            if (done) {
                                return <CompletedActivitySummary
                                    key={alert.id}
                                    label={label}
                                    expiry={alert.expiry}
                                    now={now}
                                    onUndo={() => { if (completionKey) setWorldStateActivityInstanceDone(completionKey, false); }}
                                />;
                            }
                            return <article key={alert.id} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2.5">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="text-xs font-medium text-[color:var(--wf-text)]">{label}</div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">{alert.missionType}{alert.node ? ` · ${alert.node}` : ""}{alert.faction ? ` · ${alert.faction}` : ""} <OpportunityBadges badge={opportunityIndex.byActivityId[alert.id]} /></div>
                                        {alert.minEnemyLevel != null && <div className="text-[10px] text-[color:var(--wf-text-dim)]">Enemy level {alert.minEnemyLevel}–{alert.maxEnemyLevel ?? alert.minEnemyLevel}</div>}
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        {alert.expiry && <Countdown expiry={alert.expiry} now={now} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />}
                                        {completionKey && <WorldStateCompletionButton
                                            done={false}
                                            label={label}
                                            onToggle={() => setWorldStateActivityInstanceDone(completionKey, true)}
                                            compact
                                        />}
                                    </div>
                                </div>
                                {(alert.reward || alert.credits > 0 || alert.items.length > 0) && (
                                    <div className="mt-1.5 text-[10px] text-amber-300/80">{alert.reward || [...alert.items, ...(alert.credits ? [`${alert.credits.toLocaleString()} Credits`] : [])].join(", ")}</div>
                                )}
                            </article>;
                        })}
                    </div>
                </section>
            )}

            {/* Active Events */}
            {hasEvents && (() => {
                const sortedEvs = currentEvents.slice().sort((a, b) => {
                    const aKey = eventCompletionKey(a);
                    const bKey = eventCompletionKey(b);
                    const aDone = aKey && doneEventInstances.includes(aKey) ? 1 : 0;
                    const bDone = bKey && doneEventInstances.includes(bKey) ? 1 : 0;
                    return aDone - bDone;
                });
                return (
                <section>
                    <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider mb-2">
                        Active Events ({currentEvents.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {sortedEvs.map((ev) => {
                            const completionKey = eventCompletionKey(ev);
                            const done = completionKey != null && doneEventInstances.includes(completionKey);
                            const title = ev.description || ev.tooltip || "Active Event";
                            const subtitle = ev.tooltip && ev.description && ev.tooltip !== ev.description ? ev.tooltip : null;
                            const location = ev.node || ev.victimNode;
                            const hasProgress = ev.currentScore != null && ev.maximumScore != null && ev.maximumScore > 0;
                            const pct = hasProgress ? Math.min(100, (ev.currentScore! / ev.maximumScore!) * 100) : null;
                            if (completionKey && done) {
                                return <CompletedActivitySummary
                                    key={ev.id}
                                    label={title}
                                    expiry={ev.expiry}
                                    now={now}
                                    onUndo={() => toggleEventInstanceDone(completionKey)}
                                />;
                            }
                            return (
                                <div key={ev.id} className={["rounded-xl border px-3 py-2.5 transition-colors", done ? "border-emerald-900/40 bg-emerald-950/10 opacity-60" : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40"].join(" ")}>
                                    {/* Header: title + countdown + done toggle */}
                                    <div className="flex items-start justify-between gap-2 mb-1">
                                        <div className="flex items-start gap-1.5 min-w-0">
                                            {done && <span className="text-green-500 text-xs shrink-0 mt-0.5">✓</span>}
                                            <div className="min-w-0">
                                                <div className={["text-xs font-medium leading-tight", done ? "line-through text-[color:var(--wf-text-dim)]" : "text-[color:var(--wf-text)]"].join(" ")}>{title}</div>
                                                {subtitle && (
                                                    <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">{subtitle}</div>
                                                )}
                                                <OpportunityBadges badge={opportunityIndex.byActivityId[ev.id]} />
                                                {(ev.isPersonal || ev.isCommunity) && (
                                                    <div className="text-[9px] text-cyan-400/70 mt-0.5">
                                                        {ev.isPersonal && ev.isCommunity ? "Personal and community progress" : ev.isPersonal ? "Personal progress" : "Community progress"}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            {ev.expiry && (
                                                <Countdown expiry={ev.expiry} now={now} className="font-mono text-[10px] text-[color:var(--wf-text-muted)]" />
                                            )}
                                            {completionKey && <button
                                                onClick={() => toggleEventInstanceDone(completionKey)}
                                                className={["text-[9px] transition-colors px-0.5", done ? "text-[color:var(--wf-text-disabled)] hover:text-[color:var(--wf-text-muted)]" : "text-[color:var(--wf-text-disabled)] hover:text-green-400"].join(" ")}
                                                title={done ? "Remove personal completion" : "Mark personally completed"}
                                            >{done ? "✕" : "✓"}</button>}
                                        </div>
                                    </div>

                                    {/* Location */}
                                    {location && (
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)] mb-1">
                                            {ev.affiliatedWith && <span className="text-[color:var(--wf-text-muted)]">{ev.affiliatedWith} · </span>}
                                            {location}
                                        </div>
                                    )}

                                    {/* Score progress bar (e.g. Thermia Fractures) */}
                                    {hasProgress && (
                                        <div className="mb-1.5">
                                            <div className="flex justify-between text-[10px] text-[color:var(--wf-text-dim)] mb-0.5">
                                                <span>{ev.scoreLocTag || "Progress"}</span>
                                                <span className="font-mono">{ev.currentScore!.toLocaleString()} / {ev.maximumScore!.toLocaleString()}</span>
                                            </div>
                                            <div className="h-1.5 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden">
                                                <div className="h-full bg-blue-500/70 rounded-full" style={{ width: `${pct}%` }} />
                                            </div>
                                        </div>
                                    )}

                                    {/* Health bar (e.g. Ghoul Purge) */}
                                    {!hasProgress && ev.health != null && (
                                        <div className="mb-1.5">
                                            <div className="flex justify-between text-[10px] text-[color:var(--wf-text-dim)] mb-0.5">
                                                <span>Progress</span>
                                                <span className="font-mono">{ev.health.toFixed(1)}%</span>
                                            </div>
                                            <div className="h-1.5 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden">
                                                <div className="h-full bg-blue-500/70 rounded-full" style={{ width: `${Math.min(100, ev.health)}%` }} />
                                            </div>
                                        </div>
                                    )}

                                    {/* Final rewards */}
                                    {ev.rewards.length > 0 && (
                                        <div className="text-[10px] text-amber-300/80 leading-snug">
                                            {ev.rewards.map((r, i) => <span key={i}>{i > 0 ? " · " : ""}{r.asString}</span>)}
                                        </div>
                                    )}

                                    {/* Interim milestone rewards */}
                                    {ev.interimSteps.length > 0 && (
                                        <div className="mt-1.5 space-y-0.5 border-t border-[color:var(--wf-border-subtle)]/60 pt-1.5">
                                            {ev.interimSteps.map((step, i) => (
                                                <div key={i} className="flex items-baseline gap-1.5 text-[10px]">
                                                    <span className="shrink-0 font-mono text-[color:var(--wf-text-dim)]">@{step.goal}</span>
                                                    <span className="text-[color:var(--wf-text-muted)]">{step.reward.asString}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </section>
                );
            })()}

            {/* Invasions */}
            {hasInvasions && (() => {
                const sorted = processedInvasions.slice().sort((a, b) => {
                    const completion = getInvasionCompletionPercent(b) - getInvasionCompletionPercent(a);
                    const aDone = isInvasionDone(a.id) ? 1 : 0;
                    const bDone = isInvasionDone(b.id) ? 1 : 0;
                    return completion || aDone - bDone;
                });
                const doneCount = sorted.filter((inv) => isInvasionDone(inv.id)).length;
                return (
                    <section>
                        <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider mb-2">
                            Invasions ({sorted.length}
                            {doneCount > 0 && <span className="text-green-500/80"> · {doneCount} done</span>})
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {sorted.map((inv) => {
                                const done = isInvasionDone(inv.id);
                                const runsCompleted = Math.abs(inv.count);
                                const pct = inv.requiredRuns > 0 ? (runsCompleted / inv.requiredRuns * 100) : inv.completion;
                                if (done) {
                                    return (
                                        <div key={inv.id} className="rounded-xl border border-green-900/40 bg-green-950/10 px-3 py-2 flex items-center gap-2">
                                            <span className="text-green-500 text-sm shrink-0">✓</span>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="text-xs text-[color:var(--wf-text-dim)] truncate">{inv.displayLabel}</span>
                                                    <span className="shrink-0 font-mono text-[10px] text-[color:var(--wf-text-disabled)]">{pct.toFixed(1)}%</span>
                                                    {inv.requiredRuns > 0 && (
                                                        <span className="shrink-0 font-mono text-[10px] text-[color:var(--wf-text-disabled)]">
                                                            {runsCompleted.toLocaleString()}/{inv.requiredRuns.toLocaleString()}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="h-1 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden mt-1">
                                                    <div
                                                        className={["h-full rounded-full opacity-40", inv.vsInfestation ? "bg-green-600" : "bg-red-600"].join(" ")}
                                                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                                    />
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => toggleInvasionDone(inv.id)}
                                                className="shrink-0 text-[10px] text-[color:var(--wf-text-disabled)] hover:text-[color:var(--wf-text-muted)] transition-colors px-1"
                                                title="Mark as not done"
                                            >
                                                ✕
                                            </button>
                                        </div>
                                    );
                                }
                                return (
                                    <div key={inv.id} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2.5">
                                        <div className="flex items-center justify-between gap-2 mb-1.5">
                                            <div className="text-xs font-medium text-[color:var(--wf-text)] min-w-0">{inv.displayLabel}</div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <span className="font-mono text-[10px] text-[color:var(--wf-text-muted)]">{pct.toFixed(1)}%</span>
                                                {inv.requiredRuns > 0 && (
                                                    <span className="font-mono text-[10px] text-[color:var(--wf-text-dim)]">
                                                        {runsCompleted.toLocaleString()}/{inv.requiredRuns.toLocaleString()}
                                                    </span>
                                                )}
                                                <button
                                                    onClick={() => toggleInvasionDone(inv.id)}
                                                    className="text-[10px] text-[color:var(--wf-text-disabled)] hover:text-green-400 transition-colors px-1 py-0.5 rounded border border-transparent hover:border-green-800/50"
                                                    title="Mark as done"
                                                >
                                                    ✓
                                                </button>
                                            </div>
                                        </div>
                                        <div className="h-1.5 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden mb-2">
                                            <div
                                                className={["h-full rounded-full", inv.vsInfestation ? "bg-green-600/70" : "bg-red-600/70"].join(" ")}
                                                style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                            />
                                        </div>
                                        {/* Attacker vs Defender with rewards */}
                                        <div className="mb-1 flex justify-end"><OpportunityBadges badge={opportunityIndex.byInvasionId[inv.id]} /></div>
                                        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-1 text-[10px]">
                                            <div>
                                                <div className={["font-semibold flex items-center gap-1", FACTION_COLORS[inv.attackingFaction] ?? "text-[color:var(--wf-text-muted)]"].join(" ")}>
                                                    {inv.isAttackerWinning && <span title="Winning">▲</span>}
                                                    {inv.attackingFaction}
                                                </div>
                                                {inv.attackerReward?.asString
                                                    ? <div className="text-amber-300/80 mt-0.5 leading-tight">{inv.attackerReward.asString}</div>
                                                    : inv.rewardTypes.length > 0 && <div className="text-[color:var(--wf-text-dim)] mt-0.5">{inv.rewardTypes.join(", ")}</div>
                                                }
                                            </div>
                                            <div className="text-[color:var(--wf-text-disabled)] pt-0.5 text-center">vs</div>
                                            <div className="text-right">
                                                <div className={["font-semibold flex items-center justify-end gap-1", FACTION_COLORS[inv.defendingFaction] ?? "text-[color:var(--wf-text-muted)]"].join(" ")}>
                                                    {inv.defendingFaction}
                                                    {!inv.isAttackerWinning && <span title="Winning">▲</span>}
                                                </div>
                                                {inv.defenderReward?.asString && (
                                                    <div className="text-amber-300/80 mt-0.5 leading-tight">{inv.defenderReward.asString}</div>
                                                )}
                                            </div>
                                        </div>
                                        {inv.desc && (
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-1.5 border-t border-[color:var(--wf-border-subtle)]/60 pt-1">{inv.desc}</div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                );
            })()}

            {/* Acolytes */}
            {hasAcolytes && (
                <section>
                    <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider mb-2">
                        Acolytes ({data.persistentEnemies.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {data.persistentEnemies.map((enemy, i) => (
                            <div key={i} className={[
                                "rounded-xl border px-3 py-2.5",
                                enemy.isDiscovered
                                    ? "border-rose-800/50 bg-rose-950/10"
                                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40",
                            ].join(" ")}>
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <div className="flex items-center gap-1.5">
                                            <span className={["w-2 h-2 rounded-full shrink-0", enemy.isDiscovered ? "bg-rose-400" : "bg-[color:var(--wf-text-disabled)]"].join(" ")} />
                                            <span className="text-xs font-semibold text-[color:var(--wf-text)]">{enemy.agentType}</span>
                                        </div>
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">
                                            {enemy.isDiscovered ? `Last seen: ${enemy.lastDiscoveredAt}` : "Not yet located"}
                                        </div>
                                        {enemy.region && (
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">{enemy.region}</div>
                                        )}
                                    </div>
                                    <div className="text-right shrink-0">
                                        <div className="text-xs font-bold text-rose-300">{enemy.healthPercent.toFixed(1)}%</div>
                                        <div className="text-[9px] text-[color:var(--wf-text-dim)]">health</div>
                                        {enemy.rank > 0 && (
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">Rank {enemy.rank}</div>
                                        )}
                                    </div>
                                </div>
                                {enemy.healthPercent > 0 && (
                                    <div className="mt-2 h-1.5 bg-[color:var(--wf-progress-track)] rounded-full overflow-hidden">
                                        <div
                                            className="h-full bg-rose-600/70 rounded-full"
                                            style={{ width: `${Math.min(100, enemy.healthPercent)}%` }}
                                        />
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </section>
            )}

            {!hasNightwave && !hasEvents && !hasInvasions && !hasAcolytes && (
                <div className="py-8 text-center text-sm text-[color:var(--wf-text-dim)]">No active events, invasions, or Nightwave acts.</div>
            )}
        </div>
    );
}

// ── Traders tab ───────────────────────────────────────────────────────────────

function TradersTab({ data, opportunityIndex, matchesOnly }: { data: WorldStateData; opportunityIndex: WorldStateOpportunityIndex; matchesOnly: boolean }) {
    const now = useWorldStateNow();
    const [baroSearch, setBaroSearch] = useState("");
    const [varziaSearch, setVarziaSearch] = useState("");
    const inventory = useTrackerStore((s) => s.state.inventory);
    const isTraderItemOwned = (itemName: string, uniqueName?: string) => {
        if (uniqueName) {
            const counts = inventory.counts ?? {};
            if (Number(counts[uniqueName] ?? counts[`items:${uniqueName}`] ?? counts[`mods:${uniqueName}`] ?? 0) > 0) {
                return true;
            }
        }
        return isItemOwned(itemName, inventory);
    };
    const baroWindow = getCurrentOrNextVoidTrader(data.voidTraders, now);
    const baro = baroWindow?.trader ?? data.voidTrader;
    const baroActive = baroWindow ? baroWindow.active : (baro ? isWorldStateEntryActive(baro, now) : false);
    const varziaActive = data.vaultTrader ? isWorldStateEntryActive(data.vaultTrader, now) : false;
    const currentFlashSales = data.flashSales.filter((sale) => isWorldStateEntryActive(sale, now));

    return (
        <div className="space-y-4">
            {/* Baro Ki'Teer */}
            <section id="baro">
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 overflow-hidden">
                    <div className={[
                        "flex items-center justify-between px-4 py-2.5 border-b border-[color:var(--wf-border-subtle)]/60",
                        baroActive ? "bg-amber-950/20" : "bg-[color:var(--wf-surface-soft)]/40",
                    ].join(" ")}>
                        <div>
                            <div className={["text-xs font-semibold uppercase tracking-wide", baroActive ? "text-amber-300" : "text-[color:var(--wf-text)]"].join(" ")}>
                                {baroActive ? "● Baro Ki'Teer — Here Now" : "Baro Ki'Teer"}
                            </div>
                            {baro && (
                                <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">{baro.location}</div>
                            )}
                        </div>
                        {baro && (
                            <div className="text-[10px] text-[color:var(--wf-text-dim)] text-right">
                                {baroActive
                                    ? <>Leaves <Countdown expiry={baro.expiry} now={now} className="font-mono text-[color:var(--wf-text-muted)]" /></>
                                    : new Date(baro.activation).getTime() > now
                                        ? <>Arrives <Countdown expiry={baro.activation} now={now} className="font-mono text-[color:var(--wf-text-muted)]" /></>
                                        : null
                                }
                            </div>
                        )}
                    </div>
                    <div className="p-3">
                        {baroActive && baro?.inventory.length ? (() => {
                            const allItems = baro.inventory;
                            const q = baroSearch.trim().toLowerCase();
                            const matchingItems = matchesOnly ? allItems.filter((item) => opportunityIndex.byBaroItem[baroBadgeKey(item.item)]) : allItems;
                            const filtered = q ? matchingItems.filter((it) => it.item.toLowerCase().includes(q)) : matchingItems;
                            const freeItems    = allItems.filter((it) => it.ducats === 0).length;
                            const totalDucats  = allItems.reduce((s, it) => s + it.ducats, 0);
                            const totalCredits = allItems.reduce((s, it) => s + it.credits, 0);
                            return (
                                <>
                                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)] flex items-center gap-2">
                                            <span>{allItems.length} items</span>
                                            {freeItems > 0 && (
                                                <span className="rounded border border-green-600/60 bg-green-900/30 px-1.5 py-px text-[9px] font-bold text-green-300">
                                                    {freeItems} FREE
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-[10px] text-[color:var(--wf-text-dim)]">
                                            <span className="text-amber-400">{totalDucats.toLocaleString()} duc</span>
                                            <span className="text-[color:var(--wf-text-disabled)] mx-1">+</span>
                                            <span className="text-yellow-300">{totalCredits.toLocaleString()} cr</span>
                                            <span className="text-[color:var(--wf-text-disabled)] ml-1">total</span>
                                        </div>
                                    </div>
                                    <input
                                        className="mb-2 w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:outline-none focus:border-amber-700/60"
                                        placeholder="Filter Baro's inventory…"
                                        value={baroSearch}
                                        onChange={(e) => setBaroSearch(e.target.value)}
                                    />
                                    {filtered.length === 0 ? (
                                        <div className="text-xs text-[color:var(--wf-text-dim)] py-2">No items match "{baroSearch}".</div>
                                    ) : (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                                            {filtered.map((item, i) => {
                                                const free = item.ducats === 0;
                                                return (
                                                    <div key={i} className={[
                                                        "rounded-xl border px-3 py-2 flex items-center justify-between gap-2",
                                                        free
                                                            ? "border-green-700/50 bg-green-950/20"
                                                            : "border-amber-800/30 bg-amber-950/10",
                                                    ].join(" ")}>
                                                        <div className="min-w-0 truncate">
                                                            <div className={["text-xs truncate", free ? "text-green-200 font-medium" : "text-[color:var(--wf-text)]"].join(" ")}>{item.item}</div>
                                                            {isTraderItemOwned(item.item) && (
                                                                <span className="mt-0.5 inline-block rounded border border-emerald-700/50 bg-emerald-950/20 px-1 py-px text-[9px] font-semibold text-emerald-300">Owned</span>
                                                            )}
                                                            <OpportunityBadges badge={opportunityIndex.byBaroItem[baroBadgeKey(item.item)]} />
                                                        </div>
                                                        <div className="shrink-0 text-right text-[10px] whitespace-nowrap">
                                                            {free
                                                                ? <span className="rounded border border-green-600/60 bg-green-900/40 px-1 py-px text-[9px] font-bold text-green-300 mr-1">FREE</span>
                                                                : <><span className="text-amber-300">{item.ducats.toLocaleString()} duc</span><span className="text-[color:var(--wf-text-disabled)] mx-0.5">+</span></>
                                                            }
                                                            <span className="text-yellow-200">{item.credits.toLocaleString()} cr</span>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </>
                            );
                        })() : (
                            <div className="text-xs text-[color:var(--wf-text-dim)] py-2 text-center">
                                {baro ? "Baro is away" : "No Baro stock this rotation"}
                            </div>
                        )}
                    </div>
                </div>
            </section>

            {/* Varzia (Primed Resurgence) */}
            {data.vaultTrader && (
                <section id="varzia">
                    <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/30 overflow-hidden">
                        <div className={[
                            "flex items-center justify-between px-4 py-2.5 border-b border-[color:var(--wf-border-subtle)]/60",
                            varziaActive ? "bg-violet-950/20" : "bg-[color:var(--wf-surface-soft)]/40",
                        ].join(" ")}>
                            <div>
                                <div className={["text-xs font-semibold uppercase tracking-wide", varziaActive ? "text-violet-300" : "text-[color:var(--wf-text)]"].join(" ")}>
                                    {varziaActive ? "● Varzia — Active" : "Varzia"} · Primed Resurgence
                                </div>
                                {data.vaultTrader.location && (
                                    <div className="text-[10px] text-[color:var(--wf-text-dim)] mt-0.5">{data.vaultTrader.location}</div>
                                )}
                            </div>
                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">
                                {varziaActive
                                    ? <>Ends <Countdown expiry={data.vaultTrader.expiry} now={now} className="font-mono text-[color:var(--wf-text-muted)]" /></>
                                    : data.vaultTrader.activation && new Date(data.vaultTrader.activation).getTime() > now
                                        ? <>Returns <Countdown expiry={data.vaultTrader.activation} now={now} className="font-mono text-[color:var(--wf-text-muted)]" /></>
                                        : null
                                }
                            </div>
                        </div>
                        <div className="p-3">
                            {varziaActive && data.vaultTrader.inventory.length > 0 ? (() => {
                                const allItems = data.vaultTrader.inventory;
                                const q = varziaSearch.trim().toLowerCase();
                                const matchingItems = matchesOnly
                                    ? allItems.filter((item) => opportunityIndex.byBaroItem[baroBadgeKey(item.item)])
                                    : allItems;
                                const filtered = q ? matchingItems.filter((it) => it.item.toLowerCase().includes(q)) : matchingItems;
                                const discountedItems = allItems.filter((it) => (it.discount ?? 0) > 0).length;
                                const totalRegalAya = allItems.reduce((s, it) => s + (it.ducats ?? 0), 0);
                                const totalAya = allItems.reduce((s, it) => s + (it.credits ?? 0), 0);

                                return (
                                    <>
                                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)] flex items-center gap-2">
                                                <span>{allItems.length} items</span>
                                                {discountedItems > 0 && (
                                                    <span
                                                        className="rounded border border-cyan-600/60 bg-cyan-900/30 px-1.5 py-px text-[9px] font-bold text-cyan-300"
                                                        title="These items currently have a discount in Varzia's shop"
                                                    >
                                                        {discountedItems} DISCOUNTED
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[10px] text-[color:var(--wf-text-dim)]">
                                                {totalRegalAya > 0 && <span className="text-fuchsia-300">{totalRegalAya.toLocaleString()} Regal Aya</span>}
                                                {totalRegalAya > 0 && totalAya > 0 && <span className="text-[color:var(--wf-text-disabled)] mx-1">+</span>}
                                                {totalAya > 0 && <span className="text-amber-300">{totalAya.toLocaleString()} Aya</span>}
                                                {(totalRegalAya > 0 || totalAya > 0) && <span className="text-[color:var(--wf-text-disabled)] ml-1">total</span>}
                                            </div>
                                        </div>
                                        <input
                                            className="mb-2 w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:outline-none focus:border-violet-700/60"
                                            placeholder="Filter Varzia's inventory…"
                                            value={varziaSearch}
                                            onChange={(e) => setVarziaSearch(e.target.value)}
                                        />
                                        {filtered.length === 0 ? (
                                            <div className="text-xs text-[color:var(--wf-text-dim)] py-2">No items match "{varziaSearch}".</div>
                                        ) : (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                                                {filtered.map((item, i) => {
                                                    const discounted = (item.discount ?? 0) > 0;
                                                    return (
                                                        <div
                                                            key={i}
                                                            className={[
                                                                "rounded-xl border px-3 py-2 flex items-center justify-between gap-2",
                                                                discounted
                                                                        ? "border-cyan-700/50 bg-cyan-950/20"
                                                                        : "border-violet-800/30 bg-violet-950/10",
                                                            ].join(" ")}
                                                        >
                                                            <div className="min-w-0 truncate">
                                                                <div className="text-xs truncate text-[color:var(--wf-text)]">{item.item}</div>
                                                                {isTraderItemOwned(item.item, item.uniqueName) && (
                                                                    <span className="mt-0.5 inline-block rounded border border-emerald-700/50 bg-emerald-950/20 px-1 py-px text-[9px] font-semibold text-emerald-300">Owned</span>
                                                                )}
                                                                <OpportunityBadges badge={opportunityIndex.byBaroItem[baroBadgeKey(item.item)]} />
                                                            </div>
                                                            <div className="shrink-0 text-right text-[10px] whitespace-nowrap">
                                                                {(item.ducats ?? 0) > 0 && (
                                                                    <>
                                                                        <span className="text-fuchsia-300">{item.ducats?.toLocaleString()} Regal Aya</span>
                                                                        {(item.credits ?? 0) > 0 && <span className="text-[color:var(--wf-text-disabled)] mx-0.5">+</span>}
                                                                    </>
                                                                )}
                                                                {(item.credits ?? 0) > 0 && <span className="text-amber-200">{item.credits?.toLocaleString()} Aya</span>}
                                                                {discounted && (
                                                                    <span
                                                                        className="ml-1 rounded border border-cyan-600/60 bg-cyan-900/40 px-1 py-px text-[9px] font-bold text-cyan-300"
                                                                        title={`Discounted ${item.discount}%`}
                                                                    >
                                                                        -{item.discount}%
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </>
                                );
                            })() : (
                                <div className="text-xs text-[color:var(--wf-text-dim)] py-2 text-center">
                                    {varziaActive ? "No inventory available." : "Varzia is not currently active."}
                                </div>
                            )}
                        </div>
                    </div>
                </section>
            )}

            {!baro && !data.vaultTrader && (
                <div className="py-4 text-center text-sm text-[color:var(--wf-text-dim)]">No trader data available.</div>
            )}

            <SyndicateBountiesSection missions={data.syndicateMissions} now={now} />

            {currentFlashSales.length > 0 && (
                <section>
                    <div className="text-xs font-semibold text-[color:var(--wf-text-muted)] uppercase tracking-wider mb-2">Current Store Offers ({currentFlashSales.length})</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {currentFlashSales.slice(0, 6).map((sale, index) => (
                            <div key={String(sale.id ?? index)} className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/40 px-3 py-2">
                                <div className="text-xs font-medium text-[color:var(--wf-text)]">{String(sale.item ?? "Store offer")}</div>
                                <div className="mt-1 text-[10px] text-[color:var(--wf-text-dim)]">Limited availability · platform pricing may vary</div>
                                {typeof sale.expiry === "string" && <div className="mt-1 text-[10px] text-[color:var(--wf-text-dim)]">Ends in <Countdown expiry={sale.expiry} now={now} className="font-mono text-[color:var(--wf-text-muted)]" /></div>}
                            </div>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function WorldState() {
    const now = useWorldStateNow();
    const snapshot = useWorldStateSnapshot();
    const { data, fetchedAt, isLoading, isRefreshing, error } = snapshot;
    const [pendingTarget] = useState(consumePendingWorldStateTarget);
    const [activeTab, setActiveTab] = useState<Tab>(() => pendingTarget?.tab ?? "overview");
    const [matchesOnly, setMatchesOnly] = useState(false);
    useEffect(() => {
        if (!pendingTarget?.anchor) return;
        window.setTimeout(() => {
            document.getElementById(pendingTarget.anchor!)?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 0);
    }, [pendingTarget]);
    const completedPrereqs = useTrackerStore((state) => state.state.prereqs?.completed ?? EMPTY_BOOL_RECORD);
    const starChartCompletedNodes = useTrackerStore((state) => state.state.missions?.nodeCompleted ?? EMPTY_BOOL_RECORD);
    const goals = useTrackerStore((state) => state.state.goals ?? EMPTY_GOAL_LIST);
    const inventory = useTrackerStore((state) => state.state.inventory);
    const masteryRank = useTrackerStore((state) => state.state.player?.masteryRank ?? null);
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const liveOpportunities = useMemo(() => buildLiveOpportunities({
        snapshot, now, goals, inventory, completedPrereqs, starChartCompletedNodes,
        spoilerProtectionEnabled: spoilerProtection, masteryRank,
    }), [completedPrereqs, goals, inventory, masteryRank, now, snapshot, spoilerProtection, starChartCompletedNodes]);
    const opportunityIndex = useMemo(() => buildWorldStateOpportunityIndex(liveOpportunities), [liveOpportunities]);
    const matchCount = Object.keys(opportunityIndex.byFissureId).length
        + Object.keys(opportunityIndex.byInvasionId).length
        + Object.keys(opportunityIndex.byBaroItem).length
        + Object.keys(opportunityIndex.byActivityId).length;
    const loadState = !data ? (isLoading ? "loading" : "error") : "ok";
    const refresh = () => { void fetchWorldState(true).catch(() => {}); };

    const activeFissures = data?.fissures.filter((f) => isWorldStateEntryActive(f, now) && !f.isHard).length ?? 0;
    const activeSteelFissures = data?.fissures.filter((f) => isWorldStateEntryActive(f, now) && f.isHard).length ?? 0;
    const activeActivities = useVisibleWorldActivitySummary(data, now).total;
    const baroWindow = data ? getCurrentOrNextVoidTrader(data.voidTraders, now) : null;
    const baro = baroWindow?.trader ?? data?.voidTrader ?? null;
    const baroActive = baroWindow ? baroWindow.active : Boolean(baro && isWorldStateEntryActive(baro, now));
    const traderInventory = baro && baroActive ? baro.inventory.length : 0;

    return (
        <div className="mx-auto flex w-full max-w-[1760px] min-w-0 flex-col gap-4 pb-4">
            <WorkspaceHero
                eyebrow="Command Workspace"
                title="World State"
                description="Active fissures, cycles, traders, and events."
                actions={
                    <>
                        {fetchedAt && (
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-[color:var(--wf-text-dim)]">
                                Updated {formatAge(fetchedAt, now)}
                                <InfoHint label="About this update">
                                    World state refreshes from the community feed. Timers and event data may come from separate updates.
                                </InfoHint>
                            </span>
                        )}
                        <WorkspaceAction
                            onClick={refresh}
                            className="inline-flex items-center gap-1.5 text-xs disabled:opacity-40"
                        >
                            <svg
                                className={["h-3.5 w-3.5", isLoading || isRefreshing ? "animate-spin" : ""].join(" ")}
                                viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                                strokeLinecap="round" strokeLinejoin="round"
                            >
                                <polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 .49-4" />
                            </svg>
                            {isLoading || isRefreshing ? "Refreshing…" : "Refresh"}
                        </WorkspaceAction>
                        <WorkspaceAction onClick={() => { window.location.hash = "#/settings"; }} className="text-xs">
                            Settings
                        </WorkspaceAction>
                    </>
                }
                stats={
                    <>
                        <WorkspaceStat
                            label="Intel status"
                            value={error ? "Live data temporarily unavailable" : loadState === "ok" ? "Live" : loadState === "loading" ? "Syncing" : "Live data temporarily unavailable"}
                            hint={error ? "Showing last saved update." : data?.buildLabel ? `Warframe ${data.buildLabel}; shared five-minute refresh.` : "Shared five-minute refresh cadence."}
                        />
                        <WorkspaceStat
                            label="Active fissures"
                            value={`${activeFissures} Normal · ${activeSteelFissures} SP`}
                            hint="Normal and Steel Path fissures currently available for relic cracking."
                        />
                        <WorkspaceStat
                            label="Activities"
                            value={activeActivities}
                            hint="Current alerts, events, Nightwave acts, and open invasions."
                        />
                        <WorkspaceStat
                            label="Trader stock"
                            value={traderInventory}
                            hint="Void Trader inventory lines if Baro is currently present."
                        />
                    </>
                }
            />

            {/* Loading (first load) */}
            {loadState === "loading" && !data && (
                <div className="flex items-center justify-center gap-2 py-16 text-sm text-[color:var(--wf-text-dim)]">
                    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 .49-4" />
                    </svg>
                    Fetching world state…
                </div>
            )}

            {/* Error */}
            {loadState === "error" && (
                <div className="rounded-xl border border-rose-800/50 bg-rose-950/20 p-4 text-xs text-rose-300 space-y-2">
                    <div className="font-semibold">Failed to load world state</div>
                    <p className="text-rose-400/80">{error}</p>
                    <p className="text-rose-500">Live data temporarily unavailable.</p>
                    <button
                        onClick={refresh}
                        className="rounded-lg border border-rose-700/50 px-3 py-1.5 text-[11px] text-rose-300 hover:bg-rose-950/40 transition-colors"
                    >
                        Try again
                    </button>
                </div>
            )}

            {error && data && (
                <div className="rounded-lg border border-amber-800/40 bg-amber-950/15 px-3 py-2 text-xs text-amber-200">
                    Showing last saved update · {fetchedAt ? formatAge(fetchedAt, now) : "time unavailable"}. {error}
                </div>
            )}

            {/* Content */}
            {data && (
                <>
                    {/* Mobile cycle strip: the pulse stays reachable without a wide layout. */}
                    <div className="lg:hidden min-w-0">
                        <WorldStatePulseRail compact>
                            <div className="flex min-w-max gap-2">
                                {[
                                    data.cetusCycle && { name: "Cetus", cycle: data.cetusCycle, nextLabel: data.cetusCycle.state === "day" ? "Night" : "Day" },
                                    data.vallisCycle && { name: "Vallis", cycle: data.vallisCycle, nextLabel: data.vallisCycle.state === "warm" ? "Cold" : "Warm" },
                                    data.cambionCycle && { name: "Drift", cycle: data.cambionCycle, nextLabel: data.cambionCycle.state === "fass" ? "Vome" : "Fass" },
                                    data.zarimanCycle && { name: "Zariman", cycle: data.zarimanCycle, nextLabel: "Next" },
                                    data.duviriCycle && { name: "Duviri", cycle: { state: data.duviriCycle.state, expiry: data.duviriCycle.expiry, timeLeft: "" }, nextLabel: "Next" },
                                    data.earthCycle && { name: "Earth", cycle: data.earthCycle, nextLabel: data.earthCycle.state === "day" ? "Night" : "Day" },
                                ].filter(Boolean).map((cycle) => {
                                    const item = cycle as { name: string; cycle: WsCycle; nextLabel: string };
                                    return <CycleCard key={item.name} {...item} now={now} />;
                                })}
                            </div>
                        </WorldStatePulseRail>
                    </div>

                    {/* Mobile: Pulse / Fissures / Activities / Traders */}
                    <div className="lg:hidden min-w-0 space-y-3">
                        <WorkspaceSegmented className="grid w-full grid-cols-4 gap-1">
                            {([
                                ["overview", "Pulse"],
                                ["fissures", "Fissures"],
                                ["activities", "Activities"],
                                ["traders", "Traders"],
                            ] as Array<[Tab, string]>).map(([key, label]) => (
                                <WorkspaceSegmentedButton
                                    key={key}
                                    className="min-h-10 px-1 text-center text-xs"
                                    active={(activeTab === key) || (key === "overview" && activeTab === "missions")}
                                    onClick={() => setActiveTab(key)}
                                >
                                    {label}
                                </WorkspaceSegmentedButton>
                            ))}
                        </WorkspaceSegmented>
                        {matchCount > 0 && (
                            <div className="flex justify-end">
                                <WorkspacePillButton className="min-h-10" label={`Matches my goals (${matchCount})`} active={matchesOnly} onClick={() => setMatchesOnly((value) => !value)} />
                            </div>
                        )}
                        {activeTab === "overview" || activeTab === "missions" ? <WorldStatePulseRail><PulseRailContent data={data} /></WorldStatePulseRail> : null}
                        {activeTab === "fissures" && <WorldStateFissuresPanel><FissuresTab fissures={data.fissures} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateFissuresPanel>}
                        {activeTab === "activities" && <WorldStateActivitiesPanel><ActivitiesTab data={data} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateActivitiesPanel>}
                        {activeTab === "traders" && <WorldStateTradersPanel><TradersTab data={data} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateTradersPanel>}
                    </div>

                    {/* Desktop: sticky pulse rail + active operations pane. */}
                    <div className="hidden lg:grid lg:grid-cols-[380px_minmax(0,1fr)] xl:grid-cols-[400px_minmax(0,1fr)] lg:items-start lg:gap-4">
                        <WorldStatePulseRail><PulseRailContent data={data} /></WorldStatePulseRail>
                        <main className="min-w-0 space-y-3" aria-label="Active operations">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <WorkspaceSegmented>
                                    {([
                                        ["fissures", "Fissures & Storms"],
                                        ["activities", "Events, Invasions & Nightwave"],
                                        ["traders", "Traders & Bounties"],
                                    ] as Array<[Tab, string]>).map(([key, label]) => (
                                        <WorkspaceSegmentedButton key={key} active={(activeTab === key) || ((activeTab === "overview" || activeTab === "missions") && key === "fissures")} onClick={() => setActiveTab(key)}>
                                            {label}
                                        </WorkspaceSegmentedButton>
                                    ))}
                                </WorkspaceSegmented>
                                {matchCount > 0 && <WorkspacePillButton label={`Matches my goals (${matchCount})`} active={matchesOnly} onClick={() => setMatchesOnly((value) => !value)} />}
                            </div>
                            {activeTab === "activities" && <WorldStateActivitiesPanel><ActivitiesTab data={data} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateActivitiesPanel>}
                            {activeTab === "traders" && <WorldStateTradersPanel><TradersTab data={data} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateTradersPanel>}
                            {(activeTab === "fissures" || activeTab === "overview" || activeTab === "missions") && <WorldStateFissuresPanel><FissuresTab fissures={data.fissures} opportunityIndex={opportunityIndex} matchesOnly={matchesOnly} /></WorldStateFissuresPanel>}
                        </main>
                    </div>
                </>
            )}
        </div>
    );
}
