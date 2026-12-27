import { describe, expect, it } from "vitest";
import {
    countKomiLiberties,
    createKomiPosition,
    estimateKomiWinChance,
    findKomiGroup,
    getKomiLegalMoves,
    getKomiRecommendation,
    playKomiMove,
    type KomiBoardSize,
    type KomiMoveResult,
    type KomiPosition,
    type KomiStone,
} from "../komiSolver";

function adjacent(point: number, size: KomiBoardSize): number[] {
    const x = point % size;
    const y = Math.floor(point / size);
    return [x > 0 ? point - 1 : -1, x + 1 < size ? point + 1 : -1, y > 0 ? point - size : -1, y + 1 < size ? point + size : -1]
        .filter((neighbor) => neighbor !== -1);
}

function referenceGroup(board: KomiStone[], point: number, size: KomiBoardSize): Set<number> {
    const members = new Set([point]);
    const pending = [point];
    while (pending.length) {
        for (const neighbor of adjacent(pending.pop()!, size)) {
            if (board[neighbor] === board[point] && !members.has(neighbor)) {
                members.add(neighbor);
                pending.push(neighbor);
            }
        }
    }
    return members;
}

function referenceMove(position: KomiPosition, point: number): KomiMoveResult {
    const { size, toMove } = position;
    if (position.winner) return { ok: false, reason: "finished" };
    if (position.board[point] !== null) return { ok: false, reason: "occupied" };
    if (position.forbiddenPoints.includes(point)) return { ok: false, reason: "ko" };

    const opponent = toMove === "you" ? "house" : "you";
    const board = position.board.slice();
    board[point] = toMove;
    const considered = new Set<number>();
    const capturedPoints: number[] = [];
    for (const neighbor of adjacent(point, size)) {
        if (board[neighbor] !== opponent || considered.has(neighbor)) continue;
        const members = [...referenceGroup(board, neighbor, size)];
        for (const member of members) considered.add(member);
        if (!members.some((member) => adjacent(member, size).some((empty) => board[empty] === null))) capturedPoints.push(...members);
    }
    for (const captured of capturedPoints) board[captured] = null;
    if (![...referenceGroup(board, point, size)].some((member) => adjacent(member, size).some((empty) => board[empty] === null))) {
        return { ok: false, reason: "suicide" };
    }
    const captures = { ...position.captures, [toMove]: position.captures[toMove] + capturedPoints.length };
    return {
        ok: true,
        capturedCount: capturedPoints.length,
        position: {
            size, board, captures, toMove: opponent,
            forbiddenPoints: capturedPoints,
            moves: [...position.moves, { point, side: toMove, capturedPoints }],
            winner: captures[toMove] >= 10 ? toMove : null,
        },
    };
}

function place(position: KomiPosition, point: number): KomiPosition {
    const result = playKomiMove(position, point);
    if (!result.ok) throw new Error(`Unexpected ${result.reason} at ${point}`);
    return result.position;
}

function captureFixture(size: KomiBoardSize): KomiPosition {
    const position = createKomiPosition(size);
    position.board[0] = "house";
    position.board[1] = "you";
    return position;
}

