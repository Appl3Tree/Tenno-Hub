import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type Ref } from "react";
import "./miniGames.css";
import {
    getPortauDeckAvailability,
    getPortauPlacement,
    hasPortauPlayableCard,
    PORTAU_CARDS,
    PORTAU_HAND_SIZE,
    PORTAU_JOKER,
    PORTAU_RANKS,
    PORTAU_TRADES_PER_TURN,
    scorePortauSlot,
    validatePortauInput,
    type PortauAction,
    type PortauActionEvaluation,
    type PortauBoardCell,
    type PortauCard,
    type PortauDeckAvailability,
    type PortauOwner,
    type PortauPlacement,
    type PortauSide,
    type PortauSolverInput,
} from "../../domain/logic/portauSolver";
import { MiniGameSolverClient } from "../../domain/logic/miniGameSolverClient";
import MiniGameTrainingDrawer from "../../components/MiniGameTrainingDrawer";
import {
    loadMiniGameStats,
    MINI_GAME_TRAINING_STORAGE_KEY,
    PORTAU_PRACTICE_SCENARIOS,
    PORTAU_TRAINING_LESSONS,
    recordPortauPracticeOutcomeWithToken,
    resetMiniGameStats,
    retractPortauPracticeOutcome,
    updateMiniGameStats,
    type MiniGameId,
    type MiniGameRetractionToken,
    type MiniGameStatsStore,
} from "../../domain/logic/miniGameTraining";

const PORTAU_DRILL_SUMMARIES = PORTAU_PRACTICE_SCENARIOS.map((scenario) => ({
    id: scenario.id,
    title: scenario.title,
    badge: scenario.difficulty.charAt(0).toUpperCase() + scenario.difficulty.slice(1),
    objective: scenario.objective,
    hint: scenario.hint,
}));

type SlotChoice = "open" | "opening-rank" | "you-rank" | "house-rank" | "opening-joker" | "you-joker" | "house-joker";
type HandSelection = PortauCard | "";
type PendingDraw = "this-turn" | "between-turns" | null;
type PortauDifficulty = "easy" | "balanced" | "expert";

interface PortauMatch {
    board: Array<PortauBoardCell | null>;
    hands: Record<PortauSide, HandSelection[]>;
    freshCards: Record<PortauSide, boolean[]>;
    pendingDraws: Record<PortauSide, PendingDraw[]>;
    scores: Record<PortauSide, number>;
    tradesUsed: Record<PortauSide, number>;
    turnOwner: PortauSide;
    discardedCards: PortauCard[];
    practiceMoves: number;
}

interface PortauSession {
    match: PortauMatch;
    undoStack: PortauMatch[];
    practiceDifficulty: PortauDifficulty;
    mixedDifficulty: boolean;
}

const MAX_UNDO_STACK = 40;
const MAX_SCORE = Number.MAX_SAFE_INTEGER;
const ESTIMATE_NOTE = "These seeded local continuations use the entered hands and modeled unseen draws. They are a heuristic, not deterministic proof or a simulation of Warframe’s hidden CPU policy or hand.";

function createPortauMatch(): PortauMatch {
    return {
        board: Array<PortauBoardCell | null>(PORTAU_RANKS.length).fill(null),
        hands: { you: Array<HandSelection>(PORTAU_HAND_SIZE).fill(""), house: Array<HandSelection>(PORTAU_HAND_SIZE).fill("") },
        freshCards: { you: Array<boolean>(PORTAU_HAND_SIZE).fill(false), house: Array<boolean>(PORTAU_HAND_SIZE).fill(false) },
        pendingDraws: { you: Array<PendingDraw>(PORTAU_HAND_SIZE).fill(null), house: Array<PendingDraw>(PORTAU_HAND_SIZE).fill(null) },
        scores: { you: 0, house: 0 },
        tradesUsed: { you: 0, house: 0 },
        turnOwner: "you",
        discardedCards: [],
        practiceMoves: 0,
    };
}

function nextPortauTurn(match: PortauMatch): PortauMatch {
    const { turnOwner, pendingDraws } = match;
    const nextSide = turnOwner === "you" ? "house" : "you";
    // A manual turn switch can happen before a paid replacement is entered.
    const outgoingDraws = pendingDraws[turnOwner];
    return {
        ...match,
        turnOwner: nextSide,
        tradesUsed: { you: 0, house: 0 },
        freshCards: { ...match.freshCards, [nextSide]: Array<boolean>(PORTAU_HAND_SIZE).fill(false) },
        pendingDraws: outgoingDraws.includes("this-turn") ? {
            ...pendingDraws,
            [turnOwner]: outgoingDraws.map((draw) => draw === "this-turn" ? "between-turns" : draw),
        } : pendingDraws,
    };
}

const BOARD_RAIL_STYLE: CSSProperties = { gridTemplateColumns: `repeat(${PORTAU_RANKS.length}, minmax(24px, 1fr))` };

const PORTAU_SURFACE_TOKENS = {
    "--wf-text-strong": "#f3f7fb",
    "--wf-text": "#d7e7f2",
    "--wf-text-muted": "#a6c0d1",
    "--wf-text-dim": "#96b3c6",
    "--wf-accent-text": "#8beaff",
    "--wf-accent-soft": "rgba(33, 179, 235, 0.18)",
    "--wf-accent-border": "rgba(105, 224, 255, 0.52)",
    "--wf-warning": "#fde68a",
    "--wf-warning-soft": "rgba(245, 158, 11, 0.18)",
    "--wf-danger": "#fecdd3",
    "--wf-danger-soft": "rgba(244, 63, 94, 0.24)",
    "--wf-surface-1": "rgba(8, 24, 36, 0.78)",
    "--wf-surface-soft": "rgba(255, 255, 255, 0.06)",
    "--wf-hover": "rgba(255, 255, 255, 0.1)",
    "--wf-border-subtle": "rgba(167, 208, 229, 0.22)",
    "--wf-border-strong": "rgba(126, 219, 255, 0.42)",
    "--wf-focus-ring": "#8de9ff",
} as CSSProperties;

function shiftHandLeft(
    hand: HandSelection[],
    fresh: boolean[],
    index: number,
    replacement: HandSelection,
): void {
    hand.splice(index, 1);
    hand.push(replacement);
    fresh.splice(index, 1);
    fresh.push(false);
}
const BOARD_CHOICES: Array<{ value: SlotChoice; label: string }> = [
    { value: "open", label: "Open" },
    { value: "opening-rank", label: "First card" },
    { value: "you-rank", label: "You played" },
    { value: "house-rank", label: "House played" },
    { value: "opening-joker", label: "First Joker" },
    { value: "you-joker", label: "Your Joker" },
    { value: "house-joker", label: "House Joker" },
];

function slotChoice(cell: PortauBoardCell | null): SlotChoice {
    if (!cell) return "open";
    const kind = cell.kind === "joker" ? "joker" : "rank";
    const owner = cell.owner === "opening" ? "opening" : cell.owner;
    return (owner + "-" + kind) as SlotChoice;
}

function choiceCell(choice: SlotChoice): PortauBoardCell | null {
    if (choice === "open") return null;
    const parts = choice.split("-");
    const owner: PortauOwner = parts[0] === "opening" ? "opening" : parts[0] as PortauOwner;
    return { kind: parts[1] === "joker" ? "joker" : "rank", owner };
}

function ownerLabel(cell: PortauBoardCell | null): string {
    if (!cell) return "OPEN";
    if (cell.owner === "opening") return "START";
    return cell.owner === "you" ? "YOU" : "HOUSE";
}

function ownerMark(cell: PortauBoardCell | null): string {
    if (!cell) return "";
    if (cell.owner === "opening") return "S";
    return cell.owner === "you" ? "Y" : "H";
}

function swapBoardOwners(board: Array<PortauBoardCell | null>): Array<PortauBoardCell | null> {
    return board.map((cell) => cell ? { ...cell, owner: cell.owner === "you" ? "house" : cell.owner === "house" ? "you" : "opening" } : null);
}

function availableCountForCard(card: PortauCard, counts: number[]): number {
    return counts[PORTAU_CARDS.indexOf(card)];
}

