import type {
    RequirementPlanNode,
    RequirementRecipe,
    RequirementStatus,
    SharedRequirementPlan,
} from "./sharedRequirementEngine";
import type { SharedCatalogPlanArgs } from "./sharedRequirementCatalog";
import { getCatalogIdentityIds, getRecordedOwnedStock } from "../catalog/catalogIdentity";
import { orderFoundryRecipeBatches } from "../items/foundryRecipePolicy";

export type FoundryCraftingSource = {
    label: string;
    group: string;
    state: string;
    availability?: string;
    missingPrereqs?: string[];
};

export type FoundryCraftingNode = {
    catalogId: string;
    name: string;
    action: RequirementPlanNode["action"];
    count: number;
    owned: number;
    inventoryQuantity: number | null;
    pending: number;
    planned: number;
    remaining: number;
    inventoryRecorded: boolean;
    status: string;
    acquisitionSources: FoundryCraftingSource[];
    children: FoundryCraftingNode[];
};

export type FoundryStillNeededEntry = {
    catalogId: string;
    name: string;
    required: number;
    owned: number | null;
    pending: number;
    missing: number;
    sourceHint?: string;
};

export type FoundryComponentToCraft = {
    catalogId: string;
    name: string;
    missingCount: number;
};

export type FoundryReadiness =
    | { state: "missing-materials"; missingCount: number }
    | { state: "missing-credits"; missingCredits: number; componentsToCraft: FoundryComponentToCraft[] }
    | { state: "craft-components-first"; componentsToCraft: FoundryComponentToCraft[] }
    | { state: "materials-accounted-for" }
    | { state: "not-ready" }
    | { state: "ready" };

export type FoundryCraftingPlanSummary = {
    nodes: FoundryCraftingNode[];
    rootStatus?: RequirementStatus;
    missingCredits: number;
    recipe: RequirementRecipe | null;
};

function omitOwnedRoot(counts: Record<string, number>, outputId: string): Record<string, number> {
    let copy: Record<string, number> | undefined;
    for (const id of getCatalogIdentityIds(outputId)) {
        if (!Object.hasOwn(counts, id) || counts[id] === 0) continue;
        (copy ??= { ...counts })[id] = 0;
    }
    return copy ?? counts;
}

function omitPendingRoot(
    foundryCounts: Record<string, number> | undefined,
    outputId: string,
): Record<string, number> | undefined {
    if (!foundryCounts) return undefined;
    let copy: Record<string, number> | undefined;
    for (const id of getCatalogIdentityIds(outputId)) {
        if (!Object.hasOwn(foundryCounts, id)) continue;
        delete (copy ??= { ...foundryCounts })[id];
    }
    if (!copy) return foundryCounts;
    return Object.keys(copy).length > 0 ? copy : undefined;
}

const RARE_RESOURCE_CONVERSION_OUTPUT_IDS = new Set<string>([
    "items:/Lotus/Types/Items/MiscItems/OrokinCell",
    "items:/Lotus/Types/Items/MiscItems/NeuralSensor",
    "items:/Lotus/Types/Items/MiscItems/Neurode",
    "items:/Lotus/Types/Items/MiscItems/Morphic",
    "items:/Lotus/Types/Items/MiscItems/ControlModule",
    "items:/Lotus/Types/Items/MiscItems/Gallium",
]);

function isBlueprintDisplayName(name: string | null | undefined): boolean {
    if (!name) return false;
    return /\bblueprint\b/i.test(name.trim());
}

/**
 * Detect Market-only Platinum resource-conversion recipes (e.g. Orokin Cell Blueprint)
 * that should be treated as farmable resource leaves rather than expanded into
 * hundreds of thousands of Alloy Plate / Nano Spores.
 */
export function isMarketOnlyBlueprintChild(node: Pick<FoundryCraftingNode, "children">): boolean {
    if (node.children.length === 0) return false;
    return node.children.some((child) =>
        isBlueprintDisplayName(child.name)
        && child.acquisitionSources.length > 0
        && child.acquisitionSources.every((s) => /market|platinum/i.test(s.label)),
    );
}

/**
 * Convert a sharedRequirementEngine plan node into a Foundry Crafting Tree node.
 *
 * Only nodes with `action === "craft"` carry Foundry ingredient children (excluding
 * Market-only Platinum resource-blueprint recipes). Acquired items (`action === "acquire"`,
 * e.g. Prime parts whose engine children are Void Relics or vendor tokens) are kept as
 * Foundry leaves so owning a Void Relic never hides a missing Prime part.
 */
