import { lazy, memo, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import ErrorBoundary from "../../app/ErrorBoundary";
import { evaluateCatalogRecordEligibility, formatPlayerAuthoritativeDisposition } from "../../domain/catalog/acquisitionEligibility";
import { getAdversaryBlueprintWrapperInfo, type AdversaryBlueprintWrapperInfo } from "../../domain/catalog/adversaryBlueprintWrappers";
import { getResourceRewardInventoryId } from "../../domain/catalog/resourceRewardRecords";
import { getActiveAcquisitionManifest } from "../../domain/items/acquisitionAssetManifest";
import type { ItemAcquisitionDisposition } from "../../domain/items/itemAcquisitionDispositions";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { buildSearchDetailHash, type SearchDetailRef } from "../../domain/search/searchDetailHash";
import { getAcquisitionItemDetailRef, getAcquisitionItemDisplayName } from "../dossier/dossierPrebuiltProjection";
import { AcquisitionCraftingMethods as StaticAcquisitionCraftingMethods } from "./AcquisitionCraftingMethods";
import { AcquisitionPurchaseCard, AcquisitionRouteList, type RelicMissionStatus } from "./AcquisitionRouteList";
import { useAcquisitionPlayerProgress } from "./useAcquisitionPlayerProgress";
import { useCetusDaylight } from "./useCetusDaylight";
import { useLiveVaultTrader } from "./useLiveVaultTrader";
import {
    ACQUISITION_METHOD_NAMES,
    buildRelicOpeningSummary,
    countCollapsedAcquisitionRoutes,
    evaluateRelicOpeningAccess,
    evaluateRoutePlayerAccess,
    formatEvidenceAuthorityLabel,
    getRelicOpeningCollapseKey,
    isAcquisitionPurchase,
    isAuthoritativeAcquisitionEvidenceUrl,
    isCetusDaylightFarmableRoute,
    isRouteExcludedWhenHidingVaulted,
    isRouteFarmableNow,
    selectLeadAcquisitionRouteId,
    type AcquisitionMethodFilter,
    type AcquisitionSortMode,
    type RelicOpeningSummary,
    type RoutePlayerProgress,
} from "./acquisitionPresentation";
import { dedupeAcquisitionRoutes } from "./groupAcquisitionRoutes";
import {
    getCachedItemAcquisitionMethodsData,
    loadItemAcquisitionMethodsData,
    type ItemAcquisitionMethodsData,
    type RefinedRelicAcquisitionNote,
} from "./itemAcquisitionMethodsLoader";

const LINK_CLASS = "inline-flex min-h-11 touch-manipulation items-center font-medium text-[color:var(--wf-accent-text)] underline underline-offset-2 hover:text-[color:var(--wf-text-strong)] sm:min-h-[32px]";
const CONTROL_CLASS = "min-h-11 touch-manipulation border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 text-xs text-[color:var(--wf-text-strong)] sm:min-h-[32px]";
const BUTTON_CLASS = "inline-flex min-h-11 shrink-0 touch-manipulation items-center border border-[color:var(--wf-border-subtle)] px-2.5 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] sm:min-h-[32px]";
const EMPTY_METHODS: ItemAcquisitionMethodsData = { routes: [], blueprintRoutes: [], recipes: [], error: false, partialError: false, failedBlueprintIds: [] };

// Static dossiers include the full recipe. In the browser, only dossiers with a recipe load this view.
const CraftingMethods = (import.meta.env?.SSR ?? true) ? StaticAcquisitionCraftingMethods : lazy(() =>
    import("./AcquisitionCraftingMethods").then(module => ({ default: module.AcquisitionCraftingMethods })),
);

function FoundryMethods({ recipes, onNavigate }: { recipes: readonly RequirementRecipe[]; onNavigate?: (ref: SearchDetailRef) => void }) {
    if (recipes.length === 0) return null;
    return <ErrorBoundary fallback={<p role="alert" className="text-xs text-[color:var(--wf-text)]">
        Foundry crafting details could not be loaded. Reload the dossier to retry.
    </p>}>
        <Suspense fallback={<p role="status" className="text-xs text-[color:var(--wf-text-muted)]">Loading Foundry crafting…</p>}>
            <CraftingMethods recipes={recipes} onNavigate={onNavigate} />
        </Suspense>
    </ErrorBoundary>;
}

type DetailLinkTarget = { ref: SearchDetailRef; name: string };
type DispositionNavigationProps = {
    playableVariants?: readonly DetailLinkTarget[];
    onNavigate?: (ref: SearchDetailRef) => void;
};

function DetailLink({ target, onNavigate }: { target: DetailLinkTarget; onNavigate?: DispositionNavigationProps["onNavigate"] }) {
    return <a href={buildSearchDetailHash(target.ref)} className={LINK_CLASS} onClick={onNavigate && (event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onNavigate(target.ref);
    })}>{target.name}</a>;
}

