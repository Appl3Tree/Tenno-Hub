import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { NITAIN_ID } from "./nitainCredOffering";

/** Dated promotions remain informational and cannot be recommended. */
export function buildNitainHistoricalSources(routes: readonly AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[NITAIN_ID]) throw new Error("Nitain identity missing.");
    const wolf = { source: "official" as const, dataset: "Warframe: The Wolf of Saturn Six Showdown",
        sourceUrl: "https://www.warframe.com/en/news/der-wolf-von-saturn-six-showdown", field: "2019 Wolf Hunt alert, one-time 10 Nitain", confidence: "verified" as const };
    const twitch = { source: "official" as const, dataset: "Warframe: Limited-Time Twitch Drops",
        sourceUrl: "https://www.warframe.com/en/news/limited-time-twitch-drops-1", field: "December 2018 campaign reward pool", confidence: "verified" as const };
    const alias = (evidence: typeof wolf) => ({ value: "Nitain Extract", scope: "exact-source" as const,
        sourceDataset: evidence.dataset, rationale: "The official announcement names Nitain Extract.", evidence });
    const common = { rewardItemId: NITAIN_ID, inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const,
        costs: [], availability: "temporarily-unavailable" as const };
    const additions = [
        AcquisitionRouteSchema.parse({ ...common, id: "route:nitain/wolf-hunt-2019", sourceId: "data:alert/wolf-hunt-2019-1", sourceKind: "alert",
            rewardAlias: alias(wolf), context: { isEvent: true, locationLabel: "The Wolf Hunt: Tactical Alert #1", availabilityWindow: "May 10-13, 2019" },
            quantityMin: 10, quantityMax: 10, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "nightwave_rank_5", minimum: 5 }], evidence: [wolf] }),
        AcquisitionRouteSchema.parse({ ...common, id: "route:nitain/twitch-december-2018", sourceId: "data:promotion/twitch-december-2018", sourceKind: "event",
            rewardAlias: alias(twitch), context: { isEvent: true, locationLabel: "Twitch Drops", stageLabel: "Link Warframe and Twitch accounts; watch an eligible stream",
                availabilityWindow: "December 10-17, 2018" }, quantityMin: null, quantityMax: null,
            chance: { kind: "unknown", reason: "Official announcement did not publish the reward weights." },
            prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "account_twitch_link" }], evidence: [twitch] }),
    ];
    if (additions.some(a => routes.some(r => r.id === a.id || (r.rewardItemId === a.rewardItemId && r.sourceId === a.sourceId))))
        throw new Error("Historical Nitain source already exists.");
    return additions;
}
