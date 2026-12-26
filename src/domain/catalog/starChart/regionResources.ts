// ===== FILE: src/domain/catalog/starChart/regionResources.ts =====

import { DROP_TABLE_EVIDENCE, patchEvidence, wikiEvidence, type StarChartEvidence } from "./starChartEvidence";

export type RegionResourceRarity = "Common" | "Uncommon" | "Rare";

export type RegionResource = {
    name: string;
    rarity: RegionResourceRarity;
};

/**
 * Canonical keys here are the in-game region names (as shown to the player).
 * You can also look up via planetId/regionId using getRegionResourcesForPlanet().
 */
export const REGION_RESOURCES_BY_REGION: Record<string, RegionResource[]> = {
    Mercury: [
        { name: "Ferrite", rarity: "Common" },
        { name: "Polymer Bundle", rarity: "Uncommon" },
        { name: "Detonite Ampule", rarity: "Uncommon" },
        { name: "Morphics", rarity: "Rare" }
    ],
    Venus: [
        { name: "Alloy Plate", rarity: "Common" },
        { name: "Polymer Bundle", rarity: "Uncommon" },
        { name: "Circuits", rarity: "Uncommon" },
        { name: "Fieldron Sample", rarity: "Uncommon" }
    ],
    Earth: [
        { name: "Ferrite", rarity: "Common" },
        { name: "Rubedo", rarity: "Uncommon" },
        { name: "Detonite Ampule", rarity: "Uncommon" },
        { name: "Neurodes", rarity: "Rare" }
    ],
    Lua: [
        { name: "Ferrite", rarity: "Common" },
        { name: "Rubedo", rarity: "Uncommon" },
        { name: "Detonite Ampule", rarity: "Uncommon" },
        { name: "Neurodes", rarity: "Rare" }
    ],
    Mars: [
        { name: "Salvage", rarity: "Common" },
        { name: "Fieldron Sample", rarity: "Uncommon" },
        { name: "Gallium", rarity: "Rare" },
        { name: "Morphics", rarity: "Rare" }
    ],
    Deimos: [
        { name: "Nano Spores", rarity: "Common" },
        { name: "Mutagen Sample", rarity: "Uncommon" },
        { name: "Neurodes", rarity: "Rare" },
        { name: "Orokin Cell", rarity: "Rare" }
    ],
    Phobos: [
        { name: "Alloy Plate", rarity: "Common" },
        { name: "Plastids", rarity: "Uncommon" },
        { name: "Rubedo", rarity: "Uncommon" },
        { name: "Morphics", rarity: "Rare" }
    ],
    Ceres: [
        { name: "Alloy Plate", rarity: "Common" },
        { name: "Circuits", rarity: "Uncommon" },
        { name: "Detonite Ampule", rarity: "Uncommon" },
        { name: "Orokin Cell", rarity: "Rare" }
    ],
    Jupiter: [
        { name: "Alloy Plate", rarity: "Common" },
        { name: "Salvage", rarity: "Common" },
        { name: "Hexenon", rarity: "Uncommon" },
        { name: "Neural Sensors", rarity: "Rare" }
    ],
    Europa: [
        { name: "Rubedo", rarity: "Uncommon" },
        { name: "Fieldron Sample", rarity: "Uncommon" },
        { name: "Control Module", rarity: "Rare" },
        { name: "Morphics", rarity: "Rare" }
    ],
    Saturn: [
        { name: "Nano Spores", rarity: "Common" },
        { name: "Plastids", rarity: "Uncommon" },
        { name: "Detonite Ampule", rarity: "Uncommon" },
        { name: "Orokin Cell", rarity: "Rare" }
    ],
    Uranus: [
        { name: "Polymer Bundle", rarity: "Uncommon" },
        { name: "Plastids", rarity: "Uncommon" },
        { name: "Detonite Ampule", rarity: "Uncommon" },
        { name: "Gallium", rarity: "Rare" }
    ],
    Neptune: [
        { name: "Ferrite", rarity: "Common" },
        { name: "Nano Spores", rarity: "Common" },
        { name: "Fieldron Sample", rarity: "Uncommon" },
        { name: "Control Module", rarity: "Rare" }
    ],
    Pluto: [
        { name: "Alloy Plate", rarity: "Common" },
        { name: "Rubedo", rarity: "Uncommon" },
        { name: "Plastids", rarity: "Uncommon" },
        { name: "Fieldron Sample", rarity: "Uncommon" },
        { name: "Morphics", rarity: "Rare" }
    ],
    Sedna: [
        { name: "Alloy Plate", rarity: "Common" },
        { name: "Salvage", rarity: "Common" },
        { name: "Rubedo", rarity: "Uncommon" },
        { name: "Detonite Ampule", rarity: "Uncommon" }
    ],
    Eris: [
        { name: "Nano Spores", rarity: "Common" },
        { name: "Plastids", rarity: "Uncommon" },
        { name: "Mutagen Sample", rarity: "Uncommon" },
        { name: "Neurodes", rarity: "Rare" }
    ],
    "Kuva Fortress": [
        { name: "Salvage", rarity: "Common" },
        { name: "Circuits", rarity: "Uncommon" },
        { name: "Detonite Ampule", rarity: "Uncommon" },
        { name: "Neural Sensors", rarity: "Rare" }
    ],
    Void: [
        { name: "Ferrite", rarity: "Common" },
        { name: "Rubedo", rarity: "Uncommon" },
        { name: "Argon Crystal", rarity: "Rare" },
        { name: "Control Module", rarity: "Rare" }
    ],
    Zariman: [
        { name: "Alloy Plate", rarity: "Common" },
        { name: "Ferrite", rarity: "Common" },
        { name: "Voidgel Orb", rarity: "Uncommon" },
        { name: "Entrati Lanthorn", rarity: "Rare" }
    ],
    "Höllvania": [
        { name: "Höllvanian Pitchweave Fragment", rarity: "Common" },
        { name: "Efervon Sample", rarity: "Common" },
        { name: "Experimental Arc-Relay", rarity: "Uncommon" },
        { name: "Techrot Chitin", rarity: "Uncommon" },
        { name: "Techrot Motherboard", rarity: "Rare" }
    ]
};