function fallbackWikiUrlForCatalogId(catalogId: string): string {
    const name = getAcquisitionItemDisplayName(catalogId)?.trim();
    if (!name) return "https://wiki.warframe.com/";
    return `https://wiki.warframe.com/w/${encodeURIComponent(name.replace(/\s+/g, "_"))}`;
}

function DispositionCard({ disposition, playableVariants, onNavigate }: { disposition: ItemAcquisitionDisposition } & DispositionNavigationProps) {
    const redirectId = disposition.redirectTargetId;
    const redirectRef = redirectId ? getAcquisitionItemDetailRef(redirectId) : null;
    const redirectName = redirectId ? (getAcquisitionItemDisplayName(redirectId) ?? redirectRef?.id) : undefined;
    let links = disposition.evidenceLinks?.filter(link => isAuthoritativeAcquisitionEvidenceUrl(link.url)) ?? [];
    if (links.length === 0 && isAuthoritativeAcquisitionEvidenceUrl(disposition.wikiUrl)) {
        links = [{ url: disposition.wikiUrl, label: formatEvidenceAuthorityLabel({ source: "maintainer", sourceUrl: disposition.wikiUrl }) }];
    }
    return <section aria-label={disposition.status === "unreleased" ? "Release status" : "Acquisition status"}
        className="min-w-0 space-y-1 border border-[color:var(--wf-border-subtle)] px-3 py-2.5 text-xs text-[color:var(--wf-text-muted)]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <h4 className="font-semibold text-[color:var(--wf-text-strong)]">{disposition.label}</h4>
            {disposition.changedIn && <span>Changed in {disposition.changedIn}</span>}
        </div>
        <p className="break-words text-[color:var(--wf-text)]">{disposition.reason}</p>
        {disposition.status === "wrapper-redirect" && redirectRef && redirectName && (
            <p className="flex flex-wrap items-baseline gap-x-1.5">
                Canonical acquisition entry:
                <DetailLink target={{ ref: redirectRef, name: redirectName }} onNavigate={onNavigate} />
            </p>
        )}
        {disposition.originalRoute && <p className="break-words"><strong>Original route:</strong> {disposition.originalRoute}</p>}
        {disposition.tradableNote && disposition.status !== "unreleased" && <p className="break-words"><strong>Trading note:</strong> {disposition.tradableNote}</p>}
        {links.length > 0 && <ul className="flex flex-wrap gap-x-3 border-t border-[color:var(--wf-border-subtle)]" aria-label="Evidence sources">
            {links.map((link, index) => <li key={`${link.url}-${index}`} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                <a href={link.url} target="_blank" rel="noreferrer" className={LINK_CLASS}>
                    {link.label.trim() || formatEvidenceAuthorityLabel({ source: "maintainer", sourceUrl: link.url })}
                </a>
                {link.locator && <span className="break-words">· {link.locator}</span>}
                {link.revision && <span>({link.revision})</span>}
            </li>)}
        </ul>}
        {playableVariants && playableVariants.length > 0 && <div className="flex flex-wrap items-baseline gap-x-3 border-t border-[color:var(--wf-border-subtle)]">
            <span>Playable variants</span>
            {playableVariants.map(target => <DetailLink key={target.ref.id} target={target} onNavigate={onNavigate} />)}
        </div>}
    </section>;
}

export type AcquisitionFilterState = {
    query: string;
    availabilityPolicy: "all" | "farmable_now";
    excludeVaulted: boolean;
    accessibleOnly: boolean;
    methodFilter: AcquisitionMethodFilter;
    sortMode: AcquisitionSortMode;
    filtersOpen: boolean;
    showAllRoutes: boolean;
};

