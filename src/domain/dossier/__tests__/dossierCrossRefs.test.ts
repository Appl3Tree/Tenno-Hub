import { describe, expect, it } from "vitest";
import {
    decodeSharedBuild,
    parseSharedBuildFromHash,
} from "../../../pages/tools/modBuilderShare";
import { getAllRelics } from "../../catalog/relicCatalog";
import { PR } from "../../ids/prereqIds";
import type { VaultTrader } from "../../../lib/worldStateCache";
import { calculateModFusionCost } from "../modFusionCost";
import { getDossierDisplayName } from "../dossierIdentity";
import {
    findVariantSiblings,
    getArcaneDossierData,
    getCompanionDossierData,
    getModDossierData,
    getRelicDossierData,
    getResourceAndCraftingDossierData,
    getWarframeDossierData,
    getWeaponDossierData,
    stripVariantAffixes,
    type DossierUserState,
} from "../dossierCrossRefs";

function makeTestUserState(overrides: DossierUserState = {}): DossierUserState {
    return {
        inventory: {
            credits: 500_000,
            platinum: 120,
            counts: {},
            ...overrides.inventory,
        },
        goals: overrides.goals ?? [],
        mastery: {
            xpByItem: {},
            mastered: {},
            overLevelMastered: {},
            ...overrides.mastery,
        },
        syndicates: overrides.syndicates ?? [],
        prereqs: {
            completed: {},
            ...overrides.prereqs,
        },
        player: {
            platform: "PC",
            accountId: "test",
            displayName: "Tenno",
            masteryRank: 20,
            ...overrides.player,
        },
    };
}

describe("calculateModFusionCost", () => {
    it("matches exact Warframe Wiki Endo and Credit tables across all rarities", () => {
        const commonMax = calculateModFusionCost({
            rarity: "Common",
            fusionLimit: 10,
            fromRank: 0,
            toRank: 10,
        });
        expect(commonMax.endo).toBe(10_230);
        expect(commonMax.credits).toBe(494_109);
        expect(commonMax.steps).toHaveLength(10);
        expect(commonMax.steps[0]).toEqual({
            rank: 1,
            endoFromPrev: 10,
            creditsFromPrev: 483,
            endoTotal: 10,
            creditsTotal: 483,
        });
        expect(commonMax.steps[9]).toEqual({
            rank: 10,
            endoFromPrev: 5_120,
            creditsFromPrev: 247_296,
            endoTotal: 10_230,
            creditsTotal: 494_109,
        });

        const uncommonMax = calculateModFusionCost({
            rarity: "Uncommon",
            fusionLimit: 10,
            fromRank: 0,
            toRank: 10,
        });
        expect(uncommonMax.endo).toBe(20_460);
        expect(uncommonMax.credits).toBe(988_218);

        const galvanizedMax = calculateModFusionCost({
            rarity: "Galvanized",
            fusionLimit: 10,
            fromRank: 0,
            toRank: 10,
        });
        expect(galvanizedMax.endo).toBe(30_690);
        expect(galvanizedMax.credits).toBe(1_482_327);

        const legendaryMax = calculateModFusionCost({
            rarity: "Legendary",
            fusionLimit: 10,
            fromRank: 0,
            toRank: 10,
        });
        expect(legendaryMax.endo).toBe(40_920);
        expect(legendaryMax.credits).toBe(1_976_436);

        // Partial rank upgrade R5 -> R10
        const legendaryFromR5 = calculateModFusionCost({
            rarity: "Legendary",
            fusionLimit: 10,
            fromRank: 5,
            toRank: 10,
        });
        expect(legendaryFromR5.endo).toBe(40_920 - 1_240);
        expect(legendaryFromR5.credits).toBe(1_976_436 - 59_892);
        expect(legendaryFromR5.steps).toHaveLength(5);
        expect(legendaryFromR5.steps[0]?.rank).toBe(6);

        // Antique tiers R0 -> R5
        expect(
            calculateModFusionCost({ rarity: "Common", fusionLimit: 5, fromRank: 0, toRank: 5, isAntique: true }),
        ).toMatchObject({ endo: 4_960, credits: 155_000 });
        expect(
            calculateModFusionCost({ rarity: "Uncommon", fusionLimit: 5, fromRank: 0, toRank: 5, isAntique: true }),
        ).toMatchObject({ endo: 9_920, credits: 310_000 });
        expect(
            calculateModFusionCost({ rarity: "Rare", fusionLimit: 5, fromRank: 0, toRank: 5, isAntique: true }),
        ).toMatchObject({ endo: 14_880, credits: 465_000 });
    });
});

describe("getDossierDisplayName & variant sibling isolation", () => {
    const STANDARD_BLUNDERBUSS_PATH = "/Lotus/Upgrades/Mods/Shotgun/WeaponCritChanceMod";
    const FLAWED_BLUNDERBUSS_PATH = "/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner";
    const PRIMED_BLUNDERBUSS_PATH = "/Lotus/Upgrades/Mods/Shotgun/Expert/WeaponCritChanceModExpert";

    it("disambiguates Standard vs Flawed vs Primed Blunderbuss display names", () => {
        expect(getDossierDisplayName("Blunderbuss", STANDARD_BLUNDERBUSS_PATH, "mod")).toBe("Blunderbuss");
        expect(getDossierDisplayName("Blunderbuss", FLAWED_BLUNDERBUSS_PATH, "mod")).toBe("Blunderbuss (Flawed)");
        expect(getDossierDisplayName("Blunderbuss (Flawed)", FLAWED_BLUNDERBUSS_PATH, "mod")).toBe("Blunderbuss (Flawed)");
        expect(getDossierDisplayName("Primed Blunderbuss", PRIMED_BLUNDERBUSS_PATH, "mod")).toBe("Primed Blunderbuss");

        expect(stripVariantAffixes("Blunderbuss")).toBe("blunderbuss");
        expect(stripVariantAffixes("Blunderbuss (Flawed)")).toBe("blunderbuss");
        expect(stripVariantAffixes("Primed Blunderbuss")).toBe("blunderbuss");
    });

    it("never leaks non-playable Primed Blunderbuss into playable sibling lists or Build Planner links", () => {
        const standardSiblings = findVariantSiblings(`mods:${STANDARD_BLUNDERBUSS_PATH}`, "mod");
        expect(standardSiblings.map((s) => s.name)).toEqual(["Blunderbuss", "Blunderbuss (Flawed)"]);
        expect(standardSiblings.some((s) => s.catalogId.includes(PRIMED_BLUNDERBUSS_PATH))).toBe(false);

        const flawedSiblings = findVariantSiblings(`mods:${FLAWED_BLUNDERBUSS_PATH}`, "mod");
        expect(flawedSiblings.map((s) => s.name)).toEqual(["Blunderbuss", "Blunderbuss (Flawed)"]);
        expect(flawedSiblings.find((s) => s.name === "Blunderbuss (Flawed)")?.isCurrent).toBe(true);

        const primedDossier = getModDossierData(`mods:${PRIMED_BLUNDERBUSS_PATH}`);
        expect(primedDossier).not.toBeNull();
        expect(primedDossier!.isNonPlayable).toBe(true);
        expect(primedDossier!.buildPlannerUrl).toBeNull();
        expect(primedDossier!.buildPlannerPayload).toBeNull();
        expect(primedDossier!.getCompressedBuildPlannerUrl).toBeNull();
        expect(primedDossier!.variantSiblings.some((s) => s.name === "Primed Blunderbuss")).toBe(false);
        expect(primedDossier!.variantSiblings.map((s) => s.name)).toEqual(["Blunderbuss", "Blunderbuss (Flawed)"]);
    });
});

