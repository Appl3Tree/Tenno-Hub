import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

type Group = { count: number; examples: Array<{ routeId: string; rewardItemId: string; locationLabel: string | null }> };

function locationSyntax(route: AcquisitionRoute): string {
    const label = route.context.locationLabel?.trim() ?? "";
    if (!label) return "missing location";
    if (/^Event:/i.test(label)) return "event-prefixed location";
    if (/\(Level\s+\d+\s*-\s*\d+\s+[^)]+\)/i.test(label)
        && /\b(?:Bounty|Isolation Vault|Plague Star)\b/i.test(label)) return "bounty or open-world activity";
    if (/^[^/]+\/[^/]+\s+\([^)]+\)/.test(label)) return "region, node and mode";
    if (/\(Level\s+\d+\s*-\s*\d+\)/i.test(label)) return "enemy or encounter level range";
    if (/\(\s*[^)]+\s*\),\s*[^,]+$/.test(label)) return "vendor, activity or rank suffix";
    if (/\(.*\)/.test(label)) return "named source with qualifier";
    if (/,[^,]+$/.test(label)) return "comma-delimited activity";
    return "plain source label";
}

function sourceFamily(route: AcquisitionRoute): string {
    const table = route.context.tableId ?? "";
    if (table.startsWith("json/")) return table.slice("json/".length);
    if (table.startsWith("relic-location/")) return "relic location records";
    return table || "missing source table";
}

function rewardPathFamily(route: AcquisitionRoute): string {
    const path = route.rewardItemId.replace(/^(?:items|mods):/, "");
    return path.split("/").slice(1, 4).join("/") || "unrecognized reward identity";
}

/** Deterministic, aggregate diagnostics for every still-unclassified archive route. */
export function buildAlecaFrameRouteDiagnostics(
    routes: AcquisitionRoute[],
    canonicalIds: ReadonlySet<string>,
    otherRouteRewardIds: ReadonlySet<string>,
) {
    const unclassified = routes.filter((route) => route.sourceKind === "unknown");
    const dimensions: Record<string, (route: AcquisitionRoute) => string> = {
        locationSyntax,
        sourceFamily,
        rewardPathFamily,
        rewardIdentity: (route) => canonicalIds.has(route.rewardItemId) ? "canonical identity found" : "identity missing from catalog",
        alternateRoute: (route) => otherRouteRewardIds.has(route.rewardItemId) ? "another source covers this item" : "no other source covers this item",
    };
    const reports: Record<string, Record<string, Group>> = {};
    for (const [dimension, classify] of Object.entries(dimensions)) {
        const groups = new Map<string, Group>();
        for (const route of unclassified) {
            const key = classify(route);
            const group = groups.get(key) ?? { count: 0, examples: [] };
            group.count++;
            if (group.examples.length < 5) group.examples.push({
                routeId: route.id, rewardItemId: route.rewardItemId, locationLabel: route.context.locationLabel ?? null,
            });
            groups.set(key, group);
        }
        reports[dimension] = Object.fromEntries([...groups].sort(([a], [b]) => a.localeCompare(b)));
    }
    return { total: unclassified.length, dimensions: reports };
}
