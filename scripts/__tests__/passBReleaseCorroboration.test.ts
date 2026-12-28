import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sha256SourceText } from "../lib/sourceTextHash";

const normalizeLf = (text: string) => text.replace(/\r\n/g, "\n");
import { beforeAll, describe, expect, it } from "vitest";
import { evaluateCatalogRecordEligibility } from "../../src/domain/catalog/acquisitionEligibility";
import { getNonPlayableRecordInfo, isRecordUnresolvedReleaseHold } from "../../src/domain/catalog/unreleasedCatalogRecords";
import type { ItemAcquisitionDisposition } from "../../src/domain/items/itemAcquisitionDispositions";
import {
    computeReauditReceiptSha256,
    ProviderEvidenceRecordSchema,
    type ProviderEvidenceRecord,
    type ReauditReceiptHashInput,
} from "../lib/acquisitionReauditSchema";
import { exportRecipePath } from "../lib/foundryRecipeExports";
import { loadOnlineAcquisitionCorpus } from "../lib/onlineAcquisitionCorpus";
import { buildRuntimeAcquisitionDispositions } from "../lib/reconcileCatalogAcquisitionCoverage";
import {
    buildPassBReleaseCorroboration,
    loadPassBReleaseCorroboration,
    type PassBReleaseCorroboration,
    type PassBReleaseIdentity,
    type PassBReleaseMatch,
} from "../lib/passBReleaseCorroboration";
import { validateReauditBundle } from "../lib/validateReauditReceipts";

const repo = fileURLToPath(new URL("../../../", exportRecipePath));
const exportFolder = new URL("../../warframe-public-export-plus/raw/", exportRecipePath);
const exportPin = JSON.parse(readFileSync(new URL(".last-sync.json", exportFolder), "utf8")) as {
    sourceCommitSha: string;
    syncedAt: string;
};
const corpus = loadOnlineAcquisitionCorpus(fileURLToPath(new URL("../../../.cache/online-acquisition-corpus", exportRecipePath)));
const stamp = exportPin.syncedAt;
const fingerprint = "a".repeat(64);

function item(path: string, displayName: string): PassBReleaseIdentity {
    const gamePath = `/Lotus/${path}`;
    return { canonicalId: `items:${gamePath}`, gamePath, displayName };
}

function scan(path: string): PassBReleaseIdentity {
    const gamePath = `/Lotus/${path}`;
    return { canonicalId: `scan:${gamePath}`, gamePath, displayName: gamePath };
}

const agent = scan("Types/Enemies/Acolytes/CrawlerMinion");
const avatar = scan("Types/Enemies/Acolytes/CrawlerMinionAvatar");
const secretAgent = scan("Types/Enemies/Corpus/Dropship/CorpusDropshipTurretAgent");
const publicTurret = scan("Types/Enemies/SpaceBattles/Grineer/Turrets/GrineerPursuitTurretAvatar");
const demolisher = scan("Types/Enemies/Corpus/Disruption/Avatars/DisruptionCarrusPilotAvatar");
const demolisherAgent = scan("Types/Enemies/Corpus/Disruption/DisruptionCarrusPilotAgent");
const luaDemolisher = scan("Types/Enemies/Corpus/Disruption/Avatars/LuaDisruptionCarrusPilotAvatar");
const artificerCarabus = scan("Types/Enemies/Grineer/SpecialEvents/ArtificerSuicideDroneAgent");
const resourceObjects = [
    [scan("Objects/SolarisVenus/Natural/Foliage/SvMushroomFruitSheathedDeco"), "Gorgaricus Sac"],
    [scan("Types/Gameplay/Eidolon/Resources/FruitTree"), "Maprico Tree"],
    [scan("Types/Gameplay/Eidolon/Resources/IraditeContainer"), "Iradite Formation"],
    [scan("Types/Gameplay/Venus/Resources/CoolantContainer"), "Thermal Sludge Canister"],
    [scan("Types/Gameplay/Venus/Resources/VenusTreeContainer"), "Tepa Plant"],
] as const;
const secretFish = scan("Objects/Ostron/Wildlife/EelFish");
const lunarPreloads = [
    item("Types/Items/Emotes/LNY2027RamEmote", "Dancing Ram Emote"),
    item("Types/StoreItems/AvatarImages/LNY2027RamGlyph", "Dingwei Glyph"),
    item("Upgrades/Skins/Clan/CNY2027RamEmblem", "Lunar Renewal Ram Emblem"),
    item("Upgrades/Skins/Sigils/WeGameNewYearRamSigil", "Lunar Renewal Ram Sigil"),
];
const twinVipers = item("Types/Recipes/Weapons/TwinVipersWraithBlueprint", "Twin Vipers Wraith Blueprint");
const snipetron = item("Types/Recipes/Weapons/SnipetronVandalBlueprint", "Snipetron Vandal Blueprint");
const goldKavat = item("Types/Items/ShipDecos/WeGame/LuckyKavatGold", "Gold Lucky Kavat");
const lotusPoster = item("Types/Items/ShipDecos/Venus/TNWGlintLotusDisplay", "This Is What You Are");
const tauEmblem = item("Upgrades/Skins/Clan/TauEmblemItem", "Tau Emblem");
const questUnlocks = [
    [item("Types/Keys/LimboQuestKeyBlueprint", "The Limbo Theorem Blueprint"), "The blueprints will be removed", "Update 22", "Update 22"],
    [item("Types/Keys/MirageQuestKeyBlueprint", "Hidden Messages Blueprint"), "Sedna Junction: Hidden Messages Blueprint", "Update 22", "Update 22"],
    [item("Types/Keys/PatientZeroKeyBlueprint", "Patient Zero Blueprint"), "Eris Junction: Patient Zero Blueprint", "Update 22", "Update 22"],
    [item("Types/Keys/GolemQuestKeyBlueprint", "The Jordas Precept Blueprint"), "Removed the Natah and The Jordas Precept quests from Junctions", "Junction", "Specters of the Rail 1"],
] as const;
const distillingPrime = item("Types/Recipes/Drones/AdvancedUcResourceDroneBlueprint", "Distilling Extractor Prime Blueprint");
const specterRegiments = [
    item("Types/Game/SpectreArmies/BronzeSpectreArmy", "Vapor Specter Regiment"),
    item("Types/Game/SpectreArmies/SilverSpectreArmy", "Phase Specter Regiment"),
    item("Types/Game/SpectreArmies/GoldSpectreArmy", "Force Specter Regiment"),
    item("Types/Game/SpectreArmies/PlatinumSpectreArmy", "Cosmic Specter Regiment"),
];
const koumeiFringes = item("Upgrades/Skins/Koumei/KoumeiDeluxeAux", "Koumei Enshoujo Fringes");
const tennogenHonoria = item("Types/Items/Titles/TennoGenTitle", "By Tenno, For Tenno Honoria");
const unclearCosmetics = [
    item("Types/Items/ShipDecos/EntratiLabs/ORKxLabBooksA", "Tome Stack (Horizontal)"),
    item("Types/Items/ShipDecos/CitrinePrimeBobbleHead", "Noggle Statue - Citrine Prime"),
    item("Types/Items/ShipFeatureItems/AlertsFeatureItem", "Alerts Segment"),
    item("Upgrades/Skins/Sigils/AllianceSigilBasic", "Alliance Sigil"),
];
const honoria = item("Types/Items/Titles/CaliburChicksHighScoreTitle", "Supreme Operative Honoria");
const dojoRecipe = item("Weapons/ClanTech/Bio/AcidDartPistolBlueprint", "Acrid Blueprint");
const warframeRecipe = item("Types/Recipes/WarframeRecipes/BansheeBlueprint", "Banshee Blueprint");
const foundryDefault = item("Types/StoreItems/Consumables/LisetAirSupportBlueprint", "Air Support Charges Blueprint");
const researchBatch = item("Types/StoreItems/Consumables/LisetAirSupportHundredBlueprint", "Air Support Charges Blueprint");
const cintaGrip = item("Types/Recipes/Weapons/WeaponParts/DaxDuviriAsymmetricalLongBowGripBlueprint", "Cinta Grip Blueprint");
const parallax = item("Types/Recipes/LandingCraftRecipes/ZarimanShip/ZarimanShipBlueprint", "Parallax Blueprint");
const animationUnlock = item("Upgrades/Skins/DemonFrame/UnlockDemonFrameAgile", "Uriel Agile Animation Set");
const nightwatch = scan("Types/Enemies/Grineer/AIWeek/NightwatchShieldLancer");
const includedEmote = item("Types/Items/Emotes/LegendaryLyonEmote", "Lyon Gemini Emote");
const defaultSkin = item("Upgrades/Skins/DemonFrame/DemonFrameNobleAnims", "Uriel Noble Animation Set");
const helm = item("Types/Recipes/Helmets/StatlessAshAltHelmetBlueprint", "Ash Scorpion Helmet Blueprint");
const conversion = item("Types/Recipes/Helmets/ConversionNinjaHelmetAltBlueprint", "Ash Scorpion Helmet Blueprint");
const oldDragonNikana = item("Types/Recipes/Weapons/LowKatanaBlueprint", "Dragon Nikana Blueprint");
const convertNikana = item("Types/Recipes/Weapons/ConvertKatanaBlueprint", "Dragon Nikana Blueprint");
const wrongWolfHood = item("Types/Recipes/OperatorArmour/Hood/OperatorWolfHoodBlueprint", "Arcane Scorpion Helmet Blueprint");
const foundersSword = item("Upgrades/Skins/Weapons/Swords/SphereSwordSkin", "Envoy's Sphere Longsword Skin");
const mesaHeirloomHelmet = item("Upgrades/Skins/Cowgirl/MesaHeirloomHelmet", "Mesa Heirloom Helmet");
const teshinBust = item("Types/Items/ShipDecos/TeshinBust", "Teshin Statue");
const peelyPix = [
    [item("Upgrades/Stickers/DropSpecialItemChanceOnWeakpointKillSticker", "Argon Combo #2"), "Argon Combo #2", "Sticker11.png"],
    [item("Upgrades/Stickers/NullStarOnWeakpointKillSticker", "Spinnin' Around"), "Spinnin’ Around", "Sticker16.png"],
    [item("Upgrades/Stickers/RemoveStatusesOnHeavyAttackSticker", "Reverse-O"), "Reverse-O", "Sticker03.png"],
    [item("Upgrades/Stickers/StickerEnemyShotgun", "Doktor's Orders"), "Doktor’s Orders", "Sticker02.png"],
] as const;
const zephyrUi = [
    item("Interface/Graphics/CustomUI/Backgrounds/ZephyrDeluxeBackground", "Zephyr Harrier Background"),
    item("Interface/Graphics/CustomUI/Sounds/ZephyrDeluxeSounds", "Zephyr Harrier Sounds"),
    item("Interface/Graphics/CustomUI/ZephyrDeluxeStyle", "Zephyr Harrier Theme"),
];
const fornaxCard = item("Types/Items/ShipDecos/TauFornax/PlayingCardAceBloom", "Ace of Blooms Decoration");
const entratiChair = item("Types/Items/ShipDecos/EntratiLabs/ORKxLabChairA", "Entrati Study Chair");
const dogDaysZura = item("Types/Items/ShipDecos/Events/WFBeastMasterBobbleHead", "Noggle Statue - Dog Days Executioner Zura");
const neewaDrawing = item("Types/Items/ShipDecos/ChildDrawingA", "Neewa's Drawing: The Dark-Eyed Man");
const haulersDebt = item("Types/Items/ShipDecos/TauFornax/NewspaperClue2Poster", "The Haulers' Debt Newspaper Display");
const newspaper = item("Types/Items/ShipDecos/TauFornax/NewspaperSingleA", "The Fornax Informer Newspaper");
const caveArt = item("Types/Items/ShipDecos/NokkoMushroomScrawlPosterC", "Undermind Whispers Cave Art");
const digitalPackDisplay = item("Types/Items/ShipDecos/Tennocon2025Display", "Display - Tennocon 2025");
const pinDisplay = item("Types/Items/ShipDecos/Tennocon2025DigitalItemDisplay", "Tennocon 2025 Pin Display");
const tatters = ["A", "H"].map((slot) => item(`Types/Items/ShipDecos/NarinPoem/NarinPoem${slot}`, "Tethyan Parchment Tatter"));
const shipDrop = item("Types/Items/Ships/GrineerShip", "Skaut");
const vendor = item("Types/Recipes/WarframeRecipes/StyanaxChassisBlueprint", "Styanax Chassis Blueprint");
const vendorSong = item("Types/Items/SongItems/DreadnaughtSongItem", "Dreadnaught");
const adlet = item("Types/Recipes/ZanukaPetParts/ZanukaPetPartBodyABlueprint", "Adlet Core Blueprint");
const newCaradosi = item("Types/Items/PhotoBooth/TauFornax/PhotoboothTileLandmarkCasino", "New Caradosi Scene");
const pontisTower = item("Types/Items/PhotoBooth/JadeShadows/PhotoboothTileJS2Hub", "Pontis Tower Scene");
const peritaManifestation = item("Types/Items/PhotoBooth/TauOldPeace/PhotoboothTileTauOldPeaceObjLiminalBossArena", "Perita Manifestation Scene");
const hawkBishamo = item("Upgrades/Skins/Operator/BodySuits/BodySuitAdultDaxA", "Hawk Bishamo Cuirass");
const templarDrifter = item("Upgrades/Skins/Operator/BodySuits/BodySuitAdultPrimeC", "Templar Prime Suit");
const deathFromAboveTitle = item("Types/Items/Titles/FromOnHighTitle", "Death From Above Honoria");
const deathFromAboveChallenge = {
    canonicalId: "challenge:/Lotus/Types/Challenges/DeathFromAbove", gamePath: "/Lotus/Types/Challenges/DeathFromAbove", displayName: "Death From Above",
};
const mercenary = {
    canonicalId: "challenge:/Lotus/Types/Challenges/Mercenary", gamePath: "/Lotus/Types/Challenges/Mercenary", displayName: "Mercenary",
};
const dedicationToTheCause = {
    canonicalId: "challenge:/Lotus/Types/Challenges/DedicationToTheCause", gamePath: "/Lotus/Types/Challenges/DedicationToTheCause", displayName: "Dedication to the Cause",
};
const omniForma = item("Types/Items/MiscItems/FormaAura", "Omni Forma");
const kineticDecoration = item("Types/Items/ShipDecos/KineticSiphonTrapLiset", "Kinetic Siphon Trap Decoration");
const vitusDecoration = item("Types/Items/ShipDecos/EliteAlertShipDeco", "Vitus Illumina");
const vitusRecipe = item("Types/Recipes/Components/EliteAlertShipDecoBlueprint", "Vitus Illumina Blueprint");
const luminousDye = item("Types/Items/Fish/Eidolon/Boosters/AnglerVisionBlueprint", "Luminous Dye Blueprint");
const pharomaBlueprint = item("Types/Items/Fish/Eidolon/Boosters/SoftTouchBlueprint", "Pharoma Blueprint");
const retiredRailjackResources = [
    [item("Types/Items/RailjackMiscItems/BracoidRailjackItem", "Bracoid"), "Update 27"],
    [item("Types/Items/RailjackMiscItems/CopernicsRailjackItem", "Copernics"), "Update 26.1"],
    [item("Types/Items/RailjackMiscItems/FresnelsRailjackItem", "Fresnels"), "Update 27"],
    [item("Types/Items/RailjackMiscItems/KesslersRailjackItem", "Kesslers"), "Update 27"],
    [item("Types/Items/RailjackMiscItems/PustrelsRailjackItem", "Pustrels"), "Update 26.1"],
    [item("Types/Items/RailjackMiscItems/TrachonsRailjackItem", "Trachons"), "Update 27"],
] as const;
const splintrixAvatar = scan("Types/Enemies/SpaceBattles/Sentient/SentientRamSledAvatar");
const infestedSplintrixAvatar = scan("Types/Enemies/SpaceBattles/Infested/InfestedRamSledAvatar");
const typholystAvatar = scan("Types/Enemies/Sentients/Clotholyst/SentientClotholystAvatar");
const tauTypholystAvatar = scan("Types/Enemies/Sentients/Clotholyst/SentientClotholystTauAvatar");
const narmerMachinistAgent = scan("Types/Enemies/Corpus/Narmer/PNWNarmerCorpusCarrusPilotAgent");
const narmerMachinistAvatar = scan("Types/Enemies/Corpus/Narmer/Avatars/PNWNarmerCorpusCarrusPilotAvatar");
const dethCarabusAgent = scan("Types/Enemies/GrineerChampions/ChampionDrones/GruntDroneAgent");
const dethCarabusAvatar = scan("Types/Enemies/GrineerChampions/ChampionDrones/ChampionDroneBaseAvatar");
const medicalCarabusAgent = scan("Types/Enemies/GrineerChampions/ChampionDrones/HealerDroneAgent");
const medicalCarabusAvatar = scan("Types/Enemies/GrineerChampions/ChampionDrones/ChampionHealerDroneAvatar");
const palladinoAgent = scan("Types/Enemies/TennoReplicants/SyndicateAllies/PalladinoDefenseAgent");
const palladinoAvatar = scan("Types/Enemies/TennoReplicants/SyndicateAllies/PalladinoDefenseAvatar");
const nightwatchEximusScans = [
    scan("Types/Enemies/Grineer/AIWeek/Avatars/JetpackHeavyMarineAvatarLeader"),
    scan("Types/Enemies/Grineer/AIWeek/Avatars/NightWatchShieldLancerAvatarLeader"),
    scan("Types/Enemies/Grineer/AIWeek/Avatars/NightwatchPowerfistAvatarLeader"),
] as const;
const nightwatchRareScan = scan("Types/Enemies/Grineer/AIWeek/Avatars/JetpackHeavyMarineAvatarRare");
const founderTitle = item("Types/Items/Titles/FounderLvl4Title", "Grand Master Founder Honoria");
const hexDate = item("Types/Items/MiscItems/CapturaDates/Hex/PhotoboothTileDateAmirCollapsedUnderground", "Amir's Collapsed Underground Date");
const murkrayBait = item("Types/Recipes/Fishing/FishBaits/BothRareFishBaitABlueprint", "Murkray Bait Blueprint");
const enkausBarrel = item("Types/Recipes/Weapons/WeaponParts/EnkausBarrel", "Enkaus Barrel");
const scrawlRecipe = item("Types/Recipes/WeaponSkins/HoverboardStickerPromoBBlueprint", "Greedy Milk Blueprint");
const nightwatchPowerclaw = scan("Types/Enemies/Grineer/AIWeek/NightwatchPowerfist");
const historicalTumor = scan("Objects/Gameplay/InfestedHiveMode/InfestedTumorObjectiveSpawnedDeco");
const warPrime = item("Weapons/Tenno/Melee/Swords/PrimeWar/PrimeWarWeapon", "War Prime");
const luaMadurai = item("Types/Recipes/Lens/AttackLensLuaBlueprint", "Lua Madurai Lens Blueprint");
const eidolonNaramon = item("Types/Recipes/Lens/TacticLensOstronBlueprint", "Eidolon Naramon Lens Blueprint");
const convertNaramon = item("Types/Recipes/Lens/TacticLensOstronConvertBlueprint", "Eidolon Naramon Lens Blueprint");
const trinketStake = item("Types/TauFornax/Quest/OneMillionChipsItem", "One Million Chips Stake");
const bryskoDefault = item("Upgrades/Skins/Brysko/BryskoAgileAnims", "Brysko Agile Animation Set");
const bryskoUnlock = item("Upgrades/Skins/Brysko/UnlockBryskoAgile", "Brysko Agile Animation Set");
const tennobaumBrysko = item("Types/StoreItems/AvatarImages/AvatarImageTennobaumBryskoGlyph", "Community Tennobaum Brysko Glyph");
const anniversaryEmblem = item("Upgrades/Skins/Clan/Tennogen10YearBadgeItem", "TennoGen Decennial Emblem");
const sigmaShoulder = item("Upgrades/Skins/Armor/RailjackArmor/Tennobaum2026RailjackAArmor", "Sigma Series Solstice Shoulder Plate");
const artShowcase = item("Types/Items/ShipDecos/TennoCon2026CommunityArtShowcaseTrophy", "Tennocon 2026 Community Art Showcase Award");
const ostronBlue = item("Types/Items/ShipDecos/LisetPropOstRugBlue", "Ostron Blau Rug");
const peelyFrame = item("Types/Items/ShipDecos/StickerPictureFrameChromatic", "Display - Chromatic Peely Pix");
const lament = item("Types/Items/Emotes/CryForYouEmote", "Lament");
const catalystDelivery = item("StoreItems/Types/Recipes/Components/OrokinCatalystBlueprint", "Orokin Catalyst Blueprint (Store Delivery Wrapper)");
const nightwaveOrnament = item("Types/Items/ShipDecos/NoraWolfOrnament", "Saturn Six Ornament");
const emissaryCred = item("Types/Items/MiscItems/NoraInfestedCreds", "Emissary Cred");
const appetite = item("Types/Items/InfestedFoundry/HelminthAppetiteCooldownReducer", "Sentient Appetite");
const teacherTone = item("Types/Items/SongItems/TheTeacherSongItem", "The Teacher");
const proteaTone = item("Types/Items/SongItems/ProteaPrimeSongItem", "Protea Prime Theme");
const staleBarrel = item("Types/Recipes/Weapons/WeaponParts/SagekPrimeStockBlueprint", "Sagek Prime Barrel Blueprint");
const laith = item("Weapons/CrewShip/ShrapnelShotgun/ShrapnelShotgun", "Laith");
const coldPix = item("Upgrades/Stickers/WeaponColdDamageSticker", "XL Frosty");
const reviewed = [warPrime, luaMadurai, eidolonNaramon, convertNaramon, trinketStake, bryskoDefault, bryskoUnlock, tennobaumBrysko,
    anniversaryEmblem, nightwaveOrnament, emissaryCred, appetite, teacherTone, proteaTone, staleBarrel, laith, coldPix,
    sigmaShoulder, artShowcase, ostronBlue, peelyFrame, lament, catalystDelivery];
