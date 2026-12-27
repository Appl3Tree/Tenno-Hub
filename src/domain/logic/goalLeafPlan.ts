import { getCanonicalCatalogId } from "../catalog/catalogIdentity";
import type { CatalogId } from "../catalog/loadFullCatalog";
import { getOwnedCountForCatalogId } from "../goals/catalogGoals";
import type { GoalType } from "../models/userState";
import type { ItemRequirementLine } from "./requirementEngine";
import { canShowFarmingCatalogItem } from "./farmingPlannerAccess";
import { getWfcdRequirementRecipes, type SharedCatalogGoal, type SharedCatalogInventory } from "./sharedRequirementCatalog";
import type { RequirementPlanNode, SharedRequirementPlan } from "./sharedRequirementEngine";

type CatalogGoalInput = Omit<SharedCatalogGoal, "isActive"> & { isActive?: boolean };
type NormalizedCatalogGoal<T> = Omit<T, "type" | "catalogId" | "isActive"> & Pick<SharedCatalogGoal, "catalogId" | "isActive"> & { type: GoalType };

export function isGoalActive(goal: { isActive?: boolean }): boolean {
    return goal.isActive !== false;
}

/** Use one visible catalog identity and active flag without dropping inactive personal goals. */
export function normalizeSharedCatalogGoals<T extends CatalogGoalInput>(
    goals: readonly T[],
    completedPrereqs: Record<string, boolean | undefined>,
    spoilerProtection: boolean,
): NormalizedCatalogGoal<T>[] {
    const result: NormalizedCatalogGoal<T>[] = [];
    for (const goal of goals) {
        if (!goal) continue;
        const { type } = goal;
        if (type !== "item" && type !== "mod" && type !== "arcane") continue;
        if (!canShowFarmingCatalogItem(goal.catalogId, completedPrereqs, spoilerProtection)) continue;
        const catalogId = getCanonicalCatalogId(goal.catalogId);
        if (catalogId !== goal.catalogId && !canShowFarmingCatalogItem(catalogId, completedPrereqs, spoilerProtection)) continue;
        const isActive = isGoalActive(goal);
        result.push(catalogId === goal.catalogId && isActive === goal.isActive
            ? goal as NormalizedCatalogGoal<T>
            : { ...goal, type, catalogId, isActive });
    }
    return result;
}

/** Append gross sacrifice demands after personal targets so every recipe shares the same stock. */
export function includeSyndicateSacrifices(
    personalGoals: readonly SharedCatalogGoal[],
    sacrificeLines: readonly ItemRequirementLine[],
) {
    const goals = personalGoals.filter(isGoalActive);
    const syndicateLabelsByGoalId = new Map<string, string>();
    if (sacrificeLines.length === 0) return { goals, syndicateLabelsByGoalId };

    const personalIds = new Set(goals.map((goal) => goal.id));
    let nextId = 0;
    for (const line of sacrificeLines) {
        const catalogId = getCanonicalCatalogId(line.key);
        for (const source of line.sources) {
            if (source.type !== "syndicate") continue;
            let id: string;
            do {
                id = `syndicate-sacrifice:${nextId++}`;
            } while (personalIds.has(id));
            goals.push({ id, type: "item", catalogId, qty: source.need, isActive: true });
            syndicateLabelsByGoalId.set(id, `${source.name} ${source.label}`);
        }
    }
    return { goals, syndicateLabelsByGoalId };
}

export type GoalLeafPlanLine = {
    catalogId: CatalogId;
    name: string;
    totalNeed: number;
    have: number;
    remaining: number;
    personalLeafNeed: number;
    syndicateNeed: number;
    usedBy: string[];
};

type LeafDemand = Pick<GoalLeafPlanLine, "catalogId" | "name" | "personalLeafNeed" | "syndicateNeed"> & {
    ownedAllocated: number;
    usedBy: Set<string>;
};

/** Project a single shared catalog plan to its missing Foundry leaves, not its crafted outputs or acquisition inputs. */
export function buildGoalLeafPlan({ plan, inventory, syndicateLabelsByGoalId, canShowItem }: {
    plan: SharedRequirementPlan;
    inventory: SharedCatalogInventory;
    syndicateLabelsByGoalId: ReadonlyMap<string, string>;
    canShowItem: (catalogId: CatalogId) => boolean;
}): { lines: GoalLeafPlanLine[]; totalRemaining: number } {
    const demandById = new Map<CatalogId, LeafDemand>();
    const reusableById = new Map<CatalogId, { need: number; owned: number }>();

    function visit(node: RequirementPlanNode, label: string, syndicate: boolean, reusable = false) {
        if (node.action === "craft") {
            const blueprints = getWfcdRequirementRecipes()[node.itemId]?.find((recipe) => recipe.id === node.recipeId)?.blueprints;
            // The engine emits blueprint children first, in recipe order, before the ingredients.
            node.children.forEach((child, index) => visit(child, label, syndicate, blueprints?.[index]?.consumption === "reusable"));
            return;
        }

        // Already planned batch surplus and pending outputs aren't additional leaf demand.
        const need = node.owned + node.remainingToPlan;
        if (need === 0) return;
        const catalogId = getCanonicalCatalogId(node.itemId) as CatalogId;
        let entry = demandById.get(catalogId);
        if (!entry) {
            if (!canShowItem(catalogId)) return;
            entry = { catalogId, name: node.name, personalLeafNeed: 0, syndicateNeed: 0, ownedAllocated: 0, usedBy: new Set() };
            demandById.set(catalogId, entry);
        }
        entry.usedBy.add(label);

        let chargedNeed = need;
        let allocated = node.owned;
        if (reusable) {
            const previous = reusableById.get(catalogId);
            if (previous) {
                chargedNeed = Math.max(0, need - previous.need);
                allocated = Math.max(0, node.owned - previous.owned);
                previous.need += chargedNeed;
                previous.owned += allocated;
            } else {
                reusableById.set(catalogId, { need, owned: node.owned });
            }
        }
        entry.ownedAllocated += allocated;
        if (syndicate) entry.syndicateNeed += chargedNeed;
        else entry.personalLeafNeed += chargedNeed;
    }

    for (const goal of plan.goals) {
        const syndicateLabel = syndicateLabelsByGoalId.get(goal.goalId);
        visit(goal.root, syndicateLabel ?? goal.root.name, syndicateLabel !== undefined);
    }

    let totalRemaining = 0;
    const lines: GoalLeafPlanLine[] = [];
    for (const { catalogId, name, personalLeafNeed, syndicateNeed, ownedAllocated, usedBy } of demandById.values()) {
        const totalNeed = personalLeafNeed + syndicateNeed;
        // Respect stock already allocated to other branches; cap reusable/consumable overlap at actual canonical stock.
        const have = ownedAllocated > 0 ? Math.min(ownedAllocated, getOwnedCountForCatalogId(catalogId, inventory)) : 0;
        const remaining = totalNeed - have;
        if (remaining <= 0) continue;
        totalRemaining += remaining;
        lines.push({ catalogId, name, totalNeed, have, remaining, personalLeafNeed, syndicateNeed, usedBy: [...usedBy] });
    }
    lines.sort((a, b) => b.remaining - a.remaining || a.name.localeCompare(b.name) || a.catalogId.localeCompare(b.catalogId));
    return { lines, totalRemaining };
}
