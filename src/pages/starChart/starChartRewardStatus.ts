import { isAdversaryBlueprintWrapperId } from "../../domain/catalog/adversaryBlueprintWrappers";
import { getCanonicalCatalogId, getCatalogIdentityIds, getRecordedOwnedStock } from "../../domain/catalog/catalogIdentity";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { getEquipmentMasteryScale } from "../../domain/catalog/masteryEquipment";
import { isOverLevelWeapon } from "../../domain/catalog/overLevelWeapons";
import { isNonPlayableCatalogRecord } from "../../domain/catalog/unreleasedCatalogRecords";
import { getGoalCatalogKindForCatalogId, getOwnedCountForCatalogId, type GoalCatalogKind } from "../../domain/goals/catalogGoals";
import { getExactProductionRecipeForBlueprint, getProductionCraftingUses } from "../../domain/items/productionFarmingRecipes";
import { getRelicInventoryIds } from "../../domain/items/relicInventory";
import { isTimedBoosterEffectId } from "../../domain/items/timedBoosterEffects";
import { getHighestOwnedArcaneRankWithFallback } from "../../domain/logic/arcaneInventory";
import type { UserGoalV1 } from "../../domain/models/userState";
import { getSearchDetailRefForCatalogId } from "../../domain/search/catalogDetailRef";
import type { Inventory } from "../../domain/types";

export interface RewardMasteryStateLike {
    mastered?: Readonly<Record<string, boolean>>;
    overLevelMastered?: Readonly<Record<string, boolean>>;
}

export type RewardMasteryTarget =
    | { readonly kind: "direct"; readonly catalogId: CatalogId; readonly name: string; readonly isOverLevel: boolean }
    | { readonly kind: "parent"; readonly catalogId: CatalogId; readonly name: string; readonly isOverLevel: boolean }
    | { readonly kind: "consumable"; readonly catalogId: CatalogId; readonly name: string };

export type RewardStatusFilter = "all" | "needed" | "owned" | "mastered" | "unmastered";

export interface RewardItemStatus {
    readonly kind: GoalCatalogKind;
    readonly ownedCount: number | null;
    readonly isOwned: boolean;
    readonly masteryTarget: RewardMasteryTarget | null;
    readonly isMastered: boolean;
    readonly parentOwnedCount: number | null;
    readonly parentStatus: "mastered" | "owned" | null;
    readonly inGoals: boolean;
}

export const GENERIC_RELIC_TIER_RE = /^(?:lith|meso|neo|axi)(?: relic)?$/i;

const RELIC_REFINEMENT_SUFFIX: Readonly<Record<string, "Bronze" | "Silver" | "Gold" | "Platinum">> = {
    intact: "Bronze",
    exceptional: "Silver",
    flawless: "Gold",
    radiant: "Platinum",
};

export function relicRefinementSuffixFromName(name: string): "Bronze" | "Silver" | "Gold" | "Platinum" {
    const match = /\(\s*(intact|exceptional|flawless|radiant)\s*\)|\b(intact|exceptional|flawless|radiant)\b/i.exec(name);
    const tier = (match?.[1] ?? match?.[2] ?? "").toLowerCase();
    return RELIC_REFINEMENT_SUFFIX[tier] ?? "Bronze";
}

export function resolveRelicCatalogIdForDropName(relicKey: string, dropName: string): CatalogId | null {
    const ids = getRelicInventoryIds(`data:relic/${relicKey.replace(" ", "/")}`);
    if (!ids.length) return null;
    const suffix = relicRefinementSuffixFromName(dropName);
    const matched = ids.find((id) => id.endsWith(suffix)) ?? ids.find((id) => id.endsWith("Bronze")) ?? ids[0];
    if (!matched) return null;
    const canonical = getCanonicalCatalogId(matched) as CatalogId;
    return FULL_CATALOG.recordsById[canonical] ? canonical : null;
}

export function isOwnableRewardId(catalogId: CatalogId | null | undefined): catalogId is CatalogId {
    return Boolean(catalogId)
        && !isNonPlayableCatalogRecord(catalogId as CatalogId)
        && !isAdversaryBlueprintWrapperId(catalogId as CatalogId)
        && !isTimedBoosterEffectId(catalogId as CatalogId);
}

