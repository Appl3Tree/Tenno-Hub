import { ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS } from "../../src/domain/catalog/adversaryBlueprintWrappers";
import { classifyHiddenWorkbenchExportRecipe, type FoundryCandidateClassification } from "../../src/domain/items/foundryRecipePolicy";
import type { FoundryReceipt, FoundryTuple } from "./foundryAuditEvidence";
import type { ExportRecipe } from "./foundryRecipeExports";

type MirrorRecipe = ExportRecipe & {
    hidden?: boolean;
    secretIngredientAction?: string;
    excludeFromMarket?: boolean;
    excludeFromCodex?: boolean;
};
type Source = FoundryReceipt["sources"][number];

function patch(version: string, locator: string): Source {
    return { url: `https://www.warframe.com/en/patch-notes/pc/${version}`, revision: `PC ${version.replaceAll("-", ".")}`, locator, fields: ["classification", "context"] };
}

function wiki(title: string, oldid: string, locator: string): Source {
    return { url: `https://wiki.warframe.com/w/${title}?oldid=${oldid}`, revision: `oldid=${oldid}`, locator, fields: ["classification", "context"] };
}

const EXCLUDED_SQUAD_RESTORES: Readonly<Record<string, { output: string; title: string; oldid: string }>> = {
    "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamAmmoTotemBlueprint": {
        output: "/Lotus/Types/Restoratives/TeamAmmoTotem", title: "Squad_Ammo_Restore", oldid: "2676685",
    },
    "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamEnergyTotemBlueprint": {
        output: "/Lotus/Types/Restoratives/TeamEnergyTotem", title: "Squad_Energy_Restore", oldid: "2694628",
    },
    "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamHealTotemBlueprint": {
        output: "/Lotus/Types/Restoratives/TeamHealTotem", title: "Squad_Health_Restore", oldid: "2792338",
    },
    "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamShieldTotemBlueprint": {
        output: "/Lotus/Types/Restoratives/TeamShieldTotem", title: "Squad_Shield_Restore", oldid: "2676687",
    },
};

const EXCLUDED_ARMOUR_ATTACHMENTS: Readonly<Record<string, { output: string; title: string; oldid: string }>> = {
    "/Lotus/Types/Recipes/ArmourAttachments/DaedelusChestPlateBlueprint": { output: "/Lotus/Upgrades/Skins/Armor/SetThreeWinged/SetThreeChestArmor", title: "Daedalus_Armor_Bundle", oldid: "2769036" },
    "/Lotus/Types/Recipes/ArmourAttachments/DaedelusLeftLegBlueprint": { output: "/Lotus/Upgrades/Skins/Armor/SetThreeWinged/SetThreeLegArmor", title: "Daedalus_Armor_Bundle", oldid: "2769036" },
    "/Lotus/Types/Recipes/ArmourAttachments/DaedelusLeftShoulderBlueprint": { output: "/Lotus/Upgrades/Skins/Armor/SetThreeWinged/SetThreeArmArmor", title: "Daedalus_Armor_Bundle", oldid: "2769036" },
    "/Lotus/Types/Recipes/ArmourAttachments/EdoChestPlateBlueprint": { output: "/Lotus/Upgrades/Skins/Armor/SetTwoSamurai/SetTwoChestArmor", title: "Edo_Armor_Bundle", oldid: "2769038" },
    "/Lotus/Types/Recipes/ArmourAttachments/EdoLeftLegBlueprint": { output: "/Lotus/Upgrades/Skins/Armor/SetTwoSamurai/SetTwoLegArmor", title: "Edo_Armor_Bundle", oldid: "2769038" },
    "/Lotus/Types/Recipes/ArmourAttachments/EdoLeftShoulderBlueprint": { output: "/Lotus/Upgrades/Skins/Armor/SetTwoSamurai/SetTwoArmArmor", title: "Edo_Armor_Bundle", oldid: "2769038" },
    "/Lotus/Types/Recipes/ArmourAttachments/EosChestPlateBlueprint": { output: "/Lotus/Upgrades/Skins/Armor/SetOneChestArmor", title: "Eos_Armor_Bundle", oldid: "2769040" },
    "/Lotus/Types/Recipes/ArmourAttachments/EosLeftLegBlueprint": { output: "/Lotus/Upgrades/Skins/Armor/SetOneLegArmor", title: "Eos_Armor_Bundle", oldid: "2769040" },
    "/Lotus/Types/Recipes/ArmourAttachments/EosLeftShoulderBlueprint": { output: "/Lotus/Upgrades/Skins/Armor/SetOneArmArmor", title: "Eos_Armor_Bundle", oldid: "2769040" },
};

