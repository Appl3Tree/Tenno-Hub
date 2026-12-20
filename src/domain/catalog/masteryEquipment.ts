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
import { isOverLevelWeapon } from "./overLevelWeapons";

type Equipment = { uniqueName?: string; masterable?: boolean; type?: string };
const thresholds = new Map<string, number>();
const frameScalePaths = new Set<string>();
const necramechPaths = new Set<string>();
function register(entries: Equipment[], threshold: number) {
    for (const entry of entries) {
        if (!entry.uniqueName || !entry.masterable || /component/i.test(entry.type ?? "") ||
            isOverLevelWeapon(entry.uniqueName)) continue;
        thresholds.set(entry.uniqueName, threshold);
    }
}
for (const entries of [warframes, archwing, pets, sentinels]) {
    register(entries, 900_000);
    for (const entry of entries) if (entry.uniqueName && entry.masterable) frameScalePaths.add(entry.uniqueName);
}
for (const entries of [primary, secondary, melee, archguns, archmelee, companionWeapons]) register(entries, 450_000);
for (const entry of warframes) {
    if (entry.uniqueName && entry.masterable && /EntratiMech/i.test(entry.uniqueName)) necramechPaths.add(entry.uniqueName);
}
for (const plexusPath of [
    "/Lotus/Types/Game/CrewShip/Railjack/DefaultHarness",
    "/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness",
]) {
    thresholds.set(plexusPath, 900_000);
    frameScalePaths.add(plexusPath);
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
