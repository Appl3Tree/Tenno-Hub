import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditFactionCosmetics, buildFactionCosmeticReviews, reconcileFactionCosmetics } from "../lib/reconcileFactionCosmetics";

const path = "/Lotus/Types/Items/Emotes/Syndicate/SMCombatEmote";
const name = "Steel Meridian Combat Emote";
const place = "Steel Meridian, General";
const route = { id: "route:test", rewardItemId: "items:" + path, rewardAlias: { value: name },
    sourceId: "data:vendor/syndicate/steel-meridian", sourceKind: "vendor",
    context: { tableId: "syndicates/Steel Meridian/" + place }, inputs: [], costs: [], prerequisites: [], evidence: [] } as unknown as AcquisitionRoute;
const offer = { _id: "offer", item: name, place, standing: 70000, chance: 100 };
const data = { syndicates: { "Steel Meridian": [offer] } };
const item = { uniqueName: path, name, type: "Emotes", drops: [{ location: place, type: name, chance: 100 }] };

describe("faction cosmetics", () => {
    it("records rank and Standing for a verified emote", () => {
        const [updated] = reconcileFactionCosmetics([route], data, [item], new Set(), "drops", "items");
        expect(updated).toMatchObject({ quantityMin: 1, quantityMax: 1,
            costs: [{ currencyId: "currency:standing/steel-meridian", amount: 70000 }],
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_steel_meridian_rank5" }] });
        expect(classifyRouteAvailability(updated!)).toBe("permanent");
        expect(buildFactionCosmeticReviews([updated!])).toHaveLength(1);
        expect(() => auditFactionCosmetics([updated!], data, [item], "drops", "items")).not.toThrow();
        expect(() => auditFactionCosmetics([updated!], data, [item], "changed", "items")).toThrow();
    });
    it("excludes ambiguous, protected, unsupported and mismatched offers", () => {
        const run = (items = [item], offers = [offer], protectedItems = new Set<string>()) =>
            reconcileFactionCosmetics([route], { syndicates: { "Steel Meridian": offers } }, items, protectedItems, "drops", "items")[0];
        expect(run([item, item])).toBe(route);
        expect(run([item], [offer, offer])).toBe(route);
        expect(run([item], [{ ...offer, standing: 100000 }])).toBe(route);
        expect(run([item], [offer], new Set([route.rewardItemId]))).toBe(route);
        expect(run([{ ...item, drops: [] }])).toBe(route);
    });
    it("uses the syandana price for a matching scarf identity", () => {
        const scarfPath = "/Lotus/Upgrades/Skins/Scarves/SyndicateSMScarf";
        const scarfName = "Vaykor Syandana";
        const scarfRoute = { ...route, rewardItemId: "items:" + scarfPath, rewardAlias: { ...route.rewardAlias, value: scarfName } };
        const scarf = { uniqueName: scarfPath, name: scarfName, type: "Skin", drops: [{ location: place, type: scarfName, chance: 100 }] };
        const [updated] = reconcileFactionCosmetics([scarfRoute], { syndicates: { "Steel Meridian": [{ ...offer, item: scarfName, standing: 100000 }] } },
            [scarf], new Set(), "drops", "items");
        expect(updated?.costs[0]?.amount).toBe(100000);
        expect(classifyRouteAvailability(updated!)).toBe("permanent");
    });
});
