import { createHash } from "node:crypto";
import type { OfficialRow } from "./officialDropTables";
import {
    AcquisitionRouteSchema,
    type AcquisitionRoute,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import type {
    AcquisitionQuarantineLedger,
    QuarantineReason,
    QuarantinedAcquisitionRoute,
} from "../../src/domain/items/acquisitionQuarantine";

export const WAVE1_GENERATED_BY = "reconcileWave1SecondaryRoutes";
export const OFFICIAL_DROP_TABLE_URL = "https://www.warframe.com/droptables";
const PUBLIC_EXPORT_URL = "https://github.com/calamity-inc/warframe-public-export-plus";
const WIKI_BASE = "https://wiki.warframe.com/w/";
const PRIMARY_SOURCES: Record<string, true> = {
    official: true,
    "public-export": true,
    "warframe-wiki": true,
};

const ENEMY_SOURCE_PREFIXES = /^data:(?:enemydrop|enemymod|enemyitem|resourcebyavatar|additionalitembyavatar)\//;

const ARCHWING_SYNDICATE_REPLACEMENTS: Record<string, { sourceId: string; name: string }> = {
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/ArchHeavyPistolsBarrel": {
        sourceId: "data:vendor/syndicate/arbiters-of-hexis",
        name: "Arbiters of Hexis",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/ArchHeavyPistolsReceiver": {
        sourceId: "data:vendor/syndicate/cephalon-suda",
        name: "Cephalon Suda",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/ArchRocketCrossbowBarrel": {
        sourceId: "data:vendor/syndicate/cephalon-suda",
        name: "Cephalon Suda",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/ArchRocketCrossbowReceiver": {
        sourceId: "data:vendor/syndicate/steel-meridian",
        name: "Steel Meridian",
    },
    "items:/Lotus/Types/Recipes/Weapons/WeaponParts/ArchRocketCrossbowStock": {
        sourceId: "data:vendor/syndicate/red-veil",
        name: "Red Veil",
    },
};

const SYNDICATE_KEY_BY_SOURCE_ID: Record<string, string> = {
    "data:vendor/syndicate/arbiters-of-hexis": "ArbitersSyndicate",
    "data:vendor/syndicate/cephalon-suda": "CephalonSudaSyndicate",
    "data:vendor/syndicate/new-loka": "NewLokaSyndicate",
    "data:vendor/syndicate/the-perrin-sequence": "PerrinSyndicate",
    "data:vendor/syndicate/red-veil": "RedVeilSyndicate",
    "data:vendor/syndicate/steel-meridian": "SteelMeridianSyndicate",
    "data:vendor/syndicate/cephalon-simaris": "LibrarySyndicate",
    "data:vendor/simaris": "LibrarySyndicate",
    "data:vendor/deimos/son": "EntratiSyndicate",
    "data:vendor/deimos/father": "EntratiSyndicate",
    "data:vendor/deimos/daughter": "EntratiSyndicate",
    "data:vendor/deimos/necraloid": "NecraloidSyndicate",
    "data:vendor/cetus/quills": "QuillsSyndicate",
    "data:vendor/cetus/hai-luk": "CetusSyndicate",
    "data:vendor/fortuna/vox-solaris": "VoxSyndicate",
    "data:vendor/fortuna/ventkids": "VentKidsSyndicate",
    "data:vendor/hollvania/the-hex": "HexSyndicate",
    "data:conclave/mistral": "ConclaveSyndicate",
    "data:conclave/whirlwind": "ConclaveSyndicate",
    "data:conclave/hurricane": "ConclaveSyndicate",
    "data:conclave/typhoon": "ConclaveSyndicate",
};

const CONCLAVE_RANK_BY_SOURCE_ID: Record<string, number> = {
    "data:conclave/mistral": 1,
    "data:conclave/whirlwind": 2,
    "data:conclave/hurricane": 4,
    "data:conclave/typhoon": 5,
};

