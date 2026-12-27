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
    /** Share of legal immediate House replies whose local continuation ended in a You win. */
    winProbability: number;
    winningResponses: number;
    responsesChecked: number;
    immediateCaptureWin: boolean;
}

export function otherKomiSide(side: KomiSide): KomiSide {
    return side === "you" ? "house" : "you";
}

export function createKomiPosition(size: KomiBoardSize = 9, firstSide: KomiSide = "you"): KomiPosition {
    return {
        size,
        board: Array<KomiStone>(size * size).fill(null),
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

const EMPTY = 0;
const YOU = 1;
const HOUSE = 2;
const NO_NEIGHBOR = 255;
type StoneSide = typeof YOU | typeof HOUSE;

function stoneSide(side: KomiSide): StoneSide {
    return side === "you" ? YOU : HOUSE;
}

function neighborTable(size: KomiBoardSize): Uint8Array {
    const table = new Uint8Array(size * size * 4).fill(NO_NEIGHBOR);
    for (let point = 0; point < size * size; point += 1) table.set(getKomiNeighbors(point, size), point * 4);
    return table;
}

const NEIGHBORS = { 5: neighborTable(5), 9: neighborTable(9) };

/** A trial mutates only this scratch board. Keep it to play the move or undo it to test the next point. */
class KomiBoardScan {
    readonly board: Uint8Array;
    readonly forbidden: Uint8Array;
    readonly group: Uint8Array;
    readonly captured: Uint8Array;
    private readonly neighbors: Uint8Array;
    private readonly pending: Uint8Array;
    private readonly seen: Uint32Array;
    private readonly checkedOpponents: Uint8Array;
    private readonly candidates: Uint8Array;
    private readonly candidateScores = new Float64Array(5);
    private readonly size: KomiBoardSize;
    private scanId = 0;
    groupSize = 0;
    liberties = 0;
    capturedCount = 0;
    friendlyNeighbors = 0;
    private enemyNeighbors = 0;

    constructor(stones: KomiStone[], size: KomiBoardSize, forbiddenPoints: number[] = []) {
        this.size = size;
        const length = size * size;
        this.board = Uint8Array.from(stones, (stone) => stone === null ? EMPTY : stoneSide(stone));
        this.forbidden = new Uint8Array(length);
        for (const point of forbiddenPoints) this.forbidden[point] = 1;
        this.group = new Uint8Array(length);
        this.captured = new Uint8Array(length);
        this.pending = new Uint8Array(length);
        this.seen = new Uint32Array(length);
        this.checkedOpponents = new Uint8Array(length);
        this.candidates = new Uint8Array(length);
        this.neighbors = NEIGHBORS[size];
    }

    scanGroup(point: number, stopAtLiberty = false): number {
        const { board, neighbors, pending, seen, group } = this;
        const side = board[point];
        const mark = ++this.scanId;
        let groupSize = 1;
        let pendingSize = 1;
        let liberties = 0;
        seen[point] = mark;
        group[0] = pending[0] = point;
        while (pendingSize > 0) {
            const from = pending[--pendingSize] * 4;
            for (let edge = from; edge < from + 4; edge += 1) {
                const neighbor = neighbors[edge];
                if (neighbor === NO_NEIGHBOR) break;
                if (seen[neighbor] === mark) continue;
                const stone = board[neighbor];
                if (stone === side) {
                    seen[neighbor] = mark;
                    group[groupSize++] = neighbor;
                    pending[pendingSize++] = neighbor;
                } else if (stone === EMPTY) {
                    if (stopAtLiberty) return 1;
                    seen[neighbor] = mark;
                    liberties += 1;
                }
            }
        }
        this.groupSize = groupSize;
        return liberties;
    }

    tryMove(point: number, side: StoneSide, rate = false): KomiMoveError | null {
        const { board, neighbors, forbidden, checkedOpponents, captured, group } = this;
        if (board[point] !== EMPTY) return "occupied";
        if (forbidden[point]) return "ko";
        board[point] = side;
        this.capturedCount = 0;
        this.friendlyNeighbors = 0;
        this.enemyNeighbors = 0;
        let touchesEmpty = false;
        const from = point * 4;
        for (let edge = from; edge < from + 4; edge += 1) {
            const neighbor = neighbors[edge];
            if (neighbor === NO_NEIGHBOR) break;
            const stone = board[neighbor];
            if (stone === EMPTY) touchesEmpty = true;
            else if (stone === side) this.friendlyNeighbors += 1;
            else {
                if (this.enemyNeighbors++ === 0) checkedOpponents.fill(0);
                if (checkedOpponents[neighbor]) continue;
                const liberties = this.scanGroup(neighbor);
                for (let index = 0; index < this.groupSize; index += 1) {
                    const member = group[index];
                    checkedOpponents[member] = 1;
                    if (liberties === 0) captured[this.capturedCount++] = member;
                }
            }
        }
        for (let index = 0; index < this.capturedCount; index += 1) board[captured[index]] = EMPTY;

        if (rate || (!touchesEmpty && this.capturedCount === 0)) {
            this.liberties = this.scanGroup(point, !rate);
            if (this.liberties === 0) {
                board[point] = EMPTY;
                return "suicide";
            }
        }
        return null;
    }

    undoTrial(point: number, side: StoneSide): void {
        this.board[point] = EMPTY;
        const opponent = side === YOU ? HOUSE : YOU;
        for (let index = 0; index < this.capturedCount; index += 1) this.board[this.captured[index]] = opponent;
    }

    updateKo(): void {
        this.forbidden.fill(0);
        for (let index = 0; index < this.capturedCount; index += 1) this.forbidden[this.captured[index]] = 1;
    }

    score(point: number, captures: number, moveCount: number): number {
        const center = (this.size - 1) / 2;
        const x = point % this.size;
        const y = Math.floor(point / this.size);
        const bias = moveCount < 12 ? (this.size - Math.abs(x - center) - Math.abs(y - center)) * 0.35 : 0;
        let score = this.capturedCount * 100 + Math.min(this.liberties, 5) * 1.6;
        score += this.friendlyNeighbors * 1.8 + this.enemyNeighbors * 1.25 + bias;
        if (this.liberties === 1) score -= 12 + this.groupSize * 1.5;
        if (this.liberties === 2 && this.groupSize > 1) score -= 3;
        if (this.capturedCount > 0) score += 8;
        if (captures + this.capturedCount >= KOMI_CAPTURE_TARGET) score += 100_000;
        return score;
    }

    chooseMove(side: StoneSide, captures: number, moveCount: number, difficulty: KomiDifficulty, random: () => number): number | null {
        const { candidates, candidateScores } = this;
        const rate = difficulty !== "easy";
        const limit = difficulty === "expert" ? 1 : 5;
        let count = 0;
        for (let point = 0; point < this.board.length; point += 1) {
            if (this.tryMove(point, side, rate)) continue;
            this.undoTrial(point, side);
            if (!rate) {
                candidates[count++] = point;
                continue;
            }
            const score = this.score(point, captures, moveCount);
            let index = count;
            while (index > 0 && score > candidateScores[index - 1]) index -= 1;
            if (index === limit) continue;
            count = Math.min(count + 1, limit);
            for (let next = count - 1; next > index; next -= 1) {
                candidates[next] = candidates[next - 1];
                candidateScores[next] = candidateScores[next - 1];
            }
            candidates[index] = point;
            candidateScores[index] = score;
        }
        return count === 0 ? null : candidates[difficulty === "expert" ? 0 : Math.floor(random() * count)];
    }
}

function scanPosition(position: KomiPosition): KomiBoardScan {
    return new KomiBoardScan(position.board, position.size, position.forbiddenPoints);
}

export function findKomiGroup(board: KomiStone[], point: number, size: KomiBoardSize): number[] {
    if (!board[point]) return [];
    const scan = new KomiBoardScan(board, size);
    scan.scanGroup(point);
    return Array.from(scan.group.subarray(0, scan.groupSize));
}

export function countKomiLiberties(board: KomiStone[], group: number[], size: KomiBoardSize): number {
    const seen = new Uint8Array(size * size);
    const neighbors = NEIGHBORS[size];
    let liberties = 0;
    for (const point of group) {
        const from = point * 4;
        for (let edge = from; edge < from + 4; edge += 1) {
            const neighbor = neighbors[edge];
            if (neighbor === NO_NEIGHBOR) break;
            if (!seen[neighbor] && board[neighbor] === null) {
                seen[neighbor] = 1;
                liberties += 1;
            }
        }
    }
    return liberties;
}

export function playKomiMove(position: KomiPosition, point: number): KomiMoveResult {
    const { size, toMove } = position;
    if (position.winner) return { ok: false, reason: "finished" };
    if (!Number.isInteger(point) || point < 0 || point >= size * size) return { ok: false, reason: "outside-board" };
    if (position.board[point] !== null) return { ok: false, reason: "occupied" };
    if (position.forbiddenPoints.includes(point)) return { ok: false, reason: "ko" };
    const scan = scanPosition(position);
    const error = scan.tryMove(point, stoneSide(toMove));
    if (error) return { ok: false, reason: error };

    const capturedPoints = Array.from(scan.captured.subarray(0, scan.capturedCount));
    const captures = { ...position.captures, [toMove]: position.captures[toMove] + scan.capturedCount };
    return {
        ok: true,
        capturedCount: scan.capturedCount,
        position: {
            size,
            board: Array.from(scan.board, (stone) => stone === EMPTY ? null : stone === YOU ? "you" : "house"),
            toMove: otherKomiSide(toMove),
            captures,
            forbiddenPoints: capturedPoints,
            moves: [...position.moves, { point, side: toMove, capturedPoints }],
            winner: captures[toMove] >= KOMI_CAPTURE_TARGET ? toMove : null,
        },
    };
}

export function getKomiLegalMoves(position: KomiPosition): number[] {
    const moves: number[] = [];
    if (position.winner) return moves;
    const scan = scanPosition(position);
    const side = stoneSide(position.toMove);
    for (let point = 0; point < scan.board.length; point += 1) {
        if (scan.tryMove(point, side)) continue;
        moves.push(point);
        scan.undoTrial(point, side);
    }
    return moves;
}

// A community-reported Duviri line, not an assumption that the hidden House policy follows it.
const CORNER_LINE = [0, 1, 10, 9, 18, 0, 11, 2, 12, 3, 13, 4, 14, 5, 15, 6, 16, 7, 26, 8, 17];
const B1_FIRST = 1;
const A2_FIRST = 2;

function advanceCornerLine(lines: number, index: number, point: number, side: StoneSide, capturedA1: boolean): number {
    if (!lines || side !== (index % 2 === 0 ? YOU : HOUSE)) return 0;
    if (index === 1) return lines & (point === 1 ? B1_FIRST : point === 9 ? A2_FIRST : 0);
    if (index === 3) return capturedA1 ? lines & (point === 9 ? B1_FIRST : point === 1 ? A2_FIRST : 0) : 0;
    return point === CORNER_LINE[index] ? lines : 0;
}

function matchingCornerLines(position: KomiPosition): number {
    if (position.size !== 9 || position.moves.length >= CORNER_LINE.length) return 0;
    let lines = B1_FIRST | A2_FIRST;
    for (let index = 0; lines && index < position.moves.length; index += 1) {
        const move = position.moves[index];
        lines = advanceCornerLine(lines, index, move.point, stoneSide(move.side), index === 3 && move.capturedPoints.includes(0));
    }
    return lines;
}

export function getKomiCornerTrapMove(position: KomiPosition): number | null {
    if (position.toMove !== "you" || position.winner || position.moves.length % 2 !== 0) return null;
    return matchingCornerLines(position) ? CORNER_LINE[position.moves.length] : null;
}

const CORNER_HINTS: Partial<Record<number, { title: string; reason: string }>> = {
    0: { title: "Start the corner trap", reason: "The community-reported line opens at A1 and continues only if the House replies at B1 or A2." },
    2: { title: "Bait the first capture", reason: "Play B2. The line continues if the House captures A1 from the other adjacent point." },
    4: { title: "Restart from A3", reason: "After A1 is captured, try A3. Continue this line only if the House returns to A1." },
    6: { title: "Build the row-two line", reason: "Play C2, then continue toward H2 only while the House mirrors those stones along row one." },
    18: { title: "Set the right-side trap", reason: "Try I3. The next step requires the House to place I1." },
    20: { title: "Close the row-one capture", reason: "Play I2 to surround the House's row-one stones." },
};

export function getKomiRecommendation(position: KomiPosition): KomiRecommendation | null {
    if (position.winner) return null;
    const scan = scanPosition(position);
    const side = stoneSide(position.toMove);
    const moveCount = position.moves.length;
    const captures = position.captures[position.toMove];
    const trapPoint = getKomiCornerTrapMove(position);
    if (trapPoint !== null && !scan.tryMove(trapPoint, side, true)) {
        const hint = CORNER_HINTS[moveCount];
        return {
            point: trapPoint,
            score: scan.score(trapPoint, captures, moveCount),
            capturedCount: scan.capturedCount,
            kind: "corner-trap",
            title: hint?.title ?? "Continue the corner trap",
            reason: hint?.reason ?? `The House's last move matched the community-reported line. Try ${komiPointLabel(trapPoint, position.size)} next.`,
        };
    }

    const point = scan.chooseMove(side, captures, moveCount, "expert", Math.random);
    if (point === null) return null;
    scan.tryMove(point, side, true);
    const { capturedCount, liberties, friendlyNeighbors } = scan;
    const kind = capturedCount > 0 ? "capture" : liberties <= 2 ? "defense" : "shape";
    const title = capturedCount > 0
        ? `Capture ${capturedCount} ${capturedCount === 1 ? "stone" : "stones"}`
        : kind === "defense" ? "Keep your group alive" : "Build a connected position";
    const reason = capturedCount > 0
        ? captures + capturedCount >= KOMI_CAPTURE_TARGET
            ? `This move immediately reaches ${KOMI_CAPTURE_TARGET} captures under the modeled rules.`
            : "Removing stones now also opens liberties around the new group."
        : liberties <= 2
            ? `Your connected group will have only ${liberties} open ${liberties === 1 ? "liberty" : "liberties"}; look for a way to extend or connect next.`
            : friendlyNeighbors > 0
                ? `Connects to ${friendlyNeighbors} friendly ${friendlyNeighbors === 1 ? "stone" : "stones"} while keeping ${liberties} open liberties.`
                : `Keeps ${liberties} open liberties and expands toward the center.`;
    return { point, score: scan.score(point, captures, moveCount), capturedCount, kind, title, reason };
}

export function chooseKomiPracticeMove(position: KomiPosition, difficulty: KomiDifficulty): number | null {
    if (position.winner) return null;
    return scanPosition(position).chooseMove(
        stoneSide(position.toMove), position.captures[position.toMove], position.moves.length, difficulty, Math.random,
    );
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

function hashKomiEstimate(position: KomiPosition, firstMove: number, difficulty: KomiDifficulty): number {
    const serialized = JSON.stringify({ position, firstMove, difficulty });
    let hash = 2166136261;
    for (let index = 0; index < serialized.length; index += 1) {
        hash ^= serialized.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function youWinKomiContinuation(
    scan: KomiBoardScan,
    youCaptures: number,
    houseCaptures: number,
    moveCount: number,
    cornerLines: number,
    houseDifficulty: KomiDifficulty,
    random: () => number,
): boolean {
    let side: StoneSide = YOU;
    const turnLimit = scan.board.length * 2;
    for (let turn = 0; turn < turnLimit; turn += 1, moveCount += 1) {
        const captures = side === YOU ? youCaptures : houseCaptures;
        const trapPoint = side === YOU && cornerLines && moveCount % 2 === 0 ? CORNER_LINE[moveCount] : undefined;
        let point: number;
        if (trapPoint !== undefined && !scan.tryMove(trapPoint, side)) {
            point = trapPoint;
        } else {
            const selected = scan.chooseMove(side, captures, moveCount, side === YOU ? "expert" : houseDifficulty, random);
            if (selected === null) return false;
            point = selected;
            scan.tryMove(point, side);
        }
        const nextCaptures = captures + scan.capturedCount;
        if (nextCaptures >= KOMI_CAPTURE_TARGET) return side === YOU;
        if (side === YOU) youCaptures = nextCaptures;
        else houseCaptures = nextCaptures;
        cornerLines = advanceCornerLine(cornerLines, moveCount, point, side, scan.board[0] === EMPTY);
        scan.updateKo();
        side = side === YOU ? HOUSE : YOU;
    }
    return false;
}

/** Equally weights each legal immediate House reply and runs one seeded local continuation per reply. */
export function estimateKomiWinChance(
    position: KomiPosition,
    firstMove: number,
    houseDifficulty: KomiDifficulty = "balanced",
): KomiWinEstimate | null {
    if (position.toMove !== "you" || position.winner || !Number.isInteger(firstMove) || firstMove < 0 || firstMove >= position.board.length) return null;
    const scan = scanPosition(position);
    if (scan.tryMove(firstMove, YOU)) return null;
    const youCaptures = position.captures.you + scan.capturedCount;
    if (youCaptures >= KOMI_CAPTURE_TARGET) {
        return { winProbability: 1, winningResponses: 0, responsesChecked: 0, immediateCaptureWin: true };
    }

    scan.updateKo();
    const boardAfterFirstMove = scan.board.slice();
    const koAfterFirstMove = scan.forbidden.slice();
    const moveCount = position.moves.length;
    const cornerLines = advanceCornerLine(matchingCornerLines(position), moveCount, firstMove, YOU, false);
    const baseSeed = hashKomiEstimate(position, firstMove, houseDifficulty);
    let winningResponses = 0;
    let responsesChecked = 0;

    for (let houseReply = 0; houseReply < boardAfterFirstMove.length; houseReply += 1) {
        if (boardAfterFirstMove[houseReply] !== EMPTY || koAfterFirstMove[houseReply]) continue;
        scan.board.set(boardAfterFirstMove);
        scan.forbidden.set(koAfterFirstMove);
        if (scan.tryMove(houseReply, HOUSE)) continue;
        responsesChecked += 1;
        const houseCaptures = position.captures.house + scan.capturedCount;
        if (houseCaptures >= KOMI_CAPTURE_TARGET) continue;
        const replyLines = advanceCornerLine(cornerLines, moveCount + 1, houseReply, HOUSE, scan.board[0] === EMPTY);
        scan.updateKo();
        const random = seededKomiRandom(baseSeed + Math.imul(houseReply + 1, 0x9e3779b1));
        if (youWinKomiContinuation(scan, youCaptures, houseCaptures, moveCount + 2, replyLines, houseDifficulty, random)) winningResponses += 1;
    }

    return {
        winProbability: responsesChecked > 0 ? winningResponses / responsesChecked : 0,
        winningResponses,
        responsesChecked,
        immediateCaptureWin: false,
    };
}
