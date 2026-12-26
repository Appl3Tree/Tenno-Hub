import type { RequirementRecipe } from "../logic/sharedRequirementEngine";
import { isNonPlayableCatalogRecord, isRecordUnresolvedReleaseHold } from "../catalog/unreleasedCatalogRecords";
import { isExcludedFoundryBlueprintId, isExcludedFoundryRecipe } from "./foundryRecipePolicy";

export type FoundryGraphViolation = {
    code:
        | "EMPTY_INGREDIENTS"
        | "EMPTY_BLUEPRINTS"
        | "DUPLICATE_COMPONENT_SLOT"
        | "INVALID_COUNT"
        | "INVALID_OUTPUT_QUANTITY"
        | "NULL_BUILD_CREDITS"
        | "NULL_BUILD_TIME"
        | "UNKNOWN_BLUEPRINT_CONSUMPTION"
        | "DANGLING_CATALOG_ID"
        | "EXCLUDED_OR_WRAPPER_RECIPE"
        | "RECIPE_CYCLE"
        | "DUPLICATE_BLUEPRINT_OUTPUT_PAIR"
        | "REVERSE_DEPENDENCY_MISMATCH";
    recipeId: string;
    outputItemId: string;
    detail: string;
};

export type ReverseCraftingDependency = {
    recipeId: string;
    outputItemId: string;
    count: number;
    kind: "ingredient" | "blueprint";
};

const ALLOWED_CURRENCY_IDS = new Set<string>([
    "currency:credits",
    "currency:platinum",
    "currency:endo",
    "currency:ducats",
    "currency:aya",
    "currency:standing",
    "currency:judgement-points",
]);

function isKnownCatalogId(id: string, catalog: Readonly<Record<string, unknown>>): boolean {
    return Boolean(catalog[id]) || ALLOWED_CURRENCY_IDS.has(id);
}

/**
 * Compute the canonical reverse `Used In` index from a forward `recipesByOutput` map.
 */
export function buildReverseCraftingDependencies(
    recipesByOutput: Readonly<Record<string, readonly RequirementRecipe[]>>,
): Record<string, ReverseCraftingDependency[]> {
    const reverse: Record<string, ReverseCraftingDependency[]> = Object.create(null);
    for (const recipes of Object.values(recipesByOutput)) {
        for (const recipe of recipes) {
            for (const part of recipe.ingredients) {
                (reverse[part.itemId] ??= []).push({
                    recipeId: recipe.id,
                    outputItemId: recipe.outputItemId,
                    count: part.count,
                    kind: "ingredient",
                });
            }
            for (const part of recipe.blueprints) {
                (reverse[part.itemId] ??= []).push({
                    recipeId: recipe.id,
                    outputItemId: recipe.outputItemId,
                    count: part.count,
                    kind: "blueprint",
                });
            }
        }
    }
    return Object.fromEntries(
        Object.entries(reverse)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, rows]) => [
                key,
                rows.sort((a, b) =>
                    a.recipeId.localeCompare(b.recipeId)
                    || a.outputItemId.localeCompare(b.outputItemId)
                    || a.kind.localeCompare(b.kind)
                    || a.count - b.count,
                ),
            ]),
    );
}

/**
 * Enforce all Phase 3 canonical Foundry recipe graph invariants:
 * - Zero 0-ingredient active Foundry recipes
 * - Zero NaN / <= 0 counts or invalid output quantities
 * - Zero null buildCredits / buildTimeSeconds or "unknown" blueprint consumption
 * - Zero dangling output / ingredient / blueprint catalogIds
 * - Zero excluded / Adversary delivery wrapper / retired / unreleased recipes
 * - Zero duplicate exact (blueprintId, outputItemId) pairs
 * - Zero cycles across the entire transitive crafting graph
 * - Exact 1-for-1 bidirectional parity with reverse `Used In` index when supplied
 */
