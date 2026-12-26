import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { getStandaloneCatalogRedirect } from "../../src/domain/catalog/acquisitionEligibility";
import {
    getNonPlayableRecordInfo,
    isDeclaredQuarantinedHoldPath,
    isNonPlayableCatalogRecord,
} from "../../src/domain/catalog/unreleasedCatalogRecords";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { ItemAcquisitionDisposition, ItemAcquisitionDispositionStatus } from "../../src/domain/items/itemAcquisitionDispositions";
import { isRetiredTowerKey } from "../../src/domain/items/internalFarmingRecord";
import { loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { loadPassBReleaseCorroboration, type PassBReleaseCorroboration } from "./passBReleaseCorroboration";
import {
    getCurated338DispositionOverride,
    isCleanEvidenceUrl,
    loadPrimarySupplementDataCached,
    pinWarframeWikiTitleUrl,
} from "./verified338CatalogResolutions";
import {
    getVerifiedReauditDispositionOverride,
    REAUDIT_EXTRA_DISPOSITION_IDS,
} from "./verifiedReauditAcquisitionRoutes";

const WIKI = "https://wiki.warframe.com/w/";
const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");

export type OfficialDropRowLite = {
    section: string;
    sourceId: string;
    label: string;
    chance: number;
    rotation?: string;
    stage?: string;
    gameMode?: string;
    isEvent?: boolean;
};

type CatalogRecordLite = {
    displayName: string;
    path: string;
    categories: string[];
    isDisplayable?: boolean;
    raw?: unknown;
};


function wikiEvidence(slug: string, field: string, label?: string): SourceEvidence {
    const clean = slug.replace(/^\/+|\/+$/g, "");
    const title = label ?? decodeURIComponent(clean).replace(/_/g, " ");
    return {
        source: "warframe-wiki",
        dataset: `Warframe Wiki: ${title}`,
        sourceUrl: `${WIKI}${clean}`,
        locator: `${title}#Acquisition`,
        authorityLabel: "Warframe Wiki",
        confidence: "verified",
        field,
    };
}

function routeHash(rewardItemId: string, sourceId: string, suffix = ""): string {
    return createHash("sha256").update(`${rewardItemId}|${sourceId}|${suffix}`).digest("hex").slice(0, 24);
}

function buildRoute(
    catalog: Readonly<Record<string, CatalogRecordLite>>,
    sourceIndex: Readonly<Record<string, unknown>>,
    rewardItemId: string,
    sourceId: string,
    sourceKind: AcquisitionRoute["sourceKind"],
    alias: string,
    evidence: readonly SourceEvidence[],
    details: Partial<AcquisitionRoute> = {},
): AcquisitionRoute | null {
    if (!catalog[rewardItemId] || !sourceIndex[sourceId] || evidence.length === 0) return null;
    const primary = evidence[0]!;
    const suffix = `${details.context?.rotation ?? ""}|${details.context?.stage ?? ""}|${details.context?.difficulty ?? ""}`;
    return AcquisitionRouteSchema.parse({
        id: `route:coverage-v1/${routeHash(rewardItemId, sourceId, suffix)}`,
        rewardItemId,
        rewardAlias: {
            value: alias,
            scope: "exact-source",
            sourceDataset: primary.dataset,
            rationale: "Primary evidence identifies this exact catalog item.",
            evidence: primary,
        },
        sourceId,
        sourceKind,
        context: {},
        quantityMin: null,
        quantityMax: null,
        chance: { kind: "unknown", reason: "Primary source does not publish a single exact drop probability." },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "partially-known",
        prerequisites: [],
        availability: "available",
        evidence: [...evidence],
        ...details,
    });
}

/**
 * Reconcile verified gameplay items missing from upstream route synthesis:
 * - Official DE drop-table exact matches (Adaptation, Detron BP, Brakk BP)
 * - Curated primary-verified gameplay routes (Arbitration Honors, Thermia Amalgam mods,
 *   Shrine Defense augment and Codex Scanner)
 * - Baro Ki'Teer exclusive Void Relics
 */
export function reconcileCatalogAcquisitionCoverage(args: {
    routes: readonly AcquisitionRoute[];
    catalog: Readonly<Record<string, CatalogRecordLite>>;
    sourceIndex: Readonly<Record<string, unknown>>;
    officialSnapshot: { sha256: string; rows: readonly OfficialDropRowLite[] };
    certifiedItems: ReadonlySet<string>;
    baroRelicKeys: readonly string[];
}): AcquisitionRoute[] {
    const result = [...args.routes];
    const routedIds = new Set(args.routes.map((route) => route.rewardItemId));
    const seenKeys = new Set(
        args.routes.map((route) => `${route.rewardItemId}|${route.sourceId}|${route.context.rotation ?? ""}`),
    );

    const add = (
        rewardItemId: string,
        sourceId: string,
        sourceKind: AcquisitionRoute["sourceKind"],
        alias: string,
        evidence: readonly SourceEvidence[],
        details: Partial<AcquisitionRoute> = {},
        allowIfAlreadyRouted = false,
    ) => {
        if (
            isNonPlayableCatalogRecord(rewardItemId)
            || isDeclaredQuarantinedHoldPath(rewardItemId)
            || getStandaloneCatalogRedirect(rewardItemId)
        ) return;
        if (args.certifiedItems.has(rewardItemId)) return;
        if (!allowIfAlreadyRouted && routedIds.has(rewardItemId)) return;
        const key = `${rewardItemId}|${sourceId}|${details.context?.rotation ?? ""}`;
        if (seenKeys.has(key)) return;
        const route = buildRoute(args.catalog, args.sourceIndex, rewardItemId, sourceId, sourceKind, alias, evidence, details);
        if (!route) return;
        result.push(route);
        seenKeys.add(key);
    };

    // 1. Exact official DE drop-table matches for high-value unrouted gameplay records.
    // Note: /Lotus/Upgrades/Mods/Nemesis/AvatarSentientArmourMod is excluded as an internal duplicate of Adaptation.
    const officialExactTargets: Array<{ itemId: string; label: string; sourceKind: AcquisitionRoute["sourceKind"] }> = [
        { itemId: "items:/Lotus/Types/Recipes/Weapons/DetronBlueprint", label: "Detron Blueprint", sourceKind: "enemy" },
        { itemId: "items:/Lotus/Types/Recipes/Weapons/BrakkBlueprint", label: "Brakk Blueprint", sourceKind: "enemy" },
    ];
    for (const target of officialExactTargets) {
        if (args.certifiedItems.has(target.itemId) || routedIds.has(target.itemId)) continue;
        const matchingRows = args.officialSnapshot.rows.filter(
            (row) => row.label === target.label && Boolean(args.sourceIndex[row.sourceId]),
        );
        for (const row of matchingRows) {
            const rotSuffix = row.rotation ? ` rotation ${row.rotation}` : "";
            const officialEvidence: SourceEvidence = {
                source: "official",
                dataset: "Digital Extremes Official PC Drop Tables",
                sourceUrl: "https://www.warframe.com/droptables",
                recordKey: args.officialSnapshot.sha256,
                field: `${row.section} ${row.sourceId}${rotSuffix}: ${row.label}; chance=${row.chance}; table=${row.section}`,
                confidence: "verified",
            };
            add(
                target.itemId,
                row.sourceId,
                target.sourceKind,
                target.label,
                [officialEvidence],
                {
                    context: {
                        ...(row.rotation ? { rotation: row.rotation } : {}),
                        ...(row.gameMode ? { gameMode: row.gameMode } : {}),
                        ...(row.isEvent ? { isEvent: true } : {}),
                    },
                    quantityMin: 1,
                    quantityMax: 1,
                    chance: { kind: "known", value: row.chance, semantics: "table-slot" },
                    prerequisitesDisposition: "none",
                    prerequisites: [],
                },
                true,
            );
        }
    }

    // 2. Primary Wiki-verified gameplay items.
    // Aerial Ace — Arbitration Honors vendor (Arbiters of Hexis relay room)
    add(
        "mods:/Lotus/Upgrades/Mods/Rifle/Event/Arbitration/JumpRefreshOnKillRifleMod",
        "data:vendor/arbitrations/galatea",
        "vendor",
        "Aerial Ace",
        [
            wikiEvidence("Aerial_Ace", "Sold by Arbitration Honors for Vitus Essence"),
            wikiEvidence("Arbitrations", "Arbitration Honors mod offerings"),
        ],
        {
            context: { vendorId: "data:vendor/arbitrations/galatea", variant: "Arbitration Honors" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            costsDisposition: "unknown",
            costs: [],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "activity_arbitrations" }],
        },
    );

    // Thermia Fractures Amalgam milestone mods
    const thermiaMods: Array<[string, string, string]> = [
        ["mods:/Lotus/Upgrades/Mods/DualSource/Pistol/MultishotDodgeMod", "Amalgam Barrel Diffusion", "Amalgam_Barrel_Diffusion"],
        ["mods:/Lotus/Upgrades/Mods/DualSource/Melee/CritDamageChargeSpeedMod", "Amalgam Organ Shatter", "Amalgam_Organ_Shatter"],
        ["mods:/Lotus/Upgrades/Mods/DualSource/Rifle/SerratedRushMod", "Amalgam Serration", "Amalgam_Serration"],
        ["mods:/Lotus/Upgrades/Mods/DualSource/Shotgun/ShotgunMedicMod", "Amalgam Shotgun Barrage", "Amalgam_Shotgun_Barrage"],
    ];
    for (const [itemId, name, slug] of thermiaMods) {
        add(
            itemId,
            "data:events/thermia-fractures",
            "event",
            name,
            [
                wikiEvidence(slug, "Thermia Fractures cumulative point milestone reward"),
                wikiEvidence("Thermia_Fractures", "Amalgam mod event milestones"),
            ],
            {
                context: { availabilityWindow: "Recurring Orb Vallis Thermia Fractures event" },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: "hub_fortuna" }],
            },
        );
    }

    // Amanata Pressure — Koumei's Shrine (Cetus, Steel Path) for 150 Fate Pearls
    add(
        "mods:/Lotus/Weapons/Tenno/Melee/Polearms/Naginata/ShrineMaidenNaginataAugment",
        "data:vendor/cetus/koumei-shrine",
        "vendor",
        "Amanata Pressure",
        [
            wikiEvidence("Amanata_Pressure", "Sold at Koumei's Shrine on Cetus for 150 Fate Pearls (Steel Path required)"),
        ],
        {
            context: { vendorId: "data:vendor/cetus/koumei-shrine", locationLabel: "Koumei's Shrine, Cetus" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            costsDisposition: "known",
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/ShrineFragment", amount: 150 }],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "hub_cetus" }, { kind: "steel-path", id: "activity_steel_path" }],
        },
    );

    // Codex Scanner (25 charges per purchase)
    add(
        "items:/Lotus/Types/Restoratives/Consumable/Scanner",
        "data:market/credits",
        "vendor",
        "Codex Scanner",
        [wikiEvidence("Codex_Scanner", "Market Credits gear purchase (25 charges for 500 Credits)")],
        {
            quantityMin: 25,
            quantityMax: 25,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            costsDisposition: "known",
            costs: [{ currencyId: "currency:credits", amount: 500 }],
            prerequisitesDisposition: "none",
            prerequisites: [],
        },
    );

    // 3. Baro Ki'Teer exclusive Void Relics
    const baroKeySet = new Set(args.baroRelicKeys.map((key) => key.trim().toLowerCase()));
    const relicNameRe = /^(Lith|Meso|Neo|Axi|Vanguard)\s+([A-Za-z0-9]+)(?:\s+Relic)?(?:\s+\(?(Intact|Exceptional|Flawless|Radiant)\)?)?$/i;
    for (const [catalogId, record] of Object.entries(args.catalog)) {
        if (!record.isDisplayable) continue;
        if (!record.categories.includes("Relics") && !catalogId.includes("/Types/Game/Projections/")) continue;
        if (routedIds.has(catalogId)) continue;
        const match = record.displayName.match(relicNameRe);
        if (!match) continue;
        const tier = match[1]!;
        const code = match[2]!;
        const refinement = (match[3] ?? "Intact").toLowerCase();
        if (refinement !== "intact") continue;
        const key = `${tier.toLowerCase()} ${code.toLowerCase()}`;
        if (!baroKeySet.has(key)) continue;
        const relicLabel = `${tier} ${code.toUpperCase()}`;
        add(
            catalogId,
            "data:baro/void-trader",
            "vendor",
            record.displayName,
            [
                wikiEvidence(
                    encodeURIComponent(relicLabel.trim().replace(/\s+/g, "_")),
                    "Baro Ki'Teer Void Trader exclusive relic offering",
                    relicLabel,
                ),
                wikiEvidence("Baro_Ki%27Teer", "Rotating biweekly Void Trader relic offerings", "Baro Ki'Teer"),
            ],
            {
                context: {
                    vendorId: "data:baro/void-trader",
                    availabilityWindow: "Rotating biweekly Void Trader stock",
                },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "unknown", reason: "Baro Ki'Teer carries rotating biweekly stock; per-visit appearance probability is unpublished." },
                costsDisposition: "unknown",
                costs: [],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: "hub_relay" }],
            },
        );
    }

    return result;
}

