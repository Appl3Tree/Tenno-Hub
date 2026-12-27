import { lazy, memo, Suspense, useEffect, useMemo, useState, type MouseEventHandler, type PointerEventHandler, type ReactNode } from "react";
import type { RelicAvailabilityLabel } from "../../domain/catalog/relicAvailability";
import { VOID_SURPLUS_SOURCE } from "../../domain/items/voidSurplus";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import { useIsMobileViewport } from "../../lib/useIsMobileViewport";
import type { VaultTrader } from "../../lib/worldStateCache";
import { useAcquisitionPlayerProgress } from "./useAcquisitionPlayerProgress";
import {
    ACQUISITION_METHOD_NAMES,
    acquisitionRouteGroup,
    buildRelicOpeningSummary,
    compareRecommendedAcquisitionRoutes,
    compareRelicOpeningSummaries,
    describeAcquisitionAction,
    describeAcquisitionCost,
    describeAcquisitionDirection,
    describeAcquisitionGate,
    describeAcquisitionPrerequisite,
    describeAcquisitionRouteTitle,
    describeAcquisitionSource,
    evaluateRelicOpeningAccess,
    evaluateRoutePlayerAccess,
    getAcquisitionSortRate,
    getRelicOpeningCollapseKey,
    isAcquisitionPurchase,
    isItemBalancePrerequisite,
    selectPlayerFacingEvidenceLinks,
    type AcquisitionAction,
    type AcquisitionDirection,
    type AcquisitionMethodFilter,
    type AcquisitionRouteGroup,
    type AcquisitionSortMode,
    type RelicOpeningSummary,
    type RoutePlayerAccess,
    type RoutePlayerProgress,
} from "./acquisitionPresentation";

const LazyVoidSurplusRewards = lazy(() =>
    import("./VoidSurplusRewards").then((m) => ({ default: m.VoidSurplusRewards })),
);
type SalvageRegionalRow = { sourceId: string; context: { locationLabel: string }; prerequisites: readonly { id: string }[] };
let cachedSalvageLocations: readonly SalvageRegionalRow[] | null = null;


const GROUP_HEADINGS: Record<AcquisitionRouteGroup, string> = {
    current: "Current methods", owned: "Relic openings", limited: "Time-limited or rotating methods",
    platform: "Platform-specific methods", unverified: "Needs review", historical: "Unavailable methods",
};
const GROUP_ORDER: readonly AcquisitionRouteGroup[] = ["current", "owned", "limited", "platform", "unverified", "historical"];
const INITIAL_ROUTE_LIMIT = 12;
const MOBILE_INITIAL_ROUTE_LIMIT = 4;
const ROW_TRIGGER = "flex min-h-11 w-full cursor-pointer touch-manipulation list-none items-center gap-2 px-3 py-1.5 text-xs hover:bg-[color:var(--wf-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)] sm:min-h-[32px] [&::-webkit-details-marker]:hidden";
const TEXT_BUTTON = "inline-flex min-h-11 touch-manipulation items-center px-2 font-semibold text-[color:var(--wf-accent-text)] underline underline-offset-2 sm:min-h-[32px]";


export type RelicMissionStatus = "available" | "unavailable" | "unknown";

type AcquisitionRouteListProps = {
    routes: readonly AcquisitionRoute[];
    allRelicRoutes?: readonly AcquisitionRoute[];
    query?: string;
    methodFilter?: AcquisitionMethodFilter;
    sortMode?: AcquisitionSortMode;
    relicMissionStatus?: RelicMissionStatus;
    onResetFilters?: MouseEventHandler<HTMLButtonElement>;
    onResetFiltersPointerDown?: PointerEventHandler<HTMLButtonElement>;
    showAll?: boolean;
    onShowAllChange?: (expanded: boolean) => void;
    leadRouteId?: string;
    blueprintRouteIds?: ReadonlySet<string>;
    playerProgress?: RoutePlayerProgress;
    toolbar?: { totalRoutes: number; toggle: ReactNode; controls?: ReactNode };
    children?: ReactNode;
};

/** Display controlled search results; the dossier owns the only filter/sort toolbar. */
type PreparedRoute = {
    route: AcquisitionRoute;
    source: string;
    direction?: AcquisitionDirection;
    action?: AcquisitionAction;
    searchText?: string;
    purchaseCondition?: string;
    rate: number;
    group: AcquisitionRouteGroup;
    isBlueprint: boolean;
    blueprintMeta?: string;
    relicSummary?: RelicOpeningSummary;
};

type GroupedRoutes = {
    lead: PreparedRoute | undefined;
    direct: Record<AcquisitionRouteGroup, readonly PreparedRoute[]>;
    blueprint: readonly PreparedRoute[];
    market: readonly PreparedRoute[];
    total: number;
};

type SectionPreview = {
    key: AcquisitionRouteGroup | "blueprint" | "market";
    title: string;
    group?: AcquisitionRouteGroup;
    totalCount: number;
    rows: readonly PreparedRoute[];
};

// All display labels in a prepared row belong to the same loaded snapshot.
const ROUTE_COLLATOR = new Intl.Collator(undefined);
const preparedDefaultRoutesCache = new WeakMap<
    readonly AcquisitionRoute[],
    { blueprintRouteIds: ReadonlySet<string> | undefined; prepared: PreparedRoute[] }
