import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { getAbilityOverrideResult, isInternalFarmingRecord, isInherentFarmingRecord, isMissionLaunchDescriptor, isRetiredTowerKey } from "../../src/domain/items/internalFarmingRecord";

type CoverageItem = { displayName?: string | null; categories?: string[]; raw?: unknown };
type CoverageInput = {
    ids: readonly string[];
    items: Record<string, CoverageItem>;
    routes: readonly AcquisitionRoute[];
    recipeOutputs: ReadonlySet<string>;
    recipeInputs: ReadonlySet<string>;
    legacySources: ReadonlyMap<string, readonly string[]>;
};

/** The denominator is the same displayable catalog for every implementation. */
export function buildFarmingCoverageReport(input: CoverageInput) {
    const routesByItem = new Map<string, Set<string>>();
    for (const route of input.routes) {
        if (route.sourceKind === "unknown" || route.sourceKind === "crafting" || route.availability === "retired") continue;
        const kinds = routesByItem.get(route.rewardItemId) ?? new Set<string>();
        kinds.add(route.sourceKind); routesByItem.set(route.rewardItemId, kinds);
    }
    const byCategory: Record<string, { total: number; direct: number; craftableOnly: number; unresolved: number; internal: number; inherent: number; unavailable: number }> = {};
    const bySourceKind: Record<string, number> = {};
    const gaps: Array<{ id: string; name: string | null; categories: string[]; cause: string; rootCause: string; craftable: boolean; usedInRecipe: boolean; legacyHints: string[] }> = [];
    const unresolvedByCause: Record<string, number> = {};
    const internalAbilityOverrides: Array<{ id: string; resultItemType: string }> = [];
    let direct = 0, craftableOnly = 0, unresolved = 0, internal = 0, inherent = 0, unavailable = 0, legacyHints = 0;
    for (const id of [...input.ids].sort()) {
        const item = input.items[id];
        const categories = [...new Set(item?.categories?.length ? item.categories : ["unclassified"])].sort();
        const hints = [...(input.legacySources.get(id) ?? [])].sort();
        const internalHint = isInternalFarmingRecord(id, item?.displayName, hints);
        const unavailableHint = hints.some((s) => s.startsWith("data:unobtainable/"));
        if (hints.some((s) => !/^(?:data:unobtainable\/|data:system\/|data:crafting$|data:blueprint\/unclassified$)/.test(s))) legacyHints++;
        const kinds = routesByItem.get(id);
        const raw = item?.raw && typeof item.raw === "object" ? item.raw as Record<string, unknown> : {};
        const abilityResult = !kinds?.size && !input.recipeOutputs.has(id) && !input.recipeInputs.has(id)
            ? getAbilityOverrideResult(id, raw) : null;
        let cause: "direct" | "craftableOnly" | "internal" | "inherent" | "unavailable" | "unresolved";
        if (abilityResult) { cause = "internal"; internal++; internalAbilityOverrides.push({ id, resultItemType: abilityResult }); }
        else if (internalHint) { cause = "internal"; internal++; }
        else if (raw.type === "Exalted Weapon" || isInherentFarmingRecord(id)) { cause = "inherent"; inherent++; }
        else if (kinds?.size) { cause = "direct"; direct++; for (const kind of kinds) bySourceKind[kind] = (bySourceKind[kind] ?? 0) + 1; }
        else if (unavailableHint || isRetiredTowerKey(id, categories)) { cause = "unavailable"; unavailable++; }
        else if (input.recipeOutputs.has(id)) { cause = "craftableOnly"; craftableOnly++; }
        else if (isMissionLaunchDescriptor(id, categories)) { cause = "internal"; internal++; }
        else { cause = "unresolved"; unresolved++; }
        for (const category of categories) {
            const row = byCategory[category] ??= { total: 0, direct: 0, craftableOnly: 0, unresolved: 0, internal: 0, inherent: 0, unavailable: 0 };
            row.total++; row[cause]++;
        }
        if (cause !== "direct") {
            const specificHints = hints.filter((hint) => !/^(?:data:unobtainable\/|data:system\/|data:crafting$|data:blueprint\/unclassified$)/.test(hint));
            const rootCause = cause !== "unresolved" ? cause
                : hints.includes("data:blueprint/unclassified") ? "unclassified-blueprint"
                : specificHints.length ? "legacy-source-without-exact-route"
                : input.recipeInputs.has(id) ? "recipe-input-without-source"
                : categories.some((category) => /blueprint/i.test(category)) ? "blueprint-without-source"
                : "no-source-evidence";
            if (cause === "unresolved") unresolvedByCause[rootCause] = (unresolvedByCause[rootCause] ?? 0) + 1;
            gaps.push({ id, name: item?.displayName ?? null, categories, cause, rootCause, craftable: input.recipeOutputs.has(id), usedInRecipe: input.recipeInputs.has(id), legacyHints: hints });
        }
    }
    // Diagnostic candidates are not identity merges. A shared display name or
    // a recipe path alone cannot establish that a record is internal or obsolete.
    const idsByName = new Map<string, string[]>();
    for (const id of [...input.ids].sort()) {
        const name = input.items[id]?.displayName?.normalize("NFKC").trim().toLowerCase();
        if (name) idsByName.set(name, [...(idsByName.get(name) ?? []), id]);
    }
    const blueprintByReason: Record<string, number> = {};
    const blueprintDiagnostics = gaps.filter((gap) => gap.rootCause === "unclassified-blueprint").map((gap) => {
        const name = gap.name?.normalize("NFKC").trim().toLowerCase();
        const candidates = (name ? idsByName.get(name) ?? [] : []).filter((id) => id !== gap.id);
        const withDirectRoute = candidates.filter((id) => routesByItem.has(id));
        const reason = gap.usedInRecipe ? "recipe-input" : gap.id.includes("/Recipes/AbilityOverrides/") ? "ability-override-record"
            : candidates.length > 3 ? "ambiguous-name"
            : withDirectRoute.length ? "same-name-with-direct-route"
            : candidates.length ? "same-name-unresolved" : !/\bblueprint$/i.test(gap.name ?? "") ? "name-not-blueprint" : "unlinked-blueprint";
        blueprintByReason[reason] = (blueprintByReason[reason] ?? 0) + 1;
        return { id: gap.id, name: gap.name, reason, sameNameIds: candidates, sameNameWithDirectRoute: withDirectRoute,
            usedInRecipe: gap.usedInRecipe, craftable: gap.craftable };
    });
    const sorted = <T>(value: Record<string, T>) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    return {
        schemaVersion: 1,
        methodology: "Displayable catalog IDs; direct means a normalized noncrafting route, including paid and unknown availability routes. Exalted weapons are inherent to their Warframe. Craftable only is indirect. Legacy hints are unverified and are not equivalent to direct routes. Categories may overlap; source counts are distinct items per kind.",
        totals: { displayable: input.ids.length, legacyItemsWithHints: legacyHints, direct, craftableOnly, internal, inherent, explicitlyUnavailable: unavailable, unresolved },
        byCategory: sorted(byCategory), bySourceKind: sorted(bySourceKind), unresolvedByCause: sorted(unresolvedByCause), gaps,
        internalAbilityOverrides: { evidence: "Exact recipe result is an ability definition, with no inventory acquisition or crafting dependency. Helminth unlocks abilities through subsuming or rank progression: https://www.warframe.com/en/patch-notes/switch/29-0-0", records: internalAbilityOverrides },
        blueprintDiagnostics: { methodology: "Candidates for review only; matching names do not establish identical identities or availability.",
            byReason: sorted(blueprintByReason), records: blueprintDiagnostics },
    };
}
