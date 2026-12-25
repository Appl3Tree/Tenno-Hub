import { isAdversaryBlueprintWrapperId, ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS } from "../catalog/adversaryBlueprintWrappers";
import type { RequirementRecipe } from "../logic/sharedRequirementEngine";

export type FoundryCandidateClassification =
    | "verified_foundry_recipe"
    | "verified_retired_historical_recipe"
    | "non_foundry_delivery_wrapper"
    | "modular_vendor_assembly"
    | "direct_purchase_or_grant_no_recipe"
    | "dry_dock_quest_repair"
    | "unreleased_or_internal"
    | "unresolved";

export type ExcludedBlueprintRecord = {
    readonly blueprintId: string;
    readonly outputItemId: string;
    readonly classification: Exclude<FoundryCandidateClassification, "verified_foundry_recipe" | "unresolved">;
    readonly rationale: string;
    readonly evidenceUrl: string;
    readonly evidenceLocator: string;
};

function normalizeId(id: string): string {
    return id.startsWith("items:") ? id : `items:${id}`;
}

/**
 * Built Market Credit-purchase weapons that retain 0-ingredient internal stubs
 * in DE's ExportRecipes.json (`excludeFromCodex: true`, `excludeFromMarket: true`).
 * Neither has an obtainable Foundry blueprint in live Warframe.
 */
export const DIRECT_PURCHASE_NO_RECIPE_RECORDS: readonly ExcludedBlueprintRecord[] = [
    {
        blueprintId: "items:/Lotus/Types/Recipes/Weapons/LatoBlueprint",
        outputItemId: "items:/Lotus/Weapons/Tenno/Pistol/Pistol",
        classification: "direct_purchase_or_grant_no_recipe",
        rationale: "Lato is purchased fully built from the Market for 10,000 Credits; LatoBlueprint is a 0-ingredient internal stub.",
        evidenceUrl: "https://wiki.warframe.com/w/Lato",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Weapons/LatoBlueprint (ingredients=[], excludeFromMarket=true, excludeFromCodex=true)",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/Weapons/BratonBlueprint",
        outputItemId: "items:/Lotus/Weapons/Tenno/Rifle/Rifle",
        classification: "direct_purchase_or_grant_no_recipe",
        rationale: "Braton is purchased fully built from the Market for 25,000 Credits; BratonBlueprint is a 0-ingredient internal stub.",
        evidenceUrl: "https://wiki.warframe.com/w/Braton",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Weapons/BratonBlueprint (ingredients=[], excludeFromMarket=true, excludeFromCodex=true)",
    },
];

/**
 * Unreleased, unused, bugged, or non-Foundry internal blueprint rows in ExportRecipes.json.
 * Keeping these strictly excluded by exact `(blueprintId, outputItemId)` guarantees that
 * active sibling blueprints for the same output (e.g., active 1x/10x Small Restores,
 * DetronBlueprint, GrineerCombatKnifeSortieBlueprint, MonkeyKingAltBHelmetBlueprint)
 * remain intact.
 */
