import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../normalizedFarmingData";
import { classifyRouteAvailability } from "../routeAvailabilityClassification";

function route(sourceId: string, availability: AcquisitionRoute["availability"] = "available"): AcquisitionRoute {
    return {
        id: "route:test",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/ArgonCrystal",
        sourceId,
        sourceKind: "mission",
        rewardAlias: {
            value: "Argon Crystal", scope: "exact-source", sourceDataset: "test", rationale: "test",
            evidence: { source: "wfcd", dataset: "test", confidence: "verified" },
        },
        context: { bountyTier: "Level 5 - 15 Cetus Bounty", stageLabel: "Stage 1", rotation: "A" },
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 0.25, semantics: "table-slot" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "unknown",
        prerequisites: [],
        availability,
        evidence: [{ source: "official", dataset: "Digital Extremes published drop tables", confidence: "verified" }],
    };
}

describe("classifyRouteAvailability permanent bounty allowlist", () => {
    it("classifies regular DE bounty, Nightmare Mode, and Duviri Static Undercroft tables as permanent", () => {
        expect(classifyRouteAvailability(route("data:bounty/cetus/level-5-15-cetus-bounty"))).toBe("permanent");
        expect(classifyRouteAvailability(route("data:bounty/entratilab/level-55-60-entrati-lab-bounty"))).toBe("permanent");
        expect(classifyRouteAvailability(route("data:bounty/zariman/level-50-55-zariman-bounty"))).toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/nightmare-mode-rewards"))).toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/duviri-static-undercroft-portal"))).toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/duviri-static-undercroft-portal-steel-path"))).toBe("permanent");
    });

    it("rejects event bounties, Arbitrations, Void Surges, heists, unknown availability, and non-DE evidence", () => {
        expect(classifyRouteAvailability(route("data:bounty/cetus/level-15-25-plague-star"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:bounty/cetus/level-15-25-ghoul-bounty"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:bounty/solaris/level-40-60-profittaker-phase-1"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/arbitrations"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/temporal-archimedea-gold-rewards"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:transient/nightmare-mode-rewards", "unknown"))).not.toBe("permanent");
        expect(classifyRouteAvailability(route("data:bounty/cetus/level-5-15-cetus-bounty", "unknown"))).not.toBe("permanent");
        expect(classifyRouteAvailability({
            ...route("data:bounty/cetus/level-5-15-cetus-bounty"),
            evidence: [{ source: "wfcd", dataset: "external/warframe-drop-data/raw/cetusBountyRewards.json", confidence: "verified" }],
        })).not.toBe("permanent");
    });
});
