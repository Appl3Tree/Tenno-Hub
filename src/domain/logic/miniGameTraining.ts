import {
    createKomiPosition,
    playKomiMove,
    type KomiBoardSize,
    type KomiDifficulty,
    type KomiPosition,
} from "./komiSolver";
import {
    PORTAU_RANKS,
    type PortauBoardCell,
    type PortauSolverInput,
} from "./portauSolver";

export const MINI_GAME_TRAINING_STORAGE_KEY = "tnh.miniGameTraining.v1";

export type MiniGameId = "komi" | "portau";
export type MiniGameDifficulty = "easy" | "balanced" | "expert";
export type MiniGameOutcome = "win" | "loss" | "draw";

export const MINI_GAME_DIFFICULTIES: readonly MiniGameDifficulty[] = [
    "easy",
    "balanced",
    "expert",
] as const;

export interface MiniGameStatBucket {
    played: number;
    wins: number;
    losses: number;
    draws: number;
    currentStreak: number;
    bestStreak: number;
    totalMoves: number;
}

export interface MiniGameStatsStore {
    version: 1;
    updatedAt: string | null;
    komi: {
        overall: MiniGameStatBucket;
        byKey: Record<string, MiniGameStatBucket>;
    };
    portau: {
        overall: MiniGameStatBucket;
        byDifficulty: Record<MiniGameDifficulty, MiniGameStatBucket>;
    };
}

export interface MiniGameRetractionToken {
    game: MiniGameId;
    outcome: MiniGameOutcome;
    moves: number;
    boardSize?: KomiBoardSize;
    difficulty: MiniGameDifficulty;
    mixedDifficulty: boolean;
    recordedAt: string;
    prevOverallCurrentStreak: number;
    prevOverallBestStreak: number;
    prevBucketCurrentStreak: number;
    prevBucketBestStreak: number;
}

export interface MiniGameTrainingLesson {
    id: string;
    title: string;
    summary: string;
    keyRule: string;
    sourceLabel: string;
    sourceUrl: string;
}

export interface KomiPracticeDrill {
    id: string;
    title: string;
    boardSize: KomiBoardSize;
    difficulty: KomiDifficulty;
    objective: string;
    hint: string;
    position: KomiPosition;
}

export interface PortauPracticeScenario {
    id: string;
    title: string;
    difficulty: MiniGameDifficulty;
    objective: string;
    hint: string;
    input: PortauSolverInput;
}

export function createEmptyStatBucket(): MiniGameStatBucket {
    return {
        played: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        currentStreak: 0,
        bestStreak: 0,
        totalMoves: 0,
    };
}

export function createEmptyMiniGameStatsStore(): MiniGameStatsStore {
    return {
        version: 1,
        updatedAt: null,
        komi: {
            overall: createEmptyStatBucket(),
            byKey: {},
        },
        portau: {
            overall: createEmptyStatBucket(),
            byDifficulty: {
                easy: createEmptyStatBucket(),
                balanced: createEmptyStatBucket(),
                expert: createEmptyStatBucket(),
            },
        },
    };
}

export function komiStatsKey(boardSize: KomiBoardSize, difficulty: KomiDifficulty): string {
    return `${boardSize}x${boardSize}:${difficulty}`;
}

export function getWinRatePercent(bucket: MiniGameStatBucket): number | null {
    if (bucket.played <= 0) return null;
    return Math.round((bucket.wins / bucket.played) * 100);
}

export function getAverageMoves(bucket: MiniGameStatBucket): number | null {
    if (bucket.played <= 0) return null;
    return Math.round((bucket.totalMoves / bucket.played) * 10) / 10;
}

function sanitizeMoves(moves: number): number {
    if (!Number.isFinite(moves) || moves < 0) return 0;
    return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(moves));
}

function applyOutcomeToBucket(
    bucket: MiniGameStatBucket,
    outcome: MiniGameOutcome,
    moves: number,
): MiniGameStatBucket {
    const safeMoves = sanitizeMoves(moves);
    const nextStreak = outcome === "win" ? bucket.currentStreak + 1 : 0;
    return {
        played: bucket.played + 1,
        wins: bucket.wins + (outcome === "win" ? 1 : 0),
        losses: bucket.losses + (outcome === "loss" ? 1 : 0),
        draws: bucket.draws + (outcome === "draw" ? 1 : 0),
        currentStreak: nextStreak,
        bestStreak: Math.max(bucket.bestStreak, nextStreak),
        totalMoves: bucket.totalMoves + safeMoves,
    };
}

