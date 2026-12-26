import { describe, expect, it } from "vitest";
import { linkOfficialModTables, OFFICIAL_MOD_TABLE_DUPLICATE_ALIASES, removeCannonBatteryDuplicateProjections } from "../lib/officialModTableCrosswalk";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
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
    it("keeps different full distributions when the exporter reuses one parent ID", () => {
        const sameParent = raw.enemyModTables.map(parent => ({ ...parent, _id: "shared-parent" }));
        const rows = linkOfficialModTables(parseOfficialDropTables(html).rows, { enemyModTables: sameParent });
        expect(rows[0]?.sourceTableId).toBe("shared-parent");
        expect(rows[2]?.sourceTableId).toBe("shared-parent");
        expect(rows[0]?.tableFingerprint).not.toBe(rows[2]?.tableFingerprint);
        expect(rows.some(row => row.suppressedDuplicate)).toBe(false);
    });
    it("links repeated Cannon Battery slots by the complete distribution, not the shared parent alone", () => {
        const { rows: official } = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8"));
        const parents = JSON.parse(readFileSync("external/warframe-drop-data/raw/enemyModTables.json", "utf8"));
        const pinned = official.slice(36530, 36544);
        const linked = linkOfficialModTables(pinned, parents);
        const parentId = "c1f63667723c1a88594bf98fe2874459";
        expect(linked[0]).toMatchObject({ label: "Shatter Burst", chance: .2529,
            sourceTableId: `${parentId}-da7419f15553f1074fd34ffd8dc6d1e63c5e9e5ef10c5d9de684d618bccdd323` });
        expect(linked[7]).toMatchObject({ label: "Shatter Burst", chance: .2529,
            sourceTableId: `${parentId}-0c4aa56e067f3841001eeb2396fc09242ae74d2c2b9c2a1746ec88b043a4ba18` });
        const wrongParent = parents.enemyModTables.map((table: { _id: string; enemyName: string }) =>
            table._id === parentId ? { ...table, enemyName: "Other Enemy" } : table);
        expect(linkOfficialModTables(pinned, { enemyModTables: wrongParent })[0]?.sourceTableId).toBeUndefined();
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

describe("Cannon Battery duplicate heading", () => {
    const alias = OFFICIAL_MOD_TABLE_DUPLICATE_ALIASES[0];
    const slots = [
        { modName: "Bleeding Edge", chance: 25.81 }, { modName: "Energy Inversion", chance: 25.81 },
        { modName: "15 Endo", chance: 25.81 }, { modName: "Modified Munitions", chance: 11.28 },
        { modName: "50 Endo", chance: 11.28 },
    ];
    const canonical = slots.map(m => ({ section: "Mod Drops by Source", sourceId: alias.canonicalSourceId,
        label: m.modName, chance: m.chance / 100, trigger: .03 }));
    const duplicate = canonical.map(row => ({ ...row, sourceId: alias.duplicateSourceId,
        tableFingerprint: alias.fingerprint, sourceTableId: "stale" }));
    const parents = { enemyModTables: [{ _id: alias.canonicalTableId, enemyName: "Mutalist Cannon Battery",
        enemyModDropChance: 3, mods: slots }] };
    it("keeps the named canonical table once and preserves its odds", () => {
        const result = linkOfficialModTables([...duplicate, ...canonical], parents);
        expect(result).toHaveLength(10);
        expect(result.slice(0, 5).every(row => row.suppressedDuplicate)).toBe(true);
        expect(result.slice(5)).toEqual(canonical);
    });
    it("rejects changed or missing canonical evidence", () => {
        expect(() => linkOfficialModTables(duplicate, parents)).toThrow("duplicate alias changed");
        expect(() => linkOfficialModTables([...duplicate, ...canonical], { enemyModTables: [] })).toThrow("duplicate alias changed");
    });
    it("discards stale IDs when no unique parent matches", () => {
        const result = linkOfficialModTables([{ ...duplicate[0]!, sourceId: "data:enemymod/other" }], parents);
        expect(result[0]?.sourceTableId).toBeUndefined();
    });
});

it("removes only the misnamed Cannon Battery mod projections", () => {
    const pairs = ["Bleeding Edge", "Energy Inversion", "Modified Munitions"].flatMap((label, index) =>
        ["cannon-battery", "mutalist-cannon-battery"].map(name => ({
            ...route(name + index), rewardItemId: "mods:" + label, sourceId: "data:enemymod/" + name,
            context: { tableId: "json/Mods.json" }, rewardAlias: { ...route(name).rewardAlias, value: label },
            chance: { kind: "conditional" as const, value: index === 2 ? .1128 : .2581,
                semantics: "table-slot" as const, condition: "test", trigger: { kind: "known" as const,
                    value: .03, semantics: "independent-roll" as const } },
        })));
    const removed: string[] = [];
    const result = removeCannonBatteryDuplicateProjections(pairs, r => removed.push(r.removedId));
    expect(result).toHaveLength(3);
    expect(removed).toHaveLength(3);
    expect(result.every(r => r.sourceId === "data:enemymod/mutalist-cannon-battery")).toBe(true);
    expect(() => removeCannonBatteryDuplicateProjections(pairs.slice(1))).toThrow("projection changed");
});