const DEFAULT_ROUTE_FILTERS = {
    query: "", availabilityPolicy: "all", excludeVaulted: false, accessibleOnly: false,
    methodFilter: "all", sortMode: "recommended",
} satisfies Omit<AcquisitionFilterState, "filtersOpen" | "showAllRoutes">;
const DEFAULT_FILTERS: AcquisitionFilterState = { ...DEFAULT_ROUTE_FILTERS, filtersOpen: false, showAllRoutes: false };
const defaultLeadRouteCache = new WeakMap<readonly AcquisitionRoute[], string | undefined>();

type ResolvedAcquisitionRoutes = {
    routes: readonly AcquisitionRoute[];
    blueprintIds: ReadonlySet<string> | undefined;
};
const resolvedCombinedRoutesCache = new WeakMap<
    readonly AcquisitionRoute[],
    WeakMap<readonly AcquisitionRoute[], ResolvedAcquisitionRoutes>
>();

function resolveAcquisitionRoutes(
    routes: readonly AcquisitionRoute[] | null,
    blueprintRoutes: readonly AcquisitionRoute[],
): ResolvedAcquisitionRoutes {
    const direct = routes ? dedupeAcquisitionRoutes(routes) : EMPTY_METHODS.routes;
    if (blueprintRoutes.length === 0) return { routes: direct, blueprintIds: undefined };
    const dedupedBlueprints = dedupeAcquisitionRoutes(blueprintRoutes);
    let byBlueprint = resolvedCombinedRoutesCache.get(direct);
    const cached = byBlueprint?.get(dedupedBlueprints);
    if (cached) return cached;
    const directIds = new Set(direct.map(route => route.id));
    const blueprint = dedupedBlueprints.filter(route => !directIds.has(route.id));
    const resolved: ResolvedAcquisitionRoutes = {
        routes: [...direct, ...blueprint],
        blueprintIds: new Set(blueprint.map(route => route.id)),
    };
    if (!byBlueprint) {
        byBlueprint = new WeakMap();
        resolvedCombinedRoutesCache.set(direct, byBlueprint);
    }
    byBlueprint.set(dedupedBlueprints, resolved);
    return resolved;
}

type DossierFilterProps = {
    initialFilterState?: Partial<AcquisitionFilterState>;
    onFilterStateChange?: (state: AcquisitionFilterState) => void;
};

