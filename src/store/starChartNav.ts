import { buildRouteHash, parseRouteHash } from "../app/routeHash";
import { STAR_CHART_REALMS, type StarChartRealmRoute } from "../domain/catalog/starChart/starChartRealms";

export type StarChartView = "map" | "list" | "activities";
export type StarChartInspection = { kind: "node" | "planet" | "activity"; id: string };

export interface StarChartBrowseState {
    realm: StarChartRealmRoute | null;
    view: StarChartView;
    steelPath: boolean;
    inspection: StarChartInspection | null;
    endlessOnly: boolean;
    incompleteOnly: boolean;
    wantedOnly: boolean;
    liveOnly: boolean;
}

/** Public browse state only; search text, overlay preferences and map camera are local. */
export function parseStarChartHash(hash: string, defaultView: StarChartView): StarChartBrowseState | null {
    const route = parseRouteHash(hash);
    if (route?.page !== "starchart") return null;
    const { params } = route;
    const requestedView = params.get("view");
    const view = requestedView === "map" || requestedView === "list" || requestedView === "activities" ? requestedView : defaultView;
    const requestedRealm = params.get("realm");
    const realm = view === "list" && requestedRealm === "activities"
        ? requestedRealm : STAR_CHART_REALMS.find(({ id }) => id === requestedRealm)?.id ?? null;
    let inspection: StarChartInspection | null = null;
    for (const kind of ["node", "planet", "activity"] as const) {
        const id = params.get(kind);
        if (id) { inspection = { kind, id }; break; }
    }
    return {
        realm, view, inspection,
        steelPath: params.get("sp") === "1",
        endlessOnly: params.get("endless") === "1",
        incompleteOnly: params.get("incomplete") === "1",
        wantedOnly: params.get("wanted") === "1",
        liveOnly: params.get("live") === "1",
    };
}

/** Call with the inspection resolved against the profile's spoiler-visible locations. */
export function buildStarChartHash(state: StarChartBrowseState, descendiaFloor?: string | null): string {
    return buildRouteHash("starchart", {
        realm: state.realm,
        node: state.inspection?.kind === "node" ? state.inspection.id : null,
        planet: state.inspection?.kind === "planet" ? state.inspection.id : null,
        activity: state.inspection?.kind === "activity" ? state.inspection.id : null,
        sp: state.steelPath ? "1" : null,
        view: state.view,
        endless: state.endlessOnly ? "1" : null,
        incomplete: state.incompleteOnly ? "1" : null,
        wanted: state.wantedOnly ? "1" : null,
        live: state.liveOnly ? "1" : null,
        floor: state.realm === "dark-refractory" && state.view === "map" ? descendiaFloor : null,
    });
}

/** One-shot navigation intent from Farming, before the page can validate the destination. */
let _pendingNodeId: string | null = null;

export function setPendingStarChartNodeId(nodeId: string): void {
    _pendingNodeId = nodeId;
}

/** Returns the pending node ID and clears it (one-shot). */
export function getPendingStarChartNodeId(): string | null {
    const v = _pendingNodeId;
    _pendingNodeId = null;
    return v;
}

export interface PendingModBuilderTarget {
    profileId: string;
    enemyLevel: number;
    steelPath: boolean;
}

let _pendingModBuilderTarget: PendingModBuilderTarget | null = null;

export function setPendingModBuilderTarget(target: PendingModBuilderTarget): void {
    _pendingModBuilderTarget = target;
}

export function getPendingModBuilderTarget(): PendingModBuilderTarget | null {
    const v = _pendingModBuilderTarget;
    _pendingModBuilderTarget = null;
    return v;
}

let _pendingRelicSearch: string | null = null;

export function setPendingRelicSearch(query: string): void {
    const trimmed = query.trim();
    _pendingRelicSearch = trimmed || null;
}

export function getPendingRelicSearch(): string | null {
    const v = _pendingRelicSearch;
    _pendingRelicSearch = null;
    return v;
}

/**
 * Parses a FarmingItemSource sourceId into a Star Chart node ID, if possible.
 * Returns null for sources that don't map to a specific star chart node
 * (e.g. Sorties, Void Fissures, Bounties, market sources).
 *
 * sourceId formats that map to nodes:
 *   data:node/<planet>/<node>
 *   data:missionreward/<planet>/<node>
 *   data:missionreward/<planet>/<node>/rotation[a|b|c]
 */
export function sourceIdToStarChartNodeId(sourceId: string): string | null {
    const match = /^data:(node|missionreward|caches)\/([^/]+)\/([^/]+)/.exec(sourceId);
    if (!match) return null;
    const token = match[1] === "caches" ? `${match[3]}-(caches)` : match[3].replace(/-(extra|caches)$/, "-($1)");
    return `node:mr/${match[2]}/${token}`;
}
