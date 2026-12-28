// @vitest-environment happy-dom
import { createHash } from "node:crypto";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as acquisitions from "../../components/acquisition/ItemAcquisitionMethods";
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import * as relicCatalog from "../../domain/catalog/relicCatalog";
import { normalizeSourceId } from "../../domain/ids/sourceIds";
import { getActiveAcquisitionManifest, setActiveAcquisitionManifestForTesting } from "../../domain/items/acquisitionAssetManifest";
import { clearAcquisitionBucketCacheForTests } from "../../domain/items/acquisitionBucketLoader";
import { acquisitionBucketForId, acquisitionBucketPath } from "../../domain/items/acquisitionRouteBuckets";
import * as requirementsEngine from "../../domain/logic/requirementEngine";
import type { UserStateV2 } from "../../domain/models/userState";
import type * as worldStateHooks from "../../lib/useWorldStateData";
import * as market from "../../lib/warframeMarket";
import type { WorldStateData } from "../../lib/worldStateCache";
import { makeDefaultState } from "../../store/progressPack";
import { useTrackerStore } from "../../store/store";
import Relics from "../Relics";
import Requirements from "../Requirements";
import RelicFarming from "../relics/RelicFarming";

vi.mock("../../components/media/CatalogThumb", () => ({ CatalogThumb: () => null }));
vi.mock("../../lib/useVaultTraderData", () => ({ useVaultTraderData: () => null }));
vi.mock("../../lib/useWorldStateData", async (importOriginal) => ({
    ...await importOriginal<typeof worldStateHooks>(),
    useWorldStateData: () => worldState,
    useWorldStateSnapshot: () => ({ data: worldState, error: null, fetchedAt: null, isLoading: false, refresh: async () => {} }),
}));
vi.mock("../../lib/warframeMarket", async (importOriginal) => ({
    ...await importOriginal<typeof market>(),
    useMarketPrices: () => marketIndex,
}));

const OROKIN_CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const CELL_NAME = "Orokin Cell";
let container: HTMLDivElement;
let root: Root;
let previousState: UserStateV2;
let viewport: EventTarget & { matches: boolean };
let worldState: WorldStateData | null;
let marketIndex: market.MarketPriceIndex | null;

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    previousState = useTrackerStore.getState().state;
    useTrackerStore.setState({ state: makeDefaultState() });
    viewport = Object.assign(new EventTarget(), { matches: false });
    vi.spyOn(window, "matchMedia").mockImplementation(() => viewport as MediaQueryList);
    worldState = null;
    marketIndex = null;
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    window.localStorage.removeItem("tnh.requirements.hiddenSourceFilters");
    window.localStorage.removeItem("tnh.requirements.sourceFilterGranularity");
    useTrackerStore.setState({ state: previousState });
    setActiveAcquisitionManifestForTesting(null);
    clearAcquisitionBucketCacheForTests();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function button(label: string | RegExp, scope: ParentNode = container): HTMLButtonElement {
    const control = [...scope.querySelectorAll("button")].find((element) => {
        const text = element.textContent?.trim() ?? "";
        return typeof label === "string" ? text === label : label.test(text);
    });
    if (!control) throw new Error(`Missing button ${label}`);
    return control;
}

function controlledBy(element: Element): HTMLElement {
    return document.getElementById(element.getAttribute("aria-controls")!)!;
}

async function activate(control: HTMLElement) {
    await act(async () => {
        control.focus();
        control.click();
    });
}