describe("Track B Dossier Cross-References — All 7 Families", () => {
    it("1. Relics: resolves reward table, solo & 4p squad odds, Ducats, Forma=0, parent Primes, availability, and owned counts", () => {
        const userState = makeTestUserState({
            inventory: {
                credits: 100_000,
                platinum: 0,
                counts: {
                    "items:/Lotus/Types/Recipes/Weapons/AlternoxPrimeBlueprint": 2,
                    "items:/Lotus/Powersuits/Yareli/YareliPrime": 1,
                },
            },
            mastery: {
                xpByItem: {},
                mastered: {
                    "items:/Lotus/Powersuits/Yareli/YareliPrime": true,
                },
                overLevelMastered: {},
            },
            goals: [
                {
                    id: "g-alternox-p",
                    type: "item",
                    catalogId: "items:/Lotus/Weapons/Tenno/LongGuns/PrimeAlternox/PrimeAlternoxWeapon",
                    qty: 1,
                    isActive: true,
                    createdAtIso: "2026-01-01T00:00:00Z",
                    updatedAtIso: "2026-01-01T00:00:00Z",
                },
            ],
        });

        const axiA24 = getRelicDossierData("Axi A24", userState);
        expect(axiA24).not.toBeNull();
        expect(axiA24!.availability).toBe("Active");
        expect(axiA24!.rewards).toHaveLength(6);
        expect(axiA24!.rewardsByRarity.Common).toHaveLength(3);
        expect(axiA24!.rewardsByRarity.Uncommon).toHaveLength(2);
        expect(axiA24!.rewardsByRarity.Rare).toHaveLength(1);

        const rareSlot = axiA24!.rewardsByRarity.Rare[0]!;
        expect(rareSlot.itemName).toBe("Alternox Prime Blueprint");
        expect(rareSlot.ducats).toBe(100);
        expect(rareSlot.partOwnedCount).toBe(2);
        expect(rareSlot.oddsByRefinement.Intact.solo).toBeCloseTo(0.02, 6);
        expect(rareSlot.oddsByRefinement.Radiant.solo).toBeCloseTo(0.1, 6);
        expect(rareSlot.oddsByRefinement.Radiant.squad4).toBeCloseTo(1 - Math.pow(0.9, 4), 6);
        expect(axiA24!.rewardsByRarity.Common[0]!.oddsByRefinement.Intact.solo).toBeCloseTo(0.76 / 3, 10);
        expect(axiA24!.rewardsByRarity.Common[0]!.oddsByRefinement.Exceptional.solo).toBeCloseTo(0.70 / 3, 10);
        expect(axiA24!.rewardsByRarity.Common[0]!.oddsByRefinement.Flawless.solo).toBeCloseTo(0.60 / 3, 10);
        expect(axiA24!.rewardsByRarity.Common[0]!.oddsByRefinement.Radiant.solo).toBeCloseTo(0.50 / 3, 10);
        expect(rareSlot.parentPrime).toMatchObject({
            catalogId: "items:/Lotus/Weapons/Tenno/LongGuns/PrimeAlternox/PrimeAlternoxWeapon",
            name: "Alternox Prime",
            owned: false,
            inActiveGoals: true,
        });

        // 2-hop Warframe component blueprint -> parent Warframe Prime
        const yareliChassis = axiA24!.rewards.find((r) => r.itemName === "Yareli Prime Chassis Blueprint");
        expect(yareliChassis?.ducats).toBe(15);
        expect(yareliChassis?.parentPrime).toMatchObject({
            catalogId: "items:/Lotus/Powersuits/Yareli/YareliPrime",
            name: "Yareli Prime",
            owned: true,
            mastered: true,
        });

        // Verify Forma Blueprint always evaluates to 0 Ducats
        const formaRelic = getAllRelics().find((r) => r.rewards.some((rw) => /forma\s+blueprint/i.test(rw.itemName)));
        expect(formaRelic).toBeDefined();
        const formaDossier = getRelicDossierData(formaRelic!.key, userState);
        const formaSlot = formaDossier!.rewards.find((rw) => /forma\s+blueprint/i.test(rw.itemName));
        expect(formaSlot?.ducats).toBe(0);
    });

    it("2. Resources, Blueprints & Currencies: links Blueprints <-> Products, Foundry/Helminth/Sacrifice sinks, demand rollup, and reverse vendor spend", () => {
        const FORMA_ID = "items:/Lotus/Types/Items/MiscItems/Forma";
        const FORMA_BP_ID = "items:/Lotus/Types/Recipes/Components/FormaBlueprint";
        const OROKIN_CELL_ID = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
        const AYA_ID = "items:/Lotus/Types/Items/MiscItems/SchismKey";
        const STEEL_ESSENCE_ID = "items:/Lotus/Types/Items/MiscItems/SteelEssence";

        const userState = makeTestUserState({
            inventory: {
                credits: 500_000,
                platinum: 50,
                counts: {
                    [OROKIN_CELL_ID]: 3,
                    [FORMA_ID]: 5,
                },
            },
            goals: [
                {
                    id: "g-braton-prime",
                    type: "item",
                    catalogId: "items:/Lotus/Weapons/Tenno/Rifle/BratonPrime",
                    qty: 1,
                    isActive: true,
                    createdAtIso: "2026-01-01T00:00:00Z",
                    updatedAtIso: "2026-01-01T00:00:00Z",
                },
            ],
        });

        // Bidirectional Blueprint <-> Crafted Product link
        const formaData = getResourceAndCraftingDossierData(FORMA_ID, userState);
        expect(formaData?.blueprintLink?.role).toBe("crafted_product");
        expect(formaData?.blueprintLink?.targets.some((t) => t.catalogId === FORMA_BP_ID)).toBe(true);
        expect(formaData?.usedInEntries.some((e) => e.sinkKind === "syndicate_sacrifice")).toBe(true);

        const formaBpData = getResourceAndCraftingDossierData(FORMA_BP_ID, userState);
        expect(formaBpData?.blueprintLink?.role).toBe("blueprint");
        expect(formaBpData?.blueprintLink?.targets.some((t) => t.catalogId === FORMA_ID && t.owned)).toBe(true);

        // Orokin Cell: Foundry + Helminth secretion + active goal demand deficit
        const cellData = getResourceAndCraftingDossierData(OROKIN_CELL_ID, userState);
        expect(cellData).not.toBeNull();
        expect(cellData!.usedInEntries.some((e) => e.sinkKind === "foundry" && e.name === "Braton Prime" && e.inActiveGoal)).toBe(true);
        const helminthSink = cellData!.usedInEntries.find((e) => e.sinkKind === "helminth");
        expect(helminthSink).toBeDefined();
        expect(helminthSink!.secretion).toBeTruthy();
        // Braton Prime requires 10 Orokin Cells; user has 3 on hand => -7 deficit
        expect(cellData!.demandRollup.inventoryRecorded).toBe(true);
        expect(cellData!.demandRollup.ownedOnHand).toBe(3);
        expect(cellData!.demandRollup.neededForActiveGoals).toBe(10);
        expect(cellData!.demandRollup.surplusOrDeficitGoals).toBe(-7);
        expect(cellData!.demandRollup.neededForAllRemaining).toBeGreaterThan(100);

        // Reverse-vendor "Spend / Exchange For" on Aya & Steel Essence & Voidplume Pinion
        const ayaData = getResourceAndCraftingDossierData(AYA_ID, userState);
        expect(ayaData!.vendorSpendOfferings.find((o) => o.catalogId ===
            "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothHydroidVaultABronze")).toMatchObject({
            vendorId: "data:vendor/relay/varzia", priceAmount: 1,
        });
        expect(ayaData!.usedInEntries.some((e) => e.sinkKind === "syndicate_sacrifice")).toBe(true);

        const seData = getResourceAndCraftingDossierData(STEEL_ESSENCE_ID, userState);
        expect(seData!.vendorSpendOfferings.length).toBeGreaterThan(10);
        expect(seData!.vendorSpendOfferings.some((o) => /Teshin/i.test(o.vendorName))).toBe(true);

        const pinionData = getResourceAndCraftingDossierData(
            "items:/Lotus/Types/Gameplay/Zariman/Resources/VoidAngelItem",
            userState,
        );
        expect(pinionData!.vendorSpendOfferings.some((o) => /Holdfasts|Yonta/i.test(o.vendorName))).toBe(true);
    });

    it("3. Warframes: resolves Exalted weapons, Signature weapons, official Helminth subsumed ability, Augment mods, Skins/Helmets, and Siblings", () => {
        const userState = makeTestUserState({
            inventory: {
                credits: 0,
                platinum: 0,
                counts: {
                    "mods:/Lotus/Powersuits/Excalibur/SwordOfDoomAugmentCard": 1,
                },
                modRanks: {
                    "/Lotus/Powersuits/Excalibur/SwordOfDoomAugmentCard": 3,
                },
            },
        });

        const excal = getWarframeDossierData("items:/Lotus/Powersuits/Excalibur/Excalibur", userState);
        expect(excal).not.toBeNull();
        expect(excal!.exaltedWeapons.map((w) => w.name)).toContain("Exalted Blade");
        expect(excal!.subsumedAbility).toMatchObject({
            name: "Radial Blind",
            isBaseSubsumable: true,
        });
        expect(excal!.protection.canSubsumeToHelminth).toBe(true);
        expect(excal!.augmentMods.some((m) => m.name === "Chromatic Blade" && m.owned && m.highestOwnedRank === 3)).toBe(true);
        // Base Excalibur must not claim Excalibur Umbra's exclusive Warrior's Rest augment
        expect(excal!.augmentMods.some((m) => m.name === "Warrior's Rest")).toBe(false);
        expect(excal!.helmetsAndSkins.some((c) => c.kind === "helmet" && /Avalon/i.test(c.name))).toBe(true);
        expect(excal!.variantSiblings.map((s) => s.name)).toEqual(["Excalibur", "Excalibur Prime", "Excalibur Umbra"]);

        const garuda = getWarframeDossierData("items:/Lotus/Powersuits/Garuda/Garuda", userState);
        expect(garuda).not.toBeNull();
        expect(garuda!.exaltedWeapons.map((w) => w.name)).toContain("Garuda Talons");
        expect(garuda!.signatureWeapons.map((w) => w.name)).toEqual(["Nagantaka", "Nagantaka Prime"]);
        expect(garuda!.subsumedAbility?.name).toBe("Blood Altar");
        expect(garuda!.augmentMods.map((m) => m.name)).toEqual(["Blending Talons", "Blood Forge", "Dread Ward"]);
        // Weapon skins (e.g. Verta Warfan Skin) are excluded from Warframe body/helmet cosmetics
        expect(garuda!.helmetsAndSkins.some((c) => /Warfan/i.test(c.name))).toBe(false);
    });

    it("4. Weapons: resolves Variant stats, Incarnon Genesis adapter & evolutions, Stances + Wiki combos, Exclusive mods, Riven 1.20x, Safe-to-sell, and Build Planner URL", async () => {
        const bratonPrime = getWeaponDossierData("items:/Lotus/Weapons/Tenno/Rifle/BratonPrime");
        expect(bratonPrime).not.toBeNull();
        expect(bratonPrime!.variantSiblings.map((s) => s.name)).toEqual([
            "Braton",
            "Braton Prime",
            "Braton Vandal",
            "Mk1-Braton",
        ]);
        const bpSibling = bratonPrime!.variantSiblings.find((s) => s.name === "Braton Prime");
        expect(bpSibling?.masteryReq).toBe(8);
        expect(bpSibling?.totalDamage).toBeGreaterThan(0);
        expect(bratonPrime!.incarnon).toMatchObject({
            kind: "genesis",
            familyName: "Braton",
            adapterCatalogId: "items:/Lotus/Types/Items/MiscItems/IncarnonAdapters/Primary/BratonIncarnonUnlocker",
            adapterName: "Braton Incarnon Genesis",
        });
        expect(bratonPrime!.incarnon!.tiers.map((t) => t.tier)).toEqual([2, 3, 4]);
        // Generic Rifle mods (like Serration) must never pollute weapon-specific exclusiveMods
        expect(bratonPrime!.exclusiveMods.some((m) => m.name === "Serration")).toBe(false);
        expect(bratonPrime!.rivenDisposition).toMatchObject({
            eligible: true,
            statMultiplier: 1.2,
        });
        expect(bratonPrime!.buildPlannerUrl).toContain("build-planner");
        const parsedCode = parseSharedBuildFromHash(
            bratonPrime!.buildPlannerUrl!.slice(bratonPrime!.buildPlannerUrl!.indexOf("#")),
        );
        await expect(decodeSharedBuild(parsedCode!)).resolves.toMatchObject({
            v: 1,
            w: "/Lotus/Weapons/Tenno/Rifle/BratonPrime",
        });

        const torid = getWeaponDossierData("items:/Lotus/Weapons/ClanTech/Bio/BioWeapon");
        expect(torid?.incarnon?.adapterCatalogId).toBe(
            "items:/Lotus/Types/Items/MiscItems/IncarnonAdapters/Primary/ToridIncarnonUnlocker",
        );

        const brokenWar = getWeaponDossierData(
            "items:/Lotus/Weapons/Tenno/Melee/Swords/StalkerTwo/StalkerTwoSmallSword",
        );
        expect(brokenWar).not.toBeNull();
        expect(brokenWar!.meleeStances.length).toBeGreaterThanOrEqual(4);
        const crimsonDervish = brokenWar!.meleeStances.find((s) => s.name === "Crimson Dervish");
        expect(crimsonDervish?.wikiCombo).toMatchObject({
            stanceName: "Crimson Dervish",
            comboName: "Twisting Flurry",
            totalDamageMultiplier: 14,
        });
        expect(brokenWar!.safeToSell.protectionKeys).toContain("weaponIngredients");
        expect(brokenWar!.safeToSell.usedAsCraftingIngredientIn.map((u) => u.name)).toContain("War");

        // Weapon-specific augment check on Hek (Scattered Justice)
        const hek = getWeaponDossierData("items:/Lotus/Weapons/Tenno/Shotgun/QuadShotgun");
        expect(hek?.exclusiveMods.some((m) => m.name === "Scattered Justice")).toBe(true);
    });

    it("5. Mods: resolves Mod Set bonus & siblings, Augment exclusive targets, Upgrade Cost calculator, Flawed naming, and Build Planner URL", async () => {
        const userState = makeTestUserState({
            inventory: {
                credits: 100_000,
                platinum: 0,
                counts: {
                    "mods:/Lotus/Upgrades/Mods/Sets/Vigilante/PrimaryVigilanteArmamentsMod": 1,
                },
                modRanks: {
                    "/Lotus/Upgrades/Mods/Sets/Vigilante/PrimaryVigilanteArmamentsMod": 3,
                },
            },
        });

        const vigArmaments = getModDossierData(
            "mods:/Lotus/Upgrades/Mods/Sets/Vigilante/PrimaryVigilanteArmamentsMod",
            userState,
        );
        expect(vigArmaments).not.toBeNull();
        expect(vigArmaments!.modSet?.setName).toBe("Vigilante Set");
        expect(vigArmaments!.modSet?.bonusStatsByPieceCount).toHaveLength(6);
        expect(vigArmaments!.modSet?.siblingMods).toHaveLength(6);
        expect(
            vigArmaments!.modSet?.siblingMods.find((m) => m.name === "Vigilante Armaments"),
        ).toMatchObject({ isCurrent: true, owned: true, highestOwnedRank: 3 });
        // Common R3 -> R5 = 80 + 160 = 240 Endo
        expect(vigArmaments!.upgradeCost.fromCurrentToMax?.endo).toBe(240);
        expect(vigArmaments!.upgradeCost.fromZeroToMax?.endo).toBe(310);
        expect(vigArmaments!.buildPlannerUrl).toContain("build-planner");

        const chromaticBlade = getModDossierData(
            "mods:/Lotus/Powersuits/Excalibur/SwordOfDoomAugmentCard",
            userState,
        );
        expect(chromaticBlade).not.toBeNull();
        expect(chromaticBlade!.compatibility.isAugment).toBe(true);
        expect(chromaticBlade!.compatibility.exclusiveTargets.map((t) => t.name)).toEqual([
            "Excalibur",
            "Excalibur Prime",
            "Excalibur Umbra",
        ]);
        expect(chromaticBlade!.buildPlannerUrl).toBeNull();

        const flawedBlunderbuss = getModDossierData(
            "mods:/Lotus/Upgrades/Mods/Shotgun/Beginner/WeaponCritChanceModBeginner",
            userState,
        );
        expect(flawedBlunderbuss?.displayName).toBe("Blunderbuss (Flawed)");
        expect(flawedBlunderbuss?.variantSiblings.map((s) => s.name)).toEqual([
            "Blunderbuss",
            "Blunderbuss (Flawed)",
        ]);
    });

    it("6. Arcanes: resolves R0->Max progression, copy math from owned ranks, equip slot, verified DE Vosfor value, and weapon Build Planner URL", async () => {
        const ENERGIZE_PATH = "/Lotus/Upgrades/CosmeticEnhancers/Utility/GolemArcaneRadialEnergyOnEnergyPickup";
        const MERCILESS_PATH = "/Lotus/Upgrades/CosmeticEnhancers/Offensive/PrimaryDamageOnKill";

        const userState = makeTestUserState({
            inventory: {
                credits: 0,
                platinum: 0,
                counts: {},
                arcaneRankCounts: {
                    // 1x Rank 3 (=10 copies) + 2x Rank 0 (=2 copies) = 12 copies owned, 9 remaining to R5 (21)
                    [ENERGIZE_PATH]: { "3": 1, "0": 2 },
                    [MERCILESS_PATH]: { "5": 1 },
                },
            },
        });

        const energize = getArcaneDossierData(`mods:${ENERGIZE_PATH}`, userState);
        expect(energize).not.toBeNull();
        expect(energize!.maxRank).toBe(5);
        expect(energize!.rankProgression).toHaveLength(6);
        expect(energize!.unrankedCopiesRequiredForMax).toBe(21);
        expect(energize!.ownedEquivalentUnrankedCopies).toBe(12);
        expect(energize!.totalOwnedEquivalentUnrankedCopies).toBe(12);
        expect(energize!.unrankedCopiesRemainingToMax).toBe(9);
        expect(energize!.highestOwnedRank).toBe(3);
        expect(energize!.equipSlot.category).toBe("warframe");
        expect(energize!.vosforValue).toBe(98);
        expect(energize!.buildPlannerUrl).toBeNull();

        const merciless = getArcaneDossierData(`mods:${MERCILESS_PATH}`, userState);
        expect(merciless).not.toBeNull();
        expect(merciless!.unrankedCopiesRequiredForMax).toBe(21);
        expect(merciless!.ownedEquivalentUnrankedCopies).toBe(21);
        expect(merciless!.totalOwnedEquivalentUnrankedCopies).toBe(21);
        expect(merciless!.unrankedCopiesRemainingToMax).toBe(0);
        expect(merciless!.equipSlot.category).toBe("primary");
        expect(merciless!.vosforValue).toBe(20);
        expect(merciless!.buildPlannerUrl).toContain("build-planner");
        const code = parseSharedBuildFromHash(
            merciless!.buildPlannerUrl!.slice(merciless!.buildPlannerUrl!.indexOf("#")),
        );
        await expect(decodeSharedBuild(code!)).resolves.toMatchObject({
            v: 1,
            ar: [MERCILESS_PATH, 5],
        });
    });

    it("7. Companions: resolves Carrier Prime & Adarza Kavat precepts and links Adarza Claws strictly as a weapon (never a precept mod)", () => {
        const userState = makeTestUserState({
            inventory: {
                credits: 0,
                platinum: 0,
                counts: {
                    "mods:/Lotus/Types/Friendly/Pets/CatbrowPetPrecepts/CatbrowCatsEyePrecept": 1,
                },
            },
        });

        const carrierPrime = getCompanionDossierData(
            "items:/Lotus/Types/Sentinels/SentinelPowersuits/PrimeCarrierPowerSuit",
            userState,
        );
        expect(carrierPrime).not.toBeNull();
        expect(carrierPrime!.companionWeapons).toEqual([
            expect.objectContaining({
                catalogId: "items:/Lotus/Types/Sentinels/SentinelWeapons/PrimeSentShotgun",
                name: "Sweeper Prime",
                linkKind: "weapon",
                weaponSubKind: "sentinel_weapon",
            }),
        ]);
        expect(carrierPrime!.preceptMods.map((m) => m.name)).toEqual(
            expect.arrayContaining(["Ammo Case", "Assault Mode", "Looter", "Vacuum"]),
        );
        expect(carrierPrime!.variantSiblings.map((s) => s.name)).toEqual(["Carrier", "Carrier Prime"]);

        const adarza = getCompanionDossierData(
            "items:/Lotus/Types/Game/CatbrowPet/MirrorCatbrowPetPowerSuit",
            userState,
        );
        expect(adarza).not.toBeNull();
        expect(adarza!.companionWeapons).toEqual([
            expect.objectContaining({
                catalogId: "items:/Lotus/Types/Friendly/Pets/BeastWeapons/AdarzaPetWeapon",
                name: "Adarza Claws",
                linkKind: "weapon",
                weaponSubKind: "beast_claws",
            }),
        ]);
        expect(adarza!.preceptMods.some((m) => m.name === "Cat's Eye" && m.owned)).toBe(true);
        expect(adarza!.preceptMods.some((m) => m.name === "Reflect")).toBe(true);
        // Adarza Claws must NEVER appear in preceptMods!
        expect(
            adarza!.preceptMods.some(
                (m) => m.name === "Adarza Claws" || m.catalogId.includes("AdarzaPetWeapon"),
            ),
        ).toBe(false);
    });
});

