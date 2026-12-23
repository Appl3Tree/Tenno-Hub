import salvageRegionalLocations from "../../domain/items/salvageRegionalLocations.v1.json";
import { VoidSurplusRewards } from "./VoidSurplusRewards";
import { VOID_SURPLUS_SOURCE } from "../../domain/items/voidSurplus";
import { groupAcquisitionRoutes, groupRewardQuantityRoutes, isRewardQuantityGroup } from "./groupAcquisitionRoutes";
import { useMemo, useState } from "react";
import { InfoHint } from "../../ui/components/InfoHint";
import { CatalogThumb } from "../media/CatalogThumb";
import type { RelicRefinementTier } from "../../domain/catalog/catalogMedia";

import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import {
    acquisitionRouteGroup,
    describeAcquisitionChance,
    describeAcquisitionContext,
    describeAcquisitionCurrency,
    describeAcquisitionPrerequisite,
    describeAcquisitionRouteTitle,
    describeAcquisitionSource,
    describeItemBalanceRequirement,
    isItemBalancePrerequisite,
    selectPlayerFacingEvidenceLinks,
    type AcquisitionRouteGroup,
} from "./acquisitionPresentation";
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



const DEFAULT_GROUPED_LIMIT = 12;

const REPEATABILITY_LABELS: Record<NonNullable<AcquisitionRoute["repeatability"]>, string> = {
    repeatable: "Repeatable",
    "one-time": "One-time reward",
    weekly: "Weekly reset",
    daily: "Daily reset",
    "event-limited": "Event-limited",
    unknown: "",
};

function formatFallbackDropTableLocator(route: AcquisitionRoute): string {
    const title = describeAcquisitionRouteTitle(route);
    const parts = [title];
    if (route.context.rotation) {
        parts.push(route.context.rotation === "Weekly Warframe choice"
            ? route.context.rotation
            : `Rotation ${route.context.rotation}`);
    } else if (route.context.bountyStage !== undefined) {
        parts.push(`Stage ${route.context.bountyStage}`);
    }
    return parts.join(" › ");
}

function formatCompactChancePercent(chance: AcquisitionRoute["chance"]): string | null {
    if (chance.kind === "known" && chance.semantics !== "guaranteed") {
        return `${(chance.value * 100).toLocaleString(undefined, { maximumFractionDigits: 3 })}%`;
    }
    if (chance.kind === "conditional" && chance.value < 1) {
        return `${(chance.value * 100).toLocaleString(undefined, { maximumFractionDigits: 3 })}%`;
    }
    return null;
}

