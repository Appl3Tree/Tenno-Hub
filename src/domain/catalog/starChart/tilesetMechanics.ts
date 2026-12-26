import type { StarChartNode } from "../../models/starChart";
import { patchEvidence, wikiEvidence, type StarChartEvidence } from "./starChartEvidence";

export type TilesetMechanic = {
    readonly id: string;
    readonly title: string;
    readonly summary: string;
    readonly evidence: StarChartEvidence;
};

type Location = Pick<StarChartNode, "id" | "planetId" | "nodeType">;

const TAU = patchEvidence("45-0-0");
const DUVIRI = wikiEvidence("Duviri#Points_of_Interest");
const NO_MECHANICS: readonly TilesetMechanic[] = [];

const FOREST_RULES: readonly TilesetMechanic[] = [{ id: "forest-day-night", title: "Grineer Forest day and night",
    summary: "Sunlight and Moonlight plants depend on day and night. Since Techrot Encore, the forest follows the Plains of Eidolon clock; use that clock instead of the old four-hour schedule.",
    evidence: wikiEvidence("Grineer_Forest#Trivia") }];
const DERELICT_RULES: readonly TilesetMechanic[] = [{ id: "orokin-vault", title: "Orokin Vaults",
    summary: "Look for the Orokin Vault door in these Derelict missions. Equip the matching Dragon Key to open it; each equipped key has a penalty. These are not Cambion Drift Isolation Vaults.",
    evidence: wikiEvidence("Orokin_Vault") }];
const GAS_CITY_RULES: readonly TilesetMechanic[] = [{ id: "gas-city-secret-lab", title: "Gas City laboratories",
    summary: "Look for orange control panels and matching symbols near sealed rooms. Opening a laboratory is distinct from the node's main objective or a Sabotage cache payout.",
    evidence: wikiEvidence("Corpus_Gas_City#Secret_Laboratories") }];
const LAB_RULES: readonly TilesetMechanic[] = [{ id: "lab-voca", title: "Albrecht's Laboratories",
    summary: "Look and listen for Voca pickups to trade for Cavia Standing. Gruzzlings try to escape with loot; their drops and other side encounters are separate from mission and bounty completion rewards.",
    evidence: patchEvidence("35-0-0") }];
const SEALAB_RULES: readonly TilesetMechanic[] = [{ id: "sealab-submersible", title: "Grineer Sealab submersible route",
    summary: "Entering submerged sections switches to Archwing gear. Tellurium is an eligible enemy drop in qualifying submersible missions; it is not a planet-wide Uranus resource.",
    evidence: wikiEvidence("Grineer_Sealab#Submersible") }];
const MOON_TRIALS: TilesetMechanic = { id: "moon-trials", title: "Halls of Ascension",
    summary: "Lua's challenge rooms follow their own puzzle rules and can award Drift mods. They are not the mission's normal rotation, and an eligible node does not guarantee a particular puzzle.",
    evidence: wikiEvidence("Orokin_Moon#Halls_of_Ascension") };
const MOON_RULES: readonly TilesetMechanic[] = [MOON_TRIALS];
const ZARIMAN_RULE: TilesetMechanic = { id: "zariman-side-objectives", title: "Zariman side objectives",
    summary: "Keep an eye out for Voidplumes, Zarium Accolades for Melica and Dormant Void Angels. The occupying faction can rotate; Entropic Eximus drop Entropic Kuva independently of the mission's completion rewards.",
    evidence: patchEvidence("44-0-0") };
const ZARIMAN_RULES: readonly TilesetMechanic[] = [ZARIMAN_RULE];
const FORNAX_RULES: readonly TilesetMechanic[] = [{ id: "fornax-black-rain", title: "Black Rain and Three-Eyed Jesters",
    summary: "Rain can empower Drowners and spawn Vulchies, both sources of Hive-Drowned Cores. Jesters can yield temporary mission equipment or buffs, Chips or hostile reinforcements; a spin is not a guaranteed payout.",
    evidence: TAU }, { id: "fornax-traversal", title: "Tau travel rules",
    summary: "Use grapple anchors for traversal. Gear-launched Origin System vehicles and enemy beacons are unavailable; abilities that summon vehicles are a separate case.", evidence: TAU }];
const PERITA_RULES: readonly TilesetMechanic[] = [{ id: "perita-traversal", title: "Perita grapples and Rare Specimens",
    summary: "Marrowtick grapples aid traversal but do not provide the Rebellion's Old War buffs. Watch for blue-glowing larval specimens and turn those you recover in to Catulast.", evidence: TAU }];
