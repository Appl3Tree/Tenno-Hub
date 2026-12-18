import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const corpus = "data:resourcebyavatar/corpus-ramsled";
const bloodfrenzy = "data:resourcebyavatar/bloodfrenzy-ramsled";
const section = "Resource Drops by Source";
const corpusTable = [["Cubic Diodes", .3794], ["Ticor Plate", .3794], ["Isos", .2211], ["Aucrux Capacitors", .0201]] as const;
const grineerTable = [["Carbides", .3794], ["Ticor Plate", .3794], ["Gallos Rods", .2211], ["Komms", .0201]] as const;
const key = (label: string, chance: number, trigger: number) => JSON.stringify([label, Math.round(chance * 10000), Math.round(trigger * 10000)]);
const rowKey = (r: OfficialRow) => key(r.label, r.chance, r.trigger ?? -1);
const signature = (table: readonly (readonly [string, number])[], trigger: number) => table.map(([label, chance]) => key(label, chance, trigger)).sort();

/** The Corpus Ramsled heading repeats a Bloodfrenzy table. Its named counterpart
 * publishes that entire table separately. Retain the Corpus resource roll. */
export function normalizeCorpusRamsledRows(rows: OfficialRow[]): OfficialRow[] {
    const select = (id: string) => rows.filter(r => r.section === section && r.sourceId === id);
    const original = select(corpus);
    const counterpart = select(bloodfrenzy);
    const corpusKeys = signature(corpusTable, 1);
    const wrongKeys = signature(grineerTable, .75);
    const sorted = (group: OfficialRow[]) => group.map(rowKey).sort();
    const matches = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);
    const correct = original.filter(r => corpusKeys.includes(rowKey(r)));
    const wrong = original.filter(r => wrongKeys.includes(rowKey(r)));
    if (original.length !== 8 || correct.length !== 4 || wrong.length !== 4
        || !matches(sorted(correct), corpusKeys) || !matches(sorted(wrong), wrongKeys)
        || !matches(sorted(counterpart), wrongKeys)) throw new Error("Corpus Ramsled published tables changed.");
    const excluded = new Set(wrong);
    return rows.map(r => excluded.has(r) ? { ...r, suppressedDuplicate: true } : r);
}

const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Corpus Ramsled resource table and separate Bloodfrenzy table", confidence: "verified" };
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Corpus Ramsled",
    sourceUrl: "https://wiki.warframe.com/w/Corpus_Ramsled", field: "Corpus boarding craft", confidence: "verified" };

export type RamsledProjection = { removedId: string; itemId: string; targetId: string; fingerprint: string };
export function reconcileCorpusRamsled(routes: readonly AcquisitionRoute[]) {
    const removed: RamsledProjection[] = [];
    for (const label of ["Carbides", "Gallos Rods", "Komms"]) {
        const wrong = routes.filter(r => r.sourceId === corpus && r.rewardAlias.value === label);
        const target = routes.filter(r => r.sourceId === bloodfrenzy && r.rewardAlias.value === label);
        if (wrong.length !== 1 || target.length !== 1 || wrong[0]!.rewardItemId !== target[0]!.rewardItemId)
            throw new Error("Corpus Ramsled projection changed: " + label);
        removed.push({ removedId: wrong[0]!.id, itemId: wrong[0]!.rewardItemId, targetId: target[0]!.id,
            fingerprint: researchFingerprint(wrong[0]) });
    }
    const removedIds = new Set(removed.map(r => r.removedId));
    const result = routes.filter(r => !removedIds.has(r.id)).map(r => {
        if (r.sourceId !== corpus) return r;
        const spec = corpusTable.find(([label]) => label === r.rewardAlias.value);
        if (!spec) throw new Error("Unexpected Corpus Ramsled resource: " + r.rewardAlias.value);
        return { ...r, chance: { kind: "conditional" as const, value: spec[1], semantics: "table-slot" as const,
            condition: "Source drop roll", trigger: { kind: "known" as const, value: 1, semantics: "independent-roll" as const } },
            evidence: [...r.evidence.filter(e => e.field !== "drop chance conflict"), official, wiki] };
    });
    return { routes: result, removed };
}

export function auditCorpusRamsled(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], removed: readonly RamsledProjection[]) {
    normalizeCorpusRamsledRows([...rows]);
    const actual = routes.filter(r => r.sourceId === corpus);
    if (actual.length !== 4 || corpusTable.some(([label, value]) => actual.filter(r => r.rewardAlias.value === label
        && r.chance.kind === "conditional" && Math.abs(r.chance.value - value) < 1e-8
        && r.chance.trigger.kind === "known" && r.chance.trigger.value === 1
        && r.evidence.some(e => e.dataset === official.dataset && e.field === official.field)).length !== 1))
        throw new Error("Invalid Corpus Ramsled resources.");
    const byId = new Map(routes.map(r => [r.id, r]));
    if (removed.length !== 3 || new Set(removed.map(r => r.removedId)).size !== 3 || removed.some(r =>
        byId.has(r.removedId) || !/^[a-f0-9]{64}$/.test(r.fingerprint) || byId.get(r.targetId)?.sourceId !== bloodfrenzy
        || byId.get(r.targetId)?.rewardItemId !== r.itemId)) throw new Error("Invalid Corpus Ramsled crosswalk.");
}

export function buildCorpusRamsledReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === corpus).sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
        key: r.rewardItemId + "|" + r.sourceId + "|corpus-ramsled", itemId: r.rewardItemId, sourceId: r.sourceId,
        routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "corpus-ramsled-resource", status: "in progress",
        nextAction: "Verify boarding craft spawn access and remaining acquisition alternatives."
    }));
}
