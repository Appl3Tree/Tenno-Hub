import { z } from "zod";

export const FARMING_DATA_SCHEMA_VERSION = 2 as const;

export const LotusPathSchema = z.string().min(8).refine(
    (path) => path.startsWith("/Lotus/") && !path.includes("\\") && !/(^|\/)\.{1,2}(\/|$)/.test(path),
    "Expected a safe, exact Lotus path.",
);

export const FarmingCatalogIdSchema = z.string().regex(
    /^(items|mods|modsets|rivens):\/Lotus\//,
    "Expected an exact catalog ID with a Lotus path.",
);

export const FarmingSourceSchema = z.enum([
    "official",
    "alecaframe",
    "wfcd",
    "public-export",
    "warframe-wiki",
    "fandom-wiki",
    "overframe",
    "maintainer",
]);

export const SourceEvidenceSchema = z.object({
    source: FarmingSourceSchema,
    dataset: z.string().min(1),
    recordPath: LotusPathSchema.optional(),
    recordKey: z.string().min(1).optional(),
    field: z.string().min(1).optional(),
    sourceUrl: z.string().url().optional(),
    sourceRevision: z.string().min(1).optional(),
    retrievedAt: z.string().datetime({ offset: true }).optional(),
    locator: z.string().min(1).optional(),
    authorityLabel: z.string().min(1).optional(),
    confidence: z.enum(["verified", "inferred", "unknown"]),
}).strict();

export const ItemAliasSchema = z.object({
    value: z.string().min(1),
    scope: z.enum(["exact-source", "contextual", "display-only"]),
    rationale: z.string().min(1),
    evidence: SourceEvidenceSchema,
}).strict();

export const CanonicalFarmingItemSchema = z.object({
    catalogId: FarmingCatalogIdSchema,
    lotusPath: LotusPathSchema,
    displayName: z.string().min(1).nullable(),
    kind: z.enum(["item", "blueprint", "resource", "currency", "component", "mod", "arcane", "consumable", "other", "unclassified"]),
    categories: z.array(z.string().min(1)),
    aliases: z.array(ItemAliasSchema),
    evidence: z.array(SourceEvidenceSchema).min(1),
}).strict().superRefine((item, context) => {
    if (!item.catalogId.endsWith(`:${item.lotusPath}`)) {
        context.addIssue({ code: "custom", message: "Catalog ID must preserve its exact Lotus path.", path: ["catalogId"] });
    }
});

export const RecipeIngredientSchema = z.object({
    itemId: FarmingCatalogIdSchema,
    count: z.number().int().positive(),
}).strict();

export const BlueprintRequirementSchema = z.object({
    itemId: FarmingCatalogIdSchema,
    count: z.number().int().positive(),
    consumedOnBuild: z.enum(["yes", "no", "unknown"]),
}).strict();

export const CraftingPrerequisiteSchema = z.object({
    kind: z.enum(["quest", "node", "syndicate-rank", "mastery", "clan-research", "steel-path", "item-balance", "other", "unknown"]),
    id: z.string().min(1),
    minimum: z.number().nonnegative().nullable().optional(),
}).strict();

export const NormalizedRecipeSchema = z.object({
    id: z.string().min(1),
    outputItemId: FarmingCatalogIdSchema,
    outputQuantity: z.number().int().positive(),
    runsPerAction: z.number().int().positive(),
    blueprintRequirements: z.array(BlueprintRequirementSchema),
    ingredients: z.array(RecipeIngredientSchema),
    craftingCredits: z.number().nonnegative().nullable(),
    craftingTimeSeconds: z.number().nonnegative().nullable(),
    prerequisites: z.array(CraftingPrerequisiteSchema),
    evidence: z.array(SourceEvidenceSchema).min(1),
}).strict();

/**
 * Compact public snapshot of the recipe facts preserved by WFCD All.json.
 * Components intentionally remain unsplit here; the runtime adapter uses the
 * exact item/blueprint identity graph to classify blueprint inputs.
 */
export const WfcdCraftingProductSchema = z.object({
    id: z.string().min(1),
    outputItemId: FarmingCatalogIdSchema,
    outputQuantity: z.number().int().positive().nullable(),
    components: z.array(RecipeIngredientSchema),
    buildCredits: z.number().nonnegative().nullable(),
    buildTimeSeconds: z.number().nonnegative().nullable(),
    blueprintConsumed: z.boolean().nullable(),
    sourceCategory: z.string().min(1),
}).strict();

