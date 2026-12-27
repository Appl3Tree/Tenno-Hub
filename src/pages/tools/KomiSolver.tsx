import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import "./miniGames.css";
import {
    chooseKomiPracticeMove,
    createKomiPosition,
    KOMI_CAPTURE_TARGET,
    getKomiLegalMoves,
    getKomiRecommendation,
    komiPointLabel,
    otherKomiSide,
    playKomiMove,
    type KomiBoardSize,
    type KomiDifficulty,
    type KomiMoveError,
    type KomiPosition,
    type KomiSide,
    type KomiWinEstimate,
} from "../../domain/logic/komiSolver";
import { MiniGameSolverClient } from "../../domain/logic/miniGameSolverClient";
import MiniGameTrainingDrawer from "../../components/MiniGameTrainingDrawer";
import {
    KOMI_PRACTICE_DRILLS,
    KOMI_TRAINING_LESSONS,
    loadMiniGameStats,
    MINI_GAME_TRAINING_STORAGE_KEY,
    recordKomiPracticeOutcomeWithToken,
    resetMiniGameStats,
    retractKomiPracticeOutcome,
    updateMiniGameStats,
    type MiniGameId,
    type MiniGameRetractionToken,
    type MiniGameStatsStore,
} from "../../domain/logic/miniGameTraining";

const FILES = "ABCDEFGHI";

const KOMI_DRILL_SUMMARIES = KOMI_PRACTICE_DRILLS.map((drill) => ({
    id: drill.id,
    title: drill.title,
    badge: `${drill.boardSize}×${drill.boardSize} · ${drill.difficulty.charAt(0).toUpperCase() + drill.difficulty.slice(1)}`,
    objective: drill.objective,
    hint: drill.hint,
}));

const MOVE_ERROR_TEXT: Record<KomiMoveError, string> = {
    finished: "This match is already over.",
    "outside-board": "That point is outside the board.",
    occupied: "A stone already occupies that point.",
    ko: "A point captured on the last move cannot be replayed immediately.",
    suicide: "That move would leave your connected stones with no liberties.",
};

function sideName(side: KomiSide): string {
    return side === "you" ? "You" : "House";
}

function moveMessage(side: KomiSide, point: number, size: KomiBoardSize, capturedCount: number): string {
    const move = `${sideName(side)} played ${komiPointLabel(point, size)}`;
    return capturedCount > 0 ? `${move} and captured ${capturedCount} ${capturedCount === 1 ? "stone" : "stones"}.` : `${move}.`;
}

interface KomiMatch {
    position: KomiPosition;
    undoStack: KomiPosition[];
    initialMoveCount: number;
    practiceDifficulty: KomiDifficulty;
    mixedDifficulty: boolean;
}

const INITIAL_STATUS = "Choose an intersection to record the next stone.";