function drawPracticeCards(match: PortauMatch, side: PortauSide, count: number, thisTurn: boolean): void {
    const { availableCounts, totalAvailable } = getPortauDeckAvailability(match.board, match.hands.you, match.hands.house, match.discardedCards);
    let remaining = totalAvailable;
    for (let index = PORTAU_HAND_SIZE - count; index < PORTAU_HAND_SIZE; index += 1) {
        if (remaining > 0) {
            let target = Math.floor(Math.random() * remaining--);
            for (let cardIndex = 0; cardIndex < PORTAU_CARDS.length; cardIndex += 1) {
                target -= availableCounts[cardIndex];
                if (target >= 0) continue;
                match.hands[side][index] = PORTAU_CARDS[cardIndex];
                availableCounts[cardIndex] -= 1;
                break;
            }
        }
        match.freshCards[side][index] = thisTurn && Boolean(match.hands[side][index]);
    }
}

function actionTitle(action: PortauAction): string {
    switch (action.type) {
        case "play":
            return "Play " + action.card;
        case "steal":
            return "Capture the Joker";
        case "trade":
            return "Trade " + action.card;
        case "tradeAll":
            return "Trade all four cards";
    }
}

function actionDetail(action: PortauAction): string {
    switch (action.type) {
        case "play":
            return "Place on " + PORTAU_RANKS[action.slot] + " · +" + action.points + " points";
        case "steal":
            return "Play " + action.card + " on " + PORTAU_RANKS[action.slot] + " · capture it";
        case "trade":
            return "Draw one card · costs 1 point";
        case "tradeAll":
            return "No playable card · free trade · the other player goes next";
    }
}

function actionKey(action: PortauAction): string {
    return action.type + "-" + ("card" in action ? action.card : "all") + "-" + ("slot" in action ? action.slot : "none");
}

function clearActionLabel(value: string): string {
    return value === PORTAU_JOKER ? "Joker · wild" : value;
}

function legalMovesForCard(
    board: Array<PortauBoardCell | null>,
    card: PortauCard | null,
): PortauPlacement[] {
    if (!card) return [];
    if (card !== PORTAU_JOKER) {
        const move = getPortauPlacement(board, card, PORTAU_RANKS.indexOf(card));
        return move ? [move] : [];
    }
    const moves: PortauPlacement[] = [];
    for (let slot = 0; slot < PORTAU_RANKS.length; slot += 1) {
        const move = getPortauPlacement(board, card, slot);
        if (move) moves.push(move);
    }
    return moves;
}

function choosePracticePlacement(match: PortauMatch, difficulty: PortauDifficulty): PortauPlacement | null {
    const moves: PortauPlacement[] = [];
    for (const card of new Set(match.hands.house)) if (card) moves.push(...legalMovesForCard(match.board, card));
    if (!moves.length) return null;
    if (difficulty === "easy") return moves[Math.floor(Math.random() * moves.length)];
    let best = moves[0];
    let bestScore = -Infinity;
    for (const move of moves) {
        const blocks = match.hands.you.some((card) => card === PORTAU_JOKER || card === PORTAU_RANKS[move.slot]);
        const score = move.points + (move.type === "steal" ? 1.5 : 0) + (blocks ? 0.15 : 0);
        if (score > bestScore) {
            bestScore = score;
            best = move;
        }
    }
    return best;
}

function CardPicker(props: {
    side: "you" | "house";
    index: number;
    value: HandSelection;
    selected: boolean;
    canSelect: boolean;
    canEdit: boolean;
    availableCounts: number[];
    onChange: (card: HandSelection) => void;
    onSelect: (button: HTMLButtonElement) => void;
    onPlayCard: () => void;
    canDrag: boolean;
    onDragStart: (event: DragEvent<HTMLDivElement>) => void;
    onDragEnd: () => void;
    fresh?: boolean;
    onFreshChange?: (fresh: boolean) => void;
}) {
    const sideName = props.side === "you" ? "Your" : "House";
    const accent = props.side === "you" ? "portau-card-you" : "portau-card-house";
    return (
        <div
            className={(props.selected ? "portau-hand-card is-selected" : "portau-hand-card") + " focus-within:ring-2 focus-within:ring-inset focus-within:ring-[color:var(--wf-focus-ring)]"}
            draggable={Boolean(props.value) && props.canDrag}
            onDragStart={props.onDragStart}
            onDragEnd={props.onDragEnd}
        >
            {props.value ? (
                <>
                    <span className="absolute left-1.5 top-1.5 text-sm font-black leading-none text-[#0f2433]">{props.value}</span>
                    <span className={"portau-card-glyph " + accent} aria-hidden="true">✦</span>
                    <span className="absolute bottom-1.5 right-1.5 rotate-180 text-sm font-black leading-none text-[#0f2433]">{props.value}</span>
                    {props.canSelect ? (
                        <button
                            type="button"
                            className="portau-card-play-button focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            aria-label={"Select " + sideName + " card " + (props.index + 1) + " (" + props.value + ") to play or trade"}
                            title="Select card to choose a legal board slot or trade"
                            aria-pressed={props.selected}
                            onClick={(event) => props.onSelect(event.currentTarget)}
                            onDoubleClick={(event) => { event.preventDefault(); event.stopPropagation(); props.onPlayCard(); }}
                        />
                    ) : null}
                    <span className="portau-card-edit-icon" aria-hidden="true">⌄</span>
                </>
            ) : (
                <span className="flex h-full flex-col items-center justify-center gap-0.5 text-[#355063]" aria-hidden="true">
                    <span className="text-xl leading-none">＋</span>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em]">Add</span>
                </span>
            )}
            <select
                className={props.value ? "portau-card-editor" : "portau-card-editor is-empty"}
                value={props.value}
                disabled={!props.canEdit}
                aria-label={sideName + " card " + (props.index + 1) + (props.value ? "; change rank" : "; add rank")}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) => props.onChange(event.target.value as HandSelection)}
            >
                <option value="">Select card</option>
                {PORTAU_CARDS.filter((card) => card === props.value || availableCountForCard(card, props.availableCounts) > 0).map((card) => {
                    const count = availableCountForCard(card, props.availableCounts);
                    return <option key={card} value={card}>{clearActionLabel(card)} · {count} unseen</option>;
                })}
            </select>
            {props.canEdit && props.onFreshChange && props.value ? (
                <button
                    type="button"
                    className={(props.fresh ? "portau-fresh-badge is-active" : "portau-fresh-badge") + " focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"}
                    aria-label={props.fresh ? "Remove fresh draw mark from " + sideName + " card " + (props.index + 1) : "Mark " + sideName + " card " + (props.index + 1) + " as a fresh draw"}
                    aria-pressed={props.fresh ?? false}
                    title="Toggle fresh draw"
                    onClick={() => props.onFreshChange?.(!props.fresh)}
                >
                    {props.fresh ? "N" : "+"}
                </button>
            ) : null}
        </div>
    );
}

function ScoreControl(props: {
    side: "you" | "house";
    score: number;
    canEdit: boolean;
    onChange: (value: number) => void;
}) {
    const isYou = props.side === "you";
    return (
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className={isYou ? "portau-seat-emblem portau-seat-you" : "portau-seat-emblem portau-seat-house"} aria-hidden="true">
                {isYou ? "P" : "H"}
            </div>
            <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[color:var(--wf-text-strong)]">{isYou ? "You" : "House"}</div>
                <label className="mt-0.5 flex items-center gap-1.5">
                    <span className="sr-only">{isYou ? "Your" : "House"} score</span>
                    <input
                        className="portau-score-input min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        type="number"
                        min={0}
                        max={MAX_SCORE}
                        step={1}
                        value={props.score}
                        disabled={!props.canEdit}
                        aria-label={isYou ? "Your score" : "House score"}
                        onChange={(event) => props.onChange(event.currentTarget.validity.badInput ? NaN : Number(event.currentTarget.value))}
                    />
                    <span className="text-[11px] uppercase tracking-wider text-[color:var(--wf-text-muted)]">pts</span>
                </label>
            </div>
        </div>
    );
}