const EXCLUDED_OPERATOR_MAGE_ARMOUR: Readonly<Record<string, string>> = {
    "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMageArmsBlueprint": "/Lotus/Upgrades/Skins/Operator/Armour/Mage/MageArmourArms",
    "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMageBodyBlueprint": "/Lotus/Upgrades/Skins/Operator/Armour/Mage/MageArmourBody",
    "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMageHeadBlueprint": "/Lotus/Upgrades/Skins/Operator/Armour/Mage/MageArmourHead",
    "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMageHipBlueprint": "/Lotus/Upgrades/Skins/Operator/Skirts/SkirtG",
    "/Lotus/Types/Recipes/OperatorArmour/OperatorArmourMageLegsBlueprint": "/Lotus/Upgrades/Skins/Operator/Armour/Mage/MageArmourLegs",
};

const EXCLUDED_THANOTECH_SENTINEL: Readonly<Record<string, string>> = {
    "/Lotus/Types/Recipes/DeimosRecipes/Sentinel/ThanotechSentinelMaskBlueprint": "/Lotus/Upgrades/Skins/Sentinels/Masks/ThanoTechMask",
    "/Lotus/Types/Recipes/DeimosRecipes/Sentinel/ThanotechSentinelSkinBlueprint": "/Lotus/Upgrades/Skins/Sentinels/Skins/ThanotechSentinelSkin",
    "/Lotus/Types/Recipes/DeimosRecipes/Sentinel/ThanotechSentinelTailBlueprint": "/Lotus/Upgrades/Skins/Sentinels/Tails/ThanoTechTail",
    "/Lotus/Types/Recipes/DeimosRecipes/Sentinel/ThanotechSentinelWingsBlueprint": "/Lotus/Upgrades/Skins/Sentinels/Wings/ThanoTechWings",
};

const EXCLUDED_RARE_RESOURCES: Readonly<Record<string, string>> = {
    "/Lotus/Types/Recipes/Components/ControlModuleResourceBlueprint": "/Lotus/Types/Items/MiscItems/ControlModule",
    "/Lotus/Types/Recipes/Components/GalliumResourceBlueprint": "/Lotus/Types/Items/MiscItems/Gallium",
    "/Lotus/Types/Recipes/Components/MorphicsResourceBlueprint": "/Lotus/Types/Items/MiscItems/Morphic",
};

const EXCLUDED_RAILJACK_RESOURCES: Readonly<Record<string, string>> = {
    "/Lotus/Types/Recipes/RailjackResourceRecipes/AucruxBlueprint": "/Lotus/Types/Items/RailjackMiscItems/AucruxRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/BracoidBlueprint": "/Lotus/Types/Items/RailjackMiscItems/BracoidRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/CarbidesBlueprint": "/Lotus/Types/Items/RailjackMiscItems/CarbidesRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/CopernicsBlueprint": "/Lotus/Types/Items/RailjackMiscItems/CopernicsRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/CubicsBlueprint": "/Lotus/Types/Items/RailjackMiscItems/CubicsRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/FresnelsBlueprint": "/Lotus/Types/Items/RailjackMiscItems/FresnelsRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/GallosBlueprint": "/Lotus/Types/Items/RailjackMiscItems/GallosRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/IsosBlueprint": "/Lotus/Types/Items/RailjackMiscItems/IsosRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/KesslersBlueprint": "/Lotus/Types/Items/RailjackMiscItems/KesslersRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/KommsBlueprint": "/Lotus/Types/Items/RailjackMiscItems/KommsRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/PustrelsBlueprint": "/Lotus/Types/Items/RailjackMiscItems/PustrelsRailjackItem",
    "/Lotus/Types/Recipes/RailjackResourceRecipes/TrachonsBlueprint": "/Lotus/Types/Items/RailjackMiscItems/TrachonsRailjackItem",
};

