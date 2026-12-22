import salvageRegionalLocations from "../../domain/items/salvageRegionalLocations.v1.json";
import { VoidSurplusRewards } from "./VoidSurplusRewards";
import { VOID_SURPLUS_SOURCE } from "../../domain/items/voidSurplus";
import { groupAcquisitionRoutes, groupRewardQuantityRoutes, isRewardQuantityGroup } from "./groupAcquisitionRoutes";
import { useMemo, useState } from "react";
import { InfoHint } from "../../ui/components/InfoHint";
import { CatalogThumb } from "../media/CatalogThumb";
import type { RelicRefinementTier } from "../../domain/catalog/catalogMedia";

import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { acquisitionRouteGroup, describeAcquisitionSource, describeAcquisitionRouteTitle, describeAcquisitionContext, describeAcquisitionChance, describeAcquisitionCurrency, describeAcquisitionPrerequisite } from "./acquisitionPresentation";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";

function toRefinementTier(raw: AcquisitionRoute["context"]["refinement"]): RelicRefinementTier | null {
    if (raw === "intact") return "Intact";
    if (raw === "exceptional") return "Exceptional";
    if (raw === "flawless") return "Flawless";
    if (raw === "radiant") return "Radiant";
    return null;
}

const methodNames: Record<AcquisitionRoute["sourceKind"], string> = {
    mission: "Missions", enemy: "Enemies and containers", relic: "Relics", vendor: "Vendors", quest: "Quests", clan: "Clan research",
    market: "Market", invasion: "Invasions", alert: "Alerts", circuit: "Circuit", nightwave: "Nightwave",
    event: "Events", crafting: "Crafting", other: "Other", unknown: "Other method",
};
type MethodFilter = "all" | AcquisitionRoute["sourceKind"];
type RouteSort = "source" | "chance";
const headings = { current: "Current methods", owned: "Owned relic openings", limited: "Time-limited or rotating methods",
    unverified: "Needs review", historical: "Unavailable methods", platform: "Platform-specific methods" };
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
    const [limit, setLimit] = useState(5);
    const [method, setMethod] = useState<MethodFilter>("all");
    const [sort, setSort] = useState<RouteSort>("chance");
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
                <input value={query} onChange={event => { setQuery(event.target.value); setLimit(5); }}
                    className="mt-1 block rounded border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-[color:var(--wf-text-strong)]"
                    placeholder="Location or condition" />
            </label>}
            {methods.length > 1 && <label className="block">Method
                <select value={method} onChange={event => { setMethod(event.target.value as MethodFilter); setLimit(5); }}
                    className="mt-1 block rounded border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-[color:var(--wf-text-strong)]">
                    <option value="all">All methods</option>
                    {methods.map(m => <option key={m} value={m}>{methodNames[m]}</option>)}
                </select>
            </label>}
            <label className="block">Sort
                <select value={sort} onChange={event => { setSort(event.target.value as RouteSort); setLimit(5); }}
                    className="mt-1 block rounded border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-[color:var(--wf-text-strong)]">
                    <option value="chance">Published chance</option>
                    <option value="source">Source name</option>
                </select>
            </label>
        </div>}
        {(Object.keys(headings) as Array<keyof typeof headings>).map(group => {
            const rows = grouped[group];
            const visible = rows.slice(0, Math.max(0, remaining));
            remaining -= visible.length;
            if (!rows.length) return null;
            return <section key={group} className="space-y-2">
                <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">{headings[group]} · {rows.length}</h4>
                {group === "owned" && <p className="flex items-center gap-2 text-xs text-[color:var(--wf-text-muted)]"><span>Owned relic openings</span><InfoHint label="Relic opening requirements">Equip the listed relic in a matching Void Fissure and collect Reactant.</InfoHint></p>}
                {group === "historical" && <p className="flex items-center gap-2 text-xs text-[color:var(--wf-text-muted)]"><span>Not currently farmable</span><InfoHint label="Vaulted source details">Owned vaulted relics can still be opened.</InfoHint></p>}
                {group === "platform" && <p className="flex items-center gap-2 text-xs text-[color:var(--wf-text-muted)]"><span>Platform-specific</span><InfoHint label="Platform details">TennoGen purchases depend on platform and license.</InfoHint></p>}
                {group === "limited" && <p className="flex items-center gap-2 text-xs text-[color:var(--wf-text-muted)]"><span>Event or rotation</span><InfoHint label="Rotation details">Availability changes with the active event or rotation.</InfoHint></p>}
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
                onClick={() => { setQuery(""); setMethod("all"); setLimit(5); }}>Clear filters</button>}
        </div>}
        {(() => {
            const totalGrouped = Object.values(grouped).reduce((sum, rows) => sum + rows.length, 0);
            return totalGrouped > limit ? (
                <button
                    type="button"
                    onClick={() => setLimit(totalGrouped)}
                    className="text-xs font-medium text-[color:var(--wf-accent-text)] underline"
                >
                    Show all {totalGrouped} methods
                </button>
            ) : null;
        })()}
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
    const routeRefinement = toRefinementTier(route.context.refinement);
    const routeThumbProps =
        route.sourceKind === "relic" && (route.context.baseRelicId || /\brelic\b/i.test(label))
            ? { catalogId: route.context.baseRelicId ?? null, name: label, refinement: routeRefinement }
            : route.sourceKind === "enemy"
                ? { catalogId: route.context.enemyId ?? null, name: label, entityKind: "enemy" }
                : route.sourceKind === "quest"
                    ? { catalogId: null, name: label, entityKind: "quest" }
                    : route.sourceKind === "vendor"
                        ? { catalogId: null, name: label, entityKind: "syndicate" }
                        : route.sourceKind === "market"
                            ? {
                                catalogId: route.costs[0]?.currencyId ?? (route.sourceId.includes("platinum") ? "currency:platinum" : "currency:credits"),
                                name: itemName(route.costs[0]?.currencyId ?? (route.sourceId.includes("platinum") ? "currency:platinum" : "currency:credits")),
                            }
                            : null;
    return <article className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface)] p-3 text-xs text-[color:var(--wf-text-muted)]">
        <div className="flex items-center gap-2 font-semibold text-[color:var(--wf-text-strong)]">
            {routeThumbProps ? <CatalogThumb {...routeThumbProps} size="xs" /> : null}
            <span className="min-w-0 truncate">{label}</span>
        </div>
        {context && <div className="mt-1">{context}</div>}
        <div className="mt-1 flex flex-wrap gap-1.5"><span className="rounded-full border border-[color:var(--wf-border-subtle)] px-2 py-0.5">{describeAcquisitionChance(route.chance)}</span></div>
        <SalvageRegionalLocations route={route} />
        {route.quantityMin !== null && <div>Quantity {route.quantityMin}{route.quantityMax !== null && route.quantityMax !== route.quantityMin ? "–" + route.quantityMax : ""}</div>}
        {route.rewardDurationSeconds !== undefined && <div>Applied effect · {route.rewardDurationSeconds % 3600 === 0
            ? (route.rewardDurationSeconds / 3600).toLocaleString() + " hours"
            : route.rewardDurationSeconds.toLocaleString() + " seconds"}</div>}
        {route.sourceKind === "relic" && <span className="inline-flex rounded-full border border-[color:var(--wf-border-subtle)] px-2 py-0.5">{route.refinementCostFromIntact != null ? `Radiant · ${route.refinementCostFromIntact.toLocaleString()} Traces` : "Relic opening"}</span>}
        {route.inputs.map((input, index) => (
            <div key={`input-${index}`} className="mt-1 flex items-center gap-1.5">
                <CatalogThumb catalogId={input.itemId} name={itemName(input.itemId)} size="xs" />
                <span>Requires {input.count.toLocaleString()} × {itemName(input.itemId)}</span>
            </div>
        ))}
        {route.costs.map((cost, index) => cost.amount !== null ? (
            <div key={index} className="mt-1 flex items-center justify-end gap-1.5">
                {cost.currencyId ? <CatalogThumb catalogId={cost.currencyId} name={itemName(cost.currencyId)} size="xs" /> : null}
                <span>Cost {cost.amount.toLocaleString()} · {itemName(cost.currencyId)}</span>
            </div>
        ) : null)}
        {route.prerequisites.map((gate, index) => (
            <div key={index} className="mt-1 flex items-center gap-1.5">
                {gate.id.startsWith("items:") ? <CatalogThumb catalogId={gate.id} name={itemName(gate.id)} size="xs" /> : null}
                <span>Requires {gate.id.startsWith("items:") ? itemName(gate.id) : describeAcquisitionPrerequisite(gate.id)}{gate.minimum != null ? " · minimum " + gate.minimum.toLocaleString() : ""}</span>
            </div>
        ))}
        {route.sourceId === VOID_SURPLUS_SOURCE && <VoidSurplusRewards />}
        {route.evidence.find((e) => e.sourceUrl)?.sourceUrl ? <a className="mt-2 inline-block underline" href={route.evidence.find((e) => e.sourceUrl)!.sourceUrl!} target="_blank" rel="noreferrer">Wiki</a> : null}
    </article>;
}