export function isGenericRelicTierPlaceholder(catalogId: CatalogId): boolean {
    const displayName = FULL_CATALOG.recordsById[catalogId]?.displayName ?? "";
    return GENERIC_RELIC_TIER_RE.test(displayName.trim());
}

function stripCatalogPrefix(catalogId: string): string {
    const idx = catalogId.indexOf(":");
    return idx >= 0 ? catalogId.slice(idx + 1) : catalogId;
}

function displayNameForCatalogId(catalogId: string): string {
    return FULL_CATALOG.recordsById[catalogId as CatalogId]?.displayName
        ?? stripCatalogPrefix(catalogId).split("/").at(-1)
        ?? catalogId;
}

export function isCatalogIdMastered(
    catalogId: string,
    mastery: RewardMasteryStateLike | null | undefined,
): boolean {
    if (!mastery) return false;
    const mastered = mastery.mastered;
    const overLevel = mastery.overLevelMastered;
    for (const id of getCatalogIdentityIds(catalogId)) {
        if (mastered?.[id] === true || overLevel?.[id] === true) return true;
        const bare = stripCatalogPrefix(id);
        if (bare !== id && (mastered?.[bare] === true || overLevel?.[bare] === true)) return true;
    }
    return false;
}

export function resolveRewardCatalogKind(catalogId: CatalogId): GoalCatalogKind {
    const detailRef = getSearchDetailRefForCatalogId(catalogId);
    if (detailRef?.kind === "arcane") return "arcane";
    const rec = FULL_CATALOG.recordsById[catalogId];
    if (rec?.categories?.some((category) => category.toLowerCase() === "arcane" || category.toLowerCase() === "arcanes")) {
        return "arcane";
    }
    const raw = (rec?.raw ?? null) as { type?: unknown; category?: unknown; categories?: unknown; data?: { type?: unknown } } | null;
    if (Array.isArray(raw?.categories) && raw.categories.some((category) => {
        const lower = String(category).toLowerCase();
        return lower === "arcane" || lower === "arcanes";
    })) {
        return "arcane";
    }
    const type = String(raw?.type ?? raw?.data?.type ?? "").toLowerCase();
    const category = String(raw?.category ?? "").toLowerCase();
    if (type.includes("arcane") || category === "arcane" || category === "arcanes") return "arcane";
    if (detailRef?.kind === "mod") return "mod";
    return getGoalCatalogKindForCatalogId(catalogId);
}

export function getRecordedRewardStock(catalogId: CatalogId, inventory: Inventory): number | null {
    const kind = resolveRewardCatalogKind(catalogId);
    const bare = stripCatalogPrefix(catalogId);
    if (kind === "arcane") {
        const modsKey = `mods:${bare}`;
        const recordedFlat = getRecordedOwnedStock(modsKey, inventory) ?? getRecordedOwnedStock(catalogId, inventory);
        if (recordedFlat !== null) return recordedFlat;
        const rankCounts = inventory.arcaneRankCounts?.[bare];
        const unknownCount = Math.max(0, Math.floor(Number(inventory.arcaneUnknownRankCounts?.[bare] ?? 0) || 0));
        if (rankCounts || inventory.arcaneUnknownRankCounts?.[bare] !== undefined) {
            const rankTotal = Object.values(rankCounts ?? {}).reduce(
                (sum, value) => sum + Math.max(0, Math.floor(Number(value) || 0)),
                0,
            );
            return rankTotal + unknownCount;
        }
        if (inventory.arcaneRanks?.[bare] !== undefined) {
            return getHighestOwnedArcaneRankWithFallback(inventory.arcaneRanks[bare], 0) !== null ? 1 : 0;
        }
        return null;
    }

    const count = getOwnedCountForCatalogId(catalogId, inventory);
    if (count > 0) return count;
    const flat = getRecordedOwnedStock(catalogId, inventory);
    if (flat !== null) return flat;
    if (kind === "mod") {
        if (inventory.modRankCounts?.[bare] || inventory.modUnknownRankCounts?.[bare] !== undefined || inventory.modRanks?.[bare] !== undefined) {
            return 0;
        }
    }
    return null;
}

