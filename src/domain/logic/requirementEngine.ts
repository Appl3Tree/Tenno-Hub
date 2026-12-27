// ===== FILE: src/domain/logic/requirementEngine.ts =====
// src/domain/logic/requirementEngine.ts

import type { CatalogId } from "../catalog/loadFullCatalog";
import { FULL_CATALOG } from "../catalog/loadFullCatalog";
import { getItemRequirements } from "../../catalog/items/itemRequirements";
import {
    countUniqueSources,
    overlapSourceKey,
    groupBySource,
    type OverlapGroup
} from "./overlapEngine";

import type { SourceId } from "../ids/sourceIds";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { getAcquisitionByCatalogId } from "../../catalog/items/itemAcquisition";
import { evaluateSourcePrerequisiteAccess } from "./sourcePrerequisiteAccess";
import type { PrereqId } from "../ids/prereqIds";

import { PROGRESSION_ITEM_IDS } from "../../catalog/items/itemsIndex";
import { SYNDICATE_VENDOR_CATALOG } from "../catalog/syndicates/syndicateVendorCatalog";
import { getSyndicateDisplayName } from "../ids/syndicateIds";
import { getOwnedCountForCatalogId } from "../goals/catalogGoals";
import { getCanonicalCatalogId } from "../catalog/catalogIdentity";
import { isRecordPlannerEligible } from "../catalog/acquisitionEligibility";
import { buildCatalogSharedRequirementPlan, resolveCatalogPendingCrafts } from "./sharedRequirementCatalog";
import { isActionableAcquisitionSource, type RequirementAcquisitionOption, type RequirementStatus, type SharedRequirementPlan } from "./sharedRequirementEngine";
import { canShowFarmingCatalogItem, canShowFarmingSource } from "./farmingPlannerAccess";
import { isEntitySpoilerConcealed } from "./spoilerVisibility";
import { isAdversaryHuntSourceId, isAdversaryWeaponCatalogId } from "../catalog/adversaryBlueprintWrappers";
import type { VaultTrader } from "../../lib/worldStateCache";
import type { AcquisitionAvailability } from "../items/routeAvailabilityClassification";
import type { FarmingAccessibilityMode } from "../../lib/farmingPlannerPreferences";

const PROGRESSION_ITEM_ID_SET = new Set<CatalogId>(PROGRESSION_ITEM_IDS);

function getRecordPlatinumPrice(rec: (typeof FULL_CATALOG.recordsById)[CatalogId]): number | null {
    const raw = rec.raw as { rawLotus?: { storeData?: { PremiumPrice?: unknown }; data?: { PremiumPrice?: unknown } }; data?: { PremiumPrice?: unknown }; marketCost?: unknown } | undefined;
    const rawLotus = raw?.rawLotus ?? null;
    const storeData = rawLotus?.storeData ?? null;
    const data = rawLotus?.data ?? raw?.data ?? null;

    const candidates = [
        storeData?.PremiumPrice,
        data?.PremiumPrice,
        raw?.marketCost,
    ];

    for (const candidate of candidates) {
        const value = Number(candidate ?? 0);
        if (Number.isFinite(value) && value > 0) return value;
    }

    return null;
}

function getPlatinumCost(catalogId: CatalogId): number | null {
    const rec = FULL_CATALOG.recordsById[catalogId];
    if (!rec) return null;
    // Prime items cannot be purchased from the market with platinum.
    const name = (rec.displayName ?? "").toLowerCase();
    if (name.endsWith(" prime") || name.includes(" prime ")) return null;
    return getRecordPlatinumPrice(rec);
}

export type RequirementViewMode = "targeted" | "overlap";

// Controls which syndicate rank-up tiers are included in requirements.
// - "nextOnly": only the immediately next rank-up for each syndicate.
// - "allRemaining": all remaining rank-up tiers up to max rank.
export type SyndicateScopeMode = "nextOnly" | "allRemaining";

export type RequirementSource =
    | {
          type: "syndicate";
          id: string;
          name: string;
          label: string;
          need: number;
      }
    | {
          type: "goal";
          id: string;
          name: string;
          label: string;
          need: number;
      };

export type ItemRequirementLine = {
    key: CatalogId;
    name: string;
    totalNeed: number;
    have: number;
    remaining: number;
    sources: RequirementSource[];
    uniqueSourceCount: number;
    inventoryRecorded?: boolean;
    pending?: number;
    planned?: number;
    remainingToPlan?: number;
    status?: RequirementStatus;
};

export type CurrencyRequirementLine = {
    key: "credits" | "platinum";
    name: string;
    totalNeed: number;
    have: number;
    remaining: number;
    sources: RequirementSource[];
    uniqueSourceCount: number;
};

export type RequirementsPendingFoundryItem = {
    key: CatalogId;
    name: string;
    quantity: number;
};

export type RequirementsResult = {
    itemLines: ItemRequirementLine[];
    currencyLines: CurrencyRequirementLine[];
    stats: {
        actionableItemCount: number;
        overlapItemCount: number;
        totalRemainingItems: number;
        totalRemainingCredits: number;
        totalRemainingPlatinum: number;
    };
    sharedPlan?: SharedRequirementPlan;
    pendingFoundryItems?: RequirementsPendingFoundryItem[];
};

type InventoryLike = {
    credits?: number;
    platinum?: number;
    counts?: Record<string, number>;
    foundryCounts?: Record<string, number>;
    arcaneRanks?: Record<string, Record<string, number>>;
    hasInventorySnapshot?: boolean;
};

type GoalLike = {
    id: string;
    type: string;
    catalogId: string;
    qty: number;
    isActive: boolean;
    priority?: number;
};

function safeInt(v: unknown, fallback: number): number {
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(0, Math.floor(n));
}

/**
 * Looks up a CatalogId by display name using the FULL_CATALOG nameIndex.
 * Prefers "items:" source entries over other sources.
 * Returns null if no match is found.
 */
function lookupCatalogIdByDisplayName(displayName: string): CatalogId | null {
    const key = displayName.trim().toLowerCase();
    const ids = FULL_CATALOG.nameIndex[key];
    if (!ids || ids.length === 0) return null;
    const itemId = ids.find((id) => id.startsWith("items:"));
    return (itemId ?? ids[0]) as CatalogId;
}

/**
 * IMPORTANT: This snapshot is "what you need", not "what is actionable".
 * It must NOT filter based on acquisition knowledge.
 * Actionability is handled by buildFarmingSnapshot().
 */
const REQUIREMENTS_SNAPSHOT_CACHE_MAX = 8;
const requirementsSnapshotCache: Array<{
    syndicates: Array<{ id?: unknown; name?: unknown; rank?: unknown }>;
    goals: GoalLike[];
    completedPrereqs: Record<string, boolean>;
    explicitCompletedPrereqs: Record<string, boolean>;
    inventory: InventoryLike;
    syndicateScope: SyndicateScopeMode;
    accessibilityMode: FarmingAccessibilityMode;
    spoilerProtection: boolean;
    vaultTrader: VaultTrader | null | undefined;
    result: RequirementsResult;
}> = [];

