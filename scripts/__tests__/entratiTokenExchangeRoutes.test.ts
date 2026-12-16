import { describe, expect, it } from "vitest";
import { buildEntratiTokenExchangeRoutes } from "../lib/entratiTokenExchangeRoutes";
import { buildAcquisitionInputIndex } from "../lib/buildAcquisitionInputIndex";

describe("Grandmother token exchanges", () => {
    const prefix = "items:/Lotus/Types/Items/Deimos/EntratiFragment";
    const catalog = Object.fromEntries(["RareA", "UncommonB", "UncommonA", "CommonC", "CommonB", "CommonA"].map((suffix) => [prefix + suffix, {}]));
    it("preserves each exact alternative and its cost", () => {
        const routes = buildEntratiTokenExchangeRoutes(catalog);
        expect(routes).toHaveLength(5);
        const options = buildAcquisitionInputIndex(routes)[prefix + "RareA"]?.["data:tokens/deimos/grandmother"];
        expect(options?.flatMap((option) => option.inputs).map((input) => [input.itemId, input.count])).toEqual(expect.arrayContaining([
            [prefix + "UncommonB", 20], [prefix + "UncommonA", 4], [prefix + "CommonC", 4],
            [prefix + "CommonB", 2], [prefix + "CommonA", 4],
        ]));
        expect(routes.every((route) => route.evidence.some((e) => e.source === "official"))).toBe(true);
    });
    it("never emits an exchange for an absent identity", () => {
        expect(buildEntratiTokenExchangeRoutes({})).toEqual([]);
        expect(buildEntratiTokenExchangeRoutes({ [prefix + "RareA"]: {} })).toEqual([]);
    });
});
