// ===== FILE: src/catalog/items/itemRequirements.ts =====
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import { FULL_CATALOG } from "../../domain/catalog/loadFullCatalog";

import wfcdReqJson from "../../data/_generated/wfcd-requirements.byCatalogId.auto.json";
import allItemsLeanJson from "../../data/_generated/warframe-items-all-lean.auto.json";
import { getWikiBlueprintRequirements } from "./wikiBlueprintRequirements";
import { getProductionRecipesForOutput, getProductionRecipesForBlueprint } from "../../domain/items/productionFarmingRecipes";

export type ItemRequirement = {
    catalogId: CatalogId;
    count: number;
};

export type ItemRequirementEdgeProvenance =
    | "alecaframe"
    | "wfcd"
    | "lotus-recipe"
    | "wiki-blueprint"
    | "public-export"
    | "public-export-output-blueprint"
    | "wfcd-output-blueprint"
    | "derived-output-blueprint";

export type ItemRequirementTerminalReason =
    | "market"
    | "vendor"
    | "unresolved"
    | "no-recipe-required";

export type ItemRequirementEdge = ItemRequirement & {
    provenance: ItemRequirementEdgeProvenance;
};

export type ItemRequirementResolution = {
    outputCatalogId: CatalogId;
    edges: ItemRequirementEdge[];
    terminalReason: ItemRequirementTerminalReason | null;
};

type AllComponentLike = {
    name?: string;
    uniqueName?: string;
    itemCount?: number;
    count?: number;
};

type AllLeanItemLike = {
    uniqueName?: string;
    components?: AllComponentLike[];
};

function parseMap(raw: unknown): Record<string, unknown> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return raw as Record<string, unknown>;
}

function safeCount(v: unknown): number {
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.floor(n));
}

function safeString(v: unknown): string | null {
    return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}

function field(value: unknown, key: string): unknown {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    return (value as Record<string, unknown>)[key];
}

const ALL_ITEMS_BY_UNIQUE = new Map<string, AllLeanItemLike>();
for (const raw of allItemsLeanJson as AllLeanItemLike[]) {
    const uniqueName = safeString(raw?.uniqueName);
    if (!uniqueName || ALL_ITEMS_BY_UNIQUE.has(uniqueName)) continue;
    ALL_ITEMS_BY_UNIQUE.set(uniqueName, raw);
}

function isRecipeLike(rec: unknown): boolean {
    const parent = safeString(field(rec, "parent")) ?? "";
    if (parent === "/Lotus/Types/Game/RecipeItem") return true;

    const pc = safeString(field(field(rec, "data"), "ProductCategory"));
    if (pc === "Recipes") return true;

    return false;
}

function getResultItemTypePath(rec: unknown): string | null {
    // Different inputs use different keys.
    const a = safeString(field(field(rec, "data"), "resultItemType"));
    if (a) return a;

    const b = safeString(field(field(rec, "data"), "ResultItem"));
    if (b) return b;

    return null;
}

/**
 * Some merged wfcd records do not carry a path; the CatalogId already does.
 * CatalogId format is "items:/Lotus/....".
 */
function catalogIdToLotusPath(catalogId: CatalogId): string | null {
    const s = String(catalogId);
    if (!s.startsWith("items:/Lotus/")) return null;
    return s.slice("items:".length);
}

function toItemsCatalogId(path: string): CatalogId {
    return `items:${path}` as CatalogId;
}

/**
 * Canonicalize certain "component" ids coming from wfcd requirements.
 *
 * Problem:
 * - wfcd requirements sometimes reference reusable resource blueprint recipe items
 *   like "/Lotus/Types/Recipes/Components/GalliumResourceBlueprint".
 *
 * Fix:
 * - If a component is a recipe item and it produces a "/Lotus/Types/Items/..." resource,
 *   rewrite the requirement component to that produced item instead.
 *
 * This is NOT guessing. It is following the recipe's own declared output.
 */
