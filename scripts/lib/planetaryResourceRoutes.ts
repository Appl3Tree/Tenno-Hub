import { createHash } from "node:crypto";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { isRegionalResourceMission, regionalResourceSourceId } from "./regionResourceMission";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { buildRegionalResourceRoutes } from "./regionalResourceRoutes";

/** The published Venus selection table conflicts with its resource list.
 * Preserve the documented pickups without assigning a selection probability. */
export function buildPlanetaryResourceRoutes(catalog: Readonly<Record<string, unknown>>,
    sources: Readonly<Record<string, unknown>>, options: { partialCatalog?: boolean } = {}): AcquisitionRoute[] {
    const routes = buildRegionalResourceRoutes(catalog, sources, options);
    const resources = [
        { path: "Items/MiscItems/AlloyPlate", name: "Alloy Plate", min: 50, max: 150, page: "Alloy_Plate" },
        { path: "Items/MiscItems/PolymerBundle", name: "Polymer Bundle", min: 40, max: 75, page: "Polymer_Bundle" },
        { path: "Items/MiscItems/Circuits", name: "Circuits", min: 35, max: 50, page: "Circuits" },
        { path: "Items/Research/EnergyFragment", name: "Fieldron Sample", min: 1, max: 1, page: "Fieldron_Sample" },
    ];
    const regionEvidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource",
        sourceUrl: "https://wiki.warframe.com/w/Navigation", field: "Venus regional resource identities",
        confidence: "verified" as const };
    for (const resource of resources) {
        const rewardItemId = "items:/Lotus/Types/" + resource.path;
        if (!catalog[rewardItemId] && options.partialCatalog) continue;
        if (!catalog[rewardItemId]) throw new Error("Venus resource identity changed: " + rewardItemId);
        const quantityEvidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: " + resource.name,
            sourceUrl: "https://wiki.warframe.com/w/" + resource.page, field: "Typical pickup quantity",
            confidence: "verified" as const };
        for (const node of STAR_CHART_NODES) {
            if (node.planetId !== "planet:venus" || !isRegionalResourceMission(node)) continue;
            const sourceId = regionalResourceSourceId(node);
            if (!sources[sourceId]) continue;
            const hash = createHash("sha256").update(sourceId + "/" + rewardItemId).digest("hex").slice(0, 24);
            routes.push(AcquisitionRouteSchema.parse({
                id: "route:venus-resource/" + hash, rewardItemId, sourceId, sourceKind: "mission",
                rewardAlias: { value: resource.name, scope: "exact-source", sourceDataset: regionEvidence.dataset,
                    rationale: "The Star Chart lists this resource on Venus.", evidence: regionEvidence },
                context: { nodeId: sourceId, gameMode: node.missionType, isEvent: false,
                    locationLabel: "Venus", stageLabel: "Regional enemy and container pickups" },
                quantityMin: resource.min, quantityMax: resource.max,
                chance: { kind: "unknown", reason: "The published Venus selection table conflicts with the regional resource list." },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known",
                prerequisites: (regionalResourceMissionGates(sourceId) ?? []).map(sourcePrerequisiteGate),
                availability: "available", evidence: [regionEvidence, quantityEvidence],
            }));
        }
    }
    return routes;
}
