import { createHash } from "node:crypto";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { matchesPixChipPayoutSlot, PIX_CHIP_ACCESS, PIX_CHIP_ID, pixChipPayoutSlot } from "../../src/domain/items/pixChipPayoutScope";
import { PIX_CHIP_PAYOUT_SECTION } from "./pixChipPayouts";
import { PR } from "../../src/domain/ids/prereqIds";
import { TIMED_BOOSTER_EFFECTS } from "../../src/domain/items/timedBoosterEffects";
import { VOID_SURPLUS_SOURCE } from "../../src/domain/items/voidSurplus";
import { CETUS_DAYLIGHT_WINDOW, getThumperResourceFaction } from "../../src/domain/items/thumperResourceAccess";
import junctionWeapons from "../data/acquisition-overhaul/junction-weapon-rewards.v1.json";
import seasonalMarket from "../data/acquisition-overhaul/seasonal-syandana-wiki-research.v1.json";
import { MACHETE, MACHETE_BLUEPRINT } from "./reconcilePlatinumMarket";
import { JUDGEMENT_POINTS_ITEM_ID, MERROW_ENTRY_BALANCE, MERROW_NET_CONSUMED_POINTS, MERROW_NODE_ID, MERROW_STAGE_LABEL } from "./judgementPointsAcquisition";
import { tennoLabWarframeBlueprintResearchId } from "./tennoLabBlueprintResearch";
import { SY } from "../../src/domain/ids/syndicateIds";
import { SYNDICATE_RANK_TITLES } from "../../src/domain/catalog/syndicates/rankTitles";
import { hasVerifiedWikiVendorTable, hasWikiVendorListingEvidence, wikiVendorListingLocator, wikiVendorTableId } from "../../src/domain/items/wikiVendorOfferFacts";
import type { IndependentRouteBinding, OpportunityAvailability, OpportunityRecord } from "../buildAcquisitionVerificationLedgers";
import type {
    CatalogResolverContext,
    IndependentOpportunityOccurrence,
    OccurrenceCost,
} from "../buildIndependentSourcesToItemsInventory";
import { parseWikitextTables, type DeOfficialDropRowObservation, type OnlineAcquisitionCorpus, type WikiPageObservation, type WikiLuaModuleObservation } from "./onlineAcquisitionCorpus";
import { dataSourceId } from "./normalizedAcquisitionRoutes";
import type { TennoGenSyandanaResearch } from "./tennogenSyandanaResearch";
import { getMarketBundleTitle, readWikiMarketBundleOffer } from "./wikiMarketBundleOffer";
import { readWikiFishSpeciesDissection } from "./wikiFishDissection";
import { REGIONAL_MISSION_PICKUP_STAGE, type RegionalBossCellPayout } from "./independentRegionalEnemyResources";
import { sourcePrerequisiteGate } from "./inheritFarmingSourcePrerequisites";
import { bossResourceTableId, DIRECT_BOSS_CELL_SLOT, REGIONAL_BOSS_CELL_SLOT, REGIONAL_BOSS_RESOURCE_ROUTE_PREFIX } from "./regionalResourceDropTables";
import { ETERNA, eternaEvidence } from "./requiemEterna";
import { KULLERVO_BANE, KULLERVO_HOLD, kullervoSlots } from "./kullervoBane";
import { normalizeCorpusRamsledRows } from "./corpusRamsledResources";
import { isScopedTicorPlate, matchesScopedTicorPlate, prepareScopedTicorPlate } from "./cannonBatteryResources";
import { isSharedCannonBatteryModSlot } from "./officialModTableCrosswalk";
import { matchesReviewedRailjackBattleModPool, reviewedRailjackBattleModAvailability } from "./railjackBattleModEnemyDrops";
import { railjackStorageContainerRollsLabel, railjackStorageContainerTableId } from "./salvageContainers";
import { LUA_FORMA_SOURCE } from "./reconcileFormaContainers";
import { initialFactionSigilPurchaseScope } from "./reconcileInitialFactionSigils";
import { matchesReviewedBossModPool, readReviewedBossModPool } from "./distinctEnemyModTables";
import type { OfficialRow } from "./officialDropTables";
import { LAB_EXIMUS_LOCATION, LAB_EXIMUS_STAGE, readLaboratoryEximusPickups } from "./laboratoryResourceRoutes";
import railjackEnemyProof from "../data/acquisition-overhaul/railjack-battle-mod-wiki-tables.v1.json";
import { ST_JUDE_2026_TILTIFY_CLOSURE } from "./passBRetiredAndExcerpts";

const NORMAL_CIRCUIT = "data:duviri/circuit/warframe-rewards";
const STEEL_CIRCUIT = "data:duviri/circuit/steel-path";
const NORMAL_AUGMENT = "data:node/duviri/endless-tier-7";
const NORMAL_BLUEPRINT = "data:node/duviri/the-circuit";
const RELIC_PROJECTION = "/Lotus/Types/Game/Projections/";
const VOID_SURPLUS_PACK = "/Lotus/Types/BoosterPacks/BaroTreasureBox";
const VOID_SURPLUS_DE_TABLE = "data:additionalitembyavatar/void-surplus";
const VOID_SURPLUS_PRICE: OccurrenceCost = { kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: 50000, consumed: true };
const VOID_SURPLUS_SIGNA = "items:/Lotus/Upgrades/Skins/Crowns/KiTeerSignaCrown";
const OMNI_FORMA = "items:/Lotus/Types/Items/MiscItems/FormaAura";
const PROFIT_TAKER_FIRST_COMPLETION: Readonly<{ sourceId: string; rewardItemId: string }> = {
    sourceId: "data:bounty/solaris/level-40-60-profittaker-phase-3", rewardItemId: "items:/Lotus/Types/Items/MiscItems/HeavyWeaponCatalyst",
};
export const PERITA_COUNTED_NODES: Readonly<Record<string, string>> = {
    SolNode250: "data:node/dark-refractory-deimos/recall-hunhullus",
    SolNode251: "data:node/dark-refractory-deimos/recall-dactolyst",
    SolNode252: "data:node/dark-refractory-deimos/recall-vanguard",
    SolNode257: "data:node/dark-refractory-deimos/the-guilty",
};
const HADES_NODE = "data:node/pluto/hades";
const SENTINEL_SOURCE = "data:sentinel/inherent";
const LYON = "data:vendor/lyon/la-cathedrale";
const OTAK_CITRINE = "data:vendor/deimos/otak";
const CORPUS_CIPHER = "items:/Lotus/Types/Items/Research/CipherPlus";
const ARID_FEAR = "data:events/arid-fear";
const GRENDEL_MISSIONS: Readonly<Record<string, readonly [mission: string, part: string, recipePart: string, key: string, mode: string] | undefined>> = {
    "data:grendel/icefields-of-riddah": ["Icefields of Riddah", "Chassis", "Chassis", "A", "Defense"],
    "data:grendel/archaeo-freighter": ["Archaeo-freighter", "Neuroptics", "Helmet", "B", "Survival"],
    "data:grendel/mines-of-karishh": ["Mines of Karishh", "Systems", "Systems", "C", "Excavation"],
};
const VESPER_EXTRA = "data:node/venus/vesper-relay-extra";
export const ROPALOLOLYST_NODE = "data:node/jupiter/the-ropalolyst";
const RAPTOR_RESOURCE_SOURCE = /^data:resourcebyavatar\/raptor-(?:mt|ns|rv)$/;
const RAPTOR_NODE = "data:node/europa/naamah";
const RAPTOR_STAGE = "Defeat this Raptor during the Naamah assassination";
const JANUS_SOURCE = "data:resourcebyavatar/janus-captain-vor";
const JANUS_STAGE = "Activate the Orokin console";
const ORO_SOURCE = "data:resourcebyavatar/councilor-vay-hek";
const ORO_NODE = "data:node/earth/oro";
const ORO_STAGE = "Defeat Councilor Vay Hek on Oro";
export const TAU_FORNAX_TUTORIAL_WINDOW = "Tau quest — ";
export const TAU_QUEST_SOURCE = "data:quest/tau";
export const TEMPORAL_WEEKLY_WINDOW = "One reward per pool per week";
export const TEMPORAL_REWARD_POOLS: Readonly<Record<string, string>> = {
    "data:transient/temporal-archimedea-silver-rewards": "Temporal Archimedea Silver Rewards",
    "data:transient/temporal-archimedea-gold-rewards": "Temporal Archimedea Gold Rewards",
    "data:transient/temporal-archimedea-legendary-rewards": "Temporal Archimedea Legendary Rewards",
};
const TWO_ESSENCE_AVATAR = /^data:resourcebyavatar\/(?:angst|malice|mania|misery|torment|violence|hokra(?:sten|vekk|ruuv|zef|skoth)|sister-of-parvos-ascension-mode-steel-path)$/;
const NIGHTWAVE_SOURCE = "data:nightwave/cred-offerings";
const NIGHTWAVE_OFFERINGS = "Nightwave/Offerings";
const EVERGREEN_OFFER = "Always available";
export const URANUS_EXTRA_NODES: Readonly<Record<string, string>> = {
    "data:node/uranus/the-kuva-wytch-extra": "data:node/uranus/the-kuva-wytch",
    "data:node/uranus/scorias-angel-extra": "data:node/uranus/scorias-angel",
};
const JUNCTION_SOURCE_BY_DESTINATION = new Map(junctionWeapons.entries.map(entry => [entry.junction, entry.sourceId]));
const LEGACY_JUNCTION_IDS: Readonly<Record<string, string>> = {
    EarthToVenusJunction: "data:junction/venus-mercury", VenusToMercuryJunction: "data:junction/mercury-venus",
    JupiterToSaturnJunction: "data:junction/europa-saturn", PlutoToErisJunction: "data:junction/pluto-sedna", ErisToSednaJunction: "data:junction/sedna-eris",
};
const ENDED_WIKI_STOREFRONTS: Readonly<Record<string, true>> = {
    "Belly of the Beast": true, "Blood of Perita": true, "Orphix Venom": true,
    Taubound: true, "Scarlet Spear": true, "Eight Claw": true, "Ambulas Reborn": true,
};
const ETERNA_ITEM_ID = "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA";
const RAILJACK_BATTLE_MOD_TABLES: Readonly<Record<string, ReadonlyArray<{ enemy: string; chance: number; trigger: number; quantity: number }>>> =
    Object.fromEntries(Object.entries(railjackEnemyProof.tables).map(([label, table]) => [label, table.rows]));
const SYNDICATE_PREFIX = "data:vendor/syndicate/";
const SIMARIS = `${SYNDICATE_PREFIX}cephalon-simaris`;
const KAHLS_GARRISON = `${SYNDICATE_PREFIX}kahls-garrison`;
const OPERATIONAL_SUPPLY = `${SYNDICATE_PREFIX}operational-supply`;
// Module:Vendors/data → Operational Supply.Ranks; this ladder is absent from the active syndicate catalog.
const OPERATIONAL_SUPPLY_RANKS = ["Neutral", "Collaborator", "Defender", "Champion"] as const;
export const ACRITHIS_ARCANE_UNLOCK = "intrinsics_duviri_opportunity_rank9";
const GRANDMOTHER = "data:vendor/deimos/grandmother";
export const GRANDMOTHER_RANDOM_PRICE = "Randomized price: 5–20 Entrati Tokens across up to two types";
export const ACRITHIS_OPPORTUNITY_RULE = "Once per day, one [[Arcane Enhancement]] can be purchased. Requires [[Drifter Intrinsics]] [[Drifter/Intrinsics/Opportunity|Opportunity]] Rank 9.";
const WOLF_BEACON = "items:/Lotus/Types/Restoratives/Consumable/AssassinBaitD";
const KUVA = "items:/Lotus/Types/Items/MiscItems/Kuva";
const FORMA = "items:/Lotus/Types/Items/MiscItems/Forma";
const RARE_OROKIN_CONTAINER = "data:resourcebyavatar/rare-orokin-storage-container";
const STANCE_FORMA_BLUEPRINT = "items:/Lotus/Types/Recipes/Components/FormaStanceBlueprint";
const TESHIN_HONORS = "data:vendor/steel-path/teshin";
const WIKI_VENDOR_SNAPSHOT = 2834596;
const NITAIN_ENEMIES: Readonly<Record<string, {
    row: number; table: string; gateKind: "node" | "other"; gateId: string; node?: string; variant?: string;
} | undefined>> = {
    // Module:Missions/data (revid 2834962) identifies the permanent Exequias assassination.
    "data:resourcebyavatar/zealoid-prelate": { row: 42737, table: "resourceByAvatar/Zealoid Prelate/415e0e0d746d9342187bfd47766fd9db",
        node: "data:node/deimos/exequias", gateKind: "node", gateId: "node:mr/deimos/exequias" },
    // Update 43.5, Permanent Cred Offerings; Wolf Beacon (revid 2800264), Notes.
    "data:resourcebyavatar/wolf-of-saturn-six": { row: 42742, table: "resourceByAvatar/Wolf Of Saturn Six/48fd4309d62c555ba9bd850c1b52668d",
        variant: "Wolf Beacon summon", gateKind: "other", gateId: "activity_assassin_spawn_eligible" },
};
const ORPHIX_VENOM_KEY = "data:key/operation-orphix-venom";
const GALLEON_KEY = "data:key/galleon-of-ghouls";
const OFFICIAL_EVENT_SNAPSHOT = "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb";
const ORPHIX_BLOCKS: Readonly<Record<string, number>> = { "table:31169": 1, "table:31188": 2, "table:31224": 3 };
const GALLEON_BLOCKS: Readonly<Record<string, number>> = { "table:31159": 1, "table:31161": 2, "table:31164": 3 };

export const FASS_RESIDUE_ID = "items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA";
export const FASS_RESIDUE_BOUNTY = "data:bounty/deimos/level-30-40-cambion-drift-bounty";
const FASS_RESIDUE_STUB = "items:/Lotus/Types/Items/Deimos/InfestedWyrmBlood";

const PUBLISHED_DROP_EVIDENCE: SourceEvidence = {
    source: "official",
    confidence: "verified",
    dataset: "Digital Extremes published drop tables",
};

const EXPORT_TAGS: Readonly<Record<string, string>> = {
    SteelMeridianSyndicate: "steel-meridian", ArbitersSyndicate: "arbiters-of-hexis", CephalonSudaSyndicate: "cephalon-suda",
    PerrinSyndicate: "the-perrin-sequence", RedVeilSyndicate: "red-veil", NewLokaSyndicate: "new-loka",
    ZarimanSyndicate: "the-holdfasts", NecraloidSyndicate: "necraloid", QuillsSyndicate: "the-quills", VoxSyndicate: "vox-solaris",
    ConclaveSyndicate: "conclave", SolarisSyndicate: "solaris-united", EntratiSyndicate: "entrati", LibrarySyndicate: "cephalon-simaris",
    CetusSyndicate: "ostron", VentKidsSyndicate: "ventkids", EntratiLabSyndicate: "cavia", HexSyndicate: "the-hex",
    KahlSyndicate: "kahls-garrison", NightcapJournalSyndicate: "nightcap", EventSyndicate: "operational-supply",
};

const SUB_VENDOR_TO_PARENT_SYNDICATE: Readonly<
    Record<string, { parentSourceId: string; tokens: readonly string[] }>
> = {
    "data:vendor/cetus/hai-luk": { parentSourceId: `${SYNDICATE_PREFIX}ostron`, tokens: ["hai-luk", "fisher hai-luk"] },
    "data:vendor/cetus/suumbaat": { parentSourceId: `${SYNDICATE_PREFIX}ostron`, tokens: ["suumbaat", "old man suumbaat"] },
    "data:vendor/cetus/teasonai": { parentSourceId: `${SYNDICATE_PREFIX}ostron`, tokens: ["teasonai", "master teasonai"] },
    "data:vendor/deimos/grandmother": { parentSourceId: `${SYNDICATE_PREFIX}entrati`, tokens: ["grandmother"] },
    "data:vendor/fortuna/rude-zuud": { parentSourceId: `${SYNDICATE_PREFIX}solaris-united`, tokens: ["rude-zuud", "rude zuud"] },
    "data:vendor/fortuna/legs": { parentSourceId: `${SYNDICATE_PREFIX}solaris-united`, tokens: ["legs"] },
    "data:vendor/cetus/hok": { parentSourceId: `${SYNDICATE_PREFIX}ostron`, tokens: ["hok"] },
    "data:vendor/deimos/son": { parentSourceId: `${SYNDICATE_PREFIX}entrati`, tokens: ["son"] },
    "data:vendor/deimos/daughter": { parentSourceId: `${SYNDICATE_PREFIX}entrati`, tokens: ["daughter"] },
    "data:vendor/deimos/father": { parentSourceId: `${SYNDICATE_PREFIX}entrati`, tokens: ["father"] },
    "data:vendor/deimos/otak": { parentSourceId: `${SYNDICATE_PREFIX}entrati`, tokens: ["otak"] },
    "data:vendor/fortuna/business": { parentSourceId: `${SYNDICATE_PREFIX}solaris-united`, tokens: ["the business", "business"] },
    "data:vendor/fortuna/smokefinger": { parentSourceId: `${SYNDICATE_PREFIX}solaris-united`, tokens: ["smokefinger"] },
    "data:vendor/fortuna/ticker": { parentSourceId: `${SYNDICATE_PREFIX}solaris-united`, tokens: ["ticker"] },
    "data:vendor/zariman/cavalero": { parentSourceId: `${SYNDICATE_PREFIX}the-holdfasts`, tokens: ["cavalero"] },
    "data:vendor/zariman/hombask": { parentSourceId: `${SYNDICATE_PREFIX}the-holdfasts`, tokens: ["hombask"] },
    "data:vendor/sanctum/cavia": { parentSourceId: `${SYNDICATE_PREFIX}cavia`, tokens: ["bird 3", "bird-3"] },
};

const DOJO_LAB_LABEL_TO_SOURCE_ID: Readonly<Record<string, string>> = {
    tenno: "data:clan/tenno-lab",
    "tenno lab": "data:clan/tenno-lab",
    energy: "data:dojo/energy-lab",
    "energy lab": "data:dojo/energy-lab",
    corpus: "data:dojo/energy-lab",
    chem: "data:dojo/chem-lab",
    grineer: "data:dojo/chem-lab",
    chemical: "data:dojo/chem-lab",
    "chem lab": "data:dojo/chem-lab",
    bio: "data:dojo/bio-lab",
    infested: "data:dojo/bio-lab",
    "bio lab": "data:dojo/bio-lab",
    orokin: "data:dojo/orokin-lab",
    "orokin lab": "data:dojo/orokin-lab",
    bash: "data:dojo/bash-lab",
    "bash lab": "data:dojo/bash-lab",
    ventkids: "data:dojo/bash-lab",
    "ventkids' bash lab": "data:dojo/bash-lab",
    "ventkids bash lab": "data:dojo/bash-lab",
    "dagath's hollow": "data:dojo/dagaths-hollow",
    "dagaths hollow": "data:dojo/dagaths-hollow",
    hollow: "data:dojo/dagaths-hollow",
};

const VENDOR_CADENCE_ROTATION_LABELS: Readonly<Record<string, string>> = {
    "data:vendor/relay/ergo-glast": "Ergo Glast four-day rotation",
    "data:nightwave/cred-offerings": "Nightwave Cred Offerings",
    "data:vendor/duviri/acrithis": "Weekly Wares",
    "data:vendor/steel-path/teshin": "Steel Path Honors",
};

const EXPORT_MISSION_MODES: Readonly<Record<string, string>> = { MT_ARENA: "Arena", MT_ASSASSINATION: "Assassination" };

const SINGLE_MODE_NODE_GAME_MODES: Readonly<Record<string, { deMode: string; routeMode: string | undefined }>> = {
    "data:node/mars/tyana-pass": { deMode: "Defense", routeMode: "Mirror Defense" },
    "data:node/hollvania/solstice-square": { deMode: "Defense", routeMode: "Stage Defense" },
    "data:node/duviri/endless-tier-4": { deMode: "Normal", routeMode: undefined },
    "data:node/duviri/endless-tier-6": { deMode: "Normal", routeMode: undefined },
};

function sourceAlias(sourceId: string): string {
    if (sourceId === VOID_SURPLUS_PACK || sourceId === VOID_SURPLUS_DE_TABLE) return VOID_SURPLUS_SOURCE;
    if (sourceId === `${SYNDICATE_PREFIX}nightcap`) return "data:vendor/fortuna/nightcap";
    if (sourceId === "data:vendor/deimos/necraloid") return `${SYNDICATE_PREFIX}necraloid`;
    if (sourceId === "data:vendor/fortuna/ventkids") return `${SYNDICATE_PREFIX}ventkids`;
    if (sourceId === "data:vendor/simaris") return SIMARIS;
    if (sourceId === "data:vendor/zariman/melica") return "data:vendor/zariman/cephalon-melica";
    if (sourceId === "data:activity/fornax/gathering") return "data:activity/tau/fornax-resources";
    if (sourceId === `${SYNDICATE_PREFIX}kahl-s-garrison` || sourceId === "data:vendor/kahl-garrison/chipper") return KAHLS_GARRISON;
    if (sourceId === "data:vendor/cetus/nakak/operational-supply") return OPERATIONAL_SUPPLY;
    if (sourceId === "data:dojo/tenno-lab") return "data:clan/tenno-lab";
    if (sourceId === "data:dojo/ventkids-bash-lab") return "data:dojo/bash-lab";
    if (sourceId === "data:grendel/archaeofreighter") return "data:grendel/archaeo-freighter";
    if (sourceId === "data:syndicate/arbiters-medallions") return "data:syndicate/arbiters-of-hexis-medallions";
    if (sourceId === "data:syndicate/perrin-sequence-medallions") return "data:syndicate/the-perrin-sequence-medallions";
    if (sourceId === "data:junction/phobos/refine-relic") return "data:junction/task/phobos/refine-relic";
    return sourceId;
}

function resolveDojoLabSourceFromLabel(label: string | undefined): string | null {
    if (!label) return null;
    const paren = /\(([^)]+)\)/.exec(label)?.[1]?.trim().toLowerCase();
    if (paren && DOJO_LAB_LABEL_TO_SOURCE_ID[paren]) return DOJO_LAB_LABEL_TO_SOURCE_ID[paren]!;
    const cleaned = label.trim().toLowerCase();
    return DOJO_LAB_LABEL_TO_SOURCE_ID[cleaned] ?? null;
}

/** Only recognized DE faction tags have an active storefront mapping. */
export function exportSyndicateSourceKey(tag: string): string | undefined {
    return Object.hasOwn(EXPORT_TAGS, tag) ? sourceAlias(SYNDICATE_PREFIX + EXPORT_TAGS[tag]) : undefined;
}

/** Source-side key for Pass A's comparison projection, not a catalog/reward resolver. */
export function passBOpportunitySourceKey(occ: IndependentOpportunityOccurrence): string {
    const { sourceId } = occ;
    if (occ.dataset === "public_export_relics" && sourceId.startsWith(RELIC_PROJECTION)) {
        const label = /^(Lith|Meso|Neo|Axi|Requiem|Vanguard) ([A-Z0-9]+)(?: (Intact|Exceptional|Flawless|Radiant)| \((Intact|Exceptional|Flawless|Radiant)\)| (Relic))$/i.exec(occ.sourceLabel ?? "");
        const parsedGrade = label?.[5] ? "intact" : (label?.[3] ?? label?.[4])?.toLowerCase();
        if (label && parsedGrade === occ.refinement) {
            return `data:relic/${label[1]!.toLowerCase()}/${label[2]!.toLowerCase()}`;
        }
    }
    if (isGravimagFirstCompletion(occ)) return PROFIT_TAKER_FIRST_COMPLETION.sourceId;
    if (occ.dataset === "public_export_regions") {
        if (occ.section === "JunctionRewards" && occ.gameMode === "MT_JUNCTION") {
            // Some legacy route IDs describe a different edge than the displayed junction.
            const edge = /^([A-Z][a-z]+)To([A-Z][a-z]+)Junction$/.exec(sourceId);
            const knownSource = edge && JUNCTION_SOURCE_BY_DESTINATION.get(edge[2]!);
            if (knownSource && (LEGACY_JUNCTION_IDS[sourceId] ?? `data:junction/${edge![1]!.toLowerCase()}-${edge![2]!.toLowerCase()}`) === knownSource)
                return knownSource;
        }
        if (/^(?:SolNode|ClanNode|CrewBattleNode)\d+$/.test(sourceId) && occ.sourceLabel) {
            const parts = occ.sourceLabel.split("/").map(p => p.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""));
            if (parts.length === 2 && parts[0] && parts[1]) return `data:node/${parts[0]}/${parts[1]}`;
        }
    }
    if (occ.dataset === "public_export_syndicates") return exportSyndicateSourceKey(sourceId) ?? sourceId;
    if (sourceId === "data:dojo/research") {
        const explicitLab = resolveDojoLabSourceFromLabel(occ.sourceLabel);
        if (explicitLab) return explicitLab;
    }
    return sourceAlias(sourceId);
}

/** Symmetric shipped-route source key for Pass B crosswalk indexing. */
export function passBShippedRouteSourceKey(route: AcquisitionRoute): string {
    if (route.sourceKind === "circuit" && (route.sourceId === NORMAL_AUGMENT || route.sourceId === NORMAL_BLUEPRINT)) {
        return NORMAL_CIRCUIT;
    }
    return sourceAlias(route.sourceId);
}

function isOlympusGhoulPayout(occ: IndependentOpportunityOccurrence): boolean {
    return occ.dataset === "official_drop_tables" && occ.section === "BlueprintByAvatar"
        && occ.sourceNodeId === "data:node/mars/olympus" && occ.isEvent === false && occ.availability === "current"
        && /^data:enemydrop\/ghoul-(auger|devourer|expired|rictus)$/.test(occ.sourceId)
        && occ.publishedRows?.length === 1 && occ.primarySources?.some(source => !!source.sha256 && !!source.excerpt) === true;
}

/**
 * Pure source-fact availability classification for published drop tables and owned-relic openings,
 * independent of any shipped route's annotations.
 */
