import { describe, expect, it } from "vitest";
import { normalizeCorpusRamsledRows, reconcileCorpusRamsled } from "../lib/corpusRamsledResources";
import { buildSalvageJunctionTaskRoute } from "../lib/salvageJunctionTaskRoute";
import type { OfficialRow } from "../lib/officialDropTables";

const corpus = "data:resourcebyavatar/corpus-ramsled";
const blood = "data:resourcebyavatar/bloodfrenzy-ramsled";
const good = [["Cubic Diodes", .3794], ["Ticor Plate", .3794], ["Isos", .2211], ["Aucrux Capacitors", .0201]] as const;
const bad = [["Carbides", .3794], ["Ticor Plate", .3794], ["Gallos Rods", .2211], ["Komms", .0201]] as const;
const table = (sourceId: string, entries: readonly (readonly [string, number])[], trigger: number): OfficialRow[] =>
    entries.map(([label, chance]) => ({ section: "Resource Drops by Source", sourceId, label, chance, trigger }));
const rows = [...table(corpus, good, 1), ...table(corpus, bad, .75), ...table(blood, bad, .75)];
const route = (sourceId: string, label: string) => ({ ...buildSalvageJunctionTaskRoute(), id: sourceId + "/" + label,
    sourceId, rewardAlias: { ...buildSalvageJunctionTaskRoute().rewardAlias, value: label } });
const routes = [...good.map(([label]) => route(corpus, label)), ...bad.filter(([label]) => label !== "Ticor Plate")
    .flatMap(([label]) => [route(corpus, label), route(blood, label)])];

describe("Corpus Ramsled resource tables", () => {
    it("excludes the repeated Bloodfrenzy table and preserves the Corpus roll", () => {
        const normalized = normalizeCorpusRamsledRows(rows);
        expect(normalized.filter(r => r.suppressedDuplicate)).toHaveLength(4);
        const result = reconcileCorpusRamsled(routes);
        expect(result.removed).toHaveLength(3);
        expect(result.routes.filter(r => r.sourceId === corpus)).toHaveLength(4);
        expect(result.routes.find(r => r.sourceId === corpus && r.rewardAlias.value === "Ticor Plate")?.chance)
            .toMatchObject({ kind: "conditional", value: .3794, trigger: { value: 1 } });
    });
    it("fails closed when a published counterpart changes", () => {
        expect(() => normalizeCorpusRamsledRows(rows.slice(0, -1))).toThrow();
        const reordered = [...rows];
        [reordered[4], reordered[5]] = [reordered[5]!, reordered[4]!];
        expect(() => normalizeCorpusRamsledRows(reordered)).toThrow("published tables changed");
        expect(() => reconcileCorpusRamsled(routes.slice(0, -1))).toThrow();
    });
});
