import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import "./miniGames.css";
import {
    chooseKomiPracticeMove,
    createKomiPosition,
    estimateKomiWinChance,
    getKomiLegalMoves,
    getKomiRecommendation,
    komiPointLabel,
    otherKomiSide,
    playKomiMove,
    type KomiBoardSize,
    type KomiDifficulty,
    type KomiPosition,
    type KomiSide,
    type KomiWinEstimate,
} from "../../domain/logic/komiSolver";

const FILES = "ABCDEFGHI";

const MOVE_ERROR_TEXT: Record<string, string> = {
    finished: "This match is already over.",
    "outside-board": "That point is outside the board.",
    occupied: "A stone already occupies that point.",
    ko: "A point captured on the last move cannot be replayed immediately.",
    suicide: "That move would leave your connected stones with no liberties.",
};

function sideName(side: KomiSide): string {
    return side === "you" ? "You" : "House";
}

function captureSummary(position: KomiPosition, legalMoveCount: number, isDrawn: boolean): string {
    if (position.winner) return `${sideName(position.winner)} reached 10 captures and won.`;
    if (isDrawn) return "Draw detected · neither side has a legal placement before reaching 10 captures.";
    if (legalMoveCount === 0) return `${sideName(position.toMove)} has no legal placement. Restart if you want to win this match.`;
    return `${sideName(position.toMove)} to move · ${legalMoveCount} legal ${legalMoveCount === 1 ? "point" : "points"}`;
}

