import type { PageKey } from "../domain/models/userState";

type PageLoader = () => Promise<unknown>;

const chunkPromises = new Map<string, Promise<unknown>>();

function hasPersistedDynamicInventoryState(): boolean {
    if (typeof window === "undefined") return false;
    try {
        const raw = window.localStorage.getItem("wf_tracker_state_v3");
        if (!raw) return false;
        const parsed = JSON.parse(raw) as {
            state?: {
                state?: {
                    prereqs?: { completed?: Record<string, boolean> };
                    inventory?: { counts?: Record<string, number> };
                    goals?: Array<{ isActive?: boolean; type?: string }>;
                };
            };
        };
        const st =
            parsed?.state?.state ??
            (parsed as { state?: { prereqs?: { completed?: Record<string, boolean> }; inventory?: { counts?: Record<string, number> }; goals?: Array<{ isActive?: boolean; type?: string }> } })?.state;
        if (!st) return false;
        if (st.prereqs?.completed && Object.keys(st.prereqs.completed).length > 0) return true;
        if (st.inventory?.counts && Object.values(st.inventory.counts).some((v) => Number(v) > 0)) return true;
        if (Array.isArray(st.goals) && st.goals.some((g) => Boolean(g) && g.isActive !== false)) return true;
        return false;
    } catch {
        return false;
    }
}

export const PAGE_LOADERS = {
    dashboard: () => import("../pages/Dashboard"),
    account_profile: () => import("../pages/AccountProfile"),
    world_state: () => import("../pages/WorldState"),
    inventory: async () => {
        const modPromise = import("../pages/Inventory");
        if (hasPersistedDynamicInventoryState()) {
            const heavyPromise = import("../pages/inventory/inventoryHeavyModules").then((m) =>
                m.loadInventoryHeavyCatalogModules(),
            );
            await Promise.all([modPromise, heavyPromise]);
        }
        return modPromise;
    },
    arcanes: () => import("../pages/Arcanes"),
    starchart: () => import("../pages/StarChart"),
    prereqs: () => import("../pages/Prerequisites"),
    syndicates: () => import("../pages/Syndicates"),
    goals: () => import("../pages/Goals"),
    mastery: () => import("../pages/Mastery"),
    requirements: () => import("../pages/Requirements"),
    handbook: () => import("../pages/Handbook"),
    imports: () => import("../pages/Imports"),
    settings: () => import("../pages/Settings"),
    mods: () => import("../pages/Mods"),
    challenges: () => import("../pages/Challenges"),
    intrinsics: () => import("../pages/Intrinsics"),
    relic_planner: () => import("../pages/Relics"),
    build_planner: () => import("../pages/BuildPlanner"),
    portau_solver: () => import("../pages/tools/PortauSolver"),
    komi_solver: () => import("../pages/tools/KomiSolver"),
    search_detail: () => import("../pages/SearchDetail"),
} as const satisfies Record<string, PageLoader>;

const PAGE_KEY_TO_LOADER: Record<PageKey, keyof typeof PAGE_LOADERS> = {
    dashboard: "dashboard",
    account_profile: "account_profile",
    world_state: "world_state",
    search_detail: "search_detail",
    inventory: "inventory",
    arcanes: "arcanes",
    starchart: "starchart",
    prereqs: "prereqs",
    syndicates: "syndicates",
    goals: "goals",
    mastery: "mastery",
    requirements: "requirements",
    handbook: "handbook",
    imports: "imports",
    settings: "settings",
    diagnostics: "settings",
    mods: "mods",
    challenges: "challenges",
    intrinsics: "intrinsics",
    build_planner: "build_planner",
    portau_solver: "portau_solver",
    komi_solver: "komi_solver",
    relic_planner: "relic_planner",
    relics: "relic_planner",
};

