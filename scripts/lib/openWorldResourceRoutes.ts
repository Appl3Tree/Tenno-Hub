import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const regions = [
    { label: "Plains of Eidolon", source: "data:openworld/cetus/mining" },
    { label: "Orb Vallis", source: "data:openworld/fortuna/mining" },
    { label: "Cambion Drift", source: "data:openworld/deimos/mining" },
] as const;

/** Project explicit mining locations from WFCD resource descriptions onto exact IDs. */
export function buildOpenWorldMiningRoutes(resources: unknown, catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!Array.isArray(resources)) return [];
    const routes: AcquisitionRoute[] = [];
    for (const entry of resources) {
        if (!entry || typeof entry !== "object" || typeof entry.uniqueName !== "string" || typeof entry.description !== "string") continue;
        const id = `items:${entry.uniqueName}`;
        if (!catalog[id]) continue;
        const location = entry.description.match(/Location:\s*([^\n]+)/i)?.[1];
        if (!location) continue;
        const region = regions.find((r) => location.toLowerCase().includes(r.label.toLowerCase()));
        if (!region) continue;
        const miningType = region.label === "Cambion Drift"
            ? /\b(?:Yellow|Blue) Mining Lesions\b/i
            : /\b(?:Red|Blue) Mining Veins\b/i;
        if (!miningType.test(location)) continue;
        const evidence = { source: "wfcd" as const, dataset: "warframe-items Resources.json", recordPath: entry.uniqueName,
            field: "description: mining location", sourceUrl: "https://github.com/WFCD/warframe-items", confidence: "verified" as const };
        routes.push(AcquisitionRouteSchema.parse({
            id: `route:mining/${createHash("sha256").update(id).digest("hex").slice(0, 24)}`, rewardItemId: id,
            rewardAlias: { value: typeof entry.name === "string" ? entry.name : entry.uniqueName, scope: "exact-source",
                sourceDataset: evidence.dataset, rationale: "The resource record names this mining region.", evidence },
            sourceId: region.source, sourceKind: "other", context: { locationLabel: region.label, stageLabel: location },
            quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "Mining yield depends on the vein and mining results." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [], availability: "unknown", evidence: [evidence],
        }));
    }
    return routes.sort((a, b) => a.id.localeCompare(b.id));
}

/** Fish processing yields from the Wiki's size table. Keep each fish identity as an input. */
export function buildCetusFishProcessingRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const prefix = "items:/Lotus/Types/Items/Fish/Eidolon/";
    const fish = ["BothCommonFishAItem", "BothCommonFishAItemMedium", "BothCommonFishAItemLarge"];
    const products = [{ id: "FishParts/EidolonFishMeatItem", yields: [3, 3, 5] }, { id: "FishParts/EidolonFishOilItem", yields: [1, 2, 3] }];
    const routes: AcquisitionRoute[] = [];
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Fishing", recordKey: "Plains of Eidolon Fish Products",
        field: "Charc Eel location and processing yields", sourceUrl: "https://wiki.warframe.com/w/Fishing", confidence: "verified" as const };
    const alias = (value: string) => ({ value, scope: "exact-source" as const, sourceDataset: evidence.dataset,
        rationale: "Exact fish and product identities match the documented processing table.", evidence });
    const routeId = (value: string) => `route:fish/${createHash("sha256").update(value).digest("hex").slice(0, 24)}`;
    for (const [index, leaf] of fish.entries()) {
        const fishId = prefix + leaf;
        if (!catalog[fishId]) continue;
        routes.push(AcquisitionRouteSchema.parse({ id: routeId(fishId), rewardItemId: fishId, rewardAlias: alias("Charc Eel"),
            sourceId: "data:fishing/cetus/charc-eel", sourceKind: "other", context: { locationLabel: "Gara Toht Lake", variant: leaf },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Fish spawning and catch probability are not specified." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "partially-known",
            prerequisites: [], availability: "available", evidence: [evidence] }));
        for (const product of products) {
            const itemId = prefix + product.id;
            if (!catalog[itemId]) continue;
            const quantity = product.yields[index]!;
            routes.push(AcquisitionRouteSchema.parse({ id: routeId(`${fishId}/${itemId}`), rewardItemId: itemId,
                rewardAlias: alias(product.id.includes("Meat") ? "Fish Meat" : "Fish Oil"), sourceId: "data:fishing/cetus/processing",
                sourceKind: "other", context: { variant: leaf, stageLabel: "Process Charc Eel with Hai-Luk" },
                quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "known", inputs: [{ itemId: fishId, count: 1 }], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence] }));
        }
    }
    return routes;
}

