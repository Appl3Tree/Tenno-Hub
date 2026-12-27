import { describe, expect, it } from "vitest";
import {
    getKomiLegalMoves,
    playKomiMove,
} from "../komiSolver";
import {
    getPortauDeckAvailability,
    getPortauPlacement,
    validatePortauInput,
} from "../portauSolver";
import {
    createEmptyMiniGameStatsStore,
    exportMiniGameStatsJson,
    getAverageMoves,
    getWinRatePercent,
    KOMI_PRACTICE_DRILLS,
    KOMI_TRAINING_LESSONS,
    komiStatsKey,
    loadMiniGameStats,
    MINI_GAME_TRAINING_STORAGE_KEY,
    parseMiniGameStatsStore,
    PORTAU_PRACTICE_SCENARIOS,
    PORTAU_TRAINING_LESSONS,
    recordKomiPracticeOutcome,
    recordKomiPracticeOutcomeWithToken,
    recordPortauPracticeOutcome,
    recordPortauPracticeOutcomeWithToken,
    resetMiniGameStats,
    retractKomiPracticeOutcome,
    retractPortauPracticeOutcome,
    saveMiniGameStats,
    updateMiniGameStats,
} from "../miniGameTraining";

function createMemoryStorage(initial: Record<string, string> = {}) {
    const map = new Map<string, string>(Object.entries(initial));
    return {
        getItem(key: string): string | null {
            return map.get(key) ?? null;
        },
        setItem(key: string, value: string): void {
            map.set(key, value);
        },
    };
}