function shallowBoolRecordEqual(a: Record<string, boolean>, b: Record<string, boolean>): boolean {
    if (a === b) return true;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
        if (!Object.prototype.hasOwnProperty.call(b, k) || a[k] !== b[k]) return false;
    }
    return true;
}

export function buildRequirementsSnapshot(args: {
    syndicates: Array<{ id?: unknown; name?: unknown; rank?: unknown }>;
    goals: GoalLike[];
    completedPrereqs: Record<string, boolean>;
    inventory: InventoryLike;
    syndicateScope?: SyndicateScopeMode;
    accessibilityMode?: FarmingAccessibilityMode;
    spoilerProtection?: boolean;
    explicitCompletedPrereqs?: Record<string, boolean>;
    vaultTrader?: VaultTrader | null;
}): RequirementsResult {
    const { syndicates, goals, inventory } = args;
    const scopeKey: SyndicateScopeMode = args.syndicateScope ?? "nextOnly";
    const accessKey: FarmingAccessibilityMode = args.accessibilityMode ?? "accessible-only";
    const spoilerKey = args.spoilerProtection !== false;
    const explicitKey = args.explicitCompletedPrereqs ?? args.completedPrereqs ?? {};
    for (let i = requirementsSnapshotCache.length - 1; i >= 0; i -= 1) {
        const entry = requirementsSnapshotCache[i]!;
        if (
            entry.syndicates === syndicates &&
            entry.goals === goals &&
            entry.inventory === inventory &&
            entry.syndicateScope === scopeKey &&
            entry.accessibilityMode === accessKey &&
            entry.spoilerProtection === spoilerKey &&
            entry.vaultTrader === args.vaultTrader &&
            shallowBoolRecordEqual(entry.completedPrereqs, args.completedPrereqs) &&
            shallowBoolRecordEqual(entry.explicitCompletedPrereqs, explicitKey)
        ) {
            return entry.result;
        }
    }
    const syndicateScope: SyndicateScopeMode = args.syndicateScope ?? "nextOnly";
    const explicitCompletedPrereqs = args.explicitCompletedPrereqs ?? args.completedPrereqs ?? {};
    const spoilerProtection = args.spoilerProtection !== false;
    const plannerGoals = (goals ?? []).filter((goal) =>
        goal && canShowFarmingCatalogItem(goal.catalogId, explicitCompletedPrereqs, spoilerProtection),
    );
    const visiblePendingCrafts = resolveCatalogPendingCrafts({
        inventory,
        completedPrereqs: args.completedPrereqs ?? {},
        explicitCompletedPrereqs,
        spoilerProtection,
    });
    const pendingCountById = new Map<string, number>();
    const pendingFoundryItems: RequirementsPendingFoundryItem[] = [];
    for (const craft of visiblePendingCrafts ?? []) {
        const canonical = getCanonicalCatalogId(craft.itemId);
        pendingCountById.set(canonical, (pendingCountById.get(canonical) ?? 0) + craft.quantity);
    }
    for (const [canonical, quantity] of pendingCountById) {
        const record = FULL_CATALOG.recordsById[canonical as CatalogId];
        if (!record?.displayName || !record.isDisplayable) continue;
        pendingFoundryItems.push({ key: canonical as CatalogId, name: record.displayName, quantity });
    }
    pendingFoundryItems.sort((a, b) => a.name.localeCompare(b.name) || String(a.key).localeCompare(String(b.key)));

    const sharedPlan = buildCatalogSharedRequirementPlan({
        goals: plannerGoals
            .filter((goal) => goal && (goal.type === "item" || goal.type === "mod" || goal.type === "arcane"))
            .map((goal) => ({
                id: goal.id,
                type: goal.type,
                catalogId: String(goal.catalogId),
                qty: goal.qty,
                isActive: goal.isActive,
                ...(typeof goal.priority === "number" ? { priority: goal.priority } : {}),
            })),
        inventory,
        syndicates: Object.fromEntries((args.syndicates ?? []).map(s => [s.id, s])),
        completedPrereqs: args.completedPrereqs ?? {},
        explicitCompletedPrereqs,
        spoilerProtection: args.spoilerProtection,
        accessibilityMode: args.accessibilityMode,
        vaultTrader: args.vaultTrader,
    });

    const itemAgg: Record<
        string,
        {
            key: CatalogId;
            name: string;
            totalNeed: number;
            sources: RequirementSource[];
        }
    > = {};

    const currencyAgg: Record<
        "credits" | "platinum",
        {
            key: "credits" | "platinum";
            name: string;
            totalNeed: number;
            sources: RequirementSource[];
        }
    > = {
        credits: { key: "credits", name: "Credits", totalNeed: 0, sources: [] },
        platinum: { key: "platinum", name: "Platinum", totalNeed: 0, sources: [] }
    };

    function addItemNeed(catalogId: CatalogId, need: number, source: RequirementSource) {
        if (!FULL_CATALOG.recordsById[catalogId]) return;

        const rec = FULL_CATALOG.recordsById[catalogId];
        const name = rec?.displayName || String(catalogId);

        const mapKey = String(catalogId);
        if (!itemAgg[mapKey]) {
            itemAgg[mapKey] = { key: catalogId, name, totalNeed: 0, sources: [] };
        }

        itemAgg[mapKey].totalNeed += need;
        itemAgg[mapKey].sources.push(source);
    }

    function addCurrencyNeed(key: "credits" | "platinum", need: number, source: RequirementSource) {
        currencyAgg[key].totalNeed += need;
        currencyAgg[key].sources.push(source);
    }

    for (const syn of syndicates ?? []) {
        const syndicateId = typeof syn?.id === "string" ? syn.id : "";
        const syndicateName = typeof syn?.name === "string" && syn.name
            ? syn.name
            : syndicateId ? getSyndicateDisplayName(syndicateId) : "Unknown Syndicate";

        // Look up rank-up ladder from vendor catalog instead of relying on syn.nextRankUp
        // (nextRankUp is never populated by the current store/profile import flow).
        const vendorEntry = SYNDICATE_VENDOR_CATALOG.find((v) => v.id === syndicateId);
        if (!vendorEntry || !Array.isArray(vendorEntry.rankUps) || vendorEntry.rankUps.length === 0) continue;

        const currentRank = typeof syn?.rank === "number" ? Math.floor(syn.rank) : 0;

        // Select which rank-up tiers to include based on scope.
        const ranksToProcess = syndicateScope === "allRemaining"
            ? vendorEntry.rankUps.filter((r) => r.rank > currentRank)
            : vendorEntry.rankUps.filter((r) => r.rank === currentRank + 1);

        if (ranksToProcess.length === 0) continue;

        for (const rankUpDef of ranksToProcess) {
            const rankTitle = `→ Rank ${rankUpDef.rank}`;

            for (const cost of rankUpDef.costs) {
                if (cost.kind === "credits") {
                    addCurrencyNeed("credits", cost.amount, {
                        type: "syndicate",
                        id: syndicateId,
                        name: syndicateName,
                        label: rankTitle,
                        need: cost.amount
                    });
                } else if (cost.kind === "item") {
                    const catalogId = lookupCatalogIdByDisplayName(cost.name);
                    if (!catalogId) continue;
                    const need = Math.max(1, safeInt(cost.qty, 0));
                    addItemNeed(catalogId, need, {
                        type: "syndicate",
                        id: syndicateId,
                        name: syndicateName,
                        label: rankTitle,
                        need
                    });
                }
                // Note: "standing", "currency", "other" cost kinds are not item/credit requirements
                // and are intentionally skipped here (standing is tracked separately in the syndicate engine).
            }
        }
    }

    const goalById = new Map(plannerGoals.filter((goal) => goal && goal.isActive !== false).map((goal) => [goal.id, goal]));
    for (const need of sharedPlan.itemNeeds) {
        for (const contribution of need.contributions) {
            const goal = goalById.get(contribution.goalId);
            if (!goal) continue;
            const goalCatalogId = String(goal.catalogId);
            const goalRecord = FULL_CATALOG.recordsById[goalCatalogId as CatalogId];
            const goalName = goalRecord?.displayName ?? goalCatalogId;
            const label = goalCatalogId === need.itemId
                ? goal.type === "arcane"
                    ? "Wanted Arcane"
                    : goal.type === "mod"
                        ? "Wanted Mod"
                        : "Goal"
                : "Goal Component (Expanded)";
            addItemNeed(need.itemId as CatalogId, contribution.quantity, {
                type: "goal",
                id: goal.id,
                name: goalName,
                label,
                need: contribution.quantity,
            });
        }
    }

    for (const g of plannerGoals) {
        if (!g || g.isActive === false || g.type !== "item") continue;
        const cid = String(g.catalogId) as CatalogId;
        const qty = Math.max(1, safeInt(g.qty ?? 1, 1));
        const goalName = FULL_CATALOG.recordsById[cid]?.displayName || cid;
        const platCost = getPlatinumCost(cid);
        if (platCost === null) continue;
        addCurrencyNeed("platinum", platCost * qty, {
            type: "goal",
            id: g.id,
            name: goalName,
            label: "Purchase (Platinum)",
            need: platCost * qty,
        });
    }

    const craftCreditNeed = sharedPlan.currencyNeeds.find((need) => need.currencyId === "currency:credits");
    if (craftCreditNeed && craftCreditNeed.totalDemand > 0) {
        addCurrencyNeed("credits", craftCreditNeed.totalDemand, {
            type: "goal",
            id: "foundry:crafting",
            name: "Foundry crafting",
            label: "Recipe costs",
            need: craftCreditNeed.totalDemand,
        });
    }

    const sharedNeedById = new Map(sharedPlan.itemNeeds.map((need) => [need.itemId, need]));
    const itemLines: ItemRequirementLine[] = Object.values(itemAgg)
        .map((agg) => {
            const canonicalKey = getCanonicalCatalogId(String(agg.key));
            const sharedNeed = sharedNeedById.get(canonicalKey) ?? sharedNeedById.get(String(agg.key));
            const ownedCount = getOwnedCountForCatalogId(agg.key, inventory);
            const sharedOwned = Math.min(sharedNeed?.ownedAllocated ?? 0, ownedCount);
            const externalNeed = Math.max(0, agg.totalNeed - (sharedNeed?.totalDemand ?? 0));
            const externalOwned = Math.min(externalNeed, Math.max(0, ownedCount - sharedOwned));
            const have = sharedOwned + externalOwned;
            const remaining = Math.max(0, agg.totalNeed - have);

            const sharedPending = sharedNeed?.pending ?? 0;
            const totalPending = pendingCountById.get(canonicalKey) ?? 0;
            const externalPending = Math.min(
                Math.max(0, externalNeed - externalOwned),
                Math.max(0, totalPending - sharedPending),
            );
            const pending = sharedPending + externalPending;
            const remainingToPlan = (sharedNeed?.remainingToPlan ?? 0)
                + Math.max(0, externalNeed - externalOwned - externalPending);

            const sources = [...agg.sources];
            sources.sort((a, b) => (b.need ?? 0) - (a.need ?? 0));

            const sourceKeys = sources.map((s) => overlapSourceKey(s.type, s.id, s.label));
            const uniqueSourceCount = countUniqueSources(sourceKeys);

            return {
                key: agg.key,
                name: agg.name,
                totalNeed: agg.totalNeed,
                have,
                remaining,
                sources,
                uniqueSourceCount,
                inventoryRecorded: sharedNeed?.inventoryRecorded ?? Object.prototype.hasOwnProperty.call(inventory?.counts ?? {}, String(agg.key)),
                pending,
                planned: sharedNeed?.planned ?? 0,
                remainingToPlan,
            };
        })
        .filter((l) => l.remaining > 0);

    itemLines.sort((a, b) => {
        if (a.remaining !== b.remaining) return b.remaining - a.remaining;
        return a.name.localeCompare(b.name);
    });

    const currencyLines: CurrencyRequirementLine[] = (["credits", "platinum"] as const)
        .map((k) => {
            const agg = currencyAgg[k];
            const have = k === "credits" ? safeInt(inventory?.credits ?? 0, 0) : safeInt(inventory?.platinum ?? 0, 0);
            const remaining = Math.max(0, agg.totalNeed - have);

            const sources = [...agg.sources];
            sources.sort((a, b) => (b.need ?? 0) - (a.need ?? 0));

            const sourceKeys = sources.map((s) => overlapSourceKey(s.type, s.id, s.label));
            const uniqueSourceCount = countUniqueSources(sourceKeys);

            return {
                key: k,
                name: agg.name,
                totalNeed: agg.totalNeed,
                have,
                remaining,
                sources,
                uniqueSourceCount
            };
        })
        .filter((l) => l.totalNeed > 0);

    const overlapItemCount = itemLines.filter((x) => x.uniqueSourceCount >= 2).length;

    const totalRemainingItems = itemLines.reduce((sum, x) => sum + x.remaining, 0);
    const totalRemainingCredits = currencyLines.find((x) => x.key === "credits")?.remaining ?? 0;
    const totalRemainingPlatinum = currencyLines.find((x) => x.key === "platinum")?.remaining ?? 0;

    const snapshotResult: RequirementsResult = {
        itemLines,
        currencyLines,
        stats: {
            actionableItemCount: itemLines.length,
            overlapItemCount,
            totalRemainingItems,
            totalRemainingCredits,
            totalRemainingPlatinum
        },
        sharedPlan,
        pendingFoundryItems,
    };
    requirementsSnapshotCache.push({
        syndicates,
        goals,
        completedPrereqs: args.completedPrereqs,
        explicitCompletedPrereqs: explicitKey,
        inventory,
        syndicateScope: scopeKey,
        accessibilityMode: accessKey,
        spoilerProtection: spoilerKey,
        vaultTrader: args.vaultTrader,
        result: snapshotResult,
    });
    if (requirementsSnapshotCache.length > REQUIREMENTS_SNAPSHOT_CACHE_MAX) {
        requirementsSnapshotCache.shift();
    }
    return snapshotResult;
}

