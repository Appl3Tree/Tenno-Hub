import { FULL_CATALOG, type CatalogId } from "../catalog/loadFullCatalog";
import { STAR_CHART_DATA } from "../catalog/starChart";
import { EXPORT_REGIONS } from "../catalog/starChart/exportRegions";
import { resolveStatisticIdentity } from "./statisticIdentities";
import worldStateNodeNames from "../../data/_generated/world-state-node-names.auto.json";

const NODE_NAMES: Record<string, string> = worldStateNodeNames as Record<string, string>;

const BOSS_DEATH_MARK_LABELS: Record<string, string> = {
    BossAladV: "Alad V",
    BossInfestedAladV: "Mutalist Alad V",
    BossTheJackal: "The Jackal",
    BossHyenaFire: "Hyena Pack (Ng)",
    BossHyenaIce: "Hyena Pack (Th)",
    BossHyenaElectric: "Hyena Pack (Pb)",
    BossHyenaGun: "Hyena Pack (Ln2)",
    BossTheRaptor: "Raptor",
    BossPhorid: "Phorid",
    BossSeargentNefAnyo: "The Sergeant",
    BossSergeantNefAnyo: "The Sergeant",
    BossLieutenantLechKril: "Lt. Lech Kril",
    BossGeneralSargasRuk: "General Sargas Ruk",
    BossCaptainVor: "Captain Vor",
    BossLephantis: "Lephantis",
    BossTylRegor: "Tyl Regor",
    BossKelaDeThaym: "Kela De Thaym",
    BossCouncilorVayHek: "Councilor Vay Hek",
    BossVayHek: "Councilor Vay Hek",
    BossAmbulas: "Ambulas",
    BossJ3Golem: "Jordas Golem",
    BossZanuka: "Zanuka Hunter",
    BossGrustragThree: "The Grustrag Three",
    BossStalker: "Shadow Stalker",
};

const NIGHTWAVE_SEASON_NAMES: Record<string, string> = {
    RadioLegionSyndicate: "Nightwave Series 1: The Wolf of Saturn Six",
    RadioLegion2Syndicate: "Nightwave Series 2: The Emissary",
    RadioLegion3Syndicate: "Nightwave Series 3: Glassmaker",
    RadioLegionIntermissionSyndicate: "Nightwave: Intermission I",
    RadioLegionIntermission2Syndicate: "Nightwave: Intermission II",
    RadioLegionIntermission3Syndicate: "Nightwave: Intermission III",
    RadioLegionIntermission4Syndicate: "Nightwave: Nora's Choice",
    RadioLegionIntermission5Syndicate: "Nightwave: Nora's Mix Vol. 1",
    RadioLegionIntermission6Syndicate: "Nightwave: Nora's Mix Vol. 2",
    RadioLegionIntermission7Syndicate: "Nightwave: Nora's Mix Vol. 3",
    RadioLegionIntermission8Syndicate: "Nightwave: Nora's Mix Vol. 4",
    RadioLegionIntermission9Syndicate: "Nightwave: Nora's Mix Vol. 5",
    RadioLegionIntermission10Syndicate: "Nightwave: Nora's Mix Vol. 6",
    RadioLegionIntermission11Syndicate: "Nightwave: Nora's Mix Vol. 7",
    RadioLegionIntermission12Syndicate: "Nightwave: Nora's Mix Vol. 8",
    RadioLegionIntermission13Syndicate: "Nightwave: Nora's Mix Vol. 9",
    RadioLegionIntermission14Syndicate: "Nightwave: Nora's Mix Vol. 10",
    RadioLegionIntermission15Syndicate: "Nightwave: Nora's Mix Vol. 11",
    RadioLegionIntermission16Syndicate: "Nightwave: Nora's Mix Vol. 12",
};

