import { describe, expect, it } from "vitest";
import {
    cycleTriStateFilterMode,
    getTriStateValueMode,
    matchesTriStateFilter,
    normalizeTriStateLists,
    parseTriStateParam,
    setTriStateValueMode,
    toggleDirectExcludeMode,
    toggleExplicitTriStateMode,
    type TriStateFilterMode,
} from "../triStateFilter";

const REGISTRY = ["alpha", "bravo", "charlie", "delta"] as const;
type Key = (typeof REGISTRY)[number];
const VALID = new Set<Key>(REGISTRY);

describe("triStateFilter shared algebra", () => {
    it("cycles Neutral -> Include -> Exclude -> Neutral in 3 ordinary activations", () => {
        let mode: TriStateFilterMode = "neutral";
        mode = cycleTriStateFilterMode(mode);
        expect(mode).toBe("include");
        mode = cycleTriStateFilterMode(mode);
        expect(mode).toBe("exclude");
        mode = cycleTriStateFilterMode(mode);
        expect(mode).toBe("neutral");
    });

    it("supports direct exclude shortcut and explicit +/- buttons atomically", () => {
        expect(toggleDirectExcludeMode("neutral")).toBe("exclude");
        expect(toggleDirectExcludeMode("include")).toBe("exclude");
        expect(toggleDirectExcludeMode("exclude")).toBe("neutral");

        expect(toggleExplicitTriStateMode("neutral", "include")).toBe("include");
        expect(toggleExplicitTriStateMode("include", "include")).toBe("neutral");
        expect(toggleExplicitTriStateMode("include", "exclude")).toBe("exclude");
        expect(toggleExplicitTriStateMode("exclude", "exclude")).toBe("neutral");
        expect(toggleExplicitTriStateMode("exclude", "include")).toBe("include");
    });

    it("preserves orthogonal negative exclusions when adding and removing positive inclusions", () => {
        const step1 = setTriStateValueMode({ include: [], exclude: [] }, "alpha", "exclude", REGISTRY);
        expect(step1).toEqual({ include: [], exclude: ["alpha"] });

        const step2 = setTriStateValueMode(step1, "bravo", "include", REGISTRY);
        expect(step2).toEqual({ include: ["bravo"], exclude: ["alpha"] });

        const step3 = setTriStateValueMode(step2, "bravo", "neutral", REGISTRY);
        expect(step3).toEqual({ include: [], exclude: ["alpha"] });
        expect(getTriStateValueMode(step3, "alpha")).toBe("exclude");
        expect(getTriStateValueMode(step3, "bravo")).toBe("neutral");
    });

    it("gives inclusion priority on malformed conflicting inputs and sorts in registry order", () => {
        const normalized = normalizeTriStateLists(
            ["delta", "bravo", "bravo"],
            ["bravo", "charlie", "alpha"],
            REGISTRY,
        );
        expect(normalized).toEqual({
            include: ["bravo", "delta"],
            exclude: ["alpha", "charlie"],
        });
    });

    it("keeps unresolved/null values under negative exclusions while requiring confirmed membership for positive includes", () => {
        expect(matchesTriStateFilter<Key>(null, new Set(), new Set(["alpha"]))).toBe(true);
        expect(matchesTriStateFilter<Key>("unresolved", new Set(), new Set(["alpha", "bravo"]))).toBe(true);
        expect(matchesTriStateFilter<Key>(null, new Set(["alpha"]), new Set())).toBe(false);
        expect(matchesTriStateFilter<Key>("unresolved", new Set(["alpha"]), new Set())).toBe(false);
    });

    it("parses repeated, comma-encoded, whitespace-padded, and unknown URL parameters safely", () => {
        const params = new URLSearchParams("k=CHARLIE, alpha ,,unknown&k=bravo,alpha");
        expect(parseTriStateParam(params, "k", VALID)).toEqual(["charlie", "alpha", "bravo"]);
    });
});
