import { useSyncExternalStore } from "react";
import type { VaultTrader } from "../../lib/worldStateCache";
import { isFreshTimedWorldStateEntry, WORLD_STATE_MAX_AGE_MS } from "../../lib/worldStateFreshness";

export type LiveVaultTraderSnapshotInput = {
    data: {
        vaultTrader?: VaultTrader | null;
    } | null;
};

export type LiveVaultTraderEvaluation = {
    vaultTrader: VaultTrader | null;
    expiresAt: number | null;
};

/** Resolve a fresh, active Varzia Prime Resurgence snapshot and its next expiry boundary. */
export function evaluateLiveVaultTraderSnapshot(
    snapshot: LiveVaultTraderSnapshotInput | null | undefined,
    now = Date.now(),
): LiveVaultTraderEvaluation {
    const vaultTrader = snapshot?.data?.vaultTrader ?? null;
    if (!isFreshTimedWorldStateEntry(vaultTrader, now) || !vaultTrader) {
        return { vaultTrader: null, expiresAt: null };
    }
    const observed = Date.parse(vaultTrader.observedAt!);
    const expiry = Date.parse(vaultTrader.expiry!);
    return {
        vaultTrader,
        expiresAt: Math.min(expiry, observed + WORLD_STATE_MAX_AGE_MS + 1),
    };
}

export type LiveVaultTraderCacheModule = {
    getWorldStateSnapshot: () => LiveVaultTraderSnapshotInput;
    subscribeWorldState: (listener: () => void) => () => void;
};

export type LiveVaultTraderStore = {
    subscribe: (listener: () => void) => () => void;
    getSnapshot: () => VaultTrader | null;
};

/** Create a lazy, single-subscription Varzia Prime Resurgence store backed by the shared World State cache. */
export function createLiveVaultTraderStore(
    loadWorldStateCache: () => Promise<LiveVaultTraderCacheModule> = () => import("../../lib/worldStateCache"),
    now: () => number = () => Date.now(),
): LiveVaultTraderStore {
    const listeners = new Set<() => void>();
    let worldStateModule: LiveVaultTraderCacheModule | null = null;
    let pendingLoad: Promise<void> | null = null;
    let unsubscribeWorldState: (() => void) | null = null;
    let expiryTimer: ReturnType<typeof setTimeout> | null = null;
    let currentVaultTrader: VaultTrader | null = null;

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
            currentVaultTrader = null;
            return;
        }
        const currentTime = now();
        const evaluation = evaluateLiveVaultTraderSnapshot(worldStateModule.getWorldStateSnapshot(), currentTime);
        const changed = evaluation.vaultTrader !== currentVaultTrader;
        currentVaultTrader = evaluation.vaultTrader;
        if (evaluation.vaultTrader && evaluation.expiresAt !== null) {
            const delay = Math.max(1, evaluation.expiresAt - currentTime);
            expiryTimer = setTimeout(() => {
                expiryTimer = null;
                syncFromWorldState();
            }, delay);
        }
        if (changed) notify();
    }

    function attachWorldState(mod: LiveVaultTraderCacheModule): void {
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
                attachWorldState(mod);
            })
            .catch(() => {
                // Keep fail-closed null state if the lazy World State module fails to load.
            })
            .finally(() => {
                pendingLoad = null;
            });
    }

    return {
        subscribe(listener: () => void): () => void {
            listeners.add(listener);
            ensureSubscribed();
            return () => {
                listeners.delete(listener);
                if (listeners.size === 0) {
                    clearExpiryTimer();
                    if (unsubscribeWorldState) {
                        unsubscribeWorldState();
                        unsubscribeWorldState = null;
                    }
                    currentVaultTrader = null;
                }
            };
        },
        getSnapshot(): VaultTrader | null {
            return currentVaultTrader;
        },
    };
}

const defaultLiveVaultTraderStore = createLiveVaultTraderStore();
const NOOP_SUBSCRIBE = () => () => {};
const ALWAYS_NULL = () => null;

/** Subscribe to live Varzia Prime Resurgence offers only when relic opening routes are present. */
export function useLiveVaultTrader(enabled: boolean): VaultTrader | null {
    return useSyncExternalStore(
        enabled ? defaultLiveVaultTraderStore.subscribe : NOOP_SUBSCRIBE,
        enabled ? defaultLiveVaultTraderStore.getSnapshot : ALWAYS_NULL,
        ALWAYS_NULL,
    );
}