export const UNRELEASED_OR_INTERNAL_BLUEPRINT_RECORDS: readonly ExcludedBlueprintRecord[] = [
    // 4 unreleased 50x Small Squad Restore blueprints (excludeFromMarket=true, num=50; Energy even has a 3,600 Cr typo)
    {
        blueprintId: "items:/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamAmmoTotemBlueprint",
        outputItemId: "items:/Lotus/Types/Restoratives/TeamAmmoTotem",
        classification: "unreleased_or_internal",
        rationale: "Unreleased 50x Small Squad Ammo Restore blueprint (excludeFromMarket=true); active Small restores are 1x and 10x Market blueprints, and active 100x is Large Squad Ammo Restore in Chem Lab.",
        evidenceUrl: "https://wiki.warframe.com/w/Squad_Ammo_Restore?oldid=2676685",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamAmmoTotemBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamEnergyTotemBlueprint",
        outputItemId: "items:/Lotus/Types/Restoratives/TeamEnergyTotem",
        classification: "unreleased_or_internal",
        rationale: "Unreleased 50x Small Squad Energy Restore blueprint (excludeFromMarket=true, 3,600 Cr typo); active Small restores are 1x and 10x Market blueprints, and active 100x is Large Squad Energy Restore in Energy Lab.",
        evidenceUrl: "https://wiki.warframe.com/w/Squad_Energy_Restore?oldid=2694628",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamEnergyTotemBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamHealTotemBlueprint",
        outputItemId: "items:/Lotus/Types/Restoratives/TeamHealTotem",
        classification: "unreleased_or_internal",
        rationale: "Unreleased 50x Small Squad Health Restore blueprint (excludeFromMarket=true); active Small restores are 1x and 10x Market blueprints, and active 100x is Large Squad Health Restore in Bio Lab.",
        evidenceUrl: "https://wiki.warframe.com/w/Squad_Health_Restore?oldid=2792338",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamHealTotemBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamShieldTotemBlueprint",
        outputItemId: "items:/Lotus/Types/Restoratives/TeamShieldTotem",
        classification: "unreleased_or_internal",
        rationale: "Unreleased 50x Small Squad Shield Restore blueprint (excludeFromMarket=true); active Small restores are 1x and 10x Market blueprints, and active 100x is Large Squad Shield Restore in Energy Lab.",
        evidenceUrl: "https://wiki.warframe.com/w/Squad_Shield_Restore?oldid=2676687",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamShieldTotemBlueprint",
    },
    // 12 unreleased Railjack resource conversion blueprints (never obtainable; 6 resources removed in U29.10)
    ...[
        ["AucruxBlueprint", "AucruxRailjackItem"],
        ["BracoidBlueprint", "BracoidRailjackItem"],
        ["CarbidesBlueprint", "CarbidesRailjackItem"],
        ["CopernicsBlueprint", "CopernicsRailjackItem"],
        ["CubicsBlueprint", "CubicsRailjackItem"],
        ["FresnelsBlueprint", "FresnelsRailjackItem"],
        ["GallosBlueprint", "GallosRailjackItem"],
        ["IsosBlueprint", "IsosRailjackItem"],
        ["KesslersBlueprint", "KesslersRailjackItem"],
        ["KommsBlueprint", "KommsRailjackItem"],
        ["PustrelsBlueprint", "PustrelsRailjackItem"],
        ["TrachonsBlueprint", "TrachonsRailjackItem"],
    ].map(([bp, out]): ExcludedBlueprintRecord => ({
        blueprintId: `items:/Lotus/Types/Recipes/RailjackResourceRecipes/${bp}`,
        outputItemId: `items:/Lotus/Types/Items/RailjackMiscItems/${out}`,
        classification: "unreleased_or_internal",
        rationale: "Unreleased Railjack resource conversion blueprint (excludeFromMarket=true, absent from all official drop tables and syndicates; only Neural Sensors, Neurodes, and Orokin Cell have live resource blueprints).",
        evidenceUrl: "https://wiki.warframe.com/w/Rare_Resource_Blueprint",
        evidenceLocator: `ExportRecipes.json#/Lotus/Types/Recipes/RailjackResourceRecipes/${bp}`,
    })),
    // Unreleased quest key & internal duplicate/copy-paste weapon/helmet recipes
    {
        blueprintId: "items:/Lotus/Types/Keys/FairyQuestKeyBlueprint",
        outputItemId: "items:/Lotus/Types/Keys/FairyQuest/FairyQuestKeyChain",
        classification: "unreleased_or_internal",
        rationale: "The Silver Grove quest starts by speaking to Amaryn in any Relay; FairyQuestKeyBlueprint is unused and excluded from Codex.",
        evidenceUrl: "https://wiki.warframe.com/w/The_Silver_Grove",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Keys/FairyQuestKeyBlueprint (excludeFromCodex=true)",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeStockBlueprint",
        outputItemId: "items:/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeBarrel",
        classification: "unreleased_or_internal",
        rationale: "Unused copy-paste blueprint outputting SagekPrimeBarrel; Sagek Prime is a pistol crafted from Barrel + Receiver + 5 Orokin Cells (no Stock).",
        evidenceUrl: "https://wiki.warframe.com/w/Sagek_Prime",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeStockBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeBlueprint",
        outputItemId: "items:/Lotus/Weapons/Grineer/Melee/GrineerCombatKnife/GrineerCombatKnife",
        classification: "unreleased_or_internal",
        rationale: "Unused raw-resource Sheev blueprint (excludeFromMarket=true). Active Sheev blueprint is GrineerCombatKnifeSortieBlueprint (Blade + Heatsink + Hilt).",
        evidenceUrl: "https://wiki.warframe.com/w/Sheev",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/Weapons/CorpusHandcannonBlueprint",
        outputItemId: "items:/Lotus/Weapons/Corpus/Pistols/CorpusHandShotgun/CorpusHandCannon",
        classification: "unreleased_or_internal",
        rationale: "Unused Gradivus Dilemma Corpus-victory compensation blueprint (never distributed). Active Detron blueprint is DetronBlueprint (15,000 Cr / 12h).",
        evidenceUrl: "https://wiki.warframe.com/w/Detron",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Weapons/CorpusHandcannonBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/Helmets/WukongAltBHelmetBlueprint",
        outputItemId: "items:/Lotus/Upgrades/Skins/MonkeyKing/MonkeyKingAltHelmetB",
        classification: "unreleased_or_internal",
        rationale: "Unused duplicate Wukong Macak Helmet blueprint (excludeFromCodex=true). Active blueprint is MonkeyKingAltBHelmetBlueprint.",
        evidenceUrl: "https://wiki.warframe.com/w/Wukong_Macak_Helmet",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Helmets/WukongAltBHelmetBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/OperatorArmour/Hood/OperatorWolfHoodBlueprint",
        outputItemId: "items:/Lotus/Upgrades/Skins/Ninja/NinjaHelmetAlt",
        classification: "unreleased_or_internal",
        rationale: "Bugged placeholder pointing to Ash Scorpion Helmet (excludeFromCodex=true). Active Wolf Hood blueprint is RealOperatorWolfHoodBlueprint.",
        evidenceUrl: "https://wiki.warframe.com/w/Wolf_Hood",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/OperatorArmour/Hood/OperatorWolfHoodBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/Components/BrandRemovalBlueprint",
        outputItemId: "items:/Lotus/Types/Recipes/Components/BrandRemovalFakeItem",
        classification: "unreleased_or_internal",
        rationale: "Internal quest action item (Grustrag Bolt Release / brand removal fake item) not represented as a catalog inventory product.",
        evidenceUrl: "https://wiki.warframe.com/w/The_Grustrag_Three",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Components/BrandRemovalBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/Components/VorBoltRemoverBlueprint",
        outputItemId: "items:/Lotus/Types/Recipes/Components/VorBoltRemoverFakeItem",
        classification: "unreleased_or_internal",
        rationale: "Internal Vor's Prize quest action item (Ascaris Negator fake item) not represented as a standalone inventory product.",
        evidenceUrl: "https://wiki.warframe.com/w/Vor%27s_Prize",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Components/VorBoltRemoverBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconABlueprint",
        outputItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconAComponent",
        classification: "unreleased_or_internal",
        rationale: "Internal The New Strange quest step item (Chroma Signal) absent from player catalog inventory.",
        evidenceUrl: "https://wiki.warframe.com/w/The_New_Strange",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconABlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconBBlueprint",
        outputItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconBComponent",
        classification: "unreleased_or_internal",
        rationale: "Internal The New Strange quest step item absent from player catalog inventory.",
        evidenceUrl: "https://wiki.warframe.com/w/The_New_Strange",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconBBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconCBlueprint",
        outputItemId: "items:/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconCComponent",
        classification: "unreleased_or_internal",
        rationale: "Internal The New Strange quest step item absent from player catalog inventory.",
        evidenceUrl: "https://wiki.warframe.com/w/The_New_Strange",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/WarframeRecipes/ChromaBeaconCBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadABlueprint",
        outputItemId: "items:/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetAPowerSuit",
        classification: "unreleased_or_internal",
        rationale: "Internal 0-ingredient Sister of Parvos Hound delivery wrapper (built Hound delivered to Foundry inbox).",
        evidenceUrl: "https://wiki.warframe.com/w/Hound_(Companion)",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadABlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadBBlueprint",
        outputItemId: "items:/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetBPowerSuit",
        classification: "unreleased_or_internal",
        rationale: "Internal 0-ingredient Sister of Parvos Hound delivery wrapper (built Hound delivered to Foundry inbox).",
        evidenceUrl: "https://wiki.warframe.com/w/Hound_(Companion)",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadBBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadCBlueprint",
        outputItemId: "items:/Lotus/Types/Friendly/Pets/ZanukaPets/ZanukaPetCPowerSuit",
        classification: "unreleased_or_internal",
        rationale: "Internal 0-ingredient Sister of Parvos Hound delivery wrapper (built Hound delivered to Foundry inbox).",
        evidenceUrl: "https://wiki.warframe.com/w/Hound_(Companion)",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadCBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint",
        outputItemId: "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon",
        classification: "unreleased_or_internal",
        rationale: "Internal training amp stub (Mote Amp is granted directly by Quill Onkko / quest progression).",
        evidenceUrl: "https://wiki.warframe.com/w/Mote_Amp",
        evidenceLocator: "ExportRecipes.json#/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint",
    },
];

