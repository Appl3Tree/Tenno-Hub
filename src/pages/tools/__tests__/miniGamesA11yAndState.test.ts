// @vitest-environment happy-dom
import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKomiPosition } from "../../../domain/logic/komiSolver";
import { MiniGameSolverClient, type MiniGameSolverReply, type MiniGameSolverRequest } from "../../../domain/logic/miniGameSolverClient";
import { loadHtml } from "../../../test/htmlQuery";
import KomiSolver from "../KomiSolver";
import PortauSolver from "../PortauSolver";

class ControlledWorker {
    static instances: ControlledWorker[] = [];
    readonly messages: MiniGameSolverRequest[] = [];
    onmessage: ((event: MessageEvent<MiniGameSolverReply>) => void) | null = null;
    terminated = false;

    constructor() {
        ControlledWorker.instances.push(this);
    }

    postMessage(message: MiniGameSolverRequest) {
        this.messages.push(message);
    }

    reply(data: MiniGameSolverReply) {
        this.onmessage?.(new MessageEvent("message", { data }));
    }

    terminate() {
        this.terminated = true;
    }
}

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("Worker", undefined);
    ControlledWorker.instances.length = 0;
    container = document.createElement("div");
    document.body.appendChild(container);
});

afterEach(() => {
    if (root) act(() => root!.unmount());
    root = null;
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

function mount(Component: ComponentType) {
    root = createRoot(container);
    act(() => root!.render(createElement(Component)));
}

function get<T extends Element = HTMLElement>(selector: string, scope: ParentNode = container): T {
    const element = scope.querySelector<T>(selector);
    if (!element) throw new Error(`Control not found: ${selector}`);
    return element;
}

function button(name: string, scope: ParentNode = container): HTMLButtonElement {
    const match = [...scope.querySelectorAll("button")].find((element) =>
        element.getAttribute("aria-label") === name || element.textContent?.trim() === name);
    if (!match) throw new Error(`Button not found: ${name}`);
    return match;
}

function click(name: string, scope?: ParentNode) {
    act(() => button(name, scope).click());
}

function select(selector: string, value: string) {
    const control = get<HTMLSelectElement>(selector);
    expect([...control.options].some((option) => option.value === value)).toBe(true);
    act(() => {
        control.value = value;
        control.dispatchEvent(new Event("change", { bubbles: true }));
    });
}

function enterNumber(selector: string, value: string) {
    const control = get<HTMLInputElement>(selector);
    act(() => {
        // Bypass React's property tracker as a real edit to the input would.
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(control, value);
        control.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

function komiPoint(coordinate: string) {
    return get<HTMLButtonElement>(`[role="grid"] button[aria-label^="${coordinate},"]`);
}

function portauCard(side: "Your" | "House", index: number) {
    return get<HTMLSelectElement>(`select[aria-label^="${side} card ${index};"]`);
}

const KOMI_STATUS = '.komi-board-panel [role="status"]';
const PORTAU_STATUS = '.portau-hero [role="status"]';
const SCORE = 'input[aria-label="Your score"]';
const TRADES = 'input[aria-label="One-card trades already used this turn"]';
const BOARD_SIZE = 'select[aria-label="Komi board size"]';
const SELECTED_ACTIONS = '[role="region"][aria-label^="Legal actions for selected "]';

function portauSetup(rank: string, value: string) {
    select(`select[aria-label="Open ${rank} slot; change board setup"]`, value);
}

function fillCard(side: "Your" | "House", index: number, value: string) {
    select(`select[aria-label^="${side} card ${index};"]`, value);
}

describe("Komi grid input", () => {
    it("renders a 9-row by 9-cell ARIA grid with named native buttons in SSR", () => {
        const $ = loadHtml(renderToStaticMarkup(createElement(KomiSolver)));
        const rows = $('[role="grid"]').children('[role="row"]');
        expect(rows.length).toBe(9);
        expect(rows.children('[role="gridcell"]').length).toBe(81);
        expect(rows.children('[role="gridcell"]').children("button").length).toBe(81);
        expect(rows.first().children().last().children("button").attr("aria-label")).toBe("I9, empty");
        expect(rows.last().children().first().children("button").attr("aria-label")).toMatch(/^A1, empty/);
    });

    it.each([5, 9] as const)("moves focus along the %i-column grid and keeps one tabbable intersection", (size) => {
        mount(KomiSolver);
        select(BOARD_SIZE, String(size));
        const file = size === 5 ? "E" : "I";
        expect(container.querySelectorAll('[role="grid"] > [role="row"]').length).toBe(size);
        expect(container.querySelectorAll('[role="grid"] > [role="row"] > [role="gridcell"] > button').length).toBe(size * size);
        act(() => komiPoint("A1").focus());
        const keys = [["ArrowUp", "A2"], ["ArrowRight", "B2"], ["End", `${file}2`], ["ArrowDown", `${file}1`], ["Home", "A1"]];
        for (const [key, expected] of keys) {
            act(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
            expect(document.activeElement).toBe(komiPoint(expected));
            expect(get('[role="grid"] button[tabindex="0"]')).toBe(komiPoint(expected));
        }
        const last = komiPoint(`${file}${size}`);
        act(() => last.focus());
        act(() => last.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true })));
        expect(document.activeElement).toBe(last);
    });

    it("announces ko and occupied errors without recording moves, then undoes the exact capture", () => {
        mount(KomiSolver);
        for (const coordinate of ["A1", "B1", "B2", "A2"]) act(() => komiPoint(coordinate).click());
        expect(komiPoint("A1").getAttribute("aria-label")).toBe("A1, temporarily forbidden by ko");
        expect(komiPoint("A1").getAttribute("aria-disabled")).toBe("true");
        act(() => komiPoint("A1").click());
        expect(get(KOMI_STATUS).textContent).toMatch(/A1:.*cannot be replayed immediately/);
        act(() => komiPoint("B1").click());
        expect(get(KOMI_STATUS).textContent).toMatch(/B1:.*occupies/);
        expect(get('.komi-turn-indicator').textContent).toContain("4 stones played");
        click("Undo");
        expect(komiPoint("A1").getAttribute("aria-label")).toBe("A1, You stone");
        expect(komiPoint("A2").getAttribute("aria-disabled")).toBe("false");
        expect(get(KOMI_STATUS).textContent).toContain("House to move");
        expect(get('.komi-score-seat.is-house strong').textContent).toBe("0 / 10");
        expect(get('.komi-turn-indicator').textContent).toContain("3 stones played");
    });

    it("keeps manual board size, turn and undo when switching or resetting practice", () => {
        mount(KomiSolver);
        select(BOARD_SIZE, "5");
        act(() => komiPoint("A1").click());
        click("Practice vs CPU");
        select(BOARD_SIZE, "9");
        act(() => komiPoint("E5").click());
        click("Reset");
        expect(get(KOMI_STATUS).textContent).toContain("New practice match");
        expect(komiPoint("E5").getAttribute("aria-disabled")).toBe("false");
        click("Track a match");
        expect(get<HTMLSelectElement>(BOARD_SIZE).value).toBe("5");
        expect(komiPoint("A1").getAttribute("aria-label")).toBe("A1, You stone");
        expect(get(KOMI_STATUS).textContent).toContain("House to move");
        click("Undo");
        expect(komiPoint("A1").getAttribute("aria-disabled")).toBe("false");
        expect(button("Undo").disabled).toBe(true);
    });

    it("announces both sides blocked as a local lock and allows restarting", () => {
        mount(KomiSolver);
        select(BOARD_SIZE, "5");
        const turnControls = get('[role="group"][aria-label="Set who moves next"]');
        click("House", turnControls);
        act(() => komiPoint("A1").click());
        for (let rank = 1; rank <= 5; rank++) {
            for (const file of "ABCDE") {
                const coordinate = file + rank;
                if (coordinate === "A1" || coordinate === "B1") continue;
                click("You", turnControls);
                act(() => komiPoint(coordinate).click());
            }
        }
        click("You", turnControls);
        act(() => komiPoint("B1").click());
        expect(get(KOMI_STATUS).textContent).toMatch(/neither side has a legal placement under the modeled rules/);
        expect(get('.komi-recommendation-card').textContent).toContain("not a confirmed in-game draw rule");
        expect(container.querySelectorAll('[role="grid"] button[aria-disabled="false"]').length).toBe(0);
        click("Restart match");
        expect(komiPoint("A1").getAttribute("aria-disabled")).toBe("false");
        expect(get(KOMI_STATUS).textContent).toContain("New match");
    });
});

describe("Portau without drag", () => {
    it("records a Joker placement on an initially empty board without running an estimate", () => {
        mount(PortauSolver);
        for (const [index, rank] of ["Joker", "7", "K", "Q"].entries()) fillCard("Your", index + 1, rank);
        for (const [index, rank] of ["2", "3", "4", "5"].entries()) fillCard("House", index + 1, rank);
        expect(button("Find move").disabled).toBe(true);
        expect(get(".portau-recommendation").textContent).toContain("Mark the opening card on the board to estimate moves");
        click("Select Your card 1 (Joker) to play or trade");
        click("Play Joker on 7 for +2 points", get(".portau-board-rail"));
        expect(get<HTMLSelectElement>('select[aria-label="Joker at 7, YOU; change board setup"]').value).toBe("you-joker");
        expect(get<HTMLInputElement>(SCORE).value).toBe("2");
        expect(get(PORTAU_STATUS).textContent).toContain("You played Joker on 7 for +2 points.");
        expect(button("HOUSE TURN").getAttribute("aria-pressed")).toBe("true");
    });

    it.each(["placement", "whole-hand trade", "paid trade"])("lets late replacement draws from a %s be traded on the new turn", (action) => {
        mount(PortauSolver);
        portauSetup("A", "opening-rank");
        fillCard("House", 1, "3");
        if (action === "placement") {
            fillCard("Your", 1, "K");
            click("Select Your card 1 (K) to play or trade");
            click("Play K on K for +2 points", get(SELECTED_ACTIONS));
        } else if (action === "paid trade") {
            fillCard("Your", 1, "K");
            enterNumber(SCORE, "2");
            click("Select Your card 1 (K) to play or trade");
            click("Trade K (−1 pt)", get(SELECTED_ACTIONS));
            click("YOUR TURN");
        } else {
            portauSetup("2", "house-rank");
            for (const [index, rank] of ["A", "A", "A", "2"].entries()) fillCard("Your", index + 1, rank);
            enterNumber(SCORE, "2");
            click("Trade all four · free · end turn");
        }
        click("Select House card 1 (3) to play or trade");
        click(action === "placement" ? "Play 3 on 3 for +4 points" : "Play 3 on 3 for +2 points", get(SELECTED_ACTIONS));
        expect(portauCard("Your", 4).value).toBe("");
        expect(get(".portau-recommendation").textContent).toContain("Enter the active hand’s replacement draw");
        if (action === "whole-hand trade") {
            for (const [index, rank] of ["4", "5", "6"].entries()) fillCard("Your", index + 1, rank);
        }
        fillCard("Your", 4, "Q");
        click("Select Your card 4 (Q) to play or trade");
        click("Trade Q (−1 pt)", get(SELECTED_ACTIONS));
        expect(get<HTMLInputElement>(TRADES).value).toBe("1");
        expect(get(PORTAU_STATUS).textContent).toContain("You discarded Q for a one-card trade.");
    });

    it("selects, cancels, captures, plays and undoes with buttons and announced status", () => {
        mount(PortauSolver);
        portauSetup("A", "opening-rank");
        portauSetup("4", "house-joker");
        expect(get(PORTAU_STATUS).textContent).toContain("4 slot: House Joker");
        fillCard("Your", 1, "4");
        fillCard("Your", 2, "K");
        enterNumber(SCORE, "3");
        const selectFour = "Select Your card 1 (4) to play or trade";
        click(selectFour);
        expect(document.activeElement).toBe(get(SELECTED_ACTIONS));
        expect(get(PORTAU_STATUS).textContent).toContain("Selected 4");
        click("Cancel", get(SELECTED_ACTIONS));
        expect(document.activeElement).toBe(button(selectFour));
        click(selectFour);
        click("Capture Joker at 4 with 4", get(SELECTED_ACTIONS));
        expect(get(PORTAU_STATUS).textContent).toContain("You captured the Joker at 4. No points awarded.");
        expect(portauCard("Your", 4).value).toBe("Joker");
        expect(get<HTMLInputElement>(SCORE).value).toBe("3");
        expect(button("HOUSE TURN").getAttribute("aria-pressed")).toBe("true");
        click("Undo");
        expect(get<HTMLSelectElement>('select[aria-label="Joker at 4, HOUSE; change board setup"]').value).toBe("house-joker");
        expect(portauCard("Your", 1).value).toBe("4");
        click("Select Your card 2 (K) to play or trade");
        click("Play K on K for +2 points", get(SELECTED_ACTIONS));
        expect(get(PORTAU_STATUS).textContent).toContain("You played K on K for +2 points.");
        expect(get<HTMLInputElement>(SCORE).value).toBe("5");
        click("Undo");
        expect(get<HTMLInputElement>(SCORE).value).toBe("3");
        expect(portauCard("Your", 2).value).toBe("K");
        expect(get<HTMLSelectElement>('select[aria-label="Open K slot; change board setup"]').value).toBe("open");
        expect(button("YOUR TURN").getAttribute("aria-pressed")).toBe("false");
    });

    it("bounds numeric edits, supports both paid-trade buttons, and undoes the recorded draw and trade", () => {
        mount(PortauSolver);
        portauSetup("A", "opening-rank");
        for (const [offset, card] of ["2", "3", "4", "5"].entries()) fillCard("Your", offset + 1, card);
        enterNumber(SCORE, "3");
        enterNumber(TRADES, "3");
        enterNumber(SCORE, "-1");
        expect(get<HTMLInputElement>(SCORE).value).toBe("3");
        expect(get(PORTAU_STATUS).textContent).toContain("finite, non-negative");
        enterNumber(SCORE, "2.5");
        expect(get<HTMLInputElement>(SCORE).value).toBe("3");
        enterNumber(TRADES, "5");
        expect(get<HTMLInputElement>(TRADES).value).toBe("3");
        expect(get(PORTAU_STATUS).textContent).toContain("from 0 to 4");
        click("Select Your card 1 (2) to play or trade");
        click("Discard 2 for a replacement card, costing one point");
        expect(get(PORTAU_STATUS).textContent).toContain("discarded 2 for a one-card trade");
        expect(get<HTMLInputElement>(SCORE).value).toBe("2");
        expect(get<HTMLInputElement>(TRADES).value).toBe("4");
        expect(portauCard("Your", 4).value).toBe("");
        expect(portauCard("Your", 4).querySelector('option[value="2"]')?.textContent).toContain("3 unseen");
        fillCard("Your", 4, "Q");
        expect(button("Remove fresh draw mark from Your card 4").getAttribute("aria-pressed")).toBe("true");
        click("Select Your card 4 (Q) to play or trade");
        expect(get(SELECTED_ACTIONS).textContent).toContain("Fresh draws cannot be discarded this turn");
        expect(get(SELECTED_ACTIONS).textContent).not.toContain("Trade Q");
        click("Undo");
        expect(portauCard("Your", 4).value).toBe("");
        expect(get<HTMLInputElement>(TRADES).value).toBe("4");
        click("Undo");
        expect(get<HTMLInputElement>(SCORE).value).toBe("3");
        expect(get<HTMLInputElement>(TRADES).value).toBe("3");
        expect([1, 2, 3, 4].map((index) => portauCard("Your", index).value)).toEqual(["2", "3", "4", "5"]);
        click("Select Your card 1 (2) to play or trade");
        click("Trade 2 (−1 pt)", get(SELECTED_ACTIONS));
        expect(get<HTMLInputElement>(TRADES).value).toBe("4");
    });

    it("exchanges a blocked hand for free, ends the turn and restores the hand on Undo", () => {
        mount(PortauSolver);
        portauSetup("A", "opening-rank");
        portauSetup("2", "house-rank");
        for (const [offset, card] of ["A", "A", "A", "2"].entries()) fillCard("Your", offset + 1, card);
        click("Trade all four · free · end turn");
        expect(get(PORTAU_STATUS).textContent).toContain("You traded all four cards for free and ended the turn.");
        expect(button("HOUSE TURN").getAttribute("aria-pressed")).toBe("true");
        expect([1, 2, 3, 4].map((index) => portauCard("Your", index).value)).toEqual(["", "", "", ""]);
        click("Undo");
        expect([1, 2, 3, 4].map((index) => portauCard("Your", index).value)).toEqual(["A", "A", "A", "2"]);
        expect(get<HTMLInputElement>(SCORE).value).toBe("0");
        expect(button("YOUR TURN").getAttribute("aria-pressed")).toBe("false");
    });

    it("stores tracked board, hands, turn and Undo separately from local practice", () => {
        vi.spyOn(Math, "random").mockReturnValue(0.1);
        mount(PortauSolver);
        portauSetup("K", "opening-rank");
        fillCard("Your", 1, "Q");
        enterNumber(SCORE, "5");
        click("YOUR TURN");
        expect(get(PORTAU_STATUS).textContent).toContain("House turn is set for tracking");
        click("Random");
        expect(get(PORTAU_STATUS).textContent).toContain("Random practice started");
        expect(get<HTMLInputElement>(SCORE).disabled).toBe(true);
        click("Random");
        click("Reset");
        expect(get(PORTAU_STATUS).textContent).toContain("Tracked match restored. House turn.");
        expect(get<HTMLInputElement>(SCORE).value).toBe("5");
        expect(portauCard("Your", 1).value).toBe("Q");
        expect(get<HTMLSelectElement>('select[aria-label="Card at K, START; change board setup"]').value).toBe("opening-rank");
        click("Undo");
        expect(get(PORTAU_STATUS).textContent).toContain("Your turn");
    });
});

it("frames both games' percentages and the A1 line as local heuristics", () => {
    const komi = loadHtml(renderToStaticMarkup(createElement(KomiSolver)));
    expect(komi(".komi-estimate-details").text()).toContain("seeded local continuation");
    expect(komi(".komi-estimate-details").text()).toContain("not a game-tree proof or a simulation of Warframe’s hidden CPU policy");
    expect(komi(".komi-strategy-caveat").text()).toContain("The A1 corner trap is a community-reported heuristic");
    const portau = loadHtml(renderToStaticMarkup(createElement(PortauSolver)));
    expect(portau(".portau-recommendation").text()).toContain("seeded local continuations use the entered hands and modeled unseen draws");
    expect(portau(".portau-recommendation").text()).toContain("not deterministic proof or a simulation of Warframe’s hidden CPU policy or hand");
});

it("coalesces work without publishing stale estimates or running discarded worker jobs", async () => {
    vi.stubGlobal("Worker", ControlledWorker);
    const solver = new MiniGameSolverClient();
    const position = createKomiPosition(5);
    const first = solver.estimateKomi(position, 0, "balanced");
    const dropped = solver.estimateKomi(position, 1, "balanced");
    const latest = solver.estimateKomi(position, 2, "balanced");
    const worker = ControlledWorker.instances[0];
    expect(worker.messages.map((request) => "firstMove" in request ? request.firstMove : null)).toEqual([0]);
    await expect(first).resolves.toBeUndefined();
    await expect(dropped).resolves.toBeUndefined();
    const estimate = { winProbability: 0.75, immediateCaptureWin: false, responsesChecked: 4, winningResponses: 3 };
    worker.reply({ id: worker.messages[0].id, kind: "komi", estimate: null });
    expect(worker.messages.map((request) => "firstMove" in request ? request.firstMove : null)).toEqual([0, 2]);
    worker.reply({ id: worker.messages[1].id, kind: "komi", estimate });
    await expect(latest).resolves.toEqual(estimate);
    const cancelled = solver.estimateKomi(position, 3, "balanced");
    solver.dispose();
    await expect(cancelled).resolves.toBeUndefined();
    expect(worker.terminated).toBe(true);

    vi.stubGlobal("Worker", undefined);
    const fallback = new MiniGameSolverClient();
    const syncEstimate = await fallback.estimateKomi(position, 0, "balanced");
    expect(syncEstimate?.responsesChecked).toBe(24);
    fallback.dispose();
});

it("reports worker startup failure instead of running fallback rollouts when Worker exists", async () => {
    vi.stubGlobal("Worker", class BrokenWorker {
        constructor() { throw new Error("Worker blocked by CSP"); }
    });
    const solver = new MiniGameSolverClient();
    await expect(solver.estimateKomi(createKomiPosition(5), 0, "balanced")).rejects.toThrow("Worker blocked by CSP");
    solver.dispose();
});

it("caps non-immediate Komi estimates and keeps them stable during keyboard navigation", async () => {
    vi.stubGlobal("Worker", ControlledWorker);
    mount(KomiSolver);
    await act(async () => {
        await vi.advanceTimersByTimeAsync(110);
    });
    const worker = ControlledWorker.instances[0];
    expect(worker.messages).toHaveLength(1);
    act(() => {
        worker.reply({
            id: worker.messages[0].id,
            kind: "komi",
            estimate: { winProbability: 1, winningResponses: 80, responsesChecked: 80, immediateCaptureWin: false },
        });
    });
    await act(async () => {
        await Promise.resolve();
    });
    expect(get(".komi-win-chance-row").textContent).toContain("99%");
    expect(get(".komi-win-chance-row").textContent).not.toContain("Immediate capture wins");

    act(() => komiPoint("A1").focus());
    for (const key of ["ArrowUp", "ArrowRight", "End", "Home"]) {
        act(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
    }
    await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
    });
    expect(worker.messages).toHaveLength(1);
});
