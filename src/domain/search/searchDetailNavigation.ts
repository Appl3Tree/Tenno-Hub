import { buildSearchDetailHash, parseSearchDetailHash, type SearchDetailRef } from "./searchDetailHash";

/** Open a root dossier with an actual workspace entry to return to. */
export function openSearchDetailFromWorkspace(ref: SearchDetailRef): void {
    const { history, location } = window;
    const current = history.state;
    const state = {
        ...(current && typeof current === "object" ? current as Record<string, unknown> : {}),
        tennoHubSearchDetail: true,
        tennoHubDossierTrail: [ref],
    };
    history.pushState(state, "", `${location.pathname}${location.search}${buildSearchDetailHash(ref)}`);
    window.dispatchEvent(new PopStateEvent("popstate", { state }));
}

export function searchDetailRefsEqual(a: SearchDetailRef | null, b: SearchDetailRef | null): boolean {
    return a?.kind === b?.kind && a?.id === b?.id;
}

export function appendSearchDetailRef(
    stack: SearchDetailRef[],
    nextRef: SearchDetailRef,
    reset = false,
): SearchDetailRef[] {
    if (reset) return [nextRef];
    if (searchDetailRefsEqual(stack[stack.length - 1] ?? null, nextRef)) return stack;
    return [...stack, nextRef];
}

/** Browser history carries the exact trail, including repeated visits to the same item. */
export function readSearchDetailTrail(hash: string, state: unknown): SearchDetailRef[] | null {
    const ref = parseSearchDetailHash(hash);
    if (!ref || !state || typeof state !== "object" || !("tennoHubDossierTrail" in state)) return null;
    const trail = state.tennoHubDossierTrail;
    if (!Array.isArray(trail) || !trail.every((entry: unknown): entry is SearchDetailRef => Boolean(
        entry && typeof entry === "object" && "id" in entry && typeof entry.id === "string"
        && "kind" in entry && (entry.kind === "item" || entry.kind === "mod" || entry.kind === "arcane"),
    ))) return null;
    return searchDetailRefsEqual(trail.at(-1) ?? null, ref) ? trail : null;
}

/** Reconciles the in-panel trail with a browser history navigation. */
export function syncSearchDetailStack(stack: SearchDetailRef[], hash: string, historyState?: unknown): SearchDetailRef[] {
    const saved = readSearchDetailTrail(hash, historyState);
    if (saved) return saved;
    const nextRef = parseSearchDetailHash(hash);
    if (!nextRef) return [];

    const existingIndex = stack.findIndex((ref) => searchDetailRefsEqual(ref, nextRef));
    if (existingIndex >= 0) return stack.slice(0, existingIndex + 1);

    // Forward navigation can revisit an inspector entry removed by a prior Back.
    // Keep the preceding trail so the inspector's own Back action remains available.
    return [...stack, nextRef];
}