// ---------------- Farming (acquisition-based) ----------------

export type FarmingItemSource = {
    sourceId: SourceId;
    sourceLabel: string;
    progressionLocked?: boolean;
    missingPrereqs?: string[];
    availability?: AcquisitionAvailability;
};

export type FarmingItemLine = {
    key: CatalogId;
    name: string;
    remaining: number;
    sources: FarmingItemSource[];
    goalIds?: string[];
};

export type FarmingOverlapItem = {
    key: CatalogId;
    name: string;
    remaining: number;
    goalIds?: string[];
    progressionLocked?: boolean;
};

export type FarmingSourceGroup = OverlapGroup<FarmingOverlapItem> & {
    itemCount: number;
    totalRemaining: number;
    accessibleItemCount: number;
    lockedItemCount: number;
    goalCount: number;
};

export type HiddenFarmingItem = {
    key: CatalogId;
    name: string;
    remaining: number;
    reason:
        | "out-of-scope"
        | "unknown-acquisition"
        | "unknown-recipe-acquisition"
        | "internal-record"
        | "missing-prereqs"
        | "unconfirmed-prereqs"
        | "no-accessible-sources";
    missingPrereqs?: PrereqId[];
    blockedBySources?: SourceId[];
    unverifiedSources?: Array<{ sourceId: string; label: string }>;
    goalIds?: string[];
    blockedByRecipeComponents?: Array<{
        catalogId: CatalogId;
        name: string;
        reason:
            | "out-of-scope"
            | "unknown-acquisition"
            | "unknown-recipe-acquisition"
            | "internal-record"
            | "missing-prereqs"
            | "unconfirmed-prereqs"
            | "no-accessible-sources";
    }>;
};