function canonicalizeComponentCatalogId(cid: CatalogId): CatalogId {
    if (!String(cid).startsWith("items:")) return cid;

    const rec = FULL_CATALOG.recordsById[cid];
    if (!rec) return cid;

    const raw: unknown = rec.raw as unknown;
    // Our merged record shape:
    // raw.rawLotus is most likely to contain recipe metadata.
    const lotus = field(raw, "rawLotus") ?? null;
    const wfcd = field(raw, "rawWfcd") ?? null;
    const merged = lotus ?? wfcd ?? raw ?? null;

    if (!merged || !isRecipeLike(merged)) return cid;

    const resultPath = getResultItemTypePath(merged);
    if (!resultPath) return cid;

    // Only rewrite to real item paths (resources, etc.)
    if (!resultPath.startsWith("/Lotus/Types/Items/")) return cid;

    const outCid = toItemsCatalogId(resultPath);
    if (!FULL_CATALOG.recordsById[outCid]) return cid;

    return outCid;
}

/** The record must be a RecipeItem with an explicit result identity. */
function hasExplicitRecipeOutput(recipeCatalogId: CatalogId): boolean {
    const merged = getMergedRecordForCatalogId(recipeCatalogId);
    return Boolean(merged && isRecipeLike(merged) && getResultItemTypePath(merged));
}
/**
 * If wfcd-requirements has no entry keyed by the *output item* itself (common for weapons/frames),
 * resolve via a RecipeItem that produces that output:
 *   recipe.data.resultItemType == "/Lotus/Types/Weapons/...."
 *
 * Fail-closed:
 * - If 0 recipes found, return null.
 * - If >1 recipes found, return null (ambiguity).
 * - If the recipe exists but has no wfcd-requirements entry, return null.
 */
function resolveRecipeRequirementsKeyForOutput(outputCatalogId: CatalogId, reqMap: Record<string, unknown>): CatalogId | null {
    const outPath = catalogIdToLotusPath(outputCatalogId);
    if (!outPath) return null;

    const candidates = (RECIPE_IDS_BY_RESULT_PATH.get(outPath) ?? [])
        .filter((catalogId) => Boolean(reqMap[String(catalogId)]));

    if (candidates.length !== 1) return null;
    return candidates[0];
}

/* =========================================================================================
 * Lotus recipe fallback (WFCD gaps)
 * ========================================================================================= */

type LotusIngredientRow = {
    itemType: string;
    count: number;
};

function safeLotusPathToItemsCatalogId(path: string): CatalogId | null {
    const p = safeString(path);
    if (!p) return null;
    if (!p.startsWith("/Lotus/")) return null;

    const cid = toItemsCatalogId(p);
    // Fail-closed: only accept if it exists in FULL_CATALOG
    if (!FULL_CATALOG.recordsById[cid]) return null;

    return cid;
}

function getAllEntryForCatalogId(catalogId: CatalogId): AllLeanItemLike | null {
    const path = catalogIdToLotusPath(catalogId);
    if (!path) return null;
    return ALL_ITEMS_BY_UNIQUE.get(path) ?? null;
}

function requirementsFromAllOutputEntry(outputCatalogId: CatalogId, options?: { excludeBlueprint?: boolean }): ItemRequirement[] {
    const entry = getAllEntryForCatalogId(outputCatalogId);
    const components = Array.isArray(entry?.components) ? entry.components : [];
    if (components.length === 0) return [];

    const out: ItemRequirement[] = [];
    for (const component of components) {
        const uniqueName = safeString(component?.uniqueName);
        if (!uniqueName) continue;

        const cid = safeLotusPathToItemsCatalogId(uniqueName);
        if (!cid) continue;
        if (options?.excludeBlueprint && isExplicitBlueprintForOutput(cid, outputCatalogId)) continue;

        const count =
            safeCount(component?.itemCount ?? 0)
            || safeCount(component?.count ?? 0)
            || 1;
        if (count <= 0) continue;

        out.push({
            catalogId: canonicalizeComponentCatalogId(cid),
            count
        });
    }

    return normalizeAndFilterSelfEdges(outputCatalogId, out);
}

