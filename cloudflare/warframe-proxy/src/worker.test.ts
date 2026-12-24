import { describe, expect, it, vi } from "vitest";
import { handleProxyRequest, isOriginAllowed } from "./worker";

const ORIGIN = "https://appl3tree.github.io";

describe("Cloudflare Worker Warframe API proxy", () => {
    it("allows GitHub Pages and loopback dev ports while rejecting other origins", () => {
        expect(isOriginAllowed("https://appl3tree.github.io")).toBe(true);
        expect(isOriginAllowed("http://localhost:5173")).toBe(true);
        expect(isOriginAllowed("http://127.0.0.1:80")).toBe(true);
        expect(isOriginAllowed("https://evil.example.com")).toBe(false);
        expect(isOriginAllowed("https://appl3tree.github.io.evil.com")).toBe(false);
        expect(isOriginAllowed("http://localhost.evil.com:5173")).toBe(false);
    });

    it("rejects disallowed origins with 403 and no Access-Control-Allow-Origin header", async () => {
        const fetchFn = vi.fn();
        const res = await handleProxyRequest(
            new Request("https://proxy.workers.dev/health", { headers: { Origin: "https://evil.example.com" } }),
            {},
            fetchFn as typeof fetch,
        );
        expect(res.status).toBe(403);
        expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it("answers CORS preflight OPTIONS and rejects non-GET methods", async () => {
        const preflight = await handleProxyRequest(
            new Request("https://proxy.workers.dev/profile", {
                method: "OPTIONS",
                headers: { Origin: ORIGIN },
            }),
        );
        expect(preflight.status).toBe(204);
        expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
        expect(preflight.headers.get("Access-Control-Allow-Methods")).toBe("GET, OPTIONS");

        const post = await handleProxyRequest(
            new Request("https://proxy.workers.dev/profile", {
                method: "POST",
                headers: { Origin: ORIGIN },
            }),
        );
        expect(post.status).toBe(405);
        expect(post.headers.get("Allow")).toBe("GET, OPTIONS");
    });

    it("returns health metadata for /health", async () => {
        const res = await handleProxyRequest(
            new Request("https://proxy.workers.dev/health", { headers: { Origin: ORIGIN } }),
        );
        expect(res.status).toBe(200);
        expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
        await expect(res.json()).resolves.toEqual({
            ok: true,
            service: "tenno-hub-warframe-proxy",
            routes: ["/worldstate", "/worldstate/official", "/profile"],
        });
    });

    it("proxies normalized worldstate with edge caching and validated query params", async () => {
        const fetchFn = vi.fn(async () => new Response(JSON.stringify({ timestamp: "2026-12-24T00:00:00.000Z" }), { status: 200 }));
        const res = await handleProxyRequest(
            new Request("https://proxy.workers.dev/worldstate?platform=ps&language=EN", { headers: { Origin: ORIGIN } }),
            {},
            fetchFn as typeof fetch,
        );
        expect(res.status).toBe(200);
        expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
        expect(res.headers.get("Cache-Control")).toContain("s-maxage=60");
        expect(res.headers.get("X-Upstream-Source")).toBe("warframestat");
        expect(fetchFn).toHaveBeenCalledWith(
            "https://api.warframestat.us/ps4?language=en",
            expect.objectContaining({ method: "GET" }),
        );
    });

    it("proxies official DE worldState.php for the requested platform", async () => {
        const fetchFn = vi.fn(async () => new Response(JSON.stringify({ Time: 1766534400, Alerts: [] }), { status: 200 }));
        const res = await handleProxyRequest(
            new Request("https://proxy.workers.dev/worldstate/official?platform=xb", { headers: { Origin: ORIGIN } }),
            {},
            fetchFn as typeof fetch,
        );
        expect(res.status).toBe(200);
        expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
        expect(res.headers.get("X-Upstream-Source")).toBe("warframe-official");
        expect(fetchFn).toHaveBeenCalledWith(
            "https://mobile-xb1.warframe.com/cdn/worldState.php",
            expect.objectContaining({ method: "GET" }),
        );
    });

    it("proxies official DE profile data without edge caching and validates playerId", async () => {
        const fetchFn = vi.fn(async () => new Response(JSON.stringify({ Results: [{ DisplayName: "Tenno", PlayerLevel: 30 }] }), { status: 200 }));
        const okRes = await handleProxyRequest(
            new Request("https://proxy.workers.dev/profile?platform=and&playerId=507f1f77bcf86cd799439011", {
                headers: { Origin: ORIGIN },
            }),
            {},
            fetchFn as typeof fetch,
        );
        expect(okRes.status).toBe(200);
        expect(okRes.headers.get("Cache-Control")).toBe("private, no-store");
        expect(okRes.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
        expect(fetchFn).toHaveBeenCalledWith(
            "https://mobile-and.warframe.com/cdn/getProfileViewingData.php?playerId=507f1f77bcf86cd799439011",
            expect.objectContaining({
                method: "GET",
                cf: { cacheTtl: 0, cacheEverything: false },
            }),
        );

        const badId = await handleProxyRequest(
            new Request("https://proxy.workers.dev/profile?platform=pc&playerId=../etc/passwd", {
                headers: { Origin: ORIGIN },
            }),
            {},
            fetchFn as typeof fetch,
        );
        expect(badId.status).toBe(400);
        expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it("preserves CORS headers when upstream fails or returns HTTP errors", async () => {
        const failingFetch = vi.fn(async () => { throw new Error("network down"); });
        const downRes = await handleProxyRequest(
            new Request("https://proxy.workers.dev/worldstate/official?platform=ps", { headers: { Origin: ORIGIN } }),
            {},
            failingFetch as typeof fetch,
        );
        expect(downRes.status).toBe(502);
        expect(downRes.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
        await expect(downRes.json()).resolves.toMatchObject({
            error: "Upstream Warframe API request failed.",
            detail: "network down",
        });

        const wafFallbackFetch = vi.fn()
            .mockResolvedValueOnce(new Response("", { status: 403, statusText: "Forbidden" }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ Alerts: [{ _id: { $oid: "a1" } }] }), {
                status: 200,
                headers: { "Last-Modified": "Thu, 24 Dec 2026 18:43:02 GMT" },
            }));
        const fallbackRes = await handleProxyRequest(
            new Request("https://proxy.workers.dev/worldstate/official?platform=pc", { headers: { Origin: ORIGIN } }),
            {},
            wafFallbackFetch as typeof fetch,
        );
        expect(fallbackRes.status).toBe(200);
        expect(fallbackRes.headers.get("X-Upstream-Source")).toBe("browse-wf-oracle");
        await expect(fallbackRes.json()).resolves.toMatchObject({
            Time: Math.floor(Date.parse("Thu, 24 Dec 2026 18:43:02 GMT") / 1000),
            Alerts: [{ _id: { $oid: "a1" } }],
        });

        const errorFetch = vi.fn(async () => new Response("unavailable", { status: 503, statusText: "Service Unavailable" }));
        const errRes = await handleProxyRequest(
            new Request("https://proxy.workers.dev/profile?platform=pc&playerId=507f1f77bcf86cd799439011", {
                headers: { Origin: ORIGIN },
            }),
            {},
            errorFetch as typeof fetch,
        );
        expect(errRes.status).toBe(503);
        expect(errRes.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    });
});
