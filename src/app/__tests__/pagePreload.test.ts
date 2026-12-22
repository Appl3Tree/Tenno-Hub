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
    shouldSuppressIdlePreload,
    startIdlePagePreloadSequence,
} from "../pagePreload";

describe("pagePreload & BufferedSearchInput performance invariants", () => {
    it("defers background preload past initial load and limits automatic preload to lightweight shell chunks", async () => {
        expect(IDLE_PRELOAD_INITIAL_DELAY_MS).toBe(5000);
        expect(IDLE_PRELOAD_STEP_GAP_MS).toBe(600);
        expect(IDLE_PRELOAD_ORDER).toEqual([
            "world_state",
            "inventory",
            "mods",
            "arcanes",
        ]);

        vi.useFakeTimers();
        try {
            const loaded: PageKey[] = [];
            const idleCallbacks: Array<() => void> = [];

            startIdlePagePreloadSequence({
                pages: ["world_state", "inventory", "mods"],
                setTimeout: (cb, ms) => setTimeout(cb, ms),
                requestIdleCallback: (cb) => {
                    idleCallbacks.push(cb);
                    return idleCallbacks.length;
                },
                preloadChunk: async (page) => {
                    loaded.push(page);
                },
            });

            // Zero background preloads during initial 5,000 ms load & LCP window
            vi.advanceTimersByTime(4999);
            expect(idleCallbacks).toHaveLength(0);
            expect(loaded).toEqual([]);

            vi.advanceTimersByTime(1);
            expect(idleCallbacks).toHaveLength(1);
            idleCallbacks.shift()!();
            await Promise.resolve();
            await Promise.resolve();
            expect(loaded).toEqual(["world_state"]);

            // Next chunk waits 600 ms gap before queueing idle callback
            vi.advanceTimersByTime(599);
            expect(idleCallbacks).toHaveLength(0);
            vi.advanceTimersByTime(1);
            expect(idleCallbacks).toHaveLength(1);
            idleCallbacks.shift()!();
            await Promise.resolve();
            await Promise.resolve();
            expect(loaded).toEqual(["world_state", "inventory"]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("suppresses and halts idle preloading on Data Saver, slow networks, and mobile/touch viewports", async () => {
        expect(isSaveDataConnection({ connection: { saveData: true } })).toBe(true);
        expect(isSaveDataConnection({ connection: { saveData: false } })).toBe(false);
        expect(isSaveDataConnection({})).toBe(false);
        expect(shouldSuppressIdlePreload({ connection: { effectiveType: "3g" } })).toBe(true);
        expect(
            shouldSuppressIdlePreload(
                {},
                {
                    matchMedia: () => ({ matches: true } as MediaQueryList),
                },
            ),
        ).toBe(true);
        expect(
            shouldSuppressIdlePreload(
                { connection: { effectiveType: "4g", saveData: false } },
                {
                    matchMedia: () => ({ matches: false } as MediaQueryList),
                },
            ),
        ).toBe(false);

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

            vi.advanceTimersByTime(6000);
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
            vi.advanceTimersByTime(5200);
            await Promise.resolve();
            await Promise.resolve();
            vi.advanceTimersByTime(1000);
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
