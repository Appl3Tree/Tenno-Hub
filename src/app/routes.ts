// ===== FILE: src/app/routes.ts =====
import type { PageKey } from "../domain/models/userState";

export type WorkModeKey = "command" | "progression" | "collection" | "planning" | "mini_games" | "system";

export type NavRoute = {
    key: PageKey;
    label: string;
    desc: string;
    mode: WorkModeKey;
    shortLabel?: string;
    hiddenInNav?: boolean;
    hiddenInSidebar?: boolean;
};

export const NAV_ROUTES: NavRoute[] = [
    { key: "dashboard", label: "Dashboard", shortLabel: "Dash", desc: "Today’s checklist and quick status.", mode: "command" },
    { key: "world_state", label: "World State", shortLabel: "World", desc: "Live cycles, missions, fissures, and events.", mode: "command" },

    { key: "goals", label: "Goals", desc: "Personal goal portfolio.", mode: "progression" },
    { key: "mastery", label: "Mastery", shortLabel: "MR", desc: "XP to next Mastery Rank and unmastered items ready to craft now.", mode: "progression" },
    { key: "prereqs", label: "Prerequisites", shortLabel: "Prereqs", desc: "Quest and system unlock tracking.", mode: "progression" },
    { key: "syndicates", label: "Syndicates", shortLabel: "Syndis", desc: "Syndicate standing and ranks.", mode: "progression" },
    { key: "intrinsics", label: "Intrinsics", desc: "Railjack and Duviri intrinsic progression.", mode: "progression" },
    { key: "challenges", label: "Challenges", desc: "Track your achievement challenges and progress.", mode: "progression" },
    { key: "account_profile", label: "Account Profile", desc: "Review imported account statistics and progression.", mode: "progression" },
    { key: "handbook", label: "Tenno's Handbook", shortLabel: "Handbook", desc: "Quest order, mechanics, and system reference.", mode: "progression", hiddenInSidebar: true },

    { key: "codex", label: "Codex", shortLabel: "Codex", desc: "Unified catalog across all items, mods, arcanes, relics, and updates.", mode: "collection" },
    { key: "inventory", label: "Inventory", desc: "Full catalog by category with filters.", mode: "collection" },
    { key: "mods", label: "Mods", shortLabel: "Mods", desc: "Browse mods, rivens, and drop locations.", mode: "collection" },
    { key: "arcanes", label: "Arcanes", shortLabel: "Arcanes", desc: "Track arcane ownership, ranks, and acquisition.", mode: "collection" },
    { key: "starchart", label: "Star Chart", shortLabel: "Chart", desc: "Click planet → node to see rewards and item sources.", mode: "collection" },

    { key: "requirements", label: "Farming", desc: "Targeted vs Overlap across goals + syndicates.", mode: "planning" },
    { key: "relic_planner", label: "Relic Planner", shortLabel: "Relics", desc: "Target relics, drop nodes, and trace math.", mode: "planning" },
    { key: "build_planner", label: "Build Planner", shortLabel: "Builds", desc: "Mod, optimize, and compare weapon loadouts.", mode: "planning" },
    { key: "portau_solver", label: "Portau Solver", shortLabel: "Portau", desc: "Compare visible hands and score likely Portau moves.", mode: "mini_games" },
    { key: "komi_solver", label: "Komi Solver", shortLabel: "Komi", desc: "Track captures, follow the Duviri corner trap, and practice Komi.", mode: "mini_games" },


    { key: "imports", label: "Import / Export", shortLabel: "Import", desc: "Back up, restore, or import your progress.", mode: "system" },
    { key: "settings", label: "Settings", desc: "App preferences.", mode: "system" },
    { key: "diagnostics", label: "Diagnostics", shortLabel: "Diag", desc: "Validation and debug output.", mode: "system", hiddenInNav: true },
];

export const SEARCH_DETAIL_ROUTE: NavRoute = {
    key: "search_detail",
    label: "Search Detail",
    shortLabel: "Detail",
    desc: "Focused dossier view for an item, mod, or arcane.",
    mode: "collection",
};

export const WORK_MODE_META: Record<WorkModeKey, { label: string; shortLabel: string; desc: string }> = {
    command: {
        label: "Today",
        shortLabel: "Today",
        desc: "Check live activities and pick up where you left off.",
    },
    progression: {
        label: "Progression",
        shortLabel: "Progress",
        desc: "Track goals, unlocks, syndicates, and challenges.",
    },
    collection: {
        label: "Inventory & Catalog",
        shortLabel: "Items",
        desc: "Update owned items or browse mods, arcanes, and sources.",
    },
    planning: {
        label: "Farm & Plan",
        shortLabel: "Farm",
        desc: "Find farming routes, plan relic runs, and build loadouts.",
    },
    mini_games: {
        label: "Mini Games",
        shortLabel: "Games",
        desc: "Practice and solve Warframe’s in-game mini games.",
    },
    system: {
        label: "App & Data",
        shortLabel: "App",
        desc: "Manage preferences and profile data.",
    },
};

export const WORK_MODE_ORDER: WorkModeKey[] = ["command", "progression", "collection", "planning", "mini_games", "system"];

const WORK_MODE_DEFAULT_ROUTES: Record<WorkModeKey, PageKey> = {
    command: "dashboard",
    progression: "goals",
    collection: "codex",
    planning: "requirements",
    mini_games: "portau_solver",
    system: "settings",
};

export function getRouteByKey(key: PageKey): NavRoute {
    if (key === "search_detail") {
        return SEARCH_DETAIL_ROUTE;
    }
    if (key === "relics") {
        return NAV_ROUTES.find((route) => route.key === "relic_planner") ?? NAV_ROUTES[0];
    }
    return NAV_ROUTES.find((route) => route.key === key) ?? NAV_ROUTES[0];
}

/** The workspace navigation button lands on that group's most useful entry page. */
export function getDefaultRouteForMode(mode: WorkModeKey): NavRoute {
    return NAV_ROUTES.find((route) => route.key === WORK_MODE_DEFAULT_ROUTES[mode]) ?? NAV_ROUTES[0];
}