>();
const orderedDefaultRoutesCache = new WeakMap<
    readonly AcquisitionRoute[],
    { blueprintRouteIds: ReadonlySet<string> | undefined; leadRouteId: string | undefined; grouped: GroupedRoutes }
>();

function getRouteDirection(item: PreparedRoute) {
    return item.direction ??= describeAcquisitionDirection(item.route, item.source);
}

function getRouteAction(item: PreparedRoute): AcquisitionAction {
    return item.action ??= describeAcquisitionAction(item.route, getRouteDirection(item));
}

function matchesRouteQuery(item: PreparedRoute, needle: string): boolean {
    const { route, source, blueprintMeta, relicSummary } = item;
    if (item.searchText === undefined) {
        const { action, destination } = getRouteDirection(item);
        let text = `${action} ${destination} ${source} ${ACQUISITION_METHOD_NAMES[route.sourceKind]} ${route.rewardAlias.value} ${blueprintMeta ?? ""}`;
        if (relicSummary) {
            text += ` ${relicSummary.availabilityLabel ?? ""} ${relicSummary.rarity ?? ""} ${relicSummary.recommendation?.tier ?? ""}`;
            if (relicSummary.stockRecorded && relicSummary.totalOwned > 0) text += " owned";
            for (const tier of relicSummary.tiers) text += ` ${tier.tier} ${tier.condition}`;
        }
        for (const gate of route.prerequisites) text += ` ${describeAcquisitionGate(gate)}`;
        item.searchText = `${text} ${route.chance.kind === "conditional" ? route.chance.condition : ""}`.toLowerCase();
    }
    return item.searchText.includes(needle) || (isAcquisitionPurchase(route)
        && (item.purchaseCondition ??= getRouteAction(item).condition.toLowerCase()).includes(needle));
}

function useLiveVaultTrader(enabled: boolean): VaultTrader | null {
    const [vaultTrader, setVaultTrader] = useState<VaultTrader | null>(null);
    useEffect(() => {
        if (!enabled || typeof window === "undefined") return;
        let cancelled = false;
        let unsubscribe: (() => void) | undefined;
        void import("../../lib/worldStateCache").then((mod) => {
            if (cancelled) return;
            const sync = () => {
                if (!cancelled) setVaultTrader(mod.getWorldStateSnapshot().data?.vaultTrader ?? null);
            };
            unsubscribe = mod.subscribeWorldState(sync);
            sync();
        }).catch(() => undefined);
        return () => {
            cancelled = true;
            unsubscribe?.();
        };
    }, [enabled]);
    return vaultTrader;
}

export function AcquisitionRouteList(props: AcquisitionRouteListProps) {
    if (props.playerProgress) {
        return <AcquisitionRouteListInner {...props} progress={props.playerProgress} />;
    }
    return <AcquisitionRouteListWithStore {...props} />;
}

function AcquisitionRouteListWithStore(props: AcquisitionRouteListProps) {
    const progress = useAcquisitionPlayerProgress();
    return <AcquisitionRouteListInner {...props} progress={progress} />;
}

