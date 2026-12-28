import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { normalizeOfficialMissionRows } from "../lib/officialDropTables";
import { annotateRefreshedModTables, refreshOfficialModTables } from "../lib/refreshOfficialModTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const readSnapshot = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const previous = readSnapshot("scripts/data/official-drop-rows.v1.json.gz");
const current = readSnapshot("scripts/data/official-drop-rows.current.v1.json.gz");

describe("official mod table refresh", () => {
    it("reconciles complete distributions and independent trigger changes", () => {
        const result = refreshOfficialModTables(previous, current);
        expect(result.sources.size).toBe(10);
        expect(result.rows.find(row => row.sourceId === "data:enemymod/sump-captor")?.trigger).toBe(0.06);
        const row = result.rows.find(row => row.sourceId === "data:enemymod/drowner-aerofolis" && row.label === "15 Endo");
        expect(row?.chance).toBe(0.746);
        expect(row?.trigger).toBe(0.03);
    });
    it("tolerates canonicalized mission sourceIds produced by a fresh refresh:official run", () => {
        const refreshedCurrent = { ...current, rows: normalizeOfficialMissionRows(current.rows) };
        const result = refreshOfficialModTables(previous, refreshedCurrent);
        expect(result.sources.size).toBe(10);
        expect(result.rows.find(row => row.sourceId === "data:enemymod/sump-captor")?.trigger).toBe(0.06);
    });
    it("rejects unrelated source changes", () => {
        const altered = { ...current, rows: current.rows.map((row: object, index: number) =>
            index === 0 ? { ...row, chance: 0.123 } : row) };
        expect(() => refreshOfficialModTables(previous, altered)).toThrow("Unexpected official snapshot change");
        expect(() => refreshOfficialModTables(previous, { ...current, sha256: "changed" })).toThrow("snapshots changed");
    });
    it("annotates only routes matching the refreshed slot and trigger", () => {
        const result = refreshOfficialModTables(previous, current);
        const slot = result.rows.find(row => row.sourceId === "data:enemymod/sump-captor")!;
        const route = { sourceId: slot.sourceId, rewardAlias: { value: slot.label }, evidence: [],
            chance: { kind: "conditional", value: slot.chance, trigger: { kind: "known", value: slot.trigger } } } as unknown as AcquisitionRoute;
        expect(annotateRefreshedModTables([route], result.sources, result.sourceSha256, result.rows)[0]?.evidence).toHaveLength(1);
        const mismatched = { ...route, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const } };
        expect(annotateRefreshedModTables([mismatched], result.sources, result.sourceSha256, result.rows)[0]?.evidence).toHaveLength(0);
    });
});
