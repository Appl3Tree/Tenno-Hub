import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { PERITA_GARNET_PRECEDING_NODES } from "../../src/domain/catalog/starChart/peritaAccess";
import { PR } from "../../src/domain/ids/prereqIds";
import { LASHALI_ID } from "./catulastAyaRoutes";

/** Update 45 specifies a guaranteed completion reward at Garnet. */
export function buildPeritaThumperRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[LASHALI_ID]) throw new Error("Distilled Lashali identity changed.");
    const evidence = { source: "official" as const, dataset: "Warframe Update 45: Tau",
        recordKey: "Assassination Rewards", field: "guaranteed Distilled Lashali",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/45-0-0", confidence: "verified" as const };
    return [false, true].map(steelPath => AcquisitionRouteSchema.parse({
        id: "route:perita-garnet/lashali/" + (steelPath ? "steel-path" : "normal"),
        rewardItemId: LASHALI_ID,
        rewardAlias: { value: "Distilled Lashali", scope: "exact-source", sourceDataset: evidence.dataset,
            rationale: "Update 45 names the guaranteed Garnet completion reward.", evidence },
        sourceId: "data:node/perita/garnet", sourceKind: "mission",
        context: { nodeId: "data:node/perita/garnet", gameMode: "Assassination", isEvent: false,
            difficulty: steelPath ? "Steel Path" : "Normal", locationLabel: "Garnet, Perita" },
        quantityMin: steelPath ? 10 : 5, quantityMax: steelPath ? 10 : 5,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: steelPath ? "partially-known" : "known",
        prerequisites: [{ kind: "quest", id: PR.TAU_QUEST },
            ...PERITA_GARNET_PRECEDING_NODES.map(id => ({ kind: "node", id })),
            ...(steelPath ? [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] : [])],
        availability: "available", evidence: [evidence],
    }));
}
