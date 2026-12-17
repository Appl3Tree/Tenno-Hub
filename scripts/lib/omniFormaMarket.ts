import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const OMNI_FORMA_ID = "items:/Lotus/Types/Items/MiscItems/FormaAura";
const evidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Omni Forma Market",
    sourceUrl: "https://wiki.warframe.com/w/index.php?oldid=2824778", recordKey: "revision:2824778",
    field: "Single and three-item Market prices", confidence: "verified" };

/** The Market sells both a single Omni Forma and a discounted three-pack. */
export function addOmniFormaBundle(routes: readonly AcquisitionRoute[]) {
    const singles = routes.filter(r => r.rewardItemId === OMNI_FORMA_ID && r.sourceId === "data:market/platinum");
    const single = singles[0];
    if (singles.length !== 1 || !single || single.costs[0]?.amount !== 80 || single.quantityMin !== 1
        || routes.some(r => r.id === "route:omni-forma/market-three")) throw new Error("Omni Forma Market source changed.");
    const bundle = AcquisitionRouteSchema.parse({ ...single, id: "route:omni-forma/market-three",
        rewardAlias: { value: "3 Omni Forma", scope: "exact-source", sourceDataset: evidence.dataset,
            rationale: "The Market bundle contains three built Omni Forma.", evidence },
        context: { vendorId: "data:market/platinum", variant: "Three Omni Forma bundle" },
        quantityMin: 3, quantityMax: 3, costs: [{ currencyId: "currency:platinum", amount: 150 }], evidence: [evidence] });
    return routes.concat(bundle);
}
