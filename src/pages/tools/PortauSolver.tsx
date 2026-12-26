import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from "react";
import "./miniGames.css";
import {
    analyzePortauMoves,
    getPortauDeckAvailability,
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
    type PortauSide,
    type PortauSolverInput,
} from "../../domain/logic/portauSolver";

type SlotChoice = "open" | "opening-rank" | "you-rank" | "house-rank" | "opening-joker" | "you-joker" | "house-joker";
type HandSelection = PortauCard | "";
type PortauDifficulty = "easy" | "balanced" | "expert";

interface PortauSnapshot {
    board: Array<PortauBoardCell | null>;
    youHand: HandSelection[];
    houseHand: HandSelection[];
    youFreshCards: boolean[];
    houseFreshCards: boolean[];
    youScore: string;
    houseScore: string;
    tradesUsed: Record<PortauSide, string>;
    turnOwner: PortauSide;
    practiceMode: boolean;
    lastHouseAction: string;
    matchComplete: boolean;
}

const MAX_UNDO_STACK = 40;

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
    "--wf-surface-soft": "rgba(255, 255, 255, 0.06)",
    "--wf-border-subtle": "rgba(167, 208, 229, 0.22)",
    "--wf-border-strong": "rgba(126, 219, 255, 0.42)",
    "--wf-focus-ring": "#8de9ff",
} as CSSProperties;

