// ===== FILE: src/app/App.tsx =====
import React, { Suspense, lazy, startTransition, useEffect, useRef, useState, useSyncExternalStore } from "react";
import ErrorBoundary from "./ErrorBoundary";
import { dispatchTrackerAction, ensureTrackerStoreLoaded, useTrackerUserState } from "../store/storeBridge";
import { getStorageScope, subscribeStorageScope } from "../store/scopedStorageCore";
import { cloudConfigured } from "../cloud/cloudConfig";
import type { PageKey } from "../domain/models/userState";
import { buildSearchDetailHash, parseSearchDetailHash, type SearchDetailRef } from "../domain/search/searchDetailHash";
import {
    appendSearchDetailRef,
    readSearchDetailHandoffHash,
    readSearchDetailTrail,
    resolveStandaloneCloseHash,
    searchDetailRefsEqual,
    syncSearchDetailStack,
} from "../domain/search/searchDetailNavigation";
import { buildRouteHash, normalizePageKey, parseRouteHash } from "./routeHash";
import { PAGE_LOADERS, preloadPage, scheduleIdlePagePreload } from "./pagePreload";
import { useAccessibleDialog } from "../ui/hooks/useAccessibleDialog";
import {
    clearCodexReturnRestorePending,
    isCodexReturnRestorePending,
    readCodexHandoffContext,
} from "../domain/codex/codexHandoff";

const LazyCloudBoundary = lazy(() => import("../cloud/CloudAccount").then((m) => ({ default: m.CloudBoundary })));
const SearchDetail = lazy(PAGE_LOADERS.search_detail);
const Shell = lazy(() => import("./layout/Shell"));
const Dashboard = lazy(PAGE_LOADERS.dashboard);
const AccountProfile = lazy(PAGE_LOADERS.account_profile);
const Mastery = lazy(PAGE_LOADERS.mastery);
const WorldState = lazy(PAGE_LOADERS.world_state);
const Codex = lazy(PAGE_LOADERS.codex);
const Inventory = lazy(PAGE_LOADERS.inventory);
const Arcanes = lazy(PAGE_LOADERS.arcanes);
const StarChart = lazy(PAGE_LOADERS.starchart);
const Prerequisites = lazy(PAGE_LOADERS.prereqs);
const Syndicates = lazy(PAGE_LOADERS.syndicates);
const Goals = lazy(PAGE_LOADERS.goals);
const Requirements = lazy(PAGE_LOADERS.requirements);
const Handbook = lazy(PAGE_LOADERS.handbook);
const Imports = lazy(PAGE_LOADERS.imports);
const Settings = lazy(PAGE_LOADERS.settings);
const Mods = lazy(PAGE_LOADERS.mods);
const Challenges = lazy(PAGE_LOADERS.challenges);
const Intrinsics = lazy(PAGE_LOADERS.intrinsics);
const RelicPlanner = lazy(PAGE_LOADERS.relic_planner);
const BuildPlanner = lazy(PAGE_LOADERS.build_planner);
const PortauSolver = lazy(PAGE_LOADERS.portau_solver);
const KomiSolver = lazy(PAGE_LOADERS.komi_solver);
const DevDashboardTrigger = import.meta.env.DEV
    ? lazy(() => import("../dev/DevDashboardTrigger"))
    : null;

const PAGE_COMPONENTS: Record<PageKey, React.ComponentType> = {
    dashboard: Dashboard,
    account_profile: AccountProfile,
    world_state: WorldState,
    search_detail: Dashboard,
    codex: Codex,
    inventory: Inventory,
    arcanes: Arcanes,
    starchart: StarChart,
    prereqs: Prerequisites,
    syndicates: Syndicates,
    goals: Goals,
    mastery: Mastery,
    requirements: Requirements,
    handbook: Handbook,
    imports: Imports,
    settings: Settings,
    diagnostics: () => <Settings initialTab="troubleshooting" />,
    mods: Mods,
    challenges: Challenges,
    intrinsics: Intrinsics,
    build_planner: BuildPlanner,
    portau_solver: PortauSolver,
    komi_solver: KomiSolver,

    relic_planner: RelicPlanner,
    relics: RelicPlanner,
};

function PageLoadingFallback() {
    return (
        <div className="flex min-h-[40vh] items-center justify-center px-6" aria-busy="true">
            <div role="status" className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-4 py-3 text-sm text-[color:var(--wf-text-muted)] shadow-[var(--wf-shadow-panel)]">
                Loading workspace...
            </div>
        </div>
    );
}

