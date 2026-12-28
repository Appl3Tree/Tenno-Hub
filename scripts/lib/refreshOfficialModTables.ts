import { researchFingerprint } from "./researchFingerprint";
import { normalizeOfficialMissionRows, type OfficialRow } from "./officialDropTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

type Snapshot = { schemaVersion: number; sha256: string; rows: OfficialRow[] };
const historicalSha = "310e86fd629fb7341f4ad46e17326dba2486fe3f6113da0b9d7d3b6b416c54a3";
const currentSha = "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb";

/** Apply the narrowly verified reward and trigger changes in the newer published snapshot.
 * The older annotated snapshot remains the provenance for unchanged crosswalks. */
export function refreshOfficialModTables(previous: Snapshot, current: Snapshot) {
    if (previous.schemaVersion !== 1 || current.schemaVersion !== 1 || previous.sha256 !== historicalSha
        || current.sha256 !== currentSha || previous.rows.length !== current.rows.length)
        throw new Error("Official drop snapshots changed. Review the mod-table refresh.");
    const normalizedPrevious = normalizeOfficialMissionRows(previous.rows);
    const normalizedCurrent = normalizeOfficialMissionRows(current.rows);
    const sources = new Set<string>();
    let changes = 0;
    const rows = previous.rows.map((old, index) => {
        const next = current.rows[index]!;
        const { tableFingerprint: _fingerprint, sourceTableId: _tableId, ...plain } = normalizedPrevious[index]!;
        const { tableFingerprint: _nextFingerprint, sourceTableId: _nextTableId, ...nextPlain } = normalizedCurrent[index]!;
        void _fingerprint; void _tableId; void _nextFingerprint; void _nextTableId;
        if (researchFingerprint(plain) === researchFingerprint(nextPlain)) return old;
        const triggerChange = old.trigger === 0.03 && next.trigger === 0.06
            && researchFingerprint({ ...plain, trigger: next.trigger }) === researchFingerprint(nextPlain);
        const chanceChange = old.trigger === 0.03 && next.trigger === 0.03 && old.chance !== next.chance
            && researchFingerprint({ ...plain, chance: next.chance }) === researchFingerprint(nextPlain);
        if (old.section !== "Mod Drops by Source" || old.tableFingerprint || (!triggerChange && !chanceChange))
            throw new Error("Unexpected official snapshot change at row " + index);
        sources.add(old.sourceId); changes++;
        return { ...old, chance: next.chance, trigger: next.trigger };
    });
    if (changes !== 72 || sources.size !== 10) throw new Error("Official mod table inventory changed.");
    for (const source of sources) {
        const table = rows.filter(row => row.sourceId === source && row.section === "Mod Drops by Source");
        if (Math.abs(table.reduce((sum, row) => sum + row.chance, 0) - 1) > table.length * 0.00005001)
            throw new Error("Incomplete refreshed mod table: " + source);
    }
    return { rows, sources, sourceSha256: current.sha256 };
}

export function annotateRefreshedModTables(routes: AcquisitionRoute[], sources: ReadonlySet<string>, sha256: string, rows: OfficialRow[]) {
    return routes.map(route => {
        if (!sources.has(route.sourceId) || route.chance.kind !== "conditional" || route.chance.trigger.kind !== "known") return route;
        const chance = route.chance;
        const trigger = chance.trigger.value;
        if (!rows.some(row => row.sourceId === route.sourceId && row.label.toLowerCase() === route.rewardAlias.value.toLowerCase()
                && row.trigger === trigger && Math.abs(row.chance - chance.value) < 0.00005001)) return route;
        return { ...route, evidence: [...route.evidence, { source: "official" as const,
            dataset: "Digital Extremes published drop tables", recordKey: sha256,
            sourceUrl: "https://www.warframe.com/droptables", field: "Updated enemy mod reward table",
            confidence: "verified" as const }] };
    });
}