describe("Dossier account and exchange parity", () => {
    it("links a single ranked Chipper offer to the exact Styanax blueprint", () => {
        const stock = getResourceAndCraftingDossierData("items:/Lotus/Types/Items/MiscItems/KahlCreds")!;
        const systems = stock.vendorSpendOfferings.filter((row) => row.offeringName === "Styanax Systems Blueprint");
        expect(systems).toMatchObject([{
            catalogId: "items:/Lotus/Types/Recipes/WarframeRecipes/StyanaxSystemsBlueprint",
            vendorId: "data:vendor/kahl-garrison/chipper",
            rankRequired: 2,
            priceAmount: 60,
        }]);
        expect(stock.vendorSpendOfferings.filter((row) => row.offeringName === "Archon Flow")).toHaveLength(1);

        const cavia = getResourceAndCraftingDossierData("currency:standing/syndicate_cavia")!;
        expect(cavia.vendorSpendOfferings.filter((row) => row.offeringName === "Qorvex Chassis Blueprint")).toMatchObject([{
            catalogId: "items:/Lotus/Types/Recipes/WarframeRecipes/ConcreteFrameChassisBlueprint",
            priceAmount: 20_000,
            rankRequired: 2,
        }]);
    });

    it("joins Grandmother's overlapping exchange records", () => {
        const tokens = getResourceAndCraftingDossierData("items:/Lotus/Types/Items/Deimos/EntratiFragmentRareA")!;
        expect(tokens.vendorSpendOfferings.filter((row) => row.offeringName === "Seriglass Shard")).toMatchObject([{
            catalogId: "items:/Lotus/Types/Items/Deimos/SeriglassShard",
            vendorId: "data:vendor/deimos/grandmother",
            rankRequired: 0,
            priceAmount: 10,
        }]);
    });

    it("retains a vendor rank gate and the exact bundle size on the same offering", () => {
        const fergolyte = getResourceAndCraftingDossierData("items:/Lotus/Types/Items/MiscItems/MushroomFood")!;
        expect(fergolyte.vendorSpendOfferings.filter((row) => row.offeringName === "Kuva")).toMatchObject([{
            catalogId: "items:/Lotus/Types/Items/MiscItems/Kuva",
            rankRequired: 3,
            priceAmount: 75,
            quantityGranted: 14_000,
        }]);
    });

    it("retains Baro's Credit co-cost when looking up Primed Flow by Ducats", () => {
        const ducats = getResourceAndCraftingDossierData("items:/Lotus/Types/Items/MiscItems/PrimeBucks")!;
        expect(ducats.vendorSpendOfferings.filter((row) => row.offeringName === "Primed Flow")).toMatchObject([{
            priceAmount: 350,
            additionalCosts: [{ label: "Credits", amount: 110_000 }],
        }]);
    });

    it("finds the same Baro offer by Credits and Ducats without losing either cost", () => {
        const catalogId = "mods:/Lotus/Upgrades/Mods/Rifle/Expert/WeaponClipMaxModExpert";
        const offers = (currencyId: string) => getResourceAndCraftingDossierData(currencyId)!.vendorSpendOfferings
            .filter(row => row.catalogId === catalogId && row.vendorId === "data:baro/void-trader");
        expect(offers("items:/Lotus/Types/Items/MiscItems/PrimeBucks")).toMatchObject([{
            offeringName: "Primed Magazine Warp", priceAmount: 280, quantityGranted: 1,
            additionalCosts: [{ label: "Credits", amount: 200_000 }],
        }]);
        expect(offers("currency:credits")).toMatchObject([{
            offeringName: "Primed Magazine Warp", currencyLabel: "Credits", priceAmount: 200_000, quantityGranted: 1,
            additionalCosts: [{ amount: 280 }],
        }]);
    });

    it.each([
        ["items:/Lotus/Types/Items/Deimos/AnimalTagInfestedNexiferaCommon", "BeastWeakenedImmunityMod", 1, "Scarlet Nexifera Tag", 1],
        ["items:/Lotus/Types/Items/Solaris/AnimalTagStoverRare", "KubrowHeatConversionMod", 3, "Fuming Dax Stover Tag", 5],
    ] as const)("uses only the pinned vendor price for %s", (tag, offeringPath, price, coCostLabel, coCost) => {
        const exchange = getResourceAndCraftingDossierData(tag)!;
        expect(exchange.vendorSpendOfferings.filter((row) => row.catalogId?.endsWith(`/${offeringPath}`))).toMatchObject([{
            priceAmount: price,
            additionalCosts: [{ label: coCostLabel, amount: coCost }],
        }]);
    });

    it("carries unmastered equipment's Forma demand through to the blueprint", () => {
        const blueprint = "items:/Lotus/Types/Recipes/Components/FormaBlueprint";
        const forma = "items:/Lotus/Types/Items/MiscItems/Forma";
        const equinox = "items:/Lotus/Powersuits/YinYang/YinYang";
        const inventory = { credits: 0, platinum: 0, counts: { [forma]: 0, [blueprint]: 0 } };
        const before = getResourceAndCraftingDossierData(blueprint, makeTestUserState({ inventory }))!.demandRollup;
        const after = getResourceAndCraftingDossierData(blueprint, makeTestUserState({
            inventory,
            mastery: { xpByItem: {}, mastered: { [equinox]: true }, overLevelMastered: {} },
        }))!.demandRollup;
        expect(before.neededForAllRemaining).toBeGreaterThan(0);
        expect(before.neededForAllRemaining - after.neededForAllRemaining).toBe(1);
    });

    it("uses one conversion batch for Venato's five Exceptional Sentient Cores", () => {
        const venato = "items:/Lotus/Weapons/Sentients/SentJointedScythe/SentJointedScytheWeapon";
        const exceptionalCore = "items:/Lotus/Types/Gameplay/Eidolon/Resources/QuillsUncommonDogTag";
        const radianSentirum = "items:/Lotus/Types/Items/Gems/Eidolon/EidolonGemACutAItem";
        const rawSentirum = "items:/Lotus/Types/Items/Gems/Eidolon/EidolonGemAItem";
        const masteredVenato = { xpByItem: {}, mastered: { [venato]: true }, overLevelMastered: {} };
        const remaining = (id: string, state: DossierUserState) =>
            getResourceAndCraftingDossierData(id, state)!.demandRollup.neededForAllRemaining;

        // Stock the cut gems needed by every other build so only Venato can require a new batch.
        const otherGemDemand = remaining(radianSentirum, makeTestUserState({ mastery: masteredVenato }));
        const inventory = { credits: 0, platinum: 0, counts: { [radianSentirum]: otherGemDemand } };
        const before = makeTestUserState({ inventory });
        const after = makeTestUserState({ inventory, mastery: masteredVenato });
        expect(remaining(exceptionalCore, before) - remaining(exceptionalCore, after)).toBe(5);
        expect(remaining(radianSentirum, before) - remaining(radianSentirum, after)).toBe(1);
        expect(remaining(rawSentirum, before) - remaining(rawSentirum, after)).toBe(3);
    });

    it("treats a complete inventory snapshot as recorded even when it omits zero counts", () => {
        const forma = "items:/Lotus/Types/Items/MiscItems/Forma";
        const stock = makeTestUserState({ inventory: { credits: 0, platinum: 0, counts: {}, hasInventorySnapshot: true } });
        expect(getResourceAndCraftingDossierData(forma, stock)?.demandRollup).toMatchObject({
            inventoryRecorded: true,
            ownedOnHand: 0,
        });
    });

    it("distinguishes quantity-source-only relic stock from an unrecorded stack", () => {
        const intact = "items:/Lotus/Types/Game/Projections/T4VoidProjectionKullervoPrimeCBronze";
        expect(getRelicDossierData("Axi A24", makeTestUserState())?.stockRecorded).toBe(false);
        expect(getRelicDossierData("Axi A24", makeTestUserState({
            inventory: { credits: 0, platinum: 0, counts: {}, quantitySources: { [intact]: "manual" } },
        }))).toMatchObject({ stockRecorded: true, ownedRelicCount: 0 });
    });

    it("refreshes active goal demand for the same profile when Varzia offers Lith E2", () => {
        const now = Date.now();
        const trader: VaultTrader = {
            active: true, character: "Varzia", location: "Maroo's Bazaar",
            observedAt: new Date(now).toISOString(),
            activation: new Date(now - 3_600_000).toISOString(),
            expiry: new Date(now + 3_600_000).toISOString(),
            inventory: [{ item: "Lith E2 Relic" }],
        };
        const intact = "items:/Lotus/Types/Game/Projections/T1VoidProjectionCalibanPrimeDBronze";
        const receiver = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/EpitaphPrimeReceiver";
        const profile = makeTestUserState({
            inventory: { credits: 0, platinum: 0, counts: {}, hasInventorySnapshot: true },
            prereqs: { completed: { [PR.JUNCTION_EARTH_MARS]: true } },
            goals: [{
                id: "epitaph-receiver", type: "item", catalogId: receiver, qty: 1, isActive: true,
                createdAtIso: trader.observedAt!, updatedAtIso: trader.observedAt!,
            }],
        });
        expect(getResourceAndCraftingDossierData(intact, profile)?.demandRollup.neededForActiveGoals).toBe(0);
        expect(getResourceAndCraftingDossierData(intact, profile, trader)?.demandRollup.neededForActiveGoals).toBe(1);
        expect(getResourceAndCraftingDossierData(intact, profile, { ...trader, active: false })?.demandRollup.neededForActiveGoals).toBe(0);
    });
});