const originalHelmet = item("Types/Recipes/Helmets/BansheeAltHelmetBlueprint", "Arcane Reverb Helmet Blueprint");
const medAmmo = item("Weapons/ClanTech/Chemical/ClanTenTeamAmmoBlueprint", "10x Squad Ammo Restore (Medium) Blueprint");
const medShield = item("Weapons/ClanTech/Energy/ClanTenTeamShieldBlueprint", "10x Squad Shield Restore (Medium) Blueprint");
const murexScenes = [
    ["SentientConTallJunctionOne", "Balcony"], ["SentientConTransitionPlusOne", "Fountain"], ["SentientIntCaveDescent", "Basin"],
    ["SentientIntDescent", "Concourse"], ["SentientIntReverence", "Altar"],
].map(([tile, name]) => item(`Types/Items/PhotoBooth/PhotoboothTile${tile}`, `Sentient ${name} Scene`));
const glacialScene = item("Types/Items/PhotoBooth/Zariman/PhotoboothTileZarMelicaLabTreasureRoom", "Glacial Laboratory Scene");
const coalescent = item("Types/Items/ShipFeatureItems/InfestedFoundryArchonShardUpgradeFeatureItem", "Helminth Coalescent Segment");
const galleonNav = item("Types/Items/ShipFeatureItems/MercuryNavigationFeatureItem", "Galleon Nav Coordinates");
const kroniaPrex = ["Garuda", "Protea", "Titania", "Vauban"].map((frame) =>
    item(`Types/PickUps/LoreCards/LoreCardItem/LoreCard${frame}Item`, `${frame} Prex`));
const voidOfferings = [["Small", "Humble"], ["Medium", "Faithful"], ["Large", "Passionate"]].map(([tier, name]) =>
    item(`Types/StoreItems/Consumables/Restoratives/CreditChip${tier}Blueprint`, `${name} Void Offering Blueprint`));
const strutRecipe = item("Types/Recipes/Components/RelayThermicStrutBlueprint", "Relay Strut Component Blueprint");
const protectorFloof = item("Types/Items/ShipDecos/Plushies/PlushyProtectorStalker", "Protector Stalker Floof");
const unreleasedBatch = item("Types/StoreItems/Consumables/Restoratives/HundredTeamAmmoTotemBlueprint", "Squad Ammo Restore (Small) Blueprint");
const oldNav = item("Types/Items/ShipFeatureItems/CeresNavigationFeatureItem", "Ceres Nav Segment");
const starterLiset = item("Types/Items/Ships/DefaultShip", "Liset");
const nokkoChassis = item("Types/Recipes/WarframeRecipes/NokkoChassisComponent", "Nokko Chassis");
const bryskoComponents = ([["Chassis", "Chassis"], ["Helmet", "Neuroptics"], ["Systems", "Systems"]] as const).map(([slot, part]) =>
    item(`Types/Recipes/WarframeRecipes/Brysko/Brysko${slot}Component`, `Brysko ${part}`));
const vondarStock = item("Types/Recipes/Weapons/WeaponParts/SentBryskoShotgunStock", "Vondar Stock");
const mesoV20Gold = item("Types/Game/Projections/T2VoidProjectionKullervoPrimeAGold", "Meso V20 Flawless");
const zealousAvatar = scan("Types/Enemies/Infested/SpecialEvents/ArloZealotGunAvatar");
const carryTheFire = item("Types/StoreItems/AvatarImages/AvatarImageCarryTheFire", "Carry The Fire With Sprite!");
const toridAdapter = item("Types/Items/MiscItems/IncarnonAdapters/Primary/ToridIncarnonUnlocker", "Torid Incarnon Genesis");
const toridInstall = item("Types/Items/MiscItems/IncarnonAdapters/UnlockerBlueprints/ToridIncarnonBlueprint", "Torid Incarnon Genesis Blueprint");
const kimBicycle = item("Types/Gameplay/1999Wf/Gifts/Bicycle", "Kinebasik Bicycle");
const kimLight = item("Types/Gameplay/1999Wf/Gifts/FloodLight", "Kinemagik! Party Light");
const kimLunch = item("Types/Gameplay/1999Wf/Gifts/LunchBox", "Kinebasik Metal Lunch Box");
const cosplayAward = item("Types/Items/ShipDecos/TennoCon2025CosplayOstronIngenuityTrophy", "Tennocon 2025 - Ostron Ingenuity Award");
const artAward = item("Types/Items/ShipDecos/TennoCon2022CosplayBaseTrophy", "Tennocon 2022 - Art Award");
const workmanshipAward = item("Types/Items/ShipDecos/TennoCon2026CosplayBestWorkmanshipTrophy", "Tennocon 2026 - Solaris Worksmanship Award");
const xianSigil = item("Upgrades/Skins/Sigils/TennoVIP2026ChinaSigil", "Tennovip Xi'An 2026 Sigil");
const tennotober = item("Types/Items/ShipDecos/TarotCard2026Tennotober", "Tennotober 2026 Prex");
const lettieNoggle = item("Types/Items/ShipDecos/HexLettieBobbleHead", "Noggle Statue - Lettie Garcia");
const baruukPrimeNoggle = item("Types/Items/ShipDecos/BaruukPrimeBobbleHead", "Noggle Statue - Baruuk Prime");
const damagedRailjack = item("Types/Items/ShipFeatureItems/Railjack/DamagedRailjackHullFeatureItem", "Fuselage Repairs");
const railjackBlueprint = item("Types/Items/ShipFeatureItems/Railjack/RailjackHullFeatureItemBlueprint", "Fuselage Blueprint");
const macak = item("Types/Recipes/Helmets/MonkeyKingAltBHelmetBlueprint", "Wukong Macak Helmet Blueprint");
const macakSibling = item("Types/Recipes/Helmets/WukongAltBHelmetBlueprint", "Wukong Macak Helmet Blueprint");
const orionPalette = item("Types/StoreItems/SuitCustomizations/ColourPickerOrion", "Orion");
const relayTicket = (year: number) => item(`Types/Items/Events/TennoConRelay${year}EarlyAccess`, "Baro's Relay Ticket");
const weaponBases = [
    item("Weapons/ClanTech/LotusSpecialRifle", "Unique"),
    item("Weapons/Tenno/Akimbo/LotusAkimbo", "Pistol"),
    item("Weapons/Tenno/Akimbo/LotusAkimboOther", "Pistol"),
    item("Weapons/Tenno/Akimbo/LotusThrown", "Thrown"),
    item("Weapons/Tenno/Archwing/Primary/ArchGun", "Archgun"),
];

