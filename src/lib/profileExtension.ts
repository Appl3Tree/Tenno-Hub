import { useSyncExternalStore } from "react";
import { getStorageScope, getStorageScopeEpoch, subscribeStorageScope } from "../store/scopedStorageCore";
import { assertTextWithinImportLimit } from "./importBounds";

export const PROFILE_EXTENSION_DOCS_URL =
    "https://github.com/Appl3Tree/Tenno-Hub/tree/main/extensions/profile-sync";

export const EXT_AUTOSYNC_ENABLED_KEY = "wft_ext_autosync_enabled_v2";
export const EXT_AUTOSYNC_LAST_AT_KEY = "wft_ext_autosync_last_at_v2";
export const EXT_AUTOSYNC_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes
const EXT_AUTOSYNC_HEARTBEAT_MS = 60 * 1000; // 1 minute wake/drift check

const EXTENSION_READY_EVENT = "tenno-hub:profile-extension-ready";
const EXTENSION_PING_TYPE = "tenno-hub:profile-extension-ping";
const EXTENSION_PONG_TYPE = "tenno-hub:profile-extension-pong";
const EXTENSION_FETCH_TYPE = "tenno-hub:profile-extension-fetch";
const EXTENSION_RESULT_TYPE = "tenno-hub:profile-extension-result";
const EXTENSION_DETECT_ID_TYPE = "tenno-hub:profile-extension-detect-id";
const EXTENSION_DETECT_ID_RESULT_TYPE = "tenno-hub:profile-extension-detect-id-result";
const DEFAULT_FETCH_TIMEOUT_MS = 20_000;

export type ExtensionAccountIdResult =
    | { ok: true; playerId: string; source: string }
    | { ok: false; error: string };

type ExtensionListener = () => void;
const listeners = new Set<ExtensionListener>();
const autoSyncListeners = new Set<ExtensionListener>();
let detected = false;
let windowListenersAttached = false;
let autoSyncStorageAttached = false;
let autoSyncInFlight = false;
let autoSyncConsentEpoch = 0;

function autoSyncEnabledKey(uid: string | null = getStorageScope()): string {
    return uid ? `${EXT_AUTOSYNC_ENABLED_KEY}_user_${encodeURIComponent(uid)}` : EXT_AUTOSYNC_ENABLED_KEY;
}

function autoSyncLastAtKey(uid: string | null = getStorageScope()): string {
    return uid ? `${EXT_AUTOSYNC_LAST_AT_KEY}_user_${encodeURIComponent(uid)}` : EXT_AUTOSYNC_LAST_AT_KEY;
}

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

/**
 * Extension auto-sync defaults OFF and requires explicit per-profile opt-in ("1").
 * Read failures fail closed (false) so restricted storage never triggers hidden network lookups.
 */
export function getExtensionAutoSyncEnabled(uid: string | null = getStorageScope()): boolean {
    if (typeof localStorage === "undefined") return false;
    try {
        return localStorage.getItem(autoSyncEnabledKey(uid)) === "1";
    } catch {
        return false;
    }
}

function notifyAutoSyncListeners(): void {
    autoSyncConsentEpoch++;
    for (const listener of autoSyncListeners) listener();
}

function onAutoSyncStorage(event: StorageEvent): void {
    if (event.key === autoSyncEnabledKey() || event.key === null) notifyAutoSyncListeners();
}

export function setExtensionAutoSyncEnabled(enabled: boolean, uid: string | null = getStorageScope()): void {
    if (typeof localStorage !== "undefined") {
        try {
            localStorage.setItem(autoSyncEnabledKey(uid), enabled ? "1" : "0");
        } catch {
            // Ignore storage errors.
        }
    }
    notifyAutoSyncListeners();
}

let unsubscribeScopeForAutoSync: (() => void) | null = null;

export function subscribeExtensionAutoSyncEnabled(listener: ExtensionListener): () => void {
    autoSyncListeners.add(listener);
    if (!autoSyncStorageAttached && typeof window !== "undefined") {
        window.addEventListener("storage", onAutoSyncStorage);
        autoSyncStorageAttached = true;
    }
    unsubscribeScopeForAutoSync ??= subscribeStorageScope(notifyAutoSyncListeners);
    return () => {
        autoSyncListeners.delete(listener);
        if (autoSyncListeners.size === 0) {
            if (autoSyncStorageAttached && typeof window !== "undefined") {
                window.removeEventListener("storage", onAutoSyncStorage);
                autoSyncStorageAttached = false;
            }
            unsubscribeScopeForAutoSync?.();
            unsubscribeScopeForAutoSync = null;
        }
    };
}

export function useExtensionAutoSyncEnabled(): boolean {
    return useSyncExternalStore(
        subscribeExtensionAutoSyncEnabled,
        getExtensionAutoSyncEnabled,
        () => false,
    );
}