describe.each([5, 9] as const)("Komi placements on a size %i board", (size) => {
    it("matches a Set-based oracle across deterministic legal play and every candidate point", () => {
        let position = createKomiPosition(size);
        let seed = 43;
        for (let ply = 0; ply < 32; ply += 1) {
            const reference = position.board.map((_, point) => referenceMove(position, point));
            const legal = reference.flatMap((result, point) => result.ok ? [point] : []);
            expect(getKomiLegalMoves(position)).toEqual(legal);
            for (let point = 0; point < reference.length; point += 1) {
                expect(playKomiMove(position, point)).toEqual(reference[point]);
            }
            if (!legal.length) break;
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            const next = reference[legal[seed % legal.length]];
            if (!next.ok) throw new Error("Oracle selected an illegal move");
            position = next.position;
        }
    });

    it("counts shared liberties once and captures a group touched on two edges only once", () => {
        const position = createKomiPosition(size);
        for (const point of [0, 1, size]) position.board[point] = "house";
        expect(findKomiGroup(position.board, 0, size)).toEqual([0, 1, size]);
        expect(countKomiLiberties(position.board, [0, 1, size], size)).toBe(3);
        position.board[2] = position.board[size * 2] = "you";
        const next = place(position, size + 1);
        expect(next.moves[0].capturedPoints).toEqual([size, 0, 1]);
        expect(next.captures.you).toBe(3);
        expect(next.forbiddenPoints).toEqual([size, 0, 1]);
        expect(next.board[0]).toBeNull();
    });

    it("rejects occupied, ko and out-of-range placements without changing history", () => {
        let position = createKomiPosition(size);
        for (const point of [0, 1, size + 1, size]) position = place(position, point);
        const before = structuredClone(position);
        expect(playKomiMove(position, 1)).toEqual({ ok: false, reason: "occupied" });
        expect(playKomiMove(position, 0)).toEqual({ ok: false, reason: "ko" });
        for (const point of [-1, 1.5, NaN, Infinity, size * size]) {
            expect(playKomiMove(position, point)).toEqual({ ok: false, reason: "outside-board" });
        }
        expect(getKomiLegalMoves(position)).not.toContain(0);
        expect(position).toEqual(before);
    });

    it("ends at ten captures and distinguishes an immediate win from an unresolved continuation", () => {
        const position = captureFixture(size);
        position.captures.you = 9;
        expect(estimateKomiWinChance(position, size)).toEqual({
            winProbability: 1, responsesChecked: 0, winningResponses: 0, immediateCaptureWin: true,
        });
        const won = place(position, size);
        expect(won.captures.you).toBe(10);
        expect(won.winner).toBe("you");
        expect(getKomiLegalMoves(won)).toEqual([]);
        expect(playKomiMove(won, 2)).toEqual({ ok: false, reason: "finished" });
        expect(getKomiRecommendation(won)).toBeNull();
    });

    it("distinguishes a one-sided modeled placement lock and a both-sides lock", () => {
        const position = createKomiPosition(size);
        position.board.fill("you");
        position.board[0] = null;
        expect(getKomiLegalMoves(position)).toEqual([]);
        expect(playKomiMove(position, 0)).toEqual({ ok: false, reason: "suicide" });
        const houseTurn: KomiPosition = { ...position, toMove: "house" };
        expect(getKomiLegalMoves(houseTurn)).toEqual([0]);
        expect(place(houseTurn, 0).winner).toBe("house");
        expect(getKomiLegalMoves({ ...houseTurn, forbiddenPoints: [0] })).toEqual([]);
        expect(getKomiRecommendation({ ...position, forbiddenPoints: [0] })).toBeNull();
    });
});

it("recognizes the closing capture only after either 9×9 corner line is actually played", () => {
    for (const [first, capture] of [[1, 9], [9, 1]]) {
        let position = createKomiPosition(9);
        for (const point of [0, first, 10, capture, 18, 0, 11, 2, 12, 3, 13, 4, 14, 5, 15, 6, 16, 7, 26, 8]) {
            position = place(position, point);
        }
        expect(getKomiRecommendation(position)).toMatchObject({ point: 17, kind: "corner-trap", capturedCount: 10 });
        expect(place(position, 17)).toMatchObject({ winner: "you", captures: { you: 10, house: 1 } });
    }
    const deviated = place(place(createKomiPosition(9), 0), 40);
    expect(getKomiRecommendation(deviated)?.kind).not.toBe("corner-trap");
});

it("weights only legal immediate replies in reproducible seeded local continuations", () => {
    const position = captureFixture(5);
    const estimate = estimateKomiWinChance(position, 5, "balanced");
    expect(estimate).not.toBeNull();
    expect(estimate?.responsesChecked).toBe(22);
    expect(estimate?.immediateCaptureWin).toBe(false);
    expect(estimate?.winProbability).toBe(estimate!.winningResponses / 22);
    expect(estimateKomiWinChance(structuredClone(position), 5, "balanced")).toEqual(estimate);
});
