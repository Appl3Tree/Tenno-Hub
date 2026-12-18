import { describe, expect, it } from "vitest";
import { SY } from "../../ids/syndicateIds";
import { canShowTauSyndicate } from "../visibility";

describe("Tau syndicate visibility", () => {
    it("reveals only reported affiliations without unlocking the Tau quest", () => {
        const rows = [{ tag: "TauFornaxSyndicate", syndicateId: SY.FORNAX_ALLIANCE, kind: "syndicate" as const, rank: 4 }];
        expect(canShowTauSyndicate(SY.FORNAX_ALLIANCE, false, rows)).toBe(true);
        expect(canShowTauSyndicate(SY.CLEAVING_GLAIVE, false, rows)).toBe(false);
        expect(canShowTauSyndicate(SY.CLEAVING_GLAIVE, true, rows)).toBe(true);
        expect(canShowTauSyndicate(SY.FORNAX_ALLIANCE, false, [{ ...rows[0], rank: undefined }])).toBe(false);
    });
});