/** Present exact normalized opportunities consistently after the caller loads them. */
export function AcquisitionRouteList({ routes, relicMissionStatus }: {
    routes: readonly AcquisitionRoute[];
    relicMissionStatus?: "available" | "unavailable" | "unknown";
}) {
    const [query, setQuery] = useState("");
    const [showAll, setShowAll] = useState(false);
    const [method, setMethod] = useState<MethodFilter>("all");
    const [sort, setSort] = useState<RouteSort>("chance");
    const methods = useMemo(() => [...new Set(routes.map(r => r.sourceKind))]
        .sort((a, b) => methodNames[a].localeCompare(methodNames[b])), [routes]);
    const groups = useMemo(() => {
        const needle = query.trim().toLowerCase();
        const result: Record<AcquisitionRouteGroup, AcquisitionRoute[]> = {
            current: [], owned: [], limited: [], unverified: [], historical: [], platform: [],
        };
        const chanceValue = (r: AcquisitionRoute) => (r.chance.kind === "known" || r.chance.kind === "conditional") ? r.chance.value : -1;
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

    const totalGrouped = useMemo(
        () => Object.values(grouped).reduce((sum, rows) => sum + rows.length, 0),
        [grouped],
    );
    const activeAlternativeGroups = grouped.current.length + grouped.owned.length + grouped.limited.length;
    const effectiveLimit = showAll
        ? totalGrouped
        : Math.max(DEFAULT_GROUPED_LIMIT, activeAlternativeGroups);
    const hasHiddenGrouped = totalGrouped > effectiveLimit;
    let remaining = effectiveLimit;

    return <div className="min-w-0 space-y-3">
        {(routes.length > 4 || methods.length > 1) && <div className="flex flex-wrap items-end gap-2 text-xs text-[color:var(--wf-text-muted)]">
            {routes.length > 6 && <label className="block min-w-0 flex-1 sm:flex-initial">
                Search methods
                <input value={query} onChange={event => { setQuery(event.target.value); setShowAll(false); }}
                    className="mt-1 block min-h-[40px] w-full rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2.5 py-1 text-[color:var(--wf-text-strong)] sm:min-h-[32px] sm:w-52"
                    placeholder="Location or condition" />
            </label>}
            {methods.length > 1 && <label className="block">Method
                <select value={method} onChange={event => { setMethod(event.target.value as MethodFilter); setShowAll(false); }}
                    className="mt-1 block min-h-[40px] rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-[color:var(--wf-text-strong)] sm:min-h-[32px]">
                    <option value="all">All methods</option>
                    {methods.map(m => <option key={m} value={m}>{methodNames[m]}</option>)}
                </select>
            </label>}
            {routes.length > 4 && <label className="block">Sort
                <select value={sort} onChange={event => { setSort(event.target.value as RouteSort); setShowAll(false); }}
                    className="mt-1 block min-h-[40px] rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 py-1 text-[color:var(--wf-text-strong)] sm:min-h-[32px]">
                    <option value="chance">Published chance</option>
                    <option value="source">Source name</option>
                </select>
            </label>}
        </div>}
        {(Object.keys(headings) as Array<keyof typeof headings>).map(group => {
            const rows = grouped[group];
            if (!rows.length) return null;
            const visible = rows.slice(0, Math.max(0, remaining));
            remaining -= visible.length;
            if (!visible.length) return null;
            const hiddenInSection = rows.length - visible.length;
            return <section key={group} className="min-w-0 space-y-2">
                <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                    {headings[group]} · {rows.length}
                    {hiddenInSection > 0 ? (
                        <span className="ml-1.5 text-xs font-normal text-[color:var(--wf-text-dim)]">
                            (showing {visible.length})
                        </span>
                    ) : null}
                </h4>
                {group === "owned" && <p className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--wf-text-muted)]"><span>Owned relic openings</span><InfoHint label="Relic opening requirements">Equip the listed relic in a matching Void Fissure and collect Reactant.</InfoHint></p>}
                {group === "historical" && <p className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--wf-text-muted)]"><span>Not currently farmable</span><InfoHint label="Vaulted source details">Owned vaulted relics can still be opened.</InfoHint></p>}
                {group === "platform" && <p className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--wf-text-muted)]"><span>Platform-specific</span><InfoHint label="Platform details">TennoGen purchases depend on platform and license.</InfoHint></p>}
                {group === "limited" && <p className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--wf-text-muted)]"><span>Event or rotation</span><InfoHint label="Rotation details">Availability changes with the active event or rotation.</InfoHint></p>}
                {visible.map(entryRows => entryRows.length === 1 ? <RouteCard key={entryRows[0]!.id} route={entryRows[0]!} /> :
                    isRewardQuantityGroup(entryRows) ? <QuantityTable key={entryRows[0]!.id} routes={entryRows} /> :
                    <details key={entryRows[0]!.id} className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 text-xs text-[color:var(--wf-text-muted)]">
                        <summary className="cursor-pointer break-words font-semibold text-[color:var(--wf-text-strong)]">
                            {entryRows[0]!.context.locationLabel} · {entryRows.length} missions
                        </summary>
                        <div className="mt-1 min-w-0 break-words">{describeAcquisitionChance(entryRows[0]!.chance)} · {[...new Set(entryRows.map(row => row.context.gameMode).filter(Boolean))].join(", ")}</div>
                        <div className="mt-2 space-y-2">{entryRows.map(route => <RouteCard key={route.id} route={route} />)}</div>
                    </details>)}
            </section>;
        })}
        {!Object.values(groups).some(rows => rows.length) && (
            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-3 text-xs text-[color:var(--wf-text-muted)]">
                No matching methods.{" "}
                {(query || method !== "all") && (
                    <button
                        type="button"
                        className="font-medium text-[color:var(--wf-accent-text)] underline"
                        onClick={() => { setQuery(""); setMethod("all"); setShowAll(false); }}
                    >
                        Reset filters
                    </button>
                )}
            </div>
        )}
        {(hasHiddenGrouped || (showAll && totalGrouped > Math.max(DEFAULT_GROUPED_LIMIT, activeAlternativeGroups))) ? (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                    type="button"
                    aria-expanded={showAll}
                    onClick={() => setShowAll((prev) => !prev)}
                    className="inline-flex min-h-[40px] items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-hover)] sm:min-h-[32px]"
                >
                    {showAll ? `Show fewer methods` : `Show all ${totalGrouped} methods`}
                </button>
                {hasHiddenGrouped && (
                    <span className="text-[11px] text-[color:var(--wf-text-dim)]">
                        {totalGrouped - effectiveLimit} additional grouped {totalGrouped - effectiveLimit === 1 ? "method" : "methods"} available
                    </span>
                )}
            </div>
        ) : null}
    </div>;
}

