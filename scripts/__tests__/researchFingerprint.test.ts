import { describe, expect, it } from "vitest";
import { researchFingerprint } from "../lib/researchFingerprint";

describe("research fingerprints", () => {
    it("ignores object key order while detecting changed fields and array order", () => {
        expect(researchFingerprint({ a: 1, b: [2, 3] })).toBe(researchFingerprint({ b: [2, 3], a: 1 }));
        expect(researchFingerprint({ a: 1, b: [2, 3] })).not.toBe(researchFingerprint({ a: 2, b: [2, 3] }));
        expect(researchFingerprint([2, 3])).not.toBe(researchFingerprint([3, 2]));
    });
});