function retractOutcomeFromBucket(
    bucket: MiniGameStatBucket,
    outcome: MiniGameOutcome,
    moves: number,
    exactRevert: boolean,
    prevCurrentStreak: number,
    prevBestStreak: number,
): MiniGameStatBucket | null {
    const safeMoves = sanitizeMoves(moves);
    if (bucket.played <= 0 || bucket.totalMoves < safeMoves) return null;
    if (outcome === "win" && bucket.wins <= 0) return null;
    if (outcome === "loss" && bucket.losses <= 0) return null;
    if (outcome === "draw" && bucket.draws <= 0) return null;

    const nextWins = bucket.wins - (outcome === "win" ? 1 : 0);
    const nextLosses = bucket.losses - (outcome === "loss" ? 1 : 0);
    const nextDraws = bucket.draws - (outcome === "draw" ? 1 : 0);
    const nextPlayed = bucket.played - 1;
    const nextCurrentStreak = exactRevert
        ? Math.min(prevCurrentStreak, nextWins)
        : Math.min(bucket.currentStreak, nextWins);
    const nextBestStreak = exactRevert
        ? Math.max(nextCurrentStreak, Math.min(prevBestStreak, nextWins))
        : Math.max(nextCurrentStreak, Math.min(bucket.bestStreak, nextWins));

    return {
        played: nextPlayed,
        wins: nextWins,
        losses: nextLosses,
        draws: nextDraws,
        currentStreak: nextCurrentStreak,
        bestStreak: nextBestStreak,
        totalMoves: bucket.totalMoves - safeMoves,
    };
}

export function recordKomiPracticeOutcomeWithToken(
    store: MiniGameStatsStore,
    params: {
        outcome: MiniGameOutcome;
        boardSize: KomiBoardSize;
        difficulty: KomiDifficulty;
        moves: number;
        mixedDifficulty?: boolean;
        recordedAt?: string;
    },
): { store: MiniGameStatsStore; token: MiniGameRetractionToken } {
    const mixedDifficulty = Boolean(params.mixedDifficulty);
    const recordedAt = params.recordedAt ?? new Date().toISOString();
    const safeMoves = sanitizeMoves(params.moves);
    const key = komiStatsKey(params.boardSize, params.difficulty);
    const existing = store.komi.byKey[key] ?? createEmptyStatBucket();

    const token: MiniGameRetractionToken = {
        game: "komi",
        outcome: params.outcome,
        moves: safeMoves,
        boardSize: params.boardSize,
        difficulty: params.difficulty,
        mixedDifficulty,
        recordedAt,
        prevOverallCurrentStreak: store.komi.overall.currentStreak,
        prevOverallBestStreak: store.komi.overall.bestStreak,
        prevBucketCurrentStreak: existing.currentStreak,
        prevBucketBestStreak: existing.bestStreak,
    };

    const nextStore: MiniGameStatsStore = {
        ...store,
        updatedAt: recordedAt,
        komi: {
            overall: applyOutcomeToBucket(store.komi.overall, params.outcome, safeMoves),
            byKey: mixedDifficulty
                ? store.komi.byKey
                : {
                    ...store.komi.byKey,
                    [key]: applyOutcomeToBucket(existing, params.outcome, safeMoves),
                },
        },
    };
    return { store: nextStore, token };
}

export function recordKomiPracticeOutcome(
    store: MiniGameStatsStore,
    params: {
        outcome: MiniGameOutcome;
        boardSize: KomiBoardSize;
        difficulty: KomiDifficulty;
        moves: number;
        mixedDifficulty?: boolean;
        recordedAt?: string;
    },
): MiniGameStatsStore {
    return recordKomiPracticeOutcomeWithToken(store, params).store;
}