let dispositionFixture: Record<string, ItemAcquisitionDisposition> | undefined;
function runtimeDispositions() {
    if (dispositionFixture) return dispositionFixture;
    const identities = [...reviewed, kimBicycle, damagedRailjack, tennotober, wrongWolfHood, historicalTumor];
    return dispositionFixture = buildRuntimeAcquisitionDispositions({
        catalog: Object.fromEntries(identities.map(({ canonicalId, gamePath, displayName }) => [canonicalId, { path: gamePath, displayName, categories: [] }])),
        searchableCatalogIds: identities.map(({ canonicalId }) => canonicalId), routedCatalogIds: new Set(), recipeOutputIds: new Set(),
        remainingDispositions: [], vaultedRelicKeys: [], baroRelicKeys: [], marketMetaByPath: new Map(), exportCustomsPaths: new Set(), exportFlavourPaths: new Set(),
    }).byCatalogId;
}

let index: PassBReleaseCorroboration;
beforeAll(() => {
    index = loadPassBReleaseCorroboration(repo, corpus, [agent, avatar, secretAgent, publicTurret, secretFish, ...lunarPreloads,
        twinVipers, snipetron, goldKavat, lotusPoster, tauEmblem, ...questUnlocks.map(([identity]) => identity), distillingPrime,
        ...specterRegiments, koumeiFringes, tennogenHonoria, ...unclearCosmetics,
        honoria, dojoRecipe, warframeRecipe, foundryDefault, researchBatch, includedEmote, defaultSkin, helm, conversion,
        cintaGrip, parallax, animationUnlock, nightwatch, demolisher, demolisherAgent, luaDemolisher, artificerCarabus,
        ...resourceObjects.map(([identity]) => identity), oldDragonNikana, convertNikana, wrongWolfHood, foundersSword, mesaHeirloomHelmet, teshinBust,
        ...peelyPix.map(([identity]) => identity),
        ...zephyrUi, shipDrop, vendor, vendorSong, ...weaponBases, fornaxCard, entratiChair, dogDaysZura, neewaDrawing, haulersDebt,
        newspaper, caveArt, digitalPackDisplay, pinDisplay, ...tatters, adlet, newCaradosi, pontisTower, peritaManifestation,
        hawkBishamo, templarDrifter, deathFromAboveTitle, deathFromAboveChallenge, mercenary, dedicationToTheCause, omniForma, kineticDecoration, vitusDecoration, vitusRecipe,
        luminousDye, pharomaBlueprint, ...retiredRailjackResources.map(([identity]) => identity),
        splintrixAvatar, infestedSplintrixAvatar, typholystAvatar, tauTypholystAvatar,
        narmerMachinistAgent, narmerMachinistAvatar, dethCarabusAgent, dethCarabusAvatar,
        medicalCarabusAgent, medicalCarabusAvatar, palladinoAgent, palladinoAvatar,
        ...nightwatchEximusScans, nightwatchRareScan, founderTitle,
        hexDate, murkrayBait, enkausBarrel, scrawlRecipe, nightwatchPowerclaw, historicalTumor,
        originalHelmet, medAmmo, medShield, unreleasedBatch, oldNav, starterLiset, nokkoChassis, ...bryskoComponents, vondarStock, mesoV20Gold, zealousAvatar, carryTheFire,
        ...murexScenes, glacialScene, coalescent, galleonNav, ...kroniaPrex, ...voidOfferings, strutRecipe, protectorFloof,
        relayTicket(2022), relayTicket(2023), relayTicket(2024), relayTicket(2025), toridAdapter, toridInstall, kimBicycle, kimLight, kimLunch, cosplayAward, artAward,
        workmanshipAward, xianSigil, tennotober, lettieNoggle, baruukPrimeNoggle, damagedRailjack, railjackBlueprint, macak, macakSibling, orionPalette,
        ...reviewed]);
});

function validate(identity: PassBReleaseIdentity, match?: PassBReleaseMatch, attach = true, unresolved = false) {
    const { canonicalId, displayName } = identity;
    const variant = identity.variant ?? "standard";
    const entityKind = canonicalId.startsWith("scan:") ? "codex_scan" : canonicalId.startsWith("challenge:") ? "challenge" : "item";
    const alias = match && "alias" in match ? match.alias : undefined;
    const aliases = [...(identity.aliases ?? []), ...(alias ? [alias] : [])];
    const checks: ProviderEvidenceRecord[] = ([
        ["de_official", "https://www.warframe.com/droptables"],
        ["warframe_wiki", "https://wiki.warframe.com/"],
        ["fandom_wiki", "https://warframe.fandom.com/"],
    ] as const).map(([provider, url]) => ({
        evidenceId: `checked:${provider}`, provider, url, finalUrl: url, permanentUrl: url,
        revision: "fixture-checked", retrievedAtUtc: stamp, contentSha256: fingerprint,
        section: "Unrelated route checks", locator: "Other routes", exactEntityMatched: false,
        matchedEntityName: null, excerpt: "No additional route was under review.", evidenceRole: "outside_scope",
        queryTerms: [displayName], upstreamLineage: { originFamily: provider }, limitations: [],
    }));
    const record = match && "record" in match ? match.record : undefined;
    if (record) checks.push(ProviderEvidenceRecordSchema.parse(record));
    const evidenceIds = record && attach ? [record.evidenceId] : [];
    const nonPlayable = match?.kind === "internal_engine_record" || match?.kind === "unreleased_unverified" ? match.kind : null;
    const retirement = match?.kind === "released" && attach ? match.retirement : undefined;
    const draft: ReauditReceiptHashInput = {
        schemaVersion: 2, canonicalId, variant, entityKind, category: "release", displayName, rawIds: [canonicalId], aliases,
        inputFingerprintSha256: fingerprint, ruleVersion: "pass-b-release-test", providerChecks: checks, claims: [],
        passA: {
            researcherId: "receipt-researcher", recordedAtUtc: stamp, blindToProduction: true,
            exactEntity: { canonicalId, displayName, variant, entityKind, rewardForm: "other" }, rawIds: [canonicalId], aliases,
            inclusionDecision: nonPlayable === "internal_engine_record" ? "excluded_internal" : nonPlayable ? "excluded_unreleased" : "playable_collectible",
            releaseStatus: nonPlayable ?? (unresolved ? "unresolved_release" : retirement ? "released_retired" : "released_active"),
            firstDistribution: { date: null, updateName: retirement?.distributionAnchor ?? null, methodSummary: null, evidenceIds,
                corroboratedByItemMention: evidenceIds.length > 0 },
            platformRestrictions: [], endOrReturnDates: { retiredDate: null, retiredUpdate: retirement?.retiredUpdate ?? null,
                returnNotes: null, retirementEvidenceIds: retirement ? evidenceIds : [] },
            expectedClaimIds: [], rejectedAlternatives: [], conclusion: "Reviewed the exact identity for release evidence.",
        },
        passB: {
            reviewerId: "receipt-reviewer", reviewedAtUtc: stamp, distinctFromResearcher: true,
            questionsAnswered: {
                differentVariantOrItemCheck: "Checked the exact canonical path.",
                sourceMatchesInstructionCheck: "Checked only the release evidence.",
                competingRouteOrExceptionCheck: "No other routes were evaluated.",
                playerFollowsTodayOutcomeCheck: "The receipt has no route claims.",
                crossFieldConsistencyCheck: "Checked evidence and classification.",
            },
            verdict: "confirmed", discrepancyNotes: [],
        },
        beforeAfterDiff: { beforeSummary: "Release unknown", afterSummary: "Evaluated pinned source", changedFields: [] },
        affectedConsumers: [], remainingIssue: null,
    };
    return validateReauditBundle({
        expectedCanonicalIds: [canonicalId],
        receiptsByCanonicalId: { [canonicalId]: { ...draft, passB: { ...draft.passB, receiptSha256: computeReauditReceiptSha256(draft) } } },
        shippedByCanonicalId: {}, shippedPlayableIds: unresolved ? [canonicalId] : [], shippedGoalEligibleIds: [], shippedMarketLinkIds: [], shippedOptimizerIds: [],
        artifactManifest: {
            candidateRevision: "test", expectedArtifactSha256: fingerprint, actualArtifactSha256: fingerprint,
            expectedUpstreamSnapshotSha256: fingerprint, expectedBrowserReceiptRevision: "test",
            expectedDataFingerprintSha256: fingerprint, reportedAggregateCount: 1, aggregateCanonicalIds: [canonicalId],
        },
    }).failures;
}

function expectRelease(identity: PassBReleaseIdentity, source: string) {
    const evidence = index.find(identity);
    expect(evidence).toMatchObject({ kind: "released", source });
    if (evidence.kind !== "released") throw new Error(`Expected affirmative evidence for ${identity.canonicalId}`);
    expect(validate(identity, evidence)).toEqual([]);
    return evidence;
}

