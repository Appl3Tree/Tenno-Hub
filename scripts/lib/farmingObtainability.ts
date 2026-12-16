import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

type Item = { displayName: string | null; categories: readonly string[] };
type Proof = { kind: "direct" | "craft" | "owned-relic"; id: string; access: number; alternatives: boolean };
type Input = { ids: readonly string[]; items: Record<string, Item>; recipes: Record<string, RequirementRecipe[]>;
    routes: readonly AcquisitionRoute[]; internal: ReadonlySet<string>; inherent: ReadonlySet<string>; unavailable: ReadonlySet<string>;
    completedPrereqs?: Readonly<Record<string, boolean>>; vaultedRelics?: ReadonlySet<string> };
type Failure = { reason: "missing-blueprint" | "missing-ingredient" | "unresolved-recipe" | "unknown" | "unavailable"; blockers: string[] };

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
    for (const id of input.vaultedRelics ?? []) proofs.set(id, { kind: "owned-relic", id, access: -2, alternatives: false });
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
                access: Math.min(routeAccess(route), ...deps.map((dep) => dep!.access)), alternatives: false });
        }
        for (const recipe of input.recipes[id] ?? []) {
            if (!validRecipe(recipe)) continue;
            const deps = recipeDependencies(recipe).map((dep) => proofs.get(dep));
            if (deps.every((dep) => dep !== undefined)) result.push({ kind: "craft", id: recipe.id,
                access: Math.min(3, ...deps.map((dep) => dep!.access)), alternatives: false });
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
    const failure = (id: string, visiting: Set<string>): Failure => {
        if (visiting.has(id)) return { reason: "unresolved-recipe", blockers: [id] };
        if (input.unavailable.has(id)) return { reason: "unavailable", blockers: [id] };
        if (input.internal.has(id) || input.inherent.has(id)) return { reason: "unresolved-recipe", blockers: [id] };
        const next = new Set(visiting); next.add(id);
        const recipes = input.recipes[id] ?? [];
        if (recipes.length && !recipes.some(validRecipe) && !(routes.get(id)?.length))
            return { reason: "unresolved-recipe", blockers: [id] };
        const missingBlueprints = recipes.flatMap((r) => r.blueprints.map((b) => b.itemId)).filter((dep) => !proofs.has(dep));
        if (missingBlueprints.length) return { reason: "missing-blueprint", blockers: sorted(missingBlueprints.flatMap((dep) =>
            routes.has(dep) || input.recipes[dep]?.length ? failure(dep, next).blockers : [dep])) };
        const missingInputs = sorted([...recipes.flatMap((r) => r.ingredients.map((p) => p.itemId)),
            ...(routes.get(id) ?? []).flatMap(routeDependencies)]).filter((dep) => !proofs.has(dep));
        if (missingInputs.length) {
            const nested = missingInputs.map((dep) => failure(dep, next));
            const blueprints = nested.filter((r) => r.reason === "missing-blueprint").flatMap((r) => r.blockers);
            return blueprints.length ? { reason: "missing-blueprint", blockers: sorted(blueprints) }
                : { reason: "missing-ingredient", blockers: sorted(nested.flatMap((r) => r.blockers)) };
        }
        if (recipes.length && !recipes.some(validRecipe)) return { reason: "unresolved-recipe", blockers: [id] };
        return { reason: "unknown", blockers: [id] };
    };
    const rows = [...input.ids].sort().map((id) => {
        const item = input.items[id]; const proof = proofs.get(id); const options = candidates(id);
        const fail = proof || input.internal.has(id) || input.inherent.has(id) || input.unavailable.has(id) ? null : failure(id, new Set());
        const status = input.internal.has(id) ? "internal" : input.inherent.has(id) ? "inherent" : input.unavailable.has(id) ? "unavailable"
            : proof ? proof.access === -2 ? "vaulted-relic-required" : proof.access === -1 ? "progression-locked" : proof.access === 0 ? "currently-inaccessible" : proof.access === 2 ? "event-or-rotation"
                : options.length > 1 ? "alternative" : proof.kind === "direct" ? "direct" : "craftable"
                : fail!.reason;
        return { id, name: item?.displayName ?? null, categories: [...(item?.categories ?? [])].sort(), status,
            proof: proof ? { kind: proof.kind, id: proof.id, access: proof.access } : null,
            blockers: fail?.blockers ?? [], alternatives: options.length };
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
    return { schemaVersion: 1, methodology: "Exact catalog IDs. A supported route requires evidence and all catalog inputs. A recipe requires every blueprint and ingredient recursively. Timing and progression are separate from obtainability. Categories overlap.",
        total: rows.length, byStatus: count(rows), supported: rows.filter((r) => r.proof && r.proof.access >= 1).length,
        candidateDenominator: rows.filter((r) => !["internal", "inherent", "unavailable"].includes(r.status)).length,
        byCategory: { ...byCategory, Blueprints: { total: blueprints.length, byStatus: count(blueprints) }, "Prime Warframes": { total: prime.length, byStatus: count(prime) } },
        blockersByImpact: [...impact].map(([id, roots]) => ({ id, name: input.items[id]?.displayName ?? null, affected: roots.size, examples: sorted(roots).slice(0, 8) }))
            .sort((a, b) => b.affected - a.affected || a.id.localeCompare(b.id)), rows };
}
