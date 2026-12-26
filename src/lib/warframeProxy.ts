export const OFFICIAL_WORLD_STATE_DIRECT_URL = "https://api.warframe.com/cdn/worldState.php";

// Clear the retired preference once on load without reading it or touching other keys.
try {
    globalThis.localStorage?.removeItem("wft_warframe_proxy_url_v1");
} catch {
    // Some browser contexts disallow access to localStorage.
}

/** The proxy is retired; World State no longer uses a build-time or browser override. */
export function getWarframeProxyUrl(): string {
    return "";
}