function AcquisitionRouteListInner({ routes, allRelicRoutes, query = "", methodFilter = "all", sortMode = "recommended", relicMissionStatus,
    onResetFilters, onResetFiltersPointerDown, showAll, onShowAllChange, leadRouteId, blueprintRouteIds, progress, toolbar, children }: AcquisitionRouteListProps & { progress: RoutePlayerProgress }) {
    const [uncontrolledShowAll, setUncontrolledShowAll] = useState(false);
    const isMobileViewport = useIsMobileViewport();
    const previewLimit = isMobileViewport ? MOBILE_INITIAL_ROUTE_LIMIT : INITIAL_ROUTE_LIMIT;
    const expanded = showAll ?? uncontrolledShowAll;
    const toggleShowAll = () => {
        const next = !expanded;
        if (onShowAllChange) onShowAllChange(next);
        else setUncontrolledShowAll(next);
    };
    const hasRelicOpenings = useMemo(
        () => routes.some(route => getRelicOpeningCollapseKey(route) !== null),
        [routes],
    );
    const liveVaultTrader = useLiveVaultTrader(hasRelicOpenings && progress.vaultTrader === undefined);
    const effectiveVaultTrader = progress.vaultTrader ?? liveVaultTrader;
    const relicInventoryIdsByKey = useMemo(() => {
        if (!hasRelicOpenings) return null;
        const sourceRoutes = allRelicRoutes ?? routes;
        const map = new Map<string, Set<string>>();
        for (const route of sourceRoutes) {
            const key = getRelicOpeningCollapseKey(route);
            if (!key) continue;
            let ids = map.get(key);
            if (!ids) {
                ids = new Set<string>();
                map.set(key, ids);
            }
            if (route.context.baseRelicId) ids.add(route.context.baseRelicId);
            for (const input of route.inputs) ids.add(input.itemId);
        }
        return map;
    }, [hasRelicOpenings, allRelicRoutes, routes]);
    const prepared = useMemo<PreparedRoute[]>(() => {
        const canCache = !relicMissionStatus && !hasRelicOpenings;
        if (canCache) {
            const cached = preparedDefaultRoutesCache.get(routes);
            if (cached && cached.blueprintRouteIds === blueprintRouteIds) return cached.prepared;
        }
        const built: PreparedRoute[] = [];
        const relicGroups = new Map<string, { routes: AcquisitionRoute[]; isBlueprint: boolean; blueprintMeta?: string }>();
        for (const route of routes) {
            const isBlueprint = Boolean(blueprintRouteIds?.has(route.id));
            const blueprintMeta = isBlueprint ? describeAcquisitionPrerequisite(route.rewardItemId) : undefined;
            const collapseKey = getRelicOpeningCollapseKey(route);
            if (collapseKey) {
                const existing = relicGroups.get(collapseKey);
                if (existing) {
                    existing.routes.push(route);
                } else {
                    relicGroups.set(collapseKey, { routes: [route], isBlueprint, blueprintMeta });
                }
                continue;
            }
            const source = describeAcquisitionRouteTitle(route);
            const group: AcquisitionRouteGroup = route.sourceKind === "mission" && relicMissionStatus && relicMissionStatus !== "available"
                ? relicMissionStatus === "unavailable" ? "historical" : "unverified"
                : acquisitionRouteGroup(route);
            built.push({ route, source, rate: getAcquisitionSortRate(route), group, isBlueprint, blueprintMeta });
        }
        for (const [collapseKey, grouped] of relicGroups) {
            const relicSummary = buildRelicOpeningSummary(
                grouped.routes,
                progress,
                sortMode,
                relicInventoryIdsByKey?.get(collapseKey),
                effectiveVaultTrader,
            );
            const source = describeAcquisitionRouteTitle(relicSummary.primaryRoute);
            built.push({
                route: relicSummary.primaryRoute,
                source,
                rate: relicSummary.primaryRate,
                group: "owned",
                isBlueprint: grouped.isBlueprint,
                blueprintMeta: grouped.blueprintMeta,
                relicSummary,
            });
        }
        if (canCache) preparedDefaultRoutesCache.set(routes, { blueprintRouteIds, prepared: built });
        return built;
    }, [routes, blueprintRouteIds, relicMissionStatus, hasRelicOpenings, progress, sortMode, relicInventoryIdsByKey, effectiveVaultTrader]);
    const ordered = useMemo<GroupedRoutes>(() => {
        const canCache = sortMode === "recommended" && !relicMissionStatus && !hasRelicOpenings;
        if (canCache) {
            const cached = orderedDefaultRoutesCache.get(routes);
            if (cached && cached.blueprintRouteIds === blueprintRouteIds && cached.leadRouteId === leadRouteId) return cached.grouped;
        }
        const sorted = [...prepared].sort((a, b) => {
            if (a.relicSummary && b.relicSummary) {
                const byRelic = compareRelicOpeningSummaries(a.relicSummary, b.relicSummary, sortMode);
                if (byRelic) return byRelic;
            } else {
                const byRoute = sortMode === "recommended"
                    ? compareRecommendedAcquisitionRoutes(a.route, b.route, a.rate, b.rate)
                    : sortMode === "chance_desc"
                        ? b.rate - a.rate
                        : 0;
                if (byRoute) return byRoute;
            }
            return ROUTE_COLLATOR.compare(a.source, b.source) || ROUTE_COLLATOR.compare(a.route.id, b.route.id);
        });
        const direct: Record<AcquisitionRouteGroup, PreparedRoute[]> = {
            current: [], owned: [], limited: [], platform: [], unverified: [], historical: [],
        };
        const blueprint: PreparedRoute[] = [];
        const market: PreparedRoute[] = [];
        let lead: PreparedRoute | undefined;
        for (const item of sorted) {
            if (sortMode === "recommended" && item.route.id === leadRouteId) lead = item;
            else if (item.isBlueprint) blueprint.push(item);
            else if (item.route.sourceKind === "market") market.push(item);
            else direct[item.group].push(item);
        }
        const grouped: GroupedRoutes = { lead, direct, blueprint, market, total: sorted.length };
        if (canCache) orderedDefaultRoutesCache.set(routes, { blueprintRouteIds, leadRouteId, grouped });
        return grouped;
    }, [prepared, routes, sortMode, leadRouteId, blueprintRouteIds, relicMissionStatus, hasRelicOpenings]);
    const filtered = useMemo<GroupedRoutes>(() => {
        const needle = query.trim().toLowerCase();
        if (!needle && methodFilter === "all") return ordered;
        const matches = (item: PreparedRoute) =>
            (methodFilter === "all" || item.route.sourceKind === methodFilter)
            && (!needle || matchesRouteQuery(item, needle));
        const filterList = (items: readonly PreparedRoute[]) => {
            if (!items.length) return items;
            const next: PreparedRoute[] = [];
            for (const item of items) if (matches(item)) next.push(item);
            return next;
        };
        const lead = ordered.lead && matches(ordered.lead) ? ordered.lead : undefined;
        const direct: Record<AcquisitionRouteGroup, readonly PreparedRoute[]> = {
            current: filterList(ordered.direct.current),
            owned: filterList(ordered.direct.owned),
            limited: filterList(ordered.direct.limited),
            platform: filterList(ordered.direct.platform),
            unverified: filterList(ordered.direct.unverified),
            historical: filterList(ordered.direct.historical),
        };
        const blueprint = filterList(ordered.blueprint);
        const market = filterList(ordered.market);
        let total = Number(Boolean(lead)) + blueprint.length + market.length;
        for (const group of GROUP_ORDER) total += direct[group].length;
        return { lead, direct, blueprint, market, total };
    }, [ordered, query, methodFilter]);
    const { lead, total } = filtered;
    const windowLimit = typeof window === "undefined" ? Infinity : previewLimit;
    const canExpand = total - Number(Boolean(lead)) > windowLimit;
    const defaultPreviews = useMemo(() => buildSectionPreviews(ordered, windowLimit,
        sortMode === "recommended" ? ordered.lead?.route.sourceId ?? "" : undefined), [ordered, windowLimit, sortMode]);
    const activePreviews = useMemo(() => {
        if (total === 0) return [];
        if (filtered === ordered && !(expanded && canExpand)) return defaultPreviews;
        return buildSectionPreviews(filtered, canExpand && !expanded ? windowLimit : Infinity,
            sortMode === "recommended" ? lead?.route.sourceId ?? "" : undefined);
    }, [filtered, ordered, defaultPreviews, total, canExpand, expanded, windowLimit, sortMode, lead]);
    // Reuse the bounded preview across queries so clearing a filter doesn't mount rows again.
    const keepPreview = typeof document !== "undefined";
    const retainedLead = keepPreview ? ordered.lead : lead;
    const retainExpandButton = keepPreview && ordered.total - Number(Boolean(ordered.lead)) > windowLimit;

    return <div className="min-w-0">
        {retainedLead && <RouteRow key={retainedLead.route.id} item={retainedLead} progress={progress} group="current" lead hidden={!lead} />}
        {toolbar && <div className="border-b border-[color:var(--wf-border-subtle)] text-xs">
            <div className="flex min-h-11 items-center justify-between gap-2 px-3 text-[color:var(--wf-text-muted)] sm:min-h-[32px]">
                <span className="tabular-nums" aria-live="polite">
                    {total === toolbar.totalRoutes ? `${total.toLocaleString()} ${total === 1 ? "route" : "routes"}`
                        : `${total.toLocaleString()} of ${toolbar.totalRoutes.toLocaleString()} routes`}
                </span>
                {toolbar.toggle}
            </div>
            {toolbar.controls}
        </div>}
        {children}
        <RoutePreviewSections previews={activePreviews} retained={keepPreview ? defaultPreviews : activePreviews} progress={progress} />
        {((keepPreview && onResetFilters) || total === 0) && <div hidden={total !== 0}
            className="flex flex-wrap items-center gap-x-2 border-t border-[color:var(--wf-border-subtle)] px-3 py-1.5 text-xs text-[color:var(--wf-text-muted)]" role="status">
            <p>No routes match the active filters</p>
            {onResetFilters && <button type="button" className={TEXT_BUTTON} onPointerDown={onResetFiltersPointerDown} onClick={onResetFilters}>Clear filters</button>}
        </div>}
        {(canExpand || retainExpandButton) && (
            <button type="button" hidden={!canExpand} aria-expanded={expanded} onClick={toggleShowAll} className={TEXT_BUTTON}>
                {expanded ? "Show fewer methods" : `Show all ${total.toLocaleString()} methods`}
            </button>
        )}
    </div>;
}