export function resolvePublishedOpportunityAvailability(
    occ: IndependentOpportunityOccurrence,
): OpportunityAvailability | undefined {
    if (occ.sourceId === VOID_SURPLUS_DE_TABLE || (occ.dataset === "public_export_market" && occ.section === "BoosterPacks" && occ.sourceId === VOID_SURPLUS_PACK)) return "rotating";
    if (occ.dataset !== "official_drop_tables") {
        if (isHistoricalMacheteMarket(occ) || isClosedStJude2026BombyxCampaign(occ)) return "retired";
        if (seasonalExportListing(occ) || seasonalWikiMarketListing(occ)) return "rotating";
        if (occ.sourceId === NIGHTWAVE_SOURCE && (occ.stage === EVERGREEN_OFFER || isWolfBeaconPermanentOffer(occ))) return "current";
        if (occ.sourceId === "data:vendor/relay/varzia" && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/VoidTearDrop"
            && occ.wikiVendorOffer?.vendorKey === "Varzia" && occ.wikiVendorOffer.listingIndex === 24) return "current";
        if (occ.isEvent && ((occ.dataset === "public_export_syndicates" && occ.section === "SyndicateFavours"
            && /^RadioLegion(?:[23]|Intermission(?:[2-9]|1[0-6])?)?Syndicate$/.test(occ.sourceId))
            || (occ.section === "SyndicateVendorOfferings" && occ.wikiVendorOffer
                && Object.hasOwn(ENDED_WIKI_STOREFRONTS, occ.wikiVendorOffer.vendorKey)))) return "historical";
        switch (occ.wikiVendorOffer?.stock?.availability) {
            case "currently-inaccessible": return "historical";
            case "permanent": return "current";
            case "rotational": case "event-limited": return "rotating";
        }
        if (occ.section === "TennoGenPlatformOffers") return "unknown"; // The account's platform access is not observed.
        if (occ.section === "NightwaveCredOfferings") return occ.stage === "Always available" ? "current" : "rotating";
        if (occ.section === "AcrithisDailyScenes" || (occ.section === "SyandanaMarketBundles"
            && occ.marketBundleTitle === "Day of the Dead VI: Complete Collection" && occ.isEvent)) return "rotating";
        if (isGrandmotherDailyOffer(occ)) return "rotating";
        return undefined;
    }
    if (occ.chance === 0 || occ.triggerChance === 0) return "unknown";
    if (occ.section === "TauFornaxBounties") return occ.availability;
    if (isOlympusGhoulPayout(occ)) return "current";
    if (occ.section === "ResourceByAvatar" && occ.publishedResourceRolls && getThumperResourceFaction(occ.sourceId)) return occ.availability;
    if (isScopedTicorPlate(occ)) return occ.availability ?? "unknown";
    if (readPublishedNitainEnemySlot(occ)) return "current";
    if (occ.section === "ResourceByAvatar" && occ.sourceId === "data:resourcebyavatar/j3-jordas-golem" && occ.isEvent) return "retired";
    if (occ.section === "ResourceByAvatar" && occ.rawReward === "Steel Essence" && occ.chance === 1 && occ.triggerChance === 1
        && occ.parsed.quantity === 2 && TWO_ESSENCE_AVATAR.test(occ.sourceId)) return "current";
    if (occ.section === "Keys" && occ.sourceId === ORPHIX_VENOM_KEY) return "retired";
    if (occ.section === "Keys" && occ.sourceId === GALLEON_KEY) return "rotating";
    if (isPublishedEternaSlot(occ)) return "current";
    if (occ.section === "ModByAvatar") {
        const boss = readReviewedBossModPool(occ);
        if (boss) return boss.pool.supported ? "current" : "unknown";
        const pooled = reviewedRailjackBattleModAvailability(occ);
        if (pooled !== undefined) return pooled;
    }
    if (occ.section === "ModByAvatar" && occ.canonicalId?.startsWith("mods:/Lotus/Upgrades/Mods/Railjack/Abilities/")
        && Object.hasOwn(RAILJACK_BATTLE_MOD_TABLES, occ.rawReward)) {
        // For other sources, the pinned Wiki reward table identifies the enemy roll.
        const proof = RAILJACK_BATTLE_MOD_TABLES[occ.rawReward]!;
        return proof.filter(row => occ.sourceId === `data:enemymod/${row.enemy.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
            && occ.chance !== null && occ.triggerChance != null && sameChance(occ.chance, row.chance)
            && sameChance(occ.triggerChance, row.trigger) && occ.parsed.quantity === row.quantity).length === 1 ? "current" : "unknown";
    }
    if (occ.section === "Sorties" && occ.sourceId === "data:sortie") return "rotating";
    if (occ.section === "Transient") {
        if (occ.availability === "rotating" && Object.hasOwn(TEMPORAL_REWARD_POOLS, occ.sourceId)
            && occ.prerequisiteIds?.includes(PR.THE_HEX) && occ.prerequisiteIds.includes(PR.SYNDICATE_HEX_RANK5)) return "rotating";
        if (
            (occ.sourceId === "data:transient/kuva-siphon" || occ.sourceId === "data:transient/kuva-flood")
            && occ.canonicalId === "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmniA"
        ) {
            return "rotating";
        }
        if (
            occ.sourceId === "data:transient/duviri-murmur-invasion-rewards"
            || occ.sourceId === "data:transient/duviri-murmur-invasion-rewards-steel-path"
        ) {
            return "current";
        }
        if (
            occ.sourceId === "data:transient/the-icebind-frozen-chests"
            || occ.sourceId === "data:transient/the-icebind-crested-frozen-chests"
        ) {
            return occ.stage === "First completion" ? "unknown" : "rotating";
        }
    }
    const avatarSections = occ.section === "ModByAvatar" || occ.section === "SigilByAvatar"
        || occ.section === "ResourceByAvatar" || occ.section === "BlueprintByAvatar";
    const sourceKind = avatarSections
        ? "enemy"
        : occ.section === "Keys" || occ.section.endsWith("Bounties") || occ.section === "Transient"
            || (occ.section === "Missions" && occ.isEvent)
            ? "mission"
            : null;
    if (!sourceKind || !occ.canonicalId) return undefined;

    const effectiveSourceId = occ.section === "SigilByAvatar" ? sigilEnemySourceId(occ.sourceId) : occ.sourceId;

    const availability = classifyRouteAvailability({
        id: occ.occurrenceId,
        sourceId: effectiveSourceId,
        sourceKind,
        rewardItemId: occ.canonicalId,
        rewardAlias: {
            value: occ.rawReward,
            scope: "exact-source",
            sourceDataset: PUBLISHED_DROP_EVIDENCE.dataset,
            rationale: occ.resolutionNote,
            evidence: PUBLISHED_DROP_EVIDENCE,
        },
        availability: "unknown",
        context: {
            isEvent: occ.isEvent,
            gameMode: occ.gameMode,
            ...(occ.section === "Missions" ? { nodeId: occ.sourceId } : {}),
        },
        quantityMin: occ.parsed.quantity,
        quantityMax: occ.parsed.quantityMax ?? occ.parsed.quantity,
        chance: { kind: "unknown", reason: "Availability is independent of the payout odds." },
        inputs: [],
        inputDisposition: "none",
        costs: [],
        costsDisposition: "none",
        prerequisites: [],
        prerequisitesDisposition: "unknown",
        evidence: [PUBLISHED_DROP_EVIDENCE],
    });
    if (availability === "unknown" && (occ.section === "Transient" || occ.section.endsWith("Bounties"))) {
        const isKnownUnverifiedTransient =
            occ.section === "Transient"
            && (occ.sourceId === "data:transient/duviri-circuit"
                || occ.sourceId.startsWith("data:transient/the-descendia-infernum-")
                || occ.sourceId === "data:transient/the-descendia-uncommon-rewards-steel-path");
        if (!isKnownUnverifiedTransient) return undefined;
    }
    return availability === "permanent"
        ? "current"
        : availability === "unknown"
            ? "unknown"
            : availability === "retired"
                ? "retired"
                : "rotating";
}

function isLuaFormaSlot(occ: IndependentOpportunityOccurrence): boolean {
    return occ.dataset === "official_drop_tables" && occ.section === "ResourceByAvatar" && occ.rawSection === "Resource Drops by Source"
        && occ.sourceId === RARE_OROKIN_CONTAINER && occ.canonicalId === FORMA && occ.rawReward === "Forma"
        && occ.rowIndex === 43125 && occ.poolKey === JSON.stringify(["ResourceByAvatar", RARE_OROKIN_CONTAINER, null, false, null, null, null, "table:43125"])
        && occ.chance === .5 && occ.triggerChance === .25 && occ.parsed.quantity === 1;
}

function matchesLuaFormaSlot(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return isLuaFormaSlot(occ) && route.sourceId === LUA_FORMA_SOURCE && route.sourceKind === "other"
        && route.context.locationLabel === "Lua Music Puzzle" && route.context.variant === "Puzzle reward container"
        && matchesObservedGates([PR.SECOND_DREAM], route)
        && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.dataset === "Official Forma container resource drops" && e.sourceUrl === "https://www.warframe.com/droptables"
            && e.field === "25% resource roll, 50% Forma selection" && (e.recordKey === OFFICIAL_EVENT_SNAPSHOT
                || e.recordKey === "310e86fd629fb7341f4ad46e17326dba2486fe3f6113da0b9d7d3b6b416c54a3"))
        && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.sourceUrl === "https://wiki.warframe.com/w/Orokin_Moon" && e.field === "Music puzzle reward container");
}

function sameChance(left: number, right: number): boolean {
    return Math.abs(left - right) <= 8 * Number.EPSILON;
}

function readPublishedNitainEnemySlot(occ: IndependentOpportunityOccurrence) {
    if (occ.dataset !== "official_drop_tables" || occ.section !== "ResourceByAvatar" || occ.rawSection !== "Resource Drops by Source"
        || occ.isEvent || occ.duplicateOfOccurrenceId || occ.canonicalId !== "items:/Lotus/Types/Items/MiscItems/Alertium"
        || occ.rawReward !== "Nitain Extract" || occ.chance === null || !sameChance(occ.chance, .0258) || occ.triggerChance !== .05
        || occ.parsed.quantity !== 1 || (occ.parsed.quantityMax ?? 1) !== 1) return undefined;
    const source = NITAIN_ENEMIES[occ.sourceId];
    return source?.row === occ.rowIndex ? source : undefined;
}

function foldDisplay(value: string | undefined): string {
    return value?.trim().replace(/\s+/g, " ").toLowerCase() ?? "";
}

function matchesCircuit(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const { difficulty, gameMode, rotation, stageLabel, tableId, locationLabel, variant } = route.context;
    if (route.sourceKind !== "circuit" || !/^Week [1-9]\d*$/.test(occ.rotation ?? "") || occ.rotation !== rotation
        || !route.prerequisites.some(gate => gate.kind === "quest" && gate.id === "quest_the_duviri_paradox")) return false;
    if (occ.section === "CircuitSteelPathIncarnons") {
        return occ.sourceId === STEEL_CIRCUIT && route.sourceId === STEEL_CIRCUIT
            && occ.gameMode === "The Circuit (Steel Path)" && gameMode === "The Circuit" && difficulty === "Steel Path"
            && occ.stage === "Tier 5 or Tier 10" && (stageLabel === "Selected reward at tier 5 or 10" || stageLabel === occ.stage)
            && route.prerequisites.some(gate => gate.kind === "quest" && gate.id === "quest_angels_of_the_zariman")
            && route.prerequisites.some(gate => gate.kind === "steel-path" && gate.id === "activity_circuit_steel_path");
    }
    if (occ.sourceId !== NORMAL_CIRCUIT || occ.gameMode !== "The Circuit" || (gameMode !== undefined && gameMode !== "The Circuit")) return false;
    switch (route.sourceId) {
        case NORMAL_AUGMENT: {
            const choice = /^Select (.+) in the weekly reward selection\.$/.exec(variant ?? "")?.[1];
            return difficulty === "Normal" && occ.stage === "Tier 7" && stageLabel === occ.stage
                && tableId === `circuit/normal/augment-week-${rotation!.slice(5)}` && !!choice
                && occ.poolKey === JSON.stringify([occ.section, rotation, choice]);
        }
        case NORMAL_BLUEPRINT:
            return difficulty === "Normal" && occ.stage === "Tier 10"
                && (stageLabel === "Tier 10" || (stageLabel === undefined && locationLabel === "The Circuit (Normal), Tier 10"));
        case NORMAL_CIRCUIT:
            return (difficulty === undefined || difficulty === "Normal") && gameMode === "The Circuit"
                && (occ.stage === "Tier 2" || occ.stage === "Tier 5" || occ.stage === "Tier 8") && stageLabel === occ.stage;
        default:
            return false;
    }
}

const VENDOR_HOMES: Readonly<Record<string, string>> = {
    "data:vendor/deimos/father": SY.ENTRATI, "data:vendor/deimos/daughter": SY.ENTRATI,
    "data:vendor/deimos/son": SY.ENTRATI, "data:vendor/deimos/otak": SY.ENTRATI,
    "data:vendor/cetus/hai-luk": SY.OSTRON, "data:vendor/cetus/suumbaat": SY.OSTRON,
    "data:vendor/cetus/teasonai": SY.OSTRON, "data:vendor/cetus/hok": SY.OSTRON,
    "data:vendor/fortuna/business": SY.SOLARIS_UNITED, "data:vendor/fortuna/smokefinger": SY.SOLARIS_UNITED,
    "data:vendor/fortuna/ticker": SY.SOLARIS_UNITED, "data:vendor/sanctum/cavia": SY.CAVIA,
    "data:vendor/zariman/cavalero": SY.THE_HOLDFASTS, "data:vendor/zariman/hombask": SY.THE_HOLDFASTS,
    "data:vendor/hollvania/the-hex": SY.THE_HEX,
};
const SYNDICATE_IDS_BY_SLUG: Readonly<Record<string, string>> = {
    "the-hex": SY.THE_HEX, "the-holdfasts": SY.THE_HOLDFASTS, "the-perrin-sequence": SY.THE_PERRIN_SEQUENCE, "the-quills": SY.THE_QUILLS,
};
const knownSyndicates = new Set<string>(Object.values(SY));

function matchesSyndicateRank(occ: IndependentOpportunityOccurrence, targetId: string, rank: number, route: AcquisitionRoute): boolean {
    const source = targetId === occ.sourceId ? passBOpportunitySourceKey(occ) : sourceAlias(targetId);
    const slug = source.startsWith(SYNDICATE_PREFIX) ? source.slice(SYNDICATE_PREFIX.length) : "";
    const listingGate = occ.wikiVendorOffer?.gate;
    const id = targetId === occ.sourceId && listingGate?.kind === "syndicate-rank" && listingGate.minimum === rank
        ? listingGate.id
        : VENDOR_HOMES[source] ?? SYNDICATE_IDS_BY_SLUG[slug] ?? `syndicate_${slug.replaceAll("-", "_")}`;
    if (!knownSyndicates.has(id)) return false;
    const milestone = `${id === SY.THE_HEX ? "syndicate_hex" : id}_rank${rank}`;
    return route.prerequisites.some(gate => gate.kind === "syndicate-rank"
        && (gate.id === id && gate.minimum === rank || gate.id === milestone && (gate.minimum == null || gate.minimum === rank)));
}

/** Parse the explicitly named storefront embedded in a syndicate table or location. */
function vendorNameFromStage(stage: string): string {
    return foldDisplay(/^[^()]+ \(([^()]+)\)(?:, [^,]+)?$/.exec(stage)?.[1]);
}

function namesSubVendor(tokens: readonly string[], value: string): boolean {
    const name = foldDisplay(value);
    return tokens.includes(name) || tokens.some(token => token.replaceAll(" ", "-") === name);
}

function matchesSubVendorCrossStorefront(occ: IndependentOpportunityOccurrence, source: string, route: AcquisitionRoute): boolean {
    if (route.sourceKind !== "vendor" || occ.chanceSemantics !== "vendor_offer") return false;
    const shipped = passBShippedRouteSourceKey(route);
    const sub = SUB_VENDOR_TO_PARENT_SYNDICATE[source];
    if (sub?.parentSourceId === shipped) {
        const { tableId, locationLabel, variant, vendorId } = route.context;
        if (vendorId && vendorId !== source && vendorId !== route.sourceId) return false;
        const parts = tableId?.startsWith("syndicates/") ? tableId.split("/").slice(2) : [];
        const names = parts.flatMap(part => [part, vendorNameFromStage(part)]);
        const namedLocation = locationLabel?.split(", ", 1)[0];
        if (namedLocation) names.push(namedLocation);
        if (variant) names.push(variant);
        // A conflicting explicit NPC is not a synonym; a bare faction label proves neither.
        const siblings = Object.values(SUB_VENDOR_TO_PARENT_SYNDICATE).filter(v => v.parentSourceId === shipped);
        const storefronts = siblings.filter(v => names.some(name => namesSubVendor(v.tokens, name)));
        return storefronts.length === 0 ? vendorId === source : storefronts.length === 1 && storefronts[0] === sub;
    }
    const reverse = SUB_VENDOR_TO_PARENT_SYNDICATE[shipped];
    if (reverse?.parentSourceId !== source) return false;
    const stageOwner = occ.stage ? vendorNameFromStage(occ.stage) : "";
    if (occ.vendorSubId) {
        if (namesSubVendor(reverse.tokens, occ.vendorSubId)) return !stageOwner || namesSubVendor(reverse.tokens, stageOwner);
        // The companion type belongs to this mod's name, not another NPC.
        return occ.section === "WfcdSyndicates" && namesSubVendor(reverse.tokens, stageOwner)
            && occ.canonicalId?.startsWith("mods:") === true && wfcdCompanionRewardLabel(occ.rawReward) !== undefined
            && matchesWfcdStorefront(occ, route);
    }
    return occ.section === "WfcdSyndicates" && namesSubVendor(reverse.tokens, stageOwner);
}

function sigilEnemySourceId(sourceId: string): string {
    return sourceId.replace(/^data:sigilbyavatar\//, "data:enemydrop/");
}

function matchesSigilAvatarCrossSource(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    if (occ.dataset !== "official_drop_tables" || occ.section !== "SigilByAvatar" || !occ.sourceLabel
        || !occ.sourceId.startsWith("data:sigilbyavatar/") || route.sourceKind !== "enemy") return false;
    const slug = occ.sourceId.slice("data:sigilbyavatar/".length);
    const suffixMatch = route.sourceId === `data:resourcebyavatar/${slug}` || route.sourceId === `data:enemymod/${slug}`
        || route.sourceId === `data:enemydrop/${slug}` || route.sourceId === `data:enemy/${slug}`
        || route.sourceId === `data:additionalitembyavatar/${slug}` || (slug === "profit-taker" && route.sourceId === "data:heist/profit-taker");
    return suffixMatch && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
        && e.dataset === "Digital Extremes published drop tables (SigilByAvatar)"
        && e.locator === `Sigil Drops by Source#${occ.sourceLabel}[${occ.slotIndex}]`);
}

const PAYMENT_ALIASES: Readonly<Record<string, string>> = {
    "currency:standing/holdfasts": "currency:standing/the-holdfasts",
    "currency:standing/kahl-s-garrison": "items:/Lotus/Types/Items/MiscItems/KahlCreds",
    "currency:standing/kahls-garrison": "items:/Lotus/Types/Items/MiscItems/KahlCreds",
};

function paymentKey(id: string | null, amount: number | null): string {
    return JSON.stringify([id == null ? null : PAYMENT_ALIASES[id] ?? id, amount]);
}

function matchesPayments(costs: readonly OccurrenceCost[], route: AcquisitionRoute): boolean {
    if (costs.length !== route.costs.length + route.inputs.length) return false;
    if (!costs.length) return true;
    if (costs.some(cost => !cost.consumed || cost.currencyOrItemId == null || cost.amount == null)) return false;
    const expected = costs.map(cost => paymentKey(cost.currencyOrItemId, cost.amount)).sort();
    const shipped = route.costs.map(cost => paymentKey(cost.currencyId, cost.amount));
    for (const input of route.inputs) shipped.push(paymentKey(input.itemId, input.count));
    shipped.sort();
    return expected.every((key, i) => key === shipped[i]);
}

/** Undefined is a different source family; false never falls back to a node completion reward. */
export function matchesRegionalMissionPickup(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean | undefined {
    const scope = occ.regionalMissionEvidence;
    const { chance, context } = route;
    if (!scope) return context.stageLabel === REGIONAL_MISSION_PICKUP_STAGE || (route.sourceId === MERROW_NODE_ID
        && context.stageLabel === MERROW_STAGE_LABEL && route.evidence.some(ev => ev.dataset === "Warframe Wiki: Region Resource"))
        ? false : undefined;
    const entry = scope.itemEntry;
    if (entry && (route.sourceId !== MERROW_NODE_ID || route.repeatability !== "repeatable"
        || route.inputs.length !== 1 || route.inputs[0]?.itemId !== entry.itemId || route.inputs[0]?.count !== entry.consumedOnCompletion
        || route.costs.length !== 0 || !route.prerequisites.some(gate => gate.kind === "item-balance" && gate.id === entry.itemId
            && gate.minimum === entry.minimumHeld) || !matchesPinnedOccurrenceSources(occ, route))) return false;
    return occ.section === "RegionalMissionPickups" && route.sourceId === occ.sourceId && route.sourceKind === "mission"
        && context.nodeId === occ.sourceId && context.locationLabel === scope.locationLabel && context.gameMode === occ.gameMode
        && context.stageLabel === (entry ? MERROW_STAGE_LABEL : REGIONAL_MISSION_PICKUP_STAGE) && !context.isEvent && !context.rotation && !context.difficulty
        && route.prerequisitesDisposition === (entry ? "known" : "partially-known")
        && route.prerequisites.length === scope.prerequisiteIds.length + Number(Boolean(entry))
        && scope.prerequisiteIds.every(id => {
            const expected = sourcePrerequisiteGate(id);
            return route.prerequisites.some(gate => gate.id === id && gate.kind === expected.kind && gate.minimum === expected.minimum);
        })
        && occ.chanceSemantics === "table_slot" && occ.chance !== null && occ.triggerChance == null && occ.effectiveChance === null
        && chance.kind === "conditional" && chance.semantics === "table-slot" && chance.trigger.kind === "unknown"
        && sameChance(chance.value, occ.chance)
        && [scope.selection, scope.membership, scope.access].every(ref => route.evidence.some(ev =>
            ev.source === "warframe-wiki" && ev.confidence === "verified" && ev.sourceUrl === ref.permanentUrl
            && ev.sourceRevision === `revid:${ref.revision}` && ev.locator === ref.locator && ev.recordKey === ref.sha256
            && ev.field === ref.excerpt));
}

function seasonalExportListing(occ: IndependentOpportunityOccurrence) {
    return occ.dataset === "public_export_market" && occ.section === "MarketPlatinum" && occ.sourceId === "data:market/platinum"
        && occ.costs?.length === 1 && occ.costs[0]?.currencyOrItemId === "currency:platinum" && occ.costs[0].consumed
        ? seasonalMarket.entries.find(entry => entry.kind === "seasonal" && entry.itemId === occ.canonicalId
            && entry.itemId === `items:${occ.rawReward}` && entry.individualPrice === occ.costs![0]!.amount) : undefined;
}

function seasonalWikiMarketListing(occ: IndependentOpportunityOccurrence) {
    return occ.dataset === "syndicate_vendor_catalog" && occ.section === "SyndicateVendorOfferings"
        && occ.sourceId === "data:market/platinum" && occ.rawSection === "Module:Vendors/data#Market"
        && occ.parsed.quantity === 1 && occ.costs?.length === 1 && occ.costs[0]?.consumed && occ.costs[0].currencyOrItemId === "currency:platinum"
        ? seasonalMarket.entries.find(entry => entry.kind === "seasonal" && entry.itemId === occ.canonicalId && entry.name === occ.rawReward
            && entry.individualPrice === occ.costs![0]!.amount) : undefined;
}

function isHistoricalMacheteMarket(occ: IndependentOpportunityOccurrence): boolean {
    if (occ.dataset !== "public_export_market" || `items:${occ.rawReward}` !== occ.canonicalId || occ.costs?.length !== 1) return false;
    const cost = occ.costs[0]!;
    return cost.consumed && (occ.canonicalId === MACHETE && occ.sourceId === "data:market/platinum" && occ.section === "MarketPlatinum"
        && occ.rawSection.startsWith("ExportWeapons.json#") && cost.currencyOrItemId === "currency:platinum" && cost.amount === 90
        || occ.canonicalId === MACHETE_BLUEPRINT && occ.sourceId === "data:market/credits" && occ.section === "MarketCredits"
        && occ.rawSection.startsWith("ExportRecipes.json#") && cost.currencyOrItemId === "currency:credits" && cost.amount === 25000);
}

function isGravimagFirstCompletion(occ: IndependentOpportunityOccurrence): boolean {
    return occ.dataset === "official_drop_tables" && occ.section === "SolarisBounties" && occ.sourceId === "data:bounty/solaris/first-completion"
        && occ.canonicalId === PROFIT_TAKER_FIRST_COMPLETION.rewardItemId && occ.stage === "Final Stage" && occ.chance === 1;
}

function matchingExportCompletion(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const node = occ.sourceId === "SolNode51" && occ.gameMode === "MT_ASSASSINATION" ? HADES_NODE
        : occ.gameMode === "MT_TAU_WAR" ? PERITA_COUNTED_NODES[occ.sourceId] : undefined;
    return node !== undefined && occ.dataset === "public_export_regions" && occ.section === "RegionMissionRewards"
        && occ.rawSection === "ExportRegions.json#missionReward.countedItems" && route.sourceId === node && route.sourceKind === "mission"
        && route.context.nodeId === node && route.context.gameMode === (node === HADES_NODE ? "Assassination" : "The Perita Rebellion")
        && route.context.rotation === (node === HADES_NODE ? undefined : "B")
        && route.evidence.some(e => e.source === "public-export" && e.confidence === "verified" && e.recordKey === occ.sourceId
            && e.recordPath === occ.rawReward && e.locator === `ExportRegions.json#${occ.sourceId}.missionReward.countedItems[0]`);
}

function isPublishedEternaSlot(occ: IndependentOpportunityOccurrence): boolean {
    return occ.dataset === "official_drop_tables" && occ.section === "Relics" && occ.sourceId === ETERNA
        && occ.refinement === "intact" && occ.chance === .095 && occ.chanceSemantics === "table_slot"
        && /^(?:Fass|Jahu|Khra|Lohk|Netra|Ris|Vome|Xata)$/.test(occ.rawReward);
}

function matchesEternaScope(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return isPublishedEternaSlot(occ) && route.sourceId === ETERNA && route.sourceKind === "relic"
        && route.context.refinement === "unrefinable" && route.context.baseRelicId === ETERNA_ITEM_ID
        && route.prerequisites.some(gate => gate.kind === "other" && gate.id === "activity/void-fissure")
        && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.dataset === eternaEvidence.dataset && e.sourceUrl === eternaEvidence.sourceUrl && e.field === eternaEvidence.field);
}

function matchesChance(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute, publishedChance: number | null): boolean {
    const { chance } = route;
    if (isPublishedEternaSlot(occ)) return chance.kind === "known" && chance.semantics === "table-slot" && chance.value === 1 / 8;
    if (isGravimagFirstCompletion(occ)) return chance.kind === "known" && chance.semantics === "guaranteed" && chance.value === 1;
    // Battle pay is guaranteed only after completing the required missions for the listed side.
    if (occ.section === "InvasionBattlePay" && matchesInvasionBattlePay(occ, route)) return publishedChance === null && chance.kind === "known"
        && chance.semantics === "guaranteed" && chance.value === 1;
    if (occ.chanceSemantics === "deterministic" && publishedChance === 1 && matchingExportCompletion(occ, route)) return chance.kind === "known" && chance.value === 1
        && (chance.semantics === "guaranteed" || chance.semantics === "table-slot");
    if (occ.sourceId === VOID_SURPLUS_DE_TABLE && occ.section === "AdditionalItemByAvatar" && occ.triggerChance === 1) {
        return publishedChance !== null && chance.kind === "known" && chance.semantics === "table-slot" && sameChance(publishedChance, chance.value);
    }
    if (occ.sourceId === VOID_SURPLUS_PACK && occ.section === "BoosterPacks" && occ.canonicalId === VOID_SURPLUS_SIGNA) {
        return publishedChance === .05 && chance.kind === "conditional" && chance.value === publishedChance
            && chance.semantics === "independent-roll" && chance.trigger.kind === "known"
            && chance.trigger.semantics === "guaranteed" && chance.trigger.value === 1
            && route.context.variant === "Additional reward alongside the table roll. One per account. Base chance increases by 4 percentage points per opened Void Surplus.";
    }
    if (occ.triggerChance != null) {
        if (occ.dataset === "official_drop_tables" && occ.triggerChance === 1 && publishedChance === 1
            && occ.chanceSemantics === "enemy_trigger_x_conditional_slot" && chance.kind === "known" && chance.semantics === "guaranteed"
            && chance.value === 1 && route.evidence.some(e => e.source === "official" && e.confidence === "verified")) return true;
        if (
            occ.section === "SigilByAvatar"
            && occ.triggerChance === 1
            && publishedChance != null
            && occ.chanceSemantics === "enemy_trigger_x_conditional_slot"
            && matchesSigilAvatarCrossSource(occ, route)
            && chance.kind === "known"
            && chance.semantics === "table-slot"
        ) {
            return sameChance(publishedChance, chance.value);
        }
        return occ.chanceSemantics === "enemy_trigger_x_conditional_slot" && chance.kind === "conditional" && chance.semantics === "table-slot"
            && chance.trigger.kind === "known" && chance.trigger.semantics === "independent-roll" && publishedChance != null
            && sameChance(publishedChance, chance.value) && sameChance(occ.triggerChance, chance.trigger.value);
    }
    if (occ.dataset === "official_drop_tables" && occ.section === "Transient" && publishedChance === 1
        && occ.sourceId === "data:transient/the-descendia-steel-essence-rewards-steel-path" && chance.kind === "known"
        && chance.semantics === "guaranteed" && chance.value === 1) return true;
    switch (occ.chanceSemantics) {
        case "vendor_offer": case "market_offer": case "deterministic":
            return chance.kind === "known" && chance.semantics === "guaranteed" && chance.value === 1
                && (publishedChance == null || publishedChance === 1);
        default:
            return publishedChance == null ? chance.kind === "unknown"
                : chance.kind === "known" && sameChance(publishedChance, chance.value)
                    && chance.semantics === (occ.chanceSemantics === "independent_roll" ? "independent-roll" : "table-slot");
    }
}

function matchesPinnedOccurrenceSources(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return !!occ.primarySources?.length && occ.primarySources.every(ref => !!ref.sha256 && route.evidence.some(ev =>
        ev.source === "warframe-wiki" && ev.confidence === "verified" && ev.sourceUrl === ref.url
        && ev.sourceRevision === `revid:${ref.revision}` && ev.locator === ref.locator && ev.recordKey === ref.sha256
        && (ref.excerpt === undefined || ev.field === ref.excerpt)));
}

function pinnedArticleExcerpt(occ: IndependentOpportunityOccurrence, locator: string, article: string): string | undefined {
    return occ.primarySources?.find(ref => ref.locator === locator && !!ref.sha256
        && ref.url === `https://wiki.warframe.com/w/${article}?oldid=${ref.revision}`)?.excerpt;
}

function matchesOtakArcaneOffer(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const label = "Arcane Steadfast";
    const vendor = "Unearth Citrine";
    if (occ.section !== "OtakDocumentedOffers" || occ.sourceId !== OTAK_CITRINE || route.sourceId !== OTAK_CITRINE
        || occ.canonicalId !== "mods:/Lotus/Upgrades/CosmeticEnhancers/Utility/NoCostCastChanceOnCast"
        || occ.rawReward !== label || route.rewardAlias.value !== label || route.context.variant !== vendor
        || route.context.tableId !== wikiVendorTableId(vendor, 13) || !hasWikiVendorListingEvidence(route.evidence, vendor, 13, WIKI_VENDOR_SNAPSHOT)) return false;
    const quote = pinnedArticleExcerpt(occ, "Arcane Steadfast#Effect", "Arcane_Steadfast");
    const amount = /^\{\{Acquisition\|\*Arcane Steadfast can be obtained from \[\[Mirror Defense\]\] as a \[\[Rotation\]\] C reward\. Alternatively it can be purchased from \[\[Otak\]\] for (\d+) \{\{Resource\|Belric Crystal Fragment\}\} and \{\{Resource\|Rania Crystal Fragment\}\} each,/.exec(quote ?? "")?.[1];
    const price = Number(amount);
    const costs = occ.costs;
    if (!amount || costs?.length !== 2 || !["Blue", "Red"].every(color => costs.some(cost => cost.consumed
        && cost.currencyOrItemId === `items:/Lotus/Types/Items/MiscItems/LastWishItems/${color}Crystal` && cost.amount === price))) return false;
    const locator = wikiVendorListingLocator(vendor, 13);
    return route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified" && e.locator === locator
        && e.sourceUrl === `https://wiki.warframe.com/w/Module:Vendors/data?oldid=${WIKI_VENDOR_SNAPSHOT}` && e.sourceRevision === `revid:${WIKI_VENDOR_SNAPSHOT}`
        && e.field === `${label} (Arcane), quantity 1; ${amount} Rania Crystal Fragment + ${amount} Belric Crystal Fragment`);
}

function matchesGrendelLocatorMission(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const source = passBOpportunitySourceKey(occ);
    const mission = GRENDEL_MISSIONS[source];
    if (occ.dataset !== "wiki_primary_mechanics" || !mission || route.sourceId !== source || route.sourceKind !== "mission"
        || route.context.locationLabel !== "Europa" || route.costs.length || route.inputs.length !== 1
        || route.inputDisposition !== "known" || occ.costs?.length || occ.entryFee) return false;
    const [name, part, recipePart, key, mode] = mission;
    const label = `Grendel ${part} Blueprint`;
    const locator = `Grendel ${part} Locator`;
    const stage = `Requires ${locator} or a squad host with one`;
    if (occ.canonicalId !== `items:/Lotus/Types/Recipes/WarframeRecipes/Grendel${recipePart}Blueprint` || occ.sourceLabel !== name
        || occ.rawReward !== label || route.rewardAlias.value !== label || occ.stage !== stage || route.context.stageLabel !== stage
        || route.context.gameMode !== mode || route.inputs[0]?.itemId !== `items:/Lotus/Types/Keys/GrendelKey${key}` || route.inputs[0].count !== 1) return false;
    const quote = pinnedArticleExcerpt(occ, "Grendel/Main#Acquisition", "Grendel/Main");
    if (!quote?.startsWith(`*The {{Resource|${locator}}} unlocks the '''[[${name}]]''',\nEach mission is guaranteed to award the associated Grendel component blueprint if successfully completed`)
        || !quote.includes("only the player who selects the mission requires a Locator, while all squad members receive the component reward upon completion.")) return false;
    return matchesPinnedOccurrenceSources(occ, route) || route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
        && e.dataset === "Grendel locator missions" && e.sourceUrl === "https://wiki.warframe.com/w/Grendel"
        && e.recordKey === part && e.field === "Locator purchase and guaranteed mission reward");
}

function matchesArchivedCorpusCipher(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    if (occ.dataset !== "wiki_primary_mechanics" || occ.section !== "ArchivedOperationPayouts" || occ.sourceId !== ARID_FEAR
        || occ.rawReward !== "Corpus Cipher" || occ.isEvent !== true || occ.availability !== "retired"
        || route.sourceId !== ARID_FEAR || route.sourceKind !== "event" || route.availability !== "retired"
        || route.context.isEvent === false || route.rewardAlias.value !== occ.rawReward) return false;
    const quote = pinnedArticleExcerpt(occ, "Corpus Void Key#Acquisition", "Corpus_Void_Key");
    return quote?.includes("It used a [[Corpus Cipher]] and [[Corpus Datamass]], both components that could only be gained from [[Alerts]] during the event.\nNeither the Key, nor its blueprint or components were removed from the player's inventory after Operation: Arid Fear ended.") === true
        && (matchesPinnedOccurrenceSources(occ, route) || route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.dataset === "Warframe Wiki: Corpus Cipher" && e.sourceUrl === "https://wiki.warframe.com/w/Operation:_Arid_Fear"
            && e.recordPath === CORPUS_CIPHER.slice("items:".length) && e.field === "Reviewed exact acquisition source on Operation:_Arid_Fear"));
}

function matchesObservedGates(ids: readonly string[], route: AcquisitionRoute): boolean {
    return ids.every(id => {
        const gate = sourcePrerequisiteGate(id);
        return route.prerequisites.some(p => p.id === gate.id && p.kind === gate.kind && (p.minimum ?? undefined) === gate.minimum);
    });
}

function matchesSentinelParent(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const parent = occ.acquisitionParentId;
    if (occ.section !== "SentinelDefaultWeapons" || !parent?.startsWith("items:/Lotus/Types/Sentinels/SentinelPowersuits/")) return false;
    const path = parent.slice("items:".length);
    return route.sourceId === SENTINEL_SOURCE && route.sourceKind === "other" && route.inputDisposition === "none"
        && route.prerequisitesDisposition === "known" && route.prerequisites.length === 1
        && route.prerequisites[0]?.kind === "item-balance" && route.prerequisites[0].id === parent && route.prerequisites[0].minimum === 1
        && route.evidence.some(ev => ev.source === "public-export" && ev.confidence === "verified" && ev.recordPath === path
            && ev.locator === `ExportSentinels.json#${path}.defaultWeapon` && ev.field === `defaultWeapon: ${occ.canonicalId?.slice("items:".length)}`);
}

function matchesTemporalPool(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const header = TEMPORAL_REWARD_POOLS[occ.sourceId];
    return !!header && occ.dataset === "official_drop_tables" && occ.section === "Transient"
        && route.sourceId === occ.sourceId && route.sourceKind === "mission" && route.context.tableId === `transientRewards/${header}/flat`
        && route.context.availabilityWindow === TEMPORAL_WEEKLY_WINDOW && route.repeatability === "weekly"
        && route.context.stageLabel === occ.stage && route.context.rotation === occ.rotation && route.context.refinement === occ.refinement
        && route.context.gameMode === occ.gameMode && route.context.difficulty === undefined
        && route.prerequisites.length === 2 && matchesObservedGates([PR.THE_HEX, PR.SYNDICATE_HEX_RANK5], route)
        && matchesPinnedOccurrenceSources(occ, route) && matchesPrintedPayoutEvidence(occ, route);
}

function matchesPrintedPayoutEvidence(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return occ.publishedRows?.some(ref => route.evidence.some(ev => ev.source === "official" && ev.confidence === "verified"
        && ev.sourceUrl === "https://www.warframe.com/droptables" && ev.locator === ref.locator && ev.field === ref.excerpt)) === true;
}

export function publishedResourceRollVariant({ count, slotChance }: NonNullable<IndependentOpportunityOccurrence["publishedResourceRolls"]>): string {
    return `${count} resource rolls · ${Number((100 * slotChance).toFixed(8))}% chance for this slot per roll`;
}

export function thumperEncounterStage(name: string): string {
    return name.startsWith("Narmer ") ? `Defeat ${name} in a Narmer Bounty` : `Defeat ${name} during daytime`;
}

function matchesThumperRoll(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const name = occ.sourceLabel;
    const faction = getThumperResourceFaction(occ.sourceId);
    if (!name || !faction) return false;
    const narmer = faction === "narmer";
    const window = narmer ? undefined : CETUS_DAYLIGHT_WINDOW;
    const gates = narmer ? [PR.HUB_CETUS, PR.NEW_WAR] : [PR.HUB_CETUS];
    return occ.dataset === "official_drop_tables" && occ.section === "ResourceByAvatar" && !!occ.publishedResourceRolls
        && route.sourceId === occ.sourceId && route.sourceKind === "enemy" && route.context.enemyId === occ.sourceId
        && route.context.locationLabel === "Plains of Eidolon" && route.context.stageLabel === thumperEncounterStage(name)
        && occ.availability === (narmer ? "current" : "rotating") && occ.availabilityWindow === window && route.context.availabilityWindow === window
        && route.prerequisites.length === gates.length && matchesObservedGates(gates, route)
        && route.context.variant === publishedResourceRollVariant(occ.publishedResourceRolls)
        && occ.publishedRows?.length === 1 && route.context.tableId === occ.publishedRows[0]!.locator
        && matchesPrintedPayoutEvidence(occ, route) && matchesPinnedOccurrenceSources(occ, route);
}

function matchesFornaxBounty(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    if (occ.dataset !== "official_drop_tables" || route.context.bountyTier !== occ.sourceLabel
        || !occ.publishedRows?.some(row => row.locator === route.context.tableId) || !matchesPrintedPayoutEvidence(occ, route)) return false;
    if (occ.availabilityWindow?.startsWith(TAU_FORNAX_TUTORIAL_WINDOW)) {
        return route.sourceId === TAU_QUEST_SOURCE && route.sourceKind === "quest" && route.repeatability === "one-time"
            && route.context.availabilityWindow === occ.availabilityWindow && !route.prerequisites.some(p => p.id === PR.TAU_QUEST)
            && matchesPinnedOccurrenceSources(occ, route);
    }
    return route.sourceId === occ.sourceId && route.sourceKind === "mission" && route.repeatability !== "one-time"
        && !route.context.availabilityWindow?.startsWith(TAU_FORNAX_TUTORIAL_WINDOW) && matchesObservedGates([PR.TAU_QUEST], route);
}

function matchesVesperExtra(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return occ.dataset === "official_drop_tables" && occ.section === "MissionExtraRewards" && occ.gameMode === "Follie's Hunt"
        && route.sourceId === VESPER_EXTRA && route.sourceKind === "mission" && route.context.nodeId === "data:node/venus/vesper-relay"
        && route.context.difficulty === "Steel Path" && matchesObservedGates([PR.ACTIVITY_STEEL_PATH], route)
        && route.evidence.some(ev => ev.source === "warframe-wiki" && ev.confidence === "verified"
            && ev.locator === "Follie's Hunt#Rewards" && ev.field === "|-|Steel Path={{Rewards|Follie's Hunt Extra}}"
            && ev.sourceRevision?.startsWith("revid:") && !!ev.recordKey)
        && matchesPrintedPayoutEvidence(occ, route);
}

function matchesAvailability(occ: IndependentOpportunityOccurrence, availability: OpportunityAvailability, route: AcquisitionRoute): boolean {
    const scopedTicor = matchesScopedTicorPlate(occ, route);
    if (scopedTicor !== undefined) return scopedTicor && availability === occ.availability;
    if (occ.dataset === "official_drop_tables" && occ.section === "ModByAvatar") {
        const reviewed = matchesReviewedBossModPool(occ, route) ?? matchesReviewedRailjackBattleModPool(occ, route);
        if (reviewed !== undefined) return reviewed && availability === (route.availability === "available" ? "current" : "unknown");
    }
    if (isRailjackStorageContainerSlot(occ)) return availability === "current" && route.availability === "available";
    if (isReviewedSteelEssenceActivity(occ)) return availability === "current" && route.availability === "available";
    if (occ.section === "InvasionBattlePay" && matchesInvasionBattlePay(occ, route)) return availability === "rotating" && route.availability === "available";
    if (occ.section === "AmirFablesOffers" && matchesAmirFablesOffer(occ, route)) return availability === "current" && route.availability === "available";
    if (route.availability === "available" && occ.dataset === "wiki_primary_mechanics"
        && Object.hasOwn(PINNED_ACTIVITY_AVAILABILITY_SECTIONS, occ.section)
        && (availability === "current" || availability === "rotating") && availability === occ.availability
        && matchesObservedGates(occ.prerequisiteIds ?? [], route) && matchesPinnedOccurrenceSources(occ, route)) return true;
    if (isStanceFormaHonorsOffer(occ, route)) return availability === "current" && route.availability === "available";
    if (occ.wikiVendorOffer && route.availability === "available" && availability === "current"
        && matchesAcrithisArchiveListing(occ, route)) return true;
    if (occ.regionalMissionEvidence) return occ.regionalMissionEvidence.itemEntry
        ? availability === "current" && route.availability === "available"
        : availability === "unknown" && route.availability === "unknown";
    if (occ.section === "PrimeSyandanaAccess") {
        return availability === "conditional" && route.availability === "temporarily-unavailable"
            || availability === "current" && route.availability === "available";
    }
    if (Object.hasOwn(RECONCILED_WIKI_PAYOUT_KINDS, occ.section)) {
        if (availability === "unknown") return occ.availability === "unknown" && route.availability === "unknown";
        if (availability === "historical" || availability === "conditional") return availability === occ.availability && route.availability === "temporarily-unavailable"
            && (occ.section === "NaberusSeasonalOffers" || occ.section === "SeasonalMarketSyandanas" || occ.section === "SyandanaMarketBundles"
                || occ.section === "GalleonOfGhoulsInbox");
        return route.availability === "available" && (availability === "current" || availability === "rotating")
            && availability === (occ.availability ?? "current");
    }
    if (availability === "current" && matchesExportIndividualPlatinum(occ, route)) return true;
    if (availability === "current" && route.availability === "available" && occ.availability === "current"
        && (Object.hasOwn(SCOPED_WIKI_PAYOUTS, occ.section) && matchesScopedWikiPayout(occ, route)
            || matchesUranusExtra(occ, route) || matchesRopalolystExtra(occ, route) || matchesProfitTakerRepeat(occ, route))) return true;
    let shipped = classifyRouteAvailability(route);
    if (shipped === "unknown" && route.availability === "available" && matchesSigilAvatarCrossSource(occ, route)) {
        // The exact DE sigil row supplies the same enemy identity to the
        // availability classifier even when the route retains an older ID.
        shipped = classifyRouteAvailability({ ...route, sourceId: sigilEnemySourceId(occ.sourceId), evidence: [PUBLISHED_DROP_EVIDENCE, ...route.evidence] });
    }
    if (occ.section === "NightwaveCredOfferings" && availability === (occ.stage === EVERGREEN_OFFER ? "current" : "rotating")
        && route.availability === "available" && matchesNightwaveCredPayout(occ, route)) return true;
    if (occ.stage === EVERGREEN_OFFER && availability === "current" && route.sourceKind === "nightwave"
        && route.sourceId === NIGHTWAVE_SOURCE && route.availability === "available" && route.context.stageLabel === EVERGREEN_OFFER
        && hasNightwaveOfferingProof(occ, route)) return true;
    if (occ.dataset === "public_export_regions" && occ.section === "JunctionRewards" && availability === "current"
        && matchesJunctionReward(occ, route)) return true;
    if (availability === "current" && route.availability === "available" && matchesEternaScope(occ, route)) return true;
    if (availability === "current" && route.availability === "available"
        && (matchingExportCompletion(occ, route) || isGravimagFirstCompletion(occ))) return true;
    if (route.availability === "available" && availability === "current" && (matchesSentinelParent(occ, route)
        || (occ.section === "KinematicDateScenes" || occ.section === "SigmaRailjackArmaments" || occ.section === "FornaxResourcePickups"
            || occ.section === "SomachordVendorOffers" && occ.availability === "current") && matchesPinnedOccurrenceSources(occ, route)
        || occ.section === "RegionalQuestBossResourceSlots" && route.id.startsWith("route:quest-boss-regional-resource/"))) return true;
    if (route.availability === "available" && availability === occ.availability) {
        if ((occ.section === "FishingCatches" || occ.section === "ExtractorRegionPayouts" || occ.section === "LandscapeMiningPayouts"
            || occ.section === "CatulastAyaOffers")
            && matchesPinnedOccurrenceSources(occ, route)) return true;
        if (occ.section === "TauFornaxBounties" && (availability === "current" || availability === "conditional")) return true;
    }
    if (availability === "rotating" && route.availability === "available" && occ.canonicalId === OMNI_FORMA
        && (occ.sourceId === VOID_SURPLUS_PACK || occ.sourceId === VOID_SURPLUS_DE_TABLE) && matchesVoidSurplusContext(occ, route)) return true;
    if (occ.section === "NamedEquipmentOffers" && occ.sourceId === LYON) {
        return occ.availability === "current" && availability === "current" && route.availability === "available";
    }
    if (occ.dataset === "public_export_relics" && occ.section === "RelicManifests" && availability === "conditional"
        && shipped === "permanent" && route.availability === "available"
        && route.prerequisites.some(p => p.kind === "other" && p.id === "activity/void-fissure")) {
        // Vaulting changes how the relic is obtained, not the opening of the exact already-owned relic.
        return true;
    }
    if (occ.sourceId === ORPHIX_VENOM_KEY && availability === "retired" && shipped === "currently-inaccessible"
        && route.context.availabilityWindow === "Historical operation; ended") return true;
    if (occ.wikiVendorOffer?.stock?.availability === "currently-inaccessible"
        && availability === "historical" && shipped === "currently-inaccessible") return true;
    if (availability === "rotating" && occ.section === "AcrithisDailyScenes" && route.availability === "available"
        && matchesContext(occ, route)) return true;
    if (availability === "rotating" && isGrandmotherDailyOffer(occ) && route.availability === "available"
        && route.context.rotation === "Daily" && route.repeatability === "daily" && hasWikiVendorListingEvidence(route.evidence,
            "Grandmother", occ.wikiVendorOffer!.listingIndex, occ.wikiVendorOffer!.revision)) return true;
    switch (shipped) {
        case "permanent": return availability === "current";
        case "unknown": return availability === "unknown";
        case "retired": return availability === "retired" || availability === "historical";
        case "vaulted": return availability === "conditional";
        default: return availability === "rotating";
    }
}

export function getShippedMarketBundleTitle(route: AcquisitionRoute): string | undefined {
    const direct = getMarketBundleTitle(route);
    if (direct) return direct;
    if (route.sourceKind !== "market") return undefined;
    const variant = route.context.variant ?? "";
    if (route.sourceId === "data:market/tennogen-non-pc") {
        return /^Licensed non-PC · (.+) \(full bundle price\)$/.exec(variant)?.[1];
    }
    if (route.sourceId === "data:market/platinum") {
        return /^(.+?) \(full bundle price(?:;[^)]*)?\)$/.exec(variant)?.[1]
            ?? /^Bundle: (.+)$/.exec(variant)?.[1];
    }
    return undefined;
}

