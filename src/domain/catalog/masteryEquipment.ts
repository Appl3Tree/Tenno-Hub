import warframes from "../../../external/warframe-items/raw/Warframes.json";
import primary from "../../../external/warframe-items/raw/Primary.json";
import secondary from "../../../external/warframe-items/raw/Secondary.json";
import melee from "../../../external/warframe-items/raw/Melee.json";
import archwing from "../../../external/warframe-items/raw/Archwing.json";
import archguns from "../../../external/warframe-items/raw/Arch-Gun.json";
import archmelee from "../../../external/warframe-items/raw/Arch-Melee.json";
import pets from "../../../external/warframe-items/raw/Pets.json";
import sentinels from "../../../external/warframe-items/raw/Sentinels.json";
import companionWeapons from "../../../external/warframe-items/raw/SentinelWeapons.json";
import misc from "../../../external/warframe-items/raw/Misc.json";
import { isOverLevelWeapon } from "./overLevelWeapons";

type Equipment = { uniqueName?: string; masterable?: boolean; type?: string };
const thresholds = new Map<string, number>();
const frameScalePaths = new Set<string>();
const necramechPaths = new Set<string>();

function isMasterableModularPrimaryPart(entry: Equipment): boolean {
    const p = entry.uniqueName ?? "";
    if (!p) return false;
    // Kitgun Chambers (Barrels), Zaw Strikes (Tips, excluding PvPVariant), K-Drive Boards (Decks), Amp Prisms (Barrels)
    if (/\/ModularMelee.*\/Tips?\/(?!PvPVariant)/i.test(p)) return true;
    if (/\/(?:SUModularSecondarySet1|InfKitGun)\/Barrels?\/.*Barrel.*Part$/i.test(p)) return true;
    if (/\/HoverboardParts\/PartComponents\/.*Deck$/i.test(p)) return true;
    if (/\/OperatorAmplifiers\/.*\/Barrel\/.*BarrelPart/i.test(p)) return true;
    return false;
}

function register(entries: Equipment[], threshold: number) {
    for (const entry of entries) {
        if (!entry.uniqueName || isOverLevelWeapon(entry.uniqueName)) continue;
        const isModular = isMasterableModularPrimaryPart(entry);
        if (!entry.masterable && !isModular) continue;
        if (!isModular && /component/i.test(entry.type ?? "")) continue;
        thresholds.set(entry.uniqueName, threshold);
    }
}
for (const entries of [warframes, archwing, pets, sentinels]) {
    register(entries, 900_000);
    for (const entry of entries) if (entry.uniqueName && entry.masterable) frameScalePaths.add(entry.uniqueName);
}
for (const entries of [primary, secondary, melee, archguns, archmelee, companionWeapons]) register(entries, 450_000);
for (const entry of misc as Equipment[]) {
    if (!entry.uniqueName) continue;
    if (/\/HoverboardParts\/PartComponents\/.*Deck$/i.test(entry.uniqueName)) {
        thresholds.set(entry.uniqueName, 900_000);
        frameScalePaths.add(entry.uniqueName);
    } else if (isMasterableModularPrimaryPart(entry)) {
        thresholds.set(entry.uniqueName, 450_000);
    }
}
for (const entry of warframes) {
    if (entry.uniqueName && entry.masterable && /EntratiMech/i.test(entry.uniqueName)) necramechPaths.add(entry.uniqueName);
}
// Khora's Venari & Venari Prime (6,000 MP each per Warframe Wiki Mastery Rank > Total Mastery) and Railjack Plexus
for (const frameScalePath of [
    "/Lotus/Types/Game/CrewShip/Railjack/DefaultHarness",
    "/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness",
    "/Lotus/Powersuits/Khora/Kavat/KhoraKavatPowerSuit",
    "/Lotus/Powersuits/Khora/Kavat/KhoraPrimeKavatPowerSuit",
]) {
    thresholds.set(frameScalePath, 900_000);
    frameScalePaths.add(frameScalePath);
}
// Infested Kitgun Chambers (Sporelacer / Vermisplicer) & Mote Amp / Sirocco
for (const weaponScalePath of [
    "/Lotus/Weapons/Infested/Pistols/InfKitGun/Barrels/InfBarrelBeam/InfModularBarrelBeamPart",
    "/Lotus/Weapons/Infested/Pistols/InfKitGun/Barrels/InfBarrelEgg/InfModularBarrelEggPart",
    "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingBarrel",
]) {
    thresholds.set(weaponScalePath, 450_000);
}

export type EquipmentMasteryScale = {
    affinityBase: 500 | 1000;
    masteryPointsPerRank: 100 | 200;
    maxRank: 30 | 40;
};

/** Catalog-derived affinity and mastery scale, including rank-40 gear. */
export function getEquipmentMasteryScale(path: string): EquipmentMasteryScale | undefined {
    if (!thresholds.has(path) && !isOverLevelWeapon(path)) return undefined;
    const frameScale = frameScalePaths.has(path) || necramechPaths.has(path);
    return {
        affinityBase: frameScale ? 1000 : 500,
        masteryPointsPerRank: frameScale ? 200 : 100,
        maxRank: isOverLevelWeapon(path) || necramechPaths.has(path) ? 40 : 30,
    };
}

/** Unknown and rank-40 equipment require separate evidence of mastery. */
export function getEquipmentMasteryThreshold(path: string): number | undefined {
    return thresholds.get(path);
}
