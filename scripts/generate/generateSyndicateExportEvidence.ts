import { readFileSync, writeFileSync } from "node:fs";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { SYNDICATE_VENDOR_CATALOG } from "../../src/domain/catalog/syndicates/syndicateVendorCatalog";
import { resolveProfileSyndicate } from "../../src/domain/syndicates/accountRegistry";

type ExportTitle = { level: number; minStanding: number; maxStanding: number };
type ExportSyndicate = {
    dailyLimitBin?: string;
    titles?: ExportTitle[];
    favours?: Array<{ storeItem: string; requiredLevel: number; rankUpReward: boolean }>;
};
const source = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportSyndicates.json", "utf8")) as Record<string, ExportSyndicate>;
const generated = JSON.parse(readFileSync("src/data/_generated/syndicate-offering-identities.auto.json", "utf8")) as Record<string, string>;
const boundaries: Record<string, { bin?: string; source: string; titles: ExportTitle[] }> = {};
const gates: Record<string, { rank: number; storeItem: string; tag: string }> = {};
for (const [tag, definition] of Object.entries(source)) {
    const syndicate = resolveProfileSyndicate(tag);
    if (!syndicate || !definition.titles?.length) continue;
    boundaries[syndicate.id] = {
        bin: definition.dailyLimitBin,
        source: "https://browse.wf/warframe-public-export-plus/ExportSyndicates.json",
        titles: definition.titles.map(({ level, minStanding, maxStanding }) => ({ level, minStanding, maxStanding }))
    };
    const entry = SYNDICATE_VENDOR_CATALOG.find(row => row.id === syndicate.id);
    if (!entry) continue;
    const byPath = new Map<string, number[]>();
    for (const favour of definition.favours ?? []) {
        if (favour.rankUpReward || !Number.isSafeInteger(favour.requiredLevel)) continue;
        const path = favour.storeItem.replace(/^\/Lotus\/StoreItems\//, "/Lotus/");
        byPath.set(path, [...byPath.get(path) ?? [], favour.requiredLevel]);
    }
    for (const vendor of entry.vendors?.length ? entry.vendors : [{ id: "main", offerings: entry.offerings ?? [] }]) {
        for (const offering of vendor.offerings) {
            const id = offering.catalogId ?? generated[`${syndicate.id}::${vendor.id}::${offering.name}`];
            const record = id && FULL_CATALOG.recordsById[id as keyof typeof FULL_CATALOG.recordsById];
            if (!record) continue;
            const ranks = byPath.get(record.path);
            if (!ranks?.length || new Set(ranks).size !== 1) continue;
            gates[`${syndicate.id}::${vendor.id}::${offering.name}`] = {
                rank: ranks[0], storeItem: record.path.replace(/^\/Lotus\//, "/Lotus/StoreItems/"), tag
            };
        }
    }
}
// Tau is absent from the current public export. Wiki rank-local capacities
// and the Fornax cumulative requirements establish the coordinate boundaries.
const wikiStanding = JSON.parse(readFileSync("scripts/data/syndicate-wiki-standing.json", "utf8")) as
    Record<string, { source: string; rankZeroCapacity: number; rankCapacities: number[] }>;
for (const [id, entry] of Object.entries(wikiStanding)) {
    // Prefer a published export when a formerly Wiki-only ladder becomes available.
    if (boundaries[id]) continue;
    if (!resolveProfileSyndicate(id) || entry.rankCapacities.length !== 5 ||
        ![entry.rankZeroCapacity, ...entry.rankCapacities].every(n => Number.isSafeInteger(n) && n > 0)) {
        throw new Error(`Invalid or superseded Wiki standing definition: ${id}`);
    }
    let minStanding = entry.rankZeroCapacity;
    const titles = entry.rankCapacities.map((capacity, index) => {
        const title = { level: index + 1, minStanding, maxStanding: minStanding + capacity };
        minStanding += capacity;
        return title;
    });
    boundaries[id] = { source: entry.source, titles };
}
writeFileSync("src/data/_generated/syndicate-export-evidence.auto.json", JSON.stringify({ boundaries, gates }, null, 2) + "\n");
writeFileSync("src/data/_generated/syndicate-standing-boundaries.auto.json", JSON.stringify(boundaries, null, 2) + "\n");
console.log(`Export evidence: ${Object.keys(boundaries).length} syndicates, ${Object.keys(gates).length} exact offering gates.`);
