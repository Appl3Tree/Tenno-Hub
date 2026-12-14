import { describe, expect, it } from "vitest";
import { PR } from "../../../domain/ids/prereqIds";
import {
    canAccessDuviriStarChart,
    canAccessTauStarChart,
    hasTauProloguePrerequisites,
} from "../starChartAccess";

describe("spoiler-gated star chart access", () => {
    it("requires the Duviri quest and its junction prerequisite to be marked", () => {
        expect(canAccessDuviriStarChart({ [PR.DUVIRI_PARADOX]: true })).toBe(false);
        expect(canAccessDuviriStarChart({
            [PR.DUVIRI_PARADOX]: true,
            [PR.JUNCTION_SATURN_URANUS]: true,
        })).toBe(true);
    });

    it("requires all three Tau prologue chapters before the Tau quest can reveal its chart", () => {
        const chapters = {
            [PR.TAU_PROLOGUE_LUA]: true,
            [PR.TAU_PROLOGUE_VESSEL]: true,
            [PR.TAU_PROLOGUE_ERIS_MORTEM]: true,
        };

        expect(hasTauProloguePrerequisites({ ...chapters, [PR.TAU_PROLOGUE_VESSEL]: false })).toBe(false);
        expect(canAccessTauStarChart({ ...chapters })).toBe(false);
        expect(canAccessTauStarChart({ ...chapters, [PR.TAU_QUEST]: true })).toBe(true);
    });
});
