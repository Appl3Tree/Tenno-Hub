import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { SOURCE_INDEX } from "../../src/catalog/sources/sourceCatalog";
import { isNonPlayableCatalogRecord } from "../../src/domain/catalog/unreleasedCatalogRecords";
import { PR } from "../../src/domain/ids/prereqIds";
import type { ItemAcquisitionDispositionStatus } from "../../src/domain/items/itemAcquisitionDispositions";
import {
    AcquisitionRouteSchema,
    type AcquisitionRoute,
    type CraftingPrerequisite,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { MACHETE, MACHETE_BLUEPRINT } from "./reconcilePlatinumMarket";
import { OFFICIAL_DROP_TABLE_URL } from "./normalizedAcquisitionRoutes";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");
const CORROBORATED_RETRIEVED_AT = "2026-12-22T23:44:47.286Z";

const BANNED_URL_RE = /(?:github\.com\/Appl3Tree\/Tenno-Hub|github\.com\/WFCD\/|warplantool\.com)/i;
const ROOT_HOMEPAGE_RE = /^https?:\/\/(?:wiki\.warframe\.com|warframe\.fandom\.com|www\.warframe\.com)\/?(?:w\/(?:Main_Page|WARFRAME_Wiki)|wiki\/(?:Main_Page|WARFRAME_Wiki))?$/i;

type PrimarySupplementBundle = {
    vaultedRelics: Set<string>;
    baroRelics: Set<string>;
    exportMarketPriceByPath: Map<string, { price: number; file: string }>;
    wikiRevByTitle: Map<string, { resolvedTitle: string; revid: number }>;
    wikiRedirects: Map<string, string>;
};

let cachedPrimaryBundle: PrimarySupplementBundle | null = null;

function readJsonGzIfExists<T>(relPath: string): T | null {
    const abs = path.join(REPO_ROOT, relPath);
    if (!fs.existsSync(abs)) return null;
    const raw = abs.endsWith(".gz") ? gunzipSync(fs.readFileSync(abs)).toString("utf8") : fs.readFileSync(abs, "utf8");
    return JSON.parse(raw) as T;
}

/**
 * Load ONLY primary provider snapshots (DE Public Export JSON, primary Warframe Wiki
 * Lua modules & page-index cache, and generated relic vault status).
 * ZERO circular reads of downstream `scripts/data/acquisition-verification/*.json.gz`.
 */
export function loadPrimarySupplementDataCached(): PrimarySupplementBundle {
    if (cachedPrimaryBundle) return cachedPrimaryBundle;

    const relicVaultRaw = readJsonGzIfExists<{ vaulted?: string[]; baro?: string[] }>(
        "src/data/_generated/relic-vault-status.v1.auto.json",
    );
    const vaultedRelics = new Set((relicVaultRaw?.vaulted ?? []).map((k) => k.trim().toLowerCase()));
    const baroRelics = new Set((relicVaultRaw?.baro ?? []).map((k) => k.trim().toLowerCase()));

    // Augment vaulted/baro relic status directly from primary Module:Void/data when cached
    const luaDoc = readJsonGzIfExists<{ modules?: Array<{ title?: string; content?: string }> }>(
        ".cache/online-acquisition-corpus/warframe_wiki/lua-modules.v1.json.gz",
    );
    const voidModule = luaDoc?.modules?.find((m) => m.title === "Module:Void/data")?.content ?? "";
    if (voidModule) {
        const blocks = voidModule.split(/\n\s*\["/);
        for (let i = 1; i < blocks.length; i++) {
            const block = blocks[i]!;
            const closeIdx = block.indexOf('"]');
            if (closeIdx <= 0) continue;
            const relicName = block.slice(0, closeIdx).trim();
            if (!/^(?:Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+[A-Za-z0-9]+$/i.test(relicName)) continue;
            const key = relicName.toLowerCase();
            if (/IsBaro\s*=\s*true/.test(block)) {
                baroRelics.add(key);
            }
            if (/Vaulted\s*=\s*"[^"]+"/.test(block)) {
                vaultedRelics.add(key);
            }
        }
    }

    const exportMarketPriceByPath = new Map<string, { price: number; file: string }>();
    for (const file of [
        "ExportCustoms.json",
        "ExportFlavour.json",
        "ExportGear.json",
        "ExportResources.json",
        "ExportSentinels.json",
        "ExportWarframes.json",
        "ExportWeapons.json",
    ]) {
        const data = readJsonGzIfExists<Record<string, { platinumCost?: number; excludeFromMarket?: boolean }>>(
            `external/warframe-public-export-plus/raw/${file}`,
        );
        if (!data) continue;
        for (const [itemPath, rec] of Object.entries(data)) {
            if (
                rec &&
                !rec.excludeFromMarket &&
                typeof rec.platinumCost === "number" &&
                Number.isInteger(rec.platinumCost) &&
                rec.platinumCost > 0 &&
                !exportMarketPriceByPath.has(itemPath)
            ) {
                exportMarketPriceByPath.set(itemPath, { price: rec.platinumCost, file });
            }
        }
    }

    const wikiRevByTitle = new Map<string, { resolvedTitle: string; revid: number }>();
    const wikiRedirects = new Map<string, string>();
    const pageIndex = readJsonGzIfExists<{
        byResolvedTitle?: Record<string, { resolvedTitle?: string; revid?: number }>;
        redirectsToResolved?: Record<string, string | { resolvedTitle?: string }>;
    }>(".cache/online-acquisition-corpus/warframe_wiki/page-index.v1.json.gz");
    if (pageIndex?.byResolvedTitle) {
        for (const [title, info] of Object.entries(pageIndex.byResolvedTitle)) {
            if (typeof info.revid === "number" && info.revid > 0) {
                wikiRevByTitle.set(title.toLowerCase(), {
                    resolvedTitle: info.resolvedTitle || title,
                    revid: info.revid,
                });
            }
        }
    }
    if (pageIndex?.redirectsToResolved) {
        for (const [from, to] of Object.entries(pageIndex.redirectsToResolved)) {
            const target = typeof to === "string" ? to : to?.resolvedTitle;
            if (typeof target === "string" && target.length > 0) {
                wikiRedirects.set(from.toLowerCase(), target);
            }
        }
    }

    cachedPrimaryBundle = {
        vaultedRelics,
        baroRelics,
        exportMarketPriceByPath,
        wikiRevByTitle,
        wikiRedirects,
    };
    return cachedPrimaryBundle;
}

export function isCleanEvidenceUrl(url: string | null | undefined): url is string {
    if (!url) return false;
    const trimmed = url.trim();
    return (
        trimmed.startsWith("https://") &&
        !BANNED_URL_RE.test(trimmed) &&
        !ROOT_HOMEPAGE_RE.test(trimmed)
    );
}

export function makePinnedWikiEvidence(
    urlWithOldid: string,
    revision: string,
    datasetTitle: string,
    locator: string,
    field: string,
    source: "warframe-wiki" | "fandom-wiki" = "warframe-wiki",
    retrievedAt = CORROBORATED_RETRIEVED_AT,
): SourceEvidence {
    return {
        source,
        dataset: `${source === "warframe-wiki" ? "Warframe Wiki" : "Warframe Fandom Wiki"}: ${datasetTitle}`,
        field,
        sourceUrl: urlWithOldid,
        sourceRevision: revision,
        retrievedAt,
        locator,
        authorityLabel: source === "warframe-wiki" ? "Warframe Wiki" : "Fandom archive",
        confidence: "verified",
    };
}

export function pinWarframeWikiTitleUrl(
    titleOrSlug: string,
    fallback?: { url: string; revision: string },
): { url: string; revision: string } | null {
    const { wikiRevByTitle, wikiRedirects } = loadPrimarySupplementDataCached();
    const decoded = decodeURIComponent(titleOrSlug).replace(/_/g, " ").trim();
    const lower = decoded.toLowerCase();
    const resolvedName = wikiRedirects.get(lower) ?? decoded;
    const hit = wikiRevByTitle.get(resolvedName.toLowerCase()) ?? wikiRevByTitle.get(lower);
    if (hit) {
        const slug = encodeURIComponent(hit.resolvedTitle.replace(/\s+/g, "_")).replace(/%2F/gi, "/").replace(/%3A/gi, ":");
        return {
            url: `https://wiki.warframe.com/w/${slug}?oldid=${hit.revid}`,
            revision: `revid:${hit.revid}`,
        };
    }
    return fallback ?? null;
}

export function buildCorpusEvidenceForItem(
    _itemId: string,
    fallbackWiki: { url: string; revision: string; title: string; locator: string },
    field: string,
    extra: readonly SourceEvidence[] = [],
): SourceEvidence[] {
    const out: SourceEvidence[] = [
        makePinnedWikiEvidence(fallbackWiki.url, fallbackWiki.revision, fallbackWiki.title, fallbackWiki.locator, field),
    ];
    for (const ev of extra) {
        if (!ev.sourceUrl || isCleanEvidenceUrl(ev.sourceUrl)) {
            out.push(ev);
        }
    }
    return out;
}

function routeId(prefix: string, rewardItemId: string, sourceId: string, discriminator = ""): string {
    const hash = createHash("sha256")
        .update(`${rewardItemId}|${sourceId}|${discriminator}`)
        .digest("hex")
        .slice(0, 24);
    return `route:${prefix}/${hash}`;
}

function formatCostKey(
    costs: ReadonlyArray<{ currencyId: string | null; amount: number | null }>,
    inputs: ReadonlyArray<{ itemId: string; count: number }> = [],
): string {
    return [
        ...costs.map((c) => `${c.currencyId ?? "null"}:${c.amount ?? "null"}`),
        ...inputs.map((i) => `${i.itemId}:${i.count}`),
    ]
        .sort()
        .join(",");
}

type RouteCollector = {
    catalogById: Readonly<Record<string, unknown>>;
    knownSourceIds: ReadonlySet<string> | null;
    emitted: AcquisitionRoute[];
    seenRouteIds: Set<string>;
    seenExactKeys: Set<string>;
    seenSourceCostKeys: Set<string>;
    seenItemSourceSlotKeys: Set<string>;
    seenMarketPlatRewards: Set<string>;
    seenRelicRewards: Set<string>;
};

function createRouteCollector(
    existingRoutes: readonly AcquisitionRoute[],
    catalogById: Readonly<Record<string, unknown>>,
    knownSourceIds: ReadonlySet<string> | null = null,
): RouteCollector {
    const seenRouteIds = new Set<string>();
    const seenExactKeys = new Set<string>();
    const seenSourceCostKeys = new Set<string>();
    const seenItemSourceSlotKeys = new Set<string>();
    const seenMarketPlatRewards = new Set<string>();
    const seenRelicRewards = new Set<string>();

    for (const r of existingRoutes) {
        seenRouteIds.add(r.id);
        const cKey = formatCostKey(r.costs, r.inputs);
        const vKey = r.context.variant ?? r.context.rotation ?? r.context.stageLabel ?? "";
        seenExactKeys.add(`${r.rewardItemId}|${r.sourceId}|${vKey}|${cKey}`);
        seenSourceCostKeys.add(`${r.rewardItemId}|${r.sourceId}|${cKey}`);
        seenItemSourceSlotKeys.add(
            `${r.rewardItemId}|${r.sourceId}|${r.context.rotation ?? ""}|${r.context.stageLabel ?? ""}|${r.context.refinement ?? ""}`,
        );
        if (r.sourceId === "data:market/platinum") {
            seenMarketPlatRewards.add(r.rewardItemId);
        }
        seenRelicRewards.add(r.rewardItemId);
    }

    return {
        catalogById,
        knownSourceIds,
        emitted: [],
        seenRouteIds,
        seenExactKeys,
        seenSourceCostKeys,
        seenItemSourceSlotKeys,
        seenMarketPlatRewards,
        seenRelicRewards,
    };
}

function getCatalogDisplayName(catalogById: Readonly<Record<string, unknown>>, itemId: string, fallback: string): string {
    const rec = catalogById[itemId] as { displayName?: string | null } | undefined;
    return rec?.displayName?.trim() || fallback;
}

function pushSupplementRoute(
    collector: RouteCollector,
    prefix: string,
    spec: Omit<AcquisitionRoute, "id" | "rewardAlias"> & { alias?: string; discriminator?: string; matchBySourceCost?: boolean },
): void {
    if (isNonPlayableCatalogRecord(spec.rewardItemId)) return;
    if (!collector.catalogById[spec.rewardItemId]) return;
    if (collector.knownSourceIds && !collector.knownSourceIds.has(spec.sourceId)) return;
    if (!/^(items|mods|modsets|rivens):\/Lotus\//.test(spec.rewardItemId)) return;
    for (const input of spec.inputs) {
        if (!collector.catalogById[input.itemId]) return;
    }
    for (const cost of spec.costs) {
        if (
            cost.currencyId
            && !cost.currencyId.startsWith("currency:")
            && !collector.catalogById[cost.currencyId]
        ) {
            return;
        }
    }
    const cKey = formatCostKey(spec.costs, spec.inputs);
    const vKey = spec.context.variant ?? spec.context.rotation ?? spec.context.stageLabel ?? "";
    const exactKey = `${spec.rewardItemId}|${spec.sourceId}|${vKey}|${cKey}`;
    const sourceCostKey = `${spec.rewardItemId}|${spec.sourceId}|${cKey}`;
    const slotKey = `${spec.rewardItemId}|${spec.sourceId}|${spec.context.rotation ?? ""}|${spec.context.stageLabel ?? ""}|${spec.context.refinement ?? ""}`;
    if (collector.seenExactKeys.has(exactKey)) return;
    if (spec.matchBySourceCost !== false && cKey.length > 0 && collector.seenSourceCostKeys.has(sourceCostKey)) return;
    if (spec.matchBySourceCost !== false && cKey.length === 0 && collector.seenItemSourceSlotKeys.has(slotKey)) return;

    const primaryEv = spec.evidence[0];
    if (!primaryEv) return;
    const aliasValue = spec.alias ?? getCatalogDisplayName(collector.catalogById, spec.rewardItemId, spec.rewardItemId);

    const computedId = routeId(prefix, spec.rewardItemId, spec.sourceId, spec.discriminator ?? `${vKey}|${cKey}`);
    if (collector.seenRouteIds.has(computedId)) return;

    const parsed = AcquisitionRouteSchema.parse({
        id: computedId,
        rewardItemId: spec.rewardItemId,
        rewardAlias: {
            value: aliasValue,
            scope: "exact-source",
            sourceDataset: primaryEv.dataset,
            rationale: "Verified against online acquisition corpus and canonical game export.",
            evidence: primaryEv,
        },
        sourceId: spec.sourceId,
        sourceKind: spec.sourceKind,
        context: spec.context,
        quantityMin: spec.quantityMin,
        quantityMax: spec.quantityMax,
        chance: spec.chance,
        inputDisposition: spec.inputDisposition,
        inputs: spec.inputs,
        costsDisposition: spec.costsDisposition,
        costs: spec.costs,
        prerequisitesDisposition: spec.prerequisitesDisposition,
        prerequisites: spec.prerequisites,
        availability: spec.availability,
        ...(spec.tradeEligibility ? { tradeEligibility: spec.tradeEligibility } : {}),
        ...(spec.repeatability ? { repeatability: spec.repeatability } : {}),
        evidence: spec.evidence,
    });

    collector.emitted.push(parsed);
    collector.seenRouteIds.add(parsed.id);
    collector.seenExactKeys.add(exactKey);
    collector.seenSourceCostKeys.add(sourceCostKey);
    collector.seenItemSourceSlotKeys.add(slotKey);
    if (parsed.sourceId === "data:market/platinum") {
        collector.seenMarketPlatRewards.add(parsed.rewardItemId);
    }
    collector.seenRelicRewards.add(parsed.rewardItemId);
}

function appendMissingSyndicateVendorRoutes(
    collector: RouteCollector,
    exportSyndicatesRaw: Record<string, unknown>,
): void {
    const makeExportSyndicateEv = (storePath: string, syndicateKey: string): SourceEvidence => ({
        source: "public-export",
        dataset: "Warframe Public Export: ExportSyndicates.json",
        recordPath: storePath,
        field: "favours standingCost, creditsCost and requiredLevel",
        locator: `ExportSyndicates.json#${syndicateKey}.favours[${storePath}]`,
        authorityLabel: "DE Public Export",
        confidence: "verified",
    });

    // 1. Ostron Hok's 6 Zaw Strike Blueprints (1,000 Ostron Standing)
    const hokStrikes: ReadonlyArray<[string, string, string, string]> = [
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipOneBlueprint", "Balla Blueprint", "https://wiki.warframe.com/w/Balla?oldid=2690741", "revid:2690741"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipTwoBlueprint", "Ooltha Blueprint", "https://wiki.warframe.com/w/Ooltha?oldid=2585985", "revid:2585985"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipThreeBlueprint", "Mewan Blueprint", "https://wiki.warframe.com/w/Mewan?oldid=2616822", "revid:2616822"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipFourBlueprint", "Cyath Blueprint", "https://wiki.warframe.com/w/Cyath?oldid=2800827", "revid:2800827"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipFiveBlueprint", "Dehtat Blueprint", "https://wiki.warframe.com/w/Dehtat?oldid=2584786", "revid:2584786"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMelee01/Tip/TipSixBlueprint", "Kronsh Blueprint", "https://wiki.warframe.com/w/Kronsh?oldid=2609991", "revid:2609991"],
    ];
    for (const [itemId, name, url, rev] of hokStrikes) {
        const storePath = itemId.slice("items:".length).replace("/Lotus/Weapons/", "/Lotus/StoreItems/Weapons/");
        pushSupplementRoute(collector, "verified-vendor", {
            alias: name,
            rewardItemId: itemId,
            sourceId: "data:vendor/syndicate/ostron",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/cetus/hok", locationLabel: "Hok, Cetus", variant: "Hok's Anvil (Neutral)" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/ostron", amount: 1000 }],
            prerequisitesDisposition: "known",
            prerequisites: [{ kind: "other", id: PR.HUB_CETUS }],
            availability: "available",
            repeatability: "repeatable",
            evidence: buildCorpusEvidenceForItem(
                itemId,
                { url, revision: rev, title: name.replace(" Blueprint", ""), locator: `${name.replace(" Blueprint", "")}#Acquisition` },
                "Hok Ostron Standing blueprint offering (1,000 Standing)",
                [makeExportSyndicateEv(storePath, "CetusSyndicate")],
            ),
        });
    }

    // 2. Plague Kripath & Plague Keewar Blueprints (Operational Supply 2,000 Standing, event-limited)
    const eventSyn = exportSyndicatesRaw.EventSyndicate as { favours?: Array<{ storeItem?: string; creditsCost?: number }> } | undefined;
    const plagueStrikes: ReadonlyArray<[string, string, string, string]> = [
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Tips/InfestedTipOneBlueprint", "Plague Kripath Blueprint", "https://wiki.warframe.com/w/Plague_Kripath?oldid=2801725", "revid:2801725"],
        ["items:/Lotus/Weapons/Ostron/Melee/ModularMeleeInfested/Tips/InfestedTipTwoBlueprint", "Plague Keewar Blueprint", "https://wiki.warframe.com/w/Plague_Keewar?oldid=2801726", "revid:2801726"],
    ];
    for (const [itemId, name, url, rev] of plagueStrikes) {
        const storePath = itemId.slice("items:".length).replace("/Lotus/Weapons/", "/Lotus/StoreItems/Weapons/");
        const matchedFavour = eventSyn?.favours?.find((f) => f.storeItem === storePath);
        const creditsCost = typeof matchedFavour?.creditsCost === "number" && matchedFavour.creditsCost > 0 ? matchedFavour.creditsCost : 3500;
        pushSupplementRoute(collector, "verified-vendor", {
            alias: name,
            rewardItemId: itemId,
            sourceId: "data:vendor/syndicate/operational-supply",
            sourceKind: "vendor",
            context: {
                vendorId: "data:vendor/cetus/nakak/operational-supply",
                locationLabel: "Nakak, Cetus",
                variant: "Operational Supply Rank 3 (Champion)",
                isEvent: true,
                availabilityWindow: "Operation: Plague Star",
            },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [
                { currencyId: "currency:standing/operational-supply", amount: 2000 },
                { currencyId: "currency:credits", amount: creditsCost },
            ],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "syndicate-rank", id: "syndicate_operational_supply_rank3" },
                { kind: "other", id: PR.HUB_CETUS },
            ],
            availability: "available",
            repeatability: "event-limited",
            evidence: buildCorpusEvidenceForItem(
                itemId,
                { url, revision: rev, title: name.replace(" Blueprint", ""), locator: `${name.replace(" Blueprint", "")}#Acquisition` },
                "Operational Supply Plague Star Strike Blueprint offering (2,000 Standing)",
                [makeExportSyndicateEv(storePath, "EventSyndicate")],
            ),
        });
    }

    // 3. Conclave Rank 5 (Typhoon) Warframes: Excalibur, Mag, Volt (60,000 Conclave Standing)
    const conclaveFrames: ReadonlyArray<[string, string, string, string]> = [
        ["items:/Lotus/Powersuits/Excalibur/Excalibur", "Excalibur", "https://wiki.warframe.com/w/Excalibur?oldid=2827753", "revid:2827753"],
        ["items:/Lotus/Powersuits/Mag/Mag", "Mag", "https://wiki.warframe.com/w/Mag?oldid=2760585", "revid:2760585"],
        ["items:/Lotus/Powersuits/Volt/Volt", "Volt", "https://wiki.warframe.com/w/Volt?oldid=2760659", "revid:2760659"],
    ];
    for (const [itemId, name, url, rev] of conclaveFrames) {
        const storePath = itemId.slice("items:".length).replace("/Lotus/Powersuits/", "/Lotus/StoreItems/Powersuits/");
        pushSupplementRoute(collector, "verified-vendor", {
            alias: name,
            rewardItemId: itemId,
            sourceId: "data:vendor/syndicate/conclave",
            sourceKind: "vendor",
            context: { vendorId: "data:vendor/syndicate/conclave", locationLabel: "Teshin, Relay", variant: "Rank 5: Typhoon" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/conclave", amount: 60000 }],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "syndicate-rank", id: "syndicate_conclave_rank5" },
                { kind: "other", id: PR.HUB_RELAY },
            ],
            availability: "available",
            repeatability: "repeatable",
            evidence: buildCorpusEvidenceForItem(
                itemId,
                { url, revision: rev, title: name, locator: `${name}#Acquisition` },
                "Conclave Rank 5 (Typhoon) built Warframe offering (60,000 Standing)",
                [
                    makePinnedWikiEvidence("https://wiki.warframe.com/w/Conclave?oldid=2813487", "revid:2813487", "Conclave", "Conclave#Offerings", "Typhoon Warframe offerings"),
                    makeExportSyndicateEv(storePath, "ConclaveSyndicate"),
                ],
            ),
        });
    }

    // 4. The Hex (Eleanor / Amir): Elemental Vice (50,000 Hex Standing, Rank 5)
    pushSupplementRoute(collector, "verified-vendor", {
        alias: "Elemental Vice",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/ValenceAdapter",
        sourceId: "data:vendor/syndicate/the-hex",
        sourceKind: "vendor",
        context: {
            vendorId: "data:vendor/hollvania/the-hex",
            locationLabel: "Eleanor Nightingale, Höllvania Central Mall",
            variant: "Rank 5: Pizza Party",
        },
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "known",
        costs: [{ currencyId: "currency:standing/the-hex", amount: 50000 }],
        prerequisitesDisposition: "known",
        prerequisites: [
            { kind: "quest", id: PR.THE_HEX },
            { kind: "syndicate-rank", id: "syndicate_hex_rank5" },
        ],
        availability: "available",
        repeatability: "repeatable",
        evidence: buildCorpusEvidenceForItem(
            "items:/Lotus/Types/Items/MiscItems/ValenceAdapter",
            { url: "https://wiki.warframe.com/w/Elemental_Vice?oldid=2788466", revision: "revid:2788466", title: "Elemental Vice", locator: "Elemental Vice#Acquisition:line[0]" },
            "The Hex Rank 5 offering from Eleanor (50,000 Standing)",
            [makeExportSyndicateEv("/Lotus/StoreItems/Types/Items/MiscItems/ValenceAdapter", "HexSyndicate")],
        ),
    });

    // 5. 6 Main Relay Syndicates: Abyssal Beacon (5,000 Standing, Rank 2)
    const relaySyndicates: ReadonlyArray<[string, string, string, string]> = [
        ["data:vendor/syndicate/arbiters-of-hexis", "currency:standing/arbiters-of-hexis", "syndicate_arbiters_of_hexis_rank2", "ArbitersSyndicate"],
        ["data:vendor/syndicate/cephalon-suda", "currency:standing/cephalon-suda", "syndicate_cephalon_suda_rank2", "CephalonSudaSyndicate"],
        ["data:vendor/syndicate/new-loka", "currency:standing/new-loka", "syndicate_new_loka_rank2", "NewLokaSyndicate"],
        ["data:vendor/syndicate/the-perrin-sequence", "currency:standing/the-perrin-sequence", "syndicate_perrin_sequence_rank2", "PerrinSyndicate"],
        ["data:vendor/syndicate/red-veil", "currency:standing/red-veil", "syndicate_red_veil_rank2", "RedVeilSyndicate"],
        ["data:vendor/syndicate/steel-meridian", "currency:standing/steel-meridian", "syndicate_steel_meridian_rank2", "SteelMeridianSyndicate"],
    ];
    for (const [sourceId, currencyId, rankPrereqId, synExportKey] of relaySyndicates) {
        pushSupplementRoute(collector, "verified-vendor", {
            alias: "Abyssal Beacon",
            rewardItemId: "items:/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem",
            sourceId,
            sourceKind: "vendor",
            context: { vendorId: sourceId, locationLabel: "Relay Syndicate Room", variant: "Rank 2 Offering" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId, amount: 5000 }],
            prerequisitesDisposition: "known",
            prerequisites: [
                { kind: "syndicate-rank", id: rankPrereqId },
                { kind: "other", id: PR.HUB_RELAY },
            ],
            availability: "available",
            repeatability: "repeatable",
            evidence: buildCorpusEvidenceForItem(
                "items:/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem",
                { url: "https://wiki.warframe.com/w/Abyssal_Beacon?oldid=2728033", revision: "revid:2728033", title: "Abyssal Beacon", locator: "Abyssal Beacon#Acquisition:line[0]" },
                "Relay Syndicate Rank 2 Abyssal Beacon offering (5,000 Standing)",
                [makeExportSyndicateEv("/Lotus/StoreItems/Types/Keys/SyndicateCacheHuntBaseKeyItem", synExportKey)],
            ),
        });
    }

    // 6. Operational Supply (Nakak, Plague Star): Umbra Forma (20,000 Standing + 50,000 Credits, event-limited)
    pushSupplementRoute(collector, "verified-vendor", {
        alias: "Umbra Forma",
        rewardItemId: "items:/Lotus/Types/Items/MiscItems/FormaUmbra",
        sourceId: "data:vendor/syndicate/operational-supply",
        sourceKind: "vendor",
        context: {
            vendorId: "data:vendor/cetus/nakak/operational-supply",
            locationLabel: "Nakak, Cetus",
            variant: "Operational Supply Rank 3 (Champion)",
            isEvent: true,
            availabilityWindow: "Operation: Plague Star",
        },
        quantityMin: 1,
        quantityMax: 1,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "known",
        costs: [
            { currencyId: "currency:standing/operational-supply", amount: 20000 },
            { currencyId: "currency:credits", amount: 50000 },
        ],
        prerequisitesDisposition: "known",
        prerequisites: [
            { kind: "syndicate-rank", id: "syndicate_operational_supply_rank3" },
            { kind: "other", id: PR.HUB_CETUS },
        ],
        availability: "available",
        repeatability: "event-limited",
        evidence: buildCorpusEvidenceForItem(
            "items:/Lotus/Types/Items/MiscItems/FormaUmbra",
            { url: "https://wiki.warframe.com/w/Umbra_Forma?oldid=2836439", revision: "revid:2836439", title: "Umbra Forma", locator: "Umbra Forma#Acquisition:line[0]" },
            "Operational Supply Rank 3 built Umbra Forma offering (20,000 Standing + 50,000 Credits)",
            [
                makePinnedWikiEvidence("https://wiki.warframe.com/w/Operational_Supply?oldid=2807610", "revid:2807610", "Operational Supply", "Operational Supply#Offerings", "Operational Supply Umbra Forma offering"),
                makeExportSyndicateEv("/Lotus/StoreItems/Types/Items/MiscItems/FormaUmbra", "EventSyndicate"),
            ],
        ),
    });
}

function appendPlatinumMarketCatalogRoutes(
    collector: RouteCollector,
    allItemsRaw: readonly unknown[],
    exportRecipesRaw: Record<string, unknown>,
): void {
    void exportRecipesRaw;
    const { exportMarketPriceByPath } = loadPrimarySupplementDataCached();
    const candidates = new Map<string, { price: number; origin: "wfcd" | "public-export"; originLabel: string; name?: string }>();
    for (const [itemPath, info] of exportMarketPriceByPath.entries()) {
        if (isNonPlayableCatalogRecord(itemPath)) continue;
        const catRec = collector.catalogById[`items:${itemPath}`] as { displayName?: string | null } | undefined;
        const nameStr = catRec?.displayName ?? "";
        const isCosmeticOrFlavourExport =
            info.file === "ExportCustoms.json"
            || info.file === "ExportFlavour.json"
            || info.file === "ExportResources.json";
        if (!isCosmeticOrFlavourExport && (/\bPrime\b/i.test(nameStr) || /\/Prime/i.test(itemPath))) continue;
        if (!isCosmeticOrFlavourExport && /TennoGen|Steam/i.test(itemPath)) continue;
        candidates.set(itemPath, {
            price: info.price,
            origin: "public-export",
            originLabel: `${info.file}#platinumCost`,
            name: nameStr || undefined,
        });
    }

    for (const raw of allItemsRaw) {
        if (!raw || typeof raw !== "object") continue;
        const item = raw as {
            uniqueName?: unknown;
            name?: unknown;
            marketCost?: unknown;
            excludeFromMarket?: unknown;
            isPrime?: unknown;
            description?: unknown;
        };
        if (typeof item.uniqueName !== "string" || candidates.has(item.uniqueName)) continue;
        if (item.excludeFromMarket === true) continue;
        if (typeof item.marketCost !== "number" || !Number.isInteger(item.marketCost) || item.marketCost <= 0) continue;
        const nameStr = typeof item.name === "string" ? item.name : "";
        const descStr = typeof item.description === "string" ? item.description : "";
        if (item.isPrime === true || /\bPrime\b/i.test(nameStr) || /\/Prime/i.test(item.uniqueName)) continue;
        if (/TennoGen|Steam/i.test(item.uniqueName) || /TennoGen/i.test(descStr)) continue;
        candidates.set(item.uniqueName, {
            price: item.marketCost,
            origin: "wfcd",
            originLabel: "All.json#marketCost",
            name: nameStr || undefined,
        });
    }

    for (const [itemPath, info] of [...candidates.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        if (isNonPlayableCatalogRecord(itemPath)) continue;
        const itemId = `items:${itemPath}`;
        if (!collector.catalogById[itemId] || collector.seenMarketPlatRewards.has(itemId)) continue;
        if (collector.knownSourceIds && !collector.knownSourceIds.has("data:market/platinum")) continue;
        const datasetEv: SourceEvidence =
            info.origin === "wfcd"
                ? {
                      source: "wfcd",
                      dataset: "WFCD Catalog Market Metadata",
                      recordPath: itemPath,
                      field: "marketCost",
                      locator: `${info.originLabel}[${itemPath}]`,
                      authorityLabel: "WFCD dataset",
                      confidence: "verified",
                  }
                : {
                      source: "public-export",
                      dataset: `Warframe Public Export: ${info.originLabel.split("#")[0]}`,
                      recordPath: itemPath,
                      field: "platinumCost",
                      locator: `${info.originLabel}[${itemPath}]`,
                      authorityLabel: "DE Public Export",
                      confidence: "verified",
                  };

        const parsedId = routeId("verified-catalog-market", itemId, "data:market/platinum", String(info.price));
        if (collector.seenRouteIds.has(parsedId)) continue;
        const evidence = buildCorpusEvidenceForItem(
            itemId,
            {
                url: "https://wiki.warframe.com/w/Market?oldid=2808502",
                revision: "revid:2808502",
                title: info.name || "Market",
                locator: "Market#In-Game_Market",
            },
            `Direct Market Platinum purchase (${info.price} Platinum)`,
            [datasetEv],
        );
        const aliasValue = info.name || getCatalogDisplayName(collector.catalogById, itemId, itemPath);
        const route = AcquisitionRouteSchema.parse({
            id: parsedId,
            rewardItemId: itemId,
            rewardAlias: {
                value: aliasValue,
                scope: "exact-source",
                sourceDataset: evidence[0]!.dataset,
                rationale: "Verified direct Platinum Market listing in canonical item catalog and online corpus.",
                evidence: evidence[0]!,
            },
            sourceId: "data:market/platinum",
            sourceKind: "market",
            context: { vendorId: "data:market/platinum", locationLabel: "In-Game Market" },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: "known",
            costs: [{ currencyId: "currency:platinum", amount: info.price }],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            repeatability: "repeatable",
            evidence,
        });
        collector.emitted.push(route);
        collector.seenRouteIds.add(route.id);
        collector.seenMarketPlatRewards.add(itemId);
        collector.seenExactKeys.add(`${itemId}|data:market/platinum||currency:platinum:${info.price}`);
        collector.seenSourceCostKeys.add(`${itemId}|data:market/platinum|currency:platinum:${info.price}`);
    }
}

type CuratedRouteRow = {
    itemId: string;
    sourceId: string;
    sourceKind: AcquisitionRoute["sourceKind"];
    locationLabel: string;
    wikiUrl: string;
    wikiRev: string;
    wikiTitle: string;
    locator: string;
    field: string;
    costs?: Array<{ currencyId: string; amount: number }>;
    costsUnknown?: boolean;
    prereqs?: CraftingPrerequisite[];
    qtyMin?: number;
    qtyMax?: number;
    chance?: AcquisitionRoute["chance"];
    isEvent?: boolean;
    window?: string;
    repeatability?: AcquisitionRoute["repeatability"];
};

const CURATED_338_OBTAINABLE_ROWS: readonly CuratedRouteRow[] = [
    // Kavat Genetic Code starter pack + scan & Market
    { itemId: "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignatureStarterPack", sourceId: "data:market/platinum", sourceKind: "market", locationLabel: "In-Game Market", wikiUrl: "https://wiki.warframe.com/w/Kavat_Genetic_Code?oldid=2831675", wikiRev: "revid:2831675", wikiTitle: "Kavat Genetic Code", locator: "Kavat Genetic Code#Acquisition", field: "Market Kavat Genetic Code purchase (5 Platinum)", costs: [{ currencyId: "currency:platinum", amount: 5 }] },
    { itemId: "items:/Lotus/Types/Game/CatbrowPet/CatbrowGeneticSignatureStarterPack", sourceId: "data:activity/deimos/conservation", sourceKind: "other", locationLabel: "Deimos Missions (Feral Kavats)", wikiUrl: "https://wiki.warframe.com/w/Kavat_Genetic_Code?oldid=2831675", wikiRev: "revid:2831675", wikiTitle: "Kavat Genetic Code", locator: "Kavat Genetic Code#Acquisition", field: "25% scan reward from Feral Kavats on Deimos", chance: { kind: "known", value: 0.25, semantics: "independent-roll" } },
    // Brysko Component Blueprints (Tau Fornax Bounties + Takkatamma)
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoChassisBlueprint", sourceId: "data:bounty/tau/elder-rustgarden", sourceKind: "mission", locationLabel: "Tau Fornax Junkyard Bounty", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Tau Fornax Junkyard Bounty Final Stage (13.89%)", chance: { kind: "known", value: 0.1389, semantics: "table-slot" }, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoChassisBlueprint", sourceId: "data:vendor/tau/takkatamma", sourceKind: "vendor", locationLabel: "Takkatamma, Lastbloom Lounge (Fornax)", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Fornax Alliance vendor offering (Takkatamma)", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoHelmetBlueprint", sourceId: "data:bounty/tau/lastbloom-lounge", sourceKind: "mission", locationLabel: "Tau Fornax Lastbloom Lounge Bounty", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Tau Fornax Lastbloom Lounge Bounty Final Stage (13.89%)", chance: { kind: "known", value: 0.1389, semantics: "table-slot" }, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoHelmetBlueprint", sourceId: "data:vendor/tau/takkatamma", sourceKind: "vendor", locationLabel: "Takkatamma, Lastbloom Lounge (Fornax)", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Fornax Alliance vendor offering (Takkatamma)", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoSystemsBlueprint", sourceId: "data:bounty/tau/manifold-90bf", sourceKind: "mission", locationLabel: "Tau Fornax Docks Bounty", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Tau Fornax Docks Bounty Final Stage (13.89%)", chance: { kind: "known", value: 0.1389, semantics: "table-slot" }, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/Brysko/BryskoSystemsBlueprint", sourceId: "data:vendor/tau/takkatamma", sourceKind: "vendor", locationLabel: "Takkatamma, Lastbloom Lounge (Fornax)", wikiUrl: "https://wiki.warframe.com/w/Brysko?oldid=2832396", wikiRev: "revid:2832396", wikiTitle: "Brysko", locator: "Brysko/Main#Lead:template[Acquisition]", field: "Fornax Alliance vendor offering (Takkatamma)", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    // Oull & Primed Shred
    { itemId: "mods:/Lotus/Upgrades/Mods/Immortal/ImmortalWildcardMod", sourceId: "data:lich/infested-coda", sourceKind: "other", locationLabel: "Kuva Lich / Sister of Parvos Showdown", wikiUrl: "https://wiki.warframe.com/w/Requiem_Mods?oldid=2825374", wikiRev: "revid:2825374", wikiTitle: "Requiem Mods", locator: "Requiem Mods#Oull", field: "25% independent drop chance when an Adversary flees to Proxima or is defeated", chance: { kind: "known", value: 0.25, semantics: "independent-roll" } },
    { itemId: "mods:/Lotus/Upgrades/Mods/Rifle/DualStat/PrimedShredMod", sourceId: "data:system/daily-tribute", sourceKind: "other", locationLabel: "Daily Tribute Milestone (Days 200 / 400 / 600 / 900)", wikiUrl: "https://wiki.warframe.com/w/Primed_Shred?oldid=2619447", wikiRev: "revid:2619447", wikiTitle: "Primed Shred", locator: "Primed Shred#Acquisition", field: "Chosen once from Primed Mod Daily Tribute milestones", repeatability: "one-time" },
    // Resources & Upgrades
    { itemId: "items:/Lotus/Types/Items/MiscItems/CodaWeaponBucks", sourceId: "data:lich/infested-coda", sourceKind: "other", locationLabel: "Technocyte Coda Showdown (Earth Proxima)", wikiUrl: "https://wiki.warframe.com/w/Live_Heartcell?oldid=2802644", wikiRev: "revid:2802644", wikiTitle: "Live Heartcell", locator: "Live Heartcell#Drop_Locations", field: "10–15 Live Heartcells awarded on Vanquishing a Technocyte Coda", qtyMin: 10, qtyMax: 15, prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/DuviriGuidingHandPuzzleUpgrade", sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone", wikiUrl: "https://wiki.warframe.com/w/Enigma_Sense?oldid=2803551", wikiRev: "revid:2803551", wikiTitle: "Enigma Sense", locator: "Enigma Sense#Acquisition", field: "Permanent Drifter upgrade sold by Acrithis (10 Pathos Clamp + 5 Enigma Gyrum)", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem", amount: 10 }, { currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriPuzzleItem", amount: 5 }], prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }], repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Items/MiscItems/FoilModUnlocker", sourceId: "data:vendor/relay/aspirant-zorba", sourceKind: "vendor", locationLabel: "Aspirant Zorba, Tenno Relay", wikiUrl: "https://wiki.warframe.com/w/Chromatic_Atramentum?oldid=2805257", wikiRev: "revid:2805257", wikiTitle: "Chromatic Atramentum", locator: "Chromatic Atramentum#Acquisition", field: "Sold by Aspirant Zorba for 360 Atramentum", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource", amount: 360 }], prereqs: [{ kind: "quest", id: PR.CHAINS_HARROW }] },
    { itemId: "items:/Lotus/Types/Gameplay/TauPerita/Resources/TauPeritaResourceRare", sourceId: "data:activity/steel-path/perita-completion", sourceKind: "other", locationLabel: "Perita Rebellion Missions", wikiUrl: "https://wiki.warframe.com/w/Module:Resources/data?oldid=2836811", wikiRev: "revid:2836811", wikiTitle: "Anarch Inductor", locator: "Module:Resources/data#Resources[Anarch Inductor]", field: "Tau Perita rare resource earned in Perita missions", chance: { kind: "unknown", reason: "Per-container and enemy drop probabilities on Perita are not published in the official PC drop tables.", reasonCode: "not-published" }, prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/WaterFightBucks", sourceId: "data:vendor/cetus/nakak/dog-days", sourceKind: "vendor", locationLabel: "Dog Days Tactical Alert, Cetus", wikiUrl: "https://wiki.warframe.com/w/Nakak_Pearl?oldid=2797062", wikiRev: "revid:2797062", wikiTitle: "Nakak Pearl", locator: "Nakak Pearl#Acquisition", field: "Earned from Dog Days Tactical Alert missions (10–50 base + per-soak bonus)", qtyMin: 10, qtyMax: 50, isEvent: true, window: "Dog Days summer event", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/Items/FusionTreasures/OroFusexOrnamentA", sourceId: "data:container/storage-containers", sourceKind: "other", locationLabel: "Storage Containers", wikiUrl: "https://wiki.warframe.com/w/Ayatan_Star?oldid=2835024", wikiRev: "revid:2835024", wikiTitle: "Ayatan Star", locator: "Ayatan Star#Acquisition", field: "Rare drop from breaking Storage Containers, opening resource lockers, or Plains of Eidolon wildlife", chance: { kind: "unknown", reason: "Per-container Ayatan Cyan Star drop probabilities are not published in official drop tables.", reasonCode: "not-published" } },
    { itemId: "items:/Lotus/Types/Items/Fish/Eidolon/FishParts/EidolonFishScalesItem", sourceId: "data:fishing/cetus/processing", sourceKind: "other", locationLabel: "Fisher Hai-Luk, Cetus (Plains of Eidolon Fishing)", wikiUrl: "https://wiki.warframe.com/w/Fish_Scales?oldid=2815694", wikiRev: "revid:2815694", wikiTitle: "Fish Scales", locator: "Fish Scales#Acquisition", field: "Filleted from Plains of Eidolon fish at Fisher Hai-Luk in Cetus", chance: { kind: "known", value: 1, semantics: "guaranteed" }, prereqs: [{ kind: "other", id: PR.HUB_CETUS }] },

    // Grounded Foundry recipe blueprints (Steel Path Honors, Naberus, Nightcap, Clan/Quest keys)
    { itemId: "items:/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinArmsBlueprint", sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Steel Path Honors)", wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660", wikiRev: "revid:2832660", wikiTitle: "The Steel Path", locator: "The Steel Path#Steel_Essence_Offerings", field: "Bishamo Pauldrons Blueprint sold by Teshin for 15 Steel Essence", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 15 }], prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] },
    { itemId: "items:/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinBodyBlueprint", sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Steel Path Honors)", wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660", wikiRev: "revid:2832660", wikiTitle: "The Steel Path", locator: "The Steel Path#Steel_Essence_Offerings", field: "Bishamo Cuirass Blueprint sold by Teshin for 25 Steel Essence", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 25 }], prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] },
    { itemId: "items:/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinLegsBlueprint", sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Steel Path Honors)", wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660", wikiRev: "revid:2832660", wikiTitle: "The Steel Path", locator: "The Steel Path#Steel_Essence_Offerings", field: "Bishamo Greaves Blueprint sold by Teshin for 25 Steel Essence", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 25 }], prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] },
    { itemId: "items:/Lotus/Types/Recipes/WarframeSkins/AvatarBatBlueprint", sourceId: "data:vendor/deimos/daughter", sourceKind: "vendor", locationLabel: "Daughter, Necralisk (Nights of Naberus)", wikiUrl: "https://wiki.warframe.com/w/Nights_of_Naberus?oldid=2825874", wikiRev: "revid:2825874", wikiTitle: "Nights of Naberus", locator: "Nights of Naberus#Offerings[Naberus Ephemera]", field: "Naberus Ephemera Blueprint sold by Daughter for 45 Mother Tokens", costs: [{ currencyId: "items:/Lotus/Types/Items/Deimos/EntratiFragmentUncommonB", amount: 45 }], prereqs: [{ kind: "other", id: PR.HUB_NECRALISK }], isEvent: true, window: "Nights of Naberus seasonal event", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/Recipes/SolarisRecipes/Nokko/NokkoMushroomScrawlABlueprint", sourceId: "data:vendor/fortuna/nightcap", sourceKind: "vendor", locationLabel: "Nightcap, Fortuna (Deepmines)", wikiUrl: "https://wiki.warframe.com/w/Nightcap?oldid=2825300", wikiRev: "revid:2825300", wikiTitle: "Nightcap", locator: "Nightcap#Offerings", field: "Deepmines Cave Art Blueprint sold by Nightcap for Fergolyte", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.NEW_WAR }] },
    { itemId: "items:/Lotus/Types/Recipes/SolarisRecipes/Nokko/NokkoMushroomScrawlBBlueprint", sourceId: "data:vendor/fortuna/nightcap", sourceKind: "vendor", locationLabel: "Nightcap, Fortuna (Deepmines)", wikiUrl: "https://wiki.warframe.com/w/Nightcap?oldid=2825300", wikiRev: "revid:2825300", wikiTitle: "Nightcap", locator: "Nightcap#Offerings", field: "Deepmines Cave Art Blueprint sold by Nightcap for Fergolyte", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.NEW_WAR }] },
    { itemId: "items:/Lotus/Types/Recipes/SolarisRecipes/Nokko/NokkoMushroomScrawlCBlueprint", sourceId: "data:vendor/fortuna/nightcap", sourceKind: "vendor", locationLabel: "Nightcap, Fortuna (Deepmines)", wikiUrl: "https://wiki.warframe.com/w/Nightcap?oldid=2825300", wikiRev: "revid:2825300", wikiTitle: "Nightcap", locator: "Nightcap#Offerings", field: "Deepmines Cave Art Blueprint sold by Nightcap for Fergolyte", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.NEW_WAR }] },
    { itemId: "items:/Lotus/Types/Recipes/SolarisRecipes/Nokko/NokkoMushroomScrawlDBlueprint", sourceId: "data:vendor/fortuna/nightcap", sourceKind: "vendor", locationLabel: "Nightcap, Fortuna (Deepmines)", wikiUrl: "https://wiki.warframe.com/w/Nightcap?oldid=2825300", wikiRev: "revid:2825300", wikiTitle: "Nightcap", locator: "Nightcap#Offerings", field: "Deepmines Cave Art Blueprint sold by Nightcap for Fergolyte", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.NEW_WAR }] },
    { itemId: "items:/Lotus/Types/Recipes/SolarisRecipes/Nokko/NokkoMushroomScrawlEBlueprint", sourceId: "data:vendor/fortuna/nightcap", sourceKind: "vendor", locationLabel: "Nightcap, Fortuna (Deepmines)", wikiUrl: "https://wiki.warframe.com/w/Nightcap?oldid=2825300", wikiRev: "revid:2825300", wikiTitle: "Nightcap", locator: "Nightcap#Offerings", field: "Deepmines Cave Art Blueprint sold by Nightcap for Fergolyte", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.NEW_WAR }] },
    { itemId: "items:/Lotus/Types/Recipes/SolarisRecipes/Nokko/NokkoMushroomScrawlFBlueprint", sourceId: "data:vendor/fortuna/nightcap", sourceKind: "vendor", locationLabel: "Nightcap, Fortuna (Deepmines)", wikiUrl: "https://wiki.warframe.com/w/Nightcap?oldid=2825300", wikiRev: "revid:2825300", wikiTitle: "Nightcap", locator: "Nightcap#Offerings", field: "Deepmines Cave Art Blueprint sold by Nightcap for Fergolyte", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.NEW_WAR }] },
    { itemId: "items:/Lotus/Types/Recipes/SolarisRecipes/Nokko/NokkoMushroomScrawlGBlueprint", sourceId: "data:vendor/fortuna/nightcap", sourceKind: "vendor", locationLabel: "Nightcap, Fortuna (Deepmines)", wikiUrl: "https://wiki.warframe.com/w/Nightcap?oldid=2825300", wikiRev: "revid:2825300", wikiTitle: "Nightcap", locator: "Nightcap#Offerings", field: "Deepmines Cave Art Blueprint sold by Nightcap for Fergolyte", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.NEW_WAR }] },
    { itemId: "items:/Lotus/Types/Keys/DojoKeyBlueprint", sourceId: "data:clan/join", sourceKind: "clan", locationLabel: "Join or create a Clan", wikiUrl: "https://wiki.warframe.com/w/Clan?oldid=2813578", wikiRev: "revid:2813578", wikiTitle: "Clan", locator: "Clan#Clan_Key", field: "Automatically delivered to Inbox upon joining or founding a Clan", repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Keys/GolemQuestKeyBlueprint", sourceId: "data:junction/pluto-sedna", sourceKind: "other", locationLabel: "Eris Junction", wikiUrl: "https://wiki.warframe.com/w/The_Jordas_Precept?oldid=2823599", wikiRev: "revid:2823599", wikiTitle: "The Jordas Precept", locator: "The Jordas Precept#Acquisition", field: "Awarded upon completing the Eris Junction", prereqs: [{ kind: "node", id: PR.JUNCTION_PLUTO_SEDNA }], repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Keys/InfestedAladVQuest/InfestedAladKeyBlueprint", sourceId: "data:quest/patient-zero", sourceKind: "quest", locationLabel: "Patient Zero Quest", wikiUrl: "https://wiki.warframe.com/w/Patient_Zero?oldid=2738604", wikiRev: "revid:2738604", wikiTitle: "Patient Zero", locator: "Patient Zero#Rewards", field: "Reusable Mutalist Alad V Assassinate Key Blueprint awarded on completing Patient Zero", repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Keys/PatientZeroKeyBlueprint", sourceId: "data:junction/pluto-sedna", sourceKind: "other", locationLabel: "Eris Junction", wikiUrl: "https://wiki.warframe.com/w/Patient_Zero?oldid=2738604", wikiRev: "revid:2738604", wikiTitle: "Patient Zero", locator: "Patient Zero#Acquisition", field: "Patient Zero quest key blueprint awarded upon completing Eris Junction", prereqs: [{ kind: "node", id: PR.JUNCTION_PLUTO_SEDNA }], repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Keys/LimboQuestKeyBlueprint", sourceId: "data:junction/europa-saturn", sourceKind: "other", locationLabel: "Europa Junction", wikiUrl: "https://wiki.warframe.com/w/The_Limbo_Theorem?oldid=2738648", wikiRev: "revid:2738648", wikiTitle: "The Limbo Theorem", locator: "The Limbo Theorem#Acquisition", field: "The Limbo Theorem quest key blueprint awarded upon completing Europa Junction", prereqs: [{ kind: "node", id: PR.JUNCTION_JUPITER_EUROPA }], repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Keys/MirageQuestKeyBlueprint", sourceId: "data:junction/sedna-eris", sourceKind: "other", locationLabel: "Sedna Junction", wikiUrl: "https://wiki.warframe.com/w/Hidden_Messages?oldid=2836815", wikiRev: "revid:2836815", wikiTitle: "Hidden Messages", locator: "Hidden Messages#Acquisition", field: "Hidden Messages quest key blueprint awarded upon completing Sedna Junction", prereqs: [{ kind: "node", id: PR.JUNCTION_SEDNA_ERIS }], repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Keys/MummyQuestKeyBlueprint", sourceId: "data:baro/void-trader", sourceKind: "vendor", locationLabel: "Baro Ki'Teer, Tenno Relay", wikiUrl: "https://wiki.warframe.com/w/Sands_of_Inaros?oldid=2822768", wikiRev: "revid:2822768", wikiTitle: "Sands of Inaros", locator: "Sands of Inaros#Acquisition", field: "Sands of Inaros Blueprint sold by Baro Ki'Teer every visit (100 Ducats + 25,000 Credits)", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", amount: 100 }, { currencyId: "currency:credits", amount: 25000 }], prereqs: [{ kind: "other", id: PR.HUB_RELAY }], window: "Every biweekly Baro Ki'Teer visit" },
    // Simulacrum Arenas & Gear
    { itemId: "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileDefault", sourceId: "data:vendor/simaris", sourceKind: "vendor", locationLabel: "Cephalon Simaris, Tenno Relay", wikiUrl: "https://wiki.warframe.com/w/Simulacrum?oldid=2821896", wikiRev: "revid:2821896", wikiTitle: "Simulacrum", locator: "Simulacrum#Lead", field: "Unlocked with Simulacrum Access Key (50,000 Simaris Standing)", costs: [{ currencyId: "currency:standing/cephalon-simaris", amount: 50000 }], prereqs: [{ kind: "quest", id: PR.NEW_STRANGE }], repeatability: "one-time" },
    { itemId: "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileArena", sourceId: "data:vendor/deimos/daughter", sourceKind: "vendor", locationLabel: "Daughter, Necralisk (Nights of Naberus)", wikiUrl: "https://wiki.warframe.com/w/Nights_of_Naberus?oldid=2825874", wikiRev: "revid:2825874", wikiTitle: "Nights of Naberus", locator: "Nights of Naberus#Offerings[The Ballroom Simulacrum]", field: "Recurring seasonal offering from Daughter for 55 Mother Tokens", costs: [{ currencyId: "items:/Lotus/Types/Items/Deimos/EntratiFragmentUncommonB", amount: 55 }], prereqs: [{ kind: "other", id: PR.HUB_NECRALISK }], isEvent: true, window: "Nights of Naberus seasonal event", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileDevilTowerUrielArena", sourceId: "data:vendor/roathe/la-cathedrale", sourceKind: "vendor", locationLabel: "Roathe, La Cathédrale", wikiUrl: "https://wiki.warframe.com/w/Maphica?oldid=2824943", wikiRev: "revid:2824943", wikiTitle: "Maphica", locator: "Maphica#Roathe_Offerings[Roathe's Oblivion Arena]", field: "Sold by Roathe for 150 Maphica", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Tau/Resources/CoHResourceRareItem", amount: 150 }], prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    { itemId: "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileDuviriDragonArena", sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone / Duviri", wikiUrl: "https://wiki.warframe.com/w/Acrithis?oldid=2823699", wikiRev: "revid:2823699", wikiTitle: "Acrithis", locator: "Acrithis#Offerings[Orowyrm Arena Simulacrum]", field: "Sold by Acrithis for 20 Pathos Clamps", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem", amount: 20 }], prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    { itemId: "items:/Lotus/Types/Restoratives/Consumable/SkateBall", sourceId: "data:key/baro-voidsignal", sourceKind: "mission", locationLabel: "Baro Void-Signal Mission", wikiUrl: "https://wiki.warframe.com/w/Baro_Void-Signal?oldid=2826489", wikiRev: "revid:2826489", wikiTitle: "Baro Void-Signal", locator: "Baro Void-Signal#Notes", field: "Guaranteed completion reward after earning the 5 cosmetic milestones", prereqs: [{ kind: "other", id: PR.HUB_RELAY }], repeatability: "event-limited" },
    // Vendor & Activity Cosmetics / Captura Scenes with verified costs
    { itemId: "items:/Lotus/Types/Game/ShipScenes/CorpusShipScene", sourceId: "data:vendor/relay/varzia", sourceKind: "vendor", locationLabel: "Varzia, Maroo's Bazaar", wikiUrl: "https://wiki.warframe.com/w/Varzia?oldid=2827183", wikiRev: "revid:2827183", wikiTitle: "Varzia", locator: "Varzia#Evergreen_Offerings[Corpus Interior Decorations]", field: "Sold by Varzia for 7 Aya", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SchismKey", amount: 7 }] },
    { itemId: "items:/Lotus/Types/Game/ShipScenes/NidusPrimeScene", sourceId: "data:vendor/relay/varzia", sourceKind: "vendor", locationLabel: "Varzia, Maroo's Bazaar", wikiUrl: "https://wiki.warframe.com/w/Prime_Resurgence?oldid=2830107", wikiRev: "revid:2830107", wikiTitle: "Prime Resurgence", locator: "Prime Resurgence#Accessories[Infested Orbiter Decorations]", field: "Sold by Varzia during Nidus Prime Resurgence for 1 Regal Aya", costs: [{ currencyId: "currency:regal-aya", amount: 1 }], window: "Nidus Prime Resurgence rotation", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/StoreItems/AvatarImages/FireIceCompanionGlyph", sourceId: "data:nightwave/cred-offerings", sourceKind: "nightwave", locationLabel: "Nightwave Cred Offerings", wikiUrl: "https://wiki.warframe.com/w/Glyph?oldid=2836708", wikiRev: "revid:2836708", wikiTitle: "Glyph", locator: "Glyph#Contrathermal_Companion_Glyph", field: "Rotating Nightwave Cred Offering (30 Cred)", costs: [{ currencyId: "currency:nightwave-cred", amount: 30 }], window: "Rotating Nightwave Cred Offerings", prereqs: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileMuseHub", sourceId: "data:vendor/relay/aspirant-zorba", sourceKind: "vendor", locationLabel: "Aspirant Zorba, Tenno Relay", wikiUrl: "https://wiki.warframe.com/w/Aspirant_Zorba?oldid=2825811", wikiRev: "revid:2825811", wikiTitle: "Aspirant Zorba", locator: "Aspirant Zorba#Offerings[Haunted Vesper Relay Scene]", field: "Sold by Aspirant Zorba for 600 Atramentum", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource", amount: 600 }], prereqs: [{ kind: "quest", id: PR.CHAINS_HARROW }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/TauOldPeace/PhotoboothTileTauOldPeaceObjLiminalBossArena", sourceId: "data:vendor/roathe/la-cathedrale", sourceKind: "vendor", locationLabel: "Roathe, La Cathédrale", wikiUrl: "https://wiki.warframe.com/w/Roathe?oldid=2836993", wikiRev: "revid:2836993", wikiTitle: "Roathe", locator: "Roathe#Offerings[Perita Manifestation Scene]", field: "Sold by Roathe for 100 Maphica", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Tau/Resources/CoHResourceRareItem", amount: 100 }], prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/TauOldPeace/PhotoboothTileTauOldPeaceCathedral1799ProtoframeRoom", sourceId: "data:vendor/lyon/la-cathedrale", sourceKind: "vendor", locationLabel: "Lyon, La Cathédrale", wikiUrl: "https://wiki.warframe.com/w/Lyon?oldid=2836991", wikiRev: "revid:2836991", wikiTitle: "Lyon", locator: "Lyon#Offerings", field: "Always available from Father Lyon Allard in La Cathédrale for 10 Echo Voca and 20 Servoris", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLabDogTagRare", amount: 10 }, { currencyId: "items:/Lotus/Types/Gameplay/Tau/Resources/TwelveResourceRareItem", amount: 20 }], prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/Vania/PhotoboothTileMallHubTennoProtoRelayBase", sourceId: "data:vendor/hollvania/the-hex", sourceKind: "vendor", locationLabel: "Amir Beckett, Höllvania Central Mall", wikiUrl: "https://wiki.warframe.com/w/Amir?oldid=2836983", wikiRev: "revid:2836983", wikiTitle: "Amir", locator: "Amir#Offerings[Dominion of Höllvandeim Scene]", field: "Sold by Amir for 25,000 Hex Standing", costs: [{ currencyId: "currency:standing/the-hex", amount: 25000 }], prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/JadeShadows/PhotoboothTileJS2GarShipInterior", sourceId: "data:vendor/uranus-proxima/hunhow", sourceKind: "vendor", locationLabel: "Hunhow, Pontis Tower (Uranus Proxima)", wikiUrl: "https://wiki.warframe.com/w/Crimson_Talent?oldid=2823892", wikiRev: "revid:2823892", wikiTitle: "Crimson Talent", locator: "Crimson Talent#Offerings[Kuva Wytch Scene]", field: "Sold by Hunhow for 50 Crimson Talent", costs: [{ currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor", amount: 50 }], prereqs: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/JadeShadows/PhotoboothTileJS2Hub", sourceId: "data:vendor/uranus-proxima/hunhow", sourceKind: "vendor", locationLabel: "Hunhow, Pontis Tower (Uranus Proxima)", wikiUrl: "https://wiki.warframe.com/w/Crimson_Talent?oldid=2823892", wikiRev: "revid:2823892", wikiTitle: "Crimson Talent", locator: "Crimson Talent#Offerings[Pontis Tower Scene]", field: "Sold by Hunhow for 25 Crimson Talent", costs: [{ currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/GarudaFavor", amount: 25 }], prereqs: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/JadeShadows/PhotoboothTileJS2AshShipInterior", sourceId: "data:vendor/uranus-proxima/hunhow", sourceKind: "vendor", locationLabel: "Hunhow, Pontis Tower (Uranus Proxima)", wikiUrl: "https://wiki.warframe.com/w/Emerald_Talent?oldid=2818219", wikiRev: "revid:2818219", wikiTitle: "Emerald Talent", locator: "Emerald Talent#Offerings[Scoria's Angel Scene]", field: "Sold by Hunhow for 50 Emerald Talent", costs: [{ currencyId: "items:/Lotus/Types/JadeShadowsPart2Mission/Gameplay/Resources/AshFavor", amount: 50 }], prereqs: [{ kind: "quest", id: PR.JADE_SHADOWS_CONSTELLATIONS }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileIronwakeHub", sourceId: "data:vendor/iron-wake/palladino", sourceKind: "vendor", locationLabel: "Palladino, Iron Wake (Earth)", wikiUrl: "https://wiki.warframe.com/w/Riven_Sliver?oldid=2779528", wikiRev: "revid:2779528", wikiTitle: "Riven Sliver", locator: "Riven Sliver#Palladino_Offerings[Iron Wake Scene]", field: "Sold by Palladino for 10 Riven Slivers", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/RivenFragment", amount: 10 }], prereqs: [{ kind: "quest", id: PR.CHAINS_HARROW }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileHydroidRelay", sourceId: "data:vendor/cetus/nakak/dog-days", sourceKind: "vendor", locationLabel: "Nakak, Cetus", wikiUrl: "https://wiki.warframe.com/w/Dog_Days?oldid=2827167", wikiRev: "revid:2827167", wikiTitle: "Dog Days", locator: "Dog Days#Offerings[Hydroid's Relay Scene]", field: "Sold by Nakak during Dog Days for 490 Nakak Pearls", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/WaterFightBucks", amount: 490 }], isEvent: true, window: "Dog Days summer event", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileBeachNight", sourceId: "data:vendor/cetus/nakak/dog-days", sourceKind: "vendor", locationLabel: "Nakak, Cetus", wikiUrl: "https://wiki.warframe.com/w/Dog_Days?oldid=2827167", wikiRev: "revid:2827167", wikiTitle: "Dog Days", locator: "Dog Days#Offerings[Dog Days Night Scene]", field: "Sold by Nakak during Dog Days for Nakak Pearls", costsUnknown: true, isEvent: true, window: "Dog Days summer event", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriIsleSignatureDungeon", sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone / Duviri", wikiUrl: "https://wiki.warframe.com/w/Acrithis?oldid=2823699", wikiRev: "revid:2823699", wikiTitle: "Acrithis", locator: "Acrithis#Offerings[Kullervo's Hold Scene]", field: "Sold by Acrithis for 15 Kullervo's Bane", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriKullervoDropItem", amount: 15 }], prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriScholarsLandingMITW", sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone / Duviri", wikiUrl: "https://wiki.warframe.com/w/Acrithis?oldid=2823699", wikiRev: "revid:2823699", wikiTitle: "Acrithis", locator: "Acrithis#Offerings[Scholar's Landing Scene]", field: "Sold by Acrithis for 25 Scuttler Husks", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB", amount: 25 }], prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothFiveFates", sourceId: "data:vendor/cetus/koumei-shrine", sourceKind: "vendor", locationLabel: "Koumei's Shrine, Cetus", wikiUrl: "https://wiki.warframe.com/w/Koumei's_Shrine?oldid=2823852", wikiRev: "revid:2823852", wikiTitle: "Koumei's Shrine", locator: "Koumei's Shrine#Patch_History[Update 40]", field: "Sold at Koumei's Shrine in Cetus for Fate Pearls", costsUnknown: true, prereqs: [{ kind: "quest", id: PR.SAYA_VIGIL }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeckTwelve", sourceId: "data:orb-vallis/exploiter-deck-12", sourceKind: "enemy", locationLabel: "Deck 12, Orb Vallis (Exploiter Orb)", wikiUrl: "https://wiki.warframe.com/w/Exploiter_Orb?oldid=2806156", wikiRev: "revid:2806156", wikiTitle: "Exploiter Orb", locator: "Exploiter Orb#Patch_History[Deck 12 Scene]", field: "Dropped by Exploiter Orb in Deck 12", chance: { kind: "unknown", reason: "Exact Deck 12 Scene bonus drop probability from Exploiter Orb is not published in official drop tables.", reasonCode: "not-published" } },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileRJLasXStadiumBossArena", sourceId: "data:lich/infested-coda", sourceKind: "other", locationLabel: "Technocyte Coda Showdown (Earth Proxima)", wikiUrl: "https://wiki.warframe.com/w/Adversary_System?oldid=2833541", wikiRev: "revid:2833541", wikiTitle: "Adversary System", locator: "Adversary System#Technocyte_Coda_Reward_Pool_1", field: "Cosmetic reward pool drop from Technocyte Coda confrontation", chance: { kind: "unknown", reason: "Per-cosmetic Technocyte Coda Reward Pool 1 weights are not published in official drop tables.", reasonCode: "not-published" }, prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTilePurgatory", sourceId: "data:quest/the-deadlock-protocol", sourceKind: "quest", locationLabel: "The Deadlock Protocol", wikiUrl: "https://wiki.warframe.com/w/The_Deadlock_Protocol?oldid=2795851", wikiRev: "revid:2795851", wikiTitle: "The Deadlock Protocol", locator: "The Deadlock Protocol#Lead", field: "Awarded upon completing The Deadlock Protocol quest", prereqs: [{ kind: "quest", id: PR.DEADLOCK_PROTOCOL }], repeatability: "one-time" },
];

const TEACHER_SCENE_IDS = [
    "items:/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothTheTeacherDojo",
    "items:/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothTheTeacherEarth",
    "items:/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothTheTeacherReactor",
    "items:/Lotus/Types/Items/PhotoBooth/2025FallUpdate/PhotoboothTheTeacherShip",
] as const;

const DUVIRI_ACRITHIS_ROTATING_SCENE_IDS = [
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriArenaDaxCamp",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriArenaLivingQuarters",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriArenaLunaro",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriArenaOpera",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriArenaPark",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriArenaTown",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriArenaVoidNether",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriDragonArena",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriIsleCapA",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriIsleCapB",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriIsleCapC",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriIsleCapD",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriIsleCapE",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriIsleSignatureAmphitheatre",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriIsleSignatureLibrary",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriMainlandA",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriMainlandAEast",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriMainlandAWest",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriMainlandTown",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDuviriTeshinsCave",
] as const;

const DEIMOS_GRANDMOTHER_SCENE_IDS = [
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimosBurialChamber",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimosCalamity",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimosCenote",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimosForsaken",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimosHeart",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimosHub",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimosSchism",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimosSpawn",
] as const;

const GAS_CITY_SECRET_ROOM_SCENE_IDS = [
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityAssassinate",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityConCornerA",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityConCornerEOpen",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityConPlusDOpen",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityConStraightEOpen",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityConVerticalA",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityConnector14Alt",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityConnectorTwo",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityExitFour",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityGasConPlusC",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityIntermediateFive",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCityIntermediateSix",
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGasCitySpawnTwo",
] as const;

const SENTIENT_MUREX_SCENE_IDS = [
    "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileSentientConTallJunctionOne",
    "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileSentientConTransitionPlusOne",
    "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileSentientIntCaveDescent",
    "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileSentientIntDescent",
    "items:/Lotus/Types/Items/PhotoBooth/PhotoboothTileSentientIntReverence",
] as const;

function appendObtainable338Routes(collector: RouteCollector): void {
    // Curated primary-verified obtainable rows + batched scene groups (zero circular ledger reads)
    const allCuratedRows: CuratedRouteRow[] = [
        ...CURATED_338_OBTAINABLE_ROWS,
        ...TEACHER_SCENE_IDS.map((itemId): CuratedRouteRow => ({
            itemId,
            sourceId: "data:vendor/steel-path/teshin",
            sourceKind: "vendor",
            locationLabel: "Teshin, Tenno Relay (Steel Path Honors)",
            wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660",
            wikiRev: "revid:2832660",
            wikiTitle: "The Steel Path",
            locator: "The Steel Path#Steel_Essence_Offerings",
            field: "Sold by Teshin in Steel Path Honors for 50 Steel Essence",
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 50 }],
            prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }],
        })),
        ...DUVIRI_ACRITHIS_ROTATING_SCENE_IDS.map((itemId): CuratedRouteRow => ({
            itemId,
            sourceId: "data:vendor/duviri/acrithis",
            sourceKind: "vendor",
            locationLabel: "Acrithis, Dormizone / Duviri",
            wikiUrl: "https://wiki.warframe.com/w/Acrithis?oldid=2823699",
            wikiRev: "revid:2823699",
            wikiTitle: "Acrithis",
            locator: "Acrithis#Rotating_Captura_Scenes",
            field: "Rotating daily Duviri Captura scene sold by Acrithis for Duviri resources",
            costsUnknown: true,
            window: "Daily rotating Acrithis stock",
            prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }],
        })),
        ...DEIMOS_GRANDMOTHER_SCENE_IDS.map((itemId): CuratedRouteRow => ({
            itemId,
            sourceId: "data:vendor/deimos/grandmother",
            sourceKind: "vendor",
            locationLabel: "Grandmother, Necralisk (Oddities)",
            wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881",
            wikiRev: "revid:2836881",
            wikiTitle: "Captura",
            locator: "Captura#Cambion_Drift_Scenes",
            field: "Sold by Grandmother in Necralisk Oddities for Entrati Family Tokens",
            costsUnknown: true,
            window: "Rotating Oddities stock",
            prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
        })),
        ...GAS_CITY_SECRET_ROOM_SCENE_IDS.map((itemId): CuratedRouteRow => ({
            itemId,
            sourceId: "data:node/jupiter/amalthea",
            sourceKind: "mission",
            locationLabel: "Corpus Gas City Secret Laboratories (Jupiter)",
            wikiUrl: "https://wiki.warframe.com/w/Corpus_Gas_City?oldid=2827778",
            wikiRev: "revid:2827778",
            wikiTitle: "Corpus Gas City",
            locator: "Corpus Gas City#Secret_Laboratories",
            field: "Dropped from sentient research lockers inside Corpus Gas City Secret Laboratories",
            chance: { kind: "unknown", reason: "Secret Laboratory locker per-scene weights are not published in official PC drop tables.", reasonCode: "not-published" },
            prereqs: [{ kind: "other", id: PR.JUNCTION_CERES_JUPITER }],
        })),
        ...SENTIENT_MUREX_SCENE_IDS.map((itemId): CuratedRouteRow => ({
            itemId,
            sourceId: "data:vendor/fortuna/vox-solaris",
            sourceKind: "vendor",
            locationLabel: "Little Duck, Fortuna Backroom",
            wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881",
            wikiRev: "revid:2836881",
            wikiTitle: "Captura",
            locator: "Captura#Sentient_Scenes",
            field: "Exchanged with Little Duck in Fortuna for Anomaly Shards",
            costsUnknown: true,
            prereqs: [{ kind: "quest", id: PR.VOX_SOLARIS }],
        })),
        ...[
            "items:/Lotus/Types/Items/PhotoBooth/TauFornax/PhotoboothTileLandmarkCasino",
            "items:/Lotus/Types/Items/PhotoBooth/TauFornax/PhotoboothTileLandmarkDocks",
            "items:/Lotus/Types/Items/PhotoBooth/TauFornax/PhotoboothTileLandmarkJunkyard",
        ].map((itemId): CuratedRouteRow => ({
            itemId,
            sourceId: "data:activity/tau/fornax-resources",
            sourceKind: "other",
            locationLabel: "Nightwalk, Fornax (Tau System)",
            wikiUrl: "https://wiki.warframe.com/w/Nightwalk?oldid=2835643",
            wikiRev: "revid:2835643",
            wikiTitle: "Nightwalk",
            locator: "Nightwalk#Rewards",
            field: "Awarded via Fonties Inbox message upon completing the corresponding Fornax Nightwalk route",
            prereqs: [{ kind: "quest", id: PR.TAU_QUEST }],
            repeatability: "one-time",
        })),
        ...[
            "items:/Lotus/Types/Items/PhotoBooth/Zariman/PhotoboothTileZarMelicaLab",
            "items:/Lotus/Types/Items/PhotoBooth/Zariman/PhotoboothTileZarMelicaLabTreasureRoom",
        ].map((itemId): CuratedRouteRow => ({
            itemId,
            sourceId: "data:vendor/zariman/melica",
            sourceKind: "vendor",
            locationLabel: "Cephalon Melica, Zariman Ten Zero",
            wikiUrl: "https://wiki.warframe.com/w/The_Icebind?oldid=2831006",
            wikiRev: "revid:2831006",
            wikiTitle: "The Icebind",
            locator: "The Icebind#Rewards",
            field: "Earned from Melica's Glacial Laboratory caches in The Icebind",
            chance: { kind: "unknown", reason: "Glacial Laboratory Captura scene chest odds are not itemized in official drop tables.", reasonCode: "not-published" },
            prereqs: [{ kind: "quest", id: PR.ANGELS_ZARIMAN }],
        })),
        { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileGrineerGalleonDefense", sourceId: "data:vendor/syndicate/steel-meridian", sourceKind: "vendor", locationLabel: "Steel Meridian, Relay / Rare Grineer Containers", wikiUrl: "https://wiki.warframe.com/w/Update_20?oldid=2661837", wikiRev: "revid:2661837", wikiTitle: "Update 20", locator: "Update 20#Captura_Scenes", field: "Grineer Galleon Cargo Captura Scene (Rare Grineer Storage Containers / Syndicate offering)", costsUnknown: true },
        { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileInfestedPurify02Objective", sourceId: "data:vendor/syndicate/red-veil", sourceKind: "vendor", locationLabel: "Red Veil, Relay / Rare Infested Containers", wikiUrl: "https://wiki.warframe.com/w/Update_20?oldid=2661837", wikiRev: "revid:2661837", wikiTitle: "Update 20", locator: "Update 20#Captura_Scenes", field: "Infested Ship Hologram Captura Scene (Rare Infested Storage Containers / Syndicate offering)", costsUnknown: true },
    ];

    for (const row of allCuratedRows) {
        pushSupplementRoute(collector, "verified-338", {
            rewardItemId: row.itemId,
            sourceId: row.sourceId,
            sourceKind: row.sourceKind,
            context: {
                locationLabel: row.locationLabel,
                ...(row.sourceKind === "vendor" ? { vendorId: row.sourceId } : {}),
                ...(row.sourceKind === "mission" && row.sourceId.startsWith("data:node/") ? { nodeId: row.sourceId, gameMode: "Sabotage", isEvent: false } : {}),
                ...(row.isEvent ? { isEvent: true } : {}),
                ...(row.window ? { availabilityWindow: row.window } : {}),
            },
            quantityMin: row.qtyMin ?? 1,
            quantityMax: row.qtyMax ?? 1,
            chance: row.chance ?? { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: row.costs && row.costs.length > 0 ? "known" : row.costsUnknown ? "unknown" : "none",
            costs: row.costs ?? [],
            prerequisitesDisposition: row.prereqs && row.prereqs.length > 0 ? "known" : "none",
            prerequisites: row.prereqs ?? [],
            availability: "available",
            repeatability: row.repeatability ?? (row.isEvent ? "event-limited" : "repeatable"),
            evidence: buildCorpusEvidenceForItem(
                row.itemId,
                { url: row.wikiUrl, revision: row.wikiRev, title: row.wikiTitle, locator: row.locator },
                row.field,
                [makePinnedWikiEvidence(row.wikiUrl, row.wikiRev, row.wikiTitle, row.locator, row.field)],
            ),
        });
    }
}

const RELIC_DISPLAY_RE = /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+([A-Za-z0-9]+)(?:\s+Relic)?(?:\s+\(?(Intact|Exceptional|Flawless|Radiant)\)?)?$/i;

function appendVaultedBaroVarziaRelicRoutes(
    collector: RouteCollector,
    officialRows: readonly OfficialRow[],
): void {
    const { vaultedRelics, baroRelics } = loadPrimarySupplementDataCached();
    const activeMissionRelicKeys = new Set<string>();
    for (const row of officialRows) {
        if (row.section !== "Missions" || !Number.isFinite(row.chance) || row.chance <= 0) continue;
        const m = row.label.match(RELIC_DISPLAY_RE);
        if (m) activeMissionRelicKeys.add(`${m[1]!.toLowerCase()} ${m[2]!.toLowerCase()}`);
    }

    for (const [catalogId, rawRec] of Object.entries(collector.catalogById).sort(([a], [b]) => a.localeCompare(b))) {
        if (!catalogId.startsWith("items:/Lotus/Types/Game/Projections/")) continue;
        if (
            catalogId === "items:/Lotus/Types/Game/Projections/T0VoidProjection"
            || catalogId === "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortalOmni"
        ) {
            continue;
        }
        if (collector.seenRelicRewards.has(catalogId)) continue;
        const rec = rawRec as { displayName?: string | null; categories?: string[]; isDisplayable?: boolean } | undefined;
        if (!rec?.displayName) continue;
        const match = rec.displayName.match(RELIC_DISPLAY_RE);
        if (!match) continue;

        const tier = match[1]!;
        const code = match[2]!;
        const refinement = (match[3] ?? "Intact").toLowerCase();
        const key = `${tier.toLowerCase()} ${code.toLowerCase()}`;
        const relicTitle = `${tier} ${code.toUpperCase()}`;

        if (refinement !== "intact") continue;

        if (activeMissionRelicKeys.has(key)) continue;

        if (key === "meso v20") {
            pushSupplementRoute(collector, "verified-relic", {
                rewardItemId: catalogId,
                sourceId: "data:activity/void-fissure",
                sourceKind: "other",
                context: { locationLabel: "Prime Vault (Retired)", availabilityWindow: "Retired in Hotfix 45.0.2; owned copies remain openable in Void Fissures" },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "unknown", reason: "Retired from all mission drop tables in Hotfix 45.0.2.", reasonCode: "not-published" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "none",
                prerequisites: [],
                availability: "retired",
                evidence: buildCorpusEvidenceForItem(
                    catalogId,
                    { url: "https://wiki.warframe.com/w/Void_Relic?oldid=2834373", revision: "revid:2834373", title: relicTitle, locator: "Void Relic#Retired_Relics" },
                    "Retired from mission drop tables in Hotfix 45.0.2",
                ),
            });
            continue;
        }

        if (baroRelics.has(key)) {
            const isAxiA2 = key === "axi a2";
            const ducats = isAxiA2 ? 50 : 125;
            const credits = isAxiA2 ? 45000 : 55000;
            pushSupplementRoute(collector, "verified-relic", {
                rewardItemId: catalogId,
                sourceId: "data:baro/void-trader",
                sourceKind: "vendor",
                context: { vendorId: "data:baro/void-trader", locationLabel: "Baro Ki'Teer, Tenno Relay", availabilityWindow: "Rotating biweekly Void Trader stock" },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "known",
                costs: [
                    { currencyId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", amount: ducats },
                    { currencyId: "currency:credits", amount: credits },
                ],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: PR.HUB_RELAY }],
                availability: "available",
                repeatability: "event-limited",
                evidence: buildCorpusEvidenceForItem(
                    catalogId,
                    { url: "https://wiki.warframe.com/w/Module:Baro/data?oldid=2829606", revision: "revid:2829606", title: "Module:Baro/data", locator: `Module:Baro/data#Items[${relicTitle} Relic]` },
                    `Baro Ki'Teer Void Trader offering (${ducats} Ducats + ${credits.toLocaleString()} Credits)`,
                    [makePinnedWikiEvidence("https://wiki.warframe.com/w/Baro_Ki'Teer?oldid=2824148", "revid:2824148", "Baro Ki'Teer", "Baro Ki'Teer#Offerings", "Void Trader exclusive Void Relic")],
                ),
            });
            continue;
        }

        if (vaultedRelics.has(key) || tier.toLowerCase() === "vanguard" || !activeMissionRelicKeys.has(key)) {
            // 1. Historical vaulted Star Chart status (explicitly retired from active mission tables)
            if (tier.toLowerCase() !== "vanguard") {
                pushSupplementRoute(collector, "verified-relic", {
                    rewardItemId: catalogId,
                    sourceId: "data:activity/void-fissure",
                    sourceKind: "other",
                    context: { locationLabel: "Prime Vault", variant: "Vaulted Star Chart Relic", availabilityWindow: "Vaulted from Star Chart drop tables; owned copies remain openable in Void Fissures" },
                    quantityMin: 1,
                    quantityMax: 1,
                    chance: { kind: "unknown", reason: "Vaulted relic removed from active Star Chart mission drop tables.", reasonCode: "not-published" },
                    inputDisposition: "none",
                    inputs: [],
                    costsDisposition: "none",
                    costs: [],
                    prerequisitesDisposition: "none",
                    prerequisites: [],
                    availability: "retired",
                    evidence: buildCorpusEvidenceForItem(
                        catalogId,
                        { url: "https://wiki.warframe.com/w/Void_Relic?oldid=2834373", revision: "revid:2834373", title: relicTitle, locator: "Void Relic#Prime_Vault" },
                        "Vaulted Void Relic removed from active Star Chart mission drop tables",
                    ),
                    discriminator: "vaulted-star-chart",
                    matchBySourceCost: false,
                });
            }
            // 2. Varzia Prime Resurgence Aya offering
            pushSupplementRoute(collector, "verified-relic", {
                rewardItemId: catalogId,
                sourceId: "data:vendor/relay/varzia",
                sourceKind: "vendor",
                context: {
                    vendorId: "data:vendor/relay/varzia",
                    locationLabel: "Varzia, Maroo's Bazaar (Mars)",
                    availabilityWindow: "When featured in Prime Resurgence rotation",
                },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "known",
                costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SchismKey", amount: 1 }],
                prerequisitesDisposition: "none",
                prerequisites: [],
                availability: "available",
                repeatability: "event-limited",
                evidence: buildCorpusEvidenceForItem(
                    catalogId,
                    { url: "https://wiki.warframe.com/w/Prime_Resurgence?oldid=2830107", revision: "revid:2830107", title: "Prime Resurgence", locator: "Prime Resurgence#Varzia_Wares" },
                    "Sold by Varzia for 1 Aya during Prime Resurgence rotations",
                    [makePinnedWikiEvidence("https://wiki.warframe.com/w/Varzia?oldid=2827183", "revid:2827183", "Varzia", "Varzia#Prime_Resurgence", "1 Aya Prime Resurgence Void Relic offering")],
                ),
            });
        }
    }
}

