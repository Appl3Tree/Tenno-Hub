import pools from "../data/region-resource-pools.v1.json";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { regionGates } from "./starChartRegionGates";

// The regional pool establishes the available resource identities. The Wiki
// describes extraction and its sample table has inconsistent column alignment.
const resources = {
    Circuits: "Circuits", Rubedo: "Rubedo", Plastids: "Plastids", Morphics: "Morphics",
    Gallium: "Gallium", Control: "Control Module", Hexenon: "Hexenon",
    Detonite: "Detonite Ampule", Fieldron: "Fieldron Sample", Mutagen: "Mutagen Sample",
} as const;

export function buildRegionalResourceExtractorRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const equipment = [
        { id: "items:/Lotus/Types/Ship/BasicResourceDrone", name: "Titan Extractor", hours: 4 },
        { id: "items:/Lotus/Types/Ship/BasicUcResourceDrone", name: "Distilling Extractor", hours: 8 },
    ];
    for (const item of equipment) if (!catalog[item.id]) throw new Error("Extractor identity changed: " + item.id);
    const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Extractor",
        sourceUrl: "https://wiki.warframe.com/w/Extractor", field: "Regional extraction and deployment",
        confidence: "inferred" as const };
    const regionEvidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Extractor regional pool",
        sourceUrl: pools.sourceUrl, field: "Pinned regional resource pools", confidence: "verified" as const };
    const support = { source: "official" as const, dataset: "Warframe Support: Extractors",
        sourceUrl: "https://support.warframe.com/hc/en-us/articles/200492204-Extractors",
        field: "Deployment requirements and duration", confidence: "verified" as const };
    return Object.entries(resources).flatMap(([poolKey, name]) => {
        const identity = (pools.ids as Record<string, string>)[poolKey];
        if (!identity) throw new Error("Missing resource pool identity: " + poolKey);
        const rewardItemId = "items:/Lotus/Types/" + identity;
        if (!catalog[rewardItemId]) throw new Error("Resource identity changed: " + rewardItemId);
        const regions = Object.entries(pools.pools).filter(([, row]) => row.slice(1).some(
            entry => Array.isArray(entry) && entry[0] === poolKey,
        )).map(([id, row]) => ({ slug: id.split(":")[1]!.replace(/_/g, "-"), label: row[0] as string }));
        // Venus is documented separately while its selection table is disputed.
        if (poolKey === "Circuits") regions.push({ slug: "venus", label: "Venus" });
        return regions.flatMap(({ slug, label }) => {
            const gates = slug === "deimos" ? [PR.DEIMOS_ACCESS]
                : slug === "void" ? [PR.JUNCTION_EARTH_MARS] : regionGates[slug];
            if (!gates) throw new Error("Missing regional access gate: " + slug);
            return equipment.map(item => AcquisitionRouteSchema.parse({
                id: "route:regional-resource-extractor/" + poolKey + "/" + slug + "/" + item.hours,
                rewardItemId, sourceId: "data:extractor/" + slug, sourceKind: "other",
                rewardAlias: { value: name, scope: "exact-source", sourceDataset: wiki.dataset,
                    rationale: "The resource is listed in the regional pickup pool.", evidence: wiki },
                context: { locationLabel: label, variant: item.name, availabilityWindow: item.hours + "-hour deployment",
                    stageLabel: "Unlock all region missions, build an extractor and deploy it" },
                quantityMin: null, quantityMax: null,
                chance: { kind: "unknown", reason: "The exact resource selection probability and yield bounds are not established by the cited sources." },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known",
                prerequisites: [...gates.map(sourcePrerequisiteGate), { kind: "other", id: item.id }],
                availability: "available", evidence: [wiki, regionEvidence, support],
            }));
        });
    });
}
