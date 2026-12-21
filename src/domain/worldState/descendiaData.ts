export interface DescendiaModifier {
    id: string;
    rawName: string;
    uniqueName?: string;
    kind: "penance" | "enemy_spec";
    label: string;
    effectDescription: string;
    isKnownEffect: boolean;
}

export interface DescendiaCheckpointInfo {
    checkpointNumber: 1 | 2 | 3;
    hostName: "Marie Leroux" | "Lyon Allard" | "Roathe";
    protoframeLabel: string;
    nodeTag: "SolNode254" | "SolNode255" | "SolNode256";
    nodeName: string;
    role: "sanctuary_blessing" | "final_boss";
    summary: string;
    knownBlessings?: Array<{ name: string; effect: string }>;
}

export interface DescendiaFloorRewardTier {
    tierId: string;
    label: string;
    normalSummary: string | null;
    steelPathSummary: string | null;
    repeatable: boolean;
    dropTableNames: string[];
    notableItems: Array<{ name: string; catalogQuery: string; chanceLabel: string }>;
}

export interface NormalizedDescendiaFloor {
    index: number;
    chapter: 1 | 2 | 3;
    normalEnemyLevel: number;
    steelPathEnemyLevel: number;
    objectiveKey: string;
    objectiveTitle: string;
    objectiveHelp: string;
    penanceKey: string;
    penanceTitle: string;
    penanceSummary: string;
    arenaLabel: string | null;
    modifiers: DescendiaModifier[];
    checkpoint: DescendiaCheckpointInfo | null;
    rewardTier: DescendiaFloorRewardTier | null;
    hasSourceGap: boolean;
    rawWarnings: string[];
}

export interface NormalizedDescendiaRotation {
    id: string;
    seed: number | null;
    activation: string;
    expiry: string;
    floors: NormalizedDescendiaFloor[];
    expectedFloorCount: 21;
    observedFloorCount: number;
    missingFloorIndices: number[];
    duplicateFloorIndices: number[];
    isComplete21FloorSet: boolean;
    chapters: Array<{
        chapter: 1 | 2 | 3;
        title: string;
        floorRange: [number, number];
        checkpointFloor: 7 | 14 | 21;
        floors: NormalizedDescendiaFloor[];
    }>;
}

export interface DescendiaEvidenceCitation {
    id: string;
    authority: "digital_extremes" | "warframe_wiki" | "wfcd" | "public_export";
    url: string;
    section: string;
    patchVersion: string;
    summary: string;
}

export interface NormalizeDescendiaOptions {
    nowMs?: number;
    includeExpired?: boolean;
}

export const EXPECTED_DESCENDIA_FLOOR_COUNT = 21 as const;

export const DESCENDIA_EVIDENCE_SOURCES: readonly DescendiaEvidenceCitation[] = [
    {
        id: "de-patch-41-0-0",
        authority: "digital_extremes",
        url: "https://www.warframe.com/en/patch-notes/pc/41-0-0",
        section: "NEW GAMEMODE: DESCENDIA & Descendia Resources",
        patchVersion: "41.0.0",
        summary: "21 sequential Infernums in The Precipice, Monday 00:00 UTC weekly reset, rewards every 2 Infernums per chapter, Marie (Floor 7) and Lyon (Floor 14) Sanctuary checkpoints/Blessings, Roathe (Floor 21) boss.",
    },
    {
        id: "de-hotfix-42-0-4",
        authority: "digital_extremes",
        url: "https://www.warframe.com/en/patch-notes/pc/42-0-4",
        section: "Fixes — Dark Refractory Steel Path Trophy",
        patchVersion: "42.0.4",
        summary: "Completing Descendia from initial Descend (SolNode253) plus one Roathe fight on Steel Path satisfies Dark Refractory Steel Path completion.",
    },
    {
        id: "wiki-the-descendia",
        authority: "warframe_wiki",
        url: "https://wiki.warframe.com/w/The_Descendia",
        section: "Mechanics, Penances, Blessings, Rewards",
        patchVersion: "41.0+",
        summary: "Player-facing Penance names/effects, Eximus Cabal variants, Marie Leroux and Lyon Allard Blessings, Normal vs Steel Path independent weekly reward tracks.",
    },
    {
        id: "wiki-roathe-boss",
        authority: "warframe_wiki",
        url: "https://wiki.warframe.com/w/Roathe_(Boss)",
        section: "Behavior & Drop Table",
        patchVersion: "41.0+",
        summary: "Infernum 21 Roathe's Oblivion repeatable boss mechanics and Uriel / Vinquibus blueprint drops.",
    },
    {
        id: "de-export-regions",
        authority: "public_export",
        url: "external/warframe-public-export-plus/raw/ExportRegions.json",
        section: "SolNode253–SolNode256",
        patchVersion: "41.0+",
        summary: "Authoritative node tags, MT_DESCENT mission type, FC_OROKIN faction, base enemy levels (65, 72, 79, 86), DevilTower level paths, and TauPrequelQuestKeyChain prerequisite.",
    },
    {
        id: "de-transient-rewards",
        authority: "digital_extremes",
        url: "https://www.warframe.com/droptables",
        section: "transientRewards.json — The Descendia (8 objective tables)",
        patchVersion: "41.0+",
        summary: "Official drop probabilities for Common, Uncommon, Rare, Steel Essence, Infernum 6 & 13 Arcanes (SP), Infernum 20 Triple Arcanes (Normal & SP), and Roathe.",
    },
    {
        id: "wfcd-worldstate-parser-descendia",
        authority: "wfcd",
        url: "https://github.com/WFCD/warframe-worldstate-parser/blob/main/lib/models/Descendia.ts",
        section: "Descendia model & test/data/Descendia.json (RandSeed 2512983008)",
        patchVersion: "41.0+",
        summary: "WorldState Descents[0] schema, DT_* objective keys, CoH*/NC_* challenge/aura/spec identifiers, and splitResourceName title-case mangling.",
    },
];

interface ObjectiveCatalogEntry {
    canonicalKey: string;
    title: string;
    help: string;
}