const ORB_VALLIS_RACE_NAMES: Record<string, string> = {
    VenusRace1: "Pobber's Drop",
    VenusRace2: "Skeggin' Out",
    VenusRace3: "Roky's Roll",
    VenusRace4: "Grind the Kavat",
    VenusRace5: "The Muck and Mire",
    VenusRace6: "Meat and Greet",
    VenusRace7: "River Run",
    VenusRace8: "Lord of the Board",
    VenusRace9: "The Hard Way",
    VenusRace10: "K-Driven",
    VenusRace11: "Rumblejack",
    VenusRace12: "Catalyst",
    VenusRace13: "Shivering Spine",
    VenusRace14: "Frostbite",
    VenusRace15: "Sky-Eye",
    VenusRace16: "Way Too Cold",
    VenusRace17: "The Piping Hot",
    VenusRace18: "Canyon Run",
    VenusRace19: "The Drop",
    VenusRace20: "Mums the Word",
    VenusRace21: "Taxman's Curve",
    VenusRace22: "The Vallis Plunge",
};

const INTERNAL_CODENAME_REPLACEMENTS: Record<string, string> = {
    Pagemaster: "Dante",
    DemonFrame: "Uriel",
    ConcreteFrame: "Qorvex",
    BrokenFrame: "Xaku",
    Alchemist: "Lavos",
    Odalisk: "Protea",
    PaxDuviricus: "Kullervo",
    Hoplite: "Styanax",
    Geode: "Citrine",
    Werewolf: "Voruna",
    Runner: "Gauss",
    Devourer: "Grendel",
    IronFrame: "Hildryn",
    Pacifist: "Baruuk",
    Brawler: "Atlas",
    Ranger: "Ivara",
    Cowgirl: "Mesa",
    Bard: "Octavia",
    Priest: "Harrow",
    Glass: "Gara",
    Infestation: "Nidus",
    Sandman: "Inaros",
    Fairy: "Titania",
    Dragon: "Chroma",
    MonkeyKing: "Wukong",
    Pirate: "Hydroid",
    Berserker: "Valkyr",
    Harlequin: "Mirage",
    Magician: "Limbo",
    YinYang: "Equinox",
    Tengu: "Zephyr",
    Paladin: "Oberon",
    Necro: "Nekros",
    Ninja: "Ash",
    Trapper: "Vauban",
    AntiMatter: "Nova",
    Wraith: "Sevagoth",
    Sentient: "Caliban",
    ThanoTech: "Voidrig",
    NechroTech: "Bonewidow",
    Omicrus: "Nataruk",
    EntratiWristGun: "Onos",
    EntFistIncarnon: "Ruvox",
    TnGrimoire: "Grimoire",
    Crp: "Corpus",
    Grn: "Grineer",
    Inf: "Infested",
    Tno: "Tenno",
    Tn: "",
    MITW: "Murmur",
    PNW: "Post-New War",
    DS: "Deep Space",
    RJ: "Railjack",
    HM: "High Moon",
    Tsc: "Tau Sentient",
    CoH: "Dark Refractory",
    Lasria: "Scaldra",
    Lasrian: "Scaldra",
};

const TOTAL_STAT_LABELS: Record<string, string> = {
    CiphersFailed: "Ciphers Failed",
    CiphersSolved: "Ciphers Solved",
    CipherTime: "Total Cipher Time",
    DestroyCount: "Objects Destroyed",
    FishCount: "Fish Caught",
    Deaths: "Deaths",
    Rating: "Conclave Rating",
    HealCount: "Allies Healed",
    Income: "Gross Credits Earned",
    InvasionEventCorpusScore: "Invasion Corpus Score",
    InvasionEventGrineerScore: "Invasion Grineer Score",
    MeleeKills: "Melee Kills",
    MissionsDumped: "Missions Aborted (Host)",
    MissionsFailed: "Missions Failed",
    MissionsInterrupted: "Missions Interrupted",
    MissionsQuit: "Missions Quit",
    MissionsCompleted: "Missions Completed",
    TimePlayedSec: "Time Played",
    PickupCount: "Pickups Collected",
    PlayerLevel: "Mastery Rank",
    Rank: "Equipped Warframe Rank (Not Mastery)",
    ReviveCount: "Allies Revived",
    PvpGamesPendingMask: "Conclave Pending Games",
    PvpPveGamesPendingMask: "Faceoff Pending Games",
    FomorianEventScore: "Fomorian Event Score",
    OlliesCrashCourseScore: "Ollie's Crash Course High Score",
};

let lowercaseCatalogByPath: Map<string, string> | null = null;
let catalogByLeafToken: Map<string, string> | null = null;