function QuantityTable({ routes }: { routes: readonly AcquisitionRoute[] }) {
    const first = routes[0]!;
    const context = describeAcquisitionContext(first.context).filter(part => part !== describeAcquisitionRouteTitle(first)).join(" · ");
    return <article className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 text-xs text-[color:var(--wf-text-muted)]">
        <h5 className="min-w-0 break-words font-semibold text-[color:var(--wf-text-strong)]">{describeAcquisitionRouteTitle(first)}</h5>
        {context && <p className="mt-1 min-w-0 break-words">{context}</p>}
        <table className="mt-2 w-full max-w-sm text-left">
            <caption className="sr-only">Reward quantities and chances</caption>
            <thead><tr><th scope="col">Quantity</th><th scope="col">Chance</th></tr></thead>
            <tbody>{routes.map(r => <tr key={r.id}>
                <td>{r.quantityMin?.toLocaleString()}</td><td className="break-words">{describeAcquisitionChance(r.chance)}</td>
            </tr>)}</tbody>
        </table>
        <details className="mt-2">
            <summary className="cursor-pointer font-medium text-[color:var(--wf-text)]">Requirements and evidence</summary>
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
        <summary className="cursor-pointer font-medium text-[color:var(--wf-text)]">Regional mission locations · {locations.length}</summary>
        <p className="mt-1">Containers may appear in these missions. Their presence is not guaranteed.</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">{locations.map(row => <li key={row.sourceId} className="min-w-0 break-words">
            {describeAcquisitionSource(row.sourceId)}
            {row.prerequisites.length > 0 && " · " + row.prerequisites.map(p => describeAcquisitionPrerequisite(p.id)).join(", ")}
        </li>)}</ul>
    </details>;
}

