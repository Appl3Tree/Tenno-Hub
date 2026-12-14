import craftingProductsJson from "../../data/_generated/wfcd-crafting-products.v1.auto.json";
import acquisitionRouteSourcesJson from "../../data/_generated/acquisition-route-sources.v2.auto.json";
import { getItemRequirements, resolveItemRequirementGraph } from "../../catalog/items/itemRequirements";
import { getAllWikiBlueprintReferencedCatalogIds, getWikiBlueprintCraftingMetadata } from "../../catalog/items/wikiBlueprintRequirements";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { getOwnedCountForCatalogId } from "../goals/catalogGoals";
import { FULL_CATALOG, type CatalogId } from "../catalog/loadFullCatalog";
import { WfcdCraftingProductsSchema } from "../items/normalizedFarmingData";
import { evaluateSourcePrerequisiteAccess } from "./sourcePrerequisiteAccess";
import { canShowFarmingCatalogItem, canShowFarmingSource } from "./farmingPlannerAccess";
import type { FarmingAccessibilityMode } from "../../lib/farmingPlannerPreferences";
import {
    buildSharedRequirementPlan,
    type PendingCraft,
    type RequirementAcquisitionOption,
    type RequirementBlueprint,
    type RequirementItemDefinition,
    type RequirementRecipe,
    type SharedRequirementInput,
    type SharedRequirementPlan,
} from "./sharedRequirementEngine";

export type SharedCatalogGoal = {
    id: string;
    type: string;
    catalogId: string;
    qty: number;
    isActive: boolean;
    priority?: number;
};

export type SharedCatalogInventory = {
    counts?: Record<string, number>;
    credits?: number;
    arcaneRanks?: Record<string, Record<string, number>>;
};

export type SharedCatalogPlanArgs = {
    goals: SharedCatalogGoal[];
    inventory: SharedCatalogInventory;
    completedPrereqs: Record<string, boolean>;
    pendingCrafts?: PendingCraft[];
    planPreferenceByItem?: Record<string, "acquire" | "craft">;
    accessibilityMode?: FarmingAccessibilityMode;
    spoilerProtection?: boolean;
    explicitCompletedPrereqs?: Record<string, boolean>;
    maxDepth?: number;
    maxWork?: number;
};

type CatalogRecipeIndex = {
    recipesByOutput: Record<string, RequirementRecipe[]>;
    blueprintIds: Set<string>;
    itemIds: Set<string>;
};

let catalogRecipeIndex: CatalogRecipeIndex | null = null;

type CompactRouteSourceIndex = { sourcePool?: unknown; byCatalogId?: unknown };
const COMPACT_ROUTE_SOURCE_INDEX = acquisitionRouteSourcesJson as CompactRouteSourceIndex;
const ROUTE_SOURCE_POOL = Array.isArray(COMPACT_ROUTE_SOURCE_INDEX.sourcePool)
    ? COMPACT_ROUTE_SOURCE_INDEX.sourcePool.filter((value): value is string => typeof value === "string")
    : [];
const ROUTE_SOURCE_IDS_BY_CATALOG_ID = COMPACT_ROUTE_SOURCE_INDEX.byCatalogId && typeof COMPACT_ROUTE_SOURCE_INDEX.byCatalogId === "object" && !Array.isArray(COMPACT_ROUTE_SOURCE_INDEX.byCatalogId)
    ? COMPACT_ROUTE_SOURCE_INDEX.byCatalogId as Record<string, unknown>
    : {};

function asCatalogId(value: string): CatalogId {
    return value as CatalogId;
}