export type FarmingPendingItem = {
    key: CatalogId;
    name: string;
    quantity: number;
};

export type FarmingSnapshot = {
    targeted: FarmingItemLine[];
    overlap: FarmingSourceGroup[];
    adversaryHunts: FarmingItemLine[];
    hidden: HiddenFarmingItem[];
    craftableNow: Array<{ key: CatalogId; name: string; quantity: number; goalId: string }>;
    pending: FarmingPendingItem[];
    stats: {
        actionableItemsWithKnownAcquisition: number;
        hiddenForOutOfScope: number;
        hiddenForUnknownAcquisition: number;
        hiddenForUnknownRecipeAcquisition: number;
        hiddenForMissingPrereqs: number;
        hiddenForNoAccessibleSources: number;
        overlapSourceCount: number;
    };
};

function isInProgressionScope(catalogId: CatalogId): boolean {
    if (!String(catalogId).startsWith("items:")) return false;
    return PROGRESSION_ITEM_ID_SET.has(catalogId);
}

function isDirectGoalFarmScope(catalogId: CatalogId): boolean {
    const raw = String(catalogId);
    if (raw.startsWith("mods:")) return true;
    return isInProgressionScope(catalogId);
}

function canAccessSource(sourceId: SourceId, completedPrereqs: Record<string, boolean>, accessibilityMode: FarmingAccessibilityMode): boolean {
    const sidStr = String(sourceId);


    // "data:*" synthetic sources are allowed by default unless SOURCE_INDEX explicitly gates them.
    if (sidStr.startsWith("data:")) {
        const def = SOURCE_INDEX[sourceId];
        if (!def) return true;

        const access = evaluateSourcePrerequisiteAccess(sourceId, completedPrereqs);
        return access.accessible || (accessibilityMode === "ignore-prerequisites" && access.known);
    }

    // Curated sources: fail-closed if missing from SOURCE_INDEX.
    const def = SOURCE_INDEX[sourceId];
    if (!def) return false;

    const access = evaluateSourcePrerequisiteAccess(sourceId, completedPrereqs);
    return access.accessible || (accessibilityMode === "ignore-prerequisites" && access.known);
}

function getMissingPrereqsForSources(args: {
    sourceIds: SourceId[];
    completedPrereqs: Record<string, boolean>;
}): { missingPrereqs: PrereqId[]; blockedBySources: SourceId[]; hasUncuratedGate: boolean } {
    const { sourceIds, completedPrereqs } = args;

    const missing = new Set<PrereqId>();
    const blockedSources: SourceId[] = [];
    let hasUncuratedGate = false;

    for (const sid of sourceIds) {
        const sidStr = String(sid);


        // Synthetic sources ("data:*") do NOT count as uncurated gates when missing from SOURCE_INDEX.
        // If SOURCE_INDEX defines them, we respect prereqIds.
        if (sidStr.startsWith("data:")) {
            const def = SOURCE_INDEX[sid];
            if (!def) continue;

            const access = evaluateSourcePrerequisiteAccess(sid, completedPrereqs);
            const thisSourceBlocked = !access.accessible;
            access.missingPrereqs.forEach((pr) => missing.add(pr as PrereqId));

            if (thisSourceBlocked) {
                blockedSources.push(sid);
            }

            continue;
        }

        // Curated sources: missing SOURCE_INDEX entry is an uncurated gate.
        const def = SOURCE_INDEX[sid];
        if (!def) {
            hasUncuratedGate = true;
            blockedSources.push(sid);
            continue;
        }

        const access = evaluateSourcePrerequisiteAccess(sid, completedPrereqs);
        const thisSourceBlocked = !access.accessible;
        access.missingPrereqs.forEach((pr) => missing.add(pr as PrereqId));

        if (thisSourceBlocked) {
            blockedSources.push(sid);
        }
    }

    return {
        missingPrereqs: Array.from(missing),
        blockedBySources: blockedSources,
        hasUncuratedGate
    };
}

function getAcquisitionSourcesForCatalogId(catalogId: CatalogId): SourceId[] | null {
    const def = getAcquisitionByCatalogId(catalogId);
    if (!def || !Array.isArray(def.sources) || def.sources.length === 0) return null;
    return def.sources as SourceId[];
}

function isIngredientLikeCatalogItem(catalogId: CatalogId): boolean {
    const cidStr = String(catalogId);

    if (cidStr.includes(":/Lotus/Types/Items/")) return true;

    const rec = FULL_CATALOG.recordsById[catalogId];
    const path = String(rec?.path ?? "");

    if (path.startsWith("/Lotus/Types/Items/")) return true;

    const raw = rec?.raw as { type?: unknown } | undefined;
    const rawType = typeof raw?.type === "string" ? raw.type.toLowerCase() : "";
    if (rawType === "resource") return true;

    return false;
}

function isRecipeCatalogItem(catalogId: CatalogId): boolean {
    const cidStr = String(catalogId);

    if (cidStr.includes(":/Lotus/Types/Recipes/")) return true;

    const rec = FULL_CATALOG.recordsById[catalogId];
    const path = String(rec?.path ?? "");
    return path.startsWith("/Lotus/Types/Recipes/");
}

function isExplicitBlueprintItem2(catalogId: CatalogId, name: string): boolean {
    const cidStr = String(catalogId).toLowerCase();
    const nm = String(name ?? "").toLowerCase();

    if (nm.endsWith(" blueprint")) return true;
    if (cidStr.endsWith("blueprint")) return true;

    return false;
}

