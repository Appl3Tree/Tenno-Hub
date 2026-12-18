import { readFileSync, writeFileSync } from "node:fs";

// The vendor listings identify these items. Public Export supplies the exact
// inventory paths absent from the regular item catalog.
const root = "external/warframe-public-export-plus/raw/";
const read = name => JSON.parse(readFileSync(root + name + ".json", "utf8"));
const dictionary = read("dict.en");
const resources = read("ExportResources");
const recipes = read("ExportRecipes");
const customs = read("ExportCustoms");
const flavour = read("ExportFlavour");
const entries = [
    ["/Lotus/Types/Recipes/Weapons/WeaponParts/ArchHookSwordGuard", "Agkuza Guard"],
    ["/Lotus/Types/Recipes/Weapons/WeaponParts/ArchSwordShieldAegis", "Centaur Aegis"],
    ["/Lotus/Types/Recipes/Weapons/WeaponParts/ArchRocketCrossbowStock", "Fluctus Limbs"],
    ["/Lotus/Types/Items/ShipDecos/LisetPropOperatorHoodDisplayBlack", "Hood Display Black"],
    ["/Lotus/Types/Items/ShipDecos/LisetPropOperatorHoodDisplayDefault", "Hood Display Teal"],
    ["/Lotus/Types/Items/ShipDecos/LisetPropOperatorHoodDisplayGrey", "Hood Display Grey"],
    ["/Lotus/Types/Recipes/EidolonRecipes/SentientCoreConversionABlueprint", "Exceptional Sentient Core Conversion"],
    ["/Lotus/Types/Recipes/Weapons/WeaponParts/EntFistIncarnonGloveBlueprint", "Ruvox Glove Blueprint"],
    ["/Lotus/Types/Recipes/DeimosRecipes/Mechs/NecromechBlueprint", "Voidrig Necramech Blueprint"],
    ["/Lotus/Types/Recipes/SynthicatorRecipes/FlareBlueBlueprint", "Fosfor Blau (x20) Blueprint"],
    ["/Lotus/Types/Recipes/SynthicatorRecipes/FlareRedBlueprint", "Fosfor Rahd (x20) Blueprint"],
    ["/Lotus/Types/Recipes/EidolonRecipes/InfestedEventIngredientBlueprint", "Eidolon Phylaxis (x5) Blueprint"],
    ["/Lotus/Upgrades/Skins/Armor/Wolf/TennoWolfAArmor", "Saturn Six Shoulder Plates"],
    ["/Lotus/Types/Items/ShipDecos/LisetPropSentientCore", "Glowing Sentient Core Decoration"],
    ["/Lotus/Types/Items/ShipDecos/LisetPropSimarisOfferings", "Simaris Offerings Replica Console"],
    ["/Lotus/Types/Items/ShipDecos/LisetPropSimarisResearch", "Simaris Research Replica Console"],
    ["/Lotus/Types/Items/ShipDecos/1999FlareBandPoster", "Temple and the Rippers Tour Poster"],
    ...[
        ["A", "Standard"], ["B", "Large"], ["C", "Drawers"], ["D", "Small, Long"],
        ["E", "Small, Square"], ["F", "Cabinet"]
    ].map(([suffix, size]) => [
        "/Lotus/Types/Items/ShipDecos/Hollvania/LASxStadiumEquipmentCase" + suffix,
        "Musical Equipment Case (" + size + ")"
    ]),
    ["/Lotus/Upgrades/Skins/Sentinels/Skins/LibrarianHelios", "Helios Simaris Skin"],
    ["/Lotus/Upgrades/Skins/Sigils/SyndicateSigilArbitersOfHexisA", "Arbiters of Hexis Sigil"],
    ["/Lotus/Types/Game/QuartersWallpapers/SyndicatePSWallpaper", "Perrin Sequence Stencil"],
    ["/Lotus/Types/StoreItems/AvatarImages/FireIceCompanionGlyph", "Contrathermal Companion Glyph"],
    ["/Lotus/Types/StoreItems/AvatarImages/ImageWolfBright", "Wolf of Saturn Six Glyph - Bright"],
    ...[
        ["WolfBobbleHead", "Noggle Statue - The Wolf"],
        ["EmberVermillionBobbleHead", "Noggle Statue - Ember Vermillion"],
        ["FrostHarkaBobbleHead", "Noggle Statue - Frost Harka"],
        ["NoraNightBobbleHead", "Noggle Statue - Nora Night"]
    ].map(([path, name]) => ["/Lotus/Types/Items/ShipDecos/" + path, name])
];
const items = {};
for (const [path, name] of entries) {
    const record = resources[path] ?? recipes[path] ?? customs[path] ?? flavour[path];
    if (!record) throw new Error(`Missing public export item: ${path}`);
    const exportedName = dictionary[record.name];
    if (exportedName && exportedName !== name && exportedName !== name + " Decoration" &&
        !(name === "Hood Display Teal" && exportedName === "Hood Display Teal Decoration")) {
        throw new Error(`Public export name changed: ${path} / ${exportedName}`);
    }
    items[path] = { uniqueName: path, name, category: recipes[path] ? "Blueprints" :
        path.includes("/ShipDecos/") ? "Decorations" : "Components" };
}
writeFileSync("src/data/_generated/syndicate-export-items.auto.json", JSON.stringify(items, null, 2) + "\n");