export function AcquisitionWorkbench({ routes, blueprintRouteIds, recipes = EMPTY_METHODS.recipes, relicMissionStatus,
    initialFilterState, onFilterStateChange, onNavigate, playerProgress }: DossierFilterProps & Pick<DispositionNavigationProps, "onNavigate"> & {
    routes: readonly AcquisitionRoute[];
    blueprintRouteIds?: ReadonlySet<string>;
    recipes?: readonly RequirementRecipe[];
    relicMissionStatus?: RelicMissionStatus;
    playerProgress?: RoutePlayerProgress;
}) {
    const [filters, setFilters] = useState<AcquisitionFilterState>(() => ({ ...DEFAULT_FILTERS, ...initialFilterState }));
    const filterId = useId();
    const searchRef = useRef<HTMLInputElement>(null);
    const filterToggleRef = useRef<HTMLButtonElement>(null);
    const progress = useAcquisitionPlayerProgress(playerProgress);
    const { query, availabilityPolicy, excludeVaulted, accessibleOnly, methodFilter, sortMode, filtersOpen, showAllRoutes } = filters;
    const missionAvailable = !relicMissionStatus || relicMissionStatus === "available";
    const needsCetusDaylight = useMemo(
        () => availabilityPolicy === "farmable_now" && routes.some(isCetusDaylightFarmableRoute),
        [availabilityPolicy, routes],
    );
    const cetusDaylight = useCetusDaylight(needsCetusDaylight);
    const hasRelicOpenings = useMemo(
        () => routes.some(route => getRelicOpeningCollapseKey(route) !== null),
        [routes],
    );
    const liveVaultTrader = useLiveVaultTrader(hasRelicOpenings && progress.vaultTrader === undefined);
    const effectiveProgress = useMemo<RoutePlayerProgress>(
        () => (!hasRelicOpenings || progress.vaultTrader !== undefined)
            ? progress
            : { ...progress, vaultTrader: liveVaultTrader },
        [hasRelicOpenings, progress, liveVaultTrader],
    );
    const availableRoutes = useMemo(() => {
        if (availabilityPolicy === "all" && !excludeVaulted && !accessibleOnly) return routes;
        let relicSummaryByKey: Map<string, RelicOpeningSummary> | null = null;
        if (excludeVaulted || accessibleOnly) {
            const grouped = new Map<string, AcquisitionRoute[]>();
            for (const route of routes) {
                const key = getRelicOpeningCollapseKey(route);
                if (!key) continue;
                const list = grouped.get(key);
                if (list) list.push(route);
                else grouped.set(key, [route]);
            }
            if (grouped.size > 0) {
                relicSummaryByKey = new Map();
                for (const [key, familyRoutes] of grouped) {
                    relicSummaryByKey.set(key, buildRelicOpeningSummary(familyRoutes, effectiveProgress, sortMode));
                }
            }
        }
        return routes.filter(route => {
            if (availabilityPolicy === "farmable_now" &&
                ((!missionAvailable && route.sourceKind === "mission") || !isRouteFarmableNow(route, cetusDaylight))) return false;
            const collapseKey = relicSummaryByKey ? getRelicOpeningCollapseKey(route) : null;
            const familySummary = collapseKey ? relicSummaryByKey?.get(collapseKey) : undefined;
            if (excludeVaulted) {
                if (familySummary) {
                    const excluded = !familySummary.isFarmableNow
                        && isRouteExcludedWhenHidingVaulted(route, effectiveProgress)
                        && familySummary.totalOwned < 1;
                    if (excluded) return false;
                } else if (isRouteExcludedWhenHidingVaulted(route, effectiveProgress)) {
                    return false;
                }
            }
            if (!accessibleOnly) return true;
            const { status } = familySummary
                ? evaluateRelicOpeningAccess(familySummary, effectiveProgress)
                : evaluateRoutePlayerAccess(route, effectiveProgress);
            return status === "accessible" || status === "no-prerequisites";
        });
    }, [routes, availabilityPolicy, excludeVaulted, accessibleOnly, missionAvailable, effectiveProgress, cetusDaylight, sortMode]);
    const leadRouteId = useMemo(() => {
        if (sortMode !== "recommended") return undefined;
        const candidates = missionAvailable ? availableRoutes : availableRoutes.filter(route => route.sourceKind !== "mission");
        const canCache = !progress.hasAccountData && !progress.inventoryCounts;
        if (canCache && defaultLeadRouteCache.has(candidates)) {
            return defaultLeadRouteCache.get(candidates);
        }
        const selected = selectLeadAcquisitionRouteId(candidates, progress);
        if (canCache) defaultLeadRouteCache.set(candidates, selected);
        return selected;
    }, [availableRoutes, missionAvailable, progress, sortMode]);
    const filtersActive = query.trim() !== "" || availabilityPolicy !== "all" || excludeVaulted || accessibleOnly || methodFilter !== "all" || sortMode !== "recommended";
    const filtersRef = useRef(filters);

    const updateFilters = useCallback((patch: Partial<AcquisitionFilterState>) => {
        const next = { ...filtersRef.current, ...patch };
        filtersRef.current = next;
        setFilters(next);
        onFilterStateChange?.(next);
    }, [onFilterStateChange]);

    const collapsedTotalRoutes = useMemo(() => countCollapsedAcquisitionRoutes(routes), [routes]);

    return <AcquisitionRouteList
        routes={availableRoutes}
        allRelicRoutes={routes}
        query={query}
        methodFilter={methodFilter}
        sortMode={sortMode}
        relicMissionStatus={relicMissionStatus}
        onResetFilters={(event) => {
            if (event.detail === 0 || document.activeElement === event.currentTarget) {
                (searchRef.current ?? filterToggleRef.current)?.focus({ preventScroll: true });
            }
            updateFilters(DEFAULT_ROUTE_FILTERS);
        }}
        onResetFiltersPointerDown={(event) => {
            // Keep the search keyboard open without clearing until the button is activated.
            if (event.isPrimary && event.button === 0 && document.activeElement === searchRef.current) event.preventDefault();
        }}
        showAll={showAllRoutes}
        onShowAllChange={(value) => updateFilters({ showAllRoutes: value })}
        leadRouteId={leadRouteId}
        blueprintRouteIds={blueprintRouteIds}
        playerProgress={effectiveProgress}
        toolbar={{
            totalRoutes: collapsedTotalRoutes,
            toggle: <button ref={filterToggleRef} type="button" aria-expanded={filtersOpen} aria-controls={filterId}
                className={`inline-flex min-h-11 shrink-0 items-center px-2 font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] sm:min-h-[32px] ${filtersActive ? "underline underline-offset-2" : ""}`}
                onClick={() => updateFilters({ filtersOpen: !filtersOpen })}>
                {filtersOpen ? "Hide route filters" : "Find routes"}
            </button>,
            controls: filtersOpen && <div id={filterId} className="space-y-1 border-t border-[color:var(--wf-border-subtle)] px-3 py-2">
                <div className="grid grid-cols-2 items-end gap-2 sm:flex">
                    <label className="col-span-2 block min-w-0 flex-1 text-[color:var(--wf-text-muted)]">
                        Search routes
                        <input ref={searchRef} type="search" value={query} placeholder="Source or condition" onChange={event => updateFilters({ query: event.target.value })}
                            className={`${CONTROL_CLASS} mt-0.5 block w-full`} />
                    </label>
                    <MethodAndSortControls routes={routes} methodFilter={methodFilter} sortMode={sortMode} updateFilters={updateFilters} />
                </div>
                <AvailabilityFilterControls availabilityPolicy={availabilityPolicy} excludeVaulted={excludeVaulted}
                    accessibleOnly={accessibleOnly} hasAccountData={progress.hasAccountData} updateFilters={updateFilters} />
            </div>,
        }}
    >
        {recipes.length > 0 && <div className="px-3 py-2"><FoundryMethods recipes={recipes} onNavigate={onNavigate} /></div>}
    </AcquisitionRouteList>;
}