export default function KomiSolver() {
    const [position, setPosition] = useState<KomiPosition>(() => createKomiPosition());
    const [undoStack, setUndoStack] = useState<KomiPosition[]>([]);
    const [practiceMode, setPracticeMode] = useState(false);
    const [difficulty, setDifficulty] = useState<KomiDifficulty>("balanced");
    const [status, setStatus] = useState("Click an intersection to record the next stone.");
    const [showStrategy, setShowStrategy] = useState(true);
    const [winEstimate, setWinEstimate] = useState<KomiWinEstimate | null>(null);
    const [winEstimatePositionKey, setWinEstimatePositionKey] = useState<string | null>(null);
    const [focusedPoint, setFocusedPoint] = useState(0);
    const pointButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);

    const legalPoints = useMemo(() => new Set(getKomiLegalMoves(position)), [position]);
    const currentSideBlocked = !position.winner && legalPoints.size === 0;
    const opponentHasLegalMoves = useMemo(() => {
        if (!currentSideBlocked) return true;
        return getKomiLegalMoves({ ...position, toMove: otherKomiSide(position.toMove) }).length > 0;
    }, [currentSideBlocked, position]);
    const isDrawn = currentSideBlocked && !opponentHasLegalMoves;
    const recommendation = useMemo(() => {
        if (!practiceMode && position.toMove === "house" && !position.winner) return null;
        return getKomiRecommendation(position);
    }, [position, practiceMode]);
    const currentWinEstimateKey = JSON.stringify({
        size: position.size,
        board: position.board,
        toMove: position.toMove,
        captures: position.captures,
        forbiddenPoints: position.forbiddenPoints,
        moves: position.moves,
        recommendation: recommendation?.point ?? null,
        housePolicy: practiceMode ? difficulty : "balanced",
    });
    const isCurrentWinEstimate = winEstimate !== null && winEstimatePositionKey === currentWinEstimateKey;
    const winEstimateIsUpdating = position.toMove === "you" && !!recommendation && !isCurrentWinEstimate;
    const winEstimateIsPending = !isCurrentWinEstimate && !position.winner && !isDrawn && !currentSideBlocked;
    const visibleWinEstimate = isCurrentWinEstimate ? winEstimate : null;
    const winEstimateLabel = visibleWinEstimate?.guaranteedWin
        ? "GUARANTEED WIN"
        : winEstimateIsPending ? "WIN CHANCE" : "EST. WIN CHANCE";
    const winEstimateCaption = position.toMove === "house"
        ? practiceMode ? "House is moving" : "Awaiting House move"
        : winEstimateIsUpdating
            ? winEstimate ? "Updating estimate…" : "Calculating estimate…"
            : visibleWinEstimate?.guaranteedWin
                ? "Immediate capture wins"
                : visibleWinEstimate
                    ? visibleWinEstimate.responsesChecked > 0
                        ? `${visibleWinEstimate.winningResponses}/${visibleWinEstimate.responsesChecked} legal replies`
                        : "No legal House replies"
                    : "Estimate unavailable";

    useEffect(() => {
        if (!recommendation || position.toMove !== "you" || position.winner || isDrawn) return;

        const timeout = window.setTimeout(() => {
            const estimate = estimateKomiWinChance(
                position,
                recommendation.point,
                practiceMode ? difficulty : "balanced",
            );
            setWinEstimate(estimate);
            setWinEstimatePositionKey(estimate ? currentWinEstimateKey : null);
        }, 100);
        return () => window.clearTimeout(timeout);
    }, [currentWinEstimateKey, difficulty, isDrawn, position, practiceMode, recommendation]);
    const moveNumbers = useMemo(() => {
        const numbers = new Map<number, number>();
        position.moves.forEach((move, index) => numbers.set(move.point, index + 1));
        return numbers;
    }, [position.moves]);

    useEffect(() => {
        if (!practiceMode || position.toMove !== "house" || position.winner || legalPoints.size === 0) return;
        const timeout = window.setTimeout(() => {
            const point = chooseKomiPracticeMove(position, difficulty);
            if (point === null) {
                setStatus("The practice opponent has no legal move.");
                return;
            }
            const result = playKomiMove(position, point);
            if (!result.ok) return;
            setUndoStack((previous) => [...previous, position]);
            setPosition(result.position);
            setStatus(result.capturedCount > 0
                ? `House played ${komiPointLabel(point, position.size)} and captured ${result.capturedCount} ${result.capturedCount === 1 ? "stone" : "stones"}.`
                : `House played ${komiPointLabel(point, position.size)}.`);
        }, 420);
        return () => window.clearTimeout(timeout);
    }, [difficulty, legalPoints.size, practiceMode, position]);

    function playAt(point: number) {
        if (practiceMode && position.toMove === "house") return;
        const result = playKomiMove(position, point);
        if (!result.ok) {
            setStatus(MOVE_ERROR_TEXT[result.reason]);
            return;
        }
        setUndoStack((previous) => [...previous, position]);
        setPosition(result.position);
        setStatus(result.position.winner
            ? `${sideName(result.position.winner)} captured 10 stones and won the match.`
            : result.capturedCount > 0
                ? `${sideName(position.toMove)} played ${komiPointLabel(point, position.size)} and captured ${result.capturedCount} ${result.capturedCount === 1 ? "stone" : "stones"}.`
                : `${sideName(position.toMove)} played ${komiPointLabel(point, position.size)}.`);
    }

    function applyRecommendation() {
        if (recommendation) playAt(recommendation.point);
    }

    function undoMove() {
        const previous = undoStack[undoStack.length - 1];
        if (!previous) return;
        setPosition(previous);
        setUndoStack((stack) => stack.slice(0, -1));
        setStatus("Last stone removed.");
    }

    function resetMatch(size: KomiBoardSize = position.size) {
        setPosition(createKomiPosition(size));
        setUndoStack([]);
        setPracticeMode(false);
        setFocusedPoint(0);
        setStatus("New match · You play first.");
    }

    function restartMatch() {
        setPosition(createKomiPosition(position.size));
        setUndoStack([]);
        setStatus(practiceMode ? "New practice match · You play first." : "New match · You play first.");
    }

    function setNextSide(side: KomiSide) {
        if (practiceMode) return;
        setPosition((current) => ({ ...current, toMove: side }));
        setStatus(`${sideName(side)} is set to move next.`);
    }

    function beginPractice() {
        setPosition(createKomiPosition(position.size));
        setUndoStack([]);
        setPracticeMode(true);
        setStatus("Practice match started · You play first.");
    }

    const practiceHouseTurn = practiceMode && position.toMove === "house" && !position.winner && !currentSideBlocked;
    const canQuickPlayRecommendation = Boolean(
        recommendation && !position.winner && !isDrawn && !currentSideBlocked && position.toMove === "you" && !practiceHouseTurn,
    );
    const activeFocusedPoint = focusedPoint >= 0 && focusedPoint < position.size * position.size ? focusedPoint : 0;

    function handleBoardKeyDown(event: KeyboardEvent<HTMLButtonElement>, displayRow: number, column: number) {
        let nextDisplayRow = displayRow;
        let nextColumn = column;
        if (event.key === "ArrowUp") nextDisplayRow = Math.max(0, displayRow - 1);
        else if (event.key === "ArrowDown") nextDisplayRow = Math.min(position.size - 1, displayRow + 1);
        else if (event.key === "ArrowLeft") nextColumn = Math.max(0, column - 1);
        else if (event.key === "ArrowRight") nextColumn = Math.min(position.size - 1, column + 1);
        else if (event.key === "Home") nextColumn = 0;
        else if (event.key === "End") nextColumn = position.size - 1;
        else return;

        event.preventDefault();
        const nextRank = position.size - nextDisplayRow;
        const nextPoint = (nextRank - 1) * position.size + nextColumn;
        setFocusedPoint(nextPoint);
        pointButtonRefs.current[nextPoint]?.focus();
    }

    const statusText = position.winner
        ? `${sideName(position.winner)} wins`
        : isDrawn
            ? "Draw detected · neither side can make a legal move."
            : currentSideBlocked
                ? `${sideName(position.toMove)} has no legal move · restart to avoid a stuck match.`
                : status || captureSummary(position, legalPoints.size, isDrawn);

    const winEstimateAnnouncement = winEstimateIsPending
        ? position.toMove === "house"
            ? "Win estimate pending until the House move is recorded."
            : "Calculating win estimate for this position."
        : visibleWinEstimate?.guaranteedWin
            ? "Guaranteed win: this move immediately reaches ten captures."
            : visibleWinEstimate
                ? `Estimated chance of You winning: ${Math.min(99, Math.round(visibleWinEstimate.winProbability * 100))} percent.`
                : "Win estimate unavailable.";

    return (
        <div className="komi-page max-w-full overflow-x-hidden">
            <header className="komi-header">
                <div className="komi-header-copy">
                    <p className="komi-eyebrow" style={{ fontSize: "11px" }}>MINI GAMES <span>/</span> DUVIRI</p>
                    <h1>Komi Solver</h1>
                    <p style={{ fontSize: "12px" }}>Track the board, follow the A1 trap, or practice against a local opponent.</p>
                </div>
                <div className="komi-header-actions flex-wrap">
                    <label className="komi-size-control" style={{ fontSize: "11px" }}>
                        <span>Board</span>
                        <select
                            aria-label="Komi board size"
                            value={position.size}
                            style={{ fontSize: "12px", minHeight: "44px" }}
                            className="focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onChange={(event) => resetMatch(Number(event.target.value) as KomiBoardSize)}
                        >
                            <option value={9}>Duviri · 9×9</option>
                            <option value={5}>The Sacrifice · 5×5</option>
                        </select>
                    </label>
                    <button
                        type="button"
                        className="komi-quiet-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        style={{ fontSize: "12px" }}
                        onClick={undoMove}
                        disabled={undoStack.length === 0}
                    >
                        Undo
                    </button>
                    <button
                        type="button"
                        className="komi-quiet-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        style={{ fontSize: "12px" }}
                        onClick={() => resetMatch()}
                    >
                        Reset
                    </button>
                </div>
            </header>

            <section className="komi-score-strip overflow-hidden" aria-label="Capture score and turn">
                <div className="komi-score-seat is-you">
                    <span className="komi-score-stone" aria-hidden="true" />
                    <span className="komi-score-name" style={{ fontSize: "11px" }}>YOU</span>
                    <strong>{position.captures.you}<small> / 10</small></strong>
                    <span className="komi-score-caption" style={{ fontSize: "11px" }}>captures</span>
                </div>
                <div className="komi-turn-indicator min-w-0">
                    <span
                        style={{ fontSize: "11px" }}
                        className={position.winner || currentSideBlocked ? "komi-turn-pill is-finished" : isDrawn ? "komi-turn-pill is-draw" : `komi-turn-pill is-${position.toMove}`}
                    >
                        {position.winner ? "MATCH OVER" : isDrawn ? "DRAW DETECTED" : currentSideBlocked ? "NO LEGAL MOVE" : practiceHouseTurn ? "HOUSE THINKING" : `${sideName(position.toMove).toUpperCase()} TO MOVE`}
                    </span>
                    {position.winner ? <strong style={{ fontSize: "11px" }}>{sideName(position.winner)} wins</strong> : isDrawn ? <strong style={{ fontSize: "11px" }}>Neither side can reach 10</strong> : <span style={{ fontSize: "11px" }}>{position.moves.length} stones played</span>}
                </div>
                <div className="komi-score-seat is-house">
                    <span className="komi-score-stone" aria-hidden="true" />
                    <span className="komi-score-name" style={{ fontSize: "11px" }}>HOUSE</span>
                    <strong>{position.captures.house}<small> / 10</small></strong>
                    <span className="komi-score-caption" style={{ fontSize: "11px" }}>captures</span>
                </div>
            </section>

            <div className="komi-mode-row flex-wrap">
                <div className="komi-mode-switch" role="group" aria-label="Komi mode">
                    <button
                        type="button"
                        style={{ fontSize: "12px" }}
                        className={(!practiceMode ? "is-active " : "") + "min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"}
                        onClick={() => setPracticeMode(false)}
                        aria-pressed={!practiceMode}
                    >
                        Track a match
                    </button>
                    <button
                        type="button"
                        style={{ fontSize: "12px" }}
                        className={(practiceMode ? "is-active " : "") + "min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"}
                        onClick={beginPractice}
                        aria-pressed={practiceMode}
                    >
                        Practice vs CPU
                    </button>
                </div>
                {practiceMode ? (
                    <label className="komi-difficulty-control" style={{ fontSize: "11px" }}>
                        <span>CPU</span>
                        <select
                            aria-label="Practice opponent difficulty"
                            value={difficulty}
                            style={{ fontSize: "12px", minHeight: "44px" }}
                            className="focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onChange={(event) => setDifficulty(event.target.value as KomiDifficulty)}
                        >
                            <option value="easy">Easy</option>
                            <option value="balanced">Balanced</option>
                            <option value="expert">Expert</option>
                        </select>
                    </label>
                ) : (
                    <div className="komi-turn-control" role="group" aria-label="Set who moves next">
                        <span style={{ fontSize: "11px" }}>Next move</span>
                        <button
                            type="button"
                            style={{ fontSize: "12px" }}
                            className={(position.toMove === "you" ? "is-active " : "") + "min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"}
                            onClick={() => setNextSide("you")}
                            aria-pressed={position.toMove === "you"}
                        >
                            You
                        </button>
                        <button
                            type="button"
                            style={{ fontSize: "12px" }}
                            className={(position.toMove === "house" ? "is-active " : "") + "min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"}
                            onClick={() => setNextSide("house")}
                            aria-pressed={position.toMove === "house"}
                        >
                            House
                        </button>
                    </div>
                )}
            </div>

            <div className="komi-layout">
                <section className="komi-board-panel" aria-label="Komi board">
                    <div className="komi-board-panel-head flex-wrap">
                        <div className="min-w-0 flex-1">
                            <h2>{position.size} × {position.size} board</h2>
                            <p role="status" aria-live="polite" style={{ fontSize: "12px" }}>{statusText}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {canQuickPlayRecommendation && recommendation ? (
                                <button
                                    type="button"
                                    className="komi-apply-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    style={{ width: "auto", marginTop: 0, padding: "0.45rem 0.75rem", fontSize: "12px" }}
                                    onClick={applyRecommendation}
                                >
                                    Play recommended move ({komiPointLabel(recommendation.point, position.size)})
                                </button>
                            ) : null}
                            <span className="komi-orthogonal-tag" style={{ fontSize: "11px" }}>ORTHOGONAL CAPTURES</span>
                        </div>
                    </div>

                    <div className="komi-coordinate-frame">
                        <div className="komi-axis-corner" />
                        <div className="komi-files" style={{ gridTemplateColumns: `repeat(${position.size}, minmax(0, 1fr))`, fontSize: "11px" }} aria-hidden="true">
                            {Array.from({ length: position.size }, (_, column) => <span key={FILES[column]}>{FILES[column]}</span>)}
                        </div>
                        <div className="komi-ranks" style={{ gridTemplateRows: `repeat(${position.size}, minmax(0, 1fr))`, fontSize: "11px" }} aria-hidden="true">
                            {Array.from({ length: position.size }, (_, row) => <span key={row}>{position.size - row}</span>)}
                        </div>
                        <div
                            className="komi-board"
                            role="grid"
                            aria-label={`${position.size} by ${position.size} Komi board; use arrow keys to navigate intersections and Enter or Space to place a stone`}
                            style={{
                                gridTemplateColumns: `repeat(${position.size}, minmax(0, 1fr))`,
                                gridTemplateRows: `repeat(${position.size}, minmax(0, 1fr))`,
                            }}
                        >
                            {Array.from({ length: position.size }, (_, displayRow) => {
                                const rank = position.size - displayRow;
                                return Array.from({ length: position.size }, (_, column) => {
                                    const point = (rank - 1) * position.size + column;
                                    const stone = position.board[point];
                                    const isRecommended = recommendation?.point === point && !position.winner;
                                    const isForbidden = position.forbiddenPoints.includes(point);
                                    const unavailableForPractice = practiceHouseTurn;
                                    const disabled = position.winner !== null || !legalPoints.has(point) || unavailableForPractice;
                                    const edgeClass = [
                                        column === 0 ? "is-left-edge" : "",
                                        column === position.size - 1 ? "is-right-edge" : "",
                                        displayRow === 0 ? "is-top-edge" : "",
                                        displayRow === position.size - 1 ? "is-bottom-edge" : "",
                                    ].filter(Boolean).join(" ");
                                    return (
                                        <button
                                            key={point}
                                            ref={(element) => { pointButtonRefs.current[point] = element; }}
                                            type="button"
                                            tabIndex={activeFocusedPoint === point ? 0 : -1}
                                            className={[
                                                "komi-point focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                edgeClass,
                                                stone ? `has-${stone}-stone` : "",
                                                isRecommended ? "is-recommended" : "",
                                                isForbidden ? "is-ko-point" : "",
                                            ].filter(Boolean).join(" ")}
                                            aria-disabled={disabled}
                                            style={disabled ? { cursor: "default" } : undefined}
                                            aria-label={`${komiPointLabel(point, position.size)}${stone ? `, ${sideName(stone)} stone` : isForbidden ? ", temporarily forbidden by ko" : ", empty"}${isRecommended ? ", recommended move" : ""}`}
                                            title={`${komiPointLabel(point, position.size)}${isRecommended ? " · recommended" : ""}${isForbidden ? " · cannot immediately recapture here" : ""}`}
                                            onFocus={() => setFocusedPoint(point)}
                                            onKeyDown={(event) => handleBoardKeyDown(event, displayRow, column)}
                                            onClick={() => playAt(point)}
                                        >
                                            {stone ? (
                                                <span className={`komi-stone is-${stone}`}>
                                                    <span>{moveNumbers.get(point) ?? ""}</span>
                                                </span>
                                            ) : isRecommended ? (
                                                <span className="komi-recommend-marker" aria-hidden="true"><span /></span>
                                            ) : null}
                                        </button>
                                    );
                                });
                            })}
                        </div>
                    </div>

                    <div className="komi-board-foot">
                        <p style={{ fontSize: "11px" }}>{captureSummary(position, legalPoints.size, isDrawn)} · Arrow keys move focus across intersections.</p>
                        <div className="komi-legend" style={{ fontSize: "11px" }}>
                            <span><i className="is-you" /> You</span>
                            <span><i className="is-house" /> House</span>
                            {position.forbiddenPoints.length > 0 && <span className="komi-ko-legend">Ko point blocked for this turn</span>}
                        </div>
                    </div>
                </section>

                <aside className="komi-side-panel">
                    <section className={`komi-recommendation-card${isDrawn ? " is-draw" : currentSideBlocked ? " is-blocked" : ""}`}>
                        <div className="komi-card-topline">
                            <span className="komi-card-kicker" style={{ fontSize: "11px" }}>{!practiceMode && position.toMove === "house" && !position.winner ? "HOUSE TURN" : "BEST MOVE"}</span>
                            {recommendation && <span className={`komi-recommend-kind is-${recommendation.kind}`} style={{ fontSize: "11px" }}>{recommendation.kind === "corner-trap" ? "PUBLISHED LINE" : "TACTICAL"}</span>}
                        </div>
                        {position.winner ? (
                            <>
                                <h2>{sideName(position.winner)} wins</h2>
                                <p style={{ fontSize: "12px" }}>The match is complete at {position.captures[position.winner]} captures.</p>
                            </>
                        ) : isDrawn ? (
                            <>
                                <h2>Draw detected</h2>
                                <p style={{ fontSize: "12px" }}>No legal placements remain and neither side reached 10 captures. Restart to play again.</p>
                                <button type="button" className="komi-apply-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]" style={{ fontSize: "12px" }} onClick={restartMatch}>Restart match</button>
                            </>
                        ) : currentSideBlocked ? (
                            <>
                                <h2>{sideName(position.toMove)} has no legal move</h2>
                                <p style={{ fontSize: "12px" }}>This match cannot progress on the current turn under the modeled rules. If you’re trying to win, restart now.</p>
                                <button type="button" className="komi-apply-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]" style={{ fontSize: "12px" }} onClick={restartMatch}>Restart match</button>
                            </>
                        ) : !practiceMode && position.toMove === "house" ? (
                            <>
                                <h2>Record the House stone</h2>
                                <p style={{ fontSize: "12px" }}>Select the intersection where the House placed its stone. Captures, the ko point, and the next recommendation will update automatically.</p>
                            </>
                        ) : recommendation ? (
                            <>
                                <div className="komi-best-coordinate">{komiPointLabel(recommendation.point, position.size)}</div>
                                <h2>{recommendation.title}</h2>
                                <p style={{ fontSize: "12px" }}>{recommendation.reason}</p>
                                <div className="komi-recommendation-action-slot">
                                    {practiceMode && position.toMove === "house" ? (
                                        <div className="komi-cpu-note" style={{ fontSize: "11px" }}>CPU picks legal moves and one-move capture threats; it does not mimic the House’s hidden policy.</div>
                                    ) : (
                                        <button
                                            type="button"
                                            className="komi-apply-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                            style={{ fontSize: "12px" }}
                                            disabled={position.toMove !== "you" || practiceHouseTurn}
                                            onClick={applyRecommendation}
                                        >
                                            Play recommended move ({komiPointLabel(recommendation.point, position.size)})
                                        </button>
                                    )}
                                </div>
                            </>
                        ) : (
                            <>
                                <h2>No legal move found</h2>
                                <p style={{ fontSize: "12px" }}>The board has no open point that keeps your stones alive under the modeled rules.</p>
                            </>
                        )}
                        {!position.winner && !isDrawn && !currentSideBlocked && (
                            <>
                                <div
                                    className={`komi-win-chance-row${winEstimateIsPending ? " is-updating" : ""}`}
                                    role="status"
                                    aria-live="polite"
                                >
                                    <span className="sr-only">{winEstimateAnnouncement}</span>
                                    <div className="komi-win-chance" aria-hidden="true">
                                        <strong>{visibleWinEstimate
                                            ? `${visibleWinEstimate.guaranteedWin ? 100 : Math.min(99, Math.round(visibleWinEstimate.winProbability * 100))}%`
                                            : "—"}</strong>
                                        <span style={{ fontSize: "11px" }}>{winEstimateLabel}</span>
                                    </div>
                                    <span className="komi-estimate-caption" style={{ fontSize: "11px" }} aria-hidden="true">{winEstimateCaption}</span>
                                </div>
                                <details className="komi-estimate-details">
                                    <summary style={{ fontSize: "11px" }}>How the estimate works</summary>
                                    <p style={{ fontSize: "11px" }}>After the recommended move, the solver enumerates every legal immediate House reply and weights each reply equally. It runs one seeded continuation from each reply; You follows the recommended line, and later House turns use {practiceMode ? `${difficulty} CPU` : "a balanced local policy"}. The percentage is winning continuations divided by legal replies checked, not a complete game-tree proof. A 100% chance appears only when a move immediately reaches ten captures and ends the match.</p>
                                </details>
                            </>
                        )}
                    </section>

                    <details className="komi-rules-card">
                        <summary style={{ fontSize: "12px" }}>Rules modeled</summary>
                        <ul style={{ fontSize: "11px" }}>
                            <li>Only orthogonal neighbors connect or surround stones; diagonals do not count.</li>
                            <li>A connected group is captured when it has no open adjacent intersections.</li>
                            <li>The next move cannot immediately replay a point captured on the previous turn.</li>
                            <li>The first side to capture 10 stones wins. A move that suicides without capturing is blocked.</li>
                        </ul>
                        <div className="komi-source-links">
                            <a href="https://wiki.warframe.com/w/Komi" target="_blank" rel="noopener noreferrer" style={{ fontSize: "11px" }}>Komi Wiki</a>
                            <a href="https://www.warframe.com/en/patch-notes/pc/33-0-0" target="_blank" rel="noopener noreferrer" style={{ fontSize: "11px" }}>Update 33 rules</a>
                        </div>
                    </details>

                    <section className={`komi-strategy-card${showStrategy ? " is-open" : ""}`}>
                        <button
                            type="button"
                            className="komi-strategy-toggle min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            onClick={() => setShowStrategy((shown) => !shown)}
                            aria-expanded={showStrategy}
                        >
                            <span><small style={{ fontSize: "11px" }}>DUVIRI 9×9</small><strong style={{ fontSize: "12px" }}>Corner trap sequence</strong></span>
                            <span aria-hidden="true">{showStrategy ? "−" : "+"}</span>
                        </button>
                        {showStrategy && (
                            <ol className="komi-strategy-list">
                                <li style={{ fontSize: "11px" }}><b>1</b><span>You: <strong style={{ fontSize: "11px" }}>A1</strong>. The House usually replies at B1 or A2.</span></li>
                                <li style={{ fontSize: "11px" }}><b>2</b><span>You: <strong style={{ fontSize: "11px" }}>B2</strong>; let the House capture A1.</span></li>
                                <li style={{ fontSize: "11px" }}><b>3</b><span>You: <strong style={{ fontSize: "11px" }}>A3</strong>; the House is expected to return to A1.</span></li>
                                <li style={{ fontSize: "11px" }}><b>4</b><span>Play <strong style={{ fontSize: "11px" }}>C2 → H2</strong> as the House mirrors along row one.</span></li>
                                <li style={{ fontSize: "11px" }}><b>5</b><span>You: <strong style={{ fontSize: "11px" }}>I3</strong>, House: I1, then you: <strong style={{ fontSize: "11px" }}>I2</strong>.</span></li>
                            </ol>
                        )}
                        <p className="komi-strategy-caveat" style={{ fontSize: "11px" }}>This community-reported line depends on the House making the expected replies. If it deviates, the recommendation switches to board tactics.</p>
                    </section>
                </aside>
            </div>
        </div>
    );
}
