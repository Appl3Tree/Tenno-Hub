const OFFICIAL_HOSTS = Object.freeze({
    pc: "api.warframe.com",
    ps: "api-ps4.warframe.com",
    xb: "api-xb1.warframe.com",
    swi: "api-swi.warframe.com",
    mob: "api-mob.warframe.com",
    and: "api-and.warframe.com",
});

const PLAYER_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;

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

if (globalThis.browser?.runtime?.onMessage) {
    globalThis.browser.runtime.onMessage.addListener((message, sender) => {
        if (!message || message.type !== "tenno-hub:fetch-official-profile") {
            return undefined;
        }
        const senderUrl = sender?.url ?? sender?.tab?.url ?? "";
        return fetchOfficialProfileForMessage(message, senderUrl);
    });
} else if (globalThis.chrome?.runtime?.onMessage) {
    globalThis.chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (!message || message.type !== "tenno-hub:fetch-official-profile") {
            return false;
        }
        const senderUrl = sender?.url ?? sender?.tab?.url ?? "";
        void fetchOfficialProfileForMessage(message, senderUrl).then(sendResponse);
        return true;
    });
}
