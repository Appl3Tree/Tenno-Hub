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

export interface MiniGameRecordedResult {
    id: string;
    game: MiniGameId;
    outcome: MiniGameOutcome;
    moves: number;
    boardSize?: KomiBoardSize;
    difficulty: MiniGameDifficulty;
    mixedDifficulty: boolean;
    recordedAt: string;
}

export interface MiniGameStatsBuckets {
    komi: {
        overall: MiniGameStatBucket;
        byKey: Record<string, MiniGameStatBucket>;
    };
    portau: {
        overall: MiniGameStatBucket;
        byDifficulty: Record<MiniGameDifficulty, MiniGameStatBucket>;
    };
}

export interface MiniGameStatsStore extends MiniGameStatsBuckets {
    version: 1;
    updatedAt: string | null;
    baseline?: MiniGameStatsBuckets;
    results?: MiniGameRecordedResult[];
}

export interface MiniGameRetractionToken {
    resultId: string;
    game: MiniGameId;
    outcome: MiniGameOutcome;
    moves: number;
    boardSize?: KomiBoardSize;
    difficulty: MiniGameDifficulty;
    mixedDifficulty: boolean;
    recordedAt: string;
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

const MAX_RETAINED_RESULTS = 500;
let resultIdSequence = 0;

function createEmptyStatsBuckets(): MiniGameStatsBuckets {
    return {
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

function cloneStatsBuckets(buckets: MiniGameStatsBuckets): MiniGameStatsBuckets {
    const byKey: Record<string, MiniGameStatBucket> = {};
    for (const [key, bucket] of Object.entries(buckets.komi.byKey)) {
        byKey[key] = { ...bucket };
    }
    return {
        komi: {
            overall: { ...buckets.komi.overall },
            byKey,
        },
        portau: {
            overall: { ...buckets.portau.overall },
            byDifficulty: {
                easy: { ...buckets.portau.byDifficulty.easy },
                balanced: { ...buckets.portau.byDifficulty.balanced },
                expert: { ...buckets.portau.byDifficulty.expert },
            },
        },
    };
}

function generateResultId(game: MiniGameId, recordedAt: string): string {
    resultIdSequence += 1;
    const randomPart = typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : `${Date.now().toString(36)}-${resultIdSequence.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    return `${game}:${recordedAt}:${resultIdSequence}:${randomPart}`;
}

export function createEmptyMiniGameStatsStore(): MiniGameStatsStore {
    const empty = createEmptyStatsBuckets();
    return {
        version: 1,
        updatedAt: null,
        komi: empty.komi,
        portau: empty.portau,
        baseline: createEmptyStatsBuckets(),
        results: [],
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

function applyResultToBuckets(
    buckets: MiniGameStatsBuckets,
    result: MiniGameRecordedResult,
): MiniGameStatsBuckets {
    if (result.game === "komi") {
        const boardSize: KomiBoardSize = result.boardSize === 5 ? 5 : 9;
        const key = komiStatsKey(boardSize, result.difficulty);
        const existing = buckets.komi.byKey[key] ?? createEmptyStatBucket();
        return {
            ...buckets,
            komi: {
                overall: applyOutcomeToBucket(buckets.komi.overall, result.outcome, result.moves),
                byKey: result.mixedDifficulty
                    ? buckets.komi.byKey
                    : {
                        ...buckets.komi.byKey,
                        [key]: applyOutcomeToBucket(existing, result.outcome, result.moves),
                    },
            },
        };
    }
    const existing = buckets.portau.byDifficulty[result.difficulty] ?? createEmptyStatBucket();
    return {
        ...buckets,
        portau: {
            overall: applyOutcomeToBucket(buckets.portau.overall, result.outcome, result.moves),
            byDifficulty: result.mixedDifficulty
                ? buckets.portau.byDifficulty
                : {
                    ...buckets.portau.byDifficulty,
                    [result.difficulty]: applyOutcomeToBucket(existing, result.outcome, result.moves),
                },
        },
    };
}

function replayMiniGameStats(
    baseline: MiniGameStatsBuckets,
    results: readonly MiniGameRecordedResult[],
): MiniGameStatsBuckets {
    let current = cloneStatsBuckets(baseline);
    for (const result of results) {
        current = applyResultToBuckets(current, result);
    }
    return current;
}

function resolveBaselineAndResults(store: MiniGameStatsStore): {
    baseline: MiniGameStatsBuckets;
    results: MiniGameRecordedResult[];
} {
    if (Array.isArray(store.results)) {
        const baseline = store.baseline
            ? cloneStatsBuckets(store.baseline)
            : createEmptyStatsBuckets();
        return { baseline, results: [...store.results] };
    }
    // Legacy v1 store without match-keyed results: treat persisted aggregates as baseline.
    return {
        baseline: cloneStatsBuckets({ komi: store.komi, portau: store.portau }),
        results: [],
    };
}

function appendRecordedResult(
    store: MiniGameStatsStore,
    result: MiniGameRecordedResult,
): MiniGameStatsStore {
    const resolved = resolveBaselineAndResults(store);
    let { baseline } = resolved;
    const { results } = resolved;
    results.push(result);
    while (results.length > MAX_RETAINED_RESULTS) {
        const oldest = results.shift()!;
        baseline = applyResultToBuckets(baseline, oldest);
    }
    const replayed = replayMiniGameStats(baseline, results);
    return {
        version: 1,
        updatedAt: result.recordedAt,
        komi: replayed.komi,
        portau: replayed.portau,
        baseline,
        results,
    };
}

function retractRecordedResult(
    store: MiniGameStatsStore,
    token: MiniGameRetractionToken,
    retractedAt?: string,
): MiniGameStatsStore {
    const { baseline, results } = resolveBaselineAndResults(store);
    const index = results.findIndex(
        (entry) => entry.id === token.resultId && entry.game === token.game,
    );
    if (index === -1) return store;
    const nextResults = [...results.slice(0, index), ...results.slice(index + 1)];
    const replayed = replayMiniGameStats(baseline, nextResults);
    return {
        version: 1,
        updatedAt: retractedAt ?? new Date().toISOString(),
        komi: replayed.komi,
        portau: replayed.portau,
        baseline,
        results: nextResults,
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
    const resultId = generateResultId("komi", recordedAt);

    const record: MiniGameRecordedResult = {
        id: resultId,
        game: "komi",
        outcome: params.outcome,
        moves: safeMoves,
        boardSize: params.boardSize,
        difficulty: params.difficulty,
        mixedDifficulty,
        recordedAt,
    };
    const token: MiniGameRetractionToken = {
        resultId,
        game: "komi",
        outcome: params.outcome,
        moves: safeMoves,
        boardSize: params.boardSize,
        difficulty: params.difficulty,
        mixedDifficulty,
        recordedAt,
    };
    return { store: appendRecordedResult(store, record), token };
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
    return retractRecordedResult(store, token, retractedAt);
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
    const resultId = generateResultId("portau", recordedAt);

    const record: MiniGameRecordedResult = {
        id: resultId,
        game: "portau",
        outcome: params.outcome,
        moves: safeMoves,
        difficulty: params.difficulty,
        mixedDifficulty,
        recordedAt,
    };
    const token: MiniGameRetractionToken = {
        resultId,
        game: "portau",
        outcome: params.outcome,
        moves: safeMoves,
        difficulty: params.difficulty,
        mixedDifficulty,
        recordedAt,
    };
    return { store: appendRecordedResult(store, record), token };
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
    return retractRecordedResult(store, token, retractedAt);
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
    const { baseline, results } = resolveBaselineAndResults(store);
    const emptyBuckets = createEmptyStatsBuckets();
    const nextBaseline: MiniGameStatsBuckets = game === "komi"
        ? { komi: emptyBuckets.komi, portau: baseline.portau }
        : { komi: baseline.komi, portau: emptyBuckets.portau };
    const nextResults = results.filter((entry) => entry.game !== game);
    const replayed = replayMiniGameStats(nextBaseline, nextResults);
    return {
        version: 1,
        updatedAt: timestamp,
        komi: replayed.komi,
        portau: replayed.portau,
        baseline: nextBaseline,
        results: nextResults,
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

function parseStatsBuckets(rawKomiInput: unknown, rawPortauInput: unknown): MiniGameStatsBuckets | null {
    if (
        typeof rawKomiInput !== "object" || rawKomiInput === null || Array.isArray(rawKomiInput) ||
        typeof rawPortauInput !== "object" || rawPortauInput === null || Array.isArray(rawPortauInput)
    ) {
        return null;
    }
    const rawKomi = rawKomiInput as Partial<{ overall: unknown; byKey: unknown }>;
    const rawPortau = rawPortauInput as Partial<{ overall: unknown; byDifficulty: unknown }>;
    const komiOverall = parseStatBucket(rawKomi.overall);
    const portauOverall = parseStatBucket(rawPortau.overall);
    if (!komiOverall || !portauOverall) return null;
    if (
        typeof rawKomi.byKey !== "object" || rawKomi.byKey === null || Array.isArray(rawKomi.byKey) ||
        typeof rawPortau.byDifficulty !== "object" || rawPortau.byDifficulty === null || Array.isArray(rawPortau.byDifficulty)
    ) {
        return null;
    }

    const komiByKey: Record<string, MiniGameStatBucket> = {};
    for (const [key, value] of Object.entries(rawKomi.byKey as Record<string, unknown>)) {
        if (!KOMI_KEY_PATTERN.test(key)) return null;
        const parsed = parseStatBucket(value);
        if (!parsed) return null;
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
        if (!parsed) return null;
        portauByDifficulty[diff] = parsed;
    }

    return {
        komi: { overall: komiOverall, byKey: komiByKey },
        portau: { overall: portauOverall, byDifficulty: portauByDifficulty },
    };
}

function parseRecordedResult(raw: unknown): MiniGameRecordedResult | null {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const candidate = raw as Partial<Record<keyof MiniGameRecordedResult, unknown>>;
    if (typeof candidate.id !== "string" || candidate.id.length === 0) return null;
    if (candidate.game !== "komi" && candidate.game !== "portau") return null;
    if (candidate.outcome !== "win" && candidate.outcome !== "loss" && candidate.outcome !== "draw") return null;
    if (!isNonNegativeSafeInt(candidate.moves)) return null;
    if (
        candidate.difficulty !== "easy" &&
        candidate.difficulty !== "balanced" &&
        candidate.difficulty !== "expert"
    ) {
        return null;
    }
    if (typeof candidate.mixedDifficulty !== "boolean") return null;
    if (typeof candidate.recordedAt !== "string") return null;
    if (candidate.game === "komi") {
        if (candidate.boardSize !== 5 && candidate.boardSize !== 9) return null;
        return {
            id: candidate.id,
            game: "komi",
            outcome: candidate.outcome,
            moves: candidate.moves,
            boardSize: candidate.boardSize,
            difficulty: candidate.difficulty,
            mixedDifficulty: candidate.mixedDifficulty,
            recordedAt: candidate.recordedAt,
        };
    }
    if (candidate.boardSize !== undefined) return null;
    return {
        id: candidate.id,
        game: "portau",
        outcome: candidate.outcome,
        moves: candidate.moves,
        difficulty: candidate.difficulty,
        mixedDifficulty: candidate.mixedDifficulty,
        recordedAt: candidate.recordedAt,
    };
}

function bucketsEqual(a: MiniGameStatBucket, b: MiniGameStatBucket): boolean {
    return (
        a.played === b.played &&
        a.wins === b.wins &&
        a.losses === b.losses &&
        a.draws === b.draws &&
        a.currentStreak === b.currentStreak &&
        a.bestStreak === b.bestStreak &&
        a.totalMoves === b.totalMoves
    );
}

function statsBucketsEqual(a: MiniGameStatsBuckets, b: MiniGameStatsBuckets): boolean {
    if (!bucketsEqual(a.komi.overall, b.komi.overall)) return false;
    if (!bucketsEqual(a.portau.overall, b.portau.overall)) return false;
    const aKeys = Object.keys(a.komi.byKey);
    const bKeys = Object.keys(b.komi.byKey);
    if (aKeys.length !== bKeys.length) return false;
    for (const key of aKeys) {
        const bVal = b.komi.byKey[key];
        if (!bVal || !bucketsEqual(a.komi.byKey[key]!, bVal)) return false;
    }
    for (const diff of MINI_GAME_DIFFICULTIES) {
        if (!bucketsEqual(a.portau.byDifficulty[diff], b.portau.byDifficulty[diff])) return false;
    }
    return true;
}

export function parseMiniGameStatsStore(raw: unknown): MiniGameStatsStore {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return createEmptyMiniGameStatsStore();
    }
    const root = raw as Partial<{
        version: unknown;
        updatedAt: unknown;
        komi: unknown;
        portau: unknown;
        baseline: unknown;
        results: unknown;
    }>;
    if (root.version !== 1) {
        return createEmptyMiniGameStatsStore();
    }
    const updatedAt = root.updatedAt === null || typeof root.updatedAt === "string" ? root.updatedAt : null;
    const buckets = parseStatsBuckets(root.komi, root.portau);
    if (!buckets) {
        return createEmptyMiniGameStatsStore();
    }

    if (root.results === undefined && root.baseline === undefined) {
        // Legacy v1 store without match-keyed results: preserve aggregates as baseline.
        return {
            version: 1,
            updatedAt,
            komi: buckets.komi,
            portau: buckets.portau,
            baseline: cloneStatsBuckets(buckets),
            results: [],
        };
    }

    if (!Array.isArray(root.results) || root.results.length > MAX_RETAINED_RESULTS) {
        return createEmptyMiniGameStatsStore();
    }
    const parsedResults: MiniGameRecordedResult[] = [];
    const seenIds = new Set<string>();
    for (const entry of root.results) {
        const parsed = parseRecordedResult(entry);
        if (!parsed || seenIds.has(parsed.id)) {
            return createEmptyMiniGameStatsStore();
        }
        seenIds.add(parsed.id);
        parsedResults.push(parsed);
    }

    let baseline = createEmptyStatsBuckets();
    if (root.baseline !== undefined) {
        if (typeof root.baseline !== "object" || root.baseline === null || Array.isArray(root.baseline)) {
            return createEmptyMiniGameStatsStore();
        }
        const rawBase = root.baseline as Partial<{ komi: unknown; portau: unknown }>;
        const parsedBase = parseStatsBuckets(rawBase.komi, rawBase.portau);
        if (!parsedBase) return createEmptyMiniGameStatsStore();
        baseline = parsedBase;
    }

    const replayed = replayMiniGameStats(baseline, parsedResults);
    if (!statsBucketsEqual(replayed, buckets)) {
        return createEmptyMiniGameStatsStore();
    }

    return {
        version: 1,
        updatedAt,
        komi: replayed.komi,
        portau: replayed.portau,
        baseline,
        results: parsedResults,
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
