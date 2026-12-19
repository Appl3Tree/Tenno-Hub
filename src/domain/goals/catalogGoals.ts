import { LITH_G12_PAIRS, canonicalLithG12Id } from "../items/lithG12Identity";
import { getCatalogIdentityIds } from "../catalog/catalogIdentity";
import { getHighestOwnedArcaneRankWithFallback } from "../logic/arcaneInventory";
import type { CatalogId } from "../catalog/loadFullCatalog";
import { FULL_CATALOG } from "../catalog/loadFullCatalog";
import type { UserGoalV1 } from "../models/userState";

export type GoalCatalogKind = "item" | "mod" | "arcane";

type InventoryLike = {
    counts?: Record<string, number>;
    arcaneRanks?: Record<string, Record<string, number>>;
    arcaneRankCounts?: Record<string, Record<string, number>>;
    arcaneUnknownRankCounts?: Record<string, number>;
} | null | undefined;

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
    const key = String(catalogId);
    const relicCanonical = canonicalLithG12Id(key) ?? key;
    const relicPair = LITH_G12_PAIRS.find(pair => pair.primary === relicCanonical);
    const flatCount = relicPair
        ? safeInt(inventory?.counts?.[relicPair.primary] ?? 0, 0) + safeInt(inventory?.counts?.[relicPair.alternate] ?? 0, 0)
        : Math.max(...getCatalogIdentityIds(key).map(id => safeInt(inventory?.counts?.[id] ?? 0, 0)));

    if (getGoalCatalogKindForCatalogId(key) !== "arcane") return flatCount;
    const rawPath = key.startsWith("mods:") ? key.slice("mods:".length) : key;
    if (inventory?.counts?.[key] !== undefined) return flatCount;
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
