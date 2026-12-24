import { useEffect, useMemo, useRef, useState } from "react";
import { getAdversaryBlueprintWrapperInfo, type AdversaryBlueprintWrapperInfo } from "../../domain/catalog/adversaryBlueprintWrappers";
import { FULL_CATALOG, type CatalogId } from "../../domain/catalog/loadFullCatalog";
import { getResourceRewardInventoryId } from "../../domain/catalog/resourceRewardRecords";
import { buildFallbackWikiUrl, type ItemAcquisitionDisposition, type ItemAcquisitionDispositionStatus } from "../../domain/items/itemAcquisitionDispositions";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../domain/items/routeAvailabilityClassification";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { buildSearchDetailHash, type SearchDetailRef } from "../../domain/search/searchDetailHash";
import { AcquisitionCraftingMethods } from "./AcquisitionCraftingMethods";
import { AcquisitionRouteList } from "./AcquisitionRouteList";
import { formatEvidenceAuthorityLabel, isPlayerFacingMirrorOrRepoUrl, summarizeAcquisitionRoutes } from "./acquisitionPresentation";
import { loadItemAcquisitionMethodsData } from "./itemAcquisitionMethodsLoader";

const DISPOSITION_BADGE_TONE: Record<ItemAcquisitionDispositionStatus, string> = {
    vaulted: "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
    retired: "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
    "event-or-promo": "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
    "market-cosmetic": "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
    "achievement-title": "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
    "recent-update": "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
    "gameplay-unverified": "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
    inherent: "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
    "auto-granted": "border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]",
    "quest-one-time": "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
    "trade-only": "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
    entitlement: "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
    "wrapper-redirect": "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
    unreleased: "border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]",
    unresolved: "border-[color:var(--wf-warning)]/50 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
};

function resolveCatalogDetailRef(id: string): { ref: SearchDetailRef; name: string } | null {
    const record = FULL_CATALOG.recordsById[id as CatalogId]
        ?? FULL_CATALOG.recordsById[`items:${id}` as CatalogId]
        ?? FULL_CATALOG.recordsById[`mods:${id}` as CatalogId];
    if (!record) return null;
    const kind: SearchDetailRef["kind"] = record.categories.includes("Arcanes")
        ? "arcane"
        : record.source === "mods"
            ? "mod"
            : "item";
    return {
        ref: { kind, id: record.path },
        name: record.displayName || record.path.split("/").at(-1) || id,
    };
}