function getAllBlueprintCatalogIdForOutput(outputCatalogId: CatalogId): CatalogId | null {
    const outputPath = catalogIdToLotusPath(outputCatalogId);
    if (!outputPath) return null;
    const entry = getAllEntryForCatalogId(outputCatalogId);
    const components = Array.isArray(entry?.components) ? entry.components : [];

    const blueprintCandidates = components
        .map((component) => safeString(component?.uniqueName))
        .filter((value): value is string => Boolean(value))
        .map((uniqueName) => safeLotusPathToItemsCatalogId(uniqueName))
        .filter((value): value is CatalogId => Boolean(value))
        .filter((catalogId) => isExplicitBlueprintForOutput(catalogId, outputCatalogId));

    if (blueprintCandidates.length !== 1) return null;
    return blueprintCandidates[0];
}
function getAllRequirementsForRecipeItem(recipeCatalogId: CatalogId): ItemRequirement[] {
    const merged = getMergedRecordForCatalogId(recipeCatalogId);
    if (!merged || !isRecipeLike(merged)) return [];

    const resultPath = getResultItemTypePath(merged);
    if (!resultPath) return [];

    const outputCatalogId = safeLotusPathToItemsCatalogId(resultPath);
    if (!outputCatalogId) return [];

    return requirementsFromAllOutputEntry(outputCatalogId, { excludeBlueprint: true });
}

function extractLotusIngredientsFromMergedRecipe(merged: unknown): LotusIngredientRow[] {
    const data = field(merged, "data") ?? merged ?? null;
    if (!data || typeof data !== "object") return [];

    // Warframe item schemas vary; try several known-ish containers deterministically.
    const candidates = [
        field(data, "Ingredients"),
        field(data, "ingredients"),
        field(data, "mIngredients"),
        field(data, "Recipe"),
        field(data, "recipe")
    ];

    let arr: unknown[] = [];
    for (const c of candidates) {
        if (Array.isArray(c)) {
            arr = c;
            break;
        }
        // Some schemas wrap the list under .ingredients/.Ingredients
        if (c && typeof c === "object") {
            const innerA = field(c, "Ingredients");
            const innerB = field(c, "ingredients");
            if (Array.isArray(innerA)) {
                arr = innerA;
                break;
            }
            if (Array.isArray(innerB)) {
                arr = innerB;
                break;
            }
        }
    }

    if (!Array.isArray(arr) || arr.length === 0) return [];

    const out: LotusIngredientRow[] = [];

    for (const row of arr) {
        if (!row || typeof row !== "object") continue;

        const itemType =
            safeString(field(row, "ItemType")) ??
            safeString(field(row, "itemType")) ??
            safeString(field(row, "type")) ??
            safeString(field(row, "Type")) ??
            null;

        const cnt =
            safeCount(field(row, "ItemCount")) ||
            safeCount(field(row, "itemCount")) ||
            safeCount(field(row, "Count")) ||
            safeCount(field(row, "count")) ||
            0;

        if (!itemType) continue;
        if (cnt <= 0) continue;

        out.push({ itemType, count: cnt });
    }

    return out;
}

function getMergedRecordForCatalogId(catalogId: CatalogId): unknown | null {
    const rec = FULL_CATALOG.recordsById[catalogId];
    if (!rec) return null;

    const raw: unknown = rec.raw as unknown;
    const lotus = field(raw, "rawLotus") ?? null;
    const wfcd = field(raw, "rawWfcd") ?? null;

    // Prefer lotus for recipe ingredient fields when present.
    return lotus ?? wfcd ?? raw ?? null;
}