export function retractKomiPracticeOutcome(
    store: MiniGameStatsStore,
    token: MiniGameRetractionToken,
    retractedAt?: string,
): MiniGameStatsStore {
    if (token.game !== "komi" || !token.boardSize) return store;
    const exactRevert = store.updatedAt === token.recordedAt;
    const nextOverall = retractOutcomeFromBucket(
        store.komi.overall,
        token.outcome,
        token.moves,
        exactRevert,
        token.prevOverallCurrentStreak,
        token.prevOverallBestStreak,
    );
    if (!nextOverall) return store;

    let nextByKey = store.komi.byKey;
    if (!token.mixedDifficulty) {
        const key = komiStatsKey(token.boardSize, token.difficulty);
        const existing = store.komi.byKey[key];
        if (!existing) return store;
        const nextBucket = retractOutcomeFromBucket(
            existing,
            token.outcome,
            token.moves,
            exactRevert,
            token.prevBucketCurrentStreak,
            token.prevBucketBestStreak,
        );
        if (!nextBucket) return store;
        if (nextBucket.played === 0) {
            const { [key]: _removed, ...rest } = store.komi.byKey;
            void _removed;
            nextByKey = rest;
        } else {
            nextByKey = { ...store.komi.byKey, [key]: nextBucket };
        }
    }

    return {
        ...store,
        updatedAt: retractedAt ?? new Date().toISOString(),
        komi: {
            overall: nextOverall,
            byKey: nextByKey,
        },
    };
}

export function recordPortauPracticeOutcomeWithToken(
    store: MiniGameStatsStore,
    params: {
        outcome: MiniGameOutcome;
        difficulty: MiniGameDifficulty;
        moves: number;
        mixedDifficulty?: boolean;
        recordedAt?: string;
    },
): { store: MiniGameStatsStore; token: MiniGameRetractionToken } {
    const mixedDifficulty = Boolean(params.mixedDifficulty);
    const recordedAt = params.recordedAt ?? new Date().toISOString();
    const safeMoves = sanitizeMoves(params.moves);
    const existing = store.portau.byDifficulty[params.difficulty] ?? createEmptyStatBucket();

    const token: MiniGameRetractionToken = {
        game: "portau",
        outcome: params.outcome,
        moves: safeMoves,
        difficulty: params.difficulty,
        mixedDifficulty,
        recordedAt,
        prevOverallCurrentStreak: store.portau.overall.currentStreak,
        prevOverallBestStreak: store.portau.overall.bestStreak,
        prevBucketCurrentStreak: existing.currentStreak,
        prevBucketBestStreak: existing.bestStreak,
    };

    const nextStore: MiniGameStatsStore = {
        ...store,
        updatedAt: recordedAt,
        portau: {
            overall: applyOutcomeToBucket(store.portau.overall, params.outcome, safeMoves),
            byDifficulty: mixedDifficulty
                ? store.portau.byDifficulty
                : {
                    ...store.portau.byDifficulty,
                    [params.difficulty]: applyOutcomeToBucket(existing, params.outcome, safeMoves),
                },
        },
    };
    return { store: nextStore, token };
}

export function recordPortauPracticeOutcome(
    store: MiniGameStatsStore,
    params: {
        outcome: MiniGameOutcome;
        difficulty: MiniGameDifficulty;
        moves: number;
        mixedDifficulty?: boolean;
        recordedAt?: string;
    },
): MiniGameStatsStore {
    return recordPortauPracticeOutcomeWithToken(store, params).store;
}

export function retractPortauPracticeOutcome(
    store: MiniGameStatsStore,
    token: MiniGameRetractionToken,
    retractedAt?: string,
): MiniGameStatsStore {
    if (token.game !== "portau") return store;
    const exactRevert = store.updatedAt === token.recordedAt;
    const nextOverall = retractOutcomeFromBucket(
        store.portau.overall,
        token.outcome,
        token.moves,
        exactRevert,
        token.prevOverallCurrentStreak,
        token.prevOverallBestStreak,
    );
    if (!nextOverall) return store;

    let nextByDifficulty = store.portau.byDifficulty;
    if (!token.mixedDifficulty) {
        const existing = store.portau.byDifficulty[token.difficulty];
        if (!existing) return store;
        const nextBucket = retractOutcomeFromBucket(
            existing,
            token.outcome,
            token.moves,
            exactRevert,
            token.prevBucketCurrentStreak,
            token.prevBucketBestStreak,
        );
        if (!nextBucket) return store;
        nextByDifficulty = {
            ...store.portau.byDifficulty,
            [token.difficulty]: nextBucket,
        };
    }

    return {
        ...store,
        updatedAt: retractedAt ?? new Date().toISOString(),
        portau: {
            overall: nextOverall,
            byDifficulty: nextByDifficulty,
        },
    };
}