function isBlueprintLikeCatalogItem(catalogId: CatalogId, name: string): boolean {
    // IMPORTANT:
    // Do NOT treat all /Lotus/Types/Recipes/* items as blueprints.
    // Many real “part items” live under /Recipes/Weapons/WeaponParts/* and should be acquired (drops/invasions/etc),
    // not classified as “unknown-recipe-acquisition”.
    return isExplicitBlueprintItem2(catalogId, name);
}

type AcquireAnalysis =
    | {
          kind: "ok";
          sources: FarmingItemSource[];
      }
    | {
          kind: "hidden";
          hidden: HiddenFarmingItem;
      };

function analyzeCatalogIdForFarming(args: {
    catalogId: CatalogId;
    name: string;
    remaining: number;
    completedPrereqs: Record<string, boolean>;
    visited: Set<string>;
    depth: number;
    accessibilityMode: FarmingAccessibilityMode;
    spoilerProtection: boolean;
    explicitCompletedPrereqs: Record<string, boolean>;
}): AcquireAnalysis {
    const { catalogId, name, remaining, completedPrereqs, visited, depth, accessibilityMode, spoilerProtection, explicitCompletedPrereqs } = args;

    const BLUEPRINT_UNCLASSIFIED = "data:blueprint/unclassified" as SourceId;

    // Scope gate:
    // - At depth 0 (the items we show to the user as farm targets), enforce progression scope strictly.
    // - At depth > 0, components are handled by ingredient/blueprint guards and recipe expansion.
    if (depth === 0 && !isDirectGoalFarmScope(catalogId)) {
        return {
            kind: "hidden",
            hidden: { key: catalogId, name, remaining, reason: "out-of-scope" }
        };
    }

    if (!canShowFarmingCatalogItem(String(catalogId), explicitCompletedPrereqs, spoilerProtection)) {
        return {
            kind: "hidden",
            hidden: { key: catalogId, name: "Spoiler-protected item", remaining, reason: "unknown-acquisition" },
        };
    }

    if (depth > 0 && isIngredientLikeCatalogItem(catalogId)) {
        return { kind: "ok", sources: [] };
    }

    const visitKey = String(catalogId);
    if (visited.has(visitKey)) {
        return {
            kind: "hidden",
            hidden: { key: catalogId, name, remaining, reason: "unknown-acquisition" }
        };
    }

    if (depth > 25) {
        return {
            kind: "hidden",
            hidden: { key: catalogId, name, remaining, reason: "unknown-acquisition" }
        };
    }

    let directSources = getAcquisitionSourcesForCatalogId(catalogId);

    // Placeholder-only acquisition is actionable ONLY for explicit blueprint items.
    if (directSources && directSources.length > 0) {
        const onlyPlaceholder = directSources.length === 1 && directSources[0] === BLUEPRINT_UNCLASSIFIED;
        if (onlyPlaceholder && !isExplicitBlueprintItem2(catalogId, name)) {
            directSources = null;
        }
    }

    if (directSources && directSources.length > 0) {
        // Placeholder must NEVER short-circuit real sources.
        // If real sources exist, strip the placeholder before any further analysis.
        const realSources = directSources.filter((sid) => sid !== BLUEPRINT_UNCLASSIFIED);

        // If the only source is the placeholder, it is actionable only for explicit blueprint items.
        if (realSources.length === 0) {
            return {
                kind: "ok",
                sources: directSources.map((sid) => ({
                    sourceId: sid,
                    sourceLabel: SOURCE_INDEX[sid]?.label ?? String(sid)
                }))
            };
        }

        const accessible = realSources.flatMap((sid) => {
            const source = SOURCE_INDEX[sid];
            const sourceLabel = source?.label ?? String(sid);
            if (!canShowFarmingSource(String(sid), sourceLabel, explicitCompletedPrereqs, spoilerProtection)) return [];
            if (canAccessSource(sid, completedPrereqs, accessibilityMode)) {
                const access = evaluateSourcePrerequisiteAccess(sid, completedPrereqs);
                return [{
                    sourceId: sid,
                    sourceLabel,
                    ...(access.missingPrereqs.length > 0 ? { progressionLocked: true, missingPrereqs: access.missingPrereqs } : {}),
                }];
            }
            const access = evaluateSourcePrerequisiteAccess(sid, completedPrereqs);
            if (!access.known || accessibilityMode === "accessible-only") return [];
            return [{ sourceId: sid, sourceLabel, progressionLocked: true, missingPrereqs: access.missingPrereqs }];
        });

        if (accessible.length > 0) {
            return { kind: "ok", sources: accessible };
        }

        const comps = getItemRequirements(catalogId);
        if (!Array.isArray(comps) || comps.length === 0) {
            const diag = getMissingPrereqsForSources({ sourceIds: realSources, completedPrereqs });

            const inferredReason: HiddenFarmingItem["reason"] =
                diag.missingPrereqs.length > 0
                    ? "missing-prereqs"
                    : diag.hasUncuratedGate
                        ? "unknown-acquisition"
                        : "no-accessible-sources";

            return {
                kind: "hidden",
                hidden: {
                    key: catalogId,
                    name,
                    remaining,
                    reason: inferredReason,
                    missingPrereqs: diag.missingPrereqs,
                    blockedBySources: diag.blockedBySources
                }
            };
        }
    }

    if (isBlueprintLikeCatalogItem(catalogId, name)) {
        return {
            kind: "hidden",
            hidden: { key: catalogId, name, remaining, reason: "unknown-recipe-acquisition" }
        };
    }

    const recipe = getItemRequirements(catalogId);
    const hasRecipe = Array.isArray(recipe) && recipe.length > 0;

    // Deterministic crafted-output rule (guarded):
    // Only classify as Foundry crafting if we can prove the item has a recipe (ingredients).
    // If it has no recipe and no acquisition, we must not lie by labeling it “crafting”.
    if (hasRecipe && isRecipeCatalogItem(catalogId) && !isExplicitBlueprintItem2(catalogId, name)) {
        return {
            kind: "ok",
            sources: [
                {
                    sourceId: "data:crafting" as SourceId,
                    sourceLabel: "Crafting (Foundry)"
                }
            ]
        };
    }

    if (!hasRecipe) {
        return {
            kind: "hidden",
            hidden: { key: catalogId, name, remaining, reason: "unknown-acquisition" }
        };
    }

    visited.add(visitKey);

    const missingPrereqs = new Set<PrereqId>();
    let anyNoAccessibleSources = false;

    const blockedByRecipeComponents: HiddenFarmingItem["blockedByRecipeComponents"] = [];

    for (const c of recipe) {
        const compId = c.catalogId as CatalogId;
        const compRec = FULL_CATALOG.recordsById[compId];
        const compName = compRec?.displayName ?? String(compId);

        if (isIngredientLikeCatalogItem(compId) || isBlueprintLikeCatalogItem(compId, compName)) {
            continue;
        }

        const r = analyzeCatalogIdForFarming({
            catalogId: compId,
            name: compName,
            remaining: 1,
            completedPrereqs,
            visited,
            depth: depth + 1,
            accessibilityMode,
            spoilerProtection,
            explicitCompletedPrereqs,
        });

        if (r.kind === "ok") continue;

        const reason = r.hidden.reason;

        blockedByRecipeComponents.push({
            catalogId: compId,
            name: compName,
            reason
        });

        if (reason === "missing-prereqs") {
            for (const p of r.hidden.missingPrereqs ?? []) {
                missingPrereqs.add(p);
            }
        } else if (reason === "no-accessible-sources") {
            anyNoAccessibleSources = true;
        }
    }

    visited.delete(visitKey);

    if ((blockedByRecipeComponents ?? []).some((x) => x.reason === "out-of-scope")) {
        return {
            kind: "hidden",
            hidden: {
                key: catalogId,
                name,
                remaining,
                reason: "out-of-scope",
                blockedByRecipeComponents
            }
        };
    }

    if ((blockedByRecipeComponents ?? []).some((x) => x.reason === "unknown-acquisition")) {
        return {
            kind: "hidden",
            hidden: {
                key: catalogId,
                name,
                remaining,
                reason: "unknown-acquisition",
                blockedByRecipeComponents
            }
        };
    }

    if ((blockedByRecipeComponents ?? []).some((x) => x.reason === "unknown-recipe-acquisition")) {
        return {
            kind: "hidden",
            hidden: {
                key: catalogId,
                name,
                remaining,
                reason: "unknown-recipe-acquisition",
                blockedByRecipeComponents
            }
        };
    }

    if (missingPrereqs.size > 0) {
        return {
            kind: "hidden",
            hidden: {
                key: catalogId,
                name,
                remaining,
                reason: "missing-prereqs",
                missingPrereqs: Array.from(missingPrereqs),
                blockedByRecipeComponents
            }
        };
    }

    if (anyNoAccessibleSources) {
        return {
            kind: "hidden",
            hidden: {
                key: catalogId,
                name,
                remaining,
                reason: "no-accessible-sources",
                blockedByRecipeComponents
            }
        };
    }

    return {
        kind: "ok",
        sources: [
            {
                sourceId: "data:crafting" as SourceId,
                sourceLabel: "Crafting (Foundry)"
            }
        ]
    };
}