/**
 * Historically existed in Warframe's Foundry (retired events or superseded Clan Research),
 * kept strictly separate from active Foundry crafting so they never collide with active
 * blueprints sharing the same outputItemId (e.g., BrakkBlueprint 15,000 Cr / 12h vs
 * GrineerHandcannonBlueprint 25,000 Cr / 24h).
 */
export const RETIRED_HISTORICAL_BLUEPRINT_RECORDS: readonly ExcludedBlueprintRecord[] = [
    {
        blueprintId: "items:/Lotus/Types/Recipes/Weapons/GrineerHandcannonBlueprint",
        outputItemId: "items:/Lotus/Weapons/Grineer/Pistols/GrineerHandShotgun/GrineerHandCannon",
        classification: "verified_retired_historical_recipe",
        rationale: "Retired Operation: The Gradivus Dilemma compensation blueprint (25,000 Cr / 24h, raw resources). Active Brakk blueprint is BrakkBlueprint (15,000 Cr / 12h, Grustrag Three drops).",
        evidenceUrl: "https://wiki.warframe.com/w/Brakk",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Weapons/GrineerHandcannonBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Recipes/Weapons/LowKatanaBlueprint",
        outputItemId: "items:/Lotus/Weapons/Tenno/Melee/Swords/KatanaAndWakizashi/LowKatana",
        classification: "verified_retired_historical_recipe",
        rationale: "Retired original Tenno Lab Dragon Nikana blueprint (U13.0, removed Hotfix 13.0.3). Active blueprint is Market ConvertKatanaBlueprint (Nikana + Argon Crystal + 75 Oxium).",
        evidenceUrl: "https://wiki.warframe.com/w/Dragon_Nikana",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Recipes/Weapons/LowKatanaBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Keys/NightmareRetrievalKeyBlueprint",
        outputItemId: "items:/Lotus/Types/Keys/NightmareKeyShipyardsRetrieval",
        classification: "verified_retired_historical_recipe",
        rationale: "Retired Operation: Tethra's Doom (U12.4, 2014-03-05) Tethra Shield Cipher blueprint.",
        evidenceUrl: "https://wiki.warframe.com/w/Tethra_Shield_Cipher",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Keys/NightmareRetrievalKeyBlueprint",
    },
    {
        blueprintId: "items:/Lotus/Types/Items/Research/CaptureKeyBlueprint",
        outputItemId: "items:/Lotus/Types/Keys/CorpusCaptureKey",
        classification: "verified_retired_historical_recipe",
        rationale: "Retired Operation: Arid Fear (U9.0, 2013-07-13) Corpus Void Key blueprint.",
        evidenceUrl: "https://wiki.warframe.com/w/Corpus_Void_Key",
        evidenceLocator: "ExportRecipes.json#/Lotus/Types/Items/Research/CaptureKeyBlueprint",
    },
];

