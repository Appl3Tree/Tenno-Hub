import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ErrorBoundary from "../app/ErrorBoundary";
import { buildRouteHash, parseRouteHash } from "../app/routeHash";
import { ItemAcquisitionMethods, type AcquisitionFilterState } from "../components/acquisition/ItemAcquisitionMethods";
import { ProjectedCatalogThumb } from "../components/media/ProjectedCatalogThumb";
import {
    getLoadedDossierSummary,
    loadDossierSummary,
    type DossierSummaryEntry,
} from "../components/dossier/dossierPrebuiltProjection";
import type { RelicRewardsView } from "../components/dossier/RelicRewardsPanel";
import type { ResourcePlanningView } from "../components/dossier/ResourcePlanningPanel";
import { evaluateCatalogRecordEligibility, type CatalogRecordEligibility } from "../domain/catalog/acquisitionEligibility";
import {
    clearCodexReturnRestorePending,
    saveCodexHandoffContext,
} from "../domain/codex/codexHandoff";
import type { CodexReleaseFilter } from "../domain/codex/releaseVersion";
import { getDossierDisplayName } from "../domain/dossier/dossierIdentity";
import { getSpoilerSafeEntityCopy, isEntitySpoilerConcealed } from "../domain/logic/spoilerVisibility";
import { useFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import { getRecordedOwnedStock } from "../domain/catalog/catalogIdentity";
import {
    applyDossierMarkArcaneOwned,
    applyDossierOwnedDelta,
    hasNoOwnedArcane,
} from "../domain/dossier/dossierInventoryActions";
import { isAcquisitionCurrencyId } from "../domain/items/acquisitionCurrencies";
import { getFoundryCount, isFoundryItemId } from "../domain/items/foundryInventory";
import { isTimedBoosterEffectId } from "../domain/items/timedBoosterEffects";
import {
    buildSearchDetailHash,
    buildSearchDetailHref,
    parseSearchDetailHash,
    type SearchDetailRef,
} from "../domain/search/searchDetailHash";
import { dispatchTrackerAction, useTrackerUserState } from "../store/storeBridge";

type DossierTab = "overview" | "how_to_get" | "crafting_tree" | "used_in" | "relic_rewards";
type DossierView = {
    tab?: DossierTab;
    scroll: Partial<Record<DossierTab, number>>;
    acquisition?: AcquisitionFilterState;
    relic?: RelicRewardsView;
    recipeId?: string;
    resources?: ResourcePlanningView;
    focus?: DossierFocusBookmark;
};

type DossierFocusBookmark = { key: string; ordinal: number };
const dossierViews = new Map<string, DossierView>();

function focusKey(control: HTMLElement): string {
    return JSON.stringify([control.tagName, control.id, control.getAttribute("href"),
        control.getAttribute("aria-label"), control.textContent?.trim()]);
}

function matchingControls(root: HTMLElement, key: string): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)"))
        .filter(control => focusKey(control) === key && control.getClientRects().length > 0);
}

function captureDossierFocus(root: HTMLElement | null, origin: Element | null): DossierFocusBookmark | undefined {
    const control = origin?.closest<HTMLElement>("a[href], button:not(:disabled)");
    if (!root || !control || !root.contains(control)) return undefined;
    const key = focusKey(control);
    const ordinal = matchingControls(root, key).indexOf(control);
    return ordinal < 0 ? undefined : { key, ordinal };
}

function DeferredDossierPanel({ label, children }: { label: string; children: ReactNode }) {
    return <ErrorBoundary fallback={<div role="alert" className="space-y-1 text-sm text-[color:var(--wf-text)]">
        <p>Could not load {label}. Other dossier sections are still available.</p>
        <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-11 items-center border border-[color:var(--wf-border-subtle)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] sm:min-h-[32px]"
        >Reload dossier</button>
    </div>}>
        <Suspense fallback={<p role="status" className="text-sm text-[color:var(--wf-text-muted)]">Loading {label}…</p>}>
            {children}
        </Suspense>
    </ErrorBoundary>;
}

const SearchDetailOverviewPanel = lazy(() =>
    import("../components/dossier/SearchDetailHeavyPanels").then((mod) => ({ default: mod.SearchDetailOverviewPanel })),
);
const SearchDetailCraftingTreePanel = lazy(() =>
    import("../components/dossier/SearchDetailHeavyPanels").then((mod) => ({ default: mod.SearchDetailCraftingTreePanel })),
);
const SearchDetailRelicRewardsPanel = lazy(() =>
    import("../components/dossier/SearchDetailHeavyPanels").then((mod) => ({ default: mod.SearchDetailRelicRewardsPanel })),
);
const SearchDetailFallbackDropsPanel = lazy(() =>
    import("../components/dossier/SearchDetailHeavyPanels").then((mod) => ({ default: mod.SearchDetailFallbackDropsPanel })),
);
const SearchDetailPrimeStatus = lazy(() => import("../components/dossier/SearchDetailPrimeStatus"));
const ResourcePlanningPanel = lazy(() =>
    import("../components/dossier/ResourcePlanningPanel").then((mod) => ({ default: mod.ResourcePlanningPanel })),
);

const EMPTY_MASTERY: Record<string, boolean> = {};
const EMPTY_GOALS: never[] = [];

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]";

function buildWarframeMarketUrl(name: string, isSet: boolean): string {
    const baseName = isSet && !name.toLowerCase().endsWith(" set") ? `${name} Set` : name;
    const slug = baseName
        .trim()
        .toLowerCase()
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
    return `https://warframe.market/items/${slug}`;
}