/**
 * Returns true if a source represents an actual farmable location (mission node,
 * drop table, open-world, etc.) that is meaningful for overlap grouping.
 *
 * Excludes:
 * - Crafting (Foundry) — everyone knows they need to build things; it's not an overlap "spot"
 * - Market / store / vendor / platinum-purchase sources — not farmable in-mission
 */
export function isFarmableOverlapSource(sourceId: string, sourceLabel = ""): boolean {
    const sid = String(sourceId).toLowerCase();
    if (/\bconclave\b/i.test(sourceLabel)) return false;
    if (sid === "data:crafting") return false;
    if (isAdversaryHuntSourceId(sid)) return false;
    if (sid.startsWith("src:market") || sid.startsWith("data:market")) return false;
    if (sid.startsWith("src:store") || sid.startsWith("data:store")) return false;
    if (sid.startsWith("src:vendor") || sid.startsWith("data:vendor")) return false;
    if (sid.startsWith("data:tokens/") || sid.startsWith("data:quest/")) return false;
    if (sid === "data:blueprint/unclassified") return false;
    if (sid.includes("relic") || sid.startsWith("data:relic")) return false;
    return true;
}

/** Alternatives worth checking when access is unknown, including relics and vendors. */
export function isUsefulUnverifiedFarmingSource(sourceId: string, sourceLabel = ""): boolean {
    const sid = sourceId.toLowerCase();
    return !/\bconclave\b/i.test(sourceLabel)
        && !isAdversaryHuntSourceId(sid)
        && !/^(?:data|src):(?:market|store)(?:\/|$)/.test(sid)
        && sid !== "data:blueprint/unclassified" && sid !== "data:crafting";
}

const farmingSnapshotCacheByRequirements = new WeakMap<
    RequirementsResult,
    Array<{
        completedPrereqs: Record<string, boolean>;
        explicitCompletedPrereqs: Record<string, boolean>;
        accessibilityMode: FarmingAccessibilityMode;
        spoilerProtection: boolean;
        result: FarmingSnapshot;
    }>
>();

