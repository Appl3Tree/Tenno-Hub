import { describe, expect, it } from "vitest";
import { getAcquisitionSourceAvailability, getReconciledRelicAvailabilityStatus } from "../acquisitionAvailability";

describe("reconciled relic availability", () => {
    it("uses published mission routes and preserves vaulted and retired states", () => {
        for (const [key, expected] of [["neo y2", "available"], ["axi a1", "vaulted"], ["meso v20", "retired"], ["axi unknown", "unknown"]] as const) {
            expect(getReconciledRelicAvailabilityStatus(key)).toBe(expected);
            expect(getAcquisitionSourceAvailability("data:relic/" + key.replace(" ", "/")))
                .toBe(expected === "available" ? "permanent" : expected);
        }
    });
});