export const WfcdCraftingProductsSchema = z.object({
    schemaVersion: z.literal(1),
    source: z.literal("wfcd"),
    dataset: z.literal("external/warframe-items/raw/All.json"),
    observedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    sha256: z.string().regex(/^[a-f0-9]{64}$/i),
    sourceUrl: z.string().url(),
    maintainerOverrideRevision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    appliedOverrideCount: z.number().int().nonnegative().optional(),
    recipes: z.array(WfcdCraftingProductSchema),
}).strict();

export type WfcdCraftingProduct = z.infer<typeof WfcdCraftingProductSchema>;
export type WfcdCraftingProducts = z.infer<typeof WfcdCraftingProductsSchema>;

export const AcquisitionContextSchema = z.object({
    tableId: z.string().min(1).optional(),
    nodeId: z.string().min(1).optional(),
    enemyId: z.string().min(1).optional(),
    vendorId: z.string().min(1).optional(),
    baseRelicId: z.string().min(1).optional(),
    refinement: z.enum(["intact", "exceptional", "flawless", "radiant", "unrefinable"]).optional(),
    rotation: z.string().min(1).optional(),
    bountyStage: z.number().int().positive().optional(),
    bountyTier: z.string().min(1).optional(),
    stageLabel: z.string().min(1).optional(),
    gameMode: z.string().min(1).optional(),
    isEvent: z.boolean().optional(),
    locationLabel: z.string().min(1).optional(),
    variant: z.string().min(1).optional(),
    difficulty: z.string().min(1).optional(),
    availabilityWindow: z.string().min(1).optional(),
}).strict();

export const AcquisitionChanceSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("known"), value: z.number().min(0).max(1), semantics: z.enum(["independent-roll", "table-slot", "guaranteed"]) }).strict(),
    z.object({
        kind: z.literal("conditional"),
        value: z.number().min(0).max(1),
        semantics: z.enum(["independent-roll", "table-slot"]),
        condition: z.string().min(1),
        trigger: z.discriminatedUnion("kind", [
            z.object({ kind: z.literal("known"), value: z.number().min(0).max(1), semantics: z.enum(["independent-roll", "table-slot", "guaranteed"]) }).strict(),
            z.object({ kind: z.literal("unknown"), reason: z.string().min(1) }).strict(),
        ]),
    }).strict(),
    z.object({ kind: z.literal("unknown"), reason: z.string().min(1),
        reasonCode: z.enum(["not-published", "unresolved"]).optional() }).strict(),
]);

export const FarmingCurrencyIdSchema = z.union([
    z.literal("currency:credits"),
    z.literal("currency:endo"),
    z.literal("currency:platinum"),
    z.literal("currency:regal-aya"),
    z.literal("currency:nightwave-cred"),
    z.literal("currency:judgement-points"),
    z.string().regex(/^currency:standing\/[a-z0-9-]+$/),
]);

export const CurrencyCostSchema = z.object({
    currencyId: z.union([FarmingCatalogIdSchema, FarmingCurrencyIdSchema]).nullable(),
    amount: z.number().nonnegative().nullable(),
}).strict();

export const ResolvedRewardAliasSchema = z.object({
    value: z.string().min(1),
    scope: z.literal("exact-source"),
    sourceDataset: z.string().min(1),
    rationale: z.string().min(1),
    evidence: SourceEvidenceSchema,
}).strict();

export const SourceDisagreementSchema = z.object({
    field: z.string().min(1),
    acceptedValue: z.string().min(1),
    acceptedAuthority: z.string().min(1),
    competingValue: z.string().min(1),
    competingSources: z.array(z.string().min(1)).min(1),
    rationale: z.string().min(1),
    reviewedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
}).strict();

export const TradeEligibilitySchema = z.enum([
    "tradable",
    "untradable",
    "part-or-bp-only",
    "unknown",
]);

export const RouteRepeatabilitySchema = z.enum([
    "repeatable",
    "one-time",
    "weekly",
    "daily",
    "event-limited",
    "unknown",
]);

