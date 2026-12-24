(() => {
    const extensionApi = globalThis.browser ?? globalThis.chrome;
    if (!extensionApi?.runtime?.sendMessage) return;

    document.documentElement.dataset.tennoHubProfileExtension = "1";
    window.dispatchEvent(new CustomEvent("tenno-hub:profile-extension-ready"));

    window.addEventListener("message", (event) => {
        if (event.source !== window || event.origin !== window.location.origin) return;
        const data = event.data;
        if (!data || typeof data !== "object") return;

        if (data.type === "tenno-hub:profile-extension-ping") {
            window.postMessage(
                { type: "tenno-hub:profile-extension-pong", version: "1.0.0" },
                window.location.origin,
            );
            return;
        }

        if (data.type !== "tenno-hub:profile-extension-fetch" || typeof data.requestId !== "string") {
            return;
        }

        const requestId = data.requestId;
        let settled = false;
        const postResult = (result) => {
            if (settled) return;
            settled = true;
            window.postMessage(
                {
                    type: "tenno-hub:profile-extension-result",
                    requestId,
                    ok: Boolean(result?.ok),
                    raw: typeof result?.raw === "string" ? result.raw : undefined,
                    status: typeof result?.status === "number" ? result.status : undefined,
                    error: typeof result?.error === "string" ? result.error : undefined,
                },
                window.location.origin,
            );
        };

        try {
            const maybePromise = extensionApi.runtime.sendMessage(
                {
                    type: "tenno-hub:fetch-official-profile",
                    platform: data.platform,
                    playerId: data.playerId,
                },
                (response) => {
                    const lastErr = extensionApi.runtime.lastError;
                    if (lastErr) {
                        postResult({ ok: false, error: lastErr.message || "Extension request failed." });
                    } else if (response !== undefined) {
                        postResult(response);
                    }
                },
            );
            if (maybePromise && typeof maybePromise.then === "function") {
                maybePromise.then(postResult, (err) => {
                    postResult({ ok: false, error: err instanceof Error ? err.message : String(err) });
                });
            }
        } catch (err) {
            postResult({ ok: false, error: err instanceof Error ? err.message : String(err) });
        }
    });
})();