function shiftHandLeft(
    hand: HandSelection[],
    fresh: boolean[],
    index: number,
    replacement: HandSelection = "",
    replacementIsFresh = false,
): void {
    hand.splice(index, 1);
    hand.push(replacement);
    fresh.splice(index, 1);
    fresh.push(replacementIsFresh);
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

function moveFromHand(board: Array<PortauBoardCell | null>, card: PortauCard, slot: number): PortauAction | null {
    const cell = board[slot];
    if (card === PORTAU_JOKER) {
        return cell ? null : { type: "play", card, slot, points: scorePortauSlot(board, slot) };
    }
    if (PORTAU_RANKS.indexOf(card as (typeof PORTAU_RANKS)[number]) !== slot) return null;
    if (!cell) return { type: "play", card, slot, points: scorePortauSlot(board, slot) };
    if (cell.kind === "joker") return { type: "steal", card: card as (typeof PORTAU_RANKS)[number], slot, points: 0 };
    return null;
}

function hasPlayableCard(board: Array<PortauBoardCell | null>, hand: HandSelection[]): boolean {
    return hand.some((card) => card && PORTAU_RANKS.some((_, slot) => moveFromHand(board, card, slot) !== null));
}

function swapBoardOwners(board: Array<PortauBoardCell | null>): Array<PortauBoardCell | null> {
    return board.map((cell) => cell ? { ...cell, owner: cell.owner === "you" ? "house" : cell.owner === "house" ? "you" : "opening" } : null);
}

function availableCountForCard(card: PortauCard, counts: number[]): number {
    return counts[PORTAU_CARDS.indexOf(card)];
}

function drawFromVisiblePool(
    board: Array<PortauBoardCell | null>,
    youHand: HandSelection[],
    houseHand: HandSelection[],
): PortauCard | null {
    const counts = getPortauDeckAvailability(board, youHand, houseHand).availableCounts;
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (total === 0) return null;
    let target = Math.floor(Math.random() * total);
    for (let index = 0; index < counts.length; index += 1) {
        target -= counts[index];
        if (target < 0) return PORTAU_CARDS[index];
    }
    return null;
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
): Array<{ slot: number; rank: (typeof PORTAU_RANKS)[number]; move: Extract<PortauAction, { type: "play" | "steal" }> }> {
    if (!card) return [];
    const results: Array<{ slot: number; rank: (typeof PORTAU_RANKS)[number]; move: Extract<PortauAction, { type: "play" | "steal" }> }> = [];
    for (let slot = 0; slot < PORTAU_RANKS.length; slot += 1) {
        const move = moveFromHand(board, card, slot);
        if (move && (move.type === "play" || move.type === "steal")) {
            results.push({ slot, rank: PORTAU_RANKS[slot], move });
        }
    }
    return results;
}

function CardPicker(props: {
    side: "you" | "house";
    index: number;
    value: HandSelection;
    selected: boolean;
    canSelect: boolean;
    availableCounts: number[];
    onChange: (card: HandSelection) => void;
    onSelect: () => void;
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
                            onClick={props.onSelect}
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
            {props.onFreshChange && (props.value || props.fresh) ? (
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
    score: string;
    onChange: (value: string) => void;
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
                        className="portau-score-input focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        type="number"
                        step="1"
                        value={props.score}
                        aria-label={isYou ? "Your score" : "House score"}
                        onChange={(event) => props.onChange(event.target.value)}
                    />
                    <span className="text-[11px] uppercase tracking-wider text-[color:var(--wf-text-muted)]">pts</span>
                </label>
            </div>
        </div>
    );
}

function SeatRow(props: {
    side: "you" | "house";
    score: string;
    onScoreChange: (value: string) => void;
    cards: HandSelection[];
    freshCards?: boolean[];
    selectedCardIndex: number | null;
    canInteract: boolean;
    availableCountsBySlot: number[][];
    onCardChange: (index: number, card: HandSelection) => void;
    onSelectCard: (index: number) => void;
    onPlayCard: (index: number) => void;
    onDragCard: (index: number, event: DragEvent<HTMLDivElement>) => void;
    onDragEnd: () => void;
    onFreshChange?: (index: number, fresh: boolean) => void;
}) {
    const isYou = props.side === "you";
    return (
        <section className={isYou ? "portau-seat-row portau-seat-row-you" : "portau-seat-row portau-seat-row-house"} aria-label={isYou ? "Your hand and score" : "House hand and score"}>
            <ScoreControl side={props.side} score={props.score} onChange={props.onScoreChange} />
            <div className="portau-hand-grid min-w-0">
                {props.cards.map((card, index) => (
                    <CardPicker
                        key={props.side + "-card-" + index}
                        side={props.side}
                        index={index}
                        value={card}
                        selected={props.selectedCardIndex === index}
                        canSelect={props.canInteract && Boolean(card)}
                        canDrag={props.canInteract}
                        availableCounts={props.availableCountsBySlot[index] ?? []}
                        fresh={props.freshCards?.[index]}
                        onChange={(value) => props.onCardChange(index, value)}
                        onSelect={() => props.onSelectCard(index)}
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

function BoardTrack(props: {
    board: Array<PortauBoardCell | null>;
    onSlotChange: (slot: number, value: SlotChoice) => void;
    selectedCard: PortauCard | null;
    selectedIsFresh: boolean;
    canDiscardSelected: boolean;
    canInteract: boolean;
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
                    <p className="mt-0.5 text-[11px] text-[color:var(--wf-text-muted)]">Select a card, then activate a legal rank button · S start · Y you · H House</p>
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
                    const legalMove = props.canInteract && props.selectedCard ? moveFromHand(props.board, props.selectedCard, slot) : null;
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
                                    className="absolute inset-0 z-20 min-w-[24px] cursor-pointer rounded-md border-2 border-[color:var(--wf-accent-border)] bg-transparent focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    aria-label={playAriaLabel}
                                    title={playAriaLabel}
                                    onClick={() => props.onSelectedPlay(slot)}
                                />
                            ) : (
                                <select
                                    className="portau-slot-picker"
                                    value={slotChoice(cell)}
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
                    role="region"
                    aria-label={"Legal actions for selected " + props.selectedCard}
                    className="mt-2.5 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] p-2.5"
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
                    {legalMoves.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {legalMoves.map(({ slot, rank, move }) => (
                                <button
                                    key={rank}
                                    type="button"
                                    onClick={() => props.onSelectedPlay(slot)}
                                    aria-label={
                                        move.type === "steal"
                                            ? "Capture Joker at " + rank + " with " + props.selectedCard
                                            : "Play " + props.selectedCard + " on " + rank + " for +" + move.points + " points"
                                    }
                                    className="min-h-11 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-accent-soft)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    {move.type === "steal"
                                        ? "Capture Joker on " + rank
                                        : "Play on " + rank + " (+" + move.points + ")"}
                                </button>
                            ))}
                            {props.canDiscardSelected ? (
                                <button
                                    type="button"
                                    onClick={props.onDiscardSelected}
                                    className="min-h-11 rounded-lg border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-danger)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    Trade {props.selectedCard} (−1 pt)
                                </button>
                            ) : null}
                        </div>
                    ) : (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[color:var(--wf-text)]">
                            <span>
                                No open legal rank for {props.selectedCard}.{" "}
                                {props.selectedIsFresh ? "Fresh draws cannot be traded this turn." : "Trade it or choose another card."}
                            </span>
                            {props.canDiscardSelected ? (
                                <button
                                    type="button"
                                    onClick={props.onDiscardSelected}
                                    className="min-h-11 rounded-lg border border-[color:var(--wf-danger)]/50 bg-[color:var(--wf-danger-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-danger)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    Trade {props.selectedCard} (−1 pt)
                                </button>
                            ) : null}
                        </div>
                    )}
                </div>
            ) : null}
        </section>
    );
}

function DiscardTarget(props: {
    selectedCard: PortauCard | null;
    selectedIsFresh: boolean;
    hasDiscardableCard: boolean;
    hasPlayableCard: boolean;
    score: number;
    tradesUsed: number;
    onDiscardSelected: () => void;
    onDropCard: (handIndex: number) => void;
}) {
    const canDiscardSelected = props.score > 0 && Boolean(props.selectedCard) && !props.selectedIsFresh && props.tradesUsed < PORTAU_TRADES_PER_TURN;
    const blockedByScore = props.score <= 0;
    return (
        <button
            type="button"
            className="portau-discard-slot min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
            disabled={!props.hasDiscardableCard}
            aria-label={blockedByScore ? "At zero points, one-card trades are unavailable" : canDiscardSelected ? "Discard " + props.selectedCard + " for a replacement card, costing one point" : props.selectedIsFresh ? "This card was drawn this turn and cannot be discarded" : props.tradesUsed >= PORTAU_TRADES_PER_TURN ? "All four trades this turn have been used" : "Select or drop a tradable card here to discard it for one point"}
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
            <span className="portau-discard-main" style={{ fontSize: "11px" }}>{blockedByScore ? (props.hasPlayableCard ? "0 points · play" : "0 points · trade all") : canDiscardSelected ? "Trade " + props.selectedCard : props.selectedIsFresh ? "Fresh · locked" : props.tradesUsed >= PORTAU_TRADES_PER_TURN ? "Trade limit" : "Discard"}</span>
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
                aria-label={"Estimated win chance " + percent + " percent"}
            >
                <span className="text-xl font-bold tabular-nums text-[color:var(--wf-text-strong)]" style={{ fontSize: "1.25rem" }}>{percent}%</span>
                <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[color:var(--wf-accent-text)]" style={{ fontSize: "11px", lineHeight: 1.1 }}>win</span>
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
                                        className="min-h-9 rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1 text-[11px] font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-accent-soft)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        Play
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                    <p className="mt-2 text-[11px] leading-4 text-[color:var(--wf-text)]" style={{ fontSize: "11px" }}>{props.evaluation.samples} simulated continuations; House play is approximated.</p>
                </details>
            ) : (
                <details className="portau-details sm:col-span-2" style={{ fontSize: "12px" }}>
                    <summary style={{ fontSize: "12px" }}>How the estimate works</summary>
                    <p className="mt-2 text-[11px] leading-4 text-[color:var(--wf-text)]" style={{ fontSize: "11px" }}>{props.evaluation.samples} simulated continuations; House play is approximated.</p>
                </details>
            )}
        </section>
    );
}

export default function PortauSolver() {
    const [board, setBoard] = useState<Array<PortauBoardCell | null>>(() => Array(PORTAU_RANKS.length).fill(null));
    const [youHand, setYouHand] = useState<HandSelection[]>(() => Array(PORTAU_HAND_SIZE).fill(""));
    const [houseHand, setHouseHand] = useState<HandSelection[]>(() => Array(PORTAU_HAND_SIZE).fill(""));
    const [youFreshCards, setYouFreshCards] = useState<boolean[]>(() => Array(PORTAU_HAND_SIZE).fill(false));
    const [houseFreshCards, setHouseFreshCards] = useState<boolean[]>(() => Array(PORTAU_HAND_SIZE).fill(false));
    const [youScore, setYouScore] = useState("0");
    const [houseScore, setHouseScore] = useState("0");
    const [tradesUsed, setTradesUsed] = useState<Record<PortauSide, string>>({ you: "0", house: "0" });
    const [evaluations, setEvaluations] = useState<PortauActionEvaluation[] | null>(null);
    const [showMovePanel, setShowMovePanel] = useState(true);
    const [movePanelMessage, setMovePanelMessage] = useState("");
    const [selectedCardIndex, setSelectedCardIndex] = useState<number | null>(null);
    const [turnOwner, setTurnOwner] = useState<PortauSide>("you");
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [isHouseThinking, setIsHouseThinking] = useState(false);
    const [practiceMode, setPracticeMode] = useState(false);
    const [difficulty, setDifficulty] = useState<PortauDifficulty>("balanced");
    const [lastHouseAction, setLastHouseAction] = useState("");
    const [matchComplete, setMatchComplete] = useState(false);
    const [analyzeError, setAnalyzeError] = useState("");
    const [undoStack, setUndoStack] = useState<PortauSnapshot[]>([]);

    const isYourTurn = turnOwner === "you";
    const activeHand = turnOwner === "you" ? youHand : houseHand;
    const activeFreshCards = turnOwner === "you" ? youFreshCards : houseFreshCards;
    const activeTradesUsed = Number(tradesUsed[turnOwner]);
    const activeScore = Number(turnOwner === "you" ? youScore : houseScore);
    const selectedCard = selectedCardIndex === null ? null : activeHand[selectedCardIndex] || null;
    const selectedIsFresh = selectedCardIndex === null ? false : activeFreshCards[selectedCardIndex] ?? false;
    const analysisRunIdRef = useRef(0);
    const deckAvailability = useMemo(() => getPortauDeckAvailability(board, youHand, houseHand), [board, youHand, houseHand]);

    const tradesUsedForTurn = tradesUsed[turnOwner];
    const analysisInput = useMemo<PortauSolverInput | null>(() => {
        const hand = turnOwner === "you" ? youHand : houseHand;
        const opponentHand = turnOwner === "you" ? houseHand : youHand;
        if (hand.some((card) => !card) || opponentHand.some((card) => !card)) return null;
        const fresh = turnOwner === "you" ? youFreshCards : houseFreshCards;
        const sideScore = Number(turnOwner === "you" ? youScore : houseScore);
        const opponentScore = Number(turnOwner === "you" ? houseScore : youScore);
        return {
            board: turnOwner === "you" ? board : swapBoardOwners(board),
            youHand: hand as PortauCard[],
            houseHand: opponentHand as PortauCard[],
            youFreshCards: fresh,
            youScore: sideScore,
            houseScore: opponentScore,
            tradesUsedThisTurn: Number(tradesUsedForTurn),
        };
    }, [turnOwner, youHand, houseHand, youFreshCards, houseFreshCards, youScore, houseScore, board, tradesUsedForTurn]);

    const validationErrors = useMemo(() => {
        const current = turnOwner === "you" ? youHand : houseHand;
        const missing = current.filter((card) => !card).length;
        if (missing === PORTAU_HAND_SIZE) return ["Enter the active hand's four cards to find a move."];
        if (missing > 0) return ["Enter the replacement card in the active hand's empty slot."];
        if (!analysisInput) return ["Both visible hands need four cards to find a move."];
        if (matchComplete) return ["The board is full; the match has ended."];
        return validatePortauInput(analysisInput);
    }, [analysisInput, turnOwner, youHand, houseHand, matchComplete]);
    const firstValidationError = validationErrors[0] ?? null;
    const topEvaluation = evaluations?.[0] ?? null;
    const isReady = validationErrors.length === 0 && !matchComplete;
    const tradeCount = activeTradesUsed;
    const canInteract = !matchComplete && !isHouseThinking && (!practiceMode || isYourTurn);
    const hasDiscardableCard = activeScore > 0 && tradeCount < PORTAU_TRADES_PER_TURN &&
        activeHand.some((card, index) => Boolean(card) && !activeFreshCards[index]);
    const canTradeAll = !matchComplete && (!practiceMode || isYourTurn) && activeHand.every(Boolean) &&
        !hasPlayableCard(board, activeHand) && board.some((cell) => !cell);

    const clearAnalysis = useCallback((message = "Position changed. Find a fresh move when ready.") => {
        analysisRunIdRef.current += 1;
        setIsAnalyzing(false);
        setEvaluations(null);
        setAnalyzeError("");
        setMovePanelMessage(message);
    }, []);

    const captureSnapshot = useCallback((): PortauSnapshot => ({
        board: board.map((cell) => (cell ? { ...cell } : null)),
        youHand: [...youHand],
        houseHand: [...houseHand],
        youFreshCards: [...youFreshCards],
        houseFreshCards: [...houseFreshCards],
        youScore,
        houseScore,
        tradesUsed: { ...tradesUsed },
        turnOwner,
        practiceMode,
        lastHouseAction,
        matchComplete,
    }), [
        board, houseFreshCards, houseHand, houseScore, lastHouseAction, matchComplete,
        practiceMode, tradesUsed, turnOwner, youFreshCards, youHand, youScore,
    ]);

    const pushUndoSnapshot = useCallback(() => {
        const snapshot = captureSnapshot();
        setUndoStack((previous) => {
            const next = [...previous, snapshot];
            return next.length > MAX_UNDO_STACK ? next.slice(next.length - MAX_UNDO_STACK) : next;
        });
    }, [captureSnapshot]);

    function handleUndo() {
        const snapshot = undoStack[undoStack.length - 1];
        if (!snapshot) return;
        setBoard(snapshot.board);
        setYouHand(snapshot.youHand);
        setHouseHand(snapshot.houseHand);
        setYouFreshCards(snapshot.youFreshCards);
        setHouseFreshCards(snapshot.houseFreshCards);
        setYouScore(snapshot.youScore);
        setHouseScore(snapshot.houseScore);
        setTradesUsed(snapshot.tradesUsed);
        setTurnOwner(snapshot.turnOwner);
        setPracticeMode(snapshot.practiceMode);
        setLastHouseAction(snapshot.lastHouseAction);
        setMatchComplete(snapshot.matchComplete);
        setSelectedCardIndex(null);
        setIsHouseThinking(false);
        setUndoStack((previous) => previous.slice(0, -1));
        clearAnalysis("Last action undone.");
    }

    function updateHandCard(side: PortauSide, index: number, card: HandSelection) {
        pushUndoSnapshot();
        setPracticeMode(false);
        const current = side === "you" ? youHand : houseHand;
        const setter = side === "you" ? setYouHand : setHouseHand;
        setter((previous) => previous.map((value, cardIndex) => cardIndex === index ? card : value));
        if (current[index]) {
            const freshSetter = side === "you" ? setYouFreshCards : setHouseFreshCards;
            freshSetter((previous) => previous.map((fresh, cardIndex) => cardIndex === index ? false : fresh));
        }
        setSelectedCardIndex((previous) => previous === index ? null : previous);
        clearAnalysis();
    }

    function updateBoardSlot(slot: number, choice: SlotChoice) {
        pushUndoSnapshot();
        setPracticeMode(false);
        setBoard((previous) => previous.map((cell, index) => index === slot ? choiceCell(choice) : cell));
        clearAnalysis();
    }

    function handEditCounts(side: PortauSide, index: number): number[] {
        const card = (side === "you" ? youHand : houseHand)[index];
        const counts = [...deckAvailability.rawCounts];
        if (card) counts[PORTAU_CARDS.indexOf(card)] += 1;
        return counts.map((count) => Math.max(0, count));
    }

    function canChooseSlotChoice(slot: number, choice: SlotChoice): boolean {
        if (choice === "open") return true;
        const current = board[slot];
        const next = choiceCell(choice);
        if (!next) return true;
        if (current && current.kind === next.kind) return true;
        const counts = [...deckAvailability.rawCounts];
        if (current) counts[current.kind === "joker" ? PORTAU_CARDS.length - 1 : slot] += 1;
        const cardIndex = next.kind === "joker" ? PORTAU_CARDS.length - 1 : slot;
        return counts[cardIndex] > 0;
    }

    const setHand = useCallback((side: PortauSide, cards: HandSelection[]) => {
        if (side === "you") setYouHand(cards);
        else setHouseHand(cards);
    }, []);

    const setFresh = useCallback((side: PortauSide, cards: boolean[]) => {
        if (side === "you") setYouFreshCards(cards);
        else setHouseFreshCards(cards);
    }, []);

    const setScore = useCallback((side: PortauSide, score: string) => {
        if (side === "you") setYouScore(score);
        else setHouseScore(score);
    }, []);

    function drawForHands(nextBoard: Array<PortauBoardCell | null>, nextYou: HandSelection[], nextHouse: HandSelection[]): PortauCard | null {
        return drawFromVisiblePool(nextBoard, nextYou, nextHouse);
    }

    const applyActionForSide = useCallback((action: PortauAction, side: PortauSide, preferredHandIndex?: number) => {
        if (matchComplete) return;
        const hand = [...(side === "you" ? youHand : houseHand)];
        const nextYou = [...youHand];
        const nextHouse = [...houseHand];
        const nextBoard = [...board];
        const fresh = [...(side === "you" ? youFreshCards : houseFreshCards)];
        const nextTrades = { ...tradesUsed };
        const handIndex = preferredHandIndex ?? hand.findIndex((card, index) =>
            card === ("card" in action ? action.card : "") && (action.type !== "trade" || !fresh[index])
        );
        const shouldRecordUndo = !practiceMode || side === "you";

        if (action.type === "trade") {
            if (handIndex < 0 || hand[handIndex] !== action.card || fresh[handIndex] || Number(side === "you" ? youScore : houseScore) <= 0 ||
                Number(tradesUsed[side]) >= PORTAU_TRADES_PER_TURN) return;
            if (shouldRecordUndo) pushUndoSnapshot();
            shiftHandLeft(hand, fresh, handIndex, "", true);
            const sideHand = side === "you" ? nextYou : nextHouse;
            sideHand.splice(0, sideHand.length, ...hand);
            if (practiceMode) {
                const drawn = drawForHands(nextBoard, nextYou, nextHouse);
                if (drawn) {
                    hand[PORTAU_HAND_SIZE - 1] = drawn;
                    sideHand[PORTAU_HAND_SIZE - 1] = drawn;
                }
            }
            setHand(side, hand);
            setFresh(side, fresh);
            setScore(side, String(Number(side === "you" ? youScore : houseScore) - 1));
            nextTrades[side] = String(Number(tradesUsed[side]) + 1);
            setTradesUsed(nextTrades);
            setSelectedCardIndex(null);
            if (side === "house") {
                setLastHouseAction("House traded " + action.card + " · −1");
                setIsHouseThinking(false);
            }
            clearAnalysis("Trade applied. Find another move when ready.");
            return;
        }

        if (action.type === "tradeAll") {
            if (!hand.every(Boolean) || hasPlayableCard(board, hand) || !board.some((cell) => !cell)) return;
            if (shouldRecordUndo) pushUndoSnapshot();
            hand.fill("");
            fresh.fill(false);
            if (side === "you") nextYou.splice(0, nextYou.length, ...hand);
            else nextHouse.splice(0, nextHouse.length, ...hand);
            if (practiceMode) {
                for (let index = 0; index < PORTAU_HAND_SIZE; index += 1) {
                    const drawn = drawForHands(nextBoard, nextYou, nextHouse);
                    if (!drawn) break;
                    if (side === "you") nextYou[index] = drawn;
                    else nextHouse[index] = drawn;
                    fresh[index] = true;
                }
            }
            setHand(side, side === "you" ? nextYou : nextHouse);
            setFresh(side, fresh);
            setTradesUsed({ ...nextTrades, [side]: "0" });
            setTurnOwner(side === "you" ? "house" : "you");
            setFresh(side === "you" ? "house" : "you", Array(PORTAU_HAND_SIZE).fill(false));
            setTradesUsed((previous) => ({ ...previous, [side === "you" ? "house" : "you"]: "0" }));
            setSelectedCardIndex(null);
            if (side === "house") {
                setLastHouseAction("House traded all four cards");
                setIsHouseThinking(false);
            }
            setMatchComplete(false);
            clearAnalysis("Full hand trade applied. Find your next move when ready.");
            return;
        }

        const card = hand[handIndex];
        if (!card) return;
        const legalMove = moveFromHand(board, card, action.slot);
        if (!legalMove || legalMove.type !== action.type) return;
        if (shouldRecordUndo) pushUndoSnapshot();

        nextBoard[action.slot] = {
            kind: action.type === "steal" ? "rank" : card === PORTAU_JOKER ? "joker" : "rank",
            owner: side,
        };
        shiftHandLeft(hand, fresh, handIndex, action.type === "steal" ? PORTAU_JOKER : "");
        const sideHand = side === "you" ? nextYou : nextHouse;
        sideHand.splice(0, sideHand.length, ...hand);
        if (action.type !== "steal") {
            setScore(side, String(Number(side === "you" ? youScore : houseScore) + legalMove.points));
            if (practiceMode) {
                const drawn = drawForHands(nextBoard, nextYou, nextHouse);
                if (drawn) {
                    hand[PORTAU_HAND_SIZE - 1] = drawn;
                    sideHand[PORTAU_HAND_SIZE - 1] = drawn;
                    fresh[PORTAU_HAND_SIZE - 1] = true;
                }
            }
        }
        setBoard(nextBoard);
        setHand(side, hand);
        setFresh(side, fresh);
        setTradesUsed((previous) => ({ ...previous, [side]: "0", [side === "you" ? "house" : "you"]: "0" }));
        const nextSide: PortauSide = side === "you" ? "house" : "you";
        setTurnOwner(nextSide);
        setFresh(nextSide, Array(PORTAU_HAND_SIZE).fill(false));
        setMatchComplete(nextBoard.every(Boolean));
        setSelectedCardIndex(null);
        if (side === "house") {
            setLastHouseAction(action.type === "steal"
                ? "House captured the Joker at " + PORTAU_RANKS[action.slot]
                : "House played " + action.card + " on " + PORTAU_RANKS[action.slot] + " · +" + legalMove.points);
            setIsHouseThinking(false);
        }
        clearAnalysis(side === "you" ? "Move applied. Find your next move when ready." : "House move recorded. Find your next move when ready.");
    }, [
        board, clearAnalysis, houseFreshCards, houseHand, houseScore, matchComplete,
        practiceMode, pushUndoSnapshot, setFresh, setHand, setScore, tradesUsed, youFreshCards, youHand, youScore,
    ]);

    function playHandCardAt(index: number, slot: number) {
        if (!canInteract) return;
        const card = activeHand[index];
        if (!card) return;
        const move = moveFromHand(board, card, slot);
        if (move) applyActionForSide(move, turnOwner, index);
    }

    function playCardOnDoubleClick(side: PortauSide, index: number) {
        if (!canInteract || side !== turnOwner) return;
        const card = (side === "you" ? youHand : houseHand)[index];
        if (!card || card === PORTAU_JOKER) return;
        const slot = PORTAU_RANKS.indexOf(card as (typeof PORTAU_RANKS)[number]);
        const move = moveFromHand(board, card, slot);
        if (move) applyActionForSide(move, side, index);
    }

    function handleCardDragStart(index: number, event: DragEvent<HTMLDivElement>) {
        if (!canInteract || !activeHand[index]) {
            event.preventDefault();
            return;
        }
        event.dataTransfer.setData("text/plain", String(index));
        event.dataTransfer.effectAllowed = "move";
        setSelectedCardIndex(index);
    }

    function discardHandCard(index: number) {
        const card = activeHand[index];
        if (!card || activeFreshCards[index] || activeScore <= 0) return;
        applyActionForSide({ type: "trade", card, points: -1 }, turnOwner, index);
    }

    function tradeAll() {
        applyActionForSide({ type: "tradeAll", points: 0 }, turnOwner);
    }

    function toggleTurn() {
        if (matchComplete) return;
        pushUndoSnapshot();
        const nextOwner: PortauSide = isYourTurn ? "house" : "you";
        setPracticeMode(false);
        setTurnOwner(nextOwner);
        setSelectedCardIndex(null);
        setFresh(nextOwner, Array(PORTAU_HAND_SIZE).fill(false));
        setTradesUsed((previous) => ({ ...previous, [nextOwner]: "0" }));
        clearAnalysis();
    }

    async function handleAnalyze() {
        const runId = ++analysisRunIdRef.current;
        setAnalyzeError("");
        setEvaluations(null);
        setMovePanelMessage("Finding a move…");
        if (!analysisInput || validationErrors.length > 0 || !canInteract) {
            setIsAnalyzing(false);
            return;
        }
        const inputSnapshot = analysisInput;
        setIsAnalyzing(true);
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
        if (analysisRunIdRef.current !== runId) return;
        try {
            const nextEvaluations = analyzePortauMoves(inputSnapshot);
            if (analysisRunIdRef.current !== runId) return;
            setEvaluations(nextEvaluations);
            setMovePanelMessage(nextEvaluations.length > 0 ? "" : "No move found.");
        } catch (error) {
            if (analysisRunIdRef.current !== runId) return;
            setAnalyzeError(error instanceof Error ? error.message : "Could not find a move.");
            setMovePanelMessage("Could not find a move.");
        } finally {
            if (analysisRunIdRef.current === runId) {
                setIsAnalyzing(false);
            }
        }
    }

    function randomPracticeStart() {
        const pool = PORTAU_CARDS.flatMap((card) => Array<PortauCard>(4).fill(card));
        const pull = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0] ?? null;
        const opening = pull();
        if (!opening) return;
        const openingSlot = opening === PORTAU_JOKER ? Math.floor(Math.random() * PORTAU_RANKS.length) : PORTAU_RANKS.indexOf(opening as (typeof PORTAU_RANKS)[number]);
        const nextBoard = Array<PortauBoardCell | null>(PORTAU_RANKS.length).fill(null);
        nextBoard[openingSlot] = { kind: opening === PORTAU_JOKER ? "joker" : "rank", owner: "opening" };
        const nextYou = Array.from({ length: PORTAU_HAND_SIZE }, () => pull() ?? "");
        const nextHouse = Array.from({ length: PORTAU_HAND_SIZE }, () => pull() ?? "");
        const firstSide: PortauSide = Math.random() < 0.5 ? "you" : "house";

        setBoard(nextBoard);
        setYouHand(nextYou);
        setHouseHand(nextHouse);
        setYouFreshCards(Array(PORTAU_HAND_SIZE).fill(false));
        setHouseFreshCards(Array(PORTAU_HAND_SIZE).fill(false));
        setYouScore("0");
        setHouseScore("0");
        setTradesUsed({ you: "0", house: "0" });
        setTurnOwner(firstSide);
        setPracticeMode(true);
        setLastHouseAction("");
        setMatchComplete(false);
        setSelectedCardIndex(null);
        setIsHouseThinking(firstSide === "house");
        setUndoStack([]);
        clearAnalysis("");
    }

    function handleClear() {
        setPracticeMode(false);
        setBoard(Array(PORTAU_RANKS.length).fill(null));
        setYouHand(Array(PORTAU_HAND_SIZE).fill(""));
        setHouseHand(Array(PORTAU_HAND_SIZE).fill(""));
        setYouFreshCards(Array(PORTAU_HAND_SIZE).fill(false));
        setHouseFreshCards(Array(PORTAU_HAND_SIZE).fill(false));
        setYouScore("0");
        setHouseScore("0");
        setTradesUsed({ you: "0", house: "0" });
        setSelectedCardIndex(null);
        setTurnOwner("you");
        setLastHouseAction("");
        setMatchComplete(false);
        setIsHouseThinking(false);
        setUndoStack([]);
        clearAnalysis("");
    }

    const chooseHouseAction = useCallback((): PortauAction | null => {
        const moves: PortauAction[] = [];
        const seen = new Set<PortauCard>();
        for (const card of houseHand) {
            if (!card || seen.has(card)) continue;
            seen.add(card);
            for (let slot = 0; slot < PORTAU_RANKS.length; slot += 1) {
                const move = moveFromHand(board, card, slot);
                if (move) moves.push(move);
            }
        }
        if (moves.length === 0) {
            if (houseHand.every(Boolean) && board.some((cell) => !cell)) return { type: "tradeAll", points: 0 };
            return null;
        }
        if (difficulty === "expert") {
            if (!houseHand.some((card) => !card) && !youHand.some((card) => !card)) {
                const input: PortauSolverInput = {
                    board: swapBoardOwners(board),
                    youHand: houseHand as PortauCard[],
                    houseHand: youHand as PortauCard[],
                    youFreshCards: houseFreshCards,
                    youScore: Number(houseScore),
                    houseScore: Number(youScore),
                    tradesUsedThisTurn: Number(tradesUsed.house),
                };
                return analyzePortauMoves(input, 60)[0]?.action ?? moves[0];
            }
        }
        if (difficulty === "easy") return moves[Math.floor(Math.random() * moves.length)];
        const opponentHand = youHand.filter(Boolean) as PortauCard[];
        const plays = moves.filter((move): move is Extract<PortauAction, { type: "play" | "steal" }> => move.type === "play" || move.type === "steal");
        return [...plays].sort((left, right) => {
            const leftBlocks = opponentHand.some((card) => card === PORTAU_JOKER || PORTAU_RANKS.indexOf(card as (typeof PORTAU_RANKS)[number]) === left.slot);
            const rightBlocks = opponentHand.some((card) => card === PORTAU_JOKER || PORTAU_RANKS.indexOf(card as (typeof PORTAU_RANKS)[number]) === right.slot);
            const leftValue = left.points + (left.type === "steal" ? 1.5 : 0) + (leftBlocks ? 0.15 : 0);
            const rightValue = right.points + (right.type === "steal" ? 1.5 : 0) + (rightBlocks ? 0.15 : 0);
            return rightValue - leftValue;
        })[0];
    }, [board, difficulty, houseFreshCards, houseHand, houseScore, tradesUsed.house, youHand, youScore]);

    useEffect(() => {
        if (!practiceMode || turnOwner !== "house" || matchComplete) return;
        const startTimer = window.setTimeout(() => {
            setIsHouseThinking(true);
        }, 0);
        const timeout = window.setTimeout(() => {
            try {
                const action = chooseHouseAction();
                if (!action) {
                    setIsHouseThinking(false);
                    setTurnOwner("you");
                    setFresh("you", Array(PORTAU_HAND_SIZE).fill(false));
                    return;
                }
                applyActionForSide(action, "house");
            } catch (error) {
                setAnalyzeError(error instanceof Error ? error.message : "The House could not choose a move.");
                setIsHouseThinking(false);
            }
        }, 420);
        return () => {
            window.clearTimeout(startTimer);
            window.clearTimeout(timeout);
        };
    }, [
        practiceMode, turnOwner, matchComplete, applyActionForSide, chooseHouseAction, setFresh,
    ]);

    useEffect(() => {
        const runId = ++analysisRunIdRef.current;
        let cancelled = false;

        if (!showMovePanel) {
            const clearTimer = window.setTimeout(() => {
                if (cancelled || analysisRunIdRef.current !== runId) return;
                setIsAnalyzing(false);
            }, 0);
            return () => {
                cancelled = true;
                analysisRunIdRef.current += 1;
                window.clearTimeout(clearTimer);
            };
        }

        if (matchComplete || !isYourTurn || !analysisInput || firstValidationError !== null) {
            const msg = matchComplete
                ? "Match complete."
                : !isYourTurn
                    ? (practiceMode ? "House is taking its turn." : "House turn. Record the House move to continue.")
                    : (firstValidationError ?? "Complete the board and both hands to find a move.");
            const clearTimer = window.setTimeout(() => {
                if (cancelled || analysisRunIdRef.current !== runId) return;
                setEvaluations(null);
                setMovePanelMessage(msg);
                setIsAnalyzing(false);
            }, 0);
            return () => {
                cancelled = true;
                analysisRunIdRef.current += 1;
                window.clearTimeout(clearTimer);
            };
        }

        const startTimer = window.setTimeout(() => {
            if (cancelled || analysisRunIdRef.current !== runId) return;
            setAnalyzeError("");
            setIsAnalyzing(true);
            setMovePanelMessage("Finding a move…");
        }, 0);
        const timeout = window.setTimeout(() => {
            if (cancelled || analysisRunIdRef.current !== runId) return;
            try {
                const nextEvaluations = analyzePortauMoves(analysisInput);
                if (cancelled || analysisRunIdRef.current !== runId) return;
                setEvaluations(nextEvaluations);
                setMovePanelMessage(nextEvaluations.length > 0 ? "" : "No move found.");
            } catch (error) {
                if (cancelled || analysisRunIdRef.current !== runId) return;
                setEvaluations(null);
                setAnalyzeError(error instanceof Error ? error.message : "Could not find a move.");
                setMovePanelMessage("Could not find a move.");
            } finally {
                if (!cancelled && analysisRunIdRef.current === runId) {
                    setIsAnalyzing(false);
                }
            }
        }, 100);
        return () => {
            cancelled = true;
            analysisRunIdRef.current += 1;
            window.clearTimeout(startTimer);
            window.clearTimeout(timeout);
        };
    }, [showMovePanel, matchComplete, isYourTurn, practiceMode, analysisInput, firstValidationError]);

    const turnStatusText = lastHouseAction || (matchComplete
        ? "Match complete"
        : practiceMode
            ? (isHouseThinking ? "House is taking its turn…" : "Random practice · your turn")
            : isYourTurn
                ? "Your turn · find your best move"
                : "House turn · record the House move");
    const canDiscardSelectedCard = canInteract && activeScore > 0 && Boolean(selectedCard) && !selectedIsFresh && tradeCount < PORTAU_TRADES_PER_TURN;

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
                    <p role="status" aria-live="polite" className="mt-0.5 text-xs font-medium text-[color:var(--wf-text)]">
                        {turnStatusText}
                    </p>
                    <label className="portau-difficulty-control mt-1" style={{ fontSize: "11px" }}>
                        <span>CPU</span>
                        <select
                            className="portau-difficulty-select focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            style={{ fontSize: "12px", minHeight: "36px", maxWidth: "7rem", padding: "0.2rem 0.6rem" }}
                            aria-label="House difficulty"
                            value={difficulty}
                            onChange={(event) => setDifficulty(event.target.value as PortauDifficulty)}
                        >
                            <option value="easy">Easy</option>
                            <option value="balanced">Balanced</option>
                            <option value="expert">Expert</option>
                        </select>
                    </label>
                </div>
                <div className="portau-hero-actions ml-auto flex-wrap sm:ml-0" style={{ gap: "0.4rem" }}>
                    <button
                        type="button"
                        className="portau-random-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        style={{ fontSize: "12px", padding: "0.45rem 0.75rem" }}
                        onClick={randomPracticeStart}
                    >
                        Random
                    </button>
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
                        onClick={handleClear}
                    >
                        Reset
                    </button>
                </div>
            </header>

            <div className="portau-match space-y-2">
                <SeatRow
                    side="house"
                    score={houseScore}
                    onScoreChange={(value) => { pushUndoSnapshot(); setPracticeMode(false); setHouseScore(value); clearAnalysis(); }}
                    cards={houseHand}
                    availableCountsBySlot={houseHand.map((_, index) => handEditCounts("house", index))}
                    freshCards={houseFreshCards}
                    onCardChange={(index, card) => updateHandCard("house", index, card)}
                    selectedCardIndex={!isYourTurn ? selectedCardIndex : null}
                    canInteract={!practiceMode && !isYourTurn && !matchComplete}
                    onSelectCard={(index) => {
                        if (practiceMode || isYourTurn || !houseHand[index]) return;
                        setSelectedCardIndex((previous) => previous === index ? null : index);
                    }}
                    onPlayCard={(index) => playCardOnDoubleClick("house", index)}
                    onDragCard={handleCardDragStart}
                    onDragEnd={() => setSelectedCardIndex(null)}
                    onFreshChange={(index, fresh) => {
                        pushUndoSnapshot();
                        setPracticeMode(false);
                        setHouseFreshCards((previous) => previous.map((value, cardIndex) => cardIndex === index ? fresh : value));
                        clearAnalysis();
                    }}
                />

                <BoardTrack
                    board={board}
                    onSlotChange={updateBoardSlot}
                    selectedCard={canInteract ? selectedCard : null}
                    selectedIsFresh={selectedIsFresh}
                    canDiscardSelected={canDiscardSelectedCard}
                    canInteract={canInteract}
                    canChooseSlotChoice={canChooseSlotChoice}
                    availability={deckAvailability}
                    onSelectedPlay={(slot) => { if (selectedCardIndex !== null) playHandCardAt(selectedCardIndex, slot); }}
                    onDiscardSelected={() => { if (selectedCardIndex !== null) discardHandCard(selectedCardIndex); }}
                    onCancelSelection={() => setSelectedCardIndex(null)}
                    onDropCard={playHandCardAt}
                />

                <SeatRow
                    side="you"
                    score={youScore}
                    onScoreChange={(value) => { pushUndoSnapshot(); setPracticeMode(false); setYouScore(value); clearAnalysis(); }}
                    cards={youHand}
                    availableCountsBySlot={youHand.map((_, index) => handEditCounts("you", index))}
                    freshCards={youFreshCards}
                    onCardChange={(index, card) => updateHandCard("you", index, card)}
                    selectedCardIndex={isYourTurn ? selectedCardIndex : null}
                    canInteract={!matchComplete && isYourTurn}
                    onSelectCard={(index) => {
                        if (!isYourTurn || (practiceMode && isHouseThinking) || !youHand[index]) return;
                        setSelectedCardIndex((previous) => previous === index ? null : index);
                    }}
                    onPlayCard={(index) => playCardOnDoubleClick("you", index)}
                    onDragCard={handleCardDragStart}
                    onDragEnd={() => setSelectedCardIndex(null)}
                    onFreshChange={(index, fresh) => {
                        pushUndoSnapshot();
                        setPracticeMode(false);
                        setYouFreshCards((previous) => previous.map((value, cardIndex) => cardIndex === index ? fresh : value));
                        clearAnalysis();
                    }}
                />

                <div className="portau-turn-controls">
                    <DiscardTarget
                        selectedCard={selectedCard}
                        selectedIsFresh={selectedIsFresh}
                        hasDiscardableCard={hasDiscardableCard && canInteract}
                        hasPlayableCard={hasPlayableCard(board, activeHand)}
                        score={activeScore}
                        tradesUsed={tradeCount}
                        onDiscardSelected={() => { if (selectedCardIndex !== null) discardHandCard(selectedCardIndex); }}
                        onDropCard={discardHandCard}
                    />
                    <label className="portau-trades-control" style={{ fontSize: "11px" }}>
                        <span>Trades</span>
                        <span className="flex items-center gap-1" style={{ fontSize: "12px" }}>
                            <input
                                className="portau-trades-input focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                style={{ fontSize: "12px", width: "2rem" }}
                                type="number"
                                min="0"
                                max={PORTAU_TRADES_PER_TURN}
                                step="1"
                                value={tradesUsed[turnOwner]}
                                aria-label="One-card trades already used this turn"
                                disabled={practiceMode || matchComplete}
                                onChange={(event) => {
                                    pushUndoSnapshot();
                                    setTradesUsed((previous) => ({ ...previous, [turnOwner]: event.target.value }));
                                    clearAnalysis();
                                }}
                            />
                            <span>/4</span>
                        </span>
                    </label>
                    <div className="portau-find-controls">
                        <button
                            type="button"
                            onClick={() => void handleAnalyze()}
                            disabled={!isReady || isAnalyzing || !canInteract}
                            className="portau-find-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            style={{ fontSize: "12px" }}
                        >
                            {isHouseThinking ? "House thinking…" : isAnalyzing ? "Finding…" : practiceMode && !isYourTurn ? "House plays" : topEvaluation ? "Refresh move" : "Find move"}
                        </button>
                        <button
                            type="button"
                            className="portau-panel-toggle min-h-11 px-2.5 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            style={{ fontSize: "11px" }}
                            aria-label={showMovePanel ? "Hide Find Move panel" : "Show Find Move panel"}
                            title={showMovePanel ? "Hide Find Move panel" : "Show Find Move panel"}
                            onClick={() => setShowMovePanel((visible) => !visible)}
                        >
                            {showMovePanel ? "Hide" : "Show"}
                        </button>
                    </div>
                    {canTradeAll ? (
                        <button
                            type="button"
                            className="portau-full-trade-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            style={{ fontSize: "12px" }}
                            onClick={tradeAll}
                        >
                            Trade all four · free · end turn
                        </button>
                    ) : null}
                </div>

                {deckAvailability.overages.length > 0 ? (
                    <p className="portau-deck-warning" style={{ fontSize: "11px" }}>
                        Visible cards exceed the deck: {deckAvailability.overages.map(({ card, copies }) => card + " +" + copies).join(", ")}. Extra copies are ignored in unseen draws.
                    </p>
                ) : null}
                {validationErrors.length > 0 && !matchComplete ? <p className="px-1 text-xs text-[color:var(--wf-warning)]">{validationErrors[0]}</p> : null}
                {analyzeError ? <p className="rounded-lg border border-[color:var(--wf-danger)]/35 bg-[color:var(--wf-danger-soft)] px-3 py-2 text-xs text-[color:var(--wf-danger)]">{analyzeError}</p> : null}

                {showMovePanel ? (
                    topEvaluation ? (
                        <Recommendation evaluation={topEvaluation} evaluations={evaluations ?? []} onApply={(action) => applyActionForSide(action, turnOwner)} onHide={() => setShowMovePanel(false)} />
                    ) : (
                        <section className="portau-recommendation portau-recommendation-empty" aria-live="polite">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[color:var(--wf-accent-text)]">Find Move</div>
                                    <h2 className="mt-1 text-sm font-semibold leading-tight text-[color:var(--wf-text-strong)]">{movePanelMessage || (isAnalyzing ? "Finding a move…" : "Recommendation ready")}</h2>
                                    <p className="mt-1 text-xs text-[color:var(--wf-text)]" style={{ fontSize: "12px" }}>Updates automatically when your position changes.</p>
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
                    )
                ) : null}
            </div>
        </div>
    );
}