export function resetMiniGameStats(
    store: MiniGameStatsStore,
    game?: MiniGameId,
    recordedAt?: string,
): MiniGameStatsStore {
    const empty = createEmptyMiniGameStatsStore();
    if (!game) {
        return empty;
    }
    const timestamp = recordedAt ?? new Date().toISOString();
    if (game === "komi") {
        return {
            ...store,
            updatedAt: timestamp,
            komi: empty.komi,
        };
    }
    return {
        ...store,
        updatedAt: timestamp,
        portau: empty.portau,
    };
}

export function exportMiniGameStatsJson(store: MiniGameStatsStore): string {
    return JSON.stringify(store, null, 2);
}

function isNonNegativeSafeInt(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function parseStatBucket(raw: unknown): MiniGameStatBucket | null {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const candidate = raw as Partial<Record<keyof MiniGameStatBucket, unknown>>;
    const { played, wins, losses, draws, currentStreak, bestStreak, totalMoves } = candidate;
    if (
        !isNonNegativeSafeInt(played) ||
        !isNonNegativeSafeInt(wins) ||
        !isNonNegativeSafeInt(losses) ||
        !isNonNegativeSafeInt(draws) ||
        !isNonNegativeSafeInt(currentStreak) ||
        !isNonNegativeSafeInt(bestStreak) ||
        !isNonNegativeSafeInt(totalMoves)
    ) {
        return null;
    }
    if (wins + losses + draws !== played) return null;
    if (bestStreak < currentStreak) return null;
    return { played, wins, losses, draws, currentStreak, bestStreak, totalMoves };
}

const KOMI_KEY_PATTERN = /^(?:5x5|9x9):(?:easy|balanced|expert)$/;

export function parseMiniGameStatsStore(raw: unknown): MiniGameStatsStore {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return createEmptyMiniGameStatsStore();
    }
    const root = raw as Partial<{ version: unknown; updatedAt: unknown; komi: unknown; portau: unknown }>;
    if (root.version !== 1) {
        return createEmptyMiniGameStatsStore();
    }
    const updatedAt = root.updatedAt === null || typeof root.updatedAt === "string" ? root.updatedAt : null;
    if (
        typeof root.komi !== "object" || root.komi === null || Array.isArray(root.komi) ||
        typeof root.portau !== "object" || root.portau === null || Array.isArray(root.portau)
    ) {
        return createEmptyMiniGameStatsStore();
    }
    const rawKomi = root.komi as Partial<{ overall: unknown; byKey: unknown }>;
    const rawPortau = root.portau as Partial<{ overall: unknown; byDifficulty: unknown }>;
    const komiOverall = parseStatBucket(rawKomi.overall);
    const portauOverall = parseStatBucket(rawPortau.overall);
    if (!komiOverall || !portauOverall) {
        return createEmptyMiniGameStatsStore();
    }
    if (
        typeof rawKomi.byKey !== "object" || rawKomi.byKey === null || Array.isArray(rawKomi.byKey) ||
        typeof rawPortau.byDifficulty !== "object" || rawPortau.byDifficulty === null || Array.isArray(rawPortau.byDifficulty)
    ) {
        return createEmptyMiniGameStatsStore();
    }

    const komiByKey: Record<string, MiniGameStatBucket> = {};
    for (const [key, value] of Object.entries(rawKomi.byKey as Record<string, unknown>)) {
        if (!KOMI_KEY_PATTERN.test(key)) {
            return createEmptyMiniGameStatsStore();
        }
        const parsed = parseStatBucket(value);
        if (!parsed) return createEmptyMiniGameStatsStore();
        komiByKey[key] = parsed;
    }

    const rawPortauDiffs = rawPortau.byDifficulty as Partial<Record<MiniGameDifficulty, unknown>>;
    const portauByDifficulty: Record<MiniGameDifficulty, MiniGameStatBucket> = {
        easy: createEmptyStatBucket(),
        balanced: createEmptyStatBucket(),
        expert: createEmptyStatBucket(),
    };
    for (const diff of MINI_GAME_DIFFICULTIES) {
        const parsed = parseStatBucket(rawPortauDiffs[diff]);
        if (!parsed) return createEmptyMiniGameStatsStore();
        portauByDifficulty[diff] = parsed;
    }

    return {
        version: 1,
        updatedAt,
        komi: {
            overall: komiOverall,
            byKey: komiByKey,
        },
        portau: {
            overall: portauOverall,
            byDifficulty: portauByDifficulty,
        },
    };
}

