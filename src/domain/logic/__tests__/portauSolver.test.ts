import { describe, expect, it } from "vitest";
import {
    analyzePortauMoves,
    getPortauDeckAvailability,
    getPortauPlacement,
    hasPortauPlayableCard,
    PORTAU_CARDS,
    PORTAU_RANKS,
    scorePortauSlot,
    validatePortauInput,
    type PortauBoardCell,
    type PortauSolverInput,
} from "../portauSolver";

function fixture(): PortauSolverInput {
    const board = Array<PortauBoardCell | null>(PORTAU_RANKS.length).fill(null);
    board[0] = { kind: "rank", owner: "opening" };
    board[6] = { kind: "rank", owner: "house" };
    return {
        board,
        youHand: ["A", "A", "A", "4"],
        houseHand: ["2", "3", "4", "5"],
        youFreshCards: [true, true, true, false],
        youScore: 1,
        houseScore: 0,
        tradesUsedThisTurn: 3,
    };
}

describe("Portau scoring and legal setup", () => {
    it("scores 2, 4 and 7 using nearest neighbors and lets only the matching rank take a Joker", () => {
        const { board } = fixture();
        expect(scorePortauSlot(board, 7)).toBe(2);
        expect(scorePortauSlot(board, 2)).toBe(4);
        expect(scorePortauSlot(board, 3)).toBe(7);
        expect(getPortauPlacement(board, "Joker", 3)).toEqual({ type: "play", card: "Joker", slot: 3, points: 7 });
        expect(getPortauPlacement(board, "3", 3)).toBeNull();
        expect(getPortauPlacement(board, "A", 0)).toBeNull();
        expect(getPortauPlacement(board, "Joker", -1)).toBeNull();
        expect(getPortauPlacement(board, "Joker", PORTAU_RANKS.length)).toBeNull();
        board[3] = { kind: "joker", owner: "house" };
        expect(getPortauPlacement(board, "4", 3)).toEqual({ type: "steal", card: "4", slot: 3, points: 0 });
        expect(getPortauPlacement(board, "Joker", 3)).toBeNull();
        expect(hasPortauPlayableCard(board, ["A", "4"])).toBe(true);
    });

    it.each([-1, 1.5, NaN, Infinity, -Infinity])("rejects an invalid score of %s for either side", (score) => {
        const input = fixture();
        expect(validatePortauInput({ ...input, youScore: score })).toContain("Scores must be finite, non-negative whole numbers.");
        expect(validatePortauInput({ ...input, houseScore: score })).toContain("Scores must be finite, non-negative whole numbers.");
    });

    it.each([-1, 1.5, 5, NaN, Infinity])("rejects an invalid trades-used value of %s", (tradesUsedThisTurn) => {
        expect(validatePortauInput({ ...fixture(), tradesUsedThisTurn })).toContain("Trades used this turn must be from 0 to 4.");
    });

    it("counts visible ranks, Jokers and known discards without recycling them into unseen draws", () => {
        const { board } = fixture();
        board[2] = { kind: "joker", owner: "house" };
        const deck = getPortauDeckAvailability(board, ["A", "Joker"], ["Joker", "3"], ["Joker", "A"]);
        expect(deck.availableCounts[0]).toBe(1);
        expect(deck.availableCounts[2]).toBe(3);
        expect(deck.availableCounts[PORTAU_CARDS.indexOf("Joker")]).toBe(0);
        expect(deck.totalAvailable).toBe(47);
        expect(deck.overages).toEqual([]);
    });
});

describe("Portau local continuations", () => {
    it("offers a single trade only for a non-fresh card at a positive score with trades remaining", () => {
        const input = fixture();
        const getTrades = (state: PortauSolverInput) => analyzePortauMoves(state, 60)
            .map(({ action }) => action).filter(({ type }) => type === "trade");
        expect(getTrades(input)).toEqual([{ type: "trade", card: "4", points: -1 }]);
        expect(getTrades({ ...input, youScore: 0 })).toEqual([]);
        expect(getTrades({ ...input, tradesUsedThisTurn: 4 })).toEqual([]);
    });

    it("offers a free whole-hand exchange at zero points only when the hand cannot play", () => {
        const input = fixture();
        input.board[1] = { kind: "rank", owner: "house" };
        input.houseHand = ["3", "4", "5", "6"];
        input.youHand = ["A", "A", "A", "2"];
        input.youScore = 0;
        expect(analyzePortauMoves(input, 60).map(({ action }) => action)).toEqual([{ type: "tradeAll", points: 0 }]);
        input.board[1] = { kind: "joker", owner: "house" };
        expect(analyzePortauMoves(input, 60).map(({ action }) => action)).toEqual([{ type: "steal", card: "2", slot: 1, points: 0 }]);
    });
});
