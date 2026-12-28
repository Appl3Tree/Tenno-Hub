// @vitest-environment happy-dom
import { act, createElement, Profiler } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STAR_CHART_ACTIVITIES } from "../../../domain/catalog/starChart/starChartModeMetadata";
import { PR } from "../../../domain/ids/prereqIds";
import * as searchIndex from "../../../domain/logic/starChartSearchIndex";
import type { StarChartLiveActivity } from "../../../domain/logic/starChartWorldStateOverlay";
import type { UserStateV2 } from "../../../domain/models/userState";
import { resetFarmingPlannerPreferences, setFarmingPlannerPreferences } from "../../../lib/farmingPlannerPreferences";
import { makeDefaultState } from "../../../store/progressPack";
import { buildStarChartHash, parseStarChartHash, setPendingStarChartNodeId } from "../../../store/starChartNav";
import { useTrackerStore } from "../../../store/store";
import StarChart from "../../StarChart";
import { StarChartModesView } from "../StarChartModesView";
import { buildSourceToItemsIndex } from "../starChartUtils";

const catalogAccess = vi.hoisted(() => ({ ownKeys: 0, reads: 0 }));
vi.mock(import("../../../domain/catalog/loadFullCatalog"), async (importOriginal) => {
    const original = await importOriginal();
    const recordsById = new Proxy(original.FULL_CATALOG.recordsById, {
        ownKeys(target) {
            catalogAccess.ownKeys++;
            return Reflect.ownKeys(target);
        },
        get(target, key, receiver) {
            catalogAccess.reads++;
            return Reflect.get(target, key, receiver);
        },
    });
    return { ...original, FULL_CATALOG: { ...original.FULL_CATALOG, recordsById } };
});

vi.mock(import("../../../lib/worldStateCache"), async (importOriginal) => {
    const original = await importOriginal();
    const snapshot = { data: null, error: null, fetchedAt: null, isLoading: false, isRefreshing: false };
    return { ...original, subscribeWorldState: () => () => {}, getWorldStateSnapshot: () => snapshot };
});

const VESPER = "node:mr/venus/vesper-strait";
const SECRET = "node:mr/dark-refractory-deimos/the-guilty";
const SANCTUARY = "activity:sanctuary-onslaught";
const FISSURE: StarChartLiveActivity = { id: "live:fissure:1", label: "Lith Fissure", kind: "fissure" };
const SORTIE: StarChartLiveActivity = { id: "live:sortie:1", label: "Daily Sortie", kind: "sortie" };

let container: HTMLDivElement;
let root: Root;
let saved: UserStateV2;
let idleWork: IdleRequestCallback | undefined;

