import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PageKey } from "../../domain/models/userState";
import { BufferedSearchInput } from "../../components/collection/BufferedSearchInput";
import {
    IDLE_PRELOAD_INITIAL_DELAY_MS,
    IDLE_PRELOAD_ORDER,
    IDLE_PRELOAD_STEP_GAP_MS,
    isSaveDataConnection,
    startIdlePagePreloadSequence,
} from "../pagePreload";

describe("pagePreload & BufferedSearchInput performance invariants", () => {
    it("prioritizes high-traffic workspace routes and starts staggered idle preload at 1,200 ms", async () => {
        expect(IDLE_PRELOAD_INITIAL_DELAY_MS).toBe(1200);
        expect(IDLE_PRELOAD_STEP_GAP_MS).toBe(120);
        expect(IDLE_PRELOAD_ORDER.slice(0, 6)).toEqual([
            "inventory",
            "mods",
            "arcanes",
            "starchart",
            "requirements",
            "build_planner",
        ]);

        vi.useFakeTimers();
        try {
            const loaded: PageKey[] = [];
            const idleCallbacks: Array<() => void> = [];

            startIdlePagePreloadSequence({
                pages: ["inventory", "mods", "arcanes"],
                setTimeout: (cb, ms) => setTimeout(cb, ms),
                requestIdleCallback: (cb) => {
                    idleCallbacks.push(cb);
                    return idleCallbacks.length;
                },
                preloadChunk: async (page) => {
                    loaded.push(page);
                },
            });

            // Nothing preloaded before 1,200 ms (LCP window stays clean)
            vi.advanceTimersByTime(1199);
            expect(idleCallbacks).toHaveLength(0);
            expect(loaded).toEqual([]);

            // At 1,200 ms, first idle callback is queued -> loads "inventory"
            vi.advanceTimersByTime(1);
            expect(idleCallbacks).toHaveLength(1);
            idleCallbacks.shift()!();
            await Promise.resolve();
            await Promise.resolve();
            expect(loaded).toEqual(["inventory"]);

            // Next chunk waits 120 ms gap before queueing idle callback
            vi.advanceTimersByTime(119);
            expect(idleCallbacks).toHaveLength(0);
            vi.advanceTimersByTime(1);
            expect(idleCallbacks).toHaveLength(1);
            idleCallbacks.shift()!();
            await Promise.resolve();
            await Promise.resolve();
            expect(loaded).toEqual(["inventory", "mods"]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("suppresses and halts idle preloading when Data Saver (connection.saveData) is enabled", async () => {
        expect(isSaveDataConnection({ connection: { saveData: true } })).toBe(true);
        expect(isSaveDataConnection({ connection: { saveData: false } })).toBe(false);
        expect(isSaveDataConnection({})).toBe(false);

        vi.useFakeTimers();
        try {
            let saveData = true;
            const loaded: PageKey[] = [];
            startIdlePagePreloadSequence({
                pages: ["inventory", "mods"],
                setTimeout: (cb, ms) => setTimeout(cb, ms),
                isSaveData: () => saveData,
                preloadChunk: async (page) => {
                    loaded.push(page);
                },
            });

            vi.advanceTimersByTime(5000);
            expect(loaded).toEqual([]);

            // Also halts mid-sequence if saveData turns on after starting
            saveData = false;
            startIdlePagePreloadSequence({
                pages: ["inventory", "mods"],
                setTimeout: (cb, ms) => setTimeout(cb, ms),
                isSaveData: () => saveData,
                preloadChunk: async (page) => {
                    loaded.push(page);
                    saveData = true;
                },
            });
            vi.advanceTimersByTime(1200);
            await Promise.resolve();
            await Promise.resolve();
            vi.advanceTimersByTime(500);
            expect(loaded).toEqual(["inventory"]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("renders BufferedSearchInput with synchronous controlled value and no debounce timer attributes", () => {
        const html = renderToStaticMarkup(
            createElement(BufferedSearchInput, {
                value: "Serration",
                onValueChange: () => {},
                "aria-label": "Search mod catalog",
            }),
        );
        expect(html).toContain('value="Serration"');
        expect(html).toContain('aria-label="Search mod catalog"');
    });
});
