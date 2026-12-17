import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { FACTION_OFFER_RANK_IDS, FACTION_RANK_FOUR_OFFERS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import { deriveCompletedMap } from "../../src/domain/logic/syndicatePrereqs";
import { evaluateFarmingRouteAccess } from "../../src/domain/logic/sourcePrerequisiteAccess";
import { auditFactionWeaponAugments, buildFactionWeaponAugmentReviews, reconcileFactionWeaponAugments } from "../lib/reconcileFactionWeaponAugments";

const path = "/Lotus/Upgrades/Mods/Syndicate/HekMod";
const route = { id: "route:test", rewardItemId: "mods:" + path, rewardAlias: { value: "Scattered Justice (Hek)" },
    sourceId: "data:vendor/syndicate/steel-meridian", sourceKind: "vendor",
    context: { tableId: "syndicates/Steel Meridian/Steel Meridian, Protector/Hek", variant: "Hek" },
    inputs: [], costs: [{ currencyId: "currency:standing/steel-meridian", amount: 25000 }],
    prerequisites: [], evidence: [], availability: "unknown" } as unknown as AcquisitionRoute;
const offer = { _id: "offer", item: "Scattered Justice (Hek)", place: "Steel Meridian, Protector", standing: 25000, chance: 100 };
const data = { syndicates: { "Steel Meridian": [offer] } };
const mods = [{ uniqueName: path, name: "Scattered Justice" }];

describe("rank-four faction augment offers", () => {
    it("records the exact purchase with its rank gate and evidence", () => {
        const [updated] = reconcileFactionWeaponAugments([route], data, mods, new Set(), "drops", "mods");
        expect(updated).toMatchObject({ quantityMin: 1, quantityMax: 1, availability: "available",
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_steel_meridian_rank4" }] });
        expect(classifyRouteAvailability(updated!)).toBe("permanent");
        expect(buildFactionWeaponAugmentReviews([updated!])[0]).toMatchObject({ routeIds: [route.id], status: "in progress" });
        expect(() => auditFactionWeaponAugments([updated!], data, mods, "drops", "mods")).not.toThrow();
        expect(() => auditFactionWeaponAugments([updated!], data, mods, "changed", "mods")).toThrow();
    });
    it("rejects mismatched, duplicated, protected and differently priced offers", () => {
        expect(reconcileFactionWeaponAugments([route], data, mods, new Set([route.rewardItemId]), "drops", "mods")[0]).toBe(route);
        expect(reconcileFactionWeaponAugments([route], { syndicates: { "Steel Meridian": [offer, offer] } }, mods, new Set(), "drops", "mods")[0]).toBe(route);
        expect(reconcileFactionWeaponAugments([route], { syndicates: { "Steel Meridian": [{ ...offer, standing: 20000 }] } }, mods, new Set(), "drops", "mods")[0]).toBe(route);
        expect(reconcileFactionWeaponAugments([route], data, [...mods, { uniqueName: "/other", name: "Scattered Justice" }], new Set(), "drops", "mods")[0]).toBe(route);
    });
    it("unlocks rank 4 independently of rank 5 and preserves unknown progress", () => {
        const faction = FACTION_RANK_FOUR_OFFERS[0]!;
        const gate = { kind: "syndicate-rank" as const, id: faction.rankId };
        const access = { sourceId: route.sourceId, availability: "permanent" as const, prerequisitesDisposition: "known" as const, prerequisites: [gate] };
        const ranks = (rank: number) => deriveCompletedMap({}, [{ id: faction.syndicateId, name: faction.name, rank, standing: 0 }]);
        const tracked = new Set(FACTION_OFFER_RANK_IDS);
        expect(evaluateFarmingRouteAccess([], [access], {}, tracked).state).toBe("unknown");
        expect(evaluateFarmingRouteAccess([], [access], ranks(3), tracked).state).toBe("progression-locked");
        expect(evaluateFarmingRouteAccess([], [access], ranks(4), tracked).state).toBe("available");
        expect(ranks(4)["syndicate_steel_meridian_rank5"]).toBe(false);
        expect(ranks(5)["syndicate_steel_meridian_rank5"]).toBe(true);
    });
});