function slugTokenLocal(value: string): string {
    return value
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function normLabelKey(value: string): string {
    return value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

const PRIMARY_HISTORICAL_OPERATION_VENDORS: Readonly<Record<string, true>> = {
    "Belly of the Beast": true,
    "Blood of Perita": true,
    "Orphix Venom": true,
    "Scarlet Spear": true,
    Taubound: true,
    "Eight Claw": true,
    "Ambulas Reborn": true,
};

const PRIMARY_WIKI_VENDOR_SOURCE_MAP: Readonly<Record<string, { sourceId: string; standingCurrency?: string; locationLabel: string }>> = {
    "Arbitration Honors": { sourceId: "data:vendor/arbitrations/galatea", locationLabel: "Arbitration Honors (Arbiters of Hexis, Relay)" },
    "The Steel Path Honors": { sourceId: "data:vendor/steel-path/teshin", locationLabel: "Teshin's Steel Path Honors (Relay)" },
    "Cephalon Simaris": { sourceId: "data:vendor/simaris", standingCurrency: "currency:standing/cephalon-simaris", locationLabel: "Cephalon Simaris (Sanctuary, Relay)" },
    Varzia: { sourceId: "data:vendor/relay/varzia", locationLabel: "Varzia (Prime Resurgence, Maroo's Bazaar)" },
    Acrithis: { sourceId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis (Dormizone / Duviri)" },
    "Exchange Scuttler Husks": { sourceId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis (Scuttler Husk Exchange, Duviri)" },
    "Enigma Archives": { sourceId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis (Enigma Archives, Duviri)" },
    "Kullervo's Archive": { sourceId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis (Kullervo's Archive, Duviri)" },
    "Ergo Glast Merchandise": { sourceId: "data:vendor/relay/ergo-glast", locationLabel: "Ergo Glast (Perrin Sequence, Relay)" },
    Atramentum: { sourceId: "data:vendor/relay/aspirant-zorba", locationLabel: "Aspirant Zorba (Relays)" },
    "Unearth Citrine": { sourceId: "data:vendor/deimos/otak", locationLabel: "Otak (Unearth Citrine, Necralisk, Deimos)" },
    Otak: { sourceId: "data:vendor/deimos/otak", standingCurrency: "currency:standing/entrati", locationLabel: "Otak (Necralisk, Deimos)" },
    Son: { sourceId: "data:vendor/deimos/son", standingCurrency: "currency:standing/entrati", locationLabel: "Son (Necralisk, Deimos)" },
    Daughter: { sourceId: "data:vendor/deimos/daughter", standingCurrency: "currency:standing/entrati", locationLabel: "Daughter (Necralisk, Deimos)" },
    "Nights of Naberus": { sourceId: "data:vendor/deimos/daughter", locationLabel: "Daughter (Nights of Naberus, Necralisk, Deimos)" },
    Father: { sourceId: "data:vendor/deimos/father", standingCurrency: "currency:standing/entrati", locationLabel: "Father (Necralisk, Deimos)" },
    Grandmother: { sourceId: "data:vendor/deimos/grandmother", standingCurrency: "currency:standing/entrati", locationLabel: "Grandmother (Necralisk, Deimos)" },
    "Fisher Hai-Luk": { sourceId: "data:vendor/cetus/hai-luk", standingCurrency: "currency:standing/ostron", locationLabel: "Fisher Hai-Luk (Cetus, Earth)" },
    "Old Man Suumbaat": { sourceId: "data:vendor/cetus/suumbaat", standingCurrency: "currency:standing/ostron", locationLabel: "Old Man Suumbaat (Cetus, Earth)" },
    "Master Teasonai": { sourceId: "data:vendor/cetus/teasonai", standingCurrency: "currency:standing/ostron", locationLabel: "Master Teasonai (Cetus, Earth)" },
    "Dog Days": { sourceId: "data:vendor/cetus/nakak/dog-days", locationLabel: "Nakak (Dog Days Beach Toys, Cetus)" },
    "Koumei's Shrine": { sourceId: "data:vendor/cetus/koumei-shrine", locationLabel: "Koumei's Shrine (Cetus, Earth)" },
    Hok: { sourceId: "data:vendor/syndicate/ostron", standingCurrency: "currency:standing/ostron", locationLabel: "Hok (Cetus, Earth)" },
    "The Business": { sourceId: "data:vendor/fortuna/business", standingCurrency: "currency:standing/solaris-united", locationLabel: "The Business (Fortuna, Venus)" },
    Smokefinger: { sourceId: "data:vendor/fortuna/smokefinger", standingCurrency: "currency:standing/solaris-united", locationLabel: "Smokefinger (Fortuna, Venus)" },
    "Rude Zuud": { sourceId: "data:vendor/syndicate/solaris-united", standingCurrency: "currency:standing/solaris-united", locationLabel: "Rude Zuud (Fortuna, Venus)" },
    Legs: { sourceId: "data:vendor/syndicate/solaris-united", standingCurrency: "currency:standing/solaris-united", locationLabel: "Legs (Fortuna, Venus)" },
    Ticker: { sourceId: "data:vendor/fortuna/ticker", standingCurrency: "currency:standing/solaris-united", locationLabel: "Ticker (Fortuna, Venus)" },
    "Star Days": { sourceId: "data:vendor/fortuna/ticker", locationLabel: "Ticker (Star Days, Fortuna, Venus)" },
    Hombask: { sourceId: "data:vendor/syndicate/the-holdfasts", standingCurrency: "currency:standing/the-holdfasts", locationLabel: "Hombask (Chrysalith, Zariman)" },
    Cavalero: { sourceId: "data:vendor/syndicate/the-holdfasts", standingCurrency: "currency:standing/the-holdfasts", locationLabel: "Cavalero (Chrysalith, Zariman)" },
    "Archimedean Yonta": { sourceId: "data:vendor/zariman/yonta", standingCurrency: "currency:standing/the-holdfasts", locationLabel: "Archimedean Yonta (Chrysalith, Zariman)" },
    "Archimedean Supplies": { sourceId: "data:vendor/zariman/yonta", locationLabel: "Archimedean Yonta (Chrysalith, Zariman)" },
    "Bird 3": { sourceId: "data:vendor/sanctum/cavia", standingCurrency: "currency:standing/cavia", locationLabel: "Bird 3 (Sanctum Anatomica, Deimos)" },
    "Research Dante": { sourceId: "data:vendor/sanctum/loid", locationLabel: "Loid (Research Dante, Sanctum Anatomica)" },
    "Release Vestigial Motes": { sourceId: "data:vendor/earth/ordis/vestigial-motes", locationLabel: "Ordis (Vestigial Motes, Drifter's Camp)" },
    Palladino: { sourceId: "data:vendor/iron-wake/palladino", locationLabel: "Palladino (Iron Wake, Earth)" },
    Roathe: { sourceId: "data:vendor/roathe/la-cathedrale", locationLabel: "Roathe (La Cathédrale, Dark Refractory)" },
    "Chief Neressh": { sourceId: "data:vendor/tau/chief-neressh", standingCurrency: "currency:standing/chief-neressh", locationLabel: "Chief Neressh (Tau)" },
    Amir: { sourceId: "data:vendor/syndicate/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Amir (The Hex, Höllvania)" },
    Aoi: { sourceId: "data:vendor/syndicate/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Aoi (The Hex, Höllvania)" },
    Eleanor: { sourceId: "data:vendor/syndicate/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Eleanor (The Hex, Höllvania)" },
    Quincy: { sourceId: "data:vendor/syndicate/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Quincy (The Hex, Höllvania)" },
    Velimir: { sourceId: "data:vendor/hollvania/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Velimir (Höllvania Central Mall)" },
    Minerva: { sourceId: "data:vendor/hollvania/the-hex", standingCurrency: "currency:standing/the-hex", locationLabel: "Minerva (Höllvania Central Mall)" },
    Flare: { sourceId: "data:vendor/hollvania/flare", locationLabel: "Flare (Höllvania Central Mall)" },
    Kaya: { sourceId: "data:vendor/hollvania/peely-pak", locationLabel: "Kaya (Höllvania Central Mall)" },
    Nightwave: { sourceId: "data:nightwave/cred-offerings", locationLabel: "Nightwave Cred Offerings" },
    "Arbiters of Hexis": { sourceId: "data:vendor/syndicate/arbiters-of-hexis", standingCurrency: "currency:standing/arbiters-of-hexis", locationLabel: "Arbiters of Hexis (Relay)" },
    "Cephalon Suda": { sourceId: "data:vendor/syndicate/cephalon-suda", standingCurrency: "currency:standing/cephalon-suda", locationLabel: "Cephalon Suda (Relay)" },
    "New Loka": { sourceId: "data:vendor/syndicate/new-loka", standingCurrency: "currency:standing/new-loka", locationLabel: "New Loka (Relay)" },
    "The Perrin Sequence": { sourceId: "data:vendor/syndicate/the-perrin-sequence", standingCurrency: "currency:standing/the-perrin-sequence", locationLabel: "The Perrin Sequence (Relay)" },
    "Red Veil": { sourceId: "data:vendor/syndicate/red-veil", standingCurrency: "currency:standing/red-veil", locationLabel: "Red Veil (Relay)" },
    "Steel Meridian": { sourceId: "data:vendor/syndicate/steel-meridian", standingCurrency: "currency:standing/steel-meridian", locationLabel: "Steel Meridian (Relay)" },
    Conclave: { sourceId: "data:vendor/syndicate/conclave", standingCurrency: "currency:standing/conclave", locationLabel: "Teshin (Conclave, Relay)" },
    Necraloid: { sourceId: "data:vendor/syndicate/necraloid", standingCurrency: "currency:standing/necraloid", locationLabel: "Loid (Necraloid, Necralisk)" },
    "The Quills": { sourceId: "data:vendor/syndicate/the-quills", standingCurrency: "currency:standing/the-quills", locationLabel: "Quill Onkko (The Quills, Cetus)" },
    "Vox Solaris": { sourceId: "data:vendor/syndicate/vox-solaris", standingCurrency: "currency:standing/vox-solaris", locationLabel: "Little Duck (Vox Solaris, Fortuna)" },
    Ventkids: { sourceId: "data:vendor/syndicate/ventkids", standingCurrency: "currency:standing/ventkids", locationLabel: "Roky (Ventkids, Fortuna)" },
    "Kahl's Garrison": { sourceId: "data:vendor/syndicate/kahls-garrison", standingCurrency: "currency:standing/kahls-garrison", locationLabel: "Chipper (Kahl's Garrison, Drifter's Camp)" },
    "Operational Supply": { sourceId: "data:vendor/syndicate/operational-supply", standingCurrency: "currency:standing/operational-supply", locationLabel: "Nakak (Operational Supply, Cetus)" },
};

function buildCatalogNameLookup(
    catalogById: Readonly<Record<string, unknown>>,
    exportRecipesRaw?: Record<string, unknown>,
): {
    itemsByName: Map<string, string[]>;
    modsByName: Map<string, string[]>;
} {
    const itemsByName = new Map<string, string[]>();
    const modsByName = new Map<string, string[]>();
    const addKey = (map: Map<string, string[]>, rawKey: string, id: string) => {
        const key = normLabelKey(rawKey);
        if (!key) return;
        const arr = map.get(key) ?? [];
        if (!arr.includes(id)) arr.push(id);
        map.set(key, arr);
    };

    for (const [id, raw] of Object.entries(catalogById)) {
        const rec = raw as { displayName?: string | null; path?: string | null } | undefined;
        const name = rec?.displayName?.trim();
        if (!name) continue;
        const targetMap = id.startsWith("mods:") ? modsByName : id.startsWith("items:") ? itemsByName : null;
        if (!targetMap) continue;
        addKey(targetMap, name, id);
        // Also index Intact Void/Requiem Relic by "<Era> <Code> Relic"
        if (id.startsWith("items:/Lotus/Types/Game/Projections/") && /\bIntact$/i.test(name)) {
            addKey(itemsByName, name.replace(/\s+Intact$/i, " Relic"), id);
            addKey(itemsByName, name.replace(/\s+Intact$/i, ""), id);
        }
    }

    // Index Warframe & Weapon component blueprints from ExportRecipes.json (e.g. "Ash Neuroptics Blueprint",
    // "Vauban Chassis Blueprint", "Harrow Chassis Blueprint", "Sagek Prime Barrel Blueprint") whose
    // FULL_CATALOG displayName is generic ("Neuroptics", "Barrel Blueprint", etc.).
    if (exportRecipesRaw) {
        const bpByResultPath = new Map<string, string>();
        for (const [bpPath, rawRec] of Object.entries(exportRecipesRaw)) {
            const rec = rawRec as { resultType?: string } | undefined;
            if (typeof rec?.resultType === "string") {
                bpByResultPath.set(rec.resultType, bpPath);
            }
        }
        const isGenericBpDisplay = (disp: string | null | undefined): boolean => {
            const d = (disp ?? "").trim();
            return (
                !d
                || /^(?:Blueprint|(?:Helmet|Neuroptics|Chassis|Systems|Barrel|Receiver|Stock|Blade|Handle|Hilt|Gauntlet|String|Limb|Grip|Link|Disc|Head|Guard|Pouch|Stars|Motor|Ornament|Chain|Boot|Band|Buckle)(?:\s+Blueprint)?)$/i.test(d)
            );
        };
        for (const [bpPath, rawRec] of Object.entries(exportRecipesRaw)) {
            const rec = rawRec as {
                resultType?: string;
                ingredients?: Array<{ ItemType?: string }>;
            } | undefined;
            if (!rec?.resultType) continue;
            const resultRec = catalogById[`items:${rec.resultType}`] as { displayName?: string | null } | undefined;
            const parentName = resultRec?.displayName?.trim();
            if (!parentName) continue;
            const bpId = `items:${bpPath}`;
            const bpRec = catalogById[bpId] as { displayName?: string | null } | undefined;
            if (bpRec && isGenericBpDisplay(bpRec.displayName)) {
                addKey(itemsByName, `${parentName} Blueprint`, bpId);
            }
            const bpStem = bpPath.split("/").pop()?.replace(/Blueprint$/i, "").toLowerCase() ?? "";
            for (const ing of rec.ingredients ?? []) {
                if (typeof ing?.ItemType !== "string") continue;
                const ingPath = ing.ItemType;
                const ingId = `items:${ingPath}`;
                const ingRec = catalogById[ingId] as { displayName?: string | null } | undefined;
                const ingDisplay = ingRec?.displayName?.trim() ?? "";
                const subBpPath = bpByResultPath.get(ingPath);
                const subBpId = subBpPath ? `items:${subBpPath}` : null;
                const targetPartId = subBpId && catalogById[subBpId] ? subBpId : catalogById[ingId] ? ingId : null;
                if (!targetPartId) continue;
                const targetPartRec = catalogById[targetPartId] as { displayName?: string | null } | undefined;
                if (!isGenericBpDisplay(targetPartRec?.displayName)) continue;
                // Avoid cross-Warframe recipe ingredients (e.g. Chroma requiring Volt/Ember/Frost/Saryn parts)
                const partBase = targetPartId.split("/").pop()?.replace(/(?:Helmet|Chassis|Systems)(?:Blueprint|Component)?$/i, "").toLowerCase() ?? "";
                if (
                    targetPartId.includes("/WarframeRecipes/")
                    && bpStem.length >= 3
                    && partBase.length >= 3
                    && partBase !== bpStem
                    && !bpStem.startsWith(partBase)
                    && !partBase.startsWith(bpStem)
                ) {
                    continue;
                }

                if (/Helmet(?:Component|Blueprint)?$/i.test(ingPath)) {
                    addKey(itemsByName, `${parentName} Neuroptics Blueprint`, targetPartId);
                    addKey(itemsByName, `${parentName} Helmet Blueprint`, targetPartId);
                } else if (/Chassis(?:Component|Blueprint)?$/i.test(ingPath)) {
                    addKey(itemsByName, `${parentName} Chassis Blueprint`, targetPartId);
                } else if (/Systems(?:Component|Blueprint)?$/i.test(ingPath)) {
                    addKey(itemsByName, `${parentName} Systems Blueprint`, targetPartId);
                } else if (ingDisplay && !ingDisplay.toLowerCase().startsWith(parentName.toLowerCase())) {
                    addKey(itemsByName, `${parentName} ${ingDisplay}`, targetPartId);
                    if (!ingDisplay.toLowerCase().endsWith("blueprint") && targetPartId.endsWith("Blueprint")) {
                        addKey(itemsByName, `${parentName} ${ingDisplay} Blueprint`, targetPartId);
                    }
                }
            }
        }
    }

    for (const arr of itemsByName.values()) arr.sort();
    for (const arr of modsByName.values()) arr.sort();
    return { itemsByName, modsByName };
}

function resolveAllCatalogIdsByLabel(
    rawLabel: string,
    lookup: { itemsByName: Map<string, string[]>; modsByName: Map<string, string[]> },
    catalogById: Readonly<Record<string, unknown>>,
    exportRecipesRaw: Record<string, unknown>,
    preferredNamespace?: "mods" | "items",
): string[] {
    const clean = rawLabel.replace(/^\d+\s*x\s+/i, "").trim();
    const candidateLabels = [clean];
    if (/\s*\((?:Left|Right)\)\s*$/i.test(clean)) {
        candidateLabels.push(clean.replace(/\s*\((?:Left|Right)\)\s*$/i, "").trim());
    }

    const pickAll = (ids: string[] | undefined): string[] => {
        if (!ids || ids.length === 0) return [];
        const valid = ids.filter((id) => !isNonPlayableCatalogRecord(id));
        if (valid.length === 0) return [];
        const nonStore = valid.filter((id) => !id.includes("/StoreItems/"));
        return nonStore.length > 0 ? nonStore : valid;
    };
    const redirectCompToBp = (id: string): string => {
        if (!id.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/") || !id.endsWith("Component")) {
            return id;
        }
        const compPath = id.slice("items:".length);
        const bpPath = compPath.replace(/Component$/, "Blueprint");
        const rec = exportRecipesRaw[bpPath] as { resultType?: string } | undefined;
        const bpId = `items:${bpPath}`;
        return rec?.resultType === compPath && catalogById[bpId] ? bpId : id;
    };

    for (const label of candidateLabels) {
        const key = normLabelKey(label);
        if (preferredNamespace === "mods") {
            const m = pickAll(lookup.modsByName.get(key));
            if (m.length > 0) return m;
            const it = pickAll(lookup.itemsByName.get(key)).map(redirectCompToBp);
            if (it.length > 0) return [...new Set(it)];
        } else if (preferredNamespace === "items") {
            const it = pickAll(lookup.itemsByName.get(key)).map(redirectCompToBp);
            if (it.length > 0) return [...new Set(it)];
            const m = pickAll(lookup.modsByName.get(key));
            if (m.length > 0) return m;
        } else {
            const it = pickAll(lookup.itemsByName.get(key)).map(redirectCompToBp);
            if (it.length > 0) return [...new Set(it)];
            const m = pickAll(lookup.modsByName.get(key));
            if (m.length > 0) return m;
        }
        if (label.endsWith(" Blueprint")) {
            const baseKey = normLabelKey(label.slice(0, -" Blueprint".length));
            const baseHits = pickAll(lookup.itemsByName.get(baseKey))
                .map((id) => `${id}Blueprint`)
                .filter((cand) => Boolean(catalogById[cand]));
            if (baseHits.length > 0) return [...new Set(baseHits)];
        }
    }
    return [];
}


function parsePrimaryVendorCostSpec(
    rawCost: unknown,
    defaultCurrency: string,
    standingCurrency: string | undefined,
    vendorName: string,
    lookup: { itemsByName: Map<string, string[]>; modsByName: Map<string, string[]> },
    catalogById: Readonly<Record<string, unknown>>,
    exportRecipesRaw: Record<string, unknown>,
): { costs: Array<{ currencyId: string; amount: number }>; inputs: Array<{ itemId: string; count: number }> } {
    const costs: Array<{ currencyId: string; amount: number }> = [];
    const inputs: Array<{ itemId: string; count: number }> = [];
    const pushLine = (label: string, amount: number) => {
        if (!Number.isFinite(amount) || amount <= 0) return;
        const lower = label.toLowerCase().trim();
        if (lower.includes("standing")) {
            costs.push({ currencyId: standingCurrency ?? `currency:standing/${slugTokenLocal(vendorName)}`, amount });
            return;
        }
        if (lower.includes("credit")) {
            costs.push({ currencyId: "currency:credits", amount });
            return;
        }
        if (lower.includes("platinum")) {
            costs.push({ currencyId: "currency:platinum", amount });
            return;
        }
        if (lower.includes("ducat")) {
            costs.push({ currencyId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", amount });
            return;
        }
        if (lower === "steel essence") {
            costs.push({ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount });
            return;
        }
        if (lower === "nakak pearl" || lower === "nakak pearls") {
            costs.push({ currencyId: "items:/Lotus/Types/Items/MiscItems/WaterFightBucks", amount });
            return;
        }
        if (lower.includes("nora") && lower.includes("cred")) {
            costs.push({ currencyId: "currency:nightwave-cred", amount });
            return;
        }
        if (lower === "regal aya") {
            costs.push({ currencyId: "currency:regal-aya", amount });
            return;
        }
        const explicitCostAliases: Readonly<Record<string, string>> = {
            "nano spore": "items:/Lotus/Types/Items/MiscItems/Nanospores",
            "nano spores": "items:/Lotus/Types/Items/MiscItems/Nanospores",
            "nav coordinate": "items:/Lotus/Types/Items/MiscItems/NavCode",
            "nav coordinates": "items:/Lotus/Types/Items/MiscItems/NavCode",
            "river sliver": "items:/Lotus/Types/Items/MiscItems/RivenFragment",
            "riven sliver": "items:/Lotus/Types/Items/MiscItems/RivenFragment",
            "familial debt bond": "items:/Lotus/Types/Items/Solaris/DebtTokenE",
            "stormer horrasque tag": "items:/Lotus/Types/Items/Solaris/AnimalTagHorrasqueRare",
            "stock (kahl)": "items:/Lotus/Types/Items/MiscItems/KahlCreds",
        };
        const aliasedItem = explicitCostAliases[lower];
        if (aliasedItem && catalogById[aliasedItem]) {
            costs.push({ currencyId: aliasedItem, amount });
            return;
        }
        const resolvedItem = resolveAllCatalogIdsByLabel(label, lookup, catalogById, exportRecipesRaw, "items")[0] ?? null;
        if (resolvedItem && resolvedItem.startsWith("items:") && catalogById[resolvedItem]) {
            costs.push({ currencyId: resolvedItem, amount });
        }
    };

    if (typeof rawCost === "number") {
        pushLine(defaultCurrency || "Standing", rawCost);
    } else if (rawCost && typeof rawCost === "object" && !Array.isArray(rawCost)) {
        for (const [label, amt] of Object.entries(rawCost as Record<string, unknown>)) {
            if (typeof amt === "number") pushLine(label, amt);
        }
    }
    return { costs, inputs };
}

function loadPrimaryCorpusSafe() {
    const corpusDir = path.join(REPO_ROOT, ".cache/online-acquisition-corpus");
    if (!fs.existsSync(path.join(corpusDir, "corpus-manifest.v1.json"))) return null;
    return loadOnlineAcquisitionCorpus(corpusDir);
}

/**
 * Pure primary-corpus cost enrichment for existing vendor / baro / nightwave / market routes
 * whose upstream secondary dataset omitted exact prices (`costsDisposition === "unknown"`).
 * Reads ONLY primary cached Wiki Lua modules (`Module:Vendors/data`, `Module:Baro/data`) and
 * DE Public Export JSON — ZERO circular reads of verification ledgers.
 */
export function enrichPrimaryVendorAndBaroRouteCosts(
    routes: readonly AcquisitionRoute[],
    catalogById: Readonly<Record<string, unknown>>,
    exportRecipesRaw: Record<string, unknown>,
    protectedItemIds: ReadonlySet<string>,
): void {
    const corpus = loadPrimaryCorpusSafe();
    if (!corpus) return;
    const lookup = buildCatalogNameLookup(catalogById, exportRecipesRaw);

    // Index primary Baro costs by canonical item ID
    const baroCostsByItem = new Map<string, Array<{ currencyId: string; amount: number }>>();
    const baroData = corpus.getParsedLuaModule("warframe_wiki", "Module:Baro/data") as
        | { Items?: Record<string, Record<string, unknown>> }
        | null;
    if (baroData?.Items) {
        for (const [rawName, rec] of Object.entries(baroData.Items)) {
            if (!rec || typeof rec !== "object") continue;
            const baroTypeStr = typeof rec.Type === "string" ? rec.Type : "";
            const pref: "mods" | "items" | undefined = /\b(?:mod|arcane)\b/i.test(baroTypeStr) ? "mods" : undefined;
            const itemIds = resolveAllCatalogIdsByLabel(rawName, lookup, catalogById, exportRecipesRaw, pref);
            const lineCosts: Array<{ currencyId: string; amount: number }> = [];
            if (typeof rec.DucatCost === "number" && rec.DucatCost > 0) {
                lineCosts.push({ currencyId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", amount: rec.DucatCost });
            }
            if (typeof rec.CreditCost === "number" && rec.CreditCost > 0) {
                lineCosts.push({ currencyId: "currency:credits", amount: rec.CreditCost });
            }
            if (lineCosts.length === 0) continue;
            for (const itemId of itemIds) {
                if (itemId === "items:/Lotus/Types/Items/SongItems/CrashCourseSongItem") continue;
                baroCostsByItem.set(itemId, lineCosts);
            }
        }
    }

    // Index primary Vendor costs by `${itemId}|${canonicalSourceId}`
    const vendorCostsByKey = new Map<string, Array<{ currencyId: string; amount: number }>>();
    const vendorsData = (corpus.getParsedLuaModule("warframe_wiki", "Module:Vendors/data") as
        | { Vendors?: Record<string, { Currency?: string; Offerings?: unknown[] }> }
        | null)?.Vendors;
    if (vendorsData) {
        for (const [vendorName, vendorDef] of Object.entries(vendorsData)) {
            if (PRIMARY_HISTORICAL_OPERATION_VENDORS[vendorName]) continue;
            const meta = PRIMARY_WIKI_VENDOR_SOURCE_MAP[vendorName];
            if (!meta || !Array.isArray(vendorDef?.Offerings)) continue;
            const defaultCurrency = typeof vendorDef.Currency === "string" ? vendorDef.Currency : "Standing";
            for (const rawOff of vendorDef.Offerings) {
                let itemName: string | null = null;
                let itemType = "Item";
                let rawCost: unknown = null;
                if (Array.isArray(rawOff)) {
                    itemName = typeof rawOff[0] === "string" ? rawOff[0] : null;
                    itemType = typeof rawOff[1] === "string" ? rawOff[1] : "Item";
                    rawCost = rawOff[2];
                } else if (rawOff && typeof rawOff === "object") {
                    const obj = rawOff as Record<string, unknown>;
                    itemName = typeof obj["1"] === "string" ? obj["1"] : null;
                    itemType = typeof obj["2"] === "string" ? obj["2"] : "Item";
                    rawCost = obj["3"];
                }
                if (!itemName) continue;
                const isSomachord = /somachord/i.test(itemType);
                const pref: "mods" | "items" | undefined = /mod|arcane/i.test(itemType)
                    ? "mods"
                    : isSomachord
                      ? "items"
                      : undefined;
                const itemIds =
                    isSomachord && itemName.toLowerCase() === "crash course"
                        ? ["items:/Lotus/Types/Items/SongItems/CrashCourseSongItem"]
                        : resolveAllCatalogIdsByLabel(itemName, lookup, catalogById, exportRecipesRaw, pref);
                if (itemIds.length === 0) continue;
                const { costs } = parsePrimaryVendorCostSpec(
                    rawCost,
                    defaultCurrency,
                    meta.standingCurrency,
                    vendorName,
                    lookup,
                    catalogById,
                    exportRecipesRaw,
                );
                if (costs.length > 0) {
                    for (const itemId of itemIds) {
                        vendorCostsByKey.set(`${itemId}|${meta.sourceId}`, costs);
                    }
                }
            }
        }
    }

    // ExportGear / ExportResources creditsCost lookup (e.g. CameraConsumable Remote Observer = 10 Credits)
    const exportCreditsByPath = new Map<string, number>();
    for (const file of ["ExportGear.json", "ExportResources.json", "ExportCustoms.json", "ExportWeapons.json"]) {
        const raw = readJsonGzIfExists<Record<string, { creditsCost?: number; excludeFromMarket?: boolean }>>(
            `external/warframe-public-export-plus/raw/${file}`,
        );
        if (!raw) continue;
        for (const [p, rec] of Object.entries(raw)) {
            if (rec && !rec.excludeFromMarket && typeof rec.creditsCost === "number" && rec.creditsCost > 0) {
                exportCreditsByPath.set(p, rec.creditsCost);
            }
        }
    }

    for (const route of routes) {
        if (protectedItemIds.has(route.rewardItemId)) continue;
        if (route.sourceId === "data:vendor/iron-wake/steel-meridian-surplus") continue;
        if (route.sourceId === "data:nightwave/rank-reward") continue;
        if (route.costs.length > 0 || route.inputs.length > 0) continue;
        if (route.sourceKind !== "vendor" && route.sourceKind !== "nightwave" && route.sourceKind !== "market") continue;

        let matchedCosts: Array<{ currencyId: string; amount: number }> | undefined;
        if (route.sourceId === "data:baro/void-trader") {
            matchedCosts = baroCostsByItem.get(route.rewardItemId);
        } else if (route.sourceId === "data:market/credits" && route.rewardItemId.startsWith("items:")) {
            const c = exportCreditsByPath.get(route.rewardItemId.slice("items:".length));
            if (c) matchedCosts = [{ currencyId: "currency:credits", amount: c }];
        } else {
            matchedCosts = vendorCostsByKey.get(`${route.rewardItemId}|${route.sourceId}`);
            // Also check alternate mods:/items: namespace for Arcanes/Mods
            if (!matchedCosts && route.rewardItemId.startsWith("mods:")) {
                matchedCosts = vendorCostsByKey.get(`items:${route.rewardItemId.slice(5)}|${route.sourceId}`);
            } else if (!matchedCosts && route.rewardItemId.startsWith("items:")) {
                matchedCosts = vendorCostsByKey.get(`mods:${route.rewardItemId.slice(6)}|${route.sourceId}`);
            }
        }
        if (matchedCosts && matchedCosts.length > 0) {
            route.costs = matchedCosts.map((c) => ({ currencyId: c.currencyId, amount: c.amount }));
            route.costsDisposition = "known";
        }
    }
}

function appendPrimaryBaroRoutes(
    collector: RouteCollector,
    exportRecipesRaw: Record<string, unknown>,
): void {
    const corpus = loadPrimaryCorpusSafe();
    if (!corpus) return;
    const baroMod = corpus.getLuaModule("warframe_wiki", "Module:Baro/data");
    const baroParsed = corpus.getParsedLuaModule("warframe_wiki", "Module:Baro/data") as
        | { Items?: Record<string, Record<string, unknown>> }
        | null;
    if (!baroParsed?.Items) return;

    const revid = baroMod?.revid ?? 2829606;
    const baroUrl = `https://wiki.warframe.com/w/Module:Baro/data?oldid=${revid}`;
    const baroRev = `revid:${revid}`;
    const lookup = buildCatalogNameLookup(collector.catalogById, exportRecipesRaw);

    for (const [rawName, rec] of Object.entries(baroParsed.Items).sort(([a], [b]) => a.localeCompare(b))) {
        if (!rec || typeof rec !== "object") continue;
        const baroTypeStr = typeof rec.Type === "string" ? rec.Type : "";
        const pref: "mods" | "items" | undefined = /\b(?:mod|arcane)\b/i.test(baroTypeStr) ? "mods" : undefined;
        const itemIds = resolveAllCatalogIdsByLabel(rawName, lookup, collector.catalogById, exportRecipesRaw, pref);
        if (itemIds.length === 0) continue;
        const costs: Array<{ currencyId: string; amount: number }> = [];
        if (typeof rec.DucatCost === "number" && rec.DucatCost > 0) {
            costs.push({ currencyId: "items:/Lotus/Types/Items/MiscItems/PrimeBucks", amount: rec.DucatCost });
        }
        if (typeof rec.CreditCost === "number" && rec.CreditCost > 0) {
            costs.push({ currencyId: "currency:credits", amount: rec.CreditCost });
        }
        const qtyMatch = rawName.match(/^(\d+)\s*x\s+/i);
        const qty = qtyMatch ? Number(qtyMatch[1]) : 1;
        for (const itemId of itemIds) {
            if (itemId === "items:/Lotus/Types/Items/SongItems/CrashCourseSongItem") continue;
            if (itemId === MACHETE || itemId === MACHETE_BLUEPRINT) continue;
            if (itemId.includes("/Types/Game/Projections/") && /\b(?:Exceptional|Flawless|Radiant)\b/i.test(getCatalogDisplayName(collector.catalogById, itemId, rawName))) {
                continue;
            }
            pushSupplementRoute(collector, "verified-primary-baro", {
                alias: rawName.replace(/^\d+\s*x\s+/i, "").trim(),
                rewardItemId: itemId,
                sourceId: "data:baro/void-trader",
                sourceKind: "vendor",
                context: {
                    vendorId: "data:baro/void-trader",
                    locationLabel: "Baro Ki'Teer (Void Trader, Tenno Relay)",
                    availabilityWindow: "Rotating biweekly Void Trader inventory",
                },
                quantityMin: qty,
                quantityMax: qty,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: costs.length > 0 ? "known" : "unknown",
                costs,
                prerequisitesDisposition: "none",
                prerequisites: [],
                availability: "available",
                repeatability: "event-limited",
                evidence: [
                    makePinnedWikiEvidence(
                        baroUrl,
                        baroRev,
                        "Module:Baro/data",
                        `Module:Baro/data#Items[${rawName}]`,
                        `Baro Ki'Teer Void Trader offering (${rawName})`,
                    ),
                ],
            });
        }
    }
}

function vendorAliasGroupKey(sourceId: string): string {
    if (sourceId === "data:vendor/simaris" || sourceId === "data:vendor/syndicate/cephalon-simaris") return "group:simaris";
    if (sourceId === "data:vendor/kahl-garrison/chipper" || sourceId === "data:vendor/syndicate/kahls-garrison") return "group:kahl";
    if (sourceId === "data:vendor/hollvania/the-hex" || sourceId === "data:vendor/syndicate/the-hex") return "group:the-hex";
    if (sourceId === "data:vendor/cetus/nakak/operational-supply" || sourceId === "data:vendor/syndicate/operational-supply") return "group:op-supply";
    if (sourceId === "data:vendor/sanctum/cavia" || sourceId === "data:vendor/syndicate/cavia") return "group:cavia";
    return sourceId;
}

function appendPrimaryWikiVendorRoutes(
    collector: RouteCollector,
    existingRoutes: readonly AcquisitionRoute[],
    exportRecipesRaw: Record<string, unknown>,
): void {
    const corpus = loadPrimaryCorpusSafe();
    if (!corpus) return;
    const vendorMod = corpus.getLuaModule("warframe_wiki", "Module:Vendors/data");
    const vendorParsed = (corpus.getParsedLuaModule("warframe_wiki", "Module:Vendors/data") as
        | { Vendors?: Record<string, { Currency?: string; Offerings?: unknown[] }> }
        | null)?.Vendors;
    if (!vendorParsed) return;

    const existingVendorGroupKeys = new Set<string>();
    for (const r of existingRoutes) {
        if (r.sourceKind !== "vendor" && r.sourceKind !== "nightwave") continue;
        const gKey = vendorAliasGroupKey(r.sourceId);
        const cKey = formatCostKey(r.costs, r.inputs);
        existingVendorGroupKeys.add(`${r.rewardItemId}|${gKey}|${cKey}`);
    }

    const revid = vendorMod?.revid ?? 2834596;
    const vendorUrl = `https://wiki.warframe.com/w/Module:Vendors/data?oldid=${revid}`;
    const vendorRev = `revid:${revid}`;
    const lookup = buildCatalogNameLookup(collector.catalogById, exportRecipesRaw);

    for (const [vendorName, vendorDef] of Object.entries(vendorParsed).sort(([a], [b]) => a.localeCompare(b))) {
        if (PRIMARY_HISTORICAL_OPERATION_VENDORS[vendorName] || vendorName === "Market") continue;
        const meta = PRIMARY_WIKI_VENDOR_SOURCE_MAP[vendorName];
        if (!meta || !Array.isArray(vendorDef?.Offerings)) continue;
        const defaultCurrency = typeof vendorDef.Currency === "string" ? vendorDef.Currency : "Standing";

        for (const rawOff of vendorDef.Offerings) {
            let itemName: string | null = null;
            let itemType = "Item";
            let rawCost: unknown = null;
            let qty = 1;
            if (Array.isArray(rawOff)) {
                itemName = typeof rawOff[0] === "string" ? rawOff[0] : null;
                itemType = typeof rawOff[1] === "string" ? rawOff[1] : "Item";
                rawCost = rawOff[2];
                qty = typeof rawOff[3] === "number" && rawOff[3] > 0 ? rawOff[3] : 1;
            } else if (rawOff && typeof rawOff === "object") {
                const obj = rawOff as Record<string, unknown>;
                itemName = typeof obj["1"] === "string" ? obj["1"] : null;
                itemType = typeof obj["2"] === "string" ? obj["2"] : "Item";
                rawCost = obj["3"];
                qty = typeof obj["4"] === "number" && obj["4"] > 0 ? obj["4"] : 1;
            }
            if (!itemName) continue;

            const isSomachord = /somachord/i.test(itemType);
            const pref: "mods" | "items" | undefined = /mod|arcane/i.test(itemType)
                ? "mods"
                : isSomachord
                  ? "items"
                  : undefined;
            const itemIds =
                isSomachord && itemName.toLowerCase() === "crash course"
                    ? ["items:/Lotus/Types/Items/SongItems/CrashCourseSongItem"]
                    : resolveAllCatalogIdsByLabel(itemName, lookup, collector.catalogById, exportRecipesRaw, pref);
            if (itemIds.length === 0) continue;

            const { costs, inputs } = parsePrimaryVendorCostSpec(
                rawCost,
                defaultCurrency,
                meta.standingCurrency,
                vendorName,
                lookup,
                collector.catalogById,
                exportRecipesRaw,
            );
            const isSeasonal =
                vendorName === "Nights of Naberus"
                || vendorName === "Star Days"
                || vendorName === "Dog Days"
                || vendorName === "Varzia"
                || vendorName === "Operational Supply";

            for (const itemId of itemIds) {
                // Skip protected / bounded-core / non-vendor items & false cross-planet label matches
                if (
                    itemId === MACHETE
                    || itemId === MACHETE_BLUEPRINT
                    || itemId === "items:/Lotus/Types/Items/MiscItems/Kuva"
                    || itemId === "items:/Lotus/Types/Items/MiscItems/DistillPoints"
                    || itemId === "items:/Lotus/Weapons/Sentients/Shedu/SheduHeavyWeapon"
                    || itemId === "items:/Lotus/Types/StoreItems/SlotItems/PvPLoadoutSlotItem"
                    || itemId === "items:/Lotus/Types/StoreItems/SuitCustomizations/ColourPickerTwitchItemA"
                    || (itemId.startsWith("items:/Lotus/Upgrades/Focus/") && !itemId.endsWith("LensOstron"))
                    || (itemId.includes("/Eidolon/TrophyBlueprints/") && (meta.sourceId.includes("/fortuna/") || meta.sourceId.includes("/solaris")))
                    || (itemId.includes("/Solaris/TrophyBlueprints/") && (meta.sourceId.includes("/cetus/") || meta.sourceId.includes("/ostron")))
                    || (itemId.startsWith("items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilSteelMeridian") && meta.sourceId === "data:vendor/syndicate/conclave")
                    || (itemId === "mods:/Lotus/Upgrades/Mods/Rifle/WeaponEventRifleImpactDamageMod" && vendorName === "Aoi")
                ) {
                    continue;
                }
                if (itemId.includes("/Types/Game/Projections/") && /\b(?:Exceptional|Flawless|Radiant)\b/i.test(getCatalogDisplayName(collector.catalogById, itemId, itemName))) {
                    continue;
                }
                const candGroupKey = `${itemId}|${vendorAliasGroupKey(meta.sourceId)}|${formatCostKey(costs, inputs)}`;
                if (existingVendorGroupKeys.has(candGroupKey)) continue;
                pushSupplementRoute(collector, "verified-primary-vendor", {
                    alias: itemName,
                    rewardItemId: itemId,
                    sourceId: meta.sourceId,
                    sourceKind: meta.sourceId === "data:nightwave/cred-offerings" ? "nightwave" : "vendor",
                    context: {
                        vendorId: meta.sourceId,
                        locationLabel: meta.locationLabel,
                        ...(isSeasonal ? { availabilityWindow: `${vendorName} rotation` } : {}),
                    },
                    quantityMin: qty,
                    quantityMax: qty,
                    chance: { kind: "known", value: 1, semantics: "guaranteed" },
                    inputDisposition: inputs.length > 0 ? "known" : "none",
                    inputs,
                    costsDisposition: costs.length > 0 ? "known" : "unknown",
                    costs,
                    prerequisitesDisposition: "none",
                    prerequisites: [],
                    availability: "available",
                    ...(isSeasonal ? { repeatability: "event-limited" as const } : {}),
                    evidence: [
                        makePinnedWikiEvidence(
                            vendorUrl,
                            vendorRev,
                            "Module:Vendors/data",
                            `Module:Vendors/data#Vendors[${vendorName}]`,
                            `${vendorName} vendor offering: ${itemName}`,
                        ),
                    ],
                });
            }
        }
    }
}

function appendOfficialSigilByAvatarRoutes(
    collector: RouteCollector,
    existingRoutes: readonly AcquisitionRoute[],
    exportRecipesRaw: Record<string, unknown>,
): void {
    const raw = readJsonGzIfExists<{
        sigilByAvatar?: Array<{
            _id?: string;
            source?: string;
            sigilDropChance?: number;
            items?: Array<{ _id?: string; item?: string; rarity?: string; chance?: number }>;
        }>;
    }>("external/warframe-drop-data/raw/sigilByAvatar.json");
    if (!raw?.sigilByAvatar) return;

    const existingAvatarPairs = new Set<string>();
    for (const r of existingRoutes) {
        const m = r.sourceId.match(/^data:(?:enemydrop|enemymod|resourcebyavatar|additionalitembyavatar|enemy|heist)\/(.+)$/);
        if (m) existingAvatarPairs.add(`${r.rewardItemId}|${m[1]!.toLowerCase()}`);
    }

    const deManifest = readJsonGzIfExists<{ dropTables?: { sha256?: string } }>(
        ".cache/online-acquisition-corpus/de_official/manifest.v1.json",
    );
    const lockedDeSha = deManifest?.dropTables?.sha256;
    const deRevision = lockedDeSha ? `sha256:${lockedDeSha.slice(0, 12)}` : undefined;
    const lookup = buildCatalogNameLookup(collector.catalogById, exportRecipesRaw);
    const known = collector.knownSourceIds;

    for (const avatar of raw.sigilByAvatar) {
        if (!avatar || typeof avatar.source !== "string" || !Array.isArray(avatar.items)) continue;
        const sourceName = avatar.source.trim();
        const slug = slugTokenLocal(sourceName);
        if (slug.includes("thumper")) continue;

        const candidates =
            slug === "profit-taker"
                ? ["data:heist/profit-taker", "data:enemymod/profittaker"]
                : slug === "zanuka-hunter"
                  ? ["data:enemy/zanuka-hunter", "data:enemydrop/zanuka-hunter"]
                  : [
                        `data:resourcebyavatar/${slug}`,
                        `data:enemymod/${slug}`,
                        `data:additionalitembyavatar/${slug}`,
                        `data:enemy/${slug}`,
                    ];
        const sourceId = candidates.find((cand) => !known || known.has(cand));
        if (!sourceId) continue;

        // Count duplicate slots per reward item within this enemy's SigilByAvatar pool (e.g. Deimos Saxum rows 62 & 63)
        const itemSlotTotals = new Map<string, number>();
        const resolvedRows: Array<{ itemId: string; label: string; chance: number; rowKey: string }> = [];
        for (let idx = 0; idx < avatar.items.length; idx++) {
            const row = avatar.items[idx]!;
            if (!row || typeof row.item !== "string" || typeof row.chance !== "number") continue;
            const itemId = resolveAllCatalogIdsByLabel(row.item, lookup, collector.catalogById, exportRecipesRaw, "items")[0] ?? null;
            if (!itemId || !itemId.includes("/Skins/Sigils/")) continue;
            itemSlotTotals.set(itemId, (itemSlotTotals.get(itemId) ?? 0) + 1);
            resolvedRows.push({ itemId, label: row.item, chance: row.chance / 100, rowKey: `${avatar._id ?? slug}:${idx}` });
        }

        const seenSlotByItem = new Map<string, number>();
        for (const r of resolvedRows) {
            const slotIdx = seenSlotByItem.get(r.itemId) ?? 0;
            seenSlotByItem.set(r.itemId, slotIdx + 1);
            const totalSlots = itemSlotTotals.get(r.itemId) ?? 1;
            if (totalSlots <= 1 && existingAvatarPairs.has(`${r.itemId}|${slug}`)) continue;
            const variant = totalSlots > 1 ? `Sigil drop slot ${slotIdx + 1}` : undefined;
            pushSupplementRoute(collector, "verified-primary-sigil", {
                alias: r.label,
                rewardItemId: r.itemId,
                sourceId,
                sourceKind: "enemy",
                context: {
                    locationLabel: `${sourceName} (Sigil Drop)`,
                    ...(variant ? { variant } : {}),
                },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: r.chance, semantics: "table-slot" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "none",
                prerequisites: [],
                availability: "available",
                evidence: [
                    {
                        source: "official",
                        dataset: "Digital Extremes published drop tables (SigilByAvatar)",
                        sourceUrl: OFFICIAL_DROP_TABLE_URL,
                        ...(deRevision ? { sourceRevision: deRevision } : {}),
                        locator: `Sigil Drops by Source#${sourceName}[${slotIdx}]`,
                        field: `${r.label} (${(r.chance * 100).toFixed(2)}%)`,
                        authorityLabel: "DE Official Drop Tables",
                        confidence: "verified",
                    },
                ],
                discriminator: `sigil:${r.rowKey}:${slotIdx}`,
                matchBySourceCost: totalSlots <= 1,
            });
        }
    }
}

function appendNormalCircuitRoutes(
    collector: RouteCollector,
    existingRoutes: readonly AcquisitionRoute[],
    exportRecipesRaw: Record<string, unknown>,
): void {
    const raw = readJsonGzIfExists<{
        rewards?: Array<{ week?: number; warframe?: string; augment?: string }>;
    }>("scripts/data/wiki-normal-circuit-augments.v1.json");
    if (!raw?.rewards) return;

    const existingCircuitItemIds = new Set<string>(
        existingRoutes.filter((r) => r.sourceKind === "circuit").map((r) => r.rewardItemId),
    );

    const corpus = loadPrimaryCorpusSafe();
    const circPage = corpus?.getPageWithSubpages("warframe_wiki", "The Circuit")?.primary;
    const revid = circPage?.revid ?? 2832575;
    const circUrl = `https://wiki.warframe.com/w/The_Circuit?oldid=${revid}`;
    const circRev = `revid:${revid}`;
    const lookup = buildCatalogNameLookup(collector.catalogById, exportRecipesRaw);

    const milestones: ReadonlyArray<{ tier: string; suffix: string | null }> = [
        { tier: "Tier 2", suffix: "Neuroptics Blueprint" },
        { tier: "Tier 5", suffix: "Chassis Blueprint" },
        { tier: "Tier 7", suffix: null },
        { tier: "Tier 8", suffix: "Systems Blueprint" },
        { tier: "Tier 10", suffix: "Blueprint" },
    ];

    for (const entry of raw.rewards) {
        if (!entry || typeof entry.warframe !== "string" || typeof entry.week !== "number") continue;
        const rotation = `Week ${entry.week}`;
        for (const m of milestones) {
            const label = m.suffix === null ? entry.augment ?? null : `${entry.warframe} ${m.suffix}`;
            if (!label) continue;
            const pref: "mods" | "items" = m.suffix === null ? "mods" : "items";
            const itemId = resolveAllCatalogIdsByLabel(label, lookup, collector.catalogById, exportRecipesRaw, pref)[0] ?? null;
            if (!itemId || existingCircuitItemIds.has(itemId)) continue;
            pushSupplementRoute(collector, "verified-primary-circuit", {
                alias: label,
                rewardItemId: itemId,
                sourceId: "data:duviri/circuit/warframe-rewards",
                sourceKind: "circuit",
                context: {
                    locationLabel: `The Circuit (Normal, ${rotation} — ${entry.warframe})`,
                    gameMode: "The Circuit",
                    rotation,
                    stageLabel: m.tier,
                    availabilityWindow: `Normal Circuit ${rotation} Warframe Path`,
                },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: "none",
                costs: [],
                prerequisitesDisposition: "known",
                prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }],
                availability: "available",
                repeatability: "event-limited",
                evidence: [
                    makePinnedWikiEvidence(
                        circUrl,
                        circRev,
                        "The Circuit",
                        `The Circuit#Normal_${rotation}`,
                        `Normal Circuit ${rotation} ${m.tier}: ${label}`,
                    ),
                ],
                discriminator: `normal-circuit:${rotation}:${m.tier}`,
                matchBySourceCost: false,
            });
        }
    }
}

function appendRemainingExportSyndicateAndRegionRoutes(
    collector: RouteCollector,
    exportSyndicatesRaw: Record<string, unknown>,
): void {
    const makeExportSyndicateEv = (storePath: string, syndKey: string): SourceEvidence => ({
        source: "public-export",
        dataset: "Warframe Public Export: ExportSyndicates.json",
        recordPath: storePath,
        field: "favours / initiationReward",
        locator: `ExportSyndicates.json#${syndKey}[${storePath}]`,
        authorityLabel: "DE Public Export",
        confidence: "verified",
    });

    const explicitSyndicateFavours: ReadonlyArray<{
        itemId: string;
        alias: string;
        sourceId: string;
        syndKey: string;
        standingCurrency: string | null;
        standingCost: number;
        locationLabel: string;
    }> = [
        {
            itemId: "items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilConclaveA",
            alias: "Conclave Sigil",
            sourceId: "data:vendor/syndicate/conclave",
            syndKey: "ConclaveSyndicate",
            standingCurrency: null,
            standingCost: 0,
            locationLabel: "Teshin (Conclave Initiation, Relay)",
        },
        {
            itemId: "mods:/Lotus/Powersuits/DemonFrame/DemonFrameFireBallAugmentCard",
            alias: "DemonFrameFireBallAugmentCard",
            sourceId: "data:vendor/syndicate/the-perrin-sequence",
            syndKey: "PerrinSyndicate",
            standingCurrency: "currency:standing/the-perrin-sequence",
            standingCost: 25000,
            locationLabel: "The Perrin Sequence (Rank 5, Relay)",
        },
        {
            itemId: "mods:/Lotus/Powersuits/Frost/IceShieldAugmentTwoCard",
            alias: "IceShieldAugmentTwoCard",
            sourceId: "data:vendor/syndicate/cephalon-suda",
            syndKey: "CephalonSudaSyndicate",
            standingCurrency: "currency:standing/cephalon-suda",
            standingCost: 25000,
            locationLabel: "Cephalon Suda (Rank 5, Relay)",
        },
        {
            itemId: "mods:/Lotus/Weapons/Tenno/Melee/MeleeTrees/SawBladeCmbOneMeleeTree",
            alias: "Butcher's Revelry",
            sourceId: "data:vendor/syndicate/ostron",
            syndKey: "CetusSyndicate",
            standingCurrency: "currency:standing/ostron",
            standingCost: 20000,
            locationLabel: "Hok (Cetus, Earth)",
        },
        {
            itemId: "items:/Lotus/Types/Recipes/Weapons/WeaponParts/ArchHammerHead",
            alias: "Rathbone Head",
            sourceId: "data:vendor/syndicate/red-veil",
            syndKey: "RedVeilSyndicate",
            standingCurrency: "currency:standing/red-veil",
            standingCost: 20000,
            locationLabel: "Red Veil (Relay)",
        },
    ];

    for (const row of explicitSyndicateFavours) {
        if (!exportSyndicatesRaw[row.syndKey]) continue;
        const display = getCatalogDisplayName(collector.catalogById, row.itemId, row.alias);
        const rawPath = row.itemId.replace(/^(?:items|mods):/, "");
        pushSupplementRoute(collector, "verified-primary-syndicate", {
            alias: display,
            rewardItemId: row.itemId,
            sourceId: row.sourceId,
            sourceKind: "vendor",
            context: { vendorId: row.sourceId, locationLabel: row.locationLabel },
            quantityMin: 1,
            quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none",
            inputs: [],
            costsDisposition: row.standingCurrency && row.standingCost > 0 ? "known" : "none",
            costs: row.standingCurrency && row.standingCost > 0 ? [{ currencyId: row.standingCurrency, amount: row.standingCost }] : [],
            prerequisitesDisposition: "none",
            prerequisites: [],
            availability: "available",
            evidence: [makeExportSyndicateEv(rawPath, row.syndKey)],
        });
    }

    // SolNode51 (Hades, Pluto) — AmbulasDataFragment (Animo Nav Beacon missionReward.countedItems: 3)
    pushSupplementRoute(collector, "verified-primary-region", {
        alias: "Animo Nav Beacon",
        rewardItemId: "items:/Lotus/Types/Items/Events/AmbulasDataFragment",
        sourceId: "data:node/pluto/hades",
        sourceKind: "mission",
        context: {
            nodeId: "data:node/pluto/hades",
            locationLabel: "Hades, Pluto",
            gameMode: "Assassination",
        },
        quantityMin: 3,
        quantityMax: 3,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition: "none",
        costs: [],
        prerequisitesDisposition: "none",
        prerequisites: [],
        availability: "available",
        evidence: [
            {
                source: "public-export",
                dataset: "Warframe Public Export: ExportRegions.json",
                recordKey: "SolNode51",
                field: "missionReward.countedItems",
                locator: "ExportRegions.json#SolNode51.missionReward",
                authorityLabel: "DE Public Export",
                confidence: "verified",
            },
        ],
    });
}

export function buildVerifiedCatalogSupplementRoutes(args: {
    existingRoutes: readonly AcquisitionRoute[];
    catalogById: Readonly<Record<string, unknown>>;
    allItemsRaw: readonly unknown[];
    exportSyndicatesRaw: Record<string, unknown>;
    exportRecipesRaw: Record<string, unknown>;
    officialRows: readonly OfficialRow[];
    officialSha256: string;
    protectedItemIds?: ReadonlySet<string>;
    knownSourceIds?: ReadonlySet<string>;
}): AcquisitionRoute[] {
    const defaultSourceIds = args.knownSourceIds ?? new Set(Object.keys(SOURCE_INDEX));
    const collector = createRouteCollector(args.existingRoutes, args.catalogById, defaultSourceIds);
    void args.protectedItemIds;
    appendMissingSyndicateVendorRoutes(collector, args.exportSyndicatesRaw);
    appendPlatinumMarketCatalogRoutes(collector, args.allItemsRaw, args.exportRecipesRaw);
    appendObtainable338Routes(collector);
    appendVaultedBaroVarziaRelicRoutes(collector, args.officialRows);
    appendPrimaryBaroRoutes(collector, args.exportRecipesRaw);
    appendPrimaryWikiVendorRoutes(collector, args.existingRoutes, args.exportRecipesRaw);
    appendOfficialSigilByAvatarRoutes(collector, args.existingRoutes, args.exportRecipesRaw);
    appendNormalCircuitRoutes(collector, args.existingRoutes, args.exportRecipesRaw);
    appendRemainingExportSyndicateAndRegionRoutes(collector, args.exportSyndicatesRaw);
    return collector.emitted;
}

export type Curated338DispositionSpec = {
    status: Exclude<ItemAcquisitionDispositionStatus, "gameplay-unverified" | "recent-update">;
    label: string;
    reason: string;
    wikiUrl: string;
    wikiRevision: string;
    locator: string;
    originalRoute?: string;
    changedIn?: string;
    redirectTargetId?: string;
    tradableNote?: string;
};

const WRAPPER_REDIRECT_BY_ID: Readonly<Record<string, [string, string, string, string, string]>> = {
    "items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLanthornBundle": ["items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB", "Fixed-quantity 3x Entrati Lanthorn pickup bundle wrapper awarded by Gruzzlings and Netracells; inventory balance credits canonical Entrati Lanthorn.", "https://wiki.warframe.com/w/Entrati_Lanthorn?oldid=2827118", "revid:2827118", "Entrati Lanthorn#Acquisition"],
    "items:/Lotus/Types/Items/MiscItems/PolymerBundle240TutorialQuest": ["items:/Lotus/Types/Items/MiscItems/PolymerBundle", "Tutorial quest 240x Polymer Bundle delivery wrapper; unpacks directly into canonical Polymer Bundle.", "https://wiki.warframe.com/w/Polymer_Bundle?oldid=2816361", "revid:2816361", "Polymer Bundle#Lead"],
    "items:/Lotus/Types/Items/MiscItems/PolymerBundleRaidTutorial": ["items:/Lotus/Types/Items/MiscItems/PolymerBundle", "Tutorial raid Polymer Bundle delivery wrapper; unpacks directly into canonical Polymer Bundle.", "https://wiki.warframe.com/w/Polymer_Bundle?oldid=2816361", "revid:2816361", "Polymer Bundle#Lead"],
    "items:/Lotus/Types/Items/MiscItems/Salvage1000JunctionReward": ["items:/Lotus/Types/Items/MiscItems/Salvage", "Junction completion 1,000x Salvage delivery wrapper; unpacks directly into canonical Salvage.", "https://wiki.warframe.com/w/Salvage?oldid=2815841", "revid:2815841", "Salvage#Lead"],
    "items:/Lotus/Types/Items/MiscItems/Salvage450TutorialQuest": ["items:/Lotus/Types/Items/MiscItems/Salvage", "Tutorial quest 450x Salvage delivery wrapper; unpacks directly into canonical Salvage.", "https://wiki.warframe.com/w/Salvage?oldid=2815841", "revid:2815841", "Salvage#Lead"],
    "items:/Lotus/Types/Items/MiscItems/Salvage500JunctionReward": ["items:/Lotus/Types/Items/MiscItems/Salvage", "Junction completion 500x Salvage delivery wrapper; unpacks directly into canonical Salvage.", "https://wiki.warframe.com/w/Salvage?oldid=2815841", "revid:2815841", "Salvage#Lead"],
    "items:/Lotus/Types/Items/MiscItems/SalvageRaidTutorial": ["items:/Lotus/Types/Items/MiscItems/Salvage", "Tutorial raid Salvage delivery wrapper; unpacks directly into canonical Salvage.", "https://wiki.warframe.com/w/Salvage?oldid=2815841", "revid:2815841", "Salvage#Lead"],
    "items:/Lotus/Types/Items/MiscItems/SteelEssence20Pack": ["items:/Lotus/Types/Items/MiscItems/SteelEssence", "Fixed-quantity 20x Steel Essence bundle wrapper; unpacks directly into canonical Steel Essence.", "https://wiki.warframe.com/w/Steel_Essence?oldid=2819427", "revid:2819427", "Steel Essence#Acquisition"],
    "items:/Lotus/Types/Recipes/Weapons/LowKatanaBlueprint": ["items:/Lotus/Types/Recipes/Weapons/ConvertKatanaBlueprint", "Alternate internal recipe wrapper for Dragon Nikana Blueprint; players purchase the canonical Dragon Nikana Blueprint from the Market for Credits.", "https://wiki.warframe.com/w/Dragon_Nikana?oldid=2797803", "revid:2797803", "Dragon Nikana#Acquisition"],
    "items:/Lotus/Types/Items/Deimos/InfestedWyrmBlood": ["items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA", "Duplicate internal Deimos wyrm-residue record — canonical Fass Residue and its Cambion Drift bounty/scavenging routes are tracked under Cambion Drift Wyrm Residue (items:/Lotus/Types/Game/FishBait/Infested/InfestedFishBaitA).", "https://wiki.warframe.com/w/Fass_Residue?oldid=2795942", "revid:2795942", "Fass Residue#Acquisition"],
    "items:/Lotus/Types/Recipes/Weapons/BratonBlueprint": ["items:/Lotus/Weapons/Tenno/Rifle/Braton", "Unused internal blueprint wrapper for Braton; Braton is purchased pre-built for 25,000 Credits in the Market.", "https://wiki.warframe.com/w/Braton?oldid=2818120", "revid:2818120", "Braton#Acquisition"],
    "items:/Lotus/Types/Recipes/Weapons/LatoBlueprint": ["items:/Lotus/Weapons/Tenno/Pistol/Pistol", "Unused internal blueprint wrapper for Lato; Lato is acquired pre-built for 10,000 Credits in the Market or chosen during Awakening.", "https://wiki.warframe.com/w/Lato?oldid=2817277", "revid:2817277", "Lato#Acquisition"],
    "items:/Lotus/Types/Game/CatbrowPet/CatbrowPetRecipe": ["items:/Lotus/Types/Game/CatbrowPet/CheshireCatbrowPetPowerSuit", "Internal Incubator random-incubation recipe record triggered when breeding a Kavat with 10 Kavat Genetic Codes and an Incubator Power Core.", "https://wiki.warframe.com/w/Kavat_Genetic_Code?oldid=2831675", "revid:2831675", "Kavat Genetic Code#Acquisition"],
    "items:/Lotus/Types/Game/CatbrowPet/CatbrowPetUpgradedRecipe": ["items:/Lotus/Types/Game/CatbrowPet/CheshireCatbrowPetPowerSuit", "Internal upgraded Incubator Segment random-incubation recipe record triggered when breeding a Kavat in the Orbiter Incubator.", "https://wiki.warframe.com/w/Kavat_Genetic_Code?oldid=2831675", "revid:2831675", "Kavat Genetic Code#Acquisition"],
    "items:/Lotus/Types/Game/KubrowPet/KubrowPetRecipe": ["items:/Lotus/Types/Game/KubrowPet/AdventurerKubrowPetPowerSuit", "Internal Incubator random-incubation recipe record triggered when hatching a Kubrow Egg with an Incubator Power Core.", "https://wiki.warframe.com/w/Howl_of_the_Kubrow?oldid=2808142", "revid:2808142", "Howl of the Kubrow#Walkthrough"],
    "items:/Lotus/Types/Game/KubrowPet/KubrowPetUpgradedRecipe": ["items:/Lotus/Types/Game/KubrowPet/AdventurerKubrowPetPowerSuit", "Internal Nutrio Incubator Segment random-incubation recipe record triggered when hatching a Kubrow Egg.", "https://wiki.warframe.com/w/Howl_of_the_Kubrow?oldid=2808142", "revid:2808142", "Howl of the Kubrow#Walkthrough"],
    "items:/Lotus/Types/Game/KubrowPet/KubrowQuestPetRecipe": ["items:/Lotus/Types/Game/KubrowPet/AdventurerKubrowPetPowerSuit", "Internal quest incubation recipe record executed once during Howl of the Kubrow.", "https://wiki.warframe.com/w/Howl_of_the_Kubrow?oldid=2808142", "revid:2808142", "Howl of the Kubrow#Walkthrough"],
    "items:/Lotus/Types/Recipes/Lens/AttackLensLuaBlueprint": ["items:/Lotus/Types/Recipes/Lens/GenericLensLuaBlueprint", "School-specific Foundry conversion recipe for Lua Madurai Lens; Apollo (Lua) Disruption Rotation C drops the generic Lua Lens Blueprint, which crafts into any Focus School using that school's Eidolon Lens.", "https://wiki.warframe.com/w/Lua_Lens?oldid=2797097", "revid:2797097", "Lua Lens#Acquisition"],
    "items:/Lotus/Types/Recipes/Lens/DefenseLensLuaBlueprint": ["items:/Lotus/Types/Recipes/Lens/GenericLensLuaBlueprint", "School-specific Foundry conversion recipe for Lua Vazarin Lens; Apollo (Lua) Disruption Rotation C drops the generic Lua Lens Blueprint, which crafts into any Focus School using that school's Eidolon Lens.", "https://wiki.warframe.com/w/Lua_Lens?oldid=2797097", "revid:2797097", "Lua Lens#Acquisition"],
    "items:/Lotus/Types/Recipes/Lens/PowerLensLuaBlueprint": ["items:/Lotus/Types/Recipes/Lens/GenericLensLuaBlueprint", "School-specific Foundry conversion recipe for Lua Zenurik Lens; Apollo (Lua) Disruption Rotation C drops the generic Lua Lens Blueprint, which crafts into any Focus School using that school's Eidolon Lens.", "https://wiki.warframe.com/w/Lua_Lens?oldid=2797097", "revid:2797097", "Lua Lens#Acquisition"],
    "items:/Lotus/Types/Recipes/Lens/TacticLensLuaBlueprint": ["items:/Lotus/Types/Recipes/Lens/GenericLensLuaBlueprint", "School-specific Foundry conversion recipe for Lua Naramon Lens; Apollo (Lua) Disruption Rotation C drops the generic Lua Lens Blueprint, which crafts into any Focus School using that school's Eidolon Lens.", "https://wiki.warframe.com/w/Lua_Lens?oldid=2797097", "revid:2797097", "Lua Lens#Acquisition"],
    "items:/Lotus/Types/Recipes/Lens/WardLensLuaBlueprint": ["items:/Lotus/Types/Recipes/Lens/GenericLensLuaBlueprint", "School-specific Foundry conversion recipe for Lua Unairu Lens; Apollo (Lua) Disruption Rotation C drops the generic Lua Lens Blueprint, which crafts into any Focus School using that school's Eidolon Lens.", "https://wiki.warframe.com/w/Lua_Lens?oldid=2797097", "revid:2797097", "Lua Lens#Acquisition"],
};

const EXACT_338_DISPOSITIONS: Readonly<Record<string, Curated338DispositionSpec>> = {
    // Quest-one-time Captura scenes & quest-exclusive items
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDrifterCamp": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted automatically upon completing The New War quest when unlocking the Drifter's Camp on Earth.", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Quest_Scenes", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileSacrificeCourtyard": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted automatically via Inbox upon completing The Sacrifice quest.", wikiUrl: "https://wiki.warframe.com/w/The_Sacrifice?oldid=2825951", wikiRevision: "revid:2825951", locator: "The Sacrifice#Rewards", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileTWWTeshinEnding": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted automatically via Inbox upon completing The War Within quest for the first time (added in Update 22.9).", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Patch_History[Update 22.9]", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileTWWMountainPeakHub": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Unlocked through The War Within / Yuvan Peak story progression.", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Quest_Scenes", tradableNote: "Untradable quest scene." },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileWraithQuestArena": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted upon completing the Call of the Tempestarii quest.", wikiUrl: "https://wiki.warframe.com/w/Call_of_the_Tempestarii?oldid=2833532", wikiRevision: "revid:2833532", locator: "Call of the Tempestarii#Rewards", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/PhotoBooth/JadeShadows/PhotoboothTileStalkerCave": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted upon completing the Jade Shadows quest (Stalker's Lair).", wikiUrl: "https://wiki.warframe.com/w/Stalker's_Lair?oldid=2720808", wikiRevision: "revid:2720808", locator: "Stalker's Lair#Lead", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/PhotoBooth/TauFornax/PhotoboothTileQuestAlbrechtsHideaway": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted upon completing the Tau story quest.", wikiUrl: "https://wiki.warframe.com/w/Tau_(Quest)?oldid=2836974", wikiRevision: "revid:2836974", locator: "Tau (Quest)#Rewards", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileQuestTauNarmerThroneRoom": { status: "quest-one-time", label: "One-Time Quest Reward", reason: "Granted through Tau / Prologue to Tau story quest completion.", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Patch_History[Update 45.0.3]", tradableNote: "Untradable quest reward." },
    "items:/Lotus/Types/Items/MiscItems/ArchWingNavCode": { status: "quest-one-time", label: "One-Time Quest Item", reason: "Quest-only Orokin Archive Excavation objective item collected exclusively during The Archwing quest.", wikiUrl: "https://wiki.warframe.com/w/The_Archwing?oldid=2775207", wikiRevision: "revid:2775207", locator: "The Archwing#Walkthrough" },
    "items:/Lotus/Types/Gameplay/JadeShadows/Resources/BioplasmaItem": { status: "quest-one-time", label: "One-Time Quest Item", reason: "Quest-only Spy vault objective item retrieved by Stalker on Phobos during the Jade Shadows quest.", wikiUrl: "https://wiki.warframe.com/w/Jade_Shadows?oldid=2796507", wikiRevision: "revid:2796507", locator: "Jade Shadows#Walkthrough" },
    "items:/Lotus/Types/TauFornax/Quest/OneMillionChipsItem": { status: "quest-one-time", label: "One-Time Quest Item", reason: "Quest-exclusive casino stake item used during The Fornax Ante story sequence on Fornax.", wikiUrl: "https://wiki.warframe.com/w/Fornax?oldid=2836928", wikiRevision: "revid:2836928", locator: "Fornax#Lead" },
    "items:/Lotus/Types/Keys/AssassinateVayHekKey": { status: "quest-one-time", label: "Quest-Unlocked Mission Key", reason: "Crafted from the reusable Mutalist Alad V Assassinate Key Blueprint awarded once upon completing the Patient Zero quest (using Mutalist Alad V Nav Coordinates from Infested Outbreak Invasions).", wikiUrl: "https://wiki.warframe.com/w/Mutalist_Alad_V_Assassinate?oldid=2568088", wikiRevision: "revid:2568088", locator: "Mutalist Alad V Assassinate#Notes", tradableNote: "Crafted Mutalist Alad V Assassinate Keys are tradable between players." },
    // Inherent / Auto-granted
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTilePlayerShip": { status: "inherent", label: "Inherent Default Scene", reason: "Default Orbiter Captura scene automatically unlocked for all Tenno accounts (added in Update 26.1).", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Patch_History[Update 26.1]" },
    "items:/Lotus/Types/Items/MiscItems/PhotoboothTileCorpusShipMedCargoRoom": { status: "inherent", label: "Inherent Default Scene", reason: "Default Corpus Ship Captura scene (renamed from Corpus Ship Freight Scene in Update 28) automatically unlocked for all Tenno accounts.", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Patch_History[Update 28]" },

    "items:/Lotus/Types/Restoratives/Consumable/RecallToRailjack": { status: "auto-granted", label: "Intrinsic Capability", reason: "Omni Recall Warp function automatically enabled inside Empyrean missions upon unlocking Tactical Intrinsic Rank 4.", wikiUrl: "https://wiki.warframe.com/w/Railjack/Intrinsics?oldid=2827320", wikiRevision: "revid:2827320", locator: "Railjack/Intrinsics#Tactical" },
    "items:/Lotus/Types/Items/MiscItems/1999FixedStickersPack": { status: "auto-granted", label: "Activity Sticker Container", reason: "Internal Peely Pix sticker pack container opened automatically when earning Pix Chips / Temporal Archimedea rewards from Kaya Velasco in Höllvania.", wikiUrl: "https://www.warframe.com/en/patch-notes/pc/38-5-0", wikiRevision: "update:38.5.0", locator: "Update 38.5#Temporal_Archimedea" },
    "items:/Lotus/Types/Items/MiscItems/1999FreeStickersPack": { status: "auto-granted", label: "Activity Sticker Container", reason: "Internal starter Peely Pix sticker pack container granted automatically when unlocking Kaya Velasco's Temporal Archimedea in Höllvania.", wikiUrl: "https://www.warframe.com/en/patch-notes/pc/38-5-0", wikiRevision: "update:38.5.0", locator: "Update 38.5#Temporal_Archimedea" },
    // Entitlements & Seasonal / Historical Event items
    "items:/Lotus/Types/Items/Emotes/GeminiEmote": { status: "entitlement", label: "Bundle Entitlement", reason: "Automatically granted alongside any Gemini Series Skin purchase (275 Platinum) or Gemini Collection in the in-game Market.", wikiUrl: "https://wiki.warframe.com/w/Gemini_Skins?oldid=2830189", wikiRevision: "revid:2830189", locator: "Gemini Skins#Acquisition" },
    "items:/Lotus/Types/Items/PhotoBooth/CinematicTiles/YareliPrimeEndPose": { status: "entitlement", label: "Prime Access Exclusive", reason: "Exclusive Captura scene bundled with Yareli Prime Access / Prime Accessories (marked untradable in Hotfix 40.0.2).", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRevision: "revid:2836881", locator: "Captura#Patch_History[Hotfix 40.0.2]", changedIn: "Hotfix 40.0.2", tradableNote: "Untradable Prime Accessories item." },
    "items:/Lotus/Types/Game/ShipScenes/ChineseNewYearScene": { status: "event-or-promo", label: "Seasonal Holiday Cosmetic", reason: "Seasonal Lunar Renewal Orbiter interior decoration sold in the Market during annual Lunar Renewal celebrations.", wikiUrl: "https://wiki.warframe.com/w/Lunar_Renewal?oldid=2825909", wikiRevision: "revid:2825909", locator: "Lunar Renewal#Overview", originalRoute: "Lunar Renewal Market seasonal listing" },
    "items:/Lotus/Types/Items/ShipLayerCNY": { status: "event-or-promo", label: "Seasonal Holiday Cosmetic", reason: "Seasonal Lunar Renewal Orbiter interior decoration layer sold in the Market during annual Lunar Renewal celebrations.", wikiUrl: "https://wiki.warframe.com/w/Lunar_Renewal?oldid=2825909", wikiRevision: "revid:2825909", locator: "Lunar Renewal#Overview", originalRoute: "Lunar Renewal Market seasonal listing" },
    "items:/Lotus/Types/Game/ShipScenes/ChristmasScene": { status: "event-or-promo", label: "Seasonal Holiday Cosmetic", reason: "Seasonal winter Festive Interior Decorations sold in the Market for 1 Credit during Tennobaum / winter holidays.", wikiUrl: "https://wiki.warframe.com/w/Orbiter?oldid=2832503", wikiRevision: "revid:2832503", locator: "Orbiter#Appearance", originalRoute: "Winter Holiday Market 1-Credit listing" },
    "items:/Lotus/Types/Items/ShipChristmasifier": { status: "event-or-promo", label: "Seasonal Holiday Cosmetic", reason: "Seasonal winter Festive Interior Decorations toggle sold in the Market for 1 Credit during Tennobaum / winter holidays.", wikiUrl: "https://wiki.warframe.com/w/Orbiter?oldid=2832503", wikiRevision: "revid:2832503", locator: "Orbiter#Appearance", originalRoute: "Winter Holiday Market 1-Credit listing" },
    "items:/Lotus/Types/Items/ShipDecos/EmberVermillionBobbleHead": { status: "event-or-promo", label: "Historical Nightwave Reward", reason: "Awarded at Rank 2 (20,000 Standing) during Nightwave: Nora's Mix Volume 5; eligible for future Nightwave or Baro Ki'Teer rotations.", wikiUrl: "https://wiki.warframe.com/w/Nightwave/Nora's_Mix_Volume_5?oldid=2815350", wikiRevision: "revid:2815350", locator: "Nightwave/Nora's Mix Volume 5#Rank_2", originalRoute: "Nightwave: Nora's Mix Vol. 5 Rank 2" },
    "items:/Lotus/Types/Items/ShipDecos/FrostHarkaBobbleHead": { status: "event-or-promo", label: "Historical Nightwave Reward", reason: "Awarded at Rank 10 (100,000 Standing) during Nightwave: Nora's Mix Volume 5; eligible for future Nightwave or Baro Ki'Teer rotations.", wikiUrl: "https://wiki.warframe.com/w/Nightwave/Nora's_Mix_Volume_5?oldid=2815350", wikiRevision: "revid:2815350", locator: "Nightwave/Nora's Mix Volume 5#Rank_10", originalRoute: "Nightwave: Nora's Mix Vol. 5 Rank 10" },
    "items:/Lotus/Types/Items/MiscItems/NoraIntermissionSixteenCreds": { status: "event-or-promo", label: "Historical Nightwave Currency", reason: "Series-specific Cred earned from rank tiers during Nightwave: Amir's Shockwave; unspent Creds from concluded series remain in inventory for Credit sale.", wikiUrl: "https://wiki.warframe.com/w/Nightwave/Amir's_Shockwave?oldid=2827166", wikiRevision: "revid:2827166", locator: "Nightwave/Amir's Shockwave#Ranking_Rewards", originalRoute: "Nightwave: Amir's Shockwave rank rewards" },
    "items:/Lotus/Types/StoreItems/Consumables/Restoratives/RazorbackCipherBlueprint": { status: "event-or-promo", label: "Recurring Event Inbox Blueprint", reason: "Reusable blueprint delivered automatically via Lotus Inbox message whenever a Razorback Armada Invasion reaches 100% construction.", wikiUrl: "https://wiki.warframe.com/w/Razorback_Cipher?oldid=2726235", wikiRevision: "revid:2726235", locator: "Razorback Cipher#Acquisition", originalRoute: "Lotus Inbox during Razorback Armada" },
};

export function getCurated338DispositionOverride(itemId: string): Curated338DispositionSpec | null {
    const exact = EXACT_338_DISPOSITIONS[itemId];
    if (exact) return exact;

    const wrap = WRAPPER_REDIRECT_BY_ID[itemId];
    if (wrap) {
        const [redirectTargetId, reason, wikiUrl, wikiRevision, locator] = wrap;
        return {
            status: "wrapper-redirect",
            label: "Reward Bundle Wrapper",
            reason,
            wikiUrl,
            wikiRevision,
            locator,
            redirectTargetId,
        };
    }

    // 15 KIM Protoframe Date Captura Scenes (Lyon, Marie Leroux, Roathe)
    if (/\/PhotoboothTileDate(Lyon|Marie|Roathe)/.test(itemId)) {
        const partner = itemId.includes("DateLyon") ? "Lyon" : itemId.includes("DateMarie") ? "Marie Leroux" : "Roathe";
        return {
            status: "auto-granted",
            label: "KIM Relationship Unlock",
            reason: `Unlocked automatically upon reaching the Kinemantik Instant Messenger (KIM) date milestone with ${partner} in La Cathédrale.`,
            wikiUrl: "https://wiki.warframe.com/w/Kinemantik_Instant_Messenger?oldid=2827213",
            wikiRevision: "revid:2827213",
            locator: `Kinemantik Instant Messenger#Date_Scene_Checklist[${partner}]`,
            tradableNote: "Untradable personal relationship milestone scene.",
        };
    }

    // Retired Operation: Sling-Stone Corruptors
    if (/(?:Alpha|Beta|Stable)Corruptor/.test(itemId)) {
        return {
            status: "retired",
            label: "Retired Event Item",
            reason: "Permanently retired Fomorian sabotage item from Operation: Sling-Stone (Update 9.3, July 2013).",
            wikiUrl: "https://wiki.warframe.com/w/Operation_Sling-Stone?oldid=2760540",
            wikiRevision: "revid:2760540",
            locator: "Operation Sling-Stone#Overview",
            originalRoute: "Infested drops during Operation: Sling-Stone (July 26–29, 2013)",
            changedIn: "Update 9.4 (2013)",
        };
    }

    // Retired Vay Hek Frequency Triangulator
    if (itemId === "items:/Lotus/Types/Keys/VeyHekKey") {
        return {
            status: "retired",
            label: "Permanently Retired Key",
            reason: "Permanently retired Councilor Vay Hek boss key; Update 15.13 (2015-02-05) opened Oro (Earth) to Mastery Rank 5+ Tenno without requiring a key.",
            wikiUrl: "https://wiki.warframe.com/w/Vay_Hek_Frequency_Triangulator?oldid=2224966",
            wikiRevision: "revid:2224966",
            locator: "Vay Hek Frequency Triangulator#Acquisition",
            originalRoute: "Crafted from Ceres Prosecutor Beacon drops (Update 13.0–15.12)",
            changedIn: "Update 15.13 (2015-02-05)",
        };
    }

    // Retired Rare Resource Market Blueprints
    if (/\/(ControlModule|Gallium|Morphics)ResourceBlueprint$/.test(itemId)) {
        const resName = itemId.includes("ControlModule") ? "Control Module" : itemId.includes("Gallium") ? "Gallium" : "Morphics";
        const urlMap: Record<string, [string, string]> = {
            "Control Module": ["https://wiki.warframe.com/w/Control_Module?oldid=2816372", "revid:2816372"],
            Gallium: ["https://wiki.warframe.com/w/Gallium?oldid=2824457", "revid:2824457"],
            Morphics: ["https://wiki.warframe.com/w/Morphics?oldid=2786507", "revid:2786507"],
        };
        const [wikiUrl, wikiRevision] = urlMap[resName]!;
        return {
            status: "retired",
            label: "Retired Market Blueprint",
            reason: `Retired rare-resource conversion blueprint excluded from the current Market (excludeFromMarket: true); ${resName} is farmed directly from planetary missions and containers.`,
            wikiUrl,
            wikiRevision,
            locator: `${resName}#Drop_Locations`,
            originalRoute: "Legacy Platinum Market rare-resource blueprint",
        };
    }

    // Retired Update 1–10 Single-Use Ammo Boxes & Small Restores
    if (/\/Restoratives\/(SelfHealSmall|SelfShieldHeal|TeamHeal|SelfPistolAmmo|SelfRifleAmmo|SelfShotgunAmmo|SelfSniperAmmo)$/.test(itemId)) {
        return {
            status: "retired",
            label: "Permanently Retired Gear",
            reason: "Legacy Update 1–9 single-use Market/Login Gear consumable retired in Update 10.0 when replaced by reusable Clan and Syndicate Squad Restore blueprints.",
            wikiUrl: "https://wiki.warframe.com/w/Squad_Health_Restore?oldid=2792338",
            wikiRevision: "revid:2792338",
            locator: "Squad Health Restore#Notes",
            originalRoute: "Market Credits & Daily Login Rewards prior to Update 10.0",
            changedIn: "Update 10.0",
        };
    }

    // Unused internal upgrade/plant export records (confirmed non-playable records are handled first by getNonPlayableRecordInfo)
    if (
        /(?:LibraryScannerUpgrade|SolarisMiningToolUpgrade|IresPlantItem|OroFungusAPlantItem|OroPorcelainBushAPlantItem)$/.test(
            itemId,
        )
    ) {
        return {
            status: "unreleased",
            label: "Unobtainable Export Record",
            reason: "Internal game-export item record with zero verified active drop tables, vendor offerings, quest grants, or Market listings in the current PC build.",
            wikiUrl: "https://wiki.warframe.com/w/Module:Resources/data?oldid=2836811",
            wikiRevision: "revid:2836811",
            locator: `Module:Resources/data#${itemId.split("/").pop()}`,
        };
    }

    return null;
}
