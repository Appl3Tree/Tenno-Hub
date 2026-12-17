import { VoidSurplusRewards } from "./VoidSurplusRewards";
import { VOID_SURPLUS_SOURCE } from "../../domain/items/voidSurplus";
import { groupAcquisitionRoutes } from "./groupAcquisitionRoutes";
import { useMemo, useState } from "react";

import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { acquisitionRouteGroup, describeAcquisitionSource, describeAcquisitionRouteTitle, describeAcquisitionContext, describeAcquisitionChance, describeAcquisitionCurrency, describeAcquisitionPrerequisite } from "./acquisitionPresentation";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";

const headings = { current: "Current methods", owned: "Owned relic openings", limited: "Time-limited or rotating methods",
    unverified: "Availability unverified", historical: "Unavailable methods" };
function itemName(id: string | null): string {
    const currency = describeAcquisitionCurrency(id);
    if (currency) return currency;
    if (!id) return "Unspecified item";
    return FULL_CATALOG.recordsById[id as CatalogId]?.displayName ?? id;
}



/** Present exact normalized opportunities consistently after the caller loads them. */
export function AcquisitionRouteList({ routes, relicMissionStatus }: {
    routes: readonly AcquisitionRoute[];
    relicMissionStatus?: "available" | "unavailable" | "unknown";
}) {
    const [query, setQuery] = useState("");
    const [limit, setLimit] = useState(20);
    const groups = useMemo(() => {
        const needle = query.trim().toLowerCase();
        const result: Record<ReturnType<typeof acquisitionRouteGroup>, AcquisitionRoute[]> = {
            current: [], owned: [], limited: [], unverified: [], historical: [],
        };
        for (const route of [...routes].sort((a, b) => a.sourceId.localeCompare(b.sourceId) || a.id.localeCompare(b.id))) {
            const labels = [describeAcquisitionRouteTitle(route), ...describeAcquisitionContext(route.context),
                describeAcquisitionSource(route.sourceId), ...Object.values(route.context), route.sourceKind];
            if (needle && !labels.join(" ").toLowerCase().includes(needle)) continue;
            const group = route.sourceKind === "mission" && relicMissionStatus && relicMissionStatus !== "available"
                ? relicMissionStatus === "unavailable" ? "historical" : "unverified"
                : acquisitionRouteGroup(route);
            result[group].push(route);
        }
        return result;
    }, [routes, query, relicMissionStatus]);
    const grouped = useMemo(() => Object.fromEntries(
        Object.entries(groups).map(([key, rows]) => [key, groupAcquisitionRoutes(rows)]),
    ) as Record<keyof typeof headings, AcquisitionRoute[][]>, [groups]);
    let remaining = limit;
    return <div className="space-y-3">
        {routes.length > 20 && <label className="block text-xs text-[color:var(--wf-text-muted)]">
            Filter methods
            <input value={query} onChange={event => { setQuery(event.target.value); setLimit(20); }}
                className="ml-2 rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] px-2 py-1"
                placeholder="Location, rotation or method" />
        </label>}
        {(Object.keys(headings) as Array<keyof typeof headings>).map(group => {
            const rows = grouped[group];
            const visible = rows.slice(0, Math.max(0, remaining));
            remaining -= visible.length;
            if (!rows.length) return null;
            return <section key={group} className="space-y-2">
                <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{headings[group]} · {groups[group].length}</h4>
                {group === "owned" && <p className="text-xs text-[color:var(--wf-text-muted)]">Opening requires the listed relic and a matching Void Fissure. Its acquisition is tracked separately.</p>}
                {group === "historical" && <p className="text-xs text-[color:var(--wf-text-muted)]">These sources cannot currently be farmed. Owned vaulted relics can still be opened.</p>}
                {group === "limited" && <p className="text-xs text-[color:var(--wf-text-muted)]">Availability depends on the active event or rotation.</p>}
                {visible.map(rows => rows.length === 1 ? <RouteCard key={rows[0]!.id} route={rows[0]!} /> :
                    <details key={rows[0]!.id} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] p-3 text-xs text-[color:var(--wf-text-muted)]">
                        <summary className="cursor-pointer font-semibold text-[color:var(--wf-text-strong)]">
                            {rows[0]!.context.locationLabel} · {rows.length} missions
                        </summary>
                        <div className="mt-1">{describeAcquisitionChance(rows[0]!.chance)} · {[...new Set(rows.map(row => row.context.gameMode).filter(Boolean))].join(", ")}</div>
                        <div className="mt-2 space-y-2">{rows.map(route => <RouteCard key={route.id} route={route} />)}</div>
                    </details>)}
            </section>;
        })}
        {!Object.values(groups).some(rows => rows.length) && <p className="text-xs">No matching methods.</p>}
        {Object.values(grouped).reduce((sum, rows) => sum + rows.length, 0) > limit &&
            <button type="button" onClick={() => setLimit(limit + 20)} className="text-xs underline">Show more methods</button>}
    </div>;
}

function RouteCard({ route }: { route: AcquisitionRoute }) {
    const label = describeAcquisitionRouteTitle(route);
    const context = describeAcquisitionContext(route.context).filter(part => part !== label).join(" · ");
    return <article className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] p-3 text-xs text-[color:var(--wf-text-muted)]">
        <div className="font-semibold text-[color:var(--wf-text-strong)]">{label}</div>
        {context && <div className="mt-1">{context}</div>}
        <div className="mt-1">{describeAcquisitionChance(route.chance)}</div>
        {route.quantityMin !== null && <div>Quantity {route.quantityMin}{route.quantityMax !== null && route.quantityMax !== route.quantityMin ? "–" + route.quantityMax : ""}</div>}
        {route.sourceKind === "relic" && route.evidence.some(e => e.dataset === "Warframe Wiki: Void Relics") &&
            <div>Equip the relic in a matching Void Fissure, collect 10 Reactant and complete the mission.</div>}
        {route.refinementCostFromIntact != null && <div>Refining from Intact costs {route.refinementCostFromIntact} Void Traces. Already-refined relics can be opened directly.</div>}
        {route.inputs.map((input, index) => <div key={`input-${index}`}>Requires {input.count.toLocaleString()} × {itemName(input.itemId)}</div>)}
        {["unknown", "partially-known"].includes(route.inputDisposition) && <div>Additional inputs not established</div>}
        {route.costs.map((cost, index) => <div key={index}>Cost {cost.amount === null ? "not established" : cost.amount.toLocaleString()} · {itemName(cost.currencyId)}</div>)}
        {route.costsDisposition === "unknown" && <div>Cost not established</div>}
        {route.costsDisposition === "partially-known" && <div>Cost varies or is partly documented</div>}
        {route.prerequisites.map((gate, index) => <div key={index}>Requires {gate.id.startsWith("items:") ? itemName(gate.id) : describeAcquisitionPrerequisite(gate.id)}{gate.minimum != null ? " · minimum " + gate.minimum.toLocaleString() : ""}</div>)}
        {["unknown", "partially-known"].includes(route.prerequisitesDisposition) && <div>Additional requirements may be unverified</div>}
        {route.sourceId === VOID_SURPLUS_SOURCE && <VoidSurplusRewards />}
        <details className="mt-2">
            <summary className="cursor-pointer">Evidence</summary>
            {route.evidence.map((e, index) => <div key={index}>
                {e.source} · {e.dataset}{e.field ? " · " + e.field : ""} {e.sourceUrl && <a className="underline" href={e.sourceUrl} target="_blank" rel="noreferrer">Open source</a>}
            </div>)}
        </details>
    </article>;
}
