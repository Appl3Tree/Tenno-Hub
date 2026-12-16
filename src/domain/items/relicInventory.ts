import relicInventoryIds from "../../data/_generated/farming-relic-inventory-ids.v1.auto.json";

const idsBySource = relicInventoryIds as Record<string, string[]>;

export function getRelicInventoryIds(sourceId: string): readonly string[] {
    return idsBySource[sourceId] ?? [];
}

/** Count exact inventory identities for a relic across refinement levels. */
export function getOwnedRelicCount(relicKey: string, counts: Record<string, number>): number {
    const [tier, name] = relicKey.trim().toLowerCase().split(/\s+/);
    if (!tier || !name) return 0;
    return getRelicInventoryIds(`data:relic/${tier}/${name}`)
        .reduce((total, id) => total + Math.max(0, Math.floor(Number(counts[id]) || 0)), 0);
}