const OBJECTIVE_CATALOG: Readonly<Record<string, ObjectiveCatalogEntry>> = {
    DT_EXTERMINATE: {
        canonicalKey: "DT_EXTERMINATE",
        title: "Exterminate",
        help: "Eliminate the required quota of enemies on this Infernum floor to open the descent portal.",
    },
    DT_EXTERMINATION: {
        canonicalKey: "DT_EXTERMINATION",
        title: "Exterminate",
        help: "Eliminate the required quota of enemies on this Infernum floor to open the descent portal.",
    },
    DT_ALCHEMY: {
        canonicalKey: "DT_ALCHEMY",
        title: "Alchemy",
        help: "Fill the Crucible with matching elemental Amphors dropped by defeated foes, then vent excess pressure.",
    },
    DT_DEFENSE: {
        canonicalKey: "DT_DEFENSE",
        title: "Defense",
        help: "Protect the floor's defense target against a concentrated wave assault.",
    },
    DT_SABOTAGE_HIVE: {
        canonicalKey: "DT_SABOTAGE_HIVE",
        title: "Hive Sabotage",
        help: "Destroy the protective Tumor Nodes around each Infested Hive, then eliminate the vulnerable Hives.",
    },
    DT_PRESURE_GAUGE: {
        canonicalKey: "DT_PRESURE_GAUGE",
        title: "Pressure Gauge",
        help: "Keep arena pressure gauges within safe operating thresholds while repelling attackers.",
    },
    DT_PRESSURE_GAUGE: {
        canonicalKey: "DT_PRESSURE_GAUGE",
        title: "Pressure Gauge",
        help: "Keep arena pressure gauges within safe operating thresholds while repelling attackers.",
    },
    DT_COLLECTION: {
        canonicalKey: "DT_COLLECTION",
        title: "Soul/Tribute Collection",
        help: "Gather dropped tributes from slain enemies and deposit them at the floor's collection focus.",
    },
    DT_PROTOFRAME: {
        canonicalKey: "DT_PROTOFRAME",
        title: "Sanctuary / Oblivion Encounter",
        help: "Checkpoint floor: claim a Sanctuary Blessing and lock in weekly floor progress on Infernums 7 and 14, or confront Roathe on Infernum 21.",
    },
    DT_NETRACELLS: {
        canonicalKey: "DT_NETRACELLS",
        title: "Netracell Elimination",
        help: "Defeat enemies inside the marked security radius to drain the anchor bar and unlock the descent.",
    },
    DT_MIMICS: {
        canonicalKey: "DT_MIMICS",
        title: "Mimic Hunt",
        help: "Expose and destroy disguised Mimics hidden among props and containers across the arena.",
    },
    DT_SABOTAGE_DEFENSE: {
        canonicalKey: "DT_SABOTAGE_DEFENSE",
        title: "Sabotage Defense",
        help: "Defend the sabotage console and reactor core while the floor's disruption timer completes.",
    },
    DT_SHRINE_DEFENSE: {
        canonicalKey: "DT_SHRINE_DEFENSE",
        title: "Shrine Defense",
        help: "Protect the sacred shrine against enemy waves and deliver offerings dropped by defeated foes.",
    },
    DT_EXCAVATION: {
        canonicalKey: "DT_EXCAVATION",
        title: "Excavation",
        help: "Power and shield active Excavators with Power Cells dropped by carrier units until extraction completes.",
    },
    DT_BOSS: {
        canonicalKey: "DT_BOSS",
        title: "Mini-Boss Arena",
        help: "Defeat the floor's featured VIP mini-boss combatant to advance deeper into The Precipice.",
    },
    DT_LOOT_CREATURES: {
        canonicalKey: "DT_LOOT_CREATURES",
        title: "Gruzzling Plunder",
        help: "Intercept and eliminate fleeing Gruzzlings before they escape through Void portals with floor loot.",
    },
    DT_RACE: {
        canonicalKey: "DT_RACE",
        title: "Precipice Race",
        help: "Clear the sequential parkour gates across the Precipice arena before the countdown expires.",
    },
    DT_INFESTED_SALVAGE: {
        canonicalKey: "DT_INFESTED_SALVAGE",
        title: "Infested Salvage",
        help: "Feed Antiserum Charges into Vaporizers to preserve armor integrity until floor decryption finishes.",
    },
    DT_SURVIVAL: {
        canonicalKey: "DT_SURVIVAL",
        title: "Survival",
        help: "Outlast the floor timer while maintaining life support from enemy drops and capsules.",
    },
    DT_DISRUPTION: {
        canonicalKey: "DT_DISRUPTION",
        title: "Disruption",
        help: "Activate Conduits with fallen keys and eliminate Demolishers before they detonate the Conduit.",
    },
    DT_CAPTURE: {
        canonicalKey: "DT_CAPTURE",
        title: "Legacyte Capture",
        help: "Track, weaken, and capture the fleeing target before it escapes the floor.",
    },
    DT_ENDLESS_CAPTURE: {
        canonicalKey: "DT_ENDLESS_CAPTURE",
        title: "Legacyte Capture",
        help: "Track, weaken, and capture the fleeing target before it escapes the floor.",
    },
    DT_SCAVENGE: {
        canonicalKey: "DT_SCAVENGE",
        title: "Scavenge",
        help: "Break open hoards and hidden caches across the floor to secure required spoils.",
    },
    DT_VOID_FLOOD: {
        canonicalKey: "DT_VOID_FLOOD",
        title: "Void Flood",
        help: "Collect Vitoplast orbs while airborne and seal Void ruptures across the arena.",
    },
    DT_VOID_CASCADE: {
        canonicalKey: "DT_VOID_CASCADE",
        title: "Void Cascade",
        help: "Purge possessed Exolizers using Operator Void attacks and eliminate Thrax manifestations.",
    },
};

export const DESCENDIA_CHECKPOINTS: Readonly<Record<7 | 14 | 21, DescendiaCheckpointInfo>> = {
    7: {
        checkpointNumber: 1,
        hostName: "Marie Leroux",
        protoframeLabel: "Wisp Protoframe",
        nodeTag: "SolNode254",
        nodeName: "Marie's Sanctuary",
        role: "sanctuary_blessing",
        summary: "Weekly checkpoint (SolNode254 — Descend from Marie's Sanctuary). Unlocks direct weekly re-entry at Infernum 7 and grants 1 of 2 restorative Marie Blessings for the remainder of the run.",
        knownBlessings: [
            {
                name: "Holy Roller",
                effect: "Rolling restores 200 Shields.",
            },
            {
                name: "Angelic Balm",
                effect: "Continuously regenerates 10 Energy/s and 50 Health/s.",
            },
        ],
    },
    14: {
        checkpointNumber: 2,
        hostName: "Lyon Allard",
        protoframeLabel: "Harrow Protoframe",
        nodeTag: "SolNode255",
        nodeName: "Lyon's Sanctuary",
        role: "sanctuary_blessing",
        summary: "Weekly checkpoint (SolNode255 — Descend from Lyon's Sanctuary). Unlocks direct weekly re-entry at Infernum 14 and offers 1 of 2 risk/reward Lyon Blessings for the final descent.",
        knownBlessings: [
            {
                name: "Ascendant Penance",
                effect: "Abilities cost no Energy, instead consuming 200% of their Energy cost in Health.",
            },
            {
                name: "Flowing Slayer",
                effect: "On kill: +25% Ammo Efficiency for 5s (stacks up to 3x) plus increased weapon base damage.",
            },
            {
                name: "Restrained Fury",
                effect: "Trades movement speed for amplified combat damage output.",
            },
        ],
    },
    21: {
        checkpointNumber: 3,
        hostName: "Roathe",
        protoframeLabel: "Uriel Protoframe",
        nodeTag: "SolNode256",
        nodeName: "Roathe's Oblivion",
        role: "final_boss",
        summary: "Final boss checkpoint (SolNode256 — Roathe's Oblivion). Defeating Roathe completes the weekly 21-Infernum descent and unlocks repeatable direct boss entry for Uriel and Vinquibus blueprints.",
    },
};

const COMMON_REWARD_TIER: DescendiaFloorRewardTier = {
    tierId: "common_resources",
    label: "Common Infernum Cache",
    normalSummary: "Floor-cadence note: weekly Normal resource/Endo cache (2-Infernum chapter cadence; Normal resource table is not published in DE transientRewards.json).",
    steelPathSummary: "Verified DE drop table: 75× Ignia (50%) or 15× Maphica (50%).",
    repeatable: false,
    dropTableNames: ["The Descendia: Common Rewards (Steel Path)"],
    notableItems: [
        { name: "75× Ignia", catalogQuery: "Ignia", chanceLabel: "50% (SP)" },
        { name: "15× Maphica", catalogQuery: "Maphica", chanceLabel: "50% (SP)" },
    ],
};