const MethodAndSortControls = memo(function MethodAndSortControls({ routes, methodFilter, sortMode, updateFilters }: {
    routes: readonly AcquisitionRoute[];
    methodFilter: AcquisitionMethodFilter;
    sortMode: AcquisitionSortMode;
    updateFilters: (patch: Partial<AcquisitionFilterState>) => void;
}) {
    const methodOptions = useMemo(() => {
        const methods = new Set<AcquisitionRoute["sourceKind"]>();
        for (const route of routes) methods.add(route.sourceKind);
        return [...methods].sort((a, b) => ACQUISITION_METHOD_NAMES[a].localeCompare(ACQUISITION_METHOD_NAMES[b]))
            .map(method => <option key={method} value={method}>{ACQUISITION_METHOD_NAMES[method]}</option>);
    }, [routes]);
    return <>
        <label className="block min-w-0 text-[color:var(--wf-text-muted)]">
            Method
            <select value={methodFilter} onChange={event => updateFilters({ methodFilter: event.target.value as AcquisitionMethodFilter })}
                className={`${CONTROL_CLASS} mt-0.5 block w-full`}>
                <option value="all">All methods</option>
                {methodOptions}
            </select>
        </label>
        <label className="block min-w-0 text-[color:var(--wf-text-muted)]">
            Sort
            <select value={sortMode} onChange={event => updateFilters({ sortMode: event.target.value as AcquisitionSortMode })}
                className={`${CONTROL_CLASS} mt-0.5 block w-full`}>
                <option value="recommended">Recommended</option>
                <option value="chance_desc">Highest chance</option>
                <option value="source_asc">Source name</option>
            </select>
        </label>
    </>;
});

