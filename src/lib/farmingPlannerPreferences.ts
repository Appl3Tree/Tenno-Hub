import { useSyncExternalStore } from "react";

export type FarmingAccessibilityMode = "accessible-only" | "prioritize-accessible" | "ignore-prerequisites";

export type FarmingPlannerPreferences = {
    spoilerProtection: boolean;
    accessibilityMode: FarmingAccessibilityMode;
};

export const FARMING_PLANNER_PREFERENCES_KEY = "tnh.farmingPlanner.preferences.v1";

export const DEFAULT_FARMING_PLANNER_PREFERENCES: Readonly<FarmingPlannerPreferences> = {
    spoilerProtection: true,
    accessibilityMode: "prioritize-accessible",
};

const ACCESSIBILITY_MODES = new Set<FarmingAccessibilityMode>([
    "accessible-only",
    "prioritize-accessible",
    "ignore-prerequisites",
]);

type Listener = () => void;
const listeners = new Set<Listener>();
let snapshot: FarmingPlannerPreferences | undefined;

export function parseFarmingPlannerPreferences(value: unknown): FarmingPlannerPreferences {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return { ...DEFAULT_FARMING_PLANNER_PREFERENCES };
    }
    const raw = value as Partial<Record<keyof FarmingPlannerPreferences, unknown>>;
    return {
        spoilerProtection: typeof raw.spoilerProtection === "boolean"
            ? raw.spoilerProtection
            : DEFAULT_FARMING_PLANNER_PREFERENCES.spoilerProtection,
        accessibilityMode: typeof raw.accessibilityMode === "string" && ACCESSIBILITY_MODES.has(raw.accessibilityMode as FarmingAccessibilityMode)
            ? raw.accessibilityMode as FarmingAccessibilityMode
            : DEFAULT_FARMING_PLANNER_PREFERENCES.accessibilityMode,
    };
}

function readPreferences(): FarmingPlannerPreferences {
    if (typeof window === "undefined") return { ...DEFAULT_FARMING_PLANNER_PREFERENCES };
    try {
        const raw = window.localStorage.getItem(FARMING_PLANNER_PREFERENCES_KEY);
        return raw ? parseFarmingPlannerPreferences(JSON.parse(raw)) : { ...DEFAULT_FARMING_PLANNER_PREFERENCES };
    } catch {
        return { ...DEFAULT_FARMING_PLANNER_PREFERENCES };
    }
}

function getSnapshot(): FarmingPlannerPreferences {
    snapshot ??= readPreferences();
    return snapshot;
}

function notify(): void {
    for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent): void {
    if (event.key !== FARMING_PLANNER_PREFERENCES_KEY && event.key !== null) return;
    snapshot = readPreferences();
    notify();
}

export function subscribeFarmingPlannerPreferences(listener: Listener): () => void {
    listeners.add(listener);
    if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
}

export function useFarmingPlannerPreferences(): FarmingPlannerPreferences {
    return useSyncExternalStore(subscribeFarmingPlannerPreferences, getSnapshot, () => DEFAULT_FARMING_PLANNER_PREFERENCES);
}

export function setFarmingPlannerPreferences(patch: Partial<FarmingPlannerPreferences>): FarmingPlannerPreferences {
    const next = parseFarmingPlannerPreferences({ ...getSnapshot(), ...patch });
    snapshot = next;
    try {
        if (typeof window !== "undefined") window.localStorage.setItem(FARMING_PLANNER_PREFERENCES_KEY, JSON.stringify(next));
    } catch {
        // The in-memory preference still applies for this tab when storage is unavailable.
    }
    notify();
    return next;
}

export function resetFarmingPlannerPreferences(): void {
    snapshot = { ...DEFAULT_FARMING_PLANNER_PREFERENCES };
    try {
        if (typeof window !== "undefined") window.localStorage.removeItem(FARMING_PLANNER_PREFERENCES_KEY);
    } catch {
        // Keep the default snapshot for this tab when storage is unavailable.
    }
    notify();
}