export function loadMiniGameStats(
    storage?: Pick<Storage, "getItem"> | null,
): MiniGameStatsStore {
    try {
        const target = storage === undefined
            ? (typeof window !== "undefined" ? window.localStorage : null)
            : storage;
        if (!target) return createEmptyMiniGameStatsStore();
        const rawText = target.getItem(MINI_GAME_TRAINING_STORAGE_KEY);
        if (!rawText) return createEmptyMiniGameStatsStore();
        const parsed: unknown = JSON.parse(rawText);
        return parseMiniGameStatsStore(parsed);
    } catch {
        return createEmptyMiniGameStatsStore();
    }
}

export function saveMiniGameStats(
    store: MiniGameStatsStore,
    storage?: Pick<Storage, "setItem"> | null,
): boolean {
    try {
        const target = storage === undefined
            ? (typeof window !== "undefined" ? window.localStorage : null)
            : storage;
        if (!target) return false;
        target.setItem(MINI_GAME_TRAINING_STORAGE_KEY, JSON.stringify(store));
        return true;
    } catch {
        return false;
    }
}

export function updateMiniGameStats(
    updater: (current: MiniGameStatsStore) => MiniGameStatsStore,
    storage?: Pick<Storage, "getItem" | "setItem"> | null,
): MiniGameStatsStore {
    const latest = loadMiniGameStats(storage);
    const next = updater(latest);
    saveMiniGameStats(next, storage);
    return next;
}

function buildKomiDrillPosition(size: KomiBoardSize, sequence: readonly number[]): KomiPosition {
    let position = createKomiPosition(size, "you");
    for (const point of sequence) {
        const result = playKomiMove(position, point);
        if (!result.ok) {
            throw new Error(`Invalid Komi drill sequence at point ${point}: ${result.reason}`);
        }
        position = result.position;
    }
    return position;
}

export const KOMI_TRAINING_LESSONS: readonly MiniGameTrainingLesson[] = [
    {
        id: "komi-liberties",
        title: "Orthogonal Liberties & Captures",
        summary: "Stones connect and surround strictly along orthogonal lines (up, down, left, right). Diagonal stones never share liberties or block captures.",
        keyRule: "Fill the last open orthogonal intersection around an enemy group to capture every connected stone in it.",
        sourceLabel: "Komi Wiki",
        sourceUrl: "https://wiki.warframe.com/w/Komi",
    },
    {
        id: "komi-ko-rule",
        title: "Single-Move Ko Rule",
        summary: "Whenever a move captures one or more stones, the opponent cannot immediately replay a point that was just captured.",
        keyRule: "Play elsewhere for one turn before returning to a ko-blocked intersection.",
        sourceLabel: "Update 33 Patch Notes",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/33-0-0",
    },
    {
        id: "komi-capture-race",
        title: "Race to 10 Captures",
        summary: "Warframe Duviri Komi is a capture race rather than territory Go. Placements that leave your own group with zero liberties without capturing are blocked.",
        keyRule: "First side to capture 10 stones wins immediately.",
        sourceLabel: "Komi Wiki",
        sourceUrl: "https://wiki.warframe.com/w/Komi",
    },
    {
        id: "komi-corner-trap",
        title: "Duviri A1 Corner Trap Opening",
        summary: "On the 9×9 board, opening A1 → B2 → A3 → C2–H2 is a community-reported heuristic when the House mirrors along row 1.",
        keyRule: "Follow the conditional corner line only while the House mirrors; switch to local capture tactics if it deviates.",
        sourceLabel: "Komi Wiki",
        sourceUrl: "https://wiki.warframe.com/w/Komi",
    },
] as const;

export const KOMI_PRACTICE_DRILLS: readonly KomiPracticeDrill[] = [
    {
        id: "komi-one-move-capture",
        title: "One-Move Capture Drill",
        boardSize: 5,
        difficulty: "easy",
        objective: "Spot the last orthogonal liberty around the House stone at C2 and capture it in one move.",
        hint: "C2 is surrounded on B2, D2, and C3 — only C1 remains open.",
        position: buildKomiDrillPosition(5, [6, 7, 8, 20, 12, 24]),
    },
    {
        id: "komi-corner-trap-opening",
        title: "A1 Corner Trap Opening Drill",
        boardSize: 9,
        difficulty: "balanced",
        objective: "The House just captured A1 (blocking A1 via ko). Continue the conditional Duviri corner trap line.",
        hint: "A1 is temporarily blocked by ko — play A3 to keep the corner trap line alive.",
        position: buildKomiDrillPosition(9, [0, 1, 10, 9]),
    },
] as const;