const AvailabilityFilterControls = memo(function AvailabilityFilterControls({ availabilityPolicy, excludeVaulted, accessibleOnly, hasAccountData, updateFilters }: {
    availabilityPolicy: AcquisitionFilterState["availabilityPolicy"];
    excludeVaulted: boolean;
    accessibleOnly: boolean;
    hasAccountData: boolean;
    updateFilters: (patch: Partial<AcquisitionFilterState>) => void;
}) {
    return <>
        <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <legend className="sr-only">Route availability and access</legend>
            <div role="group" aria-label="Route availability" className="flex flex-wrap items-center gap-x-3">
                <span className="text-[11px] font-semibold text-[color:var(--wf-text-muted)]">Route availability:</span>
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-[color:var(--wf-text)] sm:min-h-[32px]">
                    <input type="checkbox" checked={availabilityPolicy === "farmable_now"} className="accent-[color:var(--wf-accent-primary)]"
                        onChange={event => updateFilters({ availabilityPolicy: event.target.checked ? "farmable_now" : "all" })} />
                    Farmable now
                </label>
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-[color:var(--wf-text)] sm:min-h-[32px]">
                    <input type="checkbox" checked={excludeVaulted} className="accent-[color:var(--wf-accent-primary)]"
                        onChange={event => updateFilters({ excludeVaulted: event.target.checked })} />
                    Exclude vaulted
                </label>
            </div>
            <div role="group" aria-label="Access" className="flex flex-wrap items-center gap-x-3">
                <span className="text-[11px] font-semibold text-[color:var(--wf-text-muted)]">Access:</span>
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-[color:var(--wf-text)] sm:min-h-[32px]">
                    <input type="checkbox" checked={accessibleOnly} className="accent-[color:var(--wf-accent-primary)]"
                        onChange={event => updateFilters({ accessibleOnly: event.target.checked })} />
                    Accessible to me
                </label>
            </div>
        </fieldset>
        {accessibleOnly && !hasAccountData && <p className="text-[color:var(--wf-text-muted)]">
            Without recorded progress, access cannot be verified—only routes with no prerequisites match.
        </p>}
    </>;
});

type BodyProps = DossierFilterProps & DispositionNavigationProps & {
    loading: boolean;
    error: boolean;
    partialError?: boolean;
    failedBlueprintIds?: readonly string[];
    errorMessage?: string;
    onRetry?: () => void;
    routes: readonly AcquisitionRoute[] | null;
    blueprintRoutes: readonly AcquisitionRoute[];
    recipes: readonly RequirementRecipe[];
    adversaryWrapper?: AdversaryBlueprintWrapperInfo | null;
    refinedRelicNote?: RefinedRelicAcquisitionNote | null;
    disposition?: ItemAcquisitionDisposition | null;
    catalogId?: string;
    sourceScoped?: boolean;
    playerProgress?: RoutePlayerProgress;
};

