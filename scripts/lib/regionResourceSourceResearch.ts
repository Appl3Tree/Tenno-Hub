import { dataSourceId } from "./normalizedAcquisitionRoutes";
import type { OfficialRow } from "./officialDropTables";
import pools from "../data/region-resource-pools.v1.json";

type UpstreamRecord = { uniqueName?: string; name?: string; category?: string; regionBits?: number; systemName?: string; systemIndex?: number };
type RegionCandidate = { poolId: string; name: string; systemIndex: number };

/** Produce research leads only. Region bits do not establish a particular mission
 * spawn or its availability. These candidates must never become recommendations. */
export function buildRegionResourceSourceResearch(rows: readonly OfficialRow[], raw: readonly UpstreamRecord[]) {
    const regions: RegionCandidate[] = [];
    for (const [poolId, pool] of Object.entries(pools.pools)) {
        const indexes = [...new Set(raw.filter(r => r.category === "Node" && r.systemName === pool[0])
            .map(r => r.systemIndex).filter((n): n is number => Number.isInteger(n) && n! >= 0 && n! < 31))];
        if (indexes.length === 1) regions.push({ poolId, name: String(pool[0]), systemIndex: indexes[0]! });
    }
    const enemies = new Map<string, UpstreamRecord[]>();
    for (const record of raw) {
        if (record.category !== "Enemy" || !record.name || !record.uniqueName) continue;
        const source = dataSourceId(["resourcebyavatar", record.name]);
        const group = enemies.get(source) ?? []; group.push(record); enemies.set(source, group);
    }
    const sources = new Map<string, OfficialRow[]>();
    for (const row of rows) {
        if (row.section !== "Resource Drops by Source" || row.label !== "Region Resource"
            || !row.sourceId.startsWith("data:resourcebyavatar/")) continue;
        const group = sources.get(row.sourceId) ?? []; group.push(row); sources.set(row.sourceId, group);
    }
    return [...sources].sort(([a], [b]) => a.localeCompare(b)).map(([sourceId, sourceRows]) => {
        const candidates = (enemies.get(sourceId) ?? []).filter(e => Number.isSafeInteger(e.regionBits) && e.regionBits! > 0)
            .map(e => ({ path: e.uniqueName!, regionBits: e.regionBits!,
                possiblePools: regions.filter(r => Math.floor(e.regionBits! / 2 ** r.systemIndex) % 2 === 1)
                    .map(r => r.poolId).sort() }))
            .sort((a, b) => a.path.localeCompare(b.path));
        const rolls = [...new Set(sourceRows.map(r => JSON.stringify([r.trigger ?? null, r.chance])))].sort()
            .map(value => { const [trigger, chance] = JSON.parse(value) as [number | null, number]; return { trigger, chance }; });
        return { sourceId, status: candidates.some(c => c.possiblePools.length) ? "in progress" : "pending",
            officialRowCount: sourceRows.length, rolls, candidates,
            nextAction: "Verify the exact enemy variant, region and mission spawn conditions before creating item routes." };
    });
}
