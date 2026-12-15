import craftingProductsJson from "../../data/_generated/wfcd-crafting-products.v1.auto.json";
import acquisitionRouteSourcesJson from "../../data/_generated/acquisition-route-sources.v2.auto.json";
import { getItemRequirements, getPublicCraftingBlueprintCatalogIdForOutput, resolveItemRequirementGraph } from "../../catalog/items/itemRequirements";
import internalFarmingRecords from "../../data/_generated/internal-farming-records.v1.auto.json";
import { getAllWikiBlueprintReferencedCatalogIds, getWikiBlueprintCraftingMetadata } from "../../catalog/items/wikiBlueprintRequirements";
import { SOURCE_INDEX } from "../../catalog/sources/sourceCatalog";
import { getOwnedCountForCatalogId } from "../goals/catalogGoals";
import { FULL_CATALOG, type CatalogId } from "../catalog/loadFullCatalog";
import { WfcdCraftingProductsSchema } from "../items/normalizedFarmingData";
import { getAlecaFrameRouteSummary, getAlecaFrameRuntime } from "../items/alecaFrameLocalSupplement";
import { isInternalFarmingRecord } from "../items/internalFarmingRecord";
import { evaluateSourcePrerequisiteAccess } from "./sourcePrerequisiteAccess";
import { canShowFarmingCatalogItem, canShowFarmingSource } from "./farmingPlannerAccess";
import type { FarmingAccessibilityMode } from "../../lib/farmingPlannerPreferences";
import type { VaultTrader } from "../../lib/worldStateCache";
import { getAcquisitionSourceAvailability, isActiveRelicOffer } from "./acquisitionAvailability";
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
    vaultTrader?: VaultTrader | null;
};

type CatalogRecipeIndex = {
    recipesByOutput: Record<string, RequirementRecipe[]>;
    blueprintIds: Set<string>;
    itemIds: Set<string>;
    revision: number;
};

let catalogRecipeIndex: CatalogRecipeIndex | null = null;
const internalRecordIds = new Set(internalFarmingRecords.ids);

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
    vaultTrader?: VaultTrader | null,
    counts: Record<string, number> = {},
    accessCache = new Map<string, Pick<RequirementAcquisitionOption, "state" | "availability" | "missingPrereqs">>(),
): { options: RequirementAcquisitionOption[]; hiddenBySpoiler: boolean } {
    if (!canShowFarmingCatalogItem(catalogId, explicitCompletedPrereqs, spoilerProtection)) {
        return { options: [], hiddenBySpoiler: true };
    }
    const sourceIndexes = ROUTE_SOURCE_IDS_BY_CATALOG_ID[catalogId];
    const publicSourceIds = Array.isArray(sourceIndexes)
        ? sourceIndexes.map((value) => typeof value === "number" ? ROUTE_SOURCE_POOL[value] : null).filter((value): value is string => Boolean(value))
        : [];
    const localOptions = getAlecaFrameRouteSummary(catalogId)?.sourceOptions ?? [];
    const localLabels = new Map(localOptions.map((option) => [option.sourceId, option.label]));
    const sourceIds = [...new Set([...publicSourceIds, ...localLabels.keys()])];
    const output: RequirementAcquisitionOption[] = [];
    let spoilerHiddenSourceCount = 0;
    let nonSpoilerSourceCount = 0;

    for (const sourceId of sourceIds) {
        // This legacy marker means the source is not known. It must never be
        // presented to the planner as a real route.
        if (sourceId === "data:blueprint/unclassified" || sourceId === "data:crafting") continue;
        const source = SOURCE_INDEX[sourceId as keyof typeof SOURCE_INDEX];
        const label = source?.label ?? localLabels.get(sourceId) ?? sourceId;
        if (!canShowFarmingSource(sourceId, label, explicitCompletedPrereqs, spoilerProtection)) {
            spoilerHiddenSourceCount += 1;
            continue;
        }
        nonSpoilerSourceCount += 1;
        let sourceAccess = accessCache.get(sourceId);
        if (!sourceAccess) {
            const access = evaluateSourcePrerequisiteAccess(sourceId as never, completedPrereqs);
            const availability = getAcquisitionSourceAvailability(sourceId, vaultTrader);
            const relic = sourceId.match(/^data:relic\/(lith|meso|neo|axi)\/([a-z0-9]+)$/i);
            const relicName = relic ? `${relic[1]} ${relic[2]} relic`.toLowerCase() : null;
            const relicIds = relicName ? (FULL_CATALOG.nameIndex[relicName] ?? []).filter((id) =>
                FULL_CATALOG.recordsById[id]?.displayName.toLowerCase() === relicName) : [];
            const ownedRelic = relicIds.length === 1 ? counts[relicIds[0]!] : undefined;
            let state: RequirementAcquisitionOption["state"] = !access.known ? "unknown"
                : access.accessible ? "available" : "progression-locked";
            if (availability === "retired" || availability === "currently-inaccessible") state = "unavailable";
            else if (availability === "vaulted") {
                if (ownedRelic === 0) state = "unavailable";
                else if (ownedRelic === undefined) state = "unknown";
            } else if ((availability === "event-limited" || availability === "rotational") && !isActiveRelicOffer(sourceId, vaultTrader)) {
                state = "unknown";
            }
            sourceAccess = { state, availability, ...(access.missingPrereqs.length ? { missingPrereqs: access.missingPrereqs } : {}) };
            accessCache.set(sourceId, sourceAccess);
        }
        output.push({
            sourceId: String(sourceId),
            label,
            ...sourceAccess,
        });
    }

    return {
        options: output.sort((a, b) => a.label.localeCompare(b.label) || a.sourceId.localeCompare(b.sourceId)),
        hiddenBySpoiler: spoilerHiddenSourceCount > 0 && nonSpoilerSourceCount === 0,
    };
}