/**
 * Star chart uses ids like "planet:earth" or "region:kuva_fortress".
 * This maps those ids to REGION_RESOURCES_BY_REGION keys.
 */
const PLANET_ID_TO_REGION_NAME: Record<string, string> = {
    "planet:mercury": "Mercury",
    "planet:venus": "Venus",
    "planet:earth": "Earth",
    "region:lua": "Lua",
    "planet:mars": "Mars",
    "planet:deimos": "Deimos",
    "planet:phobos": "Phobos",
    "planet:ceres": "Ceres",
    "planet:jupiter": "Jupiter",
    "planet:europa": "Europa",
    "planet:saturn": "Saturn",
    "planet:uranus": "Uranus",
    "planet:neptune": "Neptune",
    "planet:pluto": "Pluto",
    "planet:sedna": "Sedna",
    "planet:eris": "Eris",

    "region:kuva_fortress": "Kuva Fortress",
    "region:void": "Void",
    "region:zariman": "Zariman",
    "region:hollvania": "Höllvania"
};

function normalizeRegionNameKey(name: string): string {
    return String(name ?? "").trim();
}

export function getRegionResources(regionName: string): RegionResource[] {
    const key = normalizeRegionNameKey(regionName);
    const arr = REGION_RESOURCES_BY_REGION[key];
    return Array.isArray(arr) ? arr : [];
}

/**
 * Primary lookup for UI: use the planetId first (canonical), fall back to planetName.
 */
export function getRegionResourcesForPlanet(planetId: string, planetName: string): RegionResource[] {
    const mapped = PLANET_ID_TO_REGION_NAME[String(planetId)];
    if (mapped) return getRegionResources(mapped);

    // Fallback: if the StarChart planet.name matches the region key.
    return getRegionResources(planetName);
}

export type RegionalPickup = {
    readonly name: string;
    readonly rarity?: RegionResourceRarity;
    readonly sourceIds?: readonly string[];
};

export type ConditionalRegionalPickup = RegionalPickup & {
    readonly condition: string;
};

export type RegionResourceProfile = {
    /** "none" is intentional; "unverified" does not establish whether a pool exists. */
    readonly ambientDisposition: "documented" | "none" | "unverified";
    readonly ambient: readonly RegionalPickup[];
    readonly conditional: readonly ConditionalRegionalPickup[];
    readonly evidence: readonly StarChartEvidence[];
    readonly note?: string;
};

