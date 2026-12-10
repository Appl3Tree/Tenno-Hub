export type KomiSide = "you" | "house";
export type KomiStone = KomiSide | null;
export type KomiBoardSize = 5 | 9;
export type KomiDifficulty = "easy" | "balanced" | "expert";

export const KOMI_CAPTURE_TARGET = 10;
export const KOMI_BOARD_SIZES: KomiBoardSize[] = [5, 9];

export interface KomiMove {
    point: number;
    side: KomiSide;
    capturedPoints: number[];
}

export interface KomiPosition {
    size: KomiBoardSize;
    board: KomiStone[];
    toMove: KomiSide;
    captures: Record<KomiSide, number>;
    /** Points captured on the previous move; the next player cannot immediately recapture there. */
    forbiddenPoints: number[];
    moves: KomiMove[];
    winner: KomiSide | null;
}

export type KomiMoveError = "finished" | "outside-board" | "occupied" | "ko" | "suicide";

export type KomiMoveResult =
    | { ok: true; position: KomiPosition; capturedCount: number }
    | { ok: false; reason: KomiMoveError };

export interface KomiRecommendation {
    point: number;
    score: number;
    capturedCount: number;
    kind: "corner-trap" | "capture" | "defense" | "shape";
    title: string;
    reason: string;
}

export interface KomiWinEstimate {
    /** Share of legal immediate House replies whose continuation ended in a You win. */
    winProbability: number;
    winningResponses: number;
    responsesChecked: number;
    /** True only when the recommended move immediately reaches the capture target. */
    guaranteedWin: boolean;
}

export function otherKomiSide(side: KomiSide): KomiSide {
    return side === "you" ? "house" : "you";
}

export function createKomiPosition(size: KomiBoardSize = 9, firstSide: KomiSide = "you"): KomiPosition {
    return {
        size,
        board: Array.from({ length: size * size }, () => null),
        toMove: firstSide,
        captures: { you: 0, house: 0 },
        forbiddenPoints: [],
        moves: [],
        winner: null,
    };
}

export function getKomiNeighbors(point: number, size: KomiBoardSize): number[] {
    if (!Number.isInteger(point) || point < 0 || point >= size * size) return [];
    const x = point % size;
    const y = Math.floor(point / size);
    const neighbors: number[] = [];
    if (x > 0) neighbors.push(point - 1);
    if (x < size - 1) neighbors.push(point + 1);
    if (y > 0) neighbors.push(point - size);
    if (y < size - 1) neighbors.push(point + size);
    return neighbors;
}

export function komiPointLabel(point: number, size: KomiBoardSize): string {
    if (!Number.isInteger(point) || point < 0 || point >= size * size) return "—";
    const letters = "ABCDEFGHI";
    return `${letters[point % size]}${Math.floor(point / size) + 1}`;
}

export function findKomiGroup(board: KomiStone[], point: number, size: KomiBoardSize): number[] {
    const side = board[point];
    if (!side) return [];
    const group = new Set<number>([point]);
    const pending = [point];
    while (pending.length > 0) {
        const current = pending.pop();
        if (current === undefined) continue;
        for (const neighbor of getKomiNeighbors(current, size)) {
            if (board[neighbor] === side && !group.has(neighbor)) {
                group.add(neighbor);
                pending.push(neighbor);
            }
        }
    }
    return [...group];
}

export function countKomiLiberties(board: KomiStone[], group: number[], size: KomiBoardSize): number {
    const liberties = new Set<number>();
    for (const point of group) {
        for (const neighbor of getKomiNeighbors(point, size)) {
            if (board[neighbor] === null) liberties.add(neighbor);
        }
    }
    return liberties.size;
}

