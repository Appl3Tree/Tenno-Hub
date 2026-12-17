import { createHash } from "node:crypto";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { isRegionalResourceMission, regionalResourceSourceId } from "./regionResourceMission";
import { regionalResourceMissionGates } from "./starChartRegionGates";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import pools from "../data/region-resource-pools.v1.json";
import { regionalAccessEvidence } from "./starChartRegionGates";

/** Published Wiki calculations describe selection after the initial resource roll.
 * Each region has its own table. Unknown initial drop rates stay unknown. */
export function buildRegionalResourceRoutes(catalog: Readonly<Record<string, unknown>>,
    sources: Readonly<Record<string, unknown>>, options: { partialCatalog?: boolean } = {}): AcquisitionRoute[] {
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Region Resource",
        sourceUrl: pools.sourceUrl, field: "Calculated regional selection rates and pickup quantities",
        confidence: "inferred" as const };
    const result: AcquisitionRoute[] = [];
    const ids: Record<string, string> = pools.ids;
    const names: Record<string, string> = { Polymer: "Polymer Bundle", Detonite: "Detonite Ampule", Alloy: "Alloy Plate",
        Fieldron: "Fieldron Sample", Nano: "Nano Spores", Mutagen: "Mutagen Sample", Cell: "Orokin Cell",
        Sensors: "Neural Sensors", Control: "Control Module", Argon: "Argon Crystal", Voidgel: "Voidgel Orb", Lanthorn: "Entrati Lanthorn" };
    for (const [planetId, entry] of Object.entries(pools.pools)) {
        const [name, ...resources] = entry as [string, ...Array<[string, number, number, number]>];
        for (const [key, min, max, percent] of resources) {
            const path = ids[key];
            if (!path) throw new Error("Unknown regional resource key: " + key);
            const rewardItemId = "items:/Lotus/Types/" + path;
            if (!catalog[rewardItemId] && options.partialCatalog) continue;
            if (!catalog[rewardItemId]) throw new Error("Regional resource identity changed: " + rewardItemId);
            if (min < 1 || max < min || percent <= 0 || percent > 100) throw new Error("Invalid regional resource table.");
            // Salvage already has a stable published route identity.
            if (key === "Salvage") continue;
            for (const node of STAR_CHART_NODES) {
                if (node.planetId !== planetId || !isRegionalResourceMission(node)) continue;
                const sourceId = regionalResourceSourceId(node);
                if (!sources[sourceId]) continue;
                const hash = createHash("sha256").update(sourceId + "/" + rewardItemId).digest("hex").slice(0, 24);
                result.push(AcquisitionRouteSchema.parse({
                    id: "route:region-resource/" + hash, rewardItemId, sourceId, sourceKind: "mission",
                    rewardAlias: { value: names[key] ?? key, scope: "exact-source", sourceDataset: evidence.dataset,
                        rationale: "The regional table lists this exact resource for the region.", evidence },
                    context: { nodeId: sourceId, gameMode: node.missionType, isEvent: false,
                        locationLabel: name, stageLabel: "Regional enemy and container pickups" },
                    quantityMin: min, quantityMax: max,
                    chance: { kind: "conditional", value: percent / 100, semantics: "table-slot",
                        condition: "Wiki calculated selection when a Region Resource is rolled",
                        trigger: { kind: "unknown", reason: "The initial drop roll depends on the enemy or container." } },
                    inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                    prerequisitesDisposition: "partially-known", prerequisites: (regionalResourceMissionGates(sourceId) ?? []).map(sourcePrerequisiteGate),
                    availability: "available", evidence: [evidence, ...regionalAccessEvidence(sourceId)],
                }));
            }
        }
    }
    return result;
}