const TAU = patchEvidence("45-0-0");
const OLD_PEACE = patchEvidence("41-0-0");
const DUVIRI = wikiEvidence("Duviri#Resources");
const REGIONAL_POOLS = wikiEvidence("Region_Resource");
const EMPYREAN_POOLS = wikiEvidence("Region_Resource#Empyrean");
const URANUS_PROXIMA = patchEvidence("43-0-0");
const FORNAX_GATHERING = ["data:activity/tau/fornax-resources"];
const DUVIRI_GATHERING = ["data:openworld/duviri"];
const PERITA_MISSIONS = ["olivine", "ooid", "coral", "silica", "basalt", "garnet"] as const;

function withoutAmbient(note: string, evidence: readonly StarChartEvidence[], conditional: readonly ConditionalRegionalPickup[] = []): RegionResourceProfile {
    return { ambientDisposition: "none", ambient: [], conditional, evidence, note };
}

const UNVERIFIED_POOL: RegionResourceProfile = {
    ambientDisposition: "unverified", ambient: [], conditional: [], evidence: [],
    note: "No verified resource pool is recorded for this location.",
};
const HUB_POOL = withoutAmbient("Social hubs have no mission drop pool. Exchanges and mission launches are separate.", [wikiEvidence("Hub")]);
const SANCTUARY_POOL = withoutAmbient("Simulated enemies do not drop resources, and this mode has no ordinary storage containers. Zone rewards are separate.", [wikiEvidence("Sanctuary_Onslaught#Rules")]);
const FREE_FLIGHT_POOL = withoutAmbient("Free Flight is a Railjack practice launch, not a resource mission.", [wikiEvidence("Free_Flight")]);

const SHARED_SPACE_DEBRIS: readonly RegionalPickup[] = [
    { name: "Titanium", rarity: "Common" }, { name: "Asterite", rarity: "Uncommon" }, { name: "Nullstones", rarity: "Rare" },
];
const RAILJACK_GRINEER: readonly ConditionalRegionalPickup[] = [
    { name: "Carbides", rarity: "Common", condition: "Typical Grineer ship drop." },
    { name: "Gallos Rods", rarity: "Uncommon", condition: "Typical Grineer ship drop." },
    { name: "Komms", rarity: "Rare", condition: "Typical Grineer ship drop." },
    { name: "Tellurium", condition: "Specific Railjack enemies, including eligible Grineer ground troops; not a general space-debris resource." },
];
const RAILJACK_CORPUS: readonly ConditionalRegionalPickup[] = [
    { name: "Cubic Diodes", rarity: "Common", condition: "Typical Corpus ship drop." },
    { name: "Isos", rarity: "Uncommon", condition: "Typical Corpus ship drop." },
    { name: "Aucrux Capacitors", rarity: "Rare", condition: "Typical Corpus ship drop." },
];
const TICOR_PLATE: ConditionalRegionalPickup = { name: "Ticor Plate", rarity: "Common", condition: "Grineer or Corpus ship drops, depending on the enemy's pool." };

function classicProxima(groundRegion: string | null, faction: "grineer" | "corpus" | "both"): RegionResourceProfile {
    const ground = groundRegion ? REGION_RESOURCES_BY_REGION[groundRegion]! : [];
    return {
        ambientDisposition: "documented", ambient: SHARED_SPACE_DEBRIS,
        conditional: [TICOR_PLATE,
            ...(faction !== "corpus" ? RAILJACK_GRINEER : []), ...(faction !== "grineer" ? RAILJACK_CORPUS : []),
            ...ground.map(pickup => ({ ...pickup, condition: `Eligible ground enemies use the ${groundRegion} pool; these are not space-debris pickups.` })),
        ],
        evidence: [EMPYREAN_POOLS],
        note: groundRegion ? "The ambient list is for space debris; ship drops, ground enemies and bonus caches use separate sources."
            : "Veil Proxima has no corresponding ground regional pool. Enemy-specific drops and caches can still occur.",
    };
}

