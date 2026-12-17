import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { deriveCompletedMap } from "../../src/domain/logic/syndicatePrereqs";
import { FACTION_RANK_THREE_OFFERS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import { auditFactionRestoreBlueprints, buildFactionRestoreReviews, reconcileFactionRestoreBlueprints } from "../lib/reconcileFactionRestoreBlueprints";

const path = "/Lotus/Types/StoreItems/Consumables/Restoratives/SyndicateTeamShieldTenPackBlueprint";
const output = "/Lotus/Types/Restoratives/SyndicateTeamShieldTotem";
const route = { id: "route:test", rewardItemId: "items:" + path, rewardAlias: { value: "Squad Shield Restore (Large) Blueprint" },
    sourceId: "data:vendor/syndicate/cephalon-suda", sourceKind: "vendor",
    context: { tableId: "syndicates/Cephalon Suda/Cephalon Suda, Intelligent" },
    inputs: [], costs: [{ currencyId: "currency:standing/cephalon-suda", amount: 25000 }],
    prerequisites: [], evidence: [], availability: "unknown" } as unknown as AcquisitionRoute;
const offer = { _id: "offer", item: route.rewardAlias.value, place: "Cephalon Suda, Intelligent", standing: 25000, chance: 100 };
const data = { syndicates: { "Cephalon Suda": [offer] } };
const recipe = { resultType: output, consumeOnUse: false, excludeFromMarket: true, num: 10, buildPrice: 9000, buildTime: 60 };

describe("faction restore blueprint offers", () => {
    it("purchases one reusable blueprint with a rank-three gate", () => {
        const [updated] = reconcileFactionRestoreBlueprints([route], data, { [path]: recipe }, new Set(), "drops", "export");
        expect(updated).toMatchObject({ quantityMin: 1, quantityMax: 1, availability: "available",
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_cephalon_suda_rank3" }] });
        expect(classifyRouteAvailability(updated!)).toBe("permanent");
        expect(buildFactionRestoreReviews([updated!])[0]).toMatchObject({ routeIds: [route.id] });
        expect(() => auditFactionRestoreBlueprints([updated!], data, { [path]: recipe }, "drops", "export")).not.toThrow();
        expect(() => auditFactionRestoreBlueprints([updated!], data, { [path]: recipe }, "drops", "changed")).toThrow();
        const faction = FACTION_RANK_THREE_OFFERS.find(f => f.slug === "cephalon-suda")!;
        const ranks = (rank: number) => deriveCompletedMap({}, [{ id: faction.syndicateId, name: faction.name, rank, standing: 0 }]);
        expect(ranks(2)[faction.rankId]).toBe(false);
        expect(ranks(3)[faction.rankId]).toBe(true);
    });
    it("rejects a consumed blueprint, wrong output quantity, duplicate offer or Market listing", () => {
        const reconcile = (r = recipe) => reconcileFactionRestoreBlueprints([route], data, { [path]: r }, new Set(), "drops", "export")[0];
        expect(reconcile({ ...recipe, consumeOnUse: true })).toBe(route);
        expect(reconcile({ ...recipe, num: 1 })).toBe(route);
        expect(reconcile({ ...recipe, excludeFromMarket: false })).toBe(route);
        expect(reconcileFactionRestoreBlueprints([route], { syndicates: { "Cephalon Suda": [offer, offer] } },
            { [path]: recipe }, new Set(), "drops", "export")[0]).toBe(route);
    });
});
