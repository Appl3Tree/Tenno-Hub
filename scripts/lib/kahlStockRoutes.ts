import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const KAHL_STOCK_ID = "items:/Lotus/Types/Items/MiscItems/KahlCreds";
export const BREAK_NARMER_SOURCE_ID = "data:activity/kahl-garrison/break-narmer";

const official: SourceEvidence = {
    source: "official",
    dataset: "Warframe Update 32: Veilbreaker",
    field: "Weekly Break Narmer missions and challenge Stock payouts (15 Stock per challenge, up to 105 per week)",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-0-0",
    confidence: "verified",
};
const wiki: SourceEvidence = {
    source: "warframe-wiki",
    dataset: "Warframe Wiki: Stock",
    field: "Break Narmer weekly mission challenge rewards and Kahl's Garrison access",
    sourceUrl: "https://wiki.warframe.com/w/Stock",
    confidence: "verified",
};

export function buildKahlStockRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[KAHL_STOCK_ID]) {
        throw new Error("Missing Kahl Stock catalog identity: " + KAHL_STOCK_ID);
    }
    return [
        AcquisitionRouteSchema.parse({
            id: "route:kahl-garrison/break-narmer-stock",
            rewardItemId: KAHL_STOCK_ID,
            rewardAlias: {
                value: "Stock",
                scope: "exact-source",
                sourceDataset: official.dataset,
                rationale: "Weekly Break Narmer mission challenges award Stock for Chipper's Kahl's Garrison offerings.",
                evidence: official,
            },
            sourceId: BREAK_NARMER_SOURCE_ID,
            sourceKind: "mission",
            context: {
                gameMode: "Break Narmer",
                stageLabel: "Complete weekly Break Narmer mission challenges",
                locationLabel: "Kahl's Garrison, Drifter's Camp",
                isEvent: false,
            },
            quantityMin: 15,
            quantityMax: 105,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: PR.VEILBREAKER }],
            availability: "available",
            evidence: [official, wiki],
        }),
    ];
}

export function auditKahlStockRoutes(
    routes: readonly AcquisitionRoute[],
    catalog: Readonly<Record<string, unknown>>,
) {
    const expected = buildKahlStockRoutes(catalog)[0]!;
    const actual = routes.filter((r) => r.rewardItemId === KAHL_STOCK_ID);
    if (actual.length !== 1 || JSON.stringify(actual[0]) !== JSON.stringify(expected)) {
        throw new Error("Kahl Stock acquisition changed: " + KAHL_STOCK_ID);
    }
}
