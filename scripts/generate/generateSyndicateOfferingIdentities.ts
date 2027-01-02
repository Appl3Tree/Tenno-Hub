import { readFileSync, writeFileSync } from "node:fs";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { SYNDICATE_VENDOR_CATALOG } from "../../src/domain/catalog/syndicates/syndicateVendorCatalog";
import { resolveProfileSyndicate } from "../../src/domain/syndicates/accountRegistry";

const matches: Record<string, string> = {};
const reviewedWikiIdentities = JSON.parse(readFileSync("scripts/data/syndicate-reviewed-wiki-identities.json", "utf8")) as
    Record<string, { id: string; source: string }>;
// Vendor listings establish the item sold. The exact catalog path must also
// identify a recipe or component of the expected family.
const reviewedCatalogTables = new Map<string, { names: string[]; path: RegExp; source: string }>([
    ["Father", { names: ["Lavos Chassis", "Lavos Neuroptics", "Lavos Systems"], path: /\/WarframeRecipes\/Lavos/,
        source: "https://wiki.warframe.com/w/Lavos" }],
    ["Loid", { names: ["Dante Blueprint", "Onos Blueprint", "Ruvox Blueprint"], path: /\/Types\/Recipes\/(WarframeRecipes|Weapons)\//,
        source: "https://wiki.warframe.com/w/Loid_(Original)" }],
    ["Archimedean Yonta", { names: ["Voruna Blueprint", "Sarofang Blueprint", "Sarofang Blade", "Sarofang Handle",
        "Perigale Blueprint", "Perigale Barrel", "Perigale Receiver", "Perigale Stock"],
        path: /\/Types\/Recipes\/(WarframeRecipes|Weapons)\//, source: "https://wiki.warframe.com/w/Archimedean_Yonta" }],
    ["Flare Varleon", { names: ["Temple Blueprint", "Riot-848 Blueprint"],
        path: /\/Types\/Recipes\/(WarframeRecipes|Weapons)\//, source: "https://wiki.warframe.com/w/Flare" }],
    ["Minerva Hendricks", { names: ["EFV-8 Mars Blueprint", "EFV-8 Mars Stock", "EFV-8 Mars Receiver", "EFV-8 Mars Barrel",
        "EFV-5 Jupiter Blueprint", "EFV-5 Jupiter Barrel", "EFV-5 Jupiter Receiver", "EFV-5 Jupiter Stock",
        "Purgator 1 Blueprint", "Purgator 1 Barrel", "Purgator 1 Receiver", "Purgator 1 Stock",
        "Dual Viciss Blueprint", "Dual Viciss Blade", "Dual Viciss Hilt"],
        path: /\/Types\/Recipes\/Weapons\//, source: "https://wiki.warframe.com/w/Minerva" }],
    ["Grandmother", { names: ["Seriglass Shard", "Deimos Vault Scene", "Deimos Breakthrough Scene", "Deimos Catacombs Scene",
        "Deimos Downfall Scene", "Deimos Underground Scene", "Deimos Tunnels Scene"],
        path: /\/(SeriglassShard|PhotoboothTileDeimos[^/]*)$/, source: "https://wiki.warframe.com/w/Grandmother" }],
    ["Nightcap", { names: ["Dull Button", "Ironwood", "Thorn Tooth", "Devil's Cap", "Blister Stalk", "Winter Spear",
        "Thunder-Button", "Muck Bonnet", "Borica", "Spring Popper", "Reeking Puffball", "Ferrofungus", "Gamma Berry",
        "Violet's Bane", "Nonono", "Vomval Trumpet", "Arbucep Blueprint", "Nokko Blueprint", "Archgun Arcane Adapter",
        "Primary Blight", "Conjunction Voltage", "Ayatan Chattraka Sculpture", "Deepmines Scene", "Deepmines Caves Scene",
        "Deepmines Forward Base Scene", "Deepmines Lab Scene", "Deepmines Nutrient Plant Scene"],
        path: /\/(MushroomJournal|CosmeticEnhancers|WarframeRecipes|Weapons|MiscItems|PhotoBooth|ShipDecos)\//,
        source: "https://wiki.warframe.com/w/Nightcap" }],
    ["Nightwave", { names: ["Nora Stencil", "Saturn Six Scene", "Biotic Rounds", "Bursting Mass", "Critical Mutation",
        "Critical Precision", "Sentient Barrage", "Sentient Surge", "Wild Frenzy"],
        path: /\/(NoraWallpaper|PhotoboothTileWolfSixPrison)$|\/Upgrades\/Mods\//,
        source: "https://wiki.warframe.com/w/Nightwave/Offerings" }],
    ["Kahl's Garrison", { names: ["Slaytra Blueprint", "Styanax Blueprint", "Afentis Blueprint", "Archon Stretch",
        "Archon Vitality", "Archon Flow", "Veilbreak Forest Scene", "Veilbreak Murex Scene", "Veilbreak Factory Scene"],
        path: /\/Types\/Recipes\/|\/Upgrades\/Mods\/|\/PhotoboothTile/,
        source: "https://wiki.warframe.com/w/Kahl%27s_Garrison" }],
    ["Kaya Velasco", { names: ["Arcane Hot Shot"], path: /\/CosmeticEnhancers\//,
        source: "https://wiki.warframe.com/w/Arcane_Hot_Shot" }],
    ["Catulast", { names: ["Arcane Excision", "Arcane Glacier", "Arcane Rapport", "Primary Darkshot"],
        path: /\/CosmeticEnhancers\//, source: "https://wiki.warframe.com/w/Catulast" }],
]);
function reviewedCatalogIdentity(vendor: string, name: string): { id: string; source: string } | undefined {
    const table = reviewedCatalogTables.get(vendor);
    const nightwave = vendor === "Nightwave" && /(?: Helmet|Ceramic Dagger|Dark Dagger|Dark Sword|Glaive|Heat Dagger|Heat Sword|Jaw Sword|Pangolin Sword|Plasma Sword) Blueprint$/.test(name);
    if (!nightwave && !table?.names.includes(name)) return undefined;
    const candidates = new Map<string, string>();
    for (const id of FULL_CATALOG.nameIndex[normalize(name)] ?? []) {
        const path = FULL_CATALOG.recordsById[id].path;
        if (!(id.startsWith("items:") || id.startsWith("mods:")) || !(nightwave ? Boolean(recipes[path]) : table!.path.test(path))) continue;
        if (!candidates.has(path) || id.startsWith("mods:")) candidates.set(path, id);
    }
    return candidates.size === 1 ? { id: [...candidates.values()][0], source: nightwave
        ? "https://wiki.warframe.com/w/Nightwave/Offerings" : table!.source } : undefined;
}
type SourceMod = { uniqueName: string; drops?: Array<{ location: string; type: string }> };
const mods = JSON.parse(readFileSync("external/warframe-items/raw/Mods.json", "utf8")) as SourceMod[];
const sourceMatches = new Map<string, Set<string>>();
const normalize = (value: string) => value.trim().toLowerCase();
const frames = JSON.parse(readFileSync("external/warframe-items/raw/Warframes.json", "utf8")) as Array<{
    name: string; uniqueName: string; components?: Array<{ uniqueName: string }>
}>;
const components = JSON.parse(readFileSync("external/warframe-items/raw/Components.json", "utf8")) as
    Array<{ uniqueName: string; name: string; parentUniqueNames?: string[] }>;
const componentsByPath = new Map(components.map(component => [component.uniqueName, component]));
const framePrefixes = new Map(frames.filter(frame => /^\/Lotus\/Powersuits\/[^/]+\//.test(frame.uniqueName))
    .map(frame => [normalize(frame.name), frame.uniqueName.match(/^\/Lotus\/Powersuits\/[^/]+\//)![0]]));
// Wiki acquisition tables distinguish the syndicate's reusable 10x blueprint
// from the Dojo's 100x blueprint. Match the exported Lotus path within the
// same syndicate before selecting an otherwise ambiguous catalog name.
const restoreNames = new Set(["ammo", "energy", "health", "shield"].map(
    kind => normalize(`Squad ${kind} Restore (Large) Blueprint`)));
const exportSyndicates = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportSyndicates.json", "utf8")) as
    Record<string, { favours?: Array<{ storeItem: string }> }>;
const exportPaths = new Map<string, Set<string>>();
for (const [tag, definition] of Object.entries(exportSyndicates)) {
    const syndicate = resolveProfileSyndicate(tag);
    if (!syndicate) continue;
    const paths = exportPaths.get(syndicate.id) ?? new Set<string>();
    for (const favour of definition.favours ?? []) paths.add(favour.storeItem.replace(/^\/Lotus\/StoreItems\//, "/Lotus/"));
    exportPaths.set(syndicate.id, paths);
}
for (const mod of mods) {
    const id = "mods:" + mod.uniqueName;
    if (!FULL_CATALOG.recordsById[id as keyof typeof FULL_CATALOG.recordsById]) continue;
    for (const drop of mod.drops ?? []) {
        // WFCD sometimes names the vendor in parentheses after the syndicate.
        // Keep that qualifier so two vendors cannot lend each other evidence.
        const location = drop.location.split(",")[0].trim();
        const qualified = /^(.*?)\s+\(([^)]+)\)$/.exec(location);
        const syndicate = normalize(qualified?.[1] ?? location);
        const vendor = normalize(qualified?.[2] ?? "");
        const key = syndicate + "::" + vendor + "::" + normalize(drop.type);
        const ids = sourceMatches.get(key) ?? new Set<string>();
        ids.add(id);
        sourceMatches.set(key, ids);
    }
}
const sourceEvidence: Record<string, string> = {};
const inventoryPaths = new Set<string>();
const blueprintLabels: Record<string, string> = {};
const recipeItems: Record<string, { name: string; category: string; uniqueName: string; resultType: string }> = {};
type Recipe = { resultType: string; num: number };
const recipes = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json", "utf8")) as Record<string, Recipe>;
const recipesByResult = new Map<string, Array<{ path: string; quantity: number }>>();
for (const [path, recipe] of Object.entries(recipes)) {
    if (!recipe.resultType || !Number.isSafeInteger(recipe.num)) continue;
    const entries = recipesByResult.get(recipe.resultType) ?? [];
    entries.push({ path, quantity: recipe.num });
    recipesByResult.set(recipe.resultType, entries);
}
// The linked vendor listings explicitly sell these blueprint types. The export
// links the purchased recipe to its output, including the output quantity.
const reviewedBlueprintTables = new Map([
    ["Ostron", "https://wiki.warframe.com/w/Ostron"],
    ["The Business", "https://wiki.warframe.com/w/The_Business"],
    ["The Quills", "https://wiki.warframe.com/w/The_Quills"],
    ["Daughter", "https://wiki.warframe.com/w/Daughter"],
    ["Smokefinger", "https://wiki.warframe.com/w/Smokefinger"],
    ["Otak", "https://wiki.warframe.com/w/Otak"],
    ["Ostron", "https://wiki.warframe.com/w/Old_Man_Suumbaat"],
    ["Vox Solaris", "https://wiki.warframe.com/w/Vox_Solaris_(Syndicate)"],
    ["Nightcap", "https://wiki.warframe.com/w/Nightcap"],
]);
// Vendor listings identify the component blueprints. The WFCD frame recipe
// relationship supplies their exact inventory paths, including internal names.
const reviewedFrameTables = new Map<string, { frames: string[]; source: string }>([
    ["Takkatamma", { frames: ["Brysko"], source: "https://www.warframe.com/en/patch-notes/pc/45-0-0" }],
    ["Father", { frames: ["Lavos"], source: "https://wiki.warframe.com/w/Lavos" }],
    ["Loid", { frames: ["Dante"], source: "https://wiki.warframe.com/w/Loid_(Original)" }],
    ["Vox Solaris", { frames: ["Baruuk"], source: "https://wiki.warframe.com/w/Vox_Solaris_(Syndicate)" }],
    ["Loid", { frames: ["Dante"], source: "https://wiki.warframe.com/w/Loid_(Original)" }],
    ["Bird 3", { frames: ["Qorvex"], source: "https://wiki.warframe.com/w/Cavia" }],
    ["Archimedean Yonta", { frames: ["Voruna"], source: "https://wiki.warframe.com/w/Archimedean_Yonta" }],
    ["Amir Beckett", { frames: ["Cyte-09"], source: "https://wiki.warframe.com/w/Amir_Beckett" }],
    ["Flare Varleon", { frames: ["Temple"], source: "https://wiki.warframe.com/w/Flare_Varleon" }],
    ["Cephalon Simaris", { frames: ["Limbo", "Chroma", "Mirage", "Inaros", "Titania"], source: "https://wiki.warframe.com/w/Cephalon_Simaris" }],
    ["Kahl's Garrison", { frames: ["Styanax"], source: "https://wiki.warframe.com/w/Styanax" }],
    ["Nightcap", { frames: ["Nokko"], source: "https://wiki.warframe.com/w/Nightcap" }],
    ["Nightwave", { frames: ["Vauban"], source: "https://wiki.warframe.com/w/Nightwave/Offerings" }],
]);
function resolveReviewedFrameComponent(vendor: string, name: string): string | undefined {
    const table = reviewedFrameTables.get(vendor);
    const match = /^(.*) (Chassis|Neuroptics|Systems)(?: Blueprint)?$/.exec(name);
    if (!table || !match || !table.frames.includes(match[1])) return undefined;
    const frame = frames.find(entry => entry.name === match[1]);
    const paths = (frame?.components ?? []).map(entry => entry.uniqueName).filter(path =>
        path.startsWith("/Lotus/Types/Recipes/WarframeRecipes/") &&
        componentsByPath.get(path)?.name === match[2] &&
        componentsByPath.get(path)?.parentUniqueNames?.includes(frame!.uniqueName) &&
        Boolean(FULL_CATALOG.recordsById[("items:" + path) as keyof typeof FULL_CATALOG.recordsById]));
    if (paths.length === 1) return paths[0];
    // Some exported frames reference another frame's component. Require the
    // vendor's exact drop label when the parent relationship is ambiguous.
    const labelled = paths.filter(path => (componentsByPath.get(path) as { drops?: Array<{ type: string; location: string }> })
        .drops?.some(drop => drop.type === name && drop.location.startsWith(vendor + ",")));
    return labelled.length === 1 ? labelled[0] : undefined;
}
function resolveNightwaveCosmetic(name: string): string | undefined {
    const match = /^(.*) Blueprint$/.exec(name);
    if (!match) return undefined;
    const outputs = (FULL_CATALOG.nameIndex[normalize(match[1])] ?? [])
        .filter(id => id.startsWith("items:") && FULL_CATALOG.recordsById[id].path.startsWith("/Lotus/Upgrades/Skins/"))
        .map(id => FULL_CATALOG.recordsById[id].path);
    const paths = outputs.flatMap(output => (recipesByResult.get(output) ?? [])
        .filter(recipe => recipe.quantity === 1 && recipe.path.startsWith("/Lotus/Types/Recipes/"))
        .map(recipe => ({ path: recipe.path, output })));
    if (paths.length !== 1) return undefined;
    recipeItems[paths[0].path] = { name, category: "Blueprints", uniqueName: paths[0].path, resultType: paths[0].output };
    return paths[0].path;
}
const reviewedWeaponTables = new Map([
    ["Operational Supply", "https://wiki.warframe.com/w/Operational_Supply"],
    ["Ventkids", "https://wiki.warframe.com/w/Ventkids"],
    ["Father", "https://wiki.warframe.com/w/Father"],
    ["Loid", "https://wiki.warframe.com/w/Loid_(Original)"],
    ["Amir Beckett", "https://wiki.warframe.com/w/Amir_Beckett"],
    ["Flare Varleon", "https://wiki.warframe.com/w/Flare_Varleon"],
    ["Nightcap", "https://wiki.warframe.com/w/Nightcap"],
]);
// These listings identify direct cosmetic or decoration purchases. Require one
// exact catalog path in the relevant item families before enabling inventory.
const reviewedDirectTables = new Map([
    ["Grandmother", "https://wiki.warframe.com/w/Entrati"],
    ["Archimedean Yonta", "https://wiki.warframe.com/w/Archimedean_Yonta"],
    ["Cavalero", "https://wiki.warframe.com/w/Cavalero"],
    ["Flare Varleon", "https://wiki.warframe.com/w/Flare_Varleon"],
    ["Velimir Volkov II", "https://wiki.warframe.com/w/Velimir_Volkov_II"],
    ["Kahl's Garrison", "https://wiki.warframe.com/w/Kahl%27s_Garrison"],
    ["Operational Supply", "https://wiki.warframe.com/w/Operational_Supply"],
    ["Nightwave", "https://wiki.warframe.com/w/Nightwave/Offerings"],
    ["Nightcap", "https://wiki.warframe.com/w/Nightcap"],
]);
const reviewedRecipePaths = new Map<string, { path: string; source: string }>([
    ["The Quills::Mote Amp Blueprint", {
        path: "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint",
        source: "https://wiki.warframe.com/w/Mote_Amp"
    }],
    ...[["Sun & Moon", "DuviriDualSwords"], ["Syam", "DaxDuviriKatana"], ["Sampotes", "DaxDuviriHammer"],
        ["Edun", "DaxDuviriPolearm"], ["Azothane", "DaxDuviriTwoHandedKatana"]].map(([name, path]) =>
        [`Cephalon Simaris::${name} Blueprint`, {
            path: `/Lotus/Types/Recipes/Weapons/${path}Blueprint`,
            source: "https://www.warframe.com/en/patch-notes/pc/33-0-4"
        }] as const),
    ["Ostron::Boot Trophy Blueprint", {
        path: "/Lotus/Types/Items/Fish/Eidolon/TrophyBlueprints/BothRareBootTrophyBlueprint",
        source: "https://wiki.warframe.com/w/Ostron"
    }],
    ["The Business::Crewman's Boot Trophy Blueprint", {
        path: "/Lotus/Types/Items/Fish/Solaris/TrophyBlueprints/CrewmanBootTrophyBlueprint",
        source: "https://wiki.warframe.com/w/The_Business"
    }],
    ["Otak::Stellated Necrathene X10 Blueprint", {
        path: "/Lotus/Types/Recipes/DeimosRecipes/Prospecting/DeimosRareGemACutBlueprint",
        source: "https://wiki.warframe.com/w/Otak"
    }],
    ...["Vent Pobber Ventikid", "Kubrodon Ventikid"].flatMap((label, index) =>
        [["Pauldrons", "Arms"], ["Cuirass", "Body"], ["Mask", "Head"], ["Apparel", "Hip"], ["Greaves", "Legs"]].map(([slot, suffix]) =>
            [`Ventkids::${label} ${slot} Blueprint`, {
                path: `/Lotus/Types/Recipes/OperatorArmour/Solaris/Suit${index === 0 ? "N" : "O"}${suffix}Blueprint`,
                source: index === 0 ? "https://wiki.warframe.com/w/Vent_Pobber_Operator_Bundle" : "https://wiki.warframe.com/w/Kubrodon_Operator_Bundle",
            }] as const)),
    ["Father::Keratinos Blade Blueprint", { path: "/Lotus/Types/Recipes/Weapons/WeaponParts/InfTransformClawsWeaponBladeBlueprint", source: "https://wiki.warframe.com/w/Keratinos" }],
    ["Father::Keratinos Gauntlet Blueprint", { path: "/Lotus/Types/Recipes/Weapons/WeaponParts/InfTransformClawsWeaponGloveBlueprint", source: "https://wiki.warframe.com/w/Keratinos" }],
    ["Operational Supply::Ghoulsaw Engine Blueprint", { path: "/Lotus/Types/Recipes/Weapons/WeaponParts/GrnGhoulSawEngineBlueprint", source: "https://wiki.warframe.com/w/Operational_Supply" }],
    ["Nightwave::Wolf Hood blueprint", { path: "/Lotus/Types/Recipes/OperatorArmour/Hood/RealOperatorWolfHoodBlueprint", source: "https://wiki.warframe.com/w/Nightwave/Offerings" }],
    ...[["Landing Craft", ""], ["Avionics", "Avionics"], ["Engines", "Engines"], ["Fuselage", "Fuselage"]].map(([label, suffix]) =>
        [`Nightwave::Nightwave ${label} Blueprint`, {
            path: `/Lotus/Types/Recipes/LandingCraftRecipes/NightwaveShip/NoraShip${suffix}Blueprint`,
            source: "https://wiki.warframe.com/w/Nightwave/Offerings",
        }] as const),
]);
function resolveReviewedWeaponPart(vendor: string, name: string): string | undefined {
    if (!reviewedWeaponTables.has(vendor)) return undefined;
    const match = /^(.* (?:Barrel|Receiver|Stock|Handle|Blade|Chassis|Grip|Engine|Glove|Gauntlet|Guard|String)) Blueprint$/.exec(name);
    if (!match) return undefined;
    const outputs = (FULL_CATALOG.nameIndex[normalize(match[1])] ?? [])
        .filter(id => id.startsWith("items:"))
        .map(id => FULL_CATALOG.recordsById[id].path);
    const paths = outputs.flatMap(output => (recipesByResult.get(output) ?? [])
        .filter(recipe => recipe.quantity === 1 && recipe.path.startsWith("/Lotus/Types/Recipes/Weapons/"))
        .map(recipe => ({ path: recipe.path, output })));
    if (paths.length !== 1) return undefined;
    recipeItems[paths[0].path] = { name, category: "Blueprints", uniqueName: paths[0].path, resultType: paths[0].output };
    return paths[0].path;
}
// Explicit aliases verified against the linked acquisition and rename pages.
// Paths are checked against the catalog before any alias is emitted.
const reviewedAliases: Array<{ vendor: string; name: string; id: string; source: string }> = [
    { vendor: "Nightwave", name: "Daybreak", id: "items:/Lotus/Types/Items/Emotes/DaybreakEmote", source: "https://wiki.warframe.com/w/Nightwave/Offerings" },
    ...["Gamma", "Transmission"].map(name => ({ vendor: "Nightwave", name,
        id: `items:/Lotus/Types/StoreItems/SuitCustomizations/ColourPicker${name}ItemA`, source: "https://wiki.warframe.com/w/Nightwave/Offerings" })),
    ...[
        ["Steel Meridian", "Roller", "RollerBall"],
        ["Arbiters of Hexis", "Corrupted Lancer", "CorruptedLancerBall"],
        ["Cephalon Suda", "Shield Osprey", "ShieldDroneBall"],
        ["The Perrin Sequence", "Moa", "MoaBall"],
        ["Red Veil", "Charger", "ChargerBall"],
        ["New Loka", "Ancient Healer", "AncientHealerBall"],
    ].map(([vendor, label, path]) => ({ vendor, name: `5x ${label} Specter`,
        id: `items:/Lotus/Types/Restoratives/Consumable/${path}`, source: "https://wiki.warframe.com/w/Syndicate" })),
    ...["Cephalon Suda", "The Perrin Sequence"].map(vendor => ({ vendor, name: "Repelling Bastille (Vauban)",
        id: "mods:/Lotus/Powersuits/Trapper/LevTrapAugmentCard", source: "https://wiki.warframe.com/w/Enduring_Bastille" })),
    { vendor: "Father", name: "Bhisaj-Bal (Paris Prime)", id: "mods:/Lotus/Upgrades/Mods/Rifle/Event/ParisHealOnStatusMod", source: "https://wiki.warframe.com/w/Bhisaj-Bal" },
    { vendor: "Father", name: "Zazvat-Kar (Akstiletto Prime)", id: "mods:/Lotus/Upgrades/Mods/Pistol/Event/AkstilettoEfficiencyWhileAirborneMod", source: "https://wiki.warframe.com/w/Zazvat-Kar" },
    { vendor: "The Business", name: "AstralBond (companion)", id: "mods:/Lotus/Types/Sentinels/SentinelPrecepts/VoidBond/VoidVinculum", source: "https://wiki.warframe.com/w/Astral_Bond" },
    { vendor: "Cephalon Simaris", name: "Synthesis Scanner x 25", id: "items:/Lotus/Types/Restoratives/Consumable/LibraryScanner", source: "https://wiki.warframe.com/w/Cephalon_Simaris" },
    { vendor: "Cephalon Simaris", name: "Companion Weapon Riven Mod", id: "rivens:/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod", source: "https://www.warframe.com/en/patch-notes/pc/25-7-0" },
    { vendor: "Cephalon Simaris", name: "Kinetic Siphon Trap x 10", id: "items:/Lotus/Types/Restoratives/Consumable/HunterTool", source: "https://wiki.warframe.com/w/Cephalon_Simaris" },
    ...["Catalyst", "Reactor"].map(kind => ({ vendor: "Nightwave", name: `Orokin ${kind} (built)`,
        id: `items:/Lotus/Types/Items/MiscItems/Orokin${kind}`, source: "https://wiki.warframe.com/w/Nightwave/Offerings" })),
];
function resolveReviewedBlueprint(vendor: string, name: string): string | undefined {
    if (!reviewedBlueprintTables.has(vendor)) return undefined;
    const match = /^(.*?)(?: x(\d+))? Blueprint$/i.exec(name);
    if (!match) return undefined;
    const quantity = match[2] ? Number(match[2]) : 1;
    const productPaths = (FULL_CATALOG.nameIndex[normalize(match[1])] ?? [])
        .filter(id => id.startsWith("items:"))
        .map(id => FULL_CATALOG.recordsById[id].path);
    const candidates = productPaths.flatMap(product => (recipesByResult.get(product) ?? [])
        .filter(recipe => {
            if (recipe.quantity !== quantity) return false;
            if (name.includes("Trophy Blueprint")) return recipe.path.includes("/TrophyBlueprints/") && product.includes("/ShipDecos/");
            if (vendor === "The Quills" || vendor === "Vox Solaris") return recipe.path.includes("/OperatorArmour/") && product.includes("/Skins/Operator/");
            if (vendor === "Nightcap" && name === "Vapor Specter x10 Blueprint") {
                return recipe.path === "/Lotus/Types/Recipes/Components/BronzeSpectreBlueprint";
            }
            return Boolean(match[2]) && recipe.path.includes("/Prospecting/");
        }).map(recipe => ({ path: recipe.path, output: product })));
    const unique = [...new Map(candidates.map(recipe => [recipe.path, recipe])).values()];
    if (unique.length !== 1) return undefined;
    recipeItems[unique[0].path] = { name, category: "Blueprints", uniqueName: unique[0].path, resultType: unique[0].output };
    return unique[0].path;
}
// These vendor tables were checked during the Tau catalog research.
const reviewedTauTables = new Map([
    ["Garvon", "https://wiki.warframe.com/w/Garvon"],
    ["Takkatamma", "https://wiki.warframe.com/w/Takkatamma"],
    ["Vyathan", "https://wiki.warframe.com/w/Vyathan"],
    ["Helamek", "https://wiki.warframe.com/w/Helamek"],
    ["Natahgasa", "https://wiki.warframe.com/w/Natahgasa"],
    ["Chief Neressh", "https://wiki.warframe.com/w/Chief_Neressh"],
    ["Catulast", "https://wiki.warframe.com/w/Catulast"],
]);
let unresolved = 0;
for (const syndicate of SYNDICATE_VENDOR_CATALOG) {
    const vendors = syndicate.vendors?.length ? syndicate.vendors : [{ id: "main", name: syndicate.name, offerings: syndicate.offerings ?? [] }];
    for (const vendor of vendors) for (const offering of vendor.offerings) {
        const key = `${syndicate.id}::${vendor.id}::${offering.name}`;
        const sourcePrefix = normalize(syndicate.name) + "::";
        const sourceSuffix = "::" + normalize(offering.name);
        const candidates = new Set([
            ...sourceMatches.get(sourcePrefix + normalize(vendor.name) + sourceSuffix) ?? [],
            ...sourceMatches.get(sourcePrefix + sourceSuffix) ?? [],
        ]);
        // Some catalog labels include the Warframe in parentheses. Resolve it
        // through the exported frame path, including internal names like Dragon.
        const qualifiedFrame = /^(.*?) \(([^)]+)\)$/.exec(offering.name);
        const framePrefix = qualifiedFrame && framePrefixes.get(normalize(qualifiedFrame[2]));
        const sourceCandidates = [...candidates].filter(id => !framePrefix || FULL_CATALOG.recordsById[id].path.startsWith(framePrefix));
        const sourceId = sourceCandidates.length === 1 ? sourceCandidates[0] : undefined;
        const isRestore = restoreNames.has(normalize(offering.name));
        // The Hex table explicitly identifies these as Somachord purchases.
        // Simaris sells the Health Conversion mod. Require the corresponding
        // exported vendor path in both cases.
        const isSong = syndicate.name === "The Hex" && offering.notes?.startsWith("Somachord");
        const isHealthConversion = syndicate.name === "Cephalon Simaris" && offering.name === "Health Conversion";
        const exportedByPath = new Map<string, string>();
        const identityName = framePrefix && qualifiedFrame ? qualifiedFrame[1] : offering.name;
        for (const id of FULL_CATALOG.nameIndex[normalize(identityName)] ?? []) {
            if (!id.startsWith("items:") && !id.startsWith("mods:")) continue;
            const path = FULL_CATALOG.recordsById[id].path;
            if (framePrefix && (!id.startsWith("mods:") || !path.startsWith(framePrefix))) continue;
            if (!exportPaths.get(syndicate.id)?.has(path)) continue;
            if (!exportedByPath.has(path) || id.startsWith("mods:")) exportedByPath.set(path, id);
        }
        const exportId = exportedByPath.size === 1 ? [...exportedByPath.values()][0] : undefined;
        if (exportId?.startsWith("items:")) inventoryPaths.add(FULL_CATALOG.recordsById[exportId].path);
        const wikiTable = reviewedTauTables.get(vendor.name);
        const wikiCandidates = (FULL_CATALOG.nameIndex[normalize(offering.name)] ?? [])
            .filter(id => id.startsWith("items:") || id.startsWith("mods:"));
        const wikiId = wikiTable && offering.sourceUrl === wikiTable &&
            new Set(wikiCandidates.map(id => FULL_CATALOG.recordsById[id].path)).size === 1
            ? wikiCandidates.find(id => id.startsWith("mods:")) ?? wikiCandidates.find(id => id.startsWith("items:")) : undefined;
        if (wikiId?.startsWith("items:")) inventoryPaths.add(FULL_CATALOG.recordsById[wikiId].path);
        const blueprintVendor = syndicate.name === "Ostron" ? "Ostron" : vendor.name;
        const simarisComponents = vendor.name === "Cephalon Simaris" && /^Odonata (Harness|Systems|Wings) Blueprint$/.test(offering.name)
            ? components.filter(component => (component as typeof component & { drops?: Array<{ location: string; type: string }> }).drops?.some(
                drop => drop.type === offering.name && drop.location.startsWith("Cephalon Simaris,")))
            : [];
        const frameComponentPath = resolveReviewedFrameComponent(vendor.name, offering.name) ??
            (simarisComponents.length === 1 ? simarisComponents[0].uniqueName : undefined);
        const cosmeticPath = syndicate.name === "Nightwave" ? resolveNightwaveCosmetic(offering.name) : undefined;
        const weaponPartPath = resolveReviewedWeaponPart(vendor.name, offering.name);
        const blueprintPath = frameComponentPath ?? cosmeticPath ?? weaponPartPath ?? resolveReviewedBlueprint(blueprintVendor, offering.name);
        const blueprintId = blueprintPath ? "items:" + blueprintPath : undefined;
        // Catulast lists individual relics. Resolve the unrefined projection
        // explicitly so refined copies remain separate inventory identities.
        const relicMatch = vendor.name === "Catulast" && /^(Lith|Meso|Neo|Axi) ([A-Z]\d+) Relic$/.exec(offering.name);
        const relicCandidates = relicMatch ? (FULL_CATALOG.nameIndex[normalize(`${relicMatch[1]} ${relicMatch[2]} Intact`)] ?? [])
            .filter(id => id.startsWith("items:") && FULL_CATALOG.recordsById[id].path.startsWith("/Lotus/Types/Game/Projections/")) : [];
        const relicId = relicCandidates.length === 1 ? relicCandidates[0] : undefined;
        if (relicId) inventoryPaths.add(FULL_CATALOG.recordsById[relicId].path);
        const directTable = reviewedDirectTables.get(vendor.name);
        const directCandidates = directTable && !/\bblueprint$/i.test(offering.name)
            ? (FULL_CATALOG.nameIndex[normalize(offering.name)] ?? []).filter(id => id.startsWith("items:") &&
                /\/(ShipDecos|Skins|AvatarImages|Emotes)\//.test(FULL_CATALOG.recordsById[id].path)) : [];
        const directId = directCandidates.length === 1 ? directCandidates[0] : undefined;
        if (directId) inventoryPaths.add(FULL_CATALOG.recordsById[directId].path);
        const reviewedRecipe = reviewedRecipePaths.get(`${vendor.name}::${offering.name}`);
        const recipe = reviewedRecipe ? recipes[reviewedRecipe.path] : undefined;
        if (reviewedRecipe && !recipe) throw new Error(`Missing reviewed recipe: ${reviewedRecipe.path}`);
        if (reviewedRecipe && recipe) {
            recipeItems[reviewedRecipe.path] = { name: offering.name, category: "Blueprints", uniqueName: reviewedRecipe.path, resultType: recipe.resultType };
            blueprintLabels[reviewedRecipe.path] = offering.name;
            inventoryPaths.add(reviewedRecipe.path);
        }
        const reviewedRecipeId = reviewedRecipe ? "items:" + reviewedRecipe.path : undefined;
        const reviewedWiki = reviewedWikiIdentities[key];
        const reviewedCatalog = reviewedCatalogIdentity(vendor.name, offering.name);
        if (reviewedWiki && !FULL_CATALOG.recordsById[reviewedWiki.id as keyof typeof FULL_CATALOG.recordsById])
            throw new Error(`Missing reviewed wiki identity: ${key}`);
        if (reviewedWiki?.id.startsWith("items:")) inventoryPaths.add(FULL_CATALOG.recordsById[reviewedWiki.id as keyof typeof FULL_CATALOG.recordsById].path);
        const resourceBundle = /^(?:Vosfor Cache(?: \(200x?\))?|5 Nitain Extract|[\d,]+ Kuva|\d+ Aya bundle|Kuva(?: \([\d,]+\))?)$/i.test(offering.name)
            ? offering.name.startsWith("Vosfor") ? ["DistillPoints", "Vosfor"]
                : offering.name.includes("Nitain") ? ["Alertium", "Nitain_Extract"]
                    : offering.name.includes("Kuva") ? ["Kuva", "Kuva"] : ["SchismKey", "Aya"]
            : undefined;
        const resourceId = resourceBundle ? "items:/Lotus/Types/Items/MiscItems/" + resourceBundle[0] : undefined;
        if (resourceId && !FULL_CATALOG.recordsById[resourceId as keyof typeof FULL_CATALOG.recordsById]) throw new Error(`Missing resource: ${resourceId}`);
        if (resourceId) inventoryPaths.add(FULL_CATALOG.recordsById[resourceId as keyof typeof FULL_CATALOG.recordsById].path);
        const alias = reviewedAliases.find(row => row.vendor === vendor.name && row.name === offering.name);
        if (alias && !FULL_CATALOG.recordsById[alias.id as keyof typeof FULL_CATALOG.recordsById]) {
            throw new Error(`Missing reviewed alias identity: ${alias.id}`);
        }
        if (alias?.id.startsWith("items:")) inventoryPaths.add(FULL_CATALOG.recordsById[alias.id as keyof typeof FULL_CATALOG.recordsById].path);
        if (blueprintPath) {
            inventoryPaths.add(blueprintPath);
            if (!frameComponentPath) blueprintLabels[blueprintPath] = offering.name;
        }
        const id = offering.catalogId && FULL_CATALOG.recordsById[offering.catalogId as keyof typeof FULL_CATALOG.recordsById]
            ? offering.catalogId : alias?.id ?? reviewedRecipeId ?? resourceId ?? exportId ?? sourceId ?? wikiId ?? blueprintId ?? relicId ?? directId ?? reviewedWiki?.id ?? reviewedCatalog?.id;
        if (id) {
            matches[key] = id;
            if (id === alias?.id) sourceEvidence[key] = `Verified alias · ${alias.source}`;
            else if (id === reviewedRecipeId) sourceEvidence[key] = `Reviewed vendor listing and exported recipe path · ${reviewedRecipe?.source} · ExportRecipes.json`;
            else if (id === resourceId) sourceEvidence[key] = `Verified alias · https://wiki.warframe.com/w/${resourceBundle?.[1]} · exact resource path`;
            else if (id === exportId) sourceEvidence[key] = isRestore
                ? "Public syndicate export Lotus path and Wiki 10x blueprint acquisition table"
                : isSong ? "Public syndicate export song path and Wiki Somachord acquisition table"
                    : isHealthConversion ? "Public syndicate export mod path and Wiki Simaris acquisition table"
                        : "Public syndicate export Lotus path and exact catalog identity";
            else if (id === sourceId) sourceEvidence[key] = "WFCD mod drop type and syndicate location";
            else if (id === wikiId) sourceEvidence[key] = `Reviewed Tau vendor table and unique exact catalog path · ${wikiTable}`;
            else if (id === blueprintId && simarisComponents.length === 1) sourceEvidence[key] = "WFCD component path and Simaris quest listing · https://wiki.warframe.com/w/Cephalon_Simaris";
            else if (id === blueprintId && frameComponentPath) sourceEvidence[key] = `Vendor listing and WFCD frame component path · ${reviewedFrameTables.get(vendor.name)?.source}`;
            else if (id === blueprintId && cosmeticPath) sourceEvidence[key] = "Nightwave listing and public recipe result path · https://wiki.warframe.com/w/Nightwave/Offerings · ExportRecipes.json";
            else if (id === blueprintId && weaponPartPath) sourceEvidence[key] = `Vendor listing and public weapon recipe result path · ${reviewedWeaponTables.get(vendor.name)} · ExportRecipes.json`;
            else if (id === relicId) sourceEvidence[key] = "Catulast listing and WFCD intact relic projection path · https://wiki.warframe.com/w/Catulast";
            else if (id === directId) sourceEvidence[key] = `Reviewed vendor listing and unique exact catalog cosmetic or decoration path · ${directTable}`;
            else if (id === reviewedWiki?.id) sourceEvidence[key] = `Verified Wiki vendor source and catalog identity · ${reviewedWiki.source}`;
            else if (id === reviewedCatalog?.id) sourceEvidence[key] = `Reviewed vendor listing and exact catalog path · ${reviewedCatalog.source}`;
            else if (id === blueprintId) sourceEvidence[key] = `Vendor listing and public recipe result path · ${reviewedBlueprintTables.get(blueprintVendor)} · ExportRecipes.json`;
            else if (id === offering.catalogId) sourceEvidence[key] = "Explicit catalog identity";
        }
        else unresolved++;
    }
}
const sorted = Object.fromEntries(Object.entries(matches).sort(([a], [b]) => a.localeCompare(b, "en")));
writeFileSync("src/data/_generated/syndicate-offering-identities.auto.json", JSON.stringify(sorted, null, 2) + "\n");
writeFileSync("src/data/_generated/syndicate-offering-identity-evidence.auto.json", JSON.stringify(sourceEvidence, null, 2) + "\n");
writeFileSync("src/data/_generated/syndicate-inventory-paths.auto.json", JSON.stringify([...inventoryPaths].sort(), null, 2) + "\n");
writeFileSync("src/data/_generated/syndicate-blueprint-labels.auto.json", JSON.stringify(Object.fromEntries(
    Object.entries(blueprintLabels).sort(([a], [b]) => a.localeCompare(b, "en"))
), null, 2) + "\n");
writeFileSync("src/data/_generated/syndicate-recipe-items.auto.json", JSON.stringify(Object.fromEntries(
    Object.entries(recipeItems).sort(([a], [b]) => a.localeCompare(b, "en"))
), null, 2) + "\n");
console.log(`Resolved ${Object.keys(sorted).length} offering identities; ${unresolved} lack inventory identities. See the ownership audit for their classifications.`);
