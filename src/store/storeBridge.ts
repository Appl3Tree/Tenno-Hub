import { useRef, useSyncExternalStore } from "react";
import type { UserStateV2 } from "../domain/models/userState";
import { PERSIST_KEY, PERSIST_VERSION } from "./persistence";
import { scopedStorage } from "./scopedStorageCore";
import type { TrackerStore } from "./store";

type RegisteredTrackerStore = {
    getState: () => TrackerStore;
    subscribe: (listener: () => void) => () => void;
};

const EMPTY_COLD_STATE: UserStateV2 = {
    meta: { schemaVersion: 2, createdAtIso: "", updatedAtIso: "" },
    player: { platform: "PC", accountId: "", displayName: "", masteryRank: null },
    ui: { activePage: "dashboard", expandedGoalNodes: {} },
    prereqs: { completed: {} },
    inventory: { credits: 0, platinum: 0, counts: {} },
    syndicates: [],
    dailyTasks: [],
    resetChecklist: {
        primaryDailyResetKey: "",
        secondaryDailyResetKey: "",
        weeklyMondayResetKey: "",
        weeklyFridayResetKey: "",
        completedPrimaryDailyTaskIds: [],
        completedSecondaryDailyTaskIds: [],
        completedWeeklyMondayTaskIds: [],
        completedWeeklyFridayTaskIds: [],
        timeMode: "utc",
    },
    goals: [],
    mastery: { xpByItem: {}, mastered: {}, overLevelMastered: {} },
    missions: { completesByTag: {}, nodeCompleted: {} },
};

let registeredStore: RegisteredTrackerStore | null = null;
let pendingStoreLoad: Promise<RegisteredTrackerStore> | null = null;
let cachedColdState: UserStateV2 | null = null;
const bridgeListeners = new Set<() => void>();

export function registerTrackerStore(store: RegisteredTrackerStore): void {
    if (registeredStore === store) return;
    registeredStore = store;
    store.subscribe(() => {
        for (const listener of bridgeListeners) listener();
    });
    for (const listener of bridgeListeners) listener();
}

export function ensureTrackerStoreLoaded(): Promise<RegisteredTrackerStore> {
    if (registeredStore) return Promise.resolve(registeredStore);
    if (!pendingStoreLoad) {
        pendingStoreLoad = import("./store")
            .then((mod) => {
                registerTrackerStore(mod.useTrackerStore);
                return mod.useTrackerStore;
            })
            .catch((error) => {
                pendingStoreLoad = null;
                throw error;
            });
    }
    return pendingStoreLoad;
}

function readColdUserState(): UserStateV2 {
    if (cachedColdState) return cachedColdState;
    try {
        const raw = scopedStorage.getItem(PERSIST_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as { version?: unknown; state?: { state?: UserStateV2 } };
            if (parsed?.version === PERSIST_VERSION && parsed.state?.state && typeof parsed.state.state === "object") {
                cachedColdState = parsed.state.state;
                return cachedColdState;
            }
            // Legacy version present: hydrate full store so migrations run cleanly.
            if (parsed && typeof parsed === "object") {
                void ensureTrackerStoreLoaded();
            }
        }
    } catch {
        // Ignore unavailable/corrupt storage during cold read-only snapshot.
    }
    cachedColdState = EMPTY_COLD_STATE;
    return cachedColdState;
}

export function getTrackerUserState(): UserStateV2 {
    return registeredStore ? registeredStore.getState().state : readColdUserState();
}

function subscribeBridge(listener: () => void): () => void {
    bridgeListeners.add(listener);
    return () => {
        bridgeListeners.delete(listener);
    };
}

function shallowEqual(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
        if (!Object.prototype.hasOwnProperty.call(b, key)
            || !Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) {
            return false;
        }
    }
    return true;
}

export function useTrackerUserState<T>(selector: (state: UserStateV2) => T, useShallowCompare = false): T {
    const prevRef = useRef<{ has: boolean; value: T }>({ has: false, value: undefined as T });
    return useSyncExternalStore(
        subscribeBridge,
        () => {
            const next = selector(getTrackerUserState());
            if (useShallowCompare && prevRef.current.has && shallowEqual(prevRef.current.value, next)) {
                return prevRef.current.value;
            }
            prevRef.current = { has: true, value: next };
            return next;
        },
        () => selector(getTrackerUserState()),
    );
}

export function dispatchTrackerAction(action: (store: TrackerStore) => void): void {
    if (registeredStore) {
        action(registeredStore.getState());
        return;
    }
    void ensureTrackerStoreLoaded().then((store) => {
        action(store.getState());
    });
}
