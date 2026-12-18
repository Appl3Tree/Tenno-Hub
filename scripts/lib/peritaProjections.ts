import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

export const PERITA_OFFICIAL_SHA256 = "310e86fd629fb7341f4ad46e17326dba2486fe3f6113da0b9d7d3b6b416c54a3";

const nodes = new Map([
    ["data:node/perita/basalt", "Convoy"],
    ["data:node/perita/coral", "Defense"],
    ["data:node/perita/ooid", "Survival"],
    ["data:node/perita/garnet", "Assassination"],
]);

export type PeritaProjection = { original: AcquisitionRoute; fingerprint: string; targetId: string; officialRowFingerprint: string };

function matchProjection(original: AcquisitionRoute, routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const c = original.context;
    const mode = nodes.get(original.sourceId);
    if (!mode || !original.id.startsWith("local-route:") || original.sourceKind !== "mission"
        || c.nodeId !== original.sourceId || c.gameMode !== mode || (mode === "Assassination" ? c.rotation !== undefined : !["A", "B", "C"].includes(c.rotation ?? ""))
        || c.isEvent !== false || original.chance.kind !== "unknown" || original.availability !== "unknown"
        || original.inputs.length || original.costs.length || original.prerequisites.length
        || !original.evidence.length || original.evidence.some(e => e.source !== "alecaframe")) return null;
    const published = rows.filter(row => row.section === "Missions" && row.sourceId === original.sourceId
        && row.label === original.rewardAlias.value && row.rotation === c.rotation && row.gameMode === mode
        && row.isEvent === false && Number.isFinite(row.chance));
    if (published.length !== 1) return null;
    const row = published[0]!;
    const targets = routes.filter(r => r.id.startsWith("route:") && r.rewardItemId === original.rewardItemId
        && r.sourceId === original.sourceId && r.sourceKind === "mission" && r.context.nodeId === c.nodeId
        && r.context.rotation === c.rotation && r.context.gameMode === mode && r.context.isEvent === false
        && r.quantityMin === 1 && r.quantityMax === 1 && r.chance.kind === "known"
        && r.chance.semantics === "table-slot" && Math.abs(r.chance.value - row.chance) < 1e-8);
    return targets.length === 1 ? { target: targets[0]!, row } : null;
}

/** Remove category projections only when a unique exact-ID official mission slot exists. */
export function reconcilePeritaProjections(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const removed: PeritaProjection[] = [];
    const kept = routes.filter(route => {
        const match = matchProjection(route, routes, rows);
        if (!match) return true;
        removed.push({ original: route, fingerprint: researchFingerprint(route), targetId: match.target.id,
            officialRowFingerprint: researchFingerprint(match.row) });
        return false;
    });
    return { routes: kept, removed: removed.sort((a, b) => a.original.id.localeCompare(b.original.id, "en")) };
}

export function auditPeritaProjections(entries: readonly PeritaProjection[], routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const ids = new Set(routes.map(r => r.id));
    const originals = new Set<string>();
    const targets = new Set<string>();
    for (const entry of entries) {
        const match = matchProjection(entry.original, routes, rows);
        if (!match || match.target.id !== entry.targetId || ids.has(entry.original.id)
            || originals.has(entry.original.id) || targets.has(entry.targetId)
            || researchFingerprint(entry.original) !== entry.fingerprint
            || researchFingerprint(match.row) !== entry.officialRowFingerprint)
            throw new Error("Stale Perita projection: " + entry.original.id);
        originals.add(entry.original.id); targets.add(entry.targetId);
    }
    if (entries.length !== 40) throw new Error("Review Perita projection count: " + entries.length);
}
