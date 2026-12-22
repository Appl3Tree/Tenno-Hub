import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../catalog/loadFullCatalog";
import { getEquipmentMasteryScale } from "../../catalog/masteryEquipment";
import { isOverLevelWeapon } from "../../catalog/overLevelWeapons";
import { computeMasteryPlannerSummary } from "../masteryPlanner";

const firstWarframe = FULL_CATALOG.displayableInventoryItemIds.find((id) => FULL_CATALOG.recordsById[id]?.categories.some((category) => /warframe/i.test(category)));

describe("mastery planner", () => {
    it("returns a stable category breakdown and manual-rank fallback without quest stage keys", () => {
        const summary = computeMasteryPlannerSummary({ player: { masteryRank: 14 }, mastery: { mastered: {}, xpByItem: {} }, inventory: { counts: {} }, goals: [] });
        expect(summary.mastery.effectiveMr).toBe(14);
        expect(summary.masteryRankLabel).toBe("MR 14");
        expect(summary.categories).toHaveLength(10);
        expect(summary.categories.every((category) => category.totalMasterableCount >= 0)).toBe(true);
        expect(summary.allUnmastered.some((item) => item.catalogId.includes("/Lotus/Types/Keys/"))).toBe(false);
    });

    it("counts a catalog item as mastered and awards its category XP", () => {
        expect(firstWarframe).toBeDefined();
        if (!firstWarframe) return;
        const summary = computeMasteryPlannerSummary({ mastery: { mastered: { [firstWarframe]: true }, xpByItem: {} }, inventory: { counts: {} } });
        const warframes = summary.categories.find((category) => category.category === "Warframes");
        expect(warframes?.masteredCount).toBeGreaterThan(0);
        expect(warframes?.earnedXp).toBeGreaterThanOrEqual(6_000);
    });

    it("credits partial mastery above rank 30 for rank-40 weapons and Necramechs", () => {
        const overLevelId = FULL_CATALOG.displayableInventoryItemIds.find((id) => {
            const record = FULL_CATALOG.recordsById[id];
            return Boolean(record && isOverLevelWeapon(record.path));
        });
        const necramechId = FULL_CATALOG.displayableInventoryItemIds.find((id) =>
            FULL_CATALOG.recordsById[id]?.path.includes("EntratiMech"),
        );
        expect(overLevelId).toBeDefined();
        expect(necramechId).toBeDefined();
        if (!overLevelId || !necramechId) return;
        const overLevelPath = FULL_CATALOG.recordsById[overLevelId]!.path;
        const necramechPath = FULL_CATALOG.recordsById[necramechId]!.path;
        const weaponScale = getEquipmentMasteryScale(overLevelPath)!;
        const necramechScale = getEquipmentMasteryScale(necramechPath)!;
        expect(weaponScale.maxRank).toBe(40);
        expect(necramechScale.maxRank).toBe(40);

        const summary = computeMasteryPlannerSummary({
            mastery: {
                mastered: {},
                xpByItem: {
                    [overLevelPath]: weaponScale.affinityBase * 35 * 35,
                    [necramechPath]: necramechScale.affinityBase * 39 * 39,
                },
            },
            inventory: { counts: {} },
        });
        expect(summary.mastery.breakdown.equipment).toBe(3_500 + 7_800);
    });

    it("supports category and search filters", () => {
        const summary = computeMasteryPlannerSummary({ mastery: { mastered: {}, xpByItem: {} }, inventory: { counts: {} } }, { category: "Warframes", search: "excalibur" });
        expect(summary.allUnmastered.every((item) => `${item.name} ${item.catalogId}`.toLowerCase().includes("excalibur"))).toBe(true);
    });

    it("computes MR 22 mastery points from raw item affinity, star chart, and intrinsics without pushing to LR 5", () => {
        expect(firstWarframe).toBeDefined();
        if (!firstWarframe) return;
        const summary = computeMasteryPlannerSummary({
            player: { masteryRank: 22 },
            mastery: {
                mastered: { [firstWarframe]: true },
                xpByItem: { [firstWarframe]: 8_204_405 },
            },
            inventory: { counts: {} },
            missions: {
                nodeCompleted: {
                    "node:junction_venus_earth": true,
                    "node:mr/earth/sover-strait": true,
                },
                steelPathNodeCompleted: {
                    "node:mr/phobos/roche": true,
                },
            },
            intrinsics: {
                railjack: { LPS_PILOTING: 6, LPS_GUNNERY: 7, LPS_ENGINEERING: 6, LPS_TACTICAL: 6, LPS_COMMAND: 7 },
                duviri: { LPS_DRIFT_RIDING: 10, LPS_DRIFT_COMBAT: 7, LPS_DRIFT_OPPORTUNITY: 10, LPS_DRIFT_ENDURANCE: 3 },
            },
        });
        expect(summary.mastery.effectiveMr).toBe(22);
        expect(summary.masteryRankLabel).toBe("MR 22");
        expect(summary.mastery.computedMr).toBeLessThan(30);
        expect(summary.mastery.breakdown).toEqual({
            equipment: 6_000,
            starChartNormal: 1_000,
            starChartSteelPath: 157,
            railjackIntrinsics: 48_000,
            duviriIntrinsics: 45_000,
        });
        expect(summary.mastery.totalXp).toBe(100_157);
    });
});
