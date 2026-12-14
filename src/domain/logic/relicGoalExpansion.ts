import { getAllRelicRewardItemIds } from "../../domain/catalog/relicCatalog";
import { buildCatalogSharedRequirementPlan } from "./sharedRequirementCatalog";

type GoalLike = {
    id: string;
    type: string;
    catalogId: string;
    qty: number;
    isActive: boolean;
};

type InventoryLike = {
    counts?: Record<string, number>;
    credits?: number;
    arcaneRanks?: Record<string, Record<string, number>>;
};

const RELIC_REWARD_ITEM_IDS = new Set(getAllRelicRewardItemIds());

/**
 * Return exact relic reward identities that remain outstanding in the same
 * global plan used by Requirements and Farming. Crafted outputs expand through
 * their explicit blueprint edges; display-name equality never satisfies a goal.
 */
export function buildRelicGoalItemIds(args: {
    goals: GoalLike[];
    inventory: InventoryLike;
    completedPrereqs?: Record<string, boolean>;
    maxDepth?: number;
}): Set<string> {
    const goals = (args.goals ?? [])
        .filter((goal) => goal && goal.isActive !== false && (goal.type === "item" || goal.type === "mod" || goal.type === "arcane"))
        .map((goal) => ({ ...goal, isActive: goal.isActive !== false }));
    const plan = buildCatalogSharedRequirementPlan({
        goals,
        inventory: args.inventory,
        completedPrereqs: args.completedPrereqs ?? {},
        maxDepth: args.maxDepth,
    });

    return new Set(plan.itemNeeds
        .filter((need) => need.remainingToPlan > 0 && RELIC_REWARD_ITEM_IDS.has(need.itemId))
        .map((need) => need.itemId));
}
