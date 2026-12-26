import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import vendorIdentities from "../data/vendor-identity-crosswalk.v1.json";
import { auditVendorIdentityOffers, buildVendorIdentityReviews } from "../lib/vendorIdentityReviews";
import grandmotherDecorations from "../data/grandmother-decoration-offers.v1.json";
import { auditGrandmotherDecorationOffers, buildGrandmotherDecorationReviews } from "../lib/grandmotherDecorationReviews";
import { describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import { SY } from "../../src/domain/ids/syndicateIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { buildExactCatalogAliasIndex, type CatalogAliasCandidate } from "../lib/normalizedAcquisitionRoutes";
import { buildCuratedSyndicateVendorRoutes } from "../lib/curatedSyndicateVendorRoutes";
import { FERGOLYTE } from "../lib/nokkoBlueprints";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const update40Decorations = ["Vitrific Outcrop Decoration", "Orokin Tree Planter"] as const;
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

    it("charges Fergolyte at Nightcap without changing Grandmother's exchange inputs", () => {
        const aliases = buildExactCatalogAliasIndex([
            candidate("items:/Lotus/Types/Items/MushroomJournal/ColdMushroomJournalItem", "Winter Spear"),
            candidate("items:/Lotus/Types/Items/Deimos/SeriglassShard", "Seriglass Shard"),
            candidate(FERGOLYTE, "Fergolyte"),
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
            inputDisposition: "none", inputs: [],
            costsDisposition: "known", costs: [{ currencyId: FERGOLYTE, amount: 10 }],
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
        const patchOnlyIds = new Set<string>(update40Decorations.map(name => grandmotherDecorations.items[name]));
        expect(reviews.map(review => review.itemId).sort()).toEqual(Object.values(grandmotherDecorations.items)
            .filter(itemId => !patchOnlyIds.has(itemId)).sort());
        auditGrandmotherDecorationOffers(result.routes);
        const decoration = result.routes.find(r => r.rewardItemId === grandmotherDecorations.items.Ansophys)!;
        expect(decoration).toMatchObject({ sourceId: id, costsDisposition: "partially-known", costs: [], inputs: [],
            context: { rotation: "Daily" }, quantityMin: 1, quantityMax: 1 });
        expect(classifyRouteAvailability(decoration)).toBe("rotational");
        expect(() => auditGrandmotherDecorationOffers(result.routes.filter(r => r !== decoration)))
            .toThrow("Grandmother decoration coverage changed");
        const fixedPrice = result.routes.map(r => r === decoration ? { ...r, costsDisposition: "known" as const,
            costs: [{ currencyId: "items:/Lotus/Types/Items/Deimos/EntratiFragmentRareA", amount: 5 }] } : r);
        expect(() => auditGrandmotherDecorationOffers(fixedPrice)).toThrow("Invalid Grandmother decoration offer: Ansophys");
    });

    it("publishes the two Update 40 Grandmother wares without claiming a daily cadence or token price", () => {
        const { acquisitionRoutes }: { acquisitionRoutes: AcquisitionRoute[] } =
            JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"));
        for (const name of update40Decorations) {
            const offers = acquisitionRoutes.filter(r => r.sourceId === "data:vendor/deimos/grandmother"
                && r.rewardItemId === grandmotherDecorations.items[name]);
            expect(offers).toHaveLength(1);
            const offer = offers[0]!;
            expect(offer).toMatchObject({ rewardAlias: { value: name }, sourceKind: "vendor", availability: "available", costsDisposition: "unknown",
                inputs: [], costs: [], quantityMin: null, quantityMax: null,
                prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] });
            expect(offer.context.rotation).toBeUndefined();
            expect(offer.context.availabilityWindow).toBeUndefined();
            expect(offer.context.variant).toBeUndefined();
            expect(classifyRouteAvailability(offer)).not.toBe("rotational");
            expect(offer.evidence).toContainEqual(expect.objectContaining({ source: "official", sourceRevision: "patch-notes/pc/40-0-0",
                locator: "Update 40: The Vallis Undermind#Decoration Vendors", confidence: "verified" }));
        }
    });

    it("joins exact vendor rewards despite generic or duplicate names", () => {
        const aliases = buildExactCatalogAliasIndex([
            ...vendorIdentities.offers.map(o => candidate("items:" + o.path, o.path)),
            candidate(FERGOLYTE, "Fergolyte"),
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
        expect(kuva).toMatchObject({ quantityMin: 14000, quantityMax: 14000, inputs: [],
            costsDisposition: "known", costs: [{ currencyId: FERGOLYTE, amount: 75 }],
            context: { availabilityWindow: "Weekly limit 3" } });
        expect(result.routes.find(r => r.rewardAlias.value === "Vapor Specter x10 Blueprint")).toMatchObject({
            costsDisposition: "known", costs: [{ currencyId: FERGOLYTE, amount: 50 }], inputs: [],
            prerequisitesDisposition: "partially-known", context: { availabilityWindow: "Blueprint; weekly limit 7; rank disputed" },
        });
        expect(() => auditVendorIdentityOffers(result.routes, {})).toThrow("Changed vendor recipe");
    });

    it("withholds ambiguous rewards and costs instead of choosing a same-name identity", () => {
        const shared = "items:/Lotus/Types/Items/MiscItems/Shared";
        const aliases = buildExactCatalogAliasIndex([
            candidate("items:/Lotus/Types/Items/MiscItems/WinterSpear", "Winter Spear"),
            candidate(shared, "Fergolyte"),
            candidate(FERGOLYTE, "Fergolyte"),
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