export function requiresRegionalBossCellEvidence(route: AcquisitionRoute): boolean {
    return route.id.startsWith(REGIONAL_BOSS_RESOURCE_ROUTE_PREFIX) && (route.id.endsWith("/regional")
        || route.context.variant === DIRECT_BOSS_CELL_SLOT || route.context.variant === REGIONAL_BOSS_CELL_SLOT);
}

export function matchesRegionalBossCellScope(
    occ: Pick<IndependentOpportunityOccurrence, "sourceId" | "slotIndex" | "regionalBossCellEvidence">,
    route: AcquisitionRoute,
): boolean {
    const scope = occ.regionalBossCellEvidence;
    if (!scope) return !requiresRegionalBossCellEvidence(route);
    if (occ.slotIndex !== 0 && occ.slotIndex !== 1 || (occ.slotIndex === 0) !== !!scope.selection
        || (occ.slotIndex === 0 && !scope.hasRegionalCell)) return false;
    const regionalSlot = occ.slotIndex === 0;
    const variant = scope.hasRegionalCell ? regionalSlot ? REGIONAL_BOSS_CELL_SLOT : DIRECT_BOSS_CELL_SLOT : undefined;
    const tableId = scope.hasRegionalCell ? bossResourceTableId(occ.sourceId) : undefined;
    return route.id.startsWith(REGIONAL_BOSS_RESOURCE_ROUTE_PREFIX) && route.id.endsWith("/regional") === regionalSlot
        && route.sourceId === occ.sourceId && route.context.enemyId === occ.sourceId && route.sourceKind === "enemy"
        && route.context.nodeId === scope.nodeId && route.context.locationLabel === scope.locationLabel
        && route.context.tableId === tableId && route.context.variant === variant && route.context.difficulty === undefined
        && route.context.stageLabel === "Regional resource drop" && route.prerequisitesDisposition === "partially-known"
        && route.prerequisites.length === scope.prerequisiteIds.length
        && scope.prerequisiteIds.every(id => route.prerequisites.some(gate => gate.kind === "node" && gate.id === id && gate.minimum == null));
}

/** The same exact node and slot must replay before a raw quote can certify the shipped payout. */
export function findRegionalBossCellPayout(route: AcquisitionRoute, proofs: readonly RegionalBossCellPayout[]): RegionalBossCellPayout | undefined {
    const { chance } = route;
    if (chance.kind !== "conditional" || chance.semantics !== "table-slot"
        || chance.trigger.kind !== "known" || chance.trigger.semantics !== "independent-roll") return undefined;
    const trigger = chance.trigger.value;
    return proofs.find(({ rewardItemId, sourceId, evidence, slotIndex, quantityMin, quantityMax, chance: slot, triggerChance }) =>
        rewardItemId === route.rewardItemId && sourceId === route.sourceId && evidence.nodeId === route.context.nodeId
        && quantityMin === route.quantityMin && quantityMax === route.quantityMax
        && sameChance(slot, chance.value) && sameChance(triggerChance, trigger)
        && matchesRegionalBossCellScope({ sourceId, slotIndex, regionalBossCellEvidence: evidence }, route));
}

function matchesJunctionReward(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const entry = junctionWeapons.entries.find(entry => entry.itemId === occ.canonicalId);
    return !!entry && occ.gameMode === "MT_JUNCTION" && occ.sourceId.endsWith(`To${entry.junction}Junction`)
        && route.sourceId === entry.sourceId && passBOpportunitySourceKey(occ) === entry.sourceId
        && route.sourceKind === "other" && route.availability === "available"
        && route.context.locationLabel === `${entry.junction} Junction` && route.context.availabilityWindow === "One-time Junction completion"
        && route.prerequisites.some(gate => gate.kind === "node" && gate.id === PR[entry.gate as keyof typeof PR])
        && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.dataset === "Warframe Update 39: Junction completion rewards" && e.sourceUrl === "https://www.warframe.com/en/patch-notes/pc/39-0-0");
}

function matchesPrimeSyandanaAccess(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    if (occ.dataset !== "wiki_primary_mechanics" || occ.sourceId !== "data:market/prime-access"
        || route.sourceId !== occ.sourceId || route.sourceKind !== "market" || !occ.isEvent || !route.context.isEvent
        || occ.chanceSemantics !== "market_offer" || !occ.sourceLabel?.endsWith(" Prime Access")
        || route.context.variant !== `${occ.sourceLabel} · Accessories` || route.costsDisposition !== "unknown"
        || route.prerequisites.length !== 0 || !matchesPinnedOccurrenceSources(occ, route)) return false;
    if (occ.availability === "conditional") return route.context.availabilityWindow === "Original Prime Access ended"
        && (!occ.patchSource || matchesPinnedPatchSource(occ.patchSource, route));
    return occ.availability === "current" && occ.sourceLabel === "Kullervo Prime Access" && occ.canonicalId === "items:/Lotus/Upgrades/Skins/Scarves/KullervoPrimeSyandana"
        && (occ.patchSource ? matchesPinnedPatchSource(occ.patchSource, route) : route.evidence.some(ev => ev.source === "official"
            && ev.confidence === "verified" && ev.sourceUrl === "https://www.warframe.com/en/news/kullervo-prime-access"));
}

function matchesExportIndividualPlatinum(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const file = /^(Export\w+\.json)#platinumCost$/.exec(occ.rawSection)?.[1];
    return !!file && occ.dataset === "public_export_market" && occ.section === "MarketPlatinum" && occ.sourceId === "data:market/platinum"
        && route.sourceId === occ.sourceId && route.sourceKind === "market" && route.availability === "available"
        && !occ.isEvent && !route.context.isEvent && !route.context.availabilityWindow && !getShippedMarketBundleTitle(route)
        && route.evidence.some(ev => ev.source === "public-export" && ev.confidence === "verified" && ev.recordPath === occ.rawReward
            && ev.locator === `${file}#${occ.rawReward}.platinumCost` && ev.field === `platinumCost: ${occ.costs?.[0]?.amount}`);
}

function hasNightwaveOfferingProof(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return occ.primarySources?.some(ref => ref.locator.startsWith(`${NIGHTWAVE_OFFERINGS}#`) && !!ref.sha256
        && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.sourceUrl === ref.url && e.sourceRevision === `revid:${ref.revision}` && e.locator === ref.locator
            && e.field === nightwaveListingField(occ.rawReward, occ.costs?.[0]?.amount, occ.stage === EVERGREEN_OFFER))) === true;
}

function matchesNightwaveCredPayout(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const evergreen = occ.stage === EVERGREEN_OFFER;
    return route.sourceId === NIGHTWAVE_SOURCE && route.sourceKind === "nightwave" && !occ.isEvent && !route.context.isEvent
        && (evergreen ? route.context.stageLabel === EVERGREEN_OFFER : route.context.stageLabel !== EVERGREEN_OFFER)
        && route.costsDisposition === "known" && !route.inputs.length
        && matchesObservedGates(occ.prerequisiteIds ?? [], route)
        && (matchesPinnedOccurrenceSources(occ, route) || hasNightwaveOfferingProof(occ, route));
}

/** Pinned payout kinds shared by the source builders and the independent comparison. */
export const RECONCILED_WIKI_PAYOUT_KINDS: Readonly<Record<string, AcquisitionRoute["sourceKind"] | undefined>> = {
    AdversaryBonusPayouts: "other", AspirantZorbaOffers: "vendor", AcrithisFixedOffers: "vendor", AcrithisWeeklyOffers: "vendor",
    CambionWoundedCaptures: "other", CambionRaceBlueprints: "mission", ClanMembershipRewards: "clan", ConstellationTalentPayouts: "mission",
    CapturaContainerPickups: "other", CapturaExoticGoods: "vendor", CapturaQuestUnlocks: "quest",
    DailyTributeMilestones: "other", DuviriLandscapePayouts: "enemy", DuviriMawFeeding: "other", EnemyEncounterRewards: "enemy",
    FatherBlueprintOffers: "vendor", FatherDamagedNecramechOffers: "vendor", GalleonOfGhoulsInbox: "event", GlastDocumentedOffers: "vendor",
    GrandmotherDocumentedOffers: "vendor", KoumeiDocumentedOffers: "vendor", MelicaSceneOffers: "vendor", MelicaNarinOffers: "vendor",
    MirrorDefenseCrystalFragments: "mission", NaberusSeasonalOffers: "vendor", NakakDogDaysOffers: "vendor", NakakSynthicatorOffers: "vendor",
    NightcapDocumentedOffers: "vendor", OtakDocumentedOffers: "vendor", ProfitTakerInboxRewards: "mission",
    QuestBlueprintRewards: "quest", QuestRewards: "quest", RailjackQuestArmaments: "quest", VarziaEquipmentOffers: "vendor",
    TeshinCaveBlueprintOffers: "vendor",
    OullPayouts: "other",
    SeasonalMarketSyandanas: "market", SyandanaMarketBundles: "market", PrimeSyandanaResurgence: "vendor",
};

/** Exact live methods, not a generic source-family alias. */
const SCOPED_WIKI_PAYOUTS: Readonly<Record<string, AcquisitionRoute["sourceKind"] | undefined>> = {
    ...RECONCILED_WIKI_PAYOUT_KINDS,
    NightwaveSeasonRankRewards: "nightwave", JunctionTaskRewards: "other",
    FactionMedallionSpawns: "other", FactionInitiationRewards: "other", SisterHoundBlueprints: "other",
    QuestStageGrants: "quest", QuestExportedCompletionRewards: "quest", LaboratoryDemolisherDrops: "enemy",
    LaboratoryResourcePickups: "other", LaboratoryEximusRegionalPickups: "mission", MelicaWeaponOffers: "vendor", SimarisDocumentedOffers: "vendor",
};
const SINGLE_PAYOUT: Readonly<Record<string, true>> = {
    NightwaveSeasonRankRewards: true, JunctionTaskRewards: true, FactionInitiationRewards: true,
    QuestStageGrants: true, QuestExportedCompletionRewards: true, DailyTributeMilestones: true, GalleonOfGhoulsInbox: true,
    ProfitTakerInboxRewards: true, QuestBlueprintRewards: true, QuestRewards: true, RailjackQuestArmaments: true,
    TeshinCaveBlueprintOffers: true, CapturaQuestUnlocks: true,
};

function matchesPinnedPatchSource(ref: NonNullable<IndependentOpportunityOccurrence["patchSource"]>, route: AcquisitionRoute): boolean {
    return route.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.sourceUrl === ref.url
        && e.sourceRevision === ref.revision && e.locator === ref.locator && e.recordKey === ref.sha256 && e.field === ref.excerpt);
}

function matchesScopedWikiPayout(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    if (occ.dataset !== "wiki_primary_mechanics" || route.sourceKind !== SCOPED_WIKI_PAYOUTS[occ.section]
        || passBShippedRouteSourceKey(route) !== passBOpportunitySourceKey(occ)
        || (occ.primarySources?.length
            ? !(matchesPinnedOccurrenceSources(occ, route) || matchesVerifiedSeasonalMarketBundle(occ, route) || matchesOtakArcaneOffer(occ, route)) : !occ.patchSource)
        || !matchesObservedGates(occ.prerequisiteIds ?? [], route)
        || (Object.hasOwn(SINGLE_PAYOUT, occ.section) && route.repeatability !== "one-time")
        || (occ.costsDisposition !== undefined && route.costsDisposition !== occ.costsDisposition)
        || (occ.exportLocator && !route.evidence.some(e => e.source === "public-export" && e.confidence === "verified" && e.locator === occ.exportLocator))) return false;
    if (occ.patchSource && !matchesPinnedPatchSource(occ.patchSource, route)) return false;
    if (occ.section === "ConstellationTalentPayouts") return route.context.difficulty === (occ.sourceVariant === "Steel Path" ? "Steel Path" : undefined);
    if (occ.section === "DuviriLandscapePayouts") return route.context.difficulty === occ.sourceVariant
        && (occ.sourceVariant === "Normal" || occ.sourceVariant === "Steel Path");
    if (occ.section === "MirrorDefenseCrystalFragments") {
        const steel = occ.prerequisiteIds?.includes(PR.ACTIVITY_STEEL_PATH);
        return typeof steel === "boolean" && route.context.nodeId === occ.sourceId
            && route.context.difficulty === (steel ? "Steel Path" : "Normal")
            && route.prerequisites.some(gate => gate.kind === "steel-path" && gate.id === PR.ACTIVITY_STEEL_PATH) === steel;
    }
    if (occ.section === "LaboratoryDemolisherDrops") return route.context.enemyId === occ.sourceId
        && route.context.difficulty === occ.sourceVariant && route.prerequisites.length === occ.prerequisiteIds?.length;
    if (occ.section === "OtakDocumentedOffers" && occ.sourceLocation === "Necralisk") return route.context.vendorId === occ.sourceId
        && route.context.locationLabel === "Otak (Unearth Citrine, Necralisk, Deimos)";
    if (occ.section === "LaboratoryEximusRegionalPickups") return route.context.nodeId === occ.sourceId
        && route.context.stageLabel === LAB_EXIMUS_STAGE && route.prerequisitesDisposition === "partially-known"
        && route.prerequisites.length === occ.prerequisiteIds?.length && route.context.difficulty === undefined;
    return true;
}

function matchesVerifiedSeasonalMarketBundle(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    if (occ.section !== "SyandanaMarketBundles" || !occ.marketBundleTitle || !occ.isEvent || !route.context.isEvent
        || route.sourceId !== "data:market/platinum" || route.sourceKind !== "market" || getShippedMarketBundleTitle(route) !== occ.marketBundleTitle
        || !seasonalMarket.entries.some(entry => entry.kind === "seasonal" && entry.itemId === occ.canonicalId
            && entry.bundle.name === occ.marketBundleTitle && occ.costs?.length === 1 && occ.costs[0]?.amount === entry.bundle.price
            && occ.costs[0]?.currencyOrItemId === "currency:platinum")) return false;
    return occ.primarySources?.some(ref => !!ref.sha256 && ref.locator.startsWith("Syandana#Market:") && !!ref.excerpt
        && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified" && e.sourceUrl === ref.url
            && e.sourceRevision === `revid:${ref.revision}` && e.locator === ref.locator && e.field === ref.excerpt)) === true
        && route.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.sourceUrl === seasonalMarket.officialSources.izvara);
}

function matchesUranusExtra(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const node = URANUS_EXTRA_NODES[occ.sourceId];
    return !!node && occ.dataset === "official_drop_tables" && occ.section === "MissionExtraRewards" && occ.gameMode === "Skirmish"
        && route.sourceId === occ.sourceId && route.sourceKind === "mission" && route.context.nodeId === node
        && route.context.tableId === occ.publishedRows?.[0]?.locator && route.context.difficulty === undefined
        && matchesObservedGates([PR.JADE_SHADOWS_CONSTELLATIONS], route) && matchesPrintedPayoutEvidence(occ, route);
}

function matchesRopalolystExtra(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return occ.section === "MissionExtraRewards" && occ.dataset === "official_drop_tables" && occ.sourceId === ROPALOLOLYST_NODE
        && occ.gameMode === "Assassination" && !occ.isEvent && route.sourceId === ROPALOLOLYST_NODE && route.sourceKind === "mission"
        && route.context.nodeId === ROPALOLOLYST_NODE && route.context.gameMode === "Assassination" && !route.context.difficulty
        && route.context.tableId === occ.publishedRows?.[0]?.locator && matchesObservedGates([PR.CHIMERA_PROLOGUE], route)
        && matchesPinnedOccurrenceSources(occ, route) && matchesPrintedPayoutEvidence(occ, route);
}

function matchesProfitTakerRepeat(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return occ.dataset === "official_drop_tables" && occ.section === "SolarisBounties" && occ.sourceId === PROFIT_TAKER_FIRST_COMPLETION.sourceId
        && occ.stage === "Final Stage" && occ.availabilityWindow === "Subsequent Completions" && route.sourceId === occ.sourceId
        && route.sourceKind === "mission" && route.repeatability === "repeatable" && route.context.stageLabel === "Subsequent Completions"
        && route.context.bountyTier === occ.sourceLabel && matchesObservedGates(occ.prerequisiteIds ?? [], route)
        && matchesPinnedOccurrenceSources(occ, route) && matchesPrintedPayoutEvidence(occ, route);
}

function matchesVoidSurplusContext(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    if (route.sourceId !== VOID_SURPLUS_SOURCE || route.sourceKind !== "vendor" || route.context.vendorId !== VOID_SURPLUS_SOURCE
        || route.context.availabilityWindow !== "Once per Baro visit" || route.context.isEvent || route.context.rotation
        || !route.prerequisites.some(p => p.kind === "other" && p.id === PR.HUB_RELAY)
        || !(route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.dataset === "Warframe Update 39: Void Surplus" && e.sourceUrl === "https://www.warframe.com/en/patch-notes/pc/39-0-0")
            || occ.canonicalId === OMNI_FORMA && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
                && e.dataset === "Official Omni Forma rewards" && e.sourceUrl === "https://www.warframe.com/droptables")
                && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
                    && e.field === "Void Surplus cost, limit and reward table" && e.sourceUrl === "https://wiki.warframe.com/w/Baro_Ki%27Teer"))) return false;
    const booster = TIMED_BOOSTER_EFFECTS.some(e => `items:${e.path}` === occ.canonicalId);
    return booster ? route.rewardDurationSeconds === 86400 : route.rewardDurationSeconds === undefined;
}

/** Historical publisher and storefront capitalization/spelling of the same NPC and rank. */
export function foldSyndicateStage(value: string | undefined): string {
    return foldDisplay(value)
        .replace(/^kahl's garrison \(chipper\), /, "kahl's garrison, ")
        .replace(/^vent kids \(ventkids\), /, "ventkids, ")
        .replace(/^necraloid \(loid\), clearance /, "necraloid, clearance: ")
        .replace(/^red veil, general$/, "red veil, exalted")
        .replace(/^new loka, exalted$/, "new loka, flawless")
        .replace(/^cephalon simaris, unlock through (the deadlock protocol|stolen dreams)$/, "cephalon simaris, complete $1");
}

function matchesRegionalResourceScope(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const proof = occ.regionalResourceEvidence;
    const { context } = route;
    const raptor = route.id.startsWith("route:raptor-regional-resource/");
    const ordinaryEnemy = route.id.startsWith("route:regional-enemy-resource/");
    const questBoss = route.id.startsWith("route:quest-boss-regional-resource/");
    const bossPool = route.id.startsWith(REGIONAL_BOSS_RESOURCE_ROUTE_PREFIX) && route.chance.kind === "conditional"
        && route.chance.condition === "Boss resource table selection followed by the regional resource selection";
    if (!proof) return !raptor && !ordinaryEnemy && !questBoss && (!bossPool || !!occ.regionalBossCellEvidence);
    if (questBoss || route.id.startsWith("route:regional-enemy-resource/pinned/")) {
        const roll = proof.outerRoll;
        if (occ.section !== (questBoss ? "RegionalQuestBossResourceSlots" : "RegionalEnemyResources") || context.tableId !== roll.locator
            || !route.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.sourceUrl === "https://www.warframe.com/droptables"
                && e.recordKey === roll.sha256 && e.locator === roll.locator && e.field === roll.excerpt)
            || ![proof.selection, proof.membership, proof.access, proof.mission, proof.encounter].every(ref => !ref
                || route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified" && e.sourceUrl === ref.permanentUrl
                    && e.recordKey === ref.sha256 && e.sourceRevision === `revid:${ref.revision}` && e.locator === ref.locator && e.field === ref.excerpt))) return false;
    }

    const merrow = occ.sourceId === "data:resourcebyavatar/kela-de-thaym" && occ.sourceNodeId === MERROW_NODE_ID;
    const janus = occ.sourceId === JANUS_SOURCE && occ.sourceNodeId === "data:node/mercury/tolstoj";
    const raptorScope = RAPTOR_RESOURCE_SOURCE.test(occ.sourceId) && occ.sourceNodeId === RAPTOR_NODE;
    const oro = occ.section === "RegionalQuestBossResourceSlots" && occ.sourceId === ORO_SOURCE && occ.sourceNodeId === ORO_NODE;
    if (oro && (!questBoss || !route.evidence.some(ev => ev.source === "public-export" && ev.confidence === "verified"
        && ev.locator === "ExportRegions.json#SolNode24.masteryReq" && ev.field === "Oro, Earth: Mastery Rank 5"))) return false;
    const stage = occ.stage !== "Regional resource drop" ? occ.stage
        : raptorScope ? RAPTOR_STAGE : janus && proof.encounter ? JANUS_STAGE : oro && proof.mission ? ORO_STAGE : occ.stage;
    if (route.sourceId !== occ.sourceId || route.sourceKind !== "enemy" || context.enemyId !== occ.sourceId
        || context.locationLabel !== proof.locationLabel || context.nodeId !== occ.sourceNodeId
        || context.stageLabel !== stage || context.difficulty !== (janus ? "Steel Path" : undefined)
        || route.prerequisitesDisposition !== (merrow ? "known" : "partially-known")
        || route.prerequisites.length !== proof.prerequisiteIds.length + Number(merrow)
        || !matchesObservedGates(proof.prerequisiteIds, route)) return false;
    if (proof.minimumMissionLevel !== undefined && (proof.minimumMissionLevel !== 30
        || proof.locationLabel !== "Void" || stage !== "Defeat the enemy in a level 30+ Void mission")) return false;
    if (proof.excludedGameMode && (context.gameMode === proof.excludedGameMode
        || proof.minimumMissionLevel === undefined && stage !== "Defeat the enemy in an applicable non-Survival mission")) return false;
    if (janus && (!proof.encounter || !proof.prerequisiteIds.includes(PR.ACTIVITY_STEEL_PATH))) return false;
    return !merrow || (stage === MERROW_STAGE_LABEL && occ.entryFee?.canonicalItemId === JUDGEMENT_POINTS_ITEM_ID
        && !occ.entryFee.consumed && occ.entryFee.count === MERROW_ENTRY_BALANCE
        && occ.costs?.some(cost => cost.currencyOrItemId === JUDGEMENT_POINTS_ITEM_ID && cost.amount === MERROW_NET_CONSUMED_POINTS && cost.consumed) === true);
}

const PINNED_PAYOUT_KIND: Readonly<Record<string, AcquisitionRoute["sourceKind"] | undefined>> = {
    SigmaRailjackArmaments: "clan", SomachordVendorOffers: "vendor", SomachordMarketOffers: "market", HunhowTalentOffers: "vendor",
    KinematicDateScenes: "other", ExtractorRegionPayouts: "other", FishingCatches: "other", FornaxResourcePickups: "mission",
    LandscapeMiningPayouts: "other", KinematicGiftOffers: "vendor", TauStandingOffers: "vendor", HelamekChipsOffers: "vendor",
    HelamekStandingOffers: "vendor", CatulastAyaOffers: "vendor",
};

function isRailjackStorageContainerSlot(occ: IndependentOpportunityOccurrence): boolean {
    return occ.dataset === "official_drop_tables" && occ.section === "ResourceByAvatar" && occ.rawSection === "Resource Drops by Source"
        && occ.sourceVariant !== undefined && occ.occurrenceId === `official-container:${occ.sourceVariant}:${occ.rowIndex}`
        && occ.publishedResourceRolls !== undefined;
}

function matchesRailjackStorageContainer(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const { count, slotChance } = occ.publishedResourceRolls!;
    const variant = occ.sourceVariant!;
    const row = occ.publishedRows?.[0];
    const name = variant.replace(/ \(\d+\)$/, "");
    return occ.sourceLabel === name && occ.sourceId === dataSourceId(["resource-by-avatar", name]) && route.sourceId === occ.sourceId
        && occ.chance === null && occ.triggerChance == null && occ.effectiveChance === null && occ.unknownQuantity === true
        && route.sourceKind === "enemy" && route.context.enemyId === occ.sourceId && route.context.nodeId === undefined
        && route.context.tableId === railjackStorageContainerTableId(variant, count, occ.poolKey)
        && route.context.stageLabel === railjackStorageContainerRollsLabel(count, slotChance)
        && route.rewardAlias.value === occ.rawReward && route.prerequisites.length === 1 && matchesObservedGates([PR.SYSTEM_PROXIMA_ACCESS], route)
        && row?.locator === `Resource Drops by Source :: ${name} :: row[${occ.rowIndex}]`
        && occ.primarySources?.some(ref => ref.locator === `Module:DropTables/data#Containers[${variant}].Resources`) === true
        && matchesPrintedPayoutEvidence(occ, route) && matchesPinnedOccurrenceSources(occ, route);
}

const STEEL_ESSENCE_COMPLETION_PROOFS: Readonly<Record<string, string | undefined>> = {
    "data:activity/steel-path/orowyrm": "**5 are awarded upon opening the chest for defeating an [[Orowyrm]] on Steel Path. ",
    "data:activity/steel-path/undercroft": "**2 are awarded for each extra [[Undercroft]] portal completed in Steel Path [[Duviri]] Experience, a max of 6 per run.",
    "data:activity/steel-path/perita-completion": "In addition to the listed rewards, players will receive 3 Steel Essence after completing any Steel Path mission in The Perita Rebellion.",
};

function isReviewedSteelEssenceActivity(occ: IndependentOpportunityOccurrence): boolean {
    return occ.dataset === "wiki_primary_mechanics" && occ.section === "SteelEssenceActivities"
        && Object.hasOwn(STEEL_ESSENCE_COMPLETION_PROOFS, occ.sourceId);
}

function matchesReviewedSteelEssenceActivity(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const quote = STEEL_ESSENCE_COMPLETION_PROOFS[occ.sourceId];
    const isPerita = occ.sourceId === "data:activity/steel-path/perita-completion";
    const gates = isPerita ? [PR.ACTIVITY_STEEL_PATH, PR.THE_OLD_PEACE] : [PR.ACTIVITY_DUVIRI_STEEL_PATH];
    const primary = isPerita ? occ.patchSource?.excerpt === quote && !!occ.patchSource?.sha256
        : occ.primarySources?.some(ref => ref.locator === "Steel Essence#Acquisition" && ref.excerpt === quote && !!ref.sha256) === true;
    return !!quote && primary && occ.rawReward === "Steel Essence" && route.sourceId === occ.sourceId && route.sourceKind === "mission"
        && route.context.stageLabel === occ.stage && route.context.locationLabel === occ.sourceLocation && route.context.difficulty === "Steel Path"
        && route.prerequisites.length === gates.length && matchesObservedGates(gates, route)
        && route.evidence.some(e => e.confidence === "verified" && (isPerita
            ? e.source === "official" && e.sourceUrl === "https://www.warframe.com/en/patch-notes/pc/41-0-0" && e.field === "The Perita Rebellion rewards"
            : e.source === "warframe-wiki" && e.sourceUrl === "https://wiki.warframe.com/w/Steel_Essence" && e.field === "Acquisition"));
}

const PINNED_ACTIVITY_AVAILABILITY_SECTIONS: Readonly<Record<string, true>> = {
    BreakNarmerChallengeStock: true,
    DailyTributeFirstBlueprints: true,
    DocumentedActivityPayouts: true,
    DogDaysMissionPearls: true,
    EquipmentUnlockGrants: true,
    EternaAdversaryDrops: true,
    EternaMarketPack: true,
    FassResidueDeposits: true,
    KuvaHarvestRewards: true,
    LandingCraftAirSupportUnlocks: true,
    MelicaCachePayouts: true,
    NetracellCofferGrants: true,
    QuinnBountyQuills: true,
    ShrineDefensePearls: true,
};

function matchesAmirFablesOffer(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    if (occ.dataset !== "wiki_primary_mechanics" || occ.section !== "AmirFablesOffers"
        || occ.sourceId !== "data:vendor/hollvania/the-hex" || occ.sourceLabel !== "Amir Beckett"
        || occ.chanceSemantics !== "vendor_offer"
        || route.sourceId !== "data:vendor/hollvania/amir" || route.sourceKind !== "vendor"
        || route.context.vendorId !== "data:vendor/hollvania/amir"
        || route.costsDisposition !== "known"
        || !matchesObservedGates(occ.prerequisiteIds ?? [], route)) return false;
    return !!occ.primarySources?.length && occ.primarySources.every(ref => !!ref.sha256
        && ref.locator === "Amir#Fables_&_Frontiers_Store"
        && route.evidence.some(ev => ev.source === "warframe-wiki" && ev.confidence === "verified"
            && ev.sourceUrl === ref.url && ev.sourceRevision === `revid:${ref.revision}`
            && ev.locator === ref.locator && (ev.recordKey === undefined || ev.recordKey === ref.sha256)
            && (ref.excerpt === undefined || ev.field === ref.excerpt || ev.field === ref.excerpt.split("\n").at(-1))));
}