function SeatRow(props: {
    side: "you" | "house";
    score: number;
    onScoreChange: (value: number) => void;
    cards: HandSelection[];
    freshCards?: boolean[];
    selectedCardIndex: number | null;
    canInteract: boolean;
    canEdit: boolean;
    availableCountsBySlot: number[][];
    onCardChange: (index: number, card: HandSelection) => void;
    onSelectCard: (index: number, button: HTMLButtonElement) => void;
    onPlayCard: (index: number) => void;
    onDragCard: (index: number, event: DragEvent<HTMLDivElement>) => void;
    onDragEnd: () => void;
    onFreshChange?: (index: number, fresh: boolean) => void;
}) {
    const isYou = props.side === "you";
    return (
        <section className={isYou ? "portau-seat-row portau-seat-row-you" : "portau-seat-row portau-seat-row-house"} aria-label={isYou ? "Your hand and score" : "House hand and score"}>
            <ScoreControl side={props.side} score={props.score} canEdit={props.canEdit} onChange={props.onScoreChange} />
            <div className="portau-hand-grid min-w-0">
                {props.cards.map((card, index) => (
                    <CardPicker
                        key={props.side + "-card-" + index}
                        side={props.side}
                        index={index}
                        value={card}
                        selected={props.selectedCardIndex === index}
                        canSelect={props.canInteract && Boolean(card)}
                        canEdit={props.canEdit}
                        canDrag={props.canInteract}
                        availableCounts={props.availableCountsBySlot[index] ?? []}
                        fresh={props.freshCards?.[index]}
                        onChange={(value) => props.onCardChange(index, value)}
                        onSelect={(button) => props.onSelectCard(index, button)}
                        onPlayCard={() => props.onPlayCard(index)}
                        onDragStart={(event) => props.onDragCard(index, event)}
                        onDragEnd={props.onDragEnd}
                        onFreshChange={props.onFreshChange ? (fresh) => props.onFreshChange?.(index, fresh) : undefined}
                    />
                ))}
            </div>
        </section>
    );
}

function BoardTrack({ actionsRef, ...props }: {
    board: Array<PortauBoardCell | null>;
    onSlotChange: (slot: number, value: SlotChoice) => void;
    selectedCard: PortauCard | null;
    selectedIsFresh: boolean;
    canDiscardSelected: boolean;
    canInteract: boolean;
    canEdit: boolean;
    actionsRef: Ref<HTMLDivElement>;
    onSelectedPlay: (slot: number) => void;
    onDiscardSelected: () => void;
    onCancelSelection: () => void;
    onDropCard: (handIndex: number, slot: number) => void;
    canChooseSlotChoice: (slot: number, choice: SlotChoice) => boolean;
    availability: PortauDeckAvailability;
}) {
    const occupiedCount = props.board.filter(Boolean).length;
    const legalMoves = props.canInteract ? legalMovesForCard(props.board, props.selectedCard) : [];
    return (
        <section className="portau-table-surface" aria-labelledby="portau-table-title">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-3 px-1">
                <div>
                    <h2 id="portau-table-title" className="text-xs font-bold uppercase tracking-[0.18em] text-[color:var(--wf-accent-text)]">Table</h2>
                    <p className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">Select a card, then activate a legal rank or trade button. {props.canEdit ? "With no card selected, choose a rank to edit its setup." : "Return to your tracked match to edit the setup."} · S start · Y you · H House</p>
                </div>
                <div className="portau-table-status">
                    <span className="shrink-0 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                        {occupiedCount} / {PORTAU_RANKS.length}
                    </span>
                    <details className="portau-unseen-details" style={{ fontSize: "11px" }}>
                        <summary style={{ fontSize: "11px" }}>{props.availability.totalAvailable} unseen</summary>
                        <div className="portau-unseen-list">
                            {PORTAU_CARDS.filter((card) => availableCountForCard(card, props.availability.availableCounts) > 0).map((card) => (
                                <span key={card} style={{ fontSize: "11px" }}>{card === PORTAU_JOKER ? "Joker" : card} ×{availableCountForCard(card, props.availability.availableCounts)}</span>
                            ))}
                        </div>
                    </details>
                </div>
            </div>
            <div className="portau-board-rail overflow-x-auto" style={BOARD_RAIL_STYLE} role="group" aria-label="All 13 Portau rank slots">
                {PORTAU_RANKS.map((rank, slot) => {
                    const cell = props.board[slot];
                    const label = cell ? (cell.kind === "joker" ? "Joker at " : "Card at ") + rank + ", " + ownerLabel(cell) : "Open " + rank + " slot";
                    const content = cell?.kind === "joker" ? "★" : rank;
                    const legalMove = props.canInteract && props.selectedCard ? getPortauPlacement(props.board, props.selectedCard, slot) : null;
                    const legalTarget = legalMove !== null;
                    const score = cell ? 0 : scorePortauSlot(props.board, slot);
                    const scoreClass = score === 7 ? "portau-score-7" : score === 4 ? "portau-score-4" : "portau-score-2";
                    const playAriaLabel = legalMove
                        ? legalMove.type === "steal"
                            ? "Capture Joker at " + rank + " with " + props.selectedCard
                            : "Play " + props.selectedCard + " on " + rank + " for +" + legalMove.points + " points"
                        : "";
                    return (
                        <div
                            className={"portau-board-cell focus-within:rounded-md focus-within:ring-2 focus-within:ring-[color:var(--wf-focus-ring)] " + scoreClass + (legalTarget ? " is-legal" : "")}
                            key={rank}
                            onDragOver={(event: DragEvent<HTMLDivElement>) => {
                                if (props.canInteract && event.dataTransfer.types.includes("text/plain")) event.preventDefault();
                            }}
                            onDrop={(event: DragEvent<HTMLDivElement>) => {
                                if (!props.canInteract) return;
                                event.preventDefault();
                                const rawIndex = event.dataTransfer.getData("text/plain");
                                if (!/^\d+$/.test(rawIndex)) return;
                                props.onDropCard(Number(rawIndex), slot);
                            }}
                        >
                            <div className="portau-slot-frame" aria-hidden="true">
                                <div className="portau-slot-inner"><span>{rank}</span></div>
                            </div>
                            {cell ? (
                                <div className={"portau-board-card " + (cell.owner === "you" ? "portau-board-card-you" : cell.owner === "house" ? "portau-board-card-house" : "portau-board-card-opening")} aria-hidden="true">
                                    <span className="portau-board-card-corner">{content}</span>
                                    <span className="portau-board-card-mark">{cell.kind === "joker" ? "★" : "✦"}</span>
                                    <span className="portau-board-card-corner portau-board-card-corner-bottom">{content}</span>
                                </div>
                            ) : (
                                <span className="portau-open-mark" aria-hidden="true">＋</span>
                            )}
                            <span className={"portau-board-owner " + (cell ? "portau-owner-" + cell.owner : "")} style={{ fontSize: "11px" }} aria-hidden="true">{ownerMark(cell)}</span>
                            {legalTarget ? (
                                <button
                                    type="button"
                                    className="absolute inset-0 z-20 min-h-11 min-w-[24px] cursor-pointer rounded-md border-2 border-[color:var(--wf-accent-border)] bg-transparent focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    aria-label={playAriaLabel}
                                    title={playAriaLabel}
                                    onClick={() => props.onSelectedPlay(slot)}
                                />
                            ) : (
                                <select
                                    className="portau-slot-picker"
                                    value={slotChoice(cell)}
                                    disabled={!props.canEdit}
                                    aria-label={label + "; change board setup"}
                                    onChange={(event) => props.onSlotChange(slot, event.target.value as SlotChoice)}
                                >
                                    {BOARD_CHOICES.filter(({ value }) => value === slotChoice(cell) || props.canChooseSlotChoice(slot, value)).map(({ value, label: choiceLabel }) => (
                                        <option key={value} value={value}>{choiceLabel}</option>
                                    ))}
                                </select>
                            )}
                        </div>
                    );
                })}
            </div>

            {props.canInteract && props.selectedCard ? (
                <div
                    ref={actionsRef}
                    role="region"
                    tabIndex={-1}
                    aria-label={"Legal actions for selected " + props.selectedCard}
                    className="mt-2.5 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] p-2.5 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[color:var(--wf-text-strong)]">
                            Selected: {props.selectedCard === PORTAU_JOKER ? "Joker (wild)" : props.selectedCard}
                        </span>
                        <button
                            type="button"
                            onClick={props.onCancelSelection}
                            className="min-h-11 rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-accent-soft)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            Cancel
                        </button>
                    </div>
                    {legalMoves.length === 0 && <p className="mt-2 text-xs text-[color:var(--wf-text)]">No legal placement for {props.selectedCard}.</p>}
                    {props.selectedIsFresh && <p className="mt-2 text-xs text-[color:var(--wf-text)]">Fresh draws cannot be discarded this turn.</p>}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                        {legalMoves.map((move) => {
                            const rank = PORTAU_RANKS[move.slot];
                            return (
                                <button
                                    key={rank}
                                    type="button"
                                    onClick={() => props.onSelectedPlay(move.slot)}
                                    aria-label={move.type === "steal"
                                        ? "Capture Joker at " + rank + " with " + move.card
                                        : "Play " + move.card + " on " + rank + " for +" + move.points + " points"}
                                    className="min-h-11 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-accent-soft)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    {move.type === "steal" ? "Capture Joker on " + rank : "Play on " + rank + " (+" + move.points + ")"}
                                </button>
                            );
                        })}
                        {props.canDiscardSelected && (
                            <button
                                type="button"
                                onClick={props.onDiscardSelected}
                                className="min-h-11 rounded-lg border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-danger)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                Trade {props.selectedCard} (−1 pt)
                            </button>
                        )}
                    </div>
                </div>
            ) : null}
        </section>
    );
}