const RAILJACK_RULES: readonly TilesetMechanic[] = [{ id: "empyrean-space-and-ground", title: "Space and away-team objectives",
    summary: "Ship-to-ship combat uses its own status rules. On-foot enemies aboard ships and stations use ordinary ground rules. Hack an abandoned derelict terminal when present for its separate end-of-mission cache.",
    evidence: wikiEvidence("Empyrean") }];
const URANUS_PROXIMA_RULES: readonly TilesetMechanic[] = [{ id: "pontis-pursuit", title: "Provided Railjack and no Archwing",
    summary: "These pursuits supply their own Railjack and Intrinsics. Archwing is disabled. To use your own ship, set Solo before entering Pontis Tower and use the personal boarding option at the dock.",
    evidence: patchEvidence("43-0-0") }];
const SPIRAL_RULES: readonly TilesetMechanic[] = [{ id: "duviri-spiral-islands", title: "Spiral-dependent landmarks",
    summary: "The current Spiral changes which islands appear and which courtier guides the story. Save gathered resources by earning another Decree. Check the launcher's mood and the in-mission map rather than assuming a landmark is always present.",
    evidence: DUVIRI }];
const SANCTUARY_RULES: readonly TilesetMechanic[] = [{ id: "sanctuary-rules", title: "Sanctuary gear and pickups",
    summary: "The Gear wheel and Specters are disabled. Enemies drop health, energy and ammunition but no ordinary mods or resources. Moving between zones refreshes ammunition and resets many buffs and ability states.",
    evidence: wikiEvidence("Sanctuary_Onslaught#Rules") }];

const FOREST_NODES = new Set(["e-prime", "mantle", "lith", "gaia", "cambria", "eurasia", "everest", "cervantes", "tikal", "coba", "oro"].map(name => `node:mr/earth/${name}`));
const DERELICT_NODES = new Set(["horend", "phlegyas", "dirus", "formido", "hyf", "terrorem"].map(name => `node:mr/deimos/${name}`));
const LAB_NODES = new Set(["armatus", "cambire", "effervo", "munio", "nex", "persto"].map(name => `node:mr/deimos/${name}`));
const GAS_CITY_NODES = new Set(["carme", "callisto", "io", "elara", "ganymede", "adrastea", "sinai", "cameria"].map(name => `node:mr/jupiter/${name}`));
const SEALAB_NODES = new Set(["ophelia", "cressida", "desdemona", "titania"].map(name => `node:mr/uranus/${name}`));
const MOON_NODES = new Set(["plato", "grimaldi", "copernicus", "stofler", "tycho", "apollo", "zeipel", "yuvarium", "circulus"].map(name => `node:mr/lua/${name}`));

const NODE_RULES: Readonly<Partial<Record<string, readonly TilesetMechanic[]>>> = {
    "node:mr/lua/pavlov": [{ id: "lua-spy-time-rifts", title: "Lua Spy time rifts",
        summary: "Use rifts to move between past and present versions of each vault. Paths and security systems differ by time period; this is distinct from the Halls of Ascension.", evidence: wikiEvidence("Pavlov") }],
    "node:mr/kuva-fortress/taveuni": [{ id: "kuva-survival-harvesters", title: "Kuva Survival harvesters",
        summary: "Use a dropped Kuva Catalyst to convert a life support tower to a harvester, then protect it for Kuva. Conversion forgoes the tower's regular life support, so keep a reserve.", evidence: wikiEvidence("Kuva_Survival") }],
    "node:mr/pluto/hydra": [{ id: "granum-golden-hand", title: "Golden Hand tribute",
        summary: "An eligible Corpus Ship's Golden Hand can open the Granum Void. Crown type determines the difficulty; finding a Hand does not replace completing The Deadlock Protocol.", evidence: wikiEvidence("Granum_Void") }],
    "node:mr/venus/vesper-relay": [{ id: "follie-shadowgraphs", title: "Follie's Shadowgraphs",
        summary: "Search the ruined Relay for three canvases and golden paint vessels. Paint is only marked nearby, and the amount needed to finish a canvas increases with squad size.", evidence: wikiEvidence("Follie%27s_Hunt#Mechanics") }],
    "node:mr/zariman/tuvul-commons": [ZARIMAN_RULE, { id: "void-cascade-exolizers", title: "Void Cascade",
        summary: "Cleanse Exolizers with Void powers, then defend the cleansed devices. Defeat Thrax in both their physical and spectral forms before they can repossess one.", evidence: wikiEvidence("Void_Cascade") }],
    "node:mr/zariman/everview-arc": [ZARIMAN_RULE, { id: "void-flood-vitoplast", title: "Void Flood",
        summary: "Collect floating Vitoplast and deposit it to close Ruptures. Use high routes to reach more Vitoplast and stop worsening corruption.", evidence: wikiEvidence("Void_Flood") }],
    "node:mr/zariman/oro-works": [ZARIMAN_RULE, { id: "void-armageddon-exodampers", title: "Void Armageddon",
        summary: "Defend Exodampers and the Reliquary Drive, build defenses with Argozene and interrupt the attacking Void Angel.", evidence: wikiEvidence("Void_Armageddon") }],
    "node:duviri/isleweaver": [{ id: "isleweaver-no-spiral", title: "Isleweaver's fixed landscape",
        summary: "Scholar's Landing has fixed lighting and does not use the normal Spiral mood, island or courtier rotation.", evidence: wikiEvidence("Isleweaver") }],
    "node:duviri/experience": SPIRAL_RULES,
    "node:duviri/lone_story": SPIRAL_RULES,
    "node:mr/duviri/the-circuit": [{ id: "circuit-undercroft", title: "Undercroft-only stages",
        summary: "The Circuit uses the Undercroft, not the Spiral's open landscape. Check for Runic Compacts during stages instead of looking for surface plants or gathering locations.", evidence: wikiEvidence("The_Circuit") }],
};

