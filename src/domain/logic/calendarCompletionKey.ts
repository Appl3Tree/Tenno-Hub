// ===== FILE: src/domain/logic/calendarCompletionKey.ts =====
//
// Canonical scoped completion key for 1999 (Höllvania) Calendar events.
// Shared across WorldState.tsx, TrackerCalendarModal, and StarChartHollvaniaView
// so completion checkmarks stay synchronized and never leak across season rotations.

export interface CalendarScopeLike {
    season?: string | null;
    yearIteration?: number | null;
}

export function calendarEventCompletionKey(
    calendar: CalendarScopeLike | null | undefined,
    dayIndex: number,
    eventIndex: number,
): string {
    const seasonKey = String(calendar?.season ?? "").trim() || "unknown";
    const yearIterationKey = typeof calendar?.yearIteration === "number" && Number.isFinite(calendar.yearIteration)
        ? calendar.yearIteration
        : 0;
    return `calendar:${seasonKey}:${yearIterationKey}:${dayIndex}:${eventIndex}`;
}
