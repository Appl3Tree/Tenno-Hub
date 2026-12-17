import { describe, expect, it } from "vitest";
import { linkOfficialModTables } from "../lib/officialModTableCrosswalk";
import { parseOfficialDropTables, reconcileOfficialDropTables, buildOfficialRouteAdditionReport } from "../lib/officialDropTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const html = `<h2>Mod Drops by Source:</h2><table>
<tr><th>Test Enemy</th><th>Mod Drop Chance: 10.00%</th></tr>
<tr><td></td><td>Fury</td><td>Common (75.00%)</td></tr>
<tr><td></td><td>Other</td><td>Uncommon (25.00%)</td></tr>
<tr><th>Test Enemy</th><th>Mod Drop Chance: 20.00%</th></tr>
<tr><td></td><td>Fury</td><td>Common (100.00%)</td></tr></table>`;
const raw = { enemyModTables: [
    { _id: "first", enemyName: "Test Enemy", enemyModDropChance: 10, mods: [{ modName: "Fury", chance: 75 }, { modName: "Other", chance: 25 }] },
    { _id: "second", enemyName: "Test Enemy", enemyModDropChance: 20, mods: [{ modName: "Fury", chance: 100 }] },
] };
function route(table: string): AcquisitionRoute {
    return { id: "route:" + table, rewardItemId: "mods:/Lotus/Test/Fury", sourceId: "data:enemymod/test-enemy", sourceKind: "enemy",
        context: { tableId: "enemyModTables/Test Enemy/" + table, enemyId: "data:enemymod/test-enemy" },
        rewardAlias: { value: "Fury", scope: "exact-source", sourceDataset: "test", rationale: "test",
            evidence: { source: "wfcd", dataset: "test", confidence: "verified" } },
        quantityMin: null, quantityMax: null, chance: { kind: "unknown", reason: "test" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown",
        evidence: [{ source: "wfcd", dataset: "test", confidence: "verified" }] };
}
describe("official mod table variants", () => {
    it("links complete distributions and applies each chance only to its exact parent", () => {
        const rows = linkOfficialModTables(parseOfficialDropTables(html).rows, raw);
        expect(rows.map(row => row.sourceTableId)).toEqual(["first", "first", "second"]);
        const result = reconcileOfficialDropTables([route("first"), route("second")], rows);
        expect(result.report.conflictingOfficialContexts).toBe(0);
        expect(result.patches.map(p => [p.id, p.chance])).toMatchObject([
            ["route:first", { kind: "conditional", value: 0.75, trigger: { value: 0.1 } }],
            ["route:second", { kind: "conditional", value: 1, trigger: { value: 0.2 } }],
        ]);
        const additions = buildOfficialRouteAdditionReport([route("first"), route("second")], rows,
            name => ({ id: "mods:/Lotus/Test/" + name, evidence: { source: "wfcd", dataset: "test", confidence: "verified" } }),
            { "data:enemymod/test-enemy": { label: "Test Enemy" } });
        expect(additions.routes).toHaveLength(1);
        expect(additions.routes[0]?.context.tableId).toContain("/first");
    });
    it("withholds unmatched or non-unique table identities", () => {
        const parsed = parseOfficialDropTables(html).rows;
        const rows = linkOfficialModTables(parsed, { enemyModTables: [...raw.enemyModTables, { ...raw.enemyModTables[0], _id: "duplicate" }] });
        expect(rows[0]?.sourceTableId).toBeUndefined();
        const result = reconcileOfficialDropTables([route("first"), route("second")], rows);
        expect(result.gaps.filter(g => g.reason === "source-table-identity-unresolved")).toHaveLength(2);
        expect(result.patches.map(p => p.id)).toEqual(["route:second"]);
    });
});