function sourceOptionsForCatalogId(
    catalogId: string,
    completedPrereqs: Record<string, boolean>,
    explicitCompletedPrereqs: Record<string, boolean>,
    spoilerProtection: boolean,
): { options: RequirementAcquisitionOption[]; hiddenBySpoiler: boolean } {
    if (!canShowFarmingCatalogItem(catalogId, explicitCompletedPrereqs, spoilerProtection)) {
        return { options: [], hiddenBySpoiler: true };
    }
    const sourceIndexes = ROUTE_SOURCE_IDS_BY_CATALOG_ID[catalogId];
    const sourceIds = Array.isArray(sourceIndexes)
        ? sourceIndexes.map((value) => typeof value === "number" ? ROUTE_SOURCE_POOL[value] : null).filter((value): value is string => Boolean(value))
        : [];
    const output: RequirementAcquisitionOption[] = [];
    let spoilerHiddenSourceCount = 0;
    let nonSpoilerSourceCount = 0;

    for (const sourceId of sourceIds) {
        // This legacy marker means the source is not known. It must never be
        // presented to the planner as a real route.
        if (sourceId === "data:blueprint/unclassified" || sourceId === "data:crafting") continue;
        const source = SOURCE_INDEX[sourceId as keyof typeof SOURCE_INDEX];
        if (!canShowFarmingSource(sourceId, source?.label ?? sourceId, explicitCompletedPrereqs, spoilerProtection)) {
            spoilerHiddenSourceCount += 1;
            continue;
        }
        nonSpoilerSourceCount += 1;
        const access = evaluateSourcePrerequisiteAccess(sourceId as never, completedPrereqs);
        const state: RequirementAcquisitionOption["state"] = !access.known
            ? "unknown"
            : access.accessible
                ? "available"
                : "progression-locked";
        output.push({
            sourceId: String(sourceId),
            label: source?.label ?? String(sourceId),
            state,
            ...(access.missingPrereqs.length > 0 ? { missingPrereqs: access.missingPrereqs } : {}),
        });
    }

    return {
        options: output.sort((a, b) => a.sourceId.localeCompare(b.sourceId)),
        hiddenBySpoiler: spoilerHiddenSourceCount > 0 && nonSpoilerSourceCount === 0,
    };
}

function buildCatalogRecipeIndex(): CatalogRecipeIndex {
    if (catalogRecipeIndex) return catalogRecipeIndex;
    const data = WfcdCraftingProductsSchema.parse(craftingProductsJson);
    const recipesByOutput: Record<string, RequirementRecipe[]> = Object.create(null) as Record<string, RequirementRecipe[]>;
    const blueprintIds = new Set<string>();
    const itemIds = new Set<string>();
    const outputBlueprints = new Map<string, { itemId: string; count: number }>();

    for (const product of data.recipes) {
        itemIds.add(product.outputItemId);
        for (const component of product.components) itemIds.add(component.itemId);

        const resolution = resolveItemRequirementGraph(asCatalogId(product.outputItemId));
        const blueprintEdge = resolution.edges.find((edge) =>
            edge.provenance === "wfcd-output-blueprint" || edge.provenance === "derived-output-blueprint",
        );
        if (blueprintEdge) {
            outputBlueprints.set(product.outputItemId, { itemId: String(blueprintEdge.catalogId), count: blueprintEdge.count });
            blueprintIds.add(String(blueprintEdge.catalogId));
            itemIds.add(String(blueprintEdge.catalogId));
        }
    }

    for (const product of data.recipes) {
        const blueprint = outputBlueprints.get(product.outputItemId);
        const componentsById = new Map(product.components.map((component) => [component.itemId, component.count]));
        const blueprints: RequirementBlueprint[] = [];
        const ingredients = [] as RequirementRecipe["ingredients"];

        if (blueprint) {
            const exactCount = componentsById.get(blueprint.itemId) ?? blueprint.count;
            blueprints.push({
                itemId: blueprint.itemId,
                count: exactCount,
                consumption: product.blueprintConsumed === true
                    ? "consumed"
                    : product.blueprintConsumed === false
                        ? "reusable"
                        : "unknown",
            });
        }

        for (const component of product.components) {
            if (blueprint?.itemId === component.itemId) continue;
            ingredients.push({ itemId: component.itemId, count: component.count });
        }

        const recipe: RequirementRecipe = {
            id: product.id,
            outputItemId: product.outputItemId,
            outputQuantity: product.outputQuantity,
            ingredients,
            blueprints,
            buildCredits: product.buildCredits,
            buildTimeSeconds: product.buildTimeSeconds,
        };
        (recipesByOutput[product.outputItemId] ??= []).push(recipe);
    }

    const wfcdOutputIds = new Set(data.recipes.map((product) => product.outputItemId));
    for (const outputId of getAllWikiBlueprintReferencedCatalogIds()) {
        const outputItemId = String(outputId);
        if (wfcdOutputIds.has(outputItemId)) continue;
        const resolution = resolveItemRequirementGraph(outputId);
        const blueprintEdge = resolution.edges.find((edge) =>
            edge.provenance === "wfcd-output-blueprint" || edge.provenance === "derived-output-blueprint",
        );
        if (!blueprintEdge) continue;
        const blueprintItemId = String(blueprintEdge.catalogId);
        const materialRequirements = getItemRequirements(blueprintEdge.catalogId);
        if (materialRequirements.length === 0) continue;

        itemIds.add(outputItemId);
        itemIds.add(blueprintItemId);
        blueprintIds.add(blueprintItemId);
        for (const material of materialRequirements) itemIds.add(String(material.catalogId));
        const metadata = getWikiBlueprintCraftingMetadata(blueprintEdge.catalogId);
        // Wiki's manufacturing tables give one named result per component
        // blueprint. WFCD supplies batch quantities whenever an output is a
        // multi-unit recipe; this supplemental path is for missing nested parts.
        const recipe: RequirementRecipe = {
            id: `warframe-wiki:${blueprintItemId}`,
            outputItemId,
            outputQuantity: 1,
            ingredients: materialRequirements.map((material) => ({ itemId: String(material.catalogId), count: material.count })),
            blueprints: [{ itemId: blueprintItemId, count: blueprintEdge.count, consumption: "unknown" }],
            buildCredits: metadata?.buildCredits ?? null,
            buildTimeSeconds: metadata?.buildTimeSeconds ?? null,
        };
        (recipesByOutput[outputItemId] ??= []).push(recipe);
    }

    for (const recipes of Object.values(recipesByOutput)) recipes.sort((a, b) => a.id.localeCompare(b.id));
    catalogRecipeIndex = { recipesByOutput, blueprintIds, itemIds };
    return catalogRecipeIndex;
}