beforeEach(() => {
    saved = useTrackerStore.getState().state;
    useTrackerStore.setState({ state: makeDefaultState() });
    resetFarmingPlannerPreferences();
    sessionStorage.clear();
    window.history.replaceState(null, "", "#/star-chart?view=map");
    idleWork = undefined;
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestIdleCallback", (callback: IdleRequestCallback) => { idleWork = callback; return 1; });
    vi.stubGlobal("cancelIdleCallback", () => { idleWork = undefined; });
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    useTrackerStore.setState({ state: saved });
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

async function click(name: string, scope: ParentNode = document) {
    const found = [...scope.querySelectorAll("button")].find((button) =>
        (button.getAttribute("aria-label") ?? button.textContent?.trim()) === name);
    if (!found) throw new Error(`Missing Star Chart action: ${name}`);
    await act(async () => found.click());
}

async function goToHash(hash: string) {
    await act(async () => {
        window.history.replaceState(null, "", hash);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
}

describe("Star Chart lazy indexes and overlay cadence", () => {
    it("joins node drops and supplemental vendor items without enumerating the full catalog", () => {
        const before = { ...catalogAccess };
        const index = buildSourceToItemsIndex();
        expect(catalogAccess).toEqual(before);
        expect(index["data:node/uranus/desdemona"]).toEqual(expect.arrayContaining([
            { catalogId: "items:/Lotus/Types/Items/MiscItems/Gallium", name: "Gallium" },
            { catalogId: "items:/Lotus/Types/Items/MiscItems/Plastids", name: "Plastids" },
        ]));
        expect(index["data:vendor/syndicate/steel-meridian"]).toEqual(expect.arrayContaining([
            { catalogId: "mods:/Lotus/Upgrades/Mods/Syndicate/HekMod", name: "Scattered Justice" },
        ]));
        expect(catalogAccess.ownKeys).toBe(before.ownKeys);
    });

    it("keeps idle mounts off the search builder and off the one-second overlay clock", async () => {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        const build = vi.spyOn(searchIndex, "buildStarChartSearchIndex");
        const commits = vi.fn();
        const before = catalogAccess.ownKeys;
        await act(async () => root.render(createElement(Profiler, { id: "Star Chart", onRender: commits }, createElement(StarChart))));
        expect(container.querySelector('svg[aria-label="Star Chart map"]')).not.toBeNull();
        expect(build).not.toHaveBeenCalled();
        const mountedCommits = commits.mock.calls.length;
        await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
        expect(commits).toHaveBeenCalledTimes(mountedCommits);
        expect(catalogAccess.ownKeys).toBe(before);

        await act(async () => idleWork!({ didTimeout: false, timeRemaining: () => 40 }));
        expect(build).toHaveBeenCalledOnce();
        expect(catalogAccess.ownKeys).toBe(before);
    });

    it("resolves a search before idle when the visitor types a reward name", async () => {
        const build = vi.spyOn(searchIndex, "buildStarChartSearchIndex");
        await act(async () => root.render(createElement(StarChart)));
        expect(build).not.toHaveBeenCalled();
        const input = container.querySelector<HTMLInputElement>('input[aria-label="Search Star Chart"]')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Arcane Tempo");
            input.dispatchEvent(new Event("input", { bubbles: true }));
        });
        expect(build).toHaveBeenCalledOnce();
        expect([...container.querySelectorAll("details > ul > li")].some((li) => li.textContent?.includes("Vesper Strait"))).toBe(true);
    });
});

describe("Star Chart browse URLs", () => {
    it("encodes only the documented browse state and restores it independently of viewport defaults", () => {
        const hash = `#/star-chart?realm=proxima&node=${encodeURIComponent(VESPER)}&sp=1&view=list&endless=1&incomplete=1&wanted=1&live=1`;
        const state = parseStarChartHash(`${hash}&query=private+text&modal=1`, "map");
        expect(state).toEqual({
            realm: "proxima", inspection: { kind: "node", id: VESPER }, steelPath: true, view: "list",
            endlessOnly: true, incompleteOnly: true, wantedOnly: true, liveOnly: true,
        });
        expect(buildStarChartHash(state!)).toBe(hash);
        expect(parseStarChartHash("#/star-chart?realm=bogus&view=cards&sp=yes&live=true", "list")).toMatchObject({
            view: "list", realm: null, steelPath: false, liveOnly: false,
        });
        expect(parseStarChartHash("#/codex?view=list", "map")).toBeNull();
    });

    it("hydrates node, difficulty and filters, writes on action, then restores a browser navigation", async () => {
        const original = buildStarChartHash({
            realm: "proxima", view: "list", steelPath: true, inspection: { kind: "node", id: VESPER },
            endlessOnly: true, incompleteOnly: false, wantedOnly: false, liveOnly: false,
        });
        await goToHash(original);
        await act(async () => root.render(createElement(StarChart)));
        expect(document.querySelector("aside h2, [role=dialog] h2")?.textContent).toBe("Vesper Strait");
        expect(container.querySelector('button[aria-pressed="true"]')?.textContent).toBe("List");
        expect([...container.querySelectorAll("label")].some((label) => label.textContent === "Endless only" && label.querySelector("input")?.checked)).toBe(true);
        await click("Close Star Chart inspector");
        expect(window.location.hash).not.toContain("node=");
        await click("Normal");
        expect(window.location.hash).not.toContain("sp=");
        await act(async () => window.history.back());
        expect(window.location.hash).toContain("sp=1");
        expect(document.querySelector('[aria-label="Close Star Chart inspector"]')).toBeNull();
        await act(async () => window.history.back());
        expect(window.location.hash).toBe(original);
        expect(document.querySelector("aside h2, [role=dialog] h2")?.textContent).toBe("Vesper Strait");
    });

    it("redacts unknown and concealed selections before showing a node name or writing private parameters", async () => {
        await goToHash(`#/star-chart?view=map&realm=dark-refractory&node=${encodeURIComponent(SECRET)}&floor=7&modal=1`);
        await act(async () => root.render(createElement(StarChart)));
        expect(window.location.hash).toBe("#/star-chart?realm=dark-refractory&view=map");
        expect(document.body.textContent).not.toContain("The Guilty");
        await act(async () => { setFarmingPlannerPreferences({ spoilerProtection: false }); });
        expect(document.querySelector('[aria-label="Close Star Chart inspector"]')).toBeNull();

        await goToHash("#/star-chart?view=list&node=node%3Anever-published&planet=planet%3Aearth");
        expect(window.location.hash).toBe("#/star-chart?view=list");
        expect(document.querySelector('[aria-label="Close Star Chart inspector"]')).toBeNull();
    });

    it.each([false, true])("keeps The Guilty off the URL after The Old Peace (realm reveal: %s)", async (realmRevealed) => {
        const state = makeDefaultState();
        state.prereqs.completed[PR.THE_OLD_PEACE] = true;
        useTrackerStore.setState({ state });
        if (realmRevealed) sessionStorage.setItem("tnh.starChart.reveal", "1");
        const publicHash = "#/star-chart?realm=dark-refractory&view=map";
        const secretLink = `${publicHash}&node=${encodeURIComponent(SECRET)}`;
        await goToHash(secretLink);
        await act(async () => root.render(createElement(StarChart)));

        const veil = container.querySelector('[data-spoiler-veil="true"]')!;
        expect(veil.textContent).toContain("Hidden encounter after The Old Peace");
        expect(window.location.hash).toBe(publicHash);
        expect(document.body.textContent).not.toContain("The Guilty");
        expect(document.querySelector('[aria-label="Close Star Chart inspector"]')).toBeNull();

        await click("Reveal This Section", veil);
        expect(document.querySelector('[aria-label="Close Star Chart inspector"]')).toBeNull();
        await click("Inspect The Guilty");
        expect(document.querySelector("aside h2, [role=dialog] h2")?.textContent).toBe("The Guilty");
        expect(window.location.hash).toBe(publicHash);
        await click("Steel Path");
        const steelPathHash = "#/star-chart?realm=dark-refractory&sp=1&view=map";
        expect(window.location.hash).toBe(steelPathHash);
        expect(document.querySelector("aside h2, [role=dialog] h2")?.textContent).toBe("The Guilty");

        await goToHash(`${steelPathHash}&node=${encodeURIComponent(SECRET)}`);
        expect(window.location.hash).toBe(steelPathHash);
        expect(document.querySelector('[aria-label="Close Star Chart inspector"]')).toBeNull();
    });

    it("preserves a bare #/star-chart URL on mount when no query parameters require redaction", async () => {
        await goToHash("#/star-chart");
        await act(async () => root.render(createElement(StarChart)));
        expect(window.location.hash).toBe("#/star-chart");
    });

    it("shows all realms when switching from a specific Map realm into List view", async () => {
        await goToHash("#/star-chart?realm=proxima&view=map");
        await act(async () => root.render(createElement(StarChart)));
        await click("List");
        expect(window.location.hash).toBe("#/star-chart?view=list");
        expect(container.textContent).toContain("Earth");
    });

    it("publishes a one-shot Farming destination and accepts later activity and planet inspections", async () => {
        setPendingStarChartNodeId(VESPER);
        await act(async () => root.render(createElement(StarChart)));
        expect(parseStarChartHash(window.location.hash, "list")).toMatchObject({ realm: "proxima", view: "map", inspection: { kind: "node", id: VESPER } });
        expect(document.querySelector("aside h2, [role=dialog] h2")?.textContent).toBe("Vesper Strait");
        await goToHash(`#/star-chart?view=activities&activity=${encodeURIComponent(SANCTUARY)}`);
        expect(document.querySelector("aside h2, [role=dialog] h2")?.textContent).toBe("Sanctuary Onslaught");
        await goToHash("#/star-chart?realm=origin&view=list&planet=planet%3Aearth");
        expect(document.querySelector("aside h2, [role=dialog] h2")?.textContent).toBe("Earth");
    });
});

it("stays on All when a live kind returns and only selects it explicitly", async () => {
    const activities = STAR_CHART_ACTIVITIES.filter(({ id }) => id === SANCTUARY);
    async function show(rows: readonly StarChartLiveActivity[]) {
        await act(async () => root.render(createElement(StarChartModesView, {
            activities, planetNames: new Map(), wantedIds: new Set<string>(), liveRows: rows,
            liveByActivityId: new Map(), hasWorldState: true, worldStateLoading: false,
            searchQuery: "", onInspectActivity: () => {},
        })));
    }
    const currentRows = () => container.querySelector('[aria-label="Current activities"]')?.textContent;
    const selectSortie = async () => {
        const select = container.querySelector<HTMLSelectElement>('select[aria-label="Filter live occurrences by type"]')!;
        await act(async () => {
            select.value = "sortie";
            select.dispatchEvent(new Event("change", { bubbles: true }));
        });
    };

    await show([FISSURE, SORTIE]);
    await click("Live now2");
    await selectSortie();
    expect(currentRows()).toContain("Daily Sortie");
    expect(currentRows()).not.toContain("Lith Fissure");
    await show([FISSURE]);
    expect(currentRows()).toContain("Lith Fissure");
    await show([FISSURE, SORTIE]);
    expect(currentRows()).toContain("Lith Fissure");
    expect(currentRows()).toContain("Daily Sortie");
    await selectSortie();
    expect(currentRows()).not.toContain("Lith Fissure");

    await show([]);
    expect(container.textContent).toContain("No live occurrences match the current filters.");
    await click("Browse Directory (1)");
    await show([FISSURE, SORTIE]);
    expect(currentRows()).toBeUndefined();
    await click("Live now2");
    expect(currentRows()).toContain("Lith Fissure");
    expect(currentRows()).toContain("Daily Sortie");
});
