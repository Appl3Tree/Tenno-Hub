import { useSyncExternalStore } from "react";

export const WARFRAME_PROXY_STORAGE_KEY = "wft_warframe_proxy_url_v1";
export const OFFICIAL_WORLD_STATE_DIRECT_URL = "https://api.warframe.com/cdn/worldState.php";

export type WarframePlatformKey = "pc" | "ps" | "xb" | "swi" | "mob" | "and";

type ProxyListener = () => void;
const proxyListeners = new Set<ProxyListener>();
let storageListenerAttached = false;
let cachedProxyUrl: string | undefined;

export function normalizeWarframePlatformKey(raw: unknown): WarframePlatformKey {
    const value = String(raw ?? "").trim().toLowerCase();
    if (value === "ps" || value === "playstation" || value === "ps4" || value === "ps5") return "ps";
    if (value === "xb" || value === "xbox" || value === "xb1" || value === "xbsx") return "xb";
    if (value === "swi" || value === "switch") return "swi";
    if (value === "mob" || value === "mobile") return "mob";
    if (value === "and" || value === "android") return "and";
    return "pc";
}

/**
 * Validate and normalize a Cloudflare Worker proxy base URL.
 * Accepts https:// origins (and http://localhost or http://127.0.0.1 for local wrangler dev).
 * Rejects embedded credentials, query strings, fragments, and non-HTTPS remote URLs.
 */
export function normalizeWarframeProxyBaseUrl(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return null;
    }

    if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;

    const isLoopbackHttp = parsed.protocol === "http:"
        && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol !== "https:" && !isLoopbackHttp) return null;

    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${normalizedPath}`;
}

export function getEnvWarframeProxyUrl(): string {
    const envValue = typeof import.meta !== "undefined"
        ? (import.meta.env?.VITE_WARFRAME_PROXY_URL as string | undefined)
        : undefined;
    return normalizeWarframeProxyBaseUrl(envValue) ?? "";
}

export function getStoredWarframeProxyUrl(): string {
    if (typeof localStorage === "undefined") return "";
    try {
        return normalizeWarframeProxyBaseUrl(localStorage.getItem(WARFRAME_PROXY_STORAGE_KEY)) ?? "";
    } catch {
        return "";
    }
}

export function getWarframeProxyUrl(): string {
    return getStoredWarframeProxyUrl() || getEnvWarframeProxyUrl();
}

function getProxySnapshot(): string {
    cachedProxyUrl ??= getWarframeProxyUrl();
    return cachedProxyUrl;
}

function notifyProxyListeners(): void {
    cachedProxyUrl = getWarframeProxyUrl();
    for (const listener of proxyListeners) listener();
}

function onStorageEvent(event: StorageEvent): void {
    if (event.key !== WARFRAME_PROXY_STORAGE_KEY && event.key !== null) return;
    notifyProxyListeners();
}

export function subscribeWarframeProxyUrl(listener: ProxyListener): () => void {
    proxyListeners.add(listener);
    if (!storageListenerAttached && typeof window !== "undefined") {
        window.addEventListener("storage", onStorageEvent);
        storageListenerAttached = true;
    }
    return () => {
        proxyListeners.delete(listener);
        if (proxyListeners.size === 0 && storageListenerAttached && typeof window !== "undefined") {
            window.removeEventListener("storage", onStorageEvent);
            storageListenerAttached = false;
        }
    };
}

export function useWarframeProxyUrl(): string {
    return useSyncExternalStore(subscribeWarframeProxyUrl, getProxySnapshot, () => getEnvWarframeProxyUrl());
}

export function setWarframeProxyUrl(
    raw: string,
): { ok: true; value: string } | { ok: false; error: string } {
    const trimmed = raw.trim();
    if (!trimmed) {
        if (typeof localStorage !== "undefined") {
            try {
                localStorage.removeItem(WARFRAME_PROXY_STORAGE_KEY);
            } catch {
                // Ignore storage write errors when clearing override.
            }
        }
        notifyProxyListeners();
        return { ok: true, value: getWarframeProxyUrl() };
    }

    const normalized = normalizeWarframeProxyBaseUrl(trimmed);
    if (!normalized) {
        return {
            ok: false,
            error: "Enter a valid https:// Worker URL (or http://localhost:<port> for local dev) without query parameters.",
        };
    }

    if (typeof localStorage !== "undefined") {
        try {
            localStorage.setItem(WARFRAME_PROXY_STORAGE_KEY, normalized);
        } catch {
            return { ok: false, error: "Could not save proxy URL to browser storage." };
        }
    }
    notifyProxyListeners();
    return { ok: true, value: normalized };
}

export function getProxyWorldStateUrl(proxyBaseUrl = getWarframeProxyUrl()): string {
    const normalized = normalizeWarframeProxyBaseUrl(proxyBaseUrl);
    return normalized ? `${normalized}/worldstate?platform=pc&language=en` : "";
}

export function getOfficialWorldStateUrl(proxyBaseUrl = getWarframeProxyUrl()): string {
    const normalized = normalizeWarframeProxyBaseUrl(proxyBaseUrl);
    return normalized ? `${normalized}/worldstate/official?platform=pc` : OFFICIAL_WORLD_STATE_DIRECT_URL;
}

export function getOfficialProfileProxyUrl(
    platform: unknown,
    accountId: string,
    proxyBaseUrl = getWarframeProxyUrl(),
): string {
    const normalized = normalizeWarframeProxyBaseUrl(proxyBaseUrl);
    const id = accountId.trim();
    if (!normalized || !id) return "";
    const platformKey = normalizeWarframePlatformKey(platform);
    return `${normalized}/profile?platform=${platformKey}&playerId=${encodeURIComponent(id)}`;
}

export async function checkWarframeProxyHealth(
    proxyBaseUrl: string,
    fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; routes: string[] } | { ok: false; error: string }> {
    const normalized = normalizeWarframeProxyBaseUrl(proxyBaseUrl);
    if (!normalized) {
        return { ok: false, error: "Enter a valid https:// Worker URL first." };
    }
    try {
        const response = await fetchFn(`${normalized}/health`, {
            cache: "no-store",
            headers: { Accept: "application/json" },
        });
        if (!response.ok) {
            return { ok: false, error: `Proxy returned HTTP ${response.status} ${response.statusText}`.trim() };
        }
        const payload: unknown = await response.json();
        if (!payload || typeof payload !== "object" || !("ok" in payload) || payload.ok !== true) {
            return { ok: false, error: "Proxy /health did not return { ok: true }." };
        }
        const rawRoutes = "routes" in payload ? payload.routes : undefined;
        const routes = Array.isArray(rawRoutes)
            ? rawRoutes.filter((route): route is string => typeof route === "string")
            : [];
        return { ok: true, routes };
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, error: `Could not reach proxy: ${message}` };
    }
}
