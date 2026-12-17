import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const ETERNA_ID = "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA";
const update: SourceEvidence = { source: "official", dataset: "Warframe Update 42",
    field: "Eight equally likely Requiem Mods; no refinement", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/42-0-0", confidence: "verified" };
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Requiem Eterna",
    field: "Acquisition", sourceUrl: "https://wiki.warframe.com/w/Requiem_Eterna", confidence: "verified" };
const access = [{ kind: "quest" as const, id: "quest_the_war_within" }, { kind: "mastery" as const, id: "mastery_rank_5", minimum: 5 }];

/** The published relic has eight equally likely rewards and cannot be refined. */
export function reconcileEternaRelic(routes: AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[ETERNA_ID]) return routes;
    const result = routes.map((route): AcquisitionRoute => {
        if (route.sourceKind === "relic" && (route.context.baseRelicId === ETERNA_ID || route.sourceId === "data:relic/requiem/eterna")) {
            return AcquisitionRouteSchema.parse({ ...route, sourceId: "data:relic/requiem/eterna",
                context: { baseRelicId: ETERNA_ID, refinement: "unrefinable", variant: "Requiem Eterna Relic" },
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 0.125, semantics: "table-slot" },
                inputDisposition: "known", inputs: [{ itemId: ETERNA_ID, count: 1 }], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "partially-known", prerequisites: [access[0]!],
                availability: "available", evidence: [...new Map([...route.evidence, update].map(e => [JSON.stringify(e), e])).values()] });
        }
        if (route.rewardItemId === ETERNA_ID && ["data:transient/kuva-flood", "data:transient/kuva-siphon"].includes(route.sourceId)) {
            return AcquisitionRouteSchema.parse({ ...route, quantityMin: 1, quantityMax: 1,
                context: { ...route.context, stageLabel: "Complete the mission" },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: access, availability: "available", evidence: [...route.evidence, wiki, update] });
        }
        return route;
    });
    const additions: Array<{ id: string; source: string; kind: AcquisitionRoute["sourceKind"]; label: string; quantity: number; chance: number; cost?: number }> = [
        { id: "thralls", source: "data:activity/requiem/thralls", kind: "enemy", label: "Kuva Lich Thralls", quantity: 1, chance: 0.05 },
        { id: "hounds", source: "data:activity/requiem/hounds", kind: "enemy", label: "Sister of Parvos Hounds", quantity: 1, chance: 0.05 },
        { id: "market", source: "data:market/platinum", kind: "market", label: "Requiem Eterna Relic Pack", quantity: 6, chance: 1, cost: 85 },
        { id: "inbox", source: "data:activity/requiem/eterna-inbox", kind: "other", label: "Update 42 login inbox", quantity: 8, chance: 1 },
    ];
    for (const addition of additions) {
        if (result.some(r => r.rewardItemId === ETERNA_ID && r.sourceId === addition.source)) continue;
        result.push(AcquisitionRouteSchema.parse({ id: "route:requiem-eterna/" + addition.id,
            rewardItemId: ETERNA_ID, rewardAlias: { value: "Requiem Eterna Relic", scope: "exact-source",
                sourceDataset: wiki.dataset, rationale: "The named Eterna relic is the documented reward.", evidence: wiki },
            sourceId: addition.source, sourceKind: addition.kind,
            context: { locationLabel: addition.label, ...(addition.id === "inbox" ? { availabilityWindow: "One-time eligibility and claim state" } : {}) },
            quantityMin: addition.quantity, quantityMax: addition.quantity,
            chance: { kind: "known", value: addition.chance, semantics: addition.chance === 1 ? "guaranteed" : "independent-roll" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            ...(addition.cost ? { costsDisposition: "known", costs: [{ currencyId: "currency:platinum", amount: addition.cost }] } : {}),
            prerequisitesDisposition: addition.id === "market" ? "none" : "partially-known",
            prerequisites: addition.id === "market" ? [] : access, availability: "available", evidence: [wiki, update] }));
    }
    return result;
}
