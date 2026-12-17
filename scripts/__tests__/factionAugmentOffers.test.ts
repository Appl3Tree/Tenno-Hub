import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { FACTION_AUGMENT_RANK_IDS, FACTION_AUGMENT_RANKS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import { deriveCompletedMap } from "../../src/domain/logic/syndicatePrereqs";
import { evaluateFarmingRouteAccess } from "../../src/domain/logic/sourcePrerequisiteAccess";
import { auditFactionAugmentOffers, buildFactionAugmentReviews, reconcileFactionAugmentOffers } from "../lib/reconcileFactionAugmentOffers";

const path = "/Lotus/Powersuits/Test/TestAugmentCard";
const route = { id: "route:test", rewardItemId: "mods:" + path, rewardAlias: { value: "Test Augment (Test Frame)" },
    sourceId: "data:vendor/syndicate/steel-meridian", sourceKind: "vendor",
    context: { tableId: "syndicates/Steel Meridian/Steel Meridian, General/Test Frame", variant: "Test Frame" },
    inputs: [], costs: [{ currencyId: "currency:standing/steel-meridian", amount: 25000 }],
    prerequisites: [], evidence: [], availability: "unknown" } as unknown as AcquisitionRoute;
const offer = { _id: "offer", item: "Test Augment (Test Frame)", place: "Steel Meridian, General", standing: 25000, chance: 100 };
const data = { syndicates: { "Steel Meridian": [offer] } };
const mods = [{ uniqueName: path, name: "Test Augment" }];

describe("faction Warframe augment offers", () => {
    it("records deterministic purchases and rank gates with auditable evidence", () => {
        const [updated] = reconcileFactionAugmentOffers([route], data, mods, new Set(), "drops", "mods");
        expect(updated).toMatchObject({ quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1 },
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_steel_meridian_rank5" }], availability: "available" });
        expect(classifyRouteAvailability(updated!)).toBe("permanent");
        expect(classifyRouteAvailability({ ...updated!, context: { ...updated!.context, isEvent: true } })).toBe("event-limited");
        expect(buildFactionAugmentReviews([updated!])[0]).toMatchObject({ itemId: route.rewardItemId, routeIds: [route.id] });
        expect(() => auditFactionAugmentOffers([updated!], data, mods, "drops", "mods")).not.toThrow();
        expect(() => auditFactionAugmentOffers([updated!], data, mods, "changed", "mods")).toThrow();
    });
    it("leaves ambiguous, protected, mismatched and duplicate offers unchanged", () => {
        const reconcile = (d = data, m = mods, protectedIds = new Set<string>()) =>
            reconcileFactionAugmentOffers([route], d, m, protectedIds, "drops", "mods")[0];
        expect(reconcile(data, mods, new Set([route.rewardItemId]))).toBe(route);
        expect(reconcile({ syndicates: { "Steel Meridian": [{ ...offer, standing: 20000 }] } })).toBe(route);
        expect(reconcile({ syndicates: { "Steel Meridian": [offer, offer] } })).toBe(route);
        expect(reconcile(data, [...mods, { uniqueName: "/other", name: "Test Augment" }])).toBe(route);
        expect(reconcileFactionAugmentOffers([route, { ...route, id: "second" }], data, mods, new Set(), "drops", "mods"))
            .toEqual([route, { ...route, id: "second" }]);
    });
    it("corrects the New Loka rank title only for the evidenced Spellbound Harvest offer", () => {
        const correctedRoute = { ...route, rewardItemId: "mods:/Lotus/Powersuits/Fairy/FairyDustAugmentCard",
            rewardAlias: { ...route.rewardAlias, value: "Spellbound Harvest (Titania)" },
            sourceId: "data:vendor/syndicate/new-loka", context: { tableId: "syndicates/New Loka/New Loka, Exalted/Titania", variant: "Titania" },
            costs: [{ currencyId: "currency:standing/new-loka", amount: 25000 }] };
        const correctedData = { syndicates: { "New Loka": [{ ...offer, item: "Spellbound Harvest (Titania)", place: "New Loka, Exalted" }] } };
        const correctedMods = [{ uniqueName: correctedRoute.rewardItemId.slice(5), name: "Spellbound Harvest" }];
        const [updated] = reconcileFactionAugmentOffers([correctedRoute], correctedData, correctedMods, new Set(), "drops", "mods");
        expect(updated?.context.tableId).toBe("syndicates/New Loka/New Loka, Flawless/Titania");
        expect(updated?.prerequisites[0]?.id).toBe("syndicate_new_loka_rank5");
        expect(buildFactionAugmentReviews([updated!])[0]?.conflict?.original).toBe("New Loka, Exalted");
        expect(() => auditFactionAugmentOffers([updated!], correctedData, correctedMods, "drops", "mods")).not.toThrow();
    });
    it("derives rank access from recorded syndicate state without assuming an absent rank", () => {
        const faction = FACTION_AUGMENT_RANKS[0]!;
        const gate = { kind: "syndicate-rank" as const, id: faction.rankId };
        const access = { sourceId: route.sourceId, availability: "permanent" as const,
            prerequisitesDisposition: "known" as const, prerequisites: [gate] };
        const rank = (n: number) => deriveCompletedMap({}, [{ id: faction.syndicateId, name: faction.name, rank: n, standing: 0 }]);
        const tracked = new Set(FACTION_AUGMENT_RANK_IDS);
        expect(deriveCompletedMap({}, [])[faction.rankId]).toBeUndefined();
        expect(evaluateFarmingRouteAccess([], [access], rank(4), tracked).state).toBe("progression-locked");
        expect(evaluateFarmingRouteAccess([], [access], rank(5), tracked).state).toBe("available");
        expect(evaluateFarmingRouteAccess([], [access], {}, tracked).state).toBe("unknown");
    });
});
