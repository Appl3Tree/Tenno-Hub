import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

import { FULL_CATALOG, type CatalogId } from "../../catalog/loadFullCatalog";
import { isRecordUnresolvedReleaseHold } from "../../catalog/unreleasedCatalogRecords";
import { getAcquisitionByCatalogId } from "../../../catalog/items/itemAcquisition";
import { PRODUCTION_CRAFTING_RECIPES, getProductionCraftingUses } from "../productionFarmingRecipes";
import {
    buildReverseCraftingDependencies,
    validateFoundryRecipeGraphInvariants,
} from "../foundryRecipeValidation";
import {
    ORBITER, exportFoundryFields, foundryTupleKey, isBoundedFoundryConflict, parseFoundryReceipts,
    verifyFoundryEvidence, verifyOfficialFoundryProjection,
} from "../../../../scripts/lib/foundryAuditEvidence";
import { loadFoundryRecipeExports } from "../../../../scripts/lib/foundryRecipeExports";
import { formatFoundryDuration, isExcludedFoundryRecipe } from "../foundryRecipePolicy";
import { resolveItemRequirementGraph } from "../../../catalog/items/itemRequirements";
import { buildCatalogSharedRequirementPlan } from "../../logic/sharedRequirementCatalog";
import { buildFoundryCraftingPlan } from "../../logic/foundryCraftingSummary";
import { buildWeaponIngredientIndex } from "../../logic/safeToSell";
import { ACQUISITION_BUCKET_COUNT } from "../acquisitionRouteBuckets";
import { ACQUISITION_BUILD_MANIFEST } from "../acquisitionAssetManifestData";
import inventoryFastIndex from "../../../data/_generated/inventory-fast-index.v1.auto.json";
import type { RequirementRecipe } from "../../logic/sharedRequirementEngine";

