import { startTransition, useRef, useState } from "react";
import type { PageKey } from "../../domain/models/userState";
import { getRouteByKey } from "../routes";
import { NavRouteIcon, TOP_NAV_GROUPS } from "./TopNavMenus";
import { setAppTheme, useAppTheme } from "../../lib/settingsPreferences";
import { preloadPage } from "../pagePreload";
import { useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";

const MORE_SECONDARY_PAGES: Partial<Record<PageKey, true>> = {
    mastery: true,
    prereqs: true,
    syndicates: true,
    intrinsics: true,
    challenges: true,
    account_profile: true,
    portau_solver: true,
    komi_solver: true,
    imports: true,
    settings: true,
    diagnostics: true,
};

export default function MobileBottomNav({
    activePage,
    onSelectPage,
}: {
    activePage: PageKey;
    onSelectPage: (page: PageKey) => void;
}) {
    const [moreOpen, setMoreOpen] = useState(false);
    const sheetDialogRef = useRef<HTMLDivElement | null>(null);
    const closeButtonRef = useRef<HTMLButtonElement | null>(null);
    const theme = useAppTheme();
    const isDark = theme === "dark";

    useAccessibleDialog({
        isOpen: moreOpen,
        onClose: () => setMoreOpen(false),
        dialogRef: sheetDialogRef,
        initialFocusRef: closeButtonRef,
    });

    const todayActive = activePage === "dashboard" || activePage === "world_state";
    const codexActive = activePage === "codex" || activePage === "inventory" || activePage === "mods" || activePage === "arcanes";
    const farmActive =
        activePage === "requirements" ||
        activePage === "relic_planner" ||
        activePage === "relics" ||
        activePage === "goals" ||
        activePage === "build_planner";
    const starChartActive = activePage === "starchart";
    const morePageActive = Boolean(MORE_SECONDARY_PAGES[activePage]);
    const moreActive = moreOpen || morePageActive;

    function navigate(page: PageKey) {
        preloadPage(page);
        setMoreOpen(false);
        startTransition(() => {
            onSelectPage(page);
        });
    }

    return (
        <>
            <nav
                aria-label="Mobile navigation"
                className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
            >
                <div className="grid grid-cols-5">
                    <button
                        type="button"
                        onClick={() => navigate("dashboard")}
                        aria-current={todayActive ? "page" : undefined}
                        className={[
                            "flex h-14 min-h-11 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)]",
                            todayActive
                                ? "text-[color:var(--wf-accent-text)]"
                                : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                        ].join(" ")}
                    >
                        <NavRouteIcon pageKey="dashboard" className="h-5 w-5" />
                        <span>Today</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => navigate("codex")}
                        aria-current={codexActive ? "page" : undefined}
                        className={[
                            "flex h-14 min-h-11 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)]",
                            codexActive
                                ? "text-[color:var(--wf-accent-text)]"
                                : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                        ].join(" ")}
                    >
                        <NavRouteIcon pageKey="codex" className="h-5 w-5" />
                        <span>Codex</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => navigate("requirements")}
                        aria-current={farmActive ? "page" : undefined}
                        className={[
                            "flex h-14 min-h-11 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)]",
                            farmActive
                                ? "text-[color:var(--wf-accent-text)]"
                                : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                        ].join(" ")}
                    >
                        <NavRouteIcon pageKey="requirements" className="h-5 w-5" />
                        <span>Farm</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => navigate("starchart")}
                        aria-current={starChartActive ? "page" : undefined}
                        className={[
                            "flex h-14 min-h-11 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)]",
                            starChartActive
                                ? "text-[color:var(--wf-accent-text)]"
                                : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                        ].join(" ")}
                    >
                        <NavRouteIcon pageKey="starchart" className="h-5 w-5" />
                        <span>Star Chart</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setMoreOpen((v) => !v)}
                        aria-current={morePageActive ? "page" : undefined}
                        aria-expanded={moreOpen}
                        aria-haspopup="dialog"
                        className={[
                            "flex h-14 min-h-11 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--wf-focus-ring)]",
                            moreActive
                                ? "text-[color:var(--wf-accent-text)]"
                                : "text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]",
                        ].join(" ")}
                    >
                        <svg
                            className="h-5 w-5"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <circle cx="5" cy="12" r="1.5" fill="currentColor" />
                            <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                            <circle cx="19" cy="12" r="1.5" fill="currentColor" />
                        </svg>
                        <span>More</span>
                    </button>
                </div>
            </nav>

            {moreOpen && (
                <div className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end">
                    <div
                        className="wf-modal-backdrop fixed inset-0"
                        aria-hidden="true"
                        onClick={() => setMoreOpen(false)}
                    />

                    <div
                        ref={sheetDialogRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="mobile-more-sheet-title"
                        tabIndex={-1}
                        className="relative z-10 flex max-h-[88dvh] flex-col rounded-t-2xl border-t border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-dialog)] shadow-2xl pb-[env(safe-area-inset-bottom)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        <div className="flex items-center justify-between border-b border-[color:var(--wf-border-subtle)] px-4 py-3">
                            <h2 id="mobile-more-sheet-title" className="text-sm font-semibold text-[color:var(--wf-text-strong)]">All Pages</h2>
                            <button
                                ref={closeButtonRef}
                                type="button"
                                onClick={() => setMoreOpen(false)}
                                aria-label="Close navigation menu"
                                className="flex h-11 w-11 min-h-11 min-w-11 items-center justify-center rounded-lg text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                            >
                                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M18 6 6 18M6 6l12 12" />
                                </svg>
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-5">
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    onClick={() => setAppTheme(isDark ? "light" : "dark")}
                                    className="flex min-h-11 items-center gap-2.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-left text-xs font-medium text-[color:var(--wf-text)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    {isDark ? (
                                        <svg className="h-4 w-4 shrink-0 text-[color:var(--wf-accent-text)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                            <circle cx="12" cy="12" r="4" />
                                            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                                        </svg>
                                    ) : (
                                        <svg className="h-4 w-4 shrink-0 text-[color:var(--wf-accent-text)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                                        </svg>
                                    )}
                                    <span>{isDark ? "Light Mode" : "Dark Mode"}</span>
                                </button>

                                <a
                                    href="https://ko-fi.com/appl3tree"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => setMoreOpen(false)}
                                    className="flex min-h-11 items-center gap-2.5 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-left text-xs font-medium text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
                                        <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
                                        <line x1="6" y1="1" x2="6" y2="4" />
                                        <line x1="10" y1="1" x2="10" y2="4" />
                                        <line x1="14" y1="1" x2="14" y2="4" />
                                    </svg>
                                    <span>Support on Ko-fi</span>
                                </a>
                            </div>

                            {TOP_NAV_GROUPS.map((group) => (
                                <div key={group.key}>
                                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--wf-text-dim)]">
                                        {group.label}
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        {group.pageKeys.map((key) => {
                                            const route = getRouteByKey(key);
                                            const isCurrent = route.key === activePage;
                                            return (
                                                <button
                                                    key={route.key}
                                                    type="button"
                                                    onClick={() => navigate(route.key)}
                                                    aria-current={isCurrent ? "page" : undefined}
                                                    className={[
                                                        "flex min-h-12 items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                        isCurrent
                                                            ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                            : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-text)] hover:bg-[color:var(--wf-hover)]",
                                                    ].join(" ")}
                                                >
                                                    <span className="shrink-0 opacity-85">
                                                        <NavRouteIcon pageKey={route.key} className="h-4 w-4" />
                                                    </span>
                                                    <span className="min-w-0 flex-1 truncate text-xs font-medium">{route.label}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