const RoutePreviewSections = memo(function RoutePreviewSections({ previews, retained, progress }: {
    previews: readonly SectionPreview[]; retained: readonly SectionPreview[]; progress: RoutePlayerProgress;
}) {
    return <>{retained.map(section => <RoutePreviewSection key={section.key} section={section} progress={progress}
        visible={previews === retained ? section : previews.find(preview => preview.key === section.key)} />)}</>;
});

const RoutePreviewSection = memo(function RoutePreviewSection({ section, visible, progress }: {
    section: SectionPreview; visible: SectionPreview | undefined; progress: RoutePlayerProgress;
}) {
    const { title, group, totalCount } = visible ?? section;
    const visibleRows = visible?.rows ?? section.rows;
    const visibleCount = visibleRows.length;
    // Hiding an entire section and clearing the query reuse the same row elements.
    const rows = useMemo(() => {
        const items = visibleRows === section.rows ? visibleRows :
            [...visibleRows, ...section.rows.filter(item => !visibleRows.includes(item))];
        return items.map((item, index) => <RouteRow key={item.route.id} item={item} progress={progress} group={group}
            hidden={index >= visibleCount} divider={index < visibleCount - 1} />);
    }, [visibleRows, section.rows, visibleCount, group, progress]);
    return <section className="mb-3 min-w-0 overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/50 [contain:layout_style]" hidden={!visible}>
        <h4 className="border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)]/70 px-3.5 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)]">
            {title} · {totalCount.toLocaleString()}
            {visibleCount < totalCount && <span className="ml-1.5 font-normal text-[color:var(--wf-text-muted)]"> (showing {visibleCount})</span>}
        </h4>
        {rows}
    </section>;
});