function isStJude2026BombyxCampaign(occ: IndependentOpportunityOccurrence): boolean {
    return occ.dataset === "wiki_primary_mechanics" && occ.section === "CommunityCampaignPayouts"
        && occ.sourceId === "data:event/level-up-for-st-jude-2026"
        && occ.canonicalId === "items:/Lotus/Upgrades/Skins/Scarves/TennoAngleCapeScarf"
        && occ.isEvent === true && occ.availabilityWindow === "Level Up for St. Jude 2026"
        && occ.primarySources?.some(ref => ref.locator === "Bombyx Syandana#Acquisition"
            && ref.url === "https://wiki.warframe.com/w/Bombyx_Syandana?oldid=2805615"
            && ref.revision === 2805615 && !!ref.sha256
            && ref.excerpt?.includes("Level Up for St. Jude 2026")) === true;
}

function isClosedStJude2026BombyxCampaign(occ: IndependentOpportunityOccurrence): boolean {
    const closure = occ.patchSource;
    return isStJude2026BombyxCampaign(occ) && !!closure
        && closure.url === ST_JUDE_2026_TILTIFY_CLOSURE.url
        && closure.revision === ST_JUDE_2026_TILTIFY_CLOSURE.revision
        && closure.sha256 === ST_JUDE_2026_TILTIFY_CLOSURE.sha256
        && closure.locator === ST_JUDE_2026_TILTIFY_CLOSURE.locator
        && closure.excerpt === ST_JUDE_2026_TILTIFY_CLOSURE.excerpt;
}

function matchesStJude2026BombyxCampaign(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return isClosedStJude2026BombyxCampaign(occ) && occ.availability === "retired"
        && route.sourceId === occ.sourceId && route.sourceKind === "event"
        && route.context.isEvent === true && route.availability === "retired"
        && route.context.availabilityWindow === "September 2026 campaign ended"
        && matchesPinnedOccurrenceSources(occ, route)
        && matchesPinnedPatchSource(occ.patchSource!, route);
}

function matchesInvasionBattlePay(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const label = "Snipetron Vandal Blueprint";
    return occ.dataset === "wiki_primary_mechanics" && occ.section === "InvasionBattlePay" && occ.availability === "rotating"
        && occ.sourceId === "data:invasion/rewards" && route.sourceId === occ.sourceId && route.sourceKind === "invasion"
        && occ.canonicalId === "items:/Lotus/Types/Recipes/Weapons/SnipetronVandalBlueprint" && occ.rawReward === label && route.rewardAlias.value === label
        && occ.primarySources?.some(ref => ref.locator === "Snipetron Vandal#Acquisition" && !!ref.sha256
            && ref.excerpt === "This weapon's blueprint and parts can currently be found as [[Invasion]] rewards.") === true
        && route.context.availabilityWindow === "Active Invasion rotation" && matchesObservedGates([PR.ACTIVITY_INVASIONS], route)
        && ((matchesPinnedOccurrenceSources(occ, route)
            && (!occ.exportLocator || route.evidence.some(e => e.source === "public-export" && e.confidence === "verified" && e.locator === occ.exportLocator)))
            || (occ.primarySources?.some(ref => ref.locator === "Invasion#Chances" && ref.url === "https://wiki.warframe.com/w/Invasion?oldid=2659916"
                && ref.revision === 2659916 && !!ref.sha256 && ref.excerpt?.includes("reward for completing three missions for one side")
                && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified" && e.locator === ref.locator
                    && e.sourceUrl === ref.url && e.sourceRevision === `revid:${ref.revision}` && e.recordKey === ref.sha256 && e.field === ref.excerpt)) === true
                && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
                    && e.sourceUrl === "https://wiki.warframe.com/w/Snipetron_Vandal" && e.field === "Rotating Corpus/Grineer Invasion battle pay reward")));
}

function matchesContext(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const { rotation, stageLabel, refinement, gameMode, isEvent, tableId, variant } = route.context;
    // The old historical route has no isEvent annotation. Require the exact
    // archived payout instead of equating arbitrary event and non-event rows.
    const archivedCipher = occ.section === "ArchivedOperationPayouts" && occ.canonicalId === CORPUS_CIPHER;
    const stJude2026Bombyx = matchesStJude2026BombyxCampaign(occ, route);
    if (archivedCipher && !matchesArchivedCorpusCipher(occ, route)) return false;
    if ((!archivedCipher && (occ.isEvent ?? false) !== (isEvent ?? false)) || !matchesRegionalResourceScope(occ, route)
        || (occ.sourceNodeId !== undefined && occ.sourceNodeId !== route.context.nodeId)
        || (occ.sourceLocation !== undefined && occ.sourceLocation !== route.context.locationLabel
            && !(occ.section === "OtakDocumentedOffers" && occ.sourceLocation === "Necralisk"
                && route.context.locationLabel === "Otak (Unearth Citrine, Necralisk, Deimos)"))
        || (occ.sourceVariant !== undefined && occ.sourceVariant !== variant)
        || (occ.availabilityWindow !== undefined && occ.availabilityWindow !== route.context.availabilityWindow
            && !stJude2026Bombyx)
        || (occ.acquisitionParentId !== undefined && !matchesSentinelParent(occ, route))) return false;
    if (occ.section === "SentinelDefaultWeapons" && !occ.acquisitionParentId) return false;
    if (isLuaFormaSlot(occ)) return matchesLuaFormaSlot(occ, route);
    if (isRailjackStorageContainerSlot(occ)) return matchesRailjackStorageContainer(occ, route);
    if (isReviewedSteelEssenceActivity(occ)) return matchesReviewedSteelEssenceActivity(occ, route);
    if (occ.section === "DocumentedActivityPayouts" && (occ.sourceId === "data:quest/the-limbo-theorem"
        || occ.sourceId === "data:activity/fables-frontiers/weekly-exterminate")) {
        const quest = occ.sourceId === "data:quest/the-limbo-theorem";
        if (route.sourceKind !== (quest ? "quest" : "mission") || gameMode !== occ.gameMode || stageLabel !== occ.stage
            || route.repeatability !== (quest ? "repeatable" : "weekly") || route.prerequisitesDisposition !== "partially-known"
            || route.prerequisites.length !== occ.prerequisiteIds?.length || !matchesObservedGates(occ.prerequisiteIds ?? [], route)
            || !matchesPinnedOccurrenceSources(occ, route)) return false;
        const patch = occ.patchSource;
        if (!quest && (!patch || !route.evidence.some(ev => ev.source === "official" && ev.confidence === "verified"
            && ev.sourceUrl === patch.url && ev.sourceRevision === patch.revision && ev.recordKey === patch.sha256
            && ev.locator === patch.locator && ev.field === patch.excerpt))) return false;
    }
    if (occ.section === "EnemyEncounterRewards" && occ.sourceId === "data:node/eris-mortem/oestrus"
        && (route.sourceKind !== "enemy" || gameMode !== occ.gameMode || stageLabel !== occ.stage
            || route.repeatability !== "repeatable" || !matchesObservedGates([PR.JUNCTION_PLUTO_SEDNA], route)
            || !matchesPinnedOccurrenceSources(occ, route))) return false;
    if (occ.section === "InvasionBattlePay" && occ.canonicalId === "items:/Lotus/Types/Recipes/Weapons/SnipetronVandalBlueprint")
        return matchesInvasionBattlePay(occ, route);
    if (occ.section === "AmirFablesOffers" && !matchesAmirFablesOffer(occ, route)) return false;
    if (occ.section === "Transient" && Object.hasOwn(TEMPORAL_REWARD_POOLS, occ.sourceId)) return matchesTemporalPool(occ, route);
    if (occ.section === "MissionExtraRewards" && occ.sourceId === VESPER_EXTRA && !matchesVesperExtra(occ, route)) return false;
    if (occ.section === "MissionExtraRewards" && Object.hasOwn(URANUS_EXTRA_NODES, occ.sourceId) && !matchesUranusExtra(occ, route)) return false;
    if (occ.section === "MissionExtraRewards" && occ.sourceId === ROPALOLOLYST_NODE && !matchesRopalolystExtra(occ, route)) return false;
    const profitTakerRepeat = occ.section === "SolarisBounties" && occ.availabilityWindow === "Subsequent Completions";
    if (profitTakerRepeat && !matchesProfitTakerRepeat(occ, route)) return false;
    if (Object.hasOwn(SCOPED_WIKI_PAYOUTS, occ.section) && !matchesScopedWikiPayout(occ, route)) return false;
    if (occ.section === "NamedEquipmentOffers" && occ.sourceId === LYON
        && (occ.dataset !== "wiki_primary_mechanics" || route.sourceKind !== "vendor" || route.sourceId !== LYON
            || route.context.vendorId !== LYON || !matchesPinnedOccurrenceSources(occ, route)
            || !matchesObservedGates(occ.prerequisiteIds ?? [], route))) return false;
    if (occ.section === "GrendelLocatorMissions" && !matchesGrendelLocatorMission(occ, route)) return false;
    if (occ.section === "NightwaveCredOfferings" && !matchesNightwaveCredPayout(occ, route)) return false;
    if (occ.section === "PrimeSyandanaAccess" && !matchesPrimeSyandanaAccess(occ, route)) return false;
    if (occ.section === "KinematicDateScenes" && (route.repeatability !== "one-time" || occ.patchSource && !route.evidence.some(ev =>
        ev.source === "official" && ev.confidence === "verified" && ev.sourceUrl === occ.patchSource!.url
        && ev.sourceRevision === occ.patchSource!.revision && ev.recordKey === occ.patchSource!.sha256
        && ev.locator === occ.patchSource!.locator && ev.field === occ.patchSource!.excerpt))) return false;
    if (occ.section === "TauFornaxBounties" && !matchesFornaxBounty(occ, route)) return false;
    if (isOlympusGhoulPayout(occ) && (route.sourceKind !== "enemy" || route.context.enemyId !== occ.sourceId
        || !matchesPrintedPayoutEvidence(occ, route) || !matchesPinnedOccurrenceSources(occ, route)
        || !matchesObservedGates([PR.JUNCTION_EARTH_MARS], route))) return false;
    if (occ.publishedResourceRolls && getThumperResourceFaction(occ.sourceId) && !matchesThumperRoll(occ, route)) return false;
    const scopedKind = PINNED_PAYOUT_KIND[occ.section];
    if (scopedKind && (route.sourceKind !== scopedKind || !matchesPinnedOccurrenceSources(occ, route)
        || !matchesObservedGates(occ.prerequisiteIds ?? [], route))) return false;
    if ((occ.section === "KinematicGiftOffers" || occ.section === "HelamekChipsOffers" || occ.section === "TauStandingOffers"
        || occ.section === "HelamekStandingOffers" || occ.section === "CatulastAyaOffers") && (route.context.vendorId !== occ.sourceId
        || route.costsDisposition !== occ.costsDisposition || route.prerequisites.length !== occ.prerequisiteIds?.length
        || occ.section === "CatulastAyaOffers" && route.repeatability !== "weekly")) return false;
    if (occ.section === "SigmaRailjackArmaments" && !matchesObservedGates([PR.CLAN_DRY_DOCK], route)) return false;
    if (isPublishedEternaSlot(occ)) return matchesEternaScope(occ, route);
    if (isHistoricalMacheteMarket(occ)) return route.sourceKind === "market" && route.sourceId === occ.sourceId && route.availability === "retired"
        && route.context.availabilityWindow === "May 25–June 1, 2017 only"
        && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.dataset === "Warframe Wiki: Machete" && e.field === "Market sale limited to May 25–June 1, 2017");
    if (seasonalExportListing(occ) || seasonalWikiMarketListing(occ)) return route.sourceKind === "market" && route.sourceId === occ.sourceId && route.context.isEvent === true
        && !getShippedMarketBundleTitle(route) && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.sourceUrl === seasonalMarket.officialSources.izvara);
    if (isGravimagFirstCompletion(occ)) return route.sourceKind === "mission" && route.sourceId === PROFIT_TAKER_FIRST_COMPLETION.sourceId
        && stageLabel === "First Completion" && route.repeatability === "one-time"
        && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.sourceUrl === "https://www.warframe.com/en/patch-notes/pc/24-2-0" && e.field === "Phase 3 Gravimag one-time reward");
    if (occ.dataset === "public_export_regions" && occ.section === "RegionMissionRewards" && (occ.gameMode === "MT_TAU_WAR" || occ.sourceId === "SolNode51"))
        return matchingExportCompletion(occ, route);
    if (occ.dataset === "official_drop_tables" && occ.section === "ResourceByAvatar" && occ.parsed.quantity === 2
        && occ.rawReward === "Steel Essence" && TWO_ESSENCE_AVATAR.test(occ.sourceId)
        && (route.context.difficulty !== "Steel Path" || !route.prerequisites.some(p => p.kind === "steel-path" && p.id === PR.ACTIVITY_STEEL_PATH))) return false;
    if (occ.dataset === "official_drop_tables" && occ.section === "Keys" && occ.sourceId === KULLERVO_HOLD
        && (route.sourceKind !== "other" || !occ.sourceTableId || tableId !== occ.sourceTableId
            || route.context.difficulty !== (occ.sourceTableId === "kullervo-hold/normal" ? "Normal" : "Steel Path"))) return false;
    if (occ.section === "Keys" && (occ.sourceId === ORPHIX_VENOM_KEY || occ.sourceId === GALLEON_KEY)
        && (route.sourceKind !== "event" || !occ.isEvent || !occ.sourceTableId || tableId !== occ.sourceTableId)) return false;
    if (occ.dataset === "official_drop_tables" && occ.section === "ModByAvatar"
        && (isSharedCannonBatteryModSlot(occ.sourceId, occ.sourceTableId, occ.rawReward)
            || (matchesReviewedBossModPool(occ, route) ?? matchesReviewedRailjackBattleModPool(occ, route)) === false)) return false;
    const nitain = readPublishedNitainEnemySlot(occ);
    if (nitain && (route.sourceKind !== "enemy" || route.context.enemyId !== occ.sourceId || tableId !== nitain.table
        || route.context.nodeId !== nitain.node || variant !== nitain.variant || route.quantityMin !== 1 || route.quantityMax !== 1
        || !route.prerequisites.some(gate => gate.kind === nitain.gateKind && gate.id === nitain.gateId)
        || !route.evidence.some(e => e.source === "wfcd" && e.confidence === "verified" && e.field === "chance"
            && e.dataset === "external/warframe-drop-data/raw/resourceByAvatar.json" && e.recordKey === "05b92a3cdb8a2236201f386769bcc82c")
        || !route.evidence.some(e => e.source === "official" && e.confidence === "verified" && e.dataset === "Official Nitain resource drops"
            && e.sourceUrl === "https://www.warframe.com/droptables" && e.field === "5% resource roll, 2.58% conditional selection"
            && (e.recordKey === OFFICIAL_EVENT_SNAPSHOT || e.recordKey === "310e86fd629fb7341f4ad46e17326dba2486fe3f6113da0b9d7d3b6b416c54a3")))) return false;
    if (occ.tableFingerprint && (!occ.sourceTableId || tableId?.split("/").at(-1) !== occ.sourceTableId)) return false;
    if (occ.section === "CircuitNormalWarframes" || occ.section === "CircuitSteelPathIncarnons") return matchesCircuit(occ, route);
    if (occ.section === "ConclaveMatchRewards") return route.sourceId === "data:conclave" && route.sourceKind === "mission"
        && tableId === "conclave/match-rewards" && gameMode === "Conclave" && rotation === occ.rotation
        && occ.publishedRows?.length === 4 && route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.recordKey === "Missions") && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.dataset === "Warframe Wiki: Conclave/Rewards");
    if (occ.section === "DeimosBounties" && occ.sourceId === FASS_RESIDUE_BOUNTY && occ.canonicalId === FASS_RESIDUE_ID
        && !occ.primarySources?.some(ref => ref.locator === "Module:Resources/data#Resources[Fass Residue].InternalName"
            && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified" && e.locator === ref.locator
                && e.sourceUrl === ref.url && e.sourceRevision === `revid:${ref.revision}`))) return false;
    if (occ.section === "AcrithisDailyScenes") return route.sourceKind === "vendor" && route.repeatability === "daily"
        && route.costsDisposition === "unknown" && stageLabel === ACRITHIS_DAILY_SCENE_STAGE && !rotation
        && route.prerequisites.some(p => p.kind === "quest" && p.id === PR.DUVIRI_PARADOX)
        && occ.primarySources?.some(ref => ref.locator.startsWith("Acrithis#Wares:gallery[") && route.evidence.some(e =>
            e.source === "warframe-wiki" && e.confidence === "verified" && e.sourceUrl === ref.url
            && e.sourceRevision === `revid:${ref.revision}` && e.locator === ref.locator)) === true;
    if (occ.section === "ConservationCaptureTags") {
        return route.sourceKind === "other" && stageLabel === occ.stage && !rotation && !gameMode
            && route.quantityMin === occ.parsed.quantity && route.quantityMax === occ.parsed.quantityMax
            && occ.primarySources?.length === 4 && occ.primarySources.every(ref => route.evidence.some(e =>
                e.source === "warframe-wiki" && e.confidence === "verified" && e.sourceUrl === ref.url
                && e.sourceRevision === `revid:${ref.revision}` && e.locator === ref.locator));
    }
    if ((occ.section === "BoosterPacks" && occ.sourceId === VOID_SURPLUS_PACK)
        || (occ.section === "AdditionalItemByAvatar" && occ.sourceId === VOID_SURPLUS_DE_TABLE)) return matchesVoidSurplusContext(occ, route);
    if (occ.dataset === "public_export_regions" && occ.section === "JunctionRewards") return matchesJunctionReward(occ, route);
    if (occ.dataset === "public_export_relics" && (route.sourceKind !== "relic" || !occ.refinement
        || route.inputs.length !== 1 || route.inputs[0]!.itemId !== `items:${occ.sourceId}` || route.inputs[0]!.count !== 1)) return false;

    if (occ.dataset === "syndicate_vendor_catalog" && occ.rawSection === "Module:Vendors/data#Market"
        && occ.exportLocator?.startsWith("ExportCustoms.json#platinumCost[") && !route.evidence.some(e => e.source === "public-export"
            && e.confidence === "verified" && e.locator === occ.exportLocator && e.recordPath === occ.canonicalId?.slice(6))) return false;
    const bundleTitle = getShippedMarketBundleTitle(route);
    if (occ.marketBundleTitle) {
        if (bundleTitle !== occ.marketBundleTitle) return false;
        if (route.sourceId === "data:market/platinum" && route.prerequisites.length > 0) return false;
    } else if (bundleTitle !== undefined) {
        return false;
    }

    if (occ.section === "ClanDojoBlueprintReplication" || occ.section === "WikiClanResearch") {
        const costsDisposition = occ.costsDisposition ?? (occ.costs ? occ.costs.length ? "known" : "none" : undefined);
        if (route.sourceKind !== "clan" || route.inputs.length || route.context.rotation
            || (costsDisposition !== undefined && route.costsDisposition !== costsDisposition)
            || (occ.section === "ClanDojoBlueprintReplication" && occ.primarySources?.length && !matchesPinnedOccurrenceSources(occ, route))) return false;
        const source = passBOpportunitySourceKey(occ);
        const observedLab = source === "data:dojo/research" ? occ.recipeMeta?.clanLabSourceId : source;
        if (observedLab && observedLab !== "data:dojo/research") {
            const lab = sourceAlias(observedLab);
            const namedLab = route.context.vendorId ?? resolveDojoLabSourceFromLabel(route.context.locationLabel);
            if (namedLab && sourceAlias(namedLab) !== lab) return false;
            if (route.sourceId === "data:dojo/research" ? !namedLab : sourceAlias(route.sourceId) !== lab) return false;
            const researchGate = lab === "data:clan/tenno-lab" && tennoLabWarframeBlueprintResearchId(occ.canonicalId);
            if (researchGate && (!matchesObservedGates([PR.CLAN_DOJO], route)
                || !route.prerequisites.some(p => p.kind === "clan-research" && p.id === researchGate)
                || route.prerequisites.some(p => p.kind === "clan-research" && p.id !== researchGate))) return false;
        }
    }
    if (occ.section === "DailyTributeEligibleBlueprints") {
        const pool = occ.sourceLabel === "Daily Tribute (Eligible Unmastered Market Warframe Blueprint)" ? "Warframe" : "Weapon";
        if (route.sourceKind !== "other" || route.context.availabilityWindow !== "Random non-milestone login"
            || variant !== `${pool} not fully mastered; selected from eligible Market blueprints`
            || route.chance.kind !== "unknown" || route.chance.reasonCode !== "not-published") return false;
    }
    if (occ.section === "TennoGenPlatformOffers") {
        const steam = occ.sourceId === "data:market/tennogen-steam";
        const ids = steam ? ["platform/pc", "account/steam-linked"] : ["platform/licensed-non-pc"];
        if (route.sourceKind !== "market" || route.availability !== "available"
            || route.costsDisposition !== (steam ? "unknown" : occ.marketBundleTitle ? "partially-known" : "known")
            || route.prerequisites.length !== ids.length || !ids.every(id => route.prerequisites.some(p => p.kind === "other" && p.id === id && p.minimum == null))) return false;
    }
    if (occ.section === "FishingDismantlingProducts") {
        const fish = occ.costs?.[0];
        const scope = FISH_PROCESSING_SCOPES.get(occ.sourceId);
        const grade = /\.column\[(Small|Medium|Large|Basic|Adorned|Magnificent)\]\.part\[/.exec(occ.primarySources?.[0]?.locator ?? "")?.[1];
        if (!scope || !grade || !occ.stage || route.sourceKind !== "other" || !fish?.currencyOrItemId || route.inputs.length !== 1
            || route.inputs[0]!.itemId !== fish.currencyOrItemId || route.inputs[0]!.count !== 1
            || stageLabel !== occ.stage || route.context.locationLabel !== scope.place
            || variant !== (scope.servos ? `${grade} · undamaged` : grade)
            || route.prerequisites.length !== (scope.servos ? 2 : 1)
            || !route.prerequisites.some(gate => gate.kind === "other" && gate.id === scope.hub && gate.minimum == null)
            || (scope.servos && !route.prerequisites.some(gate => gate.kind === "quest" && gate.id === PR.VOX_SOLARIS && gate.minimum == null))) return false;
    }
    if (!matchesRegionalBossCellScope(occ, route)) return false;

    const primaryWikiVendor = tableId?.startsWith("wiki-vendors/");
    const syndicateStage = occ.section === "WfcdSyndicates" && occ.stage && (!primaryWikiVendor
        && ((tableId?.startsWith("syndicates/") && tableId.split("/").some(part => foldSyndicateStage(part) === foldSyndicateStage(occ.stage)))
            || (variant?.match(/^Rank \d+: (.+)$/)?.[1] === occ.stage.split(", ").at(-1)
                && (!occ.parsed.vendorAnnotation || namesSubVendor([occ.parsed.vendorAnnotation], vendorNameFromStage(occ.stage)))))
        || matchesMacheteRebuy(occ, route) || matchesCavaleroEphemera(occ, route));

    // On non-opening routes the resolved reward ID already encodes the grade. A grade
    // in the reward label is not a refinement of the source and cannot replace its identity.
    const explicitRewardGrade = /\bRelic \((Intact|Exceptional|Flawless|Radiant)\)$/i.exec(occ.rawReward)?.[1]?.toLowerCase();
    const isUnqualifiedRelicReward = /^(?:Lith|Meso|Neo|Axi|Requiem|Vanguard) [A-Z0-9]+ Relic$/i.test(occ.rawReward)
        && !/ImmortalOmni/i.test(occ.canonicalId ?? "");
    const observedRefinement = occ.refinement
        ?? explicitRewardGrade
        ?? (isUnqualifiedRelicReward && refinement !== undefined && route.sourceKind !== "relic" ? "intact" : undefined);
    if (observedRefinement !== refinement) return false;

    // Rotation comparison (accounting for Transient tableId rotation suffixes when DE specifies a rotation, and vendor cadence labels)
    const transientTableRotation =
        occ.section === "Transient" && occ.rotation !== undefined && rotation === undefined && tableId?.startsWith("transientRewards/")
            ? /^([ABC])$/.exec(tableId.split("/").at(-1) ?? "")?.[1]
            : undefined;
    const icebindChest = occ.sourceId === "data:transient/the-icebind-frozen-chests" ? "frozen-chest"
        : occ.sourceId === "data:transient/the-icebind-crested-frozen-chests" ? "crested-frozen-chest" : undefined;
    const icebindPool = occ.rotation === "A" ? "additional" : occ.rotation === "B" ? "kuva" : undefined;
    const isIcebindPool = occ.section === "Transient" && icebindChest && icebindPool && rotation === undefined
        && tableId === `icebind/${icebindChest}/${icebindPool}`;
    const grandmotherDaily = occ.rotation === undefined && rotation === "Daily" && isGrandmotherDailyOffer(occ);
    const isVendorCadenceLabel =
        occ.rotation === undefined
        && rotation !== undefined
        && VENDOR_CADENCE_ROTATION_LABELS[route.sourceId] === rotation;
    if (!isIcebindPool && !isVendorCadenceLabel && !grandmotherDaily && occ.rotation !== (rotation ?? transientTableRotation)) {
        return false;
    }

    // Game mode comparison (accounting for single-mode Star Chart nodes whose DE header uses base mode name)
    if (occ.gameMode !== undefined) {
        const circuitTier = route.sourceKind === "circuit" && route.context.nodeId === undefined
            && (occ.sourceId === "data:node/duviri/endless-tier-4" || occ.sourceId === "data:node/duviri/endless-tier-6");
        const singleMode = occ.dataset === "official_drop_tables" && occ.section === "Missions" && route.sourceId === occ.sourceId
            && (route.context.nodeId === route.sourceId || circuitTier) ? SINGLE_MODE_NODE_GAME_MODES[route.sourceId] : undefined;
        const exportMode = occ.dataset === "public_export_regions" && occ.section === "RegionMissionRewards"
            && route.sourceKind === "mission" && route.context.nodeId === passBOpportunitySourceKey(occ)
            ? EXPORT_MISSION_MODES[occ.gameMode] : undefined;
        const modeMatches = foldDisplay(occ.gameMode) === foldDisplay(gameMode) || exportMode !== undefined && exportMode === gameMode
            || Boolean(singleMode && occ.gameMode === singleMode.deMode && gameMode === singleMode.routeMode);
        if (!modeMatches) return false;
    }

    if (occ.stage !== undefined && !occ.regionalResourceEvidence && !profitTakerRepeat && !syndicateStage && occ.section !== "NightwaveCredOfferings"
        && (occ.section === "WfcdSyndicates" ? foldSyndicateStage(occ.stage) !== foldSyndicateStage(stageLabel)
            : foldDisplay(occ.stage) !== foldDisplay(stageLabel))) return false;

    return true;
}

function hasExactExportFavour(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return occ.dataset === "public_export_syndicates" && occ.section === "SyndicateFavours" && route.sourceKind === "vendor"
        && route.evidence.some(e => e.source === "public-export" && e.confidence === "verified" && e.recordPath === occ.rawReward
            && e.locator === `ExportSyndicates.json#${occ.sourceId}.favours[${occ.rawReward}]` && !e.field?.includes("disagrees"));
}

export function wfcdCompanionRewardLabel(rawLabel: string): string | undefined {
    return /^(.+?)\s*\((?:Companion|Robotic|Beast)\)$/.exec(rawLabel)?.[1];
}

function matchesWfcdStorefront(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    if (matchesMacheteRebuy(occ, route)) return true;
    const stage = route.context.stageLabel;
    if (occ.dataset !== "syndicate_vendor_catalog" || !occ.stage || !stage || foldSyndicateStage(occ.stage) !== foldSyndicateStage(stage)) return false;
    if (!occ.parsed.vendorAnnotation) return !occ.vendorSubId;
    const owner = vendorNameFromStage(stage);
    const sub = route.context.vendorId ? SUB_VENDOR_TO_PARENT_SYNDICATE[route.context.vendorId] : undefined;
    if (sub && namesSubVendor(sub.tokens, occ.parsed.vendorAnnotation) && namesSubVendor(sub.tokens, owner)) return true;
    // An augment can be named "Mod (Warframe)". An annotation is not another NPC
    // when the pinned listing repeats it verbatim as part of the reward name.
    const companion = occ.canonicalId?.startsWith("mods:") ? wfcdCompanionRewardLabel(occ.rawReward) : undefined;
    return foldDisplay(occ.rawReward) === foldDisplay(route.rewardAlias.value)
        || route.evidence.some(e => e.source === "warframe-wiki" && e.locator?.startsWith("Module:Vendors/data#Vendors[")
            && (e.field?.startsWith(`${occ.rawReward} (`) || companion && e.field?.startsWith(`${companion} (`)));
}

function isGrandmotherDailyOffer(occ: IndependentOpportunityOccurrence): boolean {
    const listing = occ.wikiVendorOffer;
    return occ.sourceId === GRANDMOTHER && listing?.vendorKey === "Grandmother" && listing.revision === 2834596
        && (isGrandmotherVariablePrice(occ) || (listing.listingIndex >= 8 && listing.listingIndex <= 15
            && /^(?:Fass|Jahu|Khra|Lohk|Netra|Ris|Vome|Xata) Glyph$/.test(occ.rawReward)
            && occ.costs?.length === 1 && occ.costs[0]!.currencyOrItemId === "items:/Lotus/Types/Items/Deimos/EntratiFragmentRareA"
            && occ.costs[0]!.amount === 15));
}

function isGrandmotherVariablePrice(occ: IndependentOpportunityOccurrence): boolean {
    return occ.wikiVendorOffer?.vendorKey === "Grandmother" && occ.wikiVendorOffer.revision === 2834596
        && occ.wikiVendorOffer.listingIndex >= 22 && occ.wikiVendorOffer.listingIndex <= 31
        && occ.costs?.length === 1 && occ.costs[0]!.rawLabel === "Random Entrati Tokens" && occ.costs[0]!.currencyOrItemId === null
        && occ.costs[0]!.amount === 10;
}

function matchesGrandmotherVariablePrice(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return isGrandmotherVariablePrice(occ) && occ.sourceId === GRANDMOTHER && route.sourceId === GRANDMOTHER
        && route.context.rotation === "Daily" && route.context.variant === GRANDMOTHER_RANDOM_PRICE
        && route.costsDisposition === "partially-known" && !route.costs.length && !route.inputs.length
        && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.dataset === "Warframe Wiki: Grandmother decorations" && e.field === "Daily rotation and randomized Entrati Token prices");
}

function isWolfBeaconPermanentOffer(occ: IndependentOpportunityOccurrence): boolean {
    return occ.sourceId === NIGHTWAVE_SOURCE && occ.canonicalId === WOLF_BEACON && occ.rawReward === "Wolf Beacon"
        && occ.wikiVendorOffer?.vendorKey === "Nightwave" && occ.wikiVendorOffer.listingIndex === 8
        && occ.wikiVendorOffer.revision === WIKI_VENDOR_SNAPSHOT && occ.availability === "current"
        && occ.primarySources?.some(ref => ref.locator === "Wolf Beacon#Patch_History" && !!ref.sha256
            && ref.excerpt?.includes("no longer part of the store rotations") && ref.excerpt.endsWith("**Wolf Beacon")) === true;
}

function isStanceFormaHonorsOffer(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return occ.sourceId === TESHIN_HONORS && occ.canonicalId === STANCE_FORMA_BLUEPRINT && occ.rawReward === "Stance Forma Blueprint"
        && occ.wikiVendorOffer?.vendorKey === "The Steel Path Honors" && occ.wikiVendorOffer.listingIndex === 10
        && route.sourceId === TESHIN_HONORS && route.sourceKind === "vendor" && route.context.vendorId === TESHIN_HONORS
        && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.sourceUrl === "https://wiki.warframe.com/w/Stance_Forma" && e.field === "Teshin Steel Path Honors permanent offering for 10 Steel Essence");
}

function matchesAcrithisArchiveListing(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const listing = occ.wikiVendorOffer;
    if (!listing || occ.sourceId !== ACRITHIS_SOURCE || route.sourceId !== ACRITHIS_SOURCE || route.context.vendorId !== ACRITHIS_SOURCE
        || route.sourceKind !== "vendor" || !matchesObservedGates([PR.DUVIRI_PARADOX], route) || occ.costs?.length !== 1) return false;
    const [cost] = occ.costs;
    const id = occ.canonicalId;
    let heading: string, name: string, template: string;
    if (listing.vendorKey === "Kullervo's Archive" && cost?.currencyOrItemId === KULLERVO_BANE) {
        const part = /^items:\/Lotus\/Types\/Recipes\/Weapons\/(WeaponParts\/)?PaxDuviricusShotgun(Blueprint|Barrel|Receiver|Stock)$/.exec(id ?? "");
        if (!part || !!part[1] !== (part[2] !== "Blueprint") || cost.amount !== (part[1] ? 6 : 12)) return false;
        heading = "Kullervo's_Archive";
        name = `Rauta ${part[2]}`;
        template = `|Rauta|${name}|Kullervo's Bane|${cost.amount}${part[1] ? "" : "|blueprint=t"}}}`;
    } else if (listing.vendorKey === "Exchange Scuttler Husks" && id === "items:/Lotus/Types/Recipes/Weapons/ZarimanHeavyScytheIncarnonBlueprint"
        && cost?.currencyOrItemId === "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB" && cost.amount === 96) {
        heading = "Exchange_Scuttler_Husks";
        name = "Thalys Blueprint";
        template = "|Thalys|Thalys Blueprint|Scuttler Husk|96|blueprint=t}}";
    } else return false;
    return occ.rawReward === name && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
        && e.sourceUrl === "https://wiki.warframe.com/w/Acrithis?oldid=2823699" && e.sourceRevision === "revid:2823699"
        && !!e.recordKey && e.locator === `Acrithis#${heading}` && e.field?.startsWith("{{OfferingsBox|") && e.field.endsWith(template));
}

function matchesMacheteRebuy(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return occ.dataset === "syndicate_vendor_catalog" && occ.section === "WfcdSyndicates" && occ.sourceId === SIMARIS
        && occ.canonicalId === MACHETE_BLUEPRINT && occ.rawReward === "Machete Blueprint"
        && occ.stage === "Cephalon Simaris, Unlock through Daily Tribute" && route.sourceKind === "vendor"
        && sourceAlias(route.sourceId) === SIMARIS && sourceAlias(route.context.vendorId ?? "") === SIMARIS
        && route.context.tableId === wikiVendorTableId("Cephalon Simaris", 89)
        && route.prerequisites.some(gate => gate.kind === "other" && gate.id === "previously_obtained_machete")
        && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.sourceUrl === "https://wiki.warframe.com/w/Machete?oldid=2826172" && e.sourceRevision === "revid:2826172"
            && e.locator === "Machete#Acquisition" && e.field === "First acquisition is through Daily Tribute. Then the Machete's blueprint can be bought from [[Cephalon Simaris]] offerings for {{sc|100,000}}.");
}

