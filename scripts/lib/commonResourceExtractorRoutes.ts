import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { regionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

// The Wiki reports 100 consecutive Titan runs per region. These observations
// are not exact selection probabilities or guaranteed yield bounds.
const resources = [
    { path: "AlloyPlate", name: "Alloy Plate", samples: [
        ["venus", 26, "414–1120"], ["phobos", 16, "319–873"], ["ceres", 50, "410–1198"],
        ["jupiter", 25, "332–894"], ["pluto", 12, "347–840"], ["sedna", 10, "329–843"],
        ["zariman", 46, "412–1184"],
    ] },
    { path: "Ferrite", name: "Ferrite", samples: [
        ["mercury", 62, "419–793"], ["earth", 41, "406–795"], ["lua", 55, "400–793"],
        ["neptune", 39, "402–798"], ["zariman", 46, "412–795"],
    ] },
    { path: "PolymerBundle", name: "Polymer Bundle", samples: [
        ["mercury", 19, "260–436"], ["venus", 35, "320–596"], ["uranus", 44, "320–588"],
    ] },
] as const;

export function buildCommonResourceExtractorRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const equipment = [
        { id: "items:/Lotus/Types/Ship/BasicResourceDrone", name: "Titan Extractor", hours: 4 },
        { id: "items:/Lotus/Types/Ship/BasicUcResourceDrone", name: "Distilling Extractor", hours: 8 },
    ];
    for (const id of equipment.map(item => item.id)) if (!catalog[id]) throw new Error("Extractor identity changed: " + id);
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Extractor",
        sourceUrl: "https://wiki.warframe.com/w/Extractor", field: "Documented regional extraction and 100-run Titan observations",
        confidence: "inferred" as const };
    const support = { source: "official" as const, dataset: "Warframe Support: Extractors",
        sourceUrl: "https://support.warframe.com/hc/en-us/articles/200492204-Extractors",
        field: "Deployment requirements and extractor duration", confidence: "verified" as const };
    return resources.flatMap(resource => {
        const rewardItemId = "items:/Lotus/Types/Items/MiscItems/" + resource.path;
        if (!catalog[rewardItemId]) throw new Error("Resource identity changed: " + rewardItemId);
        return resource.samples.flatMap(([slug, observed, range]) => {
            const label = slug[0].toUpperCase() + slug.slice(1);
            return equipment.map(item => AcquisitionRouteSchema.parse({
                id: "route:common-resource-extractor/" + resource.path + "/" + slug + "/" + item.hours,
                rewardItemId, sourceId: "data:extractor/" + slug, sourceKind: "other",
                rewardAlias: { value: resource.name, scope: "exact-source", sourceDataset: evidence.dataset,
                    rationale: "The Extractor page documents this resource in the region.", evidence },
                context: { locationLabel: label, variant: item.name, availabilityWindow: item.hours + "-hour deployment",
                    stageLabel: "Unlock the region’s mission nodes, build an extractor and deploy it" },
                quantityMin: null, quantityMax: null,
                chance: { kind: "unknown", reason: item.hours === 4
                    ? "Wiki observed " + observed + " of 100 Titan deployments, with yields of " + range + ". Exact probability and yield bounds are unpublished."
                    : "The cited source does not establish an exact Distilling selection probability or yield bounds." },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known",
                prerequisites: [...regionGates[slug]!.map(sourcePrerequisiteGate), { kind: "other", id: item.id }],
                availability: "available", evidence: [evidence, support],
            }));
        });
    });
}
