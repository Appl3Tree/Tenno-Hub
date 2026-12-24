export interface ProxyEnv {
    readonly ALLOWED_ORIGINS?: string;
}

type OfficialPlatformKey = "pc" | "ps" | "xb" | "swi" | "mob" | "and";
type WarframeStatPlatformKey = "pc" | "ps4" | "xb1" | "swi";

interface CloudflareRequestInit extends RequestInit {
    readonly cf?: {
        readonly cacheTtl?: number;
        readonly cacheEverything?: boolean;
    };
}

const DEFAULT_ALLOWED_ORIGINS = "https://appl3tree.github.io,http://localhost,http://127.0.0.1";

// DE's api*.warframe.com hosts sit behind Akamai WAF and return 403 to non-browser /
// Cloudflare egress IPs. The official mobile*.warframe.com CDN mirrors serve the exact
// same /cdn/worldState.php and /cdn/getProfileViewingData.php JSON without the WAF block.
const OFFICIAL_HOSTS: Record<OfficialPlatformKey, string> = {
    pc: "mobile.warframe.com",
    ps: "mobile-ps4.warframe.com",
    xb: "mobile-xb1.warframe.com",
    swi: "mobile-swi.warframe.com",
    mob: "mobile-mob.warframe.com",
    and: "mobile-and.warframe.com",
};

const WORLD_STATE_CACHE_SECONDS = 60;
const WORLD_STATE_CLIENT_MAX_AGE_SECONDS = 30;
const ORACLE_OFFICIAL_WORLD_STATE_URL = "https://oracle.browse.wf/worldState.min.json";
const PLAYER_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;
const LANGUAGE_PATTERN = /^[a-z]{2}(?:-[a-z]{2})?$/i;

function parseAllowedOrigins(raw: string | undefined): string[] {
    return (raw ?? DEFAULT_ALLOWED_ORIGINS)
        .split(",")
        .map((entry) => entry.trim().replace(/\/+$/, ""))
        .filter(Boolean);
}

export function isOriginAllowed(origin: string | null, rawAllowedOrigins?: string): boolean {
    if (!origin) return true;
    const normalizedOrigin = origin.trim().replace(/\/+$/, "");
    let parsedOrigin: URL;
    try {
        parsedOrigin = new URL(normalizedOrigin);
    } catch {
        return false;
    }

    for (const allowed of parseAllowedOrigins(rawAllowedOrigins)) {
        if (allowed === normalizedOrigin) return true;
        if (
            (allowed === "http://localhost" || allowed === "http://127.0.0.1") &&
            parsedOrigin.protocol === "http:" &&
            parsedOrigin.hostname === allowed.slice("http://".length)
        ) {
            return true;
        }
    }
    return false;
}

function buildCorsHeaders(origin: string | null): Headers {
    const headers = new Headers();
    headers.set("X-Content-Type-Options", "nosniff");
    if (origin) {
        headers.set("Access-Control-Allow-Origin", origin);
        headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
        headers.set("Access-Control-Allow-Headers", "Accept");
        headers.set("Access-Control-Max-Age", "86400");
        headers.set("Vary", "Origin");
    }
    return headers;
}

function jsonResponse(
    payload: unknown,
    status: number,
    origin: string | null,
    extraHeaders?: Record<string, string>,
): Response {
    const headers = buildCorsHeaders(origin);
    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set("Cache-Control", "no-store");
    if (extraHeaders) {
        for (const [key, value] of Object.entries(extraHeaders)) {
            headers.set(key, value);
        }
    }
    return new Response(JSON.stringify(payload), { status, headers });
}

function normalizeOfficialPlatform(raw: string | null): OfficialPlatformKey | null {
    const value = (raw ?? "pc").trim().toLowerCase();
    switch (value) {
        case "":
        case "pc":
            return "pc";
        case "ps":
        case "ps4":
        case "ps5":
        case "playstation":
            return "ps";
        case "xb":
        case "xb1":
        case "xbsx":
        case "xbox":
            return "xb";
        case "swi":
        case "switch":
            return "swi";
        case "mob":
        case "mobile":
            return "mob";
        case "and":
        case "android":
            return "and";
        default:
            return null;
    }
}

