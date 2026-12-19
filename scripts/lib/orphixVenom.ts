import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import { CurrencyRewardSchema, type CurrencyReward } from "../../src/domain/items/currencyRewardData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

export const ORPHIX_VENOM = "data:key/operation-orphix-venom";
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Orphix Venom published reward distributions", confidence: "verified" };
const event: SourceEvidence = { source: "official", dataset: "Orphix Venom: Update 29.6.5",
    sourceUrl: "https://www.warframe.com/en/patch-notes/switch/29-6-5", field: "Limited-time operation and access", confidence: "verified" };
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Operation Orphix Venom",
    sourceUrl: "https://wiki.warframe.com/w/Operation:_Orphix_Venom", field: "AABC rotation and original event reward table", confidence: "verified" };
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);
const signature = (rows: OfficialRow[]) => JSON.stringify(rows.map(r => [r.rotation, r.label, Math.round(r.chance * 10000)])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), "en")));

/** The export repeats the same heading five times without difficulty labels.
 * Preserve each distinct published distribution and the multiplicity of identical blocks. */
export function orphixTables(rows: readonly OfficialRow[]) {
    const published = rows.filter(r => r.sourceId === ORPHIX_VENOM);
    const blocks: OfficialRow[][] = [];
    for (const row of published) {
        if (row.section !== "Keys" || !["A", "B", "C"].includes(row.rotation ?? "") || row.trigger !== undefined)
            throw new Error("Unexpected Orphix reward context.");
        if (!blocks.length || row.rotation === "A" && blocks.at(-1)!.at(-1)!.rotation === "C") blocks.push([]);
        blocks.at(-1)!.push(row);
    }
    if (blocks.length !== 5 || blocks.some(b => !["A", "B", "C"].every(rot => b.some(r => r.rotation === rot))))
        throw new Error("Orphix published blocks changed.");
    const unique = new Map<string, { rows: OfficialRow[]; count: number; first: number }>();
    blocks.forEach((block, i) => {
        const key = signature(block), existing = unique.get(key);
        if (existing) existing.count++;
        else unique.set(key, { rows: block, count: 1, first: i + 1 });
    });
    const tables = [...unique.values()];
    const fingerprints = [
        "0952da94145cdbd5eea1f599d3a9ab9ce11cc65831dde76914cc294ebf606a1b",
        "1b0cfec01ba5527afb6a96e183082554ef18b42b4de0602b8195f55a10fc2fbf",
        "c15b13a339a6cee58d37d5a1d031f16558a9bd278ebe57681d16b78748501011",
    ];
    if (tables.some((t, i) => createHash("sha256").update(signature(t.rows)).digest("hex") !== fingerprints[i]))
        throw new Error("Orphix reward distribution fingerprint changed.");
    if (tables.length !== 3 || tables.map(t => t.count).join() !== "1,3,1"
        || tables.map(t => t.rows.length).join() !== "19,18,19"
        || !tables[0]!.rows.some(r => r.label === "500 Endo" && r.rotation === "A" && r.chance === .6818000000000001)
        || !tables[1]!.rows.some(r => r.label === "1000 Endo" && r.rotation === "A" && r.chance === .3333)
        || !tables[2]!.rows.some(r => r.label === "750 Endo" && r.rotation === "A" && r.chance === .5435))
        throw new Error("Orphix published distributions changed.");
    for (const t of tables) for (const rotation of ["A", "B", "C"]) {
        const slots = t.rows.filter(r => r.rotation === rotation);
        if (new Set(slots.map(r => r.label)).size !== slots.length
            || Math.abs(slots.reduce((sum, r) => sum + r.chance, 0) - 1) > .0006)
            throw new Error("Invalid Orphix rotation distribution.");
    }
    return tables;
}

export function normalizeOrphixRows(rows: OfficialRow[]) {
    orphixTables(rows);
    return rows.map(r => r.sourceId === ORPHIX_VENOM ? { ...r, handledCurated: true as const } : r);
}

function context(table: number, rotation: string) {
    return { tableId: "orphix-venom/published-" + table + "/" + rotation, rotation, isEvent: true,
        locationLabel: "Operation: Orphix Venom", availabilityWindow: "Historical operation; ended",
        variant: table === 1 ? "Original event reward table" : "Published distribution " + table + "; difficulty unspecified" };
}

export type OrphixProjection = { removedId: string; itemId: string; fingerprint: string; targetIds: string[] };

