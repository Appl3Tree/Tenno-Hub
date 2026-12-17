import { createHash } from "node:crypto";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

/** Check every crosswalk against the pinned recipe export and the published route. */
export function auditMarketBlueprints(routes: readonly AcquisitionRoute[], bytes: Buffer) {
    const recipes = JSON.parse(bytes.toString("utf8")) as Record<string, { creditsCost?: number; excludeFromMarket?: boolean }>;
    const sha = createHash("sha256").update(bytes).digest("hex");
    const matches = routes.filter(r => r.evidence.some(e => e.dataset === "Warframe Public Export: ExportRecipes"));
    let added = 0;
    for (const route of matches) {
        const path = route.rewardItemId.slice("items:".length), recipe = recipes[path];
        const evidence = route.evidence.find(e => e.dataset === "Warframe Public Export: ExportRecipes");
        if (!route.rewardItemId.startsWith("items:") || !recipe?.creditsCost || recipe.excludeFromMarket
            || evidence?.recordPath !== path || evidence.recordKey !== sha || route.sourceId !== "data:market/credits"
            || route.quantityMin !== 1 || route.quantityMax !== 1 || route.chance.kind !== "known" || route.chance.value !== 1
            || route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:credits"
            || route.costs[0]?.amount !== recipe.creditsCost || classifyRouteAvailability(route) !== "permanent")
            throw new Error("Market blueprint crosswalk changed: " + route.rewardItemId);
        if (route.id.startsWith("route:verified-market-blueprint/")) added++;
    }
    if (matches.length !== 187 || added !== 19) throw new Error("Market blueprint coverage changed.");
    return { matched: matches.length - added, added, sourceSha256: sha };
}
