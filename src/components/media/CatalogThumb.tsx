import { useEffect, useMemo, useRef, useState } from "react";

const IMAGE_CACHE_NAME = "tenno-hub-catalog-img-v1";
const resolvedObjectUrls = new Map<string, string>();
const failedUrls = new Set<string>();
const inflightFetches = new Map<string, Promise<string | null>>();

function buildCatalogImageCandidates(imageName?: string | null, wikiaThumbnail?: string | null): string[] {
    const out: string[] = [];
    const trimmedName = typeof imageName === "string" ? imageName.trim() : "";
    if (trimmedName) {
        const encoded = encodeURIComponent(trimmedName);
        out.push(`https://raw.githubusercontent.com/WFCD/warframe-items/master/data/img/${encoded}`);
        out.push(`https://cdn.warframestat.us/img/${encoded}`);
    }
    const trimmedWikia = typeof wikiaThumbnail === "string" ? wikiaThumbnail.trim() : "";
    if (trimmedWikia) {
        out.push(trimmedWikia);
    }
    return out;
}

async function resolveCachedImageUrl(url: string): Promise<string | null> {
    if (failedUrls.has(url)) return null;
    const cached = resolvedObjectUrls.get(url);
    if (cached) return cached;

    const existing = inflightFetches.get(url);
    if (existing) return existing;

    const task = (async (): Promise<string | null> => {
        if (typeof window !== "undefined" && "caches" in window) {
            try {
                const cache = await window.caches.open(IMAGE_CACHE_NAME);
                let response = await cache.match(url);
                if (!response) {
                    const fetched = await fetch(url, { mode: "cors", credentials: "omit" });
                    if (fetched.ok) {
                        void cache.put(url, fetched.clone()).catch(() => {});
                        response = fetched;
                    } else if (fetched.status === 404 || fetched.status === 410) {
                        failedUrls.add(url);
                        return null;
                    }
                }
                if (response && response.ok) {
                    const blob = await response.blob();
                    if (blob.size > 0) {
                        const objectUrl = URL.createObjectURL(blob);
                        resolvedObjectUrls.set(url, objectUrl);
                        return objectUrl;
                    }
                }
            } catch {
                // Fall back to direct <img> load when CORS/Cache API is unavailable
            }
        }
        return url;
    })().finally(() => {
        inflightFetches.delete(url);
    });

    inflightFetches.set(url, task);
    return task;
}

export type CatalogThumbSize = "xs" | "sm" | "md" | "lg";

const SIZE_CLASSES: Record<CatalogThumbSize, string> = {
    xs: "h-6 w-6 rounded-md",
    sm: "h-7 w-7 rounded-lg",
    md: "h-9 w-9 rounded-lg",
    lg: "h-12 w-12 rounded-xl",
};

/**
 * Ultra-lightweight catalog thumbnail:
 * - Lazy-activates via IntersectionObserver so offscreen rows make 0 network requests
 * - Prefers fast Cloudflare CDN (cdn.warframestat.us/img/) over slow Fandom/Wikia hotlinks
 * - Persists fetched thumbnails in the Browser Cache API + in-memory map for <1ms repeat loads
 * - Zero layout shift with subtle monogram fallback if no image is available
 */
export function CatalogThumb({
    name,
    imageName,
    wikiaThumbnail,
    size = "sm",
    fit = "contain",
    className = "",
}: {
    name: string;
    imageName?: string | null;
    wikiaThumbnail?: string | null;
    size?: CatalogThumbSize;
    fit?: "contain" | "cover";
    className?: string;
}) {
    const candidates = useMemo(
        () => buildCatalogImageCandidates(imageName, wikiaThumbnail),
        [imageName, wikiaThumbnail],
    );
    const candidateKey = candidates.join("|");
    const holderRef = useRef<HTMLSpanElement | null>(null);
    const [inView, setInView] = useState(false);
    const [state, setState] = useState<{
        key: string;
        index: number;
        asyncSrc: string | null;
        loaded: boolean;
    }>({
        key: candidateKey,
        index: 0,
        asyncSrc: null,
        loaded: false,
    });

    const effectiveIndex = state.key === candidateKey ? state.index : 0;
    const effectiveLoaded = state.key === candidateKey ? state.loaded : false;
    const activeUrl = candidates[effectiveIndex] ?? null;
    const memCachedSrc = activeUrl ? (resolvedObjectUrls.get(activeUrl) ?? null) : null;
    const resolvedSrc = memCachedSrc ?? (state.key === candidateKey ? state.asyncSrc : null);

    useEffect(() => {
        if (inView || candidates.length === 0) return;
        const el = holderRef.current;
        if (!el || typeof IntersectionObserver === "undefined") {
            const id = window.setTimeout(() => setInView(true), 0);
            return () => window.clearTimeout(id);
        }
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setInView(true);
                    observer.disconnect();
                }
            },
            { rootMargin: "140px" },
        );
        observer.observe(el);
        return () => observer.disconnect();
    }, [inView, candidates.length]);

    useEffect(() => {
        if (!inView || !activeUrl || memCachedSrc) return;
        let cancelled = false;
        void resolveCachedImageUrl(activeUrl).then((src) => {
            if (cancelled) return;
            if (src) {
                setState({ key: candidateKey, index: effectiveIndex, asyncSrc: src, loaded: false });
            } else if (effectiveIndex + 1 < candidates.length) {
                setState({ key: candidateKey, index: effectiveIndex + 1, asyncSrc: null, loaded: false });
            } else {
                setState({ key: candidateKey, index: effectiveIndex, asyncSrc: null, loaded: false });
            }
        });
        return () => {
            cancelled = true;
        };
    }, [inView, activeUrl, memCachedSrc, candidateKey, effectiveIndex, candidates.length]);

    const initials = name.trim().slice(0, 2).toUpperCase() || "•";

    return (
        <span
            ref={holderRef}
            aria-hidden="true"
            className={[
                "relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] select-none",
                SIZE_CLASSES[size],
                className,
            ].join(" ")}
        >
            {resolvedSrc ? (
                <img
                    src={resolvedSrc}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    fetchPriority="low"
                    onLoad={() => setState((prev) => ({
                        key: candidateKey,
                        index: prev.key === candidateKey ? prev.index : effectiveIndex,
                        asyncSrc: resolvedSrc,
                        loaded: true,
                    }))}
                    onError={() => {
                        if (activeUrl) failedUrls.add(activeUrl);
                        if (effectiveIndex + 1 < candidates.length) {
                            setState({ key: candidateKey, index: effectiveIndex + 1, asyncSrc: null, loaded: false });
                        } else {
                            setState({ key: candidateKey, index: effectiveIndex, asyncSrc: null, loaded: false });
                        }
                    }}
                    className={[
                        "h-full w-full transition-opacity duration-150",
                        fit === "cover" ? "object-cover object-top" : "object-contain p-0.5",
                        effectiveLoaded ? "opacity-100" : "opacity-0",
                    ].join(" ")}
                />
            ) : null}
            {!effectiveLoaded ? (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[9px] font-semibold tracking-tight text-[color:var(--wf-text-dim)]">
                    {initials}
                </span>
            ) : null}
        </span>
    );
}
