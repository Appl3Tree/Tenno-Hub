import salvageRegionalLocations from "../../domain/items/salvageRegionalLocations.v1.json";
import { VoidSurplusRewards } from "./VoidSurplusRewards";
import { VOID_SURPLUS_SOURCE } from "../../domain/items/voidSurplus";
import { groupAcquisitionRoutes, groupRewardQuantityRoutes, isRewardQuantityGroup } from "./groupAcquisitionRoutes";
import { useMemo, useState } from "react";

import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { acquisitionRouteGroup, describeAcquisitionSource, describeAcquisitionRouteTitle, describeAcquisitionContext, describeAcquisitionChance, describeAcquisitionCurrency, describeAcquisitionPrerequisite } from "./acquisitionPresentation";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";

const methodNames: Record<AcquisitionRoute["sourceKind"], string> = {
    mission: "Missions", enemy: "Enemies and containers", relic: "Relics", vendor: "Vendors", quest: "Quests", clan: "Clan research",
    market: "Market", invasion: "Invasions", alert: "Alerts", circuit: "Circuit", nightwave: "Nightwave",
    event: "Events", crafting: "Crafting", other: "Other", unknown: "Unverified method",
};
type MethodFilter = "all" | AcquisitionRoute["sourceKind"];
type RouteSort = "source" | "chance";
const headings = { current: "Current methods", owned: "Owned relic openings", limited: "Time-limited or rotating methods",
    unverified: "Availability unverified", historical: "Unavailable methods", platform: "Platform-specific methods" };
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
    const [method, setMethod] = useState<MethodFilter>("all");
    const [sort, setSort] = useState<RouteSort>("source");
    const methods = useMemo(() => [...new Set(routes.map(r => r.sourceKind))]
        .sort((a, b) => methodNames[a].localeCompare(methodNames[b])), [routes]);
    const groups = useMemo(() => {
        const needle = query.trim().toLowerCase();
        const result: Record<ReturnType<typeof acquisitionRouteGroup>, AcquisitionRoute[]> = {
            current: [], owned: [], limited: [], unverified: [], historical: [], platform: [],
        };
        const chanceValue = (r: AcquisitionRoute) => r.chance.kind === "known" ? r.chance.value : -1;
        const titles = new Map(routes.map(r => [r.id, describeAcquisitionRouteTitle(r)]));
        const ordered = [...routes].sort((a, b) => (sort === "chance" ? chanceValue(b) - chanceValue(a) : 0)
            || titles.get(a.id)!.localeCompare(titles.get(b.id)!) || a.id.localeCompare(b.id));
        for (const route of ordered) {
            if (method !== "all" && route.sourceKind !== method) continue;
            const labels = [describeAcquisitionRouteTitle(route), ...describeAcquisitionContext(route.context),
                describeAcquisitionSource(route.sourceId), ...Object.values(route.context), route.sourceKind];
            if (needle && !labels.join(" ").toLowerCase().includes(needle)) continue;
            const group = route.sourceKind === "mission" && relicMissionStatus && relicMissionStatus !== "available"
                ? relicMissionStatus === "unavailable" ? "historical" : "unverified"
                : acquisitionRouteGroup(route);
            result[group].push(route);
        }
        return result;
    }, [routes, query, method, sort, relicMissionStatus]);
    const grouped = useMemo(() => Object.fromEntries(
        Object.entries(groups).map(([key, rows]) => [key, groupRewardQuantityRoutes(groupAcquisitionRoutes(rows))]),
    ) as Record<keyof typeof headings, AcquisitionRoute[][]>, [groups]);
    let remaining = limit;
    return <div className="space-y-3">
        {routes.length > 1 && <div className="flex flex-wrap items-end gap-2 text-xs text-[color:var(--wf-text-muted)]">
            {routes.length > 6 && <label className="block">
                Search methods
                <input value={query} onChange={event => { setQuery(event.target.value); setLimit(20); }}
                    className="mt-1 block rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] px-2 py-1"
                    placeholder="Location or condition" />
            </label>}
            {methods.length > 1 && <label className="block">Method
                <select value={method} onChange={event => { setMethod(event.target.value as MethodFilter); setLimit(20); }}
                    className="mt-1 block rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] px-2 py-1">
                    <option value="all">All methods</option>
                    {methods.map(m => <option key={m} value={m}>{methodNames[m]}</option>)}
                </select>
            </label>}
            <label className="block">Sort
                <select value={sort} onChange={event => { setSort(event.target.value as RouteSort); setLimit(20); }}
                    className="mt-1 block rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] px-2 py-1">
                    <option value="source">Source name</option>
                    <option value="chance">Published chance</option>
                </select>
            </label>
            {sort === "chance" && <p className="w-full">Chances apply to the listed roll. Conditions and reward tables can differ.</p>}
        </div>}
        {(Object.keys(headings) as Array<keyof typeof headings>).map(group => {
            const rows = grouped[group];
            const visible = rows.slice(0, Math.max(0, remaining));
            remaining -= visible.length;
            if (!rows.length) return null;
            return <section key={group} className="space-y-2">
                <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{headings[group]} · {rows.length}</h4>
                {group === "owned" && <p className="text-xs text-[color:var(--wf-text-muted)]">Opening requires the listed relic and a matching Void Fissure. Its acquisition is tracked separately.</p>}
                {group === "historical" && <p className="text-xs text-[color:var(--wf-text-muted)]">These sources cannot currently be farmed. Owned vaulted relics can still be opened.</p>}
                {group === "platform" && <p className="text-xs text-[color:var(--wf-text-muted)]">TennoGen purchases depend on the platform and its license. PC and non-PC purchases have separate access.</p>}
                {group === "limited" && <p className="text-xs text-[color:var(--wf-text-muted)]">Availability depends on the active event or rotation.</p>}
                {visible.map(rows => rows.length === 1 ? <RouteCard key={rows[0]!.id} route={rows[0]!} /> :
                    isRewardQuantityGroup(rows) ? <QuantityTable key={rows[0]!.id} routes={rows} /> :
                    <details key={rows[0]!.id} className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] p-3 text-xs text-[color:var(--wf-text-muted)]">
                        <summary className="cursor-pointer font-semibold text-[color:var(--wf-text-strong)]">
                            {rows[0]!.context.locationLabel} · {rows.length} missions
                        </summary>
                        <div className="mt-1">{describeAcquisitionChance(rows[0]!.chance)} · {[...new Set(rows.map(row => row.context.gameMode).filter(Boolean))].join(", ")}</div>
                        <div className="mt-2 space-y-2">{rows.map(route => <RouteCard key={route.id} route={route} />)}</div>
                    </details>)}
            </section>;
        })}
        {!Object.values(groups).some(rows => rows.length) && <div className="text-xs">
            No matching methods. {(query || method !== "all") && <button type="button" className="underline"
                onClick={() => { setQuery(""); setMethod("all"); setLimit(20); }}>Clear filters</button>}
        </div>}
        {Object.values(grouped).reduce((sum, rows) => sum + rows.length, 0) > limit &&
            <button type="button" onClick={() => setLimit(limit + 20)} className="text-xs underline">Show more methods</button>}
    </div>;
}

