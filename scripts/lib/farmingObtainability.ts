import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

type Citation = Readonly<{ url: string; locator: string }>;
type EndedAcquisition = Readonly<{ method: string; acquisition: Citation; conclusion: Citation }>;
type HistoricalInput = Readonly<{ itemId: string; count: number; sources: readonly [EndedAcquisition, ...EndedAcquisition[]] }>;
export type HistoricalCraftingProof = Readonly<{
    outputItemId: string;
    reusableBlueprint: HistoricalInput;
    eventIngredients: readonly HistoricalInput[];
}>;
type HistoricalCraft = {
    recipeId: string;
    status: "owned-blueprint-required" | "retired-event-required";
    blueprint?: HistoricalInput;
    ingredients: readonly HistoricalInput[];
};
type HistoricalRecipeAssessment = HistoricalCraft | { missingBlueprints: string[]; missingIngredients: string[] };

const PYRUS_END = { url: "https://wiki.warframe.com/w/The_Pyrus_Project?oldid=2660288", locator: "The Pyrus Project#Lead" };
const NORA_MIX_7 = "https://wiki.warframe.com/w/Nightwave/Nora%27s_Mix_Volume_7?oldid=2815355";
const BELLY_OF_THE_BEAST = "https://wiki.warframe.com/w/Operation:_Belly_of_the_Beast?oldid=2824461";

// Exact ExportRecipes blueprint/output pairs. These attest to ended distributions, not to a live rerun or any player's inventory.
export const VERIFIED_HISTORICAL_CRAFTING: readonly HistoricalCraftingProof[] = [
    {
        outputItemId: "items:/Lotus/Types/Items/RelayRebuild/PhaseOneClanItem",
        reusableBlueprint: {
            itemId: "items:/Lotus/Types/Recipes/Components/RelayThermicStrutBlueprint",
            count: 1,
            sources: [{
                method: "Receive Cressa Tal's inbox message during The Pyrus Project",
                acquisition: { url: "https://wiki.warframe.com/w/Relay_Strut_Component?oldid=2660284", locator: "Relay Strut Component#Acquisition" },
                conclusion: PYRUS_END,
            }],
        },
        eventIngredients: [{
            itemId: "items:/Lotus/Types/Items/RelayRebuild/PhaseThreeEarthEssence",
            count: 15,
            sources: [{
                method: "Defeat enemies or break containers during The Pyrus Project",
                acquisition: { url: "https://wiki.warframe.com/w/Trembera_Essence?oldid=2660277", locator: "Trembera Essence#Acquisition" },
                conclusion: PYRUS_END,
            }],
        }],
    },
    {
        outputItemId: "items:/Lotus/Types/Restoratives/Consumable/StalkerBall",
        reusableBlueprint: {
            itemId: "items:/Lotus/Types/Recipes/Components/StalkerBallBlueprint",
            count: 1,
            sources: [
                {
                    method: "Reach Rank 6 in Nightwave: Nora's Mix Volume 7",
                    acquisition: { url: NORA_MIX_7, locator: "Nightwave/Nora's Mix Volume 7#Ranking_Rewards" },
                    conclusion: { url: NORA_MIX_7, locator: "Nightwave/Nora's Mix Volume 7#Lead" },
                },
                {
                    method: "Past Operation: Belly of the Beast offer for 40 Volatile Motes",
                    acquisition: { url: BELLY_OF_THE_BEAST, locator: "Operation: Belly of the Beast#Commit_Volatile_Motes" },
                    conclusion: { url: BELLY_OF_THE_BEAST, locator: "Operation: Belly of the Beast#Event_Appearances" },
                },
            ],
        },
        eventIngredients: [],
    },
];

type Item = { displayName: string | null; categories: readonly string[] };
type Proof = { kind: "direct" | "craft" | "owned-relic"; id: string; access: number };
type Input = { ids: readonly string[]; items: Record<string, Item>; recipes: Record<string, RequirementRecipe[]>;
    routes: readonly AcquisitionRoute[]; internal: ReadonlySet<string>; inherent: ReadonlySet<string>; unavailable: ReadonlySet<string>;
    completedPrereqs?: Readonly<Record<string, boolean>>; vaultedRelics?: ReadonlySet<string>;
    historicalCrafting?: readonly HistoricalCraftingProof[] };