const CRIMSON_TALENT: ConditionalRegionalPickup = {
    name: "Crimson Talent", condition: "Scoria's Angel clear and optional extra rewards from successful targeting during the Ramsled sequence.",
    sourceIds: ["data:node/uranus/scorias-angel", "data:node/uranus/scorias-angel-extra"],
};
const EMERALD_TALENT: ConditionalRegionalPickup = {
    name: "Emerald Talent", condition: "The Kuva Wytch clear and optional extra rewards from successful targeting during the Orowyrm sequence.",
    sourceIds: ["data:node/uranus/the-kuva-wytch", "data:node/uranus/the-kuva-wytch-extra"],
};
function uranusProxima(talents: readonly ConditionalRegionalPickup[]): RegionResourceProfile {
    return {
        ambientDisposition: "unverified", ambient: [], conditional: [...talents,
            { name: "Railjack resources", condition: "The capital-ship approach has a separate targeting-based reward pool. Drops from the new enemy squads have their own tables." }],
        evidence: [URANUS_PROXIMA, DROP_TABLE_EVIDENCE],
        note: "The mission-specific rewards are documented; do not assume the standard Proxima debris and ground pools for these two pursuits.",
    };
}

const PATHOS_CLAMP: ConditionalRegionalPickup = {
    name: "Pathos Clamp", condition: "Finish the Spiral's Orowyrm fight or an optional Undercroft side portal. Story portals do not have the side-portal payout.",
    sourceIds: ["data:activity/steel-path/orowyrm", "data:transient/duviri-static-undercroft-portal", "data:transient/duviri-static-undercroft-portal-steel-path"],
};
const RUNE_MARROW: ConditionalRegionalPickup = {
    name: "Rune Marrow", condition: "Find Runic Compacts in Undercroft or Circuit stages, or obtain it from eligible Undercroft bosses; it is not a surface plant.",
};
const DUVIRI_LANDSCAPE: RegionResourceProfile = {
    ambientDisposition: "documented",
    ambient: [
        ...["Aggristone", "Connla Sprout", "Kovnik", "Saggen Pearl", "Yao Shrub"].map(name => ({ name, sourceIds: DUVIRI_GATHERING })),
        { name: "Silphsela", sourceIds: ["data:duviri/sun-silph"] }, { name: "Tasoma Extract", sourceIds: ["data:duviri/tasoma-caves"] },
    ],
    conditional: [PATHOS_CLAMP, RUNE_MARROW,
        { name: "Enigma Gyrum", condition: "Solve an Enigma in The Duviri Experience.", sourceIds: ["data:duviri/enigma"] },
        { name: "Kullervo's Bane", condition: "Defeat Kullervo and complete the Orowyrm fight when Kullervo's Hold is present (Anger, Fear or Sorrow).", sourceIds: ["data:duviri/kullervo"] },
        { name: "Dracroot", condition: "Found around the Agora, Kullervo's Hold and the Amphitheater; the latter two sites depend on the Spiral mood." },
        { name: "Eevani", condition: "Gather from the Amphitheater or Archarbor according to which islands are present." },
        { name: "Ueymag", condition: "Gather near Chamber of the Muses or on mood-dependent Kullervo's Hold." },
        { name: "Lamentus", condition: "Drops from Dax enemies." },
        ...["Ariette Scale", "Maw Fang", "Nacreous Pebble"].map(name => ({ name, condition: "Reward from Maw Feeding in The Duviri Experience." })),
    ],
    evidence: [DUVIRI],
    note: "This is a landscape gathering guide, not a single RNG pool. Check local plants and the current Spiral; save pickups by earning a Decree.",
};
const LONE_STORY_POOLS: RegionResourceProfile = {
    ...DUVIRI_LANDSCAPE,
    conditional: DUVIRI_LANDSCAPE.conditional.filter(row => !["Pathos Clamp", "Enigma Gyrum", "Ariette Scale", "Maw Fang", "Nacreous Pebble"].includes(row.name)).concat({
        name: "Pathos Clamp", condition: "Defeat the Orowyrm. The Lone Story does not provide the Experience's optional side portals.", sourceIds: ["data:activity/steel-path/orowyrm"],
    }),
    note: "Only the Spiral's main objectives are present. Choose the Duviri Experience for optional side activities, including Maw Feeding and Enigmas.",
};
const CIRCUIT_POOLS = withoutAmbient("Circuit stages do not use the Duviri surface gathering pool.", [DUVIRI, wikiEvidence("The_Circuit")], [RUNE_MARROW,
    { name: "Aggristone", condition: "Undercroft stages or Circuit rewards, not surface gathering.", sourceIds: ["data:duviri/circuit"] },
    { name: "Saggen Pearl", condition: "Undercroft stages or Circuit rewards, not surface gathering.", sourceIds: ["data:duviri/circuit"] },
]);
const ISLEWEAVER_POOL: RegionResourceProfile = {
    ambientDisposition: "unverified", ambient: [], evidence: [patchEvidence("39-0-0"), wikiEvidence("Isleweaver")],
    conditional: [
        { name: "Scuttler Husk", condition: "Isleweaver completion, separate from the retired Operation currency." },
        { name: "Pathos Clamp", condition: "Complete Isleweaver's final encounter." },
    ],
    note: "Isleweaver does not use the regular Spiral's island or courtier rules.",
};