describe("pinned affirmative release corroboration", () => {
    it("quotes the exact STANDARD avatar join without minting another independent scan award", () => {
        const evidence = expectRelease(agent, "ExportEnemies.json:agent-to-avatar");
        const raw = readFileSync(new URL("ExportEnemies.json", exportFolder));
        expect(evidence.scanAvatarPath).toBe(avatar.gamePath);
        expect(evidence.record.contentSha256).toBe(sha256SourceText(raw));
        expect(evidence.record.excerpt).toContain(`"STANDARD": "${avatar.gamePath}"`);
        expect(evidence.record.excerpt).toContain('"codexScansRequired": 5');
        const direct = expectRelease(avatar, "ExportEnemies.json");
        expect(direct.scanAvatarPath).toBeUndefined();
        expect(direct.record.excerpt).not.toContain('"STANDARD"');
        expect(validate(agent, evidence, false).map(({ code }) => code)).toEqual(["missing_affirmative_release_evidence"]);
    });

    it.each(resourceObjects)("binds %s to the independently published Object Codex roster", (identity, name) => {
        const raw = normalizeLf(readFileSync(new URL("ExportCodex.json", exportFolder), "utf8"));
        const module = corpus.getLuaModule("warframe_wiki", "Module:Codex/data")!;
        const { record } = expectRelease(identity, "ExportCodex.json");
        expect(record).toMatchObject({ revision: `commit:${exportPin.sourceCommitSha}`,
            contentSha256: sha256SourceText(raw), excerpt: expect.stringContaining(identity.gamePath) });
        expect(raw).toContain(record.excerpt);
        expect(record.limitations[0]).toContain(`${module.permanentUrl} (Module:Codex/data#Object.["${name}"]`);
        expect(record.limitations[0]).toContain(module.sha256);
        expect(record.limitations[0]).toContain(`Name = "${name}"`);
    });

    it("does not infer a hidden object scan from an export or from an ambiguous roster name", () => {
        const [maprico, name] = resourceObjects[1];
        const row = { name, secret: true, reqScans: 12, icon: "/Lotus/Interface/Icons/Objects/Eidolon/FruitTree.png" };
        const objectExport = (objects: Record<string, typeof row>) => ({ ...exportPin,
            files: [{ name: "ExportCodex.json", text: JSON.stringify({ objects }) }] });
        const objects = { [maprico.gamePath]: row };
        expect(buildPassBReleaseCorroboration({ identities: [maprico], publicExport: objectExport(objects) }).find(maprico).kind).toBe("unverified");
        const duplicate = objectExport({ ...objects, [`${maprico.gamePath}Lookalike`]: row });
        expect(buildPassBReleaseCorroboration({ identities: [maprico], publicExport: duplicate,
            wikiModules: [corpus.getLuaModule("warframe_wiki", "Module:Codex/data")!],
        }).find(maprico).kind).toBe("unverified");
    });

    it("requires the published Demolisher scan and an exact DE encounter, not another avatar's payout", () => {
        const pin = corpus.getDeManifest()!.dropTables;
        const { record, scanAvatarPath } = expectRelease(demolisher, "ExportEnemies.json");
        expect(scanAvatarPath).toBeUndefined();
        expect(record.limitations[0]).toContain(`InternalName = "${demolisherAgent.gamePath}"`);
        expect(record.limitations[0]).toContain('Name = "Demolisher Machinist"');
        expect(record.limitations[0]).toContain(`SHA-256 ${pin.sha256}`);
        expect(record.limitations[0]).toContain("Drops by Source :: Demolisher Machinist :: row[");
        expect(expectRelease(demolisherAgent, "ExportEnemies.json").scanAvatarPath).toBe(demolisher.gamePath);
        expect(index.find(luaDemolisher).kind).toBe("unverified");

        const frozen = corpus.getLuaModule("warframe_wiki", "Module:Enemies/data/corpus")!;
        const source = buildPassBReleaseCorroboration({ identities: [demolisher], wikiModules: [frozen, corpus.getLuaModule("warframe_wiki", "Module:Codex/data")!],
            publicExport: { ...exportPin, files: [{ name: "ExportEnemies.json", text: JSON.stringify({
                agents: { [demolisherAgent.gamePath]: { avatarTypes: { STANDARD: demolisher.gamePath } } },
                avatars: { [demolisher.gamePath]: { name: "Demolisher Machinist", faction: "Corpus", codexSecret: true,
                    codexScansRequired: 5, icon: "/icons/DemolisherMachinist.png" } },
            }) }] },
        });
        expect(source.find(demolisher).kind).toBe("unverified");
    });

    it("recognizes the historical Artificer Carabus without accepting the Railjack Carabus", () => {
        const { record, scanAvatarPath, retirement } = expectRelease(artificerCarabus, "Codex");
        expect(record.evidenceRole).toBe("historical_only");
        expect(record.excerpt).toContain("GrineerArtificerPetHeatGun");
        expect(record.excerpt).toContain("|[[Operation: Shadow Debt]] exclusive. Codex entry is hidden");
        expect(retirement?.retiredUpdate).toBe("Operation: Shadow Debt");
        expect(scanAvatarPath).toMatch(/SpecialEvents\/ArtificerSuicideDroneAvatar$/);
        expect(index.find(scan("Types/Enemies/Grineer/RailJack/CarabusPoisonAgent")).kind).toBe("unverified");
    });

    it("retains the original Clan Research Dragon Nikana recipe as retired, not the current conversion", () => {
        const { record, retirement } = expectRelease(oldDragonNikana, "Dragon Nikana");
        const page = corpus.getPageObservation("warframe_wiki", "Dragon Nikana")!;
        expect(record).toMatchObject({ permanentUrl: page.permanentUrl, revision: `revid:${page.revid}`, contentSha256: page.sha256,
            evidenceRole: "historical_only", excerpt: expect.stringContaining("Removed the Dragon Nikana from Clan Research") });
        expect(record.excerpt).toContain(oldDragonNikana.gamePath);
        expect(retirement).toMatchObject({ retiredUpdate: "Hotfix 13.0.3" });
        expect(expectRelease(convertNikana, "ExportRecipes.json:market").retirement).toBeUndefined();
    });

    it("verifies the historical Nightwave mis-offer, not a Wolf Hood blueprint that actually yields a hood", () => {
        const { record } = expectRelease(wrongWolfHood, "Ash Scorpion Helmet");
        const page = corpus.getPageObservation("warframe_wiki", "Ash Scorpion Helmet")!;
        expect(record).toMatchObject({ permanentUrl: page.permanentUrl, contentSha256: page.sha256, evidenceRole: "historical_only" });
        expect(record.excerpt).toContain("the backend data got a little switched around");
        expect(index.find({ ...wrongWolfHood, displayName: "Wolf Hood Blueprint" }).kind).toBe("unverified");
    });

    it("binds the Founders reward to the sword skin, not to the built weapon or its hidden price", () => {
        const { record } = expectRelease(foundersSword, foundersSword.displayName);
        const page = corpus.getPageObservation("warframe_wiki", foundersSword.displayName)!;
        expect(record).toMatchObject({ permanentUrl: page.permanentUrl, revision: `revid:${page.revid}`, contentSha256: page.sha256,
            locator: expect.stringContaining("#Acquisition"), excerpt: expect.stringContaining("This skin can be redeemed using a code") });
        expect(record.excerpt).toContain("SphereSwordSkin.png");
        expect(index.find({ ...foundersSword, displayName: "Envoy's Sphere Longsword" }).kind).toBe("unverified");
    });

    it("uses the priced parent skin and the exact included helmet rather than a separate helmet offer", () => {
        const { record } = expectRelease(mesaHeirloomHelmet, "ExportCustoms.json");
        expect(record.limitations[0]).toContain("MesaHeirloomSkin");
        expect(record.limitations[0]).toContain("| imghelmet   = MesaHeirloomHelmet.png");
        expect(record.limitations[0]).toContain("available in the [[Market]] for {{pc|225}}");
        const lookup = buildPassBReleaseCorroboration({ identities: [mesaHeirloomHelmet], getWikiPage: (title) => corpus.getPageObservation("warframe_wiki", title),
            publicExport: { ...exportPin, files: [{ name: "ExportCustoms.json", text: JSON.stringify({
                [mesaHeirloomHelmet.gamePath]: { name: mesaHeirloomHelmet.displayName, codexSecret: true,
                    icon: "/Lotus/Interface/Icons/StoreIcons/Cosmetics/Helmets/MesaHeirloomHelmet.png" },
                [mesaHeirloomHelmet.gamePath.replace(/Helmet$/, "Skin")]: { name: "Mesa Heirloom Skin", codexSecret: true, platinumCost: 225,
                    additionalItems: ["/Lotus/Upgrades/Skins/Cowgirl/MesaHeirloomPoncho"] },
            }) }] },
        });
        expect(lookup.find(mesaHeirloomHelmet).kind).toBe("unverified");
    });

    it("matches the historical Teshin decoration by exact artwork and typed event offer", () => {
        const { record } = expectRelease(teshinBust, "ExportResources.json");
        const page = corpus.getPageObservation("warframe_wiki", "Operation: Blood of Perita")!;
        expect(record.evidenceRole).toBe("historical_only");
        expect(record.limitations[0]).toContain(page.permanentUrl);
        expect(record.limitations[0]).toContain(page.sha256);
        expect(record.limitations[0]).toContain("|Teshin Bust|Marks of Valiance|20}}");
        expect(index.find({ ...teshinBust, displayName: "Teshin Community Display" }).kind).toBe("unverified");
    });

    it.each(peelyPix)("uses the published Peely Pak sticker row for %s", (identity, quotedName, image) => {
        const { record } = expectRelease(identity, "Temporal Archimedea");
        const page = corpus.getPageObservation("warframe_wiki", "Temporal Archimedea")!;
        expect(record).toMatchObject({ permanentUrl: page.permanentUrl, revision: `revid:${page.revid}`, contentSha256: page.sha256,
            locator: "Temporal Archimedea#Peely_Pix", matchedEntityName: quotedName });
        expect(record.excerpt).toContain("They are earned from '''Peely Pak''' and are obtained when talking to [[Kaya]]");
        expect(record.excerpt).toContain(`[[File:${image}|64px]] || '''${quotedName}'''`);
        expect(index.find({ ...identity, gamePath: `${identity.gamePath}Sibling`, canonicalId: `${identity.canonicalId}Sibling` }).kind).toBe("unverified");
    });

    it.each([
        [honoria, "Module:Honorias/data", "Awarded for beating Amir's High Score"],
        [warframeRecipe, "Module:Blueprints/data", 'Result = "Banshee"'],
        [dojoRecipe, "Module:Blueprints/data", 'Result = "Acrid"'],
        [defaultSkin, "ExportCustoms.json:default", '"alwaysAvailable": true'],
        [foundryDefault, "ExportRecipes.json:default", '"num": 10,'],
        [includedEmote, "ExportCustoms.json", '"additionalItems"'],
        [helm, "Nightwave/Offerings", "Ash Scorpion Helmet Blueprint"],
        [vendor, "Module:Vendors/data", "Styanax Chassis Blueprint"],
        [shipDrop, "All.json:drops", "Skaut"],
        [vendorSong, "DE patch notes", "Dreadnaught (Somachord)"],
    ] as const)("validates %s against its exact published source", (identity, source, token) => {
        const evidence = expectRelease(identity, source);
        expect(evidence.record.excerpt).toContain(token);
    });

    it.each([
        [newCaradosi, "Nightwalk", "the player will receive an inbox message from the [[Fonties]]"],
        [pontisTower, "Crimson Talent", "Pontis Tower Scene || Captura || {{StoreTableCell|25|Crimson Talent}}"],
        [peritaManifestation, "Roathe", "|Captura|Perita Manifestation Scene|Maphica|100"],
    ] as const)("quotes exact published reward %s", (identity, source, text) => {
        const { record } = expectRelease(identity, source);
        expect(record.excerpt).toContain(text);
        const page = corpus.getPageObservation("warframe_wiki", source)!;
        expect(page.fullAcquisitionSections.some(({ wikitext }) => wikitext.includes(record.excerpt))).toBe(true);
    });

    it.each([
        [luminousDye, "Luminous Dye Blueprints</b> are now reusable!"],
        [pharomaBlueprint, "*The Pharoma Blueprint is now reusable!"],
    ] as const)("verifies both Update 22 distribution and Update 24.6 retirement for %s", (identity, token) => {
        const { record, retirement } = expectRelease(identity, "Update 22");
        expect(record.evidenceRole).toBe("historical_only");
        expect(record.excerpt).toContain(token);
        expect(record.excerpt).toContain("Replaced Bait Blueprints with Baits");
        expect(retirement).toEqual({ distributionAnchor: "Update 22", retiredUpdate: "Update 24.6" });
    });

    it.each(retiredRailjackResources)("verifies prior introduction and Update 29.10 removal for %s", (identity, distributionAnchor) => {
        const { record, retirement } = expectRelease(identity, identity.displayName);
        expect(record.evidenceRole).toBe("historical_only");
        expect(record.excerpt).toContain("{{Archived}}");
        expect(record.excerpt).toContain(distributionAnchor);
        expect(record.excerpt).toMatch(/Removed from (?:Railjack )?drop tables\./);
        expect(retirement).toEqual({ distributionAnchor, retiredUpdate: "Update 29.10" });
    });

    it.each([
        splintrixAvatar, infestedSplintrixAvatar, typholystAvatar, tauTypholystAvatar,
        narmerMachinistAvatar, narmerMachinistAgent, dethCarabusAvatar, dethCarabusAgent,
        medicalCarabusAvatar, medicalCarabusAgent, palladinoAvatar, palladinoAgent,
    ])("does not infer a collectible Codex scan from a spawn or missing entry: $gamePath", (identity) => {
        expect(index.find(identity).kind).toBe("unverified");
    });

    it("requires the component's full recipe and never transfers the payout to a built Hound", () => {
        const { record, alias } = expectRelease(adlet, "Core (Component)");
        expect(alias).toBe("Adlet blueprint");
        expect(record.excerpt).toContain("The '''Adlet''' blueprint can be earned by vanquishing");
        expect(record.excerpt).toContain("|build2= Coprite Alloy");
        const whole = item("Types/Recipes/ZanukaPet/ZanukaPetCompleteHeadABlueprint", "Hound Blueprint");
        expect(index.find(whole).kind).toBe("unverified");
        expect(index.find({ ...adlet, displayName: "Adlet Core" }).kind).toBe("unverified");
    });

    it("joins a named date scene to DE's complete five-scene announcement, without attributing its name to the patch", () => {
        const { record } = expectRelease(hexDate, "DE Hex date scenes");
        const [publisher, catalog] = record.excerpt.split("\n\n");
        const patches = JSON.parse(readFileSync(new URL("../../external/warframe-patchlogs/raw/patchlogs.json", import.meta.url), "utf8")) as
            Array<{ name: string; fixes: string }>;
        expect(patches.find(({ name }) => name === "Update 45: Tau")?.fixes).toContain(publisher);
        expect(publisher).not.toContain(hexDate.displayName);
        expect(catalog).toContain(hexDate.gamePath);
        expect(index.find({ ...hexDate, displayName: "Amir's Playplace Date" }).kind).toBe("unverified");
        expect(index.find(item("Types/Items/MiscItems/CapturaDates/Hex/PhotoboothTileDateAmirOther", hexDate.displayName)).kind).toBe("unverified");
    });

    it("matches a past bait blueprint by its named material row, not the built bait's current purchase", () => {
        const { record } = expectRelease(murkrayBait, "ExportRecipes.json");
        expect(normalizeLf(readFileSync(new URL("ExportRecipes.json", exportFolder), "utf8"))).toContain(record.excerpt);
        expect(record.limitations[0]).toContain("Fisher Hai-Luk sold reusable bait blueprints");
        expect(record.limitations[0]).toContain("{{Resource|Tralok Eyes}} (5)");
        expect(index.find({ ...murkrayBait, displayName: "Murkray Bait" }).kind).toBe("unverified");
    });

    it("verifies the exact craft output separately from the listed blueprint", () => {
        const { record } = expectRelease(enkausBarrel, "ExportResources.json");
        expect(normalizeLf(readFileSync(new URL("ExportResources.json", exportFolder), "utf8"))).toContain(record.excerpt);
        expect(record.limitations[0]).toContain("Enkaus Barrel Blueprint");
        expect(index.find({ ...enkausBarrel, displayName: "Enkaus Stock" }).kind).toBe("unverified");
    });

    it("requires the Scrawl's own published Bash Lab entry, not the other Scrawl's shared announcement", () => {
        const { record } = expectRelease(scrawlRecipe, "ExportRecipes.json");
        expect(record.excerpt).toContain('"resultType": "/Lotus/Upgrades/Skins/Hoverboard/HoverboardStickerPromoB"');
        expect(record.limitations[0]).toContain("[[K-Drive#Scrawl|Greedy Milk]]");
        expect(index.find({ ...scrawlRecipe, displayName: "Puppeteer Blueprint" }).kind).toBe("unverified");
    });

    it("retains the removed Trial Codex entry separately from the active Hive scan", () => {
        const match = expectRelease(historicalTumor, "Codex");
        expect(match.record.evidenceRole).toBe("historical_only");
        expect(match.record.excerpt).toContain("[[The Jordas Verdict]] [[Trial]], which has been removed from the game");
        expect(match.record.excerpt).toContain(historicalTumor.gamePath);
        expect(match.retirement).toEqual({ distributionAnchor: "The Jordas Verdict", retiredUpdate: "Removal of The Jordas Verdict" });
        expect(validate(historicalTumor, match)).toEqual([]);
    });

    it("keeps the exact Drifter slot and does not claim an identically named Operator slot", () => {
        const { record, alias } = expectRelease(hawkBishamo, "Module:Cosmetics/data/transferencesuit");
        expect(alias).toBe("Hawk Bishamo Cuirass (Drifter)");
        expect(record.excerpt).toContain(`InternalName = "${hawkBishamo.gamePath}"`);
        expect(index.find({ ...hawkBishamo, displayName: "Hawk Bishamo Cuirass (Operator)" }).kind).toBe("unverified");
    });

    it("uses the retained Harrow pack listing for the exact Drifter suit", () => {
        const { record, alias } = expectRelease(templarDrifter, "Module:Cosmetics/data/transferencesuit");
        expect(alias).toBe("Templar Prime Suit (Drifter)");
        expect(record.excerpt).toContain(`InternalName = "${templarDrifter.gamePath}"`);
        expect(record.limitations[0]).toContain("TemplarPrimeSuit(Drifter).png");
        expect(record.limitations[0]).toContain("Harrow Prime Accessories");
    });

    it("keeps the Honoria and same-title challenge as distinct exact identities", () => {
        const { record, alias } = expectRelease(deathFromAboveTitle, "Module:Honorias/data");
        expect(alias).toBe(deathFromAboveTitle.gamePath);
        expect(record.excerpt).toContain("Kill 100 grounded enemies while soaring above the Plains of Eidolon");
        expect(index.find(deathFromAboveChallenge).kind).toBe("unverified");
    });

    it("corroborates the Enshoujo auxiliary as part of the released appearance, not a separately priced offer", () => {
        const { record } = expectRelease(koumeiFringes, "Koumei Enshoujo Skin");
        expect(record).toMatchObject({ revision: "revid:2828808", evidenceRole: "supports_release", permanentUrl: "https://wiki.warframe.com/w/Koumei_Enshoujo_Skin?oldid=2828808" });
        expect(record.excerpt).toContain(koumeiFringes.gamePath);
        expect(record.excerpt).toContain("Koumei Enshoujo's signature embellishments.");
        expect(record.limitations[0]).toContain("not a separate Fringes offer");
        expect(index.find({ ...koumeiFringes, displayName: "Koumei Enshoujo Skin" }).kind).toBe("unverified");
    });

    it("uses the exact creator entitlement rather than treating all ignored Honoria as released", () => {
        const { record } = expectRelease(tennogenHonoria, "Module:Honorias/data");
        expect(record.permanentUrl).toBe("https://wiki.warframe.com/w/Module:Honorias/data?oldid=2837045");
        expect(record.excerpt).toContain('Introduced = "45"');
        expect(record.excerpt).toContain("Rewarded for having an item accepted into the [[TennoGen]] Program.");
        expect(index.find(item("Types/Items/Titles/ConqueraTitle", "Conquera Honoria")).kind).toBe("unverified");
    });

    it.each(unclearCosmetics)("does not treat an exact release hold as positive release or positive permanent exclusion: $displayName", (identity) => {
        expect(isRecordUnresolvedReleaseHold(identity.canonicalId)).toBe(true);
        expect(getNonPlayableRecordInfo(identity.canonicalId)).toBeNull();
        expect(index.find(identity).kind).toBe("unverified");
    });

    it.each(specterRegiments)("binds the former Orokin Lab research to the armistice: $displayName", (identity) => {
        const { record, retirement } = expectRelease(identity, "Specter Regiment");
        expect(record).toMatchObject({ evidenceRole: "historical_only", revision: "revid:2569876" });
        expect(record.excerpt).toContain(`The '''${identity.displayName}''' is an army`);
        expect(record.excerpt).toContain("Research/Orokin_Lab?oldid=2724945");
        expect(record.excerpt).toContain("preventing clans from researching these items");
        expect(record.excerpt).toContain("formally removed these items from the research menu");
        expect(retirement).toEqual({ distributionAnchor: "Update 14", retiredUpdate: "Update 16 (Dark Sectors armistice)" });
        expect(index.find({ ...identity, displayName: identity.displayName.replace(" Regiment", "") }).kind).toBe("unverified");
    });

    it.each(["One", "Two"])("redirects Conclave strike projection %s to its exact collectable parent", (key) => {
        const weapons = JSON.parse(readFileSync(new URL("ExportWeapons.json", exportFolder), "utf8")) as Record<string, { parentName: string; name: string }>;
        const path = `/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Tips/PvPVariantInfestedTip${key}`;
        const variant = weapons[path]!;
        expect(variant.name).toEqual(weapons[variant.parentName]?.name);
        expect(evaluateCatalogRecordEligibility(path)).toMatchObject({ releaseStatus: "redirected_wrapper", canOwn: false,
            authoritativeDisposition: { status: "wrapper-redirect", redirectTargetId: `items:${variant.parentName}` } });
        expect(evaluateCatalogRecordEligibility(variant.parentName).canOwn).toBe(true);
    });

    it("binds the fixed original Mercenary challenge without borrowing the five-invasion tracker", () => {
        const { record } = expectRelease(mercenary, "Update 15");
        expect(record).toMatchObject({ evidenceRole: "historical_only", revision: "revid:2661832", excerpt: expect.stringContaining("not show incremental progress") });
        expect(record.limitations[0]).toContain("requiredCount=100000 and progressIndicatorFreq=0");
        expect(index.find({ ...mercenary, gamePath: `${mercenary.gamePath}2`, canonicalId: `${mercenary.canonicalId}2` }).kind).toBe("unverified");
    });

    it("pins Dedication to the Cause as historical_only from DE's Achievement Contest Winners only when the objective matches", () => {
        const { record } = expectRelease(dedicationToTheCause, "DE Achievement Contest Winners");
        expect(record).toMatchObject({
            provider: "de_official", evidenceRole: "historical_only", matchedEntityName: "Dedication to the Cause",
            url: "https://www.warframe.com/en/news/achievement-contest-winners",
            contentSha256: "8fd2798b07162d0a59960e0b99fe1db4120a0a4b975bf48736ce98486ab42b3f",
        });
        expect(record.excerpt).toContain("Reach the highest rank of any Syndicate.");
        expect(record.excerpt).toContain("These Achievements are now in game");
        expect(record.limitations[0]).toContain("does not establish current platform availability");
        const mismatched = buildPassBReleaseCorroboration({
            identities: [dedicationToTheCause],
            publicExport: { ...exportPin, files: [{ name: "dict.en.json", text: readFileSync(new URL("dict.en.json", exportFolder), "utf8") }] },
            challengeRows: { DedicationToTheCause: { uniqueName: dedicationToTheCause.gamePath, name: "Dedication to the Cause", description: "Different objective" } },
        });
        expect(mismatched.find(dedicationToTheCause).kind).toBe("unverified");
        expect(index.find({ canonicalId: "challenge:/Lotus/Types/Challenges/NoBrainer", gamePath: "/Lotus/Types/Challenges/NoBrainer", displayName: "No Brainer" }).kind).toBe("unverified");
    });

    it("ties built Omni Forma's DE payout to the old Aura Forma path, not the blueprint or Test Forma", () => {
        const { record } = expectRelease(omniForma, "DE Omni Forma reward");
        expect(record).toMatchObject({ provider: "de_official", evidenceRole: "supports_release", matchedEntityName: "Omni Forma" });
        expect(record.excerpt).toContain("Temporal Archimedea Gold Rewards");
        expect(record.limitations[0]).toContain("We’ve renamed this Forma to be called '''Omni Forma'''");
        expect(index.find(item("Types/Items/MiscItems/FormaOmega", "Omni Forma")).kind).toBe("unverified");
    });

    it("uses the pinned 40-Cred Nightwave listing for the decoration rather than the gear", () => {
        const { record } = expectRelease(kineticDecoration, "Nightwave/Offerings");
        expect(record).toMatchObject({ provider: "fandom_wiki", revision: "revid:2638266", excerpt: expect.stringContaining("{{Nc|40}}") });
        expect(record.limitations[0]).toContain(kineticDecoration.gamePath);
        expect(index.find({ ...kineticDecoration, displayName: "Kinetic Siphon Trap" }).kind).toBe("unverified");
    });

    it("does not turn the sold Vitus Illumina decoration into a blueprint offer", () => {
        const { record } = expectRelease(vitusDecoration, "Module:Vendors/data");
        expect(record.excerpt).toContain('{ "Vitus Illumina", "Decoration", 15 }');
        expect(index.find(vitusRecipe).kind).toBe("unverified");
    });

    it("requires the published inbox delivery before accepting an archived Founder title", () => {
        const { record } = expectRelease(founderTitle, "Module:Honorias/data");
        expect(record.excerpt).toContain(`InternalName = "${founderTitle.gamePath}"`);
        expect(record.limitations).toContainEqual(expect.stringContaining("*Fixed Founders Honoria inbox messages being sent from Ordis instead of Roathe."));
        const withoutInbox = buildPassBReleaseCorroboration({ identities: [founderTitle],
            wikiModules: [corpus.getLuaModule("warframe_wiki", "Module:Honorias/data")!],
        });
        expect(withoutInbox.find(founderTitle).kind).toBe("unverified");
    });
    it("preserves the real Lua revision and the honoria wording rather than fabricating a display-name quote", () => {
        const observed = corpus.getLuaModule("warframe_wiki", "Module:Honorias/data")!;
        const { alias, record } = expectRelease(honoria, observed.resolvedTitle);
        expect(alias).toBe("Supreme Operative");
        expect(record).toMatchObject({ permanentUrl: observed.permanentUrl, contentSha256: observed.sha256, matchedEntityName: alias });
        expect(observed.content).toContain(record.excerpt);
    });

    it.each(weaponBases)("classifies the exact weapon base $gamePath using positive inheritance evidence", (identity) => {
        const match = index.find(identity);
        expect(match).toMatchObject({ kind: "internal_engine_record", source: "ExportVirtuals.json", record: {
            evidenceRole: "supports_identity_only",
            locator: `ExportVirtuals.json#${identity.gamePath}`,
            excerpt: expect.stringContaining(`"parentName": "${identity.gamePath}"`),
            limitations: [expect.stringContaining(`warframe-public-export-plus/${exportPin.sourceCommitSha}/ExportWeapons.json`)],
        } });
        expect(validate(identity, match)).toEqual([]);
        expect(getNonPlayableRecordInfo(identity.canonicalId)?.status).toBe("internal_engine_record");
    });

    it("keeps original Arcane blueprint retirement separate from statless and conversion recipes", () => {
        const { record, retirement } = expectRelease(originalHelmet, "Original Arcane Helmet blueprints");
        expect(retirement?.retiredUpdate).toBe("Hotfix 13.2.3");
        expect(record.excerpt).toContain("consuming the BluePrint but not giving you the completed Helmet");
        expect(record.excerpt).toContain("[[Banshee Reverb Helmet#Arcane Variant|Arcane Reverb Helmet]]");
        const sameOutputName = { ...conversion, displayName: originalHelmet.displayName };
        expect(index.find(sameOutputName).kind).toBe("unverified");
    });

    it("preserves prior acquisition and deprecation for the exact named Navigation Segment", () => {
        const { record, retirement } = expectRelease(oldNav, "Nav Segment");
        expect(record.excerpt).toContain("gave the [[Ceres]] and [[Pluto]] segments");
        expect(retirement?.retiredUpdate).toBe("Specters of the Rail");
        expect(index.find({ ...oldNav, displayName: "Uranus Nav Segment" }).kind).toBe("unverified");
    });

    it("uses the Energy Lab's named medium shield batch despite the shortened recipe heading", () => {
        const { record } = expectRelease(medShield, "ExportRecipes.json");
        expect(record.limitations[0]).toContain(";10x Medium Shield Restore\n{{BuildRequire");
        expect(record.limitations[0]).toContain("|build1amount=3,600");
        expect(index.find({ ...medShield, displayName: "100x Squad Shield Restore (Medium) Blueprint" }).kind).toBe("unverified");
    });

    it.each(murexScenes)("quotes the exact Little Duck offer for $displayName", (identity) => {
        const { record } = expectRelease(identity, "Little Duck");
        expect(record).toMatchObject({ locator: "Little Duck#Exotic_Goods", revision: "revid:2808045",
            excerpt: expect.stringContaining(`|Captura|${identity.displayName}|Anomaly Shard|10}}`) });
        expect(index.find({ ...identity, displayName: "Sentient Reliquary Scene" }).kind).toBe("unverified");
    });

    it("backs Glacial Laboratory with the named Classroom Supplies offer, not a reward room reference", () => {
        const { record, alias } = expectRelease(glacialScene, "DE Classroom Supplies");
        expect(alias).toBe("Glacial Laboratory Captura Scene");
        expect(record.excerpt).toMatch(/Classroom Supplies:\nGlacial Laboratory Captura Scene$/);
        expect(record.locator).toContain("Update 44.1.0");
        expect(index.find(item("Types/Items/PhotoBooth/Zariman/PhotoboothTileZarMelicaLab", glacialScene.displayName)).kind).toBe("unverified");
    });

    it.each(kroniaPrex)("recognizes the named Kronia pickup for $displayName, not a lookalike decoration", (identity) => {
        const { record } = expectRelease(identity, "Decorations");
        expect(record.locator).toContain("Update 36 New Prex Cards");
        expect(record.excerpt).toContain("Kronia Relay on Saturn");
        expect(record.excerpt).toContain(`*${identity.displayName} Card`);
        const frame = identity.displayName.split(" ")[0];
        const decoration = index.find(item(`Types/Items/ShipDecos/TarotCard${frame}`, identity.displayName));
        if (decoration.kind === "released") expect(decoration.record.locator).not.toBe(record.locator);
    });

    it("distinguishes crafting the Coalescent Segment from buying its blueprint", () => {
        const { record } = expectRelease(coalescent, "Helminth");
        expect(record.excerpt).toContain("Once you have built and claimed it from your Foundry");
        expect(record.limitations[0]).toContain("the blueprint, not the built Segment");
        expect(index.find({ ...coalescent, displayName: "Helminth Coalescent Segment Blueprint" }).kind).toBe("unverified");
    });

    it("separates the Galleon quest objective from retired planetary Nav Segments", () => {
        const { record, retirement } = expectRelease(galleonNav, "ExportResources.json");
        expect(record.excerpt).toContain(galleonNav.gamePath);
        expect(record.limitations[0]).toContain("Vor's Prize#Navigation_Recovery:_Pacific,_Earth");
        expect(retirement).toBeUndefined();
        expect(index.find({ ...galleonNav, displayName: "Nav Coordinate" }).kind).toBe("unverified");
    });

    it.each(voidOfferings)("records past distribution of $displayName without reviving the event sale", (identity) => {
        const { record, retirement } = expectRelease(identity, "Operation: False Profit");
        expect(record.evidenceRole).toBe("historical_only");
        expect(record.excerpt).toContain("as reusable [[blueprints]], rather than individual charges");
        expect(record.excerpt).toContain("it was discontinued after the event officially ended");
        expect(retirement?.retiredUpdate).toBe("Operation: False Profit");
        expect(index.find({ ...identity, displayName: identity.displayName.replace(/ Blueprint$/, "") }).kind).toBe("unverified");
    });

    it("keeps the archived Cressa Tal blueprint historical without hiding the ongoing Floof sale", () => {
        const { record: strut, retirement } = expectRelease(strutRecipe, "Relay Strut Component");
        expect(strut.evidenceRole).toBe("historical_only");
        expect(strut.excerpt).toContain("in their inbox and is reusable");
        expect(strut.excerpt).toContain("The Pyrus Project#Lead");
        expect(strut.excerpt).toContain("{{EventOver}}");
        expect(retirement?.retiredUpdate).toBe("The Pyrus Project concluded");
        const floof = expectRelease(protectorFloof, "ExportResources.json").record;
        expect(floof.evidenceRole).toBe("supports_release");
        expect(floof.limitations[0]).toContain("Floofs available at any time");
        expect(floof.limitations[0]).toContain("ProtectorStalkerFloof.png|[[Protector Stalker]]<br>{{pc|35}}");
    });

    it.each([
        item("Types/Recipes/EidolonRecipes/Prospecting/MiningLaserBBlueprint", "Focused Nosam Cutter Blueprint"),
        item("Types/Restoratives/Consumable/SpearFishingSpearBlueprint", "Lanzo Fishing Spear Blueprint"),
        item("Types/Restoratives/Consumable/CatbrowVampireDisinfectBlueprint", "Vasca Curative Blueprint"),
        item("Types/Recipes/Weapons/UmbraKatanaBlueprint", "Skiajati Blueprint"),
        item("Types/Game/FishBait/Infested/InfestedFishBaitBBlueprint", "Processed Fass Residue Blueprint"),
    ])("does not turn a published built-item award or sale into $displayName", (identity) => {
        expect(index.find(identity).kind).toBe("unverified");
    });

    it("uses the named starter ship grant and does not transfer it to a skin", () => {
        expect(expectRelease(starterLiset, "Liset").record.excerpt).toContain("new players acquire during the [[Awakening]]");
        expect(index.find(item("Types/Items/Ships/LisetDummy", "Liset")).kind).toBe("unverified");
    });

    it("requires the correct published batch and does not transfer it to a hidden 50x recipe", () => {
        const { record } = expectRelease(medAmmo, "ExportRecipes.json");
        expect(record.excerpt).toContain('"num": 10');
        expect(record.limitations[0]).toContain(";10x Squad Ammo Restore (Medium)");
        expect(index.find(unreleasedBatch).kind).toBe("unverified");
        expect(validate(unreleasedBatch).map(({ code }) => code)).toEqual(["missing_affirmative_release_evidence"]);
        expect(validate(unreleasedBatch, undefined, true, true).map(({ code }) => code)).toEqual([
            "unreleased_item_in_shipped_surface",
            "missing_affirmative_release_evidence",
        ]);
    });

    it("ties a built component to the published recipe and never treats the drop as a built item", () => {
        const { record } = expectRelease(nokkoChassis, "ExportResources.json");
        expect(record.excerpt).toContain(nokkoChassis.gamePath);
        expect(record.limitations[0]).toContain("Nokko Chassis Blueprint");
        expect(record.limitations[0]).toContain("the payout is the blueprint, not this finished component");
        const hidden = buildPassBReleaseCorroboration({ identities: [nokkoChassis], publicExport: { ...exportPin, files: [{ name: "ExportResources.json",
            text: JSON.stringify({ [nokkoChassis.gamePath]: { name: nokkoChassis.displayName } }) }] }, officialDrops: corpus });
        expect(hidden.find(nokkoChassis).kind).toBe("unverified");
    });

    it.each(bryskoComponents)("binds the exact nested recipe and published blueprint of $displayName", (identity) => {
        const { record } = expectRelease(identity, "ExportRecipes_en.json");
        const recipePath = identity.gamePath.replace(/Component$/, "Blueprint");
        const officialBytes = normalizeLf(readFileSync(exportRecipePath, "utf8"));
        expect(record).toMatchObject({
            provider: "public_export", locator: `ExportRecipes_en.json#${recipePath}`,
            contentSha256: sha256SourceText(officialBytes),
        });
        expect(JSON.parse(record.excerpt)).toMatchObject({ uniqueName: recipePath, resultType: identity.gamePath });
        expect(officialBytes).toContain(record.excerpt);
        const payout = corpus.findDeDropRowsByItem(`${identity.displayName} Blueprint`)
            .find((row) => row.section === "Tau Fornax Bounty Rewards" && (row.chanceFraction ?? 0) > 0)!;
        expect(record.limitations[0]).toContain(`${identity.displayName} Blueprint`);
        expect(record.limitations[0]).toContain(payout.locator);
        expect(record.limitations[0]).toContain(corpus.getDeManifest()!.dropTables.sha256);
        expect(index.find({ ...identity, displayName: `${identity.displayName} Blueprint` }).kind).toBe("unverified");
    });

    it("uses the vendor's typed blueprint for the exact Vondar component, not another weapon's stock", () => {
        const { record } = expectRelease(vondarStock, "Vyathan");
        expect(record.excerpt).toContain("|Vondar|Vondar Stock Blueprint|");
        expect(record.limitations[0]).toContain("the vendor sells only its blueprint");
        expect(index.find({ ...vondarStock, displayName: "Vondar Stock Blueprint" }).kind).toBe("unverified");
        expect(index.find({ ...vondarStock, displayName: "Tiberon Prime Stock" }).kind).toBe("unverified");
    });

    it("accepts refinement of a retained Meso V20, without inventing a current drop or matching another tier", () => {
        const { record } = expectRelease(mesoV20Gold, "Meso V20 refinement");
        expect(record.excerpt).toContain("If you acquired any Meso V20 Relics, you can keep them!");
        expect(record.excerpt).toContain('"Flawless" (50 traces)');
        expect(index.find({ ...mesoV20Gold, displayName: "Meso V20 Radiant" }).kind).toBe("unverified");
    });

    it("separates the published historical Zealot avatar from an ambiguous secret sibling", () => {
        const { record } = expectRelease(zealousAvatar, "Codex");
        expect(record.excerpt).toContain("|[[Zealot Herald]]\n|Infested\n|Not anymore");
        expect(record.excerpt).toContain(zealousAvatar.gamePath);
        expect(index.find(scan("Types/Enemies/Infested/SpecialEvents/ArloZealotGunAvatarCopy")).kind).toBe("unverified");
    });

    it("uses the exact promo code and the correct year's relay entitlement", () => {
        expect(expectRelease(carryTheFire, "Promo Codes").record.excerpt).toContain("CARRYTHEFIRE");
        const { record } = expectRelease(relayTicket(2025), "ExportFlavour.json");
        expect(record.limitations[0]).toContain("July 19, 2025");
        expect(record.limitations[0]).not.toContain("July 20, 2024");
        expect(index.find(relayTicket(2027)).kind).toBe("unverified");
    });

    it.each([[2022, "July 23rd, 2022", "September 2, 2023"], [2023, "September 2, 2023", "July 23rd, 2022"]] as const)(
        "binds the %i historical Baro ticket to its own access window", (year, end, other) => {
            const { record } = expectRelease(relayTicket(year), "ExportFlavour.json");
            expect(record.evidenceRole).toBe("historical_only");
            expect(record.limitations[0]).toContain(end);
            expect(record.limitations[0]).not.toContain(other);
        },
    );

    it("keeps a playable child out of the base exclusion", () => {
        const scyotid = item("Weapons/Tenno/ThrowingWeapons/TnOraxiaFlechette/TnOraxiaFlechette", "Scyotid");
        expect(getNonPlayableRecordInfo(scyotid.canonicalId)).toBeNull();
    });

    it.each([
        [fornaxCard, "Helamek", "Offerings", "Ace Of Blooms Decoration<br>'''{{Resource|Chips|2,000}}'''"],
        [caveArt, "Deepmines", "Cave_Art_and_Somachords", "|build2= Ironwood"],
        [entratiChair, "Bird 3", "Shiny_Treasures", "Bird 3 offers Entrati Laboratory decor in exchange for resources"],
        [dogDaysZura, "Dog Days Noggle Pack", "Acquisition", "can be bought from the [[Market]] for {{pc|240}} during [[Dog Days]]"],
        [neewaDrawing, "Decorations/Orbiter Decorations", "Displays", "[[The Glast Gambit]] Reward"],
        [newspaper, "The Fornax Informer", "Rewards", "The Fornax Informer Newspaper - Solve all three cases."],
    ] as const)("uses the specific published distribution for %s", (identity, pageTitle, anchor, text) => {
        const page = corpus.getPageObservation("warframe_wiki", pageTitle)!;
        const { record } = expectRelease(identity, pageTitle);
        expect(record).toMatchObject({ permanentUrl: page.permanentUrl, contentSha256: page.sha256,
            locator: expect.stringContaining(`${pageTitle}#${anchor}`), excerpt: expect.stringContaining(text) });
        expect(record.limitations).toContainEqual(expect.stringContaining(identity.gamePath));
    });

    it("binds the historically sold digital-pack display to its exported description, not the pin display", () => {
        const { alias, record } = expectRelease(digitalPackDisplay, "Wiki Digital Pack");
        expect(alias).toBe("TennoCon 2025 Display");
        expect(record).toMatchObject({
            permanentUrl: "https://wiki.warframe.com/w/TennoCon/2025/Digital_Pack?oldid=2775721",
            excerpt: expect.stringContaining("This Operator and Warframe display was created to celebrate ten years of TennoCon in 2025."),
        });
        const pin = expectRelease(pinDisplay, "ExportResources.json");
        expect(pin.record.permanentUrl).not.toBe(record.permanentUrl);
        expect(pin.record.limitations[0]).toContain("Part of the TennoCon 2025 Merch Pack");
    });

    it("binds a Steel Path rotation row to the adapter, not its hidden installation recipe", () => {
        const { record } = expectRelease(toridAdapter, "The Circuit");
        expect(record.excerpt).toContain("{{Resource|Torid Incarnon Genesis}} ({{Weapon|Torid}})");
        expect(record.locator).toBe("The Circuit#The_Steel_Path_Circuit");
        const recipe = index.find(toridInstall);
        expect(recipe.kind).toBe("unverified");
        expect(getNonPlayableRecordInfo(toridInstall.canonicalId)?.status).toBe("internal_engine_record");
        expect(validate(toridInstall, recipe, true, true).map(({ code }) => code)).toEqual([
            "unreleased_item_in_shipped_surface",
            "missing_affirmative_release_evidence",
        ]);
    });

    it.each([[kimBicycle, "80,000"], [kimLight, "80,000"], [kimLunch, "7,000"]] as const)(
        "joins the exact gift and priced DIRECTGIFTZ listing for $displayName", (identity, price) => {
            const { record } = expectRelease(identity, "ExportResources.json");
            expect(record.excerpt).toContain(identity.gamePath);
            expect(record.limitations[0]).toContain(`{{Resource|Höllars|${price}}}`);
            expect(record.limitations[0]).toContain("oldid=2827213");
        },
    );

    it("requires the artwork and the type of award, not just a same-year event or localized name", () => {
        const { record } = expectRelease(cosplayAward, "Decorations/Orbiter Decorations");
        expect(record.evidenceRole).toBe("historical_only");
        expect(record.excerpt).toContain("awarded unique decorations to the winners of each cosplay category");
        expect(record.excerpt).toContain("TennoCon2025CosplayOstronIngenuityTrophy.png");
        expect(expectRelease(artAward, "Decorations/Orbiter Decorations").record.excerpt).toContain("featured finalists of TennoCon's Art Show");
        expect(expectRelease(workmanshipAward, "ExportResources.json").record.limitations[0]).toContain("TennoCon 2026 - Solaris Workmanship Award");
        expect(index.find({ ...cosplayAward, displayName: "Tennocon 2026 - Ostron Ingenuity Award" }).kind).toBe("unverified");
        expect(index.find(item("Types/Items/ShipDecos/Tennocon2023SoundtrackBDisplay", "Display - 2023 Soundtrack")).kind).toBe("unverified");
    });

    it("binds the attendee sigil to the Xi'An event, not the identically dated general edition", () => {
        const { record } = expectRelease(xianSigil, "Sigils");
        expect(record.evidenceRole).toBe("historical_only");
        expect(record.excerpt).toContain("given to attendees");
        expect(record.excerpt).toContain("TennoVIPXian2026Sigil(SxWhite).png");
        expect(record.excerpt).not.toContain("TennoVIP2026Sigil(SxWhite).png");
    });

    it("uses the exact Prex year and the exact Hex Noggle member, not the rest of the event", () => {
        const prex = expectRelease(tennotober, "ExportResources.json");
        expect(prex.record.limitations[0]).toContain("Tennotober2026Prex.png");
        expect(prex.record.limitations[0]).toContain("Awarded for participating");
        const noggle = expectRelease(lettieNoggle, "ExportResources.json");
        expect(noggle.record.limitations[0]).toContain("awarding The Hex Noggle Collection");
        expect(noggle.record.limitations[0]).toContain("[[Lettie|Leticia Garcia]] Noggle");
        expect(index.find({ ...lettieNoggle, displayName: "Noggle Statue - Arthur Nightingale" }).kind).toBe("unverified");
    });

    it("requires the individual Prime Noggle in the published acquisition roster", () => {
        const { record } = expectRelease(baruukPrimeNoggle, "ExportResources.json");
        expect(record.limitations[0]).toContain("[[Prime]] Warframe noggles can only be obtained");
        expect(record.limitations[0]).toContain("{{WF|Baruuk Prime}} Noggle");
        expect(index.find(item("Types/Items/ShipDecos/CitrinePrimeBobbleHead", "Noggle Statue - Citrine Prime")).kind).toBe("unverified");
    });

    it("binds the recovered part and the separate Dry Dock recipe to distinct evidence", () => {
        const { record } = expectRelease(damagedRailjack, "ExportResources.json");
        expect(record.limitations[0]).toContain("which will reward a '''Fuselage''' component");
        const blueprint = expectRelease(railjackBlueprint, "ExportRecipes.json");
        expect(blueprint.record.excerpt).toContain('"resultType": "/Lotus/Types/Items/ShipFeatureItems/Railjack/RailjackHullFeatureItem"');
        expect(blueprint.record.limitations[0]).toContain("We are releasing a revised series of Blueprints (BP) in the Quest");
        expect(blueprint.record.limitations[0]).toContain("Repair_the_Railjack_Fuselage_in_the_Dry_Dock");
    });

    it.each([
        [luaMadurai, "Lua Lens Blueprint", "AttackLensOstron"],
        [eidolonNaramon, "Eidolon Lens Blueprint", "TacticLensGreater"],
    ] as const)("binds the selected-school Foundry recipe for %s to the school-neutral reward", (identity, tier, input) => {
        const { record } = expectRelease(identity, "ExportRecipes.json");
        expect(record.excerpt).toContain(`/Lotus/Upgrades/Focus/${input}`);
        expect(record.limitations[0]).toContain(`awards the school-neutral blueprint`);
        expect(record.limitations[0]).toContain(tier);
    });

    it("retains the actual school conversion as an Incursion award, not the current generic recipe", () => {
        const proof = expectRelease(convertNaramon, "Incursion");
        expect(proof.record.excerpt).toContain("Eidolon Naramon Lens Blueprint]] || 0.29%");
        expect(proof.record.excerpt).toContain("They have been removed as of {{ver|24.4}}");
        expect(proof.retirement).toEqual({ distributionAnchor: "Incursions", retiredUpdate: "Update 24.4" });
        expect(validate(convertNaramon, proof)).toEqual([]);
    });

    it("keeps a hidden playable weapon, its trinket and the quest stake separate", () => {
        const { record } = expectRelease(warPrime, "War Prime");
        expect(record.excerpt).toContain("War Prime is acquired upon crafting [[Hunhow's Trinket]]");
        expect(index.find({ ...warPrime, displayName: "Hunhow's Trinket" }).kind).toBe("unverified");
        const { record: stake } = expectRelease(trinketStake, "Tau quest stake");
        expect(stake.limitations[0]).toContain("the game's opening stack to one million {{Resource|Chips}}");
    });

    it("keeps Brysko's default animation separate from the other-frame unlock", () => {
        const { record: native } = expectRelease(bryskoDefault, "Brysko animation sets");
        const { record: unlock } = expectRelease(bryskoUnlock, "Brysko animation sets");
        expect(native.limitations[0]).toContain("Included with Brysko by default");
        expect(unlock.limitations[0]).toContain("separate unlock is for other frames");
        expect(index.find({ ...bryskoDefault, displayName: "Brysko Noble Animation Set" }).kind).toBe("unverified");
    });

    it("does not use a published January delivery schedule as confirmation of prior distribution", () => {
        const match = index.find(tennobaumBrysko);
        expect(match).toMatchObject({ kind: "unreleased_unverified", record: {
            provider: "de_official", evidenceRole: "supports_identity_only", excerpt: expect.stringContaining("sent to your in-game Inbox on January 6"),
        } });
        expect(getNonPlayableRecordInfo(tennobaumBrysko.canonicalId)).toMatchObject({
            status: "unreleased_unverified", label: "Scheduled Tennobaum Reward", reopenOnUtc: "2027-01-06",
            evidenceUrl: "https://wiki.warframe.com/w/Tennobaum?oldid=2828628#2026",
        });
        expect(validate(tennobaumBrysko, match)).toEqual([]);
        const armor = index.find(sigmaShoulder);
        expect(armor).toMatchObject({ kind: "unreleased_unverified", record: {
            evidenceRole: "supports_identity_only", excerpt: expect.stringContaining("The Sigma Solstice Armor Set"),
        } });
        const { record } = expectRelease(anniversaryEmblem, "ExportCustoms.json");
        expect(record.limitations[0]).toContain("TennoGen Decennial Sigil, Glyph, and Emblem as free Rewards");
    });

    it("binds the quest's store delivery handle without crediting an unlisted wrapper", () => {
        const delivered = expectRelease(catalystDelivery, "ExportKeys.json");
        expect(delivered.record.excerpt).toContain('"rewardType": "RT_STORE_ITEM"');
        expect(delivered.record.excerpt).toContain(catalystDelivery.gamePath);
        expect(delivered.record.limitations[0]).toContain("Stolen Dreams#Arcane_Machine:_Alator_(Mars)");
        expect(index.find({ ...catalystDelivery, displayName: "Orokin Reactor Blueprint (Store Delivery Wrapper)" }).kind).toBe("unverified");
    });

    it("binds the exact decoration to the published bundle, activity or personal inbox", () => {
        expect(expectRelease(ostronBlue, "ExportResources.json").record.limitations[0]).toContain("its blue rug");
        expect(index.find({ ...ostronBlue, displayName: "Ostron Verru Rug" }).kind).toBe("unverified");
        expect(expectRelease(peelyFrame, "ExportResources.json").record.limitations[0]).toContain("selected Chromatic sticker appearance");
        expect(expectRelease(artShowcase, "TennoCon 2026 inbox").record.excerpt).toContain("Community Art Showcase Award has been added to your account");
        expect(expectRelease(lament, "Operation: Atramentum").record.excerpt).toContain("Lament Emote|Nightmare Tatters|90");
    });

    it.each([
        [kimBicycle, "auto-granted", "DIRECTGIFTZ Gift"],
        [coldPix, "auto-granted", "Peely Pak Sticker"],
        [emissaryCred, "event-or-promo", "Seasonal Nightwave Cred"],
        [nightwaveOrnament, "event-or-promo", "Nightwave Cred Offering"],
        [historicalTumor, "retired", "Retired Jordas Verdict Scan"],
        [ostronBlue, "market-cosmetic", "Ostron Rug Collection"],
        [peelyFrame, "inherent", "Configured Peely Pix Display"],
        [appetite, "inherent", "Helminth Metamorphosis Unlock"],
        [damagedRailjack, "quest-one-time", "Rising Tide Repair Stage"],
        [eidolonNaramon, "inherent", "School-Specific Focus Lens Recipe"],
        [teacherTone, "auto-granted", "Steel Path Somachord Tone"],
        [proteaTone, "event-or-promo", "Varzia Somachord Tone"],
        [warPrime, "auto-granted", "Craft Hunhow’s Trinket"],
        [laith, "inherent", "Laith Turret Family"],
        [tennotober, "event-or-promo", "Tennotober Participation Award"],
        [wrongWolfHood, "event-or-promo", "Historical Nightwave Mis-offer"],
        [staleBarrel, "event-or-promo", "Historical Duplicate Barrel Blueprint"],
    ] as const)("ships the evidence-backed disposition for %s", (identity, status, label) => {
        expect(runtimeDispositions()[identity.canonicalId]).toMatchObject({ status, label,
            evidenceLinks: [expect.objectContaining({ url: expect.stringMatching(/^https:/), revision: expect.any(String) })],
        });
    });

    it("ships the archived Incursion recipe without making it available as a current Bounty drop", () => {
        expect(runtimeDispositions()[convertNaramon.canonicalId]).toMatchObject({
            status: "retired", label: "Retired Incursion Lens Conversion",
            evidenceLinks: [expect.objectContaining({ url: expect.stringContaining("/Incursion?oldid=2802632") })],
        });
    });

    it("binds the Nightwave helmet offer to the recipe with the exact published ingredients", () => {
        const { record } = expectRelease(macak, "ExportRecipes.json");
        expect(record.limitations[0]).toContain("|build1       = Alloy Plate");
        expect(index.find(macakSibling).kind).toBe("unverified");
    });

    it("uses the publisher's Orion offer for the exact palette form", () => {
        const { record } = expectRelease(orionPalette, "ExportFlavour.json");
        expect(record.limitations[0]).toContain("Both the Sirius and Orion palette may be obtained");
        expect(record.excerpt).toContain(orionPalette.gamePath);
        expect(index.find({ ...orionPalette, displayName: "Sirius" }).kind).toBe("unverified");
    });

    it("binds the newspaper spelling difference by the exact case reward, not the shop's newspaper stack", () => {
        const { alias, record } = expectRelease(haulersDebt, "The Fornax Informer");
        expect(alias).toBe("The Hauler's Debt Newspaper Display");
        expect(record.excerpt).toContain("Solve the case of The Hauler's Debt.");
    });

    it.each(tatters)("applies DE's explicit individual-tatter announcement to $gamePath", (identity) => {
        const { record } = expectRelease(identity, "DE Classroom Supplies");
        expect(record).toMatchObject({
            permanentUrl: "https://forums.warframe.com/topic/1527298-update-4410-iceblade-of-narin-the-icebind/",
            revision: expect.stringMatching(/^wfcd-patchlogs:commit:[0-9a-f]{40}$/),
            excerpt: expect.stringContaining("Each individual Tatter is available separately"),
        });
        expect(record.limitations).toContainEqual(expect.stringContaining(`ExportResources.json#${identity.gamePath}`));
    });

    it.each(zephyrUi)("verifies $displayName as an exact bundle member, not as a standalone price", (identity) => {
        const { record } = expectRelease(identity, "Wiki Market bundle");
        expect(record).toMatchObject({
            permanentUrl: "https://wiki.warframe.com/w/Zephyr_Harrier_Collection?oldid=2793801",
            excerpt: expect.stringContaining(`[[Settings/Interface|${identity.displayName}]]`),
        });
        expect(record.excerpt).toContain("can be bought from the market for {{pc|225}}");
        expect(record.excerpt).not.toContain("{{pc|50}}");
    });

    it.each(lunarPreloads)("reports future Lunar Renewal metadata without using it as release evidence: %s", (identity) => {
        const match = index.find(identity);
        expect(match).toMatchObject({ kind: "unreleased_unverified", record: { evidenceRole: "supports_identity_only" } });
        if (match.kind !== "unreleased_unverified") throw new Error("Expected preloaded secret record");
        expect(match.record.excerpt).toContain(`"uniqueName": "${identity.gamePath}"`);
        expect(match.record.excerpt).toContain('"codexSecret": true');
        expect(match.record.excerpt).toContain('"imageName":');
        expect(getNonPlayableRecordInfo(identity.canonicalId)).toMatchObject({
            status: "unreleased_unverified", label: "Preloaded Lunar Renewal Cosmetic", reopenOnUtc: "2027-02-01",
        });
        expect(validate(identity, match)).toEqual([]);
        const falselyReleased: PassBReleaseMatch = { kind: "released", source: match.source, record: match.record };
        expect(validate(identity, falselyReleased).map(({ code }) => code)).toEqual(["missing_affirmative_release_evidence"]);
    });
});

