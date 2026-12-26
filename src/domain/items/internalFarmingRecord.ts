import { isAdversaryBlueprintWrapperId } from "../catalog/adversaryBlueprintWrappers";

/** Mission keys, Nightwave challenge definitions, and adversary Foundry delivery wrappers are internal game records. */
const INTERNAL_ENGINE_STUB_RE = new RegExp(
    "^items:/Lotus/(?:"
    + "StoreItems/Types/Items/FusionTreasures/"
    + "|StoreItems/Types/Recipes/"
    + "|StoreItems/Types/Items/MiscItems/(?:Kuva|UtilityUnlocker)$"
    + "|StoreItems/Upgrades/Mods/(?:FusionBundles|Fusers|Randomized)/"
    + "|Upgrades/Mods/FusionBundles/"
    + "|Types/StoreItems/Boosters/(?:Affinity|ModDropChance|ResourceDropChance)BoosterStoreItem$"
    + "|Types/StoreItems/Packages/MegaPrimeVault/LastChanceItem[ABC]$"
    + "|Types/Gameplay/1999Wf/Quest/LoanerWeaponsItem$"
    + "|Types/Gameplay/1999Wf/Resources/HexSyndicateDogTag$"
    + "|Types/Gameplay/EntratiLab/Resources/EntratiLabDogTag$"
    + "|Types/Gameplay/TauFornax/Resources/TauFornaxDogTagBase$"
    + "|Types/Gameplay/Zariman/Resources/ZarimanDogTag$"
    + "|Types/Items/DangerRoom/DangerRoomTile$"
    + "|Types/Items/Deimos/EntratiFragmentBase$"
    + "|Types/Items/MiscItems/(?:PhotoboothTile|TNWArchonItemBase)$"
    + "|Types/Items/Plants/MiscItems/PlantItem$"
    + "|Types/Items/Research/DojoColors/GenericDojoColorPigment$"
    + "|Types/Items/ShipFeatureItems/(?:AdvancedOrdisFeatureItem|AlchemyRoomFeatureItem|FoundryConcurrentBuildFormaFeatureItem|MarketTier(?:One|Two)FeatureItem)$"
    + "|Types/Items/UnlockArbitrationKeyItem$"
    + "|Types/Items/ShipFeatureItems/ShipFeatureItem$"
    + "|Types/Items/SyndicateDogTags/(?:AutoSharedDogTag|DogTag|MuseumDogTag|NoraDogTag)$"
    + "|Types/Game/KubrowPet/DistillPrintRecipe$"
    + "|Types/Game/Nemesis/KuvaLich/Captured(?:CorpusLich|GrineerLich|Infested(?:DJRom|DrillBit|HardDrive|Lich|Packet|Zeke))Token$"
    + "|Types/Keys/KelaKeys/[^/]+$"
    + "|Types/Keys/KahlMissions/KahlCrewshipEarthKey$"
    + "|Types/Keys/1999PlayableDemo/[^/]+$"
    + "|Types/Keys/VorsPrize/[^/]+$"
    + "|Types/Restoratives/Liset(?:AmmoDrop|BlackHole|LaserTurret|Shield)$"
    + "|Types/Restoratives/Consumable/BaseSpearFishingSpear$"
    + "|Types/Restoratives/Conservation/UpgradedAnimalLureGearItem$"
    + "|Types/Recipes/Weapons/BratonBlueprint$"
    + "|Types/Friendly/Pets/(?:CreaturePets/LotusGildCreaturePetBlueprint|MoaPets/LotusGildMoaPetBlueprint|ZanukaPets/ZanukaPet[ABC]PowerSuit)$"
    + "|Types/Vehicles/Hoverboard/LotusGildHoverboardBlueprint$"
    + "|Weapons/Ostron/Melee/(?:LotusGildWeaponBlueprint|ModularMelee01/Tip/PvPVariantTip(?:One|Two|Three|Four|Five|Six))$"
    + "|Weapons/Sentients/OperatorAmplifiers/OperatorGildAmp(?:Fortuna)?Blueprint$"
    + "|Weapons/SolarisUnited/LotusGild(?:Infested)?KitgunBlueprint$"
    + "|Weapons/Tenno/Melee/(?:Polearms/DaxDuviriPolearm/DaxDuviriPolearmSpearPlayerWeapon|Swords/DaxDuviriTwoHandedKatana/DaxDuviriTwoHandedKatanaPlayerWeapon)$"
    + ")",
);

