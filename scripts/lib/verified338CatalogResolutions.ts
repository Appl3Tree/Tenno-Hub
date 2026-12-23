import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { SOURCE_INDEX } from "../../src/catalog/sources/sourceCatalog";
import { PR } from "../../src/domain/ids/prereqIds";
import { CORE_RESOURCE_IDS } from "./boundedAcquisitionCertifications";
import { MACHETE, MACHETE_BLUEPRINT } from "./reconcilePlatinumMarket";
import type { ItemAcquisitionDispositionStatus } from "../../src/domain/items/itemAcquisitionDispositions";
import {
    AcquisitionRouteSchema,
    type AcquisitionRoute,
    type CraftingPrerequisite,
    type SourceEvidence,
} from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");
const CORROBORATED_RETRIEVED_AT = "2026-12-22T23:44:47.286Z";

const BANNED_URL_RE = /(?:github\.com\/Appl3Tree\/Tenno-Hub|github\.com\/WFCD\/|warplantool\.com)/i;
const ROOT_HOMEPAGE_RE = /^https?:\/\/(?:wiki\.warframe\.com|warframe\.fandom\.com|www\.warframe\.com)\/?(?:w\/(?:Main_Page|WARFRAME_Wiki)|wiki\/(?:Main_Page|WARFRAME_Wiki))?$/i;

export type CachedSourceCheckLite = {
    provider: "de_official" | "warframe_wiki" | "fandom_wiki";
    status: string;
    url: string;
    finalUrl: string;
    permanentUrl: string | null;
    sourceRevision: string;
    retrievedAtUtc: string;
    locator: string;
};

export type CachedEntryLite = {
    canonicalId: string;
    displayName: string;
    scopeDecision: string;
    inherentRationale?: string;
    redirectTargetId?: string;
    redirectExplanation?: string;
};

type CachedOpportunityLite = {
    opportunityId: string;
    entryId: string;
    rewardLabel: string;
    sourceId: string;
    sourceLabel?: string;
    dataset?: string;
    availability: string;
    quantityMin: number | null;
    quantityMax: number | null;
    chance: number | null;
    triggerChance?: number | null;
    context?: {
        section?: string;
        rotation?: string | null;
        stage?: string | null;
        gameMode?: string | null;
        refinement?: "intact" | "exceptional" | "flawless" | "radiant" | null;
        isEvent?: boolean;
    };
    costs: Array<{ kind: string; currencyOrItemId: string | null; rawLabel: string; amount: number | null; consumed?: boolean }>;
    prerequisites: Array<{ kind: string; targetId: string; minimum: number; consumed: boolean }>;
    evidenceRefsByField: {
        sourceAndContext?: Array<{ provider: string; url: string; revision: string; retrievedAtUtc: string; locator: string }>;
    };
};

type CachedBundle = {
    entriesById: Map<string, CachedEntryLite>;
    checksByEntry: Map<string, Partial<Record<CachedSourceCheckLite["provider"], CachedSourceCheckLite>>>;
    opportunitiesByEntry: Map<string, CachedOpportunityLite[]>;
    remaining338Ids: Set<string>;
    vaultedRelics: Set<string>;
    baroRelics: Set<string>;
    protectedCertIds: Set<string>;
    exportMarketPriceByPath: Map<string, { price: number; file: string }>;
};

let cachedBundle: CachedBundle | null = null;

function readJsonGzIfExists<T>(relPath: string): T | null {
    const abs = path.join(REPO_ROOT, relPath);
    if (!fs.existsSync(abs)) return null;
    const raw = abs.endsWith(".gz") ? gunzipSync(fs.readFileSync(abs)).toString("utf8") : fs.readFileSync(abs, "utf8");
    return JSON.parse(raw) as T;
}