export function validateFoundryRecipeGraphInvariants(args: {
    recipesByOutput: Readonly<Record<string, readonly RequirementRecipe[]>>;
    catalog: Readonly<Record<string, unknown>>;
    reverseDependencies?: Readonly<Record<string, readonly ReverseCraftingDependency[]>>;
}): FoundryGraphViolation[] {
    const { recipesByOutput, catalog, reverseDependencies } = args;
    const violations: FoundryGraphViolation[] = [];
    const seenPairs = new Set<string>();
    const adjacency = new Map<string, Set<string>>();

    for (const [outputKey, recipes] of Object.entries(recipesByOutput)) {
        for (const recipe of recipes) {
            const outputId = recipe.outputItemId;
            if (outputId !== outputKey) {
                violations.push({
                    code: "DANGLING_CATALOG_ID",
                    recipeId: recipe.id,
                    outputItemId: outputId,
                    detail: `Recipe outputItemId (${outputId}) does not match map key (${outputKey}).`,
                });
            }
            if (!isKnownCatalogId(outputId, catalog)) {
                violations.push({
                    code: "DANGLING_CATALOG_ID",
                    recipeId: recipe.id,
                    outputItemId: outputId,
                    detail: `Output item ${outputId} is missing from FULL_CATALOG.`,
                });
            }
            if (
                isExcludedFoundryRecipe(recipe)
                || isNonPlayableCatalogRecord(outputId)
                || isRecordUnresolvedReleaseHold(outputId)
                || recipe.blueprints.some((bp) => isNonPlayableCatalogRecord(bp.itemId) || isRecordUnresolvedReleaseHold(bp.itemId))
                || recipe.ingredients.some((ing) => isNonPlayableCatalogRecord(ing.itemId) || isRecordUnresolvedReleaseHold(ing.itemId))
            ) {
                violations.push({
                    code: "EXCLUDED_OR_WRAPPER_RECIPE",
                    recipeId: recipe.id,
                    outputItemId: outputId,
                    detail: `Recipe ${recipe.id} references an excluded/wrapper/retired/unreleased/non-playable output, blueprint, or ingredient.`,
                });
            }
            if (!Array.isArray(recipe.blueprints) || recipe.blueprints.length === 0) {
                violations.push({
                    code: "EMPTY_BLUEPRINTS",
                    recipeId: recipe.id,
                    outputItemId: outputId,
                    detail: `Active Foundry recipe ${recipe.id} has 0 blueprints.`,
                });
            }
            if (!Array.isArray(recipe.ingredients) || recipe.ingredients.length === 0) {
                violations.push({
                    code: "EMPTY_INGREDIENTS",
                    recipeId: recipe.id,
                    outputItemId: outputId,
                    detail: `Active Foundry recipe ${recipe.id} has 0 ingredients.`,
                });
            }
            if (recipe.outputQuantity === null || !Number.isSafeInteger(recipe.outputQuantity) || recipe.outputQuantity <= 0) {
                violations.push({
                    code: "INVALID_OUTPUT_QUANTITY",
                    recipeId: recipe.id,
                    outputItemId: outputId,
                    detail: `Invalid outputQuantity (${String(recipe.outputQuantity)}) on ${recipe.id}.`,
                });
            }
            if (recipe.buildCredits === null || !Number.isFinite(recipe.buildCredits) || recipe.buildCredits < 0) {
                violations.push({
                    code: "NULL_BUILD_CREDITS",
                    recipeId: recipe.id,
                    outputItemId: outputId,
                    detail: `Invalid or null buildCredits (${String(recipe.buildCredits)}) on ${recipe.id}.`,
                });
            }
            if (recipe.buildTimeSeconds === null || !Number.isFinite(recipe.buildTimeSeconds) || recipe.buildTimeSeconds < 0) {
                violations.push({
                    code: "NULL_BUILD_TIME",
                    recipeId: recipe.id,
                    outputItemId: outputId,
                    detail: `Invalid or null buildTimeSeconds (${String(recipe.buildTimeSeconds)}) on ${recipe.id}.`,
                });
            }

            let edges = adjacency.get(outputId);
            if (!edges) {
                edges = new Set<string>();
                adjacency.set(outputId, edges);
            }

            const seenBpIds = new Set<string>();
            for (const bp of recipe.blueprints) {
                if (seenBpIds.has(bp.itemId)) {
                    violations.push({
                        code: "DUPLICATE_COMPONENT_SLOT",
                        recipeId: recipe.id,
                        outputItemId: outputId,
                        detail: `Duplicate blueprint slot ${bp.itemId} in ${recipe.id}; consolidate summed counts.`,
                    });
                }
                seenBpIds.add(bp.itemId);
                if (!Number.isSafeInteger(bp.count) || bp.count <= 0) {
                    violations.push({
                        code: "INVALID_COUNT",
                        recipeId: recipe.id,
                        outputItemId: outputId,
                        detail: `Blueprint ${bp.itemId} has invalid count ${String(bp.count)}.`,
                    });
                }
                if (bp.consumption !== "consumed" && bp.consumption !== "reusable") {
                    violations.push({
                        code: "UNKNOWN_BLUEPRINT_CONSUMPTION",
                        recipeId: recipe.id,
                        outputItemId: outputId,
                        detail: `Blueprint ${bp.itemId} has unresolved consumption "${String(bp.consumption)}".`,
                    });
                }
                if (!isKnownCatalogId(bp.itemId, catalog)) {
                    violations.push({
                        code: "DANGLING_CATALOG_ID",
                        recipeId: recipe.id,
                        outputItemId: outputId,
                        detail: `Blueprint ${bp.itemId} is missing from FULL_CATALOG.`,
                    });
                }
                if (isExcludedFoundryBlueprintId(bp.itemId)) {
                    violations.push({
                        code: "EXCLUDED_OR_WRAPPER_RECIPE",
                        recipeId: recipe.id,
                        outputItemId: outputId,
                        detail: `Blueprint ${bp.itemId} is excluded/non-Foundry.`,
                    });
                }
                const pairKey = `${bp.itemId}=>${outputId}`;
                if (seenPairs.has(pairKey)) {
                    violations.push({
                        code: "DUPLICATE_BLUEPRINT_OUTPUT_PAIR",
                        recipeId: recipe.id,
                        outputItemId: outputId,
                        detail: `Duplicate exact (blueprintId, outputItemId) pair: ${pairKey}.`,
                    });
                }
                seenPairs.add(pairKey);
                edges.add(bp.itemId);
            }

            const seenIngIds = new Set<string>();
            for (const ing of recipe.ingredients) {
                if (seenIngIds.has(ing.itemId)) {
                    violations.push({
                        code: "DUPLICATE_COMPONENT_SLOT",
                        recipeId: recipe.id,
                        outputItemId: outputId,
                        detail: `Duplicate ingredient slot ${ing.itemId} in ${recipe.id}; consolidate summed counts.`,
                    });
                }
                seenIngIds.add(ing.itemId);
                if (!Number.isSafeInteger(ing.count) || ing.count <= 0) {
                    violations.push({
                        code: "INVALID_COUNT",
                        recipeId: recipe.id,
                        outputItemId: outputId,
                        detail: `Ingredient ${ing.itemId} has invalid count ${String(ing.count)}.`,
                    });
                }
                if (!isKnownCatalogId(ing.itemId, catalog)) {
                    violations.push({
                        code: "DANGLING_CATALOG_ID",
                        recipeId: recipe.id,
                        outputItemId: outputId,
                        detail: `Ingredient ${ing.itemId} is missing from FULL_CATALOG.`,
                    });
                }
                if (isExcludedFoundryBlueprintId(ing.itemId)) {
                    violations.push({
                        code: "EXCLUDED_OR_WRAPPER_RECIPE",
                        recipeId: recipe.id,
                        outputItemId: outputId,
                        detail: `Ingredient ${ing.itemId} is an excluded wrapper/stub blueprint.`,
                    });
                }
                edges.add(ing.itemId);
            }
        }
    }

    // 3-color iterative DFS cycle check across the full transitive crafting graph
    const color = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
    const reportedCycles = new Set<string>();
    for (const startNode of adjacency.keys()) {
        if ((color.get(startNode) ?? 0) !== 0) continue;
        const stack: Array<{ node: string; iter: Iterator<string> }> = [
            { node: startNode, iter: (adjacency.get(startNode) ?? new Set<string>()).values() },
        ];
        const pathStack: string[] = [startNode];
        color.set(startNode, 1);

        while (stack.length > 0) {
            const top = stack[stack.length - 1]!;
            const next = top.iter.next();
            if (next.done) {
                color.set(top.node, 2);
                stack.pop();
                pathStack.pop();
                continue;
            }
            const neighbor = next.value;
            const state = color.get(neighbor) ?? 0;
            if (state === 1) {
                const cycleStart = pathStack.indexOf(neighbor);
                const cyclePath = [...pathStack.slice(cycleStart), neighbor].join(" -> ");
                if (!reportedCycles.has(cyclePath)) {
                    reportedCycles.add(cyclePath);
                    violations.push({
                        code: "RECIPE_CYCLE",
                        recipeId: recipesByOutput[top.node]?.[0]?.id ?? top.node,
                        outputItemId: top.node,
                        detail: `Transitive crafting cycle detected: ${cyclePath}`,
                    });
                }
            } else if (state === 0 && adjacency.has(neighbor)) {
                color.set(neighbor, 1);
                pathStack.push(neighbor);
                stack.push({ node: neighbor, iter: (adjacency.get(neighbor) ?? new Set<string>()).values() });
            }
        }
    }

    // Exact 1-for-1 bidirectional parity check against reverse dependencies if supplied
    if (reverseDependencies) {
        const expectedReverse = buildReverseCraftingDependencies(recipesByOutput);
        const allKeys = new Set([...Object.keys(expectedReverse), ...Object.keys(reverseDependencies)]);
        for (const key of allKeys) {
            const expectedRows = expectedReverse[key] ?? [];
            const actualRows = [...(reverseDependencies[key] ?? [])].sort((a, b) =>
                a.recipeId.localeCompare(b.recipeId)
                || a.outputItemId.localeCompare(b.outputItemId)
                || a.kind.localeCompare(b.kind)
                || a.count - b.count,
            );
            if (JSON.stringify(expectedRows) !== JSON.stringify(actualRows)) {
                violations.push({
                    code: "REVERSE_DEPENDENCY_MISMATCH",
                    recipeId: expectedRows[0]?.recipeId ?? actualRows[0]?.recipeId ?? key,
                    outputItemId: key,
                    detail: `Reverse Used-In index mismatch for ${key} (expected ${expectedRows.length} uses, found ${actualRows.length}).`,
                });
            }
        }
    }

    return violations;
}
