import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditOfficialArcaneQuantities, buildOfficialArcaneQuantityReviews, fillOfficialArcaneQuantities, auditOfficialArcaneProjections, reconcileOfficialArcaneProjections } from "../lib/officialArcaneQuantities";

const id = "mods:/Lotus/Upgrades/CosmeticEnhancers/Test";
const catalog = { [id]: { id, displayName: "Arcane Test" } };
const rows: OfficialRow[] = [{ section: "Mod Drops by Source", sourceId: "data:enemy/test", label: "Arcane Test", chance: 0.5, trigger: 0.1 }];
function fixture() {
    return { id: "route:test", rewardItemId: id, rewardAlias: { value: "Arcane Test" }, sourceId: "data:enemy/test",
        sourceKind: "enemy", context: {}, quantityMin: null, quantityMax: null, evidence: [],
        chance: { kind: "conditional", value: 0.5, trigger: { kind: "known", value: 0.1 } } } as unknown as AcquisitionRoute;
}
describe("published Arcane quantities", () => {
    it("records exact enemy slots with auditable fingerprints", () => {
        const routes = fillOfficialArcaneQuantities([fixture()], rows, catalog, "hash", new Set());
        expect(routes[0]).toMatchObject({ quantityMin: 1, quantityMax: 1 });
        expect(buildOfficialArcaneQuantityReviews(routes)[0]).toMatchObject({ itemId: id, quantity: 1 });
        expect(() => auditOfficialArcaneQuantities(routes, rows, catalog, "hash", new Set())).not.toThrow();
        expect(() => auditOfficialArcaneQuantities(routes, rows, catalog, "changed", new Set())).toThrow();
    });
    it("preserves ambiguous, protected, bundled and mismatched slots", () => {
        const fill = (r: OfficialRow[], c = catalog, protectedItems = new Set<string>()) =>
            fillOfficialArcaneQuantities([fixture()], r, c, "hash", protectedItems)[0]?.quantityMin;
        expect(fill([...rows, ...rows])).toBeNull();
        expect(fill([{ ...rows[0]!, trigger: 0.2 }])).toBeNull();
        expect(fill([{ ...rows[0]!, cacheQuantity: 2 }])).toBeNull();
        expect(fill(rows, { ...catalog, "mods:/Lotus/Upgrades/CosmeticEnhancers/Other": { id: "mods:/Lotus/Upgrades/CosmeticEnhancers/Other", displayName: "Arcane Test" } })).toBeNull();
        expect(fill(rows, catalog, new Set([id]))).toBeNull();
    });
    it("requires matching mission rotation and mode", () => {
        const route = { ...fixture(), sourceKind: "mission", sourceId: "data:node/test",
            context: { rotation: "B", gameMode: "Defense", isEvent: false },
            chance: { kind: "known", value: 0.5, semantics: "table-slot" } } as AcquisitionRoute;
        const mission: OfficialRow = { section: "Missions", sourceId: route.sourceId, label: "Arcane Test",
            chance: 0.5, rotation: "B", gameMode: "Defense", isEvent: false };
        expect(fillOfficialArcaneQuantities([route], [mission], catalog, "hash", new Set())[0]?.quantityMin).toBe(1);
        expect(fillOfficialArcaneQuantities([route], [{ ...mission, rotation: "A" }], catalog, "hash", new Set())[0]?.quantityMin).toBeNull();
        expect(fillOfficialArcaneQuantities([route], [{ ...mission, isEvent: true }], catalog, "hash", new Set())[0]?.quantityMin).toBeNull();
    });
});

describe("Arcane mission projections", () => {
    it("retains one verified slot and links the legacy projection", () => {
        const target = { ...fixture(), sourceKind: "mission", sourceId: "data:node/test",
            context: { nodeId: "data:node/test", rotation: "B", gameMode: "Defense", isEvent: false, tableId: "missionRewards/test" },
            chance: { kind: "known", value: 0.5, semantics: "table-slot" },
            evidence: [{ source: "official", field: "drop chance" }] } as unknown as AcquisitionRoute;
        const legacy = { ...target, id: "local-route:legacy", context: { ...target.context, tableId: "json/Arcanes.json" },
            chance: { kind: "unknown", reason: "Unclassified" }, availability: "unknown", inputs: [], costs: [], prerequisites: [],
            evidence: [] } as unknown as AcquisitionRoute;
        const mission: OfficialRow = { section: "Missions", sourceId: target.sourceId, label: "Arcane Test",
            chance: 0.5, rotation: "B", gameMode: "Defense", isEvent: false };
        const result = reconcileOfficialArcaneProjections([legacy, target], [mission], catalog, new Set());
        expect(result.routes.map(r => r.id)).toEqual([target.id]);
        expect(result.crosswalk[0]).toMatchObject({ removedId: legacy.id, canonicalId: target.id });
        expect(() => auditOfficialArcaneProjections(result.routes, [mission], catalog, "a".repeat(64), result.crosswalk)).not.toThrow();
        expect(reconcileOfficialArcaneProjections([legacy, target], [mission], catalog, new Set([id])).routes).toHaveLength(2);
        expect(reconcileOfficialArcaneProjections([legacy, target], [{ ...mission, rotation: "A" }], catalog, new Set()).routes).toHaveLength(2);
    });
});

it("preserves distinct enemy variants while collapsing an exact enemy projection", () => {
    const target = { ...fixture(), context: { enemyId: "data:enemy/test" },
        chance: { kind: "conditional", value: 0.5, trigger: { kind: "known", value: 0.1 } },
        evidence: [{ source: "official", field: "drop chance" }] } as unknown as AcquisitionRoute;
    const legacy = { ...target, id: "local-route:legacy", chance: { kind: "unknown", reason: "Unclassified" },
        availability: "unknown", inputs: [], costs: [], prerequisites: [], evidence: [] } as unknown as AcquisitionRoute;
    const variant = { ...target, id: "route:special", sourceId: "data:enemy/test-special",
        context: { enemyId: "data:enemy/test-special" } };
    const result = reconcileOfficialArcaneProjections([legacy, target, variant], rows, catalog, new Set());
    expect(result.routes.map(r => r.id)).toEqual([target.id, variant.id]);
    expect(result.crosswalk).toHaveLength(1);
    expect(() => auditOfficialArcaneProjections(result.routes, rows, catalog, "a".repeat(64), result.crosswalk)).not.toThrow();
});