export const AcquisitionRouteSchema = z.object({
    id: z.string().min(1),
    rewardItemId: FarmingCatalogIdSchema,
    rewardAlias: ResolvedRewardAliasSchema,
    sourceId: z.string().min(1),
    sourceKind: z.enum(["mission", "enemy", "relic", "vendor", "quest", "clan", "market", "invasion", "alert", "circuit", "nightwave", "event", "crafting", "other", "unknown"]),
    context: AcquisitionContextSchema,
    quantityMin: z.number().int().positive().nullable(),
    quantityMax: z.number().int().positive().nullable(),
    rewardDurationSeconds: z.number().int().positive().optional(),
    refinementCostFromIntact: z.number().int().positive().optional(),
    chance: AcquisitionChanceSchema,
    inputDisposition: z.enum(["none", "known", "partially-known", "unknown"]),
    inputs: z.array(z.object({ itemId: FarmingCatalogIdSchema, count: z.number().int().positive() }).strict()),
    costsDisposition: z.enum(["none", "known", "partially-known", "unknown"]),
    costs: z.array(CurrencyCostSchema),
    prerequisitesDisposition: z.enum(["none", "known", "partially-known", "unknown"]),
    prerequisites: z.array(CraftingPrerequisiteSchema),
    availability: z.enum(["available", "temporarily-unavailable", "retired", "unknown"]),
    tradeEligibility: TradeEligibilitySchema.optional(),
    repeatability: RouteRepeatabilitySchema.optional(),
    disagreements: z.array(SourceDisagreementSchema).optional(),
    evidence: z.array(SourceEvidenceSchema).min(1),
}).strict().superRefine((route, context) => {
    if (route.refinementCostFromIntact !== undefined) {
        const expected = { exceptional: 25, flawless: 50, radiant: 100 };
        const refinement = route.context.refinement;
        if (route.sourceKind !== "relic" || !refinement || !(refinement in expected)
            || route.refinementCostFromIntact !== expected[refinement as keyof typeof expected]) {
            context.addIssue({ code: "custom", message: "Refinement cost must match the relic quality.", path: ["refinementCostFromIntact"] });
        }
    }
    if (route.quantityMin !== null && route.quantityMax !== null && route.quantityMax < route.quantityMin) {
        context.addIssue({ code: "custom", message: "Maximum reward quantity cannot be less than minimum quantity.", path: ["quantityMax"] });
    }
});

export const SourceManifestEntrySchema = z.object({
    source: FarmingSourceSchema,
    dataset: z.string().min(1),
    sha256: z.string().regex(/^[a-f0-9]{64}$/i).nullable(),
    observedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    sourceUrl: z.string().url().optional(),
    licenseDisposition: z.enum(["permitted", "local-only", "needs-review"]),
}).strict();

export const NormalizedFarmingDataSchema = z.object({
    schemaVersion: z.literal(FARMING_DATA_SCHEMA_VERSION),
    sources: z.array(SourceManifestEntrySchema),
    items: z.array(CanonicalFarmingItemSchema),
    recipes: z.array(NormalizedRecipeSchema),
    acquisitionRoutes: z.array(AcquisitionRouteSchema),
}).strict();

export const NormalizedAcquisitionRoutesSchema = z.object({
    schemaVersion: z.literal(FARMING_DATA_SCHEMA_VERSION),
    sources: z.array(SourceManifestEntrySchema),
    acquisitionRoutes: z.array(AcquisitionRouteSchema),
}).strict();

export type FarmingCatalogId = z.infer<typeof FarmingCatalogIdSchema>;
export type FarmingSource = z.infer<typeof FarmingSourceSchema>;
export type SourceEvidence = z.infer<typeof SourceEvidenceSchema>;
export type CraftingPrerequisite = z.infer<typeof CraftingPrerequisiteSchema>;
export type SourceDisagreement = z.infer<typeof SourceDisagreementSchema>;
export type TradeEligibility = z.infer<typeof TradeEligibilitySchema>;
export type RouteRepeatability = z.infer<typeof RouteRepeatabilitySchema>;
export type CanonicalFarmingItem = z.infer<typeof CanonicalFarmingItemSchema>;
export type NormalizedRecipe = z.infer<typeof NormalizedRecipeSchema>;
export type AcquisitionRoute = z.infer<typeof AcquisitionRouteSchema>;
export type SourceManifestEntry = z.infer<typeof SourceManifestEntrySchema>;
export type NormalizedAcquisitionRouteDataset = z.infer<typeof NormalizedAcquisitionRoutesSchema>;
export type NormalizedFarmingData = z.infer<typeof NormalizedFarmingDataSchema>;

export type FarmingDataIssue = {
    severity: "error" | "warning";
    code: "duplicate-item-id" | "duplicate-item-path" | "duplicate-recipe-id" | "duplicate-acquisition-route-id" | "dangling-output" | "dangling-ingredient" | "dangling-blueprint" | "dangling-reward" | "dangling-input" | "dangling-currency" | "recipe-cycle";
    entityId: string;
    relatedId?: string;
};

export type ReverseRecipeDependency = {
    recipeId: string;
    outputItemId: FarmingCatalogId;
    countPerAction: number;
};

