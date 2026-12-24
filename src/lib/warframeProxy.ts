export const WARFRAME_PROXY_STORAGE_KEY = "wft_warframe_proxy_url_v1";
export const OFFICIAL_WORLD_STATE_DIRECT_URL = "https://api.warframe.com/cdn/worldState.php";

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

export function getProxyWorldStateUrl(proxyBaseUrl = getWarframeProxyUrl()): string {
    const normalized = normalizeWarframeProxyBaseUrl(proxyBaseUrl);
    return normalized ? `${normalized}/worldstate?platform=pc&language=en` : "";
}

export function getOfficialWorldStateUrl(proxyBaseUrl = getWarframeProxyUrl()): string {
    const normalized = normalizeWarframeProxyBaseUrl(proxyBaseUrl);
    return normalized ? `${normalized}/worldstate/official?platform=pc` : OFFICIAL_WORLD_STATE_DIRECT_URL;
}