async function pressEscape(control: HTMLElement) {
    await act(async () => {
        control.focus();
        control.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
}

function feedFarmingPlan(count: number, source = "data:node/earth/coba", sourceLabel = "Coba (Earth)") {
    const targeted: requirementsEngine.FarmingItemLine[] = Array.from({ length: count }, (_, i) => ({
        key: (i === 0 ? OROKIN_CELL : `items:/Lotus/Testing/FarmingGoal${i}`) as CatalogId,
        name: i === 0 ? CELL_NAME : `Farming goal ${i + 1}`,
        remaining: 1,
        sources: [{ sourceId: normalizeSourceId(source), sourceLabel }],
        goalIds: [`goal-${i}`],
    }));
    vi.spyOn(requirementsEngine, "buildFarmingSnapshot").mockReturnValue({
        targeted, hidden: [], overlap: [], pending: [], craftableNow: [], adversaryHunts: [],
        stats: {
            actionableItemsWithKnownAcquisition: count, overlapSourceCount: 0, hiddenForOutOfScope: 0,
            hiddenForUnknownAcquisition: 0, hiddenForUnknownRecipeAcquisition: 0, hiddenForMissingPrereqs: 0, hiddenForNoAccessibleSources: 0,
        },
    });
    vi.spyOn(requirementsEngine, "buildRequirementsSnapshot").mockReturnValue({
        itemLines: targeted.map(({ key, name, remaining }) => ({ key, name, remaining, have: 0, totalNeed: 1, sources: [], uniqueSourceCount: 0 })),
        currencyLines: [],
        stats: { actionableItemCount: count, overlapItemCount: 0, totalRemainingItems: count, totalRemainingCredits: 0, totalRemainingPlatinum: 0 },
    });
}

it("keeps a 25-goal Targeted plan off the dossier and bucket loaders until a row opens", async () => {
    feedFarmingPlan(25);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const bucket = acquisitionBucketForId(OROKIN_CELL);
    const path = acquisitionBucketPath(bucket);
    const payload = JSON.stringify({ schemaVersion: 1, bucket, routes: [] });
    const hash = createHash("sha256").update(payload).digest("hex");
    const original = getActiveAcquisitionManifest();
    setActiveAcquisitionManifestForTesting({
        ...original,
        manifestVersion: "farming-interaction-fixture",
        assets: {
            ...original.assets,
            buckets: { [String(bucket).padStart(3, "0")]: { path, sha256: hash, uncompressedSha256: hash, bytes: payload.length } },
        },
    });
    const fetchBucket = vi.fn(async (url: string) => {
        if (!url.endsWith(path)) throw new Error(`Unexpected asset ${url}`);
        return new Response(payload, { headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchBucket);
    const methods = vi.spyOn(acquisitions, "ItemAcquisitionMethods");
    await act(async () => root.render(createElement(Requirements)));
    await activate(button("Targeted Farming"));
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    const sourceButtons = [...container.querySelectorAll('button[aria-expanded="false"]')]
        .filter((element) => element.textContent?.startsWith("Show farming sources for "));
    expect(sourceButtons).toHaveLength(25);
    expect(methods).not.toHaveBeenCalled();
    expect(fetchBucket).not.toHaveBeenCalled();

    const disclosure = button(`Show farming sources for ${CELL_NAME}`);
    expect(controlledBy(disclosure).hidden).toBe(true);
    await activate(disclosure);
    expect(disclosure.getAttribute("aria-expanded")).toBe("true");
    expect(controlledBy(disclosure).querySelector('[aria-label="Acquisition methods"]')).not.toBeNull();
    expect(new Set(methods.mock.calls.map(([props]) => props.catalogId))).toEqual(new Set([OROKIN_CELL]));
    expect(fetchBucket).toHaveBeenCalledTimes(1);

    await activate(disclosure);
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    expect(controlledBy(disclosure).childElementCount).toBe(0);
});

it("mounts only the mobile or desktop summary rail and keeps Source Filters dismissible", async () => {
    feedFarmingPlan(1);
    await act(async () => root.render(createElement(Requirements)));
    const heading = () => [...container.querySelectorAll("h2")].filter((node) => node.textContent === "Craftable Now");
    expect(heading()).toHaveLength(1);
    expect(heading()[0]?.closest("aside")).not.toBeNull();
    await act(async () => {
        viewport.matches = true;
        viewport.dispatchEvent(new Event("change"));
    });
    expect(heading()).toHaveLength(1);
    const summary = heading()[0]?.closest("details");
    expect(summary?.querySelector("summary")?.textContent).toContain("Planner summary");
    expect(summary?.open).toBe(false);

    const trigger = button("Customize Sources");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    const panel = controlledBy(trigger);
    expect(panel.hidden).toBe(true);
    await activate(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    const individual = button("Individual", panel);
    await activate(individual);
    expect(individual.getAttribute("aria-pressed")).toBe("true");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await pressEscape(individual);
    expect(panel.hidden).toBe(true);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);

    await activate(trigger);
    button("Categories", panel).focus();
    await act(async () => container.querySelector("h1")!.click());
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);

    await activate(trigger);
    const search = container.querySelector<HTMLInputElement>('[aria-label="Search items or farming sources"]')!;
    await activate(search);
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(search);
});

it("drops expired fissures, bounties and alerts on the 30-second clock without a new feed", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    feedFarmingPlan(1, "data:relic/neo/a1", "Neo A1 Relic");
    const expiry = new Date(Date.now() + 10_000).toISOString();
    worldState = {
        fissures: [{ id: "expiring-fissure", node: "Expiring Fissure (Earth)", tier: "Neo", missionType: "Capture", expiry }],
        syndicateMissions: [{
            id: "expiring-bounty",
            nodes: ["Expiring Bounty (Earth)"],
            jobs: [{ rewardPool: [CELL_NAME], expiry }],
            expiry: new Date(Date.now() + 120_000).toISOString(),
        }],
        alerts: [{ id: "expiring-alert", node: "Expiring Alert (Earth)", reward: { items: [CELL_NAME] }, expiry }],
    } as unknown as WorldStateData;
    await act(async () => root.render(createElement(Requirements)));
    await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
        await vi.dynamicImportSettled();
    });
    const live = container.querySelector('[aria-labelledby="farm-right-now-title"]');
    expect(live?.textContent).toContain("Expiring Fissure (Earth)");
    expect(live?.textContent).toContain("Expiring Bounty (Earth)");
    expect(live?.textContent).toContain("Expiring Alert (Earth)");
    await act(async () => { await vi.advanceTimersByTimeAsync(29_750); });
    expect(container.querySelector('[aria-labelledby="farm-right-now-title"]')).toBeNull();
    expect(container.textContent).toContain("No active World State matches for your current goals right now.");
});

it("resets relic pagination on each filter and moves focus into a newly revealed page", async () => {
    await act(async () => root.render(createElement(Relics)));
    const cards = () => [...container.querySelectorAll("article")];
    const page = async () => {
        expect(cards()).toHaveLength(36);
        await activate(button(/^Show more relics/));
        expect(cards().length).toBeGreaterThan(36);
        expect(document.activeElement).toBe(cards()[36]?.querySelector("h3"));
    };
    const filter = async (name: string) => {
        const control = button(name);
        await activate(control);
        expect(document.activeElement).toBe(control);
    };

    await page();
    await filter("Show Vaulted");
    await page();
    await filter("Lith");
    await page();
    const search = container.querySelector<HTMLInputElement>('[aria-label="Search relics or reward items"]')!;
    await act(async () => {
        search.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "Lith");
        search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.activeElement).toBe(search);
    await page();
    await filter("Owned Only");
    expect(cards()).toHaveLength(0);
    await filter("Owned Only");
    await page();
    await filter("Goal Relics");
    expect(cards()).toHaveLength(0);
    await filter("All Relics");
    expect(cards()).toHaveLength(36);
});

it("gives each relic a single recommended refinement action and a labelled, keyboard-dismissable reward disclosure", async () => {
    await act(async () => root.render(createElement(Relics)));
    const card = container.querySelector("article")!;
    const refinements = card.querySelector('[role="group"][aria-label^="Refinement for "]')!;
    const intact = button("Intact", refinements);
    const radiant = button("Radiant", refinements);
    expect(refinements.querySelectorAll("button")).toHaveLength(4);
    expect(intact.getAttribute("aria-pressed")).toBe("true");
    expect(radiant.getAttribute("aria-pressed")).toBe("false");
    await activate(radiant);
    expect(intact.getAttribute("aria-pressed")).toBe("false");
    expect(radiant.getAttribute("aria-pressed")).toBe("true");
    expect(refinements.textContent).toContain("Recommended:");

    const toggle = button(/^Show \d+ other possible rewards$/, card);
    const panel = controlledBy(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);
    await activate(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    const reward = panel.querySelector<HTMLElement>("button, a")!;
    await pressEscape(reward);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
});

it("pages a deterministic multi-relic ranking and does not mistake an unpriced relic for 0p", async () => {
    const nodes = Array.from({ length: 30 }, (_, i) => `Node ${String(i + 1).padStart(2, "0")}`);
    const fixture = (code: string, orderedNodes: string[]): relicCatalog.RelicEntry => ({
        key: `lith ${code.toLowerCase()}`, tier: "Lith", displayName: `Lith ${code} Relic`, relicName: code, isActive: true,
        rewards: [{ itemName: `${code} Prime Blueprint`, catalogId: null, rarity: "Rare", chance: 2 }],
        missions: orderedNodes.map((node) => ({ pathLabel: `missionRewards / Fixture Planet / ${node} / A`, rotation: "A", chance: 10 })),
    });
    const zero = fixture("Zero", nodes.slice().reverse());
    const missing = fixture("Missing", nodes);
    const relics = new Map([[zero.key, zero], [missing.key, missing]]);
    vi.spyOn(relicCatalog, "getAllRelics").mockReturnValue([zero, missing]);
    vi.spyOn(relicCatalog, "getRelicByKey").mockImplementation((key) => relics.get(key));
    marketIndex = market.buildMarketPriceIndex({ fullSnapshot: {
        schemaVersion: 1, source: "warframe.market", platform: "pc", generatedAtIso: new Date().toISOString(), catalogCount: 2, pricedCount: 1,
        items: {
            zero: { s: "zero", n: "Zero Prime Blueprint", p: 0 },
            missing: { s: "missing", n: "Missing Prime Blueprint", p: null },
        },
    } });
    const setSelectedKeys = vi.fn();
    const showRankings = async (keys: string[]) => {
        await act(async () => root.render(createElement(RelicFarming, { selectedKeys: new Set(keys), setSelectedKeys })));
    };
    const cards = () => [...container.querySelectorAll("article")];
    const nodeNames = () => cards().map((card) => card.textContent?.match(/Node \d\d/)?.[0]);

    await showRankings([zero.key, missing.key]);
    expect(nodeNames()).toEqual(nodes.slice(0, 24));
    const firstCard = cards()[0]?.textContent;
    const picker = [...container.querySelectorAll('[aria-label="Available relics"] label')];
    expect(picker.find((row) => row.textContent?.includes("Lith Zero Relic"))?.textContent).toContain("~0p");
    const unpriced = picker.find((row) => row.textContent?.includes("Lith Missing Relic"))?.textContent;
    expect(unpriced).toContain("No quote");
    expect(unpriced).not.toContain("0p");
    await activate(button("Next nodes"));
    expect(nodeNames()).toEqual(nodes.slice(24));
    expect(button("Next nodes").getAttribute("aria-disabled")).toBe("true");

    await showRankings([missing.key, zero.key]);
    expect(nodeNames()).toEqual(nodes.slice(0, 24));
    expect(cards()[0]?.textContent).toBe(firstCard);
});

it("shows off-goal Foundry In Progress items without active goals and claims them to owned without touching ingredients or credits", async () => {
    const FORMA = "items:/Lotus/Types/Items/MiscItems/Forma";
    const seed = makeDefaultState();
    seed.goals = [];
    seed.inventory.counts = { [OROKIN_CELL]: 5 };
    seed.inventory.credits = 50_000;
    (seed.inventory as typeof seed.inventory & { foundryCounts?: Record<string, number> }).foundryCounts = { [FORMA]: 2 };
    useTrackerStore.setState({ state: seed });

    await act(async () => root.render(createElement(Requirements)));

    expect(container.textContent).toContain("No active goals yet");
    expect(container.textContent).toContain("Foundry In Progress");
    expect(container.textContent).toContain("Forma");
    expect(container.textContent).toContain("2 in Foundry · not counted as owned");

    const claimButton = button("Claim 2 to Owned");
    expect(claimButton.getAttribute("aria-label")).toContain("Record claiming 2 Forma to owned inventory");
    await activate(claimButton);

    const after = useTrackerStore.getState().state.inventory as typeof seed.inventory & { foundryCounts?: Record<string, number> };
    expect(after.counts[FORMA]).toBe(2);
    expect(after.foundryCounts?.[FORMA]).toBeUndefined();
    expect(after.counts[OROKIN_CELL]).toBe(5);
    expect(after.credits).toBe(50_000);
    expect(container.textContent).toContain("Foundry queue is clear");
});