function ensureCatalogLookups() {
    if (lowercaseCatalogByPath && catalogByLeafToken) return;
    lowercaseCatalogByPath = new Map();
    catalogByLeafToken = new Map();
    for (const record of Object.values(FULL_CATALOG.recordsById)) {
        if (!record?.path || !record.displayName) continue;
        if (record.displayName === record.path || record.displayName.startsWith("/")) continue;
        const lowerPath = record.path.toLowerCase();
        if (!lowercaseCatalogByPath.has(lowerPath)) {
            lowercaseCatalogByPath.set(lowerPath, record.displayName);
        }
        const leaf = record.path.split("/").pop()?.toLowerCase();
        if (leaf && !catalogByLeafToken.has(leaf)) {
            catalogByLeafToken.set(leaf, record.displayName);
        }
    }
}

function lookupCatalogName(rawPath: string): string | undefined {
    const direct =
        FULL_CATALOG.recordsById[("items:" + rawPath) as CatalogId]?.displayName ??
        FULL_CATALOG.recordsById[("mods:" + rawPath) as CatalogId]?.displayName;
    if (direct && !direct.startsWith("/")) return direct;

    ensureCatalogLookups();
    const lower = rawPath.toLowerCase();
    const exactLower = lowercaseCatalogByPath?.get(lower);
    if (exactLower) return exactLower;

    // Try stripping common weapon/suit suffixes for player/quest variants
    const leaf = rawPath.split("/").pop() ?? rawPath;
    const strippedLeaf = leaf
        .replace(/(?:PlayerWep|PlayerWeapon|QuestWeapon|Quest|Weapon|Wep|Suit|PowerSuit|TennoCon)$/i, "")
        .toLowerCase();
    if (strippedLeaf.length >= 4) {
        const byLeaf = catalogByLeafToken?.get(leaf.toLowerCase()) ?? catalogByLeafToken?.get(strippedLeaf);
        if (byLeaf) return byLeaf;
    }
    return undefined;
}

function splitCamelAndReplace(rawToken: string): string {
    const cleaned = rawToken
        .replace(/^\/+/, "")
        .replace(/_/g, " ")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .replace(/\s+/g, " ")
        .trim();

    const words = cleaned.split(" ").map((word) => {
        if (Object.prototype.hasOwnProperty.call(INTERNAL_CODENAME_REPLACEMENTS, word)) {
            return INTERNAL_CODENAME_REPLACEMENTS[word];
        }
        return word;
    }).filter(Boolean);

    return words
        .join(" ")
        .replace(/\b(\w)/g, (m) => m.toUpperCase())
        .replace(/\bOf\b/g, "of")
        .replace(/\bThe\b/g, "the")
        .replace(/^the\b/i, "The")
        .replace(/\bIn\b/g, "in")
        .replace(/\bOn\b/g, "on")
        .replace(/\bAnd\b/g, "and")
        .replace(/\bEximus\s+Eximus\b/gi, "Eximus")
        .replace(/\s+/g, " ")
        .trim();
}

function humanizeLotusPath(rawPath: string): string {
    if (!rawPath) return "Unknown";
    const trimmed = rawPath.trim();
    if (!trimmed.startsWith("/")) {
        return splitCamelAndReplace(trimmed);
    }

    const parts = trimmed.split("/").filter(Boolean);
    const last = parts[parts.length - 1] ?? trimmed;
    const parent = parts[parts.length - 2] ?? "";

    // Boss language paths: /Lotus/Language/Bosses/BossAladV
    if (last in BOSS_DEATH_MARK_LABELS) {
        return BOSS_DEATH_MARK_LABELS[last]!;
    }
    if (last.startsWith("Boss")) {
        return splitCamelAndReplace(last.slice(4));
    }

    // Powersuit Abilities: /Lotus/Powersuits/<Frame>/Abilities/<AbilityName>Ability
    if (parts.includes("Abilities")) {
        const cleanAbility = last.replace(/Ability$/i, "");
        const framePart = parts[2] && parts[2] !== "PowersuitAbilities" && parts[2] !== "Archwing"
            ? INTERNAL_CODENAME_REPLACEMENTS[parts[2]] ?? splitCamelAndReplace(parts[2])
            : "";
        const abilityText = splitCamelAndReplace(cleanAbility);
        if (framePart && !abilityText.toLowerCase().includes(framePart.toLowerCase())) {
            return `${abilityText} (${framePart})`;
        }
        return abilityText;
    }

    // Enemy / Scan Avatars: strip Avatar / Deco / Mover / Leader -> Eximus
    const isLeader = /(?:AvatarLeader|LeaderAvatar|Leader)$/i.test(last);
    const baseLeaf = last
        .replace(/(?:AvatarLeader|LeaderAvatar|Avatar|PowerSuit|Suit|Weapon|Wep|Deco|Mover|StoreItem|Trigger|Projectile|Action)$/gi, "")
        .replace(/(?:Leader|Remaster|Remastered|HardMode)$/gi, "");

    let readable = splitCamelAndReplace(baseLeaf || parent || last);
    if (readable.length <= 2 && parent) {
        readable = splitCamelAndReplace(parent);
    }
    if (isLeader && !/\bEximus\b/i.test(readable)) {
        readable = `${readable} (Eximus)`;
    }
    return readable || splitCamelAndReplace(last);
}

