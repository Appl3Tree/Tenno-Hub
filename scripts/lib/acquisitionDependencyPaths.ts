import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";

type Proof = { kind: "route" | "recipe"; id: string; state: "permanent" | "conditional" };
type Rule = Proof & { output: string; dependencies: string[] };

/** Qualitative closure of recorded dependencies. Progression, quantities, currencies,
 * current rotations and account ownership are evaluated separately at runtime. */
export function acquisitionDependencyPaths(routes: readonly AcquisitionRoute[], recipes: readonly RequirementRecipe[]): Map<string, Proof> {
    const rules: Rule[] = [];
    for (const route of routes) {
        if (route.sourceKind === "unknown" || !route.evidence.length || route.chance.kind !== "unknown" && route.chance.value === 0) continue;
        const ownedOpening = route.sourceKind === "relic" && Boolean(route.context.baseRelicId);
        const availability = ownedOpening ? "permanent" : classifyRouteAvailability(route);
        if (!["permanent", "rotational", "event-limited"].includes(availability)) continue;
        if (!["none", "known"].includes(route.inputDisposition) || !["none", "known"].includes(route.costsDisposition)) continue;
        if (route.costs.some(cost => !cost.currencyId || cost.amount === null)) continue;
        const dependencies = route.inputs.map(input => input.itemId);
        for (const cost of route.costs) if (cost.currencyId && /^(items|mods|modsets|rivens):/.test(cost.currencyId)) dependencies.push(cost.currencyId);
        if (ownedOpening) dependencies.push(route.context.baseRelicId!);
        rules.push({ kind: "route", id: route.id, output: route.rewardItemId, dependencies,
            state: availability === "permanent" ? "permanent" : "conditional" });
    }
    for (const recipe of recipes) rules.push({ kind: "recipe", id: recipe.id, output: recipe.outputItemId,
        dependencies: [...recipe.ingredients, ...recipe.blueprints].map(part => part.itemId), state: "permanent" });
    rules.sort((a, b) => a.id.localeCompare(b.id, "en"));
    const dependents = new Map<string, number[]>();
    rules.forEach((rule, index) => {
        for (const id of new Set(rule.dependencies)) {
            const indices = dependents.get(id) ?? []; indices.push(index); dependents.set(id, indices);
        }
    });
    const paths = new Map<string, Proof>();
    const pending = rules.map((_, index) => index);
    for (let cursor = 0; cursor < pending.length; cursor++) {
        const rule = rules[pending[cursor]!]!;
        if (rule.dependencies.some(id => !paths.has(id))) continue;
        const state = rule.state === "conditional" || rule.dependencies.some(id => paths.get(id)?.state === "conditional")
            ? "conditional" : "permanent";
        const previous = paths.get(rule.output);
        if (previous && (previous.state === "permanent" || state === "conditional")) continue;
        paths.set(rule.output, { kind: rule.kind, id: rule.id, state });
        pending.push(...(dependents.get(rule.output) ?? []));
    }
    return paths;
}