function buildCatalogRecipeIndex(): CatalogRecipeIndex {
    const localRuntime = getAlecaFrameRuntime();
    if (catalogRecipeIndex?.revision === localRuntime.revision) return catalogRecipeIndex;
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

    const localOutputIds = new Set(localRuntime.recipes.map((recipe) => recipe.outputItemId));
    const publicProductsByOutput = new Map(data.recipes.map((product) => [product.outputItemId, product]));
    // The local AlecaFrame recipe record has higher field priority than Wiki
    // and WFCD fallbacks for the same exact output identity. Other outputs
    // remain on the public sources.
    for (const outputId of localOutputIds) {
        recipesByOutput[outputId] = [];
        outputBlueprints.delete(outputId);
    }
    for (const item of localRuntime.items) itemIds.add(item.catalogId);
    for (const recipe of localRuntime.recipes) {
        itemIds.add(recipe.outputItemId);
        const publicProduct = publicProductsByOutput.get(recipe.outputItemId);
        const publicBlueprint = getPublicCraftingBlueprintCatalogIdForOutput(recipe.outputItemId as CatalogId);
        const blueprints: RequirementBlueprint[] = recipe.blueprintRequirements.map((blueprint) => {
            const itemId = String(blueprint.itemId);
            itemIds.add(itemId);
            blueprintIds.add(itemId);
            return {
                itemId,
                count: blueprint.count,
                consumption: blueprint.consumedOnBuild === "yes"
                    ? "consumed"
                    : blueprint.consumedOnBuild === "no"
                        ? "reusable"
                        : publicBlueprint === itemId && publicProduct?.blueprintConsumed != null
                            ? publicProduct.blueprintConsumed ? "consumed" : "reusable"
                            : "unknown",
            };
        });
        const ingredients = recipe.ingredients.map((ingredient) => {
            itemIds.add(ingredient.itemId);
            return { itemId: String(ingredient.itemId), count: ingredient.count };
        });
        const localRecipe: RequirementRecipe = {
            id: recipe.id,
            outputItemId: String(recipe.outputItemId),
            outputQuantity: recipe.outputQuantity,
            ingredients,
            blueprints,
            buildCredits: recipe.craftingCredits ?? publicProduct?.buildCredits ?? null,
            buildTimeSeconds: recipe.craftingTimeSeconds ?? publicProduct?.buildTimeSeconds ?? null,
        };
        (recipesByOutput[recipe.outputItemId] ??= []).push(localRecipe);
    }

    for (const product of data.recipes) {
        if (localOutputIds.has(product.outputItemId)) continue;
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
        if (wfcdOutputIds.has(outputItemId) || localOutputIds.has(outputItemId)) continue;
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
    catalogRecipeIndex = { recipesByOutput, blueprintIds, itemIds, revision: localRuntime.revision };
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
    const accessCache = new Map<string, Pick<RequirementAcquisitionOption, "state" | "availability" | "missingPrereqs">>();
    for (const itemId of itemIds) {
        const record = FULL_CATALOG.recordsById[itemId as CatalogId];
        const isInternal = internalRecordIds.has(itemId) || isInternalFarmingRecord(itemId, record?.displayName);
        const sourceResolution = sourceOptionsForCatalogId(itemId, args.completedPrereqs, explicitCompletedPrereqs, spoilerProtection, args.vaultTrader, args.inventory.counts, accessCache);
        items[itemId] = {
            itemId,
            name: sourceResolution.hiddenBySpoiler ? "Spoiler-protected item" : catalogItemName(itemId),
            isBlueprint: index.blueprintIds.has(itemId),
            isInternal,
            acquisitions: isInternal ? [] : sourceResolution.options,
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

