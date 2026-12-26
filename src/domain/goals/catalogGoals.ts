import { getRecordedOwnedStock } from "../catalog/catalogIdentity";
import { getHighestOwnedArcaneRankWithFallback } from "../logic/arcaneInventory";
import type { CatalogId } from "../catalog/loadFullCatalog";
import { FULL_CATALOG } from "../catalog/loadFullCatalog";
import type { UserGoalV1 } from "../models/userState";
import type { Inventory } from "../types";

export type GoalCatalogKind = "item" | "mod" | "arcane";

type InventoryLike = (Partial<Pick<Inventory,
    "counts" | "quantitySources" | "arcaneRanks" | "arcaneRankCounts" | "arcaneUnknownRankCounts"
>> & { hasInventorySnapshot?: boolean }) | null | undefined;

function safeInt(v: unknown, fallback = 0): number {
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.floor(n));
}

export function getGoalCatalogKindForCatalogId(catalogId: CatalogId | string): GoalCatalogKind {
    const rec = FULL_CATALOG.recordsById[String(catalogId) as CatalogId];
    if (String(catalogId).startsWith("mods:")) {
        const raw = (rec?.raw ?? null) as { type?: unknown; data?: { type?: unknown }; category?: unknown } | null;
        const type = String(raw?.type ?? raw?.data?.type ?? "").toLowerCase();
        const category = String(raw?.category ?? "").toLowerCase();
        if (type === "arcane" || category === "arcanes") return "arcane";
        return "mod";
    }
    return "item";
}

export function getGoalCatalogKind(goal: Pick<UserGoalV1, "type" | "catalogId">): GoalCatalogKind {
    if (goal.type === "mod" || goal.type === "arcane") return goal.type;
    return getGoalCatalogKindForCatalogId(goal.catalogId);
}

export function getOwnedCountForCatalogId(catalogId: CatalogId | string, inventory: InventoryLike): number {
    const flatCount = getRecordedOwnedStock(catalogId, inventory) ?? 0;
    if (getGoalCatalogKindForCatalogId(catalogId) !== "arcane") return flatCount;
    const rawPath = catalogId.startsWith("mods:") ? catalogId.slice("mods:".length) : catalogId;
    if (inventory?.counts?.[catalogId] !== undefined) return flatCount;
    const rankCounts = inventory?.arcaneRankCounts?.[rawPath];
    const unknownCount = safeInt(inventory?.arcaneUnknownRankCounts?.[rawPath] ?? 0);
    if (rankCounts || unknownCount) {
        return Object.values(rankCounts ?? {}).reduce((sum, count) => sum + safeInt(count), unknownCount);
    }
    const highestOwnedRank = getHighestOwnedArcaneRankWithFallback(inventory?.arcaneRanks?.[rawPath], flatCount);
    return highestOwnedRank === null ? 0 : 1;
}

export function getOwnedCountForGoal(goal: Pick<UserGoalV1, "catalogId">, inventory: InventoryLike): number {
    return getOwnedCountForCatalogId(goal.catalogId, inventory);
}