/** Format Assassin Death Marks like `/Lotus/Language/Bosses/BossAladV` -> `Alad V`. */
export function formatDeathMarkLabel(mark: string): string {
    const trimmed = mark.trim();
    const leaf = trimmed.split("/").pop() ?? trimmed;
    if (leaf in BOSS_DEATH_MARK_LABELS) return BOSS_DEATH_MARK_LABELS[leaf]!;
    if (leaf.startsWith("Boss")) return splitCamelAndReplace(leaf.slice(4));
    return humanizeLotusPath(trimmed);
}

/** Format Nightwave season internal syndicate tags like `RadioLegionIntermission16Syndicate`. */
export function formatNightwaveSeasonName(tag: string, activeSeasonNumber?: number | null): string {
    const trimmed = tag.trim();
    if (!trimmed) return "Nightwave";
    const intermissionMatch = /^RadioLegionIntermission(\d+)Syndicate$/i.exec(trimmed);
    if (intermissionMatch && activeSeasonNumber && Number.isFinite(activeSeasonNumber) && activeSeasonNumber > 0) {
        return `Nightwave · Season ${activeSeasonNumber}`;
    }
    if (trimmed in NIGHTWAVE_SEASON_NAMES) return NIGHTWAVE_SEASON_NAMES[trimmed]!;
    if (intermissionMatch) {
        const num = Number(intermissionMatch[1]);
        if (num >= 5) {
            return `Nightwave: Nora's Mix Vol. ${num - 4}`;
        }
        return `Nightwave: Intermission ${num}`;
    }
    const seriesMatch = /^RadioLegion(\d+)Syndicate$/i.exec(trimmed);
    if (seriesMatch) {
        return `Nightwave · Series ${seriesMatch[1]}`;
    }
    return splitCamelAndReplace(trimmed.replace(/Syndicate$/i, ""));
}

/** Format Honorium / Profile Title paths like `/Lotus/Types/Items/Titles/DateAmirTitle`. */
export function formatTitleTypeLabel(titleType: string): string {
    const trimmed = titleType.trim();
    const catalog = lookupCatalogName(trimmed);
    if (catalog) return catalog;
    const leaf = (trimmed.split("/").pop() ?? trimmed).replace(/Title$/i, "");
    return splitCamelAndReplace(leaf);
}

const CONFIG_SLOTS = ["A", "B", "C", "D", "E", "F"] as const;

export function formatConfigurationIndex(index: number | null | undefined): string {
    if (index == null) return "Config unrecorded";
    const slot = CONFIG_SLOTS[index];
    return slot ? `Config ${slot}` : `Config #${index + 1}`;
}

/** Strip Warframe's Private-Use-Area platform glyph characters from platform names. */
export function formatPlatformName(name: string): string {
    const cleaned = name.replace(/[\uE000-\uF8FF]/g, "").trim();
    return cleaned || name;
}

let starChartMissionLabelsByTag: Map<string, string> | null = null;

