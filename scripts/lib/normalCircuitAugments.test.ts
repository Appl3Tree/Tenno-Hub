import { describe, expect, it } from "vitest";
import snapshot from "../data/wiki-normal-circuit-augments.v1.json";
import { buildNormalCircuitAugments, normalCircuitAugmentIdentities } from "./normalCircuitAugments";

const catalog = Object.fromEntries(snapshot.rewards.map((r, i) => {
    const id = r.augment === "Enduring Bastille" ? "mods:/Lotus/Powersuits/Trapper/LevTrapAugmentCard" : "mods:/Lotus/Powersuits/Test/" + i;
    return [id, { id, displayName: r.augment }];
}));

describe("Normal Circuit augment acquisitions", () => {
    it("preserves each weekly selection and the missing Enduring Bastille offers", () => {
        const routes = buildNormalCircuitAugments([], catalog);
        expect(routes.filter(r => r.sourceKind === "circuit")).toHaveLength(33);
        expect(routes.filter(r => r.sourceKind === "vendor")).toHaveLength(2);
        const enduring = routes.filter(r => r.rewardAlias.value.startsWith("Enduring Bastille"));
        expect(enduring.map(r => r.context.rotation).filter(Boolean)).toEqual(["Week 4"]);
        expect(enduring.filter(r => r.sourceKind === "vendor").map(r => r.costs[0]?.amount)).toEqual([25000, 25000]);
        expect(routes.filter(r => r.sourceKind === "circuit").every(r => r.chance.kind === "known" && r.chance.value === 1)).toBe(true);
    });
    it("rejects ambiguous catalog names", () => {
        const duplicate = { id: "mods:/Lotus/Powersuits/Other", displayName: snapshot.rewards[0]!.augment };
        expect(() => normalCircuitAugmentIdentities({ ...catalog, [duplicate.id]: duplicate })).toThrow("identity");
    });
    it("rejects an existing weekly selection", () => {
        const routes = buildNormalCircuitAugments([], catalog);
        expect(() => buildNormalCircuitAugments(routes, catalog)).toThrow("existing Normal Circuit");
    });
});
