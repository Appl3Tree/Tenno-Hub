import { loadHtml } from "../../../test/htmlQuery";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarAgenda } from "../resetTrackerCalendar";
import type { TaskDef } from "../resetTrackerData";
import {
    buildCalendarTaskEvents,
    calendarRange,
    getNextResets,
    makeDefault,
    startResetTrackerClock,
    syncResets,
} from "../resetTrackerTime";

const DAILY_TASK: TaskDef = {
    id: "standing_ostron",
    label: "Ostron Standing",
    bucket: "primary_daily",
    description: "Earn Ostron standing.",
};

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("Reset Tracker clock rollover", () => {
    it.each([
        { at: "2026-08-30T00:00:00Z", weekly: false, nextMonday: "2026-08-31T00:00:00.000Z" },
        { at: "2026-08-31T00:00:00Z", weekly: true, nextMonday: "2026-09-07T00:00:00.000Z" },
    ])("advances at $at while an input has focus and refreshes only once", ({ at, weekly, nextMonday }) => {
        vi.useFakeTimers();
        const boundary = new Date(at);
        vi.setSystemTime(boundary.getTime() - 120_000);
        const input = { tagName: "INPUT", value: "Ostron standing", selectionStart: 0, selectionEnd: 6 };
        vi.stubGlobal("document", { activeElement: input });
        let now = new Date();
        const previous = {
            ...makeDefault(now),
            completedPrimaryDailyTaskIds: [DAILY_TASK.id],
            completedWeeklyMondayTaskIds: ["archon_hunt"],
            netracellRuns: 3,
        };
        let state = previous;
        const refresh = vi.fn();
        const stop = startResetTrackerClock((time) => {
            now = time;
            state = syncResets(state, time);
        }, refresh);

        try {
            vi.advanceTimersByTime(60_000);
            expect(now.getTime()).toBe(boundary.getTime() - 60_000);
            expect(refresh).not.toHaveBeenCalled();
            expect(state).toBe(previous);

            vi.advanceTimersByTime(60_000);
            expect(state.primaryDailyResetKey).toBe(at.slice(0, 10));
            expect(state.completedPrimaryDailyTaskIds).toEqual([]);
            expect(state.completedWeeklyMondayTaskIds).toEqual(weekly ? [] : ["archon_hunt"]);
            expect(state.netracellRuns).toBe(weekly ? 0 : 3);
            expect(previous.completedPrimaryDailyTaskIds).toEqual([DAILY_TASK.id]);
            expect(getNextResets(now).primary_daily.getTime()).toBe(boundary.getTime() + 86_400_000);
            expect(getNextResets(now).weekly_monday.toISOString()).toBe(nextMonday);

            const afterRollover = state;
            vi.advanceTimersByTime(120_000);
            expect(now.getTime()).toBe(boundary.getTime() + 120_000);
            expect(state).toBe(afterRollover);
            expect(refresh).toHaveBeenCalledTimes(1);
            expect(document.activeElement).toBe(input);
            expect(input).toMatchObject({ value: "Ostron standing", selectionStart: 0, selectionEnd: 6 });
        } finally {
            stop();
        }
    });
});

it("gives Details its own button without allowing an old span to toggle the new occurrence", () => {
    const now = new Date("2026-08-31T00:00:00Z");
    const range = calendarRange(now, "month");
    const events = buildCalendarTaskEvents([DAILY_TASK], range.start, range.end, null, now);
    const $ = loadHtml(renderToStaticMarkup(createElement(CalendarAgenda, {
        events,
        scale: "month",
        anchor: now,
        timeMode: "utc",
        selectedEventId: null,
        onToggleTask: vi.fn(),
        onOpenDetails: vi.fn(),
        now,
        taskStateById: { [DAILY_TASK.id]: "completed" },
    })));

    const row = $('button[aria-label="Toggle completion for Ostron Standing"]');
    expect(row.parent().children('button[type="button"][aria-label="View details for Ostron Standing"]')).toHaveLength(1);
    const current = $('button[aria-label="Toggle completion for Ostron Standing, 2026-08-31 00:00 UTC"]');
    expect(current.attr("aria-pressed")).toBe("true");
    expect(current.attr("disabled")).toBeUndefined();
    expect(current.parent().children('button[type="button"][aria-label="View details for Ostron Standing, 2026-08-31 00:00 UTC"]')).toHaveLength(1);
    const previous = $('button[aria-label="Toggle completion for Ostron Standing, 2026-08-30 00:00 UTC"]');
    expect(previous.attr("disabled")).toBeDefined();
    expect(previous.attr("aria-pressed")).toBeUndefined();
    expect(previous.parent().children('button[aria-label="View details for Ostron Standing, 2026-08-30 00:00 UTC"]:not([disabled])')).toHaveLength(1);
});
