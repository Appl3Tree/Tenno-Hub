export const PORTAU_RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
export const PORTAU_JOKER = "Joker" as const;
export const PORTAU_CARDS = [...PORTAU_RANKS, PORTAU_JOKER] as const;

export type PortauRank = (typeof PORTAU_RANKS)[number];
export type PortauCard = (typeof PORTAU_CARDS)[number];
export type PortauOwner = "you" | "house" | "opening";
export type PortauSide = Exclude<PortauOwner, "opening">;

export interface PortauBoardCell {
    kind: "rank" | "joker";
    owner: PortauOwner;
}

export interface PortauSolverInput {
    board: Array<PortauBoardCell | null>;
    youHand: PortauCard[];
    houseHand: PortauCard[];
    youFreshCards: boolean[];
    youScore: number;
    houseScore: number;
    tradesUsedThisTurn: number;
    /** Cards known to have been discarded earlier in the tracked match. */
    discardedCards?: PortauCard[];
}

export type PortauAction =
    | { type: "play"; card: PortauCard; slot: number; points: number }
    | { type: "steal"; card: PortauRank; slot: number; points: 0 }
    | { type: "trade"; card: PortauCard; points: -1 }
    | { type: "tradeAll"; points: 0 };

export interface PortauActionEvaluation {
    action: PortauAction;
    winProbability: number;
    averageScoreMargin: number;
    averageYouScore: number;
    averageHouseScore: number;
    samples: number;
}

export interface PortauDeckAvailability {
    /** Counts after clamping over-counted ranks to zero for safe draw simulations. */
    availableCounts: number[];
    /** Remaining counts before clamping; negative entries indicate an impossible visible-card count. */
    rawCounts: number[];
    overages: Array<{ card: PortauCard; copies: number }>;
    totalAvailable: number;
}

export const PORTAU_HAND_SIZE = 4;
export const PORTAU_TRADES_PER_TURN = 4;
const JOKER_INDEX = PORTAU_RANKS.length;
const CARD_TYPES = PORTAU_CARDS.length;
const DEFAULT_SIMULATIONS = 220;

type HandCard = { card: PortauCard; tradeable: boolean };
type MutableState = {
    board: Array<PortauBoardCell | null>;
    hands: Record<PortauSide, HandCard[]>;
    scores: Record<PortauSide, number>;
};
export type PortauPlacement = Extract<PortauAction, { type: "play" | "steal" }>;

function rankIndex(card: PortauCard): number {
    return card === PORTAU_JOKER ? JOKER_INDEX : PORTAU_RANKS.indexOf(card as PortauRank);
}

function otherSide(side: PortauSide): PortauSide {
    return side === "you" ? "house" : "you";
}

/** Scores a card against the nearest occupied slot on each side of the full A–K row. */
export function scorePortauSlot(board: Array<PortauBoardCell | null>, slot: number): number {
    if (!Number.isInteger(slot) || slot < 0 || slot >= board.length || board[slot]) return 0;

    let left = slot - 1;
    while (left >= 0 && !board[left]) left -= 1;

    let right = slot + 1;
    while (right < board.length && !board[right]) right += 1;

    if (left < 0 || right >= board.length) return 2;
    return slot - left === right - slot ? 7 : 4;
}

export function getPortauPlacement(board: Array<PortauBoardCell | null>, card: PortauCard, slot: number): PortauPlacement | null {
    if (!Number.isInteger(slot) || slot < 0 || slot >= board.length) return null;
    const cell = board[slot];
    if (card === PORTAU_JOKER) return cell ? null : { type: "play", card, slot, points: scorePortauSlot(board, slot) };
    if (rankIndex(card) !== slot) return null;
    if (!cell) return { type: "play", card, slot, points: scorePortauSlot(board, slot) };
    return cell.kind === "joker" ? { type: "steal", card, slot, points: 0 } : null;
}

export function hasPortauPlayableCard(board: Array<PortauBoardCell | null>, hand: Array<PortauCard | "">): boolean {
    return hand.some((card) => {
        if (card === "") return false;
        if (card === PORTAU_JOKER) return board.includes(null);
        const cell = board[rankIndex(card)];
        return cell === null || cell?.kind === "joker";
    });
}

