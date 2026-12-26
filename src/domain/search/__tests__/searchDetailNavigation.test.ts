import { describe, expect, it } from "vitest";
import { readCodexHandoffContext } from "../../codex/codexHandoff";
import { buildSearchDetailHash, type SearchDetailRef } from "../searchDetailHash";
import {
    appendSearchDetailRef,
    readSearchDetailHandoffHash,
    resolveStandaloneCloseHash,
    syncSearchDetailStack,
} from "../searchDetailNavigation";

const itemA: SearchDetailRef = { kind: "item", id: "/Lotus/Weapons/Tenno/Rifle/ExampleA" };
const itemB: SearchDetailRef = { kind: "item", id: "/Lotus/Weapons/Tenno/Rifle/ExampleB" };

describe("catalog inspector navigation history", () => {
    it("keeps a nested inspector trail when browser Back is followed by Forward", () => {
        const nested = appendSearchDetailRef([itemA], itemB);
        const afterBack = syncSearchDetailStack(nested, buildSearchDetailHash(itemA));
        const afterForward = syncSearchDetailStack(afterBack, buildSearchDetailHash(itemB));

        expect(afterBack).toEqual([itemA]);
        expect(afterForward).toEqual([itemA, itemB]);
    });

    it("clears the trail after leaving the inspector and resets for a direct link", () => {
        expect(syncSearchDetailStack([itemA, itemB], "")).toEqual([]);
        expect(syncSearchDetailStack([], buildSearchDetailHash(itemB))).toEqual([itemB]);
    });

    it("restores the exact trail across a repeated item on Back, Forward and reload", () => {
        const visited = [itemA, itemB, itemA];
        const root = { tennoHubDossierTrail: [itemA] };
        const nested = { tennoHubDossierTrail: visited };
        expect(syncSearchDetailStack(visited, buildSearchDetailHash(itemA), root)).toEqual([itemA]);
        expect(syncSearchDetailStack([itemA, itemB], buildSearchDetailHash(itemA), nested)).toEqual(visited);
        expect(syncSearchDetailStack([], buildSearchDetailHash(itemA), nested)).toEqual(visited);
        expect(syncSearchDetailStack([], buildSearchDetailHash(itemB), nested)).toEqual([itemB]);
    });

    it("does not duplicate the currently selected inspector entry", () => {
        const stack = appendSearchDetailRef([itemA], itemA);
        expect(stack).toEqual([itemA]);
        expect(appendSearchDetailRef([itemA, itemB], itemA, true)).toEqual([itemA]);
    });

    it("resolves standalone close target deterministically with history-bound handoffs before global fallback (DEV-005)", () => {
        expect(resolveStandaloneCloseHash({})).toBe("#/dashboard");
        expect(resolveStandaloneCloseHash({
            historyHandoffHash: "#/codex?q=tau",
            codexHandoffHash: "#/codex?q=older",
        })).toBe("#/codex?q=tau");
        expect(resolveStandaloneCloseHash({
            historyHandoffHash: null,
            codexHandoffHash: "#/codex?q=prime",
        })).toBe("#/codex?q=prime");
        expect(readSearchDetailHandoffHash({ tennoHubHandoffHash: "#/inventory" })).toBe("#/inventory");
        expect(readSearchDetailHandoffHash({ tennoHubHandoffHash: "javascript:alert(1)" })).toBeNull();
    });

    it("keeps two separate Codex handoffs isolated by history.state without clobbering across Back/Forward (DEV-005)", () => {
        const handoffA = {
            tennoHubCodexHandoff: {
                codexHash: "#/codex?q=tau",
                summaryLabel: "Codex · “tau”",
                query: "tau",
                releaseFilter: { mode: "any" as const },
            },
        };
        const handoffB = {
            tennoHubCodexHandoff: {
                codexHash: "#/codex?q=prime",
                summaryLabel: "Codex · “prime”",
                query: "prime",
                releaseFilter: { mode: "any" as const },
            },
        };
        expect(readCodexHandoffContext(handoffA)?.codexHash).toBe("#/codex?q=tau");
        expect(readCodexHandoffContext(handoffB)?.codexHash).toBe("#/codex?q=prime");
        // Standalone copied URL with empty history.state always defaults to #/dashboard
        expect(resolveStandaloneCloseHash({ historyHandoffHash: readSearchDetailHandoffHash({}) })).toBe("#/dashboard");
    });
});