const dryDockPrefix = "items:/Lotus/Types/Items/ShipFeatureItems/Railjack/";
export const RISING_TIDE_REPAIR_OUTPUT_IDS = ["Hull", "HoodBrace", "NacelleLeft", "NacelleRight", "Tail", "Hood"]
    .map(part => `${dryDockPrefix}Railjack${part}FeatureItem`);

export const ALL_EXCLUDED_BLUEPRINT_RECORDS: readonly ExcludedBlueprintRecord[] = [
    ...DIRECT_PURCHASE_NO_RECIPE_RECORDS,
    ...UNRELEASED_OR_INTERNAL_BLUEPRINT_RECORDS,
    ...RETIRED_HISTORICAL_BLUEPRINT_RECORDS,
    ...RISING_TIDE_REPAIR_OUTPUT_IDS.map((outputItemId): ExcludedBlueprintRecord => ({
        blueprintId: `${outputItemId}Blueprint`,
        outputItemId,
        classification: "dry_dock_quest_repair",
        rationale: "Recovered in Rising Tide and repaired at the Dry Dock console, not crafted in the Orbiter Foundry.",
        evidenceUrl: "https://wiki.warframe.com/w/Rising_Tide?oldid=2830201",
        evidenceLocator: "Rising Tide: repair in the Dry Dock",
    })),
];

