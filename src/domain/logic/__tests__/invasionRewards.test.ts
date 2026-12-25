import { describe, expect, it } from "vitest";
import {
    extractInvasionRewardEntries,
    hasUnownedInvasionWeaponPart,
    normalizeInvasionUniqueNameToCatalogId,
    resolveInvasionRewardCatalogId,
    resolveInvasionRewardInventory,
} from "../invasionRewards";

describe("invasionRewards", () => {
    it("normalizes Lotus uniqueName paths including StoreItems aliases", () => {
        expect(
            normalizeInvasionUniqueNameToCatalogId("/Lotus/Types/Items/Research/EnergyComponent"),
        ).toBe("items:/Lotus/Types/Items/Research/EnergyComponent");
        expect(
            normalizeInvasionUniqueNameToCatalogId("/Lotus/StoreItems/Types/Items/MiscItems/Forma"),
        ).toBe("items:/Lotus/Types/Items/MiscItems/Forma");
        expect(
            normalizeInvasionUniqueNameToCatalogId("/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalReceiver"),
        ).toBe("items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalReceiver");
    });

    it("extracts structured entries from countedItems with uniqueName and falls back to name lookup for cached rewards", () => {
        const liveEntries = extractInvasionRewardEntries({
            asString: "3x Fieldron",
            items: [],
            countedItems: [
                {
                    type: "Fieldron",
                    count: 3,
                    uniqueName: "/Lotus/Types/Items/Research/EnergyComponent",
                },
            ],
        });
        expect(liveEntries).toEqual([
            {
                label: "3x Fieldron",
                rewardCount: 3,
                itemName: "Fieldron",
                uniqueName: "/Lotus/Types/Items/Research/EnergyComponent",
                catalogId: "items:/Lotus/Types/Items/Research/EnergyComponent",
                isCurrency: false,
            },
        ]);

        const legacyEntries = extractInvasionRewardEntries({
            asString: "Sheev Blueprint",
        });
        expect(legacyEntries).toEqual([
            {
                label: "Sheev Blueprint",
                rewardCount: 1,
                itemName: "Sheev Blueprint",
                catalogId: "items:/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeSortieBlueprint",
                isCurrency: false,
            },
        ]);

        const creditsEntries = extractInvasionRewardEntries({
            asString: "25,000 Credits",
            credits: 25000,
        });
        expect(creditsEntries).toHaveLength(1);
        expect(creditsEntries[0]?.isCurrency).toBe(true);
        expect(creditsEntries[0]?.catalogId).toBeUndefined();
    });

    it("hides missing counts even after unrelated manual or AlecaFrame imports, and shows 0 only for an explicit zero on the item or a verified alias", () => {
        const [fieldron] = extractInvasionRewardEntries({
            asString: "3x Fieldron",
            countedItems: [{ type: "Fieldron", count: 3, uniqueName: "/Lotus/Types/Items/Research/EnergyComponent" }],
        });

        // Empty inventory -> untracked (null)
        expect(resolveInvasionRewardInventory(fieldron!, { counts: {} }).ownedCount).toBeNull();

        // Profile-only mod import -> untracked (null)
        expect(
            resolveInvasionRewardInventory(fieldron!, {
                counts: { "mods:/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod": 2 },
                quantitySources: { "mods:/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod": "profile" },
            }).ownedCount,
        ).toBeNull();

        // Unrelated manual item edit -> MUST NOT fabricate 0 for missing Fieldron
        expect(
            resolveInvasionRewardInventory(fieldron!, {
                counts: { "items:/Lotus/Types/Items/MiscItems/OrokinCell": 12 },
                quantitySources: { "items:/Lotus/Types/Items/MiscItems/OrokinCell": "manual" },
            }).ownedCount,
        ).toBeNull();

        // Unrelated AlecaFrame import entry -> still sparse, MUST NOT fabricate 0 for missing Fieldron
        const unrelatedAlecaFrame = resolveInvasionRewardInventory(fieldron!, {
            counts: { "items:/Lotus/Types/Items/MiscItems/OrokinCell": 12 },
            quantitySources: { "items:/Lotus/Types/Items/MiscItems/OrokinCell": "alecaframe" },
        });
        expect(unrelatedAlecaFrame.ownedCount).toBeNull();
        expect(unrelatedAlecaFrame.isExplicitRecord).toBe(false);

        // Explicit 0 recorded on Fieldron -> shows 0
        const explicitZero = resolveInvasionRewardInventory(fieldron!, {
            counts: { "items:/Lotus/Types/Items/Research/EnergyComponent": 0 },
            quantitySources: { "items:/Lotus/Types/Items/Research/EnergyComponent": "manual" },
        });
        expect(explicitZero.ownedCount).toBe(0);
        expect(explicitZero.isExplicitRecord).toBe(true);

        // Explicit 0 recorded on a verified alias (StoreItems Forma) -> shows 0
        const [builtForma] = extractInvasionRewardEntries({ asString: "Forma" });
        const aliasZero = resolveInvasionRewardInventory(builtForma!, {
            counts: { "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma": 0 },
            quantitySources: { "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma": "manual" },
        });
        expect(aliasZero.ownedCount).toBe(0);
        expect(aliasZero.isExplicitRecord).toBe(true);

        // Explicit positive count
        const positive = resolveInvasionRewardInventory(fieldron!, {
            counts: { "items:/Lotus/Types/Items/Research/EnergyComponent": 14 },
        });
        expect(positive.ownedCount).toBe(14);
        expect(positive.tooltip).toBe("14 Fieldron in inventory");
    });

    it("resolves exact blueprint count inline and built counterpart count in tooltip for consumable blueprints", () => {
        const [formaBp] = extractInvasionRewardEntries({ asString: "Forma Blueprint" });
        const status = resolveInvasionRewardInventory(formaBp!, {
            counts: {
                "items:/Lotus/Types/Recipes/Components/FormaBlueprint": 3,
                "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma": 5,
            },
            quantitySources: {
                "items:/Lotus/Types/Recipes/Components/FormaBlueprint": "alecaframe",
                "items:/Lotus/StoreItems/Types/Items/MiscItems/Forma": "alecaframe",
            },
        });

        expect(status.catalogId).toBe("items:/Lotus/Types/Recipes/Components/FormaBlueprint");
        expect(status.ownedCount).toBe(3);
        expect(status.builtCount).toBe(5);
        expect(status.builtItemName).toBe("Forma");
        expect(status.tooltip).toBe("3 Forma Blueprint in inventory · 5 built Forma");

        // Owning built Forma alone must NOT inflate or fabricate Forma Blueprint count
        const builtOnly = resolveInvasionRewardInventory(formaBp!, {
            counts: { "items:/Lotus/Types/Items/MiscItems/Forma": 7 },
            quantitySources: { "items:/Lotus/Types/Items/MiscItems/Forma": "alecaframe" },
        });
        expect(builtOnly.ownedCount).toBeNull();
        expect(builtOnly.builtCount).toBe(7);
    });

    it("resolves weapon part counts plus Mastered or Owned status for finished invasion weapons", () => {
        const [receiver] = extractInvasionRewardEntries({
            asString: "Snipetron Vandal Receiver",
            countedItems: [
                {
                    type: "Snipetron Vandal Receiver",
                    count: 1,
                    uniqueName: "/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalReceiver",
                },
            ],
        });

        const masteredStatus = resolveInvasionRewardInventory(
            receiver!,
            {
                counts: { "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalReceiver": 2 },
            },
            {
                mastered: { "/Lotus/Weapons/Tenno/Rifle/VandalSniperRifle": true },
            },
        );
        expect(masteredStatus.isInvasionWeaponPart).toBe(true);
        expect(masteredStatus.ownedCount).toBe(2);
        expect(masteredStatus.parentWeaponStatus).toBe("mastered");
        expect(masteredStatus.parentWeaponName).toBe("Snipetron Vandal");
        expect(masteredStatus.tooltip).toContain("Snipetron Vandal mastered");

        const ownedUnmastered = resolveInvasionRewardInventory(
            receiver!,
            {
                counts: {
                    "items:/Lotus/Weapons/Tenno/Rifle/VandalSniperRifle": 1,
                },
                quantitySources: {
                    "items:/Lotus/Weapons/Tenno/Rifle/VandalSniperRifle": "alecaframe",
                },
            },
            { mastered: {} },
        );
        expect(ownedUnmastered.ownedCount).toBeNull();
        expect(ownedUnmastered.parentWeaponStatus).toBe("owned");

        expect(
            hasUnownedInvasionWeaponPart(
                [{ asString: "Snipetron Vandal Receiver" }],
                { counts: {}, quantitySources: { x: "alecaframe" } },
                { mastered: {} },
            ),
        ).toBe(true);

        // Already mastered -> not an unowned/unmastered weapon-part urgent hit
        expect(
            hasUnownedInvasionWeaponPart(
                [{ asString: "Snipetron Vandal Receiver" }],
                { counts: {}, quantitySources: { x: "alecaframe" } },
                { mastered: { "items:/Lotus/Weapons/Tenno/Rifle/VandalSniperRifle": true } },
            ),
        ).toBe(false);

        // Already owns the part -> not an unowned weapon-part urgent hit
        expect(
            hasUnownedInvasionWeaponPart(
                [{ asString: "Snipetron Vandal Receiver" }],
                { counts: { "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SnipetronVandalReceiver": 1 } },
                { mastered: {} },
            ),
        ).toBe(false);
    });

    it("resolves Exilus Adapter Blueprint alias to UtilityUnlockerBlueprint", () => {
        expect(resolveInvasionRewardCatalogId("Exilus Adapter Blueprint")).toBe(
            "items:/Lotus/Types/Recipes/Components/UtilityUnlockerBlueprint",
        );
        expect(resolveInvasionRewardCatalogId("Exilus Weapon Adapter Blueprint")).toBe(
            "items:/Lotus/Types/Recipes/Components/WeaponUtilityUnlockerBlueprint",
        );
    });
});