function catalogItemName(itemId: string): string {
    const record = FULL_CATALOG.recordsById[asCatalogId(itemId)];
    if (record?.displayName) return record.displayName;
    const pathTail = itemId.slice(itemId.lastIndexOf("/") + 1);
    return pathTail.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
}

function inventoryCountWasRecorded(itemId: string, inventory: SharedCatalogInventory): boolean {
    if (Object.prototype.hasOwnProperty.call(inventory.counts ?? {}, itemId)) return true;
    const rawPath = itemId.startsWith("mods:") ? itemId.slice("mods:".length) : itemId;
    return Object.prototype.hasOwnProperty.call(inventory.arcaneRanks ?? {}, rawPath);
}

function buildSharedRequirementInput(args: SharedCatalogPlanArgs): SharedRequirementInput {
    const index = buildCatalogRecipeIndex();
    const itemIds = new Set(index.itemIds);
    for (const goal of args.goals) itemIds.add(goal.catalogId);

    const items: Record<string, RequirementItemDefinition> = Object.create(null) as Record<string, RequirementItemDefinition>;
    const spoilerProtection = args.spoilerProtection !== false;
    const explicitCompletedPrereqs = args.explicitCompletedPrereqs ?? args.completedPrereqs;
    for (const itemId of itemIds) {
        const sourceResolution = sourceOptionsForCatalogId(itemId, args.completedPrereqs, explicitCompletedPrereqs, spoilerProtection);
        items[itemId] = {
            itemId,
            name: sourceResolution.hiddenBySpoiler ? "Spoiler-protected item" : catalogItemName(itemId),
            isBlueprint: index.blueprintIds.has(itemId),
            acquisitions: sourceResolution.options,
        };
    }

    const counts = { ...(args.inventory.counts ?? {}) };
    for (const goal of args.goals) {
        if (inventoryCountWasRecorded(goal.catalogId, args.inventory)) {
            counts[goal.catalogId] = getOwnedCountForCatalogId(goal.catalogId, args.inventory);
        }
    }

    return {
        goals: args.goals.map((goal) => ({
            id: goal.id,
            itemId: goal.catalogId,
            quantity: goal.qty,
            isActive: goal.isActive,
            ...(typeof goal.priority === "number" ? { priority: goal.priority } : {}),
        })),
        items,
        recipesByOutput: index.recipesByOutput,
        inventory: {
            counts,
            credits: args.inventory.credits,
        },
        pendingCrafts: args.pendingCrafts,
        planPreferenceByItem: args.planPreferenceByItem,
        accessibilityMode: args.accessibilityMode,
        maxDepth: args.maxDepth,
        maxWork: args.maxWork,
    };
}

export function buildCatalogSharedRequirementPlan(args: SharedCatalogPlanArgs): SharedRequirementPlan {
    return buildSharedRequirementPlan(buildSharedRequirementInput(args));
}

export function getWfcdRequirementRecipes(): Readonly<Record<string, readonly RequirementRecipe[]>> {
    return buildCatalogRecipeIndex().recipesByOutput;
}