export function loadVerificationLedgersCached(): CachedBundle {
    if (cachedBundle) return cachedBundle;
    const entriesById = new Map<string, CachedEntryLite>();
    const entriesRaw = readJsonGzIfExists<{ entries?: CachedEntryLite[] }>("scripts/data/acquisition-verification/entries.v1.json.gz");
    for (const entry of entriesRaw?.entries ?? []) {
        entriesById.set(entry.canonicalId, entry);
    }

    const checksByEntry = new Map<string, Partial<Record<CachedSourceCheckLite["provider"], CachedSourceCheckLite>>>();
    const checksRaw = readJsonGzIfExists<{ sourceChecks?: CachedSourceCheckLite[] & Array<{ entryId: string }> }>(
        "scripts/data/acquisition-verification/source-checks.v1.json.gz",
    );
    for (const sc of checksRaw?.sourceChecks ?? []) {
        const map = checksByEntry.get(sc.entryId) ?? {};
        map[sc.provider] = sc;
        checksByEntry.set(sc.entryId, map);
    }

    const opportunitiesByEntry = new Map<string, CachedOpportunityLite[]>();
    const oppRaw = readJsonGzIfExists<{ opportunities?: CachedOpportunityLite[] }>(
        "scripts/data/acquisition-verification/opportunities.v1.json.gz",
    );
    for (const opp of oppRaw?.opportunities ?? []) {
        const list = opportunitiesByEntry.get(opp.entryId) ?? [];
        list.push(opp);
        opportunitiesByEntry.set(opp.entryId, list);
    }

    const remRaw =
        readJsonGzIfExists<{ entries?: Array<{ itemId: string }> }>(
            "scripts/data/acquisition-overhaul/baseline-338-reopened-ids.v1.json",
        ) ??
        readJsonGzIfExists<{ entries?: Array<{ itemId: string }> }>(
            "scripts/data/acquisition-overhaul/remaining-item-dispositions.v1.json",
        );
    const remaining338Ids = new Set((remRaw?.entries ?? []).map((e) => e.itemId));

    const relicVaultRaw = readJsonGzIfExists<{ vaulted?: string[]; baro?: string[] }>(
        "src/data/_generated/relic-vault-status.v1.auto.json",
    );
    const vaultedRelics = new Set((relicVaultRaw?.vaulted ?? []).map((k) => k.trim().toLowerCase()));
    const baroRelics = new Set((relicVaultRaw?.baro ?? []).map((k) => k.trim().toLowerCase()));

    const certsRaw = readJsonGzIfExists<{ items?: Array<{ itemId: string; scope?: string }> }>(
        "scripts/data/acquisition-overhaul/item-certifications.v1.json",
    );
    const protectedCertIds = new Set<string>(
        (certsRaw?.items ?? [])
            .filter((item) => item.scope === "relic-opening" || item.scope === "bounded-core-resource")
            .map((item) => item.itemId),
    );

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

    cachedBundle = {
        entriesById,
        checksByEntry,
        opportunitiesByEntry,
        remaining338Ids,
        vaultedRelics,
        baroRelics,
        protectedCertIds,
        exportMarketPriceByPath,
    };
    return cachedBundle;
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

export function buildCorpusEvidenceForItem(
    itemId: string,
    fallbackWiki: { url: string; revision: string; title: string; locator: string },
    field: string,
    extra: readonly SourceEvidence[] = [],
): SourceEvidence[] {
    const { checksByEntry } = loadVerificationLedgersCached();
    const checks = checksByEntry.get(itemId);
    const out: SourceEvidence[] = [];

    const ww = checks?.warframe_wiki;
    const wwUrl = ww?.permanentUrl && ww.permanentUrl.includes("oldid=") ? ww.permanentUrl : null;
    if (ww && isCleanEvidenceUrl(wwUrl)) {
        out.push({
            source: "warframe-wiki",
            dataset: `Warframe Wiki: ${fallbackWiki.title}`,
            field,
            sourceUrl: wwUrl,
            sourceRevision: ww.sourceRevision || fallbackWiki.revision,
            retrievedAt: ww.retrievedAtUtc || CORROBORATED_RETRIEVED_AT,
            locator: ww.locator || fallbackWiki.locator,
            authorityLabel: "Warframe Wiki",
            confidence: "verified",
        });
    } else {
        out.push(makePinnedWikiEvidence(fallbackWiki.url, fallbackWiki.revision, fallbackWiki.title, fallbackWiki.locator, field));
    }

    const fw = checks?.fandom_wiki;
    const fwUrl = fw?.permanentUrl && fw.permanentUrl.includes("oldid=") ? fw.permanentUrl : null;
    if (fw && isCleanEvidenceUrl(fwUrl)) {
        out.push({
            source: "fandom-wiki",
            dataset: `Warframe Fandom Wiki: ${fallbackWiki.title}`,
            field,
            sourceUrl: fwUrl,
            sourceRevision: fw.sourceRevision,
            retrievedAt: fw.retrievedAtUtc || CORROBORATED_RETRIEVED_AT,
            locator: fw.locator || fallbackWiki.locator,
            authorityLabel: "Fandom archive",
            confidence: "verified",
        });
    }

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
    const { exportMarketPriceByPath, entriesById } = loadVerificationLedgersCached();
    const candidates = new Map<string, { price: number; origin: "wfcd" | "public-export"; originLabel: string; name?: string }>();
    for (const [itemPath, info] of exportMarketPriceByPath.entries()) {
        const catRec = collector.catalogById[`items:${itemPath}`] as { displayName?: string | null } | undefined;
        const ledgerRec = entriesById.get(`items:${itemPath}`);
        const nameStr = catRec?.displayName ?? ledgerRec?.displayName ?? "";
        if (/\bPrime\b/i.test(nameStr) || /\/Prime/i.test(itemPath)) continue;
        if (/TennoGen|Steam/i.test(itemPath)) continue;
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

const VENDOR_OPP_SOURCE_MAP: Readonly<Record<string, {
    sourceId: string;
    sourceKind: AcquisitionRoute["sourceKind"];
    locationLabel: string;
    standingCurrency?: string;
    isEvent?: boolean;
    historicalOperation?: boolean;
    window?: string;
    prereqs?: CraftingPrerequisite[];
}>> = {
    "vendor:fornax-alliance-helamek": { sourceId: "data:vendor/syndicate/fornax-alliance", sourceKind: "vendor", locationLabel: "Helamek, Elder Rustgarden (Fornax)", standingCurrency: "currency:standing/fornax-alliance", prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    "vendor:fornax-alliance-takkatamma": { sourceId: "data:vendor/tau/takkatamma", sourceKind: "vendor", locationLabel: "Takkatamma, Lastbloom Lounge (Fornax)", standingCurrency: "currency:standing/fornax-alliance", prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    "vendor:fornax-alliance-vyathan": { sourceId: "data:vendor/tau/vyathan", sourceKind: "vendor", locationLabel: "Vyathan, Manifold 90-BF (Fornax)", standingCurrency: "currency:standing/fornax-alliance", prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    "vendor:cleaving-glaive-chief-neressh": { sourceId: "data:vendor/tau/chief-neressh", sourceKind: "vendor", locationLabel: "Chief Neressh, World-Seeder Oasis (Perita)", standingCurrency: "currency:standing/cleaving-glaive", prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    "vendor:chief-neressh": { sourceId: "data:vendor/tau/chief-neressh", sourceKind: "vendor", locationLabel: "Chief Neressh, World-Seeder Oasis (Perita)", standingCurrency: "currency:standing/cleaving-glaive", prereqs: [{ kind: "quest", id: PR.TAU_QUEST }] },
    "vendor:nightwave": { sourceId: "data:nightwave/cred-offerings", sourceKind: "nightwave", locationLabel: "Nightwave Cred Offerings", window: "Rotating Nightwave Cred Offerings", prereqs: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }] },
    "vendor:roathe": { sourceId: "data:vendor/roathe/la-cathedrale", sourceKind: "vendor", locationLabel: "Roathe, La Cathédrale", prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    "vendor:exchange-scuttler-husks": { sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone / Duviri", prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    "vendor:enigma-archives": { sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone / Duviri", prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    "vendor:kullervo-s-archive": { sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone / Duviri", prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    "data:vendor/relay/baro-kiteer": { sourceId: "data:baro/void-trader", sourceKind: "vendor", locationLabel: "Baro Ki'Teer, Tenno Relay", window: "Rotating biweekly Void Trader stock", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "data:baro/void-trader": { sourceId: "data:baro/void-trader", sourceKind: "vendor", locationLabel: "Baro Ki'Teer, Tenno Relay", window: "Rotating biweekly Void Trader stock", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "vendor:operational-supply": { sourceId: "data:vendor/syndicate/operational-supply", sourceKind: "vendor", locationLabel: "Nakak, Cetus (Operational Supply)", standingCurrency: "currency:standing/operational-supply", isEvent: true, window: "Operation: Plague Star", prereqs: [{ kind: "other", id: PR.HUB_CETUS }] },
    "data:vendor/syndicate/operational-supply": { sourceId: "data:vendor/syndicate/operational-supply", sourceKind: "vendor", locationLabel: "Nakak, Cetus (Operational Supply)", standingCurrency: "currency:standing/operational-supply", isEvent: true, window: "Operation: Plague Star", prereqs: [{ kind: "other", id: PR.HUB_CETUS }] },
    "vendor:the-holdfasts-archimedean-yonta": { sourceId: "data:vendor/zariman/yonta", sourceKind: "vendor", locationLabel: "Archimedean Yonta, Chrysalith", standingCurrency: "currency:standing/the-holdfasts", prereqs: [{ kind: "quest", id: PR.ANGELS_ZARIMAN }] },
    "vendor:archimedean-yonta": { sourceId: "data:vendor/zariman/yonta", sourceKind: "vendor", locationLabel: "Archimedean Yonta, Chrysalith", standingCurrency: "currency:standing/the-holdfasts", prereqs: [{ kind: "quest", id: PR.ANGELS_ZARIMAN }] },
    "vendor:archimedean-supplies": { sourceId: "data:vendor/zariman/yonta", sourceKind: "vendor", locationLabel: "Archimedean Yonta, Chrysalith", standingCurrency: "currency:standing/the-holdfasts", prereqs: [{ kind: "quest", id: PR.ANGELS_ZARIMAN }] },
    "vendor:hombask": { sourceId: "data:vendor/syndicate/the-holdfasts", sourceKind: "vendor", locationLabel: "Hombask, Chrysalith", standingCurrency: "currency:standing/the-holdfasts", prereqs: [{ kind: "quest", id: PR.ANGELS_ZARIMAN }] },
    "vendor:cavalero": { sourceId: "data:vendor/syndicate/the-holdfasts", sourceKind: "vendor", locationLabel: "Cavalero, Chrysalith", standingCurrency: "currency:standing/the-holdfasts", prereqs: [{ kind: "quest", id: PR.ANGELS_ZARIMAN }] },
    "vendor:the-holdfasts-cavalero": { sourceId: "data:vendor/syndicate/the-holdfasts", sourceKind: "vendor", locationLabel: "Cavalero, Chrysalith", standingCurrency: "currency:standing/the-holdfasts", prereqs: [{ kind: "quest", id: PR.ANGELS_ZARIMAN }] },
    "vendor:nights-of-naberus": { sourceId: "data:vendor/deimos/daughter", sourceKind: "vendor", locationLabel: "Daughter, Necralisk", isEvent: true, window: "Nights of Naberus seasonal event", prereqs: [{ kind: "other", id: PR.HUB_NECRALISK }] },
    "vendor:varzia": { sourceId: "data:vendor/relay/varzia", sourceKind: "vendor", locationLabel: "Varzia, Maroo's Bazaar (Mars)", window: "Prime Resurgence" },
    "data:vendor/relay/varzia": { sourceId: "data:vendor/relay/varzia", sourceKind: "vendor", locationLabel: "Varzia, Maroo's Bazaar (Mars)", window: "Prime Resurgence" },
    "vendor:belly-of-the-beast": { sourceId: "data:events/belly-of-the-beast", sourceKind: "event", locationLabel: "Ordis, Larunda Relay / Drifter's Camp", isEvent: true, historicalOperation: true, window: "Operation: Belly of the Beast (Historical)", prereqs: [{ kind: "quest", id: PR.JADE_SHADOWS }] },
    "vendor:blood-of-perita": { sourceId: "data:vendor/roathe/la-cathedrale", sourceKind: "vendor", locationLabel: "Roathe, La Cathédrale", isEvent: true, historicalOperation: true, window: "Operation: Blood of Perita (Historical)", prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    "vendor:orphix-venom": { sourceId: "data:vendor/deimos/father", sourceKind: "vendor", locationLabel: "Father, Necralisk", isEvent: true, historicalOperation: true, window: "Operation: Orphix Venom (Historical)", prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] },
    "vendor:scarlet-spear": { sourceId: "data:events/scarlet-spear", sourceKind: "event", locationLabel: "Little Duck, Flotilla", isEvent: true, historicalOperation: true, window: "Operation: Scarlet Spear (Historical)" },
    "vendor:eight-claw": { sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone", isEvent: true, historicalOperation: true, window: "Operation: Eight Claw (Historical)", prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    "vendor:taubound": { sourceId: "data:events/taubound", sourceKind: "event", locationLabel: "Operation: Taubound", isEvent: true, historicalOperation: true, window: "Operation: Taubound (Historical)" },
    "vendor:ambulas-reborn": { sourceId: "data:vendor/relay/ergo-glast", sourceKind: "vendor", locationLabel: "Ergo Glast, Tenno Relay", isEvent: true, historicalOperation: true, window: "Operation: Ambulas Reborn (Historical)", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "vendor:dog-days": { sourceId: "data:vendor/cetus/nakak/dog-days", sourceKind: "vendor", locationLabel: "Nakak, Cetus", isEvent: true, window: "Dog Days summer event", prereqs: [{ kind: "other", id: PR.HUB_CETUS }] },
    "vendor:the-hex-flare-varleon": { sourceId: "data:vendor/hollvania/flare", sourceKind: "vendor", locationLabel: "Flare Varleon, Höllvania Central Mall", standingCurrency: "currency:standing/the-hex", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:flare": { sourceId: "data:vendor/hollvania/flare", sourceKind: "vendor", locationLabel: "Flare Varleon, Höllvania Central Mall", standingCurrency: "currency:standing/the-hex", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:the-hex-velimir-volkov-ii": { sourceId: "data:vendor/hollvania/the-hex", sourceKind: "vendor", locationLabel: "Velimir Volkov II, Höllvania Central Mall", standingCurrency: "currency:standing/the-hex", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:velimir": { sourceId: "data:vendor/hollvania/the-hex", sourceKind: "vendor", locationLabel: "Velimir Volkov II, Höllvania Central Mall", standingCurrency: "currency:standing/the-hex", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:minerva": { sourceId: "data:vendor/hollvania/the-hex", sourceKind: "vendor", locationLabel: "Minerva Hendricks, Höllvania Central Mall", standingCurrency: "currency:standing/the-hex", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:quincy": { sourceId: "data:vendor/syndicate/the-hex", sourceKind: "vendor", locationLabel: "Quincy Isaacs, Höllvania Central Mall", standingCurrency: "currency:standing/the-hex", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:aoi": { sourceId: "data:vendor/syndicate/the-hex", sourceKind: "vendor", locationLabel: "Aoi Morohoshi, Höllvania Central Mall", standingCurrency: "currency:standing/the-hex", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:the-hex-aoi-morohoshi": { sourceId: "data:vendor/syndicate/the-hex", sourceKind: "vendor", locationLabel: "Aoi Morohoshi, Höllvania Central Mall", standingCurrency: "currency:standing/the-hex", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:eleanor": { sourceId: "data:vendor/syndicate/the-hex", sourceKind: "vendor", locationLabel: "Eleanor Nightingale, Höllvania Central Mall", standingCurrency: "currency:standing/the-hex", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:amir": { sourceId: "data:vendor/syndicate/the-hex", sourceKind: "vendor", locationLabel: "Amir Beckett, Höllvania Central Mall", standingCurrency: "currency:standing/the-hex", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:kaya": { sourceId: "data:vendor/hollvania/peely-pak", sourceKind: "vendor", locationLabel: "Kaya Velasco, Höllvania Central Mall", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:the-hex-kaya-velasco": { sourceId: "data:vendor/hollvania/peely-pak", sourceKind: "vendor", locationLabel: "Kaya Velasco, Höllvania Central Mall", prereqs: [{ kind: "quest", id: PR.THE_HEX }] },
    "vendor:star-days": { sourceId: "data:vendor/fortuna/ticker", sourceKind: "vendor", locationLabel: "Ticker, Fortuna", isEvent: true, window: "Star Days seasonal event", prereqs: [{ kind: "other", id: PR.HUB_FORTUNA }] },
    "vendor:arbitration-honors": { sourceId: "data:vendor/arbitrations/galatea", sourceKind: "vendor", locationLabel: "Arbitration Honors, Tenno Relay", prereqs: [{ kind: "other", id: PR.ACTIVITY_ARBITRATIONS }] },
    "vendor:the-steel-path-honors": { sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Steel Path Honors)", prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] },
    "vendor:koumei-s-shrine": { sourceId: "data:vendor/cetus/koumei-shrine", sourceKind: "vendor", locationLabel: "Koumei's Shrine, Cetus", prereqs: [{ kind: "quest", id: PR.SAYA_VIGIL }] },
    "vendor:atramentum": { sourceId: "data:vendor/relay/aspirant-zorba", sourceKind: "vendor", locationLabel: "Aspirant Zorba, Tenno Relay", prereqs: [{ kind: "quest", id: PR.CHAINS_HARROW }] },
    "vendor:research-dante": { sourceId: "data:vendor/sanctum/loid", sourceKind: "vendor", locationLabel: "Loid, Sanctum Anatomica", prereqs: [{ kind: "quest", id: PR.WHISPERS_WALL }] },
    "vendor:release-vestigial-motes": { sourceId: "data:vendor/earth/ordis/vestigial-motes", sourceKind: "vendor", locationLabel: "Ordis, Drifter's Camp", prereqs: [{ kind: "quest", id: PR.JADE_SHADOWS }] },
    "vendor:ergo-glast-merchandise": { sourceId: "data:vendor/relay/ergo-glast", sourceKind: "vendor", locationLabel: "Ergo Glast, Tenno Relay", standingCurrency: "currency:standing/the-perrin-sequence", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "vendor:son": { sourceId: "data:vendor/deimos/son", sourceKind: "vendor", locationLabel: "Son, Necralisk", standingCurrency: "currency:standing/entrati", prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] },
    "vendor:entrati-son": { sourceId: "data:vendor/deimos/son", sourceKind: "vendor", locationLabel: "Son, Necralisk", standingCurrency: "currency:standing/entrati", prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] },
    "vendor:daughter": { sourceId: "data:vendor/deimos/daughter", sourceKind: "vendor", locationLabel: "Daughter, Necralisk", standingCurrency: "currency:standing/entrati", prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] },
    "vendor:entrati-daughter": { sourceId: "data:vendor/deimos/daughter", sourceKind: "vendor", locationLabel: "Daughter, Necralisk", standingCurrency: "currency:standing/entrati", prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] },
    "vendor:father": { sourceId: "data:vendor/deimos/father", sourceKind: "vendor", locationLabel: "Father, Necralisk", standingCurrency: "currency:standing/entrati", prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] },
    "vendor:entrati-father": { sourceId: "data:vendor/deimos/father", sourceKind: "vendor", locationLabel: "Father, Necralisk", standingCurrency: "currency:standing/entrati", prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] },
    "vendor:grandmother": { sourceId: "data:vendor/deimos/grandmother", sourceKind: "vendor", locationLabel: "Grandmother, Necralisk", standingCurrency: "currency:standing/entrati", prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] },
    "vendor:entrati-grandmother": { sourceId: "data:vendor/deimos/grandmother", sourceKind: "vendor", locationLabel: "Grandmother, Necralisk", standingCurrency: "currency:standing/entrati", prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] },
    "vendor:the-business": { sourceId: "data:vendor/fortuna/business", sourceKind: "vendor", locationLabel: "The Business, Fortuna", standingCurrency: "currency:standing/solaris-united", prereqs: [{ kind: "other", id: PR.HUB_FORTUNA }] },
    "vendor:solaris-united-the-business": { sourceId: "data:vendor/fortuna/business", sourceKind: "vendor", locationLabel: "The Business, Fortuna", standingCurrency: "currency:standing/solaris-united", prereqs: [{ kind: "other", id: PR.HUB_FORTUNA }] },
    "vendor:smokefinger": { sourceId: "data:vendor/fortuna/smokefinger", sourceKind: "vendor", locationLabel: "Smokefinger, Fortuna", standingCurrency: "currency:standing/solaris-united", prereqs: [{ kind: "other", id: PR.HUB_FORTUNA }] },
    "vendor:rude-zuud": { sourceId: "data:vendor/syndicate/solaris-united", sourceKind: "vendor", locationLabel: "Rude Zuud, Fortuna", standingCurrency: "currency:standing/solaris-united", prereqs: [{ kind: "other", id: PR.HUB_FORTUNA }] },
    "vendor:legs": { sourceId: "data:vendor/syndicate/solaris-united", sourceKind: "vendor", locationLabel: "Legs, Fortuna", standingCurrency: "currency:standing/solaris-united", prereqs: [{ kind: "other", id: PR.HUB_FORTUNA }] },
    "vendor:master-teasonai": { sourceId: "data:vendor/cetus/teasonai", sourceKind: "vendor", locationLabel: "Master Teasonai, Cetus", standingCurrency: "currency:standing/ostron", prereqs: [{ kind: "other", id: PR.HUB_CETUS }] },
    "vendor:fisher-hai-luk": { sourceId: "data:vendor/cetus/hai-luk", sourceKind: "vendor", locationLabel: "Fisher Hai-Luk, Cetus", standingCurrency: "currency:standing/ostron", prereqs: [{ kind: "other", id: PR.HUB_CETUS }] },
    "vendor:old-man-suumbaat": { sourceId: "data:vendor/cetus/suumbaat", sourceKind: "vendor", locationLabel: "Old Man Suumbaat, Cetus", standingCurrency: "currency:standing/ostron", prereqs: [{ kind: "other", id: PR.HUB_CETUS }] },
    "vendor:hok": { sourceId: "data:vendor/syndicate/ostron", sourceKind: "vendor", locationLabel: "Hok, Cetus", standingCurrency: "currency:standing/ostron", prereqs: [{ kind: "other", id: PR.HUB_CETUS }] },
    "vendor:cavia-bird-3": { sourceId: "data:vendor/syndicate/cavia", sourceKind: "vendor", locationLabel: "Bird 3, Sanctum Anatomica", standingCurrency: "currency:standing/cavia", prereqs: [{ kind: "quest", id: PR.WHISPERS_WALL }] },
    "data:vendor/sanctum/cavia": { sourceId: "data:vendor/syndicate/cavia", sourceKind: "vendor", locationLabel: "Bird 3, Sanctum Anatomica", standingCurrency: "currency:standing/cavia", prereqs: [{ kind: "quest", id: PR.WHISPERS_WALL }] },
    "vendor:kahl-s-garrison": { sourceId: "data:vendor/syndicate/kahls-garrison", sourceKind: "vendor", locationLabel: "Chipper, Drifter's Camp", standingCurrency: "items:/Lotus/Types/Items/MiscItems/KahlCreds", prereqs: [{ kind: "quest", id: PR.VEILBREAKER }] },
    "data:vendor/syndicate/kahl-s-garrison": { sourceId: "data:vendor/syndicate/kahls-garrison", sourceKind: "vendor", locationLabel: "Chipper, Drifter's Camp", standingCurrency: "items:/Lotus/Types/Items/MiscItems/KahlCreds", prereqs: [{ kind: "quest", id: PR.VEILBREAKER }] },
    "data:vendor/syndicate/cephalon-simaris": { sourceId: "data:vendor/simaris", sourceKind: "vendor", locationLabel: "Cephalon Simaris, Tenno Relay", standingCurrency: "currency:standing/cephalon-simaris", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "vendor:arbiters-of-hexis": { sourceId: "data:vendor/syndicate/arbiters-of-hexis", sourceKind: "vendor", locationLabel: "Arbiters of Hexis, Tenno Relay", standingCurrency: "currency:standing/arbiters-of-hexis", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "data:vendor/syndicate/arbiters-of-hexis": { sourceId: "data:vendor/syndicate/arbiters-of-hexis", sourceKind: "vendor", locationLabel: "Arbiters of Hexis, Tenno Relay", standingCurrency: "currency:standing/arbiters-of-hexis", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "vendor:cephalon-suda": { sourceId: "data:vendor/syndicate/cephalon-suda", sourceKind: "vendor", locationLabel: "Cephalon Suda, Tenno Relay", standingCurrency: "currency:standing/cephalon-suda", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "data:vendor/syndicate/cephalon-suda": { sourceId: "data:vendor/syndicate/cephalon-suda", sourceKind: "vendor", locationLabel: "Cephalon Suda, Tenno Relay", standingCurrency: "currency:standing/cephalon-suda", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "vendor:new-loka": { sourceId: "data:vendor/syndicate/new-loka", sourceKind: "vendor", locationLabel: "New Loka, Tenno Relay", standingCurrency: "currency:standing/new-loka", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "data:vendor/syndicate/new-loka": { sourceId: "data:vendor/syndicate/new-loka", sourceKind: "vendor", locationLabel: "New Loka, Tenno Relay", standingCurrency: "currency:standing/new-loka", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "vendor:the-perrin-sequence": { sourceId: "data:vendor/syndicate/the-perrin-sequence", sourceKind: "vendor", locationLabel: "The Perrin Sequence, Tenno Relay", standingCurrency: "currency:standing/the-perrin-sequence", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "data:vendor/syndicate/the-perrin-sequence": { sourceId: "data:vendor/syndicate/the-perrin-sequence", sourceKind: "vendor", locationLabel: "The Perrin Sequence, Tenno Relay", standingCurrency: "currency:standing/the-perrin-sequence", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "vendor:red-veil": { sourceId: "data:vendor/syndicate/red-veil", sourceKind: "vendor", locationLabel: "Red Veil, Tenno Relay", standingCurrency: "currency:standing/red-veil", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "data:vendor/syndicate/red-veil": { sourceId: "data:vendor/syndicate/red-veil", sourceKind: "vendor", locationLabel: "Red Veil, Tenno Relay", standingCurrency: "currency:standing/red-veil", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "vendor:steel-meridian": { sourceId: "data:vendor/syndicate/steel-meridian", sourceKind: "vendor", locationLabel: "Steel Meridian, Tenno Relay", standingCurrency: "currency:standing/steel-meridian", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "data:vendor/syndicate/steel-meridian": { sourceId: "data:vendor/syndicate/steel-meridian", sourceKind: "vendor", locationLabel: "Steel Meridian, Tenno Relay", standingCurrency: "currency:standing/steel-meridian", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "data:vendor/syndicate/conclave": { sourceId: "data:vendor/syndicate/conclave", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Conclave)", standingCurrency: "currency:standing/conclave", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "vendor:conclave": { sourceId: "data:vendor/syndicate/conclave", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Conclave)", standingCurrency: "currency:standing/conclave", prereqs: [{ kind: "other", id: PR.HUB_RELAY }] },
    "data:vendor/syndicate/the-quills": { sourceId: "data:vendor/syndicate/the-quills", sourceKind: "vendor", locationLabel: "Quill Onkko, Cetus", standingCurrency: "currency:standing/the-quills", prereqs: [{ kind: "other", id: PR.HUB_CETUS }] },
    "data:vendor/deimos/otak": { sourceId: "data:vendor/deimos/otak", sourceKind: "vendor", locationLabel: "Otak, Necralisk", standingCurrency: "currency:standing/entrati", prereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] },
    "data:dojo/research": { sourceId: "data:dojo/research", sourceKind: "clan", locationLabel: "Tenno Lab, Clan Dojo", prereqs: [{ kind: "clan-research", id: "system_clan_dojo_access" }] },
    "data:market/credits": { sourceId: "data:market/credits", sourceKind: "market", locationLabel: "In-Game Market" },
    "data:market/platinum": { sourceId: "data:market/platinum", sourceKind: "market", locationLabel: "In-Game Market" },
    "data:node/sedna/nakki": { sourceId: "data:node/sedna/nakki", sourceKind: "mission", locationLabel: "Nakki, Sedna (Rathuum)" },
    "data:node/sedna/yam": { sourceId: "data:node/sedna/yam", sourceKind: "mission", locationLabel: "Yam, Sedna (Rathuum)" },
    "data:node/sedna/vodyanoi": { sourceId: "data:node/sedna/vodyanoi", sourceKind: "mission", locationLabel: "Vodyanoi, Sedna (Rathuum)" },
};

const RAW_COST_LABEL_TO_CURRENCY_ID: Readonly<Record<string, string>> = {
    "Mother Token": "items:/Lotus/Types/Items/Deimos/EntratiFragmentUncommonB",
    "Volatile Motes": "items:/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionEventResourceItem",
    "Marks of Valiance": "items:/Lotus/Types/Gameplay/Tau/Resources/TwelveResourceCurrencyItem",
    "Phasic Cells": "items:/Lotus/Types/Items/MiscItems/MechSurvivalEventCreds",
    "Dominus Aureus": "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemEvent",
    "Nakak Pearl": "items:/Lotus/Types/Items/MiscItems/WaterFightBucks",
    "Scuttler Husk": "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB",
    Ducats: "items:/Lotus/Types/Items/MiscItems/PrimeBucks",
    Maphica: "items:/Lotus/Types/Gameplay/Tau/Resources/CoHResourceRareItem",
    "Rania Crystal Fragment": "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal",
    "Belric Crystal Fragment": "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal",
    "Lua Thrax Plasm": "items:/Lotus/Types/Gameplay/Zariman/Resources/EclipseVoidWraithItem",
    "Beating Heartstrings": "items:/Lotus/Types/Gameplay/1999Wf/Resources/1999ResourceDefense",
    "Voidplume Pinion": "items:/Lotus/Types/Gameplay/Zariman/Resources/VoidAngelItem",
    "Training Debt-Bond": "items:/Lotus/Types/Items/Solaris/DebtTokenA",
    "Scarlet Credits": "items:/Lotus/Types/Items/Events/OperationsCredits",
    "Vitus Essence": "items:/Lotus/Types/Items/MiscItems/Elitium",
    "Steel Essence": "items:/Lotus/Types/Items/MiscItems/SteelEssence",
    Moonflesh: "items:/Lotus/Types/Gameplay/Events/RoadToTauEvent/RoadToTauEventResource",
    "Nightmare Tatters": "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherEventResource",
    "Pathos Clamp": "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem",
    "Riven Sliver": "items:/Lotus/Types/Items/MiscItems/RivenFragment",
    "River Sliver": "items:/Lotus/Types/Items/MiscItems/RivenFragment",
    Aya: "items:/Lotus/Types/Items/MiscItems/SchismKey",
    "Stock (Kahl)": "items:/Lotus/Types/Items/MiscItems/KahlCreds",
    "Fate Pearl": "items:/Lotus/Types/Items/MiscItems/ShrineFragment",
    "Live Heartcell": "items:/Lotus/Types/Items/MiscItems/CodaWeaponBucks",
    "Vessel Capillaries": "items:/Lotus/Types/Gameplay/EntratiLab/Resources/VesselCapillaries",
    "Vestigial Motes": "items:/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionResourceItem",
    "Animo Nav Beacon": "items:/Lotus/Types/Items/Events/AmbulasDataFragment",
    "Enigma Gyrum": "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriPuzzleItem",
    "Kullervo's Bane": "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriKullervoDropItem",
    "Medical Debt-Bond": "items:/Lotus/Types/Items/Solaris/DebtTokenC",
    "Shelter Debt-Bond": "items:/Lotus/Types/Items/Solaris/DebtTokenB",
    "Advances Debt-Bond": "items:/Lotus/Types/Items/Solaris/DebtTokenD",
    "Familial Debt-Bond": "items:/Lotus/Types/Items/Solaris/DebtTokenE",
    "Familial Debt Bond": "items:/Lotus/Types/Items/Solaris/DebtTokenE",
    "Pix Chip": "items:/Lotus/Types/Items/MiscItems/1999ConquestBucks",
    "Corrupted Holokey": "items:/Lotus/Types/Items/MiscItems/GranumBucks",
    Ignia: "items:/Lotus/Types/Gameplay/Tau/Resources/CoHResourceCommonItem",
    "Belric Crystal Fagment": "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal",
    "Stormer Horrasque Tag": "items:/Lotus/Types/Items/Solaris/AnimalTagHorrasqueRare",
    "Infested Palpators": "items:/Lotus/Types/Items/MiscItems/JuggernautPartB",
    "Nano Spore": "items:/Lotus/Types/Items/MiscItems/Nanospores",
    "Nano Spores": "items:/Lotus/Types/Items/MiscItems/Nanospores",
    "Grandmother Token": "items:/Lotus/Types/Items/Deimos/EntratiFragmentRareA",
    "Father Token": "items:/Lotus/Types/Items/Deimos/EntratiFragmentUncommonA",
    "Daughter Token": "items:/Lotus/Types/Items/Deimos/EntratiFragmentCommonC",
    "Otak Token": "items:/Lotus/Types/Items/Deimos/EntratiFragmentCommonA",
    "Son Token": "items:/Lotus/Types/Items/Deimos/EntratiFragmentCommonB",
    "Regal Aya": "currency:regal-aya",
    "Nightwave Cred": "currency:nightwave-cred",
    Credits: "currency:credits",
    Platinum: "currency:platinum",
};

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
    // Grounded Foundry recipe blueprints (Steel Path Honors, Naberus, Nightcap, Clan/Quest keys)
    { itemId: "items:/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinArmsBlueprint", sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Steel Path Honors)", wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660", wikiRev: "revid:2832660", wikiTitle: "The Steel Path", locator: "The Steel Path#Steel_Essence_Offerings", field: "Bishamo Pauldrons Blueprint sold by Teshin for 15 Steel Essence", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 15 }], prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] },
    { itemId: "items:/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinBodyBlueprint", sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Steel Path Honors)", wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660", wikiRev: "revid:2832660", wikiTitle: "The Steel Path", locator: "The Steel Path#Steel_Essence_Offerings", field: "Bishamo Cuirass Blueprint sold by Teshin for 25 Steel Essence", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 25 }], prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] },
    { itemId: "items:/Lotus/Types/Recipes/OperatorArmour/HardMode/OperatorTeshinLegsBlueprint", sourceId: "data:vendor/steel-path/teshin", sourceKind: "vendor", locationLabel: "Teshin, Tenno Relay (Steel Path Honors)", wikiUrl: "https://wiki.warframe.com/w/The_Steel_Path?oldid=2832660", wikiRev: "revid:2832660", wikiTitle: "The Steel Path", locator: "The Steel Path#Steel_Essence_Offerings", field: "Bishamo Greaves Blueprint sold by Teshin for 20 Steel Essence", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SteelEssence", amount: 20 }], prereqs: [{ kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH }] },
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
    { itemId: "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileArena", sourceId: "data:vendor/deimos/daughter", sourceKind: "vendor", locationLabel: "Daughter, Necralisk (Nights of Naberus)", wikiUrl: "https://wiki.warframe.com/w/Nights_of_Naberus?oldid=2825874", wikiRev: "revid:2825874", wikiTitle: "Nights of Naberus", locator: "Nights of Naberus#Offerings[The Ballroom Simulacrum]", field: "Recurring seasonal offering from Daughter for 25 Mother Tokens", costs: [{ currencyId: "items:/Lotus/Types/Items/Deimos/EntratiFragmentUncommonB", amount: 25 }], prereqs: [{ kind: "other", id: PR.HUB_NECRALISK }], isEvent: true, window: "Nights of Naberus seasonal event", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileDevilTowerUrielArena", sourceId: "data:vendor/roathe/la-cathedrale", sourceKind: "vendor", locationLabel: "Roathe, La Cathédrale", wikiUrl: "https://wiki.warframe.com/w/Maphica?oldid=2824943", wikiRev: "revid:2824943", wikiTitle: "Maphica", locator: "Maphica#Roathe_Offerings[Roathe's Oblivion Arena]", field: "Sold by Roathe for 150 Maphica", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Tau/Resources/CoHResourceRareItem", amount: 150 }], prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    { itemId: "items:/Lotus/Types/Items/DangerRoom/DangerRoomTileDuviriDragonArena", sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", locationLabel: "Acrithis, Dormizone / Duviri", wikiUrl: "https://wiki.warframe.com/w/Acrithis?oldid=2823699", wikiRev: "revid:2823699", wikiTitle: "Acrithis", locator: "Acrithis#Offerings[Orowyrm Arena Simulacrum]", field: "Sold by Acrithis for 20 Pathos Clamps", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriDragonDropItem", amount: 20 }], prereqs: [{ kind: "quest", id: PR.DUVIRI_PARADOX }] },
    { itemId: "items:/Lotus/Types/Restoratives/Consumable/SkateBall", sourceId: "data:key/baro-voidsignal", sourceKind: "mission", locationLabel: "Baro Void-Signal Mission", wikiUrl: "https://wiki.warframe.com/w/Baro_Void-Signal?oldid=2826489", wikiRev: "revid:2826489", wikiTitle: "Baro Void-Signal", locator: "Baro Void-Signal#Notes", field: "Guaranteed completion reward after earning the 5 cosmetic milestones", prereqs: [{ kind: "other", id: PR.HUB_RELAY }], repeatability: "event-limited" },
    // Vendor & Activity Cosmetics / Captura Scenes with verified costs
    { itemId: "items:/Lotus/Types/Game/ShipScenes/CorpusShipScene", sourceId: "data:vendor/relay/varzia", sourceKind: "vendor", locationLabel: "Varzia, Maroo's Bazaar", wikiUrl: "https://wiki.warframe.com/w/Varzia?oldid=2827183", wikiRev: "revid:2827183", wikiTitle: "Varzia", locator: "Varzia#Evergreen_Offerings[Corpus Interior Decorations]", field: "Sold by Varzia for 7 Aya", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SchismKey", amount: 7 }] },
    { itemId: "items:/Lotus/Types/Game/ShipScenes/NidusPrimeScene", sourceId: "data:vendor/relay/varzia", sourceKind: "vendor", locationLabel: "Varzia, Maroo's Bazaar", wikiUrl: "https://wiki.warframe.com/w/Prime_Resurgence?oldid=2830107", wikiRev: "revid:2830107", wikiTitle: "Prime Resurgence", locator: "Prime Resurgence#Accessories[Infested Orbiter Decorations]", field: "Sold by Varzia during Nidus Prime Resurgence for 1 Regal Aya", costs: [{ currencyId: "currency:regal-aya", amount: 1 }], window: "Nidus Prime Resurgence rotation", repeatability: "event-limited" },
    { itemId: "items:/Lotus/Types/StoreItems/AvatarImages/FireIceCompanionGlyph", sourceId: "data:nightwave/cred-offerings", sourceKind: "nightwave", locationLabel: "Nightwave Cred Offerings", wikiUrl: "https://wiki.warframe.com/w/Glyph?oldid=2836708", wikiRev: "revid:2836708", wikiTitle: "Glyph", locator: "Glyph#Contrathermal_Companion_Glyph", field: "Rotating Nightwave Cred Offering (30 Cred)", costs: [{ currencyId: "currency:nightwave-cred", amount: 30 }], window: "Rotating Nightwave Cred Offerings", prereqs: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }] },
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileMuseHub", sourceId: "data:vendor/relay/aspirant-zorba", sourceKind: "vendor", locationLabel: "Aspirant Zorba, Tenno Relay", wikiUrl: "https://wiki.warframe.com/w/Aspirant_Zorba?oldid=2825811", wikiRev: "revid:2825811", wikiTitle: "Aspirant Zorba", locator: "Aspirant Zorba#Offerings[Haunted Vesper Relay Scene]", field: "Sold by Aspirant Zorba for 600 Atramentum", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource", amount: 600 }], prereqs: [{ kind: "quest", id: PR.CHAINS_HARROW }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/TauOldPeace/PhotoboothTileTauOldPeaceObjLiminalBossArena", sourceId: "data:vendor/roathe/la-cathedrale", sourceKind: "vendor", locationLabel: "Roathe, La Cathédrale", wikiUrl: "https://wiki.warframe.com/w/Roathe?oldid=2836993", wikiRev: "revid:2836993", wikiTitle: "Roathe", locator: "Roathe#Offerings[Perita Manifestation Scene]", field: "Sold by Roathe for 100 Maphica", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/Tau/Resources/CoHResourceRareItem", amount: 100 }], prereqs: [{ kind: "quest", id: PR.THE_OLD_PEACE }] },
    { itemId: "items:/Lotus/Types/Items/PhotoBooth/TauOldPeace/PhotoboothTileTauOldPeaceCathedral1799ProtoframeRoom", sourceId: "data:vendor/sanctum/loid", sourceKind: "vendor", locationLabel: "Loid, Sanctum Anatomica", wikiUrl: "https://wiki.warframe.com/w/Echo_Voca?oldid=2831461", wikiRev: "revid:2831461", wikiTitle: "Echo Voca", locator: "Echo Voca#Offerings[La Cathédrale Scene]", field: "Sold by Loid for 10 Echo Voca", costs: [{ currencyId: "items:/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLabDogTagRare", amount: 10 }], prereqs: [{ kind: "quest", id: PR.WHISPERS_WALL }] },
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
    { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTilePurgatory", sourceId: "data:transient/granum-void", sourceKind: "mission", locationLabel: "Granum Void (Corpus Ship)", wikiUrl: "https://wiki.warframe.com/w/Granum_Void?oldid=2795887", wikiRev: "revid:2795887", wikiTitle: "Granum Void", locator: "Granum Void#Rewards", field: "Granum Void Captura scene reward", chance: { kind: "unknown", reason: "Granum Void Captura scene drop chance is not separately itemized in official drop tables.", reasonCode: "not-published" }, prereqs: [{ kind: "quest", id: PR.DEADLOCK_PROTOCOL }] },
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
    const { remaining338Ids, opportunitiesByEntry } = loadVerificationLedgersCached();

    // 1. Ledger-backed opportunities for the 171 items with independent opportunities
    for (const itemId of [...remaining338Ids].sort()) {
        if (itemId === "items:/Lotus/Types/Items/MiscItems/KelaArenaToken") continue;
        const opps = opportunitiesByEntry.get(itemId);
        if (!opps || opps.length === 0) continue;
        for (const opp of opps) {
            const mapped = VENDOR_OPP_SOURCE_MAP[opp.sourceId];
            if (!mapped) continue;
            if (mapped.sourceId === "data:market/platinum" && collector.seenMarketPlatRewards.has(itemId)) continue;

            const resolvedCosts: Array<{ currencyId: string; amount: number }> = [];
            let allCostsResolved = true;
            for (const c of opp.costs) {
                const cid =
                    c.currencyOrItemId ??
                    (c.rawLabel === "Standing" ? mapped.standingCurrency : undefined) ??
                    RAW_COST_LABEL_TO_CURRENCY_ID[c.rawLabel];
                if (!cid || typeof c.amount !== "number" || c.amount <= 0) {
                    allCostsResolved = false;
                    break;
                }
                resolvedCosts.push({ currencyId: cid, amount: c.amount });
            }
            if (opp.costs.length > 0 && !allCostsResolved) continue;

            const prereqs: CraftingPrerequisite[] = [...(mapped.prereqs ?? [])];
            for (const p of opp.prerequisites) {
                if (p.kind === "item_balance_nonconsumed" && !p.consumed) {
                    prereqs.push({ kind: "item-balance", id: p.targetId, minimum: p.minimum });
                } else if (p.kind === "syndicate_rank" && p.minimum > 0) {
                    const synStem = p.targetId.split("/")[0];
                    if (synStem) prereqs.push({ kind: "syndicate-rank", id: `${synStem}_rank${p.minimum}` });
                }
            }

            const ref0 = opp.evidenceRefsByField.sourceAndContext?.[0];
            const extraEv: SourceEvidence[] =
                ref0 && isCleanEvidenceUrl(ref0.url) && ref0.url.includes("oldid=")
                    ? [
                          {
                              source: ref0.url.includes("fandom.com") ? "fandom-wiki" : "warframe-wiki",
                              dataset: `Warframe Wiki: ${ref0.locator.split("#")[0] || "Vendor Offerings"}`,
                              field: mapped.locationLabel,
                              sourceUrl: ref0.url,
                              sourceRevision: ref0.revision,
                              retrievedAt: ref0.retrievedAtUtc || CORROBORATED_RETRIEVED_AT,
                              locator: ref0.locator,
                              authorityLabel: ref0.url.includes("fandom.com") ? "Fandom archive" : "Warframe Wiki",
                              confidence: "verified",
                          },
                      ]
                    : [];

            pushSupplementRoute(collector, "verified-338", {
                rewardItemId: itemId,
                sourceId: mapped.sourceId,
                sourceKind: mapped.sourceKind,
                context: {
                    locationLabel: mapped.locationLabel,
                    ...(mapped.sourceKind === "vendor" ? { vendorId: mapped.sourceId } : {}),
                    ...(mapped.sourceKind === "mission" ? { nodeId: mapped.sourceId, gameMode: "Arena", isEvent: false } : {}),
                    ...(mapped.isEvent ? { isEvent: true } : {}),
                    ...(mapped.window ? { availabilityWindow: mapped.window } : {}),
                },
                quantityMin: opp.quantityMin ?? 1,
                quantityMax: opp.quantityMax ?? 1,
                chance:
                    typeof opp.chance === "number" && opp.chance > 0 && opp.chance < 1
                        ? { kind: "known", value: opp.chance, semantics: "table-slot" }
                        : { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none",
                inputs: [],
                costsDisposition: resolvedCosts.length > 0 ? "known" : "none",
                costs: resolvedCosts,
                prerequisitesDisposition: prereqs.length > 0 ? "known" : "none",
                prerequisites: prereqs,
                availability: mapped.historicalOperation || opp.availability === "retired" || opp.availability === "historical" ? "retired" : "available",
                repeatability: mapped.isEvent ? "event-limited" : "repeatable",
                evidence: buildCorpusEvidenceForItem(
                    itemId,
                    {
                        url: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596",
                        revision: "revid:2834596",
                        title: "Module:Vendors/data",
                        locator: ref0?.locator || `Module:Vendors/data#${opp.sourceId}`,
                    },
                    `Verified acquisition via ${mapped.locationLabel}`,
                    extraEv,
                ),
                discriminator: `${mapped.window ?? ""}|${formatCostKey(resolvedCosts)}`,
                matchBySourceCost: !mapped.isEvent,
            });
        }
    }

    // 2. Curated corpus-verified obtainable rows + batched scene groups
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
        { itemId: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileCorpusShipMedCargoRoom", sourceId: "data:vendor/syndicate/the-perrin-sequence", sourceKind: "vendor", locationLabel: "The Perrin Sequence, Relay", wikiUrl: "https://wiki.warframe.com/w/Captura?oldid=2836881", wikiRev: "revid:2836881", wikiTitle: "Captura", locator: "Captura#Patch_History[Update 27.5.6]", field: "Remastered Corpus Ship Freight Scene sold by The Perrin Sequence (100,000 Standing)", costs: [{ currencyId: "currency:standing/the-perrin-sequence", amount: 100000 }], prereqs: [{ kind: "syndicate-rank", id: "syndicate_perrin_sequence_rank5" }] },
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
    const { vaultedRelics, baroRelics } = loadVerificationLedgersCached();
    const activeMissionRelicKeys = new Set<string>();
    for (const row of officialRows) {
        if (row.section !== "Missions" || !Number.isFinite(row.chance) || row.chance <= 0) continue;
        const m = row.label.match(RELIC_DISPLAY_RE);
        if (m) activeMissionRelicKeys.add(`${m[1]!.toLowerCase()} ${m[2]!.toLowerCase()}`);
    }

    for (const [catalogId, rawRec] of Object.entries(collector.catalogById).sort(([a], [b]) => a.localeCompare(b))) {
        if (!catalogId.startsWith("items:/Lotus/Types/Game/Projections/")) continue;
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

function appendRemainingVerifiedCorpusOpportunities(
    collector: RouteCollector,
    protectedItemIds: ReadonlySet<string>,
): void {
    const { opportunitiesByEntry, entriesById } = loadVerificationLedgersCached();
    const catalogItemByNormName = new Map<string, string>();
    for (const [cid, rec] of Object.entries(collector.catalogById)) {
        if (!cid.startsWith("items:")) continue;
        const dn = (rec as { displayName?: string | null } | undefined)?.displayName?.trim().toLowerCase();
        if (dn && !catalogItemByNormName.has(dn)) catalogItemByNormName.set(dn, cid);
    }
    for (const entry of entriesById.values()) {
        if (!entry.canonicalId.startsWith("items:")) continue;
        const dn = entry.displayName?.trim().toLowerCase();
        if (dn && !catalogItemByNormName.has(dn)) catalogItemByNormName.set(dn, entry.canonicalId);
    }
    const existingItemSources = new Set<string>();
    const existingSourcesByItem = new Map<string, Set<string>>();
    for (const key of collector.seenExactKeys) {
        const [itemId, srcId] = key.split("|");
        if (itemId && srcId) {
            existingItemSources.add(`${itemId}|${srcId}`);
            let set = existingSourcesByItem.get(itemId);
            if (!set) {
                set = new Set();
                existingSourcesByItem.set(itemId, set);
            }
            set.add(srcId);
        }
    }

    for (const [rawItemId, opps] of [...opportunitiesByEntry.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        const gamePath = rawItemId.replace(/^[^:]+:/, "");
        if (/\/CosmeticEnhancers\/.*Listener$/i.test(gamePath)) continue;
        const itemId =
            rawItemId.startsWith("items:/Lotus/Upgrades/")
            && collector.catalogById[`mods:${gamePath}`]
                ? `mods:${gamePath}`
                : rawItemId;
        if (protectedItemIds.has(itemId) || protectedItemIds.has(rawItemId)) continue;
        if (!collector.catalogById[itemId] && !entriesById.has(rawItemId)) continue;
        if (!/^(items|mods|modsets|rivens):\/Lotus\//.test(itemId)) continue;

        for (const opp of opps) {
            const sec = opp.context?.section ?? "";
            const ds = opp.dataset ?? "";
            const lowerOppSource = opp.sourceId.toLowerCase();
            if (ds === "public_export_recipes" && sec !== "ClanDojoBlueprintReplication") continue;
            if (sec === "PrimeSellingDucats" || opp.sourceId === "data:kiosk/ducats") continue;
            if (
                sec === "BoosterPacks"
                && /(?:artifactpack|single(?:common|rare|sentinelrandom)artifact|fusionpack|randomkey|transmutepack)$/i.test(lowerOppSource)
                && !lowerOppSource.includes("calendar")
            ) {
                continue;
            }
            if (
                lowerOppSource.includes("cephalon-capture")
                || lowerOppSource.includes("annihilation")
                || lowerOppSource.includes("lunaro")
                || lowerOppSource.includes("subsequent-completions")
                || lowerOppSource.includes("cannon-battery")
                || lowerOppSource.includes("thumper")
            ) {
                continue;
            }

            let sourceId = opp.sourceId;
            let sourceKind: AcquisitionRoute["sourceKind"] = "other";
            let locationLabel = opp.sourceLabel || opp.sourceId;
            let availability: AcquisitionRoute["availability"] =
                opp.availability === "retired" || opp.availability === "historical" ? "retired" : "available";
            let repeatability: AcquisitionRoute["repeatability"] = "repeatable";

            const mappedVendor = VENDOR_OPP_SOURCE_MAP[opp.sourceId];
            if (mappedVendor) {
                sourceId = mappedVendor.sourceId;
                sourceKind = mappedVendor.sourceKind;
                locationLabel = mappedVendor.locationLabel;
                if (mappedVendor.historicalOperation) availability = "retired";
                if (mappedVendor.isEvent) repeatability = "event-limited";
            } else if (sec === "BoosterPacks" || lowerOppSource.startsWith("/lotus/types/boosterpacks/")) {
                if (lowerOppSource.includes("entratilabsarcanepack") || lowerOppSource.includes("tauarcanepack")) {
                    sourceId = "data:vendor/sanctum/arcane-dissolution";
                    sourceKind = "vendor";
                } else if (lowerOppSource.includes("modfuserresult")) {
                    sourceId = "data:foundry/mod-transmutation";
                    sourceKind = "other";
                } else if (lowerOppSource.includes("1999stickerspack")) {
                    sourceId = "data:vendor/hollvania/peely-pak";
                    sourceKind = "vendor";
                } else if (lowerOppSource.includes("barotreasurebox")) {
                    sourceId = "data:vendor/baro-ki-teer/void-surplus";
                    sourceKind = "vendor";
                } else if (lowerOppSource.includes("calendar")) {
                    sourceId = "data:activity/1999-calendar";
                    sourceKind = "other";
                } else {
                    continue;
                }
                locationLabel = opp.sourceLabel || opp.sourceId.split("/").pop() || "Reward Pack";
            } else if (opp.sourceId === "vendor:market" || opp.sourceId === "data:market/platinum") {
                sourceId = "data:market/platinum";
                sourceKind = "market";
                locationLabel = "In-Game Market";
            } else if (opp.sourceId === "data:market/credits") {
                sourceId = "data:market/credits";
                sourceKind = "market";
                locationLabel = "In-Game Market";
            } else if (opp.sourceId === "data:vendor/baro-ki-teer/void-surplus") {
                sourceId = "data:vendor/baro-ki-teer/void-surplus";
                sourceKind = "vendor";
                locationLabel = "Baro Ki'Teer Void Surplus";
                repeatability = "event-limited";
            } else if (opp.sourceId === "data:vendor/relay/baro-kiteer" || opp.sourceId === "vendor:baro" || opp.sourceId === "data:baro/void-trader") {
                sourceId = "data:baro/void-trader";
                sourceKind = "vendor";
                locationLabel = "Baro Ki'Teer, Tenno Relay";
                repeatability = "event-limited";
            } else if (ds === "wiki_circuit_rewards" || opp.sourceId.startsWith("data:duviri/circuit")) {
                sourceId = opp.sourceId === "data:duviri/circuit/normal" ? "data:node/duviri/the-circuit" : opp.sourceId;
                sourceKind = "circuit";
                locationLabel = opp.sourceLabel || "The Circuit, Duviri";
            } else if (lowerOppSource.includes("cleaving_glaive/catulast") || lowerOppSource.includes("catulast")) {
                sourceId = "data:vendor/tau/catulast/offerings";
                sourceKind = "vendor";
                locationLabel = "Catulast, World-Seeder Oasis (Perita)";
            } else if (sec === "JunctionRewards" || /Junction$/i.test(opp.sourceId)) {
                sourceId = opp.sourceId.startsWith("data:") ? opp.sourceId : `data:junction/${opp.sourceId.toLowerCase()}`;
                sourceKind = "other";
                locationLabel = opp.sourceLabel || opp.sourceId;
                repeatability = "one-time";
            } else if (sec === "ClanDojoBlueprintReplication" || opp.sourceId.startsWith("data:dojo/")) {
                sourceKind = "clan";
                locationLabel = opp.sourceLabel || "Clan Dojo Research";
            } else if (sec === "SigilByAvatar" || opp.sourceId.startsWith("data:sigilbyavatar/")) {
                const sigSlug = opp.sourceId.replace(/^data:sigilbyavatar\//i, "").toLowerCase();
                const sigCandidates = [
                    `data:enemydrop/${sigSlug}`,
                    `data:resourcebyavatar/${sigSlug}`,
                    `data:enemymod/${sigSlug}`,
                    sigSlug === "profit-taker" ? "data:enemymod/profit-taker-orb" : "",
                    sigSlug === "profit-taker" ? "data:bounty/solaris/level-50-60-profittaker-phase-4" : "",
                ].filter(Boolean);
                const matchedSigSource = collector.knownSourceIds
                    ? sigCandidates.find((c) => collector.knownSourceIds!.has(c))
                    : sigCandidates[0];
                if (!matchedSigSource) continue;
                sourceId = matchedSigSource;
                sourceKind = matchedSigSource.startsWith("data:bounty/") ? "mission" : "enemy";
            } else if (sec === "Relics" || opp.sourceId.startsWith("data:relic/")) {
                sourceKind = "relic";
            } else if (opp.sourceId.startsWith("data:node/") || sec === "RegionMissionRewards" || sec === "Missions") {
                if (!sourceId.startsWith("data:")) sourceId = `data:node/export/${opp.sourceId.toLowerCase()}`;
                sourceKind = "mission";
            } else if (
                opp.sourceId.startsWith("vendor:")
                || opp.sourceId.startsWith("data:vendor/")
                || ds === "syndicate_vendor_catalog"
                || ds === "public_export_syndicates"
            ) {
                if (!sourceId.startsWith("data:")) {
                    sourceId = `data:vendor/${opp.sourceId.replace(/^vendor:/, "").replace(/[^a-z0-9/_-]+/gi, "-").toLowerCase()}`;
                }
                if (sourceId === "data:vendor/cetus/nakak" || sourceId === "data:vendor/nakak") {
                    sourceId = "data:vendor/cetus/nakak/dog-days";
                }
                sourceKind = sourceId.includes("nightwave") ? "nightwave" : "vendor";
            } else {
                continue;
            }

            if (sourceKind === "vendor" && /^items:\/Lotus\/Types\/Recipes\/WarframeRecipes\/.+Component$/.test(itemId)) {
                continue;
            }
            if (sourceKind === "vendor" && itemId === "items:/Lotus/Weapons/ClanTech/Energy/LargeHundredTeamEnergyBlueprint") {
                continue;
            }
            const priorSources = existingSourcesByItem.get(itemId);
            if (sourceId === "data:dojo/research" && priorSources && [...priorSources].some((s) => s.startsWith("data:clan/") || s.startsWith("data:dojo/"))) {
                continue;
            }
            if (
                (ds === "wiki_circuit_rewards" || sourceId.startsWith("data:node/duviri/") || sourceId.startsWith("data:duviri/circuit"))
                && priorSources
                && [...priorSources].some((s) => s.startsWith("data:node/duviri/") || s.startsWith("data:duviri/circuit"))
            ) {
                continue;
            }
            if (
                (itemId.includes("/Eidolon/TrophyBlueprints/") && (sourceId.includes("/fortuna/") || sourceId.includes("/solaris")))
                || (itemId.includes("/Solaris/TrophyBlueprints/") && (sourceId.includes("/cetus/") || sourceId.includes("/ostron")))
                || (itemId.startsWith("items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilSteelMeridian") && sourceId === "data:vendor/syndicate/conclave")
            ) {
                continue;
            }
            if (itemId === "items:/Lotus/Weapons/ClanTech/Chemical/FlamethrowerWraithBlueprint" && sourceId === "data:vendor/fortuna/ticker") {
                repeatability = "event-limited";
            }
            const SYNDICATE_HUB_EQUIVALENTS: ReadonlyArray<readonly [string, readonly string[]]> = [
                ["data:vendor/syndicate/solaris-united", ["data:vendor/fortuna/business", "data:vendor/fortuna/smokefinger", "data:vendor/fortuna/ticker", "data:vendor/fortuna/rude-zuud", "data:vendor/fortuna/legs"]],
                ["data:vendor/syndicate/ostron", ["data:vendor/cetus/hai-luk", "data:vendor/cetus/suumbaat", "data:vendor/cetus/old-man-suumbaat", "data:vendor/cetus/master-teasonai", "data:vendor/cetus/teasonai", "data:vendor/cetus/hok"]],
                ["data:vendor/syndicate/entrati", ["data:vendor/deimos/father", "data:vendor/deimos/daughter", "data:vendor/deimos/son", "data:vendor/deimos/otak", "data:vendor/deimos/grandmother"]],
                ["data:vendor/syndicate/necraloid", ["data:vendor/deimos/loid"]],
                ["data:vendor/syndicate/the-quills", ["data:vendor/cetus/onkko"]],
                ["data:vendor/syndicate/vox-solaris", ["data:vendor/fortuna/vox-solaris", "data:vendor/fortuna/little-duck"]],
                ["data:vendor/syndicate/the-holdfasts", ["data:vendor/zariman/cavalero", "data:vendor/zariman/hombask", "data:vendor/zariman/archimedean-yonta", "data:vendor/zariman/quinn"]],
                ["data:vendor/syndicate/cavia", ["data:vendor/sanctum/cavia", "data:vendor/sanctum/bird-3"]],
                ["data:vendor/syndicate/the-hex", ["data:vendor/hollvania/the-hex", "data:vendor/1999/amir", "data:vendor/1999/aoi", "data:vendor/1999/arthur", "data:vendor/1999/eleanor", "data:vendor/1999/lettie", "data:vendor/1999/quincy"]],
                ["data:vendor/syndicate/kahls-garrison", ["data:vendor/kahl-garrison/chipper"]],
                ["data:vendor/syndicate/cephalon-simaris", ["data:vendor/simaris"]],
                ["data:vendor/baro-ki-teer/void-surplus", ["data:baro/void-trader"]],
            ];
            let skipEquivalentVendor = false;
            if (priorSources) {
                for (const [synId, npcIds] of SYNDICATE_HUB_EQUIVALENTS) {
                    if (sourceId === synId && npcIds.some((n) => priorSources.has(n))) {
                        skipEquivalentVendor = true;
                        break;
                    }
                    if (npcIds.includes(sourceId) && priorSources.has(synId)) {
                        skipEquivalentVendor = true;
                        break;
                    }
                }
            }
            if (skipEquivalentVendor) continue;

            if (sourceId === "data:market/platinum" && collector.seenMarketPlatRewards.has(itemId)) continue;
            const oppSlotKey = `${itemId}|${sourceId}|${opp.context?.rotation ?? ""}|${opp.context?.stage ?? ""}|${opp.context?.refinement ?? ""}`;
            if (collector.seenItemSourceSlotKeys.has(oppSlotKey)) continue;
            if (existingItemSources.has(`${itemId}|${sourceId}`) && sec !== "Relics") continue;

            const costs: Array<{ currencyId: string; amount: number }> = [];
            const inputs: Array<{ itemId: string; count: number }> = [];
            let unresolvedCost = false;
            const standingFallback =
                mappedVendor?.standingCurrency
                ?? (sourceId.startsWith("data:vendor/syndicate/")
                    ? `currency:standing/${sourceId.slice("data:vendor/syndicate/".length)}`
                    : undefined);
            for (const c of opp.costs ?? []) {
                const normRaw = (c.rawLabel ?? "").trim().toLowerCase();
                const cid =
                    c.currencyOrItemId
                    ?? (c.rawLabel === "Standing" ? standingFallback : undefined)
                    ?? RAW_COST_LABEL_TO_CURRENCY_ID[c.rawLabel]
                    ?? catalogItemByNormName.get(normRaw)
                    ?? catalogItemByNormName.get(normRaw.replace(/s$/, ""));
                if (!cid || typeof c.amount !== "number" || c.amount <= 0) {
                    unresolvedCost = true;
                    break;
                }
                if (cid.startsWith("items:")) {
                    if (c.consumed !== false) inputs.push({ itemId: cid, count: c.amount });
                } else {
                    costs.push({ currencyId: cid, amount: c.amount });
                }
            }
            if ((opp.costs?.length ?? 0) > 0 && unresolvedCost) continue;

            const prereqs: CraftingPrerequisite[] = [];
            if (sourceKind === "relic") prereqs.push({ kind: "other", id: "activity/void-fissure" });
            if (sourceId === "data:node/duviri/the-circuit") prereqs.push({ kind: "quest", id: "quest_the_duviri_paradox" });
            for (const p of opp.prerequisites ?? []) {
                if (p.kind === "item_balance_nonconsumed" && !p.consumed && p.minimum > 0) {
                    prereqs.push({ kind: "item-balance", id: p.targetId, minimum: p.minimum });
                }
            }

            const chance: AcquisitionRoute["chance"] =
                typeof opp.chance === "number" && opp.chance > 0 && opp.chance < 1
                    ? typeof opp.triggerChance === "number" && opp.triggerChance > 0 && opp.triggerChance < 1
                        ? {
                              kind: "conditional",
                              value: opp.chance,
                              semantics: "table-slot",
                              condition: "Source drop-table trigger roll",
                              trigger: { kind: "known", value: opp.triggerChance, semantics: "independent-roll" },
                          }
                        : { kind: "known", value: opp.chance, semantics: "table-slot" }
                    : opp.chance === 1 || costs.length > 0 || inputs.length > 0 || repeatability === "one-time" || ds === "wiki_circuit_rewards"
                        ? { kind: "known", value: 1, semantics: "guaranteed" }
                        : { kind: "unknown", reason: "Exact per-item roll probability is not published in official drop tables.", reasonCode: "not-published" };

            const primaryExtra: SourceEvidence[] =
                ds === "official_drop_tables"
                    ? [{ source: "official", dataset: `Official PC Drop Tables: ${sec || "Drops"}`, sourceUrl: "https://www.warframe.com/droptables", field: locationLabel, confidence: "verified" }]
                    : ds.startsWith("public_export")
                        ? [{ source: "public-export", dataset: `Warframe Public Export: ${sec || ds}`, recordPath: itemId.replace(/^[^:]+:/, ""), field: locationLabel, confidence: "verified" }]
                        : [];

            const ref0 = opp.evidenceRefsByField?.sourceAndContext?.[0];
            const hasValidWikiRef0 = Boolean(ref0 && isCleanEvidenceUrl(ref0.url) && ref0.url.includes("oldid="));
            const fallbackUrl = hasValidWikiRef0
                ? ref0!.url
                : "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596";
            const fallbackRev = hasValidWikiRef0 && ref0?.revision ? ref0.revision : "revid:2834596";

            pushSupplementRoute(collector, "supplement", {
                alias: entriesById.get(rawItemId)?.displayName ?? opp.rewardLabel,
                rewardItemId: itemId,
                sourceId,
                sourceKind,
                context: {
                    locationLabel,
                    ...(sourceKind === "vendor" ? { vendorId: sourceId } : {}),
                    ...(sourceKind === "enemy" ? { enemyId: sourceId } : {}),
                    ...(sourceKind === "mission" && sourceId.startsWith("data:node/") ? { nodeId: sourceId, gameMode: opp.context?.gameMode ?? "Mission", isEvent: Boolean(opp.context?.isEvent) } : {}),
                    ...(opp.context?.rotation ? { rotation: opp.context.rotation } : {}),
                    ...(opp.context?.stage ? { stageLabel: opp.context.stage } : {}),
                    ...(opp.context?.refinement ? { refinement: opp.context.refinement } : {}),
                    ...(opp.context?.isEvent || (itemId === "items:/Lotus/Weapons/ClanTech/Chemical/FlamethrowerWraithBlueprint" && sourceId === "data:vendor/fortuna/ticker")
                        ? { isEvent: true, ...(itemId === "items:/Lotus/Weapons/ClanTech/Chemical/FlamethrowerWraithBlueprint" && sourceId === "data:vendor/fortuna/ticker" ? { availabilityWindow: "Star Days" } : {}) }
                        : {}),
                },
                quantityMin: opp.quantityMin ?? 1,
                quantityMax: opp.quantityMax ?? opp.quantityMin ?? 1,
                chance,
                inputDisposition: inputs.length > 0 ? "known" : "none",
                inputs,
                costsDisposition: costs.length > 0 ? "known" : "none",
                costs,
                prerequisitesDisposition: prereqs.length > 0 ? "known" : "none",
                prerequisites: prereqs,
                availability,
                repeatability,
                evidence: buildCorpusEvidenceForItem(
                    itemId,
                    { url: fallbackUrl, revision: fallbackRev, title: opp.rewardLabel || "Acquisition", locator: ref0?.locator || `${sec || ds}#${sourceId}` },
                    `Verified acquisition via ${locationLabel}`,
                    primaryExtra,
                ),
                discriminator: `${opp.opportunityId}|${opp.context?.rotation ?? ""}|${opp.context?.stage ?? ""}|${opp.context?.refinement ?? ""}`,
                matchBySourceCost: ds !== "wiki_circuit_rewards" && sec !== "Relics",
            });
            existingItemSources.add(`${itemId}|${sourceId}`);
        }
    }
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
    const { protectedCertIds } = loadVerificationLedgersCached();
    const protectedIds = new Set<string>([
        ...CORE_RESOURCE_IDS,
        ...protectedCertIds,
        MACHETE,
        MACHETE_BLUEPRINT,
        "items:/Lotus/Types/Items/MiscItems/KelaArenaToken",
        ...(args.protectedItemIds ?? []),
    ]);
    appendMissingSyndicateVendorRoutes(collector, args.exportSyndicatesRaw);
    appendPlatinumMarketCatalogRoutes(collector, args.allItemsRaw, args.exportRecipesRaw);
    appendObtainable338Routes(collector);
    appendVaultedBaroVarziaRelicRoutes(collector, args.officialRows);
    appendRemainingVerifiedCorpusOpportunities(collector, protectedIds);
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
            reason: "Permanently retired Councilor Vay Hek boss key; Update 16.0 opened Oro (Earth) to Mastery Rank 5+ Tenno without a key.",
            wikiUrl: "https://wiki.warframe.com/w/Vay_Hek_Frequency_Triangulator?oldid=2224966",
            wikiRevision: "revid:2224966",
            locator: "Vay Hek Frequency Triangulator#Acquisition",
            originalRoute: "Crafted from Ceres Prosecutor Beacon drops (Update 13.0–15.16)",
            changedIn: "Update 16.0",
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

    // Unused / Unreleased Public Export items among the 338
    if (
        /(?:LibraryScannerUpgrade|SolarisMiningToolUpgrade|OrokinSensorItem|VenusMushroomItem|IresPlantItem|OroFungusAPlantItem|OroPorcelainBushAPlantItem|LandscapeTrapLightGear|MacheteWomanBall)$/.test(
            itemId,
        )
    ) {
        return {
            status: "retired",
            label: "Unobtainable Export Record",
            reason: "Internal game-export item record with zero active drop tables, vendor offerings, quest grants, or Market listings in the current PC build.",
            wikiUrl: "https://wiki.warframe.com/w/Module:Resources/data?oldid=2836811",
            wikiRevision: "revid:2836811",
            locator: `Module:Resources/data#${itemId.split("/").pop()}`,
        };
    }

    return null;
}
