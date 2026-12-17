import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { regionGates } from "./starChartRegionGates";

// The Wiki reports 100 consecutive Titan runs per region. A zero observation
// does not establish impossibility, and rare hauls can contain multiple pickups.
const samples = [
    { item: "Neurode", name: "Neurodes", regions: [
        ["earth", 2, "4"], ["lua", 2, "4"], ["deimos", 2, "4"], ["eris", 1, "4"],
    ] },
    { item: "OrokinCell", name: "Orokin Cell", regions: [
        ["deimos", 3, "4"], ["ceres", 1, "4"], ["saturn", 2, "4"],
    ] },
    { item: "NeuralSensor", name: "Neural Sensors", regions: [
        ["jupiter", 0, null], ["kuva-fortress", 2, "5–8"],
    ] },
] as const;

export function buildRareResourceExtractorRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const equipment = [
        { name: "Titan Extractor", id: "items:/Lotus/Types/Ship/BasicResourceDrone", hours: 4 },
        { name: "Distilling Extractor", id: "items:/Lotus/Types/Ship/BasicUcResourceDrone", hours: 8 },
    ];
    for (const item of equipment) if (!catalog[item.id]) throw new Error("Extractor identity changed: " + item.id);
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Extractor",
        sourceUrl: "https://wiki.warframe.com/w/Extractor", field: "100-run Titan sample and rare haul limitations",
        confidence: "inferred" as const };
    const support = { source: "official" as const, dataset: "Warframe Support: Extractors",
        sourceUrl: "https://support.warframe.com/hc/en-us/articles/200492204-Extractors",
        field: "Deployment requirements and extractor duration", confidence: "verified" as const };
    return samples.flatMap(resource => {
        const rewardItemId = "items:/Lotus/Types/Items/MiscItems/" + resource.item;
        if (!catalog[rewardItemId]) throw new Error("Resource identity changed: " + rewardItemId);
        return resource.regions.flatMap(([slug, observed, range]) => equipment.map(item => {
            const titan = item.hours === 4;
            const gates = slug === "deimos" ? [PR.DEIMOS_ACCESS] : regionGates[slug]!;
            return AcquisitionRouteSchema.parse({
                id: "route:rare-resource-extractor/" + resource.item + "/" + slug + "/" + (titan ? "titan" : "distilling"),
                rewardItemId, sourceId: "data:extractor/" + slug, sourceKind: "other",
                rewardAlias: { value: resource.name, scope: "exact-source", sourceDataset: evidence.dataset,
                    rationale: "The resource is in the region's pickup pool and can be collected by an Extractor.", evidence },
                context: { locationLabel: slug === "kuva-fortress" ? "Kuva Fortress" : slug[0].toUpperCase() + slug.slice(1),
                    variant: item.name, availabilityWindow: item.hours + "-hour deployment",
                    stageLabel: "Unlock the region's missions and deploy a reusable extractor" },
                quantityMin: null, quantityMax: null,
                chance: { kind: "unknown", reason: titan
                    ? "Wiki observed " + observed + " of 100 Titan deployments" + (range ? ", with observed yields of " + range : "")
                        + ". Exact chance and yield bounds are unpublished."
                    : "The cited source does not establish an exact Distilling probability or yield bounds." },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "other", id: item.id },
                    ...gates.map(sourcePrerequisiteGate)],
                availability: "available", evidence: [evidence, support],
            });
        }));
    });
}
