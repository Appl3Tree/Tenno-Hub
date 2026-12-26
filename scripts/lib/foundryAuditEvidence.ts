import { z } from "zod";
import type { FoundryCandidateClassification } from "../../src/domain/items/foundryRecipePolicy";
import { FarmingCatalogIdSchema, RecipeIngredientSchema } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import { projectExportRecipe, type ExportRecipe } from "./foundryRecipeExports";

export const ORBITER = "orbiter-foundry";
export type FoundryTuple = { blueprintId: string; outputItemId: string; context: string };
export const foundryTupleKey = ({ blueprintId, outputItemId, context }: FoundryTuple) => JSON.stringify([blueprintId, outputItemId, context]);

const CEPHALON_CONFLICT_KEY = foundryTupleKey({
    blueprintId: "items:/Lotus/Types/Recipes/Railjack/RailjackCephalonBlueprint",
    outputItemId: "items:/Lotus/Types/Items/ShipFeatureItems/RailjackCephalonShipFeatureItem",
    context: ORBITER,
});

const expectedSchema = z.object({
    outputQuantity: z.number().int().positive(),
    blueprintCount: z.number().int().positive(),
    consumption: z.enum(["consumed", "reusable"]),
    ingredients: z.array(RecipeIngredientSchema).min(1),
    buildCredits: z.number().int().nonnegative(),
    buildTimeSeconds: z.number().int().nonnegative(),
});
const receiptSchema = z.object({
    blueprintId: FarmingCatalogIdSchema,
    outputItemId: FarmingCatalogIdSchema,
    context: z.string().min(1),
    classification: z.enum([
        "verified_foundry_recipe", "verified_retired_historical_recipe", "non_foundry_delivery_wrapper",
        "modular_vendor_assembly", "direct_purchase_or_grant_no_recipe", "dry_dock_quest_repair",
        "unreleased_or_internal", "unresolved",
    ] satisfies FoundryCandidateClassification[]),
    provenanceTier: z.enum([
        "independent-corroborated",
        "published-plus-disputed-credits",
        "bounded-quest-conflict",
    ]).optional(),
    reviewer: z.string().min(1),
    sources: z.array(z.object({
        url: z.string().url(), revision: z.string().min(1), locator: z.string().min(1), fields: z.array(z.string()).min(1),
    })).min(1),
    expected: expectedSchema.nullable().optional(),
    prerequisites: z.object({ status: z.string().min(1), note: z.string().min(1) }).optional(),
    note: z.string().min(1).optional(),
});
export type FoundryReceipt = z.infer<typeof receiptSchema>;

export function parseFoundryReceipts(input: unknown): Map<string, FoundryReceipt> {
    const indexed = new Map<string, FoundryReceipt>();
    for (const receipt of z.array(receiptSchema).parse(input)) {
        // The original review calls the exported stub internal, not the quest repair itself.
        const row = receipt.context === "dry-dock-quest-repair" && receipt.classification === "unreleased_or_internal"
            ? { ...receipt, classification: "dry_dock_quest_repair" as const }
            : receipt;
        const key = foundryTupleKey(row);
        if (indexed.has(key)) throw new Error(`Duplicate independent receipt: ${key}`);
        indexed.set(key, row);
    }
    return indexed;
}

function sortedIngredients(parts: RequirementRecipe["ingredients"]) {
    return [...parts].sort((a, b) => a.itemId.localeCompare(b.itemId) || a.count - b.count);
}

/** Material comparison is exact and does not hide a duplicate slot by summing the runtime array. */
export function foundryFields(blueprintId: string, recipe: RequirementRecipe) {
    const bp = recipe.blueprints.find((entry) => entry.itemId === blueprintId);
    return {
        outputQuantity: recipe.outputQuantity,
        blueprintCount: bp?.count ?? null,
        consumption: bp?.consumption ?? null,
        ingredients: sortedIngredients(recipe.ingredients),
        buildCredits: recipe.buildCredits,
        buildTimeSeconds: recipe.buildTimeSeconds,
    };
}
type Fields = ReturnType<typeof foundryFields>;

export function differingFoundryFields(a: Fields, b: Fields): (keyof Fields)[] {
    return (Object.keys(a) as (keyof Fields)[]).filter((key) => key === "ingredients"
        ? a.ingredients.length !== b.ingredients.length || a.ingredients.some((part, i) => {
            const other = b.ingredients[i];
            return !other || part.itemId !== other.itemId || part.count !== other.count;
        })
        : a[key] !== b[key]);
}

export function exportFoundryFields(blueprintId: string, exportRow: ExportRecipe): Fields {
    return foundryFields(blueprintId, projectExportRecipe("export", blueprintId, exportRow));
}

const REQUIRED_CLAIMS = [
    "blueprintId", "outputItemId", "context", "outputQuantity", "blueprintCount", "consumption",
    "ingredients", "buildCredits", "buildTimeSeconds", "prerequisites",
];
const MATERIAL_CLAIMS: Readonly<Record<string, true>> = {
    outputQuantity: true, consumption: true, ingredients: true, buildCredits: true, buildTimeSeconds: true,
};