function preloadPageChunk(page: PageKey): Promise<unknown> {
    const loaderKey = PAGE_KEY_TO_LOADER[page];
    if (!loaderKey) return Promise.resolve();
    const existing = chunkPromises.get(loaderKey);
    if (existing) return existing;
    const promise = PAGE_LOADERS[loaderKey]().catch(() => {
        chunkPromises.delete(loaderKey);
    });
    chunkPromises.set(loaderKey, promise);
    return promise;
}

/** Fire-and-forget chunk preload on hover/focus/idle so page swaps feel instant. */
export function preloadPage(page: PageKey): void {
    void preloadPageChunk(page);
}

export const IDLE_PRELOAD_ORDER: readonly PageKey[] = [
    "inventory",
    "mods",
    "arcanes",
    "starchart",
    "requirements",
    "build_planner",
    "world_state",
    "goals",
    "relic_planner",
    "mastery",
    "syndicates",
    "prereqs",
    "account_profile",
    "search_detail",
];

export const IDLE_PRELOAD_INITIAL_DELAY_MS = 0;
export const IDLE_PRELOAD_STEP_GAP_MS = 80;

export function isSaveDataConnection(nav: unknown = typeof navigator !== "undefined" ? navigator : undefined): boolean {
    if (!nav || typeof nav !== "object" || !("connection" in nav)) return false;
    const connection = nav.connection;
    return Boolean(
        connection &&
        typeof connection === "object" &&
        "saveData" in connection &&
        connection.saveData === true,
    );
}

export interface IdlePreloadEnvironment {
    setTimeout: (cb: () => void, ms: number) => unknown;
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => unknown;
    isSaveData?: () => boolean;
    preloadChunk: (page: PageKey) => Promise<unknown>;
    pages?: readonly PageKey[];
}

export function startIdlePagePreloadSequence(env: IdlePreloadEnvironment): void {
    const pages = env.pages ?? IDLE_PRELOAD_ORDER;
    const isSaveData = env.isSaveData ?? (() => false);
    if (pages.length === 0 || isSaveData()) return;

    const scheduleIdle = (cb: () => void) => {
        if (typeof env.requestIdleCallback === "function") {
            env.requestIdleCallback(cb, { timeout: 1500 });
        } else {
            cb();
        }
    };

    const isUserActivelyTyping = () => {
        if (typeof document === "undefined") return false;
        const active = document.activeElement;
        if (!active) return false;
        const tag = active.tagName;
        return tag === "INPUT" || tag === "TEXTAREA" || (active as HTMLElement).isContentEditable;
    };

    const runStep = (index: number) => {
        if (index >= pages.length || isSaveData()) return;
        if (isUserActivelyTyping()) {
            env.setTimeout(() => scheduleIdle(() => runStep(index)), 400);
            return;
        }
        void env.preloadChunk(pages[index]!).finally(() => {
            if (index + 1 >= pages.length || isSaveData()) return;
            env.setTimeout(() => {
                scheduleIdle(() => runStep(index + 1));
            }, IDLE_PRELOAD_STEP_GAP_MS);
        });
    };

    if (IDLE_PRELOAD_INITIAL_DELAY_MS > 0) {
        env.setTimeout(() => {
            scheduleIdle(() => runStep(0));
        }, IDLE_PRELOAD_INITIAL_DELAY_MS);
    } else if (typeof env.requestIdleCallback === "function") {
        env.requestIdleCallback(() => runStep(0), { timeout: 250 });
    } else {
        env.setTimeout(() => runStep(0), 50);
    }
}

let idleScheduled = false;

/** Warm primary workspace chunks during browser idle time after initial LCP paint (~0.9s). */
export function scheduleIdlePagePreload(): void {
    if (idleScheduled || typeof window === "undefined" || isSaveDataConnection()) return;
    idleScheduled = true;

    startIdlePagePreloadSequence({
        setTimeout: (cb, ms) => window.setTimeout(cb, ms),
        requestIdleCallback: typeof window.requestIdleCallback === "function"
            ? (cb, opts) => window.requestIdleCallback(cb, opts)
            : undefined,
        isSaveData: () => isSaveDataConnection(),
        preloadChunk: preloadPageChunk,
    });
}
