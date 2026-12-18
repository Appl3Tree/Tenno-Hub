import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { buildThumperResourceReviews, reconcileThumperResourceTables } from "../lib/thumperResourceTables";

const fixture = (): AcquisitionRoute => ({
    id: "route:test", rewardItemId: "items:/Lotus/Test/Pyrol",
    rewardAlias: { value: "Pyrol", scope: "exact-source", sourceDataset: "fixture", rationale: "fixture",
        evidence: { source: "wfcd", dataset: "fixture", confidence: "verified" } },
    sourceId: "data:resourcebyavatar/tusk-thumper", sourceKind: "enemy",
    context: { locationLabel: "Tusk Thumper" }, quantityMin: null, quantityMax: null,
    chance: { kind: "known", value: 0.1668, semantics: "independent-roll" },
    inputDisposition: "unknown", inputs: [], costsDisposition: "none", costs: [],
    prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown",
    evidence: [{ source: "wfcd", dataset: "fixture", confidence: "verified" }],
});

describe("Thumper resource table reconciliation", () => {
    it("preserves original values and records uncertain per-defeat probability", () => {
        const original = fixture();
        const { routes, crosswalk } = reconcileThumperResourceTables([original]);
        expect(routes[0]?.chance).toMatchObject({ kind: "unknown", reasonCode: "unresolved" });
        expect(crosswalk[0]?.beforeChance).toEqual(original.chance);
        expect(crosswalk[0]?.beforeFingerprint).toMatch(/^[a-f0-9]{64}$/);
        expect(original.chance.kind).toBe("known");
        expect(buildThumperResourceReviews(routes)).toHaveLength(1);
    });
    it("retains uncertainty and records the Narmer counterpart evidence", () => {
        const original = { ...fixture(), sourceId: "data:resourcebyavatar/narmer-thumper-bull",
            chance: { kind: "unknown" as const, reason: "Unresolved source" } };
        const { routes } = reconcileThumperResourceTables([original]);
        expect(routes[0]?.evidence.some(e => e.dataset === "Warframe Update 31.1: Echoes of War")).toBe(true);
        expect(routes[0]?.availability).toBe("unknown");
    });
    it("rejects changed known rates and leaves unrelated tables alone", () => {
        const original = fixture();
        expect(() => reconcileThumperResourceTables([{ ...original,
            chance: { kind: "known", value: 0.5, semantics: "independent-roll" } }])).toThrow();
        const unrelated = { ...original, sourceId: "data:resourcebyavatar/other" };
        expect(reconcileThumperResourceTables([unrelated]).routes).toEqual([unrelated]);
    });
});