const EXCLUDED_BLUEPRINT_MAP = new Map<string, ExcludedBlueprintRecord>(
    ALL_EXCLUDED_BLUEPRINT_RECORDS.map((entry) => [entry.blueprintId, entry]),
);

const ADVERSARY_PARENT_WEAPON_IDS = new Set<string>(
    [...ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.values()].map((info) => info.parentWeaponId),
);

/**
 * Outputs that have NO active Foundry recipe anywhere in Warframe (built Market Credit
 * purchases, Adversary delivery weapons, unreleased quest keys, unreleased resource conversion
 * targets). Never include outputs that have a separate active blueprint (e.g. Brakk, Detron,
 * Dragon Nikana, Sheev, Small Squad Restores).
 */
export const NON_FOUNDRY_OUTPUT_IDS: ReadonlySet<string> = new Set<string>([
    ...ADVERSARY_PARENT_WEAPON_IDS,
    ...RISING_TIDE_REPAIR_OUTPUT_IDS,
    ...DIRECT_PURCHASE_NO_RECIPE_RECORDS.map((r) => r.outputItemId),
    "items:/Lotus/Types/Keys/FairyQuest/FairyQuestKeyChain",
    // 12 Railjack resources whose conversion blueprints were never released
    ...UNRELEASED_OR_INTERNAL_BLUEPRINT_RECORDS
        .filter((r) => r.blueprintId.includes("/RailjackResourceRecipes/"))
        .map((r) => r.outputItemId),
]);

/**
 * Patterns for hidden non-Foundry workbench / system operational recipes in ExportRecipes.json
 * (Helminth subsume overrides, Incarnon Genesis adapter installation, vendor Gilding,
 * Incubator breeding & imprint distillation).
 */
