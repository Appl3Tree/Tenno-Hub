import { useEffect, useMemo, useRef, useState } from "react";
import type { PageKey } from "../../domain/models/userState";
import { useTrackerStore } from "../../store/store";
import { SpoilerBadge } from "./SpoilerVeil";
import {
    HANDBOOK_ARTICLES,
    getHandbookArticleById,
    searchHandbook,
} from "./handbookDeepGuides";
import {
    HANDBOOK_TRACKS,
    getHandbookReturnPage,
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

const SEARCH_KIND_LABEL: Record<HandbookSearchResult["kind"], string> = {
    article: "Guide",
    myth: "Myth",
    faq: "FAQ",
};

export default function HandbookDocsShell({ initialArticleId = "quick-start-faq" }: { initialArticleId?: string }) {
    const setActivePage = useTrackerStore((s) => s.setActivePage);
    const [activeArticleId, setActiveArticleId] = useState<string>(() => getHandbookArticleById(initialArticleId).id);
    const [searchQuery, setSearchQuery] = useState("");
    const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
    const [pendingAnchorId, setPendingAnchorId] = useState<string | null>(null);
    const centerScrollRef = useRef<HTMLDivElement | null>(null);

    const activeArticle = useMemo(() => getHandbookArticleById(activeArticleId), [activeArticleId]);
    const activeIndex = useMemo(
        () => HANDBOOK_ARTICLES.findIndex((a) => a.id === activeArticle.id),
        [activeArticle.id],
    );
    const prevArticle = activeIndex > 0 ? HANDBOOK_ARTICLES[activeIndex - 1] : null;
    const nextArticle = activeIndex >= 0 && activeIndex < HANDBOOK_ARTICLES.length - 1 ? HANDBOOK_ARTICLES[activeIndex + 1] : null;

    const searchResults = useMemo(() => searchHandbook(searchQuery), [searchQuery]);
    const isSearching = searchQuery.trim().length >= 2;

    useEffect(() => {
        if (!pendingAnchorId) {
            if (centerScrollRef.current) centerScrollRef.current.scrollTop = 0;
            return;
        }
        const target = typeof document !== "undefined" ? document.getElementById(pendingAnchorId) : null;
        if (target) {
            if (target instanceof HTMLDetailsElement) {
                target.open = true;
            }
            target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }, [activeArticle.id, pendingAnchorId]);

    function handleBackToApp() {
        setActivePage(getHandbookReturnPage("dashboard"));
    }

    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key !== "Escape" || e.defaultPrevented) return;
            const target = e.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
                return;
            }
            if (document.querySelector('[role="dialog"], #world-events-popover, #profile-popover')) {
                return;
            }
            if (mobileDrawerOpen) {
                setMobileDrawerOpen(false);
                return;
            }
            setActivePage(getHandbookReturnPage("dashboard"));
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [mobileDrawerOpen, setActivePage]);

    function handleSelectArticle(articleId: string, anchorId?: string) {
        setActiveArticleId(articleId);
        setPendingAnchorId(anchorId ?? null);
        setMobileDrawerOpen(false);
    }

    function handleSelectSearchResult(result: HandbookSearchResult) {
        setActiveArticleId(result.articleId);
        setPendingAnchorId(result.anchorId ?? null);
        setSearchQuery("");
        setMobileDrawerOpen(false);
    }

    function handleNavigatePage(page: PageKey) {
        setActivePage(page);
    }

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
                    className="inline-flex w-full items-center justify-between gap-2 rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3 py-2 text-xs font-semibold text-[color:var(--wf-text-strong)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                >
                    <span>← Back to App</span>
                    <span className="font-mono text-[10px] text-[color:var(--wf-text-dim)]">ESC / Book</span>
                </button>

                <div className="relative">
                    <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Escape" && searchQuery) {
                                e.stopPropagation();
                                setSearchQuery("");
                            }
                        }}
                        placeholder="Search guides, myths, FAQs…"
                        aria-label="Search Tenno's Handbook"
                        className="w-full rounded-xl border border-[color:var(--wf-border-input)] bg-[color:var(--wf-surface-input)] py-2 pr-8 pl-3 text-xs text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)]"
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => setSearchQuery("")}
                            aria-label="Clear handbook search"
                            className="absolute top-1/2 right-2 -translate-y-1/2 rounded px-1 text-xs text-[color:var(--wf-text-dim)] hover:text-[color:var(--wf-text-strong)]"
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
                                {searchResults.slice(0, 24).map((result) => (
                                    <button
                                        key={result.id}
                                        type="button"
                                        onClick={() => handleSelectSearchResult(result)}
                                        className="w-full rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] p-2.5 text-left transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                                            <span className="rounded bg-[color:var(--wf-accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--wf-accent-text)]">
                                                {SEARCH_KIND_LABEL[result.kind]} · {result.categoryLabel}
                                            </span>
                                            {result.spoilerMilestone && <SpoilerBadge milestone={result.spoilerMilestone} compact />}
                                        </div>
                                        <div className="mt-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)]">
                                            <HighlightSnippet text={result.title} query={searchQuery} />
                                        </div>
                                        <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[color:var(--wf-text-muted)]">
                                            <HighlightSnippet text={result.snippet} query={searchQuery} />
                                        </div>
                                    </button>
                                ))}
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
                                        <span className="font-mono text-[10px] text-[color:var(--wf-text-dim)]">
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
                                                        "flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition-colors",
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
            {/* Mobile Docs Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-bg-navigation)] px-3 py-2 lg:hidden">
                <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5 text-xs font-semibold text-[color:var(--wf-text-strong)]"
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
                    className="shrink-0 rounded-lg border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-2.5 py-1.5 text-xs font-semibold text-[color:var(--wf-text-muted)] hover:text-[color:var(--wf-text-strong)]"
                >
                    ← App
                </button>
            </div>

            <div className="relative flex min-h-0 flex-1 overflow-hidden">
                {/* Mobile Slide-over Drawer (mounted only while open so desktop search stays unique) */}
                {mobileDrawerOpen && (
                    <>
                        <div
                            className="wf-modal-backdrop fixed inset-0 z-40 lg:hidden"
                            aria-hidden="true"
                            onClick={() => setMobileDrawerOpen(false)}
                        />
                        <aside
                            aria-label="Handbook chapter drawer"
                            className="wf-rail fixed inset-y-0 left-0 z-50 w-[280px] border-r lg:hidden"
                        >
                            <div className="flex h-11 items-center justify-between border-b border-[color:var(--wf-border-subtle)] px-3.5">
                                <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-strong)]">
                                    Tenno&apos;s Handbook
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setMobileDrawerOpen(false)}
                                    aria-label="Close Handbook chapters"
                                    className="rounded-lg p-1 text-[color:var(--wf-text-muted)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)]"
                                >
                                    ✕
                                </button>
                            </div>
                            <div className="h-[calc(100%-2.75rem)]">{sidebarContent}</div>
                        </aside>
                    </>
                )}

                {/* Desktop Left Column (272px independent scroll) */}
                <aside
                    aria-label="Handbook chapters and search"
                    className="wf-rail hidden w-[272px] shrink-0 border-r lg:flex lg:flex-col"
                >
                    {sidebarContent}
                </aside>

                {/* Center Editorial Reading Column (independent scroll) */}
                <div ref={centerScrollRef} className="min-w-0 flex-1 overflow-y-auto">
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
                                            className="inline-flex items-center gap-1.5 rounded-xl border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-3 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:bg-[color:var(--wf-selection)] hover:text-[color:var(--wf-selection-text)]"
                                        >
                                            {link.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </header>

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
                                    className="rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2 text-left transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                                >
                                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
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
                                    className="ml-auto rounded-xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2 text-right transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]"
                                >
                                    <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-dim)]">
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
