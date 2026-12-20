// ===== FILE: src/app/App.tsx =====
import React, { Suspense, lazy, useEffect, useRef, useState } from "react";
import Shell from "./layout/Shell";
import ErrorBoundary from "./ErrorBoundary";
import { useTrackerStore } from "../store/store";
import { CloudBoundary } from "../cloud/CloudAccount";
import type { PageKey } from "../domain/models/userState";
import { buildSearchDetailHash, parseSearchDetailHash, type SearchDetailRef } from "../domain/search/searchDetailHash";
import { appendSearchDetailRef, searchDetailRefsEqual, syncSearchDetailStack } from "../domain/search/searchDetailNavigation";
import { buildRouteHash, normalizePageKey, parseRouteHash } from "./routeHash";

const Dashboard = lazy(() => import("../pages/Dashboard"));
const AccountProfile = lazy(() => import("../pages/AccountProfile"));
const Mastery = lazy(() => import("../pages/Mastery"));
const WorldState = lazy(() => import("../pages/WorldState"));
const SearchDetail = lazy(() => import("../pages/SearchDetail"));
const Inventory = lazy(() => import("../pages/Inventory"));
const Arcanes = lazy(() => import("../pages/Arcanes"));
const StarChart = lazy(() => import("../pages/StarChart"));
const Prerequisites = lazy(() => import("../pages/Prerequisites"));
const Syndicates = lazy(() => import("../pages/Syndicates"));
const Goals = lazy(() => import("../pages/Goals"));
const Requirements = lazy(() => import("../pages/Requirements"));
const Handbook = lazy(() => import("../pages/Handbook"));
const Imports = lazy(() => import("../pages/Imports"));
const Settings = lazy(() => import("../pages/Settings"));
const Mods = lazy(() => import("../pages/Mods"));
const Challenges = lazy(() => import("../pages/Challenges"));
const Intrinsics = lazy(() => import("../pages/Intrinsics"));
const RelicPlanner = lazy(() => import("../pages/Relics"));
const BuildPlanner = lazy(() => import("../pages/BuildPlanner"));
const PortauSolver = lazy(() => import("../pages/tools/PortauSolver"));
const KomiSolver = lazy(() => import("../pages/tools/KomiSolver"));


