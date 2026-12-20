import { describe, expect, it } from "vitest";
import { arcaneCopiesForRank } from "../arcaneInventory";

describe("arcaneCopiesForRank", () => {
    it("computes triangular R0-equivalent copies for 3-rank and 5-rank arcanes", () => {
        expect(arcaneCopiesForRank(0)).toBe(1);
        expect(arcaneCopiesForRank(1)).toBe(3);
        expect(arcaneCopiesForRank(2)).toBe(6);
        expect(arcaneCopiesForRank(3)).toBe(10); // 3-rank max
        expect(arcaneCopiesForRank(4)).toBe(15);
        expect(arcaneCopiesForRank(5)).toBe(21); // 5-rank max
    });

    it("clamps negative or invalid ranks to R0 (1 copy)", () => {
        expect(arcaneCopiesForRank(-2)).toBe(1);
        expect(arcaneCopiesForRank(Number.NaN)).toBe(1);
    });
});
