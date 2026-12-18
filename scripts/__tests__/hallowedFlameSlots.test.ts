import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { combineHallowedFlameItemSlots, type OfficialRow } from "../lib/officialDropTables";
import { buildOfficialCurrencyRewards } from "../lib/officialCurrencyRewards";

const rows = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")).rows as OfficialRow[];
describe("Hallowed Flame cache slots", () => {
    it("combines six Kuva tables without changing currency slots or source indexes", () => {
        const combined = combineHallowedFlameItemSlots(rows);
        const ku = combined.filter(r => r.originalSlotChance !== undefined);
        expect(ku).toHaveLength(12);
        expect(ku.every(r => r.label.endsWith("Kuva") && r.combinedSlotChances?.length === 2)).toBe(true);
        expect(combined).toHaveLength(rows.length);
        const currencies = buildOfficialCurrencyRewards(combined.filter(r => r.sourceId.includes("hallowed-flame")), {
            "data:transient/hallowed-flame-mission-caches": { label: "Hallowed Flame Mission Caches" },
            "data:transient/hallowed-flame-endurance-caches": { label: "Hallowed Flame Endurance Caches" },
        });
        expect(currencies.rewards.every(r => r.context.isEvent && r.context.availabilityWindow === "Hallowed Flame Tactical Alert")).toBe(true);
        expect(currencies.rewards.some(r => r.sourceLabel === "600 Endo"
            && Math.abs((r.chance.kind === "known" ? r.chance.value : 0) - .3589) < 1e-8)).toBe(true);
    });
    it("rejects incomplete published rotations", () => {
        const partial = rows.filter(r => r.sourceId === "data:transient/hallowed-flame-mission-caches" && r.rotation === "A").slice(1);
        expect(() => combineHallowedFlameItemSlots(partial)).toThrow("item table changed");
    });
});
