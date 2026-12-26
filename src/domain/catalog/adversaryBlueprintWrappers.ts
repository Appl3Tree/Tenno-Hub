/**
 * Internal Digital Extremes Foundry-delivery recipe wrappers for Kuva & Tenet
 * adversary weapons (all `excludeFromMarket: true` in ExportRecipes.json).
 *
 * In Warframe:
 * - Vanquishing a Kuva Lich or Sister of Parvos transfers the built weapon
 *   directly to the player's Foundry inbox to claim — no standalone Blueprint
 *   item drops or is crafted.
 * - Ergo Glast sells the built Tenet weapon directly for Corrupted Holokeys —
 *   no standalone Blueprint item is sold or crafted.
 *
 * Retain exact wrapper IDs for import/inventory identity fidelity, exclude them
 * from player-facing Codex search and crafting trees, and alias direct lookups
 * explicitly to the parent built weapon with rationale and primary evidence.
 */

export type AdversaryDeliveryKind = "kuva-lich" | "sister-of-parvos" | "ergo-glast";

export type AdversaryBlueprintWrapperInfo = {
    readonly wrapperId: string;
    readonly parentWeaponId: string;
    readonly weaponName: string;
    readonly deliveryKind: AdversaryDeliveryKind;
    readonly rationale: string;
    readonly wikiUrl: string;
};

const RATIONALE_BY_KIND: Record<AdversaryDeliveryKind, { rationale: string; wikiUrl: string }> = {
    "kuva-lich": {
        rationale: "Vanquishing a Kuva Lich delivers the built weapon directly to your Foundry inbox — no standalone Blueprint item drops or is crafted.",
        wikiUrl: "https://wiki.warframe.com/w/Kuva_Lich/Rewards",
    },
    "sister-of-parvos": {
        rationale: "Vanquishing a Sister of Parvos delivers the built weapon directly to your Foundry inbox — no standalone Blueprint item drops or is crafted.",
        wikiUrl: "https://wiki.warframe.com/w/Sisters_of_Parvos/Rewards",
    },
    "ergo-glast": {
        rationale: "Ergo Glast sells the built weapon directly for Corrupted Holokeys — no standalone Blueprint item is sold or crafted.",
        wikiUrl: "https://wiki.warframe.com/w/Ergo_Glast",
    },
};