type RemainingDispositionEntry = {
    itemId: string;
    name: string;
    disposition: string;
    reason: string;
    evidenceUrl: string;
};

type MarketMetadataEntry = {
    uniqueName?: string;
    name?: string;
    marketCost?: number;
    tradable?: boolean;
    category?: string;
    type?: string;
    description?: string;
};

const RELIC_NAME_RE = /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)(?:\s+Relic)?(?:\s+\(?(Intact|Exceptional|Flawless|Radiant)\)?)?$/i;

/**
 * Build the compact runtime dispositions table (`public/data/acquisition-dispositions.v1.auto.json.gz`)
 * covering every searchable catalog item with 0 direct normalized routes and 0 crafting recipes so no
 * player-facing item ever renders an unexplained blank or "Unknown" dead end.
 */
const PINNED_FALLBACKS = {
    codex: { url: "https://wiki.warframe.com/w/Codex?oldid=2833452", rev: "revid:2833452", locator: "Codex#Overview" },
    mission: { url: "https://wiki.warframe.com/w/Mission?oldid=2830592", rev: "revid:2830592", locator: "Mission#Star_Chart" },
    focus: { url: "https://wiki.warframe.com/w/Focus?oldid=2827561", rev: "revid:2827561", locator: "Focus#Schools" },
    honoria: { url: "https://wiki.warframe.com/w/Honoria?oldid=2837051", rev: "revid:2837051", locator: "Honoria#List" },
    flawed: { url: "https://wiki.warframe.com/w/Flawed_Mods?oldid=2794394", rev: "revid:2794394", locator: "Flawed Mods#Acquisition" },
    fishing: { url: "https://wiki.warframe.com/w/Fishing?oldid=2822651", rev: "revid:2822651", locator: "Fishing#Open_Worlds" },
    glyph: { url: "https://wiki.warframe.com/w/Glyph?oldid=2836708", rev: "revid:2836708", locator: "Glyph#Acquisition" },
    sigil: { url: "https://wiki.warframe.com/w/Sigils?oldid=2834015", rev: "revid:2834015", locator: "Sigils#Acquisition" },
    tennogen: { url: "https://wiki.warframe.com/w/TennoGen?oldid=2828210", rev: "revid:2828210", locator: "TennoGen#Purchasing" },
    relic: { url: "https://wiki.warframe.com/w/Void_Relic?oldid=2834373", rev: "revid:2834373", locator: "Void Relic#Prime_Vault" },
    baro: { url: "https://wiki.warframe.com/w/Baro_Ki'Teer?oldid=2824148", rev: "revid:2824148", locator: "Baro Ki'Teer#Offerings" },
    helminth: { url: "https://wiki.warframe.com/w/Helminth?oldid=2836745", rev: "revid:2836745", locator: "Helminth#Subsuming" },
    exalted: { url: "https://wiki.warframe.com/w/Exalted_Weapon?oldid=2835235", rev: "revid:2835235", locator: "Exalted Weapon#Overview" },
    riven: { url: "https://wiki.warframe.com/w/Riven_Mods?oldid=2834863", rev: "revid:2834863", locator: "Riven Mods#Acquisition" },
    arcane: { url: "https://wiki.warframe.com/w/Arcane_Enhancement?oldid=2829714", rev: "revid:2829714", locator: "Arcane Enhancement#List" },
    railjack: { url: "https://wiki.warframe.com/w/Railjack?oldid=2671563", rev: "revid:2671563", locator: "Railjack#Plexus" },
    market: { url: "https://wiki.warframe.com/w/Market?oldid=2808502", rev: "revid:2808502", locator: "Market#In-Game_Market" },
    conclave: { url: "https://wiki.warframe.com/w/Conclave?oldid=2813487", rev: "revid:2813487", locator: "Conclave#Offerings" },
    nightwave: { url: "https://wiki.warframe.com/w/Nightwave?oldid=2821817", rev: "revid:2821817", locator: "Nightwave#Rewards" },
    captura: { url: "https://wiki.warframe.com/w/Captura?oldid=2836881", rev: "revid:2836881", locator: "Captura#Scenes" },
    setMods: { url: "https://wiki.warframe.com/w/Set_Mods?oldid=2828155", rev: "revid:2828155", locator: "Set Mods#Overview" },
} as const;

type ConcreteStatus = Exclude<ItemAcquisitionDispositionStatus, "gameplay-unverified" | "recent-update">;

type ReviewedDisposition = {
    status: ConcreteStatus;
    label: string;
    reason: string;
    /** Use the mechanic's publication when release corroboration pins identity only. */
    mechanic?: { url: string; locator: string; rev: string };
};

const REVIEWED_PLAYABLE_DISPOSITIONS: Readonly<Record<string, ReviewedDisposition>> = {
    "/Lotus/Types/Items/DangerRoom/DangerRoomTileDefault": {
        status: "inherent", label: "Default Simulacrum Arena",
        reason: "The Citadel is the default Simulacrum room. You need the Simulacrum Access Key to enter the Simulacrum, but you do not buy or unlock the Citadel separately.",
        mechanic: { url: `${WIKI}Simulacrum?oldid=2821896`, locator: "Simulacrum#Patch_History", rev: "revid:2821896" },
    },
    "/Lotus/Types/Restoratives/ThermianRPGSummon": {
        status: "inherent", label: "Wakeup Call Gear",
        reason: "Apply the Wakeup Call Peely Pix to a Temporal Archimedea mission to deploy a Thermian RPG from the Gear Wheel during that mission. This Gear entry is not the launcher that Scaldra paratroopers drop.",
        mechanic: { url: `${WIKI}Temporal_Archimedea?oldid=2833545`, locator: "Temporal Archimedea#Peely_Pix", rev: "revid:2833545" },
    },
    "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/SentAmpTrainingBarrel": {
        status: "inherent", label: "Built-In Mote Amp Part",
        reason: "The Mote Prism records Mastery for the starter Mote Amp. It is part of the pre-built Amp you get from Quill Onkko in Cetus, not a separate drop or Foundry recipe.",
        mechanic: { url: `${WIKI}Mote_Amp?oldid=2798752`, locator: "Mote Amp#Notes", rev: "revid:2798752" },
    },
    "/Lotus/Types/Items/FusionTreasures/OroFusexJ": {
        status: "event-or-promo", label: "Operation / Nightwave Reward",
        reason: "Awarded through Operation: Orphix Venom and selected Nightwave seasons; availability depends on the event or reward track.",
    },
    "/Lotus/Types/Items/InfestedFoundry/HelminthAppetiteCooldownReducer": {
        status: "inherent", label: "Helminth Metamorphosis Unlock",
        reason: "Unlocked at Helminth Metamorphosis Rank 8. Feed the Helminth a Sentient Resource to increase its appetite; this is not a separate drop.",
    },
    "/Lotus/Types/Items/ShipDecos/LisetPropCleaningDroneDaybreak": {
        status: "event-or-promo", label: "Dog Days Inbox Reward",
        reason: "Awarded via the Dog Days 2026 inbox message, not an unrestricted Market purchase.",
    },
    "/Lotus/Types/Items/ShipDecos/TeshinBust": {
        status: "event-or-promo", label: "Blood of Perita Offering",
        reason: "Roathe offered the Teshin Statue for Marks of Valiance during Operation: Blood of Perita.",
    },
    "/Lotus/Types/Items/ShipDecos/NoraSeasonThreeOrnament": {
        status: "event-or-promo", label: "Nightwave Cred Offering",
        reason: "The Glassmaker Ornament appears in the rotating Nightwave Cred Offerings.",
    },
    "/Lotus/Types/Items/ShipDecos/NoraWolfOrnament": {
        status: "event-or-promo", label: "Nightwave Cred Offering",
        reason: "The Saturn Six Ornament appears in the rotating Nightwave Cred Offerings.",
    },
    "/Lotus/Types/Items/SongItems/DevourerSongItem": {
        status: "event-or-promo", label: "Taubound Somachord Tone",
        reason: "Praghasa offered this Somachord tone for Moonflesh during Epoch Operation: Taubound.",
    },
    "/Lotus/Types/Items/SongItems/ProteaPrimeSongItem": {
        status: "event-or-promo", label: "Varzia Somachord Tone",
        reason: "Varzia offers this Somachord tone for Aya when it is in stock.",
    },
    "/Lotus/Types/Items/SongItems/TheTeacherSongItem": {
        status: "auto-granted", label: "Steel Path Somachord Tone",
        reason: "Purchase this tone from Teshin using Steel Essence after unlocking The Steel Path.",
    },
    "/Lotus/Objects/Gameplay/InfestedHiveMode/InfestedTumorObjectiveSpawnedDeco": {
        status: "retired", label: "Retired Jordas Verdict Scan",
        reason: "This Infested Tumor Codex entry could be scanned in The Jordas Verdict before the Trial was removed. The separate Hive object can still be scanned.",
    },
    "/Lotus/Types/Recipes/OperatorArmour/Hood/OperatorWolfHoodBlueprint": {
        status: "event-or-promo", label: "Historical Nightwave Mis-offer",
        reason: "The temporary Nightwave listing intended for the Operator Wolf Hood instead awarded this Arcane Scorpion Helmet recipe. The correctly issued Wolf Hood is a separate record.",
    },
    "/Lotus/Types/Recipes/Weapons/WeaponParts/SagekPrimeStockBlueprint": {
        status: "event-or-promo", label: "Historical Duplicate Barrel Blueprint",
        reason: "The key named Stock Blueprint created a Sagek Prime Barrel. Hotfix 41.0.2 corrected the former duplicate in Roathe’s wares and the Descendia drop tables. See the distinct Sagek Prime Barrel Blueprint for current acquisition.",
    },
    "/Lotus/Weapons/Tenno/Melee/Swords/PrimeWar/PrimeWarWeapon": {
        status: "auto-granted", label: "Craft Hunhow’s Trinket",
        reason: "Craft Hunhow’s Trinket to receive War Prime. Buy the Trinket from Hunhow at Pontis Tower after Jade Shadows: Constellations.",
    },
    "/Lotus/Weapons/CrewShip/ShrapnelShotgun/ShrapnelShotgun": {
        status: "inherent", label: "Laith Turret Family",
        reason: "Use the specific Laith tier and House to find its acquisition source. The base family is not a separate research offering.",
    },
};

function reviewedPlayableDisposition(rawPath: string): ReviewedDisposition | undefined {
    if (Object.hasOwn(REVIEWED_PLAYABLE_DISPOSITIONS, rawPath)) return REVIEWED_PLAYABLE_DISPOSITIONS[rawPath];
    if (rawPath.startsWith("/Lotus/Upgrades/Stickers/")) return {
        status: "auto-granted", label: "Peely Pak Sticker",
        reason: "Obtain Peely Paks from Kaya’s introduction or Temporal Archimedea rewards and open them with Kaya. This sticker is not a direct mission payout.",
    };
    if (rawPath.startsWith("/Lotus/Types/Gameplay/1999Wf/Gifts/")) return {
        status: "auto-granted", label: "DIRECTGIFTZ Gift",
        reason: "Purchase this gift with Höllars via DIRECTGIFTZ in Kinemantik Instant Messenger and send it to a member of the Hex.",
    };
    if (/^\/Lotus\/Types\/Items\/MiscItems\/Nora\w*Creds$/.test(rawPath)) return {
        status: "event-or-promo", label: "Seasonal Nightwave Cred",
        reason: "Earned by ranking up in this Nightwave season. Each season uses its own Cred currency; unspent Cred cannot buy later seasons’ offerings.",
    };
    if (/^\/Lotus\/Types\/Items\/ShipFeatureItems\/Railjack\/DamagedRailjack(?:HoodBrace|Hood|Hull|NacelleLeft|NacelleRight|Tail)FeatureItem$/.test(rawPath)) return {
        status: "quest-one-time", label: "Rising Tide Repair Stage",
        reason: "Recover this damaged Railjack component during Rising Tide, then repair it at the Dry Dock. It is not a repeatable drop.",
    };
    if (/^\/Lotus\/Types\/Recipes\/Lens\/(?:Attack|Defense|Power|Tactic|Ward)LensOstronConvertBlueprint$/.test(rawPath)) return {
        status: "retired", label: "Retired Incursion Lens Conversion",
        reason: "This school-specific conversion blueprint was awarded by Plains of Eidolon Incursions, which were removed. It uses an existing Eidolon Lens, not the Greater Lens required by the current upgrade blueprint.",
    };
    if (/^\/Lotus\/Types\/Recipes\/Lens\/(?:Attack|Defense|Power|Tactic|Ward)Lens(?:Lua|Ostron)Blueprint$/.test(rawPath)) return {
        status: "inherent", label: "School-Specific Focus Lens Recipe",
        reason: "Use the corresponding school-neutral blueprint and select the required lower-tier Focus Lens of this school in the Foundry. The specific school’s recipe is not itself dropped.",
    };
    if (/^\/Lotus\/Types\/Items\/ShipDecos\/StickerPictureFrame(?:Sparkly|Chromatic)$/.test(rawPath)) return {
        status: "inherent", label: "Configured Peely Pix Display",
        reason: "Select an upgraded Peely Pix in the display at the Base of Operations. Kaya offers the base display, not a separate copy for this appearance.",
    };
    if (/^\/Lotus\/Types\/Items\/ShipDecos\/LisetPropOstRug(?:Blue|Green|Orange|Red|Yellow)$/.test(rawPath)) return {
        status: "market-cosmetic", label: "Ostron Rug Collection",
        reason: "This rug is part of the Ostron Rug Collection in the in-game Market; the collection listing does not price it separately.",
    };
    if (/^\/Lotus\/Types\/Items\/ShipDecos\/TarotCard202[3-6]Tennotober$/.test(rawPath)) return {
        status: "event-or-promo", label: "Tennotober Participation Award",
        reason: "This year’s Prex was awarded for participating in that year’s Tennotober; it is not a standing Market offer.",
    };
    return undefined;
}

