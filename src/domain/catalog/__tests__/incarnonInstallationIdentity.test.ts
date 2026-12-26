import { describe, expect, it } from "vitest";
import { buildPublicExportIdentityCatalog } from "../../../../scripts/generate/generatePublicExportIdentityCatalog";
import internalInstallationRecipes from "../../../data/_generated/public-export-internal-installation-recipes.auto.json";
import {
    evaluateCatalogRecordEligibility,
    isRecordGoalEligible,
    isRecordOwnable,
    isRecordPlannerEligible,
} from "../acquisitionEligibility";
import { FULL_CATALOG } from "../loadFullCatalog";
import {
    getNonPlayableRecordInfo,
    isNonPlayableCatalogRecord,
    resolveVerifiedTradability,
} from "../unreleasedCatalogRecords";

const emptyExportMap = { "/Lotus/Test/Unused": {} };

describe("Incarnon installation recipe identity classification", () => {
    it("detects internal installation recipes strictly from raw ExportRecipes structure, not path prefix", () => {
        const result = buildPublicExportIdentityCatalog({
            dictionary: {
                "/Lotus/Language/Items/BlueprintAndItem": "|ITEM| Blueprint",
                "/Lotus/Language/TestAdapter": "Test Incarnon Genesis",
                "/Lotus/Language/TestStandalone": "Test Standalone Weapon",
            },
            exports: {
                "ExportAbilities.json": { ...emptyExportMap },
                "ExportWarframes.json": { ...emptyExportMap },
                "ExportWeapons.json": {
                    "/Lotus/Test/StandaloneWeapon": {
                        name: "/Lotus/Language/TestStandalone",
                        productCategory: "Melee",
                    },
                },
                "ExportRailjackWeapons.json": { ...emptyExportMap },
                "ExportSentinels.json": { ...emptyExportMap },
                "ExportResources.json": {
                    "/Lotus/Types/Items/MiscItems/IncarnonAdapters/Melee/TestIncarnonUnlocker": {
                        name: "/Lotus/Language/TestAdapter",
                        productCategory: "MiscItems",
                    },
                },
                "ExportCustoms.json": { ...emptyExportMap },
                "ExportFlavour.json": { ...emptyExportMap },
                "ExportGear.json": { ...emptyExportMap },
                "ExportKeys.json": { ...emptyExportMap },
                "ExportDrones.json": { ...emptyExportMap },
                "ExportRecipes.json": {
                    // Structural match: hidden, excludeFromCodex, instant, free, single-use, untradable, self-consuming
                    "/Lotus/Test/CustomPath/InstantInstallWrapper": {
                        resultType: "/Lotus/Types/Items/MiscItems/IncarnonAdapters/Melee/TestIncarnonUnlocker",
                        buildPrice: 0,
                        buildTime: 0,
                        skipBuildTimePrice: 0,
                        consumeOnUse: true,
                        num: 1,
                        excludeFromCodex: true,
                        hidden: true,
                        tradable: false,
                        ingredients: [
                            {
                                ItemType: "/Lotus/Types/Items/MiscItems/IncarnonAdapters/Melee/TestIncarnonUnlocker",
                                ItemCount: 1,
                            },
                            {
                                ItemType: "/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem",
                                ItemCount: 20,
                            },
                        ],
                    },
                    // Path looks like an UnlockerBlueprint, but does NOT consume its own resultType -> must NOT match
                    "/Lotus/Types/Items/MiscItems/IncarnonAdapters/UnlockerBlueprints/FakeNonSelfConsumingBlueprint": {
                        resultType: "/Lotus/Types/Items/MiscItems/IncarnonAdapters/Melee/TestIncarnonUnlocker",
                        buildPrice: 0,
                        buildTime: 0,
                        skipBuildTimePrice: 0,
                        consumeOnUse: true,
                        num: 1,
                        excludeFromCodex: true,
                        hidden: true,
                        tradable: false,
                        ingredients: [
                            {
                                ItemType: "/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem",
                                ItemCount: 20,
                            },
                        ],
                    },
                    // Normal standalone crafting blueprint -> must NOT match
                    "/Lotus/Types/Recipes/Weapons/TestStandaloneIncarnonBlueprint": {
                        resultType: "/Lotus/Test/StandaloneWeapon",
                        buildPrice: 20000,
                        buildTime: 43200,
                        skipBuildTimePrice: 35,
                        consumeOnUse: true,
                        num: 1,
                        excludeFromCodex: true,
                        tradable: false,
                        ingredients: [
                            {
                                ItemType: "/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem",
                                ItemCount: 20,
                            },
                        ],
                    },
                },
                "ExportUpgrades.json": { ...emptyExportMap },
                "ExportArcanes.json": { ...emptyExportMap },
                "ExportAvionics.json": { ...emptyExportMap },
            },
            peelyPixNames: {},
            existingItemPaths: new Set(),
            existingModPaths: new Set(),
        });

        expect(result.internalInstallationRecipes).toEqual({
            "/Lotus/Test/CustomPath/InstantInstallWrapper": {
                resultType: "/Lotus/Types/Items/MiscItems/IncarnonAdapters/Melee/TestIncarnonUnlocker",
                resultName: "Test Incarnon Genesis",
            },
        });
        // Identity is still kept in the item supplement for archived/imported records.
        expect(result.items["/Lotus/Test/CustomPath/InstantInstallWrapper"]).toMatchObject({
            name: "Test Incarnon Genesis Blueprint",
            category: "Recipes",
        });
    });

    it("classifies all 45 verified Incarnon installation wrappers as internal_engine_record while keeping all 45 adapters and standalone Incarnon blueprints playable", () => {
        const entries = Object.entries(internalInstallationRecipes);
        const evidenceUrl = "https://wiki.warframe.com/w/Incarnon?oldid=2824949#Acquisition";
        expect(entries).toHaveLength(45);

        for (const [wrapperPath, { resultType, resultName }] of entries) {
            const wrapperId = `items:${wrapperPath}`;
            const adapterId = `items:${resultType}`;

            // Wrapper is classified as internal_engine_record with Wiki installation vs purchase evidence
            const info = getNonPlayableRecordInfo(wrapperId);
            expect(info, wrapperPath).not.toBeNull();
            expect(info?.status).toBe("internal_engine_record");
            expect(info?.label).toBe("Internal Installation Recipe");
            expect(info?.evidenceUrl).toBe(evidenceUrl);
            expect(info?.distinctFrom).toBe(`${resultName} (${resultType})`);
            expect(isNonPlayableCatalogRecord(wrapperId)).toBe(true);
            expect(resolveVerifiedTradability(wrapperId, true)).toBe(false);

            // Runtime ownership/release eligibility path blocks wrapper from ownership, goals, planner, and routes
            const wrapperEligibility = evaluateCatalogRecordEligibility(wrapperId, { rawTradable: false });
            expect(wrapperEligibility.releaseStatus).toBe("internal_sub_item");
            expect(wrapperEligibility.isPlayable).toBe(false);
            expect(wrapperEligibility.canOwn).toBe(false);
            expect(wrapperEligibility.canPinGoal).toBe(false);
            expect(wrapperEligibility.canOpenInPlanner).toBe(false);
            expect(wrapperEligibility.canShowAcquisitionRoutes).toBe(false);
            expect(wrapperEligibility.tradability).toEqual({ tradable: false, verifiedTradable: false });
            expect(wrapperEligibility.authoritativeDisposition?.wikiUrl).toBe(evidenceUrl);
            expect(isRecordOwnable(wrapperId)).toBe(false);
            expect(isRecordGoalEligible(wrapperId)).toBe(false);
            expect(isRecordPlannerEligible(wrapperId)).toBe(false);

            // Archived/imported record identity remains resolvable in FULL_CATALOG
            expect(FULL_CATALOG.recordsById[wrapperId as keyof typeof FULL_CATALOG.recordsById]).toBeDefined();

            // Positive control: corresponding released Incarnon Genesis adapter remains playable and ownable
            expect(getNonPlayableRecordInfo(adapterId), resultType).toBeNull();
            expect(isNonPlayableCatalogRecord(adapterId), resultType).toBe(false);
            const adapterEligibility = evaluateCatalogRecordEligibility(adapterId, { rawTradable: false });
            expect(adapterEligibility.releaseStatus).toBe("playable");
            expect(adapterEligibility.isPlayable).toBe(true);
            expect(adapterEligibility.canOwn).toBe(true);
            expect(adapterEligibility.canPinGoal).toBe(true);
            expect(adapterEligibility.canOpenInPlanner).toBe(true);
            expect(adapterEligibility.canShowAcquisitionRoutes).toBe(true);
            expect(adapterEligibility.authoritativeDisposition).toBeNull();
            expect(isRecordOwnable(adapterId)).toBe(true);
            expect(isRecordGoalEligible(adapterId)).toBe(true);
            expect(isRecordPlannerEligible(adapterId)).toBe(true);
        }

        // Positive control: unrelated standalone Incarnon weapon blueprints remain playable and ownable
        for (const standaloneBlueprintId of [
            "items:/Lotus/Types/Recipes/Weapons/EntFistIncarnonBlueprint",
            "items:/Lotus/Types/Recipes/Weapons/ZarimanHeavyScytheIncarnonBlueprint",
        ]) {
            expect(getNonPlayableRecordInfo(standaloneBlueprintId), standaloneBlueprintId).toBeNull();
            expect(isNonPlayableCatalogRecord(standaloneBlueprintId), standaloneBlueprintId).toBe(false);
            const eligibility = evaluateCatalogRecordEligibility(standaloneBlueprintId, { rawTradable: false });
            expect(eligibility.releaseStatus).toBe("playable");
            expect(eligibility.isPlayable).toBe(true);
            expect(eligibility.canOwn).toBe(true);
            expect(eligibility.canPinGoal).toBe(true);
            expect(eligibility.canOpenInPlanner).toBe(true);
            expect(eligibility.canShowAcquisitionRoutes).toBe(true);
            expect(isRecordOwnable(standaloneBlueprintId)).toBe(true);
        }
    });
});