const EXCLUDED_SINGLE_INTERNAL: Readonly<Record<string, { output: string; contextEvidence: Source; note: string }>> = {
    "/Lotus/Types/Keys/FairyQuestKeyBlueprint": {
        output: "/Lotus/Types/Keys/FairyQuest/FairyQuestKeyChain",
        contextEvidence: wiki("The_Silver_Grove", "2827553", "The Silver Grove (started by speaking to Amaryn in any Relay; no crafted quest key)"),
        note: "Unused quest key blueprint marked excludeFromMarket and excludeFromCodex; The Silver Grove starts directly with Amaryn.",
    },
    "/Lotus/Types/Recipes/Helmets/WukongAltBHelmetBlueprint": {
        output: "/Lotus/Upgrades/Skins/MonkeyKing/MonkeyKingAltHelmetB",
        contextEvidence: wiki("Wukong_Macak_Helmet", "2677857", "Wukong Macak Helmet (live Nightwave blueprint is MonkeyKingAltBHelmetBlueprint)"),
        note: "Unused duplicate blueprint marked excludeFromMarket and excludeFromCodex; live craft uses MonkeyKingAltBHelmetBlueprint.",
    },
    "/Lotus/Types/Recipes/OperatorArmour/Hood/OperatorWolfHoodBlueprint": {
        output: "/Lotus/Upgrades/Skins/Ninja/NinjaHelmetAlt",
        contextEvidence: patch("29-8-1", "Fixed Wolf Hood blueprint referencing the wrong helmet (active blueprint is RealOperatorWolfHoodBlueprint)"),
        note: "Bugged placeholder blueprint marked excludeFromMarket and excludeFromCodex outputting Ash Scorpion Helmet; live Wolf Hood uses RealOperatorWolfHoodBlueprint.",
    },
    "/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeBlueprint": {
        output: "/Lotus/Weapons/Grineer/Melee/GrineerCombatKnife/GrineerCombatKnife",
        contextEvidence: wiki("Sheev", "2807720", "Sheev#Acquisition (crafted from Sheev Blade, Heatsink, and Hilt via GrineerCombatKnifeSortieBlueprint)"),
        note: "Unused raw-resource Sheev blueprint marked excludeFromMarket; live Sheev blueprint is GrineerCombatKnifeSortieBlueprint.",
    },
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeStockBlueprint": {
        output: "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeBarrel",
        contextEvidence: patch("41-0-2", "Sagek Prime barrel/stock duplicate blueprint fix (Sagek Prime is a pistol with Barrel + Receiver only)"),
        note: "Unused copy-paste blueprint marked excludeFromMarket and excludeFromCodex outputting SagekPrimeBarrel; Sagek Prime has no Stock.",
    },
};