const UNCOMMON_REWARD_TIER: DescendiaFloorRewardTier = {
    tierId: "uncommon_utility",
    label: "Uncommon Infernum Cache",
    normalSummary: "Floor-cadence note: weekly Normal mid-chapter cache (2-Infernum chapter cadence; Normal pool is not published in DE transientRewards.json).",
    steelPathSummary: "Verified DE drop table: Forma BP, Veiled Riven Mod (Melee/Pistol/Rifle/Shotgun/Zaw/Kitgun), Arcane Adapter (Primary/Secondary/Melee/Amp), or 3-Day Booster (Affinity/Resource Drop Chance/Mod Drop Chance) — 14 items @ 7.14% each.",
    repeatable: false,
    dropTableNames: ["The Descendia: Uncommon Rewards (Steel Path)"],
    notableItems: [
        { name: "Forma Blueprint", catalogQuery: "Forma Blueprint", chanceLabel: "7.14% (SP)" },
        { name: "Rifle Riven Mod", catalogQuery: "Rifle Riven Mod", chanceLabel: "7.14% (SP)" },
        { name: "Melee Riven Mod", catalogQuery: "Melee Riven Mod", chanceLabel: "7.14% (SP)" },
        { name: "Primary Arcane Adapter", catalogQuery: "Primary Arcane Adapter", chanceLabel: "7.14% (SP)" },
        { name: "Melee Arcane Adapter", catalogQuery: "Melee Arcane Adapter", chanceLabel: "7.14% (SP)" },
        { name: "3 Day Affinity Booster", catalogQuery: "Affinity Booster", chanceLabel: "7.14% (SP)" },
    ],
};

const CHAPTER_ARCANE_REWARD_TIER: DescendiaFloorRewardTier = {
    tierId: "chapter_arcane",
    label: "Infernum Arcane Reward",
    normalSummary: "Floor-cadence note: weekly 1× classic Arcane reward on Normal (Normal single-Arcane pool is not published separately in DE transientRewards.json).",
    steelPathSummary: "Verified DE drop table: 1× Old Peace / Descendia Arcane (9 Arcanes @ 11.11% each).",
    repeatable: false,
    dropTableNames: ["The Descendia: Infernum 6 and 13 Arcane Rewards (Steel Path)"],
    notableItems: [
        { name: "Arcane Concentration", catalogQuery: "Arcane Concentration", chanceLabel: "11.11% (SP)" },
        { name: "Arcane Expertise", catalogQuery: "Arcane Expertise", chanceLabel: "11.11% (SP)" },
        { name: "Arcane Persistence", catalogQuery: "Arcane Persistence", chanceLabel: "11.11% (SP)" },
        { name: "Arcane Circumvent", catalogQuery: "Arcane Circumvent", chanceLabel: "11.11% (SP)" },
        { name: "Primary Bulwark", catalogQuery: "Primary Bulwark", chanceLabel: "11.11% (SP)" },
        { name: "Primary Debilitate", catalogQuery: "Primary Debilitate", chanceLabel: "11.11% (SP)" },
        { name: "Primary Overcharge", catalogQuery: "Primary Overcharge", chanceLabel: "11.11% (SP)" },
        { name: "Secondary Irradiate", catalogQuery: "Secondary Irradiate", chanceLabel: "11.11% (SP)" },
        { name: "Melee Careen", catalogQuery: "Melee Careen", chanceLabel: "11.11% (SP)" },
    ],
};

const RARE_ENDGAME_REWARD_TIER: DescendiaFloorRewardTier = {
    tierId: "rare_endgame",
    label: "Rare Infernum Cache",
    normalSummary: "Floor-cadence note: weekly Chapter III mid-tier cache (2-Infernum cadence; Normal pool is not published in DE transientRewards.json).",
    steelPathSummary: "Verified DE drop table: Orokin Catalyst BP, Orokin Reactor BP, Omni Forma BP, or Eidolon Lens BP (19.36% each), or Crimson/Azure/Amber Archon Shard (7.52% each). Steel Path chapter cadence also awards 25× Steel Essence (cadence floor assignment noted separately from DE table).",
    repeatable: false,
    dropTableNames: [
        "The Descendia: Rare Rewards (Steel Path)",
        "The Descendia: Steel Essence Rewards (Steel Path)",
    ],
    notableItems: [
        { name: "Omni Forma Blueprint", catalogQuery: "Omni Forma Blueprint", chanceLabel: "19.36% (SP)" },
        { name: "Orokin Catalyst Blueprint", catalogQuery: "Orokin Catalyst Blueprint", chanceLabel: "19.36% (SP)" },
        { name: "Orokin Reactor Blueprint", catalogQuery: "Orokin Reactor Blueprint", chanceLabel: "19.36% (SP)" },
        { name: "Eidolon Lens Blueprint", catalogQuery: "Eidolon Lens Blueprint", chanceLabel: "19.36% (SP)" },
        { name: "Crimson Archon Shard", catalogQuery: "Crimson Archon Shard", chanceLabel: "7.52% (SP)" },
        { name: "Azure Archon Shard", catalogQuery: "Azure Archon Shard", chanceLabel: "7.52% (SP)" },
        { name: "Amber Archon Shard", catalogQuery: "Amber Archon Shard", chanceLabel: "7.52% (SP)" },
        { name: "25× Steel Essence", catalogQuery: "Steel Essence", chanceLabel: "100% (SP cadence)" },
    ],
};

const TRIPLE_ARCANE_REWARD_TIER: DescendiaFloorRewardTier = {
    tierId: "triple_arcane",
    label: "Infernum 20 Triple Arcane Reward",
    normalSummary: "Verified DE drop table: 3× identical classic Arcane from 27-Arcane pool (3.7% each, including Arcane Avenger, Fury, Aegis, Guardian, Velocity, Precision).",
    steelPathSummary: "Verified DE drop table: 3× identical Old Peace / Descendia Arcane from 9-Arcane pool (11.11% each).",
    repeatable: false,
    dropTableNames: [
        "The Descendia: Infernum 20 Triple Arcane Rewards",
        "The Descendia: Infernum 20 Triple Arcane Rewards (Steel Path)",
    ],
    notableItems: [
        { name: "3× Arcane Concentration", catalogQuery: "Arcane Concentration", chanceLabel: "11.11% (SP)" },
        { name: "3× Arcane Expertise", catalogQuery: "Arcane Expertise", chanceLabel: "11.11% (SP)" },
        { name: "3× Arcane Persistence", catalogQuery: "Arcane Persistence", chanceLabel: "11.11% (SP)" },
        { name: "3× Arcane Avenger", catalogQuery: "Arcane Avenger", chanceLabel: "3.7% (Normal)" },
        { name: "3× Arcane Aegis", catalogQuery: "Arcane Aegis", chanceLabel: "3.7% (Normal)" },
        { name: "3× Arcane Fury", catalogQuery: "Arcane Fury", chanceLabel: "3.7% (Normal)" },
    ],
};

const ROATHE_BOSS_REWARD_TIER: DescendiaFloorRewardTier = {
    tierId: "roathe_boss",
    label: "Roathe's Oblivion Boss Drop",
    normalSummary: "Verified DE drop table (repeatable): 1× Uriel component blueprint (Chassis/Neuroptics/Systems) or Vinquibus blueprint/part (8 items @ 12.5% each), plus Ignia and Maphica boss drops.",
    steelPathSummary: "Verified DE drop table (repeatable): 1× Uriel component blueprint or Vinquibus blueprint/part (8 items @ 12.5% each), plus Steel Path Ignia/Maphica and weekly 25× Steel Essence cadence table.",
    repeatable: true,
    dropTableNames: [
        "The Descendia: Roathe",
        "The Descendia: Steel Essence Rewards (Steel Path)",
    ],
    notableItems: [
        { name: "Uriel Chassis Blueprint", catalogQuery: "Uriel Chassis Blueprint", chanceLabel: "12.5%" },
        { name: "Uriel Neuroptics Blueprint", catalogQuery: "Uriel Neuroptics Blueprint", chanceLabel: "12.5%" },
        { name: "Uriel Systems Blueprint", catalogQuery: "Uriel Systems Blueprint", chanceLabel: "12.5%" },
        { name: "Vinquibus Blueprint", catalogQuery: "Vinquibus Blueprint", chanceLabel: "12.5%" },
        { name: "Vinquibus Barrel Blueprint", catalogQuery: "Vinquibus Barrel Blueprint", chanceLabel: "12.5%" },
        { name: "Vinquibus Blade Blueprint", catalogQuery: "Vinquibus Blade Blueprint", chanceLabel: "12.5%" },
        { name: "Vinquibus Receiver Blueprint", catalogQuery: "Vinquibus Receiver Blueprint", chanceLabel: "12.5%" },
        { name: "Vinquibus Stock Blueprint", catalogQuery: "Vinquibus Stock Blueprint", chanceLabel: "12.5%" },
    ],
};

