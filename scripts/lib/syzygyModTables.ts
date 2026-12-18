import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";
const source = "data:enemymod/syzygy-sniper-ranger";
const tables = [
    { id: "bf0053fd7da340053fb9d48090e36fef", trigger: .05, fingerprint: "12ac26ec0c1af87221abec8bc697a87591b9bb33ed4ea6ed52b64a6aba4b3569" },
    { id: "4659e8fbe5bbda8b0edc225edcb27ab2", trigger: .2, fingerprint: "fc7bc8eb6a701a6b0e6615ac72d4a7fd8f08eb3d806964186b4290f8be16ed6a" },
] as const;
const evidence: SourceEvidence[] = [
    { source: "official", dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables",
        field: "Syzygy Sniper Ranger linked mod table", confidence: "verified" },
    { source: "wfcd", dataset: "external/warframe-drop-data/raw/enemyModTables.json", sourceUrl: "https://github.com/WFCD/warframe-drop-data",
        field: "Full distribution and source trigger match", confidence: "verified" },
];
export type SyzygyProjection = { original: AcquisitionRoute; fingerprint: string; targetIds: string[] };
function checkTables(rows: readonly OfficialRow[]) {
    const all = rows.filter(r => r.sourceId === source && r.section === "Mod Drops by Source");
    if (all.length !== 22 || tables.some(t => all.filter(r => r.tableFingerprint === t.fingerprint && r.trigger === t.trigger).length !== 11))
        throw new Error("Review changed Syzygy mod distributions");
}
function targetsFor(original: AcquisitionRoute, routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    return tables.map(t => {
        const slots = rows.filter(r => r.sourceId === source && r.label === original.rewardAlias.value
            && r.tableFingerprint === t.fingerprint && r.trigger === t.trigger);
        const targets = routes.filter(r => r.sourceId === source && r.rewardItemId === original.rewardItemId
            && r.context.tableId?.endsWith("/" + t.id) && r.context.tableId.startsWith("enemyModTables/"));
        const target = targets[0];
        if (slots.length !== 1 || targets.length !== 1 || !target || target.chance.kind !== "conditional"
            || target.chance.trigger.kind !== "known" || target.chance.trigger.value !== t.trigger
            || Math.abs(target.chance.value - slots[0]!.chance) > 1e-8) throw new Error("Unlinked Syzygy slot: " + original.rewardAlias.value);
        return target;
    });
}
export function reconcileSyzygyTables(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    checkTables(rows);
    const removed: SyzygyProjection[] = [];
    for (const r of routes) {
        if (r.sourceId !== source || !(r.context.tableId?.startsWith("modLocations/") || r.context.tableId === "json/Mods.json")) continue;
        if (r.chance.kind !== "unknown" || r.inputs.length || r.costs.length || r.prerequisites.length)
            throw new Error("Review Syzygy item projection: " + r.id);
        const targets = targetsFor(r, routes, rows);
        removed.push({ original: r, fingerprint: researchFingerprint(r), targetIds: targets.map(t => t.id) });
    }
    if (removed.length !== 11 || new Set(removed.map(e => e.original.rewardItemId)).size !== 11) throw new Error("Review Syzygy projection count");
    const ids = new Set(removed.map(e => e.original.id));
    const kept = routes.filter(r => !ids.has(r.id)).map(r => {
        const table = tables.find(t => r.sourceId === source && r.context.tableId?.startsWith("enemyModTables/") && r.context.tableId.endsWith("/" + t.id));
        if (!table) return r;
        return { ...r, context: { ...r.context, variant: "Published table with " + (table.trigger * 100) + "% mod-drop roll; enemy variant unconfirmed" },
            quantityMin: 1, quantityMax: 1, evidence: [...r.evidence, ...evidence] };
    });
    return { routes: kept, removed: removed.sort((a,b) => a.original.id.localeCompare(b.original.id, "en")) };
}
export function auditSyzygyTables(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], entries: readonly SyzygyProjection[]) {
    checkTables(rows);
    if (entries.length !== 11) throw new Error("Incomplete Syzygy crosswalk");
    for (const e of entries) {
        const targets = targetsFor(e.original, routes, rows);
        if (researchFingerprint(e.original) !== e.fingerprint || routes.some(r => r.id === e.original.id)
            || JSON.stringify(targets.map(t => t.id)) !== JSON.stringify(e.targetIds)
            || targets.some(t => t.quantityMin !== 1 || !t.context.variant)) throw new Error("Invalid Syzygy crosswalk: " + e.original.id);
    }
}
