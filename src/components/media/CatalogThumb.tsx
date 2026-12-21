import { useEffect, useMemo, useRef, useState } from "react";

const IMAGE_CACHE_NAME = "tenno-hub-catalog-img-v1";
const MAX_OBJECT_URL_CACHE_ENTRIES = 600;
const resolvedObjectUrls = new Map<string, string>();
const failedUrls = new Set<string>();
const inflightFetches = new Map<string, Promise<string | null>>();

function getCachedObjectUrl(url: string): string | undefined {
    const cached = resolvedObjectUrls.get(url);
    if (cached === undefined) return undefined;
    resolvedObjectUrls.delete(url);
    resolvedObjectUrls.set(url, cached);
    return cached;
}

function setCachedObjectUrl(url: string, objectUrl: string): void {
    const existing = resolvedObjectUrls.get(url);
    if (existing !== undefined) {
        resolvedObjectUrls.delete(url);
        if (existing !== objectUrl && existing.startsWith("blob:")) {
            URL.revokeObjectURL(existing);
        }
    }
    resolvedObjectUrls.set(url, objectUrl);
    while (resolvedObjectUrls.size > MAX_OBJECT_URL_CACHE_ENTRIES) {
        const oldestKey = resolvedObjectUrls.keys().next().value;
        if (oldestKey === undefined) break;
        const evictedUrl = resolvedObjectUrls.get(oldestKey);
        resolvedObjectUrls.delete(oldestKey);
        if (evictedUrl && evictedUrl.startsWith("blob:")) {
            URL.revokeObjectURL(evictedUrl);
        }
    }
}

function normalizeHttpsCandidateUrl(raw: string): string | null {
    const upgraded = raw.trim().replace(/^http:\/\//i, "https://");
    if (!upgraded) return null;
    try {
        const parsed = new URL(upgraded);
        if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

function buildCatalogImageCandidates(imageName?: string | null, wikiaThumbnail?: string | null): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    const pushUnique = (candidate: string | null) => {
        if (!candidate || seen.has(candidate)) return;
        seen.add(candidate);
        out.push(candidate);
    };

    const trimmedName = typeof imageName === "string" ? imageName.trim() : "";
    if (trimmedName) {
        if (/^https?:\/\//i.test(trimmedName)) {
            pushUnique(normalizeHttpsCandidateUrl(trimmedName));
        } else if (!trimmedName.startsWith("/") && !trimmedName.includes("..") && !trimmedName.includes("://")) {
            const encoded = encodeURIComponent(trimmedName);
            pushUnique(`https://cdn.warframestat.us/img/${encoded}`);
            pushUnique(`https://raw.githubusercontent.com/WFCD/warframe-items/master/data/img/${encoded}`);
        }
    }

    const trimmedWikia = typeof wikiaThumbnail === "string" ? wikiaThumbnail.trim() : "";
    if (trimmedWikia) {
        pushUnique(normalizeHttpsCandidateUrl(trimmedWikia));
    }

    return out;
}

async function resolveCachedImageUrl(url: string): Promise<string | null> {
    if (failedUrls.has(url)) return null;
    const cached = getCachedObjectUrl(url);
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
                        setCachedObjectUrl(url, objectUrl);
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

const SIZE_PX: Record<CatalogThumbSize, number> = {
    xs: 24,
    sm: 28,
    md: 36,
    lg: 48,
};

export function CatalogThumb({
    name,
    alt,
    imageName,
    wikiaThumbnail,
    size = "sm",
    fit = "contain",
    className = "",
}: {
    name: string;
    alt?: string;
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
        if (!inView || !activeUrl) return;
        if (memCachedSrc) {
            getCachedObjectUrl(activeUrl);
            return;
        }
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
    const normalizedAlt = typeof alt === "string" ? alt.trim() : "";
    const isDecorative = normalizedAlt.length === 0;
    const dimensionPx = SIZE_PX[size];

    return (
        <span
            ref={holderRef}
            aria-hidden={isDecorative ? "true" : undefined}
            role={!isDecorative && !resolvedSrc ? "img" : undefined}
            aria-label={!isDecorative && !resolvedSrc ? normalizedAlt : undefined}
            className={[
                "relative inline-flex aspect-square shrink-0 items-center justify-center overflow-hidden border border-[color:var(--wf-border-subtle)] bg-[color:var(--wf-surface-soft)] select-none",
                SIZE_CLASSES[size],
                className,
            ].join(" ")}
        >
            {resolvedSrc ? (
                <img
                    src={resolvedSrc}
                    alt={isDecorative ? "" : normalizedAlt}
                    width={dimensionPx}
                    height={dimensionPx}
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
                        if (activeUrl) {
                            const currentCached = resolvedObjectUrls.get(activeUrl);
                            if (resolvedSrc === activeUrl || currentCached === resolvedSrc) {
                                if (currentCached && currentCached.startsWith("blob:")) {
                                    URL.revokeObjectURL(currentCached);
                                }
                                resolvedObjectUrls.delete(activeUrl);
                                failedUrls.add(activeUrl);
                            }
                        }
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
                <span
                    aria-hidden={!isDecorative ? "true" : undefined}
                    className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] leading-none font-semibold tracking-tight text-[color:var(--wf-text-dim)]"
                >
                    {initials}
                </span>
            ) : null}
        </span>
    );
}