type DossierItemActionsProps = {
    detailRef: SearchDetailRef;
    summary: DossierSummaryEntry;
    eligibility: CatalogRecordEligibility | null;
    isAppliedEffect: boolean;
    isBlueprint: boolean;
    foundryOutputId: string | null;
    onOpenCraftingTree?: () => void;
};

function DossierItemActions({
    detailRef,
    summary,
    eligibility,
    isAppliedEffect,
    isBlueprint,
    foundryOutputId,
    onOpenCraftingTree,
}: DossierItemActionsProps) {
    const { inventory, goals, mastered, overLevelMastered } = useTrackerUserState(state => ({
        inventory: state.inventory,
        goals: state.goals ?? EMPTY_GOALS,
        mastered: state.mastery.mastered ?? EMPTY_MASTERY,
        overLevelMastered: state.mastery.overLevelMastered ?? EMPTY_MASTERY,
    }), true);
    const { catalogId, maxRank, isMasterable, isOverLevel } = summary;
    const { id, kind } = detailRef;
    const countKey = kind === "item" ? catalogId : kind === "mod" ? `mods:${id}` : null;
    const canEditCount = !isAppliedEffect && eligibility?.canOwn && countKey;
    const recordedOwnedCount = canEditCount ? getRecordedOwnedStock(canEditCount, inventory) : null;
    const ownedCount = recordedOwnedCount ?? 0;
    const foundryCount = foundryOutputId ? getFoundryCount(inventory.foundryCounts, foundryOutputId) : 0;
    const foundryStatus = foundryCount > 0 ? `${foundryCount.toLocaleString()} in Foundry` : null;
    const canMarkArcaneOwned = kind === "arcane" && !isAppliedEffect && Boolean(eligibility?.canOwn) && hasNoOwnedArcane(inventory, id);
    const isMastered = catalogId ? Boolean(isOverLevel ? overLevelMastered[catalogId] || mastered[catalogId] : mastered[catalogId]) : false;
    const existingGoal = catalogId ? goals.find(goal => goal && goal.catalogId === catalogId) : undefined;
    const isTradable = eligibility?.tradability.tradable ?? false;
    const isPrimeEquipmentSetLink = summary.isPrime && !isTradable && !isBlueprint && kind === "item" && summary.isBuiltPrimeEquipmentPath;
    const canLinkOut = eligibility?.isPlayable === true;
    const marketUrl = summary.name && canLinkOut && (isTradable || isPrimeEquipmentSetLink)
        ? buildWarframeMarketUrl(summary.name, isPrimeEquipmentSetLink) : null;

    // Keep the disclosure mounted after its first open so clipboard feedback survives a close/reopen.
    const [opened, setOpened] = useState(typeof window === "undefined");
    const [copiedLink, setCopiedLink] = useState(false);
    const copyTimerRef = useRef<number | null>(null);
    useEffect(() => () => {
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    }, []);
    function copyDetailLink() {
        navigator.clipboard.writeText(buildSearchDetailHref(detailRef)).then(() => {
            setCopiedLink(true);
            if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
            copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 1800);
        }).catch(() => undefined);
    }
    function adjustOwnedCount(delta: -1 | 1) {
        if (!countKey) return;
        dispatchTrackerAction(store => applyDossierOwnedDelta(store, { kind, id, countKey, maxRank, delta }));
    }

    return <div className="flex flex-wrap items-center gap-1.5 pt-2 sm:pt-0">
        {canMarkArcaneOwned && <button type="button" onClick={() => dispatchTrackerAction(store => applyDossierMarkArcaneOwned(store, id))}
            className={`inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] transition hover:brightness-105 sm:min-h-9 ${FOCUS_RING}`}>
            Mark Owned
        </button>}
        {canEditCount && <div className="inline-flex items-center overflow-hidden rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-xs font-medium text-[color:var(--wf-text-strong)] tabular-nums">
            <button type="button" disabled={ownedCount <= 0} aria-label="Decrease owned count"
                onClick={() => adjustOwnedCount(-1)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center border-r border-[color:var(--wf-border-subtle)] transition hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)] disabled:opacity-35 sm:min-h-9 sm:min-w-8">−</button>
            <span className="px-2.5 whitespace-nowrap">
                {recordedOwnedCount === null ? "Stock unrecorded" : `Owned ${ownedCount.toLocaleString()}`}
            </span>
            <button type="button" aria-label="Increase owned count"
                onClick={() => adjustOwnedCount(1)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center border-l border-[color:var(--wf-border-subtle)] transition hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)] sm:min-h-9 sm:min-w-8">+</button>
        </div>}
        {onOpenCraftingTree ? (
            <button
                type="button"
                onClick={onOpenCraftingTree}
                aria-controls="dossier-panel-crafting_tree"
                aria-label={foundryStatus ? `${foundryStatus} · Open Crafting Tree` : undefined}
                className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold tabular-nums transition hover:bg-[color:var(--wf-hover)] sm:min-h-9 ${FOCUS_RING} ${foundryStatus
                    ? "border-[color:var(--wf-info)]/45 bg-[color:var(--wf-info-soft)] text-[color:var(--wf-info)]"
                    : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)]"}`}
            >
                {foundryStatus ?? "Open Foundry"}
            </button>
        ) : foundryStatus && (
            <span className="inline-flex min-h-11 items-center px-3 text-xs font-semibold text-[color:var(--wf-info)] tabular-nums sm:min-h-9">
                {foundryStatus}
            </span>
        )}
        {eligibility?.canOwn && isMasterable && catalogId && <button type="button" aria-pressed={isMastered}
            onClick={() => {
                const targetMastered = !isMastered;
                dispatchTrackerAction(store => {
                    if (isOverLevel) store.setOverLevelMastered(catalogId, targetMastered);
                    else store.setMastered(catalogId, targetMastered);
                });
            }}
            className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold transition sm:min-h-9 ${FOCUS_RING} ${isMastered
                ? "border-[color:var(--wf-success)]/45 bg-[color:var(--wf-success-soft)] text-[color:var(--wf-success)]"
                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"}`}>
            {isMastered ? "Mastered" : "Mark Mastered"}
        </button>}
        {catalogId && !isAppliedEffect && (eligibility?.canPinGoal || existingGoal) && <button type="button" aria-pressed={Boolean(existingGoal)}
            onClick={() => {
                const wantPinned = !existingGoal;
                dispatchTrackerAction(store => {
                    const liveGoal = (store.state.goals ?? EMPTY_GOALS).find(goal => goal && goal.catalogId === catalogId);
                    if (wantPinned) {
                        if (!liveGoal) store.addGoalCatalog(catalogId, 1, kind);
                    } else if (liveGoal) {
                        store.removeGoal(liveGoal.id);
                    }
                });
            }}
            className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-xs font-semibold transition sm:min-h-9 ${FOCUS_RING} ${existingGoal
                ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)]"
                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]"}`}>
            {existingGoal ? "Remove pinned goal" : "Pin goal"}
        </button>}
        <details className="static shrink-0 sm:relative" onToggle={opened ? undefined : event => {
            if (event.currentTarget.open) setOpened(true);
        }}>
            <summary className={`flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 text-xs font-medium text-[color:var(--wf-text)] transition hover:bg-[color:var(--wf-hover)] sm:min-h-9 ${FOCUS_RING}`}>
                Item actions
            </summary>
            {opened && <div className="absolute right-3 top-full z-20 mt-1 grid w-48 max-w-[76vw] max-h-[45dvh] overflow-y-auto divide-y divide-[color:var(--wf-border-subtle)] rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] text-sm text-[color:var(--wf-text)] shadow-[var(--wf-shadow-overlay)] sm:right-0">
                {marketUrl && <a href={marketUrl} target="_blank" rel="noreferrer"
                    className={`flex min-h-11 items-center px-3 text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] hover:underline ${FOCUS_RING}`}>warframe.market ↗</a>}
                {canLinkOut && summary.wikiUrl && <a href={summary.wikiUrl} target="_blank" rel="noreferrer"
                    className={`flex min-h-11 items-center px-3 text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] hover:underline ${FOCUS_RING}`}>Wiki ↗</a>}
                <button type="button" onClick={copyDetailLink} className={`min-h-11 px-3 text-left hover:bg-[color:var(--wf-hover)] ${FOCUS_RING}`}>
                    {copiedLink ? "Copied" : "Copy link"}
                </button>
            </div>}
        </details>
    </div>;
}

