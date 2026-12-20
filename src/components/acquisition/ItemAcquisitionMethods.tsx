import { useEffect, useMemo, useRef, useState } from "react";
import { getAdversaryBlueprintWrapperInfo, type AdversaryBlueprintWrapperInfo } from "../../domain/catalog/adversaryBlueprintWrappers";
import { getResourceRewardInventoryId } from "../../domain/catalog/resourceRewardRecords";
import { buildFallbackWikiUrl, type ItemAcquisitionDisposition, type ItemAcquisitionDispositionStatus } from "../../domain/items/itemAcquisitionDispositions";
import type { AcquisitionRoute } from "../../domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../domain/items/routeAvailabilityClassification";
import type { RequirementRecipe } from "../../domain/logic/sharedRequirementEngine";
import { AcquisitionCraftingMethods } from "./AcquisitionCraftingMethods";
import { AcquisitionRouteList } from "./AcquisitionRouteList";
import { loadItemAcquisitionMethodsData } from "./itemAcquisitionMethodsLoader";

const DISPOSITION_BADGE_TONE: Record<ItemAcquisitionDispositionStatus, string> = {
    vaulted: "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]",
    retired: "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
    "event-or-promo": "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
    "market-cosmetic": "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
    "achievement-title": "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]",
    "recent-update": "border-[color:var(--wf-info)]/40 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]",
    "gameplay-unverified": "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]",
};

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

export function ItemAcquisitionMethodsBody({ loading, error, routes, blueprintRoutes, recipes, adversaryWrapper, disposition, catalogId, showFilters = false }: {
    loading: boolean;
    error: boolean;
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

    const gameplayRoutes = processedRoutes ? processedRoutes.filter((route) => route.sourceKind !== "market") : [];
    const marketRoutes = processedRoutes ? processedRoutes.filter((route) => route.sourceKind === "market") : [];
    const hasFarmableOrCrafting = gameplayRoutes.length > 0 || processedBlueprintRoutes.length > 0 || recipes.length > 0;
    const isEmpty = !loading && !error && routes?.length === 0 && recipes.length === 0 && blueprintRoutes.length === 0;
    const totalRawRoutes = (routes?.length ?? 0) + blueprintRoutes.length;
    const totalFilteredRoutes = (processedRoutes?.length ?? 0) + processedBlueprintRoutes.length;
    const filteredOutAll = !isEmpty && !loading && !error && totalRawRoutes > 0 && totalFilteredRoutes === 0 && recipes.length === 0;

    return <>
        {adversaryWrapper && (
            <div className="rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs text-[color:var(--wf-text-muted)]">
                <p className="font-semibold text-[color:var(--wf-text-strong)]">
                    Internal Foundry delivery record for {adversaryWrapper.weaponName} (built weapon — not a standalone Blueprint reward)
                </p>
                <p className="mt-1">
                    {adversaryWrapper.rationale} Showing acquisition methods for the built weapon ({adversaryWrapper.weaponName}).{" "}
                    <a
                        href={adversaryWrapper.wikiUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-[color:var(--wf-text-strong)]"
                    >
                        Wiki reference
                    </a>
                </p>
            </div>
        )}
        {loading && <p className="text-xs text-[color:var(--wf-text-muted)]">Loading acquisition methods…</p>}
        {error && <p role="alert" className="text-xs text-[color:var(--wf-danger)]">Methods could not be loaded. Close and reopen to retry.</p>}
        {isEmpty && (
            disposition ? (
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={["inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold", DISPOSITION_BADGE_TONE[disposition.status]].join(" ")}>
                            {disposition.label}
                        </span>
                        <a
                            href={disposition.wikiUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-[color:var(--wf-accent-text)] underline"
                        >
                            Wiki reference
                        </a>
                    </div>
                    <p className="leading-relaxed text-[color:var(--wf-text)]">{disposition.reason}</p>
                </div>
            ) : (
                <div className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs space-y-1.5 text-[color:var(--wf-text-muted)]">
                    <p className="font-medium text-[color:var(--wf-text-strong)]">No direct drop table route verified</p>
                    <p>This entry does not have a published mission drop or Foundry recipe in the current snapshot.</p>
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
                <div className="flex items-center gap-2">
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
                    Reset filter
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
    const [routes, setRoutes] = useState<readonly AcquisitionRoute[] | null>(null);
    const [blueprintRoutes, setBlueprintRoutes] = useState<readonly AcquisitionRoute[]>([]);
    const [recipes, setRecipes] = useState<readonly RequirementRecipe[]>([]);
    const [disposition, setDisposition] = useState<ItemAcquisitionDisposition | null>(null);
    const [loading, setLoading] = useState(defaultExpanded);
    const [error, setError] = useState(false);
    const attemptedRef = useRef(false);
    const onLoadedSummaryRef = useRef(onLoadedSummary);
    useEffect(() => {
        onLoadedSummaryRef.current = onLoadedSummary;
    }, [onLoadedSummary]);

    useEffect(() => {
        if (!expanded || attemptedRef.current) return;
        attemptedRef.current = true;
        let cancelled = false;
        setLoading(true);
        setError(false);
        void loadItemAcquisitionMethodsData(catalogId, sourceIds)
            .then((loaded) => {
                if (cancelled) return;
                setRecipes(loaded.recipes);
                setRoutes(loaded.routes);
                setBlueprintRoutes(loaded.blueprintRoutes);
                setDisposition(loaded.disposition ?? null);
                setError(loaded.error);
                onLoadedSummaryRef.current?.({
                    routeCount: loaded.routes.length,
                    blueprintRouteCount: loaded.blueprintRoutes.length,
                    recipeCount: loaded.recipes.length,
                });
            })
            .catch(() => {
                if (!cancelled) setError(true);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [expanded, catalogId, sourceIds]);

    return <div className="space-y-2">
        {inventoryId && <p className="text-xs text-[color:var(--wf-text-muted)]">This reward record grants the shared inventory resource. Methods below are for that resource.</p>}
        {!defaultExpanded && (
            <button type="button" aria-expanded={expanded} onClick={() => setExpanded((open) => !open)}
                className="text-sm text-[color:var(--wf-text-strong)] underline">
                {expanded ? "Hide acquisition methods" : adversaryWrapper ? `Show built weapon acquisition (${adversaryWrapper.weaponName})` : "Show acquisition methods"}
            </button>
        )}
        {expanded && (
            <ItemAcquisitionMethodsBody
                loading={loading}
                error={error}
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
