import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { AcquisitionInputOption } from "../../src/domain/logic/sharedRequirementEngine";
import { canonicalizeVendorSourceId } from "../../src/domain/syndicates/vendorSourceCanonical";

type IndexedAcquisitionInput = AcquisitionInputOption & { creditCost?: number };
export type AcquisitionInputIndex = Record<string, Record<string, IndexedAcquisitionInput[]>>;

const ITEM_COST = /^(items|mods|modsets|rivens):/;

function hasPinnedVendorPrice(route: AcquisitionRoute): boolean {
    return route.sourceKind === "vendor" && route.evidence.some((entry) =>
        entry.source === "warframe-wiki" && entry.confidence === "verified" && entry.sourceRevision &&
        entry.locator?.startsWith("Module:Vendors/data#Vendors["),
    );
}

function vendorBasketKey(route: AcquisitionRoute, currencies: Iterable<string>): string {
    return JSON.stringify([
        route.rewardItemId, canonicalizeVendorSourceId(route.sourceId), route.quantityMin, route.quantityMax,
        route.context.variant, route.context.availabilityWindow, [...currencies].sort(),
    ]);
}

/** Keep planner item inputs separate from Credit co-costs used by the dossier. */
export function buildAcquisitionInputIndex(routes: AcquisitionRoute[]): AcquisitionInputIndex {
    const pinnedPrices = new Set<string>();
    for (const route of routes) {
        if (!hasPinnedVendorPrice(route) || route.costs.length === 0 || route.inputs.length > 0) continue;
        const currencies = route.costs.map((cost) => cost.currencyId);
        if (currencies.every((id): id is string => id !== null && ITEM_COST.test(id))) {
            pinnedPrices.add(vendorBasketKey(route, currencies));
        }
    }

    const groups = new Map<string, Map<string, Map<string, IndexedAcquisitionInput>>>();
    for (const route of routes) {
        // Relic inputs are interned by source in the relic inventory index.
        if (route.sourceKind === "relic" || route.sourceKind === "crafting" || route.sourceKind === "unknown") continue;
        const inputs = new Map<string, number>();
        for (const input of route.inputs) inputs.set(input.itemId, (inputs.get(input.itemId) ?? 0) + input.count);
        // A conflicting prose quote is not a second purchase when the pinned table
        // lists the same exact vendor, reward and currency basket.
        if (route.sourceKind === "vendor" && route.inputs.length > 0 && route.costs.length === 0 &&
            route.evidence.some((entry) => entry.source === "warframe-wiki" && entry.locator?.endsWith("#Acquisition")) &&
            pinnedPrices.has(vendorBasketKey(route, inputs.keys())) && !hasPinnedVendorPrice(route)) continue;

        let creditCost = 0;
        for (const cost of route.costs) {
            if (!cost.currencyId || !cost.amount || !Number.isInteger(cost.amount)) continue;
            if (ITEM_COST.test(cost.currencyId)) inputs.set(cost.currencyId, (inputs.get(cost.currencyId) ?? 0) + cost.amount);
            else if (route.sourceKind === "vendor" && cost.currencyId === "currency:credits") creditCost += cost.amount;
        }
        const option: IndexedAcquisitionInput = {
            outputQuantity: route.quantityMin === route.quantityMax ? route.quantityMin : null,
            inputs: [...inputs].sort(([a], [b]) => a.localeCompare(b)).map(([itemId, count]) => ({ itemId, count })),
            ...(inputs.size > 0 && creditCost > 0 ? { creditCost } : {}),
        };
        const sources = groups.get(route.rewardItemId) ?? new Map<string, Map<string, IndexedAcquisitionInput>>();
        const options = sources.get(route.sourceId) ?? new Map<string, IndexedAcquisitionInput>();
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