export function ItemAcquisitionMethodsBody({ loading, error, partialError, failedBlueprintIds, errorMessage, onRetry, routes, blueprintRoutes,
    recipes, adversaryWrapper, refinedRelicNote, disposition, catalogId, sourceScoped, initialFilterState, onFilterStateChange, playableVariants, onNavigate, playerProgress }: BodyProps) {
    const eligibility = useMemo(() => catalogId ? evaluateCatalogRecordEligibility(catalogId) : null, [catalogId]);
    const resolved = useMemo(
        () => resolveAcquisitionRoutes(routes, blueprintRoutes),
        [routes, blueprintRoutes],
    );

    const releaseDisposition = eligibility?.canShowAcquisitionRoutes === false ? formatPlayerAuthoritativeDisposition(eligibility)
        : disposition?.status === "unreleased" ? disposition : null;
    if (releaseDisposition) return <DispositionCard disposition={releaseDisposition} playableVariants={playableVariants} onNavigate={onNavigate} />;

    const partialFailure = partialError || Boolean(failedBlueprintIds?.length);
    const isEmpty = !loading && !error && !partialFailure && routes !== null && resolved.routes.length === 0 && recipes.length === 0;
    const single = resolved.routes.length === 1 && blueprintRoutes.length === 0 && recipes.length === 0
        && isAcquisitionPurchase(resolved.routes[0]!) ? resolved.routes[0] : undefined;
    return <section aria-label="Acquisition methods" aria-busy={loading}>
        {adversaryWrapper && <div className="border-l border-[color:var(--wf-border-subtle)] pl-3 text-xs text-[color:var(--wf-text-muted)]">
            <p className="font-semibold text-[color:var(--wf-text-strong)]">
                Internal Foundry delivery record for {adversaryWrapper.weaponName} (built weapon — not a standalone Blueprint reward)
            </p>
            <p className="break-words">{adversaryWrapper.rationale} <a href={adversaryWrapper.wikiUrl} target="_blank" rel="noreferrer" className={LINK_CLASS}>Warframe Wiki</a></p>
        </div>}
        {refinedRelicNote && <div className="mb-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)]/70 px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
            <p className="break-words">
                <span className="font-semibold text-[color:var(--wf-text-strong)]">{refinedRelicNote.targetRelicName}</span> does not drop directly.
                {" "}Farm <span className="font-medium text-[color:var(--wf-text)]">{refinedRelicNote.baseRelicName}</span>
                {refinedRelicNote.traceCost !== null
                    ? `, then refine at the Void Relic Segment (${refinedRelicNote.traceCost.toLocaleString()} Void Traces from Intact).`
                    : ", then refine at the Void Relic Segment."}
            </p>
        </div>}
        {loading && <p role="status" className="text-xs text-[color:var(--wf-text-muted)]">Loading acquisition methods…</p>}
        {(error || partialFailure) && <div role="alert" className="flex flex-wrap items-start gap-2 border border-[color:var(--wf-border-subtle)] px-3 py-2 text-xs">
            <div className="min-w-0 flex-1 space-y-1 text-[color:var(--wf-text)]">
                <p className={`font-semibold ${error ? "text-[color:var(--wf-danger)]" : "text-[color:var(--wf-warning)]"}`}>
                    {error ? "Acquisition methods could not be loaded completely" : "Some blueprint acquisition methods failed to load (partial results shown)"}
                </p>
                <p className="break-words">{errorMessage ?? (failedBlueprintIds?.length
                    ? `Failed to load blueprint routes for ${failedBlueprintIds.map(id => getAcquisitionItemDisplayName(id) ?? id.split("/").at(-1)).join(", ")}.`
                    : "Retry to load the missing methods.")}</p>
            </div>
            <button type="button" onClick={onRetry} disabled={!onRetry || loading} className={BUTTON_CLASS}>Retry</button>
        </div>}
        {isEmpty && (disposition ? <DispositionCard disposition={disposition} onNavigate={onNavigate} /> : (
            <div className="border border-[color:var(--wf-border-subtle)] px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
                {sourceScoped ? <p>No recorded routes match the selected sources.</p> : <>
                    <p className="font-semibold text-[color:var(--wf-text-strong)]">No direct drop table route verified</p>
                    <p>No published route or Foundry recipe is recorded for this entry.</p>
                    {catalogId && <a href={fallbackWikiUrlForCatalogId(catalogId)} target="_blank" rel="noreferrer" className={LINK_CLASS}>Search Warframe Wiki</a>}
                </>}
            </div>
        ))}
        {single ? <AcquisitionPurchaseCard route={single} playerProgress={playerProgress} /> : resolved.routes.length > 0 ? (
            <AcquisitionWorkbench key={catalogId} routes={resolved.routes} blueprintRouteIds={resolved.blueprintIds} recipes={recipes}
                initialFilterState={initialFilterState} onFilterStateChange={onFilterStateChange} onNavigate={onNavigate} playerProgress={playerProgress} />
        ) : <FoundryMethods recipes={recipes} onNavigate={onNavigate} />}
    </section>;
}

type Props = DossierFilterProps & DispositionNavigationProps & {
    catalogId: string;
    sourceIds?: readonly string[];
    defaultExpanded?: boolean;
    onLoadedSummary?: (summary: { routeCount: number; blueprintRouteCount: number; recipeCount: number }) => void;
};

/** Load only the exact item's route bucket when details are requested. */
export function ItemAcquisitionMethods(props: Props) {
    return <ItemAcquisitionMethodsContent key={JSON.stringify([props.catalogId, props.sourceIds ?? null, props.defaultExpanded ?? true])} {...props} />;
}

type SettledLoad = { data: ItemAcquisitionMethodsData; requestVersion: string; retryNonce: number };

