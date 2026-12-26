import { useSyncExternalStore } from "react";
import type { WorldStateSnapshot } from "../../lib/worldStateCache";
import { WORLD_STATE_MAX_AGE_MS } from "../../lib/worldStateFreshness";

const WORLD_STATE_CLOCK_SKEW_MS = 60 * 1000;

export type CetusDaylightEvaluation = {
    isDaylight: boolean;
    expiresAt: number | null;
};

const NOT_DAYLIGHT: CetusDaylightEvaluation = { isDaylight: false, expiresAt: null };

export type CetusDaylightSnapshotInput = Pick<WorldStateSnapshot, "fetchedAt"> & {
    data: {
        apiTimestamp?: string | null;
        cetusCycle?: { state?: string | null; expiry?: string | null } | null;
    } | null;
};

/** Verify that a World State snapshot proves fresh, unexpired Cetus daylight; fail closed otherwise. */
export function evaluateCetusDaylightSnapshot(
    snapshot: CetusDaylightSnapshotInput | null | undefined,
    now = Date.now(),
): CetusDaylightEvaluation {
    if (!snapshot?.data || typeof snapshot.fetchedAt !== "number" || !Number.isFinite(snapshot.fetchedAt)) {
        return NOT_DAYLIGHT;
    }
    const { fetchedAt, data } = snapshot;
    if (fetchedAt > now + WORLD_STATE_CLOCK_SKEW_MS || now - fetchedAt > WORLD_STATE_MAX_AGE_MS) {
        return NOT_DAYLIGHT;
    }
    const apiTimestampMs = typeof data.apiTimestamp === "string" ? Date.parse(data.apiTimestamp) : Number.NaN;
    if (!Number.isFinite(apiTimestampMs)
        || apiTimestampMs > now + WORLD_STATE_CLOCK_SKEW_MS
        || now - apiTimestampMs > WORLD_STATE_MAX_AGE_MS) {
        return NOT_DAYLIGHT;
    }
    const cycle = data.cetusCycle;
    if (!cycle || typeof cycle.state !== "string" || cycle.state.trim().toLowerCase() !== "day") {
        return NOT_DAYLIGHT;
    }
    const expiryMs = typeof cycle.expiry === "string" ? Date.parse(cycle.expiry) : Number.NaN;
    if (!Number.isFinite(expiryMs) || now >= expiryMs) {
        return NOT_DAYLIGHT;
    }
    const expiresAt = Math.min(
        expiryMs,
        fetchedAt + WORLD_STATE_MAX_AGE_MS + 1,
        apiTimestampMs + WORLD_STATE_MAX_AGE_MS + 1,
    );
    return { isDaylight: true, expiresAt };
}

export type WorldStateCacheModule = {
    getWorldStateSnapshot: () => CetusDaylightSnapshotInput;
    subscribeWorldState: (listener: () => void) => () => void;
};

export type CetusDaylightStore = {
    subscribe: (listener: () => void) => () => void;
    getSnapshot: () => boolean;
};

/** Create a lazy, single-timer Cetus daylight store backed by the shared World State cache. */
export function createCetusDaylightStore(
    loadWorldStateCache: () => Promise<WorldStateCacheModule> = () => import("../../lib/worldStateCache"),
    now: () => number = () => Date.now(),
): CetusDaylightStore {
    const listeners = new Set<() => void>();
    let worldStateModule: WorldStateCacheModule | null = null;
    let pendingLoad: Promise<void> | null = null;
    let unsubscribeWorldState: (() => void) | null = null;
    let expiryTimer: ReturnType<typeof setTimeout> | null = null;
    let currentDaylight = false;
    let currentExpiresAt: number | null = null;

    function clearExpiryTimer(): void {
        if (expiryTimer !== null) {
            clearTimeout(expiryTimer);
            expiryTimer = null;
        }
    }

    function notify(): void {
        for (const listener of listeners) listener();
    }

    function syncFromWorldState(): void {
        clearExpiryTimer();
        if (listeners.size === 0 || !worldStateModule) {
            currentDaylight = false;
            currentExpiresAt = null;
            return;
        }
        const currentTime = now();
        const evaluation = evaluateCetusDaylightSnapshot(worldStateModule.getWorldStateSnapshot(), currentTime);
        const changed = evaluation.isDaylight !== currentDaylight;
        currentDaylight = evaluation.isDaylight;
        currentExpiresAt = evaluation.expiresAt;
        if (evaluation.isDaylight && evaluation.expiresAt !== null) {
            const delay = Math.max(1, evaluation.expiresAt - currentTime);
            expiryTimer = setTimeout(() => {
                expiryTimer = null;
                syncFromWorldState();
            }, delay);
        }
        if (changed) notify();
    }

    function attachWorldState(mod: WorldStateCacheModule): void {
        if (listeners.size === 0 || unsubscribeWorldState) return;
        unsubscribeWorldState = mod.subscribeWorldState(syncFromWorldState);
        syncFromWorldState();
    }

    function ensureSubscribed(): void {
        if (worldStateModule) {
            attachWorldState(worldStateModule);
            return;
        }
        if (pendingLoad) return;
        pendingLoad = loadWorldStateCache()
            .then((mod) => {
                worldStateModule = mod;
                pendingLoad = null;
                attachWorldState(mod);
            })
            .catch(() => {
                pendingLoad = null;
                if (currentDaylight) {
                    currentDaylight = false;
                    currentExpiresAt = null;
                    notify();
                }
            });
    }

    function teardown(): void {
        clearExpiryTimer();
        if (unsubscribeWorldState) {
            unsubscribeWorldState();
            unsubscribeWorldState = null;
        }
        currentDaylight = false;
        currentExpiresAt = null;
    }

    return {
        subscribe(listener: () => void): () => void {
            listeners.add(listener);
            if (listeners.size === 1) {
                ensureSubscribed();
            }
            return () => {
                listeners.delete(listener);
                if (listeners.size === 0) {
                    teardown();
                }
            };
        },
        getSnapshot(): boolean {
            if (listeners.size === 0 || !currentDaylight || currentExpiresAt === null) return false;
            return now() < currentExpiresAt;
        },
    };
}

function subscribeNoop(): () => void {
    return () => {};
}

function getFalseSnapshot(): boolean {
    return false;
}

const defaultCetusDaylightStore = createCetusDaylightStore();

/** Lazily subscribe to live Cetus daylight only when active Farmable now needs Tusk daylight rows. */
export function useCetusDaylight(enabled: boolean): boolean {
    return useSyncExternalStore(
        enabled ? defaultCetusDaylightStore.subscribe : subscribeNoop,
        enabled ? defaultCetusDaylightStore.getSnapshot : getFalseSnapshot,
        getFalseSnapshot,
    );
}