const RECIPE_IDS_BY_RESULT_PATH = new Map<string, CatalogId[]>();
for (const catalogId of FULL_CATALOG.itemIds ?? []) {
    if (!String(catalogId).startsWith("items:")) continue;
    const merged = getMergedRecordForCatalogId(catalogId);
    if (!merged || !isRecipeLike(merged)) continue;
    const resultPath = getResultItemTypePath(merged);
    if (!resultPath || !safeLotusPathToItemsCatalogId(resultPath)) continue;
    const candidates = RECIPE_IDS_BY_RESULT_PATH.get(resultPath) ?? [];
    candidates.push(catalogId);
    RECIPE_IDS_BY_RESULT_PATH.set(resultPath, candidates);
}
for (const candidates of RECIPE_IDS_BY_RESULT_PATH.values()) {
    candidates.sort((a, b) => String(a).localeCompare(String(b)));
}

function isDirectMarketPurchasableOutput(catalogId: CatalogId): boolean {
    const rec = FULL_CATALOG.recordsById[catalogId];
    if (!rec) return false;

    const raw: unknown = rec.raw as unknown;
    const data =
        field(field(raw, "rawLotus"), "data")
        ?? field(raw, "data")
        ?? null;

    if (!data || typeof data !== "object") return false;

    const regularPrice = Number(field(data, "RegularPrice") ?? 0);
    const premiumPrice = Number(field(data, "PremiumPrice") ?? 0);
    return (Number.isFinite(regularPrice) && regularPrice > 0) || (Number.isFinite(premiumPrice) && premiumPrice > 0);
}

/**
 * Find the unique RecipeItem CatalogId that explicitly produces the given output Lotus path.
 * Fail-closed: if 0 or >1 candidates, return null.
 *
 * This is the key guard that prevents false "recipes" from creating Control Module ingredients.
 */
function findUniqueBlueprintRecipeCatalogIdProducingOutput(outputCatalogId: CatalogId): CatalogId | null {
    const outPath = catalogIdToLotusPath(outputCatalogId);
    if (!outPath) return null;

    const candidates = RECIPE_IDS_BY_RESULT_PATH.get(outPath) ?? [];

    if (candidates.length !== 1) return null;
    return candidates[0];
}

/**
 * WFCD can sometimes present a crafted item as having:
 *   [Blueprint] + [Blueprint ingredients]
 * directly on the output item.
 *
 * This creates the exact double-counting you saw (Ack & Brunt, etc).
 *
 * Fix (deterministic):
 * - If the WFCD component list contains a single recipe item that produces the output,
 *   then the output item's requirements are ONLY that blueprint component (and its count),
 *   and all other WFCD material requirements are ignored at this layer.
 *
 * The blueprint (recipe item) is responsible for its own ingredient list.
 */
function extractBlueprintComponentOnlyForOutput(outputCatalogId: CatalogId, def: unknown): ItemRequirement[] | null {
    const outPath = catalogIdToLotusPath(outputCatalogId);
    if (!outPath) return null;

    const rawComps = field(def, "components");
    const comps = Array.isArray(rawComps) ? rawComps : [];
    if (comps.length === 0) return null;

    const blueprintCandidates: Array<{ cid: CatalogId; count: number }> = [];

    for (const c of comps) {
        const cidVal = field(c, "catalogId");
        const cidRaw = typeof cidVal === "string" ? cidVal : "";
        const cnt = safeCount(field(c, "count") ?? 0);

        if (!cidRaw.startsWith("items:")) continue;
        if (cnt <= 0) continue;

        const cid = cidRaw as CatalogId;
        const merged = getMergedRecordForCatalogId(cid);
        if (!merged || !isRecipeLike(merged)) continue;

        const resultPath = getResultItemTypePath(merged);
        if (!resultPath) continue;

        // The recipe item must explicitly produce this exact output.
        if (resultPath !== outPath) continue;
        if (!hasExplicitRecipeOutput(cid)) continue;

        blueprintCandidates.push({ cid, count: cnt });
    }

    if (blueprintCandidates.length !== 1) return null;

    return [
        {
            catalogId: blueprintCandidates[0].cid,
            count: blueprintCandidates[0].count
        }
    ];
}