const EXACT_SOURCE_WIKI_PAGES: Record<string, string> = {
    "data:baro/void-trader": "Baro_Ki%27Teer",
    "data:invasion/rewards": "Invasion",
    "data:nightwave/cred-offerings": "Nightwave/Offerings",
    "data:nightwave/rank-reward": "Nightwave",
    "data:nightwave/standing": "Nightwave",
    "data:nightwave/glassmaker": "Nightwave/Series_3:_Glassmaker",
    "data:events/naberus": "Nights_of_Naberus",
    "data:events/plague-star": "Operation:_Plague_Star",
    "data:events/razorback-armada": "Razorback_Armada",
    "data:events/arid-fear": "Operation:_Arid_Fear",
    "data:events/scarlet-spear": "Operation:_Scarlet_Spear",
    "data:lich/infested-coda": "Technocyte_Coda",
    "data:lich/kuva": "Kuva_Lich",
    "data:lich/tenet": "Sisters_of_Parvos",
    "data:system/daily-tribute": "Daily_Tribute",
    "data:system/helminth": "Helminth",
    "data:duviri/circuit/warframe-rewards": "The_Circuit",
    "data:duviri/enigma": "Cinta",
    "data:duviri/kullervo": "Kullervo",
    "data:duviri/intrinsics/riding-9": "Kaithe",
    "data:activity/deimos/conservation": "Conservation",
    "data:activity/souterrains/bounties": "Deepmines",
    "data:activity/deepmines/bounties": "Deepmines",
    "data:deepmines/gathering": "Deepmines",
    "data:activity/the-descendia/oblivion-on-infernium-21": "The_Descendia",
    "data:activity/hollvania/scaldra-paratroopers": "Thermian_RPG",
    "data:bounty/solaris-united": "Tepa_Nodule",
    "data:heist/profit-taker": "Profit-Taker_Orb",
    "data:eidolon/tridolon": "Eidolon_Hydrolyst",
    "data:eidolon/hunts": "The_Quills",
    "data:enemy/ambulas-units": "Animo_Nav_Beacon",
    "data:enemy-item/prosecutors": "Javlok_Capacitor",
    "data:foundry/air-support-blueprint": "Air_Support_Charges",
    "data:necramech/arquebex-archgun": "Necramech",
    "data:necramech/first-claim": "Necramech",
    "data:operator/amp-starter": "Mote_Amp",
    "data:railjack/intrinsics/command-9": "Railjack/Intrinsics",
    "data:pets/kubrow": "Kubrow",
    "data:pets/kavat": "Kavat",
    "data:pets/helminth-charger": "Helminth_Charger",
    "data:pets/moa": "MOA_(Companion)",
    "data:companions/hound-bhaira": "Hound_(Companion)",
    "data:warframe/khora": "Khora",
    "data:warframe/khora-prime": "Khora/Prime",
    "data:unobtainable/founders": "Excalibur/Prime",
    "data:vendor/deimos/son": "Son",
    "data:vendor/deimos/father": "Father",
    "data:vendor/deimos/daughter": "Daughter",
    "data:vendor/deimos/necraloid": "Necraloid",
    "data:vendor/cetus/quills": "The_Quills",
    "data:vendor/hollvania/the-hex": "Purgator_1",
    "data:vendor/zariman/cephalon-melica": "Cephalon_Melica",
    "data:vendor/roathe/la-cathedrale": "Roathe",
    "data:vendor/relay/varzia": "Varzia",
    "data:vendor/steel-path/teshin": "Teshin",
    "data:vendor/duviri/acrithis": "Acrithis",
    "data:vendor/duviri/teshins-cave": "Teshin%27s_Cave",
    "data:vendor/simaris": "Cephalon_Simaris",
    "data:vendor/syndicate/cephalon-simaris": "Cephalon_Simaris",
    "data:vendor/sanctum/bird-3/researcher": "Bird_3",
    "data:vendor/cetus/nakak/operational-supply": "Operation:_Plague_Star",
    "data:vendor/iron-wake/palladino": "Flawed_Mods",
    "data:openworld/cetus/mining": "Mining",
    "data:openworld/fortuna/mining": "Mining",
    "data:openworld/deimos/mining": "Mining",
    "data:container/fortuna/resource-containers": "Orb_Vallis",
    "data:openworld/cetus/vasca": "Vasca_Kavat",
    "data:openworld/deimos/orokin-vault": "Orokin_Vault",
    "data:clan/tenno-lab": "Research/Tenno_Lab",
    "data:dojo/dagaths-hollow": "Dagath%27s_Hollow",
    "data:dojo/orokin-lab": "Research/Orokin_Lab",
    "data:dojo/research": "Bash_Lab",
    "data:conclave/mistral": "Conclave",
    "data:conclave/whirlwind": "Conclave",
    "data:conclave/hurricane": "Conclave",
    "data:conclave/typhoon": "Conclave",
    "data:missionreward/lua/apollo/rotationc": "Apollo",
    "data:bounty/cetus/level-40-60-cetus-bounty": "Eidolon_Lens",
    "data:node/ceres/exta-extra": "Exta",
    "data:node/lua/circulus-extra": "Circulus",
    "data:node/lua/yuvarium-extra": "Yuvarium",
    "data:node/duviri/endless-repeated-rewards-hard": "The_Circuit/Rewards/SteelPathTiers",
    "data:node/murex/20-sentients": "Anomaly_Shard",
    "data:node/venus/vesper-relay-extra": "Follie%27s_Hunt",
    "data:enemydrop/exploiter-orb": "Exploiter_Orb",
    "data:enemydrop/wolf-of-saturn-six": "Wolf_of_Saturn_Six",
    "data:enemydrop/captain-vor": "Captain_Vor",
    "data:enemydrop/janus-captain-vor": "Janus_Captain_Vor",
    "data:enemydrop/kela-de-thaym": "Kela_De_Thaym",
    "data:enemydrop/jackal": "Jackal",
    "data:enemydrop/vem-tabook": "The_Grustrag_Three",
    "data:enemydrop/zanuka-hunter": "Zanuka_Hunter",
    "data:enemydrop/stalker": "Stalker",
    "data:enemydrop/shadow-stalker": "Shadow_Stalker",
    "data:enemydrop/protector-stalker": "Protector_Stalker",
    "data:enemydrop/hunhow": "Stalker",
    "data:enemyitem/commander": "Commander",
    "data:quest/vors-prize": "Vor%27s_Prize",
    "data:quest/rising-tide": "Rising_Tide",
    "data:quest/the-archwing": "The_Archwing",
    "data:quest/octavias-anthem": "Octavia%27s_Anthem",
    "data:quest/the-waverider": "The_Waverider",
    "data:quest/the-war-within": "The_War_Within",
    "data:quest/veilbreaker": "Veilbreaker",
    "data:quest/whispers-in-the-walls": "Whispers_in_the_Walls",
    "data:quest/the-sacrifice": "The_Sacrifice",
    "data:quest/chimera-prologue": "Chimera_Prologue",
    "data:quest/vox-solaris": "Vox_Solaris_(Quest)",
    "data:quest/the-hex": "The_Hex_(Quest)",
    "data:quest/the-old-peace": "The_Old_Peace",
    "data:quest/the-teacher": "The_Teacher",
    "data:quest/the-duviri-paradox": "The_Duviri_Paradox",
};