function isIndependentReviewSource(source: FoundryReceipt["sources"][number]): boolean {
    const url = new URL(source.url);
    if (url.hostname === "wiki.warframe.com" || url.hostname === "warframe.fandom.com") {
        return /[?&]oldid=\d+(?:[&#]|$)/.test(url.href) || /\/Special:PermanentLink\/\d+$/.test(url.pathname);
    }
    return url.protocol === "https:" && (url.hostname === "support.warframe.com" || url.hostname === "www.warframe.com");
}

/** The only release exception is the unshipped Cephalon Cy exact tuple. */
export function isBoundedFoundryConflict(tuple: FoundryTuple, receipt: FoundryReceipt | undefined): boolean {
    return foundryTupleKey(tuple) === CEPHALON_CONFLICT_KEY
        && receipt !== undefined && foundryTupleKey(receipt) === CEPHALON_CONFLICT_KEY
        && receipt.classification === "unresolved" && receipt.provenanceTier === "bounded-quest-conflict"
        && !!receipt.note && receipt.sources.filter((source) => source.fields.includes("buildCredits-disputed")).length >= 2;
}

/** Manifest parity is a separate tier, never an independent receipt. */
export function verifyOfficialFoundryProjection(
    tuple: FoundryTuple,
    recipe: RequirementRecipe,
    row: (ExportRecipe & { uniqueName: string }) | undefined,
): string[] {
    if (tuple.context !== ORBITER || !row || `items:${row.uniqueName}` !== tuple.blueprintId
        || `items:${row.resultType}` !== tuple.outputItemId || recipe.outputItemId !== tuple.outputItemId
        || recipe.blueprints.length !== 1 || recipe.blueprints[0]?.itemId !== tuple.blueprintId) {
        return ["No exact official Orbiter blueprint/output pair."];
    }
    return differingFoundryFields(foundryFields(tuple.blueprintId, recipe), exportFoundryFields(tuple.blueprintId, row));
}

/** Pass A source alignment never creates a Pass B receipt. */
export function verifyFoundryEvidence(args: {
    tuple: FoundryTuple;
    proposal: FoundryCandidateClassification;
    recipe: RequirementRecipe | undefined;
    exportFields: Fields | undefined;
    receipts: ReadonlyMap<string, FoundryReceipt>;
}): { classification: FoundryCandidateClassification; status: "reviewed" | "missing-receipt" | "unresolved" | "mismatch"; issues: string[] } {
    const { tuple, proposal, recipe, exportFields, receipts } = args;
    const receipt = receipts.get(foundryTupleKey(tuple));
    const unresolved = (status: "missing-receipt" | "unresolved" | "mismatch", issues: string[]) => ({
        classification: "unresolved" as const, status, issues,
    });
    if (!receipt) return unresolved("missing-receipt", ["No independent receipt for this exact context."]);
    if (foundryTupleKey(receipt) !== foundryTupleKey(tuple)) return unresolved("mismatch", ["Receipt identity does not match its tuple key."]);
    const issues: string[] = [];
    if (receipt.classification === "unresolved") {
        return unresolved(recipe ? "mismatch" : "unresolved", [receipt.note ?? "Marked unresolved by independent receipt."]);
    }
    if (receipt.classification !== proposal) issues.push(`Proposed ${proposal}; receipt says ${receipt.classification}.`);
    const independentSources = receipt.sources.filter(isIndependentReviewSource);
    const independentClaims = new Set(independentSources.flatMap((source) => source.fields));
    const materialRecipe = receipt.classification === "verified_foundry_recipe" || receipt.classification === "verified_retired_historical_recipe";
    if (receipt.classification === "verified_foundry_recipe") {
        if (tuple.context !== ORBITER || !recipe || recipe.outputItemId !== tuple.outputItemId || !recipe.blueprints.some(bp => bp.itemId === tuple.blueprintId)) {
            issues.push("Reviewed active recipe is missing from the Orbiter graph.");
        }
    } else if (recipe) {
        issues.push("Non-active identity appears in the Orbiter graph.");
    }
    if (materialRecipe) {
        const claims = new Set(receipt.sources.flatMap((source) => source.fields));
        const required = receipt.classification === "verified_foundry_recipe"
            ? REQUIRED_CLAIMS
            : REQUIRED_CLAIMS.filter((field) => field !== "prerequisites");
        for (const field of required) if (!claims.has(field)) issues.push(`Receipt has no ${field} evidence.`);
        if (!independentSources.some((source) => source.fields.some((field) => Object.hasOwn(MATERIAL_CLAIMS, field)))) {
            issues.push("Receipt has no independently corroborated recipe field.");
        }
        if (receipt.classification === "verified_foundry_recipe"
            && (!receipt.prerequisites || !independentClaims.has("prerequisites"))) {
            issues.push("Receipt has no independently documented prerequisite decision.");
        }
        const published = recipe ? foundryFields(tuple.blueprintId, recipe) : exportFields;
        if (!receipt.expected || !published) issues.push("No comparable material fields.");
        else issues.push(...differingFoundryFields(published, { ...receipt.expected, ingredients: sortedIngredients(receipt.expected.ingredients) }));
        if (recipe && recipe.blueprints.length !== 1) issues.push("Receipt covers only one exact blueprint requirement.");
    } else if (!independentClaims.has("classification") && !independentClaims.has("context")) {
        issues.push("Receipt has no independent evidence of the acquisition context.");
    }
    return issues.length > 0
        ? unresolved("mismatch", issues)
        : { classification: receipt.classification, status: "reviewed", issues: [] };
}
