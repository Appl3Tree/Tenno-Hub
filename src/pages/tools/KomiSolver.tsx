import { useEffect, useMemo, useState } from "react";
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
    const visibleWinEstimate = winEstimate && !(winEstimate.guaranteedWin && !isCurrentWinEstimate)
        ? winEstimate
        : null;
    const winEstimateLabel = visibleWinEstimate?.guaranteedWin
        ? "GUARANTEED WIN"
        : visibleWinEstimate && !isCurrentWinEstimate ? "LAST ESTIMATE" : "EST. WIN CHANCE";
    const winEstimateCaption = position.toMove === "house"
        ? practiceMode ? "House turn" : "Awaiting House move"
        : winEstimateIsUpdating
            ? visibleWinEstimate ? "Updating · previous estimate" : "Calculating estimate…"
            : visibleWinEstimate?.guaranteedWin
                ? "Immediate capture wins"
                : visibleWinEstimate ? `${visibleWinEstimate.samples} local rollouts` : "Estimate unavailable";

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
    const statusText = position.winner
        ? `${sideName(position.winner)} wins`
        : isDrawn
            ? "Draw detected · neither side can make a legal move."
            : currentSideBlocked
                ? `${sideName(position.toMove)} has no legal move · restart to avoid a stuck match.`
                : status || captureSummary(position, legalPoints.size, isDrawn);

    return (
        <div className="komi-page">
            <header className="komi-header">
                <div className="komi-header-copy">
                    <p className="komi-eyebrow">MINI GAMES <span>/</span> DUVIRI</p>
                    <h1>Komi Solver</h1>
                    <p>Track the board, follow the A1 trap, or practice against a local opponent.</p>
                </div>
                <div className="komi-header-actions">
                    <label className="komi-size-control">
                        <span>Board</span>
                        <select
                            aria-label="Komi board size"
                            value={position.size}
                            onChange={(event) => resetMatch(Number(event.target.value) as KomiBoardSize)}
                        >
                            <option value={9}>Duviri · 9×9</option>
                            <option value={5}>The Sacrifice · 5×5</option>
                        </select>
                    </label>
                    <button type="button" className="komi-quiet-button" onClick={undoMove} disabled={undoStack.length === 0}>
                        Undo
                    </button>
                    <button type="button" className="komi-quiet-button" onClick={() => resetMatch()}>
                        Reset
                    </button>
                </div>
            </header>

            <section className="komi-score-strip" aria-label="Capture score and turn">
                <div className="komi-score-seat is-you">
                    <span className="komi-score-stone" aria-hidden="true" />
                    <span className="komi-score-name">YOU</span>
                    <strong>{position.captures.you}<small> / 10</small></strong>
                    <span className="komi-score-caption">captures</span>
                </div>
                <div className="komi-turn-indicator">
                    <span className={position.winner || currentSideBlocked ? "komi-turn-pill is-finished" : isDrawn ? "komi-turn-pill is-draw" : `komi-turn-pill is-${position.toMove}`}>
                        {position.winner ? "MATCH OVER" : isDrawn ? "DRAW DETECTED" : currentSideBlocked ? "NO LEGAL MOVE" : practiceHouseTurn ? "HOUSE THINKING" : `${sideName(position.toMove).toUpperCase()} TO MOVE`}
                    </span>
                    {position.winner ? <strong>{sideName(position.winner)} wins</strong> : isDrawn ? <strong>Neither side can reach 10</strong> : <span>{position.moves.length} stones played</span>}
                </div>
                <div className="komi-score-seat is-house">
                    <span className="komi-score-stone" aria-hidden="true" />
                    <span className="komi-score-name">HOUSE</span>
                    <strong>{position.captures.house}<small> / 10</small></strong>
                    <span className="komi-score-caption">captures</span>
                </div>
            </section>

            <div className="komi-mode-row">
                <div className="komi-mode-switch" role="group" aria-label="Komi mode">
                    <button type="button" className={!practiceMode ? "is-active" : ""} onClick={() => setPracticeMode(false)} aria-pressed={!practiceMode}>
                        Track a match
                    </button>
                    <button type="button" className={practiceMode ? "is-active" : ""} onClick={beginPractice} aria-pressed={practiceMode}>
                        Practice vs CPU
                    </button>
                </div>
                {practiceMode ? (
                    <label className="komi-difficulty-control">
                        <span>CPU</span>
                        <select aria-label="Practice opponent difficulty" value={difficulty} onChange={(event) => setDifficulty(event.target.value as KomiDifficulty)}>
                            <option value="easy">Easy</option>
                            <option value="balanced">Balanced</option>
                            <option value="expert">Expert</option>
                        </select>
                    </label>
                ) : (
                    <div className="komi-turn-control" role="group" aria-label="Set who moves next">
                        <span>Next move</span>
                        <button type="button" className={position.toMove === "you" ? "is-active" : ""} onClick={() => setNextSide("you")} aria-pressed={position.toMove === "you"}>You</button>
                        <button type="button" className={position.toMove === "house" ? "is-active" : ""} onClick={() => setNextSide("house")} aria-pressed={position.toMove === "house"}>House</button>
                    </div>
                )}
            </div>

            <main className="komi-layout">
                <section className="komi-board-panel" aria-label="Komi board">
                    <div className="komi-board-panel-head">
                        <div>
                            <h2>{position.size} × {position.size} board</h2>
                            <p role="status" aria-live="polite">{statusText}</p>
                        </div>
                        <span className="komi-orthogonal-tag">ORTHOGONAL CAPTURES</span>
                    </div>

                    <div className="komi-coordinate-frame">
                        <div className="komi-axis-corner" />
                        <div className="komi-files" style={{ gridTemplateColumns: `repeat(${position.size}, minmax(0, 1fr))` }} aria-hidden="true">
                            {Array.from({ length: position.size }, (_, column) => <span key={FILES[column]}>{FILES[column]}</span>)}
                        </div>
                        <div className="komi-ranks" style={{ gridTemplateRows: `repeat(${position.size}, minmax(0, 1fr))` }} aria-hidden="true">
                            {Array.from({ length: position.size }, (_, row) => <span key={row}>{position.size - row}</span>)}
                        </div>
                                                <div
                            className="komi-board"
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
                                            type="button"
                                            className={[
                                                "komi-point",
                                                edgeClass,
                                                stone ? `has-${stone}-stone` : "",
                                                isRecommended ? "is-recommended" : "",
                                                isForbidden ? "is-ko-point" : "",
                                            ].filter(Boolean).join(" ")}
                                            disabled={disabled}
                                            aria-label={`${komiPointLabel(point, position.size)}${stone ? `, ${sideName(stone)} stone` : isForbidden ? ", temporarily forbidden by ko" : ", empty"}${isRecommended ? ", recommended move" : ""}`}
                                            title={`${komiPointLabel(point, position.size)}${isRecommended ? " · recommended" : ""}${isForbidden ? " · cannot immediately recapture here" : ""}`}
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
                        <p>{captureSummary(position, legalPoints.size, isDrawn)}</p>
                        <div className="komi-legend">
                            <span><i className="is-you" /> You</span>
                            <span><i className="is-house" /> House</span>
                            {position.forbiddenPoints.length > 0 && <span className="komi-ko-legend">Ko point blocked for this turn</span>}
                        </div>
                    </div>
                </section>

                <aside className="komi-side-panel">
                    <section className={`komi-recommendation-card${isDrawn ? " is-draw" : currentSideBlocked ? " is-blocked" : ""}`}>
                        <div className="komi-card-topline">
                            <span className="komi-card-kicker">{!practiceMode && position.toMove === "house" && !position.winner ? "HOUSE TURN" : "BEST MOVE"}</span>
                            {recommendation && <span className={`komi-recommend-kind is-${recommendation.kind}`}>{recommendation.kind === "corner-trap" ? "PUBLISHED LINE" : "TACTICAL"}</span>}
                        </div>
                        {position.winner ? (
                            <>
                                <h2>{sideName(position.winner)} wins</h2>
                                <p>The match is complete at {position.captures[position.winner]} captures.</p>
                            </>
                        ) : isDrawn ? (
                            <>
                                <h2>Draw detected</h2>
                                <p>Neither side has a legal placement, and neither reached 10 captures. The published rules don’t define a separate stalemate result, but this board is locked under the modeled rules. Restart to begin a winnable match.</p>
                                <button type="button" className="komi-apply-button" onClick={restartMatch}>Restart match</button>
                            </>
                        ) : currentSideBlocked ? (
                            <>
                                <h2>{sideName(position.toMove)} has no legal move</h2>
                                <p>This match cannot progress on the current turn under the modeled rules. If you’re trying to win, restart now.</p>
                                <button type="button" className="komi-apply-button" onClick={restartMatch}>Restart match</button>
                            </>
                        ) : !practiceMode && position.toMove === "house" ? (
                            <>
                                <h2>Record the House stone</h2>
                                <p>Click the intersection where the House placed its stone. Captures, the ko point, and the next recommendation will update automatically.</p>
                            </>
                        ) : recommendation ? (
                            <>
                                <div className="komi-best-coordinate">{komiPointLabel(recommendation.point, position.size)}</div>
                                <h2>{recommendation.title}</h2>
                                <p>{recommendation.reason}</p>
                                <div className="komi-recommendation-action-slot">
                                    {practiceMode && position.toMove === "house" ? (
                                        <div className="komi-cpu-note">The local practice CPU chooses a move from legal placements and one-move capture threats. It does not copy Warframe’s hidden opponent policy.</div>
                                    ) : (
                                        <button type="button" className="komi-apply-button" disabled={position.toMove !== "you" || practiceHouseTurn} onClick={applyRecommendation}>
                                            Play {komiPointLabel(recommendation.point, position.size)}
                                        </button>
                                    )}
                                </div>
                            </>
                        ) : (
                            <>
                                <h2>No legal move found</h2>
                                <p>The board has no open point that keeps your stones alive under the modeled rules.</p>
                            </>
                        )}
                        {!position.winner && !isDrawn && !currentSideBlocked && (
                            <>
                                <div
                                    className={`komi-win-chance-row${winEstimateIsUpdating ? " is-updating" : !isCurrentWinEstimate && visibleWinEstimate ? " is-stale" : ""}`}
                                    role="img"
                                    aria-live="polite"
                                    aria-label={winEstimateIsUpdating
                                        ? visibleWinEstimate
                                            ? `Updating. Previous estimated chance: ${Math.min(99, Math.round(visibleWinEstimate.winProbability * 100))} percent`
                                            : "Calculating your estimated win chance"
                                        : position.toMove === "house"
                                            ? visibleWinEstimate
                                                ? `Last estimate: ${Math.min(99, Math.round(visibleWinEstimate.winProbability * 100))} percent. Waiting for the House move.`
                                                : "Waiting for a player win estimate"
                                            : visibleWinEstimate?.guaranteedWin
                                                ? "Guaranteed win: this move immediately reaches ten captures"
                                                : visibleWinEstimate
                                                    ? `Estimated chance of You winning: ${Math.min(99, Math.round(visibleWinEstimate.winProbability * 100))} percent`
                                                    : "Estimate unavailable"}
                                >
                                    <div className="komi-win-chance">
                                        <strong>{visibleWinEstimate
                                            ? `${visibleWinEstimate.guaranteedWin ? 100 : Math.min(99, Math.round(visibleWinEstimate.winProbability * 100))}%`
                                            : "—"}</strong>
                                        <span>{winEstimateLabel}</span>
                                    </div>
                                    <span className="komi-estimate-caption">{winEstimateCaption}</span>
                                </div>
                                <details className="komi-estimate-details">
                                    <summary>How the estimate works</summary>
                                    <p>Ordinary percentages are smoothed results from seeded continuations after the recommended move. You follows the recommended tactical line; the House uses {practiceMode ? `${difficulty} CPU` : "a balanced local policy"}. Only simulated wins count as wins; draws and unfinished games count as non-wins. Because Warframe’s hidden AI policy is unknown, these are model estimates, not guaranteed real-game odds. A 100% chance appears only when a move immediately reaches ten captures and ends the match.</p>
                                </details>
                            </>
                        )}
                        <p className="komi-analysis-note">A 100% chance appears only when the recommended move immediately captures the tenth stone and ends the match. Other percentages are smoothed rollout estimates against an approximated House policy.</p>
                    </section>

                    <details className="komi-rules-card" open>
                        <summary>Rules modeled</summary>
                        <ul>
                            <li>Only orthogonal neighbors connect or surround stones; diagonals do not count.</li>
                            <li>A connected group is captured when it has no open adjacent intersections.</li>
                            <li>The next move cannot immediately replay a point captured on the previous turn.</li>
                            <li>The first side to capture 10 stones wins. A move that suicides without capturing is blocked.</li>
                        </ul>
                        <div className="komi-source-links">
                            <a href="https://warframe.fandom.com/wiki/Komi" target="_blank" rel="noreferrer">Komi Wiki</a>
                            <a href="https://www.warframe.com/en/patch-notes/pc/33-0-0" target="_blank" rel="noreferrer">Update 33 rules</a>
                        </div>
                    </details>

                    <section className={`komi-strategy-card${showStrategy ? " is-open" : ""}`}>
                        <button type="button" className="komi-strategy-toggle" onClick={() => setShowStrategy((shown) => !shown)} aria-expanded={showStrategy}>
                            <span><small>DUVIRI 9×9</small><strong>Corner trap sequence</strong></span>
                            <span aria-hidden="true">{showStrategy ? "−" : "+"}</span>
                        </button>
                        {showStrategy && (
                            <ol className="komi-strategy-list">
                                <li><b>1</b><span>You: <strong>A1</strong>. The House usually replies at B1 or A2.</span></li>
                                <li><b>2</b><span>You: <strong>B2</strong>; let the House capture A1.</span></li>
                                <li><b>3</b><span>You: <strong>A3</strong>; the House is expected to return to A1.</span></li>
                                <li><b>4</b><span>Play <strong>C2 → H2</strong> as the House mirrors along row one.</span></li>
                                <li><b>5</b><span>You: <strong>I3</strong>, House: I1, then you: <strong>I2</strong>.</span></li>
                            </ol>
                        )}
                        <p className="komi-strategy-caveat">This community-reported line depends on the House making the expected replies. If it deviates, the recommendation switches to board tactics.</p>
                    </section>
                </aside>
            </main>
        </div>
    );
}
