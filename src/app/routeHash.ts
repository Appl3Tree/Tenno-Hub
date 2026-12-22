import type { PageKey } from "../domain/models/userState";

const ROUTE_HASH_PREFIX = "#/";

const PAGE_TO_SLUG: Record<PageKey, string> = {
    dashboard: "dashboard",
    world_state: "world-state",
    goals: "goals",
    mastery: "mastery",
    prereqs: "prereqs",
    syndicates: "syndicates",
    intrinsics: "intrinsics",
    challenges: "challenges",
    account_profile: "account-profile",
    handbook: "handbook",
    codex: "codex",
    inventory: "inventory",
    mods: "mods",
    arcanes: "arcanes",
    starchart: "star-chart",
    requirements: "farming",
    relic_planner: "relic-planner",
    relics: "relic-planner",
    build_planner: "build-planner",
    portau_solver: "portau-solver",
    komi_solver: "komi-solver",
    imports: "imports",
    settings: "settings",
    diagnostics: "diagnostics",
    search_detail: "dashboard",
};

const SLUG_TO_PAGE: Record<string, PageKey> = {
    dashboard: "dashboard",
    "world-state": "world_state",
    world_state: "world_state",
    goals: "goals",
    mastery: "mastery",
    prereqs: "prereqs",
    prerequisites: "prereqs",
    syndicates: "syndicates",
    intrinsics: "intrinsics",
    challenges: "challenges",
    "account-profile": "account_profile",
    account_profile: "account_profile",
    handbook: "handbook",
    codex: "codex",
    inventory: "inventory",
    mods: "mods",
    arcanes: "arcanes",
    "star-chart": "starchart",
    starchart: "starchart",
    farming: "requirements",
    requirements: "requirements",
    "relic-planner": "relic_planner",
    relic_planner: "relic_planner",
    relics: "relic_planner",
    "build-planner": "build_planner",
    build_planner: "build_planner",
    "portau-solver": "portau_solver",
    portau_solver: "portau_solver",
    "komi-solver": "komi_solver",
    komi_solver: "komi_solver",
    imports: "imports",
    settings: "settings",
    diagnostics: "diagnostics",
};

export interface ParsedRouteHash {
    page: PageKey;
    slug: string;
    params: URLSearchParams;
}

export function normalizePageKey(page: PageKey): PageKey {
    if (page === "relics") return "relic_planner";
    if (page === "search_detail") return "dashboard";
    return page;
}

export function pageKeyToSlug(page: PageKey): string {
    return PAGE_TO_SLUG[page] ?? "dashboard";
}

export function buildRouteHash(
    page: PageKey,
    params?: Record<string, string | null | undefined> | URLSearchParams,
): string {
    const slug = pageKeyToSlug(page);
    if (!params) return `${ROUTE_HASH_PREFIX}${slug}`;

    const search = params instanceof URLSearchParams ? new URLSearchParams(params) : new URLSearchParams();
    if (!(params instanceof URLSearchParams)) {
        for (const [key, value] of Object.entries(params)) {
            if (value != null && value !== "") {
                search.set(key, value);
            }
        }
    }
    const query = search.toString();
    return query ? `${ROUTE_HASH_PREFIX}${slug}?${query}` : `${ROUTE_HASH_PREFIX}${slug}`;
}

export function buildRouteHref(
    page: PageKey,
    params?: Record<string, string | null | undefined> | URLSearchParams,
    locationLike?: Pick<Location, "origin" | "pathname" | "search">,
): string {
    const current = locationLike ?? window.location;
    return `${current.origin}${current.pathname}${current.search}${buildRouteHash(page, params)}`;
}

export function parseRouteHash(hash: string): ParsedRouteHash | null {
    if (!hash.startsWith(ROUTE_HASH_PREFIX)) return null;
    const raw = hash.slice(ROUTE_HASH_PREFIX.length);
    const queryIndex = raw.indexOf("?");
    const rawSlug = (queryIndex >= 0 ? raw.slice(0, queryIndex) : raw)
        .trim()
        .replace(/^\/+|\/+$/g, "")
        .toLowerCase();
    if (!rawSlug) return null;

    const page = SLUG_TO_PAGE[rawSlug];
    if (!page) return null;

    const params = new URLSearchParams(queryIndex >= 0 ? raw.slice(queryIndex + 1) : "");
    return { page, slug: pageKeyToSlug(page), params };
}
