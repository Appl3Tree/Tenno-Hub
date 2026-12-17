import { describe, expect, it } from "vitest";
import { isActionableAcquisitionSource } from "../sharedRequirementEngine";
import type { RequirementAcquisitionOption } from "../sharedRequirementEngine";

describe("acquisition recommendation availability", () => {
    const source: RequirementAcquisitionOption = { sourceId: "data:node/test", label: "Test", state: "progression-locked" };
    it("rejects sources without an availability classification", () => {
        expect(isActionableAcquisitionSource({ ...source, state: "available" })).toBe(false);
    });
    it("never bypasses unavailable or unconfirmed windows when ignoring progression", () => {
        for (const availability of ["retired", "currently-inaccessible", "unknown", "vaulted", "event-limited", "rotational"] as const) {
            expect(isActionableAcquisitionSource({ ...source, availability }, true)).toBe(false);
        }
        expect(isActionableAcquisitionSource({ ...source, availability: "permanent" }, true)).toBe(true);
        expect(isActionableAcquisitionSource({ ...source, availability: "rotational", availabilityConfirmed: true }, true)).toBe(true);
        expect(isActionableAcquisitionSource({ ...source, availability: "retired", availabilityConfirmed: true }, true)).toBe(false);
    });
    it("allows opening an owned vaulted relic without recommending its acquisition", () => {
        const relic = { ...source, sourceId: "data:relic/axi/a1", state: "available" as const, availability: "vaulted" as const };
        expect(isActionableAcquisitionSource(relic)).toBe(false);
        expect(isActionableAcquisitionSource({ ...relic, ownedRelic: true })).toBe(true);
        expect(isActionableAcquisitionSource({ ...relic, sourceId: "data:node/test", ownedRelic: true })).toBe(false);
    });
});