export function classifyHiddenWorkbenchExportRecipe(blueprintPath: string): Exclude<FoundryCandidateClassification, "verified_foundry_recipe" | "unresolved"> | null {
    if (blueprintPath.startsWith("/Lotus/Types/Recipes/AbilityOverrides/")) return "unreleased_or_internal";
    if (blueprintPath.startsWith("/Lotus/Types/Items/MiscItems/IncarnonAdapters/")) return "unreleased_or_internal";
    if (blueprintPath === "/Lotus/Types/Vehicles/Hoverboard/LotusGildHoverboardBlueprint") return "unreleased_or_internal";
    if (/\/(?:Lotus|Operator)Gild[A-Za-z]+Blueprint$/.test(blueprintPath)) return "modular_vendor_assembly";
    if (/^\/Lotus\/Types\/Game\/(?:KubrowPet|CatbrowPet)\/(?:Kubrow|Catbrow|DistillPrint).*Recipe$/.test(blueprintPath)) {
        return "unreleased_or_internal";
    }
    return null;
}

export function getExcludedBlueprintRecord(id: string): ExcludedBlueprintRecord | null {
    return EXCLUDED_BLUEPRINT_MAP.get(normalizeId(id)) ?? null;
}

export function isExcludedFoundryBlueprintId(id: string): boolean {
    const normalized = normalizeId(id);
    if (isAdversaryBlueprintWrapperId(normalized)) return true;
    if (EXCLUDED_BLUEPRINT_MAP.has(normalized)) return true;
    const rawPath = normalized.slice("items:".length);
    return classifyHiddenWorkbenchExportRecipe(rawPath) !== null;
}

export function isNonFoundryOutputCatalogId(id: string): boolean {
    const normalized = normalizeId(id);
    return NON_FOUNDRY_OUTPUT_IDS.has(normalized)
        || normalized.startsWith("items:/Lotus/Weapons/Infested/InfestedLich/")
        || isAdversaryBlueprintWrapperId(normalized);
}

/**
 * Returns true if a recipe must be excluded from active Foundry recipe catalogs:
 * - Any blueprint in `recipe.blueprints` is an excluded/wrapper/retired/unreleased blueprint
 * - Any ingredient in `recipe.ingredients` is an Adversary delivery wrapper or excluded stub
 *   (catches WFCD 1-ingredient wrapper recipes like Tenet Arca Plasmor & Braton)
 * - The output item itself is a verified non-Foundry output (Lato, Braton, Kuva/Tenet weapons,
 *   unreleased Railjack resource conversion outputs, FairyQuestKeyChain).
 */
export function isExcludedFoundryRecipe(recipe: Pick<RequirementRecipe, "outputItemId" | "blueprints" | "ingredients">): boolean {
    if (isNonFoundryOutputCatalogId(recipe.outputItemId)) return true;
    if (recipe.blueprints.some((bp) => isExcludedFoundryBlueprintId(bp.itemId))) return true;
    if (recipe.ingredients.some((ing) => isExcludedFoundryBlueprintId(ing.itemId))) return true;
    return false;
}

/**
 * Format a Foundry build duration cleanly (e.g. `Instant`, `10s`, `1m`, `12h`, `24h (1d)`, `72h (3d)`).
 */
export function formatFoundryDuration(seconds: number | null | undefined): string | null {
    if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
    if (seconds === 0) return "Instant";
    if (seconds < 60) return `${Math.round(seconds)}s`;
    if (seconds < 3600) {
        const mins = seconds / 60;
        return Number.isInteger(mins) ? `${mins}m` : `${mins.toFixed(1)}m`;
    }
    const hours = seconds / 3600;
    if (hours >= 24 && hours % 24 === 0) return `${hours}h (${hours / 24}d)`;
    return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`;
}