const ROOT = path.resolve(process.cwd());
const receipts = parseFoundryReceipts(JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/data/foundry-independent-receipts.v1.json"), "utf8")));

describe("Foundry Recipe Overhaul — Deliberate Fault-Injection Suite (Fail-Closed Gates)", () => {
    const validCatalyst: RequirementRecipe = {
        id: "test:valid",
        outputItemId: "items:/Lotus/Weapons/Tenno/Pistol/HeavyPistol",
        outputQuantity: 1,
        blueprints: [{
            itemId: "items:/Lotus/Types/Recipes/Weapons/HeavyPistolBlueprint",
            count: 1,
            consumption: "consumed",
        }],
        ingredients: [{
            itemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell",
            count: 1,
        }],
        buildCredits: 15000,
        buildTimeSeconds: 43200,
    };

    it("1. rejects 0-ingredient active Foundry recipes (Lato / Rising Tide regression)", () => {
        const zeroIngredientLato: RequirementRecipe = {
            id: "fault:lato-zero-ing",
            outputItemId: "items:/Lotus/Weapons/Tenno/Pistol/Pistol",
            outputQuantity: 1,
            blueprints: [{
                itemId: "items:/Lotus/Types/Recipes/Weapons/LatoBlueprint",
                count: 1,
                consumption: "consumed",
            }],
            ingredients: [],
            buildCredits: 15000,
            buildTimeSeconds: 43200,
        };
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: { [zeroIngredientLato.outputItemId]: [zeroIngredientLato] },
            catalog: FULL_CATALOG.recordsById,
        });
        expect(violations.some((v) => v.code === "EMPTY_INGREDIENTS")).toBe(true);
        expect(violations.some((v) => v.code === "EXCLUDED_OR_WRAPPER_RECIPE")).toBe(true);
    });

    it("2. rejects fake Adversary wrapper recipes both in blueprints[] AND leaked inside ingredients[] (Tenet Arca Plasmor / Kuva Hek)", () => {
        const leakedIngredientWrapper: RequirementRecipe = {
            id: "fault:tenet-arca-plasmor-ingredient-leak",
            outputItemId: "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEArcaPlasmor/CrpBEArcaPlasmor",
            outputQuantity: 1,
            blueprints: [],
            ingredients: [{
                itemId: "items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEArcaPlasmorBlueprint",
                count: 1,
            }],
            buildCredits: 10000,
            buildTimeSeconds: 60,
        };
        const leakedBlueprintWrapper: RequirementRecipe = {
            id: "fault:kuva-hek-bp-leak",
            outputItemId: "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hek/KuvaHekWeapon",
            outputQuantity: 1,
            blueprints: [{
                itemId: "items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaHekBlueprint",
                count: 1,
                consumption: "consumed",
            }],
            ingredients: [{ itemId: "items:/Lotus/Types/Items/MiscItems/Salvage", count: 1 }],
            buildCredits: 10000,
            buildTimeSeconds: 60,
        };
        expect(isExcludedFoundryRecipe(leakedIngredientWrapper)).toBe(true);
        expect(isExcludedFoundryRecipe(leakedBlueprintWrapper)).toBe(true);
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: {
                [leakedIngredientWrapper.outputItemId]: [leakedIngredientWrapper],
                [leakedBlueprintWrapper.outputItemId]: [leakedBlueprintWrapper],
            },
            catalog: FULL_CATALOG.recordsById,
        });
        expect(violations.filter((v) => v.code === "EXCLUDED_OR_WRAPPER_RECIPE").length).toBeGreaterThanOrEqual(2);
    });

    it("3. rejects duplicate/collapsed exact (blueprintId, outputItemId) multi-batch pairs", () => {
        const dup1: RequirementRecipe = {
            id: "fault:air-support-a",
            outputItemId: "items:/Lotus/Types/Restoratives/LisetAirSupport",
            outputQuantity: 10,
            blueprints: [{
                itemId: "items:/Lotus/Types/StoreItems/Consumables/LisetAirSupportBlueprint",
                count: 1,
                consumption: "reusable",
            }],
            ingredients: [{ itemId: "items:/Lotus/Types/Items/MiscItems/Ferrite", count: 1200 }],
            buildCredits: 4000,
            buildTimeSeconds: 60,
        };
        const dup2: RequirementRecipe = { ...dup1, id: "fault:air-support-b", outputQuantity: 100 };
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: { [dup1.outputItemId]: [dup1, dup2] },
            catalog: FULL_CATALOG.recordsById,
        });
        expect(violations.some((v) => v.code === "DUPLICATE_BLUEPRINT_OUTPUT_PAIR")).toBe(true);
    });

    it("4. rejects output-only join collision introducing retired Gradivus BrakkBlueprint/GrineerHandcannonBlueprint or unused Detron CorpusHandcannonBlueprint", () => {
        const retiredBrakk: RequirementRecipe = {
            id: "fault:gradivus-brakk",
            outputItemId: "items:/Lotus/Weapons/Grineer/Pistols/GrineerHandShotgun/GrineerHandCannon",
            outputQuantity: 1,
            blueprints: [{
                itemId: "items:/Lotus/Types/Recipes/Weapons/GrineerHandcannonBlueprint",
                count: 1,
                consumption: "consumed",
            }],
            ingredients: [{ itemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell", count: 10 }],
            buildCredits: 25000,
            buildTimeSeconds: 86400,
        };
        const unusedDetron: RequirementRecipe = {
            id: "fault:gradivus-detron",
            outputItemId: "items:/Lotus/Weapons/Corpus/Pistols/CorpusHandShotgun/CorpusHandCannon",
            outputQuantity: 1,
            blueprints: [{
                itemId: "items:/Lotus/Types/Recipes/Weapons/CorpusHandcannonBlueprint",
                count: 1,
                consumption: "consumed",
            }],
            ingredients: [{ itemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell", count: 10 }],
            buildCredits: 25000,
            buildTimeSeconds: 86400,
        };
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: {
                [retiredBrakk.outputItemId]: [retiredBrakk],
                [unusedDetron.outputItemId]: [unusedDetron],
            },
            catalog: FULL_CATALOG.recordsById,
        });
        expect(violations.filter((v) => v.code === "EXCLUDED_OR_WRAPPER_RECIPE").length).toBeGreaterThanOrEqual(2);
    });

    it("5. rejects null/negative buildCredits, null buildTimeSeconds, and invalid counts/outputQuantity", () => {
        const badNumbers: RequirementRecipe = {
            ...validCatalyst,
            id: "fault:bad-numbers",
            outputQuantity: 0,
            buildCredits: null,
            buildTimeSeconds: -1,
            ingredients: [{ itemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell", count: Number.NaN }],
        };
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: { [badNumbers.outputItemId]: [badNumbers] },
            catalog: FULL_CATALOG.recordsById,
        });
        const codes = new Set(violations.map((v) => v.code));
        expect(codes.has("INVALID_OUTPUT_QUANTITY")).toBe(true);
        expect(codes.has("NULL_BUILD_CREDITS")).toBe(true);
        expect(codes.has("NULL_BUILD_TIME")).toBe(true);
        expect(codes.has("INVALID_COUNT")).toBe(true);
    });

    it("6. rejects transitive crafting graph cycles (2-node and 3-node)", () => {
        const itemA = "items:/Lotus/Weapons/Tenno/Pistol/HeavyPistol";
        const itemB = "items:/Lotus/Weapons/Tenno/Akimbo/AkLexPistols";
        const itemC = "items:/Lotus/Weapons/Tenno/Pistol/AutoPistol";
        const recA: RequirementRecipe = {
            ...validCatalyst,
            id: "fault:cycle-a",
            outputItemId: itemA,
            blueprints: [],
            ingredients: [{ itemId: itemB, count: 1 }],
        };
        const recB: RequirementRecipe = {
            ...validCatalyst,
            id: "fault:cycle-b",
            outputItemId: itemB,
            blueprints: [],
            ingredients: [{ itemId: itemC, count: 1 }],
        };
        const recC: RequirementRecipe = {
            ...validCatalyst,
            id: "fault:cycle-c",
            outputItemId: itemC,
            blueprints: [],
            ingredients: [{ itemId: itemA, count: 1 }],
        };
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: { [itemA]: [recA], [itemB]: [recB], [itemC]: [recC] },
            catalog: FULL_CATALOG.recordsById,
        });
        expect(violations.some((v) => v.code === "RECIPE_CYCLE")).toBe(true);
    });

    it("7. rejects dangling ingredient or blueprint catalogIds", () => {
        const dangling: RequirementRecipe = {
            ...validCatalyst,
            id: "fault:dangling-id",
            ingredients: [{ itemId: "items:/Lotus/Types/Items/MiscItems/DoesNotExistFakeResource", count: 5 }],
        };
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: { [dangling.outputItemId]: [dangling] },
            catalog: FULL_CATALOG.recordsById,
        });
        expect(violations.some((v) => v.code === "DANGLING_CATALOG_ID")).toBe(true);
    });

    it("8. rejects unreleased blueprints (50x HundredTeamEnergyTotemBlueprint, RailjackResourceRecipes, FairyQuestKeyBlueprint)", () => {
        const unreleasedEnergy: RequirementRecipe = {
            id: "fault:unreleased-50x-energy",
            outputItemId: "items:/Lotus/Types/Restoratives/TeamEnergyTotem",
            outputQuantity: 50,
            blueprints: [{
                itemId: "items:/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamEnergyTotemBlueprint",
                count: 1,
                consumption: "reusable",
            }],
            ingredients: [{ itemId: "items:/Lotus/Types/Items/MiscItems/PolymerBundle", count: 900 }],
            buildCredits: 3600,
            buildTimeSeconds: 60,
        };
        const unreleasedCarbides: RequirementRecipe = {
            id: "fault:unreleased-carbides",
            outputItemId: "items:/Lotus/Types/Items/RailjackMiscItems/CarbidesRailjackItem",
            outputQuantity: 1,
            blueprints: [{
                itemId: "items:/Lotus/Types/Recipes/RailjackResourceRecipes/CarbidesBlueprint",
                count: 1,
                consumption: "reusable",
            }],
            ingredients: [{ itemId: "items:/Lotus/Types/Items/MiscItems/Ferrite", count: 8500 }],
            buildCredits: 1000,
            buildTimeSeconds: 120,
        };
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: {
                [unreleasedEnergy.outputItemId]: [unreleasedEnergy],
                [unreleasedCarbides.outputItemId]: [unreleasedCarbides],
            },
            catalog: FULL_CATALOG.recordsById,
        });
        expect(violations.filter((v) => v.code === "EXCLUDED_OR_WRAPPER_RECIPE").length).toBeGreaterThanOrEqual(2);
    });

    it("9. rejects unknown blueprint consumption and reverse Used-In dependency parity drift", () => {
        const unknownConsume: RequirementRecipe = {
            ...validCatalyst,
            id: "fault:unknown-consume",
            blueprints: [{
                itemId: "items:/Lotus/Types/Recipes/Weapons/HeavyPistolBlueprint",
                count: 1,
                consumption: "unknown",
            }],
        };
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: { [unknownConsume.outputItemId]: [unknownConsume] },
            catalog: FULL_CATALOG.recordsById,
            reverseDependencies: {}, // deliberately empty reverse index to trigger parity violation
        });
        expect(violations.some((v) => v.code === "UNKNOWN_BLUEPRINT_CONSUMPTION")).toBe(true);
        expect(violations.some((v) => v.code === "REVERSE_DEPENDENCY_MISMATCH")).toBe(true);
    });

    it("rejects non-playable inputs, missing blueprints, and split duplicate ingredient slots", () => {
        const leakedNonPlayable: RequirementRecipe = {
            id: "fault:control-module-bp",
            outputItemId: "items:/Lotus/Types/Items/MiscItems/ControlModule",
            outputQuantity: 1,
            blueprints: [{
                itemId: "items:/Lotus/Types/Recipes/Components/ControlModuleResourceBlueprint",
                count: 1,
                consumption: "reusable",
            }],
            ingredients: [{ itemId: "items:/Lotus/Types/Items/MiscItems/Ferrite", count: 50000 }],
            buildCredits: 15000,
            buildTimeSeconds: 3600,
        };
        const zeroBlueprints: RequirementRecipe = {
            ...validCatalyst,
            id: "fault:empty-blueprints",
            blueprints: [],
        };
        const duplicateSlot: RequirementRecipe = {
            ...validCatalyst,
            id: "fault:duplicate-slot",
            ingredients: [
                { itemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell", count: 1 },
                { itemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell", count: 1 },
            ],
        };
        const nonPlayableIng: RequirementRecipe = {
            ...validCatalyst,
            id: "fault:non-playable-ingredient",
            ingredients: [{ itemId: "items:/Lotus/Types/Recipes/Components/ControlModuleResourceBlueprint", count: 1 }],
        };
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: {
                [leakedNonPlayable.outputItemId]: [leakedNonPlayable],
                [zeroBlueprints.outputItemId]: [zeroBlueprints, duplicateSlot, nonPlayableIng],
            },
            catalog: FULL_CATALOG.recordsById,
        });
        const codes = new Set(violations.map((v) => v.code));
        expect(codes.has("EXCLUDED_OR_WRAPPER_RECIPE")).toBe(true);
        expect(codes.has("EMPTY_BLUEPRINTS")).toBe(true);
        expect(codes.has("DUPLICATE_COMPONENT_SLOT")).toBe(true);

        expect(violations).toContainEqual(expect.objectContaining({ code: "EXCLUDED_OR_WRAPPER_RECIPE", recipeId: nonPlayableIng.id }));
    });

    it("rejects an exact-pair credit/time substitution and a valid-looking consumption reversal", () => {
        const tuple = {
            blueprintId: "items:/Lotus/Types/Recipes/Weapons/BrakkBlueprint",
            outputItemId: "items:/Lotus/Weapons/Grineer/Pistols/GrineerHandShotgun/GrineerHandCannon",
            context: ORBITER,
        };
        const recipe = PRODUCTION_CRAFTING_RECIPES[tuple.outputItemId]!.find(row => row.blueprints.some(bp => bp.itemId === tuple.blueprintId))!;
        const result = verifyFoundryEvidence({
            tuple, proposal: "verified_foundry_recipe", receipts, exportFields: undefined,
            recipe: { ...recipe, buildCredits: 25000, buildTimeSeconds: 86400, blueprints: [{ ...recipe.blueprints[0]!, consumption: "reusable" }] },
        });
        expect(result).toMatchObject({ status: "mismatch", issues: expect.arrayContaining(["buildCredits", "buildTimeSeconds", "consumption"]) });
    });

    it("rejects a missing 100× Cipher even when the 10× recipe for the same output is valid", () => {
        const tuple = {
            blueprintId: "items:/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint",
            outputItemId: "items:/Lotus/Types/Restoratives/Cipher",
            context: ORBITER,
        };
        const result = verifyFoundryEvidence({ tuple, proposal: "verified_foundry_recipe", recipe: undefined, exportFields: undefined, receipts });
        expect(result).toMatchObject({ status: "mismatch", issues: expect.arrayContaining(["Reviewed active recipe is missing from the Orbiter graph."]) });
    });

    it("does not let export agreement or another workbench context certify a recipe", () => {
        const tuple = {
            blueprintId: "items:/Lotus/Types/Recipes/Weapons/BrakkBlueprint",
            outputItemId: "items:/Lotus/Weapons/Grineer/Pistols/GrineerHandShotgun/GrineerHandCannon",
            context: ORBITER,
        };
        const recipe = PRODUCTION_CRAFTING_RECIPES[tuple.outputItemId]![0]!;
        const exportFields = exportFoundryFields(tuple.blueprintId, loadFoundryRecipeExports().lookup(tuple.blueprintId, tuple.outputItemId)!);
        const otherTuple = { ...tuple, context: "foundry-historical" };
        const wrongContext = new Map([[foundryTupleKey(otherTuple), { ...receipts.get(foundryTupleKey(tuple))!, ...otherTuple }]]);
        expect(verifyFoundryEvidence({ tuple, proposal: "verified_foundry_recipe", recipe, exportFields, receipts: wrongContext }))
            .toMatchObject({ status: "missing-receipt", classification: "unresolved" });
    });

    it("verifies exact official material without certifying a mirror-only receipt or a sibling batch", () => {
        const outputItemId = "items:/Lotus/Types/Restoratives/Cipher";
        const blueprintPath = "/Lotus/Types/StoreItems/Consumables/HundredCipherBlueprint";
        const tuple = { blueprintId: `items:${blueprintPath}`, outputItemId, context: ORBITER };
        const recipe = PRODUCTION_CRAFTING_RECIPES[outputItemId]!.find(row => row.blueprints[0]?.itemId === tuple.blueprintId)!;
        const { official } = loadFoundryRecipeExports();
        const officialRow = official.get(blueprintPath)!;
        expect(verifyOfficialFoundryProjection(tuple, recipe, officialRow)).toEqual([]);
        expect(verifyOfficialFoundryProjection(tuple, { ...recipe, buildCredits: recipe.buildCredits! + 1 }, officialRow)).toEqual(["buildCredits"]);
        expect(verifyOfficialFoundryProjection(tuple, recipe, official.get("/Lotus/Types/StoreItems/Consumables/TenCipherBlueprint")))
            .toEqual(["No exact official Orbiter blueprint/output pair."]);
        expect(verifyOfficialFoundryProjection({ ...tuple, context: "foundry-historical" }, recipe, officialRow))
            .toEqual(["No exact official Orbiter blueprint/output pair."]);
        const receipt = receipts.get(foundryTupleKey(tuple))!;
        const mirrorOnly = new Map([[foundryTupleKey(tuple), { ...receipt, sources: receipt.sources.filter(s => s.url.includes("ExportRecipes")) }]]);
        expect(verifyFoundryEvidence({ tuple, proposal: "verified_foundry_recipe", recipe, exportFields: undefined, receipts: mirrorOnly }))
            .toMatchObject({ status: "mismatch", issues: expect.arrayContaining(["Receipt has no independently corroborated recipe field."]) });
    });

    it("publishes Railjack Cephalon from Plus (0 Cr, 10s, 15/15/15) while keeping isBoundedFoundryConflict scoped strictly to that tuple", () => {
        const cyRecipes = PRODUCTION_CRAFTING_RECIPES["items:/Lotus/Types/Items/ShipFeatureItems/RailjackCephalonShipFeatureItem"] ?? [];
        expect(cyRecipes).toHaveLength(1);
        expect(cyRecipes[0]).toMatchObject({
            outputQuantity: 1,
            buildCredits: 0,
            buildTimeSeconds: 10,
            blueprints: [{
                itemId: "items:/Lotus/Types/Recipes/Railjack/RailjackCephalonBlueprint",
                count: 1,
                consumption: "consumed",
            }],
        });
        expect(cyRecipes[0]!.ingredients).toEqual([
            { itemId: "items:/Lotus/Types/Items/Research/BioFragment", count: 15 },
            { itemId: "items:/Lotus/Types/Items/Research/ChemFragment", count: 15 },
            { itemId: "items:/Lotus/Types/Items/Research/EnergyFragment", count: 15 },
        ]);
        const syntheticConflict = {
            blueprintId: "items:/Lotus/Types/Recipes/Railjack/RailjackCephalonBlueprint",
            outputItemId: "items:/Lotus/Types/Items/ShipFeatureItems/RailjackCephalonShipFeatureItem",
            context: "orbiter-foundry",
            classification: "unresolved" as const,
            provenanceTier: "bounded-quest-conflict" as const,
            reviewer: "Test",
            sources: [
                { url: "https://wiki.warframe.com/w/Rising_Tide?oldid=2830201", revision: "oldid=2830201", locator: "Wiki", fields: ["buildCredits-disputed"] },
                { url: "https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/8ca032d0c3379476c8623d7361ad057a569d0ecc/ExportRecipes.json", revision: "8ca032d0", locator: "Plus", fields: ["buildCredits-disputed"] },
            ],
            note: "Disputed build Credits.",
        };
        expect(isBoundedFoundryConflict(syntheticConflict, syntheticConflict)).toBe(true);
        expect(isBoundedFoundryConflict({ ...syntheticConflict, context: "foundry-historical" }, { ...syntheticConflict, context: "foundry-historical" })).toBe(false);
        expect(isBoundedFoundryConflict({ ...syntheticConflict, outputItemId: "items:/Lotus/Types/Items/ShipFeatureItems/Railjack/RailjackHoodFeatureItem" }, { ...syntheticConflict, outputItemId: "items:/Lotus/Types/Items/ShipFeatureItems/Railjack/RailjackHoodFeatureItem" })).toBe(false);
    });
});

