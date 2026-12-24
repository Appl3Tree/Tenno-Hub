import { useSyncExternalStore } from "react";

export const PROFILE_EXTENSION_DOCS_URL =
    "https://github.com/Appl3Tree/Tenno-Hub/tree/main/extensions/profile-sync";

const EXTENSION_READY_EVENT = "tenno-hub:profile-extension-ready";
const EXTENSION_PING_TYPE = "tenno-hub:profile-extension-ping";
const EXTENSION_PONG_TYPE = "tenno-hub:profile-extension-pong";
const EXTENSION_FETCH_TYPE = "tenno-hub:profile-extension-fetch";
const EXTENSION_RESULT_TYPE = "tenno-hub:profile-extension-result";
const DEFAULT_FETCH_TIMEOUT_MS = 20_000;

type ExtensionListener = () => void;
const listeners = new Set<ExtensionListener>();
let detected = false;
let windowListenersAttached = false;

export function isProfileExtensionInstalled(): boolean {
    if (detected) return true;
    if (typeof document !== "undefined" && document.documentElement?.dataset?.tennoHubProfileExtension === "1") {
        detected = true;
        return true;
    }
    return false;
}

function notifyInstalled(): void {
    if (detected) return;
    detected = true;
    for (const listener of listeners) listener();
}

function onReadyEvent(): void {
    notifyInstalled();
}

function onWindowMessage(event: MessageEvent): void {
    if (typeof window === "undefined") return;
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data: unknown = event.data;
    if (!data || typeof data !== "object" || !("type" in data)) return;
    if (data.type === EXTENSION_PONG_TYPE) {
        notifyInstalled();
    }
}

export function subscribeProfileExtensionInstalled(listener: ExtensionListener): () => void {
    listeners.add(listener);
    if (!windowListenersAttached && typeof window !== "undefined") {
        window.addEventListener(EXTENSION_READY_EVENT, onReadyEvent);
        window.addEventListener("message", onWindowMessage);
        windowListenersAttached = true;
        if (!isProfileExtensionInstalled()) {
            window.postMessage({ type: EXTENSION_PING_TYPE }, window.location.origin);
        }
    }
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && windowListenersAttached && typeof window !== "undefined") {
            window.removeEventListener(EXTENSION_READY_EVENT, onReadyEvent);
            window.removeEventListener("message", onWindowMessage);
            windowListenersAttached = false;
        }
    };
}

export function useProfileExtensionInstalled(): boolean {
    return useSyncExternalStore(
        subscribeProfileExtensionInstalled,
        isProfileExtensionInstalled,
        () => false,
    );
}

/** Test-only reset helper for deterministic unit tests. */
export function _resetProfileExtensionDetectionForTests(): void {
    detected = false;
}

/** Request raw official DE profile JSON from the optional companion browser extension. */
export function requestOfficialProfileRawViaExtension(
    platform: string,
    accountId: string,
    options?: {
        timeoutMs?: number;
        requestId?: string;
    },
): Promise<string> {
    const id = accountId.trim();
    if (!id) {
        return Promise.reject(new Error("Account ID is required."));
    }
    if (typeof window === "undefined") {
        return Promise.reject(new Error("The optional profile sync extension is only available in a browser."));
    }

    const requestId = options?.requestId
        ?? (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
    const timeoutMs = options?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;

    return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error("Timed out waiting for the Tenno Hub Official Profile Sync extension."));
        }, timeoutMs);

        function cleanup(): void {
            clearTimeout(timer);
            window.removeEventListener("message", handleResult);
        }

        function handleResult(event: MessageEvent): void {
            if (event.source !== window || event.origin !== window.location.origin) return;
            const data: unknown = event.data;
            if (!data || typeof data !== "object") return;
            if (!("type" in data) || data.type !== EXTENSION_RESULT_TYPE) return;
            if (!("requestId" in data) || data.requestId !== requestId) return;

            cleanup();

            const ok = "ok" in data && data.ok === true;
            if (!ok) {
                const errMsg = "error" in data && typeof data.error === "string" && data.error.trim()
                    ? data.error
                    : "Extension could not fetch official profile data.";
                reject(new Error(errMsg));
                return;
            }

            const raw = "raw" in data && typeof data.raw === "string" ? data.raw : "";
            if (!raw.trim()) {
                reject(new Error("Official profile response was empty."));
                return;
            }
            resolve(raw);
        }

        window.addEventListener("message", handleResult);
        window.postMessage(
            {
                type: EXTENSION_FETCH_TYPE,
                requestId,
                platform,
                playerId: id,
            },
            window.location.origin,
        );
    });
}