function ItemAcquisitionMethodsContent({ catalogId, sourceIds, defaultExpanded = true, onLoadedSummary, ...dossierProps }: Props) {
    const inventoryId = getResourceRewardInventoryId(catalogId);
    const adversaryWrapper = getAdversaryBlueprintWrapperInfo(catalogId);
    const [expanded, setExpanded] = useState(defaultExpanded);
    const [retryNonce, setRetryNonce] = useState(0);
    const [settled, setSettled] = useState<SettledLoad | null>(() => {
        if (!defaultExpanded) return null;
        const cached = getCachedItemAcquisitionMethodsData(catalogId, sourceIds);
        return cached ? { data: cached, requestVersion: cached.requestVersion, retryNonce: 0 } : null;
    });
    // The content key already includes the requested source IDs; array identity is immaterial.
    const requestedSources = useRef(sourceIds);
    const onLoadedSummaryRef = useRef(onLoadedSummary);
    const requestVersion = getActiveAcquisitionManifest().manifestVersion;
    const currentLoad = settled?.requestVersion === requestVersion ? settled : null;
    const data = currentLoad?.data;
    const loading = expanded && currentLoad?.retryNonce !== retryNonce;
    useEffect(() => {
        onLoadedSummaryRef.current = onLoadedSummary;
    }, [onLoadedSummary]);
    useEffect(() => {
        if (loading || !data || !expanded) return;
        onLoadedSummaryRef.current?.({
            routeCount: data.routes.length,
            blueprintRouteCount: data.blueprintRoutes.length,
            recipeCount: data.recipes.length,
        });
    }, [data, expanded, loading]);

    useEffect(() => {
        if (!loading) return;
        const controller = new AbortController();
        function isCurrentRequest() {
            if (controller.signal.aborted) return false;
            if (getActiveAcquisitionManifest().manifestVersion === requestVersion) return true;
            // The manifest changed in flight. Render against the new version without publishing this response.
            setRetryNonce(nonce => nonce + 1);
            return false;
        }
        void loadItemAcquisitionMethodsData(catalogId, requestedSources.current, controller.signal).then(loaded => {
            if (!isCurrentRequest() || loaded.requestVersion !== requestVersion) return;
            // In the same version, a retry failure cannot invalidate already loaded sections.
            const resolved = data && loaded.error ? {
                ...loaded,
                routes: loaded.routes.length ? loaded.routes : data.routes,
                blueprintRoutes: loaded.blueprintRoutes.length ? loaded.blueprintRoutes : data.blueprintRoutes,
                recipes: loaded.recipes.length ? loaded.recipes : data.recipes,
            } : loaded;
            setSettled({ data: resolved, requestVersion, retryNonce });
        }, (reason: unknown) => {
            if (!isCurrentRequest()) return;
            setSettled(previous => ({
                requestVersion,
                retryNonce,
                data: {
                    ...(previous?.requestVersion === requestVersion ? previous.data : EMPTY_METHODS),
                    error: true,
                    errorMessage: reason instanceof Error ? reason.message : "Failed to load acquisition methods.",
                },
            }));
        });
        return () => controller.abort();
    }, [loading, catalogId, requestVersion, retryNonce, data]);

    return <div className="min-w-0 space-y-2">
        {inventoryId && <p className="text-xs text-[color:var(--wf-text-muted)]">This reward record grants the shared inventory resource. Methods below are for that resource.</p>}
        {!defaultExpanded && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(open => !open)}
            className="inline-flex min-h-11 items-center text-sm text-[color:var(--wf-text-strong)] underline sm:min-h-[32px]">
            {expanded ? "Hide acquisition methods" : adversaryWrapper ? `Show built weapon acquisition (${adversaryWrapper.weaponName})` : "Show acquisition methods"}
        </button>}
        {(expanded || data) && <div hidden={!expanded}>
            <ItemAcquisitionMethodsBody
                {...dossierProps}
                loading={loading}
                error={data?.error ?? false}
                partialError={data?.partialError}
                failedBlueprintIds={data?.failedBlueprintIds}
                errorMessage={data?.errorMessage}
                onRetry={() => setRetryNonce(nonce => nonce + 1)}
                routes={data?.routes ?? null}
                blueprintRoutes={data?.blueprintRoutes ?? EMPTY_METHODS.blueprintRoutes}
                recipes={data?.recipes ?? EMPTY_METHODS.recipes}
                adversaryWrapper={adversaryWrapper}
                refinedRelicNote={data?.refinedRelicNote}
                disposition={data?.disposition}
                catalogId={catalogId}
                sourceScoped={sourceIds !== undefined}
            />
        </div>}
    </div>;
}
