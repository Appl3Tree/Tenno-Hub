/**
 * One-shot navigation intent: navigate to a specific Star Chart node.
 *
 * Requirements page sets this before calling setActivePage("starChart").
 * StarChart.tsx consumes and clears it on mount via getPendingStarChartNodeId().
 *
 * Using a module-level variable avoids polluting the persisted Zustand state
 * schema with transient UI intent.
 */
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