export function toFoundryCraftingNode(
    node: RequirementPlanNode,
    counts: Record<string, number>,
    getSourceGroup: (label: string) => string = () => "Other",
): FoundryCraftingNode {
    const mappedChildren = node.action === "craft"
        ? node.children.map((child) => toFoundryCraftingNode(child, counts, getSourceGroup))
        : [];
    const craftChildren = isMarketOnlyBlueprintChild({ children: mappedChildren }) ? [] : mappedChildren;
    const inventoryQuantity = getRecordedOwnedStock(node.itemId, { counts }) ?? (node.inventoryRecorded ? 0 : null);

    return {
        catalogId: node.itemId,
        name: node.name,
        action: node.action,
        count: node.requested,
        owned: node.owned,
        inventoryQuantity,
        pending: node.pending,
        planned: node.planned,
        remaining: node.remainingToPlan,
        inventoryRecorded: node.inventoryRecorded,
        status: node.status,
        acquisitionSources: node.sources.map((source) => ({
            label: source.label,
            group: getSourceGroup(source.label),
            state: source.state,
            availability: source.availability,
            ...(source.missingPrereqs ? { missingPrereqs: source.missingPrereqs } : {}),
        })),
        children: craftChildren,
    };
}

/** Collect all catalog IDs that appear as reusable blueprints in the crafting catalog. */
export function collectReusableBlueprintIds(
    recipesByOutput: Readonly<Record<string, readonly RequirementRecipe[]>>,
): Set<string> {
    const reusable = new Set<string>();
    for (const recipes of Object.values(recipesByOutput)) {
        for (const recipe of recipes) {
            for (const bp of recipe.blueprints) {
                if (bp.consumption === "reusable") reusable.add(bp.itemId);
            }
        }
    }
    return reusable;
}

/**
 * Find the unique verified Foundry output recipe that consumes or uses `blueprintId`.
 * Returns null if no recipe matches or if a blueprint is referenced by multiple outputs.
 */
export function findRecipeForBlueprint(
    recipesByOutput: Readonly<Record<string, readonly RequirementRecipe[]>>,
    blueprintId: string,
): RequirementRecipe | null {
    let match: RequirementRecipe | null = null;
    for (const recipes of Object.values(recipesByOutput)) {
        for (const recipe of recipes) {
            if (!recipe.blueprints.some((bp) => bp.itemId === blueprintId)) continue;
            if (match && match !== recipe) return null;
            match = recipe;
        }
    }
    return match;
}

/**
 * Build the Foundry Crafting Tree plan for either a crafted item dossier or a blueprint dossier.
 *
 * When inspecting a blueprint that maps to a verified output recipe (e.g. Akbronco Prime Blueprint ->
 * Akbronco Prime), plans the output recipe directly (ignoring already-owned copies of the finished
 * output so crafting another copy from the blueprint checks blueprint ownership, sub-components,
 * and build Credits). An ambiguous or missing recipe does not produce a Foundry plan.
 */