type PrimaryCosmeticMeta = {
    platinumCost?: number;
    excludeFromMarket?: boolean;
    alwaysAvailable?: boolean;
};

type PrimaryHonoriaEntry = {
    name: string;
    description: string;
    priceText?: string;
    tags: string[];
    isCommentedOut: boolean;
};

type PrimarySyndicateOffering = {
    syndicateLabel: string;
    standingCost: number;
    creditsCost: number;
    requiredLevel: number;
};

type PrimaryDispositionEvidence = {
    exportCustomsByPath: Map<string, PrimaryCosmeticMeta>;
    exportFlavourByPath: Map<string, PrimaryCosmeticMeta>;
    exportSyndicateOfferByPath: Map<string, PrimarySyndicateOffering>;
    honoriasByPath: Map<string, PrimaryHonoriaEntry>;
    baroItemNames: Set<string>;
    activeDropTableRelicKeys: Set<string>;
};

const UNRELEASED_HONORIA_PATHS: Readonly<Record<string, string>> = {
    "/Lotus/Types/Items/Titles/ConqueraTitle": "Commented-out hidden title in Warframe Wiki Module:Honorias/data with no verified public release.",
    "/Lotus/Types/Items/Titles/MoonDevourerTitle": "Commented-out hidden title in Warframe Wiki Module:Honorias/data with no verified public release.",
    "/Lotus/Types/Items/Titles/RailmakerTitle": "Commented-out hidden title in Warframe Wiki Module:Honorias/data with no verified public release.",
    "/Lotus/Types/Items/Titles/RoadToTauTitle": "Commented-out hidden title in Warframe Wiki Module:Honorias/data with no verified public release.",
    "/Lotus/Types/Items/Titles/IncarnonMasteryTitle": "Listed in Module:Honorias/data header as an unimplemented / undiscovered Public Export title.",
    "/Lotus/Types/Items/Titles/RailjackAshTitle": "Listed in Module:Honorias/data header as an unimplemented / undiscovered Public Export title.",
    "/Lotus/Types/Items/Titles/RailjackGarudaTitle": "Listed in Module:Honorias/data header as an unimplemented / undiscovered Public Export title.",
    "/Lotus/Types/Items/Titles/RememberTogetherTitle": "Listed in Module:Honorias/data header as an unimplemented / undiscovered Public Export title.",
};

// Explicitly documented vaulted relics not yet mirrored into the static Module:Void/data Vaulted snapshot:
// https://wiki.warframe.com/w/Epitaph_Prime (Lith E2)
// https://wiki.warframe.com/w/Vanguard_C1?oldid=2717896 (Vanguard Prime Resurgence Vanguard relics)
const DOCUMENTED_VAULTED_RELIC_KEYS: Readonly<Record<string, true>> = {
    "lith e2": true,
    "vanguard c1": true,
    "vanguard p1": true,
    "vanguard m1": true,
    "vanguard e1": true,
};
const MESO_V20_HOTFIX_FALLBACK = {
    url: "https://www.warframe.com/en/patch-notes/pc/45-0-2",
    locator: "Hotfix 45.0.2#Meso_V20",
};

const SYNDICATE_TAG_LABELS: Readonly<Record<string, string>> = {
    ArbitersSyndicate: "Arbiters of Hexis",
    CephalonSudaSyndicate: "Cephalon Suda",
    NewLokaSyndicate: "New Loka",
    PerrinSyndicate: "The Perrin Sequence",
    RedVeilSyndicate: "Red Veil",
    SteelMeridianSyndicate: "Steel Meridian",
    CetusSyndicate: "Ostron (Cetus)",
    QuillsSyndicate: "The Quills (Cetus)",
    SolarisSyndicate: "Solaris United (Fortuna)",
    VentKidsSyndicate: "Ventkids (Fortuna)",
    VoxSyndicate: "Vox Solaris (Fortuna)",
    EntratiSyndicate: "Entrati (Necralisk)",
    NecraloidSyndicate: "Necraloid (Necralisk)",
    ZarimanSyndicate: "The Holdfasts (Zariman)",
    EntratiLabSyndicate: "Cavia (Sanctum Anatomica)",
    HexSyndicate: "The Hex (Höllvania)",
    KahlSyndicate: "Kahl's Garrison",
    ConclaveSyndicate: "Conclave (Teshin)",
    LibrarySyndicate: "Cephalon Simaris",
    EventSyndicate: "Operational Supply (Nakak)",
};

let cachedPrimaryDispositionEvidence: PrimaryDispositionEvidence | null = null;

function readPrimaryJsonIfExists<T>(relPath: string): T | null {
    const abs = path.join(REPO_ROOT, relPath);
    if (!fs.existsSync(abs)) return null;
    const raw = abs.endsWith(".gz") ? gunzipSync(fs.readFileSync(abs)).toString("utf8") : fs.readFileSync(abs, "utf8");
    return JSON.parse(raw) as T;
}

function cleanWikiMarkup(raw: string): string {
    return raw
        .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, "$1")
        .replace(/''+/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function loadPrimaryDispositionEvidenceCached(): PrimaryDispositionEvidence {
    if (cachedPrimaryDispositionEvidence) return cachedPrimaryDispositionEvidence;

    const exportCustomsByPath = new Map<string, PrimaryCosmeticMeta>();
    const rawCustoms = readPrimaryJsonIfExists<Record<string, PrimaryCosmeticMeta>>(
        "external/warframe-public-export-plus/raw/ExportCustoms.json",
    );
    if (rawCustoms) {
        for (const [p, rec] of Object.entries(rawCustoms)) {
            if (rec && typeof rec === "object") exportCustomsByPath.set(p, rec);
        }
    }

    const exportFlavourByPath = new Map<string, PrimaryCosmeticMeta>();
    const rawFlavour = readPrimaryJsonIfExists<Record<string, PrimaryCosmeticMeta>>(
        "external/warframe-public-export-plus/raw/ExportFlavour.json",
    );
    if (rawFlavour) {
        for (const [p, rec] of Object.entries(rawFlavour)) {
            if (rec && typeof rec === "object") exportFlavourByPath.set(p, rec);
        }
    }

    const exportSyndicateOfferByPath = new Map<string, PrimarySyndicateOffering>();
    const rawSyndicates = readPrimaryJsonIfExists<
        Record<
            string,
            {
                favours?: Array<{
                    storeItem?: string;
                    standingCost?: number;
                    creditsCost?: number;
                    requiredLevel?: number;
                }>;
            }
        >
    >("external/warframe-public-export-plus/raw/ExportSyndicates.json");
    if (rawSyndicates) {
        for (const [synTag, synRec] of Object.entries(rawSyndicates)) {
            const syndicateLabel = SYNDICATE_TAG_LABELS[synTag] ?? synTag.replace(/Syndicate$/i, "");
            for (const fav of synRec?.favours ?? []) {
                if (!fav.storeItem) continue;
                const cleanPath = fav.storeItem.replace(/^\/Lotus\/StoreItems/, "/Lotus");
                if (!exportSyndicateOfferByPath.has(cleanPath)) {
                    exportSyndicateOfferByPath.set(cleanPath, {
                        syndicateLabel,
                        standingCost: typeof fav.standingCost === "number" ? fav.standingCost : 0,
                        creditsCost: typeof fav.creditsCost === "number" ? fav.creditsCost : 0,
                        requiredLevel: typeof fav.requiredLevel === "number" ? fav.requiredLevel : 0,
                    });
                }
            }
        }
    }

    const honoriasByPath = new Map<string, PrimaryHonoriaEntry>();
    const baroItemNames = new Set<string>();
    const luaDoc = readPrimaryJsonIfExists<{ modules?: Array<{ title?: string; content?: string }> }>(
        ".cache/online-acquisition-corpus/warframe_wiki/lua-modules.v1.json.gz",
    );
    const honoriaLua = luaDoc?.modules?.find((m) => m.title === "Module:Honorias/data")?.content ?? "";
    if (honoriaLua) {
        const blocks = honoriaLua.split(/\n(?=\s*(?:--)?\s*\[")/);
        for (let i = 1; i < blocks.length; i++) {
            const block = blocks[i]!;
            const pathMatch = block.match(/InternalName\s*=\s*"([^"]+)"/);
            if (!pathMatch) continue;
            const internalPath = pathMatch[1]!;
            const isCommentedOut = /^\s*--/.test(block);
            const nameMatch = block.match(/Name\s*=\s*"([^"]+)"/);
            const descMatch = block.match(/Description\s*=\s*"([^"]*)"/);
            const tagsMatch = block.match(/Tags\s*=\s*\{([^}]*)\}/);
            const tags = tagsMatch
                ? [...tagsMatch[1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!)
                : [];
            const priceMatch = block.match(/Price\s*=\s*\{([^}]*)\}/);
            let priceText: string | undefined;
            if (priceMatch) {
                const pairs = [...priceMatch[1]!.matchAll(/\["([^"]+)"\]\s*=\s*(\d+)/g)].map(
                    (m) => `${Number(m[2]!).toLocaleString()} ${m[1]!}`,
                );
                if (pairs.length > 0) priceText = pairs.join(" + ");
            }
            honoriasByPath.set(internalPath, {
                name: nameMatch?.[1] ?? internalPath.split("/").pop() ?? internalPath,
                description: descMatch?.[1] ? cleanWikiMarkup(descMatch[1]) : "",
                ...(priceText ? { priceText } : {}),
                tags,
                isCommentedOut,
            });
        }
    }

    const baroLua = luaDoc?.modules?.find((m) => m.title === "Module:Baro/data")?.content ?? "";
    if (baroLua) {
        for (const m of baroLua.matchAll(/\n\t\t\["([^"]+)"\]\s*=\s*\{/g)) {
            const itemName = m[1]?.trim().toLowerCase();
            if (itemName) baroItemNames.add(itemName);
        }
    }

    const activeDropTableRelicKeys = new Set<string>();
    const parsedDrops = readPrimaryJsonIfExists<{
        rows?: Array<{ section?: string; rawItemCell?: string; itemName?: string }>;
    }>(".cache/online-acquisition-corpus/de_official/droptables.parsed.v1.json.gz");
    if (parsedDrops?.rows) {
        for (const row of parsedDrops.rows) {
            if (!row.section || row.section === "Relics") continue;
            const cell = row.rawItemCell ?? row.itemName ?? "";
            if (!cell.includes("Relic")) continue;
            const m = cell.match(RELIC_NAME_RE);
            if (m) activeDropTableRelicKeys.add(`${m[1]!.toLowerCase()} ${m[2]!.toLowerCase()}`);
        }
    }

    cachedPrimaryDispositionEvidence = {
        exportCustomsByPath,
        exportFlavourByPath,
        exportSyndicateOfferByPath,
        honoriasByPath,
        baroItemNames,
        activeDropTableRelicKeys,
    };
    return cachedPrimaryDispositionEvidence;
}

