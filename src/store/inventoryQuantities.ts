import type { Inventory } from "../domain/types";

export function markQuantitySource(inventory: Inventory, key: string, source: "profile" | "alecaframe" | "manual"): void {
    inventory.quantitySources ??= {};
    inventory.quantitySources[key] = source;
}

function isArcaneKey(inventory: Inventory, key: string, path: string): boolean {
    return key.startsWith("mods:/Lotus/Upgrades/CosmeticEnhancers/") ||
        inventory.arcaneRanks?.[path] !== undefined ||
        inventory.arcaneRankCounts?.[path] !== undefined ||
        inventory.arcaneUnknownRankCounts?.[path] !== undefined;
}

function clearRankDistribution(inventory: Inventory, key: string, count: number): void {
    if (!key.startsWith("mods:")) return;
    const path = key.slice(5);
    const arcane = isArcaneKey(inventory, key, path);
    if (arcane) {
        delete inventory.arcaneRanks?.[path];
        delete inventory.arcaneRankCounts?.[path];
        inventory.arcaneUnknownRankCounts ??= {};
        if (count) inventory.arcaneUnknownRankCounts[path] = count;
        else delete inventory.arcaneUnknownRankCounts[path];
    } else {
        delete inventory.modRanks?.[path];
        delete inventory.modRankCounts?.[path];
        inventory.modUnknownRankCounts ??= {};
        if (count) inventory.modUnknownRankCounts[path] = count;
        else delete inventory.modUnknownRankCounts[path];
    }
}

/** A partial pack must not leave old rank distributions attached to new totals. */
export function reconcilePackedRanks(inventory: Inventory, incoming: Partial<Inventory>): void {
    for (const [key, total] of Object.entries(incoming.counts ?? {})) {
        if (!key.startsWith("mods:") || !Number.isSafeInteger(total) || total < 0) continue;
        const path = key.slice(5), arcane = isArcaneKey(inventory, key, path)
            || incoming.arcaneRanks?.[path] !== undefined
            || incoming.arcaneRankCounts?.[path] !== undefined
            || incoming.arcaneUnknownRankCounts?.[path] !== undefined;
        const exact = (arcane ? incoming.arcaneRankCounts : incoming.modRankCounts)?.[path];
        const unknown = (arcane ? incoming.arcaneUnknownRankCounts : incoming.modUnknownRankCounts)?.[path] ?? 0;
        const ranks: Record<string, number> = {};
        for (const [rank, count] of Object.entries(exact ?? {})) {
            if (Number.isSafeInteger(Number(rank)) && Number(rank) >= 0 && Number.isSafeInteger(count) && count > 0) ranks[rank] = count;
        }
        // Older packs may only record the highest rank. That proves one copy.
        if (!exact && total > 0) {
            const legacy = arcane ? Math.max(-1, ...Object.entries(incoming.arcaneRanks?.[path] ?? {})
                .filter(([, count]) => count > 0).map(([rank]) => Number(rank))) : incoming.modRanks?.[path];
            if (legacy !== undefined && Number.isSafeInteger(legacy) && legacy >= 0) ranks[String(legacy)] = 1;
        }
        const represented = Object.values(ranks).reduce((sum, count) => sum + count, 0);
        if (!Number.isSafeInteger(unknown) || unknown < 0 || represented + unknown > total) {
            clearRankDistribution(inventory, key, total);
            if (arcane) {
                inventory.arcaneRankCounts ??= {};
                inventory.arcaneRankCounts[path] = {};
            } else {
                inventory.modRankCounts ??= {};
                inventory.modRankCounts[path] = {};
            }
            continue;
        }
        clearRankDistribution(inventory, key, total);
        const remaining = total - represented;
        if (arcane) {
            inventory.arcaneRankCounts ??= {};
            inventory.arcaneRankCounts[path] = ranks;
            if (remaining) inventory.arcaneUnknownRankCounts![path] = remaining;
            const highest = Math.max(-1, ...Object.keys(ranks).map(Number));
            if (highest >= 0) { inventory.arcaneRanks ??= {}; inventory.arcaneRanks[path] = { [String(highest)]: 1 }; }
        } else {
            inventory.modRankCounts ??= {};
            inventory.modRankCounts[path] = ranks;
            if (remaining) inventory.modUnknownRankCounts![path] = remaining;
            const highest = Math.max(-1, ...Object.keys(ranks).map(Number));
            if (highest >= 0) { inventory.modRanks ??= {}; inventory.modRanks[path] = highest; }
        }
    }
}

export function setManualQuantity(inventory: Inventory, key: string, count: number): void {
    if (!Number.isSafeInteger(count) || count < 0) return;
    if (inventory.counts[key] !== count) clearRankDistribution(inventory, key, count);
    inventory.counts[key] = count;
    markQuantitySource(inventory, key, "manual");
}

/** Profile counts can replace their own earlier values, never reviewed or legacy quantities. */
export function applyProfileQuantities(inventory: Inventory, counts: Record<string, number> | undefined): void {
    for (const [key, count] of Object.entries(counts ?? {})) {
        if (!Number.isSafeInteger(count) || count < 0) continue;
        const source = inventory.quantitySources?.[key];
        if (source !== "profile" && Object.hasOwn(inventory.counts, key)) continue;
        if (source && source !== "profile") continue;
        inventory.counts[key] = count;
        markQuantitySource(inventory, key, "profile");
        // The profile reports a total without ranks. Never retain stale ranked copies.
        clearRankDistribution(inventory, key, count);
    }
}