const FORNAX_RESOURCES: RegionResourceProfile = {
    ambientDisposition: "documented",
    ambient: ["Chimeric Distillate", "Sentient Vitalizer", "Universal Amniotika", "Lastbloom Signet", "Hydraulystic Fluid"]
        .map(name => ({ name, sourceIds: FORNAX_GATHERING })),
    conditional: [
        { name: "Hive-Drowned Core", condition: "Drops from Fornax Vulchies or enemies affected by Black Rain, not ordinary container rolls.", sourceIds: ["data:enemy/tau/hive-drowned"] },
        { name: "Chips", condition: "Bounty rewards, Portau wins, Ringway pickups or a Three-Eyed Jester prize; not a generic crate payout." },
        { name: "Fornax Alliance Portau Cards", condition: "Collect medallions while out in Fornax or trade with Garvon. Playing Portau earns Chips, not medallion cards.", sourceIds: FORNAX_GATHERING },
    ],
    evidence: [TAU, DROP_TABLE_EVIDENCE],
    note: "These ordinary drops can come from enemies, lockers and crates in Fornax missions or bounties. The set varies by mission; inspect the node preview or bounty board. Tau has no Resource Drone extraction.",
};
const PERITA_LASHALI: readonly RegionalPickup[] = [{ name: "Distilled Lashali" }];
function peritaResourceProfile(sourceIds: readonly string[], includesGarnet: boolean): RegionResourceProfile {
    return {
        ambientDisposition: "documented", ambient: PERITA_LASHALI,
        conditional: [
            { name: "Distilled Lashali", sourceIds, condition: includesGarnet
                ? "Also a guaranteed clear reward. Garnet has a documented boss payout distinct from enemy drops."
                : "Also a guaranteed clear reward distinct from enemy drops." },
            { name: "Rare Specimens", sourceIds, condition: includesGarnet
                ? "Gather blue-glowing larvae or obtain them from certain elites and clear rewards. Garnet guarantees a specimen on defeating the Ancient Thumper."
                : "Gather blue-glowing larvae. Eligible elites and mission completions can also award specimens." },
        ],
        evidence: [TAU, DROP_TABLE_EVIDENCE],
        note: "Current Tau Perita: Distilled Lashali can drop from enemies. The Dark Refractory Recall missions have different resources. Tau has no Resource Drone extraction.",
    };
}
const DESCENDIA_AMBIENT: readonly RegionalPickup[] = [
    { name: "Ignia", sourceIds: ["data:activity/the-descendia"] },
    { name: "Maphica", sourceIds: ["data:activity/the-descendia/maphica"] },
];
const DESCENDIA_POOL: RegionResourceProfile = {
    ambientDisposition: "documented", ambient: DESCENDIA_AMBIENT, conditional: [], evidence: [OLD_PEACE],
    note: "Descendia containers can drop Ignia and Maphica. Infernum rewards are separate from container pickups.",
};
const REBELLION_AMBIENT: readonly RegionalPickup[] = ["Agnovidisc", "Laudavi", "Servoris"].map(name => ({ name }));
const RECALL_DACTOLYST: ConditionalRegionalPickup = { name: "Ren Hypercore", condition: "Dark Refractory: Recall: Dactolyst objective payout.", sourceIds: ["data:node/dark-refractory-deimos/recall-dactolyst"] };
const RECALL_HUNHULLUS: ConditionalRegionalPickup = { name: "Lyroic Bridge", condition: "Dark Refractory: Recall: Hunhullus objective payout.", sourceIds: ["data:node/dark-refractory-deimos/recall-hunhullus"] };
const RECALL_VANGUARD: ConditionalRegionalPickup = { name: "Ascaris Prime", condition: "Dark Refractory: Recall: Vanguard objective payout.", sourceIds: ["data:node/dark-refractory-deimos/recall-vanguard"] };

