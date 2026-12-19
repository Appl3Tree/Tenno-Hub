import vendorIdentities from "../data/vendor-identity-crosswalk.v1.json";
import { auditVendorIdentityOffers, buildVendorIdentityReviews } from "../lib/vendorIdentityReviews";
import grandmotherDecorations from "../data/grandmother-decoration-offers.v1.json";
import { auditGrandmotherDecorationOffers, buildGrandmotherDecorationReviews } from "../lib/grandmotherDecorationReviews";
import { describe, expect, it } from "vitest";
import { SY } from "../../src/domain/ids/syndicateIds";
import type { SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { buildExactCatalogAliasIndex, type CatalogAliasCandidate } from "../lib/normalizedAcquisitionRoutes";
import { buildCuratedSyndicateVendorRoutes } from "../lib/curatedSyndicateVendorRoutes";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const evidence: SourceEvidence = {
    source: "wfcd",
    dataset: "test catalog",
    recordKey: "exact item identity",
    field: "name",
    confidence: "verified",
};

function candidate(catalogId: string, alias: string): CatalogAliasCandidate {
    const lotusPath = catalogId.slice(catalogId.indexOf(":") + 1);
    return { catalogId, lotusPath, alias, evidence };
}

describe("curated syndicate vendor route generation", () => {
    it("keeps Cavalero's exact rank and Standing cost", () => {
        const aliases = buildExactCatalogAliasIndex([
            candidate("items:/Lotus/Types/Items/MiscItems/WeaponAmpArcaneUnlocker", "Amp Arcane Adapter"),
        ]);
        const id = "data:vendor/syndicate/the-holdfasts";
        const result = buildCuratedSyndicateVendorRoutes(aliases, {
            [id]: { id, label: "Buy from the Holdfasts (Zariman)", type: "vendor", prereqIds: ["hub_zariman"] },
        });
        const route = result.routes.find((row) => row.rewardAlias.value === "Amp Arcane Adapter");
        expect(route).toMatchObject({
            sourceId: id, prerequisitesDisposition: "known",
            prerequisites: [{ kind: "syndicate-rank", id: "syndicate_holdfasts_rank5" }],
            costs: [{ currencyId: "currency:standing/holdfasts", amount: 20000 }],
        });
        expect(classifyRouteAvailability(route!)).toBe("permanent");
    });
    it("projects exact Nightwave alternate helmets as rotating offers with series Cred costs", () => {
        const aliases = buildExactCatalogAliasIndex([
            candidate("items:/Lotus/Types/Recipes/AshScorpion", "Ash Scorpion Helmet Blueprint"),
            candidate("items:/Lotus/Types/Recipes/AshLocust", "Ash Locust Helmet Blueprint"),
            candidate("items:/Lotus/Types/Recipes/OtherAshLocust", "Ash Locust Helmet Blueprint"),
        ]);
        const result = buildCuratedSyndicateVendorRoutes(aliases, {
            "data:nightwave/cred-offerings": { id: "data:nightwave/cred-offerings", label: "Nightwave", type: "vendor" },
        });
        const route = result.routes.find((row) => row.rewardAlias.value === "Ash Scorpion Helmet Blueprint");
        expect(route).toMatchObject({ sourceKind: "nightwave", costs: [{ currencyId: "currency:nightwave-cred", amount: 35 }] });
        expect(classifyRouteAvailability(route!)).toBe("rotational");
        expect(result.diagnostics).toContainEqual({ sourceId: "data:nightwave/cred-offerings", offer: "Ash Locust Helmet Blueprint", reason: "reward-ambiguous" });
    });

    it("selects the statless Nightwave blueprint over the removed conversion recipe", () => {
        const aliases = buildExactCatalogAliasIndex([
            candidate("items:/Lotus/Types/Recipes/Helmets/ConversionNinjaHelmetAltBlueprint", "Ash Scorpion Helmet Blueprint"),
            candidate("items:/Lotus/Types/Recipes/Helmets/StatlessAshAltHelmetBlueprint", "Ash Scorpion Helmet Blueprint"),
        ]);
        const result = buildCuratedSyndicateVendorRoutes(aliases, {
            "data:nightwave/cred-offerings": { id: "data:nightwave/cred-offerings", label: "Nightwave", type: "vendor" },
        });
        const route = result.routes.find((row) => row.rewardAlias.value === "Ash Scorpion Helmet Blueprint");
        expect(route?.rewardItemId).toBe("items:/Lotus/Types/Recipes/Helmets/StatlessAshAltHelmetBlueprint");
        expect(route?.evidence).toContainEqual(expect.objectContaining({ dataset: "Warframe Wiki: Arcane Helmet" }));
    });

    it("projects exact Nightcap and Grandmother offers with their item costs and rank gates", () => {
        const aliases = buildExactCatalogAliasIndex([
            candidate("items:/Lotus/Types/Items/MushroomJournal/ColdMushroomJournalItem", "Winter Spear"),
            candidate("items:/Lotus/Types/Items/Deimos/SeriglassShard", "Seriglass Shard"),
            candidate("items:/Lotus/Types/Items/MiscItems/Fergolyte", "Fergolyte"),
            candidate("items:/Lotus/Types/Items/Deimos/EntratiFragmentRareA", "Grandmother Token"),
        ]);
        const sources = {
            "data:vendor/fortuna/nightcap": {
                id: "data:vendor/fortuna/nightcap", label: "Buy from Nightcap (Fortuna Airlock)",
                type: "vendor", prereqIds: ["hub_fortuna", "quest_the_new_war"],
            },
            "data:vendor/deimos/grandmother": {
                id: "data:vendor/deimos/grandmother", label: "Buy from Grandmother (Necralisk)",
                type: "vendor", prereqIds: ["hub_necralisk"],
            },
        };

        const result = buildCuratedSyndicateVendorRoutes(aliases, sources);
        const mushroom = result.routes.find((route) => route.rewardAlias.value === "Winter Spear");
        const shard = result.routes.find((route) => route.rewardAlias.value === "Seriglass Shard");

        expect(mushroom).toMatchObject({
            sourceId: "data:vendor/fortuna/nightcap",
            sourceKind: "vendor",
            context: { variant: "Syndicate rank 1", vendorId: "data:vendor/fortuna/nightcap" },
            inputs: [{ itemId: "items:/Lotus/Types/Items/MiscItems/Fergolyte", count: 10 }],
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisitesDisposition: "partially-known",
            prerequisites: [{ kind: "syndicate-rank", id: SY.NIGHTCAP, minimum: 1 }],
        });
        expect(shard).toMatchObject({
            sourceId: "data:vendor/deimos/grandmother",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/deimos/grandmother" },
            inputs: [{ itemId: "items:/Lotus/Types/Items/Deimos/EntratiFragmentRareA", count: 10 }],
            availability: "available",
        });
        // The full maintained vendor catalogs include cosmetic and recipe
        // records that are not present in the canonical item identity set.
        // Those stay in diagnostics; the exact offers under test must resolve.
        expect(result.diagnostics).not.toContainEqual(expect.objectContaining({ offer: "Winter Spear" }));
        expect(result.diagnostics).not.toContainEqual(expect.objectContaining({ offer: "Seriglass Shard" }));
    });

    it("preserves reviewed prospecting routes when display aliases are ambiguous", () => {
        const aliases = buildExactCatalogAliasIndex([
            candidate("items:/Lotus/Types/Recipes/SolarisRecipes/Prospecting/SolarisCommonOreBAlloyBlueprint", "Axidrol Alloy Blueprint"),
            candidate("items:/Lotus/Types/Recipes/SolarisRecipes/Prospecting/OtherBlueprint", "Axidrol Alloy Blueprint"),
        ]);
        const id = "data:vendor/fortuna/smokefinger";
        const result = buildCuratedSyndicateVendorRoutes(aliases, { [id]: { id, label: "Smokefinger", type: "vendor" } });
        expect(result.routes.find(row => row.rewardAlias.value === "Axidrol Alloy X20 Blueprint")).toMatchObject({
            rewardItemId: "items:/Lotus/Types/Recipes/SolarisRecipes/Prospecting/SolarisCommonOreBAlloyBlueprint", sourceId: id,
        });
    });

    it("preserves daily Grandmother decoration offers without inventing fixed token prices", () => {
        const aliases = buildExactCatalogAliasIndex(Object.entries(grandmotherDecorations.items)
            .map(([name, id]) => candidate(id, name)));
        const id = "data:vendor/deimos/grandmother";
        const result = buildCuratedSyndicateVendorRoutes(aliases, {
            [id]: { id, label: "Buy from Grandmother (Necralisk)", type: "vendor" },
        });
        const reviews = buildGrandmotherDecorationReviews(result.routes);
        expect(reviews).toHaveLength(12);
        expect(() => auditGrandmotherDecorationOffers(result.routes)).not.toThrow();
        expect(() => auditGrandmotherDecorationOffers(result.routes.slice(1))).toThrow();
        const outcrop = result.routes.find(r => r.rewardAlias.value === "Vitrific Outcrop Decoration");
        expect(outcrop).toMatchObject({ costsDisposition: "partially-known", costs: [], inputs: [],
            context: { rotation: "Daily" }, quantityMin: 1, quantityMax: 1 });
        expect(classifyRouteAvailability(outcrop!)).toBe("rotational");
        expect(reviews.every(r => r.status === "in progress")).toBe(true);
    });

    it("joins exact vendor rewards despite generic or duplicate names", () => {
        const aliases = buildExactCatalogAliasIndex([
            ...vendorIdentities.offers.map(o => candidate("items:" + o.path, o.path)),
            candidate("items:/Lotus/Types/Items/MiscItems/Fergolyte", "Fergolyte"),
            candidate("items:/Lotus/StoreItems/Types/Items/MiscItems/Kuva", "Kuva"),
            candidate("items:/Lotus/Types/Recipes/Helmets/WukongAltBHelmetBlueprint", "Wukong Macak Helmet Blueprint"),
        ]);
        const sources = Object.fromEntries(["data:nightwave/cred-offerings", "data:vendor/fortuna/nightcap"]
            .map(id => [id, { id, label: id, type: "vendor" }]));
        const result = buildCuratedSyndicateVendorRoutes(aliases, sources);
        expect(buildVendorIdentityReviews(result.routes)).toHaveLength(4);
        for (const offer of vendorIdentities.offers) {
            const route = result.routes.find(r => r.rewardItemId === "items:" + offer.path && r.sourceId === offer.sourceId);
            expect(route).toBeDefined();
            expect(["permanent", "rotational"]).toContain(classifyRouteAvailability(route!));
        }
        const kuva = result.routes.find(r => r.rewardAlias.value === "Kuva");
        expect(kuva).toMatchObject({ quantityMin: 14000, quantityMax: 14000,
            inputs: [{ itemId: "items:/Lotus/Types/Items/MiscItems/Fergolyte", count: 75 }],
            context: { availabilityWindow: "Weekly limit 3" } });
        expect(() => auditVendorIdentityOffers(result.routes, {})).toThrow("Changed vendor recipe");
    });

    it("withholds ambiguous rewards and costs instead of choosing a same-name identity", () => {
        const shared = "items:/Lotus/Types/Items/MiscItems/Shared";
        const aliases = buildExactCatalogAliasIndex([
            candidate("items:/Lotus/Types/Items/MiscItems/WinterSpear", "Winter Spear"),
            candidate(shared, "Fergolyte"),
            candidate("items:/Lotus/Types/Items/MiscItems/Fergolyte", "Fergolyte"),
            candidate("items:/Lotus/Types/Items/Deimos/EntratiFragmentRareA", "Grandmother Token"),
            candidate("items:/Lotus/Types/Items/Deimos/SeriglassShard", "Seriglass Shard"),
        ]);
        const sources = {
            "data:vendor/fortuna/nightcap": { id: "data:vendor/fortuna/nightcap", label: "Nightcap", type: "vendor" },
            "data:vendor/deimos/grandmother": { id: "data:vendor/deimos/grandmother", label: "Grandmother", type: "vendor" },
        };

        const result = buildCuratedSyndicateVendorRoutes(aliases, sources);
        expect(result.routes).not.toContainEqual(expect.objectContaining({ rewardAlias: expect.objectContaining({ value: "Winter Spear" }) }));
        expect(result.diagnostics).toContainEqual({ sourceId: "data:vendor/fortuna/nightcap", offer: "Winter Spear", reason: "cost-ambiguous" });
    });
});