const RETIRED_ITEM_WIKI_PAGES: Record<string, string> = {
    "items:/Lotus/Types/Items/RailjackMiscItems/BracoidRailjackItem": "Bracoid",
    "items:/Lotus/Types/Recipes/RailjackResourceRecipes/BracoidBlueprint": "Bracoid",
    "items:/Lotus/Types/Items/RailjackMiscItems/CopernicsRailjackItem": "Copernics",
    "items:/Lotus/Types/Recipes/RailjackResourceRecipes/CopernicsBlueprint": "Copernics",
    "items:/Lotus/Types/Items/RailjackMiscItems/FresnelsRailjackItem": "Fresnels",
    "items:/Lotus/Types/Recipes/RailjackResourceRecipes/FresnelsBlueprint": "Fresnels",
    "items:/Lotus/Types/Items/RailjackMiscItems/KesslersRailjackItem": "Kesslers",
    "items:/Lotus/Types/Recipes/RailjackResourceRecipes/KesslersBlueprint": "Kesslers",
    "items:/Lotus/Types/Items/RailjackMiscItems/PustrelsRailjackItem": "Pustrels",
    "items:/Lotus/Types/Recipes/RailjackResourceRecipes/PustrelsBlueprint": "Pustrels",
    "items:/Lotus/Types/Items/RailjackMiscItems/TrachonsRailjackItem": "Trachons",
    "items:/Lotus/Types/Recipes/RailjackResourceRecipes/TrachonsBlueprint": "Trachons",
    "items:/Lotus/Types/Items/Fish/Eidolon/Boosters/SoftTouchBlueprint": "Pharoma",
    "items:/Lotus/Types/Items/Fish/Eidolon/Boosters/AnglerVisionBlueprint": "Luminous_Dye",
    "items:/Lotus/Types/Items/MiscItems/UmbraEchoes": "Echoes_of_Umbra",
    "items:/Lotus/Types/Recipes/Components/UmbraEchoesBlueprint": "Echoes_of_Umbra",
    "items:/Lotus/Types/Items/MiscItems/FormaOmega": "Forma",
    "items:/Lotus/Types/Recipes/Components/FormaOmegaBlueprint": "Forma",
    "items:/Lotus/Types/Restoratives/Conservation/Deimos/InfestedNexiferaLureGearItem": "Nexifera",
    "items:/Lotus/Types/Restoratives/Conservation/Deimos/InfestedNexiferaRarityBoost": "Nexifera",
};

const LANDING_CRAFT_WIKI_PAGES: Record<string, string> = {
    "data:landing-craft/liset": "Liset",
    "data:landing-craft/mantis": "Mantis",
    "data:landing-craft/nightwave": "Nightwave",
    "data:landing-craft/parallax": "Parallax",
    "data:landing-craft/scimitar": "Scimitar",
    "data:landing-craft/skaut": "Skaut",
    "data:landing-craft/xiphos": "Xiphos",
};

const RAILJACK_PROXIMA_REWARD_PAGES: Record<string, string> = {
    earth: "Earth_Proxima/Rewards",
    venus: "Venus_Proxima/Rewards",
    saturn: "Saturn_Proxima/Rewards",
    neptune: "Neptune_Proxima/Rewards",
    pluto: "Pluto_Proxima/Rewards",
    "veil-proxima": "Veil_Proxima/Rewards",
};

export type Wave1ExportData = Record<string, unknown> | ReadonlyMap<string, unknown>;

export type Wave1ReconciliationStats = {
    totalRoutes: number;
    secondaryOnlyRoutes: number;
    upgradedOfficial: number;
    upgradedPublicExport: number;
    upgradedWiki: number;
    protectedRoutes: number;
    retiredRoutes: number;
    quarantinedRoutes: number;
    quarantinedByReason: Record<QuarantineReason, number>;
    certificationConflicts: number;
    certificationConflictRouteIds: string[];
};

export type Wave1ReconciliationResult = {
    routes: AcquisitionRoute[];
    quarantined: QuarantinedAcquisitionRoute[];
    stats: Wave1ReconciliationStats;
};