function rebellionPool(conditional: ConditionalRegionalPickup): RegionResourceProfile {
    return {
        ambientDisposition: "documented", ambient: REBELLION_AMBIENT, conditional: [conditional], evidence: [OLD_PEACE],
        note: "Rebellion resources can come from enemies, crates or encounters. The Recall reward is mission-specific, not a universal pickup.",
    };
}
const DARK_REFACTORY_RESOURCES = withoutAmbient("Dark Refractory is a launcher and has no shared regional pool. Use the selected activity's resource rules.", [OLD_PEACE], [
    ...DESCENDIA_AMBIENT.map(resource => ({ ...resource, condition: "Descendia Infernums and containers only." })),
    ...REBELLION_AMBIENT.map(resource => ({ ...resource, condition: "The Perita Rebellion's enemies, crates and encounters." })),
    RECALL_DACTOLYST, RECALL_HUNHULLUS, RECALL_VANGUARD,
]);
const LAB_POOL: RegionResourceProfile = {
    ambientDisposition: "documented", ambient: [{ name: "Entrati Obols", rarity: "Common" }, { name: "Necracoil", rarity: "Uncommon" }, { name: "Stela", rarity: "Rare" }],
    conditional: [
        { name: "Entrati Lanthorn", condition: "Can drop from eligible Rogue Necramechs; not part of the ordinary laboratory enemy pool.", sourceIds: ["data:openworld/deimos/entrati-lab"] },
        { name: "Voca", condition: "Find the syndicate pickups within the Lab and exchange them in Sanctum Anatomica." },
    ],
    evidence: [wikiEvidence("Region_Resource#Albrecht%27s_Laboratories"), patchEvidence("35-0-0")],
    note: "Laboratory loot differs from general Deimos; Eximus can still drop Deimos regional resources.",
};
const LANDSCAPE_POOLS = {
    plains: withoutAmbient("The Plains has dedicated gathering and enemy resources rather than the regular Earth pool.", [wikiEvidence("Plains_of_Eidolon")], [
        { name: "Plains materials", condition: "Mine, fish or gather on the Plains. Night changes fish and enemy availability.", sourceIds: ["data:openworld/cetus/mining", "data:fishing/cetus/processing"] },
        { name: "Eidolon Shards", condition: "Nighttime Eidolon kills/captures; not daytime Thumper rewards.", sourceIds: ["data:eidolon/hunts", "data:eidolon/tridolon"] },
    ]),
    vallis: withoutAmbient("Orb Vallis has landscape-specific loot rather than the regular Venus pool.", [wikiEvidence("Orb_Vallis")], [
        { name: "Vallis materials", condition: "Open resource containers, mine or fish; warm and cold weather change some fish availability.", sourceIds: ["data:container/fortuna/resource-containers", "data:openworld/fortuna/mining", "data:fishing/fortuna/processing"] },
        { name: "Diluted Thermia", condition: "Seal active Thermia Fractures with coolant canisters during the event.", sourceIds: ["data:events/thermia-fractures"] },
    ]),
    drift: withoutAmbient("Cambion Drift has its own landscape resources rather than the ordinary Deimos pool.", [wikiEvidence("Cambion_Drift")], [
        { name: "Drift materials", condition: "Collect surface pickups, mine or fish; vault containers use a separate pool.", sourceIds: ["data:container/deimos/cambion-drift", "data:openworld/deimos/mining", "data:fishing/deimos/processing", "data:container/deimos/isolation-vault"] },
        { name: "Fass Residue", condition: "Collect Fass remains during Vome.", sourceIds: ["data:openworld/deimos/fass-residue"] },
    ]),
};