export function getLastExtensionAutoSyncAt(uid: string | null = getStorageScope()): number | null {
    if (typeof localStorage === "undefined") return null;
    try {
        const raw = localStorage.getItem(autoSyncLastAtKey(uid));
        if (!raw) return null;
        const parsed = Number(raw);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    } catch {
        return null;
    }
}

export function shouldRunExtensionAutoSync(nowMs = Date.now()): boolean {
    if (!getExtensionAutoSyncEnabled()) return false;
    const last = getLastExtensionAutoSyncAt();
    if (last === null) return true;
    return nowMs - last >= EXT_AUTOSYNC_COOLDOWN_MS;
}

export function getNextExtensionAutoSyncDelayMs(nowMs = Date.now()): number {
    const last = getLastExtensionAutoSyncAt();
    if (last === null) return EXT_AUTOSYNC_COOLDOWN_MS;
    const remaining = EXT_AUTOSYNC_COOLDOWN_MS - (nowMs - last);
    return remaining > 0 ? Math.max(1_000, remaining) : EXT_AUTOSYNC_COOLDOWN_MS;
}

export function recordExtensionAutoSyncAttempt(nowMs = Date.now(), uid: string | null = getStorageScope()): void {
    if (typeof localStorage === "undefined") return;
    try {
        localStorage.setItem(autoSyncLastAtKey(uid), String(Math.floor(nowMs)));
    } catch {
        // Ignore storage errors.
    }
}

/** Test-only reset helper for deterministic unit tests. */
export function _resetProfileExtensionDetectionForTests(): void {
    detected = false;
    autoSyncInFlight = false;
    autoSyncConsentEpoch++;
}

export type ExtensionAutoSyncOutcome =
    | { status: "synced"; timestamp: string; playerId: string }
    | { status: "skipped" }
    | { status: "failed"; error?: string };

export interface ExtensionAutoSyncParams {
    accountId: string;
    platform: string;
    isCurrent?: () => boolean;
    fetchOfficialProfile: (platform: string, accountId: string, isCurrent: () => boolean) => Promise<{ raw: string }>;
    importProfile: (raw: string, options: { expectedAccountId: string; isCurrent: () => boolean }) => Promise<{ ok: boolean; error?: string }>;
    nowMs?: number;
    onSynced?: (timestamp: string) => void;
    onError?: (message: string) => void;
}

/** Known accounts may auto-sync. Discovery always requires a manual preview and Apply. */
export async function runExtensionAutoSync(params: ExtensionAutoSyncParams): Promise<ExtensionAutoSyncOutcome> {
    const nowMs = params.nowMs ?? Date.now();
    const targetId = params.accountId.trim();
    if (!targetId || autoSyncInFlight || !shouldRunExtensionAutoSync(nowMs)) return { status: "skipped" };

    const sessionEpoch = getStorageScopeEpoch();
    const consentEpoch = autoSyncConsentEpoch;
    const isStillCurrentContext = () => sessionEpoch === getStorageScopeEpoch()
        && consentEpoch === autoSyncConsentEpoch && getExtensionAutoSyncEnabled() && params.isCurrent?.() !== false;

    autoSyncInFlight = true;
    try {
        // Local cadence is a scheduling hint. Extension 1.2 owns the cross-tab request limit.
        recordExtensionAutoSyncAttempt(nowMs);
        const official = await params.fetchOfficialProfile(params.platform, targetId, isStillCurrentContext);
        if (!isStillCurrentContext()) return { status: "skipped" };
        const imported = await params.importProfile(official.raw, { expectedAccountId: targetId, isCurrent: isStillCurrentContext });
        if (!isStillCurrentContext()) return { status: "skipped" };
        if (!imported.ok) {
            const errMsg = imported.error || "Profile import rejected the response.";
            params.onError?.(errMsg);
            return { status: "failed", error: errMsg };
        }

        const ts = new Date(nowMs).toLocaleString();
        if (typeof localStorage !== "undefined") {
            try {
                localStorage.setItem("wft_last_profile_import", ts);
            } catch {
                // Ignore storage write failure.
            }
        }
        params.onSynced?.(ts);
        return { status: "synced", timestamp: ts, playerId: targetId };
    } catch (err: unknown) {
        if (!isStillCurrentContext()) {
            return { status: "skipped" };
        }
        const errMsg = err instanceof Error ? err.message : String(err);
        params.onError?.(errMsg);
        return { status: "failed", error: errMsg };
    } finally {
        autoSyncInFlight = false;
    }
}

/**
 * Starts a recurring 15-minute auto-sync scheduler while the tab stays open.
 * Triggers immediately if overdue, reschedules for the exact remaining cooldown,
 * runs a 60s heartbeat to survive OS sleep/timer throttling, and re-checks on
 * tab visibility, window focus, and network reconnect.
 */