/** Bind a sourced mechanic to its exact exported wrapper; these are not independent material reviews. */
export function getFoundryDispositionEvidence(args: {
    tuple: FoundryTuple;
    classification: FoundryCandidateClassification;
    official: ExportRecipe | undefined;
    mirror: MirrorRecipe | undefined;
    officialSource: { sourceUrl: string; sha256: string };
    mirrorRevision: string;
}): { source: Source; contextEvidence: Source; note: string } | null {
    const { tuple, classification, official, mirror, officialSource, mirrorRevision } = args;
    const blueprintPath = tuple.blueprintId.slice("items:".length);
    const outputPath = tuple.outputItemId.slice("items:".length);
    const fromOfficial = official?.resultType === outputPath;
    const row = fromOfficial ? official : mirror?.resultType === outputPath ? mirror : undefined;
    if (!row) return null;

    const source = fromOfficial
        ? { url: officialSource.sourceUrl, revision: `sha256:${officialSource.sha256}` }
        : { url: `https://raw.githubusercontent.com/calamity-inc/warframe-public-export-plus/${mirrorRevision}/ExportRecipes.json`, revision: mirrorRevision };
    const identity: Source = { ...source, locator: `${blueprintPath} → ${outputPath}`, fields: ["blueprintId", "outputItemId"] };
    const disposition = (contextEvidence: Source, note: string) => ({ source: identity, contextEvidence, note });

    const wrapper = ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.get(tuple.blueprintId);
    if (wrapper?.parentWeaponId === tuple.outputItemId) {
        if (wrapper.deliveryKind === "ergo-glast") {
            if (tuple.context !== "vendor-prebuilt" || classification !== "direct_purchase_or_grant_no_recipe") return null;
            const ferrox = blueprintPath.endsWith("/CrpBEFerroxBlueprint");
            return disposition(patch(ferrox ? "32-2-0" : "30-5-0", ferrox
                ? "New Tenet Weapons — Tenet Ferrox from Ergo Glast"
                : "Void Storm Rewards Update & New Tenet Melee Weapons — Ergo Glast's merchandise"),
            "The exact weapon is associated with an internal delivery record. The Relay vendor sells it already built.");
        }
        if (tuple.context !== "adversary-delivery" || classification !== "non_foundry_delivery_wrapper" || row.ingredients.length !== 0) return null;
        return disposition(wrapper.deliveryKind === "kuva-lich" ? patch("26-0-0", "The Victory! — Vanquish")
            : patch("30-5-0", "Sisters of Parvos — Vanquishing and Foundry delivery"),
        "Vanquishing the adversary delivers a built weapon, not a blueprint to craft.");
    }

    const hound = /^\/Lotus\/Types\/Recipes\/ZanukaPet\/ZanukaPetCompleteHead([ABC])Blueprint$/.exec(blueprintPath);
    if (hound && tuple.context === "adversary-delivery" && classification === "non_foundry_delivery_wrapper"
        && outputPath === `/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPet${hound[1]}PowerSuit` && row.ingredients.length === 0) {
        return disposition(patch("30-5-0", "Sisters of Parvos — Hound Companions"),
            "A completed Hound is delivered on vanquishing its Sister. Separate Hound components can still be crafted.");
    }

    if (blueprintPath === "/Lotus/Types/Recipes/Weapons/LowKatanaBlueprint"
        && outputPath === "/Lotus/Weapons/Tenno/Melee/Swords/KatanaAndWakizashi/LowKatana"
        && tuple.context === "foundry-historical" && classification === "verified_retired_historical_recipe") {
        return disposition(wiki("Dragon_Nikana", "2797803", "Dragon Nikana#Patch_History — Hotfix 13.0.3 (removed Dragon Nikana from Clan Research; replaced with Market conversion blueprint)"),
            "Retired Update 13.0 Tenno Lab Clan Research blueprint removed in Hotfix 13.0.3; active Dragon Nikana uses Market ConvertKatanaBlueprint.");
    }

    if (tuple.context === "internal" && classification === "unreleased_or_internal" && mirror?.excludeFromMarket === true) {
        const restore = EXCLUDED_SQUAD_RESTORES[blueprintPath];
        if (restore && outputPath === restore.output && row.num === 50) {
            return disposition(wiki(restore.title, restore.oldid, `${restore.title.replaceAll("_", " ")} (active Small restores are 1× and 10×; 100× is Large Squad Restore)`),
                "Unreleased 50× Small Squad Restore blueprint marked excludeFromMarket; not obtainable in live Warframe.");
        }
        const armour = EXCLUDED_ARMOUR_ATTACHMENTS[blueprintPath];
        if (armour && outputPath === armour.output) {
            return disposition(wiki(armour.title, armour.oldid, `${armour.title.replaceAll("_", " ")} (purchased built for Platinum in the Market)`),
                "Unused Market armor attachment blueprint marked excludeFromMarket; finished armor pieces are sold built for Platinum.");
        }
        if (EXCLUDED_OPERATOR_MAGE_ARMOUR[blueprintPath] === outputPath) {
            return disposition(wiki("Operator/Customization", "2834006", "Operator/Customization (Zauba Operator armor pieces are purchased directly in the Market)"),
                "Unused Zauba Operator armor blueprint marked excludeFromMarket; finished cosmetic pieces are sold directly.");
        }
        if (EXCLUDED_THANOTECH_SENTINEL[blueprintPath] === outputPath && mirror.excludeFromCodex === true) {
            return disposition(wiki("Loid", "2823687", "Loid (Necraloid Rank 3 Offerings sell finished Loid Sentinel cosmetics directly for Standing)"),
                "Unused Loid Sentinel cosmetic blueprint marked excludeFromMarket and excludeFromCodex; Necraloid sells finished pieces directly.");
        }
        if (EXCLUDED_RARE_RESOURCES[blueprintPath] === outputPath) {
            return disposition(wiki("Rare_Resource_Blueprint", "2233101", "Rare Resource Blueprint (only Neural Sensors, Neurodes, and Orokin Cell have live resource blueprints)"),
                "Unreleased rare resource conversion blueprint marked excludeFromMarket; never released in live Warframe.");
        }
        if (EXCLUDED_RAILJACK_RESOURCES[blueprintPath] === outputPath && mirror.excludeFromCodex === true) {
            return disposition(wiki("Rare_Resource_Blueprint", "2233101", "Rare Resource Blueprint (only Neural Sensors, Neurodes, and Orokin Cell exist; DE Update 29.10 also consolidated Empyrean resources)"),
                "Unreleased Railjack resource conversion blueprint marked excludeFromMarket and excludeFromCodex; absent from official drop tables and vendors.");
        }
        const single = EXCLUDED_SINGLE_INTERNAL[blueprintPath];
        if (single && outputPath === single.output) {
            return disposition(single.contextEvidence, single.note);
        }
    }

    if (fromOfficial || row !== mirror || mirror?.hidden !== true
        || classifyHiddenWorkbenchExportRecipe(blueprintPath) !== classification) return null;
    const action = mirror.secretIngredientAction;
    if (action === "SIA_GILD_WEAPON") {
        if (blueprintPath === "/Lotus/Types/Vehicles/Hoverboard/LotusGildHoverboardBlueprint") {
            if (tuple.context !== "system-workbench" || classification !== "unreleased_or_internal") return null;
            return disposition(patch("24-0-0", "Roky — K-Drive Components: no gilding required"),
                "The hidden K-Drive gilding record is not a service offered by Roky.");
        }
        if (tuple.context !== "modular-vendor-assembly" || classification !== "modular_vendor_assembly") return null;
        return disposition(patch("32-0-0", "Gilding Changes"),
            "Vendor gilding acts on an existing modular item. The export result type is not a new collectible manufactured at this step.");
    }
    if (tuple.context !== "system-workbench" || classification !== "unreleased_or_internal") return null;
    if (action === "SIA_CREATE_KUBROW" || action === "SIA_DISTILL_PRINT") {
        const [title, revision, locator] = action === "SIA_DISTILL_PRINT"
            ? ["Genetic_Code_Template", "2819584", "Imprinting Genetic Information"]
            : blueprintPath.includes("/CatbrowPet/")
                ? ["Kavat_Genetic_Code", "2831675", "Kavat incubation"]
                : ["Howl_of_the_Kubrow", "2808142", "Incubate and mature a Kubrow"];
        return disposition({ url: `https://wiki.warframe.com/w/${title}?oldid=${revision}`, revision: `oldid=${revision}`,
            locator, fields: ["classification", "context"] },
        "This hidden action belongs to the Incubator, not an Orbiter Foundry blueprint.");
    }
    if (blueprintPath.startsWith("/Lotus/Types/Recipes/AbilityOverrides/") && (action === "SIA_WARFRAME_ABILITY" || !action)) {
        return disposition(patch("29-0-0", "Helminth Chrysalis System — Subsuming and infusing abilities"),
            "A Helminth operation applies the ability; the hidden recipe row is not a Foundry craft.");
    }
    if (blueprintPath.startsWith("/Lotus/Types/Items/MiscItems/IncarnonAdapters/UnlockerBlueprints/") && !action) {
        return disposition(patch("33-0-0", "Incarnon Genesis — installation through Cavalero"),
            "Cavalero installs Incarnon Genesis. The hidden install operation is separate from acquiring the adapter or crafting the weapon.");
    }
    return null;
}