export function getPortauDeckAvailability(
    board: Array<PortauBoardCell | null>,
    youHand: Array<PortauCard | "">,
    houseHand: Array<PortauCard | "">,
    discardedCards: PortauCard[] = [],
): PortauDeckAvailability {
    const counts = Array<number>(CARD_TYPES).fill(4);
    board.forEach((cell, slot) => {
        if (cell) counts[cell.kind === "joker" ? JOKER_INDEX : slot] -= 1;
    });
    for (const hand of [youHand, houseHand, discardedCards]) {
        for (const card of hand) if (card) counts[rankIndex(card)] -= 1;
    }
    const overages = counts
        .map((count, index) => ({ card: PORTAU_CARDS[index], copies: Math.max(0, -count) }))
        .filter((entry) => entry.copies > 0);
    const availableCounts = counts.map((count) => Math.max(0, count));
    return {
        rawCounts: counts,
        availableCounts,
        overages,
        totalAvailable: availableCounts.reduce((sum, count) => sum + count, 0),
    };
}

export function validatePortauInput(input: PortauSolverInput): string[] {
    const errors: string[] = [];
    if (input.board.length !== PORTAU_RANKS.length) errors.push("The board must have 13 slots from Ace through King.");
    if (input.youHand.length !== PORTAU_HAND_SIZE) errors.push("Enter all four cards in your hand.");
    if (input.houseHand.length !== PORTAU_HAND_SIZE) errors.push("Enter all four cards in the House hand.");
    if (input.youFreshCards.length !== input.youHand.length) errors.push("Check which of your cards were drawn this turn.");
    if (!Number.isInteger(input.tradesUsedThisTurn) || input.tradesUsedThisTurn < 0 || input.tradesUsedThisTurn > PORTAU_TRADES_PER_TURN) {
        errors.push("Trades used this turn must be from 0 to 4.");
    }
    if (![input.youScore, input.houseScore].every((score) => Number.isSafeInteger(score) && score >= 0)) {
        errors.push("Scores must be finite, non-negative whole numbers.");
    }

    const openingCards = input.board.filter((cell) => cell?.owner === "opening").length;
    if (openingCards > 1) errors.push("Only one card can be the random opening card.");
    if (input.board.filter(Boolean).length === 0) errors.push("Mark the random opening card on the board.");
    if (input.board.length === PORTAU_RANKS.length && input.board.every(Boolean)) errors.push("The board is full; the match has ended.");

    return errors;
}

function initialMutableState(input: PortauSolverInput): MutableState {
    return {
        board: [...input.board],
        hands: {
            you: input.youHand.map((card, index) => ({ card, tradeable: !input.youFreshCards[index] })),
            house: input.houseHand.map((card) => ({ card, tradeable: true })),
        },
        scores: { you: input.youScore, house: input.houseScore },
    };
}

function totalCards(deck: number[]): number {
    return deck.reduce((sum, count) => sum + count, 0);
}

function drawCard(deck: number[], random: () => number): PortauCard | null {
    const total = totalCards(deck);
    if (total <= 0) return null;

    let target = Math.floor(random() * total);
    for (let index = 0; index < deck.length; index += 1) {
        target -= deck[index];
        if (target < 0) {
            deck[index] -= 1;
            return PORTAU_CARDS[index];
        }
    }
    return null;
}

function legalMoves(board: Array<PortauBoardCell | null>, hand: HandCard[]): PortauPlacement[] {
    const moves: PortauPlacement[] = [];
    let seen = 0;
    for (const { card } of hand) {
        const index = rankIndex(card);
        const bit = 1 << index;
        if (seen & bit) continue;
        seen |= bit;
        if (card === PORTAU_JOKER) {
            for (let slot = 0; slot < board.length; slot += 1) {
                const move = getPortauPlacement(board, card, slot);
                if (move) moves.push(move);
            }
        } else {
            const move = getPortauPlacement(board, card, index);
            if (move) moves.push(move);
        }
    }
    return moves;
}

function cardPlacementScore(board: Array<PortauBoardCell | null>, card: PortauCard): number {
    if (card === PORTAU_JOKER) {
        let best = 0;
        for (let slot = 0; slot < board.length; slot += 1) {
            if (!board[slot]) best = Math.max(best, scorePortauSlot(board, slot));
        }
        return best;
    }
    const slot = rankIndex(card);
    if (!board[slot]) return scorePortauSlot(board, slot);
    return 0;
}

function expectedBestScoreAfterTrade(
    board: Array<PortauBoardCell | null>,
    hand: HandCard[],
    deck: number[],
    total: number,
    discardIndex: number,
): number {
    let existingBest = 0;
    for (let index = 0; index < hand.length; index += 1) {
        if (index !== discardIndex) existingBest = Math.max(existingBest, cardPlacementScore(board, hand[index].card));
    }
    let expected = 0;
    for (let cardIndex = 0; cardIndex < deck.length; cardIndex += 1) {
        const count = deck[cardIndex];
        if (count <= 0) continue;
        const drawnCard = PORTAU_CARDS[cardIndex];
        const resultingBest = Math.max(existingBest, cardPlacementScore(board, drawnCard));
        expected += (count / total) * resultingBest;
    }
    return expected;
}