export function buildReverseRecipeDependencies(recipes: NormalizedRecipe[]): Record<string, ReverseRecipeDependency[]> {
    const reverse: Record<string, ReverseRecipeDependency[]> = {};
    for (const recipe of recipes) {
        const counts = new Map<FarmingCatalogId, number>();
        for (const ingredient of recipe.ingredients) {
            counts.set(ingredient.itemId, (counts.get(ingredient.itemId) ?? 0) + ingredient.count);
        }
        for (const [itemId, countPerAction] of counts) {
            (reverse[itemId] ??= []).push({ recipeId: recipe.id, outputItemId: recipe.outputItemId, countPerAction });
        }
    }
    for (const dependencies of Object.values(reverse)) {
        dependencies.sort((a, b) => a.outputItemId.localeCompare(b.outputItemId) || a.recipeId.localeCompare(b.recipeId));
    }
    return reverse;
}

export function auditNormalizedFarmingData(data: NormalizedFarmingData): FarmingDataIssue[] {
    const issues: FarmingDataIssue[] = [];
    const itemIds = new Set<string>();
    const itemPaths = new Set<string>();
    for (const item of data.items) {
        if (itemIds.has(item.catalogId)) issues.push({ severity: "error", code: "duplicate-item-id", entityId: item.catalogId });
        if (itemPaths.has(item.lotusPath)) issues.push({ severity: "error", code: "duplicate-item-path", entityId: item.catalogId });
        itemIds.add(item.catalogId);
        itemPaths.add(item.lotusPath);
    }

    const recipeIds = new Set<string>();
    const dependenciesByOutput = new Map<string, Set<string>>();
    for (const recipe of data.recipes) {
        if (recipeIds.has(recipe.id)) issues.push({ severity: "error", code: "duplicate-recipe-id", entityId: recipe.id });
        recipeIds.add(recipe.id);
        if (!itemIds.has(recipe.outputItemId)) issues.push({ severity: "error", code: "dangling-output", entityId: recipe.id, relatedId: recipe.outputItemId });
        const dependencies = dependenciesByOutput.get(recipe.outputItemId) ?? new Set<string>();
        for (const ingredient of recipe.ingredients) {
            if (!itemIds.has(ingredient.itemId)) issues.push({ severity: "error", code: "dangling-ingredient", entityId: recipe.id, relatedId: ingredient.itemId });
            dependencies.add(ingredient.itemId);
        }
        for (const blueprint of recipe.blueprintRequirements) {
            if (!itemIds.has(blueprint.itemId)) issues.push({ severity: "error", code: "dangling-blueprint", entityId: recipe.id, relatedId: blueprint.itemId });
            dependencies.add(blueprint.itemId);
        }
        dependenciesByOutput.set(recipe.outputItemId, dependencies);
    }

    const acquisitionRouteIds = new Set<string>();
    for (const route of data.acquisitionRoutes) {
        if (acquisitionRouteIds.has(route.id)) issues.push({ severity: "error", code: "duplicate-acquisition-route-id", entityId: route.id });
        acquisitionRouteIds.add(route.id);
        if (!itemIds.has(route.rewardItemId)) issues.push({ severity: "error", code: "dangling-reward", entityId: route.id, relatedId: route.rewardItemId });
        for (const input of route.inputs) {
            if (!itemIds.has(input.itemId)) issues.push({ severity: "error", code: "dangling-input", entityId: route.id, relatedId: input.itemId });
        }
        for (const cost of route.costs) {
            if (cost.currencyId && !cost.currencyId.startsWith("currency:") && !itemIds.has(cost.currencyId)) {
                issues.push({ severity: "error", code: "dangling-currency", entityId: route.id, relatedId: cost.currencyId });
            }
        }
    }

    const recipeOutputs = new Set(data.recipes.map((recipe) => recipe.outputItemId));
    const visited = new Set<string>();
    const active = new Set<string>();
    const reportedCycles = new Set<string>();
    const visit = (itemId: string): void => {
        if (active.has(itemId)) {
            const cycleKey = [...active, itemId].join(" -> ");
            if (!reportedCycles.has(cycleKey)) {
                reportedCycles.add(cycleKey);
                issues.push({ severity: "error", code: "recipe-cycle", entityId: itemId, relatedId: cycleKey });
            }
            return;
        }
        if (visited.has(itemId)) return;
        visited.add(itemId);
        active.add(itemId);
        for (const dependencyId of dependenciesByOutput.get(itemId) ?? []) {
            if (recipeOutputs.has(dependencyId)) visit(dependencyId);
        }
        active.delete(itemId);
    };
    for (const outputId of recipeOutputs) visit(outputId);

    return issues;
}