export const DESCENDIA_FLOOR_REWARD_TIERS: Readonly<Record<number, DescendiaFloorRewardTier>> = {
    2: COMMON_REWARD_TIER,
    4: UNCOMMON_REWARD_TIER,
    6: CHAPTER_ARCANE_REWARD_TIER,
    9: COMMON_REWARD_TIER,
    11: UNCOMMON_REWARD_TIER,
    13: CHAPTER_ARCANE_REWARD_TIER,
    16: COMMON_REWARD_TIER,
    18: RARE_ENDGAME_REWARD_TIER,
    20: TRIPLE_ARCANE_REWARD_TIER,
    21: ROATHE_BOSS_REWARD_TIER,
};

interface PenanceCatalogEntry {
    slug: string;
    label: string;
    effectDescription: string;
}

const PENANCE_ENTRIES: readonly { aliases: readonly string[]; entry: PenanceCatalogEntry }[] = [
    {
        aliases: ["wisp", "marieleroux", "mariesanctuary"],
        entry: {
            slug: "maries_sanctuary",
            label: "Marie's Sanctuary — Marie Leroux",
            effectDescription: "Sanctuary checkpoint hosted by Marie Leroux. No hazard Penance active — select a restorative Marie Blessing and save weekly Infernum 7 progress.",
        },
    },
    {
        aliases: ["harrow", "lyonallard", "lyonsanctuary"],
        entry: {
            slug: "lyons_sanctuary",
            label: "Lyon's Sanctuary — Lyon Allard",
            effectDescription: "Sanctuary checkpoint hosted by Lyon Allard. No hazard Penance active — select a risk/reward Lyon Blessing and save weekly Infernum 14 progress.",
        },
    },
    {
        aliases: ["devil", "roathe", "roathesolivion", "roathesoblivion", "bossarenauriel"],
        entry: {
            slug: "roathes_oblivion",
            label: "Roathe's Oblivion — Roathe",
            effectDescription: "Final Infernum boss confrontation against Roathe. Repeatable once unlocked for the week to farm Uriel and Vinquibus blueprints.",
        },
    },
    {
        aliases: ["jadeguardian"],
        entry: {
            slug: "jade_guardian",
            label: "Eximus Cabal: Jade Guardian",
            effectDescription: "Greatly increased Eximus spawn rate featuring Jade Light, Guardian, and Energy Leech Eximus units.",
        },
    },
    {
        aliases: ["unseenfoes", "hiddenthreats"],
        entry: {
            slug: "hidden_threats",
            label: "Hidden Threats",
            effectDescription: "Enemies remain cloaked until they attack or Tenno move into close proximity.",
        },
    },
    {
        aliases: ["securityspin", "laserlimbo"],
        entry: {
            slug: "laser_limbo",
            label: "Laser Limbo",
            effectDescription: "Sweeping security laser beams rotate across the arena, inflicting heavy damage and status effects on contact.",
        },
    },
    {
        aliases: ["shockingleech"],
        entry: {
            slug: "shocking_leech",
            label: "Eximus Cabal: Shocking Leech",
            effectDescription: "Greatly increased Eximus spawn rate featuring Shock, Leech, and Energy Leech Eximus units.",
        },
    },
    {
        aliases: ["freezeinshoot", "freezenshoot", "frozenlight"],
        entry: {
            slug: "frozen_volley",
            label: "Eximus Cabal: Frozen Volley",
            effectDescription: "Greatly increased Eximus spawn rate featuring Arctic, Blitz, and frost-barrage Eximus units.",
        },
    },
    {
        aliases: ["narmerphobia", "narmerdeacons"],
        entry: {
            slug: "narmer_phobia",
            label: "Narmer Deacons",
            effectDescription: "Invulnerable Narmer Deacons patrol the floor; entering their vision cone slows movement and hinders Warframe momentum.",
        },
    },
    {
        aliases: ["rocketsonly"],
        entry: {
            slug: "rockets_only",
            label: "Foes Vulnerable to Rockets",
            effectDescription: "Enemies resist conventional weapon fire and take full damage from arena-dropped Thermian RPG rockets.",
        },
    },
    {
        aliases: ["rocketspawn"],
        entry: {
            slug: "rocket_spawn",
            label: "Thermian RPG Drops",
            effectDescription: "Defeated enemies and floor caches spawn Thermian RPG launchers across the arena.",
        },
    },
    {
        aliases: ["basicmimics", "mimics"],
        entry: {
            slug: "mimic_ambush",
            label: "Mimic Ambush",
            effectDescription: "Sentient Mimics disguise themselves as containers and arena props until approached or damaged.",
        },
    },
    {
        aliases: ["basicrace"],
        entry: {
            slug: "precipice_race",
            label: "Precipice Time Trial",
            effectDescription: "Navigate sequential parkour checkpoints across the Precipice arena before the timer runs out.",
        },
    },
    {
        aliases: ["minefield"],
        entry: {
            slug: "minefield",
            label: "Minefield",
            effectDescription: "Proximity mines blanket the arena floor, detonating for blast damage and knockdown when triggered.",
        },
    },
    {
        aliases: ["glassmaker", "glassmakercephalites"],
        entry: {
            slug: "glassmaker_cephalites",
            label: "Glassmaker Cephalites",
            effectDescription: "Enemies become armored in Cephalite glass; shatter the glowing glass shards to strip their invulnerability.",
        },
    },
    {
        aliases: ["toxicfire", "toxicflames"],
        entry: {
            slug: "toxic_flames",
            label: "Eximus Cabal: Toxic Flames",
            effectDescription: "Greatly increased Eximus spawn rate featuring Venomous (Toxin) and Arson (Heat) Eximus units.",
        },
    },
    {
        aliases: ["necromechweakpoints", "genericfortifiedfoesweakpoint", "weakpointhorde"],
        entry: {
            slug: "weakpoints_only",
            label: "Only Weak Points Are Vulnerable",
            effectDescription: "Fortified enemies resist non-critical body hits; strike exposed weak points to deal full damage.",
        },
    },
    {
        aliases: ["johnprodman"],
        entry: {
            slug: "john_prodman",
            label: "John Prodman",
            effectDescription: "Corpus legend John Prodman enters the arena armed with a Prova and boss-grade resilience.",
        },
    },
    {
        aliases: ["basiclootcreatures", "plunderroulette", "gruzzlings"],
        entry: {
            slug: "plunder_roulette",
            label: "Plunder Roulette",
            effectDescription: "Mischievous Gruzzling loot carriers attempt to flee through portals with hoarded floor spoils.",
        },
    },
    {
        aliases: ["manics", "manicmania"],
        entry: {
            slug: "manic_mania",
            label: "Manic Mania",
            effectDescription: "Cloaking Grineer Manics teleport aggressively around the squad and regenerate health if disengaged.",
        },
    },
    {
        aliases: ["grenadesonly"],
        entry: {
            slug: "grenades_only",
            label: "Foes Vulnerable to Grenades",
            effectDescription: "Enemies shrug off standard weapon fire and must be eliminated with arena ordnance grenades.",
        },
    },
    {
        aliases: ["grenadespawn"],
        entry: {
            slug: "grenade_spawn",
            label: "Ordnance Grenade Drops",
            effectDescription: "Defeated enemies and arena caches drop throwable high-explosive grenades.",
        },
    },
    {
        aliases: ["fierytrail"],
        entry: {
            slug: "fiery_trail",
            label: "Fiery Trail",
            effectDescription: "Enemies leave scorching trails of fire in their wake that inflict Heat status on contact.",
        },
    },
    {
        aliases: ["arbitrationdrones"],
        entry: {
            slug: "arbitration_drones",
            label: "Arbitration Drones",
            effectDescription: "Shield Drones render linked enemies invulnerable to damage and Warframe abilities until destroyed.",
        },
    },
    {
        aliases: ["gigantism"],
        entry: {
            slug: "gigantism",
            label: "Gigantism",
            effectDescription: "Oversized enemies spawn across the arena with enlarged hitboxes, melee reach, and durability.",
        },
    },
    {
        aliases: ["headstompers"],
        entry: {
            slug: "head_stompers",
            label: "Head Stompers",
            effectDescription: "Aerial slams and downward stomps deal amplified damage while enemies resist grounded attacks.",
        },
    },
    {
        aliases: ["juggernauts", "juggernaut"],
        entry: {
            slug: "juggernauts",
            label: "Juggernaut Stampede",
            effectDescription: "Heavily armored Infested Juggernauts charge through the floor; target their exposed belly or spine weak spots.",
        },
    },
    {
        aliases: ["solbanished", "solsfury"],
        entry: {
            slug: "sol_banished",
            label: "Sol Banished",
            effectDescription: "Oppressive darkness shrouds the arena while solar/Void hazard beams punish exposed positions.",
        },
    },
    {
        aliases: ["chainsoffire", "firechains"],
        entry: {
            slug: "chains_of_fire",
            label: "Chains of Fire",
            effectDescription: "Burning chains tether nearby enemies together and scorch players who cross the beam.",
        },
    },
    {
        aliases: ["chemicalwarfare", "poisongas"],
        entry: {
            slug: "chemical_warfare",
            label: "Chemical Warfare",
            effectDescription: "Poison gas deals continuous Toxin damage across the arena; slain enemies drop temporary cleansing zones.",
        },
    },
    {
        aliases: ["frictionless", "lowfriction"],
        entry: {
            slug: "frictionless",
            label: "Frictionless",
            effectDescription: "Arena floor friction is drastically reduced, causing rapid sliding movement.",
        },
    },
    {
        aliases: ["vampiricliminus", "liminus"],
        entry: {
            slug: "vampiric_liminus",
            label: "Vampiric Liminus",
            effectDescription: "Immortal Vampiric Liminus shades stalk players, draining Health and Energy on close contact.",
        },
    },
    {
        aliases: ["leechblitz"],
        entry: {
            slug: "leech_blitz",
            label: "Eximus Cabal: Leech Blitz",
            effectDescription: "Greatly increased Eximus spawn rate featuring Blitz, Guardian, and Leech Eximus units.",
        },
    },
    {
        aliases: ["fireandice"],
        entry: {
            slug: "fire_and_ice",
            label: "Eximus Cabal: Fire & Ice",
            effectDescription: "Greatly increased Eximus spawn rate featuring Arctic, Arson, and Blitz Eximus units.",
        },
    },
    {
        aliases: ["harbingers"],
        entry: {
            slug: "harbingers",
            label: "Harbingers",
            effectDescription: "Elite harbinger units reinforce enemy waves with wide-area hazard attacks.",
        },
    },
    {
        aliases: ["kullervo", "kullervoboss"],
        entry: {
            slug: "kullervo_confrontation",
            label: "Kullervo Confrontation",
            effectDescription: "Confront Kullervo in close quarters while evading Overguard knife barrages and heavy melee teleports.",
        },
    },
    {
        aliases: ["infestedoni", "oni"],
        entry: {
            slug: "infested_oni",
            label: "Infested Oni",
            effectDescription: "An attenuated Infested Oni mini-boss stalks the floor alongside Infested reinforcements.",
        },
    },
];

