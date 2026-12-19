import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../catalog/loadFullCatalog";
import { computeMasteryPlannerSummary } from "../masteryPlanner";

const firstWarframe = FULL_CATALOG.displayableInventoryItemIds.find((id) => FULL_CATALOG.recordsById[id]?.categories.some((category) => /warframe/i.test(category)));

describe("mastery planner", () => {
    it("returns a stable category breakdown and manual-rank fallback", () => {
        const summary = computeMasteryPlannerSummary({ player: { masteryRank: 14 }, mastery: { mastered: {}, xpByItem: {} }, inventory: { counts: {} }, goals: [] });
        expect(summary.mastery.effectiveMr).toBe(14);
        expect(summary.masteryRankLabel).toBe("MR 14");
        expect(summary.categories).toHaveLength(10);
        expect(summary.categories.every((category) => category.totalMasterableCount >= 0)).toBe(true);
    });

    it("counts a catalog item as mastered and awards its category XP", () => {
        expect(firstWarframe).toBeDefined();
        if (!firstWarframe) return;
        const summary = computeMasteryPlannerSummary({ mastery: { mastered: { [firstWarframe]: true }, xpByItem: {} }, inventory: { counts: {} } });
        const warframes = summary.categories.find((category) => category.category === "Warframes");
        expect(warframes?.masteredCount).toBeGreaterThan(0);
        expect(warframes?.earnedXp).toBeGreaterThanOrEqual(6_000);
    });

    it("supports category and search filters", () => {
        const summary = computeMasteryPlannerSummary({ mastery: { mastered: {}, xpByItem: {} }, inventory: { counts: {} } }, { category: "Warframes", search: "excalibur" });
        expect(summary.allUnmastered.every((item) => `${item.name} ${item.catalogId}`.toLowerCase().includes("excalibur"))).toBe(true);
    });
});
