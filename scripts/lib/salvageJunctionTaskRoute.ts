import { PR } from "../../src/domain/ids/prereqIds";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { SALVAGE_RESOURCE_ID } from "../../src/domain/catalog/resourceRewardRecords";

/** The Phobos Junction task grants this once, before Junction completion. */
export function buildSalvageJunctionTaskRoute(): AcquisitionRoute {
    const evidence = { source: "official" as const, dataset: "Update 39 Junction tasks",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0",
        field: "Phobos Junction: refine a Void Relic", confidence: "verified" as const };
    return AcquisitionRouteSchema.parse({
        id: "route:salvage-phobos-junction-refine", rewardItemId: SALVAGE_RESOURCE_ID,
        sourceId: "data:junction/phobos/refine-relic", sourceKind: "other",
        rewardAlias: { value: "Salvage", scope: "exact-source", sourceDataset: evidence.dataset,
            rationale: "The official Junction task rewards 1,000 Salvage.", evidence },
        context: { locationLabel: "Phobos Junction", stageLabel: "Refine a Void Relic at the Orbiter console (25, 50 or 100 Void Traces from Intact)", availabilityWindow: "One-time Junction task", isEvent: false },
        quantityMin: 1000, quantityMax: 1000, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "partially-known",
        costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/VoidTearDrop", amount: null }],
        prerequisitesDisposition: "partially-known", prerequisites: [sourcePrerequisiteGate(PR.JUNCTION_EARTH_MARS), sourcePrerequisiteGate(PR.SEGMENT_VOID_RELIC)], availability: "available", evidence: [evidence, { source: "warframe-wiki", dataset: "Warframe Wiki: Void Relic",
            sourceUrl: "https://wiki.warframe.com/w/Void_Relic", field: "Refinement costs and Void Relic Segment", confidence: "verified" }],
    });
}
