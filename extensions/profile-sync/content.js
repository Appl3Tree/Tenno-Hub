(() => {
    const api = globalThis.browser?.runtime?.sendMessage ? globalThis.browser : globalThis.chrome;
    if (!api?.runtime?.sendMessage) return;

    const version = api.runtime.getManifest().version;
    const prefix = "tenno-hub:profile-extension-";
    const routes = new Map([
        ["fetch", { message: "fetch-official-profile", reply: "result", trigger: true }],
        ["detect-id", { message: "detect-account-id", reply: "detect-id-result", trigger: true }],
        ["get-consent-status", { message: "get-consent-status", reply: "get-consent-status-result" }],
        ["revoke-consent", { message: "revoke-consent", reply: "revoke-consent-result" }],
    ]);

    document.documentElement.dataset.tennoHubProfileExtension = "1";
    document.documentElement.dataset.tennoHubProfileExtensionVersion = version;
    window.dispatchEvent(new CustomEvent("tenno-hub:profile-extension-ready"));

    window.addEventListener("message", async (event) => {
        if (event.source !== window || event.origin !== window.location.origin) return;
        const data = event.data;
        if (typeof data?.type !== "string" || !data.type.startsWith(prefix)) return;

        const kind = data.type.slice(prefix.length);
        if (kind === "ping") {
            window.postMessage({ type: `${prefix}pong`, version }, window.location.origin);
            return;
        }

        const route = routes.get(kind);
        if (!route || typeof data.requestId !== "string") return;
        const payload = { type: `tenno-hub:${route.message}` };
        if (route.trigger) payload.trigger = data.trigger === "manual" ? "manual" : "auto";
        if (kind === "fetch") {
            payload.platform = data.platform;
            payload.playerId = data.playerId;
        }

        let result;
        try {
            result = await api.runtime.sendMessage(payload);
        } catch (err) {
            const msg = typeof err?.message === "string" ? err.message : "";
            const invalidated = /context invalidated/i.test(msg);
            result = {
                ok: false,
                code: invalidated ? "EXTENSION_CONTEXT_INVALIDATED" : "EXTENSION_UNREACHABLE",
                error: invalidated
                    ? "The extension was reloaded or updated. Refresh this Tenno Hub tab and try again."
                    : "Could not reach the Tenno Hub Profile Sync extension.",
            };
        }
        window.postMessage({
            type: `${prefix}${route.reply}`,
            requestId: data.requestId,
            ok: result?.ok === true,
            raw: result?.raw,
            playerId: result?.playerId,
            source: result?.source,
            status: result?.status,
            consented: result?.consented,
            code: result?.code,
            retryAt: result?.retryAt,
            error: result?.error,
        }, window.location.origin);
    });
})();