function DiscardTarget(props: {
    selectedCard: PortauCard | null;
    selectedIsFresh: boolean;
    hasDiscardableCard: boolean;
    canDiscardSelected: boolean;
    score: number;
    tradesUsed: number;
    onDiscardSelected: () => void;
    onDropCard: (handIndex: number) => void;
}) {
    const { canDiscardSelected } = props;
    const blockedByScore = props.score === 0;
    return (
        <button
            type="button"
            className="portau-discard-slot min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
            disabled={!props.hasDiscardableCard}
            aria-disabled={!canDiscardSelected}
            aria-label={blockedByScore ? "At zero points, one-card trades are unavailable" : canDiscardSelected ? "Discard " + props.selectedCard + " for a replacement card, costing one point" : props.selectedIsFresh ? "This card was drawn this turn and cannot be discarded" : props.tradesUsed >= PORTAU_TRADES_PER_TURN ? "All four trades this turn have been used" : "Select a tradable card to discard it for one point"}
            onClick={() => { if (canDiscardSelected) props.onDiscardSelected(); }}
            onDragOver={(event: DragEvent<HTMLButtonElement>) => {
                if (props.hasDiscardableCard && event.dataTransfer.types.includes("text/plain")) event.preventDefault();
            }}
            onDrop={(event: DragEvent<HTMLButtonElement>) => {
                if (!props.hasDiscardableCard) return;
                event.preventDefault();
                const rawIndex = event.dataTransfer.getData("text/plain");
                if (!/^\d+$/.test(rawIndex)) return;
                props.onDropCard(Number(rawIndex));
            }}
        >
            <span className="portau-discard-icon" aria-hidden="true">⇩</span>
            <span className="portau-discard-main" style={{ fontSize: "11px" }}>{blockedByScore ? "0 points" : canDiscardSelected ? "Discard " + props.selectedCard : props.selectedIsFresh ? "Fresh · locked" : props.tradesUsed >= PORTAU_TRADES_PER_TURN ? "Trade limit" : "Discard"}</span>
            <span className="portau-discard-cost" style={{ fontSize: "11px" }}>−1 · {props.tradesUsed}/{PORTAU_TRADES_PER_TURN}</span>
        </button>
    );
}

