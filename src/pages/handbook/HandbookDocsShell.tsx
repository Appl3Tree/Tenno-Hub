import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { buildRouteHash, parseRouteHash } from "../../app/routeHash";
import type { PageKey } from "../../domain/models/userState";
import GuidedTrackPanel from "../../components/GuidedTrackPanel";
import { useFarmingPlannerPreferences } from "../../lib/farmingPlannerPreferences";
import { useTrackerStore } from "../../store/store";
import { hasOpenAccessibleDialogs, useAccessibleDialog } from "../../ui/hooks/useAccessibleDialog";
import { SpoilerBadge } from "./SpoilerVeil";
import {
    HANDBOOK_ARTICLES,
    getHandbookArticleById,
    searchHandbook,
} from "./handbookDeepGuides";
import {
    HANDBOOK_TRACKS,
    getHandbookReturnPage,
    isValidHandbookReturnPage,
    saveHandbookReturnPage,
    type HandbookSearchResult,
} from "./handbookTypes";

function HighlightSnippet({ text, query }: { text: string; query: string }) {
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2) return <>{text}</>;
    const lowerText = text.toLowerCase();
    const lowerQuery = cleanQuery.toLowerCase();
    const matchIndex = lowerText.indexOf(lowerQuery);
    if (matchIndex === -1) return <>{text}</>;

    const before = text.slice(0, matchIndex);
    const match = text.slice(matchIndex, matchIndex + cleanQuery.length);
    const after = text.slice(matchIndex + cleanQuery.length);
    return (
        <>
            {before}
            <mark className="rounded bg-[color:var(--wf-selection)] px-0.5 font-semibold text-[color:var(--wf-selection-text)]">
                {match}
            </mark>
            {after}
        </>
    );
}

const HANDBOOK_READING_POS_KEY = "tenno_handbook_reading_pos_v1";
const SCROLL_SAVE_DEBOUNCE_MS = 200;
const DEFAULT_VISIBLE_SEARCH_RESULTS = 24;

const SEARCH_KIND_LABEL: Record<HandbookSearchResult["kind"], string> = {
    article: "Guide",
    myth: "Myth",
    faq: "FAQ",
};

interface HandbookReadingPosition {
    articleId: string;
    scrollTop: number;
}