export function playKomiMove(position: KomiPosition, point: number): KomiMoveResult {
    const { size, toMove } = position;
    if (position.winner) return { ok: false, reason: "finished" };
    if (!Number.isInteger(point) || point < 0 || point >= size * size) return { ok: false, reason: "outside-board" };
    if (position.board[point] !== null) return { ok: false, reason: "occupied" };
    if (position.forbiddenPoints.includes(point)) return { ok: false, reason: "ko" };

    const board = [...position.board];
    board[point] = toMove;
    const opponent = otherKomiSide(toMove);
    const visitedOpponentGroups = new Set<number>();
    const capturedPoints: number[] = [];

    for (const neighbor of getKomiNeighbors(point, size)) {
        if (board[neighbor] !== opponent || visitedOpponentGroups.has(neighbor)) continue;
        const group = findKomiGroup(board, neighbor, size);
        for (const member of group) visitedOpponentGroups.add(member);
        if (countKomiLiberties(board, group, size) === 0) capturedPoints.push(...group);
    }

    for (const capturedPoint of capturedPoints) board[capturedPoint] = null;

    const ownGroup = findKomiGroup(board, point, size);
    if (countKomiLiberties(board, ownGroup, size) === 0) return { ok: false, reason: "suicide" };

    const captures = { ...position.captures, [toMove]: position.captures[toMove] + capturedPoints.length };
    const winner = captures[toMove] >= KOMI_CAPTURE_TARGET ? toMove : null;
    const move: KomiMove = { point, side: toMove, capturedPoints };
    return {
        ok: true,
        capturedCount: capturedPoints.length,
        position: {
            ...position,
            board,
            toMove: otherKomiSide(toMove),
            captures,
            forbiddenPoints: capturedPoints,
            moves: [...position.moves, move],
            winner,
        },
    };
}

type LegalKomiMove = { point: number; result: Extract<KomiMoveResult, { ok: true }> };

function getKomiLegalMoveResults(position: KomiPosition): LegalKomiMove[] {
    if (position.winner) return [];
    const moves: LegalKomiMove[] = [];
    for (let point = 0; point < position.board.length; point += 1) {
        const result = playKomiMove(position, point);
        if (result.ok) moves.push({ point, result });
    }
    return moves;
}

export function getKomiLegalMoves(position: KomiPosition): number[] {
    return getKomiLegalMoveResults(position).map(({ point }) => point);
}

function rateKomiMove(
    position: KomiPosition,
    point: number,
    result: Extract<KomiMoveResult, { ok: true }>,
): KomiRecommendation {
    const next = result.position;
    const ownGroup = findKomiGroup(next.board, point, next.size);
    const ownLiberties = countKomiLiberties(next.board, ownGroup, next.size);
    const adjacent = getKomiNeighbors(point, position.size);
    const friendlyNeighbors = adjacent.filter((neighbor) => position.board[neighbor] === position.toMove).length;
    const enemyNeighbors = adjacent.filter((neighbor) => position.board[neighbor] === otherKomiSide(position.toMove)).length;
    const center = (position.size - 1) / 2;
    const x = point % position.size;
    const y = Math.floor(point / position.size);
    const centerBias = position.moves.length < 12 ? (position.size - Math.abs(x - center) - Math.abs(y - center)) * 0.35 : 0;

    let score = result.capturedCount * 100 + Math.min(ownLiberties, 5) * 1.6;
    score += friendlyNeighbors * 1.8 + enemyNeighbors * 1.25 + centerBias;
    if (ownLiberties === 1) score -= 12 + ownGroup.length * 1.5;
    if (ownLiberties === 2 && ownGroup.length > 1) score -= 3;
    if (result.capturedCount > 0) score += 8;
    if (next.winner === position.toMove) score += 100_000;

    const kind = result.capturedCount > 0 ? "capture" : ownLiberties <= 2 ? "defense" : "shape";
    const title = result.capturedCount > 0
        ? `Capture ${result.capturedCount} ${result.capturedCount === 1 ? "stone" : "stones"}`
        : kind === "defense"
            ? "Keep your group alive"
            : "Build a connected position";
    const reason = result.capturedCount > 0
        ? next.winner === position.toMove
            ? `This capture reaches ${KOMI_CAPTURE_TARGET} and wins the match.`
            : `Removing stones now also opens liberties around the new group.`
        : ownLiberties <= 2
            ? `Your connected group will have only ${ownLiberties} open ${ownLiberties === 1 ? "liberty" : "liberties"}; look for a way to extend or connect next.`
            : friendlyNeighbors > 0
                ? `Connects to ${friendlyNeighbors} friendly ${friendlyNeighbors === 1 ? "stone" : "stones"} while keeping ${ownLiberties} open ${ownLiberties === 1 ? "liberty" : "liberties"}.`
                : `Keeps ${ownLiberties} open liberties and expands toward the center.`;

    return { point, score, capturedCount: result.capturedCount, kind, title, reason };
}

