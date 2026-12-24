(() => {
    const firefoxApi = globalThis.browser?.runtime?.sendMessage ? globalThis.browser : null;
    const chromeApi = !firefoxApi && globalThis.chrome?.runtime?.sendMessage ? globalThis.chrome : null;
    if (!firefoxApi && !chromeApi) return;

    document.documentElement.dataset.tennoHubProfileExtension = "1";
    window.dispatchEvent(new CustomEvent("tenno-hub:profile-extension-ready"));

    const sendToBackground = (payload, onDone) => {
        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            onDone(result);
        };
        try {
            if (firefoxApi) {
                firefoxApi.runtime.sendMessage(payload).then(finish, (err) => {
                    finish({ ok: false, error: err instanceof Error ? err.message : String(err) });
                });
            } else if (chromeApi) {
                chromeApi.runtime.sendMessage(payload, (response) => {
                    const lastErr = chromeApi.runtime.lastError;
                    if (lastErr) {
                        finish({ ok: false, error: lastErr.message || "Extension request failed." });
                    } else {
                        finish(response);
                    }
                });
            }
        } catch (err) {
            finish({ ok: false, error: err instanceof Error ? err.message : String(err) });
        }
    };

    window.addEventListener("message", (event) => {
        if (event.source !== window || event.origin !== window.location.origin) return;
        const data = event.data;
        if (!data || typeof data !== "object") return;

        if (data.type === "tenno-hub:profile-extension-ping") {
            window.postMessage(
                { type: "tenno-hub:profile-extension-pong", version: "1.1.0" },
                window.location.origin,
            );
            return;
        }

        if (data.type === "tenno-hub:profile-extension-detect-id" && typeof data.requestId === "string") {
            const requestId = data.requestId;
            sendToBackground({ type: "tenno-hub:detect-account-id" }, (result) => {
                window.postMessage(
                    {
                        type: "tenno-hub:profile-extension-detect-id-result",
                        requestId,
                        ok: Boolean(result?.ok),
                        playerId: typeof result?.playerId === "string" ? result.playerId : undefined,
                        source: typeof result?.source === "string" ? result.source : undefined,
                        error: typeof result?.error === "string" ? result.error : undefined,
                    },
                    window.location.origin,
                );
            });
            return;
        }

        if (data.type !== "tenno-hub:profile-extension-fetch" || typeof data.requestId !== "string") {
            return;
        }

        const requestId = data.requestId;
        sendToBackground(
            {
                type: "tenno-hub:fetch-official-profile",
                platform: data.platform,
                playerId: data.playerId,
            },
            (result) => {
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
            },
        );
    });
})();