function matchesCavaleroEphemera(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const label = occ.canonicalId === "items:/Lotus/Upgrades/Skins/Effects/VoidAngelEphemeraA" ? "Raptwing Ephemera"
        : occ.canonicalId === "items:/Lotus/Upgrades/Skins/Effects/VoidAngelEphemeraB" ? "Seraphayre Ephemera" : undefined;
    return !!label && occ.rawReward === label && occ.sourceId === `${SYNDICATE_PREFIX}the-holdfasts`
        && occ.stage === "The Holdfasts (Cavalero), Angel" && route.sourceKind === "vendor" && route.sourceId === occ.sourceId
        && route.context.vendorId === occ.sourceId && route.rewardAlias.value === label && route.context.availabilityWindow === "Blueprint"
        && route.prerequisites.some(gate => gate.kind === "syndicate-rank" && gate.id === PR.SYNDICATE_HOLDFASTS_RANK5)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.sourceUrl === "https://wiki.warframe.com/w/Cavalero" && e.field === "Cavalero wares, rank and Standing cost");
}

function matchesDocumentedVendorListing(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const listing = occ.wikiVendorOffer!;
    if (route.sourceKind === "nightwave" && listing.vendorKey === "Nightwave" && route.sourceId === NIGHTWAVE_SOURCE
        && route.context.vendorId === NIGHTWAVE_SOURCE && occ.sourceId === NIGHTWAVE_SOURCE
        && occ.canonicalId?.startsWith("mods:/Lotus/Upgrades/Mods/Aura/") && route.rewardAlias.value === occ.rawReward
        && route.context.availabilityWindow === "Weekly Cred Offerings rotation" && matchesObservedGates([PR.ACTIVITY_NIGHTWAVE], route)
        && occ.costs?.length === 1 && occ.costs[0]?.currencyOrItemId === "currency:nightwave-cred") {
        const label = occ.rawReward.replaceAll(" ", "_");
        return route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified" && !!e.recordKey
            && e.sourceUrl?.startsWith(`https://wiki.warframe.com/w/${label}?oldid=`) && e.locator === `${occ.rawReward}#Acquisition`
            && e.field === `*Available for {{Nc|${occ.costs![0]!.amount}}} creds from the [[Nightwave#Cred Offerings|Nightwave Cred Offerings]] store.`);
    }
    if (route.sourceKind !== "vendor") return false;
    if (matchesAcrithisArchiveListing(occ, route)) return true;
    if (listing.vendorKey === "Nightcap" && listing.listingIndex === 20 && occ.sourceId === "data:vendor/fortuna/nightcap"
        && occ.canonicalId === KUVA && occ.parsed.quantity === 14000 && occ.primarySources?.some(ref => ref.locator === "Kuva (Resource)#Patch_History")
        && route.sourceId === occ.sourceId && route.context.vendorId === occ.sourceId && route.context.availabilityWindow === "Weekly limit 3") {
        return route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.sourceUrl === "https://www.warframe.com/en/patch-notes/pc/44-1-0" && e.field === "Nightcap Kuva quantity and weekly limit");
    }
    if (listing.vendorKey === "Father" && route.sourceId === "data:vendor/deimos/father" && route.context.vendorId === route.sourceId
        && occ.sourceId === route.sourceId && route.rewardAlias.value === occ.rawReward
        && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/Lavos(?:Chassis|Helmet|Systems)?Blueprint$/.test(occ.canonicalId ?? "")
        && matchesObservedGates([PR.HEART_OF_DEIMOS], route)) {
        return route.evidence.some(e => e.source === "official" && e.confidence === "verified"
            && e.sourceUrl === "https://forums.warframe.com/topic/1246499-orphix-venom-hotfix-2968-29681/"
            && e.field === "Father offers Lavos blueprints at Entrati ranks 2 and 3")
            && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
                && e.sourceUrl === "https://wiki.warframe.com/w/Lavos" && e.field === "Father's 5,000 Entrati Standing blueprint prices");
    }
    if (listing.vendorKey === "Otak" && occ.sourceId === "data:vendor/deimos/otak"
        && occ.canonicalId === "items:/Lotus/Types/Recipes/DeimosRecipes/Prospecting/DeimosRareGemACutBlueprint") {
        return route.sourceId === `${SYNDICATE_PREFIX}entrati` && route.context.tableId === "syndicates/Entrati/Entrati (Otak), Acquaintance"
            && route.context.stageLabel === "Entrati (Otak), Acquaintance" && route.rewardAlias.value === occ.rawReward && occ.rankRequired === 2;
    }
    if (listing.vendorKey === "Operational Supply" && route.sourceId === "data:vendor/cetus/nakak/operational-supply"
        && occ.sourceId === OPERATIONAL_SUPPLY && occ.canonicalId === "items:/Lotus/Types/Recipes/Weapons/SnipetronBlueprint") {
        return route.context.vendorId === route.sourceId && route.context.availabilityWindow === "Operation: Plague Star"
            && route.context.stageLabel === "Operational Supply, Collaborator"
            && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
                && e.sourceUrl === "https://wiki.warframe.com/w/Operational_Supply?oldid=2807610"
                && e.locator === "Operational Supply#Offerings[Snipetron Blueprint]" && e.sourceRevision === "revid:2807610"
                && e.field === "{{SynOfferBox2|Snipetron.png|Snipetron|Snipetron Blueprint|3,000|5,000|Rank 1: Collaborator|blueprint=t}}");
    }
    const faction = readInitialSigilListing(occ);
    return !!faction && occ.rankRequired === 1 && route.sourceId === occ.sourceId && route.context.vendorId === route.sourceId
        && route.id === `route:initial-faction-sigil/${faction.slug}` && matchesPinnedOccurrenceSources(occ, route)
        && route.evidence.some(e => e.source === "public-export" && e.confidence === "verified" && e.recordPath === initialSigilStorePath(occ));
}

function matchesPrimaryWikiVendorListing(occ: IndependentOpportunityOccurrence, opp: OpportunityRecord, route: AcquisitionRoute): boolean {
    const listing = occ.wikiVendorOffer;
    const wikiTable = route.context.tableId?.startsWith("wiki-vendors/");
    if (!listing) {
        // Secondary observations can corroborate a primary route only through
        // their own exact storefront (WFCD place or DE syndicate row) plus payout.
        if (occ.section === "NightwaveCredOfferings") return !wikiTable || hasVerifiedWikiVendorTable(route);
        if (!wikiTable) return !route.id.startsWith("route:verified-primary-vendor/");
        if (route.sourceKind !== "vendor" || !hasVerifiedWikiVendorTable(route)
            || (route.costsDisposition !== "known" && route.costsDisposition !== "none")) return false;
        if (occ.section === "WfcdSyndicates") return matchesWfcdStorefront(occ, route);
        if (Object.hasOwn(SCOPED_WIKI_PAYOUTS, occ.section)) return matchesScopedWikiPayout(occ, route);
        if (occ.section === "NamedEquipmentOffers" && occ.sourceId === "data:vendor/relay/varzia"
            && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/VoidTearDrop"
            && route.sourceId === "data:vendor/relay/varzia" && route.context.tableId === wikiVendorTableId("Varzia", 24)
            && matchesObservedGates([PR.HUB_RELAY], route)) return true;
        // The faction alone does not identify an NPC within a shared shop.
        if (occ.section === "SyndicateFavours") return (hasExactExportFavour(occ, route) || matchesCompanionRivenPackFavour(occ, route)
            || matchesCorrectedSuumbaatMiningOffer(occ, route))
            && (occ.rankRequired !== 0 || !route.prerequisites.some(gate => gate.kind === "syndicate-rank"));
        return false;
    }
    const { vendorKey, listingIndex, revision, url, sha256, gate, unresolvedPrerequisite } = listing;
    const locator = wikiVendorListingLocator(vendorKey, listingIndex);
    const simarisUnlock = simarisRebuyScope(vendorKey, occ.rawReward, occ.canonicalId, unresolvedPrerequisite);
    const verifiedSimarisUnlock = simarisUnlock && occ.prerequisiteIds?.includes(simarisUnlock.id)
        && route.prerequisites.some(p => p.kind === "other" && p.id === simarisUnlock.id)
        && occ.primarySources?.some(ref => ref.locator === `${simarisUnlock.title}#Acquisition` && route.evidence.some(e =>
            e.source === "warframe-wiki" && e.confidence === "verified" && e.sourceUrl === ref.url
            && e.locator === ref.locator && e.sourceRevision === `revid:${ref.revision}` && e.field === ref.excerpt));
    const opportunityNine = unresolvedPrerequisite === "Drifter Intrinsics Opportunity Rank 9" && vendorKey === "Acrithis"
        && listing.stock?.unmodeledPrerequisite === unresolvedPrerequisite && occ.prerequisiteIds?.includes(ACRITHIS_ARCANE_UNLOCK)
        && route.prerequisites.some(p => p.kind === "other" && p.id === ACRITHIS_ARCANE_UNLOCK)
        && route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
            && e.sourceUrl === "https://wiki.warframe.com/w/Acrithis?oldid=2823699" && e.sourceRevision === "revid:2823699"
            && e.locator === "Acrithis#Wares" && e.field === ACRITHIS_OPPORTUNITY_RULE);
    if ((unresolvedPrerequisite !== undefined && !opportunityNine && !verifiedSimarisUnlock)
        || (route.sourceKind !== "vendor" && route.sourceKind !== "nightwave")
        || !occ.costs || (route.costsDisposition !== "known" && route.costsDisposition !== "none" && !matchesGrandmotherVariablePrice(occ, route))
        || occ.sourceTableId !== wikiVendorTableId(vendorKey, listingIndex) || occ.rawSection !== locator
        || ((wikiTable || route.id.startsWith("route:verified-primary-vendor/")) && route.context.tableId !== occ.sourceTableId)
        || opp.quantityMin !== occ.parsed.quantity || opp.quantityMax !== (occ.parsed.quantityMax ?? occ.parsed.quantity)
        || !(hasWikiVendorListingEvidence(route.evidence, vendorKey, listingIndex, revision) || matchesDocumentedVendorListing(occ, route))
        || !opp.evidenceRefsByField.sourceAndContext.some(ref => ref.provider === "warframe_wiki" && ref.locator === locator
            && ref.url === url && ref.revision === `revid:${revision}` && ref.sha256 === sha256)) return false;
    if (gate?.kind === "quest" || gate?.kind === "node") return route.prerequisites.some(p => p.kind === gate.kind && p.id === gate.id)
        && opp.prerequisites.some(p => p.kind === "quest_or_unlock" && p.targetId === gate.id && p.minimum === 1 && !p.consumed);
    if (gate?.kind === "syndicate-rank") return gate.minimum === occ.rankRequired
        && matchesSyndicateRank(occ, occ.sourceId, gate.minimum!, route);
    // Missing and explicit zero are not positive rank gates.
    return !route.prerequisites.some(p => p.kind === "syndicate-rank");
}

function matchesCorrectedSuumbaatMiningOffer(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const label = occ.canonicalId && OSTRON_TRUSTED_MINING_IDS[occ.canonicalId];
    if (!label || occ.dataset !== "public_export_syndicates" || occ.sourceId !== "CetusSyndicate" || occ.vendorSubId !== "suumbaat"
        || occ.rankRequired !== 3 || !occ.primarySources?.some(ref => ref.locator === "Old Man Suumbaat#Patch_History" && !!ref.sha256
            && ref.excerpt === "*Star Crimzian and Auroxium Alloy (From 15,000 Standing to 7,000)")) return false;
    const index = label === "Star Crimzian" ? 11 : 12;
    const source = "data:vendor/cetus/suumbaat";
    return route.sourceId === source && route.context.vendorId === source && route.context.tableId === wikiVendorTableId("Old Man Suumbaat", index)
        && hasWikiVendorListingEvidence(route.evidence, "Old Man Suumbaat", index, WIKI_VENDOR_SNAPSHOT);
}

function matchesCompanionRivenPackFavour(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    return occ.dataset === "public_export_syndicates" && occ.sourceId === "LibrarySyndicate" && occ.rankRequired === 0
        && occ.canonicalId === "mods:/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod"
        && occ.rawReward === "/Lotus/StoreItems/Types/BoosterPacks/SingleSentinelRandomArtifact"
        && sourceAlias(route.sourceId) === SIMARIS && sourceAlias(route.context.vendorId ?? "") === SIMARIS
        && route.context.tableId === wikiVendorTableId("Cephalon Simaris", 35) && route.rewardAlias.value === "Companion Weapon Riven Mod"
        && hasWikiVendorListingEvidence(route.evidence, "Cephalon Simaris", 35, WIKI_VENDOR_SNAPSHOT);
}

function matchesEntryFee(occ: IndependentOpportunityOccurrence, route: AcquisitionRoute): boolean {
    const fee = occ.entryFee;
    if (!fee?.canonicalItemId) return false;
    if (fee.consumed) return route.inputs.some(input => input.itemId === fee.canonicalItemId && input.count === fee.count);
    return fee.count === 0 ? !route.prerequisites.some(gate => gate.kind === "item-balance" && gate.id === fee.canonicalItemId)
        : route.prerequisites.some(gate => gate.kind === "item-balance" && gate.id === fee.canonicalItemId && gate.minimum === fee.count);
}

function matchesPixChipPayout(occ: IndependentOpportunityOccurrence, opp: OpportunityRecord, availability: OpportunityAvailability,
    route: AcquisitionRoute): boolean {
    const slot = pixChipPayoutSlot(occ.sourceTableId);
    if (!slot || occ.canonicalId !== PIX_CHIP_ID || occ.section !== PIX_CHIP_PAYOUT_SECTION || occ.dataset !== "wiki_primary_mechanics"
        || occ.sourceId !== slot.sourceId || occ.rawReward !== "Pix Chip" || !matchesPixChipPayoutSlot(route, slot)) return false;
    const { stageLabel, variant, locationLabel, availabilityWindow } = slot.context;
    const actionable = slot.sourceKind === "mission";
    const expectedAvailability = actionable ? "rotating" : "unknown";
    const expectedChance = actionable ? 1 : null;
    return availability === expectedAvailability && occ.availability === availability && opp.availability === availability
        && occ.stage === stageLabel && occ.sourceVariant === variant && occ.sourceLocation === locationLabel && occ.availabilityWindow === availabilityWindow
        && opp.context.stage === stageLabel && opp.context.variant === variant && opp.context.locationLabel === locationLabel
        && opp.context.availabilityWindow === availabilityWindow && !opp.context.isEvent && !opp.context.rotation
        && occ.parsed.quantity === slot.quantity && !occ.unknownQuantity && (occ.parsed.quantityMax ?? slot.quantity) === slot.quantity
        && opp.quantityMin === slot.quantity && opp.quantityMax === slot.quantity
        && occ.chance === expectedChance && occ.chanceSemantics === "deterministic" && opp.chance === expectedChance && opp.chanceSemantics === "deterministic"
        && opp.triggerChance === null && opp.effectiveChance === expectedChance && !opp.costs.length
        && opp.prerequisites.length === PIX_CHIP_ACCESS.length && PIX_CHIP_ACCESS.every(id => opp.prerequisites.some(gate =>
            gate.kind === "quest_or_unlock" && gate.targetId === id && gate.minimum === 1 && !gate.consumed))
        && !!occ.patchSource && matchesPinnedPatchSource(occ.patchSource, route) && matchesPinnedOccurrenceSources(occ, route);
}

function matchesPayout(occ: IndependentOpportunityOccurrence, opp: OpportunityRecord, availability: OpportunityAvailability,
    route: AcquisitionRoute, chance = occ.chance): boolean {
    if (occ.canonicalId === PIX_CHIP_ID || route.rewardItemId === PIX_CHIP_ID)
        return matchesPixChipPayout(occ, opp, availability, route);
    if (!matchesPrimaryWikiVendorListing(occ, opp, route) || !matchesContext(occ, route)
        || !(matchesRegionalMissionPickup(occ, route) ?? matchesChance(occ, route, chance))) return false;
    // The exact Grendel scope already compared the host's single Locator;
    // other squad members do not pay a second fee to receive the award.
    if (occ.entryFee?.consumed && occ.entryFee.canonicalItemId && occ.entryFee.count > 0) {
        if (!matchesEntryFee(occ, route) || !matchesPayments([...(occ.costs ?? []), {
            kind: "item", currencyOrItemId: occ.entryFee.canonicalItemId, rawLabel: occ.entryFee.itemPath,
            amount: occ.entryFee.count, consumed: true,
        }], route)) return false;
    } else if ((occ.section !== "GrendelLocatorMissions" && !matchesPayments(occ.costs ?? [], route) && !matchesGrandmotherVariablePrice(occ, route))
        || (occ.entryFee && !matchesEntryFee(occ, route))) return false;
    if (occ.dataset === "official_drop_tables" && occ.costs?.some(cost => cost.currencyOrItemId === JUDGEMENT_POINTS_ITEM_ID)
        && (route.context.nodeId !== MERROW_NODE_ID || !route.prerequisites.some(gate => gate.kind === "item-balance"
            && gate.id === JUDGEMENT_POINTS_ITEM_ID && gate.minimum === MERROW_ENTRY_BALANCE))) return false;
    const { quantity, quantityMax = quantity } = occ.parsed;
    const routeMin = route.quantityMin ?? 1;
    if (occ.unknownQuantity ? route.quantityMin !== null || route.quantityMax !== null || opp.quantityMin !== null || opp.quantityMax !== null
        : quantity !== routeMin || quantityMax !== (route.quantityMax ?? routeMin) || (quantity !== quantityMax && route.quantityMin == null)
            || ((occ.regionalResourceEvidence || occ.regionalBossCellEvidence || occ.regionalMissionEvidence)
                && (opp.quantityMin !== quantity || opp.quantityMax !== quantityMax))) return false;
    if (occ.acquisitionParentId && !opp.prerequisites.some(gate => gate.kind === "item_balance_nonconsumed"
        && gate.targetId === occ.acquisitionParentId && gate.minimum === 1 && !gate.consumed)) return false;
    if (occ.regionalMissionEvidence && (opp.effectiveChance !== null || opp.triggerChance !== null
        || opp.chanceSemantics !== occ.chanceSemantics || opp.chance !== occ.chance)) return false;
    if (isRailjackStorageContainerSlot(occ) && (opp.chance !== null || opp.triggerChance !== null || opp.effectiveChance !== null
        || opp.chanceSemantics !== "table_slot" || opp.context.variant !== occ.sourceVariant)) return false;
    if (occ.publishedResourceRolls && (getThumperResourceFaction(occ.sourceId) || isRailjackStorageContainerSlot(occ))
        && (opp.publishedResourceRolls?.count !== occ.publishedResourceRolls.count
            || opp.publishedResourceRolls.slotChance !== occ.publishedResourceRolls.slotChance
            || opp.availability !== availability || opp.context.availabilityWindow !== occ.availabilityWindow)) return false;
    if (isStJude2026BombyxCampaign(occ) && opp.availability !== availability) return false;
    if ((occ.section === "BoosterPacks" || occ.section === "JunctionRewards" || isPublishedEternaSlot(occ))
        && (opp.quantityMin !== quantity || opp.quantityMax !== quantityMax)) return false;
    if ((occ.rankRequired ?? 0) > 0 && !opp.prerequisites.some(gate => gate.kind === "syndicate_rank"
        && gate.targetId === occ.sourceId && gate.minimum === occ.rankRequired && !gate.consumed)) return false;
    if (opp.prerequisites.some(gate => {
        if (gate.kind === "syndicate_rank") return !matchesSyndicateRank(occ, gate.targetId, gate.minimum, route);
        if (gate.kind === "quest_or_unlock" && (occ.prerequisiteIds?.includes(gate.targetId)
            || occ.regionalResourceEvidence?.prerequisiteIds.includes(gate.targetId) || occ.regionalMissionEvidence?.prerequisiteIds.includes(gate.targetId))) {
            return gate.minimum !== 1 || gate.consumed || !matchesObservedGates([gate.targetId], route);
        }
        const fee = occ.entryFee;
        if (gate.kind === "item_balance_nonconsumed" && gate.targetId === occ.acquisitionParentId) {
            return gate.minimum !== 1 || gate.consumed || !matchesSentinelParent(occ, route);
        }
        if ((gate.kind === "item_consumed" || gate.kind === "item_balance_nonconsumed") && fee?.canonicalItemId === gate.targetId
            && fee.count === gate.minimum && fee.consumed === gate.consumed) return !matchesEntryFee(occ, route);
        return !route.prerequisites.some(p => p.id === gate.targetId && (p.minimum ?? gate.minimum) === gate.minimum);
    })) return false;
    return matchesAvailability(occ, availability, route);
}

function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
    const group = map.get(key);
    if (group) group.push(value);
    else map.set(key, [value]);
}

function collectCandidateRoutes(
    occ: IndependentOpportunityOccurrence,
    source: string,
    routesBySource: ReadonlyMap<string, AcquisitionRoute[]>,
    allEntryRoutes: readonly AcquisitionRoute[],
): AcquisitionRoute[] {
    const out: AcquisitionRoute[] = [];
    const seen = new Set<string>();
    const add = (route: AcquisitionRoute) => {
        if (!seen.has(route.id)) {
            seen.add(route.id);
            out.push(route);
        }
    };

    for (const route of routesBySource.get(source) ?? []) add(route);
    if (isLuaFormaSlot(occ)) {
        for (const route of routesBySource.get(LUA_FORMA_SOURCE) ?? []) add(route);
    }
    if (occ.section === "TauFornaxBounties" && occ.availabilityWindow?.startsWith(TAU_FORNAX_TUTORIAL_WINDOW)) {
        for (const route of routesBySource.get(TAU_QUEST_SOURCE) ?? []) add(route);
    }
    if (occ.dataset === "wiki_primary_mechanics" && occ.section === "AmirFablesOffers"
        && source === "data:vendor/hollvania/the-hex" && occ.sourceLabel === "Amir Beckett") {
        for (const route of routesBySource.get("data:vendor/hollvania/amir") ?? []) add(route);
    }

    const subVendor = SUB_VENDOR_TO_PARENT_SYNDICATE[source];
    if (subVendor) {
        for (const route of routesBySource.get(subVendor.parentSourceId) ?? []) {
            if (matchesSubVendorCrossStorefront(occ, source, route)) add(route);
        }
    }
    if (source.startsWith(SYNDICATE_PREFIX) && (occ.vendorSubId || occ.section === "WfcdSyndicates" || occ.section === "SyndicateFavours")) {
        for (const route of allEntryRoutes) {
            if (matchesSubVendorCrossStorefront(occ, source, route) || (occ.section === "SyndicateFavours"
                && !!exportSyndicateSourceKey(occ.sourceId) && hasVerifiedWikiVendorTable(route) && hasExactExportFavour(occ, route))) add(route);
        }
    }
    if (occ.section === "SigilByAvatar") {
        for (const route of allEntryRoutes) {
            if (matchesSigilAvatarCrossSource(occ, route)) add(route);
        }
    }
    const observedLab = occ.recipeMeta?.clanLabSourceId;
    if (occ.section === "ClanDojoBlueprintReplication" && source === "data:dojo/research" && occ.costs !== undefined
        && observedLab && observedLab !== source) {
        for (const route of routesBySource.get(sourceAlias(observedLab)) ?? []) {
            if (route.sourceKind === "clan") add(route);
        }
    }
    if (occ.section === "WikiClanResearch" && source !== "data:dojo/research") {
        for (const route of routesBySource.get("data:dojo/research") ?? []) {
            if (route.sourceKind === "clan" && (route.context.vendorId === source
                || resolveDojoLabSourceFromLabel(route.context.locationLabel) === source)) add(route);
        }
    }
    return out;
}

/** Shared Pass A crosswalk and Pass B replay. No ranked candidate ID is a positive match. */
export function bindPassBRouteOpportunities(
    canonicalId: string,
    opportunities: readonly OpportunityRecord[],
    occurrences: ReadonlyMap<string, IndependentOpportunityOccurrence>,
    routes: readonly AcquisitionRoute[],
    canonicalize: (rawId: string | null) => string | null,
): IndependentRouteBinding[] {
    if (!opportunities.length || !routes.length) return [];
    const routesBySource = new Map<string, AcquisitionRoute[]>();
    const entryRoutes: AcquisitionRoute[] = [];
    const ids = new Set<string>();
    const repeatedIds = new Set<string>();
    for (const route of routes) {
        if (ids.has(route.id)) repeatedIds.add(route.id);
        ids.add(route.id);
        if (canonicalize(route.rewardItemId) === canonicalId) {
            entryRoutes.push(route);
            append(routesBySource, passBShippedRouteSourceKey(route), route);
        }
    }
    const seenOpps = new Set<string>();
    const repeatedOpps = new Set<string>();
    for (const opp of opportunities) {
        if (seenOpps.has(opp.opportunityId)) repeatedOpps.add(opp.opportunityId);
        seenOpps.add(opp.opportunityId);
    }
    const rows = [];
    for (const opp of opportunities) {
        if (!opp.opportunityId.startsWith("opp:") || repeatedOpps.has(opp.opportunityId)
            || opp.entryId !== canonicalId || opp.derivedFromProduction !== false) continue;
        const occ = occurrences.get(opp.opportunityId.slice(4));
        if (!occ || `opp:${occ.occurrenceId}` !== opp.opportunityId || occ.duplicateOfOccurrenceId || occ.resolutionStatus !== "resolved_exact"
            || canonicalize(occ.canonicalId) !== canonicalId || occ.dataset !== opp.dataset
            || occ.poolKey !== opp.context.poolKey || occ.slotIndex !== opp.context.slotIndex || occ.slotCount !== opp.context.slotCount
            || opp.matchedProductionRouteIds.some(id => !ids.has(id))) continue;
        const source = passBOpportunitySourceKey(occ);
        const oppLab = opp.sourceId === "data:dojo/research" ? resolveDojoLabSourceFromLabel(opp.sourceLabel) : null;
        const oppSource = oppLab ?? sourceAlias(opp.sourceId);
        if (source !== oppSource) continue;
        const availability = resolvePublishedOpportunityAvailability(occ) ?? occ.availability ?? opp.availability;
        const directCandidates = routesBySource.get(source) ?? [];
        const directExact = directCandidates.filter(route => matchesPayout(occ, opp, availability, route));
        if (directExact.length > 0) {
            rows.push({ opp, occ, availability, candidates: directCandidates, exact: directExact });
            continue;
        }
        const candidates = collectCandidateRoutes(occ, source, routesBySource, entryRoutes);
        if (!candidates.length) continue;
        rows.push({ opp, occ, availability, candidates, exact: candidates.filter(route => matchesPayout(occ, opp, availability, route)) });
    }

    const slotGroups = new Map<string, typeof rows>();
    for (const row of rows) {
        const { occ } = row;
        if (occ.combinedSlotChances) append(slotGroups, JSON.stringify([occ.dataset, occ.section, occ.poolKey, occ.rawReward]), row);
    }
    const selected = new Map<string, Array<{ opportunityIds: string[]; dataset: string; combined: boolean }>>();
    const combined = new Set<string>();
    for (const group of slotGroups.values()) {
        const { candidates, occ: first } = group[0]!;
        const chances = first.combinedSlotChances!;
        if (chances.length < 2 || group.length !== chances.length || group.some(({ exact, occ }) => exact.length > 0
            || occ.slotCount !== chances.length || occ.chance == null || !sameChance(chances[occ.slotIndex]!, occ.chance)
            || occ.combinedSlotChances?.length !== chances.length || !occ.combinedSlotChances.every((chance, i) => sameChance(chance, chances[i]!)))
            || new Set(group.map(({ occ }) => occ.slotIndex)).size !== chances.length) continue;
        const sum = chances.reduce((a, b) => a + b, 0);
        const matches = candidates.filter(route => group.every(row => row.candidates.includes(route)
            && matchesPayout(row.occ, row.opp, row.availability, route, sum)));
        if (matches.length !== 1) continue;
        const opportunityIds = group.map(({ opp }) => opp.opportunityId);
        append(selected, matches[0]!.id, { opportunityIds, dataset: `${first.dataset}:${first.section}`, combined: true });
        for (const id of opportunityIds) combined.add(id);
    }
    for (const { opp, occ, exact } of rows) {
        if (exact.length !== 1 || combined.has(opp.opportunityId)) continue;
        append(selected, exact[0]!.id, { opportunityIds: [opp.opportunityId], dataset: `${occ.dataset}:${occ.section}`, combined: false });
    }
    const out: IndependentRouteBinding[] = [];
    for (const [routeId, matches] of selected) {
        if (repeatedIds.has(routeId) || new Set(matches.map(match => match.dataset)).size !== matches.length) continue;
        out.push({ routeId, opportunityIds: matches.flatMap(match => match.opportunityIds).sort(),
            kind: matches.some(match => match.combined) ? "combined_slots" : matches.length > 1 ? "corroborated" : "single" });
    }
    return out.sort((a, b) => a.routeId.localeCompare(b.routeId, "en"));
}

// ============================================================================
// Pure Upstream Duplicate Marking & Pinned Primary Corpus Extractors
// ============================================================================

const OSTRON = `${SYNDICATE_PREFIX}ostron`;
const OSTRON_VISITOR_SIGIL = "items:/Lotus/Upgrades/Skins/Sigils/Syndicate/OstronRankTwo";
const OSTRON_TRUSTED_MINING_IDS: Readonly<Record<string, string | undefined>> = {
    "items:/Lotus/Types/Recipes/EidolonRecipes/Prospecting/RareGemACutABlueprint": "Star Crimzian",
    "items:/Lotus/Types/Recipes/EidolonRecipes/Prospecting/RareOreAAlloyABlueprint": "Auroxium Alloy",
};
const VIRMINK_LURE = "items:/Lotus/Types/Restoratives/Conservation/RarityBoosts/SnowCritterRarityBoost";

function offerCostSignature(costs: readonly OccurrenceCost[] | undefined): string | null {
    if (!costs || costs.some(cost => !cost.consumed || cost.currencyOrItemId == null || cost.amount == null)) return null;
    return JSON.stringify(costs.map(cost => paymentKey(cost.currencyOrItemId, cost.amount)).sort());
}

function vendorOfferKey(occ: IndependentOpportunityOccurrence, stage: string, price: string): string {
    const { quantity, quantityMax = quantity } = occ.parsed;
    return JSON.stringify([occ.canonicalId, stage, price, quantity, quantityMax]);
}

function ostronListingSource(occ: IndependentOpportunityOccurrence) {
    const listing = occ.wikiVendorOffer;
    if (!listing || occ.dataset !== "syndicate_vendor_catalog" || occ.section !== "SyndicateVendorOfferings"
        || occ.rawSection !== wikiVendorListingLocator(listing.vendorKey, listing.listingIndex)
        || occ.sourceTableId !== wikiVendorTableId(listing.vendorKey, listing.listingIndex)
        || listing.url !== `https://wiki.warframe.com/w/Module:Vendors/data?oldid=${listing.revision}` || !listing.sha256) return undefined;
    const source = occ.sourceId === OSTRON && listing.vendorKey === "Hok" ? "data:vendor/cetus/hok" : occ.sourceId;
    const sub = SUB_VENDOR_TO_PARENT_SYNDICATE[source];
    return sub?.parentSourceId === OSTRON && namesSubVendor(sub.tokens, listing.vendorKey) ? sub : undefined;
}

type ExportPackComponent = { Item: string; Amount?: number; Probability?: number; PityIncreaseRate?: number };

type ExportFavourObservation = { storeItem?: string; standingCost?: number; creditsCost?: number; requiredLevel?: number };

interface PassBExportFacts {
    exportBoosterPacks?: Readonly<Record<string, { components?: readonly ExportPackComponent[] }>>;
    exportGear?: Readonly<Record<string, { creditsCost?: number; purchaseQuantity?: number; excludeFromMarket?: boolean }>>;
    exportSyndicates?: Readonly<Record<string, { favours?: readonly ExportFavourObservation[] }>>;
    exportCustoms?: Readonly<Record<string, { platinumCost?: number }>>;
    corpus?: Pick<OnlineAcquisitionCorpus, "getPageObservation" | "getLuaModule" | "getParsedLuaModule"> | null;
}

function normalizeExportOffer(occ: IndependentOpportunityOccurrence, facts: PassBExportFacts,
    voidSurplus: ReadonlyMap<string, ExportPackComponent | null>): IndependentOpportunityOccurrence {
    if (isHistoricalMacheteMarket(occ) || seasonalExportListing(occ)) return occ.isEvent ? occ : { ...occ, isEvent: true };
    if (occ.section === "BoosterPacks" && occ.sourceId === VOID_SURPLUS_PACK && occ.rawSection === "ExportBoosterPacks.json#components") {
        const component = voidSurplus.get(occ.rawReward);
        const booster = TIMED_BOOSTER_EFFECTS.some(e => e.path === occ.rawReward && `items:${e.path}` === occ.canonicalId);
        if (component && typeof component.Probability === "number" && component.Probability > 0 && component.Probability <= 1
            && component.Amount === (booster ? 86400 : occ.parsed.quantity)) {
            const signa = occ.canonicalId === VOID_SURPLUS_SIGNA && component.Probability === .05 && component.PityIncreaseRate === .04;
            if (signa || component.PityIncreaseRate === undefined) return {
                ...occ, chance: component.Probability, effectiveChance: signa ? null : component.Probability,
                chanceSemantics: signa ? "independent_roll" : "table_slot", costs: [VOID_SURPLUS_PRICE],
            };
        }
    }
    if (occ.section === "MarketCredits" && occ.sourceId === "data:market/credits" && occ.rawSection.startsWith("ExportGear.json#")) {
        const gear = facts.exportGear?.[occ.rawReward];
        if (gear && !gear.excludeFromMarket && (gear.purchaseQuantity ?? 0) > 1 && Number.isSafeInteger(gear.purchaseQuantity)
            && occ.costs?.length === 1 && occ.costs[0]!.kind === "credits" && occ.costs[0]!.amount === gear.creditsCost
            && occ.parsed.quantity === 1 && occ.parsed.quantityMax === undefined) {
            return { ...occ, parsed: { ...occ.parsed, quantity: gear.purchaseQuantity! } };
        }
    }
    return occ;
}

const RECONCILED_BOUNTY_SECTIONS: Readonly<Record<string, string>> = {
    "data:bounty/deimos/level-25-30-cambion-drift-bounty": "Cambion Drift Bounty Rewards",
    "data:bounty/cetus/level-15-25-plague-star": "Cetus Bounty Rewards",
    "data:bounty/cetus/level-15-25-ghoul-bounty": "Cetus Bounty Rewards",
    "data:bounty/cetus/level-40-50-ghoul-bounty": "Cetus Bounty Rewards",
};

/** Certify a single categorical roll per fully printed stage, never across stages or cycles. */
export function readExactOpenWorldBountyStages<T extends Pick<OfficialRow, "section" | "sourceId" | "chance" | "stage" | "rotation" | "trigger">>(
    rows: readonly T[],
): T[][] {
    const stages = new Map<string, T[]>();
    for (const row of rows) {
        if (row.section === RECONCILED_BOUNTY_SECTIONS[row.sourceId] && row.stage && /^[ABC]$/.test(row.rotation ?? ""))
            append(stages, JSON.stringify([row.sourceId, row.rotation, row.stage]), row);
    }
    return [...stages.values()].filter(stage => stage.every(row => row.trigger === undefined && row.chance > 0 && row.chance <= 1)
        && Math.abs(stage.reduce((sum, row) => sum + row.chance, 0) - 1) <= stage.length * 0.00005001);
}