const ENEMY_SPEC_ENTRIES: readonly { aliases: readonly string[]; entry: PenanceCatalogEntry }[] = [
    {
        aliases: ["grineersealabexterminate"],
        entry: {
            slug: "drekar_grineer_sealab",
            label: "Drekar Grineer (Sealab)",
            effectDescription: "Spawns Uranus Sealab Drekar Grineer marine squads.",
        },
    },
    {
        aliases: ["grineerzarimanexterminate"],
        entry: {
            slug: "kuva_grineer_zariman",
            label: "Kuva Grineer (Zariman)",
            effectDescription: "Spawns Zariman boarding Kuva Grineer assault squads.",
        },
    },
    {
        aliases: ["grineernightwatchexterminate"],
        entry: {
            slug: "nightwatch_grineer",
            label: "Nightwatch Grineer",
            effectDescription: "Spawns elite Nightwatch Corps Grineer units.",
        },
    },
    {
        aliases: ["corpusgrineermix"],
        entry: {
            slug: "corpus_grineer_mix",
            label: "Corpus & Grineer Crossfire",
            effectDescription: "Spawns mixed Corpus and Grineer combat squads.",
        },
    },
    {
        aliases: ["duvirimitwsurvival"],
        entry: {
            slug: "the_murmur",
            label: "The Murmur",
            effectDescription: "Spawns Anatomica Murmur constructs and fragmented entities.",
        },
    },
    {
        aliases: ["forestgrineerfairy"],
        entry: {
            slug: "frontier_grineer",
            label: "Frontier Grineer",
            effectDescription: "Spawns Frontier Grineer forest squads and aerial support units.",
        },
    },
    {
        aliases: ["vaniaexterminatetechrot", "techrot"],
        entry: {
            slug: "hollvania_techrot",
            label: "Höllvania Techrot",
            effectDescription: "Spawns 1999 Höllvania Techrot infested packs.",
        },
    },
    {
        aliases: ["vaniaexterminatescaldra", "scaldraexterminate", "scaldra"],
        entry: {
            slug: "hollvania_scaldra",
            label: "Höllvania Scaldra",
            effectDescription: "Spawns 1999 Höllvania Scaldra chemical-trooper squads.",
        },
    },
    {
        aliases: ["corpusexterminaterobots"],
        entry: {
            slug: "corpus_robotics",
            label: "Corpus Robotics",
            effectDescription: "Spawns MOA, Osprey, and Bursa Corpus robotic proxies.",
        },
    },
    {
        aliases: ["corpusgrineerinvasionhard"],
        entry: {
            slug: "heavy_crossfire_invasion",
            label: "Heavy Crossfire Invasion",
            effectDescription: "Spawns heavy Grineer and Corpus invasion units simultaneously.",
        },
    },
    {
        aliases: ["necromech"],
        entry: {
            slug: "rogue_necramechs",
            label: "Rogue Necramechs",
            effectDescription: "Spawns Rogue Voidrig and Bonewidow Necramechs — target arm and canister weakpoints.",
        },
    },
    {
        aliases: ["corpusvenusresearchfacility"],
        entry: {
            slug: "venus_corpus_research",
            label: "Venus Corpus Research",
            effectDescription: "Spawns Venus / Orb Vallis Corpus research facility units.",
        },
    },
    {
        aliases: ["manic"],
        entry: {
            slug: "grineer_manics",
            label: "Grineer Manics",
            effectDescription: "Spawns cloaking, teleporting Grineer Manic ambush packs.",
        },
    },
    {
        aliases: ["orokinexterminate", "orokinexterminateb"],
        entry: {
            slug: "orokin_corrupted",
            label: "Orokin Corrupted",
            effectDescription: "Spawns Orokin Tower Corrupted assault squads.",
        },
    },
    {
        aliases: ["pnwnarmercorpusgasexterminate", "narmercorpusgasexterminate"],
        entry: {
            slug: "narmer_corpus_gas_city",
            label: "Narmer Corpus (Gas City)",
            effectDescription: "Spawns Post-New-War Narmer Corpus and Amalgam Gas City units.",
        },
    },
    {
        aliases: ["entratiexterminate"],
        entry: {
            slug: "entrati_lab_murmur",
            label: "Entrati Lab Murmur",
            effectDescription: "Spawns Albrecht's Laboratories Rogue Culverins, Arcocanids, and Murmur units.",
        },
    },
];