export function buildFoundryCraftingPlan(args: {
    catalogId: string;
    isBlueprint: boolean;
    counts: Record<string, number>;
    foundryCounts?: Record<string, number>;
    credits: number;
    completedPrereqs: Record<string, boolean>;
    explicitCompletedPrereqs?: Record<string, boolean>;
    spoilerProtection?: boolean;
    vaultTrader?: SharedCatalogPlanArgs["vaultTrader"];
    recipesByOutput: Readonly<Record<string, readonly RequirementRecipe[]>>;
    buildPlan: (planArgs: SharedCatalogPlanArgs) => SharedRequirementPlan;
    getSourceGroup?: (label: string) => string;
    preferredRecipeId?: string | null;
}): FoundryCraftingPlanSummary {
    const {
        catalogId,
        isBlueprint,
        counts,
        foundryCounts,
        credits,
        completedPrereqs,
        explicitCompletedPrereqs,
        spoilerProtection,
        vaultTrader,
        recipesByOutput,
        buildPlan,
        getSourceGroup,
        preferredRecipeId,
    } = args;

    // Never default planetary rare-resource Platinum/unreleased conversion recipes to "craft"
    // when planning parent equipment dossiers — doing so charges phantom 15,000 Cr/unit and
    // explodes Control Module / Gallium / Morphics into 55,000-material subtrees.
    const recipePreferences: Record<string, "acquire" | "craft"> = Object.fromEntries(
        Object.keys(recipesByOutput).map((itemId) => [
            itemId,
            RARE_RESOURCE_CONVERSION_OUTPUT_IDS.has(itemId) && itemId !== catalogId
                ? ("acquire" as const)
                : ("craft" as const),
        ]),
    );

    const blueprintRecipe = isBlueprint ? findRecipeForBlueprint(recipesByOutput, catalogId) : null;
    const sortedOutputRecipes = isBlueprint ? [] : orderFoundryRecipeBatches(recipesByOutput[catalogId] ?? []);
    const outputRecipe = sortedOutputRecipes[0] ?? null;

    if (isBlueprint && blueprintRecipe) {
        const targetId = blueprintRecipe.outputItemId;
        const batchQty = typeof blueprintRecipe.outputQuantity === "number" && blueprintRecipe.outputQuantity > 0
            ? blueprintRecipe.outputQuantity
            : 1;
        recipePreferences[targetId] = "craft";
        // Inspecting a blueprint asks "can I craft 1 Foundry batch using THIS specific blueprint?",
        // so already owning the finished output must not short-circuit the recipe check, and
        // multi-recipe outputs (e.g. 100x Cipher vs 1x Cipher) must pin the exact blueprint recipe.
        const countsForBlueprintCraft = omitOwnedRoot(counts, targetId);
        const foundryCountsForBlueprintCraft = omitPendingRoot(foundryCounts, targetId);
        const plan = buildPlan({
            goals: [{
                id: `detail-blueprint-output-recipe:${blueprintRecipe.id}`,
                type: "item",
                catalogId: targetId,
                qty: batchQty,
                isActive: true,
            }],
            inventory: {
                counts: countsForBlueprintCraft,
                ...(foundryCountsForBlueprintCraft ? { foundryCounts: foundryCountsForBlueprintCraft } : {}),
                credits,
            },
            completedPrereqs,
            explicitCompletedPrereqs,
            spoilerProtection,
            vaultTrader,
            planPreferenceByItem: recipePreferences,
            preferredRecipeIdByItem: { [targetId]: blueprintRecipe.id },
        });
        const missingCredits = plan.currencyNeeds.find((entry) => entry.currencyId === "currency:credits")?.remaining ?? 0;
        const root = plan.goals[0]?.root;
        return {
            nodes: root?.children.map((child) => toFoundryCraftingNode(child, countsForBlueprintCraft, getSourceGroup)) ?? [],
            rootStatus: root?.status,
            missingCredits,
            recipe: blueprintRecipe,
        };
    }

    if (!outputRecipe) return { nodes: [], missingCredits: 0, recipe: null };

    const pinnedRecipe = preferredRecipeId
        ? sortedOutputRecipes.find((r) => r.id === preferredRecipeId) ?? null
        : null;
    const effectiveRecipe = pinnedRecipe ?? outputRecipe;
    const requestedQty = typeof effectiveRecipe.outputQuantity === "number" && effectiveRecipe.outputQuantity > 0
        ? effectiveRecipe.outputQuantity
        : 1;
    recipePreferences[catalogId] = "craft";
    // Inspecting an output item's Crafting Tree asks "how do I craft 1 Foundry batch of this recipe?",
    // so already owning the finished output must never collapse/hide the Crafting Tree tab or its batch picker.
    const countsForOutputCraft = omitOwnedRoot(counts, catalogId);
    const foundryCountsForOutputCraft = omitPendingRoot(foundryCounts, catalogId);
    const plan = buildPlan({
        goals: [{ id: "detail-crafting-tree", type: "item", catalogId, qty: requestedQty, isActive: true }],
        inventory: {
            counts: countsForOutputCraft,
            ...(foundryCountsForOutputCraft ? { foundryCounts: foundryCountsForOutputCraft } : {}),
            credits,
        },
        completedPrereqs,
        explicitCompletedPrereqs,
        spoilerProtection,
        vaultTrader,
        planPreferenceByItem: recipePreferences,
        preferredRecipeIdByItem: { [catalogId]: effectiveRecipe.id },
    });
    const missingCredits = plan.currencyNeeds.find((entry) => entry.currencyId === "currency:credits")?.remaining ?? 0;
    const root = plan.goals[0]?.root;
    const selectedOutputRecipe = (root?.recipeId
        ? sortedOutputRecipes.find((r) => r.id === root.recipeId)
        : undefined) ?? effectiveRecipe;
    return {
        nodes: root?.children.map((child) => toFoundryCraftingNode(child, countsForOutputCraft, getSourceGroup)) ?? [],
        rootStatus: root?.status,
        missingCredits,
        recipe: selectedOutputRecipe,
    };
}

