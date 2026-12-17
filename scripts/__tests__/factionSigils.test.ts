import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { deriveCompletedMap } from "../../src/domain/logic/syndicatePrereqs";
import { FACTION_SIGIL_RANKS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import { auditFactionSigils, buildFactionSigilReviews, reconcileFactionSigils } from "../lib/reconcileFactionSigils";

const path = "/Lotus/Upgrades/Skins/Sigils/SyndicateSigilSteelMeridianE";
const route = { id: "route:test", rewardItemId: "items:" + path, rewardAlias: { value: "Uprising Sigil" },
    sourceId: "data:vendor/syndicate/steel-meridian", sourceKind: "vendor",
    context: { tableId: "syndicates/Steel Meridian/Steel Meridian, Valiant" }, inputs: [], costs: [],
    prerequisites: [], evidence: [], availability: "unknown" } as unknown as AcquisitionRoute;
const offer = { _id: "offer", item: "Uprising Sigil", place: "Steel Meridian, Valiant", standing: 10000, chance: 100 };
const data = { syndicates: { "Steel Meridian": [offer] } };
const item = { uniqueName: path, name: "Uprising Sigil", drops: [{ location: offer.place, type: offer.item, chance: 100 }] };

describe("faction Sigil offers", () => {
    it("records exact Standing cost and rank with source evidence", () => {
        const [updated] = reconcileFactionSigils([route], data, [item], new Set(), "drops", "items");
        expect(updated).toMatchObject({ quantityMin: 1, quantityMax: 1, costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/steel-meridian", amount: 10000 }],
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_steel_meridian_rank2" }] });
        expect(classifyRouteAvailability(updated!)).toBe("permanent");
        expect(buildFactionSigilReviews([updated!])[0]).toMatchObject({ routeIds: [route.id] });
        expect(() => auditFactionSigils([updated!], data, [item], "drops", "items")).not.toThrow();
        expect(() => auditFactionSigils([updated!], data, [item], "changed", "items")).toThrow();
    });
    it("leaves unsupported, protected and initial Sigils unchanged", () => {
        expect(reconcileFactionSigils([route], data, [item], new Set([route.rewardItemId]), "drops", "items")[0]).toBe(route);
        expect(reconcileFactionSigils([route], data, [{ ...item, drops: [] }], new Set(), "drops", "items")[0]).toBe(route);
        const initial = { ...route, rewardItemId: "items:" + path.slice(0, -1) + "A" };
        expect(reconcileFactionSigils([initial], data, [item], new Set(), "drops", "items")[0]).toBe(initial);
    });
    it("derives all five thresholds from the recorded faction rank", () => {
        const faction = FACTION_SIGIL_RANKS[0]!;
        const ranks = deriveCompletedMap({}, [{ id: faction.syndicateId, name: faction.name, rank: 2, standing: 0 }]);
        for (const entry of FACTION_SIGIL_RANKS.filter(f => f.slug === faction.slug))
            expect(ranks[entry.rankId]).toBe(entry.rank <= 2);
    });
});