const targetCache = new Map<string, RewardMasteryTarget | null>();

function uniqueNextOutputId(catalogId: string): { outputId: CatalogId; viaBlueprint: boolean } | null {
    const exactBp = getExactProductionRecipeForBlueprint(catalogId);
    if (exactBp?.outputItemId) {
        return { outputId: getCanonicalCatalogId(exactBp.outputItemId) as CatalogId, viaBlueprint: true };
    }
    const uses = getProductionCraftingUses(catalogId);
    if (!uses.length) return null;
    const distinctOutputs = new Set<string>();
    for (const use of uses) distinctOutputs.add(getCanonicalCatalogId(use.outputItemId));
    if (distinctOutputs.size !== 1) return null;
    const [only] = distinctOutputs;
    return { outputId: only as CatalogId, viaBlueprint: uses.every((use) => use.kind === "blueprint") };
}

/**
 * Resolves whether a drop is directly masterable, builds into a single unique masterable
 * Warframe/weapon/companion (e.g. Khora Chassis Blueprint -> Khora, Braton Vandal Receiver -> Braton Vandal),
 * or is a single-output consumable blueprint (e.g. Forma Blueprint -> Forma).
 */
export function resolveRewardMasteryTarget(catalogId: CatalogId): RewardMasteryTarget | null {
    const canonical = getCanonicalCatalogId(catalogId) as CatalogId;
    if (targetCache.has(canonical)) return targetCache.get(canonical) ?? null;

    const directPath = stripCatalogPrefix(canonical);
    if (getEquipmentMasteryScale(directPath)) {
        const direct: RewardMasteryTarget = {
            kind: "direct",
            catalogId: canonical,
            name: displayNameForCatalogId(canonical),
            isOverLevel: isOverLevelWeapon(directPath),
        };
        targetCache.set(canonical, direct);
        return direct;
    }

    let current: CatalogId = canonical;
    let firstBlueprintOutput: CatalogId | null = null;
    const visited = new Set<string>([canonical]);

    for (let hop = 0; hop < 2; hop++) {
        const next = uniqueNextOutputId(current);
        if (!next || visited.has(next.outputId)) break;
        visited.add(next.outputId);
        if (hop === 0 && next.viaBlueprint) firstBlueprintOutput = next.outputId;

        const nextPath = stripCatalogPrefix(next.outputId);
        if (getEquipmentMasteryScale(nextPath)) {
            const parent: RewardMasteryTarget = {
                kind: "parent",
                catalogId: next.outputId,
                name: displayNameForCatalogId(next.outputId),
                isOverLevel: isOverLevelWeapon(nextPath),
            };
            targetCache.set(canonical, parent);
            return parent;
        }
        current = next.outputId;
    }

    if (firstBlueprintOutput) {
        const consumable: RewardMasteryTarget = {
            kind: "consumable",
            catalogId: firstBlueprintOutput,
            name: displayNameForCatalogId(firstBlueprintOutput),
        };
        targetCache.set(canonical, consumable);
        return consumable;
    }

    targetCache.set(canonical, null);
    return null;
}

export function canInlineStepRewardCount(status: Pick<RewardItemStatus, "kind">): boolean {
    return status.kind !== "arcane";
}

export function hasRecordedArcaneRankData(
    inventory: Pick<Inventory, "counts" | "arcaneRanks" | "arcaneRankCounts" | "arcaneUnknownRankCounts">,
    rawPath: string,
): boolean {
    const rankCounts = inventory.arcaneRankCounts?.[rawPath];
    if (rankCounts && Object.values(rankCounts).some((count) => Number(count) > 0)) return true;
    const unknownCount = Math.max(0, Math.floor(Number(inventory.arcaneUnknownRankCounts?.[rawPath] ?? 0) || 0));
    if (unknownCount > 0) return true;
    const legacyRanks = inventory.arcaneRanks?.[rawPath];
    if (legacyRanks && Object.values(legacyRanks).some((count) => Number(count) > 0)) return true;
    const flatCount = Math.max(0, Math.floor(Number(inventory.counts?.[`mods:${rawPath}`] ?? inventory.counts?.[rawPath] ?? 0) || 0));
    return flatCount > 0;
}