interface RatedKomiAction {
    recommendation: KomiRecommendation;
    position: KomiPosition;
}

function getRatedKomiActions(position: KomiPosition): RatedKomiAction[] {
    return getKomiLegalMoveResults(position)
        .map(({ point, result }) => ({
            recommendation: rateKomiMove(position, point, result),
            position: result.position,
        }))
        .sort((a, b) => b.recommendation.score - a.recommendation.score
            || a.recommendation.point - b.recommendation.point);
}

/**
 * The published Duviri opening line exploits the NPC's expected capture-first replies.
 * It is only returned while every observed move still matches that line.
 */
export function getKomiCornerTrapMove(position: KomiPosition): number | null {
    if (position.size !== 9 || position.toMove !== "you" || position.winner) return null;
    const moves = position.moves;
    if (moves.length === 0) return 0; // A1
    if (moves[0]?.side !== "you" || moves[0].point !== 0) return null;
    if (moves.length === 1) return null;

    const firstHousePoint = moves[1]?.point;
    const b1 = 1;
    const a2 = 9;
    if (moves[1]?.side !== "house" || (firstHousePoint !== b1 && firstHousePoint !== a2)) return null;
    if (moves.length === 2) return 10; // B2

    if (moves[2]?.side !== "you" || moves[2].point !== 10) return null;
    const capturePoint = firstHousePoint === b1 ? a2 : b1;
    if (moves.length === 3) return null;
    if (moves[3]?.side !== "house" || moves[3].point !== capturePoint || !moves[3].capturedPoints.includes(0)) return null;
    if (moves.length === 4) return 18; // A3

    if (moves[4]?.side !== "you" || moves[4].point !== 18) return null;
    if (moves.length === 5) return null;
    if (moves[5]?.side !== "house" || moves[5].point !== 0) return null;

    for (let column = 2; column <= 7; column += 1) {
        const youMove = 6 + (column - 2) * 2;
        const houseMove = youMove + 1;
        if (moves.length <= youMove) return column + 9; // C2 through H2
        if (moves[youMove]?.side !== "you" || moves[youMove].point !== column + 9) return null;
        if (moves.length <= houseMove) return null;
        if (moves[houseMove]?.side !== "house" || moves[houseMove].point !== column) return null;
    }

    if (moves.length === 18) return 26; // I3
    if (moves.length === 19) return null;
    if (moves[18]?.side !== "you" || moves[18].point !== 26) return null;
    if (moves[19]?.side !== "house" || moves[19].point !== 8) return null;
    if (moves.length === 20) return 17; // I2 closes the row-one chain
    return null;
}

export function getKomiRecommendation(position: KomiPosition): KomiRecommendation | null {
    const trapPoint = getKomiCornerTrapMove(position);
    if (trapPoint !== null && !position.forbiddenPoints.includes(trapPoint)) {
        const hintByMoveCount: Record<number, { title: string; reason: string }> = {
            0: { title: "Start the corner trap", reason: "The published Duviri strategy opens at A1 and expects the House to answer at B1 or A2." },
            2: { title: "Bait the first capture", reason: "Play B2. The House is expected to capture your A1 stone at the other adjacent point." },
            4: { title: "Restart from A3", reason: "After A1 is captured, play A3. The House is expected to answer at A1." },
            6: { title: "Build the row-two line", reason: "Play C2, then continue through H2 while the House mirrors those stones along row one." },
            18: { title: "Set the right-side trap", reason: "Play I3. The published line expects the House to place I1." },
            20: { title: "Close the capture", reason: "Play I2 to surround the House's row-one stones and reach the ten-capture win condition." },
        };
        const line = hintByMoveCount[position.moves.length];
        return {
            point: trapPoint,
            score: 0,
            capturedCount: 0,
            kind: "corner-trap",
            title: line?.title ?? "Continue the corner trap",
            reason: line?.reason ?? `Follow the published line with ${komiPointLabel(trapPoint, position.size)}. The House's last move still matches the expected reply.`,
        };
    }

    return getRatedKomiActions(position)[0]?.recommendation ?? null;
}