/** Read whole printed pools in source order, not a reward-name-filtered list. */
export function* readCompleteOfficialCategoricalPools(rows: readonly DeOfficialDropRowObservation[]): Generator<{
    sourceId: string;
    rotation: string | undefined;
    trigger: number | undefined;
    rows: DeOfficialDropRowObservation[];
}> {
    for (let start = 0; start < rows.length;) {
        const head = rows[start++]!;
        const mods = head.section === "Mod Drops by Source";
        if (head.rowIndex !== 0 || (!mods && head.section !== "Keys")) continue;
        const index = start - 1;
        while (start < rows.length && rows[start]!.rowIndex !== 0) start++;
        const rotation = /^Rotation ([ABC])$/.exec(head.rotationOrStage ?? "")?.[1];
        const trigger = mods ? Number(/^Mod Drop Chance: (\d+(?:\.\d+)?)%$/.exec(head.sourceDropChanceText ?? "")?.[1]) / 100 : undefined;
        if (mods ? head.rotationOrStage !== null || !(trigger! > 0 && trigger! <= 1) : !rotation || head.sourceDropChanceText !== null) continue;
        const pool = rows.slice(index, start);
        let total = 0;
        const complete = pool.every((row, i) => {
            if (row.rowIndex !== i || row.section !== head.section || row.sourceHeader !== head.sourceHeader
                || row.rotationOrStage !== head.rotationOrStage || row.sourceDropChanceText !== head.sourceDropChanceText
                || row.chanceFraction === null || !(row.chanceFraction > 0 && row.chanceFraction <= 1)) return false;
            total += row.chanceFraction;
            return true;
        });
        if (complete && Math.abs(total - 1) <= pool.length * 0.00005001) {
            yield { sourceId: dataSourceId([mods ? "enemy-mod" : "key", head.sourceHeader]), rotation, trigger, rows: pool };
        }
    }
}

