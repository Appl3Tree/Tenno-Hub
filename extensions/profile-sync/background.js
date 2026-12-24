const OFFICIAL_HOSTS = Object.freeze({
    pc: "api.warframe.com",
    ps: "api-ps4.warframe.com",
    xb: "api-xb1.warframe.com",
    swi: "api-swi.warframe.com",
    mob: "api-mob.warframe.com",
    and: "api-and.warframe.com",
});

const PLAYER_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;
const WARFRAME_USER_DATA_URL = "https://www.warframe.com/api/user-data";
const WARFRAME_COOKIE_URLS = ["https://www.warframe.com/", "https://warframe.com/"];

export function normalizePlatform(raw) {
    const value = String(raw ?? "pc").trim().toLowerCase();
    if (value === "pc" || value === "") return "pc";
    if (value === "ps" || value === "ps4" || value === "ps5" || value === "playstation") return "ps";
    if (value === "xb" || value === "xb1" || value === "xbsx" || value === "xbox") return "xb";
    if (value === "swi" || value === "switch") return "swi";
    if (value === "mob" || value === "mobile") return "mob";
    if (value === "and" || value === "android") return "and";
    return null;
}

export function isAllowedSenderUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return false;
    let parsed;
    try {
        parsed = new URL(rawUrl);
    } catch {
        return false;
    }
    if (
        parsed.protocol === "https:"
        && parsed.hostname === "appl3tree.github.io"
        && (parsed.pathname === "/Tenno-Hub" || parsed.pathname.startsWith("/Tenno-Hub/"))
    ) {
        return true;
    }
    if (parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")) {
        return true;
    }
    return false;
}

export function buildOfficialProfileEndpoint(platform, playerId) {
    const normalizedPlatform = normalizePlatform(platform);
    const trimmedId = String(playerId ?? "").trim();
    if (!normalizedPlatform || !PLAYER_ID_PATTERN.test(trimmedId)) {
        return null;
    }
    const host = OFFICIAL_HOSTS[normalizedPlatform];
    return `https://${host}/cdn/getProfileViewingData.php?playerId=${encodeURIComponent(trimmedId)}`;
}

export async function fetchOfficialProfileForMessage(message, senderUrl, fetchFn = fetch) {
    if (!message || message.type !== "tenno-hub:fetch-official-profile") {
        return { ok: false, error: "Unsupported message type." };
    }
    if (!isAllowedSenderUrl(senderUrl)) {
        return { ok: false, error: "Unauthorized sender origin." };
    }
    const endpoint = buildOfficialProfileEndpoint(message.platform, message.playerId);
    if (!endpoint) {
        return { ok: false, error: "Invalid platform or Account ID." };
    }

    try {
        const response = await fetchFn(endpoint, {
            method: "GET",
            cache: "no-store",
            credentials: "omit",
            headers: { Accept: "application/json" },
        });
        if (!response.ok) {
            return {
                ok: false,
                status: response.status,
                error: `Official Warframe API returned HTTP ${response.status} ${response.statusText}`.trim(),
            };
        }
        const raw = await response.text();
        return { ok: true, status: response.status, raw };
    } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return { ok: false, error: `Could not reach official Warframe API: ${detail}` };
    }
}

function getExtensionRuntimeApi() {
    if (globalThis.browser?.runtime) return { api: globalThis.browser, isPromiseApi: true };
    if (globalThis.chrome?.runtime) return { api: globalThis.chrome, isPromiseApi: false };
    return null;
}

async function readWarframeGidCookie(runtime) {
    if (!runtime?.api?.cookies?.get) return null;
    for (const url of WARFRAME_COOKIE_URLS) {
        try {
            const cookie = runtime.isPromiseApi
                ? await runtime.api.cookies.get({ url, name: "gid" })
                : await new Promise((resolve) => {
                    runtime.api.cookies.get({ url, name: "gid" }, (c) => resolve(c ?? null));
                });
            const candidate = typeof cookie?.value === "string" ? cookie.value.trim() : "";
            if (PLAYER_ID_PATTERN.test(candidate)) {
                return candidate;
            }
        } catch {
            // Try next URL candidate.
        }
    }
    return null;
}

/**
 * Detect the signed-in player's Warframe Account ID without extra user clicks:
 *   1. Try GET https://www.warframe.com/api/user-data (with session cookies).
 *   2. Fall back to reading ONLY the `gid` cookie from https://www.warframe.com/.
 */
export async function detectAccountIdForMessage(message, senderUrl, deps = {}) {
    if (!message || message.type !== "tenno-hub:detect-account-id") {
        return { ok: false, error: "Unsupported message type." };
    }
    if (!isAllowedSenderUrl(senderUrl)) {
        return { ok: false, error: "Unauthorized sender origin." };
    }

    const fetchFn = deps.fetchFn ?? fetch;
    const readGidFn = deps.readGidFn;

    try {
        const res = await fetchFn(WARFRAME_USER_DATA_URL, {
            method: "GET",
            cache: "no-store",
            credentials: "include",
            headers: { Accept: "application/json" },
        });
        if (res.ok) {
            const payload = await res.json();
            const rawId = typeof payload?.user_id === "string"
                ? payload.user_id.trim()
                : typeof payload?.gid === "string"
                    ? payload.gid.trim()
                    : "";
            if (PLAYER_ID_PATTERN.test(rawId)) {
                return { ok: true, playerId: rawId, source: "warframe-user-data" };
            }
        }
    } catch {
        // Fall through to gid cookie lookup.
    }

    const runtime = getExtensionRuntimeApi();
    const gid = readGidFn ? await readGidFn() : await readWarframeGidCookie(runtime);
    if (!gid) {
        return {
            ok: false,
            error: "Could not find your Warframe Account ID. Sign in to https://www.warframe.com in this browser or enter your Account ID manually.",
        };
    }

    return { ok: true, playerId: gid, source: "warframe-gid-cookie" };
}

function dispatchBackgroundMessage(message, sender) {
    const senderUrl = sender?.url ?? sender?.tab?.url ?? "";
    if (message.type === "tenno-hub:fetch-official-profile") {
        return fetchOfficialProfileForMessage(message, senderUrl);
    }
    if (message.type === "tenno-hub:detect-account-id") {
        return detectAccountIdForMessage(message, senderUrl);
    }
    return Promise.resolve({ ok: false, error: "Unsupported message type." });
}

if (globalThis.browser?.runtime?.onMessage) {
    globalThis.browser.runtime.onMessage.addListener((message, sender) => {
        if (
            !message
            || (message.type !== "tenno-hub:fetch-official-profile" && message.type !== "tenno-hub:detect-account-id")
        ) {
            return undefined;
        }
        return dispatchBackgroundMessage(message, sender);
    });
} else if (globalThis.chrome?.runtime?.onMessage) {
    globalThis.chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (
            !message
            || (message.type !== "tenno-hub:fetch-official-profile" && message.type !== "tenno-hub:detect-account-id")
        ) {
            return false;
        }
        void dispatchBackgroundMessage(message, sender).then(sendResponse);
        return true;
    });
}