function ensureStarChartMissionLabels(): Map<string, string> {
    if (starChartMissionLabelsByTag) return starChartMissionLabelsByTag;
    const map = new Map<string, string>();
    const planetNameById = new Map<string, string>();
    for (const planet of STAR_CHART_DATA.planets) {
        planetNameById.set(planet.id, planet.name);
    }
    for (const [tag, rec] of Object.entries(EXPORT_REGIONS)) {
        if (!rec?.name) continue;
        const clean = rec.name.trim();
        const label = rec.systemName && !clean.toLowerCase().includes(rec.systemName.toLowerCase())
            ? `${clean} (${rec.systemName})`
            : clean;
        map.set(tag, label);
    }
    for (const node of STAR_CHART_DATA.nodes) {
        const cleanName = node.name.replace(/\s*\((?:Caches|Extra)\)$/i, "").trim();
        if (!cleanName) continue;
        const systemName = planetNameById.get(node.planetId) ?? node.sourceSystemName ?? "";
        const label = systemName && !cleanName.toLowerCase().includes(systemName.toLowerCase())
            ? `${cleanName} (${systemName})`
            : cleanName;
        const isSubVariant = node.id.endsWith("-(caches)") || node.id.endsWith("-(extra)");
        if (node.sourceUniqueName && (!map.has(node.sourceUniqueName) || !isSubVariant)) {
            map.set(node.sourceUniqueName, label);
        }
        if (node.junctionTag) {
            map.set(node.junctionTag, label);
        }
    }
    starChartMissionLabelsByTag = map;
    return map;
}

