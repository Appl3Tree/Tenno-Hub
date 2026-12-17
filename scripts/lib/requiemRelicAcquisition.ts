import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

const root = "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortal";
const sliver = "items:/Lotus/Types/Items/MiscItems/RivenFragment";
const palladino: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Palladino",
    field: "Requiem relic offerings and weekly limits", sourceUrl: "https://wiki.warframe.com/w/Palladino", confidence: "verified" };
const retired: SourceEvidence = { source: "official", dataset: "Warframe Update 42",
    field: "Requiem I–IV removed from drop tables", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/42-0-0", confidence: "verified" };
const tiers = [["I", "A"], ["II", "B"], ["III", "C"], ["IV", "D"]] as const;

/** Consolidate the four legacy Requiem opening aliases and their current vendor source. */
export function reconcileRequiemRelics(routes: AcquisitionRoute[], catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const result = routes.map((route): AcquisitionRoute => {
        if (route.sourceKind !== "relic") return route;
        const match = route.context.variant?.match(/^Requiem (I|II|III|IV) (Intact|Exceptional|Flawless|Radiant)$/);
        if (!match) return route;
        const pair = tiers.find(([name]) => name === match[1]);
        if (!pair || route.context.baseRelicId !== root + pair[1] + "Bronze") return route;
        return AcquisitionRouteSchema.parse({ ...route, sourceId: "data:relic/requiem/" + pair[0].toLowerCase(),
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: "quest_the_war_within" }],
            availability: "available", evidence: [...route.evidence, retired] });
    });
    if (!catalog[sliver]) return result;
    for (const [name, suffix] of tiers) {
        const id = root + suffix + "Bronze";
        if (!catalog[id] || result.some(route => route.rewardItemId === id && route.sourceId === "data:vendor/iron-wake/palladino")) continue;
        result.push(AcquisitionRouteSchema.parse({ id: "route:palladino/requiem/" + name.toLowerCase(),
            rewardItemId: id, rewardAlias: { value: "Requiem " + name + " Relic", scope: "exact-source",
                sourceDataset: palladino.dataset, rationale: "Palladino offers the named legacy Requiem relic.", evidence: palladino },
            sourceId: "data:vendor/iron-wake/palladino", sourceKind: "vendor",
            context: { vendorId: "palladino", locationLabel: "Iron Wake, Earth", availabilityWindow: "Weekly purchase limit of 10" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{ currencyId: sliver, amount: 10 }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_chains_of_harrow" }],
            availability: "available", evidence: [palladino, retired] }));
    }
    return result;
}