export function reconcileOrphix(routes: readonly AcquisitionRoute[], rows: OfficialRow[]) {
    const tables = orphixTables(rows);
    const old = routes.filter(r => r.sourceId === ORPHIX_VENOM);
    const byLabel = new Map<string, AcquisitionRoute[]>();
    for (const r of old) {
        const group = byLabel.get(r.rewardAlias.value) ?? []; group.push(r); byLabel.set(r.rewardAlias.value, group);
    }
    const additions: AcquisitionRoute[] = [];
    for (const [index, t] of tables.entries()) for (const row of t.rows) {
        if (/^\d+ Endo$/.test(row.label)) continue;
        const group = byLabel.get(row.label);
        if (!group?.length || new Set(group.map(r => r.rewardItemId)).size !== 1)
            throw new Error("Unresolved Orphix reward identity: " + row.label);
        const template = group[0]!;
        additions.push(AcquisitionRouteSchema.parse({ ...template,
            id: "route:orphix-venom/" + hash(index + "/" + row.rotation + "/" + template.rewardItemId),
            sourceKind: "event", context: context(index + 1, row.rotation!),
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: row.chance, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [
                { kind: "quest", id: PR.HEART_OF_DEIMOS }, { kind: "quest", id: PR.WAR_WITHIN }],
            availability: "temporarily-unavailable", evidence: [...template.evidence, official, event, ...(index === 0 ? [wiki] : [])] }));
    }
    const removed: OrphixProjection[] = old.map(r => ({ removedId: r.id, itemId: r.rewardItemId,
        fingerprint: researchFingerprint(r), targetIds: additions.filter(a => a.rewardItemId === r.rewardItemId).map(a => a.id).sort() }));
    if (removed.some(r => !r.targetIds.length) || new Set(additions.map(r => r.id)).size !== additions.length)
        throw new Error("Invalid Orphix projection crosswalk.");
    return { routes: [...routes.filter(r => r.sourceId !== ORPHIX_VENOM), ...additions], removed };
}

export function buildOrphixCurrencyRewards(rows: readonly OfficialRow[]) {
    if (!rows.some(r => r.sourceId === ORPHIX_VENOM)) return { rewards: [] as CurrencyReward[], coveredRowIndexes: new Set<number>() };
    const tables = orphixTables(rows);
    const rewards: CurrencyReward[] = [];
    for (const [index, t] of tables.entries()) for (const r of t.rows) {
        const match = r.label.match(/^(\d+) Endo$/);
        if (!match) continue;
        rewards.push(CurrencyRewardSchema.parse({ id: "currency-reward:" + hash(ORPHIX_VENOM + "/" + index + "/" + r.rotation),
            currencyId: "currency:endo", sourceId: ORPHIX_VENOM, sourceKind: "mission",
            context: context(index + 1, r.rotation!), unitsPerBundle: Number(match[1]), bundleCount: 1,
            sourceLabel: r.label, chance: { kind: "known", value: r.chance, semantics: "table-slot" },
            availability: "unknown", evidence: [official, event, ...(index === 0 ? [wiki] : [])] }));
    }
    const coveredRowIndexes = new Set(rows.flatMap((r, i) => r.sourceId === ORPHIX_VENOM && /^\d+ Endo$/.test(r.label) ? [i] : []));
    return { rewards, coveredRowIndexes };
}

export function buildOrphixReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === ORPHIX_VENOM && r.sourceKind === "event")
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + ORPHIX_VENOM + "|" + r.context.tableId, itemId: r.rewardItemId,
            sourceId: ORPHIX_VENOM, routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "orphix-venom-table",
            status: "in progress", nextAction: "Verify other acquisition methods for this item." }));
}

export function auditOrphix(routes: readonly AcquisitionRoute[], rows: OfficialRow[], removed: OrphixProjection[]) {
    const tables = orphixTables(rows), actual = routes.filter(r => r.sourceId === ORPHIX_VENOM);
    const byId = new Map(actual.map(r => [r.id, r]));
    if (actual.length !== 48 || removed.length !== 28 || buildOrphixCurrencyRewards(rows).rewards.length !== 8)
        throw new Error("Incomplete Orphix rewards.");
    for (const [index, t] of tables.entries()) for (const row of t.rows) {
        if (/^\d+ Endo$/.test(row.label)) continue;
        const matches = actual.filter(r => r.rewardAlias.value === row.label
            && r.context.tableId === "orphix-venom/published-" + (index + 1) + "/" + row.rotation);
        const r = matches[0];
        if (matches.length !== 1 || !r || r.chance.kind !== "known" || r.chance.value !== row.chance
            || r.sourceKind !== "event" || !(r.availability === "temporarily-unavailable"
                || r.availability === "retired" && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/Lavos(?:Chassis|Helmet|Systems)?Blueprint$/.test(r.rewardItemId)) || !r.context.isEvent) throw new Error("Invalid Orphix slot: " + row.label);
    }
    for (const entry of removed) if (byId.has(entry.removedId) || !/^[a-f0-9]{64}$/.test(entry.fingerprint)
        || !entry.targetIds.length || entry.targetIds.some(id => byId.get(id)?.rewardItemId !== entry.itemId))
        throw new Error("Invalid Orphix crosswalk entry.");
}
