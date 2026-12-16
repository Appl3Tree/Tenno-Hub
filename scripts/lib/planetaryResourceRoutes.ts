import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

// Representative ordinary missions on the documented resource-bearing regions.
// These are in-mission pickups, never end-of-mission rewards.
const resources: Record<string, string> = {
    "Ferrite": "MiscItems/Ferrite", "Rubedo": "MiscItems/Rubedo", "Neurodes": "MiscItems/Neurode",
    "Alloy Plate": "MiscItems/AlloyPlate", "Circuits": "MiscItems/Circuits", "Orokin Cell": "MiscItems/OrokinCell",
    "Detonite Ampule": "Research/ChemFragment", "Nano Spores": "MiscItems/Nanospores", "Plastids": "MiscItems/Plastids",
    "Control Module": "MiscItems/ControlModule", "Fieldron Sample": "Research/EnergyFragment", "Neural Sensors": "MiscItems/NeuralSensor",
};
const regions = [
    { planet: "Earth", nodes: ["earth/coba", "earth/mantle"], items: ["Ferrite", "Rubedo", "Neurodes", "Detonite Ampule"] },
    { planet: "Ceres", nodes: ["ceres/seimeni"], items: ["Alloy Plate", "Circuits", "Orokin Cell", "Detonite Ampule"] },
    { planet: "Saturn", nodes: ["saturn/piscinas", "saturn/titan", "saturn/helene"], items: ["Nano Spores", "Plastids", "Orokin Cell", "Detonite Ampule"] },
    { planet: "Neptune", nodes: ["neptune/kelashin", "neptune/proteus"], items: ["Nano Spores", "Ferrite", "Control Module", "Fieldron Sample"] },
    { planet: "Jupiter", nodes: ["jupiter/elara", "jupiter/io"], items: ["Alloy Plate", "Neural Sensors"] },
    { planet: "Deimos", nodes: ["deimos/hyf"], items: ["Nano Spores"] },
];

export function buildPlanetaryResourceRoutes(catalog: Readonly<Record<string, unknown>>, sources: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    for (const region of regions) for (const node of region.nodes) for (const name of region.items) {
        const rewardItemId = `items:/Lotus/Types/Items/${resources[name]}`;
        const sourceId = `data:node/${node}`;
        if (!catalog[rewardItemId] || !sources[sourceId]) continue;
        const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource", recordKey: region.planet,
            field: "Regional enemy and container resource drops", sourceUrl: "https://wiki.warframe.com/w/Region_Resource", confidence: "verified" as const };
        routes.push(AcquisitionRouteSchema.parse({ id: `route:regional-resource/${createHash("sha256").update(`${sourceId}/${rewardItemId}`).digest("hex").slice(0, 24)}`,
            rewardItemId, rewardAlias: { value: name, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "The documented regional resource is available during ordinary missions on this planet.", evidence },
            sourceId, sourceKind: "mission", context: { nodeId: sourceId, isEvent: false, locationLabel: region.planet,
                stageLabel: "Regional enemy and container pickups" }, quantityMin: null, quantityMax: null,
            chance: { kind: "unknown", reason: "Regional pickup frequency depends on enemies and containers." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "known",
            prerequisites: [], availability: "available", evidence: [evidence] }));
    }
    return routes;
}
