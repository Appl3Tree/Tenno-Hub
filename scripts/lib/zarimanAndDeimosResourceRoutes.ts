import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

/** Documented activities and processing yields, with exact inventory identities. */
export function buildZarimanAndDeimosResourceRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    const add = (key: string, route: Omit<AcquisitionRoute, "id">) => {
        if (!catalog[route.rewardItemId] || route.inputs.some((input) => !catalog[input.itemId])) return;
        routes.push(AcquisitionRouteSchema.parse({ ...route, id: `route:resource-activity/${createHash("sha256").update(key).digest("hex").slice(0, 24)}` }));
    };
    const make = (source: "warframe-wiki", dataset: string, sourceUrl: string, field: string) => {
        const evidence = { source, dataset, sourceUrl, field, confidence: "verified" as const };
        const alias = (value: string) => ({ value, scope: "exact-source" as const, sourceDataset: dataset,
            rationale: "The documented activity awards this exact resource.", evidence });
        return { evidence, alias };
    };
    const quill = "items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanDogTagBounty";
    const { evidence, alias } = make("warframe-wiki", "Warframe Wiki: Voidplume Quill", "https://wiki.warframe.com/w/Voidplume_Quill", "Acquisition");
    for (const entry of [
        { sourceId: "data:zariman/melica-cache", label: "Deliver a Zarium Accolade to a Melica Cache", min: 1, max: 1 },
        { sourceId: "data:zariman/quinn-bounties", label: "Complete a Quinn bounty; quantity depends on tier", min: 1, max: 5 },
    ]) add(entry.sourceId, { rewardItemId: quill, rewardAlias: alias("Voidplume Quill"), sourceId: entry.sourceId,
        sourceKind: "other", context: { stageLabel: entry.label }, quantityMin: entry.min, quantityMax: entry.max,
        chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "none", inputs: [],
        costsDisposition: "none", costs: [], prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence] });

    const fishEvidence = make("warframe-wiki", "Warframe Wiki: Fishing", "https://wiki.warframe.com/w/Fishing", "Cambion Drift fish locations and processing yields");
    const prefix = "items:/Lotus/Types/Items/Fish/Deimos/";
    const products = [
        { id: "FishParts/DeimosGenericSharedFishPartItem", name: "Benign Infested Tumor" },
        { id: "FishParts/DeimosOrokinFishAPartItem", name: "Biotic Filter" },
        { id: "FishParts/DeimosInfestedFishCPartItem", name: "Tubercular Gill System" },
    ];
    for (const [index, suffix] of ["", "Medium", "Large"].entries()) {
        const fishId = `${prefix}OrokinRareAFishItem${suffix}`;
        add(fishId, { rewardItemId: fishId, rewardAlias: fishEvidence.alias("Duroid"), sourceId: "data:fishing/deimos/caves",
            sourceKind: "other", context: { stageLabel: "Duroid in cave hotspots during Fass or Vome", variant: suffix || "Basic" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reason: "Fish spawn and catch rates vary." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "known", prerequisites: [],
            availability: "available", evidence: [fishEvidence.evidence] });
        for (const [productIndex, product] of products.entries()) {
            const quantity = productIndex === 1 ? 2 : [2, 4, 6][index]!;
            add(`${fishId}/${product.id}`, { rewardItemId: prefix + product.id, rewardAlias: fishEvidence.alias(product.name),
                sourceId: "data:fishing/deimos/processing", sourceKind: "other", context: { stageLabel: "Process Duroid with Daughter", variant: suffix || "Basic" },
                quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "known", inputs: [{ itemId: fishId, count: 1 }], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [fishEvidence.evidence] });
        }
    }
    return routes;
}
