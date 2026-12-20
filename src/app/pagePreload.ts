import type { PageKey } from "../domain/models/userState";

type PageLoader = () => Promise<unknown>;

const loadedChunks = new Set<string>();

export const PAGE_LOADERS = {
    dashboard: () => import("../pages/Dashboard"),
    account_profile: () => import("../pages/AccountProfile"),
    world_state: () => import("../pages/WorldState"),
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

/** Fire-and-forget chunk preload on hover/focus/idle so page swaps feel instant. */
export function preloadPage(page: PageKey): void {
    const loaderKey = PAGE_KEY_TO_LOADER[page];
    if (!loaderKey || loadedChunks.has(loaderKey)) return;
    loadedChunks.add(loaderKey);
    void PAGE_LOADERS[loaderKey]().catch(() => {
        loadedChunks.delete(loaderKey);
    });
}

const IDLE_PRELOAD_ORDER: PageKey[] = [
    "inventory",
    "mods",
    "arcanes",
    "starchart",
    "world_state",
    "goals",
    "requirements",
    "relic_planner",
    "mastery",
    "syndicates",
    "prereqs",
    "account_profile",
    "search_detail",
];

let idleScheduled = false;

/** Warm primary workspace chunks during browser idle time after initial paint. */
export function scheduleIdlePagePreload(): void {
    if (idleScheduled || typeof window === "undefined") return;
    idleScheduled = true;

    const runStep = (index: number) => {
        if (index >= IDLE_PRELOAD_ORDER.length) return;
        preloadPage(IDLE_PRELOAD_ORDER[index]!);
        const scheduleNext = () => runStep(index + 1);
        if (typeof window.requestIdleCallback === "function") {
            window.requestIdleCallback(scheduleNext, { timeout: 2500 });
        } else {
            window.setTimeout(scheduleNext, 220);
        }
    };

    const kickoff = () => runStep(0);
    if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(kickoff, { timeout: 1800 });
    } else {
        window.setTimeout(kickoff, 700);
    }
}