export function buildFarmingSnapshot(args: {
    requirements: RequirementsResult;
    completedPrereqs: Record<string, boolean>;
    explicitCompletedPrereqs?: Record<string, boolean>;
    accessibilityMode?: FarmingAccessibilityMode;
    spoilerProtection?: boolean;
}): FarmingSnapshot {
    const { requirements, completedPrereqs } = args;
    const accessibilityMode = args.accessibilityMode ?? "accessible-only";
    const spoilerProtection = args.spoilerProtection !== false;
    const explicitCompletedPrereqs = args.explicitCompletedPrereqs ?? completedPrereqs;

    const bucket = farmingSnapshotCacheByRequirements.get(requirements);
    if (bucket) {
        for (const entry of bucket) {
            if (
                entry.accessibilityMode === accessibilityMode &&
                entry.spoilerProtection === spoilerProtection &&
                shallowBoolRecordEqual(entry.completedPrereqs, completedPrereqs) &&
                shallowBoolRecordEqual(entry.explicitCompletedPrereqs, explicitCompletedPrereqs)
            ) {
                return entry.result;
            }
        }
    }

    const targeted: FarmingItemLine[] = [];
    const adversaryHunts: FarmingItemLine[] = [];
    const hidden: HiddenFarmingItem[] = [];
    const craftableNow: FarmingSnapshot["craftableNow"] = [];
    const pending: FarmingSnapshot["pending"] = [];

    if (requirements.sharedPlan) {
        const sharedNeedById = new Map(requirements.sharedPlan.itemNeeds.map((need) => [need.itemId, need]));
        const targetedById = new Map<string, FarmingItemLine>();
        const adversaryHuntsById = new Map<string, FarmingItemLine>();
        const mergeFarmingLine = (map: Map<string, FarmingItemLine>, line: FarmingItemLine) => {
            const existing = map.get(String(line.key));
            if (!existing) {
                map.set(String(line.key), { ...line, sources: line.sources.slice(), goalIds: line.goalIds?.slice() });
                return;
            }
            existing.remaining += line.remaining;
            const sourceIds = new Set(existing.sources.map((source) => source.sourceId));
            for (const source of line.sources) {
                if (!sourceIds.has(source.sourceId)) existing.sources.push(source);
            }
            if (line.goalIds?.length) existing.goalIds = [...new Set([...(existing.goalIds ?? []), ...line.goalIds])].sort();
        };
        const isAdversaryExcludedLine = (line: FarmingItemLine): boolean =>
            isAdversaryWeaponCatalogId(String(line.key))
            || (line.sources.length > 0 && line.sources.every((source) => isAdversaryHuntSourceId(String(source.sourceId))));
        const addTargeted = (line: FarmingItemLine) => {
            if (isAdversaryExcludedLine(line)) {
                mergeFarmingLine(adversaryHuntsById, line);
                return;
            }
            mergeFarmingLine(targetedById, line);
        };

        for (const need of requirements.sharedPlan.acquisitionNeeds) {
            const sources = need.sources
                .filter(source => isActionableAcquisitionSource(source, accessibilityMode === "ignore-prerequisites"))
                .map((source) => ({
                    sourceId: source.sourceId as SourceId,
                    sourceLabel: source.label,
                    availability: source.availability,
                    ...(source.state === "progression-locked" ? { progressionLocked: true, missingPrereqs: source.missingPrereqs } : {}),
                }));
            if (sources.length === 0) continue;
            addTargeted({
                key: need.itemId as CatalogId,
                name: need.name,
                remaining: need.quantity,
                sources,
                goalIds: need.goalIds,
            });
        }

        const hiddenByItemId = new Map<string, HiddenFarmingItem>();
        const lockedSourcesByItemId = new Map<string, { name: string; sources: RequirementAcquisitionOption[] }>();
        const addHidden = (item: HiddenFarmingItem) => {
            const key = String(item.key);
            const existing = hiddenByItemId.get(key);
            if (!existing) {
                hiddenByItemId.set(key, {
                    ...item,
                    missingPrereqs: item.missingPrereqs?.slice(),
                    blockedBySources: item.blockedBySources?.slice(),
                });
                return;
            }
            existing.remaining += item.remaining;
            if (item.reason === "missing-prereqs") existing.reason = item.reason;
            existing.missingPrereqs = [...new Set([...(existing.missingPrereqs ?? []), ...(item.missingPrereqs ?? [])])].sort() as PrereqId[];
            existing.blockedBySources = [...new Set([...(existing.blockedBySources ?? []), ...(item.blockedBySources ?? [])])];
            existing.goalIds = [...new Set([...(existing.goalIds ?? []), ...(item.goalIds ?? [])])].sort();
            existing.unverifiedSources = [...new Map([...(existing.unverifiedSources ?? []), ...(item.unverifiedSources ?? [])]
                .map((source) => [source.sourceId, source])).values()];
        };
        const walkPlanNode = (node: SharedRequirementPlan["goals"][number]["root"], goalId: string): void => {
            if (node.remainingToPlan > 0 && node.action === "blocked") {
                const lockedSources = node.sources.filter((source) =>
                    source.state === "progression-locked" && canShowFarmingSource(source.sourceId, source.label, explicitCompletedPrereqs, spoilerProtection),
                );
                if (accessibilityMode === "prioritize-accessible" && node.status === "progression-locked" && lockedSources.length > 0) {
                    const existing = lockedSourcesByItemId.get(node.itemId) ?? { name: node.name, sources: [] };
                    const seen = new Set(existing.sources.map((source) => source.sourceId));
                    for (const source of lockedSources) if (!seen.has(source.sourceId)) existing.sources.push(source);
                    lockedSourcesByItemId.set(node.itemId, existing);
                    for (const child of node.children) walkPlanNode(child, goalId);
                    return;
                }
                const unconfirmedSources = node.sources.filter((source) => source.state === "unknown" && source.unconfirmedPrereqs?.length);
                const hasUnconfirmedProgress = node.status === "acquisition-unknown" && unconfirmedSources.length > 0
                    && node.sources.every((source) => source.state === "unavailable" || (source.state === "unknown" && source.unconfirmedPrereqs?.length));
                const reason: HiddenFarmingItem["reason"] = hasUnconfirmedProgress ? "unconfirmed-prereqs" : node.status === "internal"
                    ? "internal-record"
                    : node.status === "progression-locked"
                    ? "missing-prereqs"
                    : node.status === "unavailable"
                        ? "no-accessible-sources"
                        : "unknown-acquisition";
                const hiddenItem: HiddenFarmingItem = {
                    key: node.itemId as CatalogId,
                    name: node.name,
                    remaining: node.remainingToPlan,
                    reason,
                    ...(reason === "missing-prereqs" ? { missingPrereqs: node.missingPrereqs as PrereqId[] } : {}),
                    ...(reason === "unconfirmed-prereqs" ? { missingPrereqs: (unconfirmedSources[0]?.unconfirmedPrereqs ?? []) as PrereqId[] } : {}),
                    blockedBySources: node.sources.map((source) => source.sourceId as SourceId),
                    goalIds: [goalId],
                    unverifiedSources: node.sources.filter((source) => source.state === "unknown" && !source.unconfirmedPrereqs?.length)
                        .map(({ sourceId, label }) => ({ sourceId, label })),
                };
                addHidden(hiddenItem);
            }
            for (const child of node.children) walkPlanNode(child, goalId);
        };

        for (const goal of requirements.sharedPlan.goals) {
            if (goal.status === "craftable-now" && goal.root.action === "craft" && goal.root.planned > 0) {
                craftableNow.push({ key: goal.itemId as CatalogId, name: goal.root.name, quantity: goal.root.planned, goalId: goal.goalId });
            }
            walkPlanNode(goal.root, goal.goalId);
        }

        for (const [itemId, locked] of lockedSourcesByItemId) {
            const itemNeed = sharedNeedById.get(itemId);
            const quantity = itemNeed?.remainingToPlan ?? 0;
            if (quantity <= 0) continue;
            addTargeted({
                key: itemId as CatalogId,
                name: locked.name,
                remaining: quantity,
                sources: locked.sources.map((source) => ({
                    sourceId: source.sourceId as SourceId,
                    sourceLabel: source.label,
                    availability: source.availability,
                    progressionLocked: true,
                    ...(source.missingPrereqs?.length ? { missingPrereqs: source.missingPrereqs } : {}),
                })),
                goalIds: itemNeed?.goalIds,
            });
        }

        // Syndicate rank-up demands live beside goal requirements. The shared plan
        // allocates inventory for goal recipes, so add only the still-uncovered
        // vendor demand here and never subtract the same owned stock twice.
        for (const line of requirements.itemLines) {
            const sharedNeed = sharedNeedById.get(String(line.key));
            const sharedRemaining = sharedNeed?.remainingToPlan ?? 0;
            const externalRemaining = Math.max(0, (line.remainingToPlan ?? line.remaining) - sharedRemaining);
            if (externalRemaining <= 0) continue;
            const analysis = analyzeCatalogIdForFarming({
                catalogId: line.key,
                name: line.name,
                remaining: externalRemaining,
                completedPrereqs,
                visited: new Set<string>(),
                depth: 0,
                accessibilityMode,
                spoilerProtection,
                explicitCompletedPrereqs,
            });
            if (analysis.kind === "ok") {
                addTargeted({ key: line.key, name: line.name, remaining: externalRemaining, sources: analysis.sources });
            } else {
                addHidden({ ...analysis.hidden, remaining: externalRemaining });
            }
        }

        targeted.push(...targetedById.values());
        adversaryHunts.push(...adversaryHuntsById.values());
        hidden.push(...hiddenByItemId.values());
    } else {
        for (const line of requirements.itemLines) {
            const analysis = analyzeCatalogIdForFarming({
                catalogId: line.key,
                name: line.name,
                remaining: line.remaining,
                completedPrereqs,
                visited: new Set<string>(),
                depth: 0,
                accessibilityMode,
                spoilerProtection,
                explicitCompletedPrereqs,
            });

            if (analysis.kind === "ok") {
                const isExcluded = isAdversaryWeaponCatalogId(String(line.key))
                    || (analysis.sources.length > 0 && analysis.sources.every((source) => isAdversaryHuntSourceId(String(source.sourceId))));
                const targetList = isExcluded ? adversaryHunts : targeted;
                targetList.push({
                    key: line.key,
                    name: line.name,
                    remaining: line.remaining,
                    sources: analysis.sources
                });
            } else {
                hidden.push(analysis.hidden);
            }
        }
    }

    const isVisiblePendingItem = (catalogId: string): boolean => {
        const canonical = getCanonicalCatalogId(catalogId);
        if (!isRecordPlannerEligible(catalogId) || !isRecordPlannerEligible(canonical)) return false;
        if (!canShowFarmingCatalogItem(catalogId, explicitCompletedPrereqs, spoilerProtection)) return false;
        if (canonical !== catalogId && !canShowFarmingCatalogItem(canonical, explicitCompletedPrereqs, spoilerProtection)) return false;
        if (isEntitySpoilerConcealed({
            catalogId: canonical,
            spoilerProtection,
            completedPrereqs: explicitCompletedPrereqs,
        })) return false;
        return true;
    };
    if (requirements.pendingFoundryItems) {
        const seenPending = new Set<string>();
        for (const entry of requirements.pendingFoundryItems) {
            const canonical = getCanonicalCatalogId(String(entry.key));
            if (seenPending.has(canonical) || entry.quantity <= 0 || !isVisiblePendingItem(canonical)) continue;
            const record = FULL_CATALOG.recordsById[canonical as CatalogId];
            if (!record?.displayName || !record.isDisplayable) continue;
            seenPending.add(canonical);
            pending.push({
                key: canonical as CatalogId,
                name: record.displayName,
                quantity: entry.quantity,
            });
        }
    } else if (requirements.sharedPlan) {
        const pendingByItemId = new Map<string, FarmingPendingItem>();
        for (const need of requirements.sharedPlan.itemNeeds) {
            if (need.pending <= 0) continue;
            const canonical = getCanonicalCatalogId(need.itemId);
            if (!isVisiblePendingItem(canonical)) continue;
            const record = FULL_CATALOG.recordsById[canonical as CatalogId];
            const name = record?.displayName ?? need.name;
            const existing = pendingByItemId.get(canonical);
            if (existing) {
                existing.quantity += need.pending;
            } else {
                pendingByItemId.set(canonical, {
                    key: canonical as CatalogId,
                    name,
                    quantity: need.pending,
                });
            }
        }
        pending.push(...pendingByItemId.values());
    }
    pending.sort((a, b) => a.name.localeCompare(b.name) || String(a.key).localeCompare(String(b.key)));

    targeted.sort((a, b) => {
        if (a.remaining !== b.remaining) return b.remaining - a.remaining;
        return a.name.localeCompare(b.name);
    });

    adversaryHunts.sort((a, b) => {
        if (a.remaining !== b.remaining) return b.remaining - a.remaining;
        return a.name.localeCompare(b.name);
    });

    hidden.sort((a, b) => {
        if (a.reason !== b.reason) return a.reason.localeCompare(b.reason);
        if (a.remaining !== b.remaining) return b.remaining - a.remaining;
        return a.name.localeCompare(b.name);
    });

    const overlapInputs: Array<{ sourceId: string; sourceLabel: string; item: FarmingOverlapItem }> = [];

    for (const l of targeted) {
        for (const s of l.sources) {
            if (!s?.sourceId) continue;
            // Only include actual farmable locations in overlap groupings.
            // Crafting, market, vendor sources are excluded — they aren't mission "spots" worth grouping.
            if (!isFarmableOverlapSource(String(s.sourceId), s.sourceLabel)) continue;
            overlapInputs.push({
                sourceId: String(s.sourceId),
                sourceLabel: s.sourceLabel,
                item: { key: l.key, name: l.name, remaining: l.remaining, goalIds: l.goalIds, progressionLocked: s.progressionLocked === true }
            });
        }
    }

    const rawGroups = groupBySource({ items: overlapInputs });

    const overlap: FarmingSourceGroup[] = rawGroups
        .map((g) => {
            const uniq = new Map<string, FarmingOverlapItem>();
            for (const it of g.items) {
                uniq.set(String(it.key), it);
            }

            const items = Array.from(uniq.values());
            items.sort((a, b) => {
                if (a.remaining !== b.remaining) return b.remaining - a.remaining;
                return a.name.localeCompare(b.name);
            });

            const goalIds = new Set(items.flatMap((item) => item.goalIds ?? []));
            const accessibleItemCount = items.filter((item) => !item.progressionLocked).length;
            const lockedItemCount = items.filter((item) => item.progressionLocked).length;

            return {
                sourceId: g.sourceId,
                sourceLabel: g.sourceLabel,
                items,
                itemCount: items.length,
                accessibleItemCount,
                lockedItemCount,
                goalCount: goalIds.size,
                totalRemaining: items.reduce((sum, x) => sum + Math.max(0, Math.floor(x.remaining ?? 0)), 0)
            };
        })
        .sort((a, b) => {
            if (a.accessibleItemCount !== b.accessibleItemCount) return b.accessibleItemCount - a.accessibleItemCount;
            if (a.goalCount !== b.goalCount) return b.goalCount - a.goalCount;
            if (a.itemCount !== b.itemCount) return b.itemCount - a.itemCount;
            if (a.totalRemaining !== b.totalRemaining) return b.totalRemaining - a.totalRemaining;
            return a.sourceLabel.localeCompare(b.sourceLabel);
        });

    const hiddenForOutOfScope = hidden.filter((h) => h.reason === "out-of-scope").length;
    const hiddenForUnknownAcquisition = hidden.filter((h) => h.reason === "unknown-acquisition").length;
    const hiddenForUnknownRecipeAcquisition = hidden.filter((h) => h.reason === "unknown-recipe-acquisition").length;
    const hiddenForMissingPrereqs = hidden.filter((h) => h.reason === "missing-prereqs").length;
    const hiddenForNoAccessibleSources = hidden.filter((h) => h.reason === "no-accessible-sources").length;

    const farmingResult: FarmingSnapshot = {
        targeted,
        overlap,
        adversaryHunts,
        hidden,
        craftableNow,
        pending,
        stats: {
            actionableItemsWithKnownAcquisition: targeted.length,
            hiddenForOutOfScope,
            hiddenForUnknownAcquisition,
            hiddenForUnknownRecipeAcquisition,
            hiddenForMissingPrereqs,
            hiddenForNoAccessibleSources,
            overlapSourceCount: overlap.length
        }
    };
    const nextBucket = bucket ?? [];
    nextBucket.push({
        completedPrereqs,
        explicitCompletedPrereqs,
        accessibilityMode,
        spoilerProtection,
        result: farmingResult,
    });
    if (nextBucket.length > 6) nextBucket.shift();
    farmingSnapshotCacheByRequirements.set(requirements, nextBucket);
    return farmingResult;
}
