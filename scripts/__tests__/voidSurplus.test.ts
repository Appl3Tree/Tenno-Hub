import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { VOID_SURPLUS_REWARDS } from "../../src/domain/items/voidSurplus";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildVoidSurplusReport, validateVoidSurplusBoosterExport, VOID_TABLE } from "../lib/voidSurplus";
import { TIMED_BOOSTER_EFFECTS } from "../../src/domain/items/timedBoosterEffects";
import { buildCatalogAcquisitionAliases, hasVerifiedOrokinBlueprintAlias, OROKIN_BLUEPRINT_STORE_ALIASES } from "../lib/catalogAcquisitionAliases";
import type { OfficialRow } from "../lib/officialDropTables";

const rows = (JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString()) as { rows: OfficialRow[] }).rows;
describe("Void Surplus", () => {
    it("preserves bundle quantities, costs and the separate escalating Signa roll", () => {
        expect(VOID_SURPLUS_REWARDS.reduce((total, row) => total + row[3], 0)).toBeCloseTo(1);
        const report = buildVoidSurplusReport(rows, FULL_CATALOG.recordsById);
        expect(report.coveredRowIndexes.size).toBe(8);
        expect(report.additions.map(r => r.quantityMin)).toEqual([1000, 10, 1, 1, 1, 1, 1, 1, 1]);
        const boosters = report.additions.filter(r => r.rewardDurationSeconds !== undefined);
        expect(boosters.map(r => r.rewardItemId)).toEqual(TIMED_BOOSTER_EFFECTS.map(e => "items:" + e.path));
        expect(boosters.every(r => r.rewardDurationSeconds === 86400 && r.chance.kind === "known"
            && r.chance.value === .07 && FULL_CATALOG.recordsById[r.rewardItemId]?.isInventoryItem === false)).toBe(true);
        expect(report.additions.every(r => r.costs[0]?.amount === 50000 && classifyRouteAvailability(r) === "rotational")).toBe(true);
        const signa = report.additions[8]!;
        expect(signa.chance).toMatchObject({ kind: "conditional", value: .05, semantics: "independent-roll" });
        expect(signa.context.variant).toContain("4 percentage points");
        expect(classifyRouteAvailability({ ...signa, evidence: signa.evidence.filter(e => e.source !== "official") })).toBe("unknown");
    });
    it("rejects changed booster effect durations and probabilities", () => {
        const raw = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportBoosterPacks.json", "utf8"));
        expect(() => validateVoidSurplusBoosterExport(raw)).not.toThrow();
        const pack = raw["/Lotus/Types/BoosterPacks/BaroTreasureBox"];
        pack.components.find((c: { Item: string }) => c.Item === TIMED_BOOSTER_EFFECTS[0].path).Amount = 259200;
        expect(() => validateVoidSurplusBoosterExport(raw)).toThrow("booster export changed");
    });
    it("rejects changed source rows and missing identities", () => {
        const changed = rows.map(r => r.sourceId === VOID_TABLE && r.label === "1000X Ducats" ? { ...r, chance: .03 } : r);
        expect(() => buildVoidSurplusReport(changed, FULL_CATALOG.recordsById)).toThrow("Void Surplus");
        expect(() => buildVoidSurplusReport(rows, {})).toThrow("Void Surplus");
    });
    it("links only the verified Orokin blueprint StoreItems projections", () => {
        const aliases = buildCatalogAcquisitionAliases(FULL_CATALOG.recordsById);
        for (const { alias, canonical } of OROKIN_BLUEPRINT_STORE_ALIASES) {
            expect(aliases[alias]).toBe(canonical);
            expect(hasVerifiedOrokinBlueprintAlias(alias, canonical, {})).toBe(false);
        }
    });
});