const PENANCE_LOOKUP: ReadonlyMap<string, PenanceCatalogEntry> = new Map(
    PENANCE_ENTRIES.flatMap(({ aliases, entry }) => aliases.map((alias) => [alias, entry] as const)),
);

const ENEMY_SPEC_LOOKUP: ReadonlyMap<string, PenanceCatalogEntry> = new Map(
    ENEMY_SPEC_ENTRIES.flatMap(({ aliases, entry }) => aliases.map((alias) => [alias, entry] as const)),
);

function toLookupToken(raw: string): string {
    const baseName = (raw.split("/").pop() ?? raw).replace(/\.level$/i, "").trim();
    const withoutPrefix = baseName
        .replace(/^(?:N\s*C_|NC_)\s*/i, "")
        .replace(/^(?:Co\s*H|CoH)(?=[A-Z\s_])/i, "");
    const compact = withoutPrefix.toLowerCase().replace(/[^a-z0-9]/g, "");
    const strippedSuffix = compact
        .replace(/(?:enhancementaura|aura|spec[ab]|spec)$/, "");
    return strippedSuffix.length >= 3 ? strippedSuffix : compact;
}

function formatTitleWord(word: string): string {
    if (!word) return "";
    if (/^(?:RPG|MOA|PNW|MITW|VIP)$/.test(word)) return word;
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export function cleanDescendiaIdentifier(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) return "";

    const baseName = (trimmed.split("/").pop() ?? trimmed).replace(/\.level$/i, "").trim();
    if (/^(?:DT_|D\s+T_)/i.test(baseName)) {
        const canonicalDt = baseName.replace(/\s+/g, "").toUpperCase().replace(/^DT_/, "");
        return canonicalDt
            .split("_")
            .filter(Boolean)
            .map(formatTitleWord)
            .join(" ");
    }

    const collapsedAcronyms = baseName
        .replace(/^(?:N\s*C_|NC_)\s*/i, "")
        .replace(/^(?:Co\s*H|CoH)(?=[A-Z\s_])/i, "")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .replace(/_/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/\b([A-Z])(?:\s+[A-Z])+\b/g, (match) => match.replace(/\s+/g, ""));

    const strippedNoise = collapsedAcronyms
        .replace(/\s+(?:Enhancement\s+)?Aura$/i, "")
        .replace(/\s+Spec(?:\s+[A-Z])?$/i, "")
        .trim();

    const sourceWords = (strippedNoise || collapsedAcronyms).split(/\s+/).filter(Boolean);
    return sourceWords.map(formatTitleWord).join(" ");
}

function toSnakeSlug(label: string): string {
    return label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "") || "unknown";
}

// Reconciles DE ExportRegions.json exact nodes (SolNode253=65, SolNode254=72, SolNode255=79, SolNode256=86)
// with the 65–85 regular-floor curve across Chapters I–III; Steel Path applies Warframe's +100 modifier.
export function computeDescendiaEnemyLevels(floorIndex: number): {
    normalEnemyLevel: number;
    steelPathEnemyLevel: number;
} {
    const clamped = Math.max(1, Math.trunc(floorIndex));
    const normalEnemyLevel = clamped <= 6 ? 64 + clamped : 65 + clamped;
    return {
        normalEnemyLevel,
        steelPathEnemyLevel: normalEnemyLevel + 100,
    };
}

export function resolveDescendiaObjective(
    rawTypeKey?: unknown,
    rawType?: unknown,
): {
    objectiveKey: string;
    objectiveTitle: string;
    objectiveHelp: string;
    isKnownObjective: boolean;
} {
    const keyInput = typeof rawTypeKey === "string" ? rawTypeKey.trim() : "";
    const labelInput = typeof rawType === "string" ? rawType.trim() : "";
    const candidate = keyInput || labelInput;

    if (!candidate) {
        return {
            objectiveKey: "UNKNOWN_OBJECTIVE",
            objectiveTitle: "Unknown Objective",
            objectiveHelp: "Floor objective key was missing from the World State payload.",
            isKnownObjective: false,
        };
    }

    const normalizedDtKey = /^(?:DT_|D\s+T_)/i.test(candidate)
        ? candidate.replace(/\s+/g, "").toUpperCase()
        : `DT_${candidate.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase()}`;

    const known = OBJECTIVE_CATALOG[normalizedDtKey];
    if (known) {
        return {
            objectiveKey: keyInput ? keyInput.replace(/\s+/g, "").toUpperCase() : known.canonicalKey,
            objectiveTitle: known.title,
            objectiveHelp: known.help,
            isKnownObjective: true,
        };
    }

    const cleanedTitle = cleanDescendiaIdentifier(candidate) || "Unrecognized Objective";
    const preservedKey = keyInput
        ? (/^(?:DT_|D\s+T_)/i.test(keyInput) ? keyInput.replace(/\s+/g, "").toUpperCase() : keyInput)
        : normalizedDtKey;

    return {
        objectiveKey: preservedKey,
        objectiveTitle: cleanedTitle,
        objectiveHelp: "Uncatalogued Descendia floor objective reported by World State; objective briefing not yet verified in local dictionary.",
        isKnownObjective: false,
    };
}

function resolveFloorPenance(
    rawChallengeKey: unknown,
    rawChallenge: unknown,
    checkpoint: DescendiaCheckpointInfo | null,
): {
    penanceKey: string;
    penanceTitle: string;
    penanceSummary: string;
    isKnownPenance: boolean;
    wasMissing: boolean;
} {
    const keyStr = typeof rawChallengeKey === "string" ? rawChallengeKey.trim() : "";
    const titleStr = typeof rawChallenge === "string" ? rawChallenge.trim() : "";
    const candidate = keyStr || titleStr;

    if (!candidate) {
        if (checkpoint) {
            return {
                penanceKey: checkpoint.nodeTag,
                penanceTitle: `${checkpoint.nodeName} — ${checkpoint.hostName}`,
                penanceSummary: checkpoint.summary,
                isKnownPenance: true,
                wasMissing: true,
            };
        }
        return {
            penanceKey: "UNKNOWN_PENANCE",
            penanceTitle: "Unknown Penance",
            penanceSummary: "Floor Penance identifier was missing from the World State payload.",
            isKnownPenance: false,
            wasMissing: true,
        };
    }

    const token = toLookupToken(candidate);
    const known = PENANCE_LOOKUP.get(token);
    const canonicalKey = keyStr
        ? keyStr.replace(/^N\s+C_\s*/i, "NC_").replace(/\s+/g, "")
        : candidate;

    if (known) {
        return {
            penanceKey: canonicalKey,
            penanceTitle: known.label,
            penanceSummary: known.effectDescription,
            isKnownPenance: true,
            wasMissing: false,
        };
    }

    const cleaned = cleanDescendiaIdentifier(titleStr || keyStr) || "Unrecognized Penance";
    return {
        penanceKey: canonicalKey,
        penanceTitle: cleaned,
        penanceSummary: "Uncatalogued Descendia Penance reported by World State; in-game hazard effect text not yet verified in local dictionary.",
        isKnownPenance: false,
        wasMissing: false,
    };
}