export function getRewardItemStatus(
    catalogId: CatalogId,
    inventory: Inventory,
    mastery: RewardMasteryStateLike | null | undefined,
    goals: readonly UserGoalV1[],
): RewardItemStatus {
    const canonical = getCanonicalCatalogId(catalogId) as CatalogId;
    const kind = resolveRewardCatalogKind(canonical);
    const ownedCount = getRecordedRewardStock(canonical, inventory);
    const isOwned = (ownedCount ?? 0) > 0;
    const masteryTarget = resolveRewardMasteryTarget(canonical);

    let isMastered = false;
    let parentOwnedCount: number | null = null;
    let parentStatus: "mastered" | "owned" | null = null;

    if (masteryTarget?.kind === "direct") {
        isMastered = isCatalogIdMastered(masteryTarget.catalogId, mastery);
    } else if (masteryTarget?.kind === "parent") {
        const parentMastered = isCatalogIdMastered(masteryTarget.catalogId, mastery);
        parentOwnedCount = getRecordedRewardStock(masteryTarget.catalogId, inventory);
        isMastered = parentMastered;
        parentStatus = parentMastered ? "mastered" : (parentOwnedCount ?? 0) > 0 ? "owned" : null;
    } else if (masteryTarget?.kind === "consumable") {
        parentOwnedCount = getRecordedRewardStock(masteryTarget.catalogId, inventory);
    }

    const inGoals = goals.some((goal) => {
        if (goal.isActive === false) return false;
        const goalCanonical = getCanonicalCatalogId(goal.catalogId);
        return goalCanonical === canonical || (masteryTarget?.kind === "parent" && goalCanonical === masteryTarget.catalogId);
    });

    return { kind, ownedCount, isOwned, masteryTarget, isMastered, parentOwnedCount, parentStatus, inGoals };
}

export function matchesRewardStatusFilter(status: RewardItemStatus | null, filter: RewardStatusFilter): boolean {
    if (filter === "all") return true;
    if (!status) return filter === "needed";
    switch (filter) {
        case "needed":
            return !status.isOwned && !status.isMastered && status.parentStatus !== "owned";
        case "owned":
            return status.isOwned || status.parentStatus === "owned";
        case "mastered":
            return status.isMastered;
        case "unmastered":
            return (status.masteryTarget?.kind === "direct" || status.masteryTarget?.kind === "parent") && !status.isMastered;
    }
}

export interface ActivityDropProgress {
    readonly total: number;
    readonly owned: number;
    readonly masterableTotal: number;
    readonly mastered: number;
}

export function summarizeActivityDropProgress(
    catalogIds: readonly string[],
    inventory: Inventory,
    mastery: RewardMasteryStateLike | null | undefined,
): ActivityDropProgress {
    const uniqueItems = new Set<CatalogId>();
    const masterableTargets = new Set<CatalogId>();
    let owned = 0;

    for (const rawId of catalogIds) {
        const canonical = getCanonicalCatalogId(rawId) as CatalogId;
        if (uniqueItems.has(canonical)) continue;
        if (!isOwnableRewardId(canonical) || isGenericRelicTierPlaceholder(canonical)) continue;
        uniqueItems.add(canonical);
        const count = getRecordedRewardStock(canonical, inventory);
        if ((count ?? 0) > 0) owned++;
        const target = resolveRewardMasteryTarget(canonical);
        if (target && (target.kind === "direct" || target.kind === "parent")) {
            masterableTargets.add(target.catalogId);
        }
    }

    let mastered = 0;
    for (const targetId of masterableTargets) {
        if (isCatalogIdMastered(targetId, mastery)) mastered++;
    }

    return {
        total: uniqueItems.size,
        owned,
        masterableTotal: masterableTargets.size,
        mastered,
    };
}