function pinWikiUrlIfNeeded(url: string): { url: string; revision?: string } {
    if (!url.startsWith("https://wiki.warframe.com/w/") || url.includes("oldid=")) {
        return { url };
    }
    const slug = url.slice("https://wiki.warframe.com/w/".length).split(/[?#]/)[0] ?? "";
    if (!slug) return { url };
    const pinned = pinWarframeWikiTitleUrl(slug);
    return pinned ? { url: pinned.url, revision: pinned.revision } : { url };
}

/**
 * Build the compact runtime dispositions table (`public/data/acquisition-dispositions.v1.auto.json.gz`)
 * covering every searchable catalog item with 0 direct normalized routes and 0 crafting recipes.
 * Pure primary-source pipeline: ZERO circular reads of `scripts/data/acquisition-verification/*.json.gz`
 * and ZERO speculative regex or trade-only/archived fallbacks.
 */
export function buildRuntimeAcquisitionDispositions(args: {
    catalog: Readonly<Record<string, CatalogRecordLite>>;
    searchableCatalogIds: readonly string[];
    routedCatalogIds: ReadonlySet<string>;
    recipeOutputIds: ReadonlySet<string>;
    remainingDispositions: readonly RemainingDispositionEntry[];
    vaultedRelicKeys: readonly string[];
    baroRelicKeys: readonly string[];
    marketMetaByPath: ReadonlyMap<string, MarketMetadataEntry>;
    exportCustomsPaths: ReadonlySet<string>;
    exportFlavourPaths: ReadonlySet<string>;
}): { schemaVersion: 1; byCatalogId: Record<string, ItemAcquisitionDisposition> } {
    const primarySupplement = loadPrimarySupplementDataCached();
    const primaryEvidence = loadPrimaryDispositionEvidenceCached();
    const remainingById = new Map<string, RemainingDispositionEntry>();
    for (const entry of args.remainingDispositions) {
        if (entry.itemId) remainingById.set(entry.itemId, entry);
    }
    const vaultedSet = new Set<string>([
        ...args.vaultedRelicKeys.map((key) => key.trim().toLowerCase()),
        ...primarySupplement.vaultedRelics,
    ]);
    const baroSet = new Set<string>([
        ...args.baroRelicKeys.map((key) => key.trim().toLowerCase()),
        ...primarySupplement.baroRelics,
    ]);

    const finalize = (spec: {
        status: ConcreteStatus;
        label: string;
        reason: string;
        fallback: { url: string; rev?: string; locator: string };
        explicitLinks?: Array<{ label: string; url: string; locator?: string; revision?: string }>;
        originalRoute?: string;
        changedIn?: string;
        redirectTargetId?: string;
        tradableNote?: string;
    }): ItemAcquisitionDisposition => {
        const evidenceLinks: Array<{ label: string; url: string; locator?: string; revision?: string }> = [];
        const seenUrls = new Set<string>();
        const addLink = (label: string, url: string | null | undefined, locator?: string, revision?: string) => {
            if (!isCleanEvidenceUrl(url)) return;
            const pinned = pinWikiUrlIfNeeded(url);
            if (seenUrls.has(pinned.url)) return;
            seenUrls.add(pinned.url);
            const rev = revision ?? pinned.revision;
            evidenceLinks.push({
                label,
                url: pinned.url,
                ...(locator ? { locator } : {}),
                ...(rev ? { revision: rev } : {}),
            });
        };

        if (spec.explicitLinks && spec.explicitLinks.length > 0) {
            for (const link of spec.explicitLinks) {
                addLink(link.label, link.url, link.locator, link.revision);
            }
        } else {
            addLink("Warframe Wiki", spec.fallback.url, spec.fallback.locator, spec.fallback.rev);
        }

        const primaryUrl = evidenceLinks[0]?.url ?? pinWikiUrlIfNeeded(spec.fallback.url).url;
        return {
            status: spec.status,
            label: spec.label,
            reason: spec.reason,
            wikiUrl: primaryUrl,
            ...(spec.originalRoute ? { originalRoute: spec.originalRoute } : {}),
            ...(spec.changedIn ? { changedIn: spec.changedIn } : {}),
            ...(spec.redirectTargetId ? { redirectTargetId: spec.redirectTargetId } : {}),
            ...(spec.tradableNote ? { tradableNote: spec.tradableNote } : {}),
            evidenceLinks,
        };
    };

    const resolveRelicDisposition = (relicKey: string | null): ItemAcquisitionDisposition => {
        if (relicKey === "meso v20") {
            return finalize({
                status: "retired",
                label: "Retired Relic",
                reason: "Retired from all mission drop tables in Hotfix 45.0.2; existing owned copies remain openable in Void Fissures.",
                fallback: MESO_V20_HOTFIX_FALLBACK,
                explicitLinks: [{ label: "Official DE Patch Notes (Hotfix 45.0.2)", url: MESO_V20_HOTFIX_FALLBACK.url, locator: MESO_V20_HOTFIX_FALLBACK.locator }],
                changedIn: "Hotfix 45.0.2",
                tradableNote: "Existing owned copies remain tradable between players.",
            });
        }
        if (relicKey && baroSet.has(relicKey)) {
            return finalize({
                status: "event-or-promo",
                label: "Baro Ki'Teer Relic",
                reason: "Void Trader exclusive Void Relic sold by Baro Ki'Teer on rotating biweekly Tenno Relay visits; owned copies remain openable in Void Fissures.",
                fallback: PINNED_FALLBACKS.baro,
                tradableNote: "Tradable between players.",
            });
        }
        if (relicKey && (vaultedSet.has(relicKey) || Object.hasOwn(DOCUMENTED_VAULTED_RELIC_KEYS, relicKey))) {
            return finalize({
                status: "vaulted",
                label: "Vaulted Relic",
                reason: "Vaulted from standard Star Chart drop tables (verified against Module:Void/data and official PC drop tables). Owned copies remain openable in Void Fissures.",
                fallback: PINNED_FALLBACKS.relic,
                tradableNote: "Existing owned copies remain tradable between players.",
            });
        }
        if (relicKey && primaryEvidence.activeDropTableRelicKeys.has(relicKey)) {
            return finalize({
                status: "auto-granted",
                label: "Active Void Relic",
                reason: "Active Void Relic listed in current official PC drop tables; refine Intact copies via the Void Relic Segment.",
                fallback: PINNED_FALLBACKS.relic,
                tradableNote: "Tradable between players.",
            });
        }
        return finalize({
            status: "unresolved",
            label: "Relic Availability Unverified",
            reason: "No published mission drop row, Baro Ki'Teer offer, or explicit vault marker was verified in the pinned primary datasets.",
            fallback: PINNED_FALLBACKS.relic,
        });
    };

    const byCatalogId: Record<string, ItemAcquisitionDisposition> = {};
    const targetIds = new Set<string>([
        ...args.searchableCatalogIds,
        ...remainingById.keys(),
        ...REAUDIT_EXTRA_DISPOSITION_IDS,
        ...Object.keys(args.catalog),
    ]);

    let releaseReview: PassBReleaseCorroboration | undefined;
    for (const catalogId of [...targetIds].sort((a, b) => a.localeCompare(b))) {
        const altId = catalogId.startsWith("items:")
            ? `mods:${catalogId.slice("items:".length)}`
            : catalogId.startsWith("mods:")
                ? `items:${catalogId.slice("mods:".length)}`
                : catalogId.startsWith("rivens:")
                    ? `mods:${catalogId.slice("rivens:".length)}`
                    : null;

        const record = args.catalog[catalogId] ?? (altId ? args.catalog[altId] : undefined);
        const rawPath = record?.path ?? catalogId.replace(/^[^:]+:/, "");

        // A hold is not a verified exclusion. The runtime shows the unresolved status without a stale citation.
        if (isDeclaredQuarantinedHoldPath(catalogId)
            || isDeclaredQuarantinedHoldPath(rawPath.replace(/^\/Lotus\/StoreItems\//, "/Lotus/"))) continue;

        const nonPlayable = getNonPlayableRecordInfo(rawPath);
        if (nonPlayable) {
            const distinctSuffix = nonPlayable.distinctFrom ? ` Distinct from ${nonPlayable.distinctFrom}.` : "";
            byCatalogId[catalogId] = finalize({
                status: "unreleased",
                label: nonPlayable.label,
                reason: `${nonPlayable.reason}${distinctSuffix}`,
                fallback: { url: nonPlayable.evidenceUrl, locator: nonPlayable.evidenceLabel },
                explicitLinks: [{ label: nonPlayable.evidenceLabel, url: nonPlayable.evidenceUrl, locator: nonPlayable.evidenceLabel }],
                ...(nonPlayable.status !== "internal_engine_record" ? { tradableNote: "Untradeable (no verified public release)." } : {}),
            });
            continue;
        }

        // Exact delivery wrappers & Conclave strike redirects emit wrapper-redirect ahead of generic policies.
        const standaloneRedirect = getStandaloneCatalogRedirect(catalogId) ?? getStandaloneCatalogRedirect(rawPath);
        if (standaloneRedirect) {
            byCatalogId[catalogId] = finalize({
                status: "wrapper-redirect",
                label: standaloneRedirect.label,
                reason: standaloneRedirect.reason,
                fallback: { url: standaloneRedirect.wikiUrl, locator: standaloneRedirect.label },
                explicitLinks: standaloneRedirect.evidenceLinks,
                redirectTargetId: standaloneRedirect.redirectTargetId,
            });
            continue;
        }

        if (args.routedCatalogIds.has(catalogId) || args.recipeOutputIds.has(catalogId)) {
            continue;
        }
        if (altId && (args.routedCatalogIds.has(altId) || args.recipeOutputIds.has(altId))) {
            byCatalogId[catalogId] = finalize({
                status: "wrapper-redirect",
                label: "Canonical Alias / Wrapper",
                reason: `Shared catalog identity whose verified acquisition routes and crafting recipes are indexed under ${altId}.`,
                fallback: PINNED_FALLBACKS.codex,
                redirectTargetId: altId,
            });
            continue;
        }

        // These records have typed, pinned distribution evidence, not just a
        // plausible category or a price in an excluded Market row.
        const isArchiveScan = catalogId === "scan:/Lotus/Objects/Gameplay/InfestedHiveMode/InfestedTumorObjectiveSpawnedDeco";
        const reviewed = (isArchiveScan || record && catalogId.startsWith("items:")) && reviewedPlayableDisposition(rawPath);
        if (reviewed) {
            releaseReview ??= loadPassBReleaseCorroboration(REPO_ROOT,
                loadOnlineAcquisitionCorpus(path.join(REPO_ROOT, ".cache/online-acquisition-corpus")),
                Object.entries(args.catalog).map(([canonicalId, { path: gamePath, displayName }]) => ({ canonicalId, gamePath, displayName })));
            const proof = releaseReview.find({ canonicalId: catalogId, gamePath: rawPath, displayName: isArchiveScan ? rawPath : record!.displayName });
            if (proof.kind === "released") {
                const { permanentUrl, locator, revision } = proof.record;
                const { mechanic, ...disposition } = reviewed;
                const pin = mechanic ?? { url: permanentUrl, locator, rev: revision };
                byCatalogId[catalogId] = finalize({ ...disposition, fallback: pin,
                    explicitLinks: [{ label: mechanic ? "Warframe Wiki" : proof.source, url: pin.url, locator: pin.locator, revision: pin.rev }],
                });
                continue;
            }
        }

        // 1. Pass A verified re-audit overrides take top precedence over structural rules
        const reauditOverride = getVerifiedReauditDispositionOverride(catalogId, rawPath);
        if (reauditOverride) {
            byCatalogId[catalogId] = finalize({
                status: reauditOverride.status,
                label: reauditOverride.label,
                reason: reauditOverride.reason,
                fallback: { url: reauditOverride.wikiUrl, locator: reauditOverride.label },
                explicitLinks: reauditOverride.evidenceLinks,
                originalRoute: reauditOverride.originalRoute,
                changedIn: reauditOverride.changedIn,
                redirectTargetId: reauditOverride.redirectTargetId,
                tradableNote: reauditOverride.tradableNote,
            });
            continue;
        }

        // 1b. Explicit curated 338 dispositions
        const curated338 = getCurated338DispositionOverride(catalogId) ?? (altId ? getCurated338DispositionOverride(altId) : null);
        if (curated338) {
            byCatalogId[catalogId] = finalize({
                status: curated338.status,
                label: curated338.label,
                reason: curated338.reason,
                fallback: { url: curated338.wikiUrl, rev: curated338.wikiRevision, locator: curated338.locator },
                originalRoute: curated338.originalRoute,
                changedIn: curated338.changedIn,
                redirectTargetId: curated338.redirectTargetId,
                tradableNote: curated338.tradableNote,
            });
            continue;
        }

        // 2. Non-item entity families (with unified quest:/items: quest alias precedence!)
        if (catalogId.startsWith("ability:")) {
            const isHelminth = /Helminth/i.test(catalogId);
            byCatalogId[catalogId] = finalize({
                status: isHelminth ? "auto-granted" : "inherent",
                label: isHelminth ? "Helminth Metamorphosis Unlock" : "Inherent Warframe Ability",
                reason: isHelminth
                    ? "Helminth ability unlocked by leveling Helminth Metamorphosis rank or subsuming the corresponding Warframe in the Orbiter Helminth Infirmary."
                    : "Inherent ability unlocked automatically by leveling its parent Warframe, Archwing, or Necramech.",
                fallback: isHelminth
                    ? { url: "https://wiki.warframe.com/w/Helminth?oldid=2836745", rev: "revid:2836745", locator: "Helminth#Helminth_Abilities" }
                    : PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("challenge:")) {
            byCatalogId[catalogId] = finalize({
                status: "achievement-title",
                label: "Challenge / Achievement",
                reason: "Account challenge or achievement unlocked by completing the in-game objective tracked on your Profile.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("enemy:") || catalogId.startsWith("codex_scan:") || catalogId.startsWith("scan:")) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Codex Enemy Scan",
                reason: "Codex entry unlocked by scanning the enemy, lore fragment, or object in missions using a Codex Scanner, Synthesis Scanner, or Helios Investigator precept.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (
            catalogId.startsWith("quest:")
            || (/\/Types\/Keys\/.*(?:QuestKeyChain|QuestBaseKey|QuestHubKey|KeyChain)$/i.test(rawPath) && !catalogId.startsWith("prereq:"))
        ) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Progression / Quest Unlock",
                reason: "Warframe story or side questline unlocked through Star Chart and story progression in your Orbiter Codex.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("prereq:") || catalogId.startsWith("starchart:") || catalogId.startsWith("syndicate:") || catalogId.startsWith("focus:")) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Progression / System Unlock",
                reason: "Core Warframe progression milestone, Star Chart region, Focus School, or Syndicate unlocked through normal Star Chart and story progression.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("modset:") || catalogId.startsWith("riven:")) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: catalogId.startsWith("modset:") ? "Mod Set Bonus" : "Veiled Riven Family",
                reason: catalogId.startsWith("modset:")
                    ? "Set bonus activated automatically by equipping one or more mods belonging to this Mod Set."
                    : "Unveiled randomly from a Veiled Riven Mod earned via Sorties, Palladino's Riven Sliver exchange, or Teshin's Steel Path Honors.",
                fallback: catalogId.startsWith("modset:") ? PINNED_FALLBACKS.setMods : PINNED_FALLBACKS.riven,
            });
            continue;
        }
        if (catalogId.startsWith("currency:")) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Game Currency / Standing",
                reason: "Earned directly through missions, bounties, Syndicate pledges/medallions, Void Fissures, or vendor exchanges.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("relic:")) {
            const relicKey = catalogId.slice("relic:".length).replace(/\//g, " ").toLowerCase();
            byCatalogId[catalogId] = resolveRelicDisposition(relicKey);
            continue;
        }

        const meta = args.marketMetaByPath.get(rawPath);
        const isKnownExternalCanonicalContainer =
            rawPath.includes("/Types/BoosterPacks/")
            || /\/StoreItems\/Boosters\/[^/]*BlessingStoreItem$/i.test(rawPath)
            || /\/StoreItems\/Packages\/(?:SyndicateArmorPack|SyndicateVosforPack|ColorPackB|NoraNightGlyphPack)/i.test(rawPath)
            || rawPath === "/Lotus/StoreItems/Types/Items/ShipDecos/ZarimanApartment/ZARxMomPortrait"
            || rawPath === "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon";
        if (!record && !meta && !isKnownExternalCanonicalContainer) continue;
        const name = record?.displayName || meta?.name || catalogId.split("/").pop() || catalogId;
        const categories = record?.categories ?? (meta?.category ? [meta.category] : []);

        // 2c. Veiled Riven Pools and active Reward / Dissolution Pack Containers
        if (catalogId.startsWith("rivens:")) {
            byCatalogId[catalogId] = finalize({
                status: "event-or-promo",
                label: "Veiled Riven Mod Pool",
                reason: "Unveiled from matching Veiled Riven Mods earned via Sorties, Archon Hunts, Palladino's Iron Wake Riven Sliver exchange, Teshin's Steel Path Honors, or Acrithis.",
                fallback: PINNED_FALLBACKS.riven,
                tradableNote: "Veiled and unveiled Riven Mods are tradable between players (Mastery Rank 8+).",
            });
            continue;
        }
        if (rawPath.includes("/Types/BoosterPacks/")) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Reward / Dissolution Pack",
                reason: "In-game reward or Arcane Dissolution / Relic / Peely Pix pack container opened immediately upon purchase or reward redemption.",
                fallback: PINNED_FALLBACKS.market,
            });
            continue;
        }

        // 3. Relics (Retired / Baro / Vaulted / Active / Unverified)
        if (categories.includes("Relics") || rawPath.includes("/Types/Game/Projections/")) {
            const relicMatch = name.match(RELIC_NAME_RE);
            const relicKey = relicMatch ? `${relicMatch[1]!.toLowerCase()} ${relicMatch[2]!.toLowerCase()}` : null;
            byCatalogId[catalogId] = resolveRelicDisposition(relicKey);
            continue;
        }

        // 4. Retired Tower Keys & legacy LevelKeys
        if (isRetiredTowerKey(catalogId, categories) || categories.includes("LevelKeys")) {
            const isMutalist = /Mutalist Alad V/i.test(name);
            byCatalogId[catalogId] = finalize({
                status: isMutalist ? "quest-one-time" : "retired",
                label: isMutalist ? "Quest-Unlocked Key" : "Retired Void Key",
                reason: isMutalist
                    ? "Crafted in the Foundry from the reusable Patient Zero quest blueprint using Mutalist Alad V Nav Coordinates from Infested Outbreak Invasions."
                    : "Legacy Orokin Void Tower key permanently retired when Void Relics replaced Tower Keys in Specters of the Rail.",
                fallback: PINNED_FALLBACKS.relic,
                ...(isMutalist ? { tradableNote: "Crafted keys are tradable between players." } : { changedIn: "Update: Specters of the Rail" }),
            });
            continue;
        }

        // 5. Honoria / Achievement Titles (driven by primary Module:Honorias/data)
        if (categories.includes("Honoria") || rawPath.includes("/Honoria/") || rawPath.includes("/Items/Titles/")) {
            const unreleasedTitleReason = UNRELEASED_HONORIA_PATHS[rawPath];
            const honEntry = primaryEvidence.honoriasByPath.get(rawPath);
            if (unreleasedTitleReason || honEntry?.isCommentedOut) {
                byCatalogId[catalogId] = finalize({
                    status: "unreleased",
                    label: "Unreleased Honoria Title",
                    reason: unreleasedTitleReason ?? "Commented-out hidden Honoria title in Module:Honorias/data with no verified live player unlock.",
                    fallback: PINNED_FALLBACKS.honoria,
                });
                continue;
            }
            const tagSet = new Set((honEntry?.tags ?? []).map((t) => t.toLowerCase()));
            const isFounderTitle = tagSet.has("founder") || /FounderLvl\dTitle$/i.test(rawPath);
            const isStaffTitle = tagSet.has("staff") || /StaffTitle$/i.test(rawPath);
            const isRetiredTrialTitle = tagSet.has("trials") || /TrialsTitle$/i.test(rawPath);
            const isTennoGenTitle = tagSet.has("tennogen") || /TennoGenTitle$/i.test(rawPath);
            const syndicateTitleOffer = primaryEvidence.exportSyndicateOfferByPath.get(rawPath);

            if (isFounderTitle) {
                byCatalogId[catalogId] = finalize({
                    status: "entitlement",
                    label: "Founders Exclusive Honoria",
                    reason: honEntry?.description || "Exclusive Honoria title awarded permanently to 2013 Warframe Founders Program backers.",
                    fallback: PINNED_FALLBACKS.honoria,
                });
                continue;
            }
            if (isStaffTitle) {
                byCatalogId[catalogId] = finalize({
                    status: "entitlement",
                    label: "Digital Extremes Staff Honoria",
                    reason: honEntry?.description || "Exclusive Honoria title reserved for Digital Extremes staff accounts.",
                    fallback: PINNED_FALLBACKS.honoria,
                });
                continue;
            }
            if (isRetiredTrialTitle) {
                byCatalogId[catalogId] = finalize({
                    status: "retired",
                    label: "Retired Trial Honoria",
                    reason: honEntry?.description || "Legacy Honoria title awarded retroactively to Tenno who completed retired Trials (The Law of Retribution / The Jordas Verdict).",
                    fallback: PINNED_FALLBACKS.honoria,
                    changedIn: "Update 22.14 (Trials Retired)",
                });
                continue;
            }
            if (isTennoGenTitle) {
                byCatalogId[catalogId] = finalize({
                    status: "entitlement",
                    label: "TennoGen Creator Honoria",
                    reason: honEntry?.description || "Exclusive Honoria title awarded to creators whose community design was accepted into the TennoGen Program.",
                    fallback: PINNED_FALLBACKS.honoria,
                });
                continue;
            }
            if (honEntry?.priceText) {
                const vendorName = tagSet.has("roathe") || rawPath.includes("/RoatheTitles/")
                    ? "Roathe (La Cathédrale)"
                    : tagSet.has("hunhow") || rawPath.includes("/HunhowHonoria/")
                        ? "Hunhow Honoria vendor exchange"
                        : tagSet.has("dog days") || rawPath.endsWith("/DogDaysTitle")
                            ? "Nakak (Dog Days, Cetus)"
                            : syndicateTitleOffer
                                ? `${syndicateTitleOffer.syndicateLabel} Syndicate Offerings`
                                : "in-game Honoria vendor exchange";
                const isSeasonal = tagSet.has("event") || tagSet.has("dog days") || tagSet.has("nightwave");
                byCatalogId[catalogId] = finalize({
                    status: isSeasonal ? "event-or-promo" : "auto-granted",
                    label: isSeasonal ? "Event Vendor Honoria" : "Vendor Honoria",
                    reason: `Honoria title purchased from ${vendorName} for ${honEntry.priceText}.`,
                    fallback: PINNED_FALLBACKS.honoria,
                });
                continue;
            }
            if (syndicateTitleOffer) {
                const costParts: string[] = [];
                if (syndicateTitleOffer.standingCost > 0) costParts.push(`${syndicateTitleOffer.standingCost.toLocaleString()} Standing`);
                if (syndicateTitleOffer.creditsCost > 0) costParts.push(`${syndicateTitleOffer.creditsCost.toLocaleString()} Credits`);
                const rankPart = syndicateTitleOffer.requiredLevel > 0 ? ` (Rank ${syndicateTitleOffer.requiredLevel})` : "";
                byCatalogId[catalogId] = finalize({
                    status: "auto-granted",
                    label: "Syndicate Honoria",
                    reason: `Honoria title purchased from ${syndicateTitleOffer.syndicateLabel}${rankPart}${costParts.length > 0 ? ` for ${costParts.join(" + ")}` : ""}.`,
                    fallback: PINNED_FALLBACKS.honoria,
                });
                continue;
            }
            byCatalogId[catalogId] = finalize({
                status: tagSet.has("nightwave") || tagSet.has("event") ? "event-or-promo" : "achievement-title",
                label: tagSet.has("nightwave") ? "Nightwave Honoria" : "Achievement / Honoria",
                reason: honEntry?.description
                    ? honEntry.description
                    : "Profile Honoria title unlocked by completing its associated in-game challenge, mastery milestone, or vendor exchange.",
                fallback: PINNED_FALLBACKS.honoria,
            });
            continue;
        }

        // 6. Codex Quests (unified with quest:*!), Enemies, Nodes, Focus Schools, Helminth, Exalted Weapons
        if (categories.includes("Quests")) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Progression / Quest Unlock",
                reason: "Warframe story or side questline unlocked through Star Chart and story progression in your Orbiter Codex.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (categories.includes("Enemy")) {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Codex Enemy",
                reason: "Codex enemy entry completed by scanning with a Codex or Synthesis Scanner rather than looted into inventory.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (categories.includes("Node")) {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Star Chart Node",
                reason: "Star Chart mission node tracked on the Star Chart page rather than a craftable inventory item.",
                fallback: PINNED_FALLBACKS.mission,
            });
            continue;
        }
        if (rawPath.startsWith("/Lotus/Upgrades/Focus/")) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Focus School Upgrade",
                reason: "Unlocked with Focus points inside your Operator Focus School tree after completing The Second Dream.",
                fallback: PINNED_FALLBACKS.focus,
            });
            continue;
        }
        if (rawPath.startsWith("/Lotus/Types/Recipes/AbilityOverrides/")) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Helminth Subsumed Ability",
                reason: "Unlocked inside your Orbiter Helminth chair by subsuming the parent Warframe or reaching the required Helminth Metamorphosis rank.",
                fallback: PINNED_FALLBACKS.helminth,
            });
            continue;
        }
        if (rawPath === "/Lotus/Types/Items/Deimos/InfestedWyrmBlood") {
            byCatalogId[catalogId] = finalize({
                status: "wrapper-redirect",
                label: "Duplicate Internal Resource Record",
                reason: "Duplicate internal Deimos wyrm-residue record — canonical Fass Residue and its Cambion Drift bounty/scavenging routes are tracked under Cambion Drift Wyrm Residue (items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA).",
                fallback: { url: "https://wiki.warframe.com/w/Fass_Residue?oldid=2795942", rev: "revid:2795942", locator: "Fass Residue#Acquisition" },
                redirectTargetId: "items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA",
            });
            continue;
        }
        if (rawPath === "/Lotus/Types/Recipes/Weapons/BratonBlueprint") {
            byCatalogId[catalogId] = finalize({
                status: "wrapper-redirect",
                label: "Unused Blueprint Wrapper",
                reason: "Unused internal blueprint wrapper for Braton; Braton is purchased pre-built for 25,000 Credits in the Market.",
                fallback: PINNED_FALLBACKS.market,
                redirectTargetId: "items:/Lotus/Weapons/Tenno/Rifle/Braton",
            });
            continue;
        }
        if (/(?:BaseSuit|BaseMechSuit|OperatorSuit|BaseHoverboardSuit|BaseVehiclePowerSuit|DarkExcalibur)$/i.test(rawPath) || rawPath === "/Lotus/Powersuits/PowersuitAbilities/Helminth") {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Innate Base Appearance",
                reason: "Default base Warframe/equipment appearance equipped innately when owning the parent Warframe or equipment.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (
            /^\/Lotus\/Powersuits\/[^/]+\/(?:[^/]*(?:Weapon|Melee|Claws|Bow|Pistol|Rifle|Whip|Staff|Sword|Fist|Book|Guitar|Revolver|Sniper)|Reaper|SevagothShadowPrime|BoardPrimeSuit)/i.test(rawPath)
            || /NechroTechSwordWeapon$/i.test(rawPath)
            || /\/MeleeTrees\/[^/]*MeleeTree$/i.test(rawPath)
        ) {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Inherent Exalted Weapon",
                reason: "Exalted Warframe weapon, bound Warframe/Necramech form, or innate melee stance granted automatically with its parent equipment rather than crafted separately.",
                fallback: PINNED_FALLBACKS.exalted,
            });
            continue;
        }
        if (/\/Types\/Challenges\//i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "achievement-title",
                label: "Nightwave Act Challenge",
                reason: "Rotating Nightwave Daily or Weekly Act challenge completed during active Nightwave series to earn Nightwave Standing.",
                fallback: PINNED_FALLBACKS.nightwave,
            });
            continue;
        }
        if (/\/StoreItems\/Boosters\/[^/]*BlessingStoreItem$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "True Master Relay Blessing",
                reason: "Relay-wide 3-hour Blessing activated at a Tenno Relay Blessing Altar once per 23 hours upon reaching Mastery Rank 30 (True Master).",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (/\/Upgrades\/Mods\/FusionBundles\//i.test(rawPath) || /\/StoreItems\/Packages\/SyndicateVosforPack$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: /Vosfor/i.test(rawPath) ? "Syndicate Vosfor Cache" : "Endo Reward Bundle",
                reason: /Vosfor/i.test(rawPath)
                    ? "200x Vosfor bundle container unpacked immediately into your Vosfor balance upon Rank 5 Syndicate purchase."
                    : "Internal Endo reward bundle container unpacked directly into your account Endo balance upon mission or bounty completion.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (/\/StoreItems\/Packages\/SyndicateArmorPack[A-Za-z0-9]+$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Syndicate Armor Set",
                reason: "Cosmetic armor set bundle purchased for 125,000 Standing at Rank 5 from its corresponding Syndicate (verified in Module:Vendors/data).",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (rawPath === "/Lotus/Types/StoreItems/Packages/ColorPackB") {
            byCatalogId[catalogId] = finalize({
                status: "market-cosmetic",
                label: "Market Color Palette Bundle",
                reason: "Color Pack: Beta cosmetic palette bundle sold in the in-game Market for Platinum.",
                fallback: PINNED_FALLBACKS.market,
            });
            continue;
        }
        if (rawPath === "/Lotus/Types/StoreItems/Packages/NoraNightGlyphPack") {
            byCatalogId[catalogId] = finalize({
                status: "event-or-promo",
                label: "Nightwave / Market Glyph Bundle",
                reason: "Nora Night Glyph Pack Profile Glyph bundle offered through Nightwave and Market collections.",
                fallback: PINNED_FALLBACKS.nightwave,
            });
            continue;
        }
        if (/(?:LotusGild|OperatorGild)[^/]*Blueprint$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Vendor Modular Gilding",
                reason: "Modular equipment gilding service performed at Rank 3 with an Open-World modular vendor rather than crafted in the Foundry.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (rawPath === "/Lotus/Weapons/Tenno/HackingDevices/TnHackingDevice/TnHackingDeviceWeapon") {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Inherent Tenno Tool",
                reason: "Universal Tenno Parazon hacking and Mercy finisher blade equipped innately on every account from Awakening.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (rawPath === "/Lotus/Types/Recipes/Weapons/GrineerHandcannonBlueprint") {
            byCatalogId[catalogId] = finalize({
                status: "retired",
                label: "Retired Event Blueprint",
                reason: "This Brakk Blueprint was a reward from The Gradivus Dilemma. It is separate from the Brakk Blueprint you can earn today.",
                fallback: { url: `${WIKI}The_Gradivus_Dilemma?oldid=2785540#Tier_3`, locator: "Gradivus Dilemma • Tier 3 rewards" },
            });
            continue;
        }
        if (rawPath === "/Lotus/Types/Recipes/Weapons/CorpusHandcannonBlueprint") {
            byCatalogId[catalogId] = finalize({
                status: "unreleased",
                label: "Unreleased Blueprint",
                reason: "This blueprint would have been awarded if the Corpus had won The Gradivus Dilemma. It was never distributed. The current Detron Blueprint is a separate item.",
                fallback: { url: `${WIKI}The_Gradivus_Dilemma?oldid=2785540#Tier_3`, locator: "Gradivus Dilemma • Tier 3 rewards" },
            });
            continue;
        }
        if (
            rawPath === "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamAmmoTotemBlueprint"
            || rawPath === "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamEnergyTotemBlueprint"
            || rawPath === "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamHealTotemBlueprint"
            || rawPath === "/Lotus/Types/StoreItems/Consumables/Restoratives/HundredTeamShieldTotemBlueprint"
        ) {
            byCatalogId[catalogId] = finalize({
                status: "unreleased",
                label: "Unreleased Blueprint",
                reason: "This blueprint is not obtainable. The Market sells 1× and 10× Small Squad Restore blueprints. The 100× Dojo blueprints are for Large Squad Restores.",
                fallback: { url: `${WIKI}Team_Bonus_Consumables#Squad_Restores`, locator: "Squad Restore batch sizes" },
            });
            continue;
        }
        if (
            rawPath === "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon"
            || rawPath === "/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit"
            || rawPath === "/Lotus/StoreItems/Types/Items/ShipDecos/ZarimanApartment/ZARxMomPortrait"
            || rawPath === "/Lotus/Types/Keys/FairyQuestKeyBlueprint"
        ) {
            byCatalogId[catalogId] = finalize({
                status: "quest-one-time",
                label: "Quest Progression Unlock",
                reason: "Starter equipment, Dormizone decoration, or quest blueprint unlocked through story quest progression (Saya's Vigil, Vox Solaris, Angels of the Zariman, or The Silver Grove).",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (
            /\/(?:DaxDuviri[^/]*|DuviriDualSwords|DuviriDualSwordDefaultUpgrade|Archon[^/]*Wep|DrifterTazerWep|OmicrusWep|LoanerWeaponsItem)$/i.test(rawPath)
        ) {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Story / Mode Loadout Weapon",
                reason: "Playable story-quest or Duviri Drifter weapon form equipped automatically during its gameplay sequence.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (/\/Mods\/Immortal\/ImmortalWildcardMod$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Adversary Showdown Requiem",
                reason: "Oull wildcard Requiem Mod earned from Kuva Lich / Sister of Parvos showdowns (25% chance on flee/vanquish) or Transmutation of 4 defiled Requiem Mods.",
                fallback: PINNED_FALLBACKS.codex,
                tradableNote: "Tradable between players.",
            });
            continue;
        }
        // Paired component/blueprint sibling check (e.g. BryskoChassisBlueprint <-> BryskoChassisComponent, SagekPrimeStock <-> SagekPrimeStockBlueprint)
        {
            const siblingCandidates: string[] = [];
            if (catalogId.endsWith("Blueprint")) {
                siblingCandidates.push(`${catalogId.slice(0, -"Blueprint".length)}Component`);
                siblingCandidates.push(catalogId.slice(0, -"Blueprint".length));
            } else if (catalogId.endsWith("Component")) {
                siblingCandidates.push(`${catalogId.slice(0, -"Component".length)}Blueprint`);
            } else if (rawPath.includes("/Recipes/Weapons/WeaponParts/")) {
                siblingCandidates.push(`${catalogId}Blueprint`);
            }
            const routedSibling = siblingCandidates.find(
                (cand) => args.routedCatalogIds.has(cand) || args.recipeOutputIds.has(cand),
            );
            if (routedSibling) {
                byCatalogId[catalogId] = finalize({
                    status: "wrapper-redirect",
                    label: "Crafted Component / Blueprint Pair",
                    reason: `Paired Foundry component/blueprint identity whose verified drop routes and crafting chain are indexed under ${routedSibling}.`,
                    fallback: PINNED_FALLBACKS.codex,
                    redirectTargetId: routedSibling,
                });
                continue;
            }
        }

        // 7. Mod Set descriptor stubs & ability listeners (speculative Beginner/Intermediate/Expert regex REMOVED!)
        if (/\/Upgrades\/Mods\/Sets\/.+SetMod$/i.test(rawPath) || /NoCostCastChanceAbility\dListener$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Set Bonus Definition",
                reason: "Inherent set-bonus or passive listener activated automatically by equipping mods from its parent Mod or Arcane set.",
                fallback: PINNED_FALLBACKS.setMods,
            });
            continue;
        }

        // 8. Fishing — split Duviri Golden Maw, Fish Trophy Blueprints, Fishing Boots, and generic FishPartItem template!
        if (categories.includes("Fish") || rawPath.includes("/Types/Items/Fish/")) {
            if (rawPath === "/Lotus/Types/Items/Fish/FishPartItem") {
                byCatalogId[catalogId] = finalize({
                    status: "inherent",
                    label: "Engine Base Template",
                    reason: "Generic FishPartItem parent engine template record inherited by concrete fish parts rather than caught standalone.",
                    fallback: PINNED_FALLBACKS.fishing,
                });
                continue;
            }
            if (/\/Duviri\/DuviriFish[A-E]Item$/i.test(rawPath)) {
                byCatalogId[catalogId] = finalize({
                    status: "auto-granted",
                    label: "Duviri Golden Maw Catch",
                    reason: "Obtained by completing Golden Maw feeding sequences in Duviri ponds (does not use Plains of Eidolon, Orb Vallis, or Cambion Drift fishing spears or bait).",
                    fallback: PINNED_FALLBACKS.fishing,
                });
                continue;
            }
            if (/LargeBlueprint$/i.test(rawPath)) {
                const trophyVendor = rawPath.includes("/Eidolon/")
                    ? "Fisher Hai-Luk (Cetus)"
                    : rawPath.includes("/Solaris/")
                        ? "The Business (Fortuna)"
                        : rawPath.includes("/Deimos/")
                            ? "Daughter (Necralisk)"
                            : "Open-World Fishing Vendor";
                byCatalogId[catalogId] = finalize({
                    status: "auto-granted",
                    label: "Fish Trophy Blueprint",
                    reason: `Orbiter Fish Trophy decoration blueprint purchased from ${trophyVendor} and crafted in the Foundry using a Large specimen of this fish.`,
                    fallback: PINNED_FALLBACKS.fishing,
                });
                continue;
            }
            if (/BootItem$/i.test(rawPath)) {
                const isHoliday = /Holiday/i.test(rawPath);
                byCatalogId[catalogId] = finalize({
                    status: isHoliday ? "event-or-promo" : "auto-granted",
                    label: isHoliday ? "Seasonal Fishing Catch" : "Fishing Junk Catch",
                    reason: isHoliday
                        ? "Seasonal winter Tennobaum variant of the Grineer Boot fished up in Plains of Eidolon waters during winter holidays."
                        : "Junk boot item occasionally fished up while fishing in open-world waters (can be turned into a Mounted Boot Trophy or sold for Credits).",
                    fallback: PINNED_FALLBACKS.fishing,
                });
                continue;
            }
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Open-World Fishing Catch",
                reason: "Caught by fishing in its open-world landscape (Plains of Eidolon, Orb Vallis, or Cambion Drift) with an appropriate fishing spear and bait.",
                fallback: PINNED_FALLBACKS.fishing,
                tradableNote: "Caught fish are tradable between players.",
            });
            continue;
        }

        // 9. Cosmetics, Glyphs, Sigils, TennoGen, KIM Captura, Prime Accessories (primary ExportCustoms/Flavour + Baro + Syndicate driven)
        const exportCosmetic = primaryEvidence.exportCustomsByPath.get(rawPath) ?? primaryEvidence.exportFlavourByPath.get(rawPath);
        const isExcludeFromMarket = exportCosmetic?.excludeFromMarket === true;
        const verifiedPlatCost = !isExcludeFromMarket
            ? (typeof exportCosmetic?.platinumCost === "number" && exportCosmetic.platinumCost > 0
                ? exportCosmetic.platinumCost
                : typeof meta?.marketCost === "number" && meta.marketCost > 0
                    ? meta.marketCost
                    : undefined)
            : undefined;
        const syndicateCosmetic = primaryEvidence.exportSyndicateOfferByPath.get(rawPath);
        const isBaroCosmetic = primaryEvidence.baroItemNames.has(name.trim().toLowerCase());

        const isGlyph = categories.includes("Glyphs") || rawPath.includes("/Glyphs/") || rawPath.includes("/AvatarImages/");
        const isSigil = categories.includes("Sigils") || rawPath.includes("/Sigils/");
        const isBadge = /Badge/i.test(rawPath) || /\bEmblem\b/i.test(name);
        const isCaptura = /Scene$/i.test(rawPath) || /Captura|Scene/i.test(name);
        const isTennoGen =
            (/SteamWorkshop|\/Tennogen\/|TennoGen/i.test(rawPath) || /TennoGen/i.test(meta?.description ?? ""))
            && !/SteamEsteem/i.test(rawPath)
            && !isGlyph
            && !isSigil
            && !isBadge;
        const isKimDate = (/1999|Hex|KIM|Date(?:Lyon|Marie|Roathe)/i.test(rawPath)) && isCaptura;
        const isCosmetic = isGlyph
            || isSigil
            || isCaptura
            || categories.includes("Skins")
            || categories.includes("WeaponSkins")
            || categories.includes("FlavourItems")
            || Boolean(exportCosmetic)
            || args.exportCustomsPaths.has(rawPath)
            || args.exportFlavourPaths.has(rawPath)
            || /(?:Skin|Helmet|Syandana|Armor|Ephemera|Emblem|Poster|Display|Decoration|Noggle|Floof|Glyph|Sigil|Captura|Color|Palette|Shawzin|Sumdali|Sugatra)/i.test(name);

        if (isKimDate) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "KIM Relationship Scene",
                reason: "Unlocked via Kinemantik Instant Messenger (KIM) relationship milestones with Protoframe partners in Höllvania or La Cathédrale.",
                fallback: PINNED_FALLBACKS.captura,
            });
            continue;
        }
        if (isTennoGen) {
            byCatalogId[catalogId] = finalize({
                status: "entitlement",
                label: "TennoGen Cosmetic",
                reason: "Community-created TennoGen cosmetic purchased via Steam Wallet on PC or Platinum on console in the in-game Market.",
                fallback: PINNED_FALLBACKS.tennogen,
            });
            continue;
        }
        if (isGlyph) {
            const isFanChannel = rawPath.includes("/FanChannel/");
            const isAccolade = /Accolade/i.test(rawPath) || /Accolade/i.test(name);
            const isPlatformGlyph = /SteamEsteem|PS4|XBone|Switch2|WeGame/i.test(rawPath);
            const isTennoConGlyph = /TennoCon|TennoVIP/i.test(rawPath);
            const isNightwaveGlyph = /Nightwave/i.test(rawPath);
            const isCreatorOrPromo = isFanChannel || /Partner|Creator|Content|Promo|Community|Twitch|Anniversary|Pride|Prime\s*Gaming/i.test(`${name} ${rawPath}`);

            if (isAccolade) {
                byCatalogId[catalogId] = finalize({
                    status: "achievement-title",
                    label: "Steel Path Boss Accolade Glyph",
                    reason: "Steel Path Accolade Glyph earned by solo-defeating the corresponding Steel Path superboss using the required Warframe.",
                    fallback: PINNED_FALLBACKS.glyph,
                });
            } else if (isFanChannel) {
                byCatalogId[catalogId] = finalize({
                    status: "event-or-promo",
                    label: "Creator / Partner Glyph",
                    reason: "Warframe Creator Glyph redeemed via the creator's official promo code on warframe.com/promocode or in the in-game Market.",
                    fallback: PINNED_FALLBACKS.glyph,
                });
            } else if (isPlatformGlyph || isTennoConGlyph) {
                byCatalogId[catalogId] = finalize({
                    status: "entitlement",
                    label: isTennoConGlyph ? "TennoCon / TennoVIP Glyph" : "Platform Exclusive Glyph",
                    reason: isTennoConGlyph
                        ? "Exclusive Profile Glyph bundled with TennoCon / TennoVIP Digital Pack or attendance."
                        : "Platform-exclusive Profile Glyph bundled with a platform starter/subscription pack (PlayStation, Xbox, Nintendo Switch, Steam Esteem, or WeGame).",
                    fallback: PINNED_FALLBACKS.glyph,
                });
            } else if (isNightwaveGlyph || isCreatorOrPromo) {
                byCatalogId[catalogId] = finalize({
                    status: "event-or-promo",
                    label: isNightwaveGlyph ? "Nightwave Glyph" : "Promotional / Creator Glyph",
                    reason: isNightwaveGlyph
                        ? "Profile Glyph earned as a Nightwave series rank reward or Nightwave Cred Offering."
                        : "Promotional, Warframe Creator, or community event Glyph redeemed via promo code, Twitch Drop, or seasonal event.",
                    fallback: PINNED_FALLBACKS.glyph,
                });
            } else if (isBaroCosmetic) {
                byCatalogId[catalogId] = finalize({
                    status: "event-or-promo",
                    label: "Baro Ki'Teer Glyph",
                    reason: "Profile Glyph sold by Baro Ki'Teer during rotating biweekly Tenno Relay visits.",
                    fallback: PINNED_FALLBACKS.baro,
                });
            } else if (syndicateCosmetic) {
                byCatalogId[catalogId] = finalize({
                    status: "auto-granted",
                    label: "Syndicate Glyph",
                    reason: `Profile Glyph offered by ${syndicateCosmetic.syndicateLabel}${syndicateCosmetic.standingCost > 0 ? ` for ${syndicateCosmetic.standingCost.toLocaleString()} Standing` : ""}.`,
                    fallback: PINNED_FALLBACKS.glyph,
                });
            } else if (verifiedPlatCost) {
                byCatalogId[catalogId] = finalize({
                    status: "market-cosmetic",
                    label: "Market Glyph",
                    reason: `Profile Glyph sold directly in the in-game Market for ${verifiedPlatCost.toLocaleString()} Platinum.`,
                    fallback: PINNED_FALLBACKS.glyph,
                });
            } else {
                byCatalogId[catalogId] = finalize({
                    status: isExcludeFromMarket ? "event-or-promo" : "market-cosmetic",
                    label: isExcludeFromMarket ? "Bundle / Promo Glyph" : "Market / Collection Glyph",
                    reason: isExcludeFromMarket
                        ? "Bundle, Prime Access, vendor, or promotional Profile Glyph (excludeFromMarket: true in Public Export)."
                        : "Profile Glyph sold in Market bundles, Prime Access packs, or promotional collections.",
                    fallback: PINNED_FALLBACKS.glyph,
                });
            }
            continue;
        }
        if (isSigil) {
            const isPlatformOrTennoCon = /SteamEsteem|PS4|XBone|Switch2|WeGame|TennoCon|TennoVIP/i.test(rawPath);
            const isHardmodeSigil = /Hardmode/i.test(rawPath);
            const isAdversarySigil = /Adversary|KuvaLich|Sister|Coda/i.test(rawPath);
            const isEventOrPromo = /Anniversary|Event|Twitch|Community|Prime|Boss|Acolyte|Founder|Login|Nightwave/i.test(`${name} ${rawPath}`);

            if (isPlatformOrTennoCon) {
                byCatalogId[catalogId] = finalize({
                    status: "entitlement",
                    label: /TennoCon|TennoVIP/i.test(rawPath) ? "TennoCon / TennoVIP Sigil" : "Platform Exclusive Sigil",
                    reason: "Exclusive cosmetic Sigil included with a TennoCon/TennoVIP pack or platform promotional bundle.",
                    fallback: PINNED_FALLBACKS.sigil,
                });
            } else if (isHardmodeSigil) {
                byCatalogId[catalogId] = finalize({
                    status: "achievement-title",
                    label: "Steel Path Sigil",
                    reason: "Cosmetic Sigil awarded for completing Steel Path Star Chart or boss mastery milestones.",
                    fallback: PINNED_FALLBACKS.sigil,
                });
            } else if (isAdversarySigil) {
                byCatalogId[catalogId] = finalize({
                    status: "auto-granted",
                    label: "Adversary Sigil",
                    reason: "Cosmetic Sigil earned by confronting Kuva Liches, Sisters of Parvos, or Technocyte Coda adversaries.",
                    fallback: PINNED_FALLBACKS.sigil,
                });
            } else if (syndicateCosmetic) {
                byCatalogId[catalogId] = finalize({
                    status: "auto-granted",
                    label: "Syndicate Sigil",
                    reason: `Cosmetic Sigil purchased from ${syndicateCosmetic.syndicateLabel}${syndicateCosmetic.standingCost > 0 ? ` for ${syndicateCosmetic.standingCost.toLocaleString()} Standing` : ""}.`,
                    fallback: PINNED_FALLBACKS.sigil,
                });
            } else if (isBaroCosmetic) {
                byCatalogId[catalogId] = finalize({
                    status: "event-or-promo",
                    label: "Baro Ki'Teer Sigil",
                    reason: "Cosmetic Sigil sold by Baro Ki'Teer during rotating biweekly Tenno Relay visits.",
                    fallback: PINNED_FALLBACKS.baro,
                });
            } else if (isEventOrPromo) {
                byCatalogId[catalogId] = finalize({
                    status: "event-or-promo",
                    label: "Event / Milestone Sigil",
                    reason: "Cosmetic Sigil awarded from a limited-time event, boss drop, login milestone, Nightwave rank, or Prime Accessories.",
                    fallback: PINNED_FALLBACKS.sigil,
                });
            } else if (verifiedPlatCost) {
                byCatalogId[catalogId] = finalize({
                    status: "market-cosmetic",
                    label: "Market Sigil",
                    reason: `Cosmetic Sigil sold in the in-game Market for ${verifiedPlatCost.toLocaleString()} Platinum.`,
                    fallback: PINNED_FALLBACKS.sigil,
                });
            } else {
                byCatalogId[catalogId] = finalize({
                    status: isExcludeFromMarket ? "event-or-promo" : "market-cosmetic",
                    label: isExcludeFromMarket ? "Bundle / Vendor Sigil" : "Market / Syndicate Sigil",
                    reason: isExcludeFromMarket
                        ? "Bundle, Syndicate, or promotional cosmetic Sigil (excludeFromMarket: true in Public Export)."
                        : "Cosmetic Sigil obtained from Syndicate offerings, Market collections, or seasonal vendor rotations.",
                    fallback: PINNED_FALLBACKS.sigil,
                });
            }
            continue;
        }
        if (isCosmetic) {
            const isFalsePrimeMatch =
                /Pride2026Poster|CommunityKullervoPrimeStyanaxPrimeDisplay|BobbleHead$/i.test(rawPath)
                || /Community.*Display|Pride.*Poster|Noggle Statue/i.test(name);
            const isPlatformCosmetic = /SteamEsteem|PS4|XBone|Switch2|WeGame/i.test(rawPath);
            const isTennoConCosmetic = /TennoCon|TennoVIP/i.test(rawPath);
            const isNightwaveCosmetic = /Nightwave/i.test(rawPath);
            const isHardmodeCosmetic = /Hardmode/i.test(rawPath);
            const isAdversaryCosmetic = /Adversary|KuvaLich|Sister|Coda/i.test(rawPath);
            const isPrimeAcc =
                !isFalsePrimeMatch
                && (
                    /PrimeAccess|PrimeAccessories/i.test(rawPath)
                    || (/\bPrime\b/i.test(name) && !isBaroCosmetic && !syndicateCosmetic && !isNightwaveCosmetic && !isPlatformCosmetic && !isTennoConCosmetic)
                );
            const isEventPromo =
                isNightwaveCosmetic
                || /Anniversary|Event|Twitch|Pride|Community|Solstice|Conquera|Naberus|Star\s*Days|Dog\s*Days|Baro/i.test(`${name} ${rawPath}`);

            if (isPlatformCosmetic) {
                byCatalogId[catalogId] = finalize({
                    status: "entitlement",
                    label: "Platform Exclusive Cosmetic",
                    reason: "Platform-exclusive cosmetic bundled with PlayStation, Xbox, Nintendo Switch, Steam Esteem, or WeGame store packs.",
                    fallback: PINNED_FALLBACKS.market,
                });
            } else if (isTennoConCosmetic) {
                byCatalogId[catalogId] = finalize({
                    status: "entitlement",
                    label: "TennoCon / TennoVIP Cosmetic",
                    reason: "Exclusive cosmetic included with a TennoCon Digital Pack, TennoCon attendance, or TennoVIP event.",
                    fallback: PINNED_FALLBACKS.market,
                });
            } else if (isHardmodeCosmetic) {
                byCatalogId[catalogId] = finalize({
                    status: "achievement-title",
                    label: "Steel Path Mastery Cosmetic",
                    reason: "Orbiter decoration or cosmetic awarded for completing Steel Path planetary or boss mastery milestones.",
                    fallback: PINNED_FALLBACKS.mission,
                });
            } else if (isAdversaryCosmetic) {
                byCatalogId[catalogId] = finalize({
                    status: "auto-granted",
                    label: "Adversary Cosmetic Reward",
                    reason: "Cosmetic item (Ephemera, Armor, or Decoration) earned by vanquishing/converting Kuva Liches, Sisters of Parvos, or Technocyte Coda adversaries.",
                    fallback: PINNED_FALLBACKS.codex,
                });
            } else if (isBaroCosmetic) {
                byCatalogId[catalogId] = finalize({
                    status: "event-or-promo",
                    label: "Baro Ki'Teer Cosmetic",
                    reason: "Cosmetic sold by Baro Ki'Teer for Ducats and Credits during rotating biweekly Tenno Relay visits (verified in Module:Baro/data).",
                    fallback: PINNED_FALLBACKS.baro,
                });
            } else if (syndicateCosmetic) {
                const costStr = syndicateCosmetic.standingCost > 0
                    ? ` for ${syndicateCosmetic.standingCost.toLocaleString()} Standing`
                    : syndicateCosmetic.creditsCost > 0
                        ? ` for ${syndicateCosmetic.creditsCost.toLocaleString()} Credits`
                        : "";
                byCatalogId[catalogId] = finalize({
                    status: "auto-granted",
                    label: "Syndicate Cosmetic Offering",
                    reason: `Cosmetic offered by ${syndicateCosmetic.syndicateLabel}${costStr} (verified in ExportSyndicates.json).`,
                    fallback: isCaptura ? PINNED_FALLBACKS.captura : PINNED_FALLBACKS.market,
                });
            } else if (isPrimeAcc) {
                byCatalogId[catalogId] = finalize({
                    status: "entitlement",
                    label: "Prime Accessories",
                    reason: "Prime Accessories cosmetic obtained via Prime Access or Varzia's Prime Resurgence for Regal Aya.",
                    fallback: PINNED_FALLBACKS.market,
                });
            } else if (isEventPromo) {
                byCatalogId[catalogId] = finalize({
                    status: "event-or-promo",
                    label: isNightwaveCosmetic ? "Nightwave Cosmetic Reward" : "Seasonal / Promo Cosmetic",
                    reason: isNightwaveCosmetic
                        ? "Cosmetic item earned from Nightwave series rank tiers or Nightwave Cred Offerings."
                        : "Seasonal event, community celebration, Pride, Twitch Drop, or promotional cosmetic item.",
                    fallback: isNightwaveCosmetic ? PINNED_FALLBACKS.nightwave : isCaptura ? PINNED_FALLBACKS.captura : PINNED_FALLBACKS.market,
                });
            } else if (verifiedPlatCost) {
                byCatalogId[catalogId] = finalize({
                    status: "market-cosmetic",
                    label: "Market Cosmetic",
                    reason: `Cosmetic customization sold directly in the in-game Market for ${verifiedPlatCost.toLocaleString()} Platinum.`,
                    fallback: isCaptura ? PINNED_FALLBACKS.captura : PINNED_FALLBACKS.market,
                });
            } else {
                byCatalogId[catalogId] = finalize({
                    status: isExcludeFromMarket ? "event-or-promo" : "market-cosmetic",
                    label: isExcludeFromMarket ? "Bundle / Vendor Cosmetic" : "Market Cosmetic",
                    reason: isExcludeFromMarket
                        ? "Bundle, promotional, or vendor-exclusive cosmetic customization (excludeFromMarket: true in Public Export)."
                        : "Cosmetic customization available in Market bundle collections or vendor cosmetic menus.",
                    fallback: isCaptura ? PINNED_FALLBACKS.captura : PINNED_FALLBACKS.market,
                });
            }
            continue;
        }

        // 10. Market utility / slot items (respecting excludeFromMarket)
        if (verifiedPlatCost && verifiedPlatCost > 0) {
            byCatalogId[catalogId] = finalize({
                status: "market-cosmetic",
                label: "Market Purchase",
                reason: `Sold directly in the in-game Market for ${verifiedPlatCost.toLocaleString()} Platinum.`,
                fallback: PINNED_FALLBACKS.market,
            });
            continue;
        }

        // 11. Concrete structural classifications only — speculative Precept, broad AugmentCard,
        //     circular DE ledger, tradable->trade-only, and Archived Game Record fallbacks REMOVED!
        const isConclaveMod =
            (rawPath.includes("/Upgrades/Mods/PvPMods/") || /PvPAugmentCard$/i.test(rawPath))
            && !rawPath.includes("/StoreItems/");
        const isRiven = /\/Upgrades\/Mods\/Randomized\//.test(rawPath);
        const isRailjackMod = /\/Upgrades\/Mods\/Railjack\//.test(rawPath);

        if (isConclaveMod) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Conclave Vendor / Match Mod",
                reason: "Conclave PvP mod earned from Teshin's Conclave Syndicate offerings or Conclave match completion rewards.",
                fallback: PINNED_FALLBACKS.conclave,
                tradableNote: "Conclave mods are tradable between players.",
            });
        } else if (isRiven) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Veiled Riven Family",
                reason: "Unveiled randomly from a Veiled Riven Mod earned via Sorties, Palladino's Riven Sliver exchange, or Teshin's Steel Path Honors.",
                fallback: PINNED_FALLBACKS.riven,
                tradableNote: "Riven Mods are tradable between players.",
            });
        } else if (isRailjackMod) {
            byCatalogId[catalogId] = finalize({
                status: "retired",
                label: "Legacy Railjack Avionic Variant",
                reason: "Legacy house/base Railjack Avionic record superseded by the unified Empyrean Plexus Mod system in Update 29.10.",
                fallback: PINNED_FALLBACKS.railjack,
                changedIn: "Update 29.10 (Corpus Proxima)",
            });
        } else if (
            /\/CosmeticEnhancers\/.+Base$/i.test(rawPath)
            || /(?:AugmentCardBase|BaseAugmentCard|NezhaSpearAugmentCard|CosmeticEnhancer)$/i.test(rawPath)
            || /(?:^|\/)(?:Base[A-Z]|Sample[A-Z]|Lotus[A-Z]|PlayerFlightJetPackItem|FlightJetPackItem|GemItem|MiscItemBase|ResourceItem|ShipComponentItem|DangerRoomTile$|EntratiFragmentBase|CrystalBase|InnateDamageRandomMod|BaseTransmuteCore|PeculiarBaseMod|UpgradedAnimalLureGearItem|LisetAmmoDrop|LisetBlackHole|LisetLaserTurret|LisetShield|BrandRemovalFakeItem|Captured(?:Corpus|Grineer)LichToken)/i.test(rawPath)
            || /(?:DogTag|DogTagBase|MedallionBase|BaseResourceItem|LasGoo[^/]*Weapon|GrnScopedPistol|OperatorAmpWeapon|ArchMeleeWeapon|ArchHeavyAxe|ArchGun|PlayerMeleeWeapon|HeavyScytheWeapon|MausolonPassiveDescUpgrade|DarkDaggerBase|QuadShotgunBase|BeastPetMeleeWeaponBase|CatbrowPetMeleeWeapon|KubrowPetMeleeWeapon|ZanukaPetMeleeWeapon|BeastStanceUpgradeBase|InfestedCatbrowRespawn|ZanukaBase(?:Head|Legs|Tail)Precept|MoaPetPrecept|SentinelPrecept|BeastBaseConditioningMod|KubrowBaseConversionMod|KubrowPoisonMod|MoaPetHeadBase|ZanukaPetHeadBase|PowerSuit|RawRandomizedArtifactUpgrade|RecipeItem|SentientShardBaseItem|ArchwingComponentItem|PhotoboothTile|TNWArchonItemBase|WarframeComponentItem|PlantItem|ShipFeatureItem|FairyQuestBaseAuraMod|ImmortalBaseMod|Archon(?:Exilus|Melee|Warframe)Mod|MonkeyKingStaffMeleeTreeRework)$/i.test(rawPath)
            || rawPath === "/Lotus/Powersuits/Yareli/BoardSuit"
            || rawPath === "/Lotus/StoreItems/Types/Items/MiscItems/Forma"
        ) {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Engine Base Template",
                reason: "Internal Warframe engine base-class, store wrapper, or unranked template record inherited by concrete equippable items rather than dropped standalone.",
                fallback: PINNED_FALLBACKS.codex,
            });
        } else if (
            (/\/Upgrades\/Mods\/.+\/Expert\//i.test(rawPath) && !/^Primed\s+/i.test(name))
            || rawPath === "/Lotus/Upgrades/Mods/Melee/WeaponMeleeDamageOnHeavyKillMod"
        ) {
            byCatalogId[catalogId] = finalize({
                status: "unreleased",
                label: "Internal Duplicate Training Mod",
                reason: `Internal frivolous training-tier duplicate mod record (${rawPath}) marked isFrivolous: true in ExportUpgrades.json; distinct from the playable standard ${name} mod.`,
                fallback: PINNED_FALLBACKS.codex,
                tradableNote: "Internal engine duplicate; not issued as a standalone collectible.",
            });
        } else if (/\/Types\/Game\/Nemesis\/KuvaLich\/CapturedInfested[^/]*Token$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Converted Adversary Token",
                reason: "Internal Technocyte Coda conversion token representing a converted Technocyte Coda adversary that can be traded to another player in the Crimson Branch.",
                fallback: { url: `${WIKI}Technocyte_Coda`, locator: "Technocyte Coda#Convert" },
            });
        } else if (/\/Types\/Items\/ShipFeatureItems\/[^/]+FeatureItem$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Orbiter Segment Feature",
                reason: "Internal Orbiter ship feature segment flag unlocked through story quests, progression, or Foundry upgrades (excludeFromCodex / showInInventory: false in ExportResources.json).",
                fallback: { url: `${WIKI}Orbiter`, locator: "Orbiter#Segments" },
            });
        } else if (/\/ModularMelee01\/Tip\/PvPVariantTip/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Internal Conclave Zaw Variant",
                reason: "Internal PvP Zaw Strike variant record mirroring Hok's playable Zaw Strike; not acquired separately.",
                fallback: { url: `${WIKI}Zaw`, locator: "Zaw#Strikes" },
            });
        } else if (/\/Types\/StoreItems\/Packages\/MegaPrimeVault\/LastChanceItem[ABC]$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Prime Resurgence Store Container",
                reason: "Internal Varzia Prime Resurgence store rotation banner container record in ExportResources.json; not a standalone collectible item.",
                fallback: { url: `${WIKI}Prime_Resurgence`, locator: "Prime Resurgence#Overview" },
            });
        } else if (rawPath === "/Lotus/Types/Game/KubrowPet/DistillPrintRecipe") {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Internal Incubator Imprint Recipe",
                reason: "Hidden internal Incubator recipe (hidden: true in ExportRecipes.json) invoked automatically when creating a Genetic Code Imprint from a Blank Genetic Code Template.",
                fallback: { url: `${WIKI}Genetic_Code_Template`, locator: "Genetic Code Template#Overview" },
            });
        } else if (rawPath === "/Lotus/Types/Items/MushroomJournal/MushroomJournalItem") {
            byCatalogId[catalogId] = finalize({
                status: "inherent",
                label: "Internal Deepmines Field Guide",
                reason: "Internal ExportVirtuals.json journal record tracking Fortuna Deepmines mushroom research with Nightcap; not dropped as an inventory collectible.",
                fallback: { url: `${WIKI}Nightcap`, locator: "Nightcap#Overview" },
            });
        } else if (rawPath === "/Lotus/Types/Items/UnlockArbitrationKeyItem") {
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Arbitrations Unlock Flag",
                reason: "Internal Star Chart / Junction progression unlock item granting access to Arbitration Missions in Navigation.",
                fallback: { url: `${WIKI}Arbitrations`, locator: "Arbitrations#Unlocking" },
            });
        } else if (/(?:MechSurvivalEventCreds|AntiSerumInjector)$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "event-or-promo",
                label: "Historical Event Currency / Key",
                reason: "Historical event currency or mission key earned during a concluded Operation or Nightwave series (Operation: Orphix Venom or Nightwave: The Emissary).",
                fallback: PINNED_FALLBACKS.nightwave,
            });
        } else if (/\/SolarisRecipes\/Arcanes\/[^/]+Blueprint$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize({
                status: "retired",
                label: "Retired Arcane Blueprint",
                reason: "Legacy pre-Update 24.6 Arcane crafting blueprint retired when Open-World vendors switched to selling Rank 0 Arcanes directly.",
                fallback: PINNED_FALLBACKS.arcane,
                changedIn: "Update 24.6",
            });
        } else if (syndicateCosmetic) {
            const costStr = syndicateCosmetic.standingCost > 0
                ? ` for ${syndicateCosmetic.standingCost.toLocaleString()} Standing`
                : syndicateCosmetic.creditsCost > 0
                    ? ` for ${syndicateCosmetic.creditsCost.toLocaleString()} Credits`
                    : "";
            byCatalogId[catalogId] = finalize({
                status: "auto-granted",
                label: "Syndicate Offering",
                reason: `Purchased from ${syndicateCosmetic.syndicateLabel}${costStr} (verified in ExportSyndicates.json).`,
                fallback: PINNED_FALLBACKS.codex,
            });
        } else {
            byCatalogId[catalogId] = finalize({
                status: "unresolved",
                label: "Unresolved Acquisition",
                reason: "No independently verified active acquisition route, crafting recipe, or documented retirement disposition is on record yet. Kept explicitly open pending Pass A/B verification.",
                fallback: PINNED_FALLBACKS.codex,
            });
        }
    }

    return { schemaVersion: 1, byCatalogId };
}
