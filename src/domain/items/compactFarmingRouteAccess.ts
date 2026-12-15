import type { FarmingRouteAccess } from "./routeAvailabilityClassification";

const availabilityValues = ["permanent", "vaulted", "retired", "event-limited", "rotational", "currently-inaccessible", "unknown"] as const;
const dispositionValues = ["none", "known", "partially-known", "unknown"] as const;
type AccessEntry = [source: number, availability: number, disposition: number, prerequisites: number];

export type CompactFarmingRouteAccess = {
    schemaVersion: 2;
    sources: string[];
    prerequisiteLists: FarmingRouteAccess["prerequisites"][];
    entries: AccessEntry[];
    byItem: Record<string, number[]>;
};

/** Intern repeated source, prerequisite and access records for the production bundle. */
export function packFarmingRouteAccess(rows: Record<string, FarmingRouteAccess[]>): CompactFarmingRouteAccess {
    const result: CompactFarmingRouteAccess = { schemaVersion: 2, sources: [], prerequisiteLists: [], entries: [], byItem: {} };
    const sources = new Map<string, number>();
    const prerequisites = new Map<string, number>();
    const entries = new Map<string, number>();
    for (const [item, access] of Object.entries(rows)) {
        result.byItem[item] = access.map((row) => {
            let source = sources.get(row.sourceId);
            if (source === undefined) { source = result.sources.length; sources.set(row.sourceId, source); result.sources.push(row.sourceId); }
            const gateKey = JSON.stringify(row.prerequisites);
            let gates = prerequisites.get(gateKey);
            if (gates === undefined) { gates = result.prerequisiteLists.length; prerequisites.set(gateKey, gates); result.prerequisiteLists.push(row.prerequisites); }
            const entry: AccessEntry = [source, availabilityValues.indexOf(row.availability), dispositionValues.indexOf(row.prerequisitesDisposition), gates];
            if (entry[1] < 0 || entry[2] < 0) throw new Error("Unsupported farming access state.");
            const key = JSON.stringify(entry);
            let index = entries.get(key);
            if (index === undefined) { index = result.entries.length; entries.set(key, index); result.entries.push(entry); }
            return index;
        });
    }
    return result;
}

/** Decode only the rows needed by a consumer. */
export function getCompactFarmingRouteAccess(data: CompactFarmingRouteAccess, item: string, sourceId?: string): FarmingRouteAccess[] {
    const rows: FarmingRouteAccess[] = [];
    for (const index of data.byItem[item] ?? []) {
        const entry = data.entries[index];
        if (!entry) throw new Error("Invalid farming access entry.");
        const [source, availability, disposition, prerequisites] = entry;
        const id = data.sources[source];
        if (sourceId !== undefined && id !== sourceId) continue;
        const window = availabilityValues[availability];
        const state = dispositionValues[disposition];
        const gates = data.prerequisiteLists[prerequisites];
        if (!id || !window || !state || !gates) throw new Error("Invalid farming access reference.");
        rows.push({ sourceId: id, availability: window, prerequisitesDisposition: state, prerequisites: gates });
    }
    return rows;
}