describe("miniGameTraining statistics", () => {
    it("tracks wins, losses, draws, streaks, average moves, and per-difficulty breakdowns", () => {
        let store = createEmptyMiniGameStatsStore();

        store = recordKomiPracticeOutcome(store, {
            outcome: "win",
            boardSize: 9,
            difficulty: "balanced",
            moves: 18,
            recordedAt: "2026-04-01T00:00:00.000Z",
        });
        store = recordKomiPracticeOutcome(store, {
            outcome: "win",
            boardSize: 9,
            difficulty: "balanced",
            moves: 22,
            recordedAt: "2026-04-01T00:01:00.000Z",
        });
        store = recordKomiPracticeOutcome(store, {
            outcome: "loss",
            boardSize: 5,
            difficulty: "easy",
            moves: 12,
            recordedAt: "2026-04-01T00:02:00.000Z",
        });
        store = recordKomiPracticeOutcome(store, {
            outcome: "draw",
            boardSize: 5,
            difficulty: "easy",
            moves: 20,
            recordedAt: "2026-04-01T00:03:00.000Z",
        });

        expect(store.komi.overall).toEqual({
            played: 4,
            wins: 2,
            losses: 1,
            draws: 1,
            currentStreak: 0,
            bestStreak: 2,
            totalMoves: 72,
        });
        expect(getWinRatePercent(store.komi.overall)).toBe(50);
        expect(getAverageMoves(store.komi.overall)).toBe(18);

        const nineBalanced = store.komi.byKey[komiStatsKey(9, "balanced")];
        expect(nineBalanced).toEqual({
            played: 2,
            wins: 2,
            losses: 0,
            draws: 0,
            currentStreak: 2,
            bestStreak: 2,
            totalMoves: 40,
        });

        const fiveEasy = store.komi.byKey[komiStatsKey(5, "easy")];
        expect(fiveEasy).toEqual({
            played: 2,
            wins: 0,
            losses: 1,
            draws: 1,
            currentStreak: 0,
            bestStreak: 0,
            totalMoves: 32,
        });

        store = recordPortauPracticeOutcome(store, {
            outcome: "win",
            difficulty: "expert",
            moves: 15,
            recordedAt: "2026-04-01T00:04:00.000Z",
        });
        store = recordPortauPracticeOutcome(store, {
            outcome: "win",
            difficulty: "expert",
            moves: 11,
            recordedAt: "2026-04-01T00:05:00.000Z",
        });

        expect(store.portau.overall.played).toBe(2);
        expect(store.portau.overall.currentStreak).toBe(2);
        expect(store.portau.overall.bestStreak).toBe(2);
        expect(store.portau.byDifficulty.expert.wins).toBe(2);
        expect(getAverageMoves(store.portau.byDifficulty.expert)).toBe(13);
    });

    it("exports valid JSON and supports scoped resets (komi, portau, all)", () => {
        let store = createEmptyMiniGameStatsStore();
        store = recordKomiPracticeOutcome(store, {
            outcome: "win",
            boardSize: 9,
            difficulty: "expert",
            moves: 25,
            recordedAt: "2026-04-01T00:00:00.000Z",
        });
        store = recordPortauPracticeOutcome(store, {
            outcome: "loss",
            difficulty: "balanced",
            moves: 14,
            recordedAt: "2026-04-01T00:01:00.000Z",
        });

        const exported = exportMiniGameStatsJson(store);
        const reparsed = parseMiniGameStatsStore(JSON.parse(exported));
        expect(reparsed).toEqual(store);

        const komiReset = resetMiniGameStats(store, "komi", "2026-04-01T00:02:00.000Z");
        expect(komiReset.komi.overall.played).toBe(0);
        expect(komiReset.komi.byKey).toEqual({});
        expect(komiReset.portau.overall.played).toBe(1);

        const portauReset = resetMiniGameStats(store, "portau", "2026-04-01T00:03:00.000Z");
        expect(portauReset.portau.overall.played).toBe(0);
        expect(portauReset.portau.byDifficulty.balanced.played).toBe(0);
        expect(portauReset.komi.overall.played).toBe(1);

        const allReset = resetMiniGameStats(store);
        expect(allReset.komi.overall.played).toBe(0);
        expect(allReset.portau.overall.played).toBe(0);
        expect(allReset.updatedAt).toBeNull();
    });

    it("persists to localStorage and falls back cleanly on corrupted or invalid payloads", () => {
        const storage = createMemoryStorage();
        let store = createEmptyMiniGameStatsStore();
        store = recordKomiPracticeOutcome(store, {
            outcome: "win",
            boardSize: 5,
            difficulty: "balanced",
            moves: 10,
            recordedAt: "2026-04-01T00:00:00.000Z",
        });

        expect(saveMiniGameStats(store, storage)).toBe(true);
        expect(loadMiniGameStats(storage)).toEqual(store);

        // Corrupted JSON
        const brokenJson = createMemoryStorage({
            [MINI_GAME_TRAINING_STORAGE_KEY]: "{not-valid-json",
        });
        expect(loadMiniGameStats(brokenJson)).toEqual(createEmptyMiniGameStatsStore());

        // Invalid schema (mismatched played vs wins+losses+draws)
        const inconsistent = createMemoryStorage({
            [MINI_GAME_TRAINING_STORAGE_KEY]: JSON.stringify({
                ...store,
                komi: {
                    ...store.komi,
                    overall: { ...store.komi.overall, played: 99 },
                },
            }),
        });
        expect(loadMiniGameStats(inconsistent)).toEqual(createEmptyMiniGameStatsStore());

        // Invalid schema (bestStreak < currentStreak)
        const badStreak = createMemoryStorage({
            [MINI_GAME_TRAINING_STORAGE_KEY]: JSON.stringify({
                ...store,
                komi: {
                    ...store.komi,
                    overall: { ...store.komi.overall, currentStreak: 5, bestStreak: 2 },
                },
            }),
        });
        expect(loadMiniGameStats(badStreak)).toEqual(createEmptyMiniGameStatsStore());

        // Throwing storage implementation
        const throwingStorage = {
            getItem(): string | null {
                throw new Error("storage blocked");
            },
            setItem(): void {
                throw new Error("quota exceeded");
            },
        };
        expect(loadMiniGameStats(throwingStorage)).toEqual(createEmptyMiniGameStatsStore());
        expect(saveMiniGameStats(store, throwingStorage)).toBe(false);
    });

    it("retracts recorded outcomes on Undo and refuses to resurrect stats after Reset", () => {
        let store = createEmptyMiniGameStatsStore();
        // Prior win establishes streak = 1
        store = recordKomiPracticeOutcome(store, {
            outcome: "win",
            boardSize: 9,
            difficulty: "balanced",
            moves: 14,
            recordedAt: "2026-04-01T00:00:00.000Z",
        });

        // Second win raises streak to 2
        const second = recordKomiPracticeOutcomeWithToken(store, {
            outcome: "win",
            boardSize: 9,
            difficulty: "balanced",
            moves: 10,
            recordedAt: "2026-04-01T00:01:00.000Z",
        });
        expect(second.store.komi.overall.currentStreak).toBe(2);
        expect(second.store.komi.overall.bestStreak).toBe(2);

        // Undo retracts second win and restores prior streak = 1
        const retracted = retractKomiPracticeOutcome(
            second.store,
            second.token,
            "2026-04-01T00:02:00.000Z",
        );
        expect(retracted.komi.overall).toEqual({
            played: 1,
            wins: 1,
            losses: 0,
            draws: 0,
            currentStreak: 1,
            bestStreak: 1,
            totalMoves: 14,
        });
        expect(retracted.komi.byKey[komiStatsKey(9, "balanced")].bestStreak).toBe(1);

        // Reset invalidates retraction: retracting against a reset store is a safe no-op
        const afterReset = resetMiniGameStats(second.store, "komi", "2026-04-01T00:03:00.000Z");
        const undoAfterReset = retractKomiPracticeOutcome(afterReset, second.token);
        expect(undoAfterReset).toEqual(afterReset);
        expect(undoAfterReset.komi.overall.played).toBe(0);

        // Portau win -> loss -> undo restores prior win streak
        let portauStore = recordPortauPracticeOutcome(createEmptyMiniGameStatsStore(), {
            outcome: "win",
            difficulty: "expert",
            moves: 12,
            recordedAt: "2026-04-01T00:04:00.000Z",
        });
        const portauLoss = recordPortauPracticeOutcomeWithToken(portauStore, {
            outcome: "loss",
            difficulty: "expert",
            moves: 9,
            recordedAt: "2026-04-01T00:05:00.000Z",
        });
        expect(portauLoss.store.portau.overall.currentStreak).toBe(0);

        portauStore = retractPortauPracticeOutcome(
            portauLoss.store,
            portauLoss.token,
            "2026-04-01T00:06:00.000Z",
        );
        expect(portauStore.portau.overall).toEqual({
            played: 1,
            wins: 1,
            losses: 0,
            draws: 0,
            currentStreak: 1,
            bestStreak: 1,
            totalMoves: 12,
        });
        expect(portauStore.portau.byDifficulty.expert.currentStreak).toBe(1);
    });

    it("preserves exact streaks when retracting across interleaved cross-tab saves and scoped resets", () => {
        const sharedStorage = createMemoryStorage();

        // 1. Komi win establishes streak = 1
        updateMiniGameStats(
            (latest) =>
                recordKomiPracticeOutcome(latest, {
                    outcome: "win",
                    boardSize: 9,
                    difficulty: "balanced",
                    moves: 14,
                    recordedAt: "2026-04-01T00:00:00.000Z",
                }),
            sharedStorage,
        );

        // 2. Komi loss breaks streak to 0
        let komiLossToken: ReturnType<typeof recordKomiPracticeOutcomeWithToken>["token"] | null = null;
        const afterKomiLoss = updateMiniGameStats((latest) => {
            const recorded = recordKomiPracticeOutcomeWithToken(latest, {
                outcome: "loss",
                boardSize: 9,
                difficulty: "balanced",
                moves: 16,
                recordedAt: "2026-04-01T00:01:00.000Z",
            });
            komiLossToken = recorded.token;
            return recorded.store;
        }, sharedStorage);
        expect(afterKomiLoss.komi.overall.currentStreak).toBe(0);
        expect(afterKomiLoss.komi.byKey[komiStatsKey(9, "balanced")].currentStreak).toBe(0);

        // 3. Portau save in another tab updates the shared store timestamp
        const afterPortauSave = updateMiniGameStats(
            (latest) =>
                recordPortauPracticeOutcome(latest, {
                    outcome: "win",
                    difficulty: "expert",
                    moves: 10,
                    recordedAt: "2026-04-01T00:02:00.000Z",
                }),
            sharedStorage,
        );
        expect(afterPortauSave.portau.overall.currentStreak).toBe(1);

        // 4. Undo Komi loss -> exact replay restores Komi streak = 1 without losing Portau save
        const afterUndoKomiLoss = updateMiniGameStats(
            (latest) => retractKomiPracticeOutcome(latest, komiLossToken!, "2026-04-01T00:03:00.000Z"),
            sharedStorage,
        );
        expect(afterUndoKomiLoss.komi.overall).toEqual({
            played: 1,
            wins: 1,
            losses: 0,
            draws: 0,
            currentStreak: 1,
            bestStreak: 1,
            totalMoves: 14,
        });
        expect(afterUndoKomiLoss.komi.byKey[komiStatsKey(9, "balanced")]).toEqual({
            played: 1,
            wins: 1,
            losses: 0,
            draws: 0,
            currentStreak: 1,
            bestStreak: 1,
            totalMoves: 14,
        });
        expect(afterUndoKomiLoss.portau.overall.played).toBe(1);
        expect(afterUndoKomiLoss.portau.overall.currentStreak).toBe(1);

        // 5. Same-game cross-tab undo (Tab A win -> Tab B loss -> Undo Tab A win) replays exact streaks
        let tabAWinToken: ReturnType<typeof recordKomiPracticeOutcomeWithToken>["token"] | null = null;
        updateMiniGameStats((latest) => {
            const recorded = recordKomiPracticeOutcomeWithToken(latest, {
                outcome: "win",
                boardSize: 9,
                difficulty: "balanced",
                moves: 12,
                recordedAt: "2026-04-01T00:04:00.000Z",
            });
            tabAWinToken = recorded.token;
            return recorded.store;
        }, sharedStorage);
        updateMiniGameStats(
            (latest) =>
                recordKomiPracticeOutcome(latest, {
                    outcome: "loss",
                    boardSize: 9,
                    difficulty: "balanced",
                    moves: 9,
                    recordedAt: "2026-04-01T00:05:00.000Z",
                }),
            sharedStorage,
        );
        // Scoped Portau reset in another tab does not invalidate Komi's match-keyed undo token
        updateMiniGameStats(
            (latest) => resetMiniGameStats(latest, "portau", "2026-04-01T00:06:00.000Z"),
            sharedStorage,
        );
        const afterTabAUndo = updateMiniGameStats(
            (latest) => retractKomiPracticeOutcome(latest, tabAWinToken!, "2026-04-01T00:07:00.000Z"),
            sharedStorage,
        );
        expect(afterTabAUndo.komi.overall).toEqual({
            played: 2,
            wins: 1,
            losses: 1,
            draws: 0,
            currentStreak: 0,
            bestStreak: 1,
            totalMoves: 23,
        });
        expect(afterTabAUndo.portau.overall.played).toBe(0);

        // 6. Legacy v1 payload without baseline/results parses cleanly and preserves aggregates
        const legacyPayload = {
            version: 1,
            updatedAt: "2026-04-01T00:00:00.000Z",
            komi: {
                overall: { played: 2, wins: 2, losses: 0, draws: 0, currentStreak: 2, bestStreak: 2, totalMoves: 24 },
                byKey: {
                    "9x9:balanced": { played: 2, wins: 2, losses: 0, draws: 0, currentStreak: 2, bestStreak: 2, totalMoves: 24 },
                },
            },
            portau: {
                overall: { played: 0, wins: 0, losses: 0, draws: 0, currentStreak: 0, bestStreak: 0, totalMoves: 0 },
                byDifficulty: {
                    easy: { played: 0, wins: 0, losses: 0, draws: 0, currentStreak: 0, bestStreak: 0, totalMoves: 0 },
                    balanced: { played: 0, wins: 0, losses: 0, draws: 0, currentStreak: 0, bestStreak: 0, totalMoves: 0 },
                    expert: { played: 0, wins: 0, losses: 0, draws: 0, currentStreak: 0, bestStreak: 0, totalMoves: 0 },
                },
            },
        };
        const migrated = parseMiniGameStatsStore(legacyPayload);
        expect(migrated.komi.overall.currentStreak).toBe(2);
        const afterNewWin = recordKomiPracticeOutcome(migrated, {
            outcome: "win",
            boardSize: 9,
            difficulty: "balanced",
            moves: 10,
            recordedAt: "2026-04-01T00:08:00.000Z",
        });
        expect(afterNewWin.komi.overall.currentStreak).toBe(3);
        expect(afterNewWin.komi.overall.bestStreak).toBe(3);
    });

    it("uses atomic updateMiniGameStats so concurrent tabs never overwrite or resurrect history", () => {
        const sharedStorage = createMemoryStorage();

        // Tab A records a Komi win
        updateMiniGameStats(
            (latest) =>
                recordKomiPracticeOutcome(latest, {
                    outcome: "win",
                    boardSize: 5,
                    difficulty: "easy",
                    moves: 8,
                    recordedAt: "2026-04-01T00:00:00.000Z",
                }),
            sharedStorage,
        );

        // Tab B records a Portau win in the same storage
        updateMiniGameStats(
            (latest) =>
                recordPortauPracticeOutcome(latest, {
                    outcome: "win",
                    difficulty: "balanced",
                    moves: 11,
                    recordedAt: "2026-04-01T00:01:00.000Z",
                }),
            sharedStorage,
        );

        // Tab A (which might have stale React state) records another Komi loss atomically
        const afterTabA = updateMiniGameStats(
            (latest) =>
                recordKomiPracticeOutcome(latest, {
                    outcome: "loss",
                    boardSize: 5,
                    difficulty: "easy",
                    moves: 12,
                    recordedAt: "2026-04-01T00:02:00.000Z",
                }),
            sharedStorage,
        );

        // Both Tab A's Komi stats and Tab B's Portau stats are preserved
        expect(afterTabA.komi.overall.played).toBe(2);
        expect(afterTabA.portau.overall.played).toBe(1);

        // Tab B resets all stats; a subsequent atomic update from Tab A does not resurrect old history
        updateMiniGameStats((latest) => resetMiniGameStats(latest), sharedStorage);
        const afterResetAndNewMatch = updateMiniGameStats(
            (latest) =>
                recordKomiPracticeOutcome(latest, {
                    outcome: "win",
                    boardSize: 9,
                    difficulty: "balanced",
                    moves: 15,
                    recordedAt: "2026-04-01T00:03:00.000Z",
                }),
            sharedStorage,
        );
        expect(afterResetAndNewMatch.komi.overall.played).toBe(1);
        expect(afterResetAndNewMatch.portau.overall.played).toBe(0);
    });

    it("excludes mixed-difficulty practice matches from single-difficulty buckets", () => {
        let store = createEmptyMiniGameStatsStore();
        const komiMixed = recordKomiPracticeOutcomeWithToken(store, {
            outcome: "win",
            boardSize: 9,
            difficulty: "easy",
            mixedDifficulty: true,
            moves: 16,
            recordedAt: "2026-04-01T00:00:00.000Z",
        });
        expect(komiMixed.store.komi.overall.played).toBe(1);
        expect(komiMixed.store.komi.overall.wins).toBe(1);
        expect(komiMixed.store.komi.byKey).toEqual({});

        // Retracting a mixed-difficulty Komi match cleanly reverts overall without touching byKey
        const komiRetracted = retractKomiPracticeOutcome(komiMixed.store, komiMixed.token);
        expect(komiRetracted.komi.overall.played).toBe(0);
        expect(komiRetracted.komi.byKey).toEqual({});

        const portauMixed = recordPortauPracticeOutcomeWithToken(store, {
            outcome: "win",
            difficulty: "easy",
            mixedDifficulty: true,
            moves: 10,
            recordedAt: "2026-04-01T00:01:00.000Z",
        });
        store = portauMixed.store;
        expect(store.portau.overall.played).toBe(1);
        expect(store.portau.byDifficulty.easy.played).toBe(0);
        expect(store.portau.byDifficulty.balanced.played).toBe(0);
        expect(store.portau.byDifficulty.expert.played).toBe(0);

        const portauRetracted = retractPortauPracticeOutcome(store, portauMixed.token);
        expect(portauRetracted.portau.overall.played).toBe(0);
    });
});