const RAW_WRAPPERS: ReadonlyArray<readonly [string, string, string, AdversaryDeliveryKind]> = [
    ["items:/Lotus/Types/Recipes/Weapons/CrpBigSlashBlueprint", "items:/Lotus/Weapons/Tenno/Melee/Swords/CrpBigSlash/CrpBigSlash", "Tenet Exec", "ergo-glast"],
    ["items:/Lotus/Types/Recipes/Weapons/CrpBriefcase2HKatanaBlueprint", "items:/Lotus/Weapons/Corpus/Melee/CrpBriefcase2HKatana/CrpBriefcase2HKatana", "Tenet Livia", "ergo-glast"],
    ["items:/Lotus/Types/Recipes/Weapons/CrpHammerShieldBlueprint", "items:/Lotus/Weapons/Corpus/Melee/ShieldAndSword/CrpHammerShield/CrpHammerShield", "Tenet Agendus", "ergo-glast"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/GrnHeavyGrenadeLauncherBlueprint", "items:/Lotus/Weapons/Grineer/HeavyWeapons/GrnHeavyGrenadeLauncher", "Kuva Ayanga", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/GrnKuvaLichRifleWeaponBlueprint", "items:/Lotus/Weapons/Grineer/LongGuns/GrnKuvaLichRifle/GrnKuvaLichRifleWeapon", "Kuva Chakkhurr", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/GrnKuvaLichScytheBlueprint", "items:/Lotus/Weapons/Grineer/Melee/GrnKuvaLichScythe/GrnKuvaLichScytheWeapon", "Kuva Shildeg", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaBrakkBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Brakk/KuvaBrakk", "Kuva Brakk", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaDrakgoonBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Drakgoon/KuvaDrakgoon", "Kuva Drakgoon", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGhoulSawBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/Melee/Ghoulsaw/KuvaGhoulSaw", "Kuva Ghoulsaw", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGrattlerBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/HeavyWeapons/Grattler/KuvaGrattler", "Kuva Grattler", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaGrnBowBlueprint", "items:/Lotus/Weapons/Grineer/Bows/GrnBow/GrnBowWeapon", "Kuva Bramma", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaHekBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hek/KuvaHekWeapon", "Kuva Hek", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaHindBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Hind/KuvaHind", "Kuva Hind", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaKarakBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Karak/KuvaKarak", "Kuva Karak", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaKohmBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Kohm/KuvaKohm", "Kuva Kohm", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaKrakenBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Kraken/KuvaKraken", "Kuva Kraken", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaNukorBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Nukor/KuvaNukor", "Kuva Nukor", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaOgrisBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Ogris/KuvaOgris", "Kuva Ogris", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaQuartakkBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Quartakk/KuvaQuartakk", "Kuva Quartakk", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaSeerBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Seer/KuvaSeer", "Kuva Seer", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaSobekBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Sobek/KuvaSobek", "Kuva Sobek", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaStubbaBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Stubba/KuvaStubba", "Kuva Twin Stubbas", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaTonkorBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Tonkor/KuvaTonkor", "Kuva Tonkor", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/KuvaWeapons/KuvaZarrBlueprint", "items:/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Zarr/KuvaZarr", "Kuva Zarr", "kuva-lich"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEArcaPlasmorBlueprint", "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEArcaPlasmor/CrpBEArcaPlasmor", "Tenet Arca Plasmor", "sister-of-parvos"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBECycronBlueprint", "items:/Lotus/Weapons/Corpus/BoardExec/Secondary/CrpBECycron/CrpBECycron", "Tenet Cycron", "sister-of-parvos"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEDetronBlueprint", "items:/Lotus/Weapons/Corpus/BoardExec/Secondary/CrpBEDetron/CrpBEDetron", "Tenet Detron", "sister-of-parvos"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEFerroxBlueprint", "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEFerrox/CrpBEFerrox", "Tenet Ferrox", "ergo-glast"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEFluxRifleBlueprint", "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEFluxRifle/CrpBEFluxRifle", "Tenet Flux Rifle", "sister-of-parvos"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEGlaxionBlueprint", "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEGlaxion/CrpBEGlaxion", "Tenet Glaxion", "sister-of-parvos"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEPlinxBlueprint", "items:/Lotus/Weapons/Corpus/BoardExec/Secondary/CrpBEPlinx/CrpBEPlinxWeapon", "Tenet Plinx", "sister-of-parvos"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBEQuantaBlueprint", "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBEQuanta/CrpBEQuanta", "Tenet Quanta", "sister-of-parvos"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBETetraBlueprint", "items:/Lotus/Weapons/Corpus/BoardExec/Primary/CrpBETetra/CrpBETetra", "Tenet Tetra", "sister-of-parvos"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBriefcaseAkimboPistolBlueprint", "items:/Lotus/Weapons/Corpus/Pistols/CrpBriefcaseAkimbo/CrpBriefcaseAkimboPistol", "Tenet Diplos", "sister-of-parvos"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBriefcaseLauncherBlueprint", "items:/Lotus/Weapons/Corpus/LongGuns/CrpBriefcaseLauncher/CrpBriefcaseLauncher", "Tenet Envoy", "sister-of-parvos"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpBriefcaseScytheBlueprint", "items:/Lotus/Weapons/Corpus/Melee/CrpBriefcaseScythe/CrpBriefcaseScythe", "Tenet Grigori", "ergo-glast"],
    ["items:/Lotus/Types/Recipes/Weapons/LawyerWeapons/CrpIgniterPistolBlueprint", "items:/Lotus/Weapons/Corpus/Pistols/CrpIgniterPistol/CrpIgniterPistol", "Tenet Spirex", "sister-of-parvos"],
];

export const ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS: ReadonlyMap<string, AdversaryBlueprintWrapperInfo> = new Map(
    RAW_WRAPPERS.map(([wrapperId, parentWeaponId, weaponName, deliveryKind]) => [
        wrapperId,
        {
            wrapperId,
            parentWeaponId,
            weaponName,
            deliveryKind,
            ...RATIONALE_BY_KIND[deliveryKind],
        },
    ]),
);

export const ADVERSARY_PARENT_WEAPON_IDS: ReadonlySet<string> = new Set<string>(
    [...ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.values()].map((info) => info.parentWeaponId),
);

const TECHNOCYTE_CODA_WEAPON_PREFIX = "items:/Lotus/Weapons/Infested/InfestedLich/";

const ADVERSARY_HUNT_ONLY_EXACT_IDS: ReadonlySet<string> = new Set<string>([
    "items:/Lotus/Types/Items/MiscItems/CodaWeaponBucks",
    "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileRJLasXStadiumBossArena",
    "items:/Lotus/Upgrades/Mods/Immortal/ImmortalWildcardMod",
    "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalWildcardMod",
]);

const ADVERSARY_HUNT_ONLY_PREFIXES: ReadonlyArray<string> = [
    "items:/Lotus/Types/Recipes/ZanukaPet/",
    "items:/Lotus/Types/Recipes/ZanukaPetParts/",
];

function normalizeWrapperLookupId(id: string): string {
    return id.startsWith("items:") ? id : `items:${id}`;
}

export function getAdversaryBlueprintWrapperInfo(id: string): AdversaryBlueprintWrapperInfo | null {
    return ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.get(normalizeWrapperLookupId(id)) ?? null;
}

export function getAdversaryWeaponIdForBlueprintWrapper(id: string): string | null {
    return getAdversaryBlueprintWrapperInfo(id)?.parentWeaponId ?? null;
}

export function isAdversaryBlueprintWrapperId(id: string): boolean {
    return ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.has(normalizeWrapperLookupId(id));
}

/**
 * Returns true for any Kuva Lich, Sister of Parvos (including Ergo Glast Tenet),
 * or Technocyte Coda weapon (or its internal delivery wrapper blueprint).
 */
export function isAdversaryWeaponCatalogId(id: string): boolean {
    if (!id) return false;
    const normalized = normalizeWrapperLookupId(id);
    return ADVERSARY_PARENT_WEAPON_IDS.has(normalized)
        || normalized.startsWith(TECHNOCYTE_CODA_WEAPON_PREFIX)
        || ADVERSARY_WEAPON_BLUEPRINT_WRAPPERS.has(normalized);
}

/**
 * Returns true for any Adversary weapon OR non-weapon item obtained solely from
 * opportunistic Adversary hunts (`data:lich/*`), such as Live Heartcell, Sister
 * Hound blueprints, and the Technocyte Coda wildcard mod.
 */
export function isAdversaryHuntOnlyCatalogId(id: string): boolean {
    if (!id) return false;
    if (isAdversaryWeaponCatalogId(id)) return true;
    const normalized = id.includes(":") ? id : `items:${id}`;
    if (ADVERSARY_HUNT_ONLY_EXACT_IDS.has(normalized)) return true;
    return ADVERSARY_HUNT_ONLY_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

/**
 * Returns true for opportunistic Adversary hunt sources (`data:lich/*`) that depend
 * on the spawned Nemesis rather than an immediately farmable mission node.
 */
export function isAdversaryHuntSourceId(sourceId: string): boolean {
    return String(sourceId).trim().toLowerCase().startsWith("data:lich/");
}
