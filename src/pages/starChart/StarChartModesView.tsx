import { useMemo, useState } from "react";
import type { StarChartActivity, StarChartActivityCategory } from "../../domain/catalog/starChart/starChartModeMetadata";
import type { StarChartRealm } from "../../domain/catalog/starChart/starChartRealms";
import {
    STAR_CHART_LIVE_ACTIVITY_LABELS,
    type StarChartLiveActivity,
    type StarChartLiveActivityKind,
} from "../../domain/logic/starChartWorldStateOverlay";
import { StarChartLiveRows } from "./StarChartLiveRows";
import {
    ACTIVITY_REALM_LABELS,
    ACTIVITY_REALM_ORDER,
    STAR_CHART_ACTIVITY_CATEGORIES,
    activitySearchPriority,
    getActivityDisplayRealm,
    resolveLiveKindFilter,
} from "./starChartModeDirectory";
import type { ActivityDropProgress } from "./starChartRewardStatus";

type DirectoryPane = "browse" | "live";

export function StarChartModesView({
    activities,
    planetNames,
    selectedActivityId,
    wantedIds,
    dropProgressByActivityId,
    liveRows,
    liveByActivityId,
    hasWorldState,
    worldStateLoading,
    searchQuery,
    onInspectActivity,
    onClearInspection,
    onInspectNode,
}: {
    /** Entries already filtered by the Star Chart search and visibility rules. */
    activities: readonly StarChartActivity[];
    planetNames: ReadonlyMap<string, string>;
    selectedActivityId?: string;
    wantedIds: ReadonlySet<string>;
    dropProgressByActivityId?: ReadonlyMap<string, ActivityDropProgress>;
    liveRows: readonly StarChartLiveActivity[];
    liveByActivityId: ReadonlyMap<string, readonly StarChartLiveActivity[]>;
    hasWorldState: boolean;
    worldStateLoading: boolean;
    searchQuery: string;
    onInspectActivity(id: string): void;
    onClearInspection?: () => void;
    onInspectNode?: (id: string) => void;
}) {
    const [pane, setPane] = useState<DirectoryPane>("browse");
    const [selectedCategory, setSelectedCategory] = useState<StarChartActivityCategory | "all">("all");
    const [selectedRealm, setSelectedRealm] = useState<StarChartRealm | "all">("all");
    const [liveKindFilter, setLiveKindFilter] = useState<StarChartLiveActivityKind | "all">("all");

    const enriched = useMemo(() => activities.map((activity) => {
        const displayRealm = getActivityDisplayRealm(activity);
        const realmLabel = ACTIVITY_REALM_LABELS[displayRealm];
        const primaryHost = activity.hostPlanetIds
            .map((id) => planetNames.get(id))
            .find((name) => name && !name.toLowerCase().includes(realmLabel.toLowerCase()) && !name.toLowerCase().includes("relay"));
        const liveCount = liveByActivityId.get(activity.id)?.length ?? 0;
        const hasWanted = wantedIds.has(activity.id);
        const dropProgress = dropProgressByActivityId?.get(activity.id);
        return { activity, displayRealm, realmLabel, primaryHost, liveCount, hasWanted, dropProgress };
    }), [activities, dropProgressByActivityId, liveByActivityId, planetNames, wantedIds]);

    const categoryCounts = useMemo(() => {
        const counts = new Map<StarChartActivityCategory, number>();
        for (const item of enriched) {
            if (selectedRealm !== "all" && item.displayRealm !== selectedRealm) continue;
            counts.set(item.activity.category, (counts.get(item.activity.category) ?? 0) + 1);
        }
        return counts;
    }, [enriched, selectedRealm]);

    const realmCounts = useMemo(() => {
        const counts = new Map<StarChartRealm, number>();
        for (const item of enriched) {
            if (selectedCategory !== "all" && item.activity.category !== selectedCategory) continue;
            counts.set(item.displayRealm, (counts.get(item.displayRealm) ?? 0) + 1);
        }
        return counts;
    }, [enriched, selectedCategory]);

    const filtered = useMemo(() => {
        const list = enriched.filter((item) => {
            if (selectedCategory !== "all" && item.activity.category !== selectedCategory) return false;
            if (selectedRealm !== "all" && item.displayRealm !== selectedRealm) return false;
            return true;
        });
        if (!searchQuery.trim()) return list;
        return [...list].sort((a, b) =>
            activitySearchPriority(a.activity, searchQuery) - activitySearchPriority(b.activity, searchQuery)
            || a.activity.title.localeCompare(b.activity.title, "en"),
        );
    }, [enriched, searchQuery, selectedCategory, selectedRealm]);

    const grouped = useMemo(() => {
        const byCat = new Map<StarChartActivityCategory, typeof filtered>();
        for (const item of filtered) {
            const list = byCat.get(item.activity.category);
            if (list) list.push(item);
            else byCat.set(item.activity.category, [item]);
        }
        return STAR_CHART_ACTIVITY_CATEGORIES
            .map((meta) => ({ meta, items: byCat.get(meta.id) ?? [] }))
            .filter((group) => group.items.length > 0);
    }, [filtered]);

    const liveKindCounts = useMemo(() => {
        const counts = new Map<StarChartLiveActivityKind, number>();
        for (const row of liveRows) counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1);
        return counts;
    }, [liveRows]);

    const effectiveLiveKindFilter = resolveLiveKindFilter(liveKindFilter, liveKindCounts);
    // Remain on All after a kind disappears, even if it later returns. This
    // reconciles the filter only; it doesn't open or switch the user's pane.
    if (liveKindFilter !== effectiveLiveKindFilter) setLiveKindFilter(effectiveLiveKindFilter);

    const shownLiveRows = useMemo(
        () => effectiveLiveKindFilter === "all" ? liveRows : liveRows.filter((row) => row.kind === effectiveLiveKindFilter),
        [effectiveLiveKindFilter, liveRows],
    );

    const hasLocalFilters = selectedCategory !== "all" || selectedRealm !== "all";
    const totalForAllCategory = useMemo(() => [...categoryCounts.values()].reduce((sum, n) => sum + n, 0), [categoryCounts]);

    return (
        <div className="min-w-0 space-y-3" data-star-chart-modes-view="true">
            {/* Compact header strip: Browse directory vs Live now */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                    <div role="group" aria-label="Activities view mode" className="inline-flex rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-0.5">
                        <button
                            type="button"
                            aria-pressed={pane === "browse"}
                            onClick={() => setPane("browse")}
                            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)] ${
                                pane === "browse"
                                    ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]"
                            }`}
                        >
                            <span>Directory</span>
                            <span className="tabular-nums opacity-75">{filtered.length}</span>
                        </button>
                        <button
                            type="button"
                            aria-pressed={pane === "live"}
                            onClick={() => { setPane("live"); onClearInspection?.(); }}
                            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)] ${
                                pane === "live"
                                    ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                    : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]"
                            }`}
                        >
                            {liveRows.length > 0 && <span aria-hidden="true" className="inline-block size-1.5 rounded-full bg-[color:var(--wf-success)]" />}
                            <span>Live now</span>
                            <span className="tabular-nums opacity-75">{liveRows.length}</span>
                        </button>
                    </div>
                </div>

                {pane === "browse" ? (
                    <div className="grid w-full grid-cols-2 gap-1.5 text-xs sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-2">
                        <label className="min-w-0 xl:hidden">
                            <span className="sr-only">Category</span>
                            <select
                                aria-label="Activity category"
                                value={selectedCategory}
                                onChange={(event) => setSelectedCategory(event.currentTarget.value as StarChartActivityCategory | "all")}
                                className="min-h-11 w-full min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 text-xs font-medium text-[color:var(--wf-text-strong)] sm:w-auto"
                            >
                                <option value="all">All categories ({totalForAllCategory})</option>
                                {STAR_CHART_ACTIVITY_CATEGORIES.map((meta) => {
                                    const count = categoryCounts.get(meta.id) ?? 0;
                                    if (count === 0 && selectedCategory !== meta.id) return null;
                                    return <option key={meta.id} value={meta.id}>{meta.label} ({count})</option>;
                                })}
                            </select>
                        </label>
                        <label className="inline-flex min-w-0 items-center gap-1.5">
                            <span className="hidden text-[color:var(--wf-text-muted)] sm:inline">Realm</span>
                            <select
                                aria-label="Filter activities by realm"
                                value={selectedRealm}
                                onChange={(event) => setSelectedRealm(event.currentTarget.value as StarChartRealm | "all")}
                                className="min-h-11 w-full min-w-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 text-xs font-medium text-[color:var(--wf-text-strong)] sm:w-auto"
                            >
                                <option value="all">All realms</option>
                                {ACTIVITY_REALM_ORDER.map((realmId) => {
                                    const count = realmCounts.get(realmId) ?? 0;
                                    if (count === 0 && selectedRealm !== realmId) return null;
                                    return <option key={realmId} value={realmId}>{ACTIVITY_REALM_LABELS[realmId]} ({count})</option>;
                                })}
                            </select>
                        </label>
                        {hasLocalFilters && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSelectedCategory("all");
                                    setSelectedRealm("all");
                                }}
                                className="col-span-2 inline-flex min-h-11 items-center justify-center rounded-lg px-2 font-semibold text-[color:var(--wf-accent-text)] underline underline-offset-2 hover:bg-[color:var(--wf-hover)] sm:col-auto"
                            >
                                Reset
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        {liveKindCounts.size > 1 && (
                            <label className="inline-flex min-h-11 items-center gap-1.5">
                                <span className="text-[color:var(--wf-text-muted)]">Type</span>
                                <select
                                    aria-label="Filter live occurrences by type"
                                    value={effectiveLiveKindFilter}
                                    onChange={(event) => setLiveKindFilter(event.currentTarget.value as StarChartLiveActivityKind | "all")}
                                    className="min-h-11 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2.5 text-xs font-medium text-[color:var(--wf-text-strong)]"
                                >
                                    <option value="all">All active ({liveRows.length})</option>
                                    {[...liveKindCounts.entries()].map(([kind, count]) => (
                                        <option key={kind} value={kind}>{STAR_CHART_LIVE_ACTIVITY_LABELS[kind]} ({count})</option>
                                    ))}
                                </select>
                            </label>
                        )}
                    </div>
                )}
            </div>

            {pane === "live" ? (
                <section aria-labelledby="chart-live-now" className="min-w-0 space-y-2.5">
                    <h3 id="chart-live-now" className="sr-only">Live now</h3>
                    {shownLiveRows.length > 0 ? (
                        <StarChartLiveRows rows={shownLiveRows} onInspectNode={onInspectNode} compactGrid />
                    ) : (
                        <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-5 py-8 text-center">
                            <p className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                {worldStateLoading
                                    ? "Loading live World State…"
                                    : hasWorldState
                                        ? "No live occurrences match the current filters."
                                        : "Live World State is currently unavailable."}
                            </p>
                            <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                                {hasWorldState
                                    ? "Try switching difficulty or clearing search filters, or browse all permanent and weekly modes in Directory."
                                    : "Permanent mode guides, access requirements, and drop tables remain available in Directory."}
                            </p>
                            <button
                                type="button"
                                onClick={() => setPane("browse")}
                                className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-accent-border)]"
                            >
                                Browse Directory ({filtered.length})
                            </button>
                        </div>
                    )}
                </section>
            ) : (
                <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[204px_minmax(0,1fr)]">
                    {/* Desktop left category rail */}
                    <nav aria-label="Activity categories" className="hidden xl:sticky xl:top-4 xl:block">
                        <ul className="space-y-0.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-1.5">
                            <li>
                                <button
                                    type="button"
                                    aria-pressed={selectedCategory === "all"}
                                    onClick={() => setSelectedCategory("all")}
                                    className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)] ${
                                        selectedCategory === "all"
                                            ? "bg-[color:var(--wf-selection)] font-semibold text-[color:var(--wf-selection-text)]"
                                            : "text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                    }`}
                                >
                                    <span>All modes</span>
                                    <span className="tabular-nums text-[11px] opacity-75">{totalForAllCategory}</span>
                                </button>
                            </li>
                            {STAR_CHART_ACTIVITY_CATEGORIES.map((meta) => {
                                const count = categoryCounts.get(meta.id) ?? 0;
                                if (count === 0 && selectedCategory !== meta.id) return null;
                                const active = selectedCategory === meta.id;
                                return (
                                    <li key={meta.id}>
                                        <button
                                            type="button"
                                            aria-pressed={active}
                                            onClick={() => setSelectedCategory(active ? "all" : meta.id)}
                                            className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[color:var(--wf-focus-ring)] ${
                                                active
                                                    ? "bg-[color:var(--wf-selection)] font-semibold text-[color:var(--wf-selection-text)]"
                                                    : "text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                            }`}
                                        >
                                            <span className="flex min-w-0 items-center gap-2">
                                                <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${meta.dotClass}`} />
                                                <span className="truncate">{meta.label}</span>
                                            </span>
                                            <span className="shrink-0 tabular-nums text-[11px] opacity-75">{count}</span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </nav>

                    {/* Main scannable directory list */}
                    <div className="min-w-0 space-y-4">
                        {grouped.length > 0 ? (
                            grouped.map(({ meta, items }) => (
                                <section key={meta.id} aria-label={meta.label} className="min-w-0 space-y-1.5">
                                    <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-1">
                                        <div className="flex items-center gap-2">
                                            <span aria-hidden="true" className={`size-2 rounded-full ${meta.dotClass}`} />
                                            <h3 className="text-xs font-semibold uppercase tracking-wider text-[color:var(--wf-text-strong)]">
                                                {meta.label}
                                            </h3>
                                            <span className="text-xs tabular-nums text-[color:var(--wf-text-muted)]">
                                                {items.length}
                                            </span>
                                        </div>
                                        <p className="hidden text-xs text-[color:var(--wf-text-muted)] sm:block">
                                            {meta.description}
                                        </p>
                                    </header>

                                    <ul className="divide-y divide-[color:var(--wf-border-subtle)] overflow-hidden rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)]">
                                        {items.map(({ activity, realmLabel, primaryHost, liveCount, hasWanted, dropProgress }) => {
                                            const isSelected = selectedActivityId === activity.id;
                                            const showOwnedPill = Boolean(dropProgress && dropProgress.total > 0 && dropProgress.owned > 0);
                                            const showMasteredPill = Boolean(dropProgress && dropProgress.masterableTotal > 0 && dropProgress.mastered > 0);
                                            return (
                                                <li key={activity.id} className="min-w-0">
                                                    <button
                                                        type="button"
                                                        aria-pressed={isSelected}
                                                        onClick={() => isSelected && onClearInspection ? onClearInspection() : onInspectActivity(activity.id)}
                                                        className={`group flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--wf-focus-ring)] ${
                                                            isSelected
                                                                ? "bg-[color:var(--wf-selection)]"
                                                                : "hover:bg-[color:var(--wf-hover)]"
                                                        }`}
                                                    >
                                                        <div className="min-w-0 flex-1 space-y-0.5">
                                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                                <span className={`wrap-anywhere text-sm font-semibold ${
                                                                    isSelected ? "text-[color:var(--wf-selection-text)]" : "text-[color:var(--wf-text-strong)]"
                                                                }`}>
                                                                    {activity.title}
                                                                </span>
                                                                <span className="text-xs text-[color:var(--wf-text-muted)]">
                                                                    {realmLabel}{primaryHost ? ` · ${primaryHost}` : ""}
                                                                </span>
                                                                {liveCount > 0 && (
                                                                    <span className="rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-[color:var(--wf-success)]">
                                                                        {liveCount > 1 ? `${liveCount} live` : "Live"}
                                                                    </span>
                                                                )}
                                                                {hasWanted && (
                                                                    <span className="rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-1.5 py-px text-[10px] font-semibold text-[color:var(--wf-warning)]">
                                                                        Wanted
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="line-clamp-1 text-xs text-[color:var(--wf-text-muted)]">
                                                                {activity.gameplay}
                                                            </p>
                                                        </div>

                                                        <div className="flex shrink-0 items-center gap-1.5">
                                                            {showMasteredPill && dropProgress && (
                                                                <span
                                                                    className={`hidden rounded border px-1.5 py-px text-[10px] font-semibold tabular-nums sm:inline-flex ${
                                                                        dropProgress.mastered === dropProgress.masterableTotal
                                                                            ? "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                                                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]"
                                                                    }`}
                                                                >
                                                                    {dropProgress.mastered === dropProgress.masterableTotal ? "✓ " : ""}{dropProgress.mastered}/{dropProgress.masterableTotal} mastered
                                                                </span>
                                                            )}
                                                            {showOwnedPill && dropProgress && (
                                                                <span className="hidden rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[color:var(--wf-text-muted)] sm:inline-flex">
                                                                    {dropProgress.owned}/{dropProgress.total} owned
                                                                </span>
                                                            )}
                                                            <span
                                                                aria-hidden="true"
                                                                className={`text-sm font-semibold transition-transform ${
                                                                    isSelected
                                                                        ? "text-[color:var(--wf-selection-text)]"
                                                                        : "text-[color:var(--wf-text-muted)] group-hover:translate-x-0.5 group-hover:text-[color:var(--wf-text-strong)]"
                                                                }`}
                                                            >
                                                                ›
                                                            </span>
                                                        </div>
                                                    </button>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </section>
                            ))
                        ) : (
                            <div className="rounded-xl border border-dashed border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-5 py-8 text-center">
                                <p className="text-sm font-semibold text-[color:var(--wf-text-strong)]">
                                    No activities or modes match the current filters.
                                </p>
                                <p className="mt-1 text-xs text-[color:var(--wf-text-muted)]">
                                    Clear a category, realm, or search filter to browse the full directory.
                                </p>
                                {hasLocalFilters && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedCategory("all");
                                            setSelectedRealm("all");
                                        }}
                                        className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-1)] px-3 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:border-[color:var(--wf-accent-border)]"
                                    >
                                        Reset filters
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