function normalizeAndFilterSelfEdges(outputCatalogId: CatalogId, reqs: ItemRequirement[]): ItemRequirement[] {
    const out: ItemRequirement[] = [];

    for (const r of reqs) {
        if (!r) continue;

        const cid = r.catalogId;
        const cnt = safeCount(r.count);

        if (!String(cid).startsWith("items:")) continue;
        if (cnt <= 0) continue;

        // Kill self-recursive edges (e.g., Forma -> Forma).
        if (String(cid) === String(outputCatalogId)) continue;

        out.push({ catalogId: cid, count: cnt });
    }

    return out;
}

function getLotusRecipeRequirementsForRecipeItem(recipeCatalogId: CatalogId): ItemRequirement[] {
    const merged = getMergedRecordForCatalogId(recipeCatalogId);
    if (!merged || !isRecipeLike(merged)) return [];

    const ingredients = extractLotusIngredientsFromMergedRecipe(merged);
    if (ingredients.length === 0) return [];

    const out: ItemRequirement[] = [];

    for (const ing of ingredients) {
        const cid = safeLotusPathToItemsCatalogId(ing.itemType);
        if (!cid) continue;

        const canon = canonicalizeComponentCatalogId(cid);

        out.push({
            catalogId: canon,
            count: ing.count
        });
    }

    return out;
}

function getWikiRecipeRequirements(recipeCatalogId: CatalogId): ItemRequirement[] {
    return getWikiBlueprintRequirements(recipeCatalogId);
}

function getWikiRequirementsForOutputItem(outputCatalogId: CatalogId): ItemRequirement[] {
    return getWikiBlueprintRequirements(outputCatalogId);
}

function toRequirementEdges(
    outputCatalogId: CatalogId,
    reqs: ItemRequirement[],
    provenance: ItemRequirementEdgeProvenance,
): ItemRequirementEdge[] {
    return normalizeAndFilterSelfEdges(outputCatalogId, reqs).map((req) => ({
        ...req,
        provenance
    }));
}

function recipeItemHasMeaningfulRequirements(recipeCatalogId: CatalogId, reqMap: Record<string, unknown>): boolean {
    const def = reqMap[String(recipeCatalogId)];
    if (def && typeof def === "object") {
        const comps = field(def, "components");
        if (Array.isArray(comps) && comps.some((c) => typeof field(c, "catalogId") === "string" && safeCount(field(c, "count") ?? 0) > 0)) {
            return true;
        }
    }

    if (getLotusRecipeRequirementsForRecipeItem(recipeCatalogId).length > 0) return true;
    if (getWikiRecipeRequirements(recipeCatalogId).length > 0) return true;
    if (getAllRequirementsForRecipeItem(recipeCatalogId).length > 0) return true;

    return false;
}

function isExplicitBlueprintForOutput(blueprintCatalogId: CatalogId, outputCatalogId: CatalogId): boolean {
    return hasExplicitRecipeOutput(blueprintCatalogId)
        && getResultItemTypePath(getMergedRecordForCatalogId(blueprintCatalogId)) === catalogIdToLotusPath(outputCatalogId);
}

function getPreferredRecipeForOutput(outputCatalogId: CatalogId) {
    const recipes = getProductionRecipesForOutput(outputCatalogId);
    if (recipes.length === 1) return recipes[0]!;
    // An exported Foundry recipe is directly craftable from its listed materials.
    // Keep other recipes available in the shared planner as separate alternatives.
    const exported = recipes.filter(recipe => recipe.provenance === "public-export");
    return exported.length === 1 ? exported[0]! : null;
}

function getPreferredRecipeForBlueprint(blueprintCatalogId: CatalogId) {
    const recipes = getProductionRecipesForBlueprint(blueprintCatalogId);
    return recipes.length === 1 ? recipes[0]! : null;
}