describe("miniGameTraining drills and lessons", () => {
    it("provides sourced lessons and legal, playable Komi drills", () => {
        expect(KOMI_TRAINING_LESSONS).toHaveLength(4);
        expect(KOMI_PRACTICE_DRILLS.length).toBeGreaterThanOrEqual(2);

        for (const drill of KOMI_PRACTICE_DRILLS) {
            expect(drill.position.size).toBe(drill.boardSize);
            expect(drill.position.toMove).toBe("you");
            expect(drill.position.winner).toBeNull();
            const legalMoves = getKomiLegalMoves(drill.position);
            expect(legalMoves.length).toBeGreaterThan(0);
        }

        // Verify One-Move Capture Drill actually captures on C1 (point 2 on 5x5)
        const captureDrill = KOMI_PRACTICE_DRILLS.find((d) => d.id === "komi-one-move-capture");
        expect(captureDrill).toBeDefined();
        const captureResult = playKomiMove(captureDrill!.position, 2);
        expect(captureResult.ok).toBe(true);
        if (captureResult.ok) {
            expect(captureResult.capturedCount).toBe(1);
        }

        // Verify A1 Corner Trap Opening Drill has A1 blocked by ko and A3 (point 18 on 9x9) legal
        const cornerDrill = KOMI_PRACTICE_DRILLS.find((d) => d.id === "komi-corner-trap-opening");
        expect(cornerDrill).toBeDefined();
        expect(cornerDrill!.position.forbiddenPoints).toContain(0);
        const koAttempt = playKomiMove(cornerDrill!.position, 0);
        expect(koAttempt).toEqual({ ok: false, reason: "ko" });
        const continuation = playKomiMove(cornerDrill!.position, 18);
        expect(continuation.ok).toBe(true);
    });

    it("provides exact sourced citations and valid Portau practice scenarios", () => {
        expect(PORTAU_TRAINING_LESSONS).toHaveLength(4);
        expect(PORTAU_PRACTICE_SCENARIOS.length).toBeGreaterThanOrEqual(2);

        for (const lesson of PORTAU_TRAINING_LESSONS) {
            expect(lesson.sourceUrl).not.toBe("https://www.warframe.com/updates");
        }
        const tradeLesson = PORTAU_TRAINING_LESSONS.find((l) => l.id === "portau-trade-economy");
        expect(tradeLesson?.sourceUrl).toBe("https://www.warframe.com/en/patch-notes/pc/45-0-0");
        expect(tradeLesson?.summary).toContain("4 paid one-card trades per turn");
        expect(tradeLesson?.summary).toContain("4 per match");

        const deckLesson = PORTAU_TRAINING_LESSONS.find((l) => l.id === "portau-deck-availability");
        expect(deckLesson?.sourceUrl).toBe("https://wiki.warframe.com/w/Portau#Cards");

        for (const scenario of PORTAU_PRACTICE_SCENARIOS) {
            const errors = validatePortauInput(scenario.input);
            expect(errors).toEqual([]);

            const availability = getPortauDeckAvailability(
                scenario.input.board,
                scenario.input.youHand,
                scenario.input.houseHand,
                scenario.input.discardedCards ?? [],
            );
            expect(availability.overages).toEqual([]);
        }

        // Verify Equidistant +7 scenario is score-reachable (opening 4, House 10 -> 0/2) and has a +7 placement on slot 6 ("7")
        const sevenDrill = PORTAU_PRACTICE_SCENARIOS.find((s) => s.id === "portau-equidistant-seven");
        expect(sevenDrill).toBeDefined();
        expect(sevenDrill!.input.youScore).toBe(0);
        expect(sevenDrill!.input.houseScore).toBe(2);
        const placement = getPortauPlacement(sevenDrill!.input.board, "7", 6);
        expect(placement).toEqual({ type: "play", card: "7", slot: 6, points: 7 });

        // Verify Joker steal scenario is score-reachable (opening 2, House Joker->6, You->8, House->Q -> 2/4, no discard)
        const jokerDrill = PORTAU_PRACTICE_SCENARIOS.find((s) => s.id === "portau-joker-steal-tempo");
        expect(jokerDrill).toBeDefined();
        expect(jokerDrill!.input.youScore).toBe(2);
        expect(jokerDrill!.input.houseScore).toBe(4);
        expect(jokerDrill!.input.discardedCards).toEqual([]);
        expect(getPortauPlacement(jokerDrill!.input.board, "6", 5)).toEqual({
            type: "steal",
            card: "6",
            slot: 5,
            points: 0,
        });
        expect(getPortauPlacement(jokerDrill!.input.board, "4", 3)).toEqual({
            type: "play",
            card: "4",
            slot: 3,
            points: 7,
        });
    });
});
