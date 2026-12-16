import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

/** Grandmother exchanges one family token type at a time for one Grandmother Token. */
export function buildEntratiTokenExchangeRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const prefix = "items:/Lotus/Types/Items/Deimos/EntratiFragment";
    const rewardItemId = prefix + "RareA";
    if (!catalog[rewardItemId]) return [];
    const evidence = {
        source: "official" as const, dataset: "Warframe Update 41: The Old Peace",
        recordKey: "Token Standing Changes", field: "Exchange Family Token conversion ratios",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/41-0-0", confidence: "verified" as const,
    };
    const wiki = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Grandmother",
        sourceUrl: "https://wiki.warframe.com/w/Grandmother", field: "Trading for Grandmother Tokens", confidence: "verified" as const };
    const families = [
        { name: "Mother", suffix: "UncommonB", count: 20 },
        { name: "Father", suffix: "UncommonA", count: 4 },
        { name: "Daughter", suffix: "CommonC", count: 4 },
        { name: "Son", suffix: "CommonB", count: 2 },
        { name: "Otak", suffix: "CommonA", count: 4 },
    ];
    return families.flatMap(({ name, suffix, count }) => {
        const itemId = prefix + suffix;
        if (!catalog[itemId]) return [];
        const id = createHash("sha256").update(itemId).digest("hex").slice(0, 24);
        return [AcquisitionRouteSchema.parse({
            id: `route:entrati-exchange/${id}`, rewardItemId,
            rewardAlias: { value: "Grandmother Token", scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "The documented family-token exchange awards a Grandmother Token.", evidence },
            sourceId: "data:tokens/deimos/grandmother", sourceKind: "vendor",
            context: { vendorId: "grandmother", variant: `${count} ${name} Tokens`,
                stageLabel: `Exchange ${count} ${name} Tokens with Grandmother` },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known", inputs: [{ itemId, count }], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available",
            evidence: [evidence, wiki],
        })];
    });
}