describe("Foundry Recipe Overhaul — Canonical Production Store Verification", () => {
    it("satisfies 100% of graph invariants and exact 1-for-1 reverse Used-In parity on shipped catalog", () => {
        const reverseOnDisk = JSON.parse(
            fs.readFileSync(path.join(ROOT, "src/data/_generated/farming-crafting-dependencies.v1.auto.json"), "utf8"),
        );
        const violations = validateFoundryRecipeGraphInvariants({
            recipesByOutput: PRODUCTION_CRAFTING_RECIPES,
            catalog: FULL_CATALOG.recordsById,
            reverseDependencies: reverseOnDisk,
        });
        expect(violations).toEqual([]);
        expect(reverseOnDisk).toEqual(buildReverseCraftingDependencies(PRODUCTION_CRAFTING_RECIPES));
    });

    it("eliminates fake Foundry recipes on Lato, Braton, Tenet Arca Plasmor, Kuva Hek, and unreleased Railjack resource BPs across all stores", () => {
        const nonFoundryIds = [
            "items:/Lotus/Weapons/Tenno/Pistol/Pistol", // Lato
            "items:/Lotus/Weapons/Tenno/Rifle/Rifle", // Braton
            "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEArcaPlasmor/CrpBEArcaPlasmor", // Tenet Arca Plasmor
            "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hek/KuvaHekWeapon", // Kuva Hek
            "items:/Lotus/Types/Items/RailjackMiscItems/CarbidesRailjackItem", // Unreleased Carbides BP
            "items:/Lotus/Types/Keys/FairyQuest/FairyQuestKeyChain", // Unreleased Silver Grove key
        ];
        for (const id of nonFoundryIds) {
            expect(PRODUCTION_CRAFTING_RECIPES[id]).toBeUndefined();
            expect(resolveItemRequirementGraph(id as CatalogId).edges).toEqual([]);
        }
    });

    it("matches the independently reviewed material fields and excludes non-Orbiter identities", () => {
        const exports = loadFoundryRecipeExports();
        for (const receipt of receipts.values()) {
            const { blueprintId, outputItemId, classification } = receipt;
            const published = PRODUCTION_CRAFTING_RECIPES[outputItemId]?.find(row => row.blueprints.some(bp => bp.itemId === blueprintId));
            const row = exports.lookup(blueprintId, outputItemId);
            const exportFields = row ? exportFoundryFields(blueprintId, row) : undefined;
            const result = verifyFoundryEvidence({ tuple: receipt, proposal: classification, recipe: published, exportFields, receipts });
            expect(result, foundryTupleKey(receipt)).toMatchObject({ status: classification === "unresolved" ? "unresolved" : "reviewed", classification });
        }
    });

    it("preserves exact multi-batch recipes (Small Squad Energy Restore 1x/10x, Air Support Charges 10x/100x, Cipher 1x/10x/100x)", () => {
        const smallEnergy = PRODUCTION_CRAFTING_RECIPES["items:/Lotus/Types/Restoratives/TeamEnergyTotem"] ?? [];
        expect(smallEnergy.map((r) => r.outputQuantity).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([1, 10]);
        expect(smallEnergy.some((r) => r.blueprints.some((bp) => bp.itemId.includes("HundredTeamEnergy")))).toBe(false);

        const airSupport = PRODUCTION_CRAFTING_RECIPES["items:/Lotus/Types/Restoratives/LisetAirSupport"] ?? [];
        expect(airSupport.map((r) => r.outputQuantity).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([10, 100]);
        const air100 = airSupport.find((r) => r.outputQuantity === 100)!;
        expect(air100.buildCredits).toBe(40000);
        expect(air100.blueprints[0]?.consumption).toBe("reusable");

        const cipher = PRODUCTION_CRAFTING_RECIPES["items:/Lotus/Types/Restoratives/Cipher"] ?? [];
        expect(cipher.map((r) => r.outputQuantity).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([1, 10, 100]);

        // Owning finished output stock must never collapse Dossier Crafting Tree or pick 100x batch by default
        const ownedCipherPlan = buildFoundryCraftingPlan({
            catalogId: "items:/Lotus/Types/Restoratives/Cipher",
            isBlueprint: false,
            counts: { "items:/Lotus/Types/Restoratives/Cipher": 5 },
            credits: 100000,
            completedPrereqs: {},
            recipesByOutput: PRODUCTION_CRAFTING_RECIPES,
            buildPlan: buildCatalogSharedRequirementPlan,
            getSourceGroup: () => "other",
        });
        expect(ownedCipherPlan.nodes.length).toBeGreaterThan(0);
        expect(ownedCipherPlan.recipe?.outputQuantity).toBe(1);

        const ownedAirSupportPlan = buildFoundryCraftingPlan({
            catalogId: "items:/Lotus/Types/Restoratives/LisetAirSupport",
            isBlueprint: false,
            counts: { "items:/Lotus/Types/Restoratives/LisetAirSupport": 10 },
            credits: 100000,
            completedPrereqs: {},
            recipesByOutput: PRODUCTION_CRAFTING_RECIPES,
            buildPlan: buildCatalogSharedRequirementPlan,
            getSourceGroup: () => "other",
        });
        expect(ownedAirSupportPlan.nodes.length).toBeGreaterThan(0);
        expect(ownedAirSupportPlan.recipe?.outputQuantity).toBe(10);
    });

    it("keeps the held Vitus Illumina blueprint out of Foundry without hiding the finished vendor decoration", () => {
        const blueprintId = "items:/Lotus/Types/Recipes/Components/EliteAlertShipDecoBlueprint";
        const decorationId = "items:/Lotus/Types/Items/ShipDecos/EliteAlertShipDeco";
        expect(isRecordUnresolvedReleaseHold(blueprintId)).toBe(true);
        expect(PRODUCTION_CRAFTING_RECIPES[decorationId]).toBeUndefined();
        expect(getProductionCraftingUses(blueprintId)).toEqual([]);
        expect(getAcquisitionByCatalogId(blueprintId)).toBeNull();
        expect(getAcquisitionByCatalogId(decorationId)?.sources).toEqual(["data:vendor/arbitrations/galatea"]);
    });

    it("preserves exact active Brakk & Detron (15,000 Cr / 12h), Akimbo summed 2x counts, and 24h Warframes", () => {
        const brakk = PRODUCTION_CRAFTING_RECIPES["items:/Lotus/Weapons/Grineer/Pistols/GrineerHandShotgun/GrineerHandCannon"] ?? [];
        expect(brakk).toHaveLength(1);
        expect(brakk[0]?.blueprints[0]?.itemId).toBe("items:/Lotus/Types/Recipes/Weapons/BrakkBlueprint");
        expect(brakk[0]?.buildCredits).toBe(15000);
        expect(brakk[0]?.buildTimeSeconds).toBe(43200);

        const detron = PRODUCTION_CRAFTING_RECIPES["items:/Lotus/Weapons/Corpus/Pistols/CorpusHandShotgun/CorpusHandCannon"] ?? [];
        expect(detron).toHaveLength(1);
        expect(detron[0]?.blueprints[0]?.itemId).toBe("items:/Lotus/Types/Recipes/Weapons/DetronBlueprint");
        expect(detron[0]?.buildCredits).toBe(15000);
        expect(detron[0]?.buildTimeSeconds).toBe(43200);

        // Akimbo summed weapon-ingredient counts
        const aklexPrime = PRODUCTION_CRAFTING_RECIPES["items:/Lotus/Weapons/Tenno/Akimbo/AkLexPrimePistols"]?.[0];
        expect(aklexPrime?.ingredients).toContainEqual({
            itemId: "items:/Lotus/Weapons/Tenno/Pistols/PrimeLex/PrimeLex",
            count: 2,
        });
        const afuris = PRODUCTION_CRAFTING_RECIPES["items:/Lotus/Weapons/Tenno/Akimbo/AkimboAutoPistols"]?.[0];
        expect(afuris?.ingredients).toContainEqual({
            itemId: "items:/Lotus/Weapons/Tenno/Pistol/AutoPistol",
            count: 2,
        });

        // 24h Warframes (Updates 37, 38.5, 42)
        for (const wfPath of [
            "items:/Lotus/Powersuits/Koumei/Koumei",
            "items:/Lotus/Powersuits/Rhino/Rhino",
            "items:/Lotus/Powersuits/Excalibur/Excalibur",
            "items:/Lotus/Powersuits/Mag/Mag",
            "items:/Lotus/Powersuits/Volt/Volt",
        ]) {
            expect(PRODUCTION_CRAFTING_RECIPES[wfPath]?.[0]?.buildTimeSeconds).toBe(86400);
        }
    });

    it("computes reusable vs consumed blueprint demand accurately for qty=1 vs qty=5 goals", () => {
        // Reusable 1x Cipher blueprint: crafting qty=5 requires only 1 blueprint (not 5!)
        const cipherId = "items:/Lotus/Types/Restoratives/Cipher";
        const cipherBp1x = "items:/Lotus/Types/StoreItems/Consumables/CipherBlueprint";
        const cipherRecipe1x = PRODUCTION_CRAFTING_RECIPES[cipherId]!.find((r) => r.outputQuantity === 1)!;
        const reusablePlan = buildCatalogSharedRequirementPlan({
            goals: [{ id: "g-cipher-5", type: "item", catalogId: cipherId, qty: 5, isActive: true }],
            inventory: { counts: { [cipherBp1x]: 1 }, credits: 100000 },
            completedPrereqs: {},
            planPreferenceByItem: { [cipherId]: "craft" },
            preferredRecipeIdByItem: { [cipherId]: cipherRecipe1x.id },
        });
        const bpNeed = reusablePlan.itemNeeds.find((n) => n.itemId === cipherBp1x);
        expect(bpNeed?.totalDemand).toBe(1);
        expect(bpNeed?.remainingToPlan).toBe(0);

        // Consumed Forma blueprint: crafting qty=5 requires 5 consumed blueprints
        const formaId = "items:/Lotus/Types/Items/MiscItems/Forma";
        const formaBp = "items:/Lotus/Types/Recipes/Components/FormaBlueprint";
        const consumedPlan = buildCatalogSharedRequirementPlan({
            goals: [{ id: "g-forma-5", type: "item", catalogId: formaId, qty: 5, isActive: true }],
            inventory: { counts: { [formaBp]: 1 }, credits: 500000 },
            completedPrereqs: {},
            planPreferenceByItem: { [formaId]: "craft" },
        });
        const formaBpNeed = consumedPlan.itemNeeds.find((n) => n.itemId === formaBp);
        expect(formaBpNeed?.totalDemand).toBe(5);
        expect(formaBpNeed?.remainingToPlan).toBe(4);
    });

    it("protects weapon-as-ingredient chains via Safe-to-Sell index and reverse Used-In lookup", () => {
        const boltorId = "items:/Lotus/Weapons/Tenno/Rifle/BoltoRifle";
        const boltaceId = "items:/Lotus/Weapons/Tenno/Melee/Tonfa/Boltonfa/Boltonfa";
        expect(getProductionCraftingUses(boltorId).some((u) => u.outputItemId === boltaceId)).toBe(true);

        const index = buildWeaponIngredientIndex({
            outputCatalogIds: Object.keys(PRODUCTION_CRAFTING_RECIPES),
            getRequirements: () => [],
            getRequirementAlternatives: (outputId) =>
                (PRODUCTION_CRAFTING_RECIPES[outputId] ?? []).map((r) =>
                    r.ingredients.map((i) => ({ catalogId: i.itemId, count: i.count })),
                ),
            isWeaponCatalogId: (id) => id.startsWith("items:/Lotus/Weapons/"),
            getDisplayName: (id) => FULL_CATALOG.recordsById[id as CatalogId]?.displayName ?? id,
        });
        expect(index.get(boltorId)?.some((u) => u.outputCatalogId === boltaceId)).toBe(true);
        // Bo + Kunai -> Tipedo -> Lesion
        const boId = "items:/Lotus/Weapons/Tenno/Melee/Staff/Staff";
        const kunaiId = "items:/Lotus/Weapons/Tenno/ThrowingWeapons/Kunai";
        const tipedoId = "items:/Lotus/Weapons/Tenno/Melee/Staff/MonkSpade/TnoMonkStaff";
        const lesionId = "items:/Lotus/Weapons/Infested/Melee/TipedoStaff/InfTipedoStaff";
        expect(index.get(boId)?.some((u) => u.outputCatalogId === tipedoId)).toBe(true);
        expect(index.get(kunaiId)?.some((u) => u.outputCatalogId === tipedoId)).toBe(true);
        expect(index.get(tipedoId)?.some((u) => u.outputCatalogId === lesionId)).toBe(true);
        // Vasto -> Akvasto -> Redeemer
        const vastoId = "items:/Lotus/Weapons/Tenno/Pistol/RevolverPistol";
        const akvastoId = "items:/Lotus/Weapons/Tenno/Akimbo/DualVastos";
        const redeemerId = "items:/Lotus/Weapons/Tenno/Melee/Gunblade/TnoGunblade";
        expect(index.get(vastoId)?.some((u) => u.outputCatalogId === akvastoId)).toBe(true);
        expect(index.get(vastoId)?.some((u) => u.outputCatalogId === redeemerId)).toBe(true);
    });

    it("never charges phantom rare-resource conversion Credits or explodes ControlModule/Gallium/Morphics subtrees in dossier plans", () => {
        const brakkId = "items:/Lotus/Weapons/Grineer/Pistols/GrineerHandShotgun/GrineerHandCannon";
        const plan = buildFoundryCraftingPlan({
            catalogId: brakkId,
            isBlueprint: false,
            counts: {
                "items:/Lotus/Types/Recipes/Weapons/BrakkBlueprint": 1,
                "items:/Lotus/Types/Recipes/Weapons/WeaponParts/BrakkBarrel": 1,
                "items:/Lotus/Types/Recipes/Weapons/WeaponParts/BrakkReceiver": 1,
            },
            credits: 15000,
            completedPrereqs: {},
            recipesByOutput: PRODUCTION_CRAFTING_RECIPES,
            buildPlan: buildCatalogSharedRequirementPlan,
        });
        // 15,000 Credits owned covers Brakk's 15,000 Cr build cost; 10 missing Orokin Cells must NOT add 150,000 Cr!
        expect(plan.missingCredits).toBe(0);
        const orokinNode = plan.nodes.find((n) => n.catalogId === "items:/Lotus/Types/Items/MiscItems/OrokinCell");
        expect(orokinNode?.action).toBe("acquire");
        expect(orokinNode?.children).toEqual([]);
    });

    it("formats Foundry durations cleanly without fractional-hour artifacts", () => {
        expect(formatFoundryDuration(0)).toBe("Instant");
        expect(formatFoundryDuration(10)).toBe("10s");
        expect(formatFoundryDuration(60)).toBe("1m");
        expect(formatFoundryDuration(3600)).toBe("1h");
        expect(formatFoundryDuration(43200)).toBe("12h");
        expect(formatFoundryDuration(86400)).toBe("24h (1d)");
        expect(formatFoundryDuration(259200)).toBe("72h (3d)");
    });

    it("expands Warframe component sub-recipes (e.g. Brysko Chassis/Neuroptics/Systems -> 600 Hive-Drowned Core) in default goal plans", () => {
        const plan = buildCatalogSharedRequirementPlan({
            goals: [{
                id: "brysko-goal",
                type: "item",
                catalogId: "items:/Lotus/Powersuits/Brysko/Brysko",
                qty: 1,
                isActive: true,
            }],
            inventory: {
                counts: { "items:/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResourceHiveDrownedCore": 250 },
                credits: 0,
            },
            completedPrereqs: { quest_tau: false },
            explicitCompletedPrereqs: { quest_tau: false },
            accessibilityMode: "ignore-prerequisites",
            spoilerProtection: false,
        });
        const hiveCoreNeed = plan.itemNeeds.find(
            (n) => n.itemId === "items:/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResourceHiveDrownedCore",
        );
        expect(hiveCoreNeed?.totalDemand).toBe(600);
        expect(hiveCoreNeed?.ownedAllocated).toBe(250);
        expect(hiveCoreNeed?.remaining).toBe(350);
    });

    it("respects spoilerProtection=false for Tau items in buildFoundryCraftingPlan", () => {
        const bryskoId = "items:/Lotus/Powersuits/Brysko/Brysko";
        const unmasked = buildFoundryCraftingPlan({
            catalogId: bryskoId,
            isBlueprint: false,
            counts: {},
            credits: 0,
            completedPrereqs: {},
            explicitCompletedPrereqs: {},
            spoilerProtection: false,
            recipesByOutput: PRODUCTION_CRAFTING_RECIPES,
            buildPlan: buildCatalogSharedRequirementPlan,
        });
        expect(unmasked.nodes.map((n) => n.name)).toContain("Brysko Blueprint");
        expect(unmasked.nodes.map((n) => n.name)).toContain("Brysko Neuroptics");
        expect(unmasked.nodes.every((n) => n.name !== "Spoiler-protected item")).toBe(true);
    });

    it("never inherits incarnonItems or progenitorWeapons onto crafted outputs like Akvasto in inventory-fast-index", () => {
        const idx = inventoryFastIndex as {
            protectionPool: string[];
            safeToSellProtectionsByCatalogId: Record<string, number[]>;
        };
        const decode = (cid: string): string[] =>
            (idx.safeToSellProtectionsByCatalogId[cid] ?? []).map((i) => idx.protectionPool[i]!);
        const vastoProtections = decode("items:/Lotus/Weapons/Tenno/Pistol/RevolverPistol");
        const akvastoProtections = decode("items:/Lotus/Weapons/Tenno/Akimbo/DualVastos");
        expect(vastoProtections).toContain("incarnonItems");
        expect(vastoProtections).toContain("weaponIngredients");
        expect(akvastoProtections).not.toContain("incarnonItems");
        expect(akvastoProtections).not.toContain("weaponIngredients");
    });

    it("binds all fetched acquisition buckets and dispositions to content-fingerprinted public assets", () => {
        const { dispositions, buckets } = ACQUISITION_BUILD_MANIFEST.assets;
        expect(Object.keys(buckets)).toHaveLength(ACQUISITION_BUCKET_COUNT);
        const checkAsset = (stem: string, asset: typeof dispositions) => {
            const actual = createHash("sha256").update(fs.readFileSync(path.join(ROOT, "public", asset.path))).digest("hex");
            expect(asset.path).toBe(`data/acquisition-fp/${stem}.${actual.slice(0, 12)}.json.gz`);
            expect(asset.sha256).toBe(actual);
        };
        checkAsset("dispositions", dispositions);
        for (let b = 0; b < ACQUISITION_BUCKET_COUNT; b++) {
            const key = String(b).padStart(3, "0");
            checkAsset(`buckets/${key}`, buckets[key]!);
        }
    });
});
