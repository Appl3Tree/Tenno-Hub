import { getRecordedOwnedStock } from "../catalog/catalogIdentity";
import { getHighestOwnedArcaneRankWithFallback } from "../logic/arcaneInventory";
import { getModRankInventorySnapshot } from "../logic/modInventory";
import type { UserStateV2 } from "../models/userState";
import type { SearchDetailRef } from "../search/searchDetailHash";
import type { TrackerStore } from "../../store/store";

const EMPTY_MOD_RANKS: Record<string, number> = {};
const EMPTY_MOD_RANK_COUNTS: Record<string, Record<string, number>> = {};
const EMPTY_MOD_UNKNOWN_RANK_COUNTS: Record<string, number> = {};
const EMPTY_ARCANE_RANKS: Record<string, Record<string, number>> = {};

export function hasNoOwnedArcane(inventory: UserStateV2["inventory"], id: string): boolean {
    const exactRanks = (inventory.arcaneRankCounts ?? EMPTY_ARCANE_RANKS)[id] ?? EMPTY_MOD_RANKS;
    const unknownCount = Math.max(0, Math.floor(Number(inventory.arcaneUnknownRankCounts?.[id] ?? 0) || 0));
    const recordedCount = inventory.counts[`mods:${id}`] ?? inventory.counts[id];
    const ranks = Object.keys(exactRanks).length > 0 || unknownCount > 0 || recordedCount === 0
        ? exactRanks : (inventory.arcaneRanks ?? EMPTY_ARCANE_RANKS)[id] ?? EMPTY_MOD_RANKS;
    return unknownCount === 0 && getHighestOwnedArcaneRankWithFallback(ranks, Number(recordedCount ?? 0)) === null;
}

export function applyDossierOwnedDelta(
    store: TrackerStore,
    params: { kind: SearchDetailRef["kind"]; id: string; countKey: string; maxRank: number; delta: -1 | 1 },
): void {
    const { kind, id, countKey, maxRank, delta } = params;
    const currentInventory = store.state.inventory;
    const currentCount = getRecordedOwnedStock(countKey, currentInventory) ?? 0;
    const nextCount = Math.max(0, currentCount + delta);
    if (nextCount === currentCount) return;
    if (kind === "mod") {
        const snapshot = getModRankInventorySnapshot(
            id, currentCount, maxRank, (currentInventory.modRanks ?? EMPTY_MOD_RANKS)[id],
            currentInventory.modRankCounts ?? EMPTY_MOD_RANK_COUNTS,
            currentInventory.modUnknownRankCounts ?? EMPTY_MOD_UNKNOWN_RANK_COUNTS,
        );
        const nextRank = delta > 0 && currentCount <= 0 ? maxRank : (snapshot.highestOwnedRank ?? 0);
        store.setModCount(id, nextCount, nextRank);
    } else {
        store.setCount(countKey, nextCount);
    }
}

export function applyDossierMarkArcaneOwned(store: TrackerStore, id: string): void {
    if (!hasNoOwnedArcane(store.state.inventory, id)) return;
    store.setArcaneRankInventory(id, { "0": 1 }, 0);
}