function useDevStartupValidation() {
    const [validationError, setValidationError] = useState<Error | null>(null);

    useEffect(() => {
        if (!import.meta.env.DEV) return;

        let active = true;
        void import("../domain/logic/startupValidation")
            .then(async (mod) => {
                if (!active) return;
                await mod.validateDataOrThrow();
            })
            .catch((error) => {
                if (!active) return;
                setValidationError(error instanceof Error ? error : new Error(String(error)));
            });

        return () => {
            active = false;
        };
    }, []);

    if (validationError) {
        throw validationError;
    }
}

function useSearchDetailState() {
    const [stack, setStack] = useState<SearchDetailRef[]>(() => {
        const initial = parseSearchDetailHash(window.location.hash);
        return readSearchDetailTrail(window.location.hash, window.history.state) ?? (initial ? [initial] : []);
    });
    const detailRef = stack.at(-1) ?? null;

    useEffect(() => {
        function syncFromHistory() {
            const hash = window.location.hash;
            const ref = parseSearchDetailHash(hash);
            const history = window.history.state;
            const savedTrail = readSearchDetailTrail(hash, history);
            setStack(previous => {
                const trail = syncSearchDetailStack(previous, hash, history);
                if (ref && !savedTrail) {
                    const baseState = history && typeof history === "object" ? history as Record<string, unknown> : {};
                    window.history.replaceState({ ...baseState, tennoHubDossierTrail: trail }, "");
                }
                return previous.length === trail.length && previous.every(
                    (entry, index) => searchDetailRefsEqual(entry, trail[index]!),
                ) ? previous : trail;
            });
        }

        syncFromHistory();
        window.addEventListener("hashchange", syncFromHistory);
        window.addEventListener("popstate", syncFromHistory);
        return () => {
            window.removeEventListener("hashchange", syncFromHistory);
            window.removeEventListener("popstate", syncFromHistory);
        };
    }, []);

    function closeDetail() {
        if (window.history.state?.tennoHubSearchDetail === true) {
            window.history.go(-stack.length);
            return;
        }
        // A copied/standalone link has no workspace entry behind its trail.
        // Use ONLY a history-bound contextual handoff (never stale sessionStorage), else default to Dashboard (DEV-005).
        const historyHandoff = readSearchDetailHandoffHash(window.history.state);
        const fallbackHash = resolveStandaloneCloseHash({
            historyHandoffHash: historyHandoff,
            defaultHash: buildRouteHash("dashboard"),
        });
        const parsedTarget = parseRouteHash(fallbackHash);
        const nextState = { tennoHubRoute: normalizePageKey(parsedTarget?.page ?? "dashboard") };
        window.history.pushState(nextState, "", `${window.location.pathname}${window.location.search}${fallbackHash}`);
        window.dispatchEvent(new PopStateEvent("popstate", { state: nextState }));
    }

    function navigateDetail(nextRef: SearchDetailRef) {
        if (searchDetailRefsEqual(detailRef, nextRef)) return;
        const next = appendSearchDetailRef(stack, nextRef);
        const url = `${window.location.pathname}${window.location.search}${buildSearchDetailHash(nextRef)}`;
        const baseState = window.history.state && typeof window.history.state === "object"
            ? window.history.state as Record<string, unknown>
            : {};
        if (!readSearchDetailTrail(window.location.hash, window.history.state)) {
            window.history.replaceState({ ...baseState, tennoHubDossierTrail: stack }, "");
        }
        window.history.pushState({ ...baseState, tennoHubDossierTrail: next }, "", url);
        setStack(next);
    }

    function goBack() {
        if (stack.length > 1) window.history.back();
    }

    function selectBreadcrumb(index: number) {
        if (index >= 0 && index < stack.length - 1) window.history.go(index + 1 - stack.length);
    }

    return {
        detailRef,
        breadcrumbs: stack,
        closeDetail,
        navigateDetail,
        canGoBack: stack.length > 1,
        goBack,
        selectBreadcrumb,
    };
}