export function isInternalFarmingRecord(id: string, displayName?: string | null, sources: readonly string[] = []): boolean {
    return INTERNAL_ENGINE_STUB_RE.test(id)
        || /^(?:items|mods):\/Lotus\/Upgrades\/CosmeticEnhancers\/Utility\/NoCostCastChanceAbility[1-4]Listener$/.test(id)
        || id === "items:/Lotus/Types/Keys/FairyQuest/FairyQuestKeyChain"
        || id === "items:/Lotus/Types/Keys/FairyQuestKeyBlueprint"
        || /^\[HC\]/i.test(displayName?.trim() ?? "")
        || id === "items:/Lotus/Powersuits/PowersuitAbilities/Helminth"
        || id === "items:/Lotus/Types/Keys/1999Quest/1999QuestBaseKey"
        || /^items:\/Lotus\/Types\/Challenges\/Seasons\//.test(id)
        || isAdversaryBlueprintWrapperId(id)
        || sources.some((source) => source === "data:system/set-bonus-record" || source === "data:unobtainable/dev-only");
}

/** Orion is the alternate primary form of the same Sirius & Orion Warframe.
 * The two form IDs are retained for identity fidelity. Update 43 describes one
 * shared Warframe slot and a selectable primary son.
 * https://www.warframe.com/en/patch-notes/pc/43-0-0
 */
export function isInherentFarmingRecord(id: string): boolean {
    return id === "items:/Lotus/Powersuits/SiriusOrion/OrionSuit"
        || id === "items:/Lotus/Powersuits/Brysko/BryskoRevolver"
        || id === "items:/Lotus/Weapons/Tenno/Bayonet/TnBayonetMeleeWeapon"
        || id === "items:/Lotus/Types/Items/Ships/DefaultShip"
        || id === "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingChassis"
        || id === "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingGrip";
}

/** Ability override recipes target ability definitions, not inventory items. */
export function getAbilityOverrideResult(id: string, raw: unknown): string | null {
    if (!id.startsWith("items:/Lotus/Types/Recipes/AbilityOverrides/") || !raw || typeof raw !== "object") return null;
    const data = (raw as { data?: unknown }).data;
    if (!data || typeof data !== "object") return null;
    const { ProductCategory, resultItemType } = data as { ProductCategory?: unknown; resultItemType?: unknown };
    return ProductCategory === "Recipes" && typeof resultItemType === "string"
        && /^\/Lotus\/Powersuits\/(?:[^/]+\/Abilities\/[^/]+|PowersuitAbilities\/[^/]+)Ability$/.test(resultItemType)
        ? resultItemType : null;
}

/** LevelKeys identify mission launches. Quest stages, tests and alerts are not inventory rewards. */
export function isMissionLaunchDescriptor(id: string, categories: readonly string[]): boolean {
    if (id === "items:/Lotus/Types/Gameplay/ErisMortem/ErisMortemMissionKey") return true;
    if (!categories.includes("LevelKeys") || !id.startsWith("items:/Lotus/Types/Keys/")) return false;
    const path = id.slice("items:/Lotus/Types/Keys/".length);
    return /Quest|TestKey|TacAlert|^WeeklyMissions\/|^1999Missions\/|^JadeShadowsPart2Constellations\/|^TauPrequel\/|^KahlMissions\/|^NokkoColony\/|^DuviriMITW\/|^TauPrologue\/|^ColonistRescue|^DuviriLandscape|^DuviriWF$|^EventKeyOrokinDerelictSabotage|^ForestHaloweenCacheExterminate$|^FrameFighter|^GalleonRobberyAlert|^InfestedCorpusHiveEventKey$|^JadeShadowsEventMission$|^LanternEndlessEventKey|^MechSurvival|^NewPlayerExperienceTest$|^ProjectSinister|^RailjackKeyHuntMission$|^RelayReconstructionKeys\/|^ShadowgrapherEventMission$|^SortieBossKey|^StalkerHideoutKey$|^Dojo(?:CustomObstacleCourse|Duel)Key$/i.test(path);
}

/** The Tower Void Keys were replaced by Relics in Specters of the Rail. */
export function isRetiredTowerKey(id: string, categories: readonly string[]): boolean {
    if (!categories.includes("LevelKeys")) return false;
    return /^items:\/Lotus\/Types\/Keys\/(?:OrokinTowerKeys\/|OrokinTowerSurvivalT3Key$|OrokinCaptureKey[A-C]$|OrokinDefenseKey[A-C]$|OrokinKey[A-E]$|OrokinMobileDefenseKey[A-C]$|DevilTower\/DevilTowerKey$|CorpusCaptureKey$)/.test(id);
}