type Failure = { reason: "missing-blueprint" | "missing-ingredient" | "unresolved-recipe" | "unknown" | "unavailable" | HistoricalCraft["status"]; blockers: string[] };

const sorted = (values: Iterable<string>) => [...new Set(values)].sort();
const routeDependencies = (route: AcquisitionRoute) => sorted([
    ...(route.sourceKind === "relic" && route.context.baseRelicId ? [route.context.baseRelicId] : route.inputs.map((input) => input.itemId)),
    ...route.costs.flatMap((cost) => cost.currencyId && /^(items|mods|modsets|rivens):/.test(cost.currencyId) ? [cost.currencyId] : []),
]);
const recipeDependencies = (recipe: RequirementRecipe) => sorted([...recipe.blueprints, ...recipe.ingredients].map((part) => part.itemId));

/** Prove reachability from supported routes, then from recipes whose entire input set is proven.
 * Access ranks prefer permanent (3), scheduled (2), unknown timing (1) and locked (0).
 * An unknown time or prerequisite never establishes current access. */
export function auditFarmingObtainability(input: Input) {
    const routes = new Map<string, AcquisitionRoute[]>();
    const dependents = new Map<string, Set<string>>();
    const addDependency = (dependency: string, output: string) => {
        const rows = dependents.get(dependency) ?? new Set<string>(); rows.add(output); dependents.set(dependency, rows);
    };
    for (const route of input.routes) {
        if (route.sourceKind === "unknown" || route.sourceKind === "crafting" || route.availability === "retired"
            || !route.evidence.some((e) => e.confidence !== "unknown")
            || (route.chance.kind === "known" && route.chance.value === 0)) continue;
        const rows = routes.get(route.rewardItemId) ?? []; rows.push(route); routes.set(route.rewardItemId, rows);
        for (const dep of routeDependencies(route)) addDependency(dep, route.rewardItemId);
    }
    for (const [output, recipes] of Object.entries(input.recipes)) {
        for (const recipe of recipes) for (const dep of recipeDependencies(recipe)) addDependency(dep, output);
    }
    const proofs = new Map<string, Proof>();
    for (const id of input.vaultedRelics ?? []) proofs.set(id, { kind: "owned-relic", id, access: -2 });
    const queue = [...new Set([...routes.keys(), ...Object.keys(input.recipes)])].sort();
    const queued = new Set(queue);
    const routeAccess = (route: AcquisitionRoute) => {
        const availability = classifyRouteAvailability(route);
        if (route.prerequisites.some((gate) => input.completedPrereqs?.[gate.id] === false)) return -1;
        return availability === "currently-inaccessible" ? 0 : availability === "event-limited" || availability === "rotational" || availability === "vaulted" ? 2
            : availability === "permanent" ? 3 : 1;
    };
    // The production adapter has no evidence for blueprint-free Foundry recipes.
    // A WFCD component named like a blueprint alone does not prove a usable recipe.
    const validRecipe = (r: RequirementRecipe) => r.outputQuantity !== null && r.outputQuantity > 0
        && r.blueprints.length > 0;
    const candidates = (id: string): Proof[] => {
        const result: Proof[] = [];
        for (const route of routes.get(id) ?? []) {
            const deps = routeDependencies(route).map((dep) => proofs.get(dep));
            if (deps.every((dep) => dep !== undefined)) result.push({ kind: "direct", id: route.id,
                access: Math.min(routeAccess(route), ...deps.map((dep) => dep!.access)) });
        }
        for (const recipe of input.recipes[id] ?? []) {
            if (!validRecipe(recipe)) continue;
            const deps = recipeDependencies(recipe).map((dep) => proofs.get(dep));
            if (deps.every((dep) => dep !== undefined)) result.push({ kind: "craft", id: recipe.id,
                access: Math.min(3, ...deps.map((dep) => dep!.access)) });
        }
        return result.sort((a, b) => b.access - a.access || Number(a.kind === "craft") - Number(b.kind === "craft") || a.id.localeCompare(b.id));
    };
    for (let index = 0; index < queue.length; index++) {
        const id = queue[index]!; queued.delete(id);
        if (input.internal.has(id) || input.inherent.has(id) || input.unavailable.has(id)) continue;
        const options = candidates(id); const best = options[0];
        if (!best) continue;
        const previous = proofs.get(id);
        // Only a stronger access proof can change downstream reachability.
        if (previous && previous.access >= best.access) continue;
        proofs.set(id, best);
        for (const dependent of dependents.get(id) ?? []) if (!queued.has(dependent)) { queue.push(dependent); queued.add(dependent); }
    }
    // Account for an ended distribution only on the exact Foundry path that uses it.
    // Never insert it into `proofs`: it cannot pay for an offer or supply another recipe.
    const historicalByRecipe = new Map<RequirementRecipe, HistoricalRecipeAssessment>();
    const historicalByOutput = new Map<string, HistoricalCraft[]>();
    // A current route with unpaid inputs is unresolved, not evidence that all distribution ended.
    const canExplainFromHistory = (id: string) => !proofs.has(id) && !routes.has(id)
        && !input.recipes[id]?.some(validRecipe) && !input.internal.has(id) && !input.inherent.has(id);
    const lacksReachableSource = (id: string) => (proofs.get(id)?.access ?? 0) < 2;
    for (const evidence of input.historicalCrafting ?? []) {
        const { outputItemId, reusableBlueprint, eventIngredients } = evidence;
        for (const recipe of input.recipes[outputItemId] ?? []) {
            const bp = recipe.blueprints[0];
            if (!validRecipe(recipe) || recipe.outputItemId !== outputItemId || recipe.blueprints.length !== 1
                || bp?.consumption !== "reusable" || bp.itemId !== reusableBlueprint.itemId || bp.count !== reusableBlueprint.count
                || !eventIngredients.every((expected) => recipe.ingredients.some((part) =>
                    part.itemId === expected.itemId && part.count === expected.count))) continue;

            const blueprint = canExplainFromHistory(bp.itemId) ? reusableBlueprint : undefined;
            const ingredients = eventIngredients.filter(({ itemId }) => canExplainFromHistory(itemId));
            if (!blueprint && !ingredients.length) continue;
            const missingBlueprints = !blueprint && lacksReachableSource(bp.itemId) ? [bp.itemId] : [];
            const missingIngredients = recipe.ingredients.filter(({ itemId }) => lacksReachableSource(itemId)
                && !ingredients.some((part) => part.itemId === itemId)).map(({ itemId }) => itemId);
            if (missingBlueprints.length || missingIngredients.length) {
                historicalByRecipe.set(recipe, { missingBlueprints, missingIngredients });
            } else {
                const craft: HistoricalCraft = { recipeId: recipe.id, status: ingredients.length ? "retired-event-required" : "owned-blueprint-required",
                    ...(blueprint ? { blueprint } : {}), ingredients };
                historicalByRecipe.set(recipe, craft);
                const paths = historicalByOutput.get(outputItemId);
                if (paths) paths.push(craft);
                else historicalByOutput.set(outputItemId, [craft]);
            }
        }
    }

    const failure = (id: string, visiting: Set<string>): Failure => {
        if (visiting.has(id)) return { reason: "unresolved-recipe", blockers: [id] };
        if (input.unavailable.has(id)) return { reason: "unavailable", blockers: [id] };
        if (input.internal.has(id) || input.inherent.has(id)) return { reason: "unresolved-recipe", blockers: [id] };
        const recipes = input.recipes[id];
        const directRoutes = routes.get(id);
        if (!recipes?.length && !directRoutes?.length) return { reason: "unknown", blockers: [id] };
        const missing = new Map<string, "blueprint" | "ingredient">();
        const needIngredient = (dep: string) => { if (!missing.has(dep)) missing.set(dep, "ingredient"); };
        for (const recipe of recipes ?? []) {
            if (!validRecipe(recipe)) continue;
            const historical = historicalByRecipe.get(recipe);
            if (historical) {
                if ("status" in historical) continue;
                for (const dep of historical.missingBlueprints) missing.set(dep, "blueprint");
                for (const dep of historical.missingIngredients) needIngredient(dep);
            } else {
                for (const { itemId } of recipe.blueprints) if (!proofs.has(itemId)) missing.set(itemId, "blueprint");
                for (const { itemId } of recipe.ingredients) if (!proofs.has(itemId)) needIngredient(itemId);
            }
        }
        for (const route of directRoutes ?? []) {
            for (const dep of routeDependencies(route)) if (!proofs.has(dep)) needIngredient(dep);
        }
        if (missing.size) {
            visiting.add(id);
            let reason: Failure["reason"] = "missing-ingredient";
            const blockers = new Set<string>();
            for (const [dep, kind] of missing) {
                const nested = proofs.has(dep) ? undefined : failure(dep, visiting);
                if (kind === "blueprint" || nested?.reason === "missing-blueprint") reason = "missing-blueprint";
                if (nested?.blockers.length) for (const blocker of nested.blockers) blockers.add(blocker);
                else blockers.add(dep);
            }
            visiting.delete(id);
            return { reason, blockers: [...blockers].sort() };
        }
        const historical = historicalByOutput.get(id);
        if (historical) return { reason: historical.some((path) => path.status === "owned-blueprint-required")
            ? "owned-blueprint-required" : "retired-event-required", blockers: [] };
        if (recipes?.length && !recipes.some(validRecipe)) return { reason: "unresolved-recipe", blockers: [id] };
        return { reason: "unknown", blockers: [id] };
    };
    const rows = [...input.ids].sort().map((id) => {
        const item = input.items[id]; const proof = proofs.get(id); const options = candidates(id);
        const historicalCrafts = historicalByOutput.get(id);
        const fail = proof || input.internal.has(id) || input.inherent.has(id) || input.unavailable.has(id) ? null : failure(id, new Set());
        const status = input.internal.has(id) ? "internal" : input.inherent.has(id) ? "inherent" : input.unavailable.has(id) ? "unavailable"
            : proof ? proof.access === -2 ? "vaulted-relic-required" : proof.access === -1 ? "progression-locked" : proof.access === 0 ? "currently-inaccessible" : proof.access === 2 ? "event-or-rotation"
                : options.length > 1 ? "alternative" : proof.kind === "direct" ? "direct" : "craftable"
                : fail!.reason;
        return { id, name: item?.displayName ?? null, categories: [...(item?.categories ?? [])].sort(), status,
            proof: proof ? { kind: proof.kind, id: proof.id, access: proof.access } : null,
            blockers: fail?.blockers ?? [], alternatives: options.length,
            ...(historicalCrafts ? { historicalCrafts } : {}) };
    });
    const impact = new Map<string, Set<string>>();
    for (const row of rows) {
        if (row.proof || ["internal", "inherent", "unavailable"].includes(row.status)) continue;
        for (const blocker of row.blockers) {
            const roots = impact.get(blocker) ?? new Set<string>(); roots.add(row.id); impact.set(blocker, roots);
        }
    }
    const count = (list: typeof rows) => {
        const result: Record<string, number> = {};
        for (const row of list) result[row.status] = (result[row.status] ?? 0) + 1;
        return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
    };
    const blueprintIds = new Set(Object.values(input.recipes).flat().flatMap((r) => r.blueprints.map((b) => b.itemId)));
    const categories = ["Warframes", "Primary", "Secondary", "Melee", "Sentinels", "Pets", "Resources", "Components"];
    const byCategory = Object.fromEntries(categories.map((category) => {
        const subset = rows.filter((row) => row.categories.includes(category));
        return [category, { total: subset.length, byStatus: count(subset) }];
    }));
    const prime = rows.filter((row) => row.categories.includes("Warframes") && / Prime$/.test(row.name ?? ""));
    const blueprints = rows.filter((row) => blueprintIds.has(row.id) || /\bBlueprint$/i.test(row.name ?? ""));
    return { schemaVersion: 1, methodology: "Exact catalog IDs. A supported route requires evidence and all catalog inputs. A recipe requires every blueprint and ingredient recursively. Verified ended blueprint and material sources are recorded per recipe and never satisfy current reachability. Timing and progression are separate from obtainability. Categories overlap.",
        total: rows.length, byStatus: count(rows), supported: rows.filter((r) => r.proof && r.proof.access >= 1).length,
        candidateDenominator: rows.filter((r) => !["internal", "inherent", "unavailable"].includes(r.status)).length,
        byCategory: { ...byCategory, Blueprints: { total: blueprints.length, byStatus: count(blueprints) }, "Prime Warframes": { total: prime.length, byStatus: count(prime) } },
        blockersByImpact: [...impact].map(([id, roots]) => ({ id, name: input.items[id]?.displayName ?? null, affected: roots.size, examples: sorted(roots).slice(0, 8) }))
            .sort((a, b) => b.affected - a.affected || a.id.localeCompare(b.id)), rows };
}