export function resolveDescendiaModifier(
    rawItem: unknown,
    kind: "penance" | "enemy_spec",
): DescendiaModifier | null {
    let rawName = "";
    let uniqueName: string | undefined;

    if (typeof rawItem === "string") {
        const trimmed = rawItem.trim();
        if (!trimmed) return null;
        rawName = trimmed;
        if (trimmed.startsWith("/")) {
            uniqueName = trimmed;
        }
    } else if (rawItem && typeof rawItem === "object") {
        const rec = rawItem as Record<string, unknown>;
        const nameVal = typeof rec.name === "string" ? rec.name.trim() : "";
        const uniqueVal = typeof rec.uniqueName === "string" ? rec.uniqueName.trim() : "";
        if (!nameVal && !uniqueVal) return null;
        rawName = nameVal || uniqueVal;
        if (uniqueVal) {
            uniqueName = uniqueVal;
        }
    } else {
        return null;
    }

    const lookupSource = uniqueName ?? rawName;
    const token = toLookupToken(lookupSource);
    const primaryDict = kind === "penance" ? PENANCE_LOOKUP : ENEMY_SPEC_LOOKUP;
    const secondaryDict = kind === "penance" ? ENEMY_SPEC_LOOKUP : PENANCE_LOOKUP;
    const matched = primaryDict.get(token) ?? secondaryDict.get(token);

    if (matched) {
        return {
            id: `${kind}:${matched.slug}`,
            rawName,
            ...(uniqueName !== undefined ? { uniqueName } : {}),
            kind,
            label: matched.label,
            effectDescription: matched.effectDescription,
            isKnownEffect: true,
        };
    }

    const fallbackLabel = cleanDescendiaIdentifier(rawName) || cleanDescendiaIdentifier(lookupSource) || "Unknown Modifier";
    const fallbackSlug = toSnakeSlug(fallbackLabel);
    const effectDescription = kind === "penance"
        ? "Uncatalogued Descendia Penance modifier reported by World State; in-game effect text not yet verified in local dictionary."
        : `Unverified enemy spawn specification (${fallbackLabel}) reported by World State.`;

    return {
        id: `${kind}:${fallbackSlug}`,
        rawName,
        ...(uniqueName !== undefined ? { uniqueName } : {}),
        kind,
        label: fallbackLabel,
        effectDescription,
        isKnownEffect: false,
    };
}

function resolveArenaLabel(rawLevel: unknown, rawLevelUniqueName: unknown): string | null {
    const uniqueStr = typeof rawLevelUniqueName === "string" ? rawLevelUniqueName.trim() : "";
    const levelStr = typeof rawLevel === "string" ? rawLevel.trim() : "";
    const source = uniqueStr || levelStr;
    if (!source) return null;

    const token = toLookupToken(source);
    if (token === "protoframeroomwisp") return "Marie's Sanctuary";
    if (token === "protoframeroomharrow") return "Lyon's Sanctuary";
    if (token === "bossarenauriel") return "Roathe's Oblivion";
    if (token === "spawnlobby") return "The Precipice Lobby";

    const cleaned = cleanDescendiaIdentifier(source);
    return cleaned || null;
}

function resolveCheckpointForFloor(
    floorIndex: number,
    rawChallengeKey: unknown,
    rawVip: unknown,
): DescendiaCheckpointInfo | null {
    if (floorIndex === 7 || floorIndex === 14 || floorIndex === 21) {
        return DESCENDIA_CHECKPOINTS[floorIndex];
    }
    const vipToken = toLookupToken(
        typeof rawVip === "string" && rawVip.trim()
            ? rawVip
            : typeof rawChallengeKey === "string"
                ? rawChallengeKey
                : "",
    );
    if (vipToken === "wisp") return DESCENDIA_CHECKPOINTS[7];
    if (vipToken === "harrow") return DESCENDIA_CHECKPOINTS[14];
    if (vipToken === "devil" || vipToken === "roathe") return DESCENDIA_CHECKPOINTS[21];
    return null;
}

function parseWorldStateTimestamp(rawDate: unknown): { iso: string; ms: number | null } {
    if (typeof rawDate === "string") {
        const trimmed = rawDate.trim();
        if (!trimmed) return { iso: "", ms: null };
        const parsed = Date.parse(trimmed);
        if (Number.isFinite(parsed)) {
            return { iso: new Date(parsed).toISOString(), ms: parsed };
        }
        const numeric = Number(trimmed);
        if (Number.isFinite(numeric)) {
            const ms = numeric < 1e12 ? numeric * 1000 : numeric;
            return { iso: new Date(ms).toISOString(), ms };
        }
        return { iso: trimmed, ms: null };
    }
    if (typeof rawDate === "number" && Number.isFinite(rawDate)) {
        const ms = rawDate < 1e12 ? rawDate * 1000 : rawDate;
        return { iso: new Date(ms).toISOString(), ms };
    }
    if (rawDate && typeof rawDate === "object") {
        const rec = rawDate as Record<string, unknown>;
        if ("$date" in rec) {
            const inner = rec.$date;
            if (typeof inner === "string" || typeof inner === "number") {
                return parseWorldStateTimestamp(inner);
            }
            if (inner && typeof inner === "object" && "$numberLong" in (inner as Record<string, unknown>)) {
                return parseWorldStateTimestamp((inner as Record<string, unknown>).$numberLong);
            }
        }
    }
    return { iso: "", ms: null };
}

function unwrapDescendiaCandidate(raw: unknown): Record<string, unknown> | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const rec = raw as Record<string, unknown>;

    if (Array.isArray(rec.challenges) || Array.isArray(rec.Challenges)) {
        return rec;
    }
    if (rec.descendia && typeof rec.descendia === "object" && !Array.isArray(rec.descendia)) {
        return unwrapDescendiaCandidate(rec.descendia);
    }
    if (Array.isArray(rec.Descents) && rec.Descents.length > 0) {
        return unwrapDescendiaCandidate(rec.Descents[0]);
    }
    return null;
}

