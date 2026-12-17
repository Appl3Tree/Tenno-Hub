import { isRegionalResourceMission, regionalResourceSourceId } from "./regionResourceMission";
import { regionalResourceMissionGates, regionalAccessEvidence } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { createHash } from "node:crypto";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

export const SALVAGE_ID = "items:/Lotus/Types/Items/MiscItems/Salvage";
const regions = [
    { planetId: "planet:mars", name: "Mars", percent: 75.88 },
    { planetId: "planet:jupiter", name: "Jupiter", percent: 75.88 },
    { planetId: "planet:sedna", name: "Sedna", percent: 38.72 },
    { planetId: "region:kuva_fortress", name: "Kuva Fortress", percent: 75.88 },
];
/** Region Resource percentages apply only after a region-resource roll.
 * The initial drop probability varies by enemy or container. */
export function buildSalvageRegionalRoutes(catalog: Readonly<Record<string, unknown>>, sources: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[SALVAGE_ID]) throw new Error("Salvage identity changed.");
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource",
        sourceUrl: "https://wiki.warframe.com/w/Region_Resource", field: "calculated regional selection rates and pickup quantity", confidence: "inferred" as const };
    const result: AcquisitionRoute[] = [];
    for (const region of regions) for (const node of STAR_CHART_NODES) {
        if (node.planetId !== region.planetId || !isRegionalResourceMission(node)) continue;
        const sourceId = regionalResourceSourceId(node);
        if (!sources[sourceId]) continue;
        const hash = createHash("sha256").update(sourceId + "/" + SALVAGE_ID).digest("hex").slice(0, 24);
        result.push(AcquisitionRouteSchema.parse({
            id: "route:salvage-region/" + hash, rewardItemId: SALVAGE_ID,
            rewardAlias: { value: "Salvage", scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "The regional resource table lists Salvage for this planet.", evidence },
            sourceId, sourceKind: "mission",
            context: { nodeId: sourceId, gameMode: node.missionType, isEvent: false,
                locationLabel: region.name, stageLabel: "Regional enemy and container pickups" },
            quantityMin: 75, quantityMax: 150,
            chance: { kind: "conditional", value: region.percent / 100, semantics: "table-slot",
                condition: "Wiki calculated selection when a Region Resource is rolled", trigger: { kind: "unknown", reason: "The initial drop roll depends on the enemy or container." } },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: (regionalResourceMissionGates(sourceId) ?? []).map(sourcePrerequisiteGate),
                    availability: "available", evidence: [evidence, ...regionalAccessEvidence(sourceId)],
        }));
    }
    return result;
}

/** Extractor table figures are a 100-run Titan sample. Preserve them as
 * observations, with no claim that they are exact probabilities or bounds. */
export function buildSalvageExtractorRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const equipment = [
        { name: "Titan Extractor", id: "items:/Lotus/Types/Ship/BasicResourceDrone", hours: 4 },
        { name: "Distilling Extractor", id: "items:/Lotus/Types/Ship/BasicUcResourceDrone", hours: 8 },
    ];
    const samples = [
        { region: "Mars", percent: 67, observed: "616–1197" },
        { region: "Jupiter", percent: 52, observed: "654–1173" },
        { region: "Sedna", percent: 34, observed: "614–1196" },
        { region: "Kuva Fortress", percent: 60, observed: "602–1187" },
    ];
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Extractor",
        sourceUrl: "https://wiki.warframe.com/w/Extractor", field: "Titan Extractor sample and deployment requirements",
        confidence: "inferred" as const };
    const support = { source: "official" as const, dataset: "Warframe Support: Extractors",
        sourceUrl: "https://support.warframe.com/hc/en-us/articles/200492204-Extractors",
        field: "Deployment requires unlocked planet nodes and a built extractor", confidence: "verified" as const };
    for (const item of equipment) if (!catalog[item.id]) throw new Error("Extractor identity changed: " + item.id);
    return samples.flatMap(sample => equipment.map(item => {
        const sourceId = "data:extractor/" + sample.region.toLowerCase().replace(/ /g, "-");
        const titan = item.name === "Titan Extractor";
        return AcquisitionRouteSchema.parse({
            id: "route:salvage-extractor/" + sourceId.slice("data:extractor/".length) + "/" + (titan ? "titan" : "distilling"),
            rewardItemId: SALVAGE_ID, sourceId, sourceKind: "other",
            rewardAlias: { value: "Salvage", scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "The Extractor page lists Salvage as a possible resource on this region.", evidence },
            context: { locationLabel: sample.region, variant: item.name,
                availabilityWindow: item.hours + "-hour deployment",
                stageLabel: "Unlock the region’s mission nodes, build an extractor and deploy it" },
            quantityMin: null, quantityMax: null,
            chance: { kind: "unknown", reason: titan
                ? "Wiki sample of 100 Titan runs observed " + sample.percent + "% and " + sample.observed + " units. Exact rate and bounds are unpublished."
                : "The Wiki does not publish a Salvage-specific Distilling Extractor rate or yield range." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "other", id: item.id },
                ...(regionalResourceMissionGates("data:node/" + ({"Mars": "mars", "Jupiter": "jupiter",
                    "Sedna": "sedna", "Kuva Fortress": "kuva-fortress"} as Record<string, string>)[sample.region] + "/extractor") ?? []).map(sourcePrerequisiteGate)],
            availability: "available", evidence: [evidence, support],
        });
    }));
}