function SearchDetailPanel(props: {
    detailRef: SearchDetailRef;
    breadcrumbs: SearchDetailRef[];
    onSelectBreadcrumb: (index: number) => void;
    onClose: () => void;
    onNavigate: (ref: SearchDetailRef) => void;
    canGoBack: boolean;
    onBack: () => void;
}) {
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const closeButtonRef = useRef<HTMLButtonElement | null>(null);
    const [isFullScreen, setIsFullScreen] = useState(false);

    useAccessibleDialog({
        isOpen: true,
        onClose: props.onClose,
        dialogRef,
        initialFocusRef: closeButtonRef,
    });

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const active = document.activeElement;
        if (!active || active === document.body || !dialog.contains(active)) {
            closeButtonRef.current?.focus({ preventScroll: true });
        }
    }, [props.detailRef.kind, props.detailRef.id]);

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4 lg:p-6">
            <div
                className="wf-modal-backdrop absolute inset-0 cursor-pointer sm:backdrop-blur-[3px]"
                aria-hidden="true"
                onClick={props.onClose}
            />
            <section
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="search-detail-title"
                tabIndex={-1}
                onKeyDown={(event) => {
                    if (!event.defaultPrevented && event.altKey && event.key === "ArrowLeft" && props.canGoBack) {
                        event.preventDefault();
                        props.onBack();
                    }
                }}
                className={[
                    "wf-dossier-workbench relative z-10 flex w-full flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] sm:shadow-[var(--wf-shadow-overlay)]",
                    isFullScreen
                        ? "h-[96dvh] max-w-[98vw]"
                        : "h-[92dvh] max-w-[1140px] sm:h-[88dvh]",
                ].join(" ")}
            >
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 sm:px-5">
                    <div className="flex min-w-0 items-center gap-2">
                        {props.canGoBack ? (
                            <button
                                type="button"
                                onClick={props.onBack}
                                aria-label="Go back to previous item"
                                className="inline-flex min-h-11 items-center gap-1.5 px-2 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-[color:var(--wf-focus-ring)]"
                            >
                                <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="m15 18-6-6 6-6" />
                                </svg>
                                <span>Back</span>
                            </button>
                        ) : null}
                        <span className="truncate text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-muted)]">
                            Codex Dossier
                        </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setIsFullScreen((value) => !value)}
                            aria-label={isFullScreen ? "Compact modal size" : "Expand modal to full screen"}
                            className="inline-flex min-h-11 items-center px-2 text-xs font-medium text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-[color:var(--wf-focus-ring)]"
                        >
                            <span>{isFullScreen ? "Compact" : "Expand"}</span>
                        </button>
                        <button
                            type="button"
                            ref={closeButtonRef}
                            onClick={props.onClose}
                            aria-label="Close catalog inspector"
                            className="inline-flex min-h-11 items-center px-2 text-xs font-semibold text-[color:var(--wf-text-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-[color:var(--wf-focus-ring)]"
                        >
                            Close
                        </button>
                    </div>
                </div>
                <div className="min-h-0 flex-1 overflow-hidden">
                    <ErrorBoundary key={`${props.detailRef.kind}:${props.detailRef.id}`} fallback={<div className="p-4">
                        <h1 id="search-detail-title" className="font-semibold">Codex Dossier</h1>
                        <p role="alert">The dossier could not be loaded. Close it or reload the page.</p>
                    </div>}>
                    <Suspense fallback={<PageLoadingFallback />}>
                        <SearchDetail
                            detailRef={props.detailRef}
                            breadcrumbs={props.breadcrumbs}
                            onSelectBreadcrumb={props.onSelectBreadcrumb}
                            onClose={props.onClose}
                            onNavigate={props.onNavigate}
                            canGoBack={props.canGoBack}
                            onBack={props.onBack}
                            mode="panel"
                        />
                    </Suspense>
                    </ErrorBoundary>
                </div>
            </section>
        </div>
    );
}

function useRouteHashSync(activePage: PageKey, setActivePage: (page: PageKey) => void) {
    const initializedRef = useRef(false);
    const activePageRef = useRef(activePage);

    useEffect(() => {
        activePageRef.current = activePage;
    }, [activePage]);

    // 1. Hydrate from incoming hash URL on mount + keep store synced on Back/Forward
    useEffect(() => {
        function applyHashToStore() {
            if (parseSearchDetailHash(window.location.hash)) return;
            const parsed = parseRouteHash(window.location.hash);
            if (!parsed) return;
            if (normalizePageKey(activePageRef.current) !== parsed.page) {
                startTransition(() => {
                    setActivePage(parsed.page);
                });
            }
        }

        applyHashToStore();
        window.addEventListener("hashchange", applyHashToStore);
        window.addEventListener("popstate", applyHashToStore);
        return () => {
            window.removeEventListener("hashchange", applyHashToStore);
            window.removeEventListener("popstate", applyHashToStore);
        };
    }, [setActivePage]);

    // 2. Push/replace hash URL when activePage changes in Zustand
    useEffect(() => {
        const normalized = normalizePageKey(activePage);
        if (parseSearchDetailHash(window.location.hash)) {
            initializedRef.current = true;
            return;
        }
        const parsed = parseRouteHash(window.location.hash);
        if (parsed && parsed.page === normalized) {
            initializedRef.current = true;
            return;
        }
        // On initial mount with an incoming valid hash route, wait for mount hydration above
        if (!initializedRef.current && parsed) {
            initializedRef.current = true;
            return;
        }
        let targetRouteHash = buildRouteHash(normalized);
        if (normalized === "codex" && isCodexReturnRestorePending()) {
            clearCodexReturnRestorePending();
            const savedCodexHash = readCodexHandoffContext()?.codexHash;
            if (savedCodexHash && savedCodexHash.startsWith("#/codex")) {
                targetRouteHash = savedCodexHash;
            }
        }
        const nextUrl = `${window.location.pathname}${window.location.search}${targetRouteHash}`;
        if (!initializedRef.current) {
            initializedRef.current = true;
            window.history.replaceState({ tennoHubRoute: normalized }, "", nextUrl);
        } else {
            window.history.pushState({ tennoHubRoute: normalized }, "", nextUrl);
        }
    }, [activePage]);
}