function QuantityTable({ routes }: { routes: readonly AcquisitionRoute[] }) {
    const first = routes[0]!;
    const context = describeAcquisitionContext(first.context).filter(part => part !== describeAcquisitionRouteTitle(first)).join(" · ");
    return <article className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] p-3 text-xs text-[color:var(--wf-text-muted)]">
        <h5 className="font-semibold text-[color:var(--wf-text-strong)]">{describeAcquisitionRouteTitle(first)}</h5>
        {context && <p className="mt-1">{context}</p>}
        <table className="mt-2 w-full max-w-sm text-left">
            <caption className="sr-only">Reward quantities and chances</caption>
            <thead><tr><th scope="col">Quantity</th><th scope="col">Chance</th></tr></thead>
            <tbody>{routes.map(r => <tr key={r.id}>
                <td>{r.quantityMin?.toLocaleString()}</td><td>{describeAcquisitionChance(r.chance)}</td>
            </tr>)}</tbody>
        </table>
        <details className="mt-2">
            <summary className="cursor-pointer">Requirements and evidence</summary>
            <div className="mt-2 space-y-2">{routes.map(r => <RouteCard key={r.id} route={r} />)}</div>
        </details>
    </article>;
}

function SalvageRegionalLocations({ route }: { route: AcquisitionRoute }) {
    if (route.rewardItemId !== "items:/Lotus/Types/Items/MiscItems/Salvage"
        || !route.evidence.some(e => e.field === "Container Region Resource trigger and table selection")) return null;
    const locations = salvageRegionalLocations.filter(row => row.context.locationLabel === route.context.locationLabel);
    if (!locations.length) return null;
    return <details className="mt-2">
        <summary className="cursor-pointer">Regional mission locations · {locations.length}</summary>
        <p>Containers may appear in these missions. Their presence is not guaranteed.</p>
        <ul className="mt-1 list-disc pl-4">{locations.map(row => <li key={row.sourceId}>
            {describeAcquisitionSource(row.sourceId)}
            {row.prerequisites.length > 0 && " · " + row.prerequisites.map(p => describeAcquisitionPrerequisite(p.id)).join(", ")}
        </li>)}</ul>
    </details>;
}

function RouteCard({ route }: { route: AcquisitionRoute }) {
    const label = describeAcquisitionRouteTitle(route);
    const context = describeAcquisitionContext(route.context).filter(part => part !== label).join(" · ");
    return <article className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] p-3 text-xs text-[color:var(--wf-text-muted)]">
        <div className="font-semibold text-[color:var(--wf-text-strong)]">{label}</div>
        {context && <div className="mt-1">{context}</div>}
        <div className="mt-1">{describeAcquisitionChance(route.chance)}</div>
        <SalvageRegionalLocations route={route} />
        {route.quantityMin !== null && <div>Quantity {route.quantityMin}{route.quantityMax !== null && route.quantityMax !== route.quantityMin ? "–" + route.quantityMax : ""}</div>}
        {route.rewardDurationSeconds !== undefined && <div>Applied effect · {route.rewardDurationSeconds % 3600 === 0
            ? (route.rewardDurationSeconds / 3600).toLocaleString() + " hours"
            : route.rewardDurationSeconds.toLocaleString() + " seconds"}</div>}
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
