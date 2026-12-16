import { describe, expect, it } from "vitest";
import { isFiniteObjectiveBetter } from "../buildOptimizerCore";

describe("finite objective ordering", () => {
    it("prefers the faster kill when fixed-window applied damage is capped", () => {
        const slow = { score: 400_000, timeToKillSeconds: 3.9 };
        const fast = { score: 400_000, timeToKillSeconds: 2.1 };
        expect(isFiniteObjectiveBetter("windowDps", fast, slow)).toBe(true);
        expect(isFiniteObjectiveBetter("windowDps", slow, fast)).toBe(false);
        expect(isFiniteObjectiveBetter("windowDps", fast, fast)).toBe(false);
    });

    it("keeps applied window damage primary and does not invent a missing kill time", () => {
        const partial = { score: 300_000, timeToKillSeconds: null };
        const killed = { score: 400_000, timeToKillSeconds: 3 };
        expect(isFiniteObjectiveBetter("windowDps", killed, partial)).toBe(true);
        expect(isFiniteObjectiveBetter("windowDps", { ...killed, timeToKillSeconds: null }, killed)).toBe(false);
        expect(isFiniteObjectiveBetter("windowDps", killed, { ...killed, timeToKillSeconds: null })).toBe(false);
    });
});