function normalizeWarframeStatPlatform(raw: string | null): WarframeStatPlatformKey | null {
    const value = (raw ?? "pc").trim().toLowerCase();
    switch (value) {
        case "":
        case "pc":
            return "pc";
        case "ps":
        case "ps4":
        case "ps5":
        case "playstation":
            return "ps4";
        case "xb":
        case "xb1":
        case "xbsx":
        case "xbox":
            return "xb1";
        case "swi":
        case "switch":
            return "swi";
        default:
            return null;
    }
}

async function proxyJsonUpstream(
    upstreamUrl: string,
    origin: string | null,
    options: {
        sourceLabel: string;
        cacheControl: string;
        edgeCacheTtlSeconds: number;
    },
    fetchFn: typeof fetch,
): Promise<Response> {
    const init: CloudflareRequestInit = {
        method: "GET",
        headers: {
            Accept: "application/json",
            "User-Agent": "Tenno-Hub-Warframe-Proxy/1.0",
        },
        cf: options.edgeCacheTtlSeconds > 0
            ? { cacheTtl: options.edgeCacheTtlSeconds, cacheEverything: true }
            : { cacheTtl: 0, cacheEverything: false },
    };

    let upstream: Response;
    try {
        upstream = await fetchFn(upstreamUrl, init);
    } catch (error: unknown) {
        const detail = error instanceof Error ? error.message : String(error);
        return jsonResponse(
            { error: "Upstream Warframe API request failed.", detail },
            502,
            origin,
            { "X-Upstream-Source": options.sourceLabel },
        );
    }

    const body = await upstream.text();
    const headers = buildCorsHeaders(origin);
    headers.set("X-Upstream-Source", options.sourceLabel);

    if (!upstream.ok) {
        headers.set("Content-Type", "application/json; charset=utf-8");
        headers.set("Cache-Control", "no-store");
        return new Response(
            JSON.stringify({
                error: `Upstream returned ${upstream.status} ${upstream.statusText}`.trim(),
                upstreamStatus: upstream.status,
            }),
            { status: upstream.status >= 400 ? upstream.status : 502, headers },
        );
    }

    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set("Cache-Control", options.cacheControl);
    return new Response(body, { status: 200, headers });
}

async function proxyOracleWorldStateFallback(
    origin: string | null,
    fetchFn: typeof fetch,
): Promise<Response> {
    const init: CloudflareRequestInit = {
        method: "GET",
        headers: {
            Accept: "application/json",
            "User-Agent": "Tenno-Hub-Warframe-Proxy/1.0",
        },
        cf: { cacheTtl: WORLD_STATE_CACHE_SECONDS, cacheEverything: true },
    };

    let upstream: Response;
    try {
        upstream = await fetchFn(ORACLE_OFFICIAL_WORLD_STATE_URL, init);
    } catch (error: unknown) {
        const detail = error instanceof Error ? error.message : String(error);
        return jsonResponse(
            { error: "Upstream Warframe API request failed.", detail },
            502,
            origin,
            { "X-Upstream-Source": "browse-wf-oracle" },
        );
    }

    if (!upstream.ok) {
        return jsonResponse(
            {
                error: `Upstream returned ${upstream.status} ${upstream.statusText}`.trim(),
                upstreamStatus: upstream.status,
            },
            upstream.status >= 400 ? upstream.status : 502,
            origin,
            { "X-Upstream-Source": "browse-wf-oracle" },
        );
    }

    let parsed: unknown;
    try {
        parsed = await upstream.json();
    } catch {
        return jsonResponse(
            { error: "Official worldState mirror returned invalid JSON." },
            502,
            origin,
            { "X-Upstream-Source": "browse-wf-oracle" },
        );
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return jsonResponse(
            { error: "Official worldState mirror returned unexpected payload." },
            502,
            origin,
            { "X-Upstream-Source": "browse-wf-oracle" },
        );
    }

    const record = parsed as Record<string, unknown>;
    if (typeof record.Time !== "number" || !Number.isFinite(record.Time)) {
        const headerDate = upstream.headers.get("Last-Modified") ?? upstream.headers.get("Date");
        const parsedMs = headerDate ? Date.parse(headerDate) : NaN;
        const epochSeconds = Number.isFinite(parsedMs) ? Math.floor(parsedMs / 1000) : Math.floor(Date.now() / 1000);
        record.Time = epochSeconds;
    }

    const headers = buildCorsHeaders(origin);
    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set(
        "Cache-Control",
        `public, max-age=${WORLD_STATE_CLIENT_MAX_AGE_SECONDS}, s-maxage=${WORLD_STATE_CACHE_SECONDS}`,
    );
    headers.set("X-Upstream-Source", "browse-wf-oracle");
    return new Response(JSON.stringify(record), { status: 200, headers });
}