function createPortauBoard(entries: ReadonlyArray<[number, PortauBoardCell]>): Array<PortauBoardCell | null> {
    const board = Array<PortauBoardCell | null>(PORTAU_RANKS.length).fill(null);
    for (const [slot, cell] of entries) {
        board[slot] = { ...cell };
    }
    return board;
}

export const PORTAU_TRAINING_LESSONS: readonly MiniGameTrainingLesson[] = [
    {
        id: "portau-rail-scoring",
        title: "13-Rank Board Rail & Adjacency",
        summary: "Portau uses a 13-slot rail from Ace through King. Each placement scores based on the nearest occupied slots to its left and right.",
        keyRule: "Outer placements score +2, uneven gaps between two occupied slots score +4, and equidistant centers score +7.",
        sourceLabel: "Update 45 Patch Notes",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/45-0-0",
    },
    {
        id: "portau-joker-wildcards",
        title: "Joker Wildcards & Steals",
        summary: "Jokers can be played on any open slot to claim its normal placement points. Playing the matching rank card onto a board Joker steals it into your hand.",
        keyRule: "Stealing a Joker awards 0 points immediately but gives you a flexible wildcard for a future +7 center play.",
        sourceLabel: "Update 45 Patch Notes",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/45-0-0",
    },
    {
        id: "portau-trade-economy",
        title: "Trade Economy & Turn Tempo",
        summary: "Local practice follows Update 45’s in-game ruleset of up to 4 paid one-card trades per turn (−1 point each, rather than the standalone rules page’s 4 per match). Freshly drawn cards cannot be re-traded on the same turn.",
        keyRule: "If no card in your hand has a legal placement, you can trade all four cards for free and end your turn.",
        sourceLabel: "Update 45 Patch Notes",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/45-0-0",
    },
    {
        id: "portau-deck-availability",
        title: "Reading Unseen Deck Availability",
        summary: "The Portau deck contains 4 copies of each rank (A–K) plus 4 Jokers (56 cards total). Every visible card on the rail, in both hands, or discarded narrows future draws.",
        keyRule: "Check remaining copies before paying −1 point to dig for a specific rank or Joker.",
        sourceLabel: "Portau Card Reference",
        sourceUrl: "https://wiki.warframe.com/w/Portau#Cards",
    },
] as const;

export const PORTAU_PRACTICE_SCENARIOS: readonly PortauPracticeScenario[] = [
    {
        id: "portau-equidistant-seven",
        title: "Equidistant +7 Center Bonus Drill",
        difficulty: "easy",
        objective: "Find the card in your hand that lands equidistant between 4 and 10 on the rail for +7 points.",
        hint: "Slot 7 sits exactly 3 slots right of 4 and 3 slots left of 10.",
        input: {
            board: createPortauBoard([
                [3, { kind: "rank", owner: "opening" }],
                [9, { kind: "rank", owner: "house" }],
            ]),
            youHand: ["7", "2", "J", "K"],
            houseHand: ["3", "5", "8", "Q"],
            youFreshCards: [false, false, false, false],
            youScore: 0,
            houseScore: 2,
            tradesUsedThisTurn: 0,
            discardedCards: [],
        },
    },
    {
        id: "portau-joker-steal-tempo",
        title: "Joker Steal vs. +7 Tempo Drill",
        difficulty: "balanced",
        objective: "Weigh stealing the House Joker on slot 6 against scoring an immediate +7 equidistant placement on slot 4.",
        hint: "Compare playing 6 (steal Joker for 0 pts) vs. playing 4 (+7 pts between 2 and 6) with Find Move.",
        input: {
            board: createPortauBoard([
                [1, { kind: "rank", owner: "opening" }],
                [5, { kind: "joker", owner: "house" }],
                [7, { kind: "rank", owner: "you" }],
                [11, { kind: "rank", owner: "house" }],
            ]),
            youHand: ["6", "4", "10", "A"],
            houseHand: ["3", "9", "J", "K"],
            youFreshCards: [false, false, false, false],
            youScore: 2,
            houseScore: 4,
            tradesUsedThisTurn: 0,
            discardedCards: [],
        },
    },
] as const;