const setActivePageBridge = (page: PageKey) => dispatchTrackerAction((s) => s.setActivePage(page));

// History updates for the dialog shouldn't reconcile the mounted workspace underneath it.
const WorkspacePage = React.memo(function WorkspacePage({ activePage }: { activePage: PageKey }) {
    const ActivePage = PAGE_COMPONENTS[activePage] ?? Dashboard;
    return <Suspense fallback={<PageLoadingFallback />}>
        <Shell>
            <Suspense fallback={<PageLoadingFallback />}>
                <ErrorBoundary key={activePage} page={activePage}>
                    <ActivePage />
                </ErrorBoundary>
            </Suspense>
        </Shell>
    </Suspense>;
});

function AppWorkspace() {
    useDevStartupValidation();
    const activePage = useTrackerUserState((state) => state.ui.activePage);
    const setActivePage = setActivePageBridge;
    useRouteHashSync(activePage, setActivePage);
    const {
        detailRef: searchDetailRef,
        breadcrumbs: searchDetailBreadcrumbs,
        closeDetail: closeSearchDetail,
        navigateDetail: navigateSearchDetail,
        canGoBack: canGoBackSearchDetail,
        goBack: goBackSearchDetail,
        selectBreadcrumb: selectSearchDetailBreadcrumb,
    } = useSearchDetailState();
    const [workspaceMounted, setWorkspaceMounted] = useState(() => !searchDetailRef);
    if (!searchDetailRef && !workspaceMounted) {
        setWorkspaceMounted(true);
    }

    useEffect(() => {
        if (!workspaceMounted) return;
        void ensureTrackerStoreLoaded();
        if (searchDetailRef) return;
        scheduleIdlePagePreload();
    }, [workspaceMounted, searchDetailRef]);

    useEffect(() => {
        // Warm the lazy SearchDetail chunk on hover/focus of any #search-detail link (PERF-003).
        const maybePreload = (event: Event) => {
            const target = event.target instanceof Element ? event.target.closest('a[href^="#search-detail"]') : null;
            if (target) preloadPage("search_detail");
        };
        document.addEventListener("pointerenter", maybePreload, true);
        document.addEventListener("focusin", maybePreload, true);
        return () => {
            document.removeEventListener("pointerenter", maybePreload, true);
            document.removeEventListener("focusin", maybePreload, true);
        };
    }, []);

    return (
        <div className="wf-app-root min-h-screen bg-[color:var(--wf-bg-app)] text-[color:var(--wf-text)]">
            {workspaceMounted ? (
                <div
                    inert={Boolean(searchDetailRef)}
                    aria-hidden={Boolean(searchDetailRef) || undefined}
                >
                    <WorkspacePage activePage={activePage} />
                </div>
            ) : null}
            {searchDetailRef ? (
                <SearchDetailPanel
                    detailRef={searchDetailRef}
                    breadcrumbs={searchDetailBreadcrumbs}
                    onSelectBreadcrumb={selectSearchDetailBreadcrumb}
                    onClose={closeSearchDetail}
                    onNavigate={navigateSearchDetail}
                    canGoBack={canGoBackSearchDetail}
                    onBack={goBackSearchDetail}
                />
            ) : null}
            {import.meta.env.DEV && DevDashboardTrigger ? (
                <Suspense fallback={null}>
                    <DevDashboardTrigger />
                </Suspense>
            ) : null}
        </div>
    );
}


function useActiveScopeKey(): string {
    return useSyncExternalStore(
        subscribeStorageScope,
        () => getStorageScope() ?? "guest",
        () => "guest",
    );
}

export default function App() {
    const scopeKey = useActiveScopeKey();
    return (
        <>
            <AppWorkspace key={scopeKey} />
            {cloudConfigured ? (
                <Suspense fallback={null}>
                    <LazyCloudBoundary>{null}</LazyCloudBoundary>
                </Suspense>
            ) : null}
        </>
    );
}
