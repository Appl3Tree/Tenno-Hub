import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { auditOfficialItemQuantities, buildOfficialItemQuantityReviews, fillOfficialItemQuantities, protectedQuantityItems } from "../lib/officialItemQuantities";

const id = "items:/Lotus/Test/Blueprint";
const catalog = { [id]: { id, displayName: "Test Blueprint", categories: ["blueprint"] } };
const rows: OfficialRow[] = [{ section: "Blueprint/Item Drops by Source", sourceId: "data:enemy/test",
    label: "Test Blueprint", chance: 0.5, trigger: 0.1 }];
const route = { id: "local-route:test", rewardItemId: id, rewardAlias: { value: "Test Blueprint" },
    sourceId: "data:enemy/test", sourceKind: "enemy", quantityMin: null, quantityMax: null, evidence: [],
    chance: { kind: "conditional", value: 0.5, trigger: { kind: "known", value: 0.1 } } } as unknown as AcquisitionRoute;

describe("published item quantities", () => {
    it("records a single exact slot and its scoped review", () => {
        const result = fillOfficialItemQuantities([route], rows, catalog, "hash", new Set());
        expect(result[0]).toMatchObject({ quantityMin: 1, quantityMax: 1 });
        expect(buildOfficialItemQuantityReviews(result)[0]).toMatchObject({ itemId: id, quantity: 1, routeIds: [route.id] });
        expect(() => auditOfficialItemQuantities(result, rows, catalog, "hash", new Set())).not.toThrow();
        expect(() => auditOfficialItemQuantities(result, rows, catalog, "changed", new Set())).toThrow();
    });
    it("preserves reviewed, ambiguous, bundled and mismatched slots", () => {
        const protectedItems = protectedQuantityItems([{ itemId: id }], []);
        expect(fillOfficialItemQuantities([route], rows, catalog, "hash", protectedItems)[0]).toBe(route);
        expect(fillOfficialItemQuantities([route], [...rows, ...rows], catalog, "hash", new Set())[0]).toBe(route);
        expect(fillOfficialItemQuantities([route], [{ ...rows[0]!, cacheQuantity: 2 }], catalog, "hash", new Set())[0]).toBe(route);
        expect(fillOfficialItemQuantities([route], [{ ...rows[0]!, trigger: 0.2 }], catalog, "hash", new Set())[0]).toBe(route);
    });
});
