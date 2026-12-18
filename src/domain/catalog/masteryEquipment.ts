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
function register(entries: Equipment[], threshold: number) {
    for (const entry of entries) {
        if (!entry.uniqueName || !entry.masterable || /component/i.test(entry.type ?? "") ||
            isOverLevelWeapon(entry.uniqueName)) continue;
        thresholds.set(entry.uniqueName, threshold);
    }
}
for (const entries of [warframes, archwing, pets, sentinels]) register(entries, 900_000);
for (const entries of [primary, secondary, melee, archguns, archmelee, companionWeapons]) register(entries, 450_000);
thresholds.set("/Lotus/Types/Game/CrewShip/Railjack/DefaultHarness", 900_000);

/** Unknown and rank-40 equipment require separate evidence of mastery. */
export function getEquipmentMasteryThreshold(path: string): number | undefined {
    return thresholds.get(path);
}