function routePreview(items: readonly PreparedRoute[], limit: number, leadSource?: string): readonly PreparedRoute[] {
    if (items.length <= limit) return items;
    if (!limit || leadSource === undefined) return items.slice(0, limit);

    // Show distinct sources first so rotating drops or bounty stages don't crowd out other destinations.
    const seen = new Set([leadSource]);
    const visible: PreparedRoute[] = [];
    const repeats: PreparedRoute[] = [];
    for (const item of items) {
        if (seen.has(item.route.sourceId)) {
            if (repeats.length < limit) repeats.push(item);
        } else {
            seen.add(item.route.sourceId);
            visible.push(item);
            if (visible.length === limit) return visible;
        }
    }
    visible.push(...repeats.slice(0, limit - visible.length));
    return visible;
}

function buildSectionPreviews(grouped: GroupedRoutes, limit: number, leadSource?: string): SectionPreview[] {
    const sections: { key: SectionPreview["key"]; title: string; items: readonly PreparedRoute[]; group?: AcquisitionRouteGroup }[] = [
        ...GROUP_ORDER.map(group => ({ key: group, group, title: GROUP_HEADINGS[group], items: grouped.direct[group] })),
        { key: "blueprint", title: "Crafted in Foundry — Blueprint acquisition:", items: grouped.blueprint },
        { key: "market", title: grouped.market.length && grouped.market.every(item => item.route.costs.some(cost => cost.currencyId === "currency:platinum"))
            ? "Market / Platinum purchase" : "Market purchases", items: grouped.market },
    ];
    let remaining = limit;
    const previews: SectionPreview[] = [];
    for (const { key, title, items, group } of sections) {
        if (!items.length) continue;
        const rows = routePreview(items, remaining, group === "current" ? leadSource : undefined);
        remaining -= rows.length;
        previews.push({ key, title, group, totalCount: items.length, rows });
    }
    return previews;
}


const makeMethodIcon = (path: string) => <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2"
    className="size-4 shrink-0 text-[color:var(--wf-text-muted)]"><path d={path} strokeLinejoin="round" /></svg>;
const ICON_ENEMY = makeMethodIcon("M8 2v3m0 6v3M2 8h3m6 0h3M8 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z");
const ICON_RELIC = makeMethodIcon("m8 2 5 3v6l-5 3-5-3V5l5-3Zm0 0v12M3 5l10 6m0-6L3 11");
const ICON_SHOP = makeMethodIcon("M3 6h10l-1 8H4L3 6Zm3 0V4a2 2 0 1 1 4 0v2");
const ICON_MISSION = makeMethodIcon("M8 14s4-4.1 4-7a4 4 0 1 0-8 0c0 2.9 4 7 4 7Zm0-8v2");
const ICON_OTHER = makeMethodIcon("M4 2h6l2 2v10H4V2Zm2.5 5h3m-3 3h3");
const CHEVRON_EL = <span aria-hidden="true" className="mr-0.5 size-1.5 shrink-0 -rotate-45 border-r border-b border-[color:var(--wf-text-muted)] group-open:rotate-45" />;

function methodIconEl(kind: AcquisitionRoute["sourceKind"]) {
    return kind === "enemy" ? ICON_ENEMY
        : kind === "relic" ? ICON_RELIC
        : kind === "vendor" || kind === "market" || kind === "clan" ? ICON_SHOP
        : kind === "mission" ? ICON_MISSION
        : ICON_OTHER;
}

function MethodIcon({ kind }: { kind: AcquisitionRoute["sourceKind"] }) {
    return methodIconEl(kind);
}

function Chevron() {
    return CHEVRON_EL;
}

const RELIC_BADGE_TONE: Record<RelicAvailabilityLabel, string> = {
    Active: "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
    "Evergreen (Perita)": "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
    "Prime Resurgence": "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
    "Available via Palladino": "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
    Baro: "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
    Vaulted: "border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-warning-soft)]/70 text-[color:var(--wf-warning)]",
    Retired: "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-[color:var(--wf-text-muted)]",
    "Availability unverified": "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] text-[color:var(--wf-text-muted)]",
};

function describeRelicSummarySubtitle(relicSummary: RelicOpeningSummary): string {
    const { primaryTier, recommendation, tiers } = relicSummary;
    const tracePart = primaryTier.traces !== null ? ` (${primaryTier.traces.toLocaleString()} traces)` : "";
    if (tiers.length > 1 && recommendation && primaryTier.isRecommended) {
        return `Recommended: ${primaryTier.tier}${tracePart}`;
    }
    if (tiers.length > 1) {
        return `${primaryTier.tier}${tracePart} · Best odds`;
    }
    return primaryTier.tier === "Unrefinable" ? "Unrefinable" : `${primaryTier.tier}${tracePart}`;
}

function RelicStatusPills({ summary }: { summary: RelicOpeningSummary }) {
    const ownedTone = summary.stockRecorded && summary.totalOwned > 0
        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)]/80 text-[color:var(--wf-text-muted)]";
    return <span className="mt-1 flex flex-wrap items-center gap-1.5">
        {summary.availabilityLabel && (
            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-none ${RELIC_BADGE_TONE[summary.availabilityLabel]}`}>
                {summary.availabilityLabel}
            </span>
        )}
        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-none tabular-nums ${ownedTone}`}>
            {summary.stockRecorded ? `Owned ${summary.totalOwned.toLocaleString()}` : "Stock unrecorded"}
        </span>
    </span>;
}