const LEGACY_PROFILES = Object.fromEntries(Object.entries(PLANET_ID_TO_REGION_NAME).map(([id, name]) => [id, {
    ambientDisposition: "documented", ambient: REGION_RESOURCES_BY_REGION[name]!, conditional: [], evidence: [REGIONAL_POOLS],
} satisfies RegionResourceProfile]));
const REGIONAL_PROFILES: Readonly<Partial<Record<string, RegionResourceProfile>>> = {
    ...LEGACY_PROFILES,
    "region:sanctuary": SANCTUARY_POOL,
    "region:duviri": DUVIRI_LANDSCAPE,
    "region:tau_natahgasa": withoutAmbient("Natahgasa is a destination for wares, not a mission with regional drops.", [TAU]),
    "region:tau_fornax": FORNAX_RESOURCES,
    "region:tau_perita": peritaResourceProfile(PERITA_MISSIONS.map(name => `data:node/perita/${name}`), true),
    "region:dark_refractory_deimos": DARK_REFACTORY_RESOURCES,
    "region:earth_proxima": classicProxima("Earth", "grineer"),
    "region:venus_proxima": classicProxima("Venus", "corpus"),
    "region:saturn_proxima": classicProxima("Saturn", "grineer"),
    "region:neptune_proxima": classicProxima("Neptune", "corpus"),
    "region:pluto_proxima": classicProxima("Pluto", "corpus"),
    "region:veil_proxima": classicProxima(null, "both"),
    "region:uranus_proxima": uranusProxima([CRIMSON_TALENT, EMERALD_TALENT]),
};
const NODE_RESOURCE_PROFILES: Readonly<Partial<Record<string, RegionResourceProfile>>> = {
    ...Object.fromEntries(PERITA_MISSIONS.map(name => [
        `node:mr/perita/${name}`, peritaResourceProfile([`data:node/perita/${name}`], name === "garnet"),
    ])),
    "node:mr/earth/plains-of-eidolon": LANDSCAPE_POOLS.plains,
    "node:mr/venus/orb-vallis": LANDSCAPE_POOLS.vallis,
    "node:mr/deimos/cambion-drift": LANDSCAPE_POOLS.drift,
    "node:mr/deimos/armatus": LAB_POOL, "node:mr/deimos/cambire": LAB_POOL, "node:mr/deimos/effervo": LAB_POOL,
    "node:mr/deimos/munio": LAB_POOL, "node:mr/deimos/nex": LAB_POOL, "node:mr/deimos/persto": LAB_POOL,
    "node:mr/earth/free-flight": FREE_FLIGHT_POOL,
    "node:mr/uranus-proxima/scorias-angel": uranusProxima([CRIMSON_TALENT]),
    "node:mr/uranus-proxima/the-kuva-wytch": uranusProxima([EMERALD_TALENT]),
    "node:duviri/lone_story": LONE_STORY_POOLS,
    "node:duviri/isleweaver": ISLEWEAVER_POOL,
    "node:mr/duviri/the-circuit": CIRCUIT_POOLS,
    "node:mr/dark-refractory-deimos/descend": DESCENDIA_POOL,
    "node:mr/dark-refractory-deimos/descend-from-maries-sanctuary": DESCENDIA_POOL,
    "node:mr/dark-refractory-deimos/descend-from-lyons-sanctuary": DESCENDIA_POOL,
    "node:mr/dark-refractory-deimos/roathes-oblivion": withoutAmbient("The direct boss entry does not run the earlier Infernums. The encounter's rewards are distinct.", [wikiEvidence("Roathe_(Boss)"), DROP_TABLE_EVIDENCE]),
    "node:mr/dark-refractory-deimos/recall-dactolyst": rebellionPool(RECALL_DACTOLYST),
    "node:mr/dark-refractory-deimos/recall-hunhullus": rebellionPool(RECALL_HUNHULLUS),
    "node:mr/dark-refractory-deimos/recall-vanguard": rebellionPool(RECALL_VANGUARD),
    "node:mr/dark-refractory-deimos/the-guilty": withoutAmbient("The Guilty is a boss rush with its own payout, not a Recall gathering route.", [wikiEvidence("The_Guilty"), DROP_TABLE_EVIDENCE]),
};

/** Inspect the selected mission's scope first; a hub never inherits its planet's pool. */
export function getRegionResourceProfile(planetId: string, nodeId?: string): RegionResourceProfile {
    if (nodeId?.startsWith("node:hub/") || planetId.startsWith("hub:")) return HUB_POOL;
    const baseNodeId = nodeId?.replace(/-\((?:caches|extra)\)$/i, "");
    const nodePool = baseNodeId ? NODE_RESOURCE_PROFILES[baseNodeId] : undefined;
    return nodePool ?? REGIONAL_PROFILES[planetId] ?? UNVERIFIED_POOL;
}
