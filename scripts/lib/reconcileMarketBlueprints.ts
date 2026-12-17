import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

type ExportRecipe = { creditsCost?: number; excludeFromMarket?: boolean; resultType?: string };
type CatalogRecord = { path: string; displayName?: string | null };
const newOffers = [
    ["titan-extractor", "/Lotus/Types/Recipes/Drones/BasicResourceDroneBlueprint", 50000, "Extractor"],
    ["distilling-extractor", "/Lotus/Types/Recipes/Drones/BasicUcResourceDroneBlueprint", 50000, "Extractor"],
    ["scimitar", "/Lotus/Types/Recipes/LandingCraftRecipes/BlueSky/BlueSkyBlueprint", 35000, "Scimitar"],
    ["xiphos", "/Lotus/Types/Recipes/LandingCraftRecipes/Gyroscope/GyroscopeBlueprint", 35000, "Xiphos"],
    ["mantis", "/Lotus/Types/Recipes/LandingCraftRecipes/Mantys/MantysBlueprint", 35000, "Mantis"],
    ["parallax", "/Lotus/Types/Recipes/LandingCraftRecipes/ZarimanShip/ZarimanShipBlueprint", 70000, "Parallax"],
    ["madurai", "/Lotus/Types/Recipes/Lens/AttackLensGreaterBlueprint", 200000, "Greater_Lens"],
    ["vazarin", "/Lotus/Types/Recipes/Lens/DefenseLensGreaterBlueprint", 200000, "Greater_Lens"],
    ["zenurik", "/Lotus/Types/Recipes/Lens/PowerLensGreaterBlueprint", 200000, "Greater_Lens"],
    ["naramon", "/Lotus/Types/Recipes/Lens/TacticLensGreaterBlueprint", 200000, "Greater_Lens"],
    ["unairu", "/Lotus/Types/Recipes/Lens/WardLensGreaterBlueprint", 200000, "Greater_Lens"],
    ["beryl-antitoxin", "/Lotus/Types/StoreItems/Consumables/Restoratives/Toxins/DayCommonAntitoxinBlueprint", 1500, "Antitoxin"],
    ["citrine-antitoxin", "/Lotus/Types/StoreItems/Consumables/Restoratives/Toxins/DayUnCommonAntitoxinBlueprint", 1500, "Antitoxin"],
    ["amethyst-antitoxin", "/Lotus/Types/StoreItems/Consumables/Restoratives/Toxins/NightCommonAntitoxinBlueprint", 1500, "Antitoxin"],
    ["topaz-antitoxin", "/Lotus/Types/StoreItems/Consumables/Restoratives/Toxins/NightUnCommonAntitoxinBlueprint", 1500, "Antitoxin"],
    ["lapis-antitoxin", "/Lotus/Types/StoreItems/Consumables/Restoratives/Toxins/RareAntitoxinBlueprint", 1500, "Antitoxin"],
    ["vermillion-antitoxin", "/Lotus/Types/StoreItems/Consumables/Restoratives/Toxins/SoloRareAntitoxinBlueprint", 1500, "Antitoxin"],
    ["fomorian-disruptor", "/Lotus/Types/StoreItems/Consumables/Restoratives/FomorianNegatorBlueprint", 5000, "Fomorian_Disruptor"],
    ["health-restore", "/Lotus/Types/StoreItems/Consumables/Restoratives/SelfHealBlueprint", 1500, "Health_Restore"],
] as const;

function exportEvidence(path: string, sha256: string): SourceEvidence {
    return { source: "public-export", dataset: "Warframe Public Export: ExportRecipes", recordPath: path, recordKey: sha256,
        field: "creditsCost and excludeFromMarket", sourceUrl: "https://content.warframe.com/PublicExport/Manifest/ExportRecipes_en.json",
        confidence: "verified" };
}

/** Reconcile exact recipe IDs and prices. Exported exclusions never establish an offer. */
export function reconcileMarketBlueprints(routes: readonly AcquisitionRoute[], bytes: Buffer,
    catalog: Readonly<Record<string, CatalogRecord>>): AcquisitionRoute[] {
    const recipes = JSON.parse(bytes.toString("utf8")) as Record<string, ExportRecipe>;
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const market = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) if (route.sourceId === "data:market/credits") {
        const list = market.get(route.rewardItemId) ?? []; list.push(route); market.set(route.rewardItemId, list);
    }
    let matched = 0;
    const updated = routes.map(route => {
        if (route.sourceId !== "data:market/credits" || route.availability !== "unknown") return route;
        const path = route.rewardItemId.slice("items:".length), recipe = recipes[path], record = catalog[route.rewardItemId];
        if (!recipe?.creditsCost || recipe.excludeFromMarket || !record || !route.rewardItemId.startsWith("items:")) return route;
        if (market.get(route.rewardItemId)?.length !== 1 || route.costs.length !== 1
            || route.costs[0]?.currencyId !== "currency:credits" || route.costs[0].amount !== recipe.creditsCost
            || !route.evidence.some(e => e.source === "overframe" && e.field === "data.RegularPrice"))
            throw new Error("Market blueprint price or evidence changed: " + route.rewardItemId);
        matched++;
        const evidence = exportEvidence(path, sha256);
        return AcquisitionRouteSchema.parse({ ...route, rewardAlias: { value: record.displayName ?? route.rewardAlias.value,
            scope: "exact-source", sourceDataset: evidence.dataset, rationale: "The exact exported recipe and Market price match the catalog identity.", evidence },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            availability: "available", evidence: [...route.evidence, evidence] });
    });
    if (matched !== 169) throw new Error("Review changed exported Market blueprint matches: " + matched);
    const additions = newOffers.map(([slug, path, price, page]) => {
        const id = "items:" + path, recipe = recipes[path], record = catalog[id];
        if (!record || record.path !== path || !record.displayName || recipe?.creditsCost !== price || recipe.excludeFromMarket
            || market.has(id) || routes.some(r => r.id === "route:verified-market-blueprint/" + slug))
            throw new Error("Review missing Market blueprint: " + id);
        const evidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Market blueprints",
            recordKey: slug, field: "Blueprint Market price", sourceUrl: "https://wiki.warframe.com/w/" + page, confidence: "verified" };
        const lens = page === "Greater_Lens";
        return AcquisitionRouteSchema.parse({ id: "route:verified-market-blueprint/" + slug, rewardItemId: id,
            rewardAlias: { value: record.displayName, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "The exact exported recipe matches the named Market blueprint and price.", evidence },
            sourceId: "data:market/credits", sourceKind: "market", context: { vendorId: "data:market/credits" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: price }],
            prerequisitesDisposition: lens ? "known" : "unknown",
            prerequisites: lens ? [{ kind: "quest", id: "quest_the_second_dream" }] : [],
            availability: "available", evidence: [evidence, exportEvidence(path, sha256)] });
    });
    return updated.concat(additions);
}