/** Format Mission tags like `SolNode100`, `SolNode101_HM`, `TauNode155`, `ClanNode22`, or `/Lotus/Types/Keys/...`. */
export function formatMissionStatisticName(rawType: string): string {
    const trimmed = rawType.trim();
    const isSteelPath = /_HM$/i.test(trimmed);
    const baseTag = isSteelPath ? trimmed.replace(/_HM$/i, "") : trimmed;
    const starChartLabels = ensureStarChartMissionLabels();
    const resolved = starChartLabels.get(baseTag) ?? NODE_NAMES[baseTag];
    if (resolved) {
        return isSteelPath ? `${resolved} (Steel Path)` : resolved;
    }

    if (/^TauNode\d+$/i.test(baseTag)) {
        return isSteelPath ? `Tau Sector ${baseTag.slice(7)} (Steel Path)` : `Tau Sector ${baseTag.slice(7)}`;
    }
    if (/^EventNode\d+$/i.test(baseTag)) {
        return isSteelPath ? `Event Sector ${baseTag.slice(9)} (Steel Path)` : `Event Sector ${baseTag.slice(9)}`;
    }
    if (/^SettlementNode\d+$/i.test(baseTag)) {
        return isSteelPath ? `Phobos Sector ${baseTag.slice(14)} (Steel Path)` : `Phobos Sector ${baseTag.slice(14)}`;
    }
    if (/^CrewBattleNode\d+$/i.test(baseTag)) {
        return isSteelPath ? `Proxima Sector ${baseTag.slice(14)} (Steel Path)` : `Proxima Sector ${baseTag.slice(14)}`;
    }
    if (/^ClanNode\d+$/i.test(baseTag)) {
        return isSteelPath ? `Dark Sector ${baseTag.slice(8)} (Steel Path)` : `Dark Sector ${baseTag.slice(8)}`;
    }
    if (trimmed.startsWith("/Lotus/Types/Keys/")) {
        const keyParts = trimmed.replace(/^\/Lotus\/Types\/Keys\//, "").split("/");
        const readable = keyParts
            .map((seg) => splitCamelAndReplace(seg.replace(/Key$/i, "")))
            .filter(Boolean)
            .join(" — ");
        return readable || humanizeLotusPath(trimmed);
    }
    return humanizeLotusPath(trimmed);
}

/** Format Orb Vallis K-Drive Race IDs like `VenusRace19`. */
export function formatRaceStatisticName(rawType: string): string {
    const trimmed = rawType.trim();
    if (trimmed in ORB_VALLIS_RACE_NAMES) {
        return `${ORB_VALLIS_RACE_NAMES[trimmed]} (Orb Vallis)`;
    }
    const venusMatch = /^VenusRace(\d+)$/i.exec(trimmed);
    if (venusMatch) return `Orb Vallis K-Drive Race #${venusMatch[1]}`;
    return splitCamelAndReplace(trimmed);
}

export type AccountStatisticSection =
    | "progress"
    | "totals"
    | "equipment"
    | "enemies"
    | "scans"
    | "abilities"
    | "missions"
    | "pvp"
    | "races";

/**
 * Resolve any Account Profile statistic record key to a clean, player-friendly Warframe name.
 * Never returns raw `/Lotus/...` or `/EE/...` internal paths.
 */
export function formatAccountStatisticName(type: string, section: AccountStatisticSection): string {
    const trimmed = type.trim();
    if (!trimmed) return "Unknown";

    if (section === "totals") {
        return TOTAL_STAT_LABELS[trimmed] ?? splitCamelAndReplace(trimmed);
    }
    if (section === "missions") {
        return formatMissionStatisticName(trimmed);
    }
    if (section === "races") {
        return formatRaceStatisticName(trimmed);
    }
    if (section === "equipment" || section === "pvp") {
        const catalog = lookupCatalogName(trimmed);
        if (catalog) return catalog;
        // Legacy bare boss kill entries in Stats.Weapons like "/Councilor Vay Hek"
        if (/^\/[^/]+$/.test(trimmed)) return trimmed.slice(1).trim();
        return humanizeLotusPath(trimmed);
    }
    if (section === "enemies" || section === "scans" || section === "abilities") {
        const resolved = resolveStatisticIdentity(trimmed, section);
        if (resolved) return resolved;
        const catalog = lookupCatalogName(trimmed);
        if (catalog) return catalog;
        if (/^\/[^/]+$/.test(trimmed)) return trimmed.slice(1).trim();
        return humanizeLotusPath(trimmed);
    }

    return lookupCatalogName(trimmed) ?? humanizeLotusPath(trimmed);
}

/** Resolve Preset Equipment / Focus Lens item paths cleanly. */
export function formatEquipmentPathName(itemType: string): string {
    return lookupCatalogName(itemType) ?? humanizeLotusPath(itemType);
}

export type FocusLensDetails = {
    label: string;
    school: string | null;
    conversionPct: number | null;
};

export function formatFocusLensDetails(lensPath: string): FocusLensDetails {
    const trimmed = lensPath.trim();
    if (!trimmed) return { label: "Unknown Lens", school: null, conversionPct: null };
    const leaf = trimmed.split("/").pop() ?? trimmed;

    let school: string | null = null;
    if (/(?:Attack|Madurai)/i.test(leaf)) school = "Madurai";
    else if (/(?:Defense|Vazarin)/i.test(leaf)) school = "Vazarin";
    else if (/(?:Power|Zenurik)/i.test(leaf)) school = "Zenurik";
    else if (/(?:Tactic|Naramon)/i.test(leaf)) school = "Naramon";
    else if (/(?:Ward|Unairu)/i.test(leaf)) school = "Unairu";

    if (!/Lens/i.test(trimmed)) {
        return { label: formatEquipmentPathName(trimmed), school, conversionPct: null };
    }

    if (/Lua/i.test(leaf)) {
        return { label: school ? `Lua ${school} Lens` : "Lua Lens", school, conversionPct: 3.25 };
    }
    if (/(?:Ostron|Eidolon)/i.test(leaf)) {
        return { label: school ? `Eidolon ${school} Lens` : "Eidolon Lens", school, conversionPct: 2.25 };
    }
    if (/Greater/i.test(leaf)) {
        return { label: school ? `Greater ${school} Lens` : "Greater Focus Lens", school, conversionPct: 1.75 };
    }
    return { label: school ? `${school} Lens` : "Focus Lens", school, conversionPct: 1.25 };
}

export function isInternalWeaponTriggerPath(rawType: string): boolean {
    const trimmed = rawType.trim();
    if (!trimmed) return false;
    if (/^\/EE\/Types\//i.test(trimmed) || /^\/Lotus\/Objects\//i.test(trimmed)) {
        return true;
    }
    if (/(?:ExplodingBarrel|DamageTrigger|ScriptTrigger|HackFinisher|Destructible)/i.test(trimmed)) {
        return true;
    }
    const leaf = trimmed.split("/").pop() ?? trimmed;
    if (/Trigger$/i.test(leaf)) {
        return true;
    }
    if (/(?:Projectile|Element)$/i.test(leaf)) {
        if (FULL_CATALOG.recordsById[("items:" + trimmed) as CatalogId]) {
            return false;
        }
        return true;
    }
    return false;
}
