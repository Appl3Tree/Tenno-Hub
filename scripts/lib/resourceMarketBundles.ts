import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const purchases: Record<string, { page: string; quantity: number; price: number }> = {
    Salvage: { page: "Salvage", quantity: 3000, price: 30 },
    Nanospores: { page: "Nano_Spores", quantity: 3000, price: 30 },
    Ferrite: { page: "Ferrite", quantity: 3000, price: 30 },
    AlloyPlate: { page: "Alloy_Plate", quantity: 1500, price: 30 },
    PolymerBundle: { page: "Polymer_Bundle", quantity: 300, price: 30 },
    Circuits: { page: "Circuits", quantity: 1500, price: 30 },
    Rubedo: { page: "Rubedo", quantity: 450, price: 30 },
    Plastids: { page: "Plastids", quantity: 300, price: 30 },
    OxiumAlloy: { page: "Oxium", quantity: 300, price: 30 },
    Morphic: { page: "Morphics", quantity: 1, price: 10 },
    ControlModule: { page: "Control_Module", quantity: 1, price: 10 },
    Gallium: { page: "Gallium", quantity: 1, price: 10 },
    Tellurium: { page: "Tellurium", quantity: 1, price: 10 },
};

const rareResources: Record<string, string> = {
    "items:/Lotus/Types/Items/MiscItems/NeuralSensor": "Neural_Sensors",
    "items:/Lotus/Types/Items/MiscItems/Neurode": "Neurodes",
    "items:/Lotus/Types/Items/MiscItems/OrokinCell": "Orokin_Cell",
    "items:/Lotus/Types/Recipes/Components/NeuralSensorResourceBlueprint": "Neural_Sensors",
    "items:/Lotus/Types/Recipes/Components/NeurodeResourceBlueprint": "Neurodes",
    "items:/Lotus/Types/Recipes/Components/OrokinCellResourceBlueprint": "Orokin_Cell",
};

/** Market purchases have fixed quantities. Rare resource blueprints are reusable items. */
export function correctResourceMarketPurchase(route: AcquisitionRoute): AcquisitionRoute {
    if (route.sourceId !== "data:market/platinum") return route;
    const prefix = "items:/Lotus/Types/Items/MiscItems/";
    const purchase = route.rewardItemId.startsWith(prefix) ? purchases[route.rewardItemId.slice(prefix.length)] : undefined;
    const rare = rareResources[route.rewardItemId];
    if (!purchase && !rare) return route;
    const expectedPrice = purchase?.price ?? (route.rewardItemId.includes("/Recipes/") ? 100 : 10);
    if (route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:platinum" || route.costs[0]?.amount !== expectedPrice) {
        throw new Error((purchase?.page ?? rare) + " Market price changed; review the purchase evidence.");
    }
    const page = purchase?.page ?? rare!;
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Resource Market Purchases",
        sourceUrl: purchase || rare === "Orokin_Cell" || !route.rewardItemId.includes("/Recipes/") ? "https://wiki.warframe.com/w/" + page : "https://warframe.fandom.com/wiki/" + page,
        field: purchase ? "Market purchase quantity and price" : route.rewardItemId.includes("/Recipes/") ? "Reusable blueprint price and quantity" : "Direct purchase quantity and price",
        confidence: "verified" as const };
    return AcquisitionRouteSchema.parse({ ...route, quantityMin: purchase?.quantity ?? 1, quantityMax: purchase?.quantity ?? 1,
        chance: { kind: "known", value: 1, semantics: "guaranteed" }, availability: "available",
        ...(rare ? { prerequisitesDisposition: "known" as const, prerequisites: [] } : {}),
        evidence: [...route.evidence, evidence] });
}