export function startExtensionAutoSyncScheduler(
    getParams: () => Omit<ExtensionAutoSyncParams, "nowMs">,
): () => void {
    let stopped = false;
    let nextTimer: ReturnType<typeof setTimeout> | undefined;

    const scheduleNext = () => {
        if (stopped) return;
        clearTimeout(nextTimer);
        const delay = getNextExtensionAutoSyncDelayMs(Date.now());
        nextTimer = setTimeout(() => {
            nextTimer = undefined;
            void trigger();
        }, delay);
    };

    const trigger = async () => {
        if (stopped) return;
        const nowMs = Date.now();
        if ((typeof document === "undefined" || document.visibilityState !== "hidden") && shouldRunExtensionAutoSync(nowMs)) {
            const params = getParams();
            await runExtensionAutoSync({ ...params, nowMs, isCurrent: () => !stopped && params.isCurrent?.() !== false });
        }
        scheduleNext();
    };

    const onWake = () => {
        if (stopped) return;
        if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
        void trigger();
    };

    const heartbeat = setInterval(() => {
        if (stopped) return;
        if (shouldRunExtensionAutoSync(Date.now())) {
            void trigger();
        }
    }, EXT_AUTOSYNC_HEARTBEAT_MS);

    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("visibilitychange", onWake);
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        window.addEventListener("focus", onWake);
        window.addEventListener("online", onWake);
    }

    void trigger();

    return () => {
        stopped = true;
        clearTimeout(nextTimer);
        clearInterval(heartbeat);
        if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
            document.removeEventListener("visibilitychange", onWake);
        }
        if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
            window.removeEventListener("focus", onWake);
            window.removeEventListener("online", onWake);
        }
    };
}

function makeRequestId(override?: string): string {
    if (override) return override;
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Ask the installed extension to detect the user's Warframe Account ID (user-data / gid cookie). */
export function detectAccountIdViaExtension(options?: {
    timeoutMs?: number;
    requestId?: string;
}): Promise<ExtensionAccountIdResult> {
    if (typeof window === "undefined") {
        return Promise.resolve({ ok: false, error: "Browser environment required." });
    }

    const requestId = makeRequestId(options?.requestId);
    const timeoutMs = options?.timeoutMs ?? 8_000;

    return new Promise<ExtensionAccountIdResult>((resolve) => {
        const timer = setTimeout(() => {
            cleanup();
            resolve({ ok: false, error: "Timed out waiting for Account ID detection from extension." });
        }, timeoutMs);

        function cleanup(): void {
            clearTimeout(timer);
            window.removeEventListener("message", handleResult);
        }

        function handleResult(event: MessageEvent): void {
            if (event.source !== window || event.origin !== window.location.origin) return;
            const data: unknown = event.data;
            if (!data || typeof data !== "object") return;
            if (!("type" in data) || data.type !== EXTENSION_DETECT_ID_RESULT_TYPE) return;
            if (!("requestId" in data) || data.requestId !== requestId) return;

            cleanup();

            const ok = "ok" in data && data.ok === true;
            const playerId = "playerId" in data && typeof data.playerId === "string" ? data.playerId.trim() : "";
            const source = "source" in data && typeof data.source === "string" ? data.source : "extension";
            if (ok && playerId) {
                resolve({ ok: true, playerId, source });
                return;
            }
            const errMsg = "error" in data && typeof data.error === "string" && data.error.trim()
                ? data.error
                : "Could not detect Warframe Account ID.";
            resolve({ ok: false, error: errMsg });
        }

        window.addEventListener("message", handleResult);
        window.postMessage(
            { type: EXTENSION_DETECT_ID_TYPE, requestId, trigger: "manual" },
            window.location.origin,
        );
    });
}

/** Request raw official DE profile JSON from the optional companion browser extension. */
export function requestOfficialProfileRawViaExtension(
    platform: string,
    accountId: string,
    options?: {
        timeoutMs?: number;
        requestId?: string;
        trigger?: "auto" | "manual";
    },
): Promise<string> {
    const id = accountId.trim();
    if (!id) {
        return Promise.reject(new Error("Account ID is required."));
    }
    if (typeof window === "undefined") {
        return Promise.reject(new Error("The optional profile sync extension is only available in a browser."));
    }

    const requestId = makeRequestId(options?.requestId);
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
            try {
                assertTextWithinImportLimit(raw, "Official profile response");
            } catch (sizeError: unknown) {
                reject(sizeError instanceof Error ? sizeError : new Error("Official profile response exceeds size limit."));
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
                trigger: options?.trigger ?? "manual",
            },
            window.location.origin,
        );
    });
}
