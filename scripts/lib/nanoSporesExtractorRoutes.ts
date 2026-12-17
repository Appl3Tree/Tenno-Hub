import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";

const nanoSpores = "items:/Lotus/Types/Items/MiscItems/Nanospores";
const regions = [
    { slug: "deimos", name: "Deimos", gate: PR.DEIMOS_ACCESS, sample: 72, observed: "1210–1593" },
    { slug: "saturn", name: "Saturn", gate: PR.JUNCTION_EUROPA_SATURN, sample: 43, observed: "1205–1588" },
    { slug: "neptune", name: "Neptune", gate: PR.JUNCTION_URANUS_NEPTUNE, sample: 13, observed: "900–1196" },
    { slug: "eris", name: "Eris", gate: PR.JUNCTION_PLUTO_SEDNA, sample: 79, observed: "1204–1600" },
];

/** The Wiki reports observed Titan samples. Exact probabilities and yield bounds remain unpublished. */
export function buildNanoSporesExtractorRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const equipment = [
        { name: "Titan Extractor", id: "items:/Lotus/Types/Ship/BasicResourceDrone", hours: 4 },
        { name: "Distilling Extractor", id: "items:/Lotus/Types/Ship/BasicUcResourceDrone", hours: 8 },
    ];
    for (const id of [nanoSpores, ...equipment.map(item => item.id)]) {
        if (!catalog[id]) throw new Error("Extractor identity changed: " + id);
    }
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Extractor",
        sourceUrl: "https://wiki.warframe.com/w/Extractor", field: "Nano Spores extraction by region",
        confidence: "inferred" as const };
    const support = { source: "official" as const, dataset: "Warframe Support: Extractors",
        sourceUrl: "https://support.warframe.com/hc/en-us/articles/200492204-Extractors",
        field: "Deployment requirements and extractor duration", confidence: "verified" as const };
    return regions.flatMap(region => equipment.map(item => AcquisitionRouteSchema.parse({
        id: "route:nanospores-extractor/" + region.slug + "/" + (item.hours === 4 ? "titan" : "distilling"),
        rewardItemId: nanoSpores, sourceId: "data:extractor/" + region.slug, sourceKind: "other",
        rewardAlias: { value: "Nano Spores", scope: "exact-source", sourceDataset: evidence.dataset,
            rationale: "The Extractor page documents Nano Spores in this region.", evidence },
        context: { locationLabel: region.name, variant: item.name, availabilityWindow: item.hours + "-hour deployment",
            stageLabel: "Unlock the region’s mission nodes, build an extractor and deploy it" },
        quantityMin: null, quantityMax: null,
        chance: { kind: "unknown", reason: item.hours === 4
            ? "The Wiki reports an observed " + region.sample + "% Titan sample and " + region.observed + " units. Exact selection probability and yield bounds are unpublished."
            : "The Wiki does not publish an exact Nano Spores Distilling probability or yield bounds." },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "partially-known",
        prerequisites: [sourcePrerequisiteGate(region.gate), { kind: "other", id: item.id }],
        availability: "available", evidence: [evidence, support],
    })));
}
