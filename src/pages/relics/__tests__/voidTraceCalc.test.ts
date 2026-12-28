// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as relicCatalog from "../../../domain/catalog/relicCatalog";
import { VOID_TRACES_ID } from "../../../domain/items/relicRefinementInputs";
import type { UserStateV2 } from "../../../domain/models/userState";
import * as market from "../../../lib/warframeMarket";
import { makeDefaultState } from "../../../store/progressPack";
import { useTrackerStore } from "../../../store/store";
import VoidTraceCalc from "../VoidTraceCalc";

vi.mock("../../../components/media/CatalogThumb", () => ({ CatalogThumb: () => null }));
vi.mock("../../../lib/warframeMarket", async (importOriginal) => ({
    ...await importOriginal<typeof market>(),
    useMarketPrices: () => marketIndex,
}));

const TEST_RELIC: relicCatalog.RelicEntry = {
    key: "lith trace-fixture",
    displayName: "Lith Trace Fixture Relic",
    tier: "Lith",
    relicName: "Trace Fixture",
    rewards: [{ itemName: "Fixture Prime Blueprint", catalogId: null, rarity: "Rare", chance: 2 }],
    missions: [],
    isActive: true,
};
let marketIndex: market.MarketPriceIndex | null;
let root: Root;
let container: HTMLDivElement;
let previousState: UserStateV2;

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    previousState = useTrackerStore.getState().state;
    useTrackerStore.setState({ state: makeDefaultState() });
    vi.spyOn(relicCatalog, "getAllRelics").mockReturnValue([TEST_RELIC]);
    marketIndex = null;
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    useTrackerStore.setState({ state: previousState });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function findInput(label: string): HTMLInputElement {
    const inputLabel = [...container.querySelectorAll("label")].find((node) => node.textContent === label)!;
    return document.getElementById(inputLabel.htmlFor) as HTMLInputElement;
}

async function fill(input: HTMLInputElement, value: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

function validationFor(input: HTMLInputElement) {
    const statusId = input.getAttribute("aria-describedby")?.split(" ").at(-1);
    return statusId ? document.getElementById(statusId)?.textContent : "";
}

function quotedRelicPrice(price: number | null) {
    return market.buildMarketPriceIndex({
        fullSnapshot: {
            schemaVersion: 1, source: "warframe.market", platform: "pc", generatedAtIso: "2026-01-01T00:00:00Z", catalogCount: 1,
            pricedCount: price === null ? 0 : 1,
            items: { fixture_prime_blueprint: { s: "fixture_prime_blueprint", n: "Fixture Prime Blueprint", p: price } },
        },
    });
}

describe("Void Trace Calc", () => {
    it("uses zero as a valid trace budget but validates negative, empty, fractional and over-cap inputs", async () => {
        await act(async () => root.render(createElement(VoidTraceCalc)));
        const input = findInput("Void traces you have");
        expect(input.max).toBe("100");
        expect(input.getAttribute("aria-invalid")).toBe("false");
        expect(container.textContent).toContain("With 0 traces you can refine to Radiant");
        expect(container.textContent).toContain("100 traces per refinement · 0 remaining");

        await fill(input, "-12");
        expect(input.getAttribute("aria-invalid")).toBe("true");
        expect(validationFor(input)).toContain("Using 0 traces for this plan");
        await fill(input, "not a number");
        expect(input.valueAsNumber).toBeNaN();
        expect(validationFor(input)).toContain("Using 0 traces for this plan");
        await fill(input, "17.5");
        expect(validationFor(input)).toContain("Using 17 traces for this plan");

        await fill(input, "950");
        expect(validationFor(input)).toContain("Using 100 traces for this plan");
        await act(async () => {
            const { state } = useTrackerStore.getState();
            useTrackerStore.setState({ state: { ...state, player: { ...state.player, masteryRank: 7 }, inventory: { ...state.inventory, counts: { [VOID_TRACES_ID]: 130 } } } });
        });
        expect(input.max).toBe("450");
        expect(validationFor(input)).toContain("Using 450 traces for this plan");
        expect(container.textContent).toContain("With 450 traces you can refine to Radiant");
        expect(container.textContent).toContain("100 traces per refinement · 50 remaining");

        const useOwned = [...container.querySelectorAll("button")].find((node) => node.textContent?.trim() === "Use owned (130)")!;
        await act(async () => useOwned.click());
        expect(input.value).toBe("130");
        expect(input.getAttribute("aria-invalid")).toBe("false");
        expect(document.activeElement).toBe(input);
    });

    it("uses four independent reward rolls per share and compounds the full unrounded odds across runs", async () => {
        await act(async () => root.render(createElement(VoidTraceCalc)));
        const input = findInput("Planned runs");
        await fill(input, "2");
        expect(container.textContent).toContain("With 0 traces you can refine to Radiant");
        const odds = container.querySelector('[role="group"][aria-label="Conditional reward odds"]')!;
        const assumption = document.getElementById(odds.getAttribute("aria-describedby")!);
        expect(assumption?.textContent).toContain("every player opens one Radiant relic on every run");
        expect(assumption?.textContent).toContain("do not account for your Void Trace budget or relic stock");
        expect(odds.textContent).toContain("10.00% per run");
        expect(odds.textContent).toContain("19.00% in 2 runs");
        expect(odds.textContent).toContain("4-player Radshare");
        expect(odds.textContent).toContain("34.39% per run");
        expect(odds.textContent).toContain("56.95% in 2 runs");
        expect(odds.textContent).toContain("~2.91 runs · ~290.8 traces/player");

        await fill(input, "0");
        expect(validationFor(input)).toContain("Using 1 run for this plan");
        expect(container.textContent).toContain("34.39% in 1 run");
        await fill(input, "1001");
        expect(validationFor(input)).toContain("Using 1,000 runs for this plan");
        expect(container.textContent).toContain("100.00% in 1,000 runs");
    });

    it("distinguishes an unpriced market entry from an explicit zero and a zero rounded expectation", async () => {
        const render = async () => {
            await act(async () => root.render(createElement<NonNullable<Parameters<typeof VoidTraceCalc>[0]>>(VoidTraceCalc, { selectedRelicKey: TEST_RELIC.key })));
        };
        marketIndex = quotedRelicPrice(null);
        await render();
        expect(container.textContent).toContain("No recent quote");
        expect(container.textContent).not.toContain("0p");

        marketIndex = quotedRelicPrice(0);
        await render();
        expect(container.textContent).not.toContain("No recent quote");
        expect(container.querySelector('a[href$="/fixture_prime_blueprint"]')?.textContent).toBe("~0p");

        marketIndex = quotedRelicPrice(1);
        await render();
        expect(container.textContent).toContain("~0p");
        expect(container.textContent).toContain("~0.1p");
        expect(container.querySelector('a[href$="/fixture_prime_blueprint"]')?.textContent).toBe("~1p");
    });
});