/** Only apply curated rules to known tileset memberships; a matching planet alone can be insufficient. */
export function getTilesetMechanics(node: Location): readonly TilesetMechanic[] {
    if (node.nodeType === "hub" || node.nodeType === "junction" || node.nodeType === "quest") return NO_MECHANICS;
    const id = node.id.replace(/-\((?:caches|extra)\)$/i, "");
    const direct = NODE_RULES[id];
    if (direct) return direct;
    switch (node.planetId) {
        case "planet:earth": return FOREST_NODES.has(id) ? FOREST_RULES : NO_MECHANICS;
        case "planet:deimos": return LAB_NODES.has(id) ? LAB_RULES : DERELICT_NODES.has(id) ? DERELICT_RULES : NO_MECHANICS;
        case "planet:jupiter": return GAS_CITY_NODES.has(id) ? GAS_CITY_RULES : NO_MECHANICS;
        case "planet:uranus": return SEALAB_NODES.has(id) ? SEALAB_RULES : NO_MECHANICS;
        case "region:lua": return MOON_NODES.has(id) ? MOON_RULES : NO_MECHANICS;
        case "region:zariman": return ZARIMAN_RULES;
        case "region:sanctuary": return SANCTUARY_RULES;
        case "region:tau_fornax": return id.startsWith("node:mr/fornax/") && !id.includes("-to-") ? FORNAX_RULES : NO_MECHANICS;
        case "region:tau_perita": return PERITA_RULES;
        case "region:uranus_proxima": return URANUS_PROXIMA_RULES;
        case "region:earth_proxima": return id === "node:mr/earth/free-flight" ? NO_MECHANICS : RAILJACK_RULES;
        case "region:venus_proxima": case "region:saturn_proxima": case "region:neptune_proxima":
        case "region:pluto_proxima": case "region:veil_proxima": return RAILJACK_RULES;
        default: return NO_MECHANICS;
    }
}

export type DarkSectorBonuses = {
    readonly baseCredits: number;
    readonly bonusCredits: number;
    readonly resourceDropChancePercent: number;
    readonly killAffinityPercent: number;
    readonly weaponAffinity: { readonly kind: "Melee" | "Rifles" | "Shotguns" | "Pistols"; readonly percent: number };
    readonly evidence: StarChartEvidence;
};

const DARK_SECTOR_EVIDENCE = wikiEvidence("Dark_Sectors#Locations");
function darkSector(baseCredits: number, bonusCredits: number, resourceDropChancePercent: number, killAffinityPercent: number,
    kind: DarkSectorBonuses["weaponAffinity"]["kind"], percent: number): DarkSectorBonuses {
    return { baseCredits, bonusCredits, resourceDropChancePercent, killAffinityPercent, weaponAffinity: { kind, percent }, evidence: DARK_SECTOR_EVIDENCE };
}
const EARTH_DARK = darkSector(1500, 12000, 15, 12, "Melee", 8);
const VENUS_DARK = darkSector(1700, 10000, 10, 10, "Rifles", 5);
const MARS_DARK = darkSector(1900, 14000, 20, 15, "Pistols", 10);
const CERES_DARK = darkSector(2400, 20000, 35, 26, "Melee", 21);

