export type WorldStateTabId = "overview" | "fissures" | "missions" | "activities" | "traders";

export interface WorldStateNavigationTarget {
    tab: WorldStateTabId;
    anchor?: string;
}

let pendingTarget: WorldStateNavigationTarget | null = null;

export function setPendingWorldStateTarget(target: WorldStateNavigationTarget): void {
    pendingTarget = target;
}

export function consumePendingWorldStateTarget(): WorldStateNavigationTarget | null {
    const target = pendingTarget;
    pendingTarget = null;
    return target;
}
