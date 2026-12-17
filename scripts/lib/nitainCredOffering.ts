import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

export const NITAIN_ID = "items:/Lotus/Types/Items/MiscItems/Alertium";

/** The Wiki lists an unlimited evergreen bundle of five for 15 Cred. */
export function buildNitainCredOffering(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute {
    if (!catalog[NITAIN_ID]) throw new Error("Nitain catalog identity changed.");
    const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Nitain Extract",
        field: "Evergreen Nightwave offering, 5 for 15 Cred", sourceUrl: "https://wiki.warframe.com/w/Nitain_Extract",
        confidence: "verified" as const };
    return AcquisitionRouteSchema.parse({
        id: "route:nightwave/nitain-evergreen", rewardItemId: NITAIN_ID,
        rewardAlias: { value: "Nitain Extract", scope: "exact-source", sourceDataset: evidence.dataset,
            rationale: "The Wiki lists five Nitain Extract for fifteen Nightwave Cred.", evidence },
        sourceId: "data:nightwave/cred-offerings", sourceKind: "nightwave",
        context: { rotation: "Nightwave Cred Offerings", availabilityWindow: "Permanent offering" },
        quantityMin: 5, quantityMax: 5, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{ currencyId: "currency:nightwave-cred", amount: 15 }],
        prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "activity_nightwave" }],
        availability: "available", evidence: [evidence],
    });
}
