import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../catalog/loadFullCatalog";
import { getEquipmentMasteryScale } from "../../catalog/masteryEquipment";
import { isOverLevelWeapon } from "../../catalog/overLevelWeapons";
import { getPrimeAvailabilityStatus } from "../../catalog/primeAvailability";
import { computeIntrinsicsMasteryXp, computeMasteryResult, formatMasteryRankLabel } from "../masteryEngine";
import { computeMasteryPlannerSummary, countMasteryOverrides } from "../masteryPlanner";

const firstWarframe = FULL_CATALOG.displayableInventoryItemIds.find((id) => FULL_CATALOG.recordsById[id]?.categories.some((category) => /warframe/i.test(category)));

describe("mastery planner", () => {
    it.each([
        [0, "MR 0", 0, 2_500],
        [30, "MR 30", 2_250_000, 2_397_500],
        [31, "LR 1", 2_397_500, 2_545_000],
        [32, "LR 2", 2_545_000, 2_692_500],
        [33, "LR 3", 2_692_500, 2_840_000],
        [34, "LR 4", 2_840_000, 2_987_500],
        [35, "LR 5", 2_987_500, 2_987_500],
    ] as const)("labels rank %i and shares the cumulative XP thresholds", (rank, label, xp, nextXp) => {
        const progress = computeMasteryResult({ xpByItem: { equipment: xp }, masteryRank: null });
        expect(formatMasteryRankLabel(progress.effectiveMr)).toBe(label);
        expect(progress).toMatchObject({ effectiveMr: rank, currentRankStartXp: xp, nextRankXp: nextXp });
    });

    it("caps Intrinsics by discipline and counts alternate keys only once", () => {
        expect(computeIntrinsicsMasteryXp({ LPS_PILOTING: 50, STYPE_PILOTING: 4, gunnery: 2 }, { riding: 2, combat: -4 })).toEqual({
            railjackIntrinsics: 18_000,
            duviriIntrinsics: 3_000,
        });
        const summary = computeMasteryPlannerSummary({
            intrinsics: {
                railjack: { piloting: 10, gunnery: 10, engineering: 10, tactical: 10, command: 10 },
                duviri: { riding: 10, combat: 10, opportunity: 10, endurance: 10 },
            },
        });
        expect(summary.mastery.breakdown).toMatchObject({ railjackIntrinsics: 75_000, duviriIntrinsics: 60_000 });
        expect(summary.mastery.totalXp).toBe(135_000);
    });

    it("distinguishes rank-40 XP and gilding-bearing modular equipment from ordinary gear", () => {
        const { allUnmastered } = computeMasteryPlannerSummary({});
        const row = (name: string) => allUnmastered.find(item => item.name === name);
        expect(row("Mag")).toMatchObject({ maxRank: 30, usesOverLevelMastery: false, xp: 6_000, requiresGilding: false });
        for (const name of ["Voidrig", "Bonewidow"]) {
            expect(row(name)).toMatchObject({ category: "Necramechs", maxRank: 40, usesOverLevelMastery: false, xp: 8_000 });
        }
        expect(row("Kuva Ayanga")).toMatchObject({ category: "Arch-Gun", maxRank: 40, usesOverLevelMastery: true, xp: 4_000 });
        expect(row("Paracesis")).toMatchObject({ maxRank: 40, usesOverLevelMastery: true, xp: 4_000 });
        for (const name of ["Catchmoon", "Sepfahn", "Raplak Prism"]) {
            expect(row(name)).toMatchObject({ maxRank: 30, usesOverLevelMastery: false, xp: 3_000, requiresGilding: true });
        }
        for (const name of ["Sly Vulpaphyla", "Vizier Predasite", "Lambeo Moa", "Bhaira Hound"]) {
            expect(row(name)).toMatchObject({ category: "Companions", xp: 6_000, requiresGilding: true });
        }
        expect(row("Flatbelly")).toMatchObject({ category: "Vehicles", xp: 6_000, requiresGilding: false });
    });

    it("uses standard mastery evidence for Necramechs and the overlevel flag for weapons", () => {
        const necramech = "items:/Lotus/Powersuits/EntratiMech/NechroTech";
        const weapon = "items:/Lotus/Weapons/Grineer/HeavyWeapons/GrnHeavyGrenadeLauncher";
        const overLevelMastered = { [necramech]: true, [weapon]: true };
        const weaponOnly = computeMasteryPlannerSummary({ mastery: { overLevelMastered } });
        expect(weaponOnly.mastery.breakdown?.equipment).toBe(4_000);
        expect(weaponOnly.allUnmastered.some(item => item.catalogId === necramech)).toBe(true);
        const both = computeMasteryPlannerSummary({ mastery: { mastered: { [necramech]: true }, overLevelMastered } });
        expect(both.mastery.breakdown?.equipment).toBe(12_000);
        expect(both.allUnmastered.some(item => item.catalogId === necramech || item.catalogId === weapon)).toBe(false);
    });

    it("keeps parent mastery and vault status separate from owned stock", () => {
        const parent = "items:/Lotus/Powersuits/Mag/Mag";
        const variant = "items:/Lotus/Powersuits/Mag/MagPrime";
        const vaulted = FULL_CATALOG.displayableInventoryItemIds.find(id => getPrimeAvailabilityStatus(id) === "vaulted")!;
        const summary = computeMasteryPlannerSummary({
            mastery: { mastered: { [parent]: true } }, inventory: { counts: { [parent]: 1 } },
        });
        expect(summary.allUnmastered.find(item => item.catalogId === variant)).toMatchObject({ ownedCount: 0, mastered: false });
        expect(summary.allUnmastered.find(item => item.catalogId === vaulted)).toMatchObject({ ownedCount: 0, isVaulted: true });
        expect(summary.levelUpNow).toEqual([]);
    });

    it("counts unowned and MR-locked overrides independently without flagging owned, eligible items", () => {
        const eligible = { ownedCount: 1, masteryReq: 5 };
        const unowned = { ownedCount: 0, masteryReq: 5 };
        const locked = { ownedCount: 1, masteryReq: 6 };
        expect(countMasteryOverrides([eligible], 5)).toEqual({ unowned: 0, mrLocked: 0 });
        expect(countMasteryOverrides([eligible, unowned, locked, { ownedCount: 0, masteryReq: 6 }], 5))
            .toEqual({ unowned: 2, mrLocked: 2 });
    });
    it("returns a stable category breakdown and manual-rank fallback without quest stage keys", () => {
        const summary = computeMasteryPlannerSummary({ player: { masteryRank: 14 }, mastery: { mastered: {}, xpByItem: {} }, inventory: { counts: {} }, goals: [] });
        expect(summary.mastery.effectiveMr).toBe(14);
        expect(summary.masteryRankLabel).toBe("MR 14");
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
        expect(summary.mastery.breakdown?.equipment).toBe(3_500 + 7_800);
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
