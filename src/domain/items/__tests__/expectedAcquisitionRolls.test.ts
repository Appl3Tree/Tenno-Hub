import { describe, expect, it } from "vitest";
import { expectedEligibleRolls } from "../expectedAcquisitionRolls";

describe("expected eligible acquisition rolls", () => {
    it("uses known probabilities per eligible roll", () => {
        expect(expectedEligibleRolls({ kind: "known", value: 0.1, semantics: "table-slot" })).toBe(10);
        expect(expectedEligibleRolls({ kind: "known", value: 1, semantics: "guaranteed" })).toBe(1);
    });
    it("does not estimate unknown, conditional or impossible rewards", () => {
        expect(expectedEligibleRolls({ kind: "unknown", reason: "Unknown" })).toBeNull();
        expect(expectedEligibleRolls({ kind: "known", value: 0, semantics: "independent-roll" })).toBeNull();
        expect(expectedEligibleRolls({ kind: "conditional", value: 0.5, semantics: "independent-roll",
            condition: "Trigger", trigger: { kind: "unknown", reason: "Unknown" } })).toBeNull();
    });
});