function normalizePublishedAccess(occ: IndependentOpportunityOccurrence): IndependentOpportunityOccurrence {
    if (occ.dataset !== "official_drop_tables") return occ;
    if (isPublishedEternaSlot(occ) && occ.costs === undefined) return { ...occ, costs: [{ kind: "item", currencyOrItemId: ETERNA_ITEM_ID,
        rawLabel: "Requiem Eterna Relic", amount: 1, consumed: true }] };
    if (occ.section === "ResourceByAvatar" && occ.chance === 1 && occ.triggerChance === 1 && occ.rawReward === "Steel Essence"
        && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/SteelEssence" && occ.parsed.quantity === 1 && TWO_ESSENCE_AVATAR.test(occ.sourceId))
        return { ...occ, parsed: { ...occ.parsed, quantity: 2 } };
    if (occ.section === "CetusBounties" && /^data:bounty\/cetus\/level-(?:15-25-(?:plague-star|ghoul-bounty)|40-50-ghoul-bounty)$/.test(occ.sourceId)) {
        return occ.isEvent ? occ : { ...occ, isEvent: true };
    }
    if (occ.section === "AdditionalItemByAvatar" && occ.sourceId === VOID_SURPLUS_DE_TABLE && occ.triggerChance === 1) {
        return { ...occ, costs: [VOID_SURPLUS_PRICE] };
    }
    if (occ.section === "ResourceByAvatar" && occ.sourceId === "data:resourcebyavatar/j3-jordas-golem") return { ...occ, isEvent: true };
    if (occ.section === "ResourceByAvatar" && occ.sourceId === "data:resourcebyavatar/wolf-of-saturn-six") {
        return { ...occ, costs: [{ kind: "item", currencyOrItemId: WOLF_BEACON, rawLabel: "Wolf Beacon", amount: 1, consumed: true }] };
    }
    if ((occ.section === "Missions" && occ.sourceId === MERROW_NODE_ID)
        || (occ.section === "ModByAvatar" && occ.sourceId === "data:enemymod/kela-de-thaym")
        || (occ.section === "ResourceByAvatar" && occ.sourceId === "data:resourcebyavatar/kela-de-thaym")
        || (occ.section === "BlueprintByAvatar" && occ.sourceId === "data:enemydrop/kela-de-thaym")
        || (occ.section === "SigilByAvatar" && occ.sourceId === "data:sigilbyavatar/kela-de-thaym")) {
        return { ...occ, costs: [{ kind: "item", currencyOrItemId: JUDGEMENT_POINTS_ITEM_ID,
            rawLabel: "Judgement Points", amount: MERROW_NET_CONSUMED_POINTS, consumed: true }] };
    }
    if (occ.section === "Transient" && occ.rotation === "A" && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/VoidTearDrop") {
        const crown = ({ "data:transient/granum-void": "GreedTokenBlue", "data:transient/extended-granum-void": "GreedTokenGold",
            "data:transient/nightmare-granum-void": "GreedTokenBlack" } as Readonly<Record<string, string>>)[occ.sourceId];
        if (crown) return { ...occ, costs: [{ kind: "item", currencyOrItemId: `items:/Lotus/Types/Items/Tokens/GreedTokens/${crown}`,
            rawLabel: "Granum Crown", amount: 1, consumed: true }] };
    }
    return occ;
}

/**
 * Enrich the independent inventory before hashing it. No shipped routes or
 * ledger decisions are inputs, and original observations are never mutated.
 */
export function preparePassBIndependentOccurrences(
    occurrences: readonly IndependentOpportunityOccurrence[],
    officialDropTablesSha256: string,
    exportFacts: PassBExportFacts = {},
): IndependentOpportunityOccurrence[] {
    const updated = new Map<string, IndependentOpportunityOccurrence>();
    const voidSurplus = new Map<string, ExportPackComponent | null>();
    for (const component of exportFacts.exportBoosterPacks?.[VOID_SURPLUS_PACK]?.components ?? []) {
        voidSurplus.set(component.Item, voidSurplus.has(component.Item) ? null : component);
    }
    const bountyStages = readExactOpenWorldBountyStages(occurrences.flatMap(occ =>
        occ.dataset === "official_drop_tables" && (occ.section === "CetusBounties" || occ.section === "DeimosBounties")
            && !occ.duplicateOfOccurrenceId && occ.chance != null && Object.hasOwn(RECONCILED_BOUNTY_SECTIONS, occ.sourceId)
            ? [{ occ, section: occ.rawSection, sourceId: occ.sourceId, stage: occ.stage, rotation: occ.rotation,
                chance: occ.chance, trigger: occ.triggerChance ?? undefined }] : []));
    for (const stage of bountyStages) {
        const payouts = new Map<string, IndependentOpportunityOccurrence[]>();
        for (const { occ } of stage) append(payouts, `${occ.poolKey}|${occ.rawReward}`, occ);
        for (const group of payouts.values()) {
            const first = group[0]!;
            if (group.length < 2 || group.some((occ, index) => occ.slotCount !== group.length || occ.slotIndex !== index
                || occ.canonicalId !== first.canonicalId || occ.parsed.quantity !== first.parsed.quantity
                || occ.parsed.quantityMax !== first.parsed.quantityMax)) continue;
            const chances = group.map(occ => occ.chance!);
            for (const occ of group) updated.set(occ.occurrenceId, { ...normalizePublishedAccess(occ), combinedSlotChances: chances });
        }
    }
    const suumbaatPage = exportFacts.corpus?.getPageObservation("warframe_wiki", "Old Man Suumbaat") ?? null;
    const visitorSigilProof = readExactWikiLine(exportFacts, "Sigils", "Patch History", "**Ostron Sigils - Old Man Suumbat in Cetus ");
    const decorationDiscount = readSuumbaatDecorationDiscount(suumbaatPage);
    const ostronChanges = readOstronMiningPriceChanges(suumbaatPage);
    const ostron = new Map<string, IndependentOpportunityOccurrence[]>();
    const ostronLua = new Map<string, IndependentOpportunityOccurrence | null>();
    const listedByNpc = new Map<string, Set<string>>();
    const nightwaveByPrice = new Map<string, IndependentOpportunityOccurrence | null>();
    const nightwaveGallery = new Map<string, IndependentOpportunityOccurrence | null>();
    const refinements = new Map<string, IndependentOpportunityOccurrence>();
    const replicationByBlueprint = new Map<string, IndependentOpportunityOccurrence[]>();
    const kullervo: IndependentOpportunityOccurrence[] = [];
    const ramsleds: IndependentOpportunityOccurrence[] = [];
    const peritaByNodeAndReward = new Map<string, IndependentOpportunityOccurrence | null>();
    const wfcdRepairs = new Map<string, IndependentOpportunityOccurrence | null>();
    const miningOffers = new Map<string, IndependentOpportunityOccurrence | null>();
    let virminkOffer: IndependentOpportunityOccurrence | undefined;
    for (let occ of occurrences) {
        if (occ.duplicateOfOccurrenceId) continue;
        if (occ.dataset === "official_drop_tables") {
            if (occ.section === "Keys" && occ.sourceId === KULLERVO_HOLD) kullervo.push(occ);
            if (occ.section === "ResourceByAvatar" && /^data:resourcebyavatar\/(?:corpus|bloodfrenzy)-ramsled$/.test(occ.sourceId)) ramsleds.push(occ);
        }
        const listing = occ.wikiVendorOffer;
        if (decorationDiscount && listing?.vendorKey === "Old Man Suumbaat" && occ.resolutionStatus === "resolved_exact" && occ.canonicalId
            && occ.parsed.quantity === 1 && occ.rankRequired !== undefined && occ.costs?.length === 1 && occ.costs[0]?.consumed
            && occ.costs[0]?.currencyOrItemId === "currency:standing/ostron") {
            const price = suumbaatDecorationPrice(occ.canonicalId, occ.rankRequired, occ.costs[0]!.amount, exportFacts.exportSyndicates?.CetusSyndicate?.favours);
            if (price !== undefined) {
                occ = { ...occ, costs: [{ ...occ.costs[0]!, amount: price }], primarySources: [...(occ.primarySources ?? []), decorationDiscount] };
                updated.set(occ.occurrenceId, occ);
            }
        }
        const isOstronListing = listing && ostronListingSource(occ);
        if (isOstronListing) {
            let listed = listedByNpc.get(listing.vendorKey);
            if (!listed) listedByNpc.set(listing.vendorKey, listed = new Set());
            for (const id of occ.candidateIds) listed.add(id);
            if (occ.canonicalId) listed.add(occ.canonicalId);
        }
        if (occ.dataset === "official_drop_tables" && occ.section === "Keys" && officialDropTablesSha256 === OFFICIAL_EVENT_SNAPSHOT) {
            // These are the offsets of the complete printed blocks in the exact
            // retained DE snapshot. A rate or a reward name does not identify a block.
            if (occ.sourceId === ORPHIX_VENOM_KEY && /^[ABC]$/.test(occ.rotation ?? "")) {
                for (const [block, no] of Object.entries(ORPHIX_BLOCKS)) {
                    if (occ.poolKey === JSON.stringify(["Keys", occ.sourceId, null, false, occ.rotation, null, null, block])) {
                        updated.set(occ.occurrenceId, { ...occ, isEvent: true, sourceTableId: `orphix-venom/published-${no}/${occ.rotation}` });
                        break;
                    }
                }
            } else if (occ.sourceId === GALLEON_KEY && occ.rotation === undefined) {
                for (const [block, no] of Object.entries(GALLEON_BLOCKS)) {
                    if (occ.poolKey === JSON.stringify(["Keys", occ.sourceId, null, false, null, null, null, block])) {
                        updated.set(occ.occurrenceId, { ...occ, isEvent: true, stage: `Weekend ${no}`,
                            sourceTableId: `galleon-of-ghouls/week-${no}/Repeat completion` });
                        break;
                    }
                }
            }
        }
        if (occ.resolutionStatus !== "resolved_exact" || !occ.canonicalId) continue;
        if (occ.dataset === "public_export_regions" && occ.section === "RegionMissionRewards" && occ.gameMode === "MT_TAU_WAR"
            && occ.rawSection === "ExportRegions.json#missionReward.countedItems" && Object.hasOwn(PERITA_COUNTED_NODES, occ.sourceId)
            && occ.parsed.quantity === 10 && occ.chance === 1 && occ.chanceSemantics === "deterministic" && !occ.entryFee) {
            const key = `${PERITA_COUNTED_NODES[occ.sourceId]}|${occ.canonicalId}`;
            peritaByNodeAndReward.set(key, peritaByNodeAndReward.has(key) ? null : occ);
        }
        if (!updated.has(occ.occurrenceId)) {
            const normalized = occ.dataset === "public_export_market" ? normalizeExportOffer(occ, exportFacts, voidSurplus) : normalizePublishedAccess(occ);
            if (normalized !== occ) updated.set(occ.occurrenceId, normalized);
        }
        if (isOstronListing && occ.rankRequired !== undefined && listing.unresolvedPrerequisite === undefined
            && occ.chanceSemantics === "vendor_offer" && !occ.isEvent) {
            const rank = occ.rankRequired === 0 ? "Neutral" : SYNDICATE_RANK_TITLES[SY.OSTRON]?.[occ.rankRequired];
            const price = offerCostSignature(occ.costs);
            if (rank && price) {
                const key = vendorOfferKey(occ, rank, price);
                ostronLua.set(key, ostronLua.has(key) ? null : occ);
                const label = /^(.+?) x[1-9]\d* Blueprint$/.exec(occ.rawReward)?.[1];
                if (listing.vendorKey === "Old Man Suumbaat" && label && ostronChanges.get(label)?.after === occ.costs?.[0]?.amount) {
                    miningOffers.set(occ.canonicalId, miningOffers.has(occ.canonicalId) ? null : occ);
                }
            }
        }
        if (listing?.vendorKey === "The Business" && listing.revision === WIKI_VENDOR_SNAPSHOT && listing.listingIndex === 7
            && occ.canonicalId === VIRMINK_LURE && occ.sourceId === "data:vendor/fortuna/business"
            && occ.rawReward === "Virmink Pheromone Synthesizer" && occ.rankRequired === 1 && listing.gate?.id === SY.SOLARIS_UNITED) virminkOffer = occ;
        if (listing && occ.chanceSemantics === "vendor_offer" && listing.unresolvedPrerequisite === undefined
            && (listing.vendorKey === "Operational Supply" && occ.isEvent || listing.vendorKey === "Red Veil" && occ.rankRequired === 5 && !occ.isEvent)) {
            const standing = occ.costs?.find(cost => cost.kind === "standing" && cost.consumed);
            const rankTitle = listing.vendorKey === "Red Veil" ? "General" : OPERATIONAL_SUPPLY_RANKS[occ.rankRequired ?? 0];
            if (standing?.currencyOrItemId && standing.amount != null && rankTitle && offerCostSignature(occ.costs)) {
                const stage = `${listing.vendorKey}, ${rankTitle}`;
                const key = vendorOfferKey(occ, stage, paymentKey(standing.currencyOrItemId, standing.amount));
                wfcdRepairs.set(key, wfcdRepairs.has(key) ? null : occ);
            }
        }
        if (occ.section === "NightwaveCredOfferings" && occ.sourceId === NIGHTWAVE_SOURCE && occ.dataset === "wiki_primary_mechanics") {
            const price = offerCostSignature(occ.costs);
            if (price && occ.stage === EVERGREEN_OFFER) {
                const key = vendorOfferKey(occ, occ.rawReward, price);
                nightwaveByPrice.set(key, nightwaveByPrice.has(key) ? null : occ);
            }
            const pin = occ.primarySources?.[0];
            if (price && pin?.sha256 && pin.locator.startsWith(`${NIGHTWAVE_OFFERINGS}#`) && pin.excerpt
                && occ.chance === 1 && occ.costsDisposition === "known" && occ.prerequisiteIds?.includes(PR.ACTIVITY_NIGHTWAVE)) {
                const key = JSON.stringify([vendorOfferKey(occ, occ.stage ?? "", price), occ.rawReward, pin.sha256, pin.locator, pin.excerpt]);
                nightwaveGallery.set(key, nightwaveGallery.has(key) ? null : occ);
            }
        }
        if (occ.dataset === "syndicate_vendor_catalog" && occ.section === "WfcdSyndicates" && occ.sourceId === OSTRON && occ.stage
            && occ.chanceSemantics === "vendor_offer" && !occ.isEvent && occ.chance === null) {
            const rank = /^Ostron \([^()]+\), ([^,]+)$/.exec(occ.stage)?.[1];
            const price = offerCostSignature(occ.costs);
            if (rank && price) append(ostron, vendorOfferKey(occ, rank, price), occ);
        } else if (occ.dataset === "wiki_primary_mechanics" && occ.section === "RelicRefinement" && occ.refinement
            && occ.chanceSemantics === "deterministic" && occ.chance === 1 && occ.slotCount === 1) {
            const price = offerCostSignature(occ.costs);
            if (!price) continue;
            const key = JSON.stringify([occ.canonicalId, occ.rawReward, occ.sourceId, occ.refinement, price, occ.parsed.quantity, occ.parsed.quantityMax]);
            const previous = refinements.get(key);
            if (previous) updated.set(occ.occurrenceId, { ...occ, duplicateOfOccurrenceId: previous.occurrenceId });
            else refinements.set(key, occ);
        } else if (occ.dataset === "wiki_primary_mechanics" && occ.section === "WikiClanResearch") {
            append(replicationByBlueprint, occ.canonicalId, occ);
        }
    }
    if (kullervo.length === 6) {
        const rows: OfficialRow[] = kullervo.map(occ => ({ section: occ.rawSection, sourceId: occ.sourceId,
            label: occ.rawReward, rotation: occ.rotation, chance: occ.chance ?? -1 }));
        for (const [index, { mode }] of kullervoSlots(rows).entries()) {
            const occ = kullervo[index]!;
            if (occ.canonicalId === KULLERVO_BANE) updated.set(occ.occurrenceId, { ...occ, sourceTableId: `kullervo-hold/${mode}` });
        }
    }
    if (ramsleds.length === 12) {
        const rows: OfficialRow[] = ramsleds.map(occ => ({ section: occ.rawSection, sourceId: occ.sourceId,
            label: occ.rawReward, chance: occ.chance ?? -1, trigger: occ.triggerChance ?? undefined }));
        const originals = ramsleds.filter(occ => occ.sourceId === "data:resourcebyavatar/bloodfrenzy-ramsled");
        let duplicateSlot = 0;
        for (const [index, row] of normalizeCorpusRamsledRows(rows).entries()) {
            if (!row.suppressedDuplicate) continue;
            const occ = ramsleds[index]!;
            const original = originals[duplicateSlot++]!;
            if (occ.canonicalId && original.canonicalId === occ.canonicalId)
                updated.set(occ.occurrenceId, { ...occ, duplicateOfOccurrenceId: original.occurrenceId });
        }
    }
    const newDecorations = readSuumbaatDecorationOwnership(suumbaatPage);
    const ostronRanks = SYNDICATE_RANK_TITLES[SY.OSTRON];
    for (const [key, group] of ostron) {
        const proof = ostronLua.get(key);
        const visitor = visitorSigilProof && group.find(row => row.canonicalId === OSTRON_VISITOR_SIGIL
            && row.stage === "Ostron (Old Man Suumbaat), Visitor" && row.rawReward === "Ostron Visitor Sigil"
            && row.parsed.quantity === 1 && row.costs?.length === 1 && row.costs[0]?.amount === 10000
            && row.costs[0]?.currencyOrItemId === "currency:standing/ostron" && row.costs[0]?.consumed);
        const namedListings = new Map<string, IndependentOpportunityOccurrence>();
        for (const copy of group) {
            const place = vendorNameFromStage(copy.stage!);
            if (visitor && copy.canonicalId === visitor.canonicalId && copy.rawReward === visitor.rawReward && copy.stage === "Ostron (Hok), Visitor") {
                updated.set(copy.occurrenceId, { ...copy, duplicateOfOccurrenceId: visitor.occurrenceId, primarySources: [visitorSigilProof!] });
                continue;
            }
            const miningLabel = OSTRON_TRUSTED_MINING_IDS[copy.canonicalId!];
            const mining = miningOffers.get(copy.canonicalId!);
            const miningChange = miningLabel && ostronChanges.get(miningLabel);
            if (mining && miningChange && copy.rawReward === mining.rawReward && !copy.parsed.vendorAnnotation
                && (copy.stage === "Ostron (Hok), Trusted" || copy.stage === "Ostron (Old Man Suumbaat), Trusted")
                && copy.costs?.length === 1 && copy.costs[0]?.amount === 7500 && copy.costs[0]?.currencyOrItemId === "currency:standing/ostron"
                && copy.costs[0]?.consumed && copy.parsed.quantity === mining.parsed.quantity && mining.rankRequired === 3
                && !listedByNpc.get("Hok")?.has(copy.canonicalId!)) {
                updated.set(copy.occurrenceId, { ...copy, costs: mining.costs, duplicateOfOccurrenceId: mining.occurrenceId, primarySources: [miningChange.ref] });
                continue;
            }
            if (proof) {
                const owner = proof.wikiVendorOffer!.vendorKey;
                const previewNpc = [...listedByNpc.keys()].find(vendor => foldDisplay(vendor) === place);
                const ownerSub = ostronListingSource(proof)!;
                const companion = owner === "Master Teasonai" && copy.canonicalId?.startsWith("mods:")
                    && wfcdCompanionRewardLabel(copy.rawReward) === proof.rawReward;
                if (namesSubVendor(ownerSub.tokens, place) && copy.rawReward === proof.rawReward && !copy.parsed.vendorAnnotation) {
                    const previous = namedListings.get(copy.rawReward);
                    if (previous) updated.set(copy.occurrenceId, { ...copy, duplicateOfOccurrenceId: previous.occurrenceId });
                    else namedListings.set(copy.rawReward, copy);
                    continue;
                }
                if (previewNpc && previewNpc !== owner && !listedByNpc.get(previewNpc)!.has(copy.canonicalId!)
                    && (!copy.parsed.vendorAnnotation || namesSubVendor(ownerSub.tokens, copy.parsed.vendorAnnotation) || companion)) {
                    updated.set(copy.occurrenceId, { ...copy, duplicateOfOccurrenceId: proof.occurrenceId });
                    continue;
                }
            }
            if (namesSubVendor(["old man suumbaat"], copy.parsed.vendorAnnotation ?? "") && copy.costs?.length === 1
                && copy.costs[0]!.currencyOrItemId === "currency:standing/ostron" && copy.parsed.quantity === 1) {
                const rank = /^Ostron \([^()]+\), ([^,]+)$/.exec(copy.stage!)?.[1];
                if (decorationDiscount && rank) {
                    const level = rank === ostronRanks?.[4] ? 4 : rank === ostronRanks?.[5] ? 5 : 0;
                    const price = suumbaatDecorationPrice(copy.canonicalId!, level, copy.costs[0]!.amount, exportFacts.exportSyndicates?.CetusSyndicate?.favours);
                    const current = price === undefined ? undefined
                        : ostronLua.get(vendorOfferKey(copy, rank, JSON.stringify([paymentKey("currency:standing/ostron", price)])));
                    if (current?.wikiVendorOffer?.vendorKey === "Old Man Suumbaat"
                        && copy.rawReward === `${current.rawReward}(${copy.parsed.vendorAnnotation})`
                        && [...listedByNpc].some(([npc, ids]) => foldDisplay(npc) === place
                            && (npc === current.wikiVendorOffer!.vendorKey || !ids.has(copy.canonicalId!)))) {
                        updated.set(copy.occurrenceId, { ...copy, duplicateOfOccurrenceId: current.occurrenceId, primarySources: [decorationDiscount] });
                        continue;
                    }
                }
                const label = /^(.+?) x[1-9]\d* Blueprint\(/.exec(copy.rawReward)?.[1];
                const change = label && ostronChanges.get(label);
                const current = change && rank && copy.costs[0]!.amount === change.before
                    ? ostronLua.get(vendorOfferKey(copy, rank, JSON.stringify([paymentKey("currency:standing/ostron", change.after)]))) : undefined;
                const owner = current?.wikiVendorOffer;
                if (owner?.vendorKey === "Old Man Suumbaat" && current!.rawReward === copy.rawReward.split("(", 1)[0]
                    && [...listedByNpc].some(([npc, items]) => foldDisplay(npc) === place && (npc === owner.vendorKey || !items.has(copy.canonicalId!)))) {
                    updated.set(copy.occurrenceId, { ...copy, costs: current!.costs, duplicateOfOccurrenceId: current!.occurrenceId,
                        primarySources: [change!.ref], resolutionNote: `${copy.resolutionNote} Update 30.9 explicitly changed this storefront price from ${change!.before} to ${change!.after} Standing.` });
                    continue;
                }
            }
            if (newDecorations && copy.stage === "Ostron (Hok), Surah" && OSTRON_DECORATIONS[copy.rawReward] === copy.canonicalId
                && copy.costs?.length === 1 && copy.costs[0]!.currencyOrItemId === "currency:standing/ostron" && copy.costs[0]!.amount === 10000
                && exportFacts.exportSyndicates?.CetusSyndicate?.favours?.filter(row =>
                    row.storeItem && `items:${row.storeItem.replace(/^\/Lotus\/StoreItems\//, "/Lotus/")}` === copy.canonicalId && row.requiredLevel === 4
                    && row.standingCost === 10000 && row.creditsCost === 0).length === 1) {
                const listed = group.filter(row => row.rawReward === copy.rawReward && row.stage === "Ostron (Old Man Suumbaat), Surah");
                if (listed.length === 1) {
                    updated.set(copy.occurrenceId, { ...copy, duplicateOfOccurrenceId: listed[0]!.occurrenceId, primarySources: [newDecorations] });
                    continue;
                }
            }
            // Older pinned WFCD also explicitly identifies an NPC in a copied label.
            if (!copy.vendorSubId || !copy.parsed.vendorAnnotation) continue;
            const sub = SUB_VENDOR_TO_PARENT_SYNDICATE[`data:vendor/cetus/${copy.vendorSubId}`];
            if (!sub || !namesSubVendor(sub.tokens, copy.parsed.vendorAnnotation) || namesSubVendor(sub.tokens, place)) continue;
            const owner = group.filter(row => namesSubVendor(sub.tokens, vendorNameFromStage(row.stage!))
                && (!row.parsed.vendorAnnotation || namesSubVendor(sub.tokens, row.parsed.vendorAnnotation)));
            if (owner.length === 1) updated.set(copy.occurrenceId, { ...copy, duplicateOfOccurrenceId: owner[0]!.occurrenceId });
        }
    }
    const hokRank = readHokButchersRevelryRank(exportFacts.corpus?.getPageObservation("warframe_wiki", "Butcher's Revelry") ?? null,
        exportFacts.exportSyndicates?.CetusSyndicate?.favours);
    const orviusProof = readOrviusStandingProof(exportFacts.corpus?.getPageObservation("warframe_wiki", "Orvius") ?? null);
    const hombaskProof = readHombaskWasteExtractorsProof(exportFacts.corpus?.getPageObservation("warframe_wiki", "Hombask") ?? null,
        exportFacts.exportSyndicates?.ZarimanSyndicate?.favours);
    const kuvaPage = exportFacts.corpus?.getPageObservation("warframe_wiki", "Kuva (Resource)") ?? null;
    const kuvaProof = readAcrithisKuvaProof(kuvaPage);
    const nightcapProof = readKuvaPriceUpdate(kuvaPage, /\*\*Nightcap’s Wares:\n\*\*\*Increased to 14,000 Kuva for 75 Fergolyte \(was 7,000 for 75\)\n\*\*\*Reduced purchase limit from six to three times per week\./);
    const flareProof = readKuvaPriceUpdate(kuvaPage, /\*\*Flare’s Memorabilia:\n\*\*\*Increased to 14,000 Kuva for 100 Heartstrings \(was 6,000 for 100\)\n\*\*\*Reduced purchase limit from seven to three times per week\./);
    const flareRankProof = readExactWikiLine(exportFacts, "Kuva (Resource)", "Acquisition > Vendor Sources > Capped",
        "*{{kc|14,000}} can be purchased for 100 {{Resource|Beating Heartstrings}} from [[Flare]] in the [[Höllvania Central Mall]] after reaching ''' Rank 4 - Hot & Fresh''' with {{Faction|The Hex}}, with a purchase limit of 3 per week, for a total of {{kc|42,000}}.");
    const wolfProof = readPublisherWolfBeaconOffer(exportFacts.corpus?.getPageObservation("warframe_wiki", "Wolf Beacon") ?? null);
    const fassProof = readFassResidueIdentity(exportFacts.corpus ?? null);
    const sheduProof = readSimarisSheduBlueprint(exportFacts.corpus?.getPageObservation("warframe_wiki", "Cephalon Simaris") ?? null,
        exportFacts.exportSyndicates?.LibrarySyndicate?.favours);
    return occurrences.map(occ => {
        const normalized = updated.get(occ.occurrenceId);
        if (normalized) return normalized;
        if (!occ.duplicateOfOccurrenceId && isStJude2026BombyxCampaign(occ) && occ.availability === "conditional" && !occ.patchSource) {
            return {
                ...occ,
                availability: "retired",
                patchSource: {
                    url: ST_JUDE_2026_TILTIFY_CLOSURE.url,
                    revision: ST_JUDE_2026_TILTIFY_CLOSURE.revision,
                    sha256: ST_JUDE_2026_TILTIFY_CLOSURE.sha256,
                    locator: ST_JUDE_2026_TILTIFY_CLOSURE.locator,
                    excerpt: ST_JUDE_2026_TILTIFY_CLOSURE.excerpt,
                },
            };
        }
        if (!occ.duplicateOfOccurrenceId && isScopedTicorPlate(occ)) return prepareScopedTicorPlate(occ, officialDropTablesSha256);
        if (hombaskProof && !occ.duplicateOfOccurrenceId && occ.wikiVendorOffer?.vendorKey === "Hombask"
            && occ.wikiVendorOffer.listingIndex === 72 && occ.wikiVendorOffer.gate?.id === SY.THE_HOLDFASTS && occ.rankRequired === 2
            && occ.rawReward === "Zariman Waste Extractors (3)" && occ.parsed.quantity === 1
            && (!occ.canonicalId || occ.canonicalId === HOMBASK_WASTE_EXTRACTORS_ID)
            && occ.costs?.length === 1 && occ.costs[0]!.currencyOrItemId === "currency:standing/the-holdfasts" && occ.costs[0]!.amount === 7500) {
            return { ...occ, canonicalId: HOMBASK_WASTE_EXTRACTORS_ID, candidateIds: [HOMBASK_WASTE_EXTRACTORS_ID],
                resolutionStatus: "resolved_exact", resolutionNote: "The pinned Hombask offer and exact ExportSyndicates shop record agree on the complete decoration name, rank and 5,000 Standing price.",
                costs: [{ ...occ.costs[0]!, amount: 5000 }], primarySources: [...(occ.primarySources ?? []), hombaskProof] };
        }
        if (fassProof && !occ.duplicateOfOccurrenceId && occ.dataset === "official_drop_tables" && occ.section === "DeimosBounties"
            && occ.rawSection === "Cambion Drift Bounty Rewards" && occ.sourceId === FASS_RESIDUE_BOUNTY && occ.rotation === "A" && occ.stage
            && occ.rawReward === "5X Fass Residue" && occ.parsed.quantity === 5 && occ.chanceSemantics === "table_slot"
            && (occ.canonicalId === FASS_RESIDUE_ID || (occ.resolutionStatus === "ambiguous_candidates" && occ.candidateIds.length === 2
                && occ.candidateIds.includes(FASS_RESIDUE_ID) && occ.candidateIds.includes(FASS_RESIDUE_STUB)))) {
            return { ...occ, canonicalId: FASS_RESIDUE_ID, candidateIds: [FASS_RESIDUE_ID], resolutionStatus: "resolved_exact",
                resolutionNote: "The pinned Fass Residue resource InternalName identifies the playable bounty payout, not the same-named export stub.",
                primarySources: [fassProof] };
        }
        if (!occ.canonicalId || occ.duplicateOfOccurrenceId || occ.resolutionStatus !== "resolved_exact") return occ;
        if (seasonalWikiMarketListing(occ)) return { ...occ, isEvent: true, availability: "rotating" };
        const correctedSigil = repairInitialSigilRank(occ, exportFacts);
        if (correctedSigil) return correctedSigil;
        const vendor = occ.wikiVendorOffer?.vendorKey;
        const cost = occ.costs?.length === 1 ? occ.costs[0] : undefined;
        if (cost?.consumed && occ.canonicalId === KUVA && occ.rawReward === "Kuva" && occ.wikiVendorOffer?.revision === WIKI_VENDOR_SNAPSHOT) {
            if (nightcapProof && vendor === "Nightcap" && occ.wikiVendorOffer.listingIndex === 20 && occ.rankRequired === 3
                && occ.sourceId === "data:vendor/fortuna/nightcap" && occ.parsed.quantity === 7000 && cost.amount === 75
                && cost.currencyOrItemId === "items:/Lotus/Types/Items/MiscItems/MushroomFood") {
                return { ...occ, parsed: { ...occ.parsed, quantity: 14000 }, primarySources: [nightcapProof] };
            }
            if (flareProof && flareRankProof && vendor === "Flare" && occ.wikiVendorOffer.listingIndex === 21 && occ.rankRequired === 5
                && occ.wikiVendorOffer.gate?.id === SY.THE_HEX && occ.wikiVendorOffer.gate.minimum === 5
                && occ.sourceId === "data:vendor/hollvania/flare" && occ.parsed.quantity === 6000 && cost.amount === 110
                && cost.currencyOrItemId === "items:/Lotus/Types/Gameplay/1999Wf/Resources/1999ResourceDefense") {
                return { ...occ, parsed: { ...occ.parsed, quantity: 14000 }, costs: [{ ...cost, amount: 100 }], rankRequired: 4,
                    wikiVendorOffer: { ...occ.wikiVendorOffer, gate: { kind: "syndicate-rank", id: SY.THE_HEX, minimum: 4 } },
                    primarySources: [flareProof, flareRankProof] };
            }
        }
        if (wolfProof && occ.canonicalId === WOLF_BEACON && occ.sourceId === NIGHTWAVE_SOURCE && vendor === "Nightwave"
            && occ.wikiVendorOffer?.listingIndex === 8 && occ.wikiVendorOffer.revision === WIKI_VENDOR_SNAPSHOT
            && occ.parsed.quantity === 1 && cost?.currencyOrItemId === "currency:nightwave-cred" && cost.amount === 50) {
            return { ...occ, availability: "current", primarySources: [wolfProof] };
        }
        if (occ.dataset === "syndicate_vendor_catalog" && occ.section === "SyndicateVendorOfferings" && occ.sourceId === "data:market/platinum"
            && occ.rawSection === "Module:Vendors/data#Market" && occ.canonicalId === "items:/Lotus/Upgrades/Skins/Sigils/WukongDeluxeBSigil"
            && occ.rawReward === "Wukong Qitian Sigil" && cost?.currencyOrItemId === "currency:platinum" && cost.amount === 25 && cost.consumed
            && exportFacts.exportCustoms?.[occ.canonicalId.slice(6)]?.platinumCost === 15) {
            return { ...occ, costs: [{ ...cost, amount: 15 }], exportLocator: `ExportCustoms.json#platinumCost[${occ.canonicalId.slice(6)}]` };
        }
        if (occ.dataset === "public_export_syndicates" && occ.section === "SyndicateFavours" && occ.sourceId === "HexSyndicate"
            && occ.rawReward === "/Lotus/StoreItems/Types/Items/SongItems/OnlyneShutItDownSongItem" && occ.vendorSubId === "aoi"
            && occ.rankRequired === 5 && cost?.currencyOrItemId === "currency:standing/the-hex" && cost.amount === 5000) {
            const proof = readExactWikiLine(exportFacts, "Somachord/Tones", "Purchased from Vendors",
                "| [[Aoi]] || [[Shut It Down]]|| {{sc|5,000}} || ''Rank 4 - Hot & Fresh'' with {{Faction|The Hex}}");
            if (proof) return { ...occ, rankRequired: 4, primarySources: [proof] };
        }
        if (vendor === "Star Days" && occ.sourceId === "data:vendor/fortuna/ticker" && occ.wikiVendorOffer?.listingIndex === 11
            && occ.canonicalId === "items:/Lotus/Types/Recipes/Weapons/SnipetronBlueprint" && occ.rawReward === "Snipetron Blueprint"
            && cost?.currencyOrItemId === "items:/Lotus/Types/Items/Solaris/DebtTokenD" && cost.amount === 10) {
            const proof = readExactWikiLine(exportFacts, "Snipetron", "Acquisition",
                "The blueprint is available from [[Ticker]] in [[Fortuna]] during the [[Star Days]] event for 8 {{Resource|Advances Debt-Bond}}s.");
            if (proof) return { ...occ, costs: [{ ...cost, amount: 8 }], primarySources: [proof] };
        }
        if (virminkOffer && occ.dataset === "public_export_syndicates" && occ.section === "SyndicateFavours" && occ.sourceId === "SolarisSyndicate"
            && occ.canonicalId === VIRMINK_LURE && occ.vendorSubId === virminkOffer.vendorSubId && occ.rankRequired === 0
            && occ.parsed.quantity === virminkOffer.parsed.quantity && offerCostSignature(occ.costs) === offerCostSignature(virminkOffer.costs)
            && `items:${occ.rawReward.replace(/^\/Lotus\/StoreItems\//, "/Lotus/")}` === VIRMINK_LURE) {
            const { url, revision, sha256, retrievedAtUtc, vendorKey, listingIndex } = virminkOffer.wikiVendorOffer!;
            return { ...occ, rankRequired: 1, primarySources: [{ url, revision, sha256, retrievedAtUtc, locator: wikiVendorListingLocator(vendorKey, listingIndex) }] };
        }
        if (occ.dataset === "public_export_syndicates" && occ.section === "SyndicateFavours" && occ.sourceId === "CetusSyndicate"
            && occ.costs?.length === 1 && occ.costs[0]?.currencyOrItemId === "currency:standing/ostron") {
            const mine = miningOffers.get(occ.canonicalId);
            const label = /^(.+?) x[1-9]\d* Blueprint$/.exec(mine?.rawReward ?? "")?.[1];
            const change = label && ostronChanges.get(label);
            const staleTrusted = occ.vendorSubId === "suumbaat" && occ.rankRequired === 3 && occ.costs[0]?.amount === 7500
                && OSTRON_TRUSTED_MINING_IDS[occ.canonicalId] === label;
            if (mine && change && mine.rankRequired === occ.rankRequired && (occ.costs[0]?.amount === change.before || staleTrusted)
                && `items:${occ.rawReward.replace(/^\/Lotus\/StoreItems\//, "/Lotus/")}` === occ.canonicalId) {
                return { ...occ, costs: mine.costs, primarySources: [change.ref] };
            }
        }
        if (occ.dataset === "wiki_primary_mechanics" && occ.section === "NightwaveCredOfferings" && occ.sourceId === NIGHTWAVE_SOURCE
            && occ.occurrenceId.startsWith("primary:NightwaveCredOfferings:") && occ.chance === null && occ.chanceSemantics === "vendor_offer") {
            const pin = occ.primarySources?.[0];
            const price = offerCostSignature(occ.costs);
            if (price && pin?.sha256 && pin.excerpt) {
                const proved = nightwaveGallery.get(JSON.stringify([vendorOfferKey(occ, occ.stage ?? "", price), occ.rawReward, pin.sha256, pin.locator, pin.excerpt]));
                if (proved && proved.primarySources?.[0]?.url === pin.url && proved.primarySources[0]!.revision === pin.revision)
                    return { ...occ, duplicateOfOccurrenceId: proved.occurrenceId };
            }
        }
        if (occ.dataset === "official_drop_tables" && occ.section === "Missions" && occ.gameMode === "The Perita Rebellion"
            && occ.rotation === "B" && occ.chance === 1 && occ.chanceSemantics === "table_slot" && occ.parsed.quantity === 1
            && !occ.parsed.quantityMax && peritaByNodeAndReward.has(`${occ.sourceId}|${occ.canonicalId}`)) {
            const proof = peritaByNodeAndReward.get(`${occ.sourceId}|${occ.canonicalId}`);
            if (proof) return { ...occ, parsed: { ...occ.parsed, quantity: proof.parsed.quantity } };
        }
        if (occ.dataset === "syndicate_vendor_catalog" && occ.section === "WfcdSyndicates" && occ.sourceId === OPERATIONAL_SUPPLY
            && occ.isEvent && occ.costs?.length === 1 && !occ.parsed.vendorAnnotation && occ.parsed.quantity === 1) {
            const standing = occ.costs[0]!;
            const rank = OPERATIONAL_SUPPLY_RANKS.findIndex(title => occ.stage === `Operational Supply, ${title}`);
            const currency = "currency:standing/operational-supply";
            if (rank >= 0 && standing.kind === "standing" && standing.currencyOrItemId === currency && standing.consumed && standing.amount != null) {
                const rows = exportFacts.exportSyndicates?.EventSyndicate?.favours?.filter(favour =>
                    favour.storeItem && `items:${favour.storeItem.replace(/^\/Lotus\/StoreItems\//, "/Lotus/")}` === occ.canonicalId
                    && favour.requiredLevel === rank && favour.standingCost === standing.amount
                    && typeof favour.creditsCost === "number" && Number.isSafeInteger(favour.creditsCost) && favour.creditsCost >= 0);
                const row = rows?.length === 1 ? rows[0] : undefined;
                if (row && row.creditsCost! > 0) return { ...occ, rankRequired: rank, costs: [standing,
                    { kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: row.creditsCost!, consumed: true }] };
            }
        }
        if (occ.section === "WfcdSyndicates" && occ.stage && occ.costs?.length === 1
            && (occ.sourceId === OPERATIONAL_SUPPLY && occ.isEvent || occ.sourceId === `${SYNDICATE_PREFIX}red-veil` && !occ.isEvent)) {
            const cost = occ.costs[0]!;
            const proof = cost.kind === "standing" && cost.consumed && wfcdRepairs.get(vendorOfferKey(occ, occ.stage, paymentKey(cost.currencyOrItemId, cost.amount)));
            if (proof) {
                const { vendorKey, listingIndex, revision, url, sha256, retrievedAtUtc } = proof.wikiVendorOffer!;
                return { ...occ, costs: proof.costs, stage: vendorKey === "Red Veil" ? "Red Veil, Exalted" : occ.stage,
                    primarySources: [{ url, revision, sha256, retrievedAtUtc, locator: wikiVendorListingLocator(vendorKey, listingIndex) }] };
            }
        }
        if (hokRank && occ.wikiVendorOffer?.vendorKey === "Hok" && occ.wikiVendorOffer.listingIndex === 41
            && occ.wikiVendorOffer.gate?.id === SY.OSTRON && occ.rankRequired === 3 && occ.wikiVendorOffer.gate.minimum === 3
            && occ.canonicalId === BUTCHERS_REVELRY && occ.rawReward === "Butcher's Revelry"
            && offerCostSignature(occ.costs) === JSON.stringify([paymentKey("currency:standing/ostron", 20000)])) {
            return { ...occ, rankRequired: 2, wikiVendorOffer: { ...occ.wikiVendorOffer, gate: { kind: "syndicate-rank", id: SY.OSTRON, minimum: 2 } },
                primarySources: [...(occ.primarySources ?? []), hokRank] };
        }
        if (occ.wikiVendorOffer?.vendorKey === "Cephalon Simaris") {
            if (sheduProof && occ.rawReward === "Shedu" && occ.canonicalId === SHEDU_WEAPON && occ.wikiVendorOffer.gate?.id === PR.ERRA
                && occ.costs?.length === 1 && occ.costs[0]!.currencyOrItemId === "currency:standing/cephalon-simaris" && occ.costs[0]!.amount === 100000) {
                return { ...occ, canonicalId: SHEDU_BLUEPRINT, candidateIds: [SHEDU_BLUEPRINT],
                    resolutionNote: "The pinned acquisition sentence and DE export listing identify the Shedu Blueprint, not the weapon.",
                    primarySources: [...(occ.primarySources ?? []), sheduProof] };
            }
            const unlock = readSimarisRebuyUnlock(exportFacts.corpus ?? null, occ.rawReward, occ.canonicalId, occ.wikiVendorOffer.unresolvedPrerequisite);
            if (unlock && !occ.prerequisiteIds?.includes(unlock.id)) return { ...occ, prerequisiteIds: [...(occ.prerequisiteIds ?? []), unlock.id],
                primarySources: [...(occ.primarySources ?? []), unlock.ref] };
            if (orviusProof && occ.canonicalId === ORVIUS_RECIPE_ID && occ.rawReward === "Orvius Blueprint"
                && occ.wikiVendorOffer.listingIndex === 29 && occ.wikiVendorOffer.gate?.id === PR.WAR_WITHIN
                && occ.costs?.length === 1 && occ.costs[0]!.amount === 50000 && occ.costs[0]!.currencyOrItemId === "currency:standing/cephalon-simaris"
                && exportFacts.exportSyndicates?.LibrarySyndicate?.favours?.filter(row => row.storeItem === ORVIUS_STORE_PATH
                    && row.standingCost === 100000 && row.creditsCost === 0 && row.requiredLevel === 0).length === 1) {
                return { ...occ, costs: [{ ...occ.costs[0]!, amount: 100000 }], primarySources: [...(occ.primarySources ?? []), orviusProof] };
            }
        }
        if (kuvaProof && occ.sourceId === ACRITHIS_SOURCE && occ.wikiVendorOffer?.vendorKey === "Acrithis"
            && occ.wikiVendorOffer.listingIndex === 15 && occ.wikiVendorOffer.stock?.availability === "rotational"
            && occ.rawReward === "Kuva" && occ.canonicalId === "items:/Lotus/Types/Items/MiscItems/Kuva" && occ.parsed.quantity === 5000
            && occ.costs?.length === 1 && occ.costs[0]!.currencyOrItemId === "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem"
            && occ.costs[0]!.amount === 10) {
            return { ...occ, parsed: { ...occ.parsed, quantity: 10000 }, prerequisiteIds: [PR.DUVIRI_PARADOX],
                primarySources: [...(occ.primarySources ?? []), kuvaProof] };
        }
        if (occ.wikiVendorOffer?.vendorKey === "Acrithis" && occ.wikiVendorOffer.stock?.unmodeledPrerequisite === "Drifter Intrinsics Opportunity Rank 9"
            && occ.wikiVendorOffer.unresolvedPrerequisite === "Drifter Intrinsics Opportunity Rank 9"
            && occ.wikiVendorOffer.stock.revision === 2823699) {
            return { ...occ, prerequisiteIds: [ACRITHIS_ARCANE_UNLOCK] };
        }
        if (occ.section === "SyandanaMarketBundles" && occ.marketBundleTitle === "Day of the Dead VI: Complete Collection"
            && seasonalMarket.entries.some(entry => entry.kind === "seasonal" && entry.itemId === occ.canonicalId)) {
            return occ.isEvent ? occ : { ...occ, isEvent: true, availability: "rotating" };
        }
        if (occ.wikiVendorOffer?.vendorKey === "Nightwave" && occ.sourceId === NIGHTWAVE_SOURCE) {
            const price = offerCostSignature(occ.costs);
            const proof = price && nightwaveByPrice.get(vendorOfferKey(occ, occ.rawReward, price));
            if (proof) return { ...occ, stage: EVERGREEN_OFFER, primarySources: proof.primarySources };
        }
        if (occ.dataset === "public_export_recipes" && occ.section === "ClanDojoBlueprintReplication") {
            const sourceId = passBOpportunitySourceKey(occ);
            const recipe = occ.recipeMeta;
            const proofs = replicationByBlueprint.get(occ.canonicalId);
            const proof = proofs?.length === 1 ? proofs[0] : undefined;
            if (proof && occ.parsed.quantity === proof.parsed.quantity
                && (occ.parsed.quantityMax ?? occ.parsed.quantity) === (proof.parsed.quantityMax ?? proof.parsed.quantity)) {
                const exportedLab = recipe?.clanLabSourceId && sourceAlias(recipe.clanLabSourceId);
                const lab = sourceAlias(proof.sourceId);
                if ((!exportedLab || exportedLab === "data:dojo/research" || exportedLab === lab)
                    && (sourceId === lab || sourceId === "data:dojo/research" && recipe?.blueprintCanonicalId === occ.canonicalId)) {
                    const labMetadata = sourceId === "data:dojo/research" && recipe ? { recipeMeta: { ...recipe, clanLabSourceId: lab } } : {};
                    if (occ.costs === undefined) return { ...occ, sourceId, ...labMetadata, duplicateOfOccurrenceId: proof.occurrenceId };
                    // ExportRecipes stores a generic creditsCost even on Market-excluded recipes.
                    // Only a pinned player-replication offer, not that field or the clan's
                    // contribution, can disambiguate a conflicting shop price.
                    if (occ.rawSection === "ExportRecipes.json#ClanTech" && recipe?.isClanResearch
                        && recipe.blueprintCanonicalId === occ.canonicalId && `items:${recipe.blueprintPath}` === occ.canonicalId
                        && recipe.blueprintPath === occ.rawReward && proof.primarySources?.length && proof.primarySources.every(ref => ref.sha256 && ref.excerpt)
                        && (proof.costsDisposition === "unknown" || offerCostSignature(proof.costs) !== null)
                        && (proof.costsDisposition === "unknown" || offerCostSignature(proof.costs) !== offerCostSignature(occ.costs))) {
                        return { ...occ, sourceId, ...labMetadata, costs: proof.costs ?? [],
                            costsDisposition: proof.costsDisposition ?? (proof.costs?.length ? "known" : "none"),
                            primarySources: proof.primarySources, availability: proof.availability ?? "current",
                            resolutionNote: `${occ.resolutionNote} The pinned player replication offer supersedes the generic ExportRecipes creditsCost.`,
                        };
                    }
                    if (sourceId === "data:dojo/research") return { ...occ, ...labMetadata };
                }
            }
            return sourceId === occ.sourceId ? occ : { ...occ, sourceId };
        }
        return occ;
    });
}

export interface DailyTributeWeaponBlueprintSnapshot {
    schemaVersion: number;
    wikiRevision: number;
    entries: ReadonlyArray<{ itemId: string; name: string; result: string }>;
}

export interface MarketWarframeBlueprintSnapshot {
    schemaVersion: number;
    dailyTributeRevision: number;
    entries: ReadonlyArray<{
        itemId: string;
        name: string;
        result: string;
        price: number;
        page: string;
        revision: number;
        circuit?: boolean;
    }>;
}

export interface PassBSupplementalExtractionParams {
    corpus: Pick<OnlineAcquisitionCorpus, "getPageObservation" | "getLuaModule" | "getParsedLuaModule"> | null;
    resolver: Pick<CatalogResolverContext, "resolveLabel" | "resolvePath">;
    existingOccurrences?: readonly IndependentOpportunityOccurrence[];
    exportRecipes?: Readonly<Record<string, { resultType?: string; creditsCost?: number; excludeFromMarket?: boolean; num?: number }>>;
    exportWeapons?: Readonly<Record<string, { productCategory?: string; variantType?: string }>>;
    exportWarframes?: Readonly<Record<string, { productCategory?: string; variantType?: string }>>;
    exportCustoms?: Readonly<Record<string, { platinumCost?: number }>>;
    dailyTributeWeaponSnapshot?: DailyTributeWeaponBlueprintSnapshot;
    marketWarframeSnapshot?: MarketWarframeBlueprintSnapshot;
    tennoGenSnapshots?: readonly TennoGenSyandanaResearch[];
}

type WikiObservation = WikiPageObservation | WikiLuaModuleObservation;

export interface PassBPrimarySourceRef {
    url: string;
    revision: number;
    locator: string;
    retrievedAtUtc?: string;
    sha256?: string;
    excerpt?: string;
}

export interface PassBPrimaryOccurrence extends IndependentOpportunityOccurrence {
    primarySources: readonly PassBPrimarySourceRef[];
}

function pinned(observation: WikiObservation | null, title: string): observation is WikiObservation & {
    permanentUrl: string; revid: number; sha256: string;
} {
    return observation?.resolvedTitle === title && !!observation.permanentUrl && !!observation.revid && !!observation.sha256
        && (!("fullAcquisitionSections" in observation) || (!observation.missing && !observation.isExternalOrInterwikiRedirect));
}

export const BUTCHERS_REVELRY = "mods:/Lotus/Weapons/Tenno/Melee/MeleeTrees/SawBladeCmbOneMeleeTree";
export function readHokButchersRevelryRank(page: WikiPageObservation | null,
    favours: readonly ExportFavourObservation[] | undefined): PassBPrimarySourceRef | undefined {
    if (!pinned(page, "Butcher's Revelry") || favours?.filter(row =>
        row.storeItem === "/Lotus/StoreItems/Weapons/Tenno/Melee/MeleeTrees/SawBladeCmbOneMeleeTree"
        && row.standingCost === 20000 && row.creditsCost === 0 && row.requiredLevel === 2).length !== 1) return undefined;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === "Acquisition");
    const quote = "*Can be bought after '''Rank 2 - Visitor''' with [[Ostron]] from [[Hok]] for {{sc|20,000}}.";
    return section?.wikitext.split("\n").includes(quote) ? wikiRef(page, section.locator, quote) : undefined;
}

const OSTRON_DECORATIONS: Readonly<Record<string, string>> = {
    "Grokdrul Drum Decoration": "items:/Lotus/Types/Items/ShipDecos/Props/LisetPropGrnGrokdrul",
    "Iradite Formation Decoration": "items:/Lotus/Types/Items/ShipDecos/Props/LisetPropIradite",
    "Nistlebrush Decoration": "items:/Lotus/Types/Items/ShipDecos/Plants/LisetPropNistlebrush",
};

function readSuumbaatDecorationOwnership(page: WikiPageObservation | null): PassBPrimarySourceRef | undefined {
    if (!pinned(page, "Old Man Suumbaat")) return undefined;
    const history = page.fullAcquisitionSections.find(section => section.headingPath === "Patch History");
    const proof = /^\{\{ver\|40\}\}\n\*Added new plant and resource decorations to various Vendors:\n\*\*Old Man Suumbaat in Cetus: *\n\*\*\*Grodkdul Drum, Iradite Formation, and Nistlebrush Decorations$/m.exec(history?.wikitext ?? "");
    return history && proof ? wikiRef(page, history.locator, proof[0]) : undefined;
}

export function readSuumbaatDecorationDiscount(page: WikiPageObservation | null): PassBPrimarySourceRef | undefined {
    if (!pinned(page, "Old Man Suumbaat")) return undefined;
    const history = page.fullAcquisitionSections.find(section => section.headingPath === "Patch History");
    const update = history?.wikitext.split(/\{\{ver\|40(?:\.0)?\}\}\n/)[1]?.split("{{ver|", 1)[0];
    const reduction = update?.split("\n").find(line => line.trimEnd() === "***Old Man Suumbaat’s decoration prices reduced up to ~80%.");
    if (history && reduction) return wikiRef(page, history.locator, reduction.trimEnd());
}

export function suumbaatDecorationPrice(itemId: string, rank: number, olderStanding: number | null,
    favours: readonly ExportFavourObservation[] | undefined): number | undefined {
    if (olderStanding == null || (rank !== 4 && rank !== 5)
        || !/^items:\/Lotus\/Types\/Items\/ShipDecos\/(?:LisetPropCetus|ResourceDecoItem)/.test(itemId)) return undefined;
    const path = itemId.slice("items:".length).replace("/Lotus/", "/Lotus/StoreItems/");
    const rows = favours?.filter(row => row.storeItem === path && row.requiredLevel === rank && row.creditsCost === 0);
    const amount = rows?.length === 1 ? rows[0]!.standingCost : undefined;
    return amount !== undefined && amount >= olderStanding * .2 && amount < olderStanding && Number.isSafeInteger(amount) ? amount : undefined;
}

function readOstronMiningPriceChanges(page: WikiPageObservation | null) {
    const changes = new Map<string, { before: number; after: number; ref: PassBPrimarySourceRef }>();
    if (!pinned(page, "Old Man Suumbaat")) return changes;
    const history = page.fullAcquisitionSections.find(section => section.headingPath === "Patch History");
    const update = history?.wikitext.split("{{ver|30.9}}\n")[1]?.split("{{ver|", 1)[0];
    if (!history || !update?.includes(";Reduced Costs for Refined Ore/Gem Blueprints in the Plains of Eidolon")) return changes;
    for (const match of update.matchAll(/^\*([\w ]+) and ([\w ]+) \(From ([\d,]+) Standing to ([\d,]+)\)$/gm)) {
        const [line, first, second, oldPrice, newPrice] = match;
        const change = { before: Number(oldPrice!.replaceAll(",", "")), after: Number(newPrice!.replaceAll(",", "")),
            ref: wikiRef(page, history.locator, line) };
        changes.set(first!, change);
        changes.set(second!, change);
    }
    return changes;
}

function readExactWikiLine(facts: PassBExportFacts, pageTitle: string, heading: string, quote: string) {
    const page = facts.corpus?.getPageObservation("warframe_wiki", pageTitle) ?? null;
    if (!pinned(page, pageTitle)) return undefined;
    const section = page.fullAcquisitionSections.find(section => section.headingPath === heading && section.wikitext.split("\n").includes(quote));
    return section && wikiRef(page, section.locator, quote);
}

function readInitialSigilListing(occ: IndependentOpportunityOccurrence) {
    const listing = occ.wikiVendorOffer;
    if (!listing || listing.listingIndex !== 1 || listing.revision !== WIKI_VENDOR_SNAPSHOT || occ.parsed.quantity !== 1
        || occ.costs?.length !== 1 || occ.costs[0]?.amount !== 1000 || !occ.costs[0]?.consumed) return undefined;
    const faction = initialFactionSigilPurchaseScope(occ.sourceId, occ.canonicalId);
    return faction && listing.vendorKey === faction.name && occ.costs[0]?.currencyOrItemId === `currency:standing/${faction.slug}` ? faction : undefined;
}

const initialSigilStorePath = (occ: IndependentOpportunityOccurrence) => occ.canonicalId?.replace(/^items:\/Lotus\//, "/Lotus/StoreItems/");

function repairInitialSigilRank(occ: IndependentOpportunityOccurrence, facts: PassBExportFacts): IndependentOpportunityOccurrence | undefined {
    const faction = occ.dataset === "syndicate_vendor_catalog" && occ.section === "SyndicateVendorOfferings"
        && occ.rankRequired === 0 && readInitialSigilListing(occ);
    if (!faction) return undefined;
    const tag = Object.keys(EXPORT_TAGS).find(tag => EXPORT_TAGS[tag] === faction.slug);
    if (!tag || facts.exportSyndicates?.[tag]?.favours?.filter(row => row.storeItem === initialSigilStorePath(occ)
        && row.requiredLevel === 1 && row.standingCost === 1000 && row.creditsCost === 0).length !== 1) return undefined;
    const page = facts.corpus?.getPageObservation("warframe_wiki", faction.name) ?? null;
    if (!pinned(page, faction.name)) return undefined;
    const section = page.fullAcquisitionSections.find(section => section.headingPath === "Offerings");
    const title = SYNDICATE_RANK_TITLES[faction.syndicateId]?.[1];
    const quote = section?.wikitext.split("\n").find(line => line.startsWith("{{SynOfferBox|")
        && line.endsWith(`|Sigils|${faction.label}|1,000|Rank 1: ${title}}}`));
    return section && quote ? { ...occ, rankRequired: 1, primarySources: [wikiRef(page, section.locator, quote)],
        wikiVendorOffer: { ...occ.wikiVendorOffer!, gate: { kind: "syndicate-rank", id: faction.syndicateId, minimum: 1 } } } : undefined;
}

function readKuvaPriceUpdate(page: WikiPageObservation | null, pattern: RegExp) {
    if (!pinned(page, "Kuva (Resource)")) return undefined;
    const section = page.fullAcquisitionSections.find(section => section.headingPath === "Patch History");
    const update = section?.wikitext.split("{{ver|44.1}}\n")[1]?.split("{{ver|", 1)[0];
    const line = update && pattern.exec(update)?.[0];
    return section && line ? wikiRef(page, section.locator, line) : undefined;
}

function readPublisherWolfBeaconOffer(page: WikiPageObservation | null) {
    if (!pinned(page, "Wolf Beacon")) return undefined;
    const section = page.fullAcquisitionSections.find(section => section.headingPath === "Patch History");
    const quote = /\{\{ver\|43\.5\}\}\n\*'''Permanent Cred Offerings'''\n\n[^\n]+no longer part of the store rotations[^\n]+\n\*\*Wolf Beacon(?=\n)/.exec(section?.wikitext ?? "")?.[0];
    return section && quote ? wikiRef(page, section.locator, quote) : undefined;
}

function wikiRef(observation: WikiObservation & { permanentUrl: string; revid: number; sha256: string }, locator: string,
    excerpt?: string): PassBPrimarySourceRef {
    return { url: observation.permanentUrl, revision: observation.revid, locator, retrievedAtUtc: observation.retrievedAtUtc,
        sha256: observation.sha256, ...(excerpt ? { excerpt } : {}) };
}

type SupplementalFact = Pick<PassBPrimaryOccurrence,
    "section" | "sourceId" | "sourceLabel" | "sourceLocation" | "sourceNodeId" | "sourceVariant" | "gameMode" | "isEvent" | "rawReward" | "costs" | "costsDisposition" | "stage" | "marketBundleTitle" | "primarySources" | "chance" | "chanceSemantics" | "prerequisiteIds" | "availability" | "unknownQuantity">
    & { canonicalId: string; quantity?: number; quantityMax?: number };

function emit(out: PassBPrimaryOccurrence[], { canonicalId, quantity = 1, quantityMax, ...fact }: SupplementalFact): void {
    // The source slot, item and method identify the row independent of order
    // and independently of the shipped route. Multiple distinct fish inputs
    // and bundles paying the same reward must never share this key.
    const poolKey = JSON.stringify([fact.section, fact.sourceId, canonicalId, fact.stage, fact.marketBundleTitle,
        fact.costs?.map(c => [c.currencyOrItemId, c.amount]), ...(fact.sourceVariant ? [fact.sourceVariant] : [])]);
    const hash = createHash("sha256").update(poolKey).digest("hex").slice(0, 24);
    out.push({ ...fact, occurrenceId: `primary:${fact.section}:${hash}`, dataset: "wiki_primary_mechanics", poolKey,
        rawSection: fact.primarySources[0]!.locator, rowIndex: out.length, slotIndex: 0, slotCount: 1,
        parsed: { quantity, ...(quantityMax !== undefined ? { quantityMax } : {}), baseLabel: fact.rawReward }, canonicalId, candidateIds: [canonicalId],
        resolutionStatus: "resolved_exact", resolutionNote: "Exact item and source in retained primary acquisition data." });
}

const platinumCost = (amount: number): OccurrenceCost => ({ kind: "platinum", currencyOrItemId: "currency:platinum", rawLabel: "Platinum", amount, consumed: true });

/** Read the replication price, not the clan's research contribution or the Foundry build price. */
export function readDojoReplicationOffers(params: Pick<PassBSupplementalExtractionParams, "corpus" | "resolver" | "existingOccurrences" | "exportRecipes">): PassBPrimaryOccurrence[] {
    const { corpus, resolver, existingOccurrences = [] } = params;
    const researchTitle = "Module:Research/data", blueprintTitle = "Module:Blueprints/data";
    const researchPage = corpus?.getLuaModule("warframe_wiki", researchTitle) ?? null;
    const blueprintPage = corpus?.getLuaModule("warframe_wiki", blueprintTitle) ?? null;
    if (!corpus || !pinned(researchPage, researchTitle) || !pinned(blueprintPage, blueprintTitle)) return [];
    const out: PassBPrimaryOccurrence[] = [];
    const existingLabOffers = new Map<string, IndependentOpportunityOccurrence[]>();
    for (const occ of existingOccurrences) {
        if (occ.section === "ClanDojoBlueprintReplication" && occ.resolutionStatus === "resolved_exact" && occ.canonicalId
            && !occ.duplicateOfOccurrenceId && occ.costs !== undefined && occ.sourceId !== "data:dojo/research") {
            append(existingLabOffers, occ.canonicalId, occ);
        }
    }
    const research = corpus.getParsedLuaModule<{ Research?: Record<string, { Lab?: string; ReplicationCost?: number }> }>("warframe_wiki", researchTitle);
    type Blueprint = { Name?: string; InternalName?: string; BPCost?: number;
        Parts?: readonly { Name?: string; Type?: string; Cost?: { BPCost?: number } }[] };
    const blueprints = corpus.getParsedLuaModule<{ Blueprints?: Record<string, Blueprint>; Suits?: Record<string, Blueprint> }>("warframe_wiki", blueprintTitle);
    for (const [key, row] of Object.entries(research?.Research ?? {})) {
        const sourceId = row?.Lab && DOJO_LAB_LABEL_TO_SOURCE_ID[foldDisplay(row.Lab)];
        if (!sourceId) continue;
        const label = key.endsWith(" Blueprint") ? key : `${key} Blueprint`;
        const entries = [blueprints?.Blueprints?.[key], blueprints?.Suits?.[key]].filter(bp => bp?.Name === label);
        if (entries.length > 1) continue;
        const bp = entries[0];
        const ghoulsaw = sourceId === "data:dojo/bash-lab" && key.startsWith("Ghoulsaw ") ? blueprints?.Blueprints?.Ghoulsaw : undefined;
        const parts = ghoulsaw?.Parts?.filter(part => part.Type === "Item" && part.Name && key === `Ghoulsaw ${part.Name}`);
        const part = parts?.length === 1 ? parts[0] : undefined;
        // Research.Credits is the clan's research contribution, not the
        // player's replication price. Do not replace an absent BPCost with it.
        const blueprintPrice = bp?.BPCost ?? part?.Cost?.BPCost;
        const amount = row.ReplicationCost ?? blueprintPrice;
        if (amount == null || !Number.isSafeInteger(amount) || amount < 0
            || (blueprintPrice !== undefined && blueprintPrice !== amount)) continue;
        const resolution = bp?.InternalName ? resolver.resolvePath(bp.InternalName)
            : resolver.resolveLabel(label, { preferredNamespace: "items" }).resolution;
        if (resolution.resolutionStatus !== "resolved_exact" || !resolution.canonicalId?.startsWith("items:/Lotus/")
            || resolution.canonicalId.endsWith("Component")) continue;
        const costs: OccurrenceCost[] = amount === 0 ? []
            : [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount, consumed: true }];
        if (existingLabOffers.get(resolution.canonicalId)?.some(occ => passBOpportunitySourceKey(occ) === sourceId
            && occ.parsed.quantity === 1 && (occ.parsed.quantityMax ?? 1) === 1
            && offerCostSignature(occ.costs) === offerCostSignature(costs))) continue;
        const primarySources = [wikiRef(researchPage, `${researchTitle}#${key}`, `${label} — ${row.Lab} Lab` +
            (row.ReplicationCost === undefined ? "" : `; replication: ${amount.toLocaleString("en-US")} Credits`))];
        if (bp) primarySources.push(wikiRef(blueprintPage, `${blueprintTitle}#${key}`,
            bp.BPCost === undefined ? label : `${label} — ${bp.BPCost.toLocaleString("en-US")} Credits (BPCost)`));
        else if (part) primarySources.push(wikiRef(blueprintPage, `${blueprintTitle}#Blueprints[Ghoulsaw].Parts[${part.Name}].Cost.BPCost`,
            `${label} — ${amount.toLocaleString("en-US")} Credits (BPCost)`));
        emit(out, { section: "WikiClanResearch", sourceId, sourceLabel: `Clan Dojo (${row.Lab})`, rawReward: label,
            canonicalId: resolution.canonicalId, chance: null, chanceSemantics: "vendor_offer", costs, primarySources });
    }
    if (!params.exportRecipes) return out;
    const resourceTitle = "Module:Resources/data";
    const resourceModule = corpus.getLuaModule("warframe_wiki", resourceTitle);
    if (!pinned(resourceModule, resourceTitle)) return out;
    const resources = corpus.getParsedLuaModule<{ Resources?: Record<string, { InternalName?: string; Type?: string }> }>("warframe_wiki", resourceTitle)?.Resources;
    const recipesByResult = Map.groupBy(Object.entries(params.exportRecipes).filter(([, recipe]) =>
        recipe.excludeFromMarket && recipe.resultType && recipe.num), ([, recipe]) => `${recipe.resultType}|${recipe.num}`);
    for (const [title, lab] of [["Squad Ammo Restore", "Chem"], ["Squad Energy Restore", "Energy"],
        ["Squad Health Restore", "Bio"], ["Squad Shield Restore", "Energy"]] as const) {
        const page = corpus.getPageObservation("warframe_wiki", title);
        if (!pinned(page, title)) continue;
        const sourceId = DOJO_LAB_LABEL_TO_SOURCE_ID[lab.toLowerCase()]!;
        for (const size of ["Medium", "Large"] as const) {
            const label = `${title} (${size})`;
            const resource = resources?.[label];
            const section = page.fullAcquisitionSections.find(s => s.headingPath === `Acquisition > ${size}`);
            if (resource?.Type !== "Gear" || !resource.InternalName || !section) continue;
            const scope = `[[Research/${lab} Lab|${lab} Lab]]`;
            for (const batch of size === "Medium" ? [1, 10] : [100]) {
                const key = batch === 1 ? label : `${label} x ${batch}`;
                const wikiLab = research?.Research?.[key]?.Lab;
                const recipes = recipesByResult.get(`${resource.InternalName}|${batch}`);
                if (!wikiLab || DOJO_LAB_LABEL_TO_SOURCE_ID[foldDisplay(wikiLab)] !== sourceId || recipes?.length !== 1) continue;
                const path = recipes[0]![0];
                const result = resolver.resolvePath(path);
                if (result.resolutionStatus !== "resolved_exact" || !result.canonicalId || !path.startsWith("/Lotus/Weapons/ClanTech/")) continue;
                const candidate = section.wikitext.split("\n").find(line => line.includes(scope)
                    && (size === "Medium" ? line.includes(`1x and 10x ${label} can be acquired`) : /^The reusable '''100\s*x /.test(line)));
                const mediumPrice = /They can be replicated \(bought\) for \{\{cc\|([\d,]+)\}\} \(1x\) and \{\{cc\|([\d,]+)\}\} \(10x\)\.$/.exec(candidate ?? "");
                const largeTemplate = size === "Large" && candidate ? /^\s*\{\{BuildRequire\b([\s\S]*?)\}\}/
                    .exec(section.wikitext.slice(section.wikitext.indexOf(candidate) + candidate.length))?.[1] : undefined;
                const largePrice = largeTemplate && !/^\|blueprintunit\s*=/m.test(largeTemplate)
                    ? /^\|blueprint\s*=\s*([\d,]+)\s*$/m.exec(largeTemplate) : null;
                const printed = size === "Medium" ? mediumPrice?.[batch === 1 ? 1 : 2] : largePrice?.[1];
                const price = Number(printed?.replaceAll(",", ""));
                if (!candidate || (printed === undefined ? size !== "Large" || !largeTemplate : !Number.isSafeInteger(price) || price <= 0)) continue;
                const costs: OccurrenceCost[] = printed === undefined ? []
                    : [{ kind: "credits", currencyOrItemId: "currency:credits", rawLabel: "Credits", amount: price, consumed: true }];
                if (printed !== undefined && existingLabOffers.get(result.canonicalId)?.some(occ => passBOpportunitySourceKey(occ) === sourceId
                    && offerCostSignature(occ.costs) === offerCostSignature(costs))) continue;
                emit(out, { section: "WikiClanResearch", sourceId, sourceLabel: `Clan Dojo (${lab} Lab)`, rawReward: `${batch}x ${label} Blueprint`,
                    canonicalId: result.canonicalId, chance: 1, chanceSemantics: "vendor_offer", costs, costsDisposition: printed === undefined ? "unknown" : "known",
                    prerequisiteIds: [PR.CLAN_DOJO], availability: "current",
                    primarySources: [wikiRef(page, section.locator, largePrice ? `${candidate}\n${largePrice[0].trim()}` : candidate),
                        wikiRef(researchPage, `${researchTitle}#Research[${key}].Lab`, `${key} — ${wikiLab} Lab`)],
                });
            }
        }
    }
    return out;
}

export function nightwaveListingField(label: string, amount: number | null | undefined, evergreen: boolean): string {
    return `${label}: ${amount} Nightwave Cred${evergreen ? "; always available" : "; rotating"}`;
}

const NIGHTWAVE_HEADINGS: Readonly<Record<string, number | null>> = {
    "Weapon Blueprints (50 each)": 50,
    "Alternate Helmets Blueprints (35 each)": 35,
    "Weapon Skin Blueprints": null,
};

export interface NightwaveBlueprintOffer {
    label: string;
    amount: number;
    evergreen: boolean;
    ref: PassBPrimarySourceRef;
}

export function* readNightwaveBlueprintOffers(page: WikiPageObservation | null): Generator<NightwaveBlueprintOffer> {
    if (!pinned(page, NIGHTWAVE_OFFERINGS)) return;
    for (const section of page.fullAcquisitionSections) {
        if (!Object.hasOwn(NIGHTWAVE_HEADINGS, section.headingPath)) continue;
        const defaultCreds = NIGHTWAVE_HEADINGS[section.headingPath];
        for (const line of section.wikitext.split("\n")) {
            const galleryRow = /^[^|]+\.(?:png|jpg|webp)\s*\|link=([^|]+)\|(.+)$/i.exec(line.trim());
            if (!galleryRow) continue;
            const target = galleryRow[1]!.trim();
            const [caption, price] = galleryRow[2]!.split(/<br\s*\/?>/i, 2);
            const unmarked = caption!.replaceAll("'''", "").trim();
            const label = `${target} Blueprint`;
            if (unmarked !== `[[${target}|${label}]]` && unmarked !== `{{Weapon|${target}}} Blueprint`) continue;
            const amount = price === undefined ? defaultCreds : Number(/^\{\{Nc\|(\d+)\}\}$/i.exec(price.trim())?.[1]);
            if (amount == null || !Number.isSafeInteger(amount) || amount <= 0 || (defaultCreds != null && amount !== defaultCreds)) continue;
            const evergreen = section.wikitext.includes("Names in '''bold''' indicate the item is always available.") && caption!.includes("'''");
            yield { label, amount, evergreen, ref: wikiRef(page, section.locator, `${section.headingPath}\n${line}`) };
        }
    }
}

function extractNightwave(params: PassBSupplementalExtractionParams, out: PassBPrimaryOccurrence[]): void {
    for (const { label, amount, evergreen, ref } of readNightwaveBlueprintOffers(params.corpus?.getPageObservation("warframe_wiki", NIGHTWAVE_OFFERINGS) ?? null)) {
        const { resolution } = params.resolver.resolveLabel(label, { preferredNamespace: "items", sourceKey: NIGHTWAVE_SOURCE });
        if (resolution.resolutionStatus !== "resolved_exact" || !resolution.canonicalId?.startsWith("items:/Lotus/")) continue;
        emit(out, { section: "NightwaveCredOfferings", sourceId: NIGHTWAVE_SOURCE, sourceLabel: "Nightwave Cred Offerings",
            rawReward: label, canonicalId: resolution.canonicalId, chance: null, chanceSemantics: "vendor_offer",
            ...(evergreen ? { stage: EVERGREEN_OFFER } : {}),
            costs: [{ kind: "currency", currencyOrItemId: "currency:nightwave-cred", rawLabel: "Nightwave Cred", amount, consumed: true }],
            primarySources: [ref] });
    }
}

function extractTribute(params: PassBSupplementalExtractionParams, out: PassBPrimaryOccurrence[]): void {
    const { corpus, resolver, exportRecipes, exportWeapons, exportWarframes, dailyTributeWeaponSnapshot, marketWarframeSnapshot } = params;
    const page = corpus?.getPageObservation("warframe_wiki", "Daily Tribute") ?? null;
    if (!pinned(page, "Daily Tribute") || !("fullAcquisitionSections" in page) || !exportRecipes) return;
    const rewards = page.fullAcquisitionSections.find(s => s.headingPath === "Rewards");
    const rule = rewards?.wikitext.split("\n").find(line =>
        line === "*³Only blueprints purchaseable from the [[Market]] for standard weapons or Warframes that a player does ''not'' already have full mastery on can be awarded.");
    const pool = "|Random [[Warframe]] or [[Weapon]] [[Blueprint]]³ || 1 || —";
    if (!rule || !rewards?.wikitext.split("\n").includes(pool)) return;
    const primarySources = [wikiRef(page, rewards.locator, `${pool}\n${rule}`)];
    for (const type of ["Weapon", "Warframe"] as const) {
        const snapshot = type === "Weapon" ? dailyTributeWeaponSnapshot : marketWarframeSnapshot;
        const revision = type === "Weapon" ? dailyTributeWeaponSnapshot?.wikiRevision : marketWarframeSnapshot?.dailyTributeRevision;
        if (snapshot?.schemaVersion !== 1 || revision !== page.revid) continue;
        for (const entry of snapshot.entries) {
            if (!entry.itemId.startsWith("items:/Lotus/")) continue;
            const path = entry.itemId.slice(6);
            const recipe = exportRecipes[path];
            const result = (type === "Weapon" ? exportWeapons : exportWarframes)?.[entry.result];
            if (recipe?.resultType !== entry.result || recipe.excludeFromMarket || !Number.isSafeInteger(recipe.creditsCost)
                || recipe.creditsCost! <= 0 || ("price" in entry && recipe.creditsCost !== entry.price) || result?.variantType !== "VT_NORMAL"
                || (type === "Weapon" ? !["Melee", "Pistols", "LongGuns", "SpaceGuns", "SpaceMelee"].includes(result.productCategory ?? "")
                    : result.productCategory !== "Suits")) continue;
            const identity = resolver.resolvePath(path);
            if (identity.resolutionStatus !== "resolved_exact" || identity.canonicalId !== entry.itemId) continue;
            emit(out, { section: "DailyTributeEligibleBlueprints", sourceId: "data:system/daily-tribute",
                sourceLabel: `Daily Tribute (Eligible Unmastered Market ${type} Blueprint)`, canonicalId: entry.itemId,
                rawReward: entry.name, chance: null, chanceSemantics: "table_slot", primarySources });
        }
    }
}

function extractTennoGen(params: PassBSupplementalExtractionParams, out: PassBPrimaryOccurrence[]): void {
    const { tennoGenSnapshots, exportCustoms, resolver } = params;
    if (!tennoGenSnapshots || !exportCustoms) return;
    for (const snapshot of tennoGenSnapshots) {
        if (snapshot.schemaVersion !== 1 || snapshot.officialGuide !== "https://www.warframe.com/en/news/tennogen-101") continue;
        for (const e of snapshot.entries) {
            if (!e.itemId.startsWith("items:/Lotus/") || !Number.isSafeInteger(e.revision) || e.revision <= 0
                || !Number.isSafeInteger(e.consolePlatinum) || e.consolePlatinum <= 0
                || exportCustoms[e.itemId.slice(6)]?.platinumCost !== e.consolePlatinum) continue;
            const identity = resolver.resolvePath(e.itemId.slice(6));
            if (identity.resolutionStatus !== "resolved_exact" || identity.canonicalId !== e.itemId) continue;
            const ref = { url: `https://wiki.warframe.com/w/index.php?oldid=${e.revision}`, revision: e.revision, locator: `${e.name}#Acquisition` };
            const common = { section: "TennoGenPlatformOffers", canonicalId: e.itemId, rawReward: e.name, chance: 1,
                chanceSemantics: "market_offer" as const, primarySources: [ref] };
            emit(out, { ...common, sourceId: "data:market/tennogen-steam", sourceLabel: "Steam Market (PC TennoGen)" });
            emit(out, { ...common, sourceId: "data:market/tennogen-non-pc", sourceLabel: "In-Game Market (Licensed Non-PC TennoGen)",
                costs: [platinumCost(e.consolePlatinum)] });
            const bundle = e.bundle;
            if (bundle?.listingConfirmed && bundle.name && Number.isSafeInteger(bundle.revision) && bundle.revision > 0
                && Number.isSafeInteger(bundle.price) && bundle.price > 0 && e.componentPrice === e.consolePlatinum) {
                emit(out, { ...common, sourceId: "data:market/tennogen-non-pc", sourceLabel: `In-Game Market — ${bundle.name} (Licensed Non-PC)`,
                    marketBundleTitle: bundle.name, costs: [platinumCost(bundle.price)], primarySources: [ref, {
                        url: `https://wiki.warframe.com/w/index.php?oldid=${bundle.revision}`, revision: bundle.revision, locator: bundle.name,
                    }] });
            }
        }
    }
}

const FISH_PRODUCT_TABLES = {
    "Plains of Eidolon Fish Products": { region: "Eidolon", source: "cetus", vendor: "Hai-Luk", place: "Cetus", hub: PR.HUB_CETUS, servos: false,
        headers: ["Name (size)", "Reputation Gain", "Meat", "Scales", "Oil", "Special part"] },
    "Orb Vallis Fish Products": { region: "Solaris", source: "fortuna", vendor: "The Business", place: "Fortuna", hub: PR.HUB_FORTUNA, servos: true,
        headers: ["Name (size)", "Reputation Gain", "Scrap", "Special part"] },
    "Cambion Drift Fish Products": { region: "Deimos", source: "deimos", vendor: "Daughter", place: "Necralisk", hub: PR.HUB_NECRALISK, servos: false,
        headers: ["Name (size)", "Benign Infested Tumor", "Ferment Bladder", "Tubercular Gill System", "Special parts", "Special parts"] },
} as const;
const fishProcessingSource = (hub: string) => `data:fishing/${hub}/processing`;
const FISH_PROCESSING_SCOPES = new Map(Object.values(FISH_PRODUCT_TABLES).map(scope => [fishProcessingSource(scope.source), scope]));

function extractFish(params: PassBSupplementalExtractionParams, out: PassBPrimaryOccurrence[]): void {
    const page = params.corpus?.getPageObservation("warframe_wiki", "Fishing") ?? null;
    if (!pinned(page, "Fishing") || !("fullAcquisitionSections" in page)) return;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === "Products");
    if (!section) return;
    const { resolver } = params;
    for (const table of parseWikitextTables(section.wikitext, section.locator)) {
        if (!table.caption || !Object.hasOwn(FISH_PRODUCT_TABLES, table.caption)) continue;
        const format = FISH_PRODUCT_TABLES[table.caption as keyof typeof FISH_PRODUCT_TABLES];
        if (table.headers.length !== format.headers.length || format.headers.some((header, i) => table.headers[i] !== header)) continue;
        const prefix = `items:/Lotus/Types/Items/Fish/${format.region}/`;
        const sourceId = fishProcessingSource(format.source);
        type FishProduct = { label: string; quantity: number; proof: PassBPrimarySourceRef };
        const speciesByName = new Map<string, { candidates: readonly string[]; sizeCodes: string; yieldsBySize: Map<number, FishProduct[]> } | null>();
        for (const row of table.rows) {
            const name = /^\[\[([^|\]]+)\]\] \(([SMLBA])\)$/.exec(row.rawCells[0]?.trim() ?? "");
            if (!name) continue;
            const species = name[1]!;
            let speciesData = speciesByName.get(species);
            if (speciesData === undefined) {
                const speciesPage = params.corpus?.getPageObservation("warframe_wiki", species) ?? null;
                speciesData = null;
                if (pinned(speciesPage, species) && "fullAcquisitionSections" in speciesPage) {
                    const tierCodes: [string, string, string] = ["", "", ""];
                    const yieldsBySize = new Map<number, FishProduct[]>();
                    for (const cell of readWikiFishSpeciesDissection(speciesPage)) {
                        const tier = cell.grade === "Small" || cell.grade === "Basic" ? 0
                            : cell.grade === "Medium" || cell.grade === "Adorned" ? 1 : 2;
                        tierCodes[tier] = cell.sizeCode;
                        append(yieldsBySize, tier, { label: cell.product, quantity: cell.quantity,
                            proof: wikiRef(speciesPage, cell.locator, cell.excerpt) });
                    }
                    if (tierCodes.every(Boolean)) {
                        const candidates = resolver.resolveLabel(species, { preferredNamespace: "items" }).resolution.candidateIds;
                        speciesData = { candidates, sizeCodes: tierCodes.join(""), yieldsBySize };
                    }
                }
                speciesByName.set(species, speciesData);
            }
            if (!speciesData) continue;
            const size = speciesData.sizeCodes.indexOf(name[2]!);
            const products = speciesData.yieldsBySize.get(size);
            if (!products) continue;
            let fishId: string | undefined;
            for (const id of speciesData.candidates) {
                if (!id.startsWith(prefix)) continue;
                const leaf = id.slice(prefix.length);
                if (!/^[a-z0-9]+$/i.test(leaf) || !/(?:Item|ItemMedium|ItemLarge)$/.test(leaf)) continue;
                const tier = /(?:MediumItem|ItemMedium)$/.test(leaf) ? 1 : /(?:LargeItem|ItemLarge)$/.test(leaf) ? 2 : 0;
                if (tier !== size) continue;
                if (fishId) { fishId = undefined; break; }
                fishId = id;
            }
            if (!fishId || resolver.resolvePath(fishId.slice(6)).canonicalId !== fishId) continue;
            const consumed: OccurrenceCost = { kind: "item", currencyOrItemId: fishId, amount: 1, rawLabel: row.cells[0]!, consumed: true };
            for (const { label, quantity, proof } of products) {
                const { resolution } = resolver.resolveLabel(label, { preferredNamespace: "items" });
                if (resolution.resolutionStatus !== "resolved_exact" || !resolution.canonicalId?.startsWith(`${prefix}FishParts/`)
                    || !Number.isSafeInteger(quantity)) continue;
                emit(out, { section: "FishingDismantlingProducts", sourceId, sourceLabel: `${format.vendor} Fish Dismantling`,
                    stage: `Process ${species} with ${format.vendor}`, rawReward: label, canonicalId: resolution.canonicalId,
                    quantity, chance: 1, chanceSemantics: "deterministic", costs: [consumed], primarySources: [proof] });
            }
        }
    }
}

export const ACRITHIS_SOURCE = "data:vendor/duviri/acrithis";
export const ACRITHIS_DAILY_SCENE_STAGE = "Daily Captura offering";
export const HUNHOW_SOURCE = "data:vendor/uranus-proxima/hunhow";

export function* readAcrithisDailyScenes(page: WikiPageObservation | null) {
    if (!pinned(page, "Acrithis")) return;
    const wares = page.fullAcquisitionSections.find(section => section.headingPath === "Offerings > Wares");
    const gallery = /^;;\[\[Captura\]\]s \(1 of below\)\n<gallery[^\n]*>\n([\s\S]*?)^<\/gallery>/m;
    if (!wares?.wikitext.includes(";Daily Rotation\nResets everyday UTC 0:00")) return;
    const lines = gallery.exec(wares.wikitext)?.[1]?.trimEnd().split("\n");
    if (!lines) return;
    for (const [index, line] of lines.entries()) {
        const label = /^[^|]+\.png\|([^|]+ Scene)$/.exec(line)?.[1];
        if (label) yield { label, ref: wikiRef(page, `${wares.locator}:gallery[Capturas].row[${index}]`,
            `Daily Rotation — [[Captura]]s (1 of below)\n${line}`) };
    }
}

export function* readSyandanaBundleOffers(page: WikiPageObservation | null) {
    if (!pinned(page, "Syandana")) return;
    for (const section of page.fullAcquisitionSections) {
        if (section.headingPath !== "Market" && section.headingPath !== "Market > Bundle-exclusive") continue;
        for (const table of parseWikitextTables(section.wikitext, section.locator)) {
            if (table.headers.length !== 3 || table.headers[0] !== "Syandana" || table.headers[1] !== "Flavor Text"
                || table.headers[2] !== (section.headingPath === "Market" ? "Acquisition" : "Bundle")) continue;
            for (const row of table.rows) {
                const item = row.rawCells[0]?.trim();
                const label = item?.match(/^\[\[File:[^\n]+\]\]<br\s*\/?\s*>\s*\[\[([^\]|]+)(?:\|[^\]]+)?\]\]$/i)?.[1];
                const listing = row.rawCells[2]?.trim();
                if (!label || !listing) continue;
                const offer = /^Purchaseable from the \[\[Market\]\] for \{\{pc\|[\d,]+\}\}, or as a bundled item from \[\[([^\]|]+)\]\] for \{\{pc\|([\d,]+)\}\}\.$/i.exec(listing)
                    ?? /^Only obtainable by purchasing the \[\[([^\]|]+)\]\] from the \[\[Market\]\] for \{\{pc\|([\d,]+)\}\}\.$/i.exec(listing);
                if (!offer) continue;
                const amount = Number(offer[2]!.replaceAll(",", ""));
                if (Number.isSafeInteger(amount) && amount > 0) yield { label, title: offer[1]!, amount,
                    ref: wikiRef(page, row.locator, `${item}\n${listing}`) };
            }
        }
    }
}

