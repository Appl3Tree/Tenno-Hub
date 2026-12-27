// @vitest-environment happy-dom
import { act, createElement, Profiler } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import * as codexClient from "../../domain/codex/codexClient";
import { seedPreparedCodexDataset } from "../../domain/codex/codexDataLoader";
import { executeCodexQuery, type CodexQueryRequestPayload } from "../../domain/codex/codexEngine";
import { makeDefaultState } from "../../store/progressPack";
import { useTrackerStore } from "../../store/store";
import Codex from "../Codex";

vi.mock("../../lib/useWorldStateData", () => ({ useWorldStateData: () => null }));

it("reuses warm results across view changes and re-queries only for changed inputs", async () => {
    const dataset = seedPreparedCodexDataset([]);
    const query = vi.fn(async (payload: CodexQueryRequestPayload) => executeCodexQuery(dataset, payload));
    const client = vi.spyOn(codexClient, "getSharedCodexQueryClient").mockReturnValue({
        query, warmup: vi.fn(), dispose: vi.fn(),
    });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const saved = useTrackerStore.getState().state;
    useTrackerStore.setState({ state: makeDefaultState() });
    // Happy DOM fires hashchange for replaceState; browsers don't. Navigate with popstate below.
    const ignoreSyntheticHashChange = (event: Event) => event.stopImmediatePropagation();
    window.addEventListener("hashchange", ignoreSyntheticHashChange);
    window.history.replaceState({}, "", "#/codex?view=grid");
    const container = document.createElement("div");
    const root = createRoot(container);
    const commit = vi.fn();
    const page = createElement(Profiler, { id: "codex", onRender: commit }, createElement(Codex));
    const viewButton = (label: string) => Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === label)!;
    const visitHash = async (hash: string) => {
        await act(async () => {
            window.history.replaceState({}, "", hash);
            window.dispatchEvent(new PopStateEvent("popstate"));
        });
    };
    try {
        await act(async () => root.render(page));
        expect(query).toHaveBeenCalledTimes(1);

        await act(async () => viewButton("List").click());
        expect(viewButton("List").getAttribute("aria-pressed")).toBe("true");
        expect(query).toHaveBeenCalledTimes(1);

        // Remounting proves List hit the shared warm cache, not the prior component's result state.
        await act(async () => root.render(null));
        await act(async () => root.render(page));
        expect(query).toHaveBeenCalledTimes(1);
        expect(container.textContent).toContain("No collectibles match your current Codex filters");

        await visitHash("#/codex?view=grid");
        expect(viewButton("Grid").getAttribute("aria-pressed")).toBe("true");
        expect(query).toHaveBeenCalledTimes(1);

        commit.mockClear();
        await act(async () => useTrackerStore.getState().toggleWorldStateCategoryHidden("alerts"));
        expect(commit).not.toHaveBeenCalled();

        await visitHash("#/codex?cat=mods");
        expect(query).toHaveBeenCalledTimes(2);
        await visitHash("#/codex?cat=mods&sort=az");
        expect(query).toHaveBeenCalledTimes(3);
        await visitHash("#/codex?cat=mods&sort=az&q=fury");
        expect(query).toHaveBeenCalledTimes(4);
        await visitHash("#/codex?cat=mods&sort=az&q=fury&group=1");
        expect(query).toHaveBeenCalledTimes(5);

        await act(async () => useTrackerStore.getState().setCount("items:codex-perf-fixture", 1));
        expect(query).toHaveBeenCalledTimes(6);
        expect(query.mock.lastCall?.[0].overlay.ownedCounts).toMatchObject({ "items:codex-perf-fixture": 1 });

        // These pairs serialize to the same route but the worker must validate them differently.
        for (const [validHash, invalidHash] of [
            ["#/codex", "#/codex?op=since"],
            ["#/codex?op=since&from=u42.0", "#/codex?op=since&from=family:u42.0"],
        ]) {
            await visitHash(validHash);
            expect(container.querySelector('[role="alert"]')).toBeNull();
            const warmRequestCount = query.mock.calls.length;

            await visitHash(invalidHash);
            expect(query, invalidHash).toHaveBeenCalledTimes(warmRequestCount + 1);
            expect(container.querySelector('[role="alert"]')?.textContent ?? "", invalidHash)
                .toContain("Invalid update filter range");

            await visitHash(validHash);
            expect(container.querySelector('[role="alert"]')).toBeNull();
            expect(query).toHaveBeenCalledTimes(warmRequestCount + 1);
        }
    } finally {
        await act(async () => root.unmount());
        window.removeEventListener("hashchange", ignoreSyntheticHashChange);
        useTrackerStore.setState({ state: saved });
        window.sessionStorage.clear();
        window.localStorage.clear();
        codexClient.clearCachedCodexQueryResults();
        client.mockRestore();
        vi.unstubAllGlobals();
    }
});