describe("non-exact release matches", () => {
    it("does not transfer a public scan to a secret agent with the same localized Turret name", () => {
        expectRelease(publicTurret, "ExportEnemies.json");
        const sharedName = { ...secretAgent, displayName: "Turret", aliases: [secretAgent.gamePath] };
        expect(index.find(sharedName)).toMatchObject({ kind: "unverified", reason: expect.stringContaining("Secret Codex row") });
        expect(index.find(secretFish).kind).toBe("unverified");
        expect(validate(sharedName, index.find(sharedName)).map(({ code }) => code)).toEqual(["missing_affirmative_release_evidence"]);
    });

    it("corroborates the exact historical Zealot Herald scan without transferring it to an avatar", () => {
        const gamePath = "/Lotus/Types/Enemies/Infested/SpecialEvents/ArloZealotGunAgent";
        const herald = { canonicalId: `scan:${gamePath}`, gamePath, displayName: "Zealot Herald" };
        const match = index.find(herald);
        expect(match).toMatchObject({ kind: "released", record: {
            permanentUrl: "https://wiki.warframe.com/w/Module:Enemies/data/infestation?oldid=2834445",
            excerpt: expect.stringContaining(`InternalName = "${gamePath}"`),
            limitations: [expect.stringContaining("Zealot_Herald?oldid=2669213")],
        } });
        expect(validate(herald, match)).toEqual([]);
        const avatarPath = gamePath.replace(/Agent$/, "Avatar");
        expect(index.find({ ...herald, gamePath: avatarPath, canonicalId: `scan:${avatarPath}` }).kind).toBe("unverified");
    });

    it("does not reuse a released species, a trophy listing, or a base Acolyte's Codex entry", () => {
        const rawFishBlueprint = item("Types/Items/Fish/Eidolon/DayCommonFishAItemLargeBlueprint", "Mawfish Blueprint");
        const alternateTorment = scan("Types/Enemies/Tau/CoH/Acolytes/CoHControlAcolyteAvatar");
        expect(index.find(rawFishBlueprint).kind).toBe("unverified");
        expect(index.find(alternateTorment)).toMatchObject({ kind: "unverified", reason: expect.stringContaining("Secret Codex row") });
    });

    it("will not use the recovered shop table under a different Wiki fingerprint or with another asset's icon", () => {
        const pinned = corpus.getPageObservation("warframe_wiki", "Kinemantik Instant Messenger")!;
        const lookup = (sha256: string, icon: string) => buildPassBReleaseCorroboration({ identities: [kimBicycle],
            getWikiPage: (title) => title === pinned.resolvedTitle ? { ...pinned, sha256 } : null,
            publicExport: { ...exportPin, files: [{ name: "ExportResources.json", text: JSON.stringify({
                [kimBicycle.gamePath]: { name: "/Lotus/Language/Gifts/Bicycle", icon, productCategory: "MiscItems",
                    parentName: "/Lotus/Types/Items/MiscItems/ResourceItem", excludeFromMarket: true },
            }) }, { name: "dict.en.json", text: JSON.stringify({ "/Lotus/Language/Gifts/Bicycle": "KineBasik<RETRO_TM> Bicycle" }) }] },
        });
        const iconRoot = "/Lotus/Interface/Icons/StoreIcons/MiscItems/Gifts/";
        expect(lookup(fingerprint, `${iconRoot}Bicycle.png`).find(kimBicycle).kind).toBe("unverified");
        expect(lookup(pinned.sha256!, `${iconRoot}PizzaBox.png`).find(kimBicycle).kind).toBe("unverified");
    });

    it("never takes a NIGHTMARE avatar or a matching display name when STANDARD is not public", () => {
        const exportRow = (name: string, text: unknown) => ({ name, text: JSON.stringify(text) });
        const source = buildPassBReleaseCorroboration({ identities: [agent, avatar], publicExport: { ...exportPin, files: [
            exportRow("ExportEnemies.json", {
                agents: { [agent.gamePath]: { avatarTypes: { NIGHTMARE: avatar.gamePath } } },
                avatars: { [avatar.gamePath]: { name: "Void Shade", codexSecret: false, codexScansRequired: 5 } },
            }),
        ] } });
        expect(source.find({ ...agent, displayName: "Void Shade" })).toMatchObject({ kind: "unverified", reason: expect.stringContaining("STANDARD") });
    });

    it.each([
        [conversion, "ExportRecipes.json", '"buildTime": 0', "Additional Stat-to-Stateless Helmet recipes have been added to the Market"],
        [researchBatch, "ExportRecipes.json", '"num": 100', "The reusable blueprints for 100x Air Support Charges"],
        [cintaGrip, "ExportRecipes.json", '"consumeOnUse": true', "a chance of a {{Weapon|Cinta}} main or part blueprint"],
        [parallax, "ExportRecipes.json", '"creditsCost": 70000', "the main blueprint can be purchased from the Market"],
        [animationUnlock, "ExportFlavour.json", '"platinumCost": 50', "Each Stance is unlocked with Platinum"],
    ] as const)("requires real publication of the exact exported form: %s", (identity, source, field, quote) => {
        const { record, alias } = expectRelease(identity, source);
        expect(alias).toBe(identity.gamePath);
        expect(normalizeLf(readFileSync(new URL(source, exportFolder), "utf8"))).toContain(record.excerpt);
        expect(record.excerpt).toContain(field);
        expect(record.limitations[0]).toContain(quote);
    });

    it.each([
        [twinVipers, "Blueprints and components are a potential [[Invasion]] reward"],
        [snipetron, "This weapon's blueprint and parts can currently be found as [[Invasion]] rewards."],
    ] as const)("ties an Invasion blueprint to its own variant's raw recipe: %s", (identity, excerpt) => {
        const { record } = expectRelease(identity, "ExportRecipes.json");
        expect(record.excerpt).toContain(identity.gamePath);
        expect(record.limitations).toContainEqual(expect.stringContaining(excerpt));
        expect(index.find({ ...identity, displayName: identity.displayName.replace(/ (?:Wraith|Vandal) Blueprint$/, " Blueprint") }).kind).toBe("unverified");
    });

    it.each([
        [goldKavat, "Luminous Brilliance Bundle", "Gold Lucky Kavat decoration<br>(bundle only)"],
        [lotusPoster, "We Are Seasons' Poster Series", "ThisIsWhatYouArePoster.png"],
        [tauEmblem, "Tau (Quest)", "[[Emblem|Tau Emblem]]"],
    ] as const)("uses the exact published bundle member or quest reward: %s", (identity, source, excerpt) => {
        const { record } = expectRelease(identity, source);
        expect(record.excerpt).toContain(excerpt);
        expect(index.find({ ...identity, displayName: "A different item" }).kind).toBe("unverified");
    });

    it.each(questUnlocks)("binds original quest unlock distribution and withdrawal: %s", (identity, publication, source, retiredUpdate) => {
        const { record, retirement } = expectRelease(identity, source);
        expect(record.evidenceRole).toBe("historical_only");
        expect(record.excerpt).toContain(publication);
        expect(retirement?.retiredUpdate).toBe(retiredUpdate);
        expect(record.excerpt).toContain(identity.gamePath);
        expect(index.find({ ...identity, displayName: identity.displayName.replace(/ Blueprint$/, "") }).kind).toBe("unverified");
    });

    it("distinguishes the current reusable Distilling blueprint packs from the historical Prime Vault offer", () => {
        const { record, retirement } = expectRelease(distillingPrime, "ExportRecipes.json");
        expect(record.evidenceRole).toBe("supports_release");
        const evidence = record.limitations.join("\n");
        expect(evidence).toContain("Prime Legends#Varzia");
        expect(evidence).toContain("{{WF|Mag Prime}}\n** [[Distilling Extractor]] Prime");
        expect(evidence).toContain("{{WF|Rhino Prime}}\n** [[Distilling Extractor]] Prime");
        expect(retirement).toBeUndefined();

        const priorOnly = loadPassBReleaseCorroboration(repo, {
            getLuaModule: (...args) => corpus.getLuaModule(...args),
            getPageObservation: (provider, title) => title === "Prime Legends" ? null : corpus.getPageObservation(provider, title),
        }, [distillingPrime]).find(distillingPrime);
        expect(priorOnly).toMatchObject({ kind: "released", record: { evidenceRole: "historical_only" } });
    });

    it("does not transfer a roster to a conversion, another output, or an unlisted entitlement", () => {
        const hiddenPublication: Readonly<Record<string, true>> = { "Arcane Helmet": true, "Air Support Charges": true, "Animation Set": true };
        const noPublication = loadPassBReleaseCorroboration(repo, {
            getLuaModule: (...args) => corpus.getLuaModule(...args),
            getPageObservation: (provider, title) => hiddenPublication[title] ? null : corpus.getPageObservation(provider, title),
        }, [helm, conversion, foundryDefault, researchBatch, animationUnlock]);
        for (const identity of [conversion, researchBatch, animationUnlock]) expect(noPublication.find(identity).kind).toBe("unverified");
        expect(index.find({ ...dojoRecipe, gamePath: warframeRecipe.gamePath }).kind).toBe("unverified");
    });

    it("uses the separately published Nightwatch scan without transferring it to EXIMUS or RARE sightings", () => {
        const { record, scanAvatarPath } = expectRelease(nightwatch, "Module:Enemies/data/grineer");
        expect(record.excerpt).toContain(`InternalName = "${nightwatch.gamePath}"`);
        expect(record.excerpt).toContain("Scans = 20");
        expect(record.limitations[0]).toContain("allowing players to scan them.");
        expect(scanAvatarPath).toBe("/Lotus/Types/Enemies/Grineer/AIWeek/Avatars/NightWatchShieldLancerAvatar");
        // Wiki and export counts differ for Powerclaw. The exact encounter
        // establishes a scan, not either numeric requirement as current.
        const powerclaw = expectRelease(nightwatchPowerclaw, "Module:Enemies/data/grineer");
        expect(powerclaw.scanAvatarPath).toBe("/Lotus/Types/Enemies/Grineer/AIWeek/Avatars/NightwatchPowerfistAvatar");
        expect(powerclaw.record.limitations[0]).toContain("not a verified current requirement");

        for (const variant of [...nightwatchEximusScans, nightwatchRareScan]) {
            expect(index.find(variant).kind, variant.gamePath).toBe("unverified");
        }
    });

    it("rejects the hidden standalone price and a nearby picture without exact bundle membership", () => {
        const background = zephyrUi[0]!;
        const original = corpus.getPageObservation("warframe_wiki", "Zephyr Harrier Collection")!;
        const withoutMembership = { ...original, fullAcquisitionSections: original.fullAcquisitionSections.map((section) => ({
            ...section,
            wikitext: section.wikitext.replace("<br>[[Settings/Interface|Zephyr Harrier Background]]", ""),
        })) };
        const lookup = buildPassBReleaseCorroboration({
            identities: [background],
            publicExport: { ...exportPin, files: [{ name: "ExportFlavour.json", text: JSON.stringify({
                [background.gamePath]: { name: background.displayName, base: "/EE/Types/Engine/UIBackground", excludeFromMarket: true, platinumCost: 50 },
            }) }] },
            getWikiPage: (title) => title === original.resolvedTitle ? withoutMembership : null,
        });
        expect(lookup.find(background).kind).toBe("unverified");
    });

    it("does not transfer Helamek's priced card to a same-name prop with a different raw ID", () => {
        const wrongId = item("Types/Items/ShipDecos/TauFornax/PlayingCardAceBloomProp", fornaxCard.displayName);
        const lookup = buildPassBReleaseCorroboration({
            identities: [wrongId],
            warframeItems: { ...exportPin, text: JSON.stringify([{ uniqueName: wrongId.gamePath, name: wrongId.displayName, type: "Ship Decoration" }]) },
            getWikiPage: (title) => corpus.getPageObservation("warframe_wiki", title),
            vendorOfferIds: { "syndicate_fornax_alliance::helamek::Ace Of Blooms Decoration": fornaxCard.canonicalId },
        });
        expect(lookup.find(wrongId).kind).toBe("unverified");
    });

    it("does not release a craftable decoration from a same-title recipe in a different material pool", () => {
        const names = ["Reeking Puffball", "Ironwood", "Thorn Tooth"];
        const ingredients = names.map((_, slot) => ({ ItemType: `/Lotus/Types/Items/MushroomJournal/Mushroom${slot}`, ItemCount: 10 }));
        const resources = Object.fromEntries<{ name: string; productCategory?: string }>(
            ingredients.map(({ ItemType }, slot) => [ItemType, { name: names[slot]! }]),
        );
        resources[caveArt.gamePath] = { name: caveArt.displayName, productCategory: "ShipDecorations" };
        const lookup = buildPassBReleaseCorroboration({
            identities: [caveArt],
            publicExport: { ...exportPin, files: [
                { name: "ExportResources.json", text: JSON.stringify(resources) },
                { name: "ExportRecipes.json", text: JSON.stringify({
                    "/Lotus/Types/Recipes/SolarisRecipes/Nokko/NokkoMushroomScrawlCBlueprint": {
                        resultType: caveArt.gamePath, buildTime: 3600, buildPrice: 3500, num: 1, ingredients,
                    },
                }) },
            ] },
            getWikiPage: (title) => corpus.getPageObservation("warframe_wiki", title),
        });
        expect(lookup.find(caveArt).kind).toBe("unverified");
    });

    it("does not infer weapon bases or future preloads from a generic or secret name alone", () => {
        const unknown = item("Weapons/Tenno/Akimbo/UnreviewedPistol", "Pistol");
        const child = item("Weapons/Tenno/Pistols/KnownPistol", "Known Pistol");
        const otherPreload = item("Types/Items/Emotes/LNY2027Example", "Example Emote");
        const lookup = buildPassBReleaseCorroboration({
            identities: [unknown, child, otherPreload],
            publicExport: { ...exportPin, files: [
                { name: "ExportVirtuals.json", text: JSON.stringify({ [unknown.gamePath]: { parentName: "/Lotus/Weapons/Tenno/Pistol/LotusPistol" } }) },
                { name: "ExportWeapons.json", text: JSON.stringify({ [child.gamePath]: { parentName: unknown.gamePath, name: child.displayName } }) },
            ] },
            warframeItems: { ...exportPin, text: JSON.stringify([{ uniqueName: otherPreload.gamePath, name: otherPreload.displayName,
                type: "Emotes", codexSecret: true, description: "Lunar Renewal" }]) },
        });
        expect(lookup.find(unknown).kind).toBe("unverified");
        expect(lookup.find(otherPreload).kind).toBe("unverified");
    });

    it("does not use a standard item for a primed variant even when the base name is supplied as an alias", () => {
        expect(index.find({ ...warframeRecipe, variant: "primed", displayName: "Primed Banshee Blueprint", aliases: [warframeRecipe.displayName] }).kind).toBe("unverified");
    });
});
