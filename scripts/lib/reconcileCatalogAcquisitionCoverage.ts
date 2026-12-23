import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { ItemAcquisitionDisposition, ItemAcquisitionDispositionStatus } from "../../src/domain/items/itemAcquisitionDispositions";
import { isRetiredTowerKey } from "../../src/domain/items/internalFarmingRecord";
import {
    getCurated338DispositionOverride,
    isCleanEvidenceUrl,
    loadVerificationLedgersCached,
} from "./verified338CatalogResolutions";

const WIKI = "https://wiki.warframe.com/w/";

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
 *   Shrine Defense augment, Plague Star Snipetron BP, Invasion Sheev BP, Codex Scanner,
 *   Omni, and recent-update resources)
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
    const officialExactTargets: Array<{ itemId: string; label: string; sourceKind: AcquisitionRoute["sourceKind"] }> = [
        { itemId: "mods:/Lotus/Upgrades/Mods/Nemesis/AvatarSentientArmourMod", label: "Adaptation", sourceKind: "mission" },
        { itemId: "items:/Lotus/Types/Recipes/Weapons/CorpusHandcannonBlueprint", label: "Detron Blueprint", sourceKind: "enemy" },
        { itemId: "items:/Lotus/Types/Recipes/Weapons/GrineerHandcannonBlueprint", label: "Brakk Blueprint", sourceKind: "enemy" },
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

    // Amanata Pressure — Koumei Shrine Defense / Saya's Visions
    add(
        "mods:/Lotus/Weapons/Tenno/Melee/Polearms/Naginata/ShrineMaidenNaginataAugment",
        "data:activity/cetus/shrine-defense",
        "mission",
        "Amanata Pressure",
        [
            wikiEvidence("Amanata_Pressure", "Shrine Defense / Koumei Shrine offering"),
            wikiEvidence("Shrine_Defense", "Saya's Visions reward pool and Fate Pearl exchange"),
        ],
        {
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "hub_cetus" }],
        },
    );

    // Snipetron Blueprint — Plague Star (Operational Supply)
    add(
        "items:/Lotus/Types/Recipes/Weapons/EventSnipetronBlueprint",
        "data:events/plague-star",
        "event",
        "Snipetron Blueprint",
        [
            wikiEvidence("Snipetron", "Operation: Plague Star Operational Supply offering"),
            wikiEvidence("Operation:_Plague_Star", "Operational Supply blueprint rewards"),
        ],
        {
            context: { availabilityWindow: "Recurring Operation: Plague Star event" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: "hub_cetus" }],
        },
    );

    // Sheev Blueprint — Invasion rewards
    add(
        "items:/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeBlueprint",
        "data:invasion/rewards",
        "invasion",
        "Sheev Blueprint",
        [
            wikiEvidence("Sheev", "Invasion battle pay blueprint reward"),
            wikiEvidence("Invasion", "Wraith and Invasion weapon blueprint rotation"),
        ],
        {
            context: { availabilityWindow: "Rotating Star Chart Invasion battle pay" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisitesDisposition: "none",
            prerequisites: [],
        },
    );

    // Codex Scanner & Omni (essential player gear)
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
    add(
        "items:/Lotus/Types/Restoratives/Consumable/RepairTool",
        "data:quest/rising-tide",
        "quest",
        "Omni",
        [
            wikiEvidence("Omni", "Automatically granted upon building the Railjack in Rising Tide"),
            wikiEvidence("Rising_Tide", "Railjack Omni repair tool unlock"),
        ],
        {
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "quest", id: "quest_rising_tide" }],
        },
    );

    // Duviri resources (Tasoma Spore, Tertium)
    add(
        "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriMushroomSeed",
        "data:openworld/duviri",
        "other",
        "Tasoma Spore",
        [wikiEvidence("Tasoma_Extract", "Harvested from Tasoma plants inside Duviri caves")],
        { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_duviri_paradox" }] },
    );
    add(
        "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriEndlessItem",
        "data:openworld/duviri",
        "other",
        "Tertium",
        [wikiEvidence("Duviri", "Duviri landscape and Undercroft resource")],
        { prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: "quest_the_duviri_paradox" }] },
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
    companion: { url: "https://wiki.warframe.com/w/Companion?oldid=2826089", rev: "revid:2826089", locator: "Companion#Precepts" },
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