type SearchDetailProps = {
    detailRef: SearchDetailRef | null;
    breadcrumbs?: SearchDetailRef[];
    onSelectBreadcrumb?: (index: number) => void;
    onClose?: () => void;
    onNavigate?: (ref: SearchDetailRef) => void;
    canGoBack?: boolean;
    onBack?: () => void;
    mode?: "page" | "panel";
};

export default function SearchDetail(props: SearchDetailProps) {
    const trailKey = JSON.stringify([props.mode, props.breadcrumbs ?? [props.detailRef]]);
    const saveView = useCallback((patch: Partial<DossierView>) => {
        const previous = dossierViews.get(trailKey);
        dossierViews.delete(trailKey);
        dossierViews.set(trailKey, { scroll: {}, ...previous, ...patch });
        if (dossierViews.size > 48) dossierViews.delete(dossierViews.keys().next().value!);
    }, [trailKey]);
    return <SearchDetailContent key={trailKey} {...props} viewKey={trailKey} saveView={saveView} />;
}

function SearchDetailContent(props: SearchDetailProps & {
    viewKey: string;
    saveView: (patch: Partial<DossierView>) => void;
}) {
    const { saveView } = props;
    const savedView = dossierViews.get(props.viewKey);
    const [scrollByTab] = useState(() => new Map(Object.entries(savedView?.scroll ?? {})));
    const acquisitionView = useRef<AcquisitionFilterState | undefined>(undefined);
    const rememberAcquisition = useCallback((filters: AcquisitionFilterState) => {
        acquisitionView.current = filters;
    }, []);
    // The mounted workbench owns live edits; only a later visit needs the snapshot.
    useLayoutEffect(() => () => {
        if (acquisitionView.current) saveView({ acquisition: acquisitionView.current });
    }, [saveView]);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const tabBodyRef = useRef<HTMLDivElement | null>(null);
    const masteryRank = useTrackerUserState(state => state.player?.masteryRank ?? null);
    const completedPrereqs = useTrackerUserState(state => state.prereqs?.completed);
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const [revealedEntryKey, setRevealedEntryKey] = useState<string | null>(null);

    const detailRef = props.detailRef;
    const isCurrency = detailRef?.kind === "item" && isAcquisitionCurrencyId(detailRef.id);
    const mode = props.mode ?? "page";

    const [summary, setSummary] = useState<DossierSummaryEntry | null | undefined>(() =>
        detailRef ? getLoadedDossierSummary(detailRef) : null,
    );
    const [summaryError, setSummaryError] = useState<string | null>(null);
    const [retryNonce, setRetryNonce] = useState(0);
    const [crumbVersion, setCrumbVersion] = useState(0);
    const [initialTab] = useState(savedView?.tab);

    useEffect(() => {
        if (!detailRef || summary !== undefined) return;
        let cancelled = false;
        void loadDossierSummary(detailRef).then((loaded) => {
            if (!cancelled) setSummary(loaded);
        }, (error: unknown) => {
            if (!cancelled) setSummaryError(error instanceof Error ? error.message : "Failed to load dossier metadata.");
        });
        return () => { cancelled = true; };
    }, [detailRef, retryNonce, summary]);

    useEffect(() => {
        const crumbs = props.breadcrumbs;
        if (!crumbs || crumbs.length <= 1) return;
        let cancelled = false;
        const missing = crumbs.filter((crumb) => getLoadedDossierSummary(crumb) === undefined);
        if (missing.length === 0) return;
        void Promise.allSettled(missing.map((crumb) => loadDossierSummary(crumb))).then(() => {
            if (!cancelled) setCrumbVersion((v) => v + 1);
        });
        return () => {
            cancelled = true;
        };
    }, [props.breadcrumbs]);

    const eligibility = useMemo(() => {
        if (!detailRef) return null;
        const record = evaluateCatalogRecordEligibility(detailRef.id, { rawTradable: summary?.rawTradable ?? null });
        return isCurrency ? { ...record, canOwn: false, canPinGoal: false, canOpenInPlanner: false } : record;
    }, [detailRef, isCurrency, summary?.rawTradable]);
    const nonPlayableInfo = eligibility?.nonPlayableInfo ?? null;
    const isTradable = eligibility?.tradability.tradable ?? false;

    const catalogId = summary?.catalogId ?? null;
    const isAppliedEffect = isTimedBoosterEffectId(catalogId);
    const restricted = eligibility?.canShowAcquisitionRoutes === false;
    const playable = eligibility?.isPlayable === true;
    const hasHowToGet = !restricted && Boolean(summary?.hasHowToGet);
    const hasRelicRewards = playable && Boolean(summary?.hasRelicRewards);
    const hasCraftingTree = playable && Boolean(catalogId && summary?.hasCraftingTree);
    const hasUsedIn = playable && Boolean(summary?.hasUsedIn);

    const [selectedTab, setSelectedTab] = useState<DossierTab | null>(initialTab ?? null);
    const [howToGetVisited, setHowToGetVisited] = useState(initialTab === "how_to_get");
    const defaultTab: DossierTab = "overview";
    const resolvedSelected = selectedTab ?? defaultTab;
    const selectedTabUnavailable = (resolvedSelected === "how_to_get" && !hasHowToGet)
        || (resolvedSelected === "relic_rewards" && !hasRelicRewards)
        || (resolvedSelected === "crafting_tree" && !hasCraftingTree)
        || (resolvedSelected === "used_in" && !hasUsedIn);
    const activeTab: DossierTab = selectedTabUnavailable ? "overview" : resolvedSelected;
    const mountHowToGet = howToGetVisited || activeTab === "how_to_get";

    const pendingScrollRef = useRef(false);
    const restoredScrollHost = useRef<HTMLDivElement | null>(null);
    function rememberScroll(top: number, patch?: Partial<DossierView>) {
        scrollByTab.set(activeTab, top);
        saveView({ ...patch, scroll: Object.fromEntries(scrollByTab) });
    }
    function setActiveTab(tab: DossierTab) {
        if (tab === activeTab) return;
        if (tab === "how_to_get") setHowToGetVisited(true);
        if (!pendingScrollRef.current) {
            rememberScroll(mode === "panel" ? tabBodyRef.current?.scrollTop ?? 0 : window.scrollY, { tab });
        } else {
            saveView({ tab });
        }
        pendingScrollRef.current = true;
        setSelectedTab(tab);
    }


    const [idleReady, setIdleReady] = useState(false);
    const hasDeferredExtras = Boolean(summary && (nonPlayableInfo || (playable && summary.isPrime)));
    useEffect(() => {
        if (!hasDeferredExtras || idleReady) return;
        const timer = window.setTimeout(() => setIdleReady(true), 3500);
        return () => window.clearTimeout(timer);
    }, [idleReady, hasDeferredExtras]);
    const showDetailExtras = (!nonPlayableInfo && activeTab !== "how_to_get") || idleReady;

    const currentEntryKey = detailRef ? `${detailRef.kind}:${detailRef.id}` : "";
    const breadcrumbItems = useMemo(() => {
        void crumbVersion;
        const list = props.breadcrumbs ?? (detailRef ? [detailRef] : []);
        return list.map((ref) => {
            const loaded = getLoadedDossierSummary(ref);
            const rawName = loaded?.name ?? ref.id.split("/").pop() ?? ref.id;
            const resolvedName = getDossierDisplayName(rawName, ref.id, ref.kind);
            const crumbKey = `${ref.kind}:${ref.id}`;
            const kindLabel = ref.kind === "mod" ? "Mod" : ref.kind === "arcane" ? "Arcane" : "Item";
            const safe = getSpoilerSafeEntityCopy({
                displayName: resolvedName,
                subtitle: loaded?.subtitle ?? "",
                kindLabel,
                spoilerPrereq: loaded?.thumbMedia?.status === "spoiler_concealed" ? loaded.thumbMedia.spoilerPrereq : undefined,
                catalogId: loaded?.catalogId ?? ref.id,
                spoilerProtection,
                completedPrereqs,
                explicitlyRevealed: revealedEntryKey === crumbKey,
            });
            return {
                ref,
                label: safe.label,
            };
        });
    }, [completedPrereqs, crumbVersion, detailRef, props.breadcrumbs, revealedEntryKey, spoilerProtection]);

    useLayoutEffect(() => {
        if (!summary) return;
        const scrollHost = tabBodyRef.current;
        const panel = scrollHost?.querySelector<HTMLElement>(`#dossier-panel-${activeTab}`);
        if (!panel || !scrollHost) return;
        const top = scrollByTab.get(activeTab) ?? 0;
        let restoreFocus = savedView?.focus;
        // A freshly mounted panel is already at the top. Reading scrollTop here would
        // force synchronous layout of the entire dialog before its first paint.
        pendingScrollRef.current = mode === "page" || restoredScrollHost.current === scrollHost || top !== 0;
        restoredScrollHost.current = scrollHost;
        if (!pendingScrollRef.current && !restoreFocus) return;
        const restore = () => {
            if (restoreFocus && rootRef.current) {
                const target = matchingControls(rootRef.current, restoreFocus.key)[restoreFocus.ordinal];
                if (target) {
                    target.focus({ preventScroll: true });
                    restoreFocus = undefined;
                    saveView({ focus: undefined });
                }
            }
            if (pendingScrollRef.current) {
                if (mode === "panel") {
                    scrollHost.scrollTop = top;
                    if (Math.abs(scrollHost.scrollTop - top) < 1) pendingScrollRef.current = false;
                } else {
                    window.scrollTo(0, top);
                    if (Math.abs(window.scrollY - top) < 1) pendingScrollRef.current = false;
                }
            }
        };
        restore();
        if (!pendingScrollRef.current && !restoreFocus) return;
        const observer = new ResizeObserver(restore);
        observer.observe(panel);
        const cancelScrollRestore = () => { pendingScrollRef.current = false; };
        scrollHost.addEventListener("pointerdown", cancelScrollRestore);
        scrollHost.addEventListener("wheel", cancelScrollRestore, { passive: true });
        return () => {
            observer.disconnect();
            scrollHost.removeEventListener("pointerdown", cancelScrollRestore);
            scrollHost.removeEventListener("wheel", cancelScrollRestore);
        };
    }, [activeTab, mode, saveView, savedView?.focus, scrollByTab, summary]);

    const isBlueprint = Boolean(
        summary?.name.trim().toLowerCase().endsWith(" blueprint")
        || (catalogId ? String(catalogId).toLowerCase().endsWith("blueprint") : false),
    );

    function closePanel() {
        if (props.onClose) {
            props.onClose();
            return;
        }
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }

    function clearDetailAndGo(page: "dashboard" | "inventory" | "mods" | "arcanes" | "build_planner") {
        dispatchTrackerAction(store => store.setActivePage(page));
        window.location.hash = buildRouteHash(page);
    }

    function browseInCodex(targetHash: string) {
        rememberNavigationOrigin(document.activeElement);
        clearCodexReturnRestorePending();
        const parsedTarget = parseRouteHash(targetHash);
        const targetParams = new URLSearchParams(parsedTarget?.params ?? "");
        const commitNavigation = (releaseFilter: CodexReleaseFilter) => {
            const handoff = {
                codexHash: targetHash,
                summaryLabel: "Codex",
                query: targetParams.get("q") ?? "",
                releaseFilter,
            };
            const oldURL = window.location.href;
            const nextUrl = `${window.location.pathname}${window.location.search}${targetHash}`;
            const nextState = {
                tennoHubRoute: "codex" as const,
                tennoHubCodexHandoff: handoff,
                tennoHubHandoffHash: targetHash,
            };
            window.history.pushState(nextState, "", nextUrl);
            saveCodexHandoffContext(handoff);
            dispatchTrackerAction((s) => s.setActivePage("codex"));
            window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: window.location.href }));
            window.dispatchEvent(new PopStateEvent("popstate", { state: nextState }));
        };
        if (targetParams.has("update") || targetParams.has("op") || targetParams.has("patch") || targetParams.has("from") || targetParams.has("to")) {
            void import("../domain/codex/codexTypes").then(
                ({ parseCodexReleaseFilterFromParams }) => commitNavigation(parseCodexReleaseFilterFromParams(targetParams)),
                () => commitNavigation({ mode: "any" }),
            );
            return;
        }
        commitNavigation({ mode: "any" });
    }

    function rememberNavigationOrigin(origin: Element | null) {
        const focus = captureDossierFocus(rootRef.current, origin);
        rememberScroll(mode === "panel" ? tabBodyRef.current?.scrollTop ?? 0 : window.scrollY, { focus });
    }

    function navigateDossier(nextRef: SearchDetailRef, origin = document.activeElement) {
        rememberNavigationOrigin(origin);
        if (props.onNavigate) props.onNavigate(nextRef);
        else window.location.hash = buildSearchDetailHash(nextRef);
    }

    if (detailRef && summary === undefined) {
        return (
            <div className="flex min-h-[24vh] items-center justify-center gap-3 p-4 sm:p-6" aria-busy={!summaryError}>
                <h1 id="search-detail-title" className="sr-only">Codex Dossier</h1>
                <p role={summaryError ? "alert" : "status"} className="text-xs text-[color:var(--wf-text-muted)]">
                    {summaryError ?? "Loading dossier…"}
                </p>
                {summaryError && <button
                    type="button"
                    onClick={() => {
                        setSummaryError(null);
                        setRetryNonce(nonce => nonce + 1);
                    }}
                    className={`inline-flex min-h-11 items-center border border-[color:var(--wf-border-subtle)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] sm:min-h-[32px] ${FOCUS_RING}`}
                >Retry</button>}
            </div>
        );
    }

    if (!detailRef || !summary) {
        return (
            <div className="space-y-4 p-4 sm:p-6">
                <section className="space-y-2 border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-muted)]">Search Detail</p>
                    <h1 id="search-detail-title" className="text-lg font-semibold text-[color:var(--wf-text-strong)]">Dossier not found</h1>
                    <p className="text-xs text-[color:var(--wf-text-muted)]">This detail link is missing or no longer matches a catalog entry.</p>
                    <button
                        type="button"
                        onClick={() => (mode === "panel" ? closePanel() : clearDetailAndGo("dashboard"))}
                        className={`inline-flex min-h-11 items-center border border-[color:var(--wf-border-subtle)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-hover)] sm:min-h-[32px] ${FOCUS_RING}`}
                    >
                        {mode === "panel" ? "Close Panel" : "Return to Dashboard"}
                    </button>
                </section>
            </div>
        );
    }

    const rawDisplayName = getDossierDisplayName(summary.name, detailRef.id, detailRef.kind);
    const kindLabel = detailRef.kind === "mod" ? "Mod" : detailRef.kind === "arcane" ? "Arcane" : "Item";
    const spoilerSafe = getSpoilerSafeEntityCopy({
        displayName: rawDisplayName,
        subtitle: summary.subtitle,
        kindLabel,
        spoilerPrereq: summary.thumbMedia?.status === "spoiler_concealed" ? summary.thumbMedia.spoilerPrereq : undefined,
        catalogId: catalogId ?? detailRef.id,
        spoilerProtection,
        completedPrereqs,
        explicitlyRevealed: revealedEntryKey === currentEntryKey,
    });
    const displayName = spoilerSafe.label;
    const isSpoilerConcealed = spoilerSafe.concealed;

    // Blueprints can point to an exact output via the prebuilt summary. Never read blueprint stock as an output job.
    const blueprintOutput = isBlueprint && summary.blueprintLinks.length === 1 ? summary.blueprintLinks[0] : undefined;
    const foundryCandidate = isBlueprint ? blueprintOutput?.id : catalogId;
    const foundryOutputId = !isSpoilerConcealed && hasCraftingTree && detailRef.kind === "item"
        && !isAppliedEffect && eligibility?.canOwn && foundryCandidate && isFoundryItemId(foundryCandidate)
        && (!blueprintOutput || (evaluateCatalogRecordEligibility(foundryCandidate).canOwn
            && !isTimedBoosterEffectId(foundryCandidate)
            && !isEntitySpoilerConcealed({ catalogId: foundryCandidate, spoilerProtection, completedPrereqs })))
        ? foundryCandidate : null;

    const tabs: Array<{ id: DossierTab; label: string }> = [
        { id: "overview", label: "Overview & Stats" },
        ...(hasHowToGet ? [{ id: "how_to_get" as const, label: "How to Get" }] : []),
        ...(hasRelicRewards ? [{ id: "relic_rewards" as const, label: "Relic Rewards" }] : []),
        ...(hasCraftingTree ? [{ id: "crafting_tree" as const, label: "Crafting Tree" }] : []),
        ...(hasUsedIn ? [{ id: "used_in" as const, label: "Used In" }] : []),
    ];

    return (
        <div
            ref={rootRef}
            className={mode === "panel" ? "flex h-full min-h-0 flex-col" : "flex min-h-0 flex-col"}
            onClick={(event) => {
                if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                const link = event.target instanceof Element ? event.target.closest('a[href^="#search-detail"]') : null;
                const ref = parseSearchDetailHash(link?.getAttribute("href") ?? "");
                if (!ref) return;
                event.preventDefault();
                navigateDossier(ref, link);
            }}
        >
            <header className="relative z-10 shrink-0 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-3 sm:px-5">
                {breadcrumbItems.length > 1 ? (
                    <nav aria-label="Breadcrumb" className="mb-1.5 flex items-center gap-1 overflow-x-auto whitespace-nowrap text-xs text-[color:var(--wf-text-muted)]">
                        {breadcrumbItems.map((crumb, index) => {
                            const isLast = index === breadcrumbItems.length - 1;
                            const collapsed = breadcrumbItems.length > 3 && index > 0 && index < breadcrumbItems.length - 2;
                            if (collapsed) {
                                if (index === 1) {
                                    return (
                                        <span key="crumb-ellipsis" className="inline-flex items-center gap-1 text-[color:var(--wf-text-dim)]">
                                            <span aria-hidden="true">›</span>
                                            <span>…</span>
                                        </span>
                                    );
                                }
                                return null;
                            }
                            return (
                                <span key={`${crumb.ref.kind}:${crumb.ref.id}:${index}`} className="inline-flex items-center gap-1">
                                    {index > 0 ? <span aria-hidden="true" className="text-[color:var(--wf-text-dim)]">›</span> : null}
                                    {isLast || !props.onSelectBreadcrumb ? (
                                        <span className={isLast ? "font-semibold text-[color:var(--wf-text-strong)]" : "text-[color:var(--wf-text-muted)]"}>
                                            {crumb.label}
                                        </span>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => props.onSelectBreadcrumb?.(index)}
                                            className={`inline-flex min-h-11 items-center rounded-md px-2 py-1 text-left font-medium text-[color:var(--wf-accent-text)] transition hover:bg-[color:var(--wf-hover)] hover:underline sm:min-h-[28px] sm:px-1.5 sm:py-0.5 ${FOCUS_RING}`}
                                        >
                                            {crumb.label}
                                        </button>
                                    )}
                                </span>
                            );
                        })}
                    </nav>
                ) : null}

                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                        <div className="shrink-0 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] p-1 shadow-xs">
                            <ProjectedCatalogThumb
                                catalogId={catalogId ?? summary.id}
                                entityKind={detailRef.kind}
                                name={displayName}
                                projectedMedia={summary.thumbMedia}
                                spoilerRevealed={revealedEntryKey === currentEntryKey}
                                size="lg"
                                eager
                            />
                        </div>
                        <div className="min-w-0 flex-1">
                            <h1 id="search-detail-title" tabIndex={-1} className="break-words text-lg font-semibold leading-tight tracking-tight text-[color:var(--wf-text-strong)] sm:text-2xl">
                                {displayName}
                            </h1>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[color:var(--wf-text-muted)]">
                                {isSpoilerConcealed ? (
                                    <span>{spoilerSafe.subtitle}</span>
                                ) : (
                                    <>
                                        <span className="inline-flex items-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-2 py-0.5 text-[11px] font-medium leading-none text-[color:var(--wf-text)]">
                                            {summary.subtitle}
                                        </span>
                                        {summary.masteryReq !== null && (() => {
                                            const locked = masteryRank != null && masteryRank < summary.masteryReq;
                                            return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none ${locked
                                                ? "border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] text-[color:var(--wf-warning)]"
                                                : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text-muted)]"}`}>
                                                MR {summary.masteryReq}{locked ? " (locked)" : ""}
                                            </span>;
                                        })()}
                                        {playable && summary.isPrime && catalogId && (() => {
                                            const known = summary.staticPrimeStatus === "vaulted"
                                                ? <span className="inline-flex items-center rounded-full border border-[color:var(--wf-warning)]/40 bg-[color:var(--wf-warning-soft)] px-2 py-0.5 text-[11px] font-semibold leading-none text-[color:var(--wf-warning)]">Vaulted</span>
                                                : summary.staticPrimeStatus === "available"
                                                    ? <span className="inline-flex items-center rounded-full border border-[color:var(--wf-success)]/40 bg-[color:var(--wf-success-soft)] px-2 py-0.5 text-[11px] font-semibold leading-none text-[color:var(--wf-success)]">Unvaulted</span>
                                                    : null;
                                            return showDetailExtras ? <Suspense fallback={known}><SearchDetailPrimeStatus catalogId={catalogId} /></Suspense> : known;
                                        })()}
                                        {playable && summary.isBaroItem && <span className="inline-flex items-center rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[11px] font-semibold leading-none text-[color:var(--wf-accent-text)]">Baro Ki’Teer</span>}
                                        {playable && summary.ducats !== null && <span className="inline-flex items-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[11px] font-medium leading-none text-[color:var(--wf-text)]">{summary.ducats.toLocaleString()} Ducats</span>}
                                        {isTradable && <span className="inline-flex items-center rounded-full border border-[color:var(--wf-success)]/35 bg-[color:var(--wf-success-soft)] px-2 py-0.5 text-[11px] font-semibold leading-none text-[color:var(--wf-success)]">Tradable</span>}
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                    {isSpoilerConcealed ? (
                        <button
                            type="button"
                            onClick={() => setRevealedEntryKey(currentEntryKey)}
                            className={`inline-flex min-h-11 shrink-0 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)] sm:min-h-[34px] ${FOCUS_RING}`}
                        >
                            Reveal Spoiler
                        </button>
                    ) : (
                        <DossierItemActions
                            detailRef={detailRef}
                            summary={summary}
                            eligibility={eligibility}
                            isAppliedEffect={isAppliedEffect}
                            isBlueprint={isBlueprint}
                            foundryOutputId={foundryOutputId}
                            onOpenCraftingTree={foundryOutputId && activeTab !== "crafting_tree" ? () => {
                                setActiveTab("crafting_tree");
                                rootRef.current?.querySelector<HTMLElement>("#dossier-tab-crafting_tree")?.focus({ preventScroll: true });
                            } : undefined}
                        />
                    )}
                </div>
            </header>

            {!isSpoilerConcealed ? (
                <div role="tablist" aria-label="Codex dossier sections"
                    className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 sm:px-5"
                    onKeyDown={(event) => {
                        if (event.altKey || event.ctrlKey || event.metaKey) return;
                        const index = tabs.findIndex((tab) => tab.id === activeTab);
                        const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
                            : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
                                : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
                        if (next < 0) return;
                        event.preventDefault();
                        const tab = tabs[next]!;
                        setActiveTab(tab.id);
                        event.currentTarget.querySelector<HTMLElement>(`#dossier-tab-${tab.id}`)?.focus({ preventScroll: true });
                    }}>
                    {tabs.map((tab) => {
                        const selected = activeTab === tab.id;
                        return (
                            <button key={tab.id} type="button" role="tab" id={`dossier-tab-${tab.id}`}
                                aria-selected={selected} aria-controls={`dossier-panel-${tab.id}`} tabIndex={selected ? 0 : -1}
                                onClick={() => setActiveTab(tab.id)}
                                className={`inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 text-xs font-semibold transition sm:min-h-9 sm:text-sm ${FOCUS_RING} ${selected
                                    ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] text-[color:var(--wf-accent-text)] shadow-xs"
                                    : "border-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"}`}>
                                {tab.label}
                            </button>
                        );
                    })}
                </div>
            ) : null}

            <div ref={tabBodyRef}
                onScroll={(event) => {
                    if (mode === "panel" && !pendingScrollRef.current) {
                        const top = event.currentTarget.scrollTop;
                        if (top !== (scrollByTab.get(activeTab) ?? 0)) rememberScroll(top);
                    }
                }}
                className={mode === "panel" ? "min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2 [overflow-anchor:none] sm:px-5 sm:py-3 sm:[contain:layout_paint_style]" : "min-h-0 space-y-4 py-3"}>
                {isSpoilerConcealed ? (
                    <section data-spoiler-veil="true" className="my-4 space-y-3 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-surface-2)] p-5">
                        <h2 className="text-sm font-semibold text-[color:var(--wf-text-strong)]">Spoiler-Protected Dossier Entry</h2>
                        <p className="text-xs leading-relaxed text-[color:var(--wf-text-muted)]">
                            This entry belongs to a locked story milestone. Its name, subtitle, artwork, and acquisition details are hidden while Spoiler Protection is enabled.
                        </p>
                        <button
                            type="button"
                            onClick={() => setRevealedEntryKey(currentEntryKey)}
                            className={`inline-flex min-h-11 items-center rounded-lg border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-4 text-xs font-semibold text-[color:var(--wf-accent-text)] hover:bg-[color:var(--wf-selection)] sm:min-h-[36px] ${FOCUS_RING}`}
                        >
                            Reveal Entry Details
                        </button>
                    </section>
                ) : null}
                {!isSpoilerConcealed && <><div role="tabpanel" id="dossier-panel-overview" aria-labelledby="dossier-tab-overview" hidden={activeTab !== "overview"}>
                    {activeTab === "overview" && (
                        <>
                            {restricted && eligibility && (
                                <div data-testid="non-playable-record-banner" className="mb-4">
                                    <ItemAcquisitionMethods catalogId={eligibility.canonicalId} onNavigate={navigateDossier}
                                        playableVariants={summary.archiveVariants.filter(({ ref }) => evaluateCatalogRecordEligibility(ref.id).isPlayable)} />
                                </div>
                            )}
                            {(!restricted || (nonPlayableInfo && showDetailExtras)) && <DeferredDossierPanel label="item overview">
                                <SearchDetailOverviewPanel
                                    detailRef={detailRef}
                                    summary={summary}
                                    isAppliedEffect={isAppliedEffect}
                                    nonPlayableInfo={nonPlayableInfo}
                                    isTradable={isTradable}
                                    canOwn={Boolean(eligibility?.canOwn)}
                                    onNavigate={navigateDossier}
                                    onClearDetailAndGo={clearDetailAndGo}
                                    onBrowseInCodex={browseInCodex}
                                />
                            </DeferredDossierPanel>}
                        </>
                    )}
                </div>

                {hasHowToGet ? (
                    <div role="tabpanel" id="dossier-panel-how_to_get" aria-labelledby="dossier-tab-how_to_get" hidden={activeTab !== "how_to_get"}>
                        {!mountHowToGet ? null : catalogId ? (
                            <>
                                <ItemAcquisitionMethods catalogId={catalogId} onNavigate={navigateDossier}
                                    initialFilterState={savedView?.acquisition}
                                    onFilterStateChange={rememberAcquisition} />
                                {playable && summary.blueprintLinks.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-x-3 border-t border-[color:var(--wf-border-subtle)] text-sm text-[color:var(--wf-text-muted)]">
                                    <span>{isBlueprint ? "Crafted product" : "Blueprint"}</span>
                                    {summary.blueprintLinks.map(({ id, name, ref }) => <a key={id} href={buildSearchDetailHash(ref)}
                                        onClick={(event) => {
                                            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                                            event.preventDefault();
                                            navigateDossier(ref, event.currentTarget);
                                        }}
                                        className={`inline-flex min-h-11 items-center text-[color:var(--wf-accent-text)] underline ${FOCUS_RING}`}>{name}</a>)}
                                </div>}
                            </>
                        ) : summary.hasFallbackDrops ? (
                            <DeferredDossierPanel label="acquisition methods">
                                <SearchDetailFallbackDropsPanel detailRef={detailRef} catalogId={catalogId} />
                            </DeferredDossierPanel>
                        ) : null}
                    </div>
                ) : null}

                {hasRelicRewards && <div role="tabpanel" id="dossier-panel-relic_rewards" aria-labelledby="dossier-tab-relic_rewards" hidden={activeTab !== "relic_rewards"}>
                    {activeTab === "relic_rewards" && <DeferredDossierPanel label="relic rewards">
                        <SearchDetailRelicRewardsPanel catalogId={catalogId ?? detailRef.id}
                            onNavigate={navigateDossier} defaultView={savedView?.relic}
                            onViewChange={(view) => saveView({ relic: view })} />
                    </DeferredDossierPanel>}
                </div>}

                {hasCraftingTree && catalogId && <div role="tabpanel" id="dossier-panel-crafting_tree" aria-labelledby="dossier-tab-crafting_tree" hidden={activeTab !== "crafting_tree"}>
                    {activeTab === "crafting_tree" && <DeferredDossierPanel label="crafting tree">
                        <SearchDetailCraftingTreePanel
                            catalogId={catalogId}
                            summary={summary}
                            initialRecipeId={savedView?.recipeId}
                            onRecipeChange={(recipeId) => saveView({ recipeId })}
                            onNavigate={navigateDossier}
                        />
                    </DeferredDossierPanel>}
                </div>}

                {hasUsedIn && catalogId && <div role="tabpanel" id="dossier-panel-used_in" aria-labelledby="dossier-tab-used_in" hidden={activeTab !== "used_in"}>
                    {activeTab === "used_in" && <DeferredDossierPanel label="crafting and exchanges">
                        <ResourcePlanningPanel catalogId={catalogId} onNavigate={navigateDossier} defaultView={savedView?.resources}
                            onViewChange={(view) => saveView({ resources: view })} />
                    </DeferredDossierPanel>}
                </div>}</>}
            </div>
        </div>
    );
}