const SIMARIS_MILESTONE_RECIPES: Readonly<Record<string, string>> = {
    Zenistar: "SundialAxeBlueprint", Azima: "SundialPistolBlueprint", Zenith: "SundialRifleBlueprint", "Sigma & Octantis": "SundialSwordBoardBlueprint",
};
export const ORVIUS_RECIPE_ID = "items:/Lotus/Types/Recipes/Weapons/TeshinGlaiveBlueprint";
export const HOMBASK_WASTE_EXTRACTORS_ID = "items:/Lotus/Types/Items/ShipDecos/ZarimanApartment/ZARxPrpGarbageBinB";
export const SHEDU_BLUEPRINT = "items:/Lotus/Types/Recipes/Weapons/SheduHeavyWeaponBlueprint";
const SHEDU_WEAPON = "items:/Lotus/Weapons/Sentients/Shedu/SheduHeavyWeapon";
const ORVIUS_STORE_PATH = "/Lotus/StoreItems/Types/Recipes/Weapons/TeshinGlaiveBlueprint";

function simarisRebuyScope(vendor: string, label: string, itemId: string | null, prerequisite: string | undefined) {
    if (vendor !== "Cephalon Simaris" || !label.endsWith(" Blueprint")) return undefined;
    const title = label.slice(0, -" Blueprint".length);
    if (title === "Machete" && itemId === MACHETE_BLUEPRINT && prerequisite === undefined)
        return { title, id: "previously_obtained_machete" };
    if (title === "Vitrica" && itemId === "items:/Lotus/Types/Recipes/Weapons/NWOrokinSwordBlueprint"
        && prerequisite === "Defeat Glassmaker") return { title, id: "defeated_nihil" };
    const file = SIMARIS_MILESTONE_RECIPES[title];
    if (file && itemId === `items:/Lotus/Types/Recipes/Weapons/${file}` && prerequisite === "Daily Tribute")
        return { title, id: `daily_tribute_claimed_${title.toLowerCase().replace(/[^a-z]+/g, "_")}` };
    return undefined;
}

export function readSimarisRebuyUnlock(corpus: Pick<OnlineAcquisitionCorpus, "getPageObservation"> | null,
    label: string, itemId: string | null, prerequisite: string | undefined) {
    const scope = simarisRebuyScope("Cephalon Simaris", label, itemId, prerequisite);
    if (!scope || !corpus) return undefined;
    const page = corpus.getPageObservation("warframe_wiki", scope.title);
    if (!pinned(page, scope.title)) return undefined;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === "Acquisition");
    const lines = section?.wikitext.split("\n");
    if (scope.title === "Machete") {
        const proof = lines?.find(line => line === "First acquisition is through Daily Tribute. Then the Machete's blueprint can be bought from [[Cephalon Simaris]] offerings for {{sc|100,000}}.");
        return section && proof ? { ...scope, ref: wikiRef(page, section.locator, proof) } : undefined;
    }
    const access = prerequisite === "Daily Tribute" ? lines?.find(line => line.includes("exclusive to the [[Daily Tribute]] system")
        && line.includes("until chosen as the Milestone reward"))
        : lines?.find(line => line.startsWith("The Vitrica's blueprint was obtained after defeating [[Nihil]]"));
    const price = lines?.find(line => line.startsWith("Additional blueprints can be bought from [[Cephalon Simaris]] for {{sc|100,000}}"));
    if (!section || !access || !price) return undefined;
    return { id: scope.id, title: scope.title, ref: wikiRef(page, section.locator, `${access}\n${price}`) };
}

export function readSimarisSheduBlueprint(page: WikiPageObservation | null,
    favours: readonly ExportFavourObservation[] | undefined): PassBPrimarySourceRef | undefined {
    if (!pinned(page, "Cephalon Simaris") || favours?.filter(row => row.storeItem === "/Lotus/StoreItems/Types/Recipes/Weapons/SheduHeavyWeaponBlueprint"
        && row.standingCost === 100000 && row.creditsCost === 0 && row.requiredLevel === 0).length !== 1) return undefined;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === "Offerings");
    const quote = section?.wikitext.split("\n").find(line => line === "{{SynOfferBox|Shedu.png|Shedu|Shedu Blueprint|100,000|Complete Erra (Quest)|blueprint=t}}");
    return section && quote ? wikiRef(page, section.locator, quote) : undefined;
}

export function readFassResidueIdentity(corpus: Pick<OnlineAcquisitionCorpus, "getLuaModule" | "getParsedLuaModule"> | null): PassBPrimarySourceRef | undefined {
    const title = "Module:Resources/data";
    const page = corpus?.getLuaModule("warframe_wiki", title) ?? null;
    if (!corpus || !pinned(page, title)) return undefined;
    const resource = corpus.getParsedLuaModule<{ Resources?: Record<string, { InternalName?: string; Name?: string; Type?: string }> }>("warframe_wiki", title)
        ?.Resources?.["Fass Residue"];
    if (resource?.Name !== "Fass Residue" || resource.Type !== "Resource" || `items:${resource.InternalName}` !== FASS_RESIDUE_ID) return undefined;
    return wikiRef(page, `${title}#Resources[Fass Residue].InternalName`, `Fass Residue — ${resource.InternalName}`);
}

export function readHombaskWasteExtractorsProof(page: WikiPageObservation | null,
    favours: readonly ExportFavourObservation[] | undefined): PassBPrimarySourceRef | undefined {
    if (!pinned(page, "Hombask") || favours?.filter(row =>
        row.storeItem === "/Lotus/StoreItems/Types/Items/ShipDecos/ZarimanApartment/ZARxPrpGarbageBinB"
        && row.standingCost === 5000 && row.creditsCost === 0 && row.requiredLevel === 2).length !== 1) return undefined;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === "Offerings > Dormizone Items");
    const line = section?.wikitext.split("\n").find(text => text ===
        "{{SynOfferBox|ZarimanWasteExtractors.png|Dormizone|Zariman Waste Extractors (3)|5,000|Rank 2: Watcher}}");
    return section && line ? wikiRef(page, section.locator, line) : undefined;
}

export function readOrviusStandingProof(page: WikiPageObservation | null): PassBPrimarySourceRef | undefined {
    if (!pinned(page, "Orvius")) return undefined;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === "Characteristics");
    const line = section?.wikitext.split("\n").find(text => text.startsWith("{{Acquisition|The blueprint is rewarded on completion of [[The War Within]]. Additional blueprints can be bought from [[Cephalon Simaris]] for {{sc|100,000}}."));
    return section && line ? wikiRef(page, section.locator, line) : undefined;
}

export function readAcrithisKuvaProof(page: WikiPageObservation | null): PassBPrimarySourceRef | undefined {
    if (!pinned(page, "Kuva (Resource)")) return undefined;
    const section = page.fullAcquisitionSections.find(s => s.headingPath === "Patch History");
    const proof = /^\{\{ver\|44\.1\}\}\n\*Reduced the currency cost for Kuva bundles across various Vendors:\n\*\*Acrithis’ Wares: *\n\*\*\*Increased to 10,000 Kuva for 10 Pathos Clamps \(was 5,000 for 10\)\.$/m.exec(section?.wikitext ?? "");
    return section && proof ? wikiRef(page, section.locator, proof[0]) : undefined;
}

/** Fornax Arcanes are sold by Helamek for Standing, not Chips. */
export function readHelamekStandingOffers(params: Pick<PassBSupplementalExtractionParams, "corpus" | "resolver">): PassBPrimaryOccurrence[] {
    const out: PassBPrimaryOccurrence[] = [];
    const { corpus, resolver } = params;
    const fornax = corpus?.getPageObservation("warframe_wiki", "Fornax") ?? null;
    if (!pinned(fornax, "Fornax")) return out;
    const lead = fornax.fullAcquisitionSections.find(s => s.headingPath === "Lead");
    const access = "Access to Fornax requires completion of the [[Tau (Quest)|Tau]] quest.";
    if (!lead?.wikitext.split("\n").includes(access)) return out;
    const gate = wikiRef(fornax, lead.locator, access);
    for (const label of ["Melee Scourge", "Secondary Dauntless", "Shotgun Chipflip", "Arcane Transposition"]) {
        const page = corpus?.getPageObservation("warframe_wiki", label) ?? null;
        if (!pinned(page, label)) continue;
        const section = page.fullAcquisitionSections.find(s => s.headingPath === "Acquisition");
        const line = section?.wikitext.split("\n").find(line => line.startsWith("*Can also be purchased from [[Helamek]] of the {{Faction|Fornax Alliance}} in the [[Elder Rustgarden]] for {{Sc|5,000}}."));
        if (!section || !line) continue;
        const sourceId = "data:vendor/tau/helamek";
        const { resolution } = resolver.resolveLabel(label, { preferredNamespace: "mods", sourceKey: sourceId });
        if (resolution.resolutionStatus !== "resolved_exact" || !resolution.canonicalId?.startsWith("mods:/Lotus/Upgrades/CosmeticEnhancers/")) continue;
        emit(out, { section: "HelamekStandingOffers", sourceId, sourceLabel: "Helamek", sourceLocation: "Elder Rustgarden", rawReward: label,
            canonicalId: resolution.canonicalId, chance: 1, chanceSemantics: "vendor_offer", availability: "current", costsDisposition: "known",
            costs: [{ kind: "standing", currencyOrItemId: "currency:standing/fornax-alliance", rawLabel: "Fornax Alliance Standing", amount: 5000, consumed: true }],
            prerequisiteIds: [PR.TAU_QUEST], primarySources: [wikiRef(page, section.locator, line), gate],
        });
    }
    return out;
}

/** Separate the mission's two difficulty payouts from the unpublished targeting roll. */
export function readConstellationTalentPayouts({ corpus, resolver }: Pick<PassBSupplementalExtractionParams, "corpus" | "resolver">): PassBPrimaryOccurrence[] {
    const resourcePath = "/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/";
    const out: PassBPrimaryOccurrence[] = [];
    for (const [name, mission, slug, item, target] of [
        ["Emerald Talent", "The Kuva Wytch", "the-kuva-wytch", "AshFavor", "Orowyrm"],
        ["Crimson Talent", "Scoria's Angel", "scorias-angel", "GarudaFavor", "Ramsled"],
    ] as const) {
        const page = corpus?.getPageObservation("warframe_wiki", name) ?? null;
        if (!pinned(page, name) || !page.fullAcquisitionSections) continue;
        const section = page.fullAcquisitionSections.find(s => s.headingPath === "Acquisition");
        const lines = section?.wikitext.split("\n");
        const gate = lines?.find(line => line.startsWith(`After completing [[Jade Shadows: Constellations]], [[${mission}]] node becomes available.`));
        const completion = lines?.find(line => line.startsWith(`* Completing [[${mission}]], [[Uranus Proxima]] will reward `));
        const amounts = completion && /will reward '''(\d+) - (\d+)''' \{\{Resource\|(Emerald Talent|Crimson Talent)\}\} \('''(\d+) - (\d+)''' in \[\[The Steel Path\]\]\)\.$/.exec(completion);
        const identity = resolver.resolvePath(resourcePath + item);
        if (!section || !gate || !amounts || !completion || amounts[3] !== name || identity.resolutionStatus !== "resolved_exact"
            || identity.canonicalId !== `items:${resourcePath}${item}`) continue;
        const sourceId = `data:node/uranus/${slug}`;
        const base = { canonicalId: identity.canonicalId, section: "ConstellationTalentPayouts", rawReward: name, sourceId, sourceNodeId: sourceId,
            sourceLabel: mission, sourceLocation: `Uranus Proxima - ${mission}`, gameMode: "Skirmish", isEvent: false,
            prerequisiteIds: [PR.JADE_SHADOWS_CONSTELLATIONS], availability: "current" } as const;
        const printed = [wikiRef(page, section.locator, `${gate}\n${completion}`)];
        for (const [mode, min, max] of [["Normal", amounts[1], amounts[2]], ["Steel Path", amounts[4], amounts[5]]] as const) {
            emit(out, { ...base, sourceVariant: mode, stage: "Complete the Railjack mission", quantity: Number(min), quantityMax: Number(max),
                chance: 1, chanceSemantics: "deterministic", primarySources: printed,
                prerequisiteIds: mode === "Steel Path" ? [...base.prerequisiteIds, PR.ACTIVITY_STEEL_PATH] : base.prerequisiteIds });
        }
        const targeting = lines?.find(line => line.startsWith(`* Additional {{Resource|${name}}}`)
            && line.endsWith(`can be rewarded by taking down all targets during the [[${target}]] transition phase.`));
        if (targeting) emit(out, { ...base, sourceVariant: `${target} targeting`, stage: "taking down all targets", unknownQuantity: true,
            chance: null, chanceSemantics: "independent_roll", primarySources: [wikiRef(page, section.locator, `${gate}\n${targeting}`)] });
    }
    return out;
}

/** Extract primary corpus rows before any comparison with the shipped routes. */
export function extractSupplementalPrimaryOccurrences(params: PassBSupplementalExtractionParams): PassBPrimaryOccurrence[] {
    const out: PassBPrimaryOccurrence[] = [];
    const title = "Crystal Bastion Collection";
    const page = params.corpus?.getPageObservation("warframe_wiki", title) ?? null;
    if (pinned(page, title) && "fullAcquisitionSections" in page) {
        const offer = readWikiMarketBundleOffer(page, title, "Citrine");
        const identity = params.resolver.resolvePath("/Lotus/Powersuits/Geode/Geode");
        if (offer && identity.resolutionStatus === "resolved_exact" && identity.canonicalId === "items:/Lotus/Powersuits/Geode/Geode") {
            emit(out, { section: "MarketBundle", sourceId: "data:market/platinum", sourceLabel: `In-Game Market — ${title}`,
                canonicalId: identity.canonicalId, rawReward: "Citrine", marketBundleTitle: title, chance: 1,
                chanceSemantics: "market_offer", costs: [platinumCost(offer.amount)],
                primarySources: [wikiRef(page, `${title}#Acquisition`, `${offer.contents}\n${offer.listing}`)] });
        }
    }
    out.push(...readDojoReplicationOffers(params), ...readHelamekStandingOffers(params), ...readConstellationTalentPayouts(params));
    for (const { name, itemPath, sourceId, gameMode, prerequisiteIds, primarySources } of readLaboratoryEximusPickups(params.corpus)) {
        const resolved = params.resolver.resolvePath(itemPath);
        if (resolved.resolutionStatus !== "resolved_exact" || resolved.canonicalId !== `items:${itemPath}`) continue;
        emit(out, { section: "LaboratoryEximusRegionalPickups", canonicalId: resolved.canonicalId, rawReward: name, sourceId,
            sourceNodeId: sourceId, sourceLabel: LAB_EXIMUS_LOCATION, sourceLocation: LAB_EXIMUS_LOCATION, stage: LAB_EXIMUS_STAGE,
            gameMode, prerequisiteIds, primarySources, unknownQuantity: true, chance: null, chanceSemantics: "independent_roll", availability: "current" });
    }
    extractNightwave(params, out);
    extractTribute(params, out);
    extractTennoGen(params, out);
    extractFish(params, out);
    for (const { label, ref } of readAcrithisDailyScenes(params.corpus?.getPageObservation("warframe_wiki", "Acrithis") ?? null)) {
        const { resolution } = params.resolver.resolveLabel(label, { preferredNamespace: "items", sourceKey: ACRITHIS_SOURCE });
        if (resolution.resolutionStatus !== "resolved_exact" || !resolution.canonicalId?.startsWith("items:/Lotus/")) continue;
        emit(out, { section: "AcrithisDailyScenes", sourceId: ACRITHIS_SOURCE, sourceLabel: "Acrithis", rawReward: label,
            canonicalId: resolution.canonicalId, chance: 1, chanceSemantics: "vendor_offer", availability: "rotating",
            stage: ACRITHIS_DAILY_SCENE_STAGE, prerequisiteIds: [PR.DUVIRI_PARADOX], primarySources: [ref] });
    }
    const counts = new Map<string, number>();
    for (const occ of out) counts.set(occ.occurrenceId, (counts.get(occ.occurrenceId) ?? 0) + 1);
    return out.filter(occ => counts.get(occ.occurrenceId) === 1);
}