function RouteCard({ route }: { route: AcquisitionRoute }) {
    const label = describeAcquisitionRouteTitle(route);
    const context = describeAcquisitionContext(route.context).filter(part => part !== label).join(" · ");
    const routeRefinement = toRefinementTier(route.context.refinement);
    const evidenceLinks = selectPlayerFacingEvidenceLinks(route.evidence);
    const compactChance = formatCompactChancePercent(route.chance);
    const balancePrerequisites = route.prerequisites.filter((gate) => isItemBalancePrerequisite(gate));
    const standardPrerequisites = route.prerequisites.filter((gate) => !isItemBalancePrerequisite(gate));
    const consumedVerb = route.sourceKind === "vendor" || route.sourceKind === "market" || route.sourceKind === "clan"
        ? "per purchase"
        : "per completion";
    const repeatabilityLabel = route.repeatability ? REPEATABILITY_LABELS[route.repeatability] : "";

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

    return <article className="min-w-0 space-y-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-3 text-xs text-[color:var(--wf-text-muted)]">
        <div className="flex min-w-0 items-start gap-2 font-semibold text-[color:var(--wf-text-strong)]">
            {routeThumbProps ? <CatalogThumb {...routeThumbProps} size="xs" eager /> : null}
            <span className="min-w-0 flex-1 break-words">{label}</span>
        </div>
        {context && <div className="min-w-0 break-words">{context}</div>}
        <div className="flex flex-wrap items-center gap-1.5">
            <span className="max-w-full break-words rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text)]">
                {describeAcquisitionChance(route.chance)}
            </span>
            {route.quantityMin !== null && (
                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text)]">
                    Quantity {route.quantityMin.toLocaleString()}{route.quantityMax !== null && route.quantityMax !== route.quantityMin ? `–${route.quantityMax.toLocaleString()}` : ""}
                </span>
            )}
            {repeatabilityLabel && (
                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[color:var(--wf-text-muted)]">
                    {repeatabilityLabel}
                </span>
            )}
            {route.sourceKind === "relic" && (
                <span className="inline-flex rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5">
                    {route.refinementCostFromIntact != null ? `Radiant · ${route.refinementCostFromIntact.toLocaleString()} Traces` : "Relic opening"}
                </span>
            )}
        </div>
        <SalvageRegionalLocations route={route} />
        {route.rewardDurationSeconds !== undefined && <div className="min-w-0 break-words">Applied effect · {route.rewardDurationSeconds % 3600 === 0
            ? (route.rewardDurationSeconds / 3600).toLocaleString() + " hours"
            : route.rewardDurationSeconds.toLocaleString() + " seconds"}</div>}

        {balancePrerequisites.length > 0 && (
            <div className="space-y-1 rounded-lg border border-[color:var(--wf-info)]/35 bg-[color:var(--wf-info-soft)] px-2.5 py-1.5 text-[color:var(--wf-text)]">
                {balancePrerequisites.map((gate, index) => (
                    <div key={`balance-${index}`} className="flex min-w-0 items-start gap-1.5">
                        {gate.id.startsWith("items:") ? <CatalogThumb catalogId={gate.id} name={itemName(gate.id)} size="xs" eager /> : null}
                        <span className="min-w-0 flex-1 break-words">
                            <span className="font-semibold text-[color:var(--wf-info)]">Entry threshold: </span>
                            {describeItemBalanceRequirement(gate)}
                        </span>
                    </div>
                ))}
            </div>
        )}

        {(route.inputs.length > 0 || route.costs.some((cost) => cost.amount !== null)) && (
            <div className="space-y-1 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5 text-[color:var(--wf-text)]">
                {route.inputs.map((input, index) => (
                    <div key={`input-${index}`} className="flex min-w-0 items-start gap-1.5">
                        <CatalogThumb catalogId={input.itemId} name={itemName(input.itemId)} size="xs" eager />
                        <span className="min-w-0 flex-1 break-words">
                            <span className="font-semibold text-[color:var(--wf-warning)]">Consumes </span>
                            {input.count.toLocaleString()} × {itemName(input.itemId)} {consumedVerb}
                        </span>
                    </div>
                ))}
                {route.costs.map((cost, index) => cost.amount !== null ? (
                    <div key={`cost-${index}`} className="flex min-w-0 items-start gap-1.5">
                        {cost.currencyId ? <CatalogThumb catalogId={cost.currencyId} name={itemName(cost.currencyId)} size="xs" eager /> : null}
                        <span className="min-w-0 flex-1 break-words">
                            <span className="font-semibold text-[color:var(--wf-warning)]">Consumes </span>
                            {cost.amount.toLocaleString()} {itemName(cost.currencyId)} {consumedVerb}
                        </span>
                    </div>
                ) : null)}
            </div>
        )}

        {standardPrerequisites.map((gate, index) => (
            <div key={`prereq-${index}`} className="flex min-w-0 items-start gap-1.5">
                {gate.id.startsWith("items:") ? <CatalogThumb catalogId={gate.id} name={itemName(gate.id)} size="xs" eager /> : null}
                <span className="min-w-0 flex-1 break-words">
                    Requires {gate.id.startsWith("items:") ? itemName(gate.id) : describeAcquisitionPrerequisite(gate.id)}
                    {gate.minimum != null ? " · minimum " + gate.minimum.toLocaleString() : ""}
                </span>
            </div>
        ))}

        {route.sourceId === VOID_SURPLUS_SOURCE && <VoidSurplusRewards />}

        {route.disagreements && route.disagreements.length > 0 && (
            <details className="rounded-lg border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-warning-soft)] px-2.5 py-1.5 text-[11px] text-[color:var(--wf-text)]">
                <summary className="cursor-pointer font-semibold text-[color:var(--wf-warning)]">
                    Source note ({route.disagreements.length === 1 ? "competing rate recorded" : `${route.disagreements.length} source notes`})
                </summary>
                <ul className="mt-1.5 space-y-1.5">
                    {route.disagreements.map((disagreement, index) => (
                        <li key={`${disagreement.field}-${index}`} className="min-w-0 break-words space-y-0.5">
                            <p className="font-medium text-[color:var(--wf-text-strong)]">
                                {disagreement.competingSources.join(" & ")} list {disagreement.competingValue}; {disagreement.acceptedAuthority} lists {disagreement.acceptedValue}.
                            </p>
                            <p className="text-[color:var(--wf-text-muted)]">
                                {disagreement.rationale} (Reviewed {disagreement.reviewedDate})
                            </p>
                        </li>
                    ))}
                </ul>
            </details>
        )}

        {evidenceLinks.length > 0 && (
            <div className="border-t border-[color:var(--wf-border-subtle)] pt-1.5">
                <ul className="space-y-1 text-[11px]" aria-label="Evidence sources">
                    {evidenceLinks.map((link, index) => {
                        const effectiveLocator = link.locator
                            ?? (link.authorityLabel === "DE drop table" ? formatFallbackDropTableLocator(route) : undefined);
                        return (
                            <li key={`${link.authorityLabel}-${link.url}-${index}`} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                                {effectiveLocator ? (
                                    <span className="min-w-0 break-words text-[color:var(--wf-text-muted)]">
                                        {effectiveLocator}
                                        {link.authorityLabel === "DE drop table" && compactChance ? ` · ${compactChance}` : ""}
                                        {" · "}
                                    </span>
                                ) : null}
                                <a
                                    className="font-medium text-[color:var(--wf-accent-text)] underline hover:text-[color:var(--wf-text-strong)]"
                                    href={link.url}
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    {link.authorityLabel}
                                </a>
                                {link.revision ? (
                                    <span className="text-[color:var(--wf-text-dim)]">({link.revision})</span>
                                ) : null}
                            </li>
                        );
                    })}
                </ul>
            </div>
        )}
    </article>;
}