function normalizeLabel(value: string): string {
    return value.normalize("NFKC").replace(/<[^>]*>/g, " ").replace(/,/g, "")
        .replace(/^\d+(?:\s*[xX]|\s+)/, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function slug(value: string): string {
    return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
        .replace(/&/g, "and").replace(/['’]/g, "").replace(/[^A-Za-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

function wikiUrlForRoute(route: AcquisitionRoute): string | null {
    const source = route.sourceId;
    const itemName = route.rewardAlias.value.replace(/\s+Blueprint$/i, "").trim();
    if (RETIRED_ITEM_WIKI_PAGES[route.rewardItemId]) return `${WIKI_BASE}${RETIRED_ITEM_WIKI_PAGES[route.rewardItemId]}`;
    if (source === "data:baro/void-trader" && /^(?:Prisma|Mara|Vericres|Vastilok)/.test(itemName)) return `${WIKI_BASE}${slug(itemName)}`;
    if (source === "data:lich/infested-coda" && /^(?:Coda|Dual Coda)/.test(itemName)) return `${WIKI_BASE}${slug(itemName)}`;
    if (EXACT_SOURCE_WIKI_PAGES[source]) return `${WIKI_BASE}${EXACT_SOURCE_WIKI_PAGES[source]}`;
    if (LANDING_CRAFT_WIKI_PAGES[source]) return `${WIKI_BASE}${LANDING_CRAFT_WIKI_PAGES[source]}`;
    if (source.startsWith("data:node/")) {
        const region = source.split("/")[1];
        if (region && RAILJACK_PROXIMA_REWARD_PAGES[region] && source.endsWith("-extra") && route.rewardItemId.includes("RailjackMiscItems")) {
            return `${WIKI_BASE}${RAILJACK_PROXIMA_REWARD_PAGES[region]}`;
        }
        return null;
    }
    if (source.startsWith("data:junction/")) return `${WIKI_BASE}Junction`;
    return null;
}

function wikiEvidence(route: AcquisitionRoute): SourceEvidence | null {
    const sourceUrl = wikiUrlForRoute(route);
    if (!sourceUrl) return null;
    const itemPath = route.rewardItemId.slice(route.rewardItemId.indexOf(":") + 1);
    return {
        source: "warframe-wiki",
        dataset: `Warframe Wiki: ${route.rewardAlias.value || route.sourceId}`,
        recordPath: itemPath.startsWith("/Lotus/") ? itemPath : undefined,
        field: `Reviewed exact acquisition source on ${sourceUrl.slice(WIKI_BASE.length)}`,
        sourceUrl,
        confidence: "verified",
    };
}

function officialEvidence(row: OfficialRow, officialSha256: string): SourceEvidence {
    return {
        source: "official",
        dataset: "Digital Extremes published drop tables",
        recordKey: officialSha256,
        field: `${row.section} ${row.sourceId}${row.rotation ? ` rotation ${row.rotation}` : ""}: ${row.label}; chance=${row.chance}; trigger=${row.trigger ?? "none"}; quantity=${row.cacheQuantity ?? "label"}; table=${row.sourceTableId ?? row.tableFingerprint ?? "snapshot"}`,
        sourceUrl: OFFICIAL_DROP_TABLE_URL,
        confidence: "verified",
    };
}

interface OfficialIndexes {
    bySource: Map<string, OfficialRow[]>;
}

function buildOfficialIndexes(officialRows: readonly OfficialRow[]): OfficialIndexes {
    const bySource = new Map<string, OfficialRow[]>();
    for (const row of officialRows) {
        const list = bySource.get(row.sourceId) ?? [];
        list.push(row);
        bySource.set(row.sourceId, list);
    }
    return { bySource };
}

interface ParsedOfficialQuantity {
    quantity: number | null;
    label: string;
}

export function parseOfficialQuantityLabel(label: string): ParsedOfficialQuantity {
    const match = label.trim().match(/^([\d,]+)(?:\s*[xX]\s*|\s+)(.+)$/);
    if (!match) return { quantity: null, label: label.trim() };
    const quantity = Number(match[1]!.replace(/,/g, ""));
    return Number.isSafeInteger(quantity) && quantity > 0 ? { quantity, label: match[2]!.trim() } : { quantity: null, label: label.trim() };
}

export function matchStrictOfficialRow(route: AcquisitionRoute, officialRows: readonly OfficialRow[]): OfficialRow | undefined {
    const indexes = buildOfficialIndexes(officialRows);
    return matchOfficialRow(route, indexes);
}

function matchOfficialRow(route: AcquisitionRoute, indexes: OfficialIndexes): OfficialRow | undefined {
    const alias = normalizeLabel(parseOfficialQuantityLabel(route.rewardAlias.value).label);
    return indexes.bySource.get(route.sourceId)?.find((row) => {
        const parsed = parseOfficialQuantityLabel(row.label);
        if (normalizeLabel(parsed.label) !== alias) return false;
        if ((route.context.rotation ?? null) !== (row.rotation ?? null)) return false;
        if (route.context.stageLabel && route.context.stageLabel !== row.stage) return false;
        if (route.context.refinement && route.context.refinement !== row.refinement) return false;
        if (route.chance.kind === "known") {
            if (row.trigger !== undefined || Math.abs(route.chance.value - row.chance) > 1e-12) return false;
        } else if (route.chance.kind === "conditional") {
            if (route.chance.trigger.kind !== "known" || row.trigger === undefined) return false;
            if (Math.abs(route.chance.value - row.chance) > 1e-12 || Math.abs(route.chance.trigger.value - row.trigger) > 1e-12) return false;
        } else {
            return false;
        }
        const rowQuantity = row.cacheQuantity ?? parsed.quantity;
        if (route.quantityMin === null && route.quantityMax === null) {
            return rowQuantity === null;
        }
        return rowQuantity !== null && route.quantityMin === rowQuantity && route.quantityMax === rowQuantity;
    });
}

interface ExportIndexes {
    weaponsCreditsCost: Map<string, number>;
    clanRecipes: Set<string>;
    syndicateFavours: Map<string, Map<string, { storeItem: string; standingCost?: number; creditsCost?: number; requiredLevel?: number }>>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function buildExportIndexes(exportData: Wave1ExportData): ExportIndexes {
    const entries = exportData instanceof Map ? [...exportData.entries()] : Object.entries(exportData);
    const weaponsCreditsCost = new Map<string, number>();
    const clanRecipes = new Set<string>();
    const syndicateFavours = new Map<string, Map<string, { storeItem: string; standingCost?: number; creditsCost?: number; requiredLevel?: number }>>();
    for (const [dataset, raw] of entries) {
        if (!isPlainRecord(raw)) continue;
        if (dataset.includes("ExportSyndicates")) {
            for (const [synKey, synValue] of Object.entries(raw)) {
                if (!isPlainRecord(synValue) || !Array.isArray(synValue.favours)) continue;
                const favourMap = syndicateFavours.get(synKey) ?? new Map<string, { storeItem: string; standingCost?: number; creditsCost?: number; requiredLevel?: number }>();
                for (const favour of synValue.favours) {
                    if (!isPlainRecord(favour) || typeof favour.storeItem !== "string") continue;
                    const entry = {
                        storeItem: favour.storeItem,
                        standingCost: typeof favour.standingCost === "number" ? favour.standingCost : undefined,
                        creditsCost: typeof favour.creditsCost === "number" ? favour.creditsCost : undefined,
                        requiredLevel: typeof favour.requiredLevel === "number" ? favour.requiredLevel : undefined,
                    };
                    favourMap.set(favour.storeItem, entry);
                    favourMap.set(favour.storeItem.replace(/^\/Lotus\/StoreItems\//, "/Lotus/"), entry);
                }
                syndicateFavours.set(synKey, favourMap);
            }
            continue;
        }
        if (dataset.includes("ExportWeapons")) {
            for (const [key, value] of Object.entries(raw)) {
                if (key.startsWith("/Lotus/") && isPlainRecord(value) && typeof value.creditsCost === "number" && value.creditsCost > 0) {
                    weaponsCreditsCost.set(key, value.creditsCost);
                }
            }
            continue;
        }
        if (dataset.includes("ExportRecipes")) {
            for (const [key, value] of Object.entries(raw)) {
                if (key.startsWith("/Lotus/") && isPlainRecord(value) && value.excludeFromMarket === true) {
                    clanRecipes.add(key);
                }
            }
        }
    }
    return { weaponsCreditsCost, clanRecipes, syndicateFavours };
}

function publicExportEvidence(route: AcquisitionRoute, indexes: ExportIndexes): SourceEvidence | null {
    const itemPath = route.rewardItemId.slice(route.rewardItemId.indexOf(":") + 1);
    const synKey = SYNDICATE_KEY_BY_SOURCE_ID[route.sourceId];
    const favour = synKey ? indexes.syndicateFavours.get(synKey)?.get(itemPath) : undefined;
    if (favour) {
        const expectedRank = CONCLAVE_RANK_BY_SOURCE_ID[route.sourceId];
        if (expectedRank !== undefined && favour.requiredLevel !== expectedRank) return null;
        if (route.costsDisposition === "known" && favour.standingCost !== undefined
            && !route.costs.some((cost) => cost.amount === favour.standingCost)) return null;
        return {
            source: "public-export",
            dataset: "Warframe Public Export: ExportSyndicates.json",
            recordPath: favour.storeItem,
            field: `Exact mapped vendor favour storeItem=${favour.storeItem}; standingCost=${favour.standingCost ?? 0}; creditsCost=${favour.creditsCost ?? 0}; requiredLevel=${favour.requiredLevel ?? 0}`,
            sourceUrl: PUBLIC_EXPORT_URL,
            confidence: "verified",
        };
    }
    if (route.sourceId === "data:market/credits") {
        const creditsCost = indexes.weaponsCreditsCost.get(itemPath);
        if (creditsCost !== undefined && (route.costsDisposition !== "known" || route.costs.some((cost) => cost.currencyId === "currency:credits" && cost.amount === creditsCost))) {
            return {
                source: "public-export",
                dataset: "Warframe Public Export: ExportWeapons.json",
                recordPath: itemPath,
                field: `Exact creditsCost=${creditsCost} for Credits Market weapon`,
                sourceUrl: PUBLIC_EXPORT_URL,
                confidence: "verified",
            };
        }
    }
    if ((route.sourceKind === "clan" || route.sourceId.startsWith("data:foundry/")) && indexes.clanRecipes.has(itemPath)) {
        return {
            source: "public-export",
            dataset: "Warframe Public Export: ExportRecipes.json",
            recordPath: itemPath,
            field: "Exact source-asserted clan/foundry recipe with excludeFromMarket=true",
            sourceUrl: PUBLIC_EXPORT_URL,
            confidence: "verified",
        };
    }
    return null;
}

function quarantineEntry(
    route: AcquisitionRoute,
    reason: QuarantineReason,
    explanation: string,
    replacementSourceId?: string,
): QuarantinedAcquisitionRoute {
    const entry: QuarantinedAcquisitionRoute = {
        routeId: route.id,
        rewardItemId: route.rewardItemId,
        rewardName: route.rewardAlias.value,
        sourceId: route.sourceId,
        sourceKind: route.sourceKind,
        reason,
        explanation,
        originalSources: [...new Set(route.evidence.map(e => e.source))].sort(),
        originalDatasets: [...new Set(route.evidence.map(e => e.dataset))].sort(),
        originalAvailability: route.availability,
    };
    if (replacementSourceId) entry.replacementSourceId = replacementSourceId;
    if (route.context.tableId) entry.originalTableId = route.context.tableId;
    return entry;
}

function createEmptyCounts(): Record<QuarantineReason, number> {
    return {
        "uncorroborated-secondary": 0,
        "invalid-source": 0,
        "retired-replaced": 0,
        "retired-obsolete": 0,
        "duplicate-alias": 0,
    };
}

function buildIronWakeReplacementRoute(route: AcquisitionRoute, sourceId: string): AcquisitionRoute {
    const evidence = wikiEvidence({ ...route, sourceId });
    if (!evidence) throw new Error(`Missing reviewed Wiki evidence for Iron Wake replacement: ${route.rewardItemId}`);
    const digest = createHash("sha256").update(`${route.rewardItemId}|${sourceId}`).digest("hex").slice(0, 24);
    return AcquisitionRouteSchema.parse({
        ...route,
        id: `route:wave1-replacement/${digest}`,
        sourceId,
        sourceKind: "vendor",
        context: { vendorId: sourceId, locationLabel: "Iron Wake Dumpster" },
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "unknown", reason: "Iron Wake Dumpster stock is purchased directly for Credits rather than rolled on a drop table." },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "unknown",
        costs: [],
        prerequisitesDisposition: "partially-known",
        prerequisites: [{ kind: "quest", id: "quest_chains_of_harrow" }],
        availability: "available",
        evidence: [evidence],
    });
}

export function buildAcquisitionQuarantineLedger(entries: readonly QuarantinedAcquisitionRoute[]): AcquisitionQuarantineLedger {
    const sorted = [...entries].sort((a, b) => a.routeId.localeCompare(b.routeId) || a.reason.localeCompare(b.reason));
    const countsByReason = createEmptyCounts();
    for (const entry of sorted) countsByReason[entry.reason] += 1;
    return { schemaVersion: 1, generatedBy: WAVE1_GENERATED_BY, totalQuarantined: sorted.length, countsByReason, entries: sorted };
}

export function reconcileWave1SecondaryRoutes(input: {
    routes: readonly AcquisitionRoute[];
    officialRows: readonly OfficialRow[];
    officialSha256: string;
    exportData: Wave1ExportData;
    catalogById: Readonly<Record<string, unknown>>;
    protectedItems?: ReadonlySet<string>;
}): Wave1ReconciliationResult {
    const protectedItems = input.protectedItems ?? new Set<string>();
    const officialIndexes = buildOfficialIndexes(input.officialRows);
    const exportIndexes = buildExportIndexes(input.exportData);
    const quarantined: QuarantinedAcquisitionRoute[] = [];
    const output: AcquisitionRoute[] = [];
    const seenReplacementIds = new Set<string>();
    const stats: Wave1ReconciliationStats = {
        totalRoutes: input.routes.length,
        secondaryOnlyRoutes: 0,
        upgradedOfficial: 0,
        upgradedPublicExport: 0,
        upgradedWiki: 0,
        protectedRoutes: 0,
        retiredRoutes: 0,
        quarantinedRoutes: 0,
        quarantinedByReason: createEmptyCounts(),
        certificationConflicts: 0,
        certificationConflictRouteIds: [],
    };
    const primaryByPair = new Set(input.routes
        .filter((route) => route.evidence.some((evidence) => PRIMARY_SOURCES[evidence.source] === true))
        .map((route) => `${route.rewardItemId}|${route.sourceId}`));
    const primaryByEnemySlug = new Set(input.routes
        .filter((route) => route.evidence.some((evidence) => PRIMARY_SOURCES[evidence.source] === true)
            && ENEMY_SOURCE_PREFIXES.test(route.sourceId))
        .map((route) => `${route.rewardItemId}|${route.sourceId.slice(route.sourceId.indexOf("/") + 1)}`));
    const allPairSet = new Set(input.routes.map((route) => `${route.rewardItemId}|${route.sourceId}`));

    for (const original of input.routes) {
        if (original.evidence.some(e => PRIMARY_SOURCES[e.source] === true)) {
            output.push(original);
            continue;
        }
        stats.secondaryOnlyRoutes += 1;

        const recordQuarantine = (reason: QuarantineReason, explanation: string, replacementSourceId?: string) => {
            if (protectedItems.has(original.rewardItemId)) {
                stats.certificationConflicts += 1;
                stats.certificationConflictRouteIds.push(original.id);
            }
            quarantined.push(quarantineEntry(original, reason, explanation, replacementSourceId));
        };

        if (original.rewardItemId.startsWith("mods:") && /(?:^|\/)Beginner(?:\/|$)/i.test(original.rewardItemId.slice(5))) {
            recordQuarantine("retired-replaced", "Flawed/Beginner mod mission and enemy drop projections were retired; Flawed Mods are now purchased from the Iron Wake Dumpster.", "data:vendor/iron-wake/dumpster");
            if (input.catalogById[original.rewardItemId]) {
                const replacement = buildIronWakeReplacementRoute(original, "data:vendor/iron-wake/palladino");
                if (!seenReplacementIds.has(replacement.id)) {
                    seenReplacementIds.add(replacement.id);
                    output.push(replacement);
                }
            }
            continue;
        }

        if (original.sourceId === "data:key/orokin-derelict-assassinate") {
            recordQuarantine("retired-replaced", "The obsolete Orokin Derelict Assassinate key was replaced by Magnacidium, Deimos (Lephantis).", "data:node/deimos/magnacidium");
            continue;
        }

        if (original.sourceId === "data:node/venus/vesper-relay"
            || (original.sourceId === "data:node/venus/vesper-relay-extra" && original.rewardItemId.includes("SyndicateDogTags"))) {
            recordQuarantine("invalid-source", "Uncommon Syndicate Medallion drops are not corroborated by Digital Extremes' official Vesper Relay (Follie's Hunt) drop tables.");
            continue;
        }

        if (original.sourceId === "data:node/saturn/variant-team-annihilation") {
            recordQuarantine("invalid-source", "Variant Team Annihilation drops resource bundles in official tables; PvP mods belong to standard Conclave/Syndicate offerings.", "data:conclave");
            continue;
        }

        if (original.sourceId === "data:enemydrop/ghoul-rictus-alpha" || original.sourceId === "data:enemydrop/ghoul-auger-alpha") {
            recordQuarantine("invalid-source", "Official drop tables list Quartakk/Stubba on Alpha Ghoul variants; Tonkkatt and Tak & Lug drop from standard Plains Ghouls and Galleon of Ghouls.",
                original.sourceId === "data:enemydrop/ghoul-rictus-alpha" ? "data:enemydrop/ghoul-rictus" : "data:enemydrop/ghoul-auger");
            continue;
        }

        if (original.sourceId === "data:clan/tenno-lab" && ARCHWING_SYNDICATE_REPLACEMENTS[original.rewardItemId]) {
            const replacement = ARCHWING_SYNDICATE_REPLACEMENTS[original.rewardItemId]!;
            recordQuarantine("retired-replaced", `Archwing weapon component blueprints moved from Clan Tenno Lab research to ${replacement.name} Syndicate offerings.`, replacement.sourceId);
            continue;
        }

        if (original.sourceId === "data:clan/tenno-lab" && original.rewardItemId === "items:/Lotus/Weapons/Tenno/Archwing/Primary/ArchwingHeavyPistols/ArchHeavyPistols") {
            recordQuarantine("retired-replaced", "Dual Decurion Blueprint is purchased from the Market for Credits rather than Clan Tenno Lab research.", "data:market/credits");
            continue;
        }

        if (original.sourceId === "data:vendor/fortuna/vox-solaris" && original.rewardItemId === "items:/Lotus/Types/Recipes/Weapons/CrpChargeGunBlueprint") {
            recordQuarantine("invalid-source", "Cycron Blueprint is researched in the Clan Dojo Energy Lab rather than sold by Vox Solaris.", "data:dojo/research");
            continue;
        }

        if (original.sourceId === "data:vendor/fortuna/ventkids" && /\/TnYareliPistol(?:Receiver|Barrel)$/.test(original.rewardItemId)) {
            recordQuarantine("invalid-source", "Ventkids sell Kompressa component blueprints rather than built parts.", "data:vendor/syndicate/ventkids");
            continue;
        }

        if (original.sourceId === "data:vendor/deimos/father" && original.rewardItemId.endsWith("/InfTransformClawsWeaponBlade")) {
            recordQuarantine("invalid-source", "Father sells the Keratinos Blade Blueprint rather than the built component.", "data:vendor/syndicate/entrati");
            continue;
        }

        if (original.sourceId === "data:vendor/cetus/hai-luk" && original.rewardItemId.endsWith("/BaseSpearFishingSpear")) {
            recordQuarantine("invalid-source", "BaseSpearFishingSpear is an internal base record; Fisher Hai-Luk sells Lanzo, Tulok, and Peram Fishing Spears.");
            continue;
        }

        if (original.sourceId === "data:conclave" && original.rewardItemId.includes("ModularMelee01/Tip/PvPVariantTip")) {
            recordQuarantine("invalid-source", "Zaw strike parts are sold by Hok in Cetus rather than Conclave.", "data:vendor/cetus/hok");
            continue;
        }

        if ((original.sourceId === "data:vendor/roathe/la-cathedrale" || original.sourceId === "data:activity/the-descendia/oblivion-on-infernium-21")
            && (original.rewardItemId === "items:/Lotus/Powersuits/DemonFrame/DemonFrame" || /\/Uriel(?:Chassis|Helmet|Systems)Component$/.test(original.rewardItemId))) {
            recordQuarantine("invalid-source", "Roathe and The Descendia award Uriel component blueprints rather than built Warframe/components.", "data:vendor/roathe/la-cathedrale");
            continue;
        }

        if (original.sourceId === "data:node/uranus/scorias-angel-extra" || original.sourceId === "data:node/uranus/the-kuva-wytch-extra") {
            const baseSource = original.sourceId.slice(0, -"-extra".length);
            recordQuarantine("duplicate-alias", "Duplicate WFCD -extra Arcane projection with unverified 25% weights; Update 43 primary routes already cover this node.", baseSource);
            continue;
        }

        if (!original.sourceId.endsWith("-extra") && original.sourceId.startsWith("data:node/")
            && allPairSet.has(`${original.rewardItemId}|${original.sourceId}-extra`)) {
            recordQuarantine("duplicate-alias", "Duplicate node projection superseded by the node's -extra reward table.", `${original.sourceId}-extra`);
            continue;
        }

        if (primaryByPair.has(`${original.rewardItemId}|${original.sourceId}`)) {
            recordQuarantine("duplicate-alias", "A primary-backed route already exists for this exact reward and source; the secondary alias is not published.");
            continue;
        }

        if (ENEMY_SOURCE_PREFIXES.test(original.sourceId)
            && primaryByEnemySlug.has(`${original.rewardItemId}|${original.sourceId.slice(original.sourceId.indexOf("/") + 1)}`)) {
            recordQuarantine("duplicate-alias", "A primary-backed enemy/avatar route already exists for this exact reward and enemy slug.");
            continue;
        }

        const official = matchOfficialRow(original, officialIndexes);
        if (official) {
            output.push({ ...original, evidence: [...original.evidence, officialEvidence(official, input.officialSha256)] });
            stats.upgradedOfficial += 1;
            continue;
        }

        const retired = original.availability === "retired"
            || original.sourceId.startsWith("data:legacy/")
            || original.sourceId.startsWith("data:unobtainable/")
            || original.sourceId === "data:events/scarlet-spear"
            || original.sourceId === "data:events/arid-fear"
            || original.sourceId === "data:nightwave/glassmaker"
            || original.sourceId === "data:nightwave/standing"
            || (original.sourceId === "data:nightwave/rank-reward" && /cred/i.test(original.rewardAlias.value));
        if (retired) {
            const exportProof = publicExportEvidence(original, exportIndexes);
            const wikiProof = wikiEvidence(original);
            if (!wikiProof) {
                recordQuarantine("retired-obsolete", "Retired route has no reviewed exact Wiki page documenting this historical source.");
                continue;
            }
            if (exportProof) stats.upgradedPublicExport += 1;
            output.push({ ...original, availability: "retired", evidence: [...original.evidence, ...(exportProof ? [exportProof] : []), wikiProof] });
            stats.retiredRoutes += 1;
            stats.upgradedWiki += 1;
            continue;
        }

        const exportEvidence = publicExportEvidence(original, exportIndexes);
        if (exportEvidence) {
            const wikiProof = wikiEvidence(original);
            output.push({ ...original, evidence: [...original.evidence, exportEvidence, ...(wikiProof ? [wikiProof] : [])] });
            stats.upgradedPublicExport += 1;
            if (wikiProof) stats.upgradedWiki += 1;
            continue;
        }

        const wikiProof = wikiEvidence(original);
        if (!wikiProof) {
            recordQuarantine("uncorroborated-secondary", "No exact official, source-specific Public Export, or reviewed exact Wiki evidence proves this secondary acquisition claim.");
            continue;
        }
        if (protectedItems.has(original.rewardItemId)) stats.protectedRoutes += 1;
        output.push({ ...original, evidence: [...original.evidence, wikiProof] });
        stats.upgradedWiki += 1;
    }

    const ledger = buildAcquisitionQuarantineLedger(quarantined);
    stats.quarantinedRoutes = ledger.totalQuarantined;
    stats.quarantinedByReason = ledger.countsByReason;
    return { routes: output, quarantined: ledger.entries, stats };
}