describe("Adversarial Review Regressions — All 6 Findings", () => {
    it("Finding 1: resolves exact official Ducats (65/25/100/0), Requiem Eterna 8x 12.5% unrefinable, 2x Forma quantity, Lith G12 stock & non-standard availability", () => {
        // Official irregular & standard Ducats (never rarity-estimated 15/45/100)
        const vanguardC1 = getRelicDossierData("Vanguard C1 Relic (Intact)");
        expect(vanguardC1).not.toBeNull();
        expect(vanguardC1!.availability).toBe("Vaulted");
        expect(vanguardC1!.rewards.find((r) => r.itemName === "Ash Prime Systems Blueprint")?.ducats).toBe(65);
        expect(vanguardC1!.rewards.find((r) => r.itemName === "Volt Prime Blueprint")?.ducats).toBe(25);

        const neoA10 = getRelicDossierData("Neo A10");
        expect(neoA10!.rewards.find((r) => r.itemName === "Ash Prime Systems Blueprint")?.ducats).toBe(65);

        const axiA1 = getRelicDossierData("Axi A1");
        expect(axiA1!.rewards.find((r) => r.itemName === "Akstiletto Prime Barrel")?.ducats).toBe(25);

        const mesoV12 = getRelicDossierData("Meso V12");
        expect(mesoV12!.rewards.find((r) => r.itemName === "Vadarya Prime Blueprint")?.ducats).toBe(100);

        // 2x Forma Blueprint preserves quantity=2, clean label, and 0 Ducats
        const axiA22 = getRelicDossierData("Axi A22");
        const forma2x = axiA22!.rewards.find((r) => r.itemName === "Forma Blueprint");
        expect(forma2x).toMatchObject({
            itemName: "Forma Blueprint",
            quantity: 2,
            ducats: 0,
        });

        // Requiem I-IV: Available via Palladino (not Vaulted), 0 Ducats, 1200x Kuva quantity extracted
        for (const numeral of ["I", "II", "III", "IV"]) {
            const req = getRelicDossierData(`Requiem ${numeral}`);
            expect(req).not.toBeNull();
            expect(req!.isRefinable).toBe(true);
            expect(req!.availability).toBe("Available via Palladino");
            expect(req!.rewards.every((r) => r.ducats === 0)).toBe(true);
            expect(req!.expectedDucatsByRefinement.Intact).toBe(0);
            expect(req!.expectedDucatsByRefinement.Radiant).toBe(0);
            const kuvaSlot = req!.rewards.find((r) => r.itemName === "Kuva");
            expect(kuvaSlot).toMatchObject({
                itemName: "Kuva",
                quantity: 1200,
                catalogId: "items:/Lotus/Types/Items/MiscItems/Kuva",
                ducats: 0,
            });
        }

        // Requiem Eterna: Active, unrefinable, 8x Immortal mods resolved, 1/8 solo & 1-(7/8)^4 squad4, 0 Ducats
        const eternaState = makeTestUserState({
            inventory: {
                credits: 0,
                platinum: 0,
                counts: {
                    "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA": 4,
                    "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalOneMod": 3,
                },
            },
        });
        const eterna = getRelicDossierData(
            "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA",
            eternaState,
        );
        expect(eterna).not.toBeNull();
        expect(eterna!.isRefinable).toBe(false);
        expect(eterna!.availability).toBe("Active");
        expect(eterna!.ownedRelicCount).toBe(4);
        expect(eterna!.rewards).toHaveLength(8);
        expect(eterna!.expectedDucatsByRefinement.Intact).toBe(0);
        expect(eterna!.expectedDucatsByRefinement.Radiant).toBe(0);

        const expectedImmortalIds = [
            "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalOneMod",
            "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalTwoMod",
            "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalThreeMod",
            "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalFourMod",
            "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalFiveMod",
            "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalSixMod",
            "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalSevenMod",
            "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalEightMod",
        ];
        expect(eterna!.rewards.map((r) => r.catalogId)).toEqual(expectedImmortalIds);
        for (const slot of eterna!.rewards) {
            expect(slot.ducats).toBe(0);
            expect(slot.ref).toEqual({ kind: "mod", id: slot.catalogId!.slice("mods:".length) });
            expect(slot.oddsByRefinement.Intact.solo).toBeCloseTo(1 / 8, 10);
            expect(slot.oddsByRefinement.Radiant.solo).toBeCloseTo(1 / 8, 10);
            expect(slot.oddsByRefinement.Intact.squad4).toBeCloseTo(1 - Math.pow(7 / 8, 4), 10);
        }
        expect(eterna!.rewards[0]!.partOwnedCount).toBe(3);

        // Lith G12 stock reconciliation across D & E projection pairs
        const lithG12State = makeTestUserState({
            inventory: {
                credits: 0,
                platinum: 0,
                counts: {
                    "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeDBronze": 2,
                    "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeEBronze": 3,
                    "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeEPlatinum": 4,
                },
            },
        });
        const lithG12 = getRelicDossierData(
            "items:/Lotus/Types/Game/Projections/T1VoidProjectionSevagothPrimeEBronze",
            lithG12State,
        );
        expect(lithG12).not.toBeNull();
        expect(lithG12!.ownedByRefinement).toEqual({
            Intact: 5,
            Exceptional: 0,
            Flawless: 0,
            Radiant: 4,
        });
        expect(lithG12!.ownedRelicCount).toBe(9);
    });

    it("Finding 2: excludes Kuva/Tenet wrappers, carries batch outputQuantity, deduplicates remaining demand & skips mastered parent sub-components, and reports active-goal Credits", () => {
        // Adversary blueprint wrappers never surface as dossiers or Used In sinks
        expect(
            getResourceAndCraftingDossierData(
                "items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaBrammaBlueprint",
            ),
        ).toBeNull();
        expect(
            getResourceAndCraftingDossierData(
                "items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGrnBowBlueprint",
            ),
        ).toBeNull();

        const FERRITE_ID = "items:/Lotus/Types/Items/MiscItems/Ferrite";
        const ferrite = getResourceAndCraftingDossierData(FERRITE_ID);
        expect(ferrite).not.toBeNull();
        expect(
            ferrite!.usedInEntries.some((e) =>
                Boolean(e.targetCatalogId && /KuvaWeapons|LawyerWeapons|CrpBigSlashBlueprint/i.test(e.targetCatalogId)),
            ),
        ).toBe(false);

        // Cipher 1x / 10x / 100x batch outputQuantity carried cleanly
        const cipherUses = ferrite!.usedInEntries.filter((e) => e.name === "Cipher");
        expect(cipherUses.map((u) => ({ outQty: u.outputQuantity, count: u.countNeeded }))).toEqual([
            { outQty: 1, count: 400 },
            { outQty: 10, count: 3600 },
            { outQty: 100, count: 36000 },
        ]);
        expect(cipherUses.find((u) => u.outputQuantity === 10)?.recipeLabel).toBe("10× batch");
        expect(cipherUses.find((u) => u.outputQuantity === 100)?.recipeLabel).toBe("100× batch");

        // Sub-components of mastered Warframes do NOT inflate neededForAllRemaining
        const NEURAL_SENSORS_ID = "items:/Lotus/Types/Items/MiscItems/NeuralSensor";
        const ASH_PRIME_ID = "items:/Lotus/Powersuits/Ninja/AshPrime";
        const baseNeuralSensors = getResourceAndCraftingDossierData(NEURAL_SENSORS_ID, makeTestUserState());
        const afterMasteringAshPrime = getResourceAndCraftingDossierData(
            NEURAL_SENSORS_ID,
            makeTestUserState({
                mastery: {
                    xpByItem: {},
                    mastered: { [ASH_PRIME_ID]: true },
                    overLevelMastered: {},
                },
            }),
        );
        // Ash Prime Neuroptics requires 2 Neural Sensors; mastering Ash Prime eliminates that sub-component demand
        expect(
            baseNeuralSensors!.demandRollup.neededForAllRemaining -
                afterMasteringAshPrime!.demandRollup.neededForAllRemaining,
        ).toBe(2);

        // Multi-copy sub-component & weapon-ingredient scaling (Keratinos needs 2x Keratinos Blades; Akbronco Prime needs 2x Bronco Prime)
        const KERATINOS_ID = "items:/Lotus/Weapons/Infested/Melee/InfTransformClaw/InfTransformClawsWeapon";
        const KERATINOS_BLADES_ID = "items:/Lotus/Types/Recipes/Weapons/WeaponParts/InfTransformClawsWeaponBlade";
        expect(
            getResourceAndCraftingDossierData(KERATINOS_BLADES_ID, makeTestUserState())?.demandRollup.neededForAllRemaining,
        ).toBe(2);
        expect(
            getResourceAndCraftingDossierData(
                KERATINOS_BLADES_ID,
                makeTestUserState({
                    mastery: { xpByItem: {}, mastered: { [KERATINOS_ID]: true }, overLevelMastered: {} },
                }),
            )?.demandRollup.neededForAllRemaining,
        ).toBe(0);

        const BRONCO_PRIME_ID = "items:/Lotus/Weapons/Tenno/Pistol/BroncoPrime";
        const AKBRONCO_PRIME_ID = "items:/Lotus/Weapons/Tenno/Akimbo/PrimeAkimboShotGun";
        expect(
            getResourceAndCraftingDossierData(
                BRONCO_PRIME_ID,
                makeTestUserState({
                    mastery: { xpByItem: {}, mastered: { [BRONCO_PRIME_ID]: true }, overLevelMastered: {} },
                }),
            )?.demandRollup.neededForAllRemaining,
        ).toBe(2);
        expect(
            getResourceAndCraftingDossierData(
                BRONCO_PRIME_ID,
                makeTestUserState({
                    mastery: {
                        xpByItem: {},
                        mastered: { [BRONCO_PRIME_ID]: true, [AKBRONCO_PRIME_ID]: true },
                        overLevelMastered: {},
                    },
                }),
            )?.demandRollup.neededForAllRemaining,
        ).toBe(0);

        // currency:credits reports real active-goal credit demand
        const creditsGoalState = makeTestUserState({
            inventory: {
                credits: 10_000,
                platinum: 0,
                counts: {},
            },
            goals: [
                {
                    id: "g-braton-prime-credits",
                    type: "item",
                    catalogId: "items:/Lotus/Weapons/Tenno/Rifle/BratonPrime",
                    qty: 1,
                    isActive: true,
                    createdAtIso: "2026-01-01T00:00:00Z",
                    updatedAtIso: "2026-01-01T00:00:00Z",
                },
            ],
        });
        const creditsDossier = getResourceAndCraftingDossierData("currency:credits", creditsGoalState);
        expect(creditsDossier).not.toBeNull();
        expect(creditsDossier!.demandRollup.ownedOnHand).toBe(10_000);
        expect(creditsDossier!.demandRollup.neededForActiveGoals).toBe(15_000);
        expect(creditsDossier!.demandRollup.surplusOrDeficitGoals).toBe(-5_000);
    });

    it("Finding 3: honors explicit zero over legacyRanks, keeps unknown-rank Arcanes at highestOwnedRank=null, and refuses to fuse duplicate ranked Arcanes", async () => {
        const MERCILESS_PATH = "/Lotus/Upgrades/CosmeticEnhancers/Offensive/PrimaryDamageOnKill";

        // 1. Explicit 0 in counts beats stale legacyRanks
        const explicitZero = getArcaneDossierData(
            `mods:${MERCILESS_PATH}`,
            makeTestUserState({
                inventory: {
                    credits: 0,
                    platinum: 0,
                    counts: { [`mods:${MERCILESS_PATH}`]: 0 },
                    arcaneRanks: { [MERCILESS_PATH]: { "5": 1 } },
                },
            }),
        );
        expect(explicitZero!.highestOwnedRank).toBeNull();
        expect(explicitZero!.totalOwnedEquivalentUnrankedCopies).toBe(0);
        expect(explicitZero!.unrankedCopiesRemainingToMax).toBe(21);

        // 2. Unknown-rank copies stay highestOwnedRank=null (not coerced to R0) and deep-link at maxRank
        const unknownRank = getArcaneDossierData(
            `mods:${MERCILESS_PATH}`,
            makeTestUserState({
                inventory: {
                    credits: 0,
                    platinum: 0,
                    counts: {},
                    arcaneUnknownRankCounts: { [MERCILESS_PATH]: 3 },
                },
            }),
        );
        expect(unknownRank!.highestOwnedRank).toBeNull();
        expect(unknownRank!.hasUnknownRankCopies).toBe(true);
        expect(unknownRank!.unknownRankCopyCount).toBe(3);
        expect(unknownRank!.totalOwnedEquivalentUnrankedCopies).toBe(3);
        expect(unknownRank!.unrankedCopiesRemainingToMax).toBe(21);
        const parsedUnknown = parseSharedBuildFromHash(
            unknownRank!.buildPlannerUrl!.slice(unknownRank!.buildPlannerUrl!.indexOf("#")),
        );
        await expect(decodeSharedBuild(parsedUnknown!)).resolves.toMatchObject({
            ar: [MERCILESS_PATH, 5],
        });

        // 3. Two Rank 3 Arcanes still need 11 Rank 0 copies to reach R5 (not 1!), while keeping 20 total equivalent copies for Vosfor
        const twoRank3 = getArcaneDossierData(
            `mods:${MERCILESS_PATH}`,
            makeTestUserState({
                inventory: {
                    credits: 0,
                    platinum: 0,
                    counts: {},
                    arcaneRankCounts: { [MERCILESS_PATH]: { "3": 2 } },
                },
            }),
        );
        expect(twoRank3!.highestOwnedRank).toBe(3);
        expect(twoRank3!.unrankedCopiesRemainingToMax).toBe(11);
        expect(twoRank3!.ownedEquivalentUnrankedCopies).toBe(10);
        expect(twoRank3!.totalOwnedEquivalentUnrankedCopies).toBe(20);
    });

    it("Finding 4: filters retired legacy precepts (Helminth Ferocity) and retired Flawed Ammo Drum unless owned", () => {
        const HELMINTH_CHARGER_ID = "items:/Lotus/Types/Game/KubrowPet/ChargerKubrowPetPowerSuit";
        const HELMINTH_FEROCITY_ID = "mods:/Lotus/Upgrades/Mods/Sentinel/Kubrow/ChargerFinisherMod";

        const unownedCharger = getCompanionDossierData(HELMINTH_CHARGER_ID, makeTestUserState());
        expect(unownedCharger!.preceptMods.some((m) => m.name === "Helminth Ferocity")).toBe(false);

        const ownedCharger = getCompanionDossierData(
            HELMINTH_CHARGER_ID,
            makeTestUserState({
                inventory: { credits: 0, platinum: 0, counts: { [HELMINTH_FEROCITY_ID]: 1 } },
            }),
        );
        const ferocity = ownedCharger!.preceptMods.find((m) => m.name === "Helminth Ferocity");
        expect(ferocity).toMatchObject({ owned: true, isRetired: true });

        // Retired Sentinel precepts (Swift Deth, Striker, Warrior, Boomstick) excluded when unowned
        const dethcube = getCompanionDossierData(
            "items:/Lotus/Types/Sentinels/SentinelPowersuits/DethCubePowerSuit",
            makeTestUserState(),
        );
        expect(dethcube!.preceptMods.some((m) => m.name === "Swift Deth")).toBe(false);

        // Flawed Ammo Drum excluded from Ammo Drum siblings unless owned
        const AMMO_DRUM_ID = "mods:/Lotus/Upgrades/Mods/Rifle/WeaponAmmoMaxMod";
        const FLAWED_AMMO_DRUM_ID = "mods:/Lotus/Upgrades/Mods/Rifle/Beginner/WeaponAmmoMaxModBeginner";
        expect(findVariantSiblings(AMMO_DRUM_ID, "mod", makeTestUserState())).toEqual([]);

        const ownedFlawedSibs = findVariantSiblings(
            AMMO_DRUM_ID,
            "mod",
            makeTestUserState({
                inventory: { credits: 0, platinum: 0, counts: { [FLAWED_AMMO_DRUM_ID]: 1 } },
            }),
        );
        expect(ownedFlawedSibs.map((s) => s.name)).toEqual(["Ammo Drum", "Ammo Drum (Flawed)"]);
        expect(ownedFlawedSibs.find((s) => s.name === "Ammo Drum (Flawed)")?.isRetired).toBe(true);
    });

    it("Finding 5: resolves official signatures, excludes weapon skins & non-Prime PrimeHelmets, expands syndicate variant prefixes, validates mod exclusivity, and links Sister Hound weapons", () => {
        // Signatures
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Choir/Choir")?.signatureWeapons.map((w) => w.name)).toEqual([
            "Cantare",
            "Evensong",
            "Harmony",
        ]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Glass/Glass")?.signatureWeapons.map((w) => w.name)).toEqual(
            expect.arrayContaining(["Astilla", "Fusilai", "Volnus"]),
        );
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Excalibur/ExcaliburUmbra")?.signatureWeapons.map((w) => w.name)).toEqual([
            "Skiajati",
        ]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Excalibur/Excalibur")?.signatureWeapons).toEqual([]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Harlequin/Harlequin")?.signatureWeapons.map((w) => w.name)).toContain(
            "Akzani",
        );
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Alchemist/Alchemist")?.signatureWeapons.map((w) => w.name)).toEqual([
            "Cedo",
            "Cedo Prime",
        ]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Wisp/Wisp")?.signatureWeapons.map((w) => w.name)).toEqual([
            "Fulmin",
            "Fulmin Prime",
        ]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Brawler/Brawler")?.signatureWeapons.map((w) => w.name)).toEqual([
            "Tekko",
            "Tekko Prime",
        ]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Sentient/Sentient")?.signatureWeapons.map((w) => w.name)).toEqual([
            "Venato",
            "Venato Prime",
        ]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Sentient/CalibanPrime")?.signatureWeapons.map((w) => w.name)).toEqual([
            "Vadarya Prime",
            "Venato",
            "Venato Prime",
        ]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Devourer/Devourer")?.signatureWeapons.map((w) => w.name)).toEqual([
            "Masseter",
            "Masseter Prime",
        ]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Wraith/Wraith")?.signatureWeapons.map((w) => w.name)).toEqual([
            "Epitaph",
            "Epitaph Prime",
        ]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Banshee/BansheePrime")?.signatureWeapons.map((w) => w.name)).toEqual([
            "Euphona Prime",
        ]);
        expect(getWarframeDossierData("items:/Lotus/Powersuits/Banshee/Banshee")?.signatureWeapons).toEqual([]);
        expect(
            getCompanionDossierData("items:/Lotus/Types/Sentinels/SentinelPowersuits/GubberPowerSuit")?.signatureWeapons.map(
                (w) => w.name,
            ),
        ).toEqual(["Gazal Machete"]);

        // Weapon-skin & PrimeHelmet exclusions
        const valkyr = getWarframeDossierData("items:/Lotus/Powersuits/Berserker/Berserker");
        expect(valkyr!.helmetsAndSkins.some((s) => /Fist/i.test(s.name))).toBe(false);
        expect(valkyr!.helmetsAndSkins.some((s) => /Prime Helmet/i.test(s.name))).toBe(false);
        const valkyrPrime = getWarframeDossierData("items:/Lotus/Powersuits/Berserker/ValkyrPrime");
        expect(valkyrPrime!.helmetsAndSkins.some((s) => /Valkyr Prime Helmet/i.test(s.name))).toBe(true);
        expect(valkyrPrime!.helmetsAndSkins.some((s) => /Fist/i.test(s.name))).toBe(false);

        const equinox = getWarframeDossierData("items:/Lotus/Powersuits/YinYang/YinYang");
        expect(equinox!.helmetsAndSkins.some((s) => /Sword And Shield/i.test(s.name))).toBe(false);
        expect(equinox!.helmetsAndSkins.some((s) => /Prime Helmet/i.test(s.name))).toBe(false);

        // Syndicate / Mara / Carmine / Mutalist variant prefixes
        expect(
            getWeaponDossierData("items:/Lotus/Weapons/Tenno/Shotgun/QuadShotgun")?.variantSiblings.map((s) => s.name),
        ).toEqual(["Hek", "Kuva Hek", "Vaykor Hek"]);
        expect(
            findVariantSiblings("items:/Lotus/Weapons/Syndicates/ArbitersOfHexis/LongGuns/AHBoltor", "item").map((s) => s.name),
        ).toEqual(expect.arrayContaining(["Boltor", "Boltor Prime", "Telos Boltor"]));
        expect(
            findVariantSiblings("items:/Lotus/Weapons/Syndicates/NewLoka/LongGuns/NLTigris", "item").map((s) => s.name),
        ).toEqual(expect.arrayContaining(["Tigris", "Tigris Prime", "Sancti Tigris"]));

        // Mod exclusivity validation
        expect(
            getModDossierData("mods:/Lotus/Powersuits/Excalibur/ExcaliburUmbraPassiveAugmentCard")?.compatibility.exclusiveTargets.map(
                (t) => t.name,
            ),
        ).toEqual(["Excalibur Umbra"]);
        expect(
            getModDossierData("mods:/Lotus/Upgrades/Mods/Rifle/Event/SomaCritChanceOnHitMod")?.compatibility.exclusiveTargets.map(
                (t) => t.name,
            ),
        ).toEqual(["Soma Prime"]);
        const scatteredJusticeTargets = getModDossierData(
            "mods:/Lotus/Upgrades/Mods/Syndicate/HekMod",
        )?.compatibility.exclusiveTargets.map((t) => t.name);
        expect(scatteredJusticeTargets).toEqual(["Hek", "Kuva Hek"]);
        expect(scatteredJusticeTargets).not.toContain("Vaykor Hek");

        // Sister Hounds: Dorma -> Batoten, Bhaira -> Lacerten, Hec -> Akaten
        const dorma = getCompanionDossierData("items:/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/ZanukaPetPartHeadA");
        const bhaira = getCompanionDossierData("items:/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/ZanukaPetPartHeadB");
        const hec = getCompanionDossierData("items:/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/ZanukaPetPartHeadC");
        expect(dorma?.companionWeapons.map((w) => w.name)).toEqual(["Batoten"]);
        expect(bhaira?.companionWeapons.map((w) => w.name)).toEqual(["Lacerten"]);
        expect(hec?.companionWeapons.map((w) => w.name)).toEqual(["Akaten"]);
        expect(dorma?.companionWeapons[0]?.buildPlannerUrl).toMatch(/^#\/build-planner\?b=/);
    });

    it("Finding 6: encodes Crimson Dervish stance in st, uses relative #/build-planner URLs outside window, and exposes buildPlannerUrl on Exalted & Companion weapons", async () => {
        const CRIMSON_DERVISH_PATH = "/Lotus/Weapons/Tenno/Melee/MeleeTrees/CrimsonDervishMeleeTree";
        const crimsonDervish = getModDossierData(`mods:${CRIMSON_DERVISH_PATH}`);
        expect(crimsonDervish).not.toBeNull();
        expect(crimsonDervish!.compatibility.isStance).toBe(true);
        expect(crimsonDervish!.buildPlannerUrl).toMatch(/^#\/build-planner\?b=/);
        expect(crimsonDervish!.buildPlannerPayload?.st).toEqual([CRIMSON_DERVISH_PATH, 3]);

        const encoded = parseSharedBuildFromHash(crimsonDervish!.buildPlannerUrl!);
        expect(encoded).toBeTruthy();
        await expect(decodeSharedBuild(encoded!)).resolves.toMatchObject({
            v: 1,
            st: [CRIMSON_DERVISH_PATH, 3],
        });

        // Exalted & Companion weapons expose buildPlannerUrl
        const excal = getWarframeDossierData("items:/Lotus/Powersuits/Excalibur/Excalibur");
        const exaltedBlade = excal!.exaltedWeapons.find((w) => w.name === "Exalted Blade");
        expect(exaltedBlade?.buildPlannerUrl).toMatch(/^#\/build-planner\?b=/);

        const carrierPrime = getCompanionDossierData(
            "items:/Lotus/Types/Sentinels/SentinelPowersuits/PrimeCarrierPowerSuit",
        );
        expect(carrierPrime!.companionWeapons[0]?.buildPlannerUrl).toMatch(/^#\/build-planner\?b=/);
    });

    it("forwards inventory.foundryCounts into active goal demand so pending components stop demanding sub-ingredients", () => {
        const RHINO_PRIME = "items:/Lotus/Powersuits/Rhino/RhinoPrime";
        const RHINO_NEURO = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetComponent";
        const RHINO_NEURO_BP = "items:/Lotus/Types/Recipes/WarframeRecipes/RhinoPrimeHelmetBlueprint";
        const goals = [{ id: "g-rhino", type: "item" as const, catalogId: RHINO_PRIME, qty: 1, isActive: true, createdAtIso: "", updatedAtIso: "" }];

        const withoutPending = getResourceAndCraftingDossierData(
            RHINO_NEURO_BP,
            makeTestUserState({ goals, inventory: { counts: {}, credits: 100_000, platinum: 0 } }),
        );
        const withPending = getResourceAndCraftingDossierData(
            RHINO_NEURO_BP,
            makeTestUserState({
                goals,
                inventory: { counts: {}, foundryCounts: { [RHINO_NEURO]: 1 }, credits: 100_000, platinum: 0 },
            }),
        );

        expect(withoutPending?.demandRollup.neededForActiveGoals).toBe(1);
        expect(withPending?.demandRollup.neededForActiveGoals).toBe(0);
    });
});