function Recommendation(props: {
    evaluation: PortauActionEvaluation;
    evaluations: PortauActionEvaluation[];
    onApply: (action: PortauAction) => void;
    onHide: () => void;
}) {
    const percent = Math.round(props.evaluation.winProbability * 100);
    return (
        <section className="portau-recommendation" aria-labelledby="portau-recommendation-title" aria-live="polite">
            <div className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[color:var(--wf-accent-text)]">Recommended move</div>
                    <button
                        type="button"
                        className="portau-hide-move-button min-h-11 px-3 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        style={{ fontSize: "11px" }}
                        onClick={props.onHide}
                    >
                        Hide
                    </button>
                </div>
                <h2 id="portau-recommendation-title" className="mt-1 text-xl font-bold leading-tight text-[color:var(--wf-text-strong)] sm:text-2xl">{actionTitle(props.evaluation.action)}</h2>
                <p className="mt-1 text-xs text-[color:var(--wf-text)]" style={{ fontSize: "12px" }}>{actionDetail(props.evaluation.action)}</p>
            </div>
            <div
                className="portau-win-chance"
                style={{ width: "5.1rem", height: "5.1rem" }}
                role="status"
                aria-label={"Local win estimate " + percent + " percent"}
            >
                <span className="text-xl font-bold tabular-nums text-[color:var(--wf-text-strong)]" style={{ fontSize: "1.25rem" }}>{percent}%</span>
                <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[color:var(--wf-accent-text)]" style={{ fontSize: "11px", lineHeight: 1.1 }}>est. win</span>
            </div>
            <button
                type="button"
                className="portau-apply-button min-h-11 sm:col-span-2 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                style={{ fontSize: "12px" }}
                onClick={() => props.onApply(props.evaluation.action)}
            >
                {props.evaluation.action.type === "trade"
                    ? "Play recommended move · trade " + props.evaluation.action.card + " (−1 pt)"
                    : props.evaluation.action.type === "tradeAll"
                        ? "Play recommended move · trade all four"
                        : "Play recommended move · " + actionTitle(props.evaluation.action)}
            </button>
            {props.evaluations.length > 1 ? (
                <details className="portau-details sm:col-span-2" style={{ fontSize: "12px" }}>
                    <summary style={{ fontSize: "12px" }}>More options and estimate details</summary>
                    <div className="mt-2 divide-y divide-[color:var(--wf-border-subtle)]">
                        {props.evaluations.slice(1, 5).map((evaluation) => (
                            <div key={actionKey(evaluation.action)} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs">
                                <span className="min-w-0 flex-1 text-[color:var(--wf-text-strong)]">{actionTitle(evaluation.action)} <span className="text-[color:var(--wf-text-muted)]">· {actionDetail(evaluation.action)}</span></span>
                                <div className="flex shrink-0 items-center gap-2">
                                    <span className="font-semibold tabular-nums text-[color:var(--wf-text-strong)]">{Math.round(evaluation.winProbability * 100)}%</span>
                                    <button
                                        type="button"
                                        onClick={() => props.onApply(evaluation.action)}
                                        className="min-h-11 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-accent-soft)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        Play
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                    <p className="mt-2 text-[11px] leading-4 text-[color:var(--wf-text)]" style={{ fontSize: "11px" }}>{props.evaluation.samples} samples. {ESTIMATE_NOTE}</p>
                </details>
            ) : (
                <details className="portau-details sm:col-span-2" style={{ fontSize: "12px" }}>
                    <summary style={{ fontSize: "12px" }}>How the estimate works</summary>
                    <p className="mt-2 text-[11px] leading-4 text-[color:var(--wf-text)]" style={{ fontSize: "11px" }}>{props.evaluation.samples} samples. {ESTIMATE_NOTE}</p>
                </details>
            )}
        </section>
    );
}

export default function PortauSolver() {
    const [manual, setManual] = useState<PortauSession>(() => ({
        match: createPortauMatch(),
        undoStack: [],
        practiceDifficulty: "balanced",
        mixedDifficulty: false,
    }));
    const [practice, setPractice] = useState<PortauSession | null>(null);
    const [difficulty, setDifficulty] = useState<PortauDifficulty>("balanced");
    const [selectedCardIndex, setSelectedCardIndex] = useState<number | null>(null);
    const [status, setStatus] = useState("Your turn. Record the board and visible hands.");
    const [showMovePanel, setShowMovePanel] = useState(true);
    const [manualAnalysis, setManualAnalysis] = useState<{ input: PortauSolverInput } | null>(null);
    const [analysis, setAnalysis] = useState<{
        input: PortauSolverInput;
        request: typeof manualAnalysis;
        evaluations?: PortauActionEvaluation[];
        error?: string;
    } | null>(null);
    const [houseFailure, setHouseFailure] = useState<{ match: PortauMatch; difficulty: PortauDifficulty; message: string } | null>(null);
    const [trainingStats, setTrainingStats] = useState<MiniGameStatsStore>(() => loadMiniGameStats());
    const solverRef = useRef<MiniGameSolverClient>(null);
    const actionPanelRef = useRef<HTMLDivElement>(null);
    const statusRef = useRef<HTMLParagraphElement>(null);
    const selectButtonRef = useRef<HTMLButtonElement>(null);
    const focusActions = useRef(false);
    const focusStatus = useRef(false);
    const practiceMatchIdRef = useRef(0);
    const recordedPracticeMatchIdRef = useRef<number | null>(null);
    const retractableTokenRef = useRef<{ matchId: number; token: MiniGameRetractionToken } | null>(null);

    useEffect(() => {
        const solver = new MiniGameSolverClient();
        solverRef.current = solver;
        return () => {
            solverRef.current = null;
            solver.dispose();
        };
    }, []);

    const practiceMode = practice !== null;
    const activeSession = practice ?? manual;
    const { match, undoStack } = activeSession;
    const setSession = practiceMode ? setPractice : setManual;
    const { board, hands, freshCards, pendingDraws, scores, tradesUsed, turnOwner, discardedCards } = match;
    const isYourTurn = turnOwner === "you";
    const opponent = isYourTurn ? "house" : "you";
    const activeHand = hands[turnOwner];
    const activeFreshCards = freshCards[turnOwner];
    const tradeCount = tradesUsed[turnOwner];
    const activeScore = scores[turnOwner];
    const selectedCard = selectedCardIndex === null ? null : activeHand[selectedCardIndex] || null;
    const selectedIsFresh = selectedCardIndex !== null && activeFreshCards[selectedCardIndex];
    const matchComplete = board.every(Boolean);
    const hasOpeningPlacement = board.some(Boolean);
    const needsDraw = pendingDraws[turnOwner].some(Boolean);
    const canAct = !matchComplete && !needsDraw;
    const canInteract = canAct && (!practiceMode || isYourTurn);
    const turnLabel = isYourTurn ? "Your turn" : "House turn";
    const deckAvailability = useMemo(() => getPortauDeckAvailability(board, hands.you, hands.house, discardedCards), [board, hands, discardedCards]);
    const available = deckAvailability.totalAvailable;
    const canTrade = activeScore > 0 && tradeCount < PORTAU_TRADES_PER_TURN && available > 0;
    const canPlace = hasPortauPlayableCard(board, activeHand);
    const canTradeAll = canAct && available >= PORTAU_HAND_SIZE && activeHand.every(Boolean) && !canPlace;
    const canEndPracticeTurn = practiceMode && isYourTurn && canAct && tradeCount > 0 && !canPlace;
    const canDiscardSelected = canInteract && canTrade && Boolean(selectedCard) && !selectedIsFresh;
    const analysisInput = useMemo<PortauSolverInput | null>(() => {
        if (hands.you.some((card) => !card) || hands.house.some((card) => !card)) return null;
        return {
            board: isYourTurn ? board : swapBoardOwners(board),
            youHand: hands[turnOwner] as PortauCard[],
            houseHand: hands[opponent] as PortauCard[],
            youFreshCards: freshCards[turnOwner],
            youScore: scores[turnOwner],
            houseScore: scores[opponent],
            tradesUsedThisTurn: tradeCount,
            discardedCards,
        };
    }, [board, discardedCards, freshCards, hands, isYourTurn, opponent, scores, tradeCount, turnOwner]);
    const validationError = useMemo(() => {
        if (matchComplete) return "The board is full; the match has ended.";
        if (needsDraw) return "Enter the active hand’s replacement draw before playing or trading again.";
        if (!hasOpeningPlacement) return "Mark the opening card on the board to estimate moves.";
        if (!analysisInput) return "Enter both visible hands to estimate moves.";
        return validatePortauInput(analysisInput)[0] ?? null;
    }, [analysisInput, hasOpeningPlacement, matchComplete, needsDraw]);
    const request = manualAnalysis?.input === analysisInput ? manualAnalysis : null;
    const analysisActive = showMovePanel && canInteract && validationError === null && (isYourTurn || request !== null);
    const currentAnalysis = analysis?.input === analysisInput && analysis.request === request ? analysis : null;
    const evaluations = currentAnalysis?.evaluations;
    const topEvaluation = evaluations?.[0];
    const isAnalyzing = analysisActive && !currentAnalysis;
    const activeHouseFailure = houseFailure?.match === match && houseFailure.difficulty === difficulty ? houseFailure.message : null;
    const isHouseThinking = practiceMode && !isYourTurn && canAct && activeHouseFailure === null;

    useEffect(() => {
        const solver = solverRef.current;
        if (!solver || !analysisActive || !analysisInput) return;
        let current = true;
        const timeout = window.setTimeout(() => {
            void solver.analyzePortau(analysisInput).then(
                (evaluations) => {
                    if (current && evaluations !== undefined) setAnalysis({ input: analysisInput, request, evaluations });
                },
                (error: unknown) => {
                    if (current) setAnalysis({ input: analysisInput, request, error: error instanceof Error ? error.message : "Could not find a local move." });
                },
            );
        }, 100);
        return () => {
            current = false;
            window.clearTimeout(timeout);
            solver.cancel();
        };
    }, [analysisActive, analysisInput, request]);

    useEffect(() => {
        if (selectedCardIndex !== null && focusActions.current) {
            focusActions.current = false;
            actionPanelRef.current?.focus();
        }
    }, [selectedCardIndex]);

    useEffect(() => {
        if (!focusStatus.current) return;
        focusStatus.current = false;
        statusRef.current?.focus();
    }, [status]);

    const commitMatch = useCallback((next: PortauMatch, announcement: string, recordUndo = true) => {
        let history = undoStack;
        if (recordUndo) {
            history = undoStack.slice(1 - MAX_UNDO_STACK);
            history.push(match);
        }
        setSession({ ...activeSession, match: next, undoStack: history });
        setSelectedCardIndex(null);
        setStatus(announcement);
    }, [activeSession, match, setSession, undoStack]);

    function handleUndo() {
        const previous = undoStack.at(-1);
        if (!previous) return;
        if (practiceMode) {
            const matchId = practiceMatchIdRef.current;
            if (retractableTokenRef.current?.matchId === matchId) {
                const { token } = retractableTokenRef.current;
                retractableTokenRef.current = null;
                const next = updateMiniGameStats((latest) => retractPortauPracticeOutcome(latest, token));
                setTrainingStats(next);
            }
            if (recordedPracticeMatchIdRef.current === matchId) {
                recordedPracticeMatchIdRef.current = null;
            }
        }
        setSession({ ...activeSession, match: previous, undoStack: undoStack.slice(0, -1) });
        setSelectedCardIndex(null);
        setStatus(`Last action undone. ${previous.turnOwner === "you" ? "Your turn" : "House turn"}.`);
    }

    function handEditCounts(side: PortauSide, index: number): number[] {
        const current = hands[side][index];
        return deckAvailability.rawCounts.map((count, rank) => Math.max(0, count + (current && PORTAU_CARDS[rank] === current ? 1 : 0)));
    }

    function updateHandCard(side: PortauSide, index: number, card: HandSelection) {
        const current = hands[side][index];
        if (practiceMode || current === card || (card && availableCountForCard(card, deckAvailability.availableCounts) === 0)) return;
        const hand = hands[side].slice();
        hand[index] = card;
        const pending = pendingDraws[side][index];
        const isFresh = Boolean(card) && pending === "this-turn";
        let nextFreshCards = freshCards;
        if (freshCards[side][index] !== isFresh) {
            const fresh = freshCards[side].slice();
            fresh[index] = isFresh;
            nextFreshCards = { ...freshCards, [side]: fresh };
        }
        let nextPendingDraws = pendingDraws;
        if (card && pending) {
            const draws = pendingDraws[side].slice();
            draws[index] = null;
            nextPendingDraws = { ...pendingDraws, [side]: draws };
        }
        const player = side === "you" ? "Your" : "House";
        commitMatch({ ...match, hands: { ...hands, [side]: hand }, freshCards: nextFreshCards, pendingDraws: nextPendingDraws },
            `${player} card ${index + 1}: ${card || "cleared"}${isFresh ? " (fresh draw)" : ""}. ${turnLabel}.`);
    }

    function setFreshCard(side: PortauSide, index: number, fresh: boolean) {
        if (practiceMode || !hands[side][index]) return;
        const next = freshCards[side].slice();
        next[index] = fresh;
        commitMatch({ ...match, freshCards: { ...freshCards, [side]: next } },
            `${side === "you" ? "Your" : "House"} card ${index + 1} ${fresh ? "marked as a fresh draw" : "is no longer marked as a fresh draw"}.`);
    }

    const openingSlot = board.findIndex((cell) => cell?.owner === "opening");
    function canChooseSlotChoice(slot: number, choice: SlotChoice): boolean {
        const next = choiceCell(choice);
        if (!next) return true;
        if (next.owner === "opening" && openingSlot !== -1 && openingSlot !== slot) return false;
        if (next.kind === board[slot]?.kind) return true;
        const index = next.kind === "joker" ? PORTAU_CARDS.length - 1 : slot;
        return deckAvailability.availableCounts[index] > 0;
    }

    function updateBoardSlot(slot: number, choice: SlotChoice) {
        if (practiceMode || slotChoice(board[slot]) === choice || !canChooseSlotChoice(slot, choice)) return;
        const next = board.slice();
        next[slot] = choiceCell(choice);
        const label = BOARD_CHOICES.find(({ value }) => value === choice)?.label;
        commitMatch({ ...match, board: next }, `${PORTAU_RANKS[slot]} slot: ${label}. ${turnLabel}.`);
    }

    function updateCount(side: PortauSide, field: "scores" | "tradesUsed", value: number) {
        if (practiceMode) return;
        const isScore = field === "scores";
        if (!Number.isSafeInteger(value) || value < 0 || value > (isScore ? MAX_SCORE : PORTAU_TRADES_PER_TURN)) {
            setStatus(isScore ? "Enter a finite, non-negative whole-number score." : "Enter a whole number from 0 to 4 for trades used.");
            return;
        }
        if (match[field][side] === value) return;
        const label = side === "you" ? "Your" : "House";
        commitMatch({ ...match, [field]: { ...match[field], [side]: value } },
            isScore ? `${label} score set to ${value}.` : `${label} one-card trades used: ${value} of ${PORTAU_TRADES_PER_TURN}.`);
    }

    const applyAction = useCallback((action: PortauAction, preferredHandIndex?: number) => {
        if (!canAct) return;
        const actor = isYourTurn ? "You" : "House";
        const index = action.type === "tradeAll" ? -1 : preferredHandIndex ?? activeHand.findIndex((card, handIndex) =>
            card === action.card && (action.type !== "trade" || !activeFreshCards[handIndex]));
        if (action.type !== "tradeAll" && (index < 0 || activeHand[index] !== action.card)) return;

        let nextBoard = board;
        let nextDiscards = discardedCards;
        let nextScore = activeScore;
        let nextTradeCount = tradeCount;
        let draws = 0;
        let matchEnds = false;
        let message: string;
        if (action.type === "trade") {
            if (!canTrade || activeFreshCards[index]) return;
            nextDiscards = [...discardedCards, action.card];
            nextScore -= 1;
            nextTradeCount += 1;
            draws = 1;
            message = `${actor} discarded ${action.card} for a one-card trade. −1 point; ${nextTradeCount} of ${PORTAU_TRADES_PER_TURN} trades used.`;
        } else if (action.type === "tradeAll") {
            if (!canTradeAll) return;
            nextDiscards = [...discardedCards, ...activeHand as PortauCard[]];
            draws = PORTAU_HAND_SIZE;
            message = `${actor} traded all four cards for free and ended the turn.`;
        } else {
            const move = getPortauPlacement(board, action.card, action.slot);
            if (!move || move.type !== action.type) return;
            nextScore += move.points;
            if (!Number.isSafeInteger(nextScore)) {
                setStatus("The tracked score is too large to add points. Correct the score before recording this move.");
                return;
            }
            nextBoard = board.slice();
            nextBoard[move.slot] = { kind: move.card === PORTAU_JOKER ? "joker" : "rank", owner: turnOwner };
            matchEnds = nextBoard.every(Boolean);
            if (move.type === "steal") {
                message = `${actor} captured the Joker at ${PORTAU_RANKS[move.slot]}. No points awarded.`;
            } else {
                draws = !matchEnds && available > 0 ? 1 : 0;
                message = `${actor} played ${move.card} on ${PORTAU_RANKS[move.slot]} for +${move.points} points.`;
            }
        }

        const hand = activeHand.slice();
        const fresh = activeFreshCards.slice();
        if (action.type === "tradeAll") {
            hand.fill("");
            fresh.fill(false);
        } else {
            shiftHandLeft(hand, fresh, index, action.type === "steal" ? PORTAU_JOKER : "");
        }
        const thisTurn = action.type === "trade";
        let next: PortauMatch = {
            board: nextBoard,
            hands: { ...hands, [turnOwner]: hand },
            freshCards: { ...freshCards, [turnOwner]: fresh },
            pendingDraws: !practiceMode && draws > 0 ? {
                ...pendingDraws,
                [turnOwner]: Array<PendingDraw>(PORTAU_HAND_SIZE).fill(null).fill(thisTurn ? "this-turn" : "between-turns", PORTAU_HAND_SIZE - draws),
            } : pendingDraws,
            scores: nextScore === activeScore ? scores : { ...scores, [turnOwner]: nextScore },
            tradesUsed: nextTradeCount === tradeCount ? tradesUsed : { ...tradesUsed, [turnOwner]: nextTradeCount },
            turnOwner,
            discardedCards: nextDiscards,
            practiceMoves: practiceMode ? match.practiceMoves + 1 : match.practiceMoves,
        };
        if (practiceMode && draws > 0) drawPracticeCards(next, turnOwner, draws, thisTurn);
        if (!thisTurn) next = nextPortauTurn(next);
        if (!practiceMode && draws > 0) {
            message += draws === 1 ? ` Enter the replacement in ${isYourTurn ? "Your" : "House"} card 4.` : ` Enter the four replacement cards in ${isYourTurn ? "Your hand" : "the House hand"}.`;
        }
        const humanAction = !practiceMode || isYourTurn;
        focusStatus.current = humanAction;
        commitMatch(next, matchEnds ? message : `${message} ${next.turnOwner === "you" ? "Your turn" : "House turn"}.`, humanAction);
    }, [activeFreshCards, activeHand, activeScore, available, board, canAct, canTrade, canTradeAll, commitMatch,
        discardedCards, freshCards, hands, isYourTurn, match.practiceMoves, pendingDraws, practiceMode, scores, tradeCount, tradesUsed, turnOwner]);

    useEffect(() => {
        const solver = solverRef.current;
        if (!solver || !isHouseThinking) return;
        let current = true;
        const timeout = window.setTimeout(() => {
            void (async () => {
                let action: PortauAction | null;
                if (difficulty === "expert" && analysisInput && validationError === null) {
                    const results = await solver.analyzePortau(analysisInput, 60);
                    if (!current || results === undefined) return;
                    action = results[0]?.action ?? null;
                } else {
                    action = choosePracticePlacement(match, difficulty);
                    if (!action && canTradeAll) action = { type: "tradeAll", points: 0 };
                    if (!action && canTrade) {
                        const card = activeHand.find((card, index) => card && !activeFreshCards[index]);
                        if (card) action = { type: "trade", card, points: -1 };
                    }
                }
                if (action) applyAction(action);
                else setHouseFailure({ match, difficulty, message: "The local House has no modeled action. Undo, redeal practice, or return to tracking." });
            })().catch((error: unknown) => {
                if (current) setHouseFailure({ match, difficulty, message: error instanceof Error ? error.message : "The local House could not choose a move." });
            });
        }, 420);
        return () => {
            current = false;
            window.clearTimeout(timeout);
            solver.cancel();
        };
    }, [activeFreshCards, activeHand, analysisInput, applyAction, canTrade, canTradeAll, difficulty, isHouseThinking, match, validationError]);

    function playHandCardAt(index: number, slot: number) {
        if (!canInteract) return;
        const card = activeHand[index];
        const move = card && getPortauPlacement(board, card, slot);
        if (move) applyAction(move, index);
    }

    function discardHandCard(index: number) {
        const card = activeHand[index];
        if (!canInteract || !card) return;
        applyAction({ type: "trade", card, points: -1 }, index);
    }

    function cancelSelection() {
        setSelectedCardIndex(null);
        setStatus(`Card selection cleared. ${turnLabel}.`);
        selectButtonRef.current?.focus();
    }

    function selectCard(index: number, button: HTMLButtonElement) {
        const card = activeHand[index];
        if (!canInteract || !card) return;
        if (selectedCardIndex === index) {
            cancelSelection();
            return;
        }
        selectButtonRef.current = button;
        focusActions.current = true;
        setSelectedCardIndex(index);
        setStatus(`Selected ${card}. Choose a legal placement or available trade.`);
    }

    function handleCardDragStart(index: number, event: DragEvent<HTMLDivElement>) {
        if (!canInteract || !activeHand[index]) {
            event.preventDefault();
            return;
        }
        event.dataTransfer.setData("text/plain", String(index));
        event.dataTransfer.effectAllowed = "move";
        setSelectedCardIndex(index);
        setStatus(`Selected ${activeHand[index]}. Choose a legal placement or available trade.`);
    }

    function toggleTurn() {
        if (matchComplete || practiceMode) return;
        const next = nextPortauTurn(match);
        commitMatch(next, `${next.turnOwner === "you" ? "Your turn" : "House turn"} is set for tracking.`);
    }

    function randomPracticeStart() {
        practiceMatchIdRef.current += 1;
        retractableTokenRef.current = null;
        const pool = PORTAU_CARDS.flatMap((card) => Array<PortauCard>(4).fill(card));
        const pull = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        const opening = pull();
        const next = createPortauMatch();
        const openingSlot = opening === PORTAU_JOKER ? Math.floor(Math.random() * PORTAU_RANKS.length) : PORTAU_RANKS.indexOf(opening);
        next.board[openingSlot] = { kind: opening === PORTAU_JOKER ? "joker" : "rank", owner: "opening" };
        next.hands.you = Array.from({ length: PORTAU_HAND_SIZE }, pull);
        next.hands.house = Array.from({ length: PORTAU_HAND_SIZE }, pull);
        next.turnOwner = Math.random() < 0.5 ? "you" : "house";
        setPractice({
            match: next,
            undoStack: [],
            practiceDifficulty: difficulty,
            mixedDifficulty: false,
        });
        setSelectedCardIndex(null);
        setStatus(`Random practice started. ${next.turnOwner === "you" ? "Your turn" : "House turn"}.`);
    }

    function handleLoadDrill(scenarioId: string) {
        const scenario = PORTAU_PRACTICE_SCENARIOS.find((entry) => entry.id === scenarioId);
        if (!scenario) return;
        practiceMatchIdRef.current += 1;
        retractableTokenRef.current = null;
        const next: PortauMatch = {
            board: scenario.input.board.map((cell) => (cell ? { ...cell } : null)),
            hands: {
                you: [...scenario.input.youHand],
                house: [...scenario.input.houseHand],
            },
            freshCards: {
                you: [...scenario.input.youFreshCards],
                house: Array<boolean>(PORTAU_HAND_SIZE).fill(false),
            },
            pendingDraws: {
                you: Array<PendingDraw>(PORTAU_HAND_SIZE).fill(null),
                house: Array<PendingDraw>(PORTAU_HAND_SIZE).fill(null),
            },
            scores: {
                you: scenario.input.youScore,
                house: scenario.input.houseScore,
            },
            tradesUsed: {
                you: scenario.input.tradesUsedThisTurn,
                house: 0,
            },
            turnOwner: "you",
            discardedCards: [...(scenario.input.discardedCards ?? [])],
            practiceMoves: 0,
        };
        setDifficulty(scenario.difficulty);
        setPractice({
            match: next,
            undoStack: [],
            practiceDifficulty: scenario.difficulty,
            mixedDifficulty: false,
        });
        setSelectedCardIndex(null);
        setShowMovePanel(true);
        setStatus(`Drill loaded: ${scenario.title}. ${scenario.objective}`);
    }

    function handleResetTrainingStats(scope: MiniGameId | "all") {
        if (scope === "all" || scope === "portau") {
            retractableTokenRef.current = null;
        }
        const next = updateMiniGameStats((latest) => resetMiniGameStats(latest, scope === "all" ? undefined : scope));
        setTrainingStats(next);
    }

    useEffect(() => {
        function handleStorage(event: StorageEvent) {
            if (event.key !== null && event.key !== MINI_GAME_TRAINING_STORAGE_KEY) return;
            const latest = loadMiniGameStats();
            setTrainingStats(latest);
            if (latest.portau.overall.played === 0) {
                retractableTokenRef.current = null;
            }
        }
        window.addEventListener("storage", handleStorage);
        return () => window.removeEventListener("storage", handleStorage);
    }, []);

    useEffect(() => {
        if (!practice || !matchComplete) return;
        const matchId = practiceMatchIdRef.current;
        if (recordedPracticeMatchIdRef.current === matchId) return;
        recordedPracticeMatchIdRef.current = matchId;
        const outcome = scores.you > scores.house ? "win" : scores.you < scores.house ? "loss" : "draw";
        let token: MiniGameRetractionToken | null = null;
        const next = updateMiniGameStats((latest) => {
            const recorded = recordPortauPracticeOutcomeWithToken(latest, {
                outcome,
                difficulty: practice.practiceDifficulty,
                mixedDifficulty: practice.mixedDifficulty,
                moves: match.practiceMoves,
            });
            token = recorded.token;
            return recorded.store;
        });
        if (token) {
            retractableTokenRef.current = { matchId, token };
        }
        setTrainingStats(next);
    }, [match.practiceMoves, matchComplete, practice, scores.house, scores.you]);

    function trackMatch() {
        setPractice(null);
        setSelectedCardIndex(null);
        setStatus(`Tracked match restored. ${manual.match.turnOwner === "you" ? "Your turn" : "House turn"}.`);
    }

    function handleReset() {
        if (practiceMode) {
            trackMatch();
            return;
        }
        setManual({
            match: createPortauMatch(),
            undoStack: [],
            practiceDifficulty: "balanced",
            mixedDifficulty: false,
        });
        setSelectedCardIndex(null);
        setStatus("Tracked match cleared. Your turn.");
    }

    const terminalStatus = matchComplete ? scores.you === scores.house ? `Board full. Scores tied at ${scores.you}.`
        : `Board full. ${scores.you > scores.house ? "You win" : "House wins"}. Your score: ${scores.you}; House score: ${scores.house}.` : "";
    const movePanelMessage = currentAnalysis?.error ?? (isAnalyzing ? "Finding a local move…" : evaluations?.length === 0
        ? "No modeled move found." : validationError ?? (isYourTurn ? "Find a local move" : practiceMode ? "Local House turn" : "House turn. Record the House move or find a local recommendation."));

    function renderSeat(side: PortauSide) {
        return <SeatRow
            side={side}
            score={scores[side]}
            onScoreChange={(value) => updateCount(side, "scores", value)}
            cards={hands[side]}
            availableCountsBySlot={hands[side].map((_, index) => handEditCounts(side, index))}
            freshCards={freshCards[side]}
            selectedCardIndex={side === turnOwner ? selectedCardIndex : null}
            canInteract={canInteract && side === turnOwner}
            canEdit={!practiceMode}
            onSelectCard={selectCard}
            onCardChange={(index, card) => updateHandCard(side, index, card)}
            onPlayCard={(index) => {
                const card = activeHand[index];
                if (card && card !== PORTAU_JOKER) playHandCardAt(index, PORTAU_RANKS.indexOf(card));
            }}
            onDragCard={handleCardDragStart}
            onDragEnd={() => setSelectedCardIndex(null)}
            onFreshChange={(index, fresh) => setFreshCard(side, index, fresh)}
        />;
    }

    return (
        <div className="portau-page wf-preserve-dark space-y-2 pb-2" style={PORTAU_SURFACE_TOKENS}>
            <header className="portau-hero" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.6rem", padding: "0.65rem 0.85rem" }}>
                <button
                    type="button"
                    className={(isYourTurn ? "portau-turn-toggle" : "portau-turn-toggle is-house") + " min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"}
                    style={{ fontSize: "11px", padding: "0.45rem 0.75rem" }}
                    aria-pressed={!isYourTurn}
                    title={isYourTurn ? "Switch to the House turn" : "Switch to your turn"}
                    disabled={matchComplete || practiceMode}
                    onClick={toggleTurn}
                >
                    {matchComplete ? "MATCH DONE" : isYourTurn ? "YOUR TURN" : isHouseThinking ? "HOUSE…" : "HOUSE TURN"}
                </button>
                <div className="order-first w-full basis-full text-center sm:order-none sm:w-auto sm:min-w-[12rem] sm:basis-auto sm:flex-1">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[color:var(--wf-accent-text)]">✦ &nbsp; Mini Games &nbsp; ✦</div>
                    <h1 className="mt-0.5 text-xl font-bold leading-tight text-[color:var(--wf-text-strong)]">Portau Solver</h1>
                    <p ref={statusRef} tabIndex={-1} role="status" className="mt-0.5 rounded text-xs font-medium text-[color:var(--wf-text)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]">
                        {status} {terminalStatus || activeHouseFailure || (isHouseThinking ? "Local House is thinking…" : "")}
                    </p>
                    {practiceMode ? (
                        <label className="portau-difficulty-control mt-1" style={{ fontSize: "11px" }}>
                            <span>Local CPU</span>
                            <select
                                className="portau-difficulty-select min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                style={{ fontSize: "12px", maxWidth: "7rem", padding: "0.2rem 0.6rem" }}
                                aria-label="House difficulty"
                                value={difficulty}
                                onChange={(event) => {
                                    const next = event.target.value as PortauDifficulty;
                                    setDifficulty(next);
                                    setPractice((current) => {
                                        if (!current) return current;
                                        if (current.match.practiceMoves === 0) {
                                            return { ...current, practiceDifficulty: next, mixedDifficulty: false };
                                        }
                                        if (next !== current.practiceDifficulty) {
                                            return { ...current, mixedDifficulty: true };
                                        }
                                        return current;
                                    });
                                    setStatus(`Local House difficulty: ${next}. ${turnLabel}.`);
                                }}
                            >
                                <option value="easy">Easy</option>
                                <option value="balanced">Balanced</option>
                                <option value="expert">Expert</option>
                            </select>
                        </label>
                    ) : null}
                </div>
                <div className="portau-hero-actions ml-auto flex-wrap sm:ml-0" style={{ gap: "0.4rem" }}>
                    <button
                        type="button"
                        className="portau-random-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        style={{ fontSize: "12px", padding: "0.45rem 0.75rem" }}
                        title="Deal a random local practice match"
                        onClick={randomPracticeStart}
                    >
                        Random
                    </button>
                    {practiceMode && (
                        <button type="button" className="portau-reset min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]" onClick={trackMatch}>
                            Track a match
                        </button>
                    )}
                    <button
                        type="button"
                        className="portau-reset min-h-11 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        style={{ fontSize: "12px", padding: "0.45rem 0.75rem" }}
                        disabled={undoStack.length === 0}
                        onClick={handleUndo}
                    >
                        Undo
                    </button>
                    <button
                        type="button"
                        className="portau-reset min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        style={{ fontSize: "12px", padding: "0.45rem 0.75rem" }}
                        title={practiceMode ? "Exit practice and restore your tracked match" : "Clear the tracked match"}
                        onClick={handleReset}
                    >
                        Reset
                    </button>
                </div>
            </header>

            <div className="portau-match space-y-2">
                {renderSeat("house")}
                <BoardTrack
                    board={board}
                    onSlotChange={updateBoardSlot}
                    selectedCard={canInteract ? selectedCard : null}
                    selectedIsFresh={selectedIsFresh}
                    canDiscardSelected={canDiscardSelected}
                    canInteract={canInteract}
                    canEdit={!practiceMode}
                    actionsRef={actionPanelRef}
                    canChooseSlotChoice={canChooseSlotChoice}
                    availability={deckAvailability}
                    onSelectedPlay={(slot) => { if (selectedCardIndex !== null) playHandCardAt(selectedCardIndex, slot); }}
                    onDiscardSelected={() => { if (selectedCardIndex !== null) discardHandCard(selectedCardIndex); }}
                    onCancelSelection={cancelSelection}
                    onDropCard={playHandCardAt}
                />
                {renderSeat("you")}

                <div className="portau-turn-controls">
                    <DiscardTarget
                        selectedCard={selectedCard}
                        selectedIsFresh={selectedIsFresh}
                        canDiscardSelected={canDiscardSelected}
                        hasDiscardableCard={canInteract && canTrade && activeHand.some((card, index) => Boolean(card) && !activeFreshCards[index])}
                        score={activeScore}
                        tradesUsed={tradeCount}
                        onDiscardSelected={() => { if (selectedCardIndex !== null) discardHandCard(selectedCardIndex); }}
                        onDropCard={discardHandCard}
                    />
                    <label className="portau-trades-control" style={{ fontSize: "11px" }}>
                        <span>Trades</span>
                        <span className="flex items-center gap-1" style={{ fontSize: "12px" }}>
                            <input
                                className="portau-trades-input min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                style={{ fontSize: "12px", width: "2rem" }}
                                type="number"
                                min={0}
                                max={PORTAU_TRADES_PER_TURN}
                                step={1}
                                value={tradeCount}
                                aria-label="One-card trades already used this turn"
                                disabled={practiceMode || matchComplete}
                                onChange={(event) => updateCount(turnOwner, "tradesUsed", event.currentTarget.validity.badInput ? NaN : Number(event.currentTarget.value))}
                            />
                            <span>/{PORTAU_TRADES_PER_TURN}</span>
                        </span>
                    </label>
                    <div className="portau-find-controls">
                        <button
                            type="button"
                            onClick={() => {
                                if (!analysisInput) return;
                                setShowMovePanel(true);
                                setManualAnalysis({ input: analysisInput });
                            }}
                            disabled={validationError !== null || isAnalyzing || !canInteract}
                            className="portau-find-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            style={{ fontSize: "12px" }}
                        >
                            {isHouseThinking ? "House thinking…" : isAnalyzing ? "Finding…" : topEvaluation && showMovePanel ? "Refresh move" : "Find move"}
                        </button>
                        <button
                            type="button"
                            className="portau-panel-toggle min-h-11 px-2.5 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            style={{ fontSize: "11px" }}
                            aria-label={showMovePanel ? "Hide Find Move panel" : "Show Find Move panel"}
                            aria-expanded={showMovePanel}
                            onClick={() => setShowMovePanel((visible) => !visible)}
                        >
                            {showMovePanel ? "Hide" : "Show"}
                        </button>
                    </div>
                    {canEndPracticeTurn && (
                        <button
                            type="button"
                            className="portau-full-trade-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => {
                                focusStatus.current = true;
                                commitMatch(nextPortauTurn(match), "You ended your turn with no legal placement. Local House turn.");
                            }}
                        >
                            End turn
                        </button>
                    )}
                    {canInteract && canTradeAll ? (
                        <button
                            type="button"
                            className="portau-full-trade-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            style={{ fontSize: "12px" }}
                            onClick={() => applyAction({ type: "tradeAll", points: 0 })}
                        >
                            Trade all four · free · end turn
                        </button>
                    ) : null}
                </div>

                {deckAvailability.overages.length > 0 && (
                    <p className="portau-deck-warning" style={{ fontSize: "11px" }}>
                        Visible cards and recorded discards exceed the deck: {deckAvailability.overages.map(({ card, copies }) => card + " +" + copies).join(", ")}. Extra copies are ignored in unseen draws.
                    </p>
                )}
                {needsDraw && <p className="px-1 text-xs text-[color:var(--wf-warning)]">{validationError}</p>}
                {showMovePanel && (topEvaluation && evaluations ? (
                    <Recommendation evaluation={topEvaluation} evaluations={evaluations} onApply={(action) => applyAction(action)} onHide={() => setShowMovePanel(false)} />
                ) : (
                    <section className="portau-recommendation portau-recommendation-empty" aria-live="polite">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[color:var(--wf-accent-text)]">Find Move</div>
                                <h2 className="mt-1 text-sm font-semibold leading-tight text-[color:var(--wf-text-strong)]">{movePanelMessage}</h2>
                                <p className="mt-1 text-xs text-[color:var(--wf-text)]" style={{ fontSize: "12px" }}>{ESTIMATE_NOTE}</p>
                            </div>
                            <button
                                type="button"
                                className="portau-hide-move-button min-h-11 px-3 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                style={{ fontSize: "11px" }}
                                onClick={() => setShowMovePanel(false)}
                            >
                                Hide
                            </button>
                        </div>
                    </section>
                ))}

                <MiniGameTrainingDrawer
                    game="portau"
                    stats={trainingStats}
                    lessons={PORTAU_TRAINING_LESSONS}
                    drills={PORTAU_DRILL_SUMMARIES}
                    onLoadDrill={handleLoadDrill}
                    onResetStats={handleResetTrainingStats}
                />
            </div>
        </div>
    );
}
