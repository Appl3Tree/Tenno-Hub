import type { AcquisitionRoute, CanonicalFarmingItem } from "./normalizedFarmingData";

export type LocalRelicReward = { catalogId: string; itemName: string; chance: number; quantity?: number; rarity: "Common" | "Uncommon" | "Rare" };
export type LocalRelicEntry = {
    key: string;
    tier: string;
    relicName: string;
    displayName: string;
    baseRelicId: string;
    rewards: LocalRelicReward[];
};

const STANDARD_RELIC = /^(Lith|Meso|Neo|Axi)\s+([A-Za-z0-9]+)(?:\s+Relic)?(?:\s+Intact|\s*\(Intact\))?$/i;

/** Build only exact, intact standard relic tables. Other refinements stay in the route index. */
export function buildLocalRelicIndex(items: CanonicalFarmingItem[], routes: AcquisitionRoute[]): LocalRelicEntry[] {
    const itemsById = new Map(items.map((item) => [item.catalogId, item]));
    const entries = new Map<string, LocalRelicEntry>();
    const ambiguous = new Set<string>();
    for (const route of routes) {
        if (route.sourceKind !== "relic" || route.context.refinement !== "intact" || !route.context.baseRelicId
            || !route.evidence.some((row) => row.dataset === "json/Relics.json" && row.field?.startsWith("rewards["))) continue;
        const relic = itemsById.get(route.context.baseRelicId);
        const reward = itemsById.get(route.rewardItemId);
        const match = relic?.displayName?.match(STANDARD_RELIC) ?? route.context.variant?.match(STANDARD_RELIC);
        const singleSlot = (route.quantityMin === null && route.quantityMax === null)
            || (route.quantityMin === 1 && route.quantityMax === 1);
        if (!relic || !reward?.displayName || !match || route.chance.kind !== "known" || !singleSlot) continue;
        const tier = match[1]![0]!.toUpperCase() + match[1]!.slice(1).toLowerCase();
        const relicName = match[2]!.toUpperCase();
        const key = `${tier.toLowerCase()} ${relicName.toLowerCase()}`;
        const entry = entries.get(key) ?? { key, tier, relicName, displayName: `${tier} ${relicName} Relic`, baseRelicId: relic.catalogId, rewards: [] };
        if (entry.baseRelicId !== relic.catalogId) { ambiguous.add(key); continue; }
        const chance = route.chance.value * 100;
        const rarity = chance <= 6 ? "Rare" : chance <= 17 ? "Uncommon" : "Common";
        const existing = entry.rewards.find((row) => row.catalogId === reward.catalogId);
        if (existing && Math.abs(existing.chance - chance) > 0.001) { ambiguous.add(key); continue; }
        if (!existing) entry.rewards.push({ catalogId: reward.catalogId, itemName: reward.displayName, chance, rarity });
        entries.set(key, entry);
    }
    return [...entries.values()]
        .filter((entry) => !ambiguous.has(entry.key))
        .map((entry) => ({ ...entry, rewards: entry.rewards.sort((a, b) => a.catalogId.localeCompare(b.catalogId)) }))
        .sort((a, b) => a.key.localeCompare(b.key));
}
