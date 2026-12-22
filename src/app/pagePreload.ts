import type { PageKey } from "../domain/models/userState";

type PageLoader = () => Promise<unknown>;

const chunkPromises = new Map<string, Promise<unknown>>();

export const PAGE_LOADERS = {
    dashboard: () => import("../pages/Dashboard"),
    account_profile: () => import("../pages/AccountProfile"),
    world_state: () => import("../pages/WorldState"),
    codex: () => import("../pages/Codex"),
    inventory: () => import("../pages/Inventory"),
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
    diagnostics: () =>
        Promise.all([import("../pages/Settings"), import("../pages/Diagnostics")]).then(
            ([settingsMod]) => settingsMod,
        ),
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
    codex: "codex",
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
    diagnostics: "diagnostics",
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
    "world_state",
    "inventory",
    "mods",
    "arcanes",
];

export const IDLE_PRELOAD_INITIAL_DELAY_MS = 5000;
export const IDLE_PRELOAD_STEP_GAP_MS = 600;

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

export function isConstrainedNetworkConnection(
    nav: unknown = typeof navigator !== "undefined" ? navigator : undefined,
): boolean {
    if (isSaveDataConnection(nav)) return true;
    if (nav && typeof nav === "object" && "connection" in nav) {
        const connection = (nav as { connection?: { effectiveType?: unknown } }).connection;
        const effectiveType = typeof connection?.effectiveType === "string" ? connection.effectiveType.toLowerCase() : "";
        if (effectiveType === "slow-2g" || effectiveType === "2g" || effectiveType === "3g") {
            return true;
        }
    }
    return false;
}

export function shouldSuppressIdlePreload(
    nav: unknown = typeof navigator !== "undefined" ? navigator : undefined,
    win: Pick<Window, "matchMedia"> | undefined = typeof window !== "undefined" ? window : undefined,
): boolean {
    if (isConstrainedNetworkConnection(nav)) return true;
    try {
        if (win && typeof win.matchMedia === "function") {
            if (win.matchMedia("(max-width: 767px), (pointer: coarse)").matches) {
                return true;
            }
        }
    } catch {
        // Ignore matchMedia errors in non-browser test environments
    }
    return false;
}

export interface IdlePreloadEnvironment {
    setTimeout: (cb: () => void, ms: number) => unknown;
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => unknown;
    isSaveData?: () => boolean;
    shouldSuppress?: () => boolean;
    preloadChunk: (page: PageKey) => Promise<unknown>;
    pages?: readonly PageKey[];
}

export function startIdlePagePreloadSequence(env: IdlePreloadEnvironment): void {
    const pages = env.pages ?? IDLE_PRELOAD_ORDER;
    const isSuppressed = env.shouldSuppress ?? env.isSaveData ?? (() => false);
    if (pages.length === 0 || isSuppressed()) return;

    const scheduleIdle = (cb: () => void) => {
        if (typeof env.requestIdleCallback === "function") {
            env.requestIdleCallback(cb, { timeout: 2500 });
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
        if (index >= pages.length || isSuppressed()) return;
        if (isUserActivelyTyping()) {
            env.setTimeout(() => scheduleIdle(() => runStep(index)), 600);
            return;
        }
        void env.preloadChunk(pages[index]!).finally(() => {
            if (index + 1 >= pages.length || isSuppressed()) return;
            env.setTimeout(() => {
                scheduleIdle(() => runStep(index + 1));
            }, IDLE_PRELOAD_STEP_GAP_MS);
        });
    };

    env.setTimeout(() => {
        scheduleIdle(() => runStep(0));
    }, IDLE_PRELOAD_INITIAL_DELAY_MS);
}

let idleScheduled = false;

/** Warm lightweight shell-adjacent chunks on desktop only after post-hydration idle. */
export function scheduleIdlePagePreload(): void {
    if (idleScheduled || typeof window === "undefined" || shouldSuppressIdlePreload()) return;
    idleScheduled = true;

    startIdlePagePreloadSequence({
        setTimeout: (cb, ms) => window.setTimeout(cb, ms),
        requestIdleCallback: typeof window.requestIdleCallback === "function"
            ? (cb, opts) => window.requestIdleCallback(cb, opts)
            : undefined,
        shouldSuppress: () => shouldSuppressIdlePreload(),
        preloadChunk: preloadPageChunk,
    });
}