function chooseTradeIndex(
    board: Array<PortauBoardCell | null>,
    hand: HandCard[],
    deck: number[],
    currentBestScore: number,
    tradesUsed: number,
    score: number,
): number {
    if (score <= 0 || tradesUsed >= PORTAU_TRADES_PER_TURN) return -1;
    const total = totalCards(deck);
    if (total === 0) return -1;

    let selected = -1;
    let bestNet = currentBestScore;
    for (let index = 0; index < hand.length; index += 1) {
        if (!hand[index]?.tradeable) continue;
        const netExpectedScore = expectedBestScoreAfterTrade(board, hand, deck, total, index) - 1;
        if (netExpectedScore > bestNet + 0.05) {
            bestNet = netExpectedScore;
            selected = index;
        }
    }
    return selected;
}

function performTrade(
    state: MutableState,
    side: PortauSide,
    deck: number[],
    random: () => number,
    hand: HandCard[],
    index: number,
): void {
    const drawn = drawCard(deck, random);
    if (drawn) {
        hand.splice(index, 1);
        hand.push({ card: drawn, tradeable: false });
        state.scores[side] -= 1;
    }
}

function performFullHandTrade(
    hand: HandCard[],
    deck: number[],
    random: () => number,
): void {
    hand.length = 0;
    for (let index = 0; index < PORTAU_HAND_SIZE; index += 1) {
        const drawn = drawCard(deck, random);
        if (!drawn) break;
        hand.push({ card: drawn, tradeable: false });
    }
}

function movePriority(
    move: PortauPlacement,
    board: Array<PortauBoardCell | null>,
    opponentHand: HandCard[],
): number {
    const blockable = move.type === "play" && opponentHand.some(({ card }) =>
        card === PORTAU_JOKER || rankIndex(card) === move.slot
    );
    const blockingValue = blockable ? scorePortauSlot(board, move.slot) * 0.18 : 0;
    const captureValue = move.type === "steal" ? 1.5 : 0;
    const jokerUseCost = move.type === "play" && move.card === PORTAU_JOKER ? 0.25 : 0;
    return move.points + blockingValue + captureValue - jokerUseCost;
}

function chooseMove(
    moves: PortauPlacement[],
    board: Array<PortauBoardCell | null>,
    opponentHand: HandCard[],
): PortauPlacement {
    let best = moves[0];
    let bestPriority = movePriority(best, board, opponentHand);
    for (let index = 1; index < moves.length; index += 1) {
        const move = moves[index];
        const priority = movePriority(move, board, opponentHand);
        if (priority > bestPriority || (priority === bestPriority &&
            (move.points > best.points || (move.points === best.points && move.slot < best.slot)))) {
            best = move;
            bestPriority = priority;
        }
    }
    return best;
}

function executeMove(
    state: MutableState,
    side: PortauSide,
    deck: number[],
    random: () => number,
    hand: HandCard[],
    move: PortauPlacement,
): void {
    const cardIndex = hand.findIndex(({ card }) => card === move.card);
    if (cardIndex < 0) return;

    if (move.type === "steal") {
        hand.splice(cardIndex, 1);
        state.board[move.slot] = { kind: "rank", owner: side };
        hand.push({ card: PORTAU_JOKER, tradeable: false });
        return;
    }

    hand.splice(cardIndex, 1);
    state.board[move.slot] = { kind: move.card === PORTAU_JOKER ? "joker" : "rank", owner: side };
    state.scores[side] += move.points;
    const drawn = drawCard(deck, random);
    if (drawn) hand.push({ card: drawn, tradeable: false });
}

function policyTurn(
    state: MutableState,
    side: PortauSide,
    deck: number[],
    random: () => number,
    initialTradesUsed = 0,
    suppliedHand?: HandCard[],
): void {
    const hand = suppliedHand ?? state.hands[side];
    if (!suppliedHand) for (const card of hand) card.tradeable = true;
    let tradesUsed = initialTradesUsed;

    for (let actionCount = 0; actionCount < 10; actionCount += 1) {
        const moves = legalMoves(state.board, hand);
        const currentBestScore = moves.reduce((best, move) => Math.max(best, move.points), 0);
        const tradeIndex = chooseTradeIndex(state.board, hand, deck, currentBestScore, tradesUsed, state.scores[side]);
        if (tradeIndex >= 0) {
            performTrade(state, side, deck, random, hand, tradeIndex);
            tradesUsed += 1;
            continue;
        }

        if (moves.length > 0) {
            executeMove(state, side, deck, random, hand, chooseMove(moves, state.board, state.hands[otherSide(side)]));
            state.hands[side] = hand;
            return;
        }

        // With no playable card, exchange the hand and end the turn if the local deck can replace it.
        if (hand.length === PORTAU_HAND_SIZE && totalCards(deck) >= PORTAU_HAND_SIZE) performFullHandTrade(hand, deck, random);
        state.hands[side] = hand;
        return;
    }

    state.hands[side] = hand;
}