export async function handleProxyRequest(
    request: Request,
    env: ProxyEnv = {},
    fetchFn: typeof fetch = fetch,
): Promise<Response> {
    const origin = request.headers.get("Origin");
    const allowed = isOriginAllowed(origin, env.ALLOWED_ORIGINS);
    if (!allowed) {
        return jsonResponse({ error: "Origin not allowed." }, 403, null);
    }

    if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
    }

    if (request.method !== "GET") {
        return jsonResponse(
            { error: "Method not allowed. Use GET." },
            405,
            origin,
            { Allow: "GET, OPTIONS" },
        );
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    if (pathname === "/health" || pathname === "/") {
        return jsonResponse(
            {
                ok: true,
                service: "tenno-hub-warframe-proxy",
                routes: ["/worldstate", "/worldstate/official", "/profile"],
            },
            200,
            origin,
        );
    }

    if (pathname === "/worldstate") {
        const platform = normalizeWarframeStatPlatform(url.searchParams.get("platform"));
        if (!platform) {
            return jsonResponse({ error: "Unsupported platform. Use pc, ps4, xb1, or swi." }, 400, origin);
        }
        const rawLanguage = (url.searchParams.get("language") ?? "en").trim();
        if (!LANGUAGE_PATTERN.test(rawLanguage)) {
            return jsonResponse({ error: "Invalid language parameter." }, 400, origin);
        }
        const upstreamUrl = `https://api.warframestat.us/${platform}?language=${encodeURIComponent(rawLanguage.toLowerCase())}`;
        return proxyJsonUpstream(
            upstreamUrl,
            origin,
            {
                sourceLabel: "warframestat",
                cacheControl: `public, max-age=${WORLD_STATE_CLIENT_MAX_AGE_SECONDS}, s-maxage=${WORLD_STATE_CACHE_SECONDS}`,
                edgeCacheTtlSeconds: WORLD_STATE_CACHE_SECONDS,
            },
            fetchFn,
        );
    }

    if (pathname === "/worldstate/official") {
        const platform = normalizeOfficialPlatform(url.searchParams.get("platform"));
        if (!platform) {
            return jsonResponse({ error: "Unsupported platform. Use pc, ps, xb, swi, mob, or and." }, 400, origin);
        }
        const upstreamUrl = `https://${OFFICIAL_HOSTS[platform]}/cdn/worldState.php`;
        const primary = await proxyJsonUpstream(
            upstreamUrl,
            origin,
            {
                sourceLabel: "warframe-official",
                cacheControl: `public, max-age=${WORLD_STATE_CLIENT_MAX_AGE_SECONDS}, s-maxage=${WORLD_STATE_CACHE_SECONDS}`,
                edgeCacheTtlSeconds: WORLD_STATE_CACHE_SECONDS,
            },
            fetchFn,
        );
        if (primary.ok || platform !== "pc") {
            return primary;
        }
        return proxyOracleWorldStateFallback(origin, fetchFn);
    }

    if (pathname === "/profile") {
        const platform = normalizeOfficialPlatform(url.searchParams.get("platform"));
        if (!platform) {
            return jsonResponse({ error: "Unsupported platform. Use pc, ps, xb, swi, mob, or and." }, 400, origin);
        }
        const playerId = (url.searchParams.get("playerId") ?? "").trim();
        if (!PLAYER_ID_PATTERN.test(playerId)) {
            return jsonResponse({ error: "Valid playerId query parameter is required." }, 400, origin);
        }
        const upstreamUrl = `https://${OFFICIAL_HOSTS[platform]}/cdn/getProfileViewingData.php?playerId=${encodeURIComponent(playerId)}`;
        return proxyJsonUpstream(
            upstreamUrl,
            origin,
            {
                sourceLabel: "warframe-official",
                cacheControl: "private, no-store",
                edgeCacheTtlSeconds: 0,
            },
            fetchFn,
        );
    }

    return jsonResponse({ error: "Not found." }, 404, origin);
}

const worker = {
    fetch(request: Request, env: ProxyEnv): Promise<Response> {
        return handleProxyRequest(request, env);
    },
};

export default worker;