function normalizeFloorRecord(rawFloor: Record<string, unknown>, floorIndex: number): NormalizedDescendiaFloor {
    const chapter: 1 | 2 | 3 = floorIndex <= 7 ? 1 : floorIndex <= 14 ? 2 : 3;
    const { normalEnemyLevel, steelPathEnemyLevel } = computeDescendiaEnemyLevels(floorIndex);
    const rawWarnings: string[] = [];

    const rawTypeKey = rawFloor.typeKey ?? rawFloor.Type;
    const rawType = rawFloor.type ?? rawFloor.Type;
    const objective = resolveDescendiaObjective(rawTypeKey, rawType);
    if (!objective.isKnownObjective) {
        rawWarnings.push(
            objective.objectiveKey === "UNKNOWN_OBJECTIVE"
                ? `Floor ${floorIndex} is missing objective type/typeKey.`
                : `Floor ${floorIndex} has unverified objective key "${objective.objectiveKey}".`,
        );
    }

    const rawChallengeKey = rawFloor.challengeKey ?? rawFloor.Challenge;
    const rawChallenge = rawFloor.challenge ?? rawFloor.Challenge;
    const checkpoint = resolveCheckpointForFloor(floorIndex, rawChallengeKey, rawFloor.vip);
    const penance = resolveFloorPenance(rawChallengeKey, rawChallenge, checkpoint);
    if (penance.wasMissing) {
        rawWarnings.push(`Floor ${floorIndex} is missing challenge/challengeKey.`);
    } else if (!penance.isKnownPenance) {
        rawWarnings.push(`Floor ${floorIndex} has unverified penance key "${penance.penanceKey}".`);
    }

    const arenaLabel = resolveArenaLabel(rawFloor.level ?? rawFloor.Level, rawFloor.levelUniqueName ?? rawFloor.Level);

    const rawAurasInput = rawFloor.auras ?? rawFloor.Auras;
    const rawSpecsInput = rawFloor.specs ?? rawFloor.Specs;
    const rawAuras = Array.isArray(rawAurasInput) ? rawAurasInput : [];
    const rawSpecs = Array.isArray(rawSpecsInput) ? rawSpecsInput : [];

    if (rawAurasInput !== undefined && !Array.isArray(rawAurasInput)) {
        rawWarnings.push(`Floor ${floorIndex} auras field was not an array.`);
    }
    if (rawSpecsInput !== undefined && !Array.isArray(rawSpecsInput)) {
        rawWarnings.push(`Floor ${floorIndex} specs field was not an array.`);
    }

    const modifiers: DescendiaModifier[] = [];
    const idCounts = new Map<string, number>();

    const appendModifiers = (items: unknown[], kind: "penance" | "enemy_spec") => {
        for (const item of items) {
            const resolved = resolveDescendiaModifier(item, kind);
            if (!resolved) {
                rawWarnings.push(`Floor ${floorIndex} contained a malformed ${kind} modifier entry.`);
                continue;
            }
            if (!resolved.isKnownEffect) {
                rawWarnings.push(`Floor ${floorIndex} has unverified ${kind} modifier "${resolved.rawName}".`);
            }
            const priorCount = idCounts.get(resolved.id) ?? 0;
            idCounts.set(resolved.id, priorCount + 1);
            modifiers.push(
                priorCount === 0
                    ? resolved
                    : { ...resolved, id: `${resolved.id}#${priorCount + 1}` },
            );
        }
    };

    appendModifiers(rawAuras, "penance");
    appendModifiers(rawSpecs, "enemy_spec");

    const rewardTier = DESCENDIA_FLOOR_REWARD_TIERS[floorIndex] ?? null;

    return {
        index: floorIndex,
        chapter,
        normalEnemyLevel,
        steelPathEnemyLevel,
        objectiveKey: objective.objectiveKey,
        objectiveTitle: objective.objectiveTitle,
        objectiveHelp: objective.objectiveHelp,
        penanceKey: penance.penanceKey,
        penanceTitle: penance.penanceTitle,
        penanceSummary: penance.penanceSummary,
        arenaLabel,
        modifiers,
        checkpoint,
        rewardTier,
        hasSourceGap: rawWarnings.length > 0,
        rawWarnings,
    };
}

export function normalizeDescendia(
    raw: unknown,
    options?: NormalizeDescendiaOptions,
): NormalizedDescendiaRotation | null {
    const candidate = unwrapDescendiaCandidate(raw);
    if (!candidate) return null;

    const includeExpired = options?.includeExpired === true;
    if (!includeExpired && (candidate.expired === true || candidate.active === false)) {
        return null;
    }

    const activationParsed = parseWorldStateTimestamp(candidate.activation ?? candidate.Activation);
    const expiryParsed = parseWorldStateTimestamp(candidate.expiry ?? candidate.Expiry);

    if (!includeExpired && options?.nowMs !== undefined && Number.isFinite(options.nowMs)) {
        if (expiryParsed.ms !== null && expiryParsed.ms <= options.nowMs) {
            return null;
        }
        if (activationParsed.ms !== null && activationParsed.ms > options.nowMs) {
            return null;
        }
    }

    const rawFloors = Array.isArray(candidate.challenges)
        ? candidate.challenges
        : Array.isArray(candidate.Challenges)
            ? candidate.Challenges
            : null;
    if (!rawFloors) return null;

    const rawSeed = candidate.seed ?? candidate.RandSeed;
    const seed = typeof rawSeed === "number" && Number.isFinite(rawSeed) ? rawSeed : null;

    const rawId = typeof candidate.id === "string" && candidate.id.trim()
        ? candidate.id.trim()
        : candidate._id && typeof candidate._id === "object" && typeof (candidate._id as Record<string, unknown>).$oid === "string"
            ? String((candidate._id as Record<string, unknown>).$oid).trim()
            : "";
    const id = rawId || `descendia-${seed ?? "unseeded"}-${activationParsed.iso || "unknown"}`;

    const floorByIndex = new Map<number, NormalizedDescendiaFloor>();
    const duplicateSet = new Set<number>();

    for (const entry of rawFloors) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
        const floorRec = entry as Record<string, unknown>;
        const rawIdx = floorRec.index ?? floorRec.Index;
        if (typeof rawIdx !== "number" || !Number.isInteger(rawIdx) || rawIdx < 1) continue;

        const existing = floorByIndex.get(rawIdx);
        if (existing) {
            duplicateSet.add(rawIdx);
            const duplicateNote = `Duplicate floor index ${rawIdx} encountered in source payload; retained first valid record.`;
            if (!existing.rawWarnings.includes(duplicateNote)) {
                existing.rawWarnings.push(duplicateNote);
                existing.hasSourceGap = true;
            }
            continue;
        }

        floorByIndex.set(rawIdx, normalizeFloorRecord(floorRec, rawIdx));
    }

    const floors = [...floorByIndex.values()].sort((a, b) => a.index - b.index);
    const duplicateFloorIndices = [...duplicateSet].sort((a, b) => a - b);

    const missingFloorIndices: number[] = [];
    for (let i = 1; i <= EXPECTED_DESCENDIA_FLOOR_COUNT; i += 1) {
        if (!floorByIndex.has(i)) {
            missingFloorIndices.push(i);
        }
    }

    const observedFloorCount = floors.length;
    const isComplete21FloorSet =
        observedFloorCount === EXPECTED_DESCENDIA_FLOOR_COUNT
        && missingFloorIndices.length === 0
        && duplicateFloorIndices.length === 0;

    const chapters: NormalizedDescendiaRotation["chapters"] = [
        {
            chapter: 1,
            title: "Chapter I — Upper Precipice (Marie's Reach)",
            floorRange: [1, 7],
            checkpointFloor: 7,
            floors: floors.filter((floor) => floor.chapter === 1),
        },
        {
            chapter: 2,
            title: "Chapter II — Mid Precipice (Lyon's Reach)",
            floorRange: [8, 14],
            checkpointFloor: 14,
            floors: floors.filter((floor) => floor.chapter === 2),
        },
        {
            chapter: 3,
            title: "Chapter III — Lower Precipice (Roathe's Oblivion)",
            floorRange: [15, 21],
            checkpointFloor: 21,
            floors: floors.filter((floor) => floor.chapter === 3),
        },
    ];

    return {
        id,
        seed,
        activation: activationParsed.iso,
        expiry: expiryParsed.iso,
        floors,
        expectedFloorCount: EXPECTED_DESCENDIA_FLOOR_COUNT,
        observedFloorCount,
        missingFloorIndices,
        duplicateFloorIndices,
        isComplete21FloorSet,
        chapters,
    };
}