/**
 * Roll up every missing leaf part/resource/blueprint across a Foundry crafting tree.
 *
 * Key invariants:
 * - Only recurses into crafted sub-components (`action === "craft"` with non-market-only
 *   children), never into acquisition inputs like Void Relics.
 * - Accumulates leaf demand across ALL branches before comparing against total inventory
 *   so a shared resource/part split across multiple sub-components is never dropped early.
 * - Deduplicates reusable blueprints via max demand rather than summing across uses.
 */
export function collectFoundryStillNeeded(
    nodes: readonly FoundryCraftingNode[],
    options?: { reusableBlueprintIds?: ReadonlySet<string> },
): FoundryStillNeededEntry[] {
    const reusableBlueprintIds = options?.reusableBlueprintIds;
    const map = new Map<string, FoundryStillNeededEntry>();

    function walk(node: FoundryCraftingNode) {
        if (node.action === "craft" && node.children.length > 0 && !isMarketOnlyBlueprintChild(node)) {
            for (const child of node.children) walk(child);
            return;
        }

        const isReusable = Boolean(reusableBlueprintIds?.has(node.catalogId));
        const existing = map.get(node.catalogId);
        if (existing) {
            existing.required = isReusable
                ? Math.max(existing.required, node.count)
                : existing.required + node.count;
            existing.pending = isReusable
                ? Math.max(existing.pending, node.pending)
                : existing.pending + node.pending;
            existing.missing = Math.max(0, existing.required - (existing.owned ?? 0) - existing.pending);
            if (!existing.sourceHint) {
                const hint = node.acquisitionSources.find((s) => s.state === "available") ?? node.acquisitionSources[0];
                if (hint?.label) existing.sourceHint = hint.label;
            }
            return;
        }

        const firstAvailable = node.acquisitionSources.find((s) => s.state === "available") ?? node.acquisitionSources[0];
        map.set(node.catalogId, {
            catalogId: node.catalogId,
            name: node.name,
            required: node.count,
            owned: node.inventoryQuantity,
            pending: node.pending,
            missing: Math.max(0, node.count - (node.inventoryQuantity ?? 0) - node.pending),
            sourceHint: firstAvailable?.label,
        });
    }

    for (const node of nodes) walk(node);
    return [...map.values()]
        .filter((entry) => entry.missing > 0)
        .sort((a, b) => b.missing - a.missing || a.name.localeCompare(b.name));
}

/**
 * Determine whether the root item is immediately craftable in Foundry, still missing
 * leaf materials/parts, short on Credits, or has all leaf materials accounted for
 * while intermediate sub-components must be crafted first.
 *
 * Reserves `"ready"` strictly for a verified output recipe root whose plan status
 * is `"craftable-now"`. Ingredient-only views without a verified root (`rootStatus === undefined`)
 * report `"materials-accounted-for"` instead of `"ready"`.
 */
export function summarizeFoundryReadiness(args: {
    nodes: readonly FoundryCraftingNode[];
    stillNeeded: readonly FoundryStillNeededEntry[];
    rootStatus?: RequirementStatus;
    missingCredits?: number;
}): FoundryReadiness {
    const { nodes, stillNeeded, rootStatus } = args;
    const missingCredits = Math.max(0, Math.floor(Number(args.missingCredits ?? 0) || 0));

    if (stillNeeded.length > 0) {
        return { state: "missing-materials", missingCount: stillNeeded.length };
    }

    const componentsToCraft: FoundryComponentToCraft[] = [];
    for (const node of nodes) {
        if (node.action !== "craft") continue;
        const missingCount = node.count - node.owned - node.pending;
        if (missingCount > 0) {
            componentsToCraft.push({
                catalogId: node.catalogId,
                name: node.name,
                missingCount,
            });
        }
    }

    if (missingCredits > 0) {
        return { state: "missing-credits", missingCredits, componentsToCraft };
    }

    if (componentsToCraft.length > 0) {
        return { state: "craft-components-first", componentsToCraft };
    }

    if (rootStatus === "craftable-now") {
        return { state: "ready" };
    }

    if (rootStatus === undefined) {
        return { state: "materials-accounted-for" };
    }

    return { state: "not-ready" };
}
