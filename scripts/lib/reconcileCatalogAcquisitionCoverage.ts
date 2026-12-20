import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { ItemAcquisitionDisposition } from "../../src/domain/items/itemAcquisitionDispositions";
import { isRetiredTowerKey } from "../../src/domain/items/internalFarmingRecord";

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

function wikiSlug(name: string): string {
    return encodeURIComponent(name.trim().replace(/\s+/g, "_"));
}

function wikiUrlForName(name: string): string {
    return `${WIKI}${wikiSlug(name)}`;
}

function wikiEvidence(slug: string, field: string, label?: string): SourceEvidence {
    const clean = slug.replace(/^\/+|\/+$/g, "");
    return {
        source: "warframe-wiki",
        dataset: `Warframe Wiki: ${label ?? decodeURIComponent(clean).replace(/_/g, " ")}`,
        sourceUrl: `${WIKI}${clean}`,
        field,
        confidence: "verified",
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
        [wikiEvidence("Tasoma_Spore", "Harvested from Tasoma plants inside Duviri caves")],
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
                wikiEvidence(wikiSlug(relicLabel), "Baro Ki'Teer Void Trader exclusive relic offering", relicLabel),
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
    const remainingById = new Map<string, RemainingDispositionEntry>();
    for (const entry of args.remainingDispositions) {
        if (entry.itemId) remainingById.set(entry.itemId, entry);
    }
    const vaultedSet = new Set(args.vaultedRelicKeys.map((key) => key.trim().toLowerCase()));
    const baroSet = new Set(args.baroRelicKeys.map((key) => key.trim().toLowerCase()));

    const byCatalogId: Record<string, ItemAcquisitionDisposition> = {};
    const targetIds = new Set<string>([
        ...args.searchableCatalogIds,
        ...remainingById.keys(),
    ]);

    for (const catalogId of [...targetIds].sort((a, b) => a.localeCompare(b))) {
        const altId = catalogId.startsWith("items:")
            ? `mods:${catalogId.slice("items:".length)}`
            : catalogId.startsWith("mods:")
                ? `items:${catalogId.slice("mods:".length)}`
                : null;
        if (
            args.routedCatalogIds.has(catalogId)
            || (altId && args.routedCatalogIds.has(altId))
            || args.recipeOutputIds.has(catalogId)
            || (altId && args.recipeOutputIds.has(altId))
        ) {
            continue;
        }

        // 1. Curated remaining-item-dispositions.v1.json takes top precedence.
        const curated = remainingById.get(catalogId) ?? (altId ? remainingById.get(altId) : undefined);
        if (curated) {
            const statusMap: Record<string, { status: ItemAcquisitionDisposition["status"]; label: string }> = {
                "verified-unproven-cosmetic": { status: "market-cosmetic", label: "Cosmetic / Market" },
                "verified-unproven-recent-update": { status: "recent-update", label: "Recent Update" },
                "verified-unproven-event-or-promo": { status: "event-or-promo", label: "Event / Promo" },
                "verified-unproven-gameplay": { status: "gameplay-unverified", label: "Special Gameplay" },
            };
            const mapped = statusMap[curated.disposition] ?? { status: "gameplay-unverified", label: "Special Acquisition" };
            byCatalogId[catalogId] = {
                status: mapped.status,
                label: mapped.label,
                reason: curated.reason,
                wikiUrl: curated.evidenceUrl,
            };
            continue;
        }

        const record = args.catalog[catalogId] ?? (altId ? args.catalog[altId] : undefined);
        const rawPath = record?.path ?? catalogId.replace(/^[^:]+:/, "");
        const meta = args.marketMetaByPath.get(rawPath);
        if (!record && !meta) continue;
        const name = record?.displayName || meta?.name || catalogId.split("/").pop() || catalogId;
        const categories = record?.categories ?? (meta?.category ? [meta.category] : []);

        // 2. Relics (Vaulted / Baro / Prime Resurgence / Retired)
        if (categories.includes("Relics") || rawPath.includes("/Types/Game/Projections/")) {
            const relicMatch = name.match(RELIC_NAME_RE);
            const relicKey = relicMatch ? `${relicMatch[1]!.toLowerCase()} ${relicMatch[2]!.toLowerCase()}` : null;
            const relicWikiName = relicMatch ? `${relicMatch[1]} ${relicMatch[2]!.toUpperCase()}` : "Void Relic";
            if (relicKey === "meso v20") {
                byCatalogId[catalogId] = {
                    status: "retired",
                    label: "Retired Relic",
                    reason: "Retired from all mission drop tables in Hotfix 45.0.2; existing owned copies remain openable in Void Fissures.",
                    wikiUrl: wikiUrlForName(relicWikiName),
                };
            } else if (relicKey && baroSet.has(relicKey)) {
                byCatalogId[catalogId] = {
                    status: "event-or-promo",
                    label: "Baro Ki'Teer Relic",
                    reason: "Void Trader exclusive Void Relic brought by Baro Ki'Teer on rotating biweekly visits.",
                    wikiUrl: wikiUrlForName(relicWikiName),
                };
            } else if (relicKey && vaultedSet.has(relicKey)) {
                byCatalogId[catalogId] = {
                    status: "vaulted",
                    label: "Vaulted Relic",
                    reason: "Vaulted Void Relic removed from active mission drop tables. Owned copies remain openable in Void Fissures, and it may return via Varzia's Prime Resurgence.",
                    wikiUrl: wikiUrlForName(relicWikiName),
                };
            } else {
                byCatalogId[catalogId] = {
                    status: "vaulted",
                    label: "Vaulted / Unlisted Relic",
                    reason: "Not currently present in active mission drop tables. Owned copies can still be opened in Void Fissures or acquired through trading / Prime Resurgence.",
                    wikiUrl: wikiUrlForName(relicWikiName),
                };
            }
            continue;
        }

        // 3. Retired Tower Keys & legacy LevelKeys
        if (isRetiredTowerKey(catalogId, categories) || categories.includes("LevelKeys")) {
            const isMutalist = /Mutalist Alad V/i.test(name);
            byCatalogId[catalogId] = {
                status: isMutalist ? "gameplay-unverified" : "retired",
                label: isMutalist ? "Craftable Key" : "Retired Key",
                reason: isMutalist
                    ? "Crafted in the Foundry using Mutalist Alad V Nav Coordinates earned from Infested Outbreak Invasions."
                    : "Legacy mission key retired from active Warframe drop tables (Orokin Void Tower keys were replaced by Void Relics in Specters of the Rail).",
                wikiUrl: wikiUrlForName(isMutalist ? "Mutalist Alad V Assassinate Key" : "Void Key"),
            };
            continue;
        }

        // 4. Honoria / Achievement Titles
        if (categories.includes("Honoria") || rawPath.includes("/Honoria/")) {
            byCatalogId[catalogId] = {
                status: "achievement-title",
                label: "Achievement / Honoria",
                reason: "Profile Honoria title unlocked by completing its associated in-game challenge, mastery, or quest milestone.",
                wikiUrl: wikiUrlForName("Honoria"),
            };
            continue;
        }

        // 5. Codex Quests, Enemies, Nodes
        if (categories.includes("Quests")) {
            byCatalogId[catalogId] = {
                status: "gameplay-unverified",
                label: "Codex Quest",
                reason: "Story or Warframe Quest tracked in your Orbiter Codex and Prerequisites tab rather than a loot drop.",
                wikiUrl: wikiUrlForName(name),
            };
            continue;
        }
        if (categories.includes("Enemy")) {
            byCatalogId[catalogId] = {
                status: "gameplay-unverified",
                label: "Codex Enemy",
                reason: "Codex enemy entry scanned with a Codex or Synthesis Scanner (not an inventory reward item).",
                wikiUrl: wikiUrlForName(name),
            };
            continue;
        }
        if (categories.includes("Node")) {
            byCatalogId[catalogId] = {
                status: "gameplay-unverified",
                label: "Star Chart Node",
                reason: "Star Chart mission node tracked on the Star Chart page rather than a craftable item.",
                wikiUrl: wikiUrlForName(name),
            };
            continue;
        }

        // 6. Focus School Upgrades
        if (rawPath.startsWith("/Lotus/Upgrades/Focus/")) {
            byCatalogId[catalogId] = {
                status: "gameplay-unverified",
                label: "Focus School Upgrade",
                reason: "Unlocked with Focus points inside your Operator Focus School tree after completing The Second Dream.",
                wikiUrl: wikiUrlForName("Focus"),
            };
            continue;
        }

        // 7. Flawed / Beginner / Intermediate / Expert mod variants & Mod Set descriptor stubs
        if (/\/(Beginner|Intermediate|Expert)\//.test(rawPath) || /(Beginner|Intermediate|Expert)$/.test(rawPath)) {
            byCatalogId[catalogId] = {
                status: "gameplay-unverified",
                label: "Flawed / Variant Mod",
                reason: "Flawed mods are sold for Credits at the Mod Storage Box next to Cressa Tal in Iron Wake (Earth). Standard versions drop from normal mission/enemy tables.",
                wikiUrl: wikiUrlForName("Flawed Mods"),
            };
            continue;
        }
        if (/\/Upgrades\/Mods\/Sets\/.+SetMod$/i.test(rawPath) || /NoCostCastChanceAbility\dListener$/i.test(rawPath)) {
            byCatalogId[catalogId] = {
                status: "gameplay-unverified",
                label: "Set / Effect Record",
                reason: "Internal set-bonus or ability-listener definition tied to its parent Mod or Arcane set rather than a separate drop.",
                wikiUrl: wikiUrlForName(name),
            };
            continue;
        }

        // 8. Fish (size variants)
        if (categories.includes("Fish") || rawPath.includes("/Types/Items/Fish/")) {
            byCatalogId[catalogId] = {
                status: "gameplay-unverified",
                label: "Open-World Fishing",
                reason: "Caught by fishing in its open-world landscape (Plains of Eidolon, Orb Vallis, or Cambion Drift) with an appropriate fishing spear and bait.",
                wikiUrl: wikiUrlForName(name),
            };
            continue;
        }

        // 9. Glyphs, Sigils, Emblems, KIM Captura, Cosmetics, Skins, WeaponSkins, Ship Decorations
        const isGlyph = categories.includes("Glyphs") || rawPath.includes("/Glyphs/");
        const isSigil = categories.includes("Sigils") || rawPath.includes("/Sigils/");
        const isCaptura = /Scene$/i.test(rawPath) || /Captura|Scene/i.test(name);
        const isTennoGen = /TennoGen|Steam/i.test(rawPath) || /TennoGen/i.test(meta?.description ?? "");
        const isKimDate = /1999|Hex|KIM/i.test(rawPath) && isCaptura;
        const isCosmetic = isGlyph
            || isSigil
            || categories.includes("Skins")
            || categories.includes("WeaponSkins")
            || categories.includes("FlavourItems")
            || args.exportCustomsPaths.has(rawPath)
            || args.exportFlavourPaths.has(rawPath)
            || /(?:Skin|Helmet|Syandana|Armor|Ephemera|Emblem|Poster|Display|Decoration|Noggle|Floof|Glyph|Sigil|Captura|Color|Palette|Shawzin|Sumdali|Sugatra)/i.test(name);

        if (isKimDate) {
            byCatalogId[catalogId] = {
                status: "event-or-promo",
                label: "1999 KIM / Captura",
                reason: "1999 Höllvania / KIM relationship Captura scene unlocked via The Hex / KIM messaging milestones or Hex vendor offerings.",
                wikiUrl: wikiUrlForName("Captura"),
            };
            continue;
        }
        if (isTennoGen) {
            byCatalogId[catalogId] = {
                status: "market-cosmetic",
                label: "TennoGen Cosmetic",
                reason: "Community-created TennoGen cosmetic purchased via Steam (PC) or Platinum (console) in the in-game Market.",
                wikiUrl: wikiUrlForName("TennoGen"),
            };
            continue;
        }
        if (isGlyph) {
            const isCreatorOrPromo = /Partner|Creator|Content|Promo|Community|Twitch|Anniversary|Pride|Tennocon|Prime\s*Gaming/i.test(`${name} ${rawPath}`);
            byCatalogId[catalogId] = {
                status: isCreatorOrPromo ? "event-or-promo" : "market-cosmetic",
                label: isCreatorOrPromo ? "Creator / Promo Glyph" : "Market / Promo Glyph",
                reason: isCreatorOrPromo
                    ? "Promotional, Warframe Creator, or community event Glyph redeemed via promo code, Twitch Drop, or in-game event."
                    : meta?.marketCost
                        ? `Profile Glyph available in the in-game Market (${meta.marketCost.toLocaleString()} Platinum) or promotional bundles.`
                        : "Profile Glyph obtained from the in-game Market, Prime Access, Warframe Creator promo codes, or seasonal events.",
                wikiUrl: wikiUrlForName("Glyph"),
            };
            continue;
        }
        if (isSigil) {
            const isEventOrPromo = /Anniversary|Event|Twitch|Community|Prime|Boss|Acolyte|Founder|Login|Nightwave/i.test(`${name} ${rawPath}`);
            byCatalogId[catalogId] = {
                status: isEventOrPromo ? "event-or-promo" : "market-cosmetic",
                label: isEventOrPromo ? "Event / Milestone Sigil" : "Cosmetic Sigil",
                reason: isEventOrPromo
                    ? "Cosmetic Sigil earned from a limited-time event, boss drop, login milestone, Nightwave, or Prime Accessories."
                    : meta?.marketCost
                        ? `Cosmetic Sigil available in the in-game Market (${meta.marketCost.toLocaleString()} Platinum) or Syndicate offerings.`
                        : "Cosmetic Sigil obtained from Syndicate offerings, Market bundles, or seasonal events.",
                wikiUrl: wikiUrlForName("Sigils"),
            };
            continue;
        }
        if (isCosmetic) {
            const isEventPromo = /Anniversary|Event|Tennocon|Twitch|Pride|Solstice|Conquera|Naberus|Star\s*Days|Dog\s*Days|Prime\s*Access|Baro/i.test(`${name} ${rawPath}`);
            const platNote = meta?.marketCost ? ` (${meta.marketCost.toLocaleString()} Platinum)` : "";
            byCatalogId[catalogId] = {
                status: isEventPromo ? "event-or-promo" : "market-cosmetic",
                label: isEventPromo ? "Event / Promo Cosmetic" : "Market Cosmetic",
                reason: isEventPromo
                    ? "Seasonal, Prime Access, Baro Ki'Teer, TennoCon, or promotional cosmetic item."
                    : `Cosmetic customization available from the in-game Market${platNote}, bundle collections, or vendor cosmetic offerings.`,
                wikiUrl: wikiUrlForName(name),
            };
            continue;
        }

        // 10. Market slots / utility items
        if (meta?.marketCost && meta.marketCost > 0) {
            byCatalogId[catalogId] = {
                status: "market-cosmetic",
                label: "Market Purchase",
                reason: `Available directly in the in-game Market for ${meta.marketCost.toLocaleString()} Platinum.`,
                wikiUrl: wikiUrlForName(name),
            };
            continue;
        }

        // 11. Catch-all for remaining special/unverified gameplay records (Companion precepts, PvP Conclave, Specters, Incubator recipes)
        const isConclave = /PvP/i.test(rawPath) || /Conclave/i.test(meta?.type ?? "");
        const isPrecept = /Precept|Pet|Sentinel|Moa|Hound|Kavat|Kubrow|Beast/i.test(rawPath);
        const isRetiredArcane = categories.includes("Arcanes") && /Resist|BleedOut|Revive/i.test(rawPath);
        if (isRetiredArcane) {
            byCatalogId[catalogId] = {
                status: "retired",
                label: "Legacy / Unlisted Arcane",
                reason: "Legacy or unreleased Arcane variant not present in active drop tables; see the Warframe Wiki for status.",
                wikiUrl: wikiUrlForName(name),
            };
        } else if (isConclave) {
            byCatalogId[catalogId] = {
                status: "gameplay-unverified",
                label: "Conclave / PvP",
                reason: "Conclave PvP mod obtained from Teshin's Conclave Syndicate offerings or Conclave match end-of-mission rewards.",
                wikiUrl: wikiUrlForName(name),
            };
        } else if (isPrecept) {
            byCatalogId[catalogId] = {
                status: "gameplay-unverified",
                label: "Companion Precept",
                reason: "Companion precept mod granted automatically when acquiring or crafting its associated Sentinel, Kubrow, Kavat, MOA, or Hound.",
                wikiUrl: wikiUrlForName(name),
            };
        } else {
            byCatalogId[catalogId] = {
                status: "gameplay-unverified",
                label: "Special Acquisition",
                reason: "Obtained via quest progression, Incubator breeding, Syndicate/event vendor, or special activity not published as a single mission drop-table row.",
                wikiUrl: wikiUrlForName(name),
            };
        }
    }

    return { schemaVersion: 1, byCatalogId };
}