const DARK_SECTORS: Readonly<Record<string, DarkSectorBonuses>> = {
    "node:mr/earth/tikal": EARTH_DARK,
    "node:mr/earth/coba": EARTH_DARK,
    "node:mr/venus/malva": VENUS_DARK,
    "node:mr/venus/romula": VENUS_DARK,
    "node:mr/mars/kadesh": MARS_DARK,
    "node:mr/mars/wahiba": MARS_DARK,
    "node:mr/ceres/gabii": CERES_DARK,
    "node:mr/ceres/seimeni": CERES_DARK,
    "node:mr/phobos/memphis": darkSector(2400, 16000, 25, 18, "Melee", 13),
    "node:mr/phobos/zeugma": darkSector(2400, 16000, 25, 18, "Rifles", 13),
    "node:mr/jupiter/cameria": darkSector(2900, 14000, 20, 15, "Shotguns", 10),
    "node:mr/jupiter/sinai": darkSector(2900, 14000, 20, 15, "Melee", 10),
    "node:mr/europa/cholistan": darkSector(3200, 16000, 25, 18, "Melee", 12),
    "node:mr/europa/larzac": darkSector(3200, 16000, 25, 18, "Pistols", 12),
    "node:mr/uranus/assur": darkSector(3400, 16000, 25, 18, "Melee", 13),
    "node:mr/uranus/ur": darkSector(3900, 16000, 25, 18, "Pistols", 13),
    "node:mr/saturn/caracol": darkSector(3500, 14000, 20, 15, "Rifles", 10),
    "node:mr/saturn/piscinas": darkSector(3500, 14000, 20, 15, "Shotguns", 10),
    "node:mr/neptune/kelashin": darkSector(3900, 18000, 30, 23, "Rifles", 18),
    "node:mr/neptune/yursa": darkSector(3900, 18000, 30, 23, "Shotguns", 18),
    "node:mr/pluto/hieracon": darkSector(4400, 20000, 35, 30, "Pistols", 25),
    "node:mr/pluto/sechura": darkSector(4400, 20000, 35, 30, "Rifles", 25),
    "node:mr/sedna/amarna": darkSector(4400, 16000, 25, 18, "Rifles", 13),
    "node:mr/sedna/sangeru": darkSector(4400, 16000, 25, 18, "Melee", 13),
    "node:mr/eris/zabala": darkSector(4400, 18000, 30, 23, "Pistols", 18),
    "node:mr/eris/akkad": darkSector(4400, 18000, 30, 23, "Melee", 18),
};

/** These are native node bonuses, not a prediction for a live overlay on the same node. */
export function getDarkSectorBonuses(nodeId: string): DarkSectorBonuses | undefined {
    return Object.hasOwn(DARK_SECTORS, nodeId) ? DARK_SECTORS[nodeId] : undefined;
}

export type DuviriSpiralMood = "joy" | "anger" | "envy" | "sorrow" | "fear";
export type DuviriCourtier = { readonly name: string; readonly location: string };
export type DuviriSpiralDetails = {
    readonly mood: DuviriSpiralMood;
    readonly narrator: string;
    readonly pointsOfInterest: readonly string[];
    readonly presentCourtiers: readonly DuviriCourtier[];
    readonly evidence: StarChartEvidence;
};

const COURTIERS: Readonly<Record<DuviriSpiralMood, DuviriCourtier>> = {
    joy: { name: "Mathila", location: "Mathila's Farm" },
    anger: { name: "Lodun", location: "Upperhaven" },
    envy: { name: "Bombastine", location: "The Agora" },
    sorrow: { name: "Luscinia", location: "Chamber of the Muses" },
    fear: { name: "Sythel", location: "Mountain home between Titan's Rest and Clustos Arch" },
};
const ISLANDS: Readonly<Record<DuviriSpiralMood, readonly string[]>> = {
    joy: ["Archarbor", "Amphitheater"],
    anger: ["Kullervo's Hold", "Amphitheater"],
    envy: ["Archarbor", "Amphitheater"],
    sorrow: ["Archarbor", "Kullervo's Hold"],
    fear: ["Kullervo's Hold", "Amphitheater"],
};
const SPIRALS = new Map<string, DuviriSpiralDetails>();
for (const mood of Object.keys(COURTIERS) as DuviriSpiralMood[]) {
    const { name: narrator } = COURTIERS[mood];
    SPIRALS.set(mood, { mood, narrator, pointsOfInterest: ISLANDS[mood],
        presentCourtiers: Object.values(COURTIERS).filter(courtier => courtier.name !== narrator), evidence: DUVIRI });
}

/** Read an observed Spiral label; this does not guess a mood or apply it to Isleweaver. */
export function getDuviriSpiralDetails(observedMood: string | undefined | null): DuviriSpiralDetails | undefined {
    return observedMood ? SPIRALS.get(observedMood.trim().toLowerCase().replace(/\s+spiral$/, "")) : undefined;
}
