import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const specs = [
    { source: "data:enemymod/scrofa-provisor", slots: 11, triggers: [.10, .2] },
    { source: "data:enemymod/scrofa-plasmor-crewman", slots: 11, triggers: [.05, .2] },
    { source: "data:enemymod/scrofa-legionary", slots: 11, triggers: [.10, .2] },
    { source: "data:enemymod/terra-provisor", slots: 11, triggers: [.10, .2] },
    { source: "data:enemymod/terra-sniper-crewman", slots: 11, triggers: [.05, .2] },
    { source: "data:enemymod/terra-overtaker", slots: 11, triggers: [.10, .2] },
    { source: "data:enemymod/terra-crewman", slots: 11, triggers: [.05, .2] },
    { source: "data:enemymod/scrofa-sniper-ranger", slots: 11, triggers: [.05, .2] },
    { source: "data:enemymod/syzygy-light-trencher", slots: 11, triggers: [.10, .2] },
    { source: "data:enemymod/scrofa-heavy-trencher", slots: 11, triggers: [.10, .2] },
    { source: "data:enemymod/scrofa-light-trencher", slots: 11, triggers: [.10, .2] },
    { source: "data:enemymod/syzygy-prod-crewman", slots: 11, triggers: [.05, .2] },
    { source: "data:enemymod/scrofa-crewman", slots: 11, triggers: [.05, .2] },
    { source: "data:enemymod/terra-moa", slots: 10, triggers: [.10, .2] },
    { source: "data:enemymod/terra-anti-moa", slots: 10, triggers: [.10, .2] },
    { source: "data:enemymod/scrofa-railgun-moa", slots: 10, triggers: [.10, .2] },
    { source: "data:enemymod/terra-railgun-moa", slots: 10, triggers: [.10, .2] },
    { source: "data:enemymod/terra-shockwave-moa", slots: 10, triggers: [.10, .2] },
    { source: "data:enemymod/scrofa-laser-moa", slots: 10, triggers: [.10, .2] },

    { source: "data:enemymod/terra-manker", slots: 11, triggers: [.1, .2] },
    { source: "data:enemymod/terra-plasmor-crewman", slots: 11, triggers: [.05, .2] },
    { source: "data:enemymod/terra-trencher", slots: 11, triggers: [.1, .2] },
    { source: "data:enemymod/scrofa-shield-osprey", slots: 12, triggers: [.05, .2] },
    { source: "data:enemymod/terra-oxium-osprey", slots: 12, triggers: [.05, .2] },
    { source: "data:enemymod/terra-shield-osprey", slots: 12, triggers: [.05, .2] },
    { source: "data:enemymod/terra-attack-drone", slots: 12, triggers: [.05, .2] },
] as const;
export const reviewedLinkedSources = new Set(specs.map(s => s.source as string));
export type LinkedProjection = { original: AcquisitionRoute; fingerprint: string; targetIds: string[] };
const evidence: SourceEvidence[] = [
    { source: "official", dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables",
        field: "Linked enemy mod table distributions", confidence: "verified" },
    { source: "wfcd", dataset: "external/warframe-drop-data/raw/enemyModTables.json", sourceUrl: "https://github.com/WFCD/warframe-drop-data",
        field: "Full distribution and source trigger match", confidence: "verified" },
];
function tablesFor(source: string, rows: readonly OfficialRow[]) {
    const spec = specs.find(s => s.source === source);
    if (!spec) throw new Error("Unreviewed linked source: " + source);
    const slots = rows.filter(r => r.sourceId === source && r.section === "Mod Drops by Source");
    const tables = spec.triggers.map(trigger => {
        const group = slots.filter(r => r.trigger === trigger);
        const ids = new Set(group.map(r => r.sourceTableId)), fingerprints = new Set(group.map(r => r.tableFingerprint));
        const id = group[0]?.sourceTableId, fingerprint = group[0]?.tableFingerprint;
        if (group.length !== spec.slots || ids.size !== 1 || !id || fingerprints.size !== 1 || !fingerprint
            || new Set(group.map(r => r.label)).size !== spec.slots) throw new Error("Review linked table: " + source);
        return { id, trigger, slots: group };
    });
    if (slots.length !== spec.slots * 2 || tables[0]!.id === tables[1]!.id
        || tables[0]!.slots.some(r => !tables[1]!.slots.some(s => s.label === r.label && Math.abs(s.chance - r.chance) < 1e-8)))
        throw new Error("Review linked distributions: " + source);
    return tables;
}
function targets(original: AcquisitionRoute, routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    return tablesFor(original.sourceId, rows).map(table => {
        const slot = table.slots.find(r => r.label === original.rewardAlias.value);
        const found = routes.filter(r => r.sourceId === original.sourceId && r.rewardItemId === original.rewardItemId
            && r.context.tableId?.startsWith("enemyModTables/") && r.context.tableId.endsWith("/" + table.id));
        const r = found[0];
        if (!slot || found.length !== 1 || !r || r.chance.kind !== "conditional" || r.chance.trigger.kind !== "known"
            || r.chance.trigger.value !== table.trigger || Math.abs(r.chance.value - slot.chance) > 1e-8)
            throw new Error("Unlinked enemy mod slot: " + original.sourceId + " " + original.rewardAlias.value);
        return r;
    });
}
export function reconcileLinkedEnemyMods(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    for (const spec of specs) tablesFor(spec.source, rows);
    const removed: LinkedProjection[] = [];
    for (const r of routes) {
        if (!reviewedLinkedSources.has(r.sourceId) || !(r.context.tableId?.startsWith("modLocations/") || r.context.tableId === "json/Mods.json")) continue;
        if (r.chance.kind !== "unknown" || r.inputs.length || r.costs.length || r.prerequisites.length)
            throw new Error("Review enemy mod projection: " + r.id);
        removed.push({ original: r, fingerprint: researchFingerprint(r), targetIds: targets(r, routes, rows).map(t => t.id) });
    }
    for (const spec of specs) if (removed.filter(r => r.original.sourceId === spec.source).length !== spec.slots)
        throw new Error("Review enemy mod projection count: " + spec.source);
    const ids = new Set(removed.map(r => r.original.id));
    const kept = routes.filter(r => !ids.has(r.id)).map(r => {
        if (!reviewedLinkedSources.has(r.sourceId) || !r.context.tableId?.startsWith("enemyModTables/") || r.chance.kind !== "conditional"
            || r.chance.trigger.kind !== "known") return r;
        return { ...r, context: { ...r.context, variant: "Published table with " + (r.chance.trigger.value * 100)
            + "% mod-drop roll; enemy variant unconfirmed" }, quantityMin: 1, quantityMax: 1, evidence: [...r.evidence, ...evidence] };
    });
    return { routes: kept, removed: removed.sort((a,b) => a.original.id.localeCompare(b.original.id, "en")) };
}
export function auditLinkedEnemyMods(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], entries: readonly LinkedProjection[]) {
    for (const spec of specs) {
        tablesFor(spec.source, rows);
        if (entries.filter(e => e.original.sourceId === spec.source).length !== spec.slots) throw new Error("Incomplete linked crosswalk: " + spec.source);
    }
    for (const entry of entries) {
        const found = targets(entry.original, routes, rows);
        if (researchFingerprint(entry.original) !== entry.fingerprint || routes.some(r => r.id === entry.original.id)
            || JSON.stringify(found.map(r => r.id)) !== JSON.stringify(entry.targetIds)
            || found.some(r => r.quantityMin !== 1 || !r.context.variant)) throw new Error("Invalid linked crosswalk: " + entry.original.id);
    }
}

export function buildLinkedEnemyModReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.field === "Linked enemy mod table distributions" || e.field === "Syzygy Sniper Ranger linked mod table"))
        .sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|" + r.id + "|linked-enemy-mod-table", itemId: r.rewardItemId,
            sourceId: r.sourceId, routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "linked-enemy-mod-table",
            status: "in progress", nextAction: "Identify the enemy variant and verify other acquisition methods." }));
}