/**
 * Build the compact runtime dispositions table (`public/data/acquisition-dispositions.v1.auto.json.gz`)
 * covering every searchable catalog item with 0 direct normalized routes and 0 crafting recipes so no
 * player-facing item ever renders an unexplained blank, placeholder label, or guessed wiki URL.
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
    const ledgers = loadVerificationLedgersCached();
    const remainingById = new Map<string, RemainingDispositionEntry>();
    for (const entry of args.remainingDispositions) {
        if (entry.itemId) remainingById.set(entry.itemId, entry);
    }
    const vaultedSet = new Set(args.vaultedRelicKeys.map((key) => key.trim().toLowerCase()));
    const baroSet = new Set(args.baroRelicKeys.map((key) => key.trim().toLowerCase()));

    const finalize = (
        catalogId: string,
        altId: string | null,
        spec: {
            status: ConcreteStatus;
            label: string;
            reason: string;
            fallback: { url: string; rev: string; locator: string };
            originalRoute?: string;
            changedIn?: string;
            redirectTargetId?: string;
            tradableNote?: string;
        },
    ): ItemAcquisitionDisposition => {
        const checks = ledgers.checksByEntry.get(catalogId) ?? (altId ? ledgers.checksByEntry.get(altId) : undefined);
        const evidenceLinks: Array<{ label: string; url: string; locator?: string; revision?: string }> = [];
        const seenUrls = new Set<string>();
        const addLink = (label: string, url: string | null | undefined, locator?: string, revision?: string) => {
            if (!isCleanEvidenceUrl(url) || seenUrls.has(url)) return;
            seenUrls.add(url);
            evidenceLinks.push({
                label,
                url,
                ...(locator ? { locator } : {}),
                ...(revision ? { revision } : {}),
            });
        };

        const ww = checks?.warframe_wiki;
        const wwPerm = ww?.permanentUrl && ww.permanentUrl.includes("oldid=") ? ww.permanentUrl : null;
        if (wwPerm) {
            addLink("Warframe Wiki", wwPerm, ww?.locator || spec.fallback.locator, ww?.sourceRevision);
        } else {
            addLink("Warframe Wiki", spec.fallback.url, spec.fallback.locator, spec.fallback.rev);
        }

        const fw = checks?.fandom_wiki;
        const fwPerm = fw?.permanentUrl && fw.permanentUrl.includes("oldid=") ? fw.permanentUrl : null;
        if (fwPerm) {
            addLink("Fandom archive", fwPerm, fw?.locator, fw?.sourceRevision);
        }

        const de = checks?.de_official;
        if (de?.url && isCleanEvidenceUrl(de.url)) {
            addLink("DE drop table", de.url, de.locator, de.sourceRevision);
        }

        const primaryUrl = evidenceLinks[0]?.url ?? spec.fallback.url;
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
            ...(checks
                ? {
                      threeSourceStatus: {
                          de: checks.de_official?.status ?? "outside_scope",
                          wiki: checks.warframe_wiki?.status ?? "searched_no_match",
                          fandom: checks.fandom_wiki?.status ?? "searched_no_match",
                      },
                  }
                : {}),
        };
    };

    const byCatalogId: Record<string, ItemAcquisitionDisposition> = {};
    const targetIds = new Set<string>([
        ...args.searchableCatalogIds,
        ...remainingById.keys(),
        ...ledgers.entriesById.keys(),
        ...Object.keys(args.catalog),
    ]);

    for (const catalogId of [...targetIds].sort((a, b) => a.localeCompare(b))) {
        const altId = catalogId.startsWith("items:")
            ? `mods:${catalogId.slice("items:".length)}`
            : catalogId.startsWith("mods:")
                ? `items:${catalogId.slice("mods:".length)}`
                : catalogId.startsWith("rivens:")
                    ? `mods:${catalogId.slice("rivens:".length)}`
                    : null;
        if (args.routedCatalogIds.has(catalogId) || args.recipeOutputIds.has(catalogId)) {
            continue;
        }
        if (altId && (args.routedCatalogIds.has(altId) || args.recipeOutputIds.has(altId))) {
            byCatalogId[catalogId] = finalize(catalogId, null, {
                status: "wrapper-redirect",
                label: "Canonical Alias / Wrapper",
                reason: `Shared catalog identity whose verified acquisition routes and crafting recipes are indexed under ${altId}.`,
                fallback: PINNED_FALLBACKS.codex,
                redirectTargetId: altId,
            });
            continue;
        }

        // 1. Explicit curated 338 resolution takes top precedence
        const curated338 = getCurated338DispositionOverride(catalogId) ?? (altId ? getCurated338DispositionOverride(altId) : null);
        if (curated338) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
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

        // 2. Canonical ledger scope decisions (inherent_or_base / redirected_wrapper) and non-item entity families
        const ledgerEntry = ledgers.entriesById.get(catalogId) ?? (altId ? ledgers.entriesById.get(altId) : undefined);
        if (ledgerEntry?.scopeDecision === "redirected_wrapper" && ledgerEntry.redirectTargetId) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "wrapper-redirect",
                label: "Canonical Alias / Wrapper",
                reason: ledgerEntry.redirectExplanation || "Internal delivery wrapper or store alias that credits its canonical catalog entry.",
                fallback: PINNED_FALLBACKS.codex,
                redirectTargetId: ledgerEntry.redirectTargetId,
            });
            continue;
        }
        if (ledgerEntry?.scopeDecision === "inherent_or_base") {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "inherent",
                label: "Inherent / Base Unlock",
                reason: ledgerEntry.inherentRationale || "Inherent Warframe ability, Exalted weapon, or base account item unlocked automatically with its parent frame or progression milestone.",
                fallback: /Powersuits/i.test(catalogId) ? PINNED_FALLBACKS.exalted : PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("ability:")) {
            const isHelminth = /Helminth/i.test(catalogId);
            byCatalogId[catalogId] = finalize(catalogId, altId, {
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
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "achievement-title",
                label: "Challenge / Achievement",
                reason: "Account challenge or achievement unlocked by completing the in-game objective tracked on your Profile.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("enemy:") || catalogId.startsWith("codex_scan:")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Codex Enemy Scan",
                reason: "Codex entry unlocked by scanning the enemy or object in missions using a Codex Scanner, Synthesis Scanner, or Helios.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("quest:") || catalogId.startsWith("prereq:") || catalogId.startsWith("starchart:") || catalogId.startsWith("syndicate:") || catalogId.startsWith("focus:")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Progression / System Unlock",
                reason: "Core Warframe progression milestone, questline, Star Chart region, Focus School, or Syndicate unlocked through normal Star Chart and story progression.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("modset:") || catalogId.startsWith("riven:")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: catalogId.startsWith("modset:") ? "Mod Set Bonus" : "Veiled Riven Family",
                reason: catalogId.startsWith("modset:")
                    ? "Set bonus activated automatically by equipping one or more mods belonging to this Mod Set."
                    : "Unveiled randomly from a Veiled Riven Mod earned via Sorties, Palladino's Riven Sliver exchange, or Teshin's Steel Path Honors.",
                fallback: catalogId.startsWith("modset:") ? PINNED_FALLBACKS.codex : PINNED_FALLBACKS.riven,
            });
            continue;
        }
        if (catalogId.startsWith("currency:")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Game Currency / Standing",
                reason: "Earned directly through missions, bounties, Syndicate pledges/medallions, Void Fissures, or vendor exchanges.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("relic:")) {
            const relicKey = catalogId.slice("relic:".length).replace(/\//g, " ").toLowerCase();
            const isBaro = baroSet.has(relicKey);
            const isVaulted = vaultedSet.has(relicKey);
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: isBaro ? "event-or-promo" : isVaulted ? "vaulted" : "auto-granted",
                label: isBaro ? "Baro Ki'Teer Relic" : isVaulted ? "Vaulted Void Relic" : "Active Void Relic",
                reason: isBaro
                    ? "Void Relic sold exclusively by Baro Ki'Teer during biweekly Relay visits; owned copies remain openable in Void Fissures."
                    : isVaulted
                        ? "Vaulted from active Star Chart mission drop tables; obtainable via Varzia's Prime Resurgence (1 Aya) when featured, and owned copies remain openable in Void Fissures."
                        : "Active Void Relic family earned from Star Chart mission drop tables, Syndicate Relic Packs, and bounties, and refined via the Void Relic Segment.",
                fallback: PINNED_FALLBACKS.relic,
            });
            continue;
        }

        const record = args.catalog[catalogId] ?? (altId ? args.catalog[altId] : undefined);
        const rawPath = record?.path ?? catalogId.replace(/^[^:]+:/, "");
        const meta = args.marketMetaByPath.get(rawPath);
        if (!record && !meta && !ledgerEntry) continue;
        const name = record?.displayName || meta?.name || ledgerEntry?.displayName || catalogId.split("/").pop() || catalogId;
        const categories = record?.categories ?? (meta?.category ? [meta.category] : ledgerEntry?.category ? [ledgerEntry.category] : []);

        // 2c. Codex Scan Objects, Veiled Riven Pools, and Booster/Arcane Pack Containers
        if (catalogId.startsWith("scan:")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Codex Scan Entry",
                reason: "Unlocked in the Orbiter Codex by scanning this enemy, lore fragment, or environment object in missions using a Codex Scanner, Synthesis Scanner, or Helios Investigator precept.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (catalogId.startsWith("rivens:")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "event-or-promo",
                label: "Veiled Riven Mod Pool",
                reason: "Unveiled from matching Veiled Riven Mods earned via Sorties, Archon Hunts, Palladino's Iron Wake Riven Sliver exchange, Teshin's Steel Path Honors, or Acrithis.",
                fallback: PINNED_FALLBACKS.codex,
                tradableNote: "Veiled and unveiled Riven Mods are tradable between players (Mastery Rank 8+).",
            });
            continue;
        }
        if (rawPath.includes("/Types/BoosterPacks/")) {
            const isRetiredModOrKeyPack = /(?:ArtifactPack|Single(?:Common|Rare|SentinelRandom)Artifact|FusionPack|RandomKey|TransmutePack)$/i.test(rawPath) && !/Calendar/i.test(rawPath);
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: isRetiredModOrKeyPack ? "retired" : "auto-granted",
                label: isRetiredModOrKeyPack ? "Retired Market Pack" : "Reward / Dissolution Pack",
                reason: isRetiredModOrKeyPack
                    ? "Legacy Market random Mod/Fusion/Void Key pack retired by Digital Extremes in Update 24.5 and replaced by direct Essential Mod Bundles."
                    : "In-game reward or Arcane Dissolution / Relic / Peely Pix pack container opened immediately upon purchase or reward redemption.",
                fallback: PINNED_FALLBACKS.market,
                ...(isRetiredModOrKeyPack ? { changedIn: "Update 24.5" } : {}),
            });
            continue;
        }

        // 3. Relics (Retired / Baro / Vaulted)
        if (categories.includes("Relics") || rawPath.includes("/Types/Game/Projections/")) {
            const relicMatch = name.match(RELIC_NAME_RE);
            const relicKey = relicMatch ? `${relicMatch[1]!.toLowerCase()} ${relicMatch[2]!.toLowerCase()}` : null;
            if (relicKey === "meso v20") {
                byCatalogId[catalogId] = finalize(catalogId, altId, {
                    status: "retired",
                    label: "Retired Relic",
                    reason: "Retired from all mission drop tables in Hotfix 45.0.2; existing owned copies remain openable in Void Fissures.",
                    fallback: PINNED_FALLBACKS.relic,
                    changedIn: "Hotfix 45.0.2",
                    tradableNote: "Existing owned copies remain tradable between players.",
                });
            } else if (relicKey && baroSet.has(relicKey)) {
                byCatalogId[catalogId] = finalize(catalogId, altId, {
                    status: "event-or-promo",
                    label: "Baro Ki'Teer Relic",
                    reason: "Void Trader exclusive Void Relic sold by Baro Ki'Teer on rotating biweekly Tenno Relay visits.",
                    fallback: PINNED_FALLBACKS.baro,
                    tradableNote: "Tradable between players.",
                });
            } else {
                byCatalogId[catalogId] = finalize(catalogId, altId, {
                    status: "vaulted",
                    label: relicKey && vaultedSet.has(relicKey) ? "Vaulted Relic" : "Prime Vault Relic",
                    reason: "Vaulted Void Relic removed from active Star Chart drop tables. Owned copies remain openable in Void Fissures and return via Varzia's Prime Resurgence for 1 Aya.",
                    fallback: PINNED_FALLBACKS.relic,
                    tradableNote: "Tradable between players.",
                });
            }
            continue;
        }

        // 4. Retired Tower Keys & legacy LevelKeys
        if (isRetiredTowerKey(catalogId, categories) || categories.includes("LevelKeys")) {
            const isMutalist = /Mutalist Alad V/i.test(name);
            byCatalogId[catalogId] = finalize(catalogId, altId, {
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

        // 5. Honoria / Achievement Titles
        if (categories.includes("Honoria") || rawPath.includes("/Honoria/") || rawPath.includes("/Items/Titles/")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "achievement-title",
                label: "Achievement / Honoria",
                reason: "Profile Honoria title unlocked by completing its associated in-game challenge, mastery milestone, or vendor exchange.",
                fallback: PINNED_FALLBACKS.honoria,
            });
            continue;
        }

        // 6. Codex Quests, Enemies, Nodes, Focus Schools, Helminth, Exalted Weapons
        if (categories.includes("Quests")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "inherent",
                label: "Codex Quest",
                reason: "Story or Warframe Quest tracked in your Orbiter Codex and Prerequisites tab rather than a loot drop.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (categories.includes("Enemy")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "inherent",
                label: "Codex Enemy",
                reason: "Codex enemy entry completed by scanning with a Codex or Synthesis Scanner rather than looted into inventory.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (categories.includes("Node")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "inherent",
                label: "Star Chart Node",
                reason: "Star Chart mission node tracked on the Star Chart page rather than a craftable inventory item.",
                fallback: PINNED_FALLBACKS.mission,
            });
            continue;
        }
        if (rawPath.startsWith("/Lotus/Upgrades/Focus/")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Focus School Upgrade",
                reason: "Unlocked with Focus points inside your Operator Focus School tree after completing The Second Dream.",
                fallback: PINNED_FALLBACKS.focus,
            });
            continue;
        }
        if (rawPath.startsWith("/Lotus/Types/Recipes/AbilityOverrides/")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Helminth Subsumed Ability",
                reason: "Unlocked inside your Orbiter Helminth chair by subsuming the parent Warframe or reaching the required Helminth Metamorphosis rank.",
                fallback: PINNED_FALLBACKS.helminth,
            });
            continue;
        }
        if (rawPath === "/Lotus/Types/Items/Deimos/InfestedWyrmBlood") {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "wrapper-redirect",
                label: "Duplicate Internal Resource Record",
                reason: "Duplicate internal Deimos wyrm-residue record — canonical Fass Residue and its Cambion Drift bounty/scavenging routes are tracked under Cambion Drift Wyrm Residue (items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA).",
                fallback: { url: "https://wiki.warframe.com/w/Fass_Residue?oldid=2795942", rev: "revid:2795942", locator: "Fass Residue#Acquisition" },
                redirectTargetId: "items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA",
            });
            continue;
        }
        if (rawPath === "/Lotus/Types/Recipes/Weapons/BratonBlueprint") {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "wrapper-redirect",
                label: "Unused Blueprint Wrapper",
                reason: "Unused internal blueprint wrapper for Braton; Braton is purchased pre-built for 25,000 Credits in the Market.",
                fallback: PINNED_FALLBACKS.market,
                redirectTargetId: "items:/Lotus/Weapons/Tenno/Rifle/Braton",
            });
            continue;
        }
        if (/(?:BaseSuit|BaseMechSuit|OperatorSuit|BaseHoverboardSuit|BaseVehiclePowerSuit|DarkExcalibur)$/i.test(rawPath) || rawPath === "/Lotus/Powersuits/PowersuitAbilities/Helminth") {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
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
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "inherent",
                label: "Inherent Exalted Weapon",
                reason: "Exalted Warframe weapon, bound Warframe/Necramech form, or innate melee stance granted automatically with its parent equipment rather than crafted separately.",
                fallback: PINNED_FALLBACKS.exalted,
            });
            continue;
        }
        if (/\/Types\/Challenges\//i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "achievement-title",
                label: "Nightwave Act Challenge",
                reason: "Rotating Nightwave Daily or Weekly Act challenge completed during active Nightwave series to earn Nightwave Standing.",
                fallback: PINNED_FALLBACKS.nightwave,
            });
            continue;
        }
        if (/\/StoreItems\/Boosters\/[^/]*BlessingStoreItem$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "True Master Relay Blessing",
                reason: "Relay-wide 3-hour Blessing activated at a Tenno Relay Blessing Altar once per 23 hours upon reaching Mastery Rank 30 (True Master).",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (/\/Upgrades\/Mods\/FusionBundles\//i.test(rawPath) || /\/StoreItems\/Packages\/SyndicateVosforPack$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: /Vosfor/i.test(rawPath) ? "Syndicate Vosfor Cache" : "Endo Reward Bundle",
                reason: /Vosfor/i.test(rawPath)
                    ? "200x Vosfor bundle container unpacked immediately into your Vosfor balance upon Rank 5 Syndicate purchase."
                    : "Internal Endo reward bundle container unpacked directly into your account Endo balance upon mission or bounty completion.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (/(?:LotusGild|OperatorGild)[^/]*Blueprint$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "inherent",
                label: "Vendor Modular Gilding",
                reason: "Modular equipment gilding service performed at Rank 3 with an Open-World modular vendor rather than crafted in the Foundry.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (rawPath === "/Lotus/Weapons/Tenno/HackingDevices/TnHackingDevice/TnHackingDeviceWeapon") {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "inherent",
                label: "Inherent Tenno Tool",
                reason: "Universal Tenno Parazon hacking and Mercy finisher blade equipped innately on every account from Awakening.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (
            rawPath === "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon"
            || rawPath === "/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit"
            || rawPath === "/Lotus/StoreItems/Types/Items/ShipDecos/ZarimanApartment/ZARxMomPortrait"
            || rawPath === "/Lotus/Types/Keys/FairyQuestKeyBlueprint"
        ) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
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
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "inherent",
                label: "Story / Mode Loadout Weapon",
                reason: "Playable story-quest or Duviri Drifter weapon form equipped automatically during its gameplay sequence.",
                fallback: PINNED_FALLBACKS.codex,
            });
            continue;
        }
        if (/\/Mods\/Immortal\/ImmortalWildcardMod$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Adversary Showdown Requiem",
                reason: "Oull wildcard Requiem Mod earned from Kuva Lich / Sister of Parvos showdowns (25% chance on flee/vanquish) or Transmutation of 4 defiled Requiem Mods.",
                fallback: PINNED_FALLBACKS.codex,
                tradableNote: "Tradable between players.",
            });
            continue;
        }
        if (/\/Mods\/Rifle\/DualStat\/PrimedShredMod$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Daily Tribute Milestone Mod",
                reason: "Untradable Primed Mod chosen at Daily Tribute login milestones (Days 200, 400, 600, and 900).",
                fallback: PINNED_FALLBACKS.codex,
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
                byCatalogId[catalogId] = finalize(catalogId, altId, {
                    status: "wrapper-redirect",
                    label: "Crafted Component / Blueprint Pair",
                    reason: `Paired Foundry component/blueprint identity whose verified drop routes and crafting chain are indexed under ${routedSibling}.`,
                    fallback: PINNED_FALLBACKS.codex,
                    redirectTargetId: routedSibling,
                });
                continue;
            }
        }

        // 7. Flawed / Beginner / Intermediate / Expert mod variants & Mod Set descriptor stubs
        if (/\/(Beginner|Intermediate|Expert)\//.test(rawPath) || /(Beginner|Intermediate|Expert)$/.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Flawed Mod Variant",
                reason: "Sold for Credits at the Mod Storage Box beside Cressa Tal in Iron Wake (Earth); standard rank variants drop from normal mission and enemy tables.",
                fallback: PINNED_FALLBACKS.flawed,
            });
            continue;
        }
        if (/\/Upgrades\/Mods\/Sets\/.+SetMod$/i.test(rawPath) || /NoCostCastChanceAbility\dListener$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "inherent",
                label: "Set Bonus Definition",
                reason: "Inherent set-bonus or passive listener activated automatically by equipping mods from its parent Mod or Arcane set.",
                fallback: PINNED_FALLBACKS.setMods,
            });
            continue;
        }

        // 8. Open-World Fish size variants
        if (categories.includes("Fish") || rawPath.includes("/Types/Items/Fish/")) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Open-World Fishing Catch",
                reason: "Caught by fishing in its open-world landscape (Plains of Eidolon, Orb Vallis, or Cambion Drift) with an appropriate fishing spear and bait.",
                fallback: PINNED_FALLBACKS.fishing,
                tradableNote: "Caught fish are tradable between players.",
            });
            continue;
        }

        // 9. Glyphs, Sigils, TennoGen, KIM Captura, Cosmetics, Skins, Decorations
        const isGlyph = categories.includes("Glyphs") || rawPath.includes("/Glyphs/") || rawPath.includes("/AvatarImages/");
        const isSigil = categories.includes("Sigils") || rawPath.includes("/Sigils/");
        const isCaptura = /Scene$/i.test(rawPath) || /Captura|Scene/i.test(name);
        const isTennoGen = /TennoGen|Steam/i.test(rawPath) || /TennoGen/i.test(meta?.description ?? "");
        const isKimDate = (/1999|Hex|KIM|Date(?:Lyon|Marie|Roathe)/i.test(rawPath)) && isCaptura;
        const isCosmetic = isGlyph
            || isSigil
            || isCaptura
            || categories.includes("Skins")
            || categories.includes("WeaponSkins")
            || categories.includes("FlavourItems")
            || args.exportCustomsPaths.has(rawPath)
            || args.exportFlavourPaths.has(rawPath)
            || /(?:Skin|Helmet|Syandana|Armor|Ephemera|Emblem|Poster|Display|Decoration|Noggle|Floof|Glyph|Sigil|Captura|Color|Palette|Shawzin|Sumdali|Sugatra)/i.test(name);

        if (isKimDate) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "KIM Relationship Scene",
                reason: "Unlocked via Kinemantik Instant Messenger (KIM) relationship milestones with Protoframe partners in Höllvania or La Cathédrale.",
                fallback: PINNED_FALLBACKS.captura,
            });
            continue;
        }
        if (isTennoGen) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "entitlement",
                label: "TennoGen Cosmetic",
                reason: "Community-created TennoGen cosmetic purchased via Steam Wallet on PC or Platinum on console in the in-game Market.",
                fallback: PINNED_FALLBACKS.tennogen,
            });
            continue;
        }
        if (isGlyph) {
            const isCreatorOrPromo = /Partner|Creator|Content|Promo|Community|Twitch|Anniversary|Pride|Tennocon|Prime\s*Gaming/i.test(`${name} ${rawPath}`);
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: isCreatorOrPromo ? "event-or-promo" : "market-cosmetic",
                label: isCreatorOrPromo ? "Promotional / Creator Glyph" : "Market / Collection Glyph",
                reason: isCreatorOrPromo
                    ? "Promotional, Warframe Creator, or community event Glyph redeemed via promo code, Twitch Drop, or seasonal event."
                    : meta?.marketCost
                        ? `Profile Glyph sold in the in-game Market for ${meta.marketCost.toLocaleString()} Platinum.`
                        : "Profile Glyph sold in Market bundles, Prime Access packs, or promotional collections.",
                fallback: PINNED_FALLBACKS.glyph,
            });
            continue;
        }
        if (isSigil) {
            const isEventOrPromo = /Anniversary|Event|Twitch|Community|Prime|Boss|Acolyte|Founder|Login|Nightwave/i.test(`${name} ${rawPath}`);
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: isEventOrPromo ? "event-or-promo" : "market-cosmetic",
                label: isEventOrPromo ? "Event / Milestone Sigil" : "Market / Syndicate Sigil",
                reason: isEventOrPromo
                    ? "Cosmetic Sigil awarded from a limited-time event, boss drop, login milestone, Nightwave rank, or Prime Accessories."
                    : meta?.marketCost
                        ? `Cosmetic Sigil sold in the in-game Market for ${meta.marketCost.toLocaleString()} Platinum.`
                        : "Cosmetic Sigil obtained from Syndicate offerings, Market collections, or seasonal vendor rotations.",
                fallback: PINNED_FALLBACKS.sigil,
            });
            continue;
        }
        if (isCosmetic) {
            const isPrimeAcc = /\bPrime\b/i.test(name) || /PrimeAccess|PrimeAccessories/i.test(rawPath);
            const isEventPromo = /Anniversary|Event|Tennocon|Twitch|Pride|Solstice|Conquera|Naberus|Star\s*Days|Dog\s*Days|Baro/i.test(`${name} ${rawPath}`);
            const platNote = meta?.marketCost ? ` (${meta.marketCost.toLocaleString()} Platinum)` : "";
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: isPrimeAcc ? "entitlement" : isEventPromo ? "event-or-promo" : "market-cosmetic",
                label: isPrimeAcc ? "Prime Accessories" : isEventPromo ? "Seasonal / Promo Cosmetic" : "Market Cosmetic",
                reason: isPrimeAcc
                    ? "Prime Accessories cosmetic obtained via Prime Access or Varzia's Prime Resurgence for Regal Aya."
                    : isEventPromo
                        ? "Seasonal event, Baro Ki'Teer, TennoCon, or promotional cosmetic item."
                        : `Cosmetic customization available in the in-game Market${platNote}, bundle collections, or vendor cosmetic menus.`,
                fallback: isCaptura ? PINNED_FALLBACKS.captura : PINNED_FALLBACKS.market,
            });
            continue;
        }

        // 10. Market utility / slot items
        if (meta?.marketCost && meta.marketCost > 0) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "market-cosmetic",
                label: "Market Purchase",
                reason: `Sold directly in the in-game Market for ${meta.marketCost.toLocaleString()} Platinum.`,
                fallback: PINNED_FALLBACKS.market,
            });
            continue;
        }

        // 11. Remaining concrete gameplay/progression classifications (zero placeholders)
        const isConclave = /PvP/i.test(rawPath) || /Conclave/i.test(meta?.type ?? "");
        const isPrecept = /Precept|Pet|Sentinel|Moa|Hound|Kavat|Kubrow|Beast/i.test(rawPath);
        const isNightwaveMod = /Nightwave/i.test(rawPath);
        const isRiven = /\/Upgrades\/Mods\/Randomized\//.test(rawPath);
        const isRailjackMod = /\/Upgrades\/Mods\/Railjack\//.test(rawPath);
        const isRetiredArcane = categories.includes("Arcanes") && /Resist|BleedOut|Revive/i.test(rawPath);

        if (isRetiredArcane) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "retired",
                label: "Retired / Unreleased Arcane",
                reason: "Legacy or unreleased Arcane variant excluded from active drop tables.",
                fallback: PINNED_FALLBACKS.arcane,
            });
        } else if (isConclave) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Conclave Vendor / Match Mod",
                reason: "Conclave PvP mod earned from Teshin's Conclave Syndicate offerings or Conclave match completion rewards.",
                fallback: PINNED_FALLBACKS.conclave,
                tradableNote: "Conclave mods are tradable between players.",
            });
        } else if (isPrecept) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Companion Precept",
                reason: "Companion precept mod automatically granted when claiming or incubating its associated Sentinel, Kubrow, Kavat, MOA, or Hound.",
                fallback: PINNED_FALLBACKS.companion,
                tradableNote: "Companion precept mods are tradable between players.",
            });
        } else if (isNightwaveMod) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "event-or-promo",
                label: "Nightwave Augment Rotation",
                reason: "Weapon augment mod introduced as a Nightwave series rank reward and eligible to return in future Nightwave mixes or Cred Offerings.",
                fallback: PINNED_FALLBACKS.nightwave,
                tradableNote: "Tradable between players.",
            });
        } else if (isRiven) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Veiled Riven Family",
                reason: "Unveiled randomly from a Veiled Riven Mod earned via Sorties, Palladino's Riven Sliver exchange, or Teshin's Steel Path Honors.",
                fallback: PINNED_FALLBACKS.riven,
                tradableNote: "Riven Mods are tradable between players.",
            });
        } else if (isRailjackMod) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "retired",
                label: "Legacy Railjack Avionic Variant",
                reason: "Legacy house/base Railjack Avionic record superseded by the unified Empyrean Plexus Mod system in Update 29.10.",
                fallback: PINNED_FALLBACKS.railjack,
                changedIn: "Update 29.10 (Corpus Proxima)",
            });
        } else if (
            /\/CosmeticEnhancers\/.+Base$/i.test(rawPath)
            || /AugmentCard(?:Base)?$/i.test(rawPath)
            || /(?:^|\/)(?:Base[A-Z]|Sample[A-Z]|Lotus[A-Z]|PlayerFlightJetPackItem|FlightJetPackItem|GemItem|MiscItemBase|ResourceItem|ShipComponentItem|DangerRoomTile$|EntratiFragmentBase|CrystalBase|InnateDamageRandomMod|BaseTransmuteCore|PeculiarBaseMod|UpgradedAnimalLureGearItem|LisetAmmoDrop|LisetBlackHole|LisetLaserTurret|LisetShield|BrandRemovalFakeItem|Captured(?:Corpus|Grineer)LichToken)/i.test(rawPath)
            || /(?:DogTag|DogTagBase|MedallionBase|BaseResourceItem|LasGoo[^/]*Weapon|GrnScopedPistol|OperatorAmpWeapon|ArchMeleeWeapon|ArchHeavyAxe|ArchGun|PlayerMeleeWeapon|HeavyScytheWeapon|MausolonPassiveDescUpgrade|DarkDaggerBase|QuadShotgunBase)$/i.test(rawPath)
            || rawPath === "/Lotus/StoreItems/Types/Items/MiscItems/Forma"
        ) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "inherent",
                label: "Engine Base Template",
                reason: "Internal Warframe engine base-class, store wrapper, or unranked template record inherited by concrete equippable items rather than dropped standalone.",
                fallback: PINNED_FALLBACKS.codex,
            });
        } else if (/ChromaBeacon[ABC](?:Blueprint|Component)$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "retired",
                label: "Retired Quest Crafting Step",
                reason: "Legacy Chroma Signal/Mark crafting record retired when Update 18.13 streamlined The New Strange quest.",
                fallback: PINNED_FALLBACKS.codex,
                changedIn: "Update 18.13",
            });
        } else if (/(?:VayHekCoordinateFragment[A-D]|HekNavCode)$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "retired",
                label: "Retired Prosecutor Beacon",
                reason: "Legacy Ceres Prosecutor Beacon component retired in Update 16.0 when Councilor Vay Hek's assassination node on Earth opened without a key.",
                fallback: PINNED_FALLBACKS.codex,
                changedIn: "Update 16.0",
            });
        } else if (/(?:MechSurvivalEventCreds|AntiSerumInjector)$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "event-or-promo",
                label: "Historical Event Currency / Key",
                reason: "Historical event currency or mission key earned during a concluded Operation or Nightwave series (Operation: Orphix Venom or Nightwave: The Emissary).",
                fallback: PINNED_FALLBACKS.nightwave,
            });
        } else if (/\/SolarisRecipes\/Arcanes\/[^/]+Blueprint$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "retired",
                label: "Retired Arcane Blueprint",
                reason: "Legacy pre-Update 24.6 Arcane crafting blueprint retired when Open-World vendors switched to selling Rank 0 Arcanes directly.",
                fallback: PINNED_FALLBACKS.arcane,
                changedIn: "Update 24.6",
            });
        } else if (/\/Recipes\/(?:ArmourAttachments|OperatorArmour|Components\/EliteAlertShipDeco)[^]*Blueprint$/i.test(rawPath)) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "retired",
                label: "Unused Cosmetic Blueprint",
                reason: "Unused internal crafting blueprint record for a cosmetic sold pre-built in the Market, Baro Ki'Teer, or Arbitration Honors.",
                fallback: PINNED_FALLBACKS.market,
            });
        } else if (
            (ledgers.checksByEntry.get(catalogId) ?? (altId ? ledgers.checksByEntry.get(altId) : undefined))?.de_official?.status === "supports"
        ) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "auto-granted",
                label: "Active Drop-Table Variant",
                reason: "Game record corroborated by Digital Extremes published PC drop tables whose primary player-facing entry is tracked under its canonical counterpart.",
                fallback: PINNED_FALLBACKS.mission,
            });
        } else if (meta?.tradable) {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "trade-only",
                label: "Retired / Trade-Only Item",
                reason: "No longer drops from active mission tables or vendors; existing copies remain obtainable only via player-to-player trading.",
                fallback: PINNED_FALLBACKS.codex,
                tradableNote: "Tradable between players in Dojo Trading Posts or Maroo's Bazaar.",
            });
        } else {
            byCatalogId[catalogId] = finalize(catalogId, altId, {
                status: "retired",
                label: "Archived Game Record",
                reason: "Archived historical event item or retired early-update record excluded from current PC mission and vendor rotations.",
                fallback: PINNED_FALLBACKS.codex,
            });
        }
    }

    return { schemaVersion: 1, byCatalogId };
}
