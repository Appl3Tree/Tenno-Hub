import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { AcquisitionInputOption } from "../../src/domain/logic/sharedRequirementEngine";

export type AcquisitionInputIndex = Record<string, Record<string, AcquisitionInputOption[]>>;

/** Keep catalog inputs and vendor item costs available to the shared planner. */
export function buildAcquisitionInputIndex(routes: AcquisitionRoute[]): AcquisitionInputIndex {
    const groups = new Map<string, Map<string, Map<string, AcquisitionInputOption>>>();
    for (const route of routes) {
        // Relic inputs are interned by source in the relic inventory index.
        if (["relic", "crafting", "unknown"].includes(route.sourceKind)) continue;
        const inputs = new Map<string, number>();
        for (const input of route.inputs) inputs.set(input.itemId, (inputs.get(input.itemId) ?? 0) + input.count);
        for (const cost of route.costs) if (cost.currencyId && /^(items|mods|modsets|rivens):/.test(cost.currencyId) && cost.amount && Number.isInteger(cost.amount))
            inputs.set(cost.currencyId, (inputs.get(cost.currencyId) ?? 0) + cost.amount);
        const option: AcquisitionInputOption = { outputQuantity: route.quantityMin === route.quantityMax ? route.quantityMin : null,
            inputs: [...inputs].sort(([a], [b]) => a.localeCompare(b)).map(([itemId, count]) => ({ itemId, count })) };
        const sources = groups.get(route.rewardItemId) ?? new Map<string, Map<string, AcquisitionInputOption>>();
        const options = sources.get(route.sourceId) ?? new Map<string, AcquisitionInputOption>();
        options.set(JSON.stringify(option), option); sources.set(route.sourceId, options); groups.set(route.rewardItemId, sources);
    }
    const result: AcquisitionInputIndex = {};
    for (const [item, sources] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
        const withInputs = [...sources].filter(([, options]) => [...options.values()].some((option) => option.inputs.length));
        if (withInputs.length) result[item] = Object.fromEntries(withInputs.sort(([a], [b]) => a.localeCompare(b))
            .map(([source, options]) => [source, [...options.values()].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))]));
    }
    return result;
}
