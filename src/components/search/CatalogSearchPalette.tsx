import { useCallback, useEffect, useRef, useState } from "react";
import { buildRouteHash } from "../../app/routeHash";
import { clearCodexReturnRestorePending, saveCodexHandoffContext } from "../../domain/codex/codexTypes";
import { useTrackerStore } from "../../store/store";
import { CatalogThumb } from "../media/CatalogThumb";
import { resolveCatalogMedia, useCatalogMediaReady } from "../../domain/catalog/useCatalogItemMedia";
import { buildSearchDetailHash } from "../../domain/search/searchDetailHash";
import { createCatalogSearchClient } from "../../domain/search/catalogSearchClient";
import type { SearchEntityResult } from "../../domain/search/globalSearch";
import { isCatalogSearchShortcut } from "./keyboardShortcuts";

export interface CatalogSearchPaletteProps {
    compactOnCodex?: boolean;
    hiddenInlineTrigger?: boolean;
}

function SearchIcon({ className = "h-4 w-4" }: { className?: string }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
        </svg>
    );
}

export default function CatalogSearchPalette({
    compactOnCodex = false,
    hiddenInlineTrigger = false,
}: CatalogSearchPaletteProps = {}) {
    const [hasQuery, setHasQuery] = useState(false);
    const [draftQuery, setDraftQuery] = useState("");
    const [isSearching, setIsSearching] = useState(false);
    const [open, setOpen] = useState(false);
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const [searchResultState, setSearchResultState] = useState<{ query: string; results: SearchEntityResult[] }>({
        query: "",
        results: [],
    });
    const [mediaReadyEnabled, setMediaReadyEnabled] = useState(false);
    useCatalogMediaReady(mediaReadyEnabled);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const listboxRef = useRef<HTMLDivElement | null>(null);
    const openCodexButtonRef = useRef<HTMLButtonElement | null>(null);
    const searchClient = useRef<ReturnType<typeof createCatalogSearchClient> | null>(null);
    const rafIdRef = useRef<number | null>(null);
    const inFlightRef = useRef(false);
    const latestWantedQueryRef = useRef("");
    const mountedRef = useRef(true);

    const results = hasQuery ? searchResultState.results : [];
    const effectiveHighlightedIndex = hasQuery && !isSearching
        ? Math.min(highlightedIndex, results.length)
        : 0;
    const isSeeAllHighlighted = hasQuery && !isSearching && effectiveHighlightedIndex === results.length;
    const selectedResult = !isSeeAllHighlighted ? (results[effectiveHighlightedIndex] ?? null) : null;
    const activeOptionId = open
        ? isSeeAllHighlighted
            ? "wf-catalog-see-all-codex"
            : selectedResult
                ? `wf-catalog-${selectedResult.kind}-${selectedResult.id}`
                : undefined
        : undefined;

    useEffect(() => {
        if (!open || results.length === 0 || mediaReadyEnabled) return;
        const timerId = window.setTimeout(() => {
            setMediaReadyEnabled(true);
        }, 200);
        return () => window.clearTimeout(timerId);
    }, [mediaReadyEnabled, open, results.length]);

    const warmSearchWorker = useCallback(() => {
        const client = (searchClient.current ??= createCatalogSearchClient());
        void client.search("br", 1).catch(() => {});
    }, []);

    const pumpWorkerSearch = useCallback(() => {
        if (inFlightRef.current || !mountedRef.current) return;
        if (!latestWantedQueryRef.current) return;

        inFlightRef.current = true;
        const client = (searchClient.current ??= createCatalogSearchClient());

        void (async () => {
            try {
                while (mountedRef.current && latestWantedQueryRef.current) {
                    const target = latestWantedQueryRef.current;
                    try {
                        const nextResults = await client.search(target, 12);
                        if (mountedRef.current && latestWantedQueryRef.current === target) {
                            setSearchResultState({ query: target, results: nextResults });
                            setIsSearching(false);
                        }
                    } catch {
                        if (mountedRef.current && latestWantedQueryRef.current === target) {
                            setSearchResultState({ query: target, results: [] });
                            setIsSearching(false);
                        }
                    }
                    if (latestWantedQueryRef.current === target) {
                        break;
                    }
                }
            } finally {
                inFlightRef.current = false;
            }
        })();
    }, []);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            if (rafIdRef.current !== null) {
                window.cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
            searchClient.current?.dispose();
            searchClient.current = null;
        };
    }, []);

    useEffect(() => {
        if (!open) return;
        function onMouseDown(event: MouseEvent) {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setOpen(false);
            }
        }
        document.addEventListener("mousedown", onMouseDown);
        return () => document.removeEventListener("mousedown", onMouseDown);
    }, [open]);

    useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            const target = event.target as HTMLElement | null;
            const isTypingTarget =
                target instanceof HTMLInputElement ||
                target instanceof HTMLTextAreaElement ||
                Boolean(target?.isContentEditable);

            if (isCatalogSearchShortcut(event, isTypingTarget)) {
                event.preventDefault();
                warmSearchWorker();
                setOpen(true);
                setHighlightedIndex(0);
                requestAnimationFrame(() => inputRef.current?.focus());
            }
            if (!isTypingTarget && event.key === "Escape") {
                setOpen(false);
            }
        }

        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [warmSearchWorker]);

    useEffect(() => {
        if (!open || !compactOnCodex) return;
        inputRef.current?.focus();
        const frame = window.requestAnimationFrame(() => {
            inputRef.current?.focus();
        });
        return () => window.cancelAnimationFrame(frame);
    }, [open, compactOnCodex]);

    useEffect(() => {
        if (!open || !activeOptionId || !listboxRef.current) return;
        const optionEl = document.getElementById(activeOptionId);
        if (optionEl && typeof optionEl.scrollIntoView === "function") {
            optionEl.scrollIntoView({ block: "nearest" });
        }
    }, [activeOptionId, open]);

    function resetPalette() {
        if (rafIdRef.current !== null) {
            window.cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = null;
        }
        latestWantedQueryRef.current = "";
        if (inputRef.current) {
            inputRef.current.value = "";
        }
        setHasQuery(false);
        setDraftQuery("");
        setIsSearching(false);
        setSearchResultState({ query: "", results: [] });
        setOpen(false);
        setHighlightedIndex(0);
    }

    function choose(result: SearchEntityResult) {
        const state = window.history.state && typeof window.history.state === "object"
            ? window.history.state as Record<string, unknown>
            : {};
        const nextState = { ...state, tennoHubSearchDetail: true };
        const nextUrl = `${window.location.pathname}${window.location.search}${buildSearchDetailHash({ kind: result.kind, id: result.id })}`;
        window.history.pushState(nextState, "", nextUrl);
        window.dispatchEvent(new PopStateEvent("popstate", { state: nextState }));
        resetPalette();
    }

    function openInCodex(rawQuery?: string) {
        const currentTrimmedQuery = (
            rawQuery ??
            inputRef.current?.value ??
            latestWantedQueryRef.current ??
            searchResultState.query
        ).trim();
        const targetHash = buildRouteHash("codex", { q: currentTrimmedQuery || undefined });
        const oldURL = window.location.href;
        const nextUrl = `${window.location.pathname}${window.location.search}${targetHash}`;
        const nextState = { tennoHubRoute: "codex" as const };

        resetPalette();
        clearCodexReturnRestorePending();
        saveCodexHandoffContext({
            codexHash: targetHash,
            summaryLabel: "Codex",
            query: currentTrimmedQuery,
            releaseFilter: { mode: "any" },
        });
        window.history.pushState(nextState, "", nextUrl);
        useTrackerStore.getState().setActivePage("codex");
        window.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: window.location.href }));
        window.dispatchEvent(new PopStateEvent("popstate", { state: nextState }));
    }

    if (compactOnCodex && hiddenInlineTrigger && !open) {
        return null;
    }

    if (compactOnCodex && !hiddenInlineTrigger && !open) {
        return (
            <div className="relative flex w-full justify-center" ref={containerRef}>
                <button
                    type="button"
                    aria-label="Quick Dossier Jump (Command or Control K)"
                    aria-haspopup="dialog"
                    aria-expanded={false}
                    onPointerEnter={warmSearchWorker}
                    onTouchStart={warmSearchWorker}
                    onClick={() => {
                        warmSearchWorker();
                        setOpen(true);
                        setHighlightedIndex(0);
                        requestAnimationFrame(() => inputRef.current?.focus());
                    }}
                    className="inline-flex min-h-11 sm:min-h-9 items-center gap-2.5 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-1.5 text-xs font-medium text-[color:var(--wf-text)] shadow-[var(--wf-shadow-panel)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                >
                    <SearchIcon className="h-3.5 w-3.5 shrink-0 text-[color:var(--wf-accent-gold)]" />
                    <span className="font-medium text-[color:var(--wf-text-strong)]">Quick Dossier Jump</span>
                    <span className="inline-flex items-center gap-1 text-[10px] text-[color:var(--wf-text-muted)]">
                        <span className="inline-flex min-w-5 items-center justify-center rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-1.5 py-0.5 font-mono leading-none text-[color:var(--wf-text)]">
                            ⌘
                        </span>
                        <span className="inline-flex min-w-5 items-center justify-center rounded border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-1.5 py-0.5 font-mono leading-none text-[color:var(--wf-text)]">
                            K
                        </span>
                    </span>
                </button>
            </div>
        );
    }

    const activeQueryLabel = searchResultState.query || draftQuery;

    const searchInputControl = (
        <div className="wf-search-trigger group flex h-11 items-center gap-2 rounded-full border px-3 shadow-[var(--wf-shadow-panel)] transition-all">
            <SearchIcon className="h-4 w-4 shrink-0 text-[color:var(--wf-accent-gold)]" />
            <input
                ref={inputRef}
                type="search"
                role="combobox"
                defaultValue={draftQuery}
                placeholder={compactOnCodex ? "Jump straight to a dossier: items, mods, arcanes…" : "Search the codex: items, mods, arcanes…"}
                aria-label="Catalog search"
                aria-expanded={open}
                aria-controls="wf-catalog-search-options"
                aria-activedescendant={activeOptionId}
                aria-busy={isSearching}
                autoComplete="off"
                className="w-full bg-transparent text-sm text-[color:var(--wf-text-strong)] placeholder:text-[color:var(--wf-text-dim)] focus:outline-none"
                onPointerEnter={warmSearchWorker}
                onTouchStart={warmSearchWorker}
                onFocus={() => {
                    warmSearchWorker();
                    setOpen((prev) => (prev ? prev : true));
                    setHighlightedIndex((prev) => (prev === 0 ? prev : 0));
                }}
                onChange={(event) => {
                    const next = event.target.value;
                    const trimmed = next.trim();
                    if (!open) setOpen(true);
                    if (highlightedIndex !== 0) setHighlightedIndex(0);
                    if (rafIdRef.current !== null) {
                        window.cancelAnimationFrame(rafIdRef.current);
                        rafIdRef.current = null;
                    }
                    latestWantedQueryRef.current = trimmed;
                    setDraftQuery(trimmed);
                    if (!trimmed) {
                        setHasQuery(false);
                        setIsSearching(false);
                        setSearchResultState({ query: "", results: [] });
                        return;
                    }
                    if (!hasQuery) setHasQuery(true);
                    if (!isSearching && searchResultState.query !== trimmed) {
                        setIsSearching(true);
                    }
                    rafIdRef.current = window.requestAnimationFrame(() => {
                        rafIdRef.current = null;
                        pumpWorkerSearch();
                    });
                }}
                onBlur={(event) => {
                    if (!containerRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
                }}
                onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                        event.preventDefault();
                        if (!open) setOpen(true);
                        if (!hasQuery) {
                            openCodexButtonRef.current?.focus();
                            return;
                        }
                        setHighlightedIndex((current) => Math.min(current + 1, results.length));
                    } else if (event.key === "ArrowUp") {
                        event.preventDefault();
                        setHighlightedIndex((current) => Math.max(current - 1, 0));
                    } else if (event.key === "Enter") {
                        const rawDraft = inputRef.current?.value.trim() ?? "";
                        if (rawDraft && rawDraft !== searchResultState.query) {
                            event.preventDefault();
                            latestWantedQueryRef.current = rawDraft;
                            if (!hasQuery) setHasQuery(true);
                            setIsSearching(true);
                            setOpen(true);
                            pumpWorkerSearch();
                            return;
                        }
                        if (isSeeAllHighlighted && rawDraft) {
                            event.preventDefault();
                            openInCodex(rawDraft);
                            return;
                        }
                        if (selectedResult) {
                            event.preventDefault();
                            choose(selectedResult);
                        }
                    } else if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        setOpen(false);
                    }
                }}
            />
            {compactOnCodex ? (
                <button
                    type="button"
                    aria-label="Close quick dossier search"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setOpen(false)}
                    className="inline-flex min-h-11 min-w-11 sm:min-h-7 sm:min-w-0 items-center justify-center rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--wf-text-muted)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:text-[color:var(--wf-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                >
                    Esc
                </button>
            ) : (
                <div className="hidden items-center gap-1 text-[11px] text-[color:var(--wf-text-muted)] lg:flex">
                    <span className="hidden xl:inline">Search</span>
                    <span className="inline-flex min-w-6 items-center justify-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-1.5 py-1 font-mono text-[10px] leading-none text-[color:var(--wf-text)] transition-colors">
                        ⌘
                    </span>
                    <span className="text-[color:var(--wf-text-dim)] xl:hidden">/</span>
                    <span className="inline-flex min-w-6 items-center justify-center rounded-md border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-2)] px-1.5 py-1 font-mono text-[10px] leading-none text-[color:var(--wf-text)] transition-colors">
                        K
                    </span>
                </div>
            )}
        </div>
    );

    const resultsBody = (
        <>
            <div className="flex items-center justify-between border-b border-[color:var(--wf-border-subtle)] px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--wf-text-muted)]">
                <span>{compactOnCodex ? "Quick Dossier Jump" : "Catalog Search"}</span>
                <span className="hidden sm:inline">Opens in side panel</span>
            </div>
            <div
                ref={listboxRef}
                id="wf-catalog-search-options"
                role="listbox"
                aria-label="Catalog search results"
                className="max-h-[420px] overflow-y-auto p-2"
            >
                {!hasQuery ? (
                    <div className="space-y-3 px-3 py-5 text-center">
                        <div role="status" className="text-sm text-[color:var(--wf-text-muted)]">
                            Start typing to search the catalog without mixing in page navigation.
                        </div>
                        <button
                            ref={openCodexButtonRef}
                            type="button"
                            onClick={() => openInCodex("")}
                            onBlur={(event) => {
                                if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
                                    setOpen(false);
                                }
                            }}
                            onKeyDown={(event) => {
                                if (event.key === "ArrowUp") {
                                    event.preventDefault();
                                    inputRef.current?.focus();
                                } else if (event.key === "Escape") {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    setOpen(false);
                                }
                            }}
                            className="inline-flex min-h-11 sm:min-h-9 items-center justify-center gap-1.5 rounded-full border border-[color:var(--wf-accent-border)] bg-[color:var(--wf-accent-soft)] px-4 py-1.5 text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                        >
                            <span>Open full Unified Codex →</span>
                        </button>
                    </div>
                ) : isSearching ? (
                    <div role="status" className="px-3 py-8 text-center text-sm text-[color:var(--wf-text-muted)]">
                        Loading catalog…
                    </div>
                ) : (
                    <>
                        {results.length === 0 ? (
                            <div role="status" className="px-3 py-6 text-center text-sm text-[color:var(--wf-text-muted)]">
                                No catalog results match that search.
                            </div>
                        ) : (
                            results.map((result, index) => {
                                const isHighlighted = index === effectiveHighlightedIndex;
                                const prefixedId = result.kind === "mod" ? `mods:${result.id}` : `items:${result.id}`;
                                const media = resolveCatalogMedia(prefixedId, result.name);
                                return (
                                    <button
                                        key={`${result.kind}:${result.id}`}
                                        id={`wf-catalog-${result.kind}-${result.id}`}
                                        type="button"
                                        role="option"
                                        tabIndex={-1}
                                        aria-selected={isHighlighted}
                                        className={[
                                            "wf-popover-option flex min-h-11 w-full items-start justify-between gap-3 rounded-2xl px-3 py-3 text-left transition-colors",
                                            isHighlighted
                                                ? "bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                                : "hover:bg-[color:var(--wf-hover)]",
                                        ].join(" ")}
                                        onMouseEnter={() => setHighlightedIndex(index)}
                                        onMouseDown={(event) => event.preventDefault()}
                                        onClick={() => choose(result)}
                                    >
                                        <span className="flex min-w-0 flex-1 items-start gap-2.5">
                                            <CatalogThumb
                                                name={result.name}
                                                imageName={media.imageName}
                                                wikiaThumbnail={media.wikiaThumbnail}
                                                size="xs"
                                                className="mt-0.5 shrink-0"
                                            />
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-sm font-medium">{result.name}</span>
                                                <span className="mt-1 block truncate text-xs text-[color:var(--wf-text-muted)]">{result.summary}</span>
                                            </span>
                                        </span>
                                        <span className="shrink-0 text-right">
                                            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--wf-text-muted)]">
                                                {result.kind}
                                            </span>
                                            <span className="mt-1 inline-flex rounded-full border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-accent-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--wf-accent-text)]">
                                                {result.subtitle || "Open dossier"}
                                            </span>
                                        </span>
                                    </button>
                                );
                            })
                        )}

                        {activeQueryLabel ? (
                            <button
                                id="wf-catalog-see-all-codex"
                                type="button"
                                role="option"
                                tabIndex={-1}
                                aria-selected={isSeeAllHighlighted}
                                className={[
                                    "wf-popover-option mt-1 flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors",
                                    isSeeAllHighlighted
                                        ? "border-[color:var(--wf-accent-border)] bg-[color:var(--wf-selection)] text-[color:var(--wf-selection-text)]"
                                        : "border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] text-[color:var(--wf-accent-text)] hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)]",
                                ].join(" ")}
                                onMouseEnter={() => setHighlightedIndex(results.length)}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => openInCodex(activeQueryLabel)}
                            >
                                <span className="min-w-0 truncate">
                                    See all results for “{activeQueryLabel}” in Codex →
                                </span>
                                <span className="hidden shrink-0 rounded-full border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-1)] px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[color:var(--wf-text-muted)] sm:inline-flex">
                                    Full browse
                                </span>
                            </button>
                        ) : null}
                    </>
                )}
            </div>
            {hasQuery && isSearching && activeQueryLabel ? (
                <div className="border-t border-[color:var(--wf-border-subtle)] p-2">
                    <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => openInCodex(activeQueryLabel)}
                        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] px-3.5 py-2.5 text-left text-xs font-semibold text-[color:var(--wf-accent-text)] transition-colors hover:border-[color:var(--wf-border-strong)] hover:bg-[color:var(--wf-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--wf-focus-ring)]"
                    >
                        <span className="min-w-0 truncate">
                            See all results for “{activeQueryLabel}” in Codex →
                        </span>
                    </button>
                </div>
            ) : null}
        </>
    );

    if (compactOnCodex && hiddenInlineTrigger && open) {
        return (
            <div className="fixed inset-0 z-[65] flex items-start justify-center px-3 pt-14 sm:px-6 sm:pt-20">
                <div
                    className="wf-modal-backdrop fixed inset-0 backdrop-blur-[2px]"
                    aria-hidden="true"
                    onClick={() => setOpen(false)}
                />
                <div
                    ref={containerRef}
                    role="dialog"
                    aria-modal="true"
                    aria-label="Quick Dossier Jump"
                    className="wf-dialog relative z-10 w-full max-w-[560px] overflow-hidden rounded-[24px] border border-[color:var(--wf-border-strong)] bg-[color:var(--wf-surface-dialog)] shadow-2xl"
                >
                    <div className="border-b border-[color:var(--wf-border-subtle)] p-3">
                        {searchInputControl}
                    </div>
                    {resultsBody}
                </div>
            </div>
        );
    }

    return (
        <div className="relative w-full" ref={containerRef}>
            {searchInputControl}
            {open && (
                <div className="wf-popover absolute left-0 right-0 top-full z-40 mt-2 overflow-hidden rounded-[24px] border bg-[color:var(--wf-surface-dialog)] shadow-2xl">
                    {resultsBody}
                </div>
            )}
        </div>
    );
}
