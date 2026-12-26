import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { readPinnedRouteEvidence } from "./verifiedPrimaryPayoutRoutes";

export const KAHL_STOCK_ID = "items:/Lotus/Types/Items/MiscItems/KahlCreds";
export const BREAK_NARMER_SOURCE_ID = "data:activity/kahl-garrison/break-narmer";

const WEEKLY_CHALLENGES = /^\*Stock is obtained from completing \[\[Break Narmer\]\]'s bonus challenges\. Rewards are one-time per week, resetting on Monday 00:00 UTC; a total of (\d+) Stock is obtainable per week\.$/m;
const BREAK_NARMER_ACCESS = "Access to these missions requires completion of the [[Veilbreaker]] quest.";

export function buildKahlStockRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[KAHL_STOCK_ID]) {
        throw new Error("Missing Kahl Stock catalog identity: " + KAHL_STOCK_ID);
    }
    const corpus = loadOnlineAcquisitionCorpus();
    const stock = readPinnedRouteEvidence(corpus, "Stock", "Acquisition", text => WEEKLY_CHALLENGES.exec(text)?.[0]);
    const access = readPinnedRouteEvidence(corpus, "Break Narmer", "Lead", text => text.split("\n").find(line => line.includes(BREAK_NARMER_ACCESS)));
    const cap = stock?.field && WEEKLY_CHALLENGES.exec(stock.field)?.[1];
    if (!stock || !access || !cap) throw new Error("The pinned Break Narmer Stock payout changed.");
    return [
        AcquisitionRouteSchema.parse({
            id: "route:kahl-garrison/break-narmer-stock",
            rewardItemId: KAHL_STOCK_ID,
            rewardAlias: {
                value: "Stock",
                scope: "exact-source",
                sourceDataset: stock.dataset,
                rationale: "The weekly bonus challenges award Stock; the cap is not a per-challenge amount.",
                evidence: stock,
            },
            sourceId: BREAK_NARMER_SOURCE_ID,
            sourceKind: "mission",
            context: {
                gameMode: "Break Narmer",
                stageLabel: "Complete weekly Break Narmer mission challenges",
                locationLabel: "Kahl's Garrison, Drifter's Camp",
                availabilityWindow: `Up to ${cap} Stock across the weekly bonus challenges`,
                isEvent: false,
            },
            quantityMin: null,
            quantityMax: null,
            repeatability: "weekly",
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "none",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: PR.VEILBREAKER }],
            availability: "available",
            evidence: [stock, access],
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