const PAGE_COMPONENTS: Record<PageKey, React.ComponentType> = {
    dashboard: Dashboard,
    account_profile: AccountProfile,
    world_state: WorldState,
    search_detail: Dashboard,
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

function useSearchDetailState(activePage: PageKey) {
    const [stack, setStack] = useState<SearchDetailRef[]>(() => {
        const initial = parseSearchDetailHash(window.location.hash);
        return initial ? [initial] : [];
    });
    const detailRef = stack[stack.length - 1] ?? null;

    useEffect(() => {
        function syncFromHash() {
            setStack((current) => syncSearchDetailStack(current, window.location.hash));
        }

        window.addEventListener("hashchange", syncFromHash);
        window.addEventListener("popstate", syncFromHash);
        return () => {
            window.removeEventListener("hashchange", syncFromHash);
            window.removeEventListener("popstate", syncFromHash);
        };
    }, []);

    function closeDetail() {
        const historyState = window.history.state as { tennoHubSearchDetail?: boolean } | null;
        if (historyState?.tennoHubSearchDetail) {
            window.history.go(-Math.max(stack.length, 1));
        } else {
            const fallbackHash = buildRouteHash(activePage);
            window.history.replaceState(
                { tennoHubRoute: normalizePageKey(activePage) },
                "",
                `${window.location.pathname}${window.location.search}${fallbackHash}`,
            );
        }
        setStack([]);
    }

    function navigateDetail(nextRef: SearchDetailRef, options?: { reset?: boolean }) {
        if (searchDetailRefsEqual(stack[stack.length - 1] ?? null, nextRef)) return;
        const state = window.history.state && typeof window.history.state === "object"
            ? window.history.state as Record<string, unknown>
            : {};
        const ownsHistoryEntry = state.tennoHubSearchDetail === true;
        const nextState = ownsHistoryEntry ? { ...state, tennoHubSearchDetail: true } : state;
        const nextUrl = `${window.location.pathname}${window.location.search}${buildSearchDetailHash(nextRef)}`;

        // A direct-linked inspector keeps its existing history entry. Once the user
        // opened the inspector in-app, nested entity changes become normal Back steps.
        if (!options?.reset && ownsHistoryEntry) window.history.pushState(nextState, "", nextUrl);
        else window.history.replaceState(nextState, "", nextUrl);

        setStack((current) => appendSearchDetailRef(current, nextRef, options?.reset));
    }

    function goBack() {
        if (stack.length <= 1) return;
        const historyState = window.history.state as { tennoHubSearchDetail?: boolean } | null;
        if (historyState?.tennoHubSearchDetail) {
            window.history.back();
            return;
        }
        const previous = stack[stack.length - 2];
        if (!previous) return;
        window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}${buildSearchDetailHash(previous)}`);
        setStack((current) => current.slice(0, -1));
    }

    function selectBreadcrumb(index: number) {
        if (index < 0 || index >= stack.length - 1) return;
        const targetRef = stack[index];
        if (!targetRef) return;
        const stepsBack = stack.length - 1 - index;
        const historyState = window.history.state as { tennoHubSearchDetail?: boolean } | null;
        if (historyState?.tennoHubSearchDetail && stepsBack > 0) {
            window.history.go(-stepsBack);
            setStack((current) => current.slice(0, index + 1));
            return;
        }
        window.history.replaceState(
            window.history.state,
            "",
            `${window.location.pathname}${window.location.search}${buildSearchDetailHash(targetRef)}`,
        );
        setStack((current) => current.slice(0, index + 1));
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
    const onCloseRef = useRef(props.onClose);
    const onBackRef = useRef(props.onBack);
    const canGoBackRef = useRef(props.canGoBack);
    const [isFullScreen, setIsFullScreen] = useState(false);

    useEffect(() => {
        onCloseRef.current = props.onClose;
        onBackRef.current = props.onBack;
        canGoBackRef.current = props.canGoBack;
    }, [props.onClose, props.onBack, props.canGoBack]);

    useEffect(() => {
        const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        closeButtonRef.current?.focus();

        function onKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                event.preventDefault();
                onCloseRef.current();
                return;
            }
            if (event.altKey && event.key === "ArrowLeft" && canGoBackRef.current) {
                event.preventDefault();
                onBackRef.current();
                return;
            }
            if (event.key !== "Tab" || !dialogRef.current) return;
            const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
                'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            ));
            if (focusable.length === 0) {
                event.preventDefault();
                dialogRef.current.focus();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
            }
        }

        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("keydown", onKeyDown);
            previouslyFocused?.focus();
        };
    }, []);

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4 lg:p-6">
            <div
                className="wf-modal-backdrop absolute inset-0 cursor-pointer backdrop-blur-[3px]"
                aria-hidden="true"
                onClick={props.onClose}
            />
            <section
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="search-detail-title"
                tabIndex={-1}
                className={[
                    "relative z-10 flex w-full flex-col overflow-hidden rounded-2xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-2xl transition-all duration-150",
                    isFullScreen
                        ? "h-[96dvh] max-w-[98vw]"
                        : "h-[92dvh] max-w-[1140px] sm:h-[88dvh]",
                ].join(" ")}
            >
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-3 py-2 sm:px-5">
                    <div className="flex min-w-0 items-center gap-2">
                        {props.canGoBack ? (
                            <button
                                type="button"
                                onClick={props.onBack}
                                aria-label="Go back to previous item"
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[34px]"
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
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[34px]"
                        >
                            <span>{isFullScreen ? "Compact" : "Expand"}</span>
                        </button>
                        <button
                            type="button"
                            ref={closeButtonRef}
                            onClick={props.onClose}
                            aria-label="Close catalog inspector"
                            className="inline-flex min-h-[40px] items-center rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] sm:min-h-[34px]"
                        >
                            Close
                        </button>
                    </div>
                </div>
                <div className="min-h-0 flex-1 overflow-hidden">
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
                setActivePage(parsed.page);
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
        const nextUrl = `${window.location.pathname}${window.location.search}${buildRouteHash(normalized)}`;
        if (!initializedRef.current) {
            initializedRef.current = true;
            window.history.replaceState({ tennoHubRoute: normalized }, "", nextUrl);
        } else {
            window.history.pushState({ tennoHubRoute: normalized }, "", nextUrl);
        }
    }, [activePage]);
}

function AppWorkspace() {
    useDevStartupValidation();
    const activePage = useTrackerStore((s) => s.state.ui.activePage);
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    useRouteHashSync(activePage, setActivePage);
    const {
        detailRef: searchDetailRef,
        breadcrumbs: searchDetailBreadcrumbs,
        closeDetail: closeSearchDetail,
        navigateDetail: navigateSearchDetail,
        canGoBack: canGoBackSearchDetail,
        goBack: goBackSearchDetail,
        selectBreadcrumb: selectSearchDetailBreadcrumb,
    } = useSearchDetailState(activePage);
    const ActivePage = PAGE_COMPONENTS[activePage] ?? Dashboard;

    return (
        <div className="wf-app-root min-h-screen bg-[color:var(--wf-bg-app)] text-[color:var(--wf-text)]">
            <Shell>
                <Suspense fallback={<PageLoadingFallback />}>
                    <ErrorBoundary key={activePage} page={activePage}>
                        <ActivePage />
                    </ErrorBoundary>
                </Suspense>
            </Shell>
            {searchDetailRef ? (
                <SearchDetailPanel
                    detailRef={searchDetailRef}
                    breadcrumbs={searchDetailBreadcrumbs}
                    onSelectBreadcrumb={selectSearchDetailBreadcrumb}
                    onClose={closeSearchDetail}
                    onNavigate={(ref) => navigateSearchDetail(ref)}
                    canGoBack={canGoBackSearchDetail}
                    onBack={goBackSearchDetail}
                />
            ) : null}
        </div>
    );
}


export default function App() {
    return <CloudBoundary><AppWorkspace /></CloudBoundary>;
}
