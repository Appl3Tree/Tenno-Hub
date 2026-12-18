import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

// Full-table fingerprints link each published distribution to its exact WFCD parent.
// The published names do not identify the enemy variants that use each table.
const specs = [
    ["Corpus Power Carrier", "corpus-power-carrier", "2a355e007e324558e65ac311d29c0ed8", "40f35d56f33fdf25a2bb0585e93b369f85a1c376f993b9895d0bdbe9c93676ac", "78957b137c71f657dd5da3c15e470634", "59fe67bcbedcf553382c3336eb0adcd54a17aec24168b28e945395dd151bb9ea"],
    ["Hellion Power Carrier", "hellion-power-carrier", "443c9430cd2af5f4c475bfd6cbdfc012", "40f35d56f33fdf25a2bb0585e93b369f85a1c376f993b9895d0bdbe9c93676ac", "92b75243112e517a92e235a08ff5f36c", "ebfb077ba284db598b6bb3d701dc20dd7e6a6860ed28c5a3dea1039e359f9e9a"],
    ["Orm Crewman", "orm-crewman", "1b5addd57ce4aecea6ae9745d97a47ff", "40f35d56f33fdf25a2bb0585e93b369f85a1c376f993b9895d0bdbe9c93676ac", "affee1bf5bd02107f1673f9e2a4a4af5", "cec5e1e11d0aca2b003c259e7a1910189564ad646c86bf4e344f1f285901ef12"],
    ["Orm Detron Crewman", "orm-detron-crewman", "81de8fb7b10e1c631635fe370fa33c8b", "66ec2b606f94de44b16c6d804ed90c3dc3ffe1e81b5b86f342b47dd8effdc977", "4dd68142d3234b44b17a129b5f1f129a", "cec5e1e11d0aca2b003c259e7a1910189564ad646c86bf4e344f1f285901ef12"],
    ["Orm Tech", "orm-tech", "1836858e88ea07149fa32235256dde4a", "cec5e1e11d0aca2b003c259e7a1910189564ad646c86bf4e344f1f285901ef12", "670293b677f4282bd50aed59a8021be5", "c59bf8587d9c6ef54619fd06655cf4001b8435111f2a79b8df461bbfccb540fd"],
] as const;
const evidence: SourceEvidence[] = [
    { source: "official", dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables", field: "Distinct enemy mod table distribution", confidence: "verified" },
    { source: "wfcd", dataset: "external/warframe-drop-data/raw/enemyModTables.json", sourceUrl: "https://github.com/WFCD/warframe-drop-data", field: "Distinct enemy mod table identity", confidence: "verified" },
];
function tables(spec: typeof specs[number], rows: readonly OfficialRow[]) {
    const source = "data:enemymod/" + spec[1];
    const all = rows.filter(r => r.sourceId === source && r.section === "Mod Drops by Source");
    const groups = [[spec[2], spec[3]], [spec[4], spec[5]]].map(([id, fingerprint]) => {
        const slots = all.filter(r => r.sourceTableId === id && r.tableFingerprint === fingerprint);
        if (!slots.length || new Set(slots.map(r => r.label)).size !== slots.length
            || slots.some(r => r.trigger === undefined || r.trigger !== slots[0]!.trigger)) throw new Error("Changed mod table: " + source);
        return { id: id!, slots };
    });
    if (groups.reduce((n, g) => n + g.slots.length, 0) !== all.length) throw new Error("Unexpected mod table: " + source);
    return groups;
}
export function reconcileDistinctEnemyModTables(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const replacements = new Map<string, AcquisitionRoute[]>();
    for (const spec of specs) {
        const source = "data:enemymod/" + spec[1], groups = tables(spec, rows);
        const original = routes.filter(r => r.sourceId === source);
        const labels = new Set(groups.flatMap(g => g.slots.filter(s => !/^[\d,]+ Endo$/.test(s.label)).map(s => s.label)));
        if (original.length !== labels.size || original.some(r => !labels.has(r.rewardAlias.value))
            || new Set(original.map(r => r.rewardAlias.value)).size !== labels.size) throw new Error("Changed mod projections: " + source);
        for (const route of original) {
            if (route.availability !== "unknown" || !route.context.tableId?.startsWith("enemyModTables/")) throw new Error("Review mod access: " + route.id);
            const matches = groups.flatMap(g => g.slots.filter(s => s.label === route.rewardAlias.value).map(slot => ({ group: g, slot })));
            if (!matches.length) throw new Error("Missing mod slot: " + route.id);
            replacements.set(route.id, matches.map(({ group, slot }, index) => ({ ...route,
                id: index === 0 ? route.id : "mod-roll:" + researchFingerprint([route.id, group.id]).slice(0, 24),
                context: { ...route.context, tableId: `enemyModTables/${spec[0]}/${group.id}`,
                    variant: `Published mod table ${group.id === spec[2] ? 1 : 2}, enemy variant unconfirmed` },
                chance: { kind: "conditional", value: slot.chance, semantics: "table-slot", condition: "Mod table selection",
                    trigger: { kind: "known", value: slot.trigger!, semantics: "independent-roll" } },
                quantityMin: 1, quantityMax: 1,
                evidence: [...route.evidence.filter(e => e.field !== "drop chance conflict"), ...evidence],
            })));
        }
    }
    return routes.flatMap(r => replacements.get(r.id) ?? [r]);
}
export function buildDistinctEnemyModReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.field === "Distinct enemy mod table distribution"))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({ key: r.rewardItemId + "|" + r.sourceId + "|" + r.id + "|distinct-mod-table",
            itemId: r.rewardItemId, sourceId: r.sourceId, routeIds: [r.id], fingerprint: researchFingerprint([r]),
            scope: "distinct-enemy-mod-table", status: "in progress", nextAction: "Identify enemy variant access and verify alternative methods." }));
}
export function auditDistinctEnemyModTables(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    for (const spec of specs) {
        const groups = tables(spec, rows), source = "data:enemymod/" + spec[1];
        const expected = groups.flatMap(g => g.slots.filter(s => !/^[\d,]+ Endo$/.test(s.label)).map(s => ({ id: g.id, slot: s })));
        const actual = routes.filter(r => r.sourceId === source);
        if (actual.length !== expected.length) throw new Error("Missing distinct mod routes: " + source);
        for (const { id, slot } of expected) {
            const matches = actual.filter(r => r.rewardAlias.value === slot.label && r.context.tableId?.endsWith("/" + id));
            const r = matches[0];
            if (matches.length !== 1 || !r || r.availability !== "unknown" || r.chance.kind !== "conditional"
                || r.chance.value !== slot.chance || r.chance.trigger.kind !== "known" || r.chance.trigger.value !== slot.trigger
                || !r.context.variant?.includes("unconfirmed") || r.quantityMin !== 1) throw new Error("Invalid distinct mod slot: " + source + " " + slot.label);
        }
    }
}