function applyRootAction(
    state: MutableState,
    action: PortauAction,
    input: PortauSolverInput,
    deck: number[],
    random: () => number,
): PortauSide {
    const hand = state.hands.you;
    if (action.type === "tradeAll") {
        performFullHandTrade(hand, deck, random);
        return "house";
    }

    if (action.type === "trade") {
        const index = hand.findIndex(({ card, tradeable }, handIndex) =>
            card === action.card && tradeable && handIndex < PORTAU_HAND_SIZE
        );
        if (index >= 0) performTrade(state, "you", deck, random, hand, index);
        policyTurn(state, "you", deck, random, input.tradesUsedThisTurn + 1, hand);
        return "house";
    }

    executeMove(state, "you", deck, random, hand, action);
    return "house";
}

function simulateOneGame(input: PortauSolverInput, action: PortauAction, availableDeck: number[], seed: number): { you: number; house: number } {
    const state = initialMutableState(input);
    const deck = availableDeck.slice();
    const random = seededRandom(seed);
    let sideToMove = applyRootAction(state, action, input, deck, random);
    let turns = 0;

    while (state.board.some((cell) => !cell) && turns < 100) {
        policyTurn(state, sideToMove, deck, random);
        sideToMove = otherSide(sideToMove);
        turns += 1;
    }

    return state.scores;
}

function seededRandom(seed: number): () => number {
    let value = seed >>> 0;
    return () => {
        value += 0x6d2b79f5;
        let mixed = value;
        mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

function hashInput(input: PortauSolverInput): number {
    const serialized = JSON.stringify(input);
    let hash = 2166136261;
    for (let index = 0; index < serialized.length; index += 1) {
        hash ^= serialized.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function rootActions(input: PortauSolverInput, availableCount: number): PortauAction[] {
    const state = initialMutableState(input);
    const hand = state.hands.you;
    const moves = legalMoves(state.board, hand);
    const actions: PortauAction[] = [...moves];
    const remainingTrades = PORTAU_TRADES_PER_TURN - input.tradesUsedThisTurn;

    if (remainingTrades > 0 && input.youScore > 0 && availableCount > 0) {
        const uniqueTradeableCards = new Set<PortauCard>();
        for (const entry of hand) {
            if (entry.tradeable) uniqueTradeableCards.add(entry.card);
        }
        for (const card of uniqueTradeableCards) actions.push({ type: "trade", card, points: -1 });
    }

    if (moves.length === 0 && availableCount >= PORTAU_HAND_SIZE) actions.push({ type: "tradeAll", points: 0 });
    return actions;
}

export function analyzePortauMoves(
    input: PortauSolverInput,
    requestedSamples = DEFAULT_SIMULATIONS,
): PortauActionEvaluation[] {
    const errors = validatePortauInput(input);
    if (errors.length > 0) throw new Error(errors.join(" "));

    const deck = getPortauDeckAvailability(input.board, input.youHand, input.houseHand, input.discardedCards);
    const actions = rootActions(input, deck.totalAvailable);
    if (actions.length === 0) return [];
    const samples = Number.isFinite(requestedSamples) ? Math.max(60, Math.min(500, Math.floor(requestedSamples))) : DEFAULT_SIMULATIONS;
    const baseSeed = hashInput(input);

    const results = actions.map((action) => {
        let wins = 0;
        let ties = 0;
        let marginTotal = 0;
        let youScoreTotal = 0;
        let houseScoreTotal = 0;

        for (let sample = 0; sample < samples; sample += 1) {
            // Every candidate sees the same sequence of seeded draws for a fairer comparison.
            const outcome = simulateOneGame(input, action, deck.availableCounts, baseSeed + Math.imul(sample + 1, 0x9e3779b1));
            const margin = outcome.you - outcome.house;
            if (margin > 0) wins += 1;
            else if (margin === 0) ties += 1;
            marginTotal += margin;
            youScoreTotal += outcome.you;
            houseScoreTotal += outcome.house;
        }

        return {
            action,
            winProbability: (wins + ties * 0.5) / samples,
            averageScoreMargin: marginTotal / samples,
            averageYouScore: youScoreTotal / samples,
            averageHouseScore: houseScoreTotal / samples,
            samples,
        };
    });

    return results.sort((left, right) =>
        right.winProbability - left.winProbability ||
        right.averageScoreMargin - left.averageScoreMargin ||
        right.action.points - left.action.points
    );
}