export function getCraftingBlueprintCatalogIdForOutput(outputCatalogId: CatalogId): CatalogId | null {
    const localRecipe = getPreferredRecipeForOutput(outputCatalogId);
    if (localRecipe) {
        return localRecipe.blueprintRequirements.length === 1
            ? localRecipe.blueprintRequirements[0]!.itemId as CatalogId : null;
    }
    return getPublicCraftingBlueprintCatalogIdForOutput(outputCatalogId);
}

/** Resolve the public identity independently when reconciling local fields. */
export function getPublicCraftingBlueprintCatalogIdForOutput(outputCatalogId: CatalogId): CatalogId | null {
    const reqMap = parseMap(wfcdReqJson);
    const candidates = new Set<CatalogId>();

    const uniqueBlueprint = findUniqueBlueprintRecipeCatalogIdProducingOutput(outputCatalogId);
    if (uniqueBlueprint) {
        candidates.add(uniqueBlueprint);
    }

    const allBlueprint = getAllBlueprintCatalogIdForOutput(outputCatalogId);
    if (allBlueprint) {
        candidates.add(allBlueprint);
    }

    for (const candidate of candidates) {
        if (recipeItemHasMeaningfulRequirements(candidate, reqMap)) {
            return candidate;
        }
    }

    return null;
}

function getCraftingBlueprintEdgeForOutput(outputCatalogId: CatalogId, publicOnly = false): ItemRequirementEdge | null {
    const localRecipe = publicOnly ? null : getPreferredRecipeForOutput(outputCatalogId);
    if (localRecipe) {
        const localBlueprints = localRecipe.blueprintRequirements;
        return localBlueprints.length === 1
            ? { catalogId: localBlueprints[0]!.itemId as CatalogId, count: localBlueprints[0]!.count, provenance: localRecipe.provenance === "alecaframe" ? "alecaframe" : localRecipe.provenance === "public-export" ? "public-export-output-blueprint" : "wfcd-output-blueprint" }
            : null;
    }
    const raw = parseMap(wfcdReqJson);
    const uniqueBlueprint = findUniqueBlueprintRecipeCatalogIdProducingOutput(outputCatalogId);
    if (uniqueBlueprint && recipeItemHasMeaningfulRequirements(uniqueBlueprint, raw)) {
        return {
            catalogId: uniqueBlueprint,
            count: 1,
            provenance: "derived-output-blueprint"
        };
    }

    const allBlueprint = getAllBlueprintCatalogIdForOutput(outputCatalogId);
    if (allBlueprint && recipeItemHasMeaningfulRequirements(allBlueprint, raw)) {
        return {
            catalogId: allBlueprint,
            count: 1,
            provenance: "derived-output-blueprint"
        };
    }

    return null;
}

function getLotusRecipeRequirementsForOutputItem(outputCatalogId: CatalogId, publicOnly = false): ItemRequirement[] {
    const recipeCid = publicOnly ? getPublicCraftingBlueprintCatalogIdForOutput(outputCatalogId) : getCraftingBlueprintCatalogIdForOutput(outputCatalogId);
    if (!recipeCid) return [];

    // IMPORTANT SEMANTICS:
    // Output item requires ONLY its blueprint/recipe item.
    // The blueprint expands to its ingredients.
    return [
        {
            catalogId: recipeCid,
            count: 1
        }
    ];
}

