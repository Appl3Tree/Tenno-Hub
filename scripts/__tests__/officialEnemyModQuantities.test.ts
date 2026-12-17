import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditOfficialEnemyModQuantities, fillOfficialEnemyModQuantities, auditOfficialMissionModQuantities, fillOfficialMissionModQuantities } from "../lib/officialEnemyModQuantities";

const catalog = { "mods:/Lotus/Test": { id: "mods:/Lotus/Test", source: "mods", displayName: "Serration" } };
const official: OfficialRow[] = [{ section: "Mod Drops by Source", sourceId: "data:enemymod/test", label: "Serration",
    chance: 0.1, trigger: 0.03 }];
function fixture() {
    return { id: "route:test", rewardItemId: "mods:/Lotus/Test", sourceId: "data:enemymod/test", sourceKind: "enemy",
        rewardAlias: { value: "Serration" }, quantityMin: null, quantityMax: null, evidence: [],
        chance: { kind: "conditional", value: 0.1, trigger: { kind: "known", value: 0.03 } } } as unknown as AcquisitionRoute;
}
describe("official enemy mod quantities", () => {
    it("records one card for an exact official slot", () => {
        const result = fillOfficialEnemyModQuantities([fixture()], official, catalog, "hash");
        expect(result[0]?.quantityMin).toBe(1);
        expect(result[0]?.quantityMax).toBe(1);
        expect(() => auditOfficialEnemyModQuantities(result, official, catalog, "hash")).not.toThrow();
        expect(() => auditOfficialEnemyModQuantities(result, official, catalog, "changed")).toThrow();
    });
    it("leaves ambiguous identities, duplicate slots and mismatched triggers untouched", () => {
        const duplicate = { ...catalog, "mods:/Lotus/Other": { id: "mods:/Lotus/Other", source: "mods", displayName: "Serration" } };
        expect(fillOfficialEnemyModQuantities([fixture()], official, duplicate, "hash")[0]?.quantityMin).toBeNull();
        expect(fillOfficialEnemyModQuantities([fixture()], [...official, ...official], catalog, "hash")[0]?.quantityMin).toBeNull();
        expect(fillOfficialEnemyModQuantities([fixture()], [{ ...official[0]!, trigger: 0.5 }], catalog, "hash")[0]?.quantityMin).toBeNull();
    });
});

describe("official mission mod quantities", () => {
    it("requires an exact rotation, mode and event match", () => {
        const route = { ...fixture(), sourceKind: "mission", sourceId: "data:node/test", context: { rotation: "B", gameMode: "Defense", isEvent: false },
            chance: { kind: "known", value: 0.1, semantics: "table-slot" } } as AcquisitionRoute;
        const rows: OfficialRow[] = [{ section: "Missions", sourceId: "data:node/test", label: "Serration",
            chance: 0.1, rotation: "B", gameMode: "Defense", isEvent: false }];
        const result = fillOfficialMissionModQuantities([route], rows, catalog, "hash");
        expect(result[0]?.quantityMin).toBe(1);
        expect(() => auditOfficialMissionModQuantities(result, rows, catalog, "hash")).not.toThrow();
        expect(fillOfficialMissionModQuantities([route], [{ ...rows[0]!, rotation: "A" }], catalog, "hash")[0]?.quantityMin).toBeNull();
        expect(fillOfficialMissionModQuantities([route], [{ ...rows[0]!, isEvent: true }], catalog, "hash")[0]?.quantityMin).toBeNull();
    });
});