function ActionLabel({ action, meta, lead, relicSummary }: {
    action: AcquisitionAction; meta?: string; lead?: boolean; relicSummary?: RelicOpeningSummary;
}) {
    const subtitle = relicSummary ? describeRelicSummarySubtitle(relicSummary) : action.destination;
    return <span className="min-w-0 flex-1 leading-tight">
        {lead && <span className="mb-1 inline-block rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[color:var(--wf-accent-text)]">Lead route</span>}
        <span className="block break-words font-semibold text-[color:var(--wf-text-strong)]">{action.action}</span>
        {subtitle && <span className="block break-words text-[11px] text-[color:var(--wf-text-muted)]">{subtitle}</span>}
        {relicSummary && <RelicStatusPills summary={relicSummary} />}
        {meta && <span className="block text-[11px] text-[color:var(--wf-text-muted)] [overflow-wrap:anywhere]">{meta}</span>}
    </span>;
}

function RouteMetric({ condition }: { condition: string }) {
    return <span className="max-w-[42%] shrink-0 break-words rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-right text-xs font-semibold leading-tight tabular-nums text-[color:var(--wf-text-strong)]">{condition}</span>;
}

const RouteRow = memo(function RouteRow({ item, progress, group, lead = false, hidden = false, divider = false }: {
    item: PreparedRoute; progress: RoutePlayerProgress; group?: AcquisitionRouteGroup; lead?: boolean; hidden?: boolean; divider?: boolean;
}) {
    // Keep evidence in static audits without mounting closed details in the browser.
    const [opened, setOpened] = useState(typeof window === "undefined");
    // The summary and evidence are unchanged when a query simply hides this row.
    const contents = useMemo(() => {
        const { route, blueprintMeta, relicSummary } = item;
        const action = getRouteAction(item);
        const access = opened || progress.hasAccountData || progress.inventoryCounts
            ? (relicSummary ? evaluateRelicOpeningAccess(relicSummary, progress) : evaluateRoutePlayerAccess(route, progress))
            : undefined;
        const gate = lead ? route.prerequisites[0] : undefined;
        const relicLockedGate = relicSummary && access?.status === "locked" && relicSummary.totalOwned > 0
            ? access.missingLabels[0] : undefined;
        const requirement = relicSummary
            ? (relicLockedGate ? `Locked · ${relicLockedGate}` : gate ? `Requires ${describeAcquisitionGate(gate)}` : undefined)
            : access?.status === "locked" ? `Locked · ${access.missingLabels[0]}`
                : gate ? `Requires ${describeAcquisitionGate(gate)}` : undefined;
        const meta = blueprintMeta && requirement ? `${blueprintMeta} · ${requirement}` : blueprintMeta ?? requirement;
        return <>
            <summary className={lead || relicSummary ? `${ROW_TRIGGER} py-2` : ROW_TRIGGER} onClick={opened ? undefined : () => setOpened(true)}>
                {methodIconEl(route.sourceKind)}
                <ActionLabel action={action} meta={meta} lead={lead} relicSummary={relicSummary} />
                <RouteMetric condition={action.condition} />
                {CHEVRON_EL}
            </summary>
            {opened && access && <RouteDetails route={route} action={action} access={access} group={group} relicSummary={relicSummary} />}
        </>;
    }, [item, progress, group, lead, opened]);
    return <details
        hidden={hidden}
        open={hidden && opened ? false : undefined}
        className={lead ? "group mb-3 min-w-0 overflow-hidden rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)]/30 shadow-xs [contain:layout_style]"
            : divider ? "group min-w-0 border-b border-[color:var(--wf-border-subtle)] [contain:layout_style]" : "group min-w-0 [contain:layout_style]"}
        onToggle={opened ? undefined : (event) => { if (event.currentTarget.open) setOpened(true); }}
    >{contents}</details>;
});

export function AcquisitionPurchaseCard({ route, playerProgress }: { route: AcquisitionRoute; playerProgress?: RoutePlayerProgress }) {
    const [opened, setOpened] = useState(typeof window === "undefined");
    const action = useMemo(() => describeAcquisitionAction(route), [route]);
    const progress = useAcquisitionPlayerProgress(playerProgress);
    const gate = route.prerequisites[0];
    const requirement = gate && (isItemBalancePrerequisite(gate) ? describeAcquisitionGate(gate) : `Requires ${describeAcquisitionGate(gate)}`);
    const otherGates = route.prerequisites.length - 1;
    const meta = requirement && otherGates > 0 ? `${requirement} + ${otherGates} more` : requirement;
    return <section aria-label="Purchase route" className="min-w-0 overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/50">
        <div className="flex items-center gap-2 px-3 py-2.5 text-xs">
            <MethodIcon kind={route.sourceKind} />
            <ActionLabel action={action} meta={meta} />
            <RouteMetric condition={action.condition} />
        </div>
        <details
            className="group border-t border-[color:var(--wf-border-subtle)]"
            onToggle={(event) => { if (event.currentTarget.open && !opened) setOpened(true); }}
        >
            <summary
                className={`${ROW_TRIGGER} justify-between font-medium text-[color:var(--wf-accent-text)]`}
                onClick={() => { if (!opened) setOpened(true); }}
            >
                Details &amp; sources <Chevron />
            </summary>
            {opened && <RouteDetails route={route} action={action} access={evaluateRoutePlayerAccess(route, progress)} />}
        </details>
    </section>;
}