export default function KomiSolver() {
    const [manual, setManual] = useState<KomiMatch>(() => ({
        position: createKomiPosition(),
        undoStack: [],
        initialMoveCount: 0,
        practiceDifficulty: "balanced",
        mixedDifficulty: false,
    }));
    const [practice, setPractice] = useState<KomiMatch | null>(null);
    const [difficulty, setDifficulty] = useState<KomiDifficulty>("balanced");
    const [status, setStatus] = useState(INITIAL_STATUS);
    const [showStrategy, setShowStrategy] = useState(true);
    const [estimateResult, setEstimateResult] = useState<{ position: KomiPosition; key: string; estimate: KomiWinEstimate | null } | null>(null);
    const [focusedPoint, setFocusedPoint] = useState(0);
    const [trainingStats, setTrainingStats] = useState<MiniGameStatsStore>(() => loadMiniGameStats());
    const pointButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const solverRef = useRef<MiniGameSolverClient>(null);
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
    const activeMatch = practice ?? manual;
    const { position, undoStack } = activeMatch;
    const { board, toMove, captures, forbiddenPoints, winner } = position;
    const legalPoints = useMemo(() => new Set(getKomiLegalMoves(position)), [position]);
    const currentSideBlocked = !winner && legalPoints.size === 0;
    const bothSidesBlocked = useMemo(() => currentSideBlocked &&
        getKomiLegalMoves({ ...position, toMove: otherKomiSide(position.toMove) }).length === 0,
    [currentSideBlocked, position]);
    const recommendation = useMemo(() => toMove === "you" && legalPoints.size > 0
        ? getKomiRecommendation(position) : null, [legalPoints, position, toMove]);
    const recommendedPoint = recommendation?.point;
    const housePolicy = practiceMode ? difficulty : "balanced";
    const estimateKey = useMemo(() => {
        let stones = "";
        for (const stone of board) stones += stone === null ? "." : stone[0];
        return `${stones}:${toMove}:${captures.you}:${captures.house}:${forbiddenPoints.join(",")}:${housePolicy}`;
    }, [board, toMove, captures, forbiddenPoints, housePolicy]);
    // The board key excludes move history, but the conditional corner line still depends on the recorded sequence.
    const isCurrentEstimate = estimateResult?.key === estimateKey && estimateResult.position === position;
    const visibleEstimate = isCurrentEstimate ? estimateResult.estimate : null;
    const winEstimateIsUpdating = recommendedPoint !== undefined && !isCurrentEstimate;
    const immediateCaptureWin = visibleEstimate?.immediateCaptureWin ?? false;
    const estimatePercent = immediateCaptureWin ? 100
        : visibleEstimate && visibleEstimate.responsesChecked > 0 ? Math.min(99, Math.round(visibleEstimate.winProbability * 100)) : null;
    const winEstimateCaption = toMove === "house"
        ? practiceMode ? "Local House is moving" : "Awaiting House move"
        : winEstimateIsUpdating ? "Calculating local estimate…"
            : immediateCaptureWin ? "Immediate capture wins"
                : visibleEstimate
                    ? visibleEstimate.responsesChecked > 0
                        ? `${visibleEstimate.winningResponses}/${visibleEstimate.responsesChecked} legal replies`
                        : "No legal House replies · modeled lock"
                    : "Estimate unavailable";

    useEffect(() => {
        const solver = solverRef.current;
        if (!solver || recommendedPoint === undefined) return;
        let current = true;
        const timeout = window.setTimeout(() => {
            void solver.estimateKomi(position, recommendedPoint, housePolicy).then(
                (estimate) => {
                    if (current && estimate !== undefined) setEstimateResult({ position, key: estimateKey, estimate });
                },
                () => {
                    if (current) setEstimateResult({ position, key: estimateKey, estimate: null });
                },
            );
        }, 100);
        return () => {
            current = false;
            window.clearTimeout(timeout);
            solver.cancel();
        };
    }, [estimateKey, housePolicy, position, recommendedPoint]);
    const moveNumbers = useMemo(() => {
        const numbers = new Map<number, number>();
        position.moves.forEach((move, index) => numbers.set(move.point, index + 1));
        return numbers;
    }, [position.moves]);

    const practiceHouseTurn = practiceMode && toMove === "house" && !winner && !currentSideBlocked;
    useEffect(() => {
        if (!practice || !practiceHouseTurn) return;
        const timeout = window.setTimeout(() => {
            const point = chooseKomiPracticeMove(position, difficulty);
            if (point === null) return;
            const result = playKomiMove(position, point);
            if (!result.ok) return;
            // In practice the user's last placement and the local opponent's response undo together.
            setPractice((current) => current === practice ? { ...practice, position: result.position } : current);
            setStatus(moveMessage("house", point, position.size, result.capturedCount));
        }, 420);
        return () => window.clearTimeout(timeout);
    }, [difficulty, position, practice, practiceHouseTurn]);

    const setMatch = practiceMode ? setPractice : setManual;

    function playAt(point: number) {
        if (practiceMode && toMove === "house") {
            setStatus("This is the local House's turn.");
            return;
        }
        const result = playKomiMove(position, point);
        if (!result.ok) {
            setStatus(`${komiPointLabel(point, position.size)}: ${MOVE_ERROR_TEXT[result.reason]}`);
            return;
        }
        setMatch({ ...activeMatch, position: result.position, undoStack: [...undoStack, position] });
        setStatus(moveMessage(toMove, point, position.size, result.capturedCount));
    }

    function applyRecommendation() {
        if (recommendedPoint !== undefined) playAt(recommendedPoint);
    }

    function undoMove() {
        const previous = undoStack.at(-1);
        if (!previous) return;
        if (practiceMode) {
            const matchId = practiceMatchIdRef.current;
            if (retractableTokenRef.current?.matchId === matchId) {
                const { token } = retractableTokenRef.current;
                retractableTokenRef.current = null;
                const next = updateMiniGameStats((latest) => retractKomiPracticeOutcome(latest, token));
                setTrainingStats(next);
            }
            if (recordedPracticeMatchIdRef.current === matchId) {
                recordedPracticeMatchIdRef.current = null;
            }
        }
        setMatch({ ...activeMatch, position: previous, undoStack: undoStack.slice(0, -1) });
        setStatus(`Last ${practiceMode ? "practice turn" : "action"} undone. ${sideName(previous.toMove)} to move.`);
    }

    function resetMatch(size: KomiBoardSize = position.size) {
        if (practiceMode) {
            practiceMatchIdRef.current += 1;
            retractableTokenRef.current = null;
        }
        setMatch({
            position: createKomiPosition(size),
            undoStack: [],
            initialMoveCount: 0,
            practiceDifficulty: difficulty,
            mixedDifficulty: false,
        });
        setFocusedPoint(0);
        setStatus(practiceMode ? "New practice match · You play first." : "New match · You play first.");
    }

    function setNextSide(side: KomiSide) {
        if (practiceMode || winner || toMove === side) return;
        setManual({ ...manual, position: { ...position, toMove: side }, undoStack: [...undoStack, position] });
        setStatus(`${sideName(side)} is set to move next.`);
    }

    function beginPractice() {
        if (practiceMode) return;
        practiceMatchIdRef.current += 1;
        retractableTokenRef.current = null;
        setPractice({
            position: createKomiPosition(position.size),
            undoStack: [],
            initialMoveCount: 0,
            practiceDifficulty: difficulty,
            mixedDifficulty: false,
        });
        setFocusedPoint(0);
        setStatus("Practice match started · You play first.");
    }

    function handleLoadDrill(drillId: string) {
        const drill = KOMI_PRACTICE_DRILLS.find((entry) => entry.id === drillId);
        if (!drill) return;
        practiceMatchIdRef.current += 1;
        retractableTokenRef.current = null;
        setDifficulty(drill.difficulty);
        setPractice({
            position: drill.position,
            undoStack: [],
            initialMoveCount: drill.position.moves.length,
            practiceDifficulty: drill.difficulty,
            mixedDifficulty: false,
        });
        setFocusedPoint(0);
        setStatus(`Drill loaded: ${drill.title}. ${drill.objective}`);
    }

    function handleResetTrainingStats(scope: MiniGameId | "all") {
        if (scope === "all" || scope === "komi") {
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
            if (latest.komi.overall.played === 0) {
                retractableTokenRef.current = null;
            }
        }
        window.addEventListener("storage", handleStorage);
        return () => window.removeEventListener("storage", handleStorage);
    }, []);

    useEffect(() => {
        if (!practice) return;
        if (winner === null && !bothSidesBlocked) return;
        const matchId = practiceMatchIdRef.current;
        if (recordedPracticeMatchIdRef.current === matchId) return;
        recordedPracticeMatchIdRef.current = matchId;
        const outcome = winner === "you" ? "win" : winner === "house" ? "loss" : "draw";
        const playedMoves = Math.max(0, position.moves.length - practice.initialMoveCount);
        let token: MiniGameRetractionToken | null = null;
        const next = updateMiniGameStats((latest) => {
            const recorded = recordKomiPracticeOutcomeWithToken(latest, {
                outcome,
                boardSize: position.size,
                difficulty: practice.practiceDifficulty,
                mixedDifficulty: practice.mixedDifficulty,
                moves: playedMoves,
            });
            token = recorded.token;
            return recorded.store;
        });
        if (token) {
            retractableTokenRef.current = { matchId, token };
        }
        setTrainingStats(next);
    }, [bothSidesBlocked, position.moves.length, position.size, practice, winner]);

    function trackMatch() {
        if (!practiceMode) return;
        setPractice(null);
        setFocusedPoint(0);
        setStatus(`Tracked match restored. ${sideName(manual.position.toMove)} to move.`);
    }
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

    const terminalStatus = winner
        ? `${sideName(winner)} wins with ${captures[winner]} captures.`
        : bothSidesBlocked ? "Modeled lock: neither side has a legal placement under the modeled rules."
            : currentSideBlocked ? `Modeled lock: ${sideName(toMove)} has no legal placement under the modeled rules.`
                : null;
    const winEstimateAnnouncement = immediateCaptureWin
        ? "Immediate capture wins: this move reaches ten captures under the modeled rules."
        : estimatePercent !== null ? `Local win estimate: ${estimatePercent} percent.` : winEstimateCaption;

    return (
        <div className="komi-page max-w-full overflow-x-hidden">
            <header className="komi-header">
                <div className="komi-header-copy">
                    <p className="komi-eyebrow" style={{ fontSize: "11px" }}>MINI GAMES <span>/</span> DUVIRI</p>
                    <h1>Komi Solver</h1>
                    <p style={{ fontSize: "12px" }}>Track the board, try the conditional A1 corner trap, or practice against a local opponent.</p>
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
                    <strong>{captures.you}<small> / {KOMI_CAPTURE_TARGET}</small></strong>
                    <span className="komi-score-caption" style={{ fontSize: "11px" }}>captures</span>
                </div>
                <div className="komi-turn-indicator min-w-0">
                    <span
                        style={{ fontSize: "11px" }}
                        className={bothSidesBlocked ? "komi-turn-pill is-draw" : winner || currentSideBlocked ? "komi-turn-pill is-finished" : `komi-turn-pill is-${toMove}`}
                    >
                        {winner ? "MATCH OVER" : bothSidesBlocked ? "MODELED LOCK" : currentSideBlocked ? "NO LEGAL PLACEMENT" : practiceHouseTurn ? "HOUSE THINKING" : `${sideName(toMove).toUpperCase()} TO MOVE`}
                    </span>
                    {winner ? <strong style={{ fontSize: "11px" }}>{sideName(winner)} wins</strong> : <span style={{ fontSize: "11px" }}>{position.moves.length} stones played</span>}
                </div>
                <div className="komi-score-seat is-house">
                    <span className="komi-score-stone" aria-hidden="true" />
                    <span className="komi-score-name" style={{ fontSize: "11px" }}>HOUSE</span>
                    <strong>{captures.house}<small> / {KOMI_CAPTURE_TARGET}</small></strong>
                    <span className="komi-score-caption" style={{ fontSize: "11px" }}>captures</span>
                </div>
            </section>

            <div className="komi-mode-row flex-wrap">
                <div className="komi-mode-switch" role="group" aria-label="Komi mode">
                    <button
                        type="button"
                        style={{ fontSize: "12px" }}
                        className={(!practiceMode ? "is-active " : "") + "min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"}
                        onClick={trackMatch}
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
                            onChange={(event) => {
                                const nextDiff = event.target.value as KomiDifficulty;
                                setDifficulty(nextDiff);
                                setPractice((current) => {
                                    if (!current) return current;
                                    if (current.position.moves.length <= current.initialMoveCount) {
                                        return { ...current, practiceDifficulty: nextDiff, mixedDifficulty: false };
                                    }
                                    if (nextDiff !== current.practiceDifficulty) {
                                        return { ...current, mixedDifficulty: true };
                                    }
                                    return current;
                                });
                            }}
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
                            aria-pressed={toMove === "you"}
                            disabled={winner !== null}
                        >
                            You
                        </button>
                        <button
                            type="button"
                            style={{ fontSize: "12px" }}
                            className={(position.toMove === "house" ? "is-active " : "") + "min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"}
                            onClick={() => setNextSide("house")}
                            aria-pressed={toMove === "house"}
                            disabled={winner !== null}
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
                            <p role="status" aria-live="polite" style={{ fontSize: "12px" }}>{status}{terminalStatus ? ` ${terminalStatus}` : ""}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {recommendation ? (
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
                                return (
                                    <div key={rank} role="row" className="contents">
                                        {Array.from({ length: position.size }, (_, column) => {
                                            const point = (rank - 1) * position.size + column;
                                            const coordinate = komiPointLabel(point, position.size);
                                            const stone = board[point];
                                            const isRecommended = recommendedPoint === point;
                                            const isForbidden = forbiddenPoints.includes(point);
                                            const legal = legalPoints.has(point);
                                            const disabled = winner !== null || !legal || practiceHouseTurn;
                                            const pointState = stone ? `${sideName(stone)} stone` : isForbidden ? "temporarily forbidden by ko"
                                                : !winner && !legal ? "empty, placement would leave no liberties" : "empty";
                                            return (
                                                <div key={point} role="gridcell" className="contents">
                                                    <button
                                                        ref={(element) => { pointButtonRefs.current[point] = element; }}
                                                        type="button"
                                                        tabIndex={activeFocusedPoint === point ? 0 : -1}
                                                        className={[
                                                            "komi-point focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                            column === 0 ? "is-left-edge" : "",
                                                            column === position.size - 1 ? "is-right-edge" : "",
                                                            displayRow === 0 ? "is-top-edge" : "",
                                                            displayRow === position.size - 1 ? "is-bottom-edge" : "",
                                                            stone ? `has-${stone}-stone` : "",
                                                            isRecommended ? "is-recommended" : "",
                                                            isForbidden ? "is-ko-point" : "",
                                                        ].filter(Boolean).join(" ")}
                                                        aria-disabled={disabled}
                                                        style={disabled ? { cursor: "default" } : undefined}
                                                        aria-label={`${coordinate}, ${pointState}${isRecommended ? ", recommended move" : ""}`}
                                                        title={`${coordinate}${isRecommended ? " · recommended" : ""}${isForbidden ? " · cannot immediately recapture here" : ""}`}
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
                                                </div>
                                            );
                                        })}
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    <div className="komi-board-foot">
                        <p style={{ fontSize: "11px" }}>{terminalStatus ?? `${sideName(toMove)} to move · ${legalPoints.size} legal ${legalPoints.size === 1 ? "point" : "points"}.`} Arrow keys move focus across intersections.</p>
                        <div className="komi-legend" style={{ fontSize: "11px" }}>
                            <span><i className="is-you" /> You</span>
                            <span><i className="is-house" /> House</span>
                            {position.forbiddenPoints.length > 0 && <span className="komi-ko-legend">Ko point blocked for this turn</span>}
                        </div>
                    </div>
                </section>

                <aside className="komi-side-panel">
                    <section className={`komi-recommendation-card${bothSidesBlocked ? " is-draw" : currentSideBlocked ? " is-blocked" : ""}`}>
                        <div className="komi-card-topline">
                            <span className="komi-card-kicker" style={{ fontSize: "11px" }}>{toMove === "house" && !winner ? "HOUSE TURN" : "SUGGESTED MOVE"}</span>
                            {recommendation && <span className={`komi-recommend-kind is-${recommendation.kind}`} style={{ fontSize: "11px" }}>{recommendation.kind === "corner-trap" ? "CONDITIONAL LINE" : "TACTICAL"}</span>}
                        </div>
                        {winner ? (
                            <>
                                <h2>{sideName(winner)} wins</h2>
                                <p style={{ fontSize: "12px" }}>The match is complete at {captures[winner]} captures.</p>
                            </>
                        ) : currentSideBlocked ? (
                            <>
                                <h2>{bothSidesBlocked ? "Both sides are blocked" : `${sideName(toMove)} has no legal placement`}</h2>
                                <p style={{ fontSize: "12px" }}>This is a local lock under the modeled rules, not a confirmed in-game draw rule. Undo or restart to continue.</p>
                                <button type="button" className="komi-apply-button min-h-11 focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]" style={{ fontSize: "12px" }} onClick={() => resetMatch()}>Restart match</button>
                            </>
                        ) : toMove === "house" ? (
                            <>
                                <h2>{practiceHouseTurn ? "Local House turn" : "Record the House stone"}</h2>
                                <p style={{ fontSize: "12px" }}>{practiceHouseTurn
                                    ? "The practice opponent uses a local policy, not the hidden in-game House policy."
                                    : "Select the intersection where the House placed its stone. Captures, ko points, and the next recommendation update automatically."}</p>
                            </>
                        ) : recommendation ? (
                            <>
                                <div className="komi-best-coordinate">{komiPointLabel(recommendation.point, position.size)}</div>
                                <h2>{recommendation.title}</h2>
                                <p style={{ fontSize: "12px" }}>{recommendation.reason}</p>
                            </>
                        ) : null}
                        {!winner && !currentSideBlocked && (
                            <>
                                <div
                                    className={`komi-win-chance-row${winEstimateIsUpdating ? " is-updating" : ""}`}
                                    role="status"
                                    aria-live="polite"
                                >
                                    <span className="sr-only">{winEstimateAnnouncement}</span>
                                    <div className="komi-win-chance" aria-hidden="true">
                                        <strong>{estimatePercent === null ? "—" : `${estimatePercent}%`}</strong>
                                        <span style={{ fontSize: "11px" }}>{immediateCaptureWin ? "MODELED WIN" : "LOCAL WIN ESTIMATE"}</span>
                                    </div>
                                    <span className="komi-estimate-caption" style={{ fontSize: "11px" }} aria-hidden="true">{winEstimateCaption}</span>
                                </div>
                                <details className="komi-estimate-details">
                                    <summary style={{ fontSize: "11px" }}>How the estimate works</summary>
                                    <p style={{ fontSize: "11px" }}>The estimate is based on the share of equally weighted legal House replies whose seeded local continuation ends in your win. Later House moves use the {housePolicy} local policy. This is a heuristic, not a game-tree proof or a simulation of Warframe’s hidden CPU policy. 100% is reserved for a move that reaches ten captures immediately.</p>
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
                                <li style={{ fontSize: "11px" }}><b>1</b><span>Try <strong style={{ fontSize: "11px" }}>A1</strong>. Continue this line only if the House replies at B1 or A2.</span></li>
                                <li style={{ fontSize: "11px" }}><b>2</b><span>Try <strong style={{ fontSize: "11px" }}>B2</strong>; continue if the House captures A1.</span></li>
                                <li style={{ fontSize: "11px" }}><b>3</b><span>Try <strong style={{ fontSize: "11px" }}>A3</strong>; continue if the House returns to A1.</span></li>
                                <li style={{ fontSize: "11px" }}><b>4</b><span>Play <strong style={{ fontSize: "11px" }}>C2 → H2</strong> only while the House mirrors along row one.</span></li>
                                <li style={{ fontSize: "11px" }}><b>5</b><span>Try <strong style={{ fontSize: "11px" }}>I3</strong>, then <strong style={{ fontSize: "11px" }}>I2</strong> if the House plays I1.</span></li>
                            </ol>
                        )}
                        <p className="komi-strategy-caveat" style={{ fontSize: "11px" }}>The A1 corner trap is a community-reported heuristic, not a guaranteed win or a prediction of the hidden in-game CPU. If the House deviates, the recommendation switches to local board tactics.</p>
                    </section>
                </aside>
            </div>

            <MiniGameTrainingDrawer
                game="komi"
                stats={trainingStats}
                lessons={KOMI_TRAINING_LESSONS}
                drills={KOMI_DRILL_SUMMARIES}
                onLoadDrill={handleLoadDrill}
                onResetStats={handleResetTrainingStats}
            />
        </div>
    );
}