function DispositionCard({ disposition }: { disposition: ItemAcquisitionDisposition }) {
    const redirectTarget = disposition.redirectTargetId ? resolveCatalogDetailRef(disposition.redirectTargetId) : null;
    const rawEvidenceLinks = disposition.evidenceLinks && disposition.evidenceLinks.length > 0
        ? disposition.evidenceLinks
        : disposition.wikiUrl
            ? [{ label: formatEvidenceAuthorityLabel({ source: "warframe-wiki", sourceUrl: disposition.wikiUrl }), url: disposition.wikiUrl }]
            : [];
    const primaryLinks = rawEvidenceLinks.filter((link) => !isPlayerFacingMirrorOrRepoUrl(link.url));
    const displayLinks = primaryLinks.length > 0 ? primaryLinks : rawEvidenceLinks;

    return (
        <div className="min-w-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={["inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold", DISPOSITION_BADGE_TONE[disposition.status]].join(" ")}>
                    {disposition.label}
                </span>
                {disposition.changedIn ? (
                    <span className="min-w-0 break-words text-[11px] text-[color:var(--wf-text-muted)]">
                        Changed in {disposition.changedIn}
                    </span>
                ) : null}
            </div>
            <p className="min-w-0 break-words leading-relaxed text-[color:var(--wf-text)]">{disposition.reason}</p>
            {disposition.status === "wrapper-redirect" && disposition.redirectTargetId ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-2">
                    <span className="text-[color:var(--wf-text-muted)]">Canonical acquisition entry:</span>
                    {redirectTarget ? (
                        <a
                            href={buildSearchDetailHash(redirectTarget.ref)}
                            className="inline-flex min-h-[36px] items-center font-semibold text-[color:var(--wf-accent-text)] underline hover:text-[color:var(--wf-text-strong)] sm:min-h-0"
                        >
                            {redirectTarget.name}
                        </a>
                    ) : (
                        <span className="min-w-0 break-words font-medium text-[color:var(--wf-text-strong)]">{disposition.redirectTargetId}</span>
                    )}
                </div>
            ) : null}
            {disposition.originalRoute ? (
                <div className="min-w-0 break-words rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 py-2 text-[color:var(--wf-text-muted)]">
                    <span className="font-semibold text-[color:var(--wf-text-strong)]">Original route: </span>
                    {disposition.originalRoute}
                </div>
            ) : null}
            {disposition.tradableNote ? (
                <div className="min-w-0 break-words rounded-lg border border-[color:var(--wf-warning)]/35 bg-[color:var(--wf-warning-soft)] px-2.5 py-2 text-[color:var(--wf-warning)]">
                    <span className="font-semibold">Trading note: </span>
                    {disposition.tradableNote}
                </div>
            ) : null}
            {displayLinks.length > 0 ? (
                <div className="space-y-1 border-t border-[color:var(--wf-border-subtle)] pt-2">
                    <div className="text-[11px] font-semibold text-[color:var(--wf-text-muted)]">Evidence</div>
                    <ul className="space-y-1">
                        {displayLinks.map((link, index) => {
                            const label = link.label?.trim()
                                || formatEvidenceAuthorityLabel({ source: "maintainer", sourceUrl: link.url });
                            return (
                                <li key={`${link.url}-${index}`} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                    <a
                                        href={link.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="font-medium text-[color:var(--wf-accent-text)] underline hover:text-[color:var(--wf-text-strong)]"
                                    >
                                        {label}
                                    </a>
                                    {link.revision ? <span className="text-[color:var(--wf-text-dim)]">({link.revision})</span> : null}
                                    {link.locator ? <span className="min-w-0 break-words text-[color:var(--wf-text-muted)]">· {link.locator}</span> : null}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ) : null}
        </div>
    );
}

type AcquisitionFilterMode = "all" | "hide_vaulted" | "farmable_only";
type AcquisitionSortMode = "default" | "chance_desc";

function routeChanceValue(route: AcquisitionRoute): number {
    if (route.chance.kind === "known" || route.chance.kind === "conditional") return route.chance.value;
    return -1;
}

function filterAndSortRoutes(
    list: readonly AcquisitionRoute[],
    filterMode: AcquisitionFilterMode,
    sortMode: AcquisitionSortMode,
): AcquisitionRoute[] {
    const filtered = list.filter((route) => {
        if (filterMode === "hide_vaulted" && classifyRouteAvailability(route) === "vaulted") return false;
        if (filterMode === "farmable_only" && route.sourceKind === "market") return false;
        return true;
    });
    if (sortMode !== "chance_desc") return filtered;
    return [...filtered].sort((a, b) => routeChanceValue(b) - routeChanceValue(a));
}

export function ItemAcquisitionMethodsBody({
    loading,
    error,
    partialError = false,
    failedBlueprintIds = [],
    errorMessage,
    onRetry,
    routes,
    blueprintRoutes,
    recipes,
    adversaryWrapper,
    disposition,
    catalogId,
    showFilters = false,
}: {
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
    disposition?: ItemAcquisitionDisposition | null;
    catalogId?: string;
    showFilters?: boolean;
}) {
    const [filterMode, setFilterMode] = useState<AcquisitionFilterMode>("all");
    const [sortMode, setSortMode] = useState<AcquisitionSortMode>("default");

    const processedRoutes = useMemo(
        () => (routes ? filterAndSortRoutes(routes, filterMode, sortMode) : null),
        [routes, filterMode, sortMode],
    );
    const processedBlueprintRoutes = useMemo(
        () => filterAndSortRoutes(blueprintRoutes, filterMode, sortMode),
        [blueprintRoutes, filterMode, sortMode],
    );

    const summary = useMemo(
        () => summarizeAcquisitionRoutes(routes, blueprintRoutes, recipes, disposition),
        [routes, blueprintRoutes, recipes, disposition],
    );

    const hasPartialFailure = partialError || failedBlueprintIds.length > 0;
    const gameplayRoutes = processedRoutes ? processedRoutes.filter((route) => route.sourceKind !== "market") : [];
    const marketRoutes = processedRoutes ? processedRoutes.filter((route) => route.sourceKind === "market") : [];
    const hasFarmableOrCrafting = gameplayRoutes.length > 0 || processedBlueprintRoutes.length > 0 || recipes.length > 0;
    const isEmpty = !loading && !error && !hasPartialFailure && routes?.length === 0 && recipes.length === 0 && blueprintRoutes.length === 0;
    const totalRawRoutes = (routes?.length ?? 0) + blueprintRoutes.length;
    const totalFilteredRoutes = (processedRoutes?.length ?? 0) + processedBlueprintRoutes.length;
    const filteredOutAll = !isEmpty && !loading && !error && totalRawRoutes > 0 && totalFilteredRoutes === 0 && recipes.length === 0;
    const showActionSummary = !loading && !error && (totalRawRoutes > 0 || recipes.length > 0);
    const failedBlueprintLabels = failedBlueprintIds.map((id) => FULL_CATALOG.recordsById[id as CatalogId]?.displayName ?? id.split("/").at(-1) ?? id);

    return <>
        {adversaryWrapper && (
            <div className="min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
                <p className="min-w-0 break-words font-semibold text-[color:var(--wf-text-strong)]">
                    Internal Foundry delivery record for {adversaryWrapper.weaponName} (built weapon — not a standalone Blueprint reward)
                </p>
                <p className="mt-1 min-w-0 break-words">
                    {adversaryWrapper.rationale} Showing acquisition methods for the built weapon ({adversaryWrapper.weaponName}).{" "}
                    <a
                        href={adversaryWrapper.wikiUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-[color:var(--wf-accent-text)] hover:text-[color:var(--wf-text-strong)]"
                    >
                        {formatEvidenceAuthorityLabel({ source: "warframe-wiki", sourceUrl: adversaryWrapper.wikiUrl })}
                    </a>
                </p>
            </div>
        )}
        {loading && <p role="status" className="text-xs text-[color:var(--wf-text-muted)]">Loading acquisition methods…</p>}
        {(error || hasPartialFailure) && (
            <div
                role="alert"
                className={[
                    "flex flex-wrap items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs",
                    error
                        ? "border-[color:var(--wf-danger)]/45 bg-[color:var(--wf-danger-soft)] text-[color:var(--wf-danger)]"
                        : "border-[color:var(--wf-warning)]/45 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
                ].join(" ")}
            >
                <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-semibold">
                        {error
                            ? "Acquisition methods could not be loaded completely"
                            : "Some blueprint acquisition methods failed to load (partial results shown)"}
                    </p>
                    <p className="min-w-0 break-words text-[color:var(--wf-text)]">
                        {errorMessage ?? (error
                            ? "One or more acquisition buckets failed to load. Retry to fetch the complete list."
                            : `Failed to load blueprint routes for ${failedBlueprintLabels.join(", ")}. Loaded routes are shown below; retry to load missing methods.`)}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onRetry}
                    disabled={!onRetry || loading}
                    className="inline-flex min-h-[40px] shrink-0 items-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] sm:min-h-[32px]"
                >
                    Retry
                </button>
            </div>
        )}
        {showActionSummary && (
            <section
                aria-label="Acquisition summary"
                className="min-w-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2.5 text-xs space-y-2"
            >
                <p className="min-w-0 break-words leading-relaxed text-[color:var(--wf-text-strong)]">
                    {summary.actionSummary}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="inline-flex rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 font-medium text-[color:var(--wf-accent-text)]">
                        {summary.reconciledCountLabel}
                    </span>
                    {summary.currentCount > 0 && (
                        <span className="inline-flex rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-0.5 font-medium text-[color:var(--wf-success)]">
                            {summary.currentCount} current
                        </span>
                    )}
                    {summary.ownedCount > 0 && (
                        <span className="inline-flex rounded-full border border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] px-2 py-0.5 font-medium text-[color:var(--wf-info)]">
                            {summary.ownedCount} owned-relic
                        </span>
                    )}
                    {summary.limitedCount > 0 && (
                        <span className="inline-flex rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 font-medium text-[color:var(--wf-warning)]">
                            {summary.limitedCount} rotating/limited
                        </span>
                    )}
                    {summary.historicalCount > 0 && (
                        <span className="inline-flex rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 font-medium text-[color:var(--wf-text-muted)]">
                            {summary.historicalCount} historical/vaulted
                        </span>
                    )}
                </div>
            </section>
        )}
        {isEmpty && (
            disposition ? (
                <DispositionCard disposition={disposition} />
            ) : (
                <div className="min-w-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs space-y-1.5 text-[color:var(--wf-text-muted)]">
                    <p className="font-medium text-[color:var(--wf-text-strong)]">No direct drop table route verified</p>
                    <p className="min-w-0 break-words">This entry does not have a published mission drop or Foundry recipe in the current snapshot.</p>
                    {catalogId && (
                        <a
                            href={buildFallbackWikiUrl(catalogId)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-block font-medium text-[color:var(--wf-accent-text)] underline"
                        >
                            Search Warframe Wiki
                        </a>
                    )}
                </div>
            )
        )}
        {showFilters && !loading && !error && totalRawRoutes > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter acquisition routes">
                    {([
                        { id: "all", label: "All" },
                        { id: "hide_vaulted", label: "Hide Vaulted" },
                        { id: "farmable_only", label: "Farmable Only" },
                    ] as const).map((option) => {
                        const active = filterMode === option.id;
                        return (
                            <button
                                key={option.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setFilterMode(option.id)}
                                className={[
                                    "inline-flex min-h-[40px] items-center rounded-lg border px-2.5 font-medium transition-colors sm:min-h-[30px]",
                                    active
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] text-[color:var(--wf-text-muted)] hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)]",
                                ].join(" ")}
                            >
                                {option.label}
                            </button>
                        );
                    })}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[color:var(--wf-text-dim)]">
                        {totalFilteredRoutes} of {totalRawRoutes} route{totalRawRoutes === 1 ? "" : "s"}
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-[color:var(--wf-text-muted)]">
                        <span>Sort:</span>
                        <select
                            value={sortMode}
                            onChange={(event) => setSortMode(event.target.value as AcquisitionSortMode)}
                            className="min-h-[40px] rounded-lg border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] px-2 text-xs font-medium text-[color:var(--wf-text-strong)] sm:min-h-[30px]"
                        >
                            <option value="default">Default</option>
                            <option value="chance_desc">Drop Chance ↓</option>
                        </select>
                    </label>
                </div>
            </div>
        ) : null}
        {filteredOutAll ? (
            <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-3 text-xs text-[color:var(--wf-text-muted)]">
                All {totalRawRoutes} recorded routes are hidden by the active filter.{" "}
                <button
                    type="button"
                    onClick={() => setFilterMode("all")}
                    className="font-medium text-[color:var(--wf-accent-text)] underline"
                >
                    Reset filters
                </button>
            </div>
        ) : null}
        <AcquisitionCraftingMethods recipes={recipes} />
        {processedBlueprintRoutes.length > 0 && <section className="space-y-2">
            <h4 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Crafted in Foundry — Blueprint acquisition:</h4>
            <AcquisitionRouteList routes={processedBlueprintRoutes} />
        </section>}
        {gameplayRoutes.length > 0 && <AcquisitionRouteList routes={gameplayRoutes} />}
        {marketRoutes.length > 0 && (
            hasFarmableOrCrafting ? (
                <details className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs">
                    <summary className="cursor-pointer font-medium text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]">
                        Market / Platinum purchase ({marketRoutes.length})
                    </summary>
                    <div className="mt-2">
                        <AcquisitionRouteList routes={marketRoutes} />
                    </div>
                </details>
            ) : (
                <AcquisitionRouteList routes={marketRoutes} />
            )
        )}
    </>;
}

/** Load only the exact item's route bucket when details are requested. */
type Props = {
    catalogId: string;
    sourceIds?: readonly string[];
    defaultExpanded?: boolean;
    showFilters?: boolean;
    onLoadedSummary?: (summary: { routeCount: number; blueprintRouteCount: number; recipeCount: number }) => void;
};
export function ItemAcquisitionMethods(props: Props) {
    return <ItemAcquisitionMethodsContent key={JSON.stringify([props.catalogId, props.sourceIds ?? [], props.defaultExpanded ?? true])} {...props} />;
}

function ItemAcquisitionMethodsContent({ catalogId, sourceIds, defaultExpanded = true, showFilters = false, onLoadedSummary }: Props) {
    const inventoryId = getResourceRewardInventoryId(catalogId);
    const adversaryWrapper = getAdversaryBlueprintWrapperInfo(catalogId);
    const [expanded, setExpanded] = useState(defaultExpanded);
    const [retryNonce, setRetryNonce] = useState(0);
    const [routes, setRoutes] = useState<readonly AcquisitionRoute[] | null>(null);
    const [blueprintRoutes, setBlueprintRoutes] = useState<readonly AcquisitionRoute[]>([]);
    const [recipes, setRecipes] = useState<readonly RequirementRecipe[]>([]);
    const [disposition, setDisposition] = useState<ItemAcquisitionDisposition | null>(null);
    const [loading, setLoading] = useState(defaultExpanded);
    const [error, setError] = useState(false);
    const [partialError, setPartialError] = useState(false);
    const [failedBlueprintIds, setFailedBlueprintIds] = useState<string[]>([]);
    const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);
    const attemptedNonceRef = useRef<number | null>(null);
    const onLoadedSummaryRef = useRef(onLoadedSummary);
    useEffect(() => {
        onLoadedSummaryRef.current = onLoadedSummary;
    }, [onLoadedSummary]);

    useEffect(() => {
        if (!expanded || attemptedNonceRef.current === retryNonce) return;
        attemptedNonceRef.current = retryNonce;
        let cancelled = false;
        setLoading(true);
        setError(false);
        setPartialError(false);
        setFailedBlueprintIds([]);
        setErrorMessage(undefined);
        void loadItemAcquisitionMethodsData(catalogId, sourceIds)
            .then((loaded) => {
                if (cancelled) return;
                setRecipes(loaded.recipes);
                setRoutes(loaded.routes);
                setBlueprintRoutes(loaded.blueprintRoutes);
                setDisposition(loaded.disposition ?? null);
                setError(loaded.error);
                setPartialError(loaded.partialError);
                setFailedBlueprintIds(loaded.failedBlueprintIds);
                setErrorMessage(loaded.errorMessage);
                onLoadedSummaryRef.current?.({
                    routeCount: loaded.routes.length,
                    blueprintRouteCount: loaded.blueprintRoutes.length,
                    recipeCount: loaded.recipes.length,
                });
            })
            .catch((reason: unknown) => {
                if (cancelled) return;
                setError(true);
                setPartialError(false);
                setFailedBlueprintIds([]);
                setErrorMessage(reason instanceof Error ? reason.message : "Failed to load acquisition methods.");
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [expanded, catalogId, sourceIds, retryNonce]);

    return <div className="min-w-0 space-y-2">
        {inventoryId && <p className="text-xs text-[color:var(--wf-text-muted)]">This reward record grants the shared inventory resource. Methods below are for that resource.</p>}
        {!defaultExpanded && (
            <button type="button" aria-expanded={expanded} onClick={() => setExpanded((open) => !open)}
                className="inline-flex min-h-[40px] items-center text-sm text-[color:var(--wf-text-strong)] underline sm:min-h-0">
                {expanded ? "Hide acquisition methods" : adversaryWrapper ? `Show built weapon acquisition (${adversaryWrapper.weaponName})` : "Show acquisition methods"}
            </button>
        )}
        {expanded && (
            <ItemAcquisitionMethodsBody
                loading={loading}
                error={error}
                partialError={partialError}
                failedBlueprintIds={failedBlueprintIds}
                errorMessage={errorMessage}
                onRetry={() => setRetryNonce((nonce) => nonce + 1)}
                routes={routes}
                blueprintRoutes={blueprintRoutes}
                recipes={recipes}
                adversaryWrapper={adversaryWrapper}
                disposition={disposition}
                catalogId={catalogId}
                showFilters={showFilters}
            />
        )}
    </div>;
}