const REPEATABILITY_LABELS: Record<NonNullable<AcquisitionRoute["repeatability"]>, string> = {
    repeatable: "Repeatable", "one-time": "One-time reward", weekly: "Weekly reset", daily: "Daily reset", "event-limited": "Event-limited", unknown: "",
};

function formatFallbackDropTableLocator(route: AcquisitionRoute): string {
    const title = describeAcquisitionRouteTitle(route);
    const { rotation, bountyStage } = route.context;
    if (rotation) return `${title} › ${rotation === "Weekly Warframe choice" ? rotation : `Rotation ${rotation}`}`;
    return bountyStage === undefined ? title : `${title} › Stage ${bountyStage}`;
}

function SalvageRegionalLocations({ route }: { route: AcquisitionRoute }) {
    const isSalvage = route.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Salvage"
        && route.evidence.some(e => e.field === "Container Region Resource trigger and table selection");
    const [rows, setRows] = useState<readonly SalvageRegionalRow[] | null>(cachedSalvageLocations);
    useEffect(() => {
        if (!isSalvage || rows) return;
        let cancelled = false;
        void import("../../domain/items/salvageRegionalLocations.v1.json").then((mod) => {
            cachedSalvageLocations = mod.default as readonly SalvageRegionalRow[];
            if (!cancelled) setRows(cachedSalvageLocations);
        });
        return () => { cancelled = true; };
    }, [isSalvage, rows]);
    if (!isSalvage || !rows) return null;
    const locations = rows.filter(row => row.context.locationLabel === route.context.locationLabel);
    if (locations.length === 0) return null;
    return <details>
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-[color:var(--wf-accent-text)] underline sm:min-h-[32px]">
            Regional mission locations · {locations.length}
        </summary>
        <p>Containers may appear in these missions. Their presence is not guaranteed.</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">{locations.map(row => <li key={row.sourceId} className="break-words">
            {describeAcquisitionSource(row.sourceId)}
            {row.prerequisites.length > 0 && " · " + row.prerequisites.map(p => describeAcquisitionPrerequisite(p.id)).join(", ")}
        </li>)}</ul>
    </details>;
}