/** Documented servofish provide Scrap and species parts at The Business. */
export function buildFortunaFishProcessingRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const prefix = "items:/Lotus/Types/Items/Fish/Solaris/";
    const species = [
        { name: "Scrubber", fish: "SolarisBothCommonFishA", part: "FishParts/CorpusFishExaBrainItem", scrap: [1, 2, 3], source: "data:fishing/fortuna/caves", warm: false },
        { name: "Mirewinder", fish: "CorpusBothUncommonFishA", part: "FishParts/CorpusFishParralelBiodeItem", scrap: [4, 5, 6], source: "data:fishing/fortuna/caves", warm: false },
        { name: "Echowinder", fish: "CorpusWarmCommonFishA", part: "FishParts/CorpusFishAnoscopicSensorItem", scrap: [2, 3, 4], source: "data:fishing/fortuna/warm-lakes", warm: true },
        { name: "Eye-Eye", fish: "CorpusCoolUncommonFishA", part: "FishParts/CorpusFishRotobladeItem", scrap: [3, 4, 5], source: "data:fishing/fortuna/warm-ponds", warm: true },
        { name: "Kriller", fish: "CorpusWarmUncommonFishA", part: "FishParts/CorpusFishThermalLaserItem", scrap: [1, 2, 3], source: "data:fishing/fortuna/warm-lakes", warm: true },
    ];
    const routes: AcquisitionRoute[] = [];
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Fishing", recordKey: "Orb Vallis fish products",
        field: "Cave locations and processing yields", sourceUrl: "https://wiki.warframe.com/w/Fishing", confidence: "verified" as const };
    const alias = (value: string) => ({ value, scope: "exact-source" as const, sourceDataset: evidence.dataset,
        rationale: "Exact fish and product identities match the documented processing table.", evidence });
    const routeId = (value: string) => `route:fortuna-fish/${createHash("sha256").update(value).digest("hex").slice(0, 24)}`;
    for (const entry of species) for (const [index, suffix] of ["Item", "MediumItem", "LargeItem"].entries()) {
        const fishId = prefix + entry.fish + suffix;
        if (!catalog[fishId]) continue;
        routes.push(AcquisitionRouteSchema.parse({ id: routeId(fishId), rewardItemId: fishId, rewardAlias: alias(entry.name),
            sourceId: entry.source, sourceKind: "other", context: { locationLabel: entry.warm ? "Orb Vallis" : "Orb Vallis cave pools", variant: suffix,
                ...(entry.warm ? { availabilityWindow: "Warm weather" } : {}) },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Fish spawning and catch probability are not specified." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "known",
            prerequisites: [], availability: "available", evidence: [evidence] }));
        for (const [product, quantity, label] of [["FishParts/GenericFishScrapItem", entry.scrap[index]!, "Scrap"], [entry.part, 1, `${entry.name} part`]] as const) {
            const itemId = prefix + product;
            if (!catalog[itemId]) continue;
            routes.push(AcquisitionRouteSchema.parse({ id: routeId(`${fishId}/${itemId}`), rewardItemId: itemId, rewardAlias: alias(label),
                sourceId: "data:fishing/fortuna/processing", sourceKind: "other", context: { variant: suffix, stageLabel: `Process ${entry.name} with The Business` },
                quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "known", inputs: [{ itemId: fishId, count: 1 }], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence] }));
        }
    }
    return routes;
}
