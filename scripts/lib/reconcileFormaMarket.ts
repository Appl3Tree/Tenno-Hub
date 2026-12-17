import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

export const FORMA_ID = "items:/Lotus/Types/Items/MiscItems/Forma";
const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Forma Market",
    sourceUrl: "https://wiki.warframe.com/w/Forma", field: "Single Forma and three-Forma bundle prices",
    confidence: "verified" as const };

/** One built Forma and the three-pack are distinct purchases of the same resource. */
export function reconcileFormaMarket(routes: readonly AcquisitionRoute[]): AcquisitionRoute[] {
    const offers = routes.filter(r => r.rewardItemId === FORMA_ID && r.sourceId === "data:market/platinum");
    const offer = offers[0];
    if (offers.length !== 1 || !offer || offer.sourceKind !== "market" || offer.costs.length !== 1
        || offer.costs[0]?.currencyId !== "currency:platinum" || offer.costs[0]?.amount !== 20
        || offer.quantityMin !== null || offer.quantityMax !== null || offer.inputs.length
        || routes.some(r => r.id === "route:forma/market-three"))
        throw new Error("Forma Market source changed; review single and bundle evidence.");
    const single = AcquisitionRouteSchema.parse({ ...offer, quantityMin: 1, quantityMax: 1,
        chance: { kind: "known", value: 1, semantics: "guaranteed" }, prerequisitesDisposition: "known",
        prerequisites: [], availability: "available", evidence: [...offer.evidence, evidence] });
    const bundle = AcquisitionRouteSchema.parse({ ...single, id: "route:forma/market-three",
        rewardAlias: { value: "3 Forma", scope: "exact-source", sourceDataset: evidence.dataset,
            rationale: "The Market bundle contains three built Forma.", evidence },
        context: { vendorId: "data:market/platinum", variant: "Three Forma bundle" },
        quantityMin: 3, quantityMax: 3, costs: [{ currencyId: "currency:platinum", amount: 35 }],
        evidence: [evidence] });
    return routes.map(r => r.id === single.id ? single : r).concat(bundle);
}