function readSavedReadingPosition(): HandbookReadingPosition | null {
    try {
        if (typeof sessionStorage === "undefined") return null;
        const raw = sessionStorage.getItem(HANDBOOK_READING_POS_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<HandbookReadingPosition> | null;
        if (
            !parsed ||
            typeof parsed.articleId !== "string" ||
            parsed.articleId.length === 0 ||
            typeof parsed.scrollTop !== "number" ||
            !Number.isFinite(parsed.scrollTop) ||
            parsed.scrollTop < 0
        ) {
            return null;
        }
        return { articleId: parsed.articleId, scrollTop: parsed.scrollTop };
    } catch {
        return null;
    }
}

let pendingScrollSaveTimer: ReturnType<typeof setTimeout> | null = null;

function cancelPendingScrollSave(): void {
    if (pendingScrollSaveTimer !== null) {
        clearTimeout(pendingScrollSaveTimer);
        pendingScrollSaveTimer = null;
    }
}

function writeSavedReadingPosition(articleId: string, scrollTop: number): void {
    cancelPendingScrollSave();
    try {
        if (typeof sessionStorage === "undefined") return;
        const safeScrollTop = Number.isFinite(scrollTop) && scrollTop > 0 ? Math.round(scrollTop) : 0;
        sessionStorage.setItem(
            HANDBOOK_READING_POS_KEY,
            JSON.stringify({ articleId, scrollTop: safeScrollTop }),
        );
    } catch {
        return;
    }
}

function scheduleSavedReadingPosition(articleId: string, scrollTop: number): void {
    cancelPendingScrollSave();
    pendingScrollSaveTimer = setTimeout(() => {
        pendingScrollSaveTimer = null;
        writeSavedReadingPosition(articleId, scrollTop);
    }, SCROLL_SAVE_DEBOUNCE_MS);
}

function readHandbookHashParams(): { articleId: string | null; fromPage: PageKey | null } {
    if (typeof window === "undefined") return { articleId: null, fromPage: null };
    const parsed = parseRouteHash(window.location.hash);
    if (!parsed || parsed.page !== "handbook") return { articleId: null, fromPage: null };
    const rawArticle = parsed.params.get("article")?.trim() ?? "";
    const rawFrom = parsed.params.get("from")?.trim() ?? "";
    return {
        articleId: rawArticle ? getHandbookArticleById(rawArticle).id : null,
        fromPage: isValidHandbookReturnPage(rawFrom) ? rawFrom : null,
    };
}

function syncHandbookArticleHash(articleId: string): void {
    if (typeof window === "undefined") return;
    try {
        const parsed = parseRouteHash(window.location.hash);
        if (parsed && parsed.page !== "handbook") return;
        const nextHash = buildRouteHash("handbook", { article: articleId });
        if (window.location.hash !== nextHash) {
            window.history.replaceState(
                window.history.state,
                "",
                `${window.location.pathname}${window.location.search}${nextHash}`,
            );
        }
    } catch {
        // Ignore history errors in restricted contexts.
    }
}

export default function HandbookDocsShell({ initialArticleId = "quick-start-faq" }: { initialArticleId?: string }) {
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const { spoilerProtection } = useFarmingPlannerPreferences();
    const [initialPosition] = useState<{ articleId: string; scrollTop: number | null }>(() => {
        const hashParams = readHandbookHashParams();
        if (hashParams.fromPage) {
            saveHandbookReturnPage(hashParams.fromPage);
        }
        if (hashParams.articleId) {
            return { articleId: hashParams.articleId, scrollTop: null };
        }
        const saved = readSavedReadingPosition();
        if (saved && (initialArticleId === "quick-start-faq" || saved.articleId === initialArticleId)) {
            return { articleId: getHandbookArticleById(saved.articleId).id, scrollTop: saved.scrollTop };
        }
        return { articleId: getHandbookArticleById(initialArticleId).id, scrollTop: null };
    });
    const [activeArticleId, setActiveArticleId] = useState<string>(initialPosition.articleId);
    const [searchQuery, setSearchQuery] = useState("");
    const [showAllSearchResults, setShowAllSearchResults] = useState(false);
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
    const [pendingAnchorId, setPendingAnchorId] = useState<string | null>(null);
    const centerScrollRef = useRef<HTMLDivElement | null>(null);
    const mobileDrawerRef = useRef<HTMLDivElement | null>(null);
    const mobileDrawerCloseRef = useRef<HTMLButtonElement | null>(null);
    const pendingRestoreScrollRef = useRef<number | null>(initialPosition.scrollTop);
    const lastScrollTopRef = useRef<number>(initialPosition.scrollTop ?? 0);
    const activeArticleIdRef = useRef<string>(activeArticleId);
    const mobileDrawerId = useId();
    const mobileDrawerTitleId = useId();

    const activeArticle = useMemo(() => getHandbookArticleById(activeArticleId), [activeArticleId]);
    const activeIndex = useMemo(
        () => HANDBOOK_ARTICLES.findIndex((a) => a.id === activeArticle.id),
        [activeArticle.id],
    );
    const prevArticle = activeIndex > 0 ? HANDBOOK_ARTICLES[activeIndex - 1] : null;
    const nextArticle = activeIndex >= 0 && activeIndex < HANDBOOK_ARTICLES.length - 1 ? HANDBOOK_ARTICLES[activeIndex + 1] : null;

    const searchResults = useMemo(() => searchHandbook(searchQuery), [searchQuery]);
    const visibleSearchResults = showAllSearchResults
        ? searchResults
        : searchResults.slice(0, DEFAULT_VISIBLE_SEARCH_RESULTS);
    const isSearching = searchQuery.trim().length >= 2;

    useEffect(() => {
        activeArticleIdRef.current = activeArticle.id;
    }, [activeArticle.id]);

    useEffect(() => {
        function onHashChange() {
            const hashParams = readHandbookHashParams();
            if (hashParams.fromPage) {
                saveHandbookReturnPage(hashParams.fromPage);
            }
            if (hashParams.articleId && hashParams.articleId !== activeArticleIdRef.current) {
                writeSavedReadingPosition(hashParams.articleId, 0);
                setActiveArticleId(hashParams.articleId);
                setPendingAnchorId(null);
            }
        }
        window.addEventListener("hashchange", onHashChange);
        return () => window.removeEventListener("hashchange", onHashChange);
    }, []);

    useEffect(() => {
        const scrollEl = centerScrollRef.current;
        if (!pendingAnchorId) {
            const restoreTop = pendingRestoreScrollRef.current;
            if (restoreTop !== null) {
                pendingRestoreScrollRef.current = null;
                lastScrollTopRef.current = restoreTop;
                if (scrollEl) {
                    scrollEl.scrollTop = restoreTop;
                    const raf = window.requestAnimationFrame(() => {
                        if (centerScrollRef.current) centerScrollRef.current.scrollTop = restoreTop;
                    });
                    return () => window.cancelAnimationFrame(raf);
                }
                return;
            }
            if (scrollEl) scrollEl.scrollTop = 0;
            lastScrollTopRef.current = 0;
            writeSavedReadingPosition(activeArticle.id, 0);
            return;
        }
        pendingRestoreScrollRef.current = null;
        const target = typeof document !== "undefined" ? document.getElementById(pendingAnchorId) : null;
        if (target) {
            if (target instanceof HTMLDetailsElement) {
                target.open = true;
            }
            target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }, [activeArticle.id, pendingAnchorId]);

    useEffect(() => {
        const flush = () => {
            writeSavedReadingPosition(activeArticleIdRef.current, lastScrollTopRef.current);
        };
        window.addEventListener("pagehide", flush);
        return () => {
            window.removeEventListener("pagehide", flush);
            flush();
        };
    }, []);

    const handleBackToApp = useCallback(() => {
        const currentTop = centerScrollRef.current ? centerScrollRef.current.scrollTop : lastScrollTopRef.current;
        lastScrollTopRef.current = currentTop;
        writeSavedReadingPosition(activeArticle.id, currentTop);
        setActivePage(getHandbookReturnPage("dashboard"));
    }, [activeArticle.id, setActivePage]);

    const handleCloseMobileDrawer = useCallback(() => {
        setMobileDrawerOpen(false);
    }, []);

    useAccessibleDialog({
        isOpen: mobileDrawerOpen,
        onClose: handleCloseMobileDrawer,
        dialogRef: mobileDrawerRef,
        initialFocusRef: mobileDrawerCloseRef,
    });

    useEffect(() => {
        if (mobileDrawerOpen) return;
        function onKeyDown(e: KeyboardEvent) {
            if (e.defaultPrevented) return;
            if (hasOpenAccessibleDialogs() || document.querySelector('[role="dialog"], #world-events-popover, #profile-popover')) {
                return;
            }
            if (e.key === "Escape" && searchQuery) {
                e.preventDefault();
                setSearchQuery("");
                setShowAllSearchResults(false);
                return;
            }
            const target = e.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
                return;
            }
            if (e.altKey && e.key === "ArrowLeft") {
                e.preventDefault();
                handleBackToApp();
            }
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [handleBackToApp, mobileDrawerOpen, searchQuery]);

    const handleSelectArticle = useCallback((articleId: string, anchorId?: string) => {
        const resolvedId = getHandbookArticleById(articleId).id;
        writeSavedReadingPosition(resolvedId, 0);
        syncHandbookArticleHash(resolvedId);
        setActiveArticleId(resolvedId);
        setPendingAnchorId(anchorId ?? null);
        setMobileDrawerOpen(false);
    }, []);

    function handleSelectSearchResult(result: HandbookSearchResult) {
        const resolvedId = getHandbookArticleById(result.articleId).id;
        lastScrollTopRef.current = 0;
        writeSavedReadingPosition(resolvedId, 0);
        syncHandbookArticleHash(resolvedId);
        setActiveArticleId(resolvedId);
        setPendingAnchorId(result.anchorId ?? null);
        setSearchQuery("");
        setShowAllSearchResults(false);
        setMobileDrawerOpen(false);
    }

    const handleNavigatePage = useCallback((page: PageKey) => {
        const scrollEl = typeof document !== "undefined" ? document.getElementById("handbook-center-scroll") : null;
        const currentTop = scrollEl ? scrollEl.scrollTop : (readSavedReadingPosition()?.scrollTop ?? 0);
        writeSavedReadingPosition(activeArticle.id, currentTop);
        setActivePage(page);
    }, [activeArticle.id, setActivePage]);

    function scrollToHeading(headingId: string) {
        const el = typeof document !== "undefined" ? document.getElementById(headingId) : null;
        if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }

    const sidebarContent = (
        <div className="flex h-full min-h-0 flex-col">
            <div className="shrink-0 space-y-3 border-b border-[color:var(--wf-border-subtle)] p-3.5">
                <button
                    type="button"
                    onClick={handleBackToApp}
                    className="inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                >
                    <span>← Back to App</span>
                    <span className="font-mono text-[11px] text-[color:var(--wf-text-dim)]">Alt+←</span>
                </button>

                <div className="relative">
                    <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => {
                            setSearchQuery(e.target.value);
                            setShowAllSearchResults(false);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === "Escape" && searchQuery) {
                                e.preventDefault();
                                e.stopPropagation();
                                setSearchQuery("");
                                setShowAllSearchResults(false);
                            }
                        }}
                        placeholder="Search guides, myths, FAQs…"
                        aria-label="Search Tenno's Handbook"
                        className="min-h-11 w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] py-2 pr-11 pl-3 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => {
                                setSearchQuery("");
                                setShowAllSearchResults(false);
                            }}
                            aria-label="Clear handbook search"
                            className="absolute top-1/2 right-1 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-xs text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text-strong)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            ✕
                        </button>
                    )}
                </div>
            </div>

            <nav aria-label="Handbook navigation" className="min-h-0 flex-1 overflow-y-auto p-3">
                {isSearching ? (
                    <div className="space-y-2">
                        <div className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                            {searchResults.length} {searchResults.length === 1 ? "Match" : "Matches"}
                        </div>
                        {searchResults.length === 0 ? (
                            <p className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-3 text-xs text-[color:var(--wf-text-muted)]">
                                No guides, myths, or FAQs matched &quot;{searchQuery.trim()}&quot;.
                            </p>
                        ) : (
                            <div className="space-y-1.5">
                                {visibleSearchResults.map((result) => {
                                    const redactSpoiler = spoilerProtection && Boolean(result.spoilerMilestone);
                                    return (
                                        <button
                                            key={result.id}
                                            type="button"
                                            onClick={() => handleSelectSearchResult(result)}
                                            className="min-h-11 w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2.5 text-left transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                                                <span className="rounded bg-[color:var(--wf-accent-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[color:var(--wf-accent-text)]">
                                                    {SEARCH_KIND_LABEL[result.kind]} · {result.categoryLabel}
                                                </span>
                                                {result.spoilerMilestone && <SpoilerBadge milestone={result.spoilerMilestone} compact />}
                                            </div>
                                            <div className="mt-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                                {redactSpoiler ? (
                                                    <span>Protected Guide Entry ({result.spoilerMilestone})</span>
                                                ) : (
                                                    <HighlightSnippet text={result.title} query={searchQuery} />
                                                )}
                                            </div>
                                            <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[color:var(--wf-text-muted)]">
                                                {redactSpoiler ? (
                                                    <span>Spoiler-protected handbook section. Open to reveal or disable Spoiler Protection in Settings.</span>
                                                ) : (
                                                    <HighlightSnippet text={result.snippet} query={searchQuery} />
                                                )}
                                            </div>
                                        </button>
                                    );
                                })}
                                {searchResults.length > DEFAULT_VISIBLE_SEARCH_RESULTS && (
                                    <button
                                        type="button"
                                        aria-expanded={showAllSearchResults}
                                        onClick={() => setShowAllSearchResults((prev) => !prev)}
                                        className="min-h-11 w-full rounded-xl border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                    >
                                        {showAllSearchResults
                                            ? "Show fewer matches"
                                            : `Show all ${searchResults.length} matches`}
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="space-y-5">
                        {HANDBOOK_TRACKS.map((track) => {
                            const trackArticles = HANDBOOK_ARTICLES.filter((a) => a.trackId === track.id);
                            return (
                                <div key={track.id}>
                                    <div className="mb-1.5 flex items-center justify-between px-2">
                                        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                            {track.label}
                                        </span>
                                        <span className="font-mono text-[11px] text-[color:var(--wf-text-dim)]">
                                            {trackArticles.length}
                                        </span>
                                    </div>
                                    <div className="space-y-1">
                                        {trackArticles.map((article) => {
                                            const active = article.id === activeArticle.id;
                                            return (
                                                <button
                                                    key={article.id}
                                                    type="button"
                                                    onClick={() => handleSelectArticle(article.id)}
                                                    aria-current={active ? "page" : undefined}
                                                    className={[
                                                        "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]",
                                                        active
                                                            ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] font-semibold text-[color:var(--wf-selection-text)]"
                                                            : "border-transparent text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-surface-soft)] hover:text-[color:var(--wf-text-strong)]",
                                                    ].join(" ")}
                                                >
                                                    <span className="min-w-0 flex-1 truncate">{article.title}</span>
                                                    {article.spoilerMilestone && (
                                                        <SpoilerBadge milestone={article.spoilerMilestone} compact />
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </nav>
        </div>
    );

    return (
        <div className="flex h-full min-h-0 flex-col bg-[color:var(--wf-bg-app)] text-[color:var(--wf-text)]">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-bg-navigation)] px-3 py-2 lg:hidden">
                <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(true)}
                    aria-expanded={mobileDrawerOpen}
                    aria-controls={mobileDrawerId}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    aria-label="Open Handbook chapters"
                >
                    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M4 6h16M4 12h16M4 18h16" />
                    </svg>
                    <span>Chapters</span>
                </button>
                <div className="min-w-0 flex-1 truncate text-center text-xs font-semibold text-[color:var(--wf-text-strong)]">
                    {activeArticle.title}
                </div>
                <button
                    type="button"
                    onClick={handleBackToApp}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                >
                    ← App
                </button>
            </div>

            <div className="relative flex min-h-0 flex-1 overflow-hidden">
                {mobileDrawerOpen && (
                    <>
                        <div
                            className="wf-modal-backdrop fixed inset-0 z-40 lg:hidden"
                            aria-hidden="true"
                            onClick={() => setMobileDrawerOpen(false)}
                        />
                        <div
                            id={mobileDrawerId}
                            ref={mobileDrawerRef}
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby={mobileDrawerTitleId}
                            tabIndex={-1}
                            className="wf-rail fixed inset-y-0 left-0 z-50 flex w-[280px] max-w-[85vw] flex-col border-r lg:hidden"
                        >
                            <div className="flex min-h-12 shrink-0 items-center justify-between border-b border-[color:var(--wf-border-subtle)] px-3.5">
                                <span
                                    id={mobileDrawerTitleId}
                                    className="text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-strong)]"
                                >
                                    Tenno&apos;s Handbook
                                </span>
                                <button
                                    ref={mobileDrawerCloseRef}
                                    type="button"
                                    onClick={() => setMobileDrawerOpen(false)}
                                    aria-label="Close Handbook chapters"
                                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    ✕
                                </button>
                            </div>
                            <div className="min-h-0 flex-1">{sidebarContent}</div>
                        </div>
                    </>
                )}

                <aside
                    aria-label="Handbook chapters and search"
                    className="wf-rail hidden w-[272px] shrink-0 border-r lg:flex lg:flex-col"
                >
                    {sidebarContent}
                </aside>

                <div
                    id="handbook-center-scroll"
                    ref={centerScrollRef}
                    onScroll={(event) => {
                        const nextTop = event.currentTarget.scrollTop;
                        lastScrollTopRef.current = nextTop;
                        scheduleSavedReadingPosition(activeArticle.id, nextTop);
                    }}
                    className="min-w-0 flex-1 overflow-y-auto"
                >
                    <article className="mx-auto w-full max-w-3xl px-5 py-6 sm:px-8 sm:py-8">
                        <header className="border-b border-[color:var(--wf-border-subtle)] pb-6">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-accent-primary)]">
                                    {activeArticle.eyebrow}
                                </span>
                                <span className="text-[color:var(--wf-text-dim)]">·</span>
                                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[11px] text-[color:var(--wf-text-muted)]">
                                    {activeArticle.readTimeMinutes} min read
                                </span>
                                <span className="rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2 py-0.5 text-[11px] font-mono text-[color:var(--wf-text-dim)]">
                                    Updated {activeArticle.lastUpdated}
                                </span>
                                {activeArticle.spoilerMilestone && (
                                    <SpoilerBadge milestone={activeArticle.spoilerMilestone} />
                                )}
                            </div>

                            <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-[color:var(--wf-text-strong)] sm:text-3xl">
                                {activeArticle.title}
                            </h1>
                            <p className="mt-2 text-sm leading-relaxed text-[color:var(--wf-text-muted)] sm:text-base">
                                {activeArticle.summary}
                            </p>

                            {activeArticle.toolLinks.length > 0 && (
                                <div className="mt-4 flex flex-wrap gap-2">
                                    {activeArticle.toolLinks.map((link) => (
                                        <button
                                            key={`${activeArticle.id}-${link.page}`}
                                            type="button"
                                            onClick={() => handleNavigatePage(link.page)}
                                            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] hover:text-[color:var(--wf-selection-text)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                        >
                                            {link.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </header>

                        <div className="mt-5">
                            <GuidedTrackPanel
                                variant="handbook"
                                onSelectHandbookArticle={handleSelectArticle}
                                onNavigatePage={handleNavigatePage}
                            />
                        </div>

                        <div className="mt-6 space-y-5">
                            {activeArticle.render({
                                onNavigatePage: handleNavigatePage,
                                onSelectArticle: handleSelectArticle,
                            })}
                        </div>

                        <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--wf-border-subtle)] pt-6">
                            {prevArticle ? (
                                <button
                                    type="button"
                                    onClick={() => handleSelectArticle(prevArticle.id)}
                                    className="min-h-11 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2 text-left transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                        ← Previous
                                    </div>
                                    <div className="mt-0.5 text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                        {prevArticle.title}
                                    </div>
                                </button>
                            ) : (
                                <span />
                            )}

                            {nextArticle && (
                                <button
                                    type="button"
                                    onClick={() => handleSelectArticle(nextArticle.id)}
                                    className="ml-auto min-h-11 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2 text-right transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                                >
                                    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                        Next →
                                    </div>
                                    <div className="mt-0.5 text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                        {nextArticle.title}
                                    </div>
                                </button>
                            )}
                        </footer>
                    </article>
                </div>

                {/* Desktop Right Column (220-240px sticky TOC + Related Tools) */}
                <aside
                    aria-label="On this page and related tools"
                    className="hidden w-[236px] shrink-0 flex-col gap-6 overflow-y-auto border-l border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-bg-navigation)]/40 px-4 py-6 xl:flex"
                >
                    {activeArticle.headings.length > 0 && (
                        <div>
                            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                On This Page
                            </div>
                            <ul className="space-y-1.5">
                                {activeArticle.headings.map((heading) => (
                                    <li key={heading.id}>
                                        <button
                                            type="button"
                                            onClick={() => scrollToHeading(heading.id)}
                                            className="w-full rounded-lg px-2 py-1 text-left text-xs leading-snug text-[color:var(--wf-text-muted)] transition-colors hover:bg-[color:var(--wf-surface-soft)] hover:text-[color:var(--wf-text-strong)]"
                                        >
                                            {heading.text}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {activeArticle.toolLinks.length > 0 && (
                        <div className="border-t border-[color:var(--wf-border-subtle)] pt-4">
                            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
                                Related Tenno-Hub Tools
                            </div>
                            <div className="space-y-2">
                                {activeArticle.toolLinks.map((link) => (
                                    <button
                                        key={`toc-${activeArticle.id}-${link.page}`}
                                        type="button"
                                        onClick={() => handleNavigatePage(link.page)}
                                        className="w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2.5 text-left transition-colors hover:border-[color:var(--wf-accent-border)] hover:bg-[color:var(--wf-selection)]"
                                    >
                                        <div className="text-xs font-semibold text-[color:var(--wf-accent-text)]">
                                            {link.label}
                                        </div>
                                        {link.description && (
                                            <div className="mt-0.5 text-[11px] leading-snug text-[color:var(--wf-text-muted)]">
                                                {link.description}
                                            </div>
                                        )}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </aside>
            </div>
        </div>
    );
}