export function resolveItemRequirementGraph(outputCatalogId: CatalogId, options?: { publicOnly?: boolean }): ItemRequirementResolution {
    const raw = parseMap(wfcdReqJson);

    const mergedOutput = getMergedRecordForCatalogId(outputCatalogId);
    const outputIsRecipe = Boolean(mergedOutput && isRecipeLike(mergedOutput));
    const directMarketPurchasable = isDirectMarketPurchasableOutput(outputCatalogId);
    const craftingBlueprintCatalogId = options?.publicOnly ? getPublicCraftingBlueprintCatalogIdForOutput(outputCatalogId) : getCraftingBlueprintCatalogIdForOutput(outputCatalogId);
    const craftingBlueprintEdge = getCraftingBlueprintEdgeForOutput(outputCatalogId, options?.publicOnly);

    // =========================
    // Case 1: Output is itself a recipe item (Blueprint, component recipe, etc.)
    // =========================
    if (outputIsRecipe) {
        const localRecipe = options?.publicOnly ? null : getPreferredRecipeForBlueprint(outputCatalogId) ?? getPreferredRecipeForOutput(outputCatalogId);
        if (localRecipe) {
            const components = [
                ...localRecipe.ingredients.map((ingredient) => ({ catalogId: ingredient.itemId as CatalogId, count: ingredient.count })),
                ...localRecipe.blueprintRequirements.filter((blueprint) => blueprint.itemId !== outputCatalogId)
                    .map((blueprint) => ({ catalogId: blueprint.itemId as CatalogId, count: blueprint.count })),
            ];
            return { outputCatalogId, edges: toRequirementEdges(outputCatalogId, components, localRecipe.provenance), terminalReason: null };
        }
        // Prefer WFCD requirements if keyed by this recipe id.
        const def = raw[String(outputCatalogId)];
        if (def && typeof def === "object") {
            const comps = field(def, "components");
            const componentRows = Array.isArray(comps) ? comps : [];
            const out: ItemRequirement[] = [];

            for (const c of componentRows) {
                const cidValue = field(c, "catalogId");
                const cidRaw = typeof cidValue === "string" ? cidValue : "";
                const cnt = safeCount(field(c, "count") ?? 0);

                if (!cidRaw.startsWith("items:")) continue;
                if (cnt <= 0) continue;

                const cid = canonicalizeComponentCatalogId(cidRaw as CatalogId);

                out.push({
                    catalogId: cid,
                    count: cnt
                });
            }

            return {
                outputCatalogId,
                edges: toRequirementEdges(outputCatalogId, out, "wfcd"),
                terminalReason: null
            };
        }

        // Otherwise, lotus fallback for the recipe item itself.
        const lotusFallback = getLotusRecipeRequirementsForRecipeItem(outputCatalogId);
        if (lotusFallback.length > 0) {
            return {
                outputCatalogId,
                edges: toRequirementEdges(outputCatalogId, lotusFallback, "lotus-recipe"),
                terminalReason: null
            };
        }

        const wikiFallback = getWikiRecipeRequirements(outputCatalogId);
        if (wikiFallback.length > 0) {
            return {
                outputCatalogId,
                edges: toRequirementEdges(outputCatalogId, wikiFallback, "wiki-blueprint"),
                terminalReason: null
            };
        }

        const allFallback = getAllRequirementsForRecipeItem(outputCatalogId);
        if (allFallback.length > 0) {
            return {
                outputCatalogId,
                edges: toRequirementEdges(outputCatalogId, allFallback, "derived-output-blueprint"),
                terminalReason: null
            };
        }

        return {
            outputCatalogId,
            edges: [],
            terminalReason: "unresolved"
        };
    }

    // =========================
    // Case 2: Output is a non-recipe item (weapon, resource, etc.)
    // =========================

    if (directMarketPurchasable && !craftingBlueprintCatalogId) {
        return {
            outputCatalogId,
            edges: [],
            terminalReason: "market"
        };
    }

    const localRecipe = options?.publicOnly ? null : getPreferredRecipeForOutput(outputCatalogId);
    if (localRecipe) {
        // A blueprint expands to its ingredients. Showing those ingredients
        // again under the output would count them twice in a crafting tree.
        const components = localRecipe.blueprintRequirements.length > 0
            ? localRecipe.blueprintRequirements.map((blueprint) => ({ catalogId: blueprint.itemId as CatalogId, count: blueprint.count }))
            : localRecipe.ingredients.map((ingredient) => ({ catalogId: ingredient.itemId as CatalogId, count: ingredient.count }));
        return { outputCatalogId, edges: toRequirementEdges(outputCatalogId, components, localRecipe.provenance), terminalReason: null };
    }

    const localBlueprintRecipe = options?.publicOnly ? null : getPreferredRecipeForBlueprint(outputCatalogId);
    if (localBlueprintRecipe) {
        const components = localBlueprintRecipe.ingredients.map((ingredient) => ({ catalogId: ingredient.itemId as CatalogId, count: ingredient.count }));
        return { outputCatalogId, edges: toRequirementEdges(outputCatalogId, components, localBlueprintRecipe.provenance), terminalReason: null };
    }

    // Primary: WFCD requirements keyed by the output item itself.
    let def = raw[String(outputCatalogId)];

    // Fallback (WFCD): requirements keyed by a recipe that produces the output item.
    if (!def || typeof def !== "object") {
        const recipeKey = resolveRecipeRequirementsKeyForOutput(outputCatalogId, raw);
        if (recipeKey) {
            def = raw[String(recipeKey)];
        }
    }

    // If WFCD yielded a definition, enforce blueprint semantics if the WFCD def includes the blueprint.
    if (def && typeof def === "object") {
        const blueprintOnly = extractBlueprintComponentOnlyForOutput(outputCatalogId, def);
        if (blueprintOnly) {
            return {
                outputCatalogId,
                edges: toRequirementEdges(outputCatalogId, blueprintOnly, "wfcd-output-blueprint"),
                terminalReason: null
            };
        }

        // Otherwise, accept the WFCD component list (but still fail-closed on self-edges).
        const comps = field(def, "components");
        const componentRows = Array.isArray(comps) ? comps : [];
        const out: ItemRequirement[] = [];

        for (const c of componentRows) {
            const cidValue = field(c, "catalogId");
            const cidRaw = typeof cidValue === "string" ? cidValue : "";
            const cnt = safeCount(field(c, "count") ?? 0);

            if (!cidRaw.startsWith("items:")) continue;
            if (cnt <= 0) continue;

            const cid = canonicalizeComponentCatalogId(cidRaw as CatalogId);

            out.push({
                catalogId: cid,
                count: cnt
            });
        }

        return {
            outputCatalogId,
            edges: toRequirementEdges(outputCatalogId, out, "wfcd"),
            terminalReason: null
        };
    }

    // Final fallback order:
    // 1) lotus-derived blueprint/output recipe structure
    // 2) wiki blueprint data
    // If neither exists, the item is treated as terminal here.
    if (craftingBlueprintEdge) {
        return {
            outputCatalogId,
            edges: [craftingBlueprintEdge],
            terminalReason: null
        };
    }

    const lotusOutputFallback = getLotusRecipeRequirementsForOutputItem(outputCatalogId, options?.publicOnly);
    if (lotusOutputFallback.length > 0) {
        return {
            outputCatalogId,
            edges: toRequirementEdges(outputCatalogId, lotusOutputFallback, "derived-output-blueprint"),
            terminalReason: null
        };
    }

    const wikiOutputFallback = getWikiRequirementsForOutputItem(outputCatalogId);
    if (wikiOutputFallback.length > 0) {
        return {
            outputCatalogId,
            edges: toRequirementEdges(outputCatalogId, wikiOutputFallback, "wiki-blueprint"),
            terminalReason: null
        };
    }

    return {
        outputCatalogId,
        edges: [],
        terminalReason: "unresolved"
    };
}

export function getItemRequirements(outputCatalogId: CatalogId, options?: { publicOnly?: boolean }): ItemRequirement[] {
    return resolveItemRequirementGraph(outputCatalogId, options).edges.map(({ catalogId, count }) => ({
        catalogId,
        count
    }));
}