export function chooseKomiPracticeMove(position: KomiPosition, difficulty: KomiDifficulty): number | null {
    if (difficulty === "easy") {
        const legal = getKomiLegalMoves(position);
        return legal.length > 0 ? legal[Math.floor(Math.random() * legal.length)] : null;
    }

    const rated = getRatedKomiActions(position).map(({ recommendation }) => recommendation);
    if (rated.length === 0) return null;
    if (difficulty === "expert") return rated[0].point;

    const shortlist = rated.slice(0, Math.min(5, rated.length));
    return shortlist[Math.floor(Math.random() * shortlist.length)].point;
}

function seededKomiRandom(seed: number): () => number {
    let value = seed >>> 0;
    return () => {
        value += 0x6d2b79f5;
        let mixed = value;
        mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

function chooseKomiRolloutMove(
    position: KomiPosition,
    difficulty: KomiDifficulty,
    random: () => number,
): number | null {
    if (difficulty === "easy") {
        const legal = getKomiLegalMoves(position);
        return legal.length > 0 ? legal[Math.floor(random() * legal.length)] : null;
    }

    const rated = getRatedKomiActions(position).map(({ recommendation }) => recommendation);
    if (rated.length === 0) return null;
    if (difficulty === "expert") return rated[0].point;

    const shortlist = rated.slice(0, Math.min(5, rated.length));
    return shortlist[Math.floor(random() * shortlist.length)].point;
}

function hashKomiEstimate(position: KomiPosition, firstMove: number, difficulty: KomiDifficulty): number {
    const serialized = JSON.stringify({ position, firstMove, difficulty });
    let hash = 2166136261;
    for (let index = 0; index < serialized.length; index += 1) {
        hash ^= serialized.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function simulateKomiContinuation(
    startingPosition: KomiPosition,
    houseDifficulty: KomiDifficulty,
    random: () => number,
): KomiSide | "draw" {
    let current = startingPosition;
    let turns = 0;
    const turnLimit = current.size * current.size * 2;

    while (!current.winner && turns < turnLimit) {
        const point = current.toMove === "you"
            ? getKomiRecommendation(current)?.point ?? null
            : chooseKomiRolloutMove(current, houseDifficulty, random);
        if (point === null) return "draw";
        const result = playKomiMove(current, point);
        if (!result.ok) return "draw";
        current = result.position;
        turns += 1;
    }

    return current.winner ?? "draw";
}

/**
 * Estimates win coverage by enumerating every legal immediate House reply after
 * the recommended move. Each reply is weighted equally and receives one seeded
 * continuation; later House turns use the selected local policy.
 */
export function estimateKomiWinChance(
    position: KomiPosition,
    firstMove: number,
    houseDifficulty: KomiDifficulty = "balanced",
): KomiWinEstimate | null {
    if (position.toMove !== "you" || position.winner) return null;
    const firstResult = playKomiMove(position, firstMove);
    if (!firstResult.ok) return null;
    if (firstResult.position.winner === "you") {
        return { winProbability: 1, winningResponses: 0, responsesChecked: 0, guaranteedWin: true };
    }

    const houseReplies = getKomiLegalMoveResults(firstResult.position);
    if (houseReplies.length === 0) {
        return { winProbability: 0, winningResponses: 0, responsesChecked: 0, guaranteedWin: false };
    }

    const baseSeed = hashKomiEstimate(position, firstMove, houseDifficulty);
    let winningResponses = 0;

    for (const { point: houseReply, result: houseResult } of houseReplies) {
        const outcome = houseResult.position.winner ?? simulateKomiContinuation(
            houseResult.position,
            houseDifficulty,
            seededKomiRandom(baseSeed + Math.imul(houseReply + 1, 0x9e3779b1)),
        );
        if (outcome === "you") winningResponses += 1;
    }

    return {
        winProbability: winningResponses / houseReplies.length,
        winningResponses,
        responsesChecked: houseReplies.length,
        guaranteedWin: false,
    };
}