function RouteDetails({ route, action, access, group = acquisitionRouteGroup(route), relicSummary }: {
    route: AcquisitionRoute; action: AcquisitionAction; access: RoutePlayerAccess; group?: AcquisitionRouteGroup; relicSummary?: RelicOpeningSummary;
}) {
    const purchase = isAcquisitionPurchase(route);
    const basis = purchase ? "per purchase" : "per completion";
    const quantity = route.quantityMin === null ? null : `Quantity ${route.quantityMin.toLocaleString()}${
        route.quantityMax !== null && route.quantityMax !== route.quantityMin ? `–${route.quantityMax.toLocaleString()}` : ""}`;
    const repeatability = route.repeatability ? REPEATABILITY_LABELS[route.repeatability] : "";
    const evidenceLinks = selectPlayerFacingEvidenceLinks(route.evidence);
    const stage = purchase ? route.context.stageLabel : undefined;
    const knownCondition = route.chance.kind === "conditional" && route.chance.trigger.kind === "known"
        && !/^(?:the enemy drop-table roll occurs\.|source (?:mod )?drop roll)$/i.test(route.chance.condition)
        ? route.chance.condition : null;
    return <div className="min-w-0 space-y-1.5 border-t border-[color:var(--wf-border-subtle)] px-3 py-2 text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
        {action.rateDetail && <p className="break-words tabular-nums text-[color:var(--wf-text)]">{action.rateDetail}</p>}
        {knownCondition && <p className="break-words">{knownCondition}</p>}
        {stage && <p className="break-words">{stage}</p>}
        {(quantity || repeatability) && <p className="tabular-nums">{[quantity, repeatability].filter(Boolean).join(" · ")}</p>}
        {group !== "current" && group !== "owned" && <p>{GROUP_HEADINGS[group]}</p>}
        {route.tradeEligibility === "untradable" && <p>Untradeable.</p>}
        {route.tradeEligibility === "part-or-bp-only" && <p>Only the blueprint or parts are tradeable.</p>}
        {relicSummary && relicSummary.tiers.length > 1 && (
            <div className="space-y-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]/70 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-[color:var(--wf-text-strong)]">
                        Refinement odds{relicSummary.rarity ? ` · ${relicSummary.rarity} slot` : ""}
                    </p>
                    {relicSummary.availabilityLabel && (
                        <span className="text-[11px] text-[color:var(--wf-text-muted)]">{relicSummary.availabilityLabel}</span>
                    )}
                </div>
                {relicSummary.recommendation && (
                    <p className="text-[11px] text-[color:var(--wf-text-muted)]">{relicSummary.recommendation.reason}</p>
                )}
                <ul aria-label="Refinement odds" className="divide-y divide-[color:var(--wf-border-subtle)]/70 text-[11px]">
                    {relicSummary.tiers.map((tierRow) => (
                        <li key={tierRow.tier} className="flex flex-wrap items-center justify-between gap-2 py-1">
                            <span className="flex flex-wrap items-center gap-1.5 font-medium text-[color:var(--wf-text-strong)]">
                                <span>{tierRow.tier}</span>
                                {tierRow.isRecommended && (
                                    <span className="rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[color:var(--wf-accent-text)]">
                                        Recommended
                                    </span>
                                )}
                                {tierRow.traces !== null && (
                                    <span className="font-normal tabular-nums text-[color:var(--wf-text-muted)]">
                                        {tierRow.traces.toLocaleString()} traces
                                    </span>
                                )}
                            </span>
                            <span className="flex items-center gap-2.5 tabular-nums">
                                {relicSummary.stockRecorded && (
                                    <span className={tierRow.owned > 0 ? "font-semibold text-[color:var(--wf-accent-text)]" : "text-[color:var(--wf-text-muted)]"}>
                                        ×{tierRow.owned.toLocaleString()}
                                    </span>
                                )}
                                <span className="font-semibold text-[color:var(--wf-text-strong)]">{tierRow.condition}</span>
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
        )}
        {group === "owned" && <p>Open an owned relic in a matching Void Fissure and collect Reactant.</p>}
        {!relicSummary && route.refinementCostFromIntact != null && <p className="tabular-nums">{route.refinementCostFromIntact.toLocaleString()} Void Traces from Intact</p>}
        {route.rewardDurationSeconds !== undefined && <p className="tabular-nums">Applied effect · {route.rewardDurationSeconds % 3600 === 0
            ? `${(route.rewardDurationSeconds / 3600).toLocaleString()} hours` : `${route.rewardDurationSeconds.toLocaleString()} seconds`}</p>}
        {relicSummary && relicSummary.tiers.length > 1 ? (
            <p className="break-words tabular-nums">
                <span className="font-medium text-[color:var(--wf-text)]">Consumes </span>
                1 × {describeAcquisitionSource(relicSummary.sourceId)} per opening
                {relicSummary.primaryTier.traces && relicSummary.primaryTier.traces > 0
                    ? ` (+ ${relicSummary.primaryTier.traces.toLocaleString()} Void Traces from Intact for ${relicSummary.primaryTier.tier})`
                    : ""}
            </p>
        ) : route.inputs.map(input => <p key={input.itemId} className="break-words tabular-nums">
            <span className="font-medium text-[color:var(--wf-text)]">Consumes </span>
            {input.count.toLocaleString()} × {describeAcquisitionPrerequisite(input.itemId)} {basis}
        </p>)}
        {route.costs.map((cost, index) => cost.amount !== null && <p key={index} className="break-words tabular-nums">
            <span className="font-medium text-[color:var(--wf-text)]">{purchase ? "Price: " : "Consumes "}</span>
            {describeAcquisitionCost(cost.amount, cost.currencyId)} {basis}
        </p>)}
        {access.status !== "no-prerequisites" && <div className="border-t border-[color:var(--wf-border-subtle)] pt-1.5">
            <p className="font-semibold text-[color:var(--wf-text-strong)]">
                {access.status === "accessible"
                    ? (relicSummary
                        ? `Requirements met · ${relicSummary.totalOwned.toLocaleString()} owned across refinements`
                        : "Requirements met")
                    : access.status === "locked" ? "Locked" : "Requirements unverified"}
            </p>
            <ul>{route.prerequisites.map((gate, index) => {
                const balance = isItemBalancePrerequisite(gate);
                return <li key={`${gate.id}-${index}`} className="break-words">
                    {balance ? <span className="font-medium text-[color:var(--wf-text)]">Entry threshold: </span> : "Requires "}
                    {describeAcquisitionGate(gate)}
                </li>;
            })}</ul>
        </div>}
        <SalvageRegionalLocations route={route} />
        {route.sourceId === VOID_SURPLUS_SOURCE && <Suspense fallback={null}><LazyVoidSurplusRewards /></Suspense>}
        {route.disagreements && route.disagreements.length > 0 && <div className="border-t border-[color:var(--wf-border-subtle)] pt-1.5">
            <p className="font-semibold text-[color:var(--wf-text-strong)]">Source notes</p>
            <ul className="space-y-1.5">{route.disagreements.map((note, index) => <li key={`${note.field}-${index}`} className="break-words">
                <p className="text-[color:var(--wf-text)]">{note.competingSources.join(" & ")} list {note.competingValue}; {note.acceptedAuthority} lists {note.acceptedValue}.</p>
                <p>{note.rationale} (Reviewed {note.reviewedDate})</p>
            </li>)}</ul>
        </div>}
        {evidenceLinks.length > 0 && <ul className="border-t border-[color:var(--wf-border-subtle)]" aria-label="Evidence sources">
            {evidenceLinks.map(link => {
                const locator = link.locator ?? (link.authorityLabel === "DE drop table" ? formatFallbackDropTableLocator(route) : undefined);
                return <li key={link.url} className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px]">
                    <a href={link.url} target="_blank" rel="noreferrer" className={`${TEXT_BUTTON} px-0`}>{link.authorityLabel}</a>
                    {locator && <span className="break-words">· {locator}</span>}
                    {link.revision && <span>({link.revision})</span>}
                </li>;
            })}
        </ul>}
    </div>;
}
