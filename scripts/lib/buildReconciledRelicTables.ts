import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { LocalRelicEntry } from "../../src/domain/items/alecaFrameRelicIndex";
import type { CatalogRecordBase } from "../../src/domain/catalog/loadFullCatalog";

/** Produce intact relic tables from the same reconciled routes used by the planner. */
export function buildReconciledRelicTables(routes: AcquisitionRoute[], catalog: Record<string, CatalogRecordBase>): LocalRelicEntry[] {
    const tables = new Map<string, LocalRelicEntry>();
    for (const route of routes) {
        if (route.sourceKind !== "relic" || route.context.refinement !== "intact" || !route.context.baseRelicId
            || route.chance.kind !== "known" || (route.quantityMin !== route.quantityMax)) continue;
        const relic = catalog[route.context.baseRelicId];
        const reward = catalog[route.rewardItemId];
        const match = relic?.displayName.match(/^(Lith|Meso|Neo|Axi)\s+([A-Za-z0-9]+)(?:\s+Relic)?(?:\s+Intact|\s*\(Intact\))?$/i);
        if (!match || !reward) continue;
        const tier = match[1]![0]!.toUpperCase() + match[1]!.slice(1).toLowerCase();
        const relicName = match[2]!.toUpperCase();
        const key = `${tier.toLowerCase()} ${relicName.toLowerCase()}`;
        const table = tables.get(key) ?? { key, tier, relicName, displayName: `${tier} ${relicName} Relic`, baseRelicId: relic.id, rewards: [] };
        const chance = route.chance.value * 100;
        const rarity = chance <= 6 ? "Rare" : chance <= 17 ? "Uncommon" : "Common";
        const quantity = route.quantityMin ?? 1;
        if (!table.rewards.some((entry) => entry.catalogId === reward.id && (entry.quantity ?? 1) === quantity
            && Math.abs(entry.chance - chance) < 0.001)) {
            table.rewards.push({ catalogId: reward.id, itemName: reward.displayName, chance, rarity,
                ...(route.quantityMin !== null && route.quantityMin > 1 ? { quantity: route.quantityMin } : {}) });
        }
        tables.set(key, table);
    }
    return [...tables.values()].map((table) => ({
        ...table, rewards: table.rewards.sort((a, b) => a.catalogId.localeCompare(b.catalogId) || a.chance - b.chance),
    })).sort((a, b) => a.key.localeCompare(b.key));
}
