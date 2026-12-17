import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

export const CATULAST_SOURCE = "data:vendor/tau/catulast/aya";
export const AYA_ID = "items:/Lotus/Types/Items/MiscItems/SchismKey";
export const LASHALI_ID = "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceUncommon";

/** Update 45 documents the weekly outputs and input type. Prices and
 * additional vendor gates remain open pending primary evidence. */
export function buildCatulastAyaRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[AYA_ID] || !catalog[LASHALI_ID]) throw new Error("Catulast exchange identity changed; review Update 45 evidence.");
    const evidence = {
        source: "official" as const, dataset: "Warframe Update 45: Tau",
        recordKey: "New Aya Source", field: "weekly bundle quantities and input type",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/45-0-0", confidence: "verified" as const,
    };
    return [5, 10, 15].map(quantity => AcquisitionRouteSchema.parse({
        id: `route:catulast-aya/${quantity}`, rewardItemId: AYA_ID,
        rewardAlias: { value: "Aya", scope: "exact-source", sourceDataset: evidence.dataset,
            rationale: "Update 45 identifies Aya bundles exchanged with Catulast for Distilled Lashali.", evidence },
        sourceId: CATULAST_SOURCE, sourceKind: "vendor",
        context: { vendorId: "catulast", variant: `${quantity} Aya bundle`,
            locationLabel: "World-Seeder Oasis, Perita", availabilityWindow: "Weekly purchase limit" },
        quantityMin: quantity, quantityMax: quantity,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "unknown", inputs: [], costsDisposition: "partially-known",
        costs: [{ currencyId: LASHALI_ID, amount: null }],
        prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_tau" }],
        availability: "available", evidence: [evidence],
    }));
}
