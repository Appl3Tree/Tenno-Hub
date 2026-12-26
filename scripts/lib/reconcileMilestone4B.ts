import { createHash } from "node:crypto";
import { sha256SourceText } from "./sourceTextHash";
import { FACTION_OFFER_RANK_IDS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export type Milestone4BResult = { routes: AcquisitionRoute[]; clanReconciled: number; vendorReconciled: number; duplicatesMerged: number };

type ExportRecipe = { creditsCost?: number; resultType?: string; excludeFromMarket?: boolean };
type ExportFavour = { storeItem: string; standingCost?: number; creditsCost?: number; requiredLevel?: number };
type ExportSyndicate = { favours?: ExportFavour[] };
type WfcdRecord = { uniqueName?: string; name?: string };

export type Milestone4BInputs = {
    recipeBytes: Buffer;
    syndicateBytes: Buffer;
    allItemsBytes: Buffer;
     blueprintsDbText: string;
     protectedItems: ReadonlySet<string>;
     certifiedItems?: ReadonlySet<string>;
     catalogItems?: ReadonlySet<string>;
     sentinelBytes?: Buffer;
};

const clanSource = /^data:(?:dojo|clan)\//;
const EXPORT_URL = "https://github.com/calamity-inc/warframe-public-export-plus";

const SYNDICATE_SPECS: ReadonlyArray<{
    exportKey: string;
    sourceId: string;
    standingSlug: string;
    basePrereqs: AcquisitionRoute["prerequisites"];
    ranks: Readonly<Record<number, string>>;
}> = [
    { exportKey: "SteelMeridianSyndicate", sourceId: "data:vendor/syndicate/steel-meridian", standingSlug: "steel-meridian",
        basePrereqs: [{ kind: "other", id: PR.HUB_RELAY }],
        ranks: { 1: "syndicate_steel_meridian_rank1", 2: "syndicate_steel_meridian_rank2", 3: "syndicate_steel_meridian_rank3", 4: "syndicate_steel_meridian_rank4", 5: "syndicate_steel_meridian_rank5" } },
    { exportKey: "ArbitersSyndicate", sourceId: "data:vendor/syndicate/arbiters-of-hexis", standingSlug: "arbiters-of-hexis",
        basePrereqs: [{ kind: "other", id: PR.HUB_RELAY }],
        ranks: { 1: "syndicate_arbiters_of_hexis_rank1", 2: "syndicate_arbiters_of_hexis_rank2", 3: "syndicate_arbiters_of_hexis_rank3", 4: "syndicate_arbiters_of_hexis_rank4", 5: "syndicate_arbiters_of_hexis_rank5" } },
    { exportKey: "CephalonSudaSyndicate", sourceId: "data:vendor/syndicate/cephalon-suda", standingSlug: "cephalon-suda",
        basePrereqs: [{ kind: "other", id: PR.HUB_RELAY }],
        ranks: { 1: "syndicate_cephalon_suda_rank1", 2: "syndicate_cephalon_suda_rank2", 3: "syndicate_cephalon_suda_rank3", 4: "syndicate_cephalon_suda_rank4", 5: "syndicate_cephalon_suda_rank5" } },
    { exportKey: "PerrinSyndicate", sourceId: "data:vendor/syndicate/the-perrin-sequence", standingSlug: "the-perrin-sequence",
        basePrereqs: [{ kind: "other", id: PR.HUB_RELAY }],
        ranks: { 1: "syndicate_perrin_sequence_rank1", 2: "syndicate_perrin_sequence_rank2", 3: "syndicate_perrin_sequence_rank3", 4: "syndicate_perrin_sequence_rank4", 5: "syndicate_perrin_sequence_rank5" } },
    { exportKey: "RedVeilSyndicate", sourceId: "data:vendor/syndicate/red-veil", standingSlug: "red-veil",
        basePrereqs: [{ kind: "other", id: PR.HUB_RELAY }],
        ranks: { 1: "syndicate_red_veil_rank1", 2: "syndicate_red_veil_rank2", 3: "syndicate_red_veil_rank3", 4: "syndicate_red_veil_rank4", 5: "syndicate_red_veil_rank5" } },
    { exportKey: "NewLokaSyndicate", sourceId: "data:vendor/syndicate/new-loka", standingSlug: "new-loka",
        basePrereqs: [{ kind: "other", id: PR.HUB_RELAY }],
        ranks: { 1: "syndicate_new_loka_rank1", 2: "syndicate_new_loka_rank2", 3: "syndicate_new_loka_rank3", 4: "syndicate_new_loka_rank4", 5: "syndicate_new_loka_rank5" } },
    { exportKey: "ZarimanSyndicate", sourceId: "data:vendor/syndicate/the-holdfasts", standingSlug: "the-holdfasts",
        basePrereqs: [{ kind: "quest", id: PR.ANGELS_ZARIMAN }, { kind: "other", id: PR.HUB_ZARIMAN }],
        ranks: { 1: PR.SYNDICATE_HOLDFASTS_RANK1, 2: PR.SYNDICATE_HOLDFASTS_RANK2, 3: PR.SYNDICATE_HOLDFASTS_RANK3, 4: PR.SYNDICATE_HOLDFASTS_RANK4, 5: PR.SYNDICATE_HOLDFASTS_RANK5 } },
    { exportKey: "NecraloidSyndicate", sourceId: "data:vendor/syndicate/necraloid", standingSlug: "necraloid",
        basePrereqs: [{ kind: "other", id: PR.HUB_NECRALISK }],
        ranks: { 1: PR.SYNDICATE_NECRALOID_RANK1, 2: PR.SYNDICATE_NECRALOID_RANK2, 3: PR.SYNDICATE_NECRALOID_RANK3 } },
    { exportKey: "QuillsSyndicate", sourceId: "data:vendor/syndicate/the-quills", standingSlug: "the-quills",
        basePrereqs: [{ kind: "quest", id: PR.SAYA_VIGIL }, { kind: "other", id: PR.HUB_CETUS }],
        ranks: { 1: PR.SYNDICATE_QUILLS_RANK1, 2: PR.SYNDICATE_QUILLS_RANK2, 3: PR.SYNDICATE_QUILLS_RANK3, 4: PR.SYNDICATE_QUILLS_RANK4, 5: PR.SYNDICATE_QUILLS_RANK5 } },
    { exportKey: "VoxSyndicate", sourceId: "data:vendor/syndicate/vox-solaris", standingSlug: "vox-solaris",
        basePrereqs: [{ kind: "quest", id: PR.VOX_SOLARIS }, { kind: "other", id: PR.HUB_FORTUNA }],
        ranks: { 1: PR.SYNDICATE_VOX_SOLARIS_RANK1, 2: PR.SYNDICATE_VOX_SOLARIS_RANK2, 3: PR.SYNDICATE_VOX_SOLARIS_RANK3, 4: PR.SYNDICATE_VOX_SOLARIS_RANK4, 5: PR.SYNDICATE_VOX_SOLARIS_RANK5 } },
    { exportKey: "ConclaveSyndicate", sourceId: "data:vendor/syndicate/conclave", standingSlug: "conclave",
        basePrereqs: [{ kind: "other", id: PR.HUB_RELAY }],
        ranks: { 1: PR.SYNDICATE_CONCLAVE_RANK1, 2: PR.SYNDICATE_CONCLAVE_RANK2, 3: PR.SYNDICATE_CONCLAVE_RANK3, 4: PR.SYNDICATE_CONCLAVE_RANK4, 5: PR.SYNDICATE_CONCLAVE_RANK5 } },
    { exportKey: "SolarisSyndicate", sourceId: "data:vendor/syndicate/solaris-united", standingSlug: "solaris-united",
        basePrereqs: [{ kind: "quest", id: PR.VOX_SOLARIS }, { kind: "other", id: PR.HUB_FORTUNA }],
        ranks: { 1: PR.SYNDICATE_SOLARIS_RANK1, 2: PR.SYNDICATE_SOLARIS_RANK2, 3: PR.SYNDICATE_SOLARIS_RANK3, 4: PR.SYNDICATE_SOLARIS_RANK4, 5: PR.SYNDICATE_SOLARIS_RANK5 } },
    { exportKey: "EntratiSyndicate", sourceId: "data:vendor/syndicate/entrati", standingSlug: "entrati",
        basePrereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }, { kind: "other", id: PR.HUB_NECRALISK }],
        ranks: { 1: PR.SYNDICATE_ENTRATI_RANK1, 2: PR.SYNDICATE_ENTRATI_RANK2, 3: PR.SYNDICATE_ENTRATI_RANK3, 4: PR.SYNDICATE_ENTRATI_RANK4, 5: PR.SYNDICATE_ENTRATI_RANK5 } },
     { exportKey: "LibrarySyndicate", sourceId: "data:vendor/syndicate/cephalon-simaris", standingSlug: "cephalon-simaris",
         basePrereqs: [{ kind: "other", id: PR.HUB_RELAY }],
         ranks: {} },
    { exportKey: "CetusSyndicate", sourceId: "data:vendor/syndicate/ostron", standingSlug: "ostron",
        basePrereqs: [{ kind: "other", id: PR.HUB_CETUS }],
        ranks: { 1: "syndicate_ostron_rank1", 2: "syndicate_ostron_rank2", 3: "syndicate_ostron_rank3", 4: "syndicate_ostron_rank4", 5: "syndicate_ostron_rank5" } },
    { exportKey: "VentKidsSyndicate", sourceId: "data:vendor/syndicate/ventkids", standingSlug: "ventkids",
        basePrereqs: [{ kind: "other", id: PR.HUB_FORTUNA }],
        ranks: { 1: "syndicate_ventkids_rank1", 2: "syndicate_ventkids_rank2", 3: "syndicate_ventkids_rank3", 4: "syndicate_ventkids_rank4", 5: "syndicate_ventkids_rank5" } },
    { exportKey: "EntratiLabSyndicate", sourceId: "data:vendor/syndicate/cavia", standingSlug: "cavia",
        basePrereqs: [{ kind: "other", id: PR.HUB_SANCTUM }],
        ranks: { 1: PR.SYNDICATE_CAVIA_RANK1, 2: PR.SYNDICATE_CAVIA_RANK2, 3: PR.SYNDICATE_CAVIA_RANK3, 4: PR.SYNDICATE_CAVIA_RANK4, 5: PR.SYNDICATE_CAVIA_RANK5 } },
    { exportKey: "HexSyndicate", sourceId: "data:vendor/syndicate/the-hex", standingSlug: "the-hex",
        basePrereqs: [{ kind: "quest", id: PR.THE_HEX }],
        ranks: { 1: "syndicate_hex_rank1", 2: PR.SYNDICATE_HEX_RANK2, 3: "syndicate_hex_rank3", 4: PR.SYNDICATE_HEX_RANK4, 5: PR.SYNDICATE_HEX_RANK5 } },
    { exportKey: "KahlSyndicate", sourceId: "data:vendor/syndicate/kahls-garrison", standingSlug: "kahls-garrison",
        basePrereqs: [{ kind: "quest", id: PR.VEILBREAKER }],
        ranks: { 1: PR.SYNDICATE_KAHL_RANK1, 2: PR.SYNDICATE_KAHL_RANK2, 3: PR.SYNDICATE_KAHL_RANK3, 4: PR.SYNDICATE_KAHL_RANK4, 5: PR.SYNDICATE_KAHL_RANK5 } },
    { exportKey: "NightcapJournalSyndicate", sourceId: "data:vendor/syndicate/nightcap", standingSlug: "nightcap",
        basePrereqs: [{ kind: "other", id: PR.HUB_FORTUNA }, { kind: "quest", id: PR.NEW_WAR }],
        ranks: { 1: "syndicate_nightcap_rank1", 2: "syndicate_nightcap_rank2", 3: "syndicate_nightcap_rank3", 4: "syndicate_nightcap_rank4", 5: "syndicate_nightcap_rank5" } },
];

const EXPORT_SYNDICATE_RANK_IDS = [
    "syndicate_ostron_rank1", "syndicate_ostron_rank2", "syndicate_ostron_rank3", "syndicate_ostron_rank4", "syndicate_ostron_rank5",
    "syndicate_ventkids_rank1", "syndicate_ventkids_rank2", "syndicate_ventkids_rank3", "syndicate_ventkids_rank4", "syndicate_ventkids_rank5",
    "syndicate_hex_rank1", "syndicate_hex_rank3",
    "syndicate_nightcap_rank1", "syndicate_nightcap_rank2", "syndicate_nightcap_rank3", "syndicate_nightcap_rank4", "syndicate_nightcap_rank5",
] as const;
const TRACKED_RANK_IDS = new Set<string>([...Object.values(PR), ...FACTION_OFFER_RANK_IDS, ...EXPORT_SYNDICATE_RANK_IDS]);

function parseWikiBpCosts(bpDbText: string): Map<string, number> {
    const costs = new Map<string, number>();
    let curKey: string | undefined;
    let curName: string | undefined;
    let curResult: string | undefined;
    let curBpCost: number | undefined;
    for (const line of bpDbText.split("\n")) {
        const start = line.match(/^\t\t(?:\["([^"]+)"\]|([A-Za-z0-9_]+))\s*=\s*\{/);
        if (start) {
            curKey = start[1] ?? start[2];
            curName = undefined;
            curResult = undefined;
            curBpCost = undefined;
            continue;
        }
        if (!curKey) continue;
        if (line.startsWith("\t\t}")) {
            if (curBpCost !== undefined) {
                if (curResult) costs.set(curResult, curBpCost);
                if (curName) costs.set(curName, curBpCost);
                costs.set(curKey, curBpCost);
            }
            curKey = undefined;
            continue;
        }
        const bp = line.match(/^\t\t\tBPCost\s*=\s*(\d+)/);
        if (bp) curBpCost = Number(bp[1]);
        const nm = line.match(/^\t\t\tName\s*=\s*"([^"]+)"/);
        if (nm) curName = nm[1];
        const rs = line.match(/^\t\t\tResult\s*=\s*"([^"]+)"/);
        if (rs) curResult = rs[1];
    }
    return costs;
}

/** Reconcile exact checked-in Clan Lab and ExportSyndicates vendor listings without mutating protected reviews. */
export function reconcileMilestone4B(routes: readonly AcquisitionRoute[], inputs: Milestone4BInputs): Milestone4BResult {
    const recipes = JSON.parse(inputs.recipeBytes.toString("utf8")) as Record<string, ExportRecipe>;
    const recipeSha = sha256SourceText(inputs.recipeBytes);
    const exportSyndicates = JSON.parse(inputs.syndicateBytes.toString("utf8")) as Record<string, ExportSyndicate>;
    const syndicateSha = sha256SourceText(inputs.syndicateBytes);
    const allRecords = JSON.parse(inputs.allItemsBytes.toString("utf8")) as WfcdRecord[];
    const nameByPath = new Map(allRecords.filter(r => r.uniqueName && r.name).map(r => [r.uniqueName!, r.name!]));
    const wikiBpCosts = parseWikiBpCosts(inputs.blueprintsDbText);
    const bpDbEvidence: SourceEvidence = {
        source: "warframe-wiki", dataset: "Warframe Wiki: Module:Blueprints/data",
        field: "Clan research blueprint replication price", sourceUrl: "https://wiki.warframe.com/w/Module:Blueprints/data", confidence: "verified",
    };

    const isAlreadyComplete = (route: AcquisitionRoute) =>
        route.quantityMin !== null && route.quantityMax !== null
        && route.chance.kind === "known"
        && route.availability === "available"
        && route.costsDisposition === "known"
        && route.prerequisitesDisposition === "known";

    const isProtected = (route: AcquisitionRoute) =>
        inputs.protectedItems.has(route.rewardItemId)
        || route.id.startsWith("route:clan-research/")
        || route.id.startsWith("route:clan-restore-research/")
        || route.id.startsWith("route:milestone4/")
        || route.sourceId === "data:vendor/syndicate/operational-supply"
        || route.evidence.some(e =>
            e.dataset === "Warframe Public Export: Clan restore recipes"
            || e.dataset === "Warframe Public Export: 100x Cipher recipe"
            || e.dataset === "Warframe Wiki: Warframe Augment Mods");

    // Pre-index ExportSyndicates favours per canonical sourceId
    const specBySource = new Map(SYNDICATE_SPECS.map(spec => [spec.sourceId, spec]));
    const favoursBySource = new Map<string, Map<string, ExportFavour>>();
    for (const spec of SYNDICATE_SPECS) {
        const map = new Map<string, ExportFavour>();
        for (const favour of exportSyndicates[spec.exportKey]?.favours ?? []) {
            if (!favour.storeItem) continue;
            map.set(favour.storeItem, favour);
            map.set(favour.storeItem.replace(/^\/Lotus\/StoreItems\//, "/Lotus/"), favour);
        }
        favoursBySource.set(spec.sourceId, map);
    }

    // Track specific Clan labs and reconciled vendor items so AlecaFrame duplicate projections can be merged cleanly
    const specificLabItems = new Set(routes.filter(r => r.sourceKind === "clan" && r.sourceId !== "data:dojo/research" && !isProtected(r)).map(r => r.rewardItemId));
    const reconciledVendorPairs = new Set<string>();
    let duplicatesMerged = 0;

    const equivalentVendorSource = (sourceId: string): string =>
        sourceId.startsWith("data:syndicate/holdfasts/") ? "data:vendor/syndicate/the-holdfasts"
        : sourceId === "data:vendor/deimos/necraloid" ? "data:vendor/syndicate/necraloid"
        : sourceId === "data:vendor/fortuna/ventkids" ? "data:vendor/syndicate/ventkids"
        : sourceId === "data:vendor/fortuna/smokefinger" ? "data:vendor/syndicate/solaris-united"
        : ["data:vendor/cetus/hok", "data:vendor/cetus/suumbaat", "data:vendor/cetus/teasonai", "data:vendor/cetus/hai-luk"].includes(sourceId)
            ? "data:vendor/syndicate/ostron"
        : ["data:vendor/fortuna/business", "data:vendor/fortuna/rude-zuud"].includes(sourceId)
            ? "data:vendor/syndicate/solaris-united"
        : sourceId === "data:vendor/deimos/otak" ? "data:vendor/syndicate/entrati"
        : sourceId === "data:vendor/sanctum/cavia" ? "data:vendor/syndicate/cavia"
        : sourceId === "data:vendor/hollvania/the-hex" ? "data:vendor/syndicate/the-hex"
        : sourceId === "data:vendor/kahl-garrison/chipper" ? "data:vendor/syndicate/kahls-garrison"
        : sourceId === "data:vendor/fortuna/nightcap" ? "data:vendor/syndicate/nightcap"
        : sourceId;

    const catalogItemIds = inputs.catalogItems ?? new Set<string>();
    const isProtectedItem = (itemId: string): boolean =>
        inputs.protectedItems.has(itemId) || inputs.certifiedItems?.has(itemId) === true;
    const catalogIdForPath = (storeItem: string): string | undefined => {
        const path = storeItem.replace(/^\/Lotus\/StoreItems\//, "/Lotus/");
        for (const namespace of ["mods", "items"] as const) {
            const id = `${namespace}:${path}`;
            if (catalogItemIds.has(id)) return id;
        }
        return undefined;
    };
    const missingExportVendorRoutes: AcquisitionRoute[] = [];
    if (catalogItemIds.size > 0) {
        for (const spec of SYNDICATE_SPECS) {
            for (const favour of exportSyndicates[spec.exportKey]?.favours ?? []) {
                const rewardItemId = catalogIdForPath(favour.storeItem);
                if (!rewardItemId || isProtectedItem(rewardItemId)
                    || routes.some(route => route.rewardItemId === rewardItemId
                        && equivalentVendorSource(route.sourceId) === spec.sourceId)) continue;
                const path = rewardItemId.slice(rewardItemId.indexOf(":") + 1);
                const level = favour.requiredLevel ?? 0;
                const rankGate = level > 0 ? spec.ranks[level] : undefined;
                const rankComplete = level === 0 || (rankGate !== undefined && TRACKED_RANK_IDS.has(rankGate));
                const costs: AcquisitionRoute["costs"] = [];
                if (typeof favour.standingCost === "number" && favour.standingCost > 0)
                    costs.push({ currencyId: `currency:standing/${spec.standingSlug}`, amount: favour.standingCost });
                if (typeof favour.creditsCost === "number" && favour.creditsCost > 0)
                    costs.push({ currencyId: "currency:credits", amount: favour.creditsCost });
                const exportEvidence: SourceEvidence = {
                    source: "public-export", dataset: "Warframe Public Export: ExportSyndicates.json",
                    recordPath: favour.storeItem, recordKey: syndicateSha,
                    locator: `ExportSyndicates.json#${spec.exportKey}.favours[${favour.storeItem}]`,
                    field: "favours standingCost, creditsCost and requiredLevel", sourceUrl: EXPORT_URL, confidence: "verified",
                };
                const identityEvidence: SourceEvidence = {
                    source: "wfcd", dataset: "external/warframe-items/raw/All.json",
                    recordPath: path, field: "name", sourceUrl: "https://github.com/WFCD/warframe-items", confidence: "verified",
                };
                missingExportVendorRoutes.push({
                    id: `route:milestone5/export-syndicate/${createHash("sha256").update(`${spec.sourceId}|${favour.storeItem}`).digest("hex").slice(0, 24)}`,
                    rewardItemId, sourceId: spec.sourceId, sourceKind: "vendor",
                    rewardAlias: { value: nameByPath.get(path) ?? path, scope: "exact-source",
                        sourceDataset: exportEvidence.dataset, rationale: "Exact catalog path and stable vendor offer from checked-in primary exports.", evidence: identityEvidence },
                    context: { tableId: `syndicates/${spec.exportKey}/${favour.storeItem}`, vendorId: spec.sourceId,
                        ...(level > 0 ? { variant: `Syndicate rank ${level}` } : {}) },
                    quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                    inputDisposition: "none", inputs: [], costsDisposition: costs.length ? "known" : "none", costs,
                    prerequisitesDisposition: rankComplete ? "known" : "partially-known",
                    prerequisites: [...spec.basePrereqs, ...(rankGate ? [{ kind: "syndicate-rank" as const, id: rankGate }] : [])],
                    availability: "available", evidence: [identityEvidence, exportEvidence],
                });
            }
        }
    }

    if (inputs.sentinelBytes && catalogItemIds.size > 0) {
        const sentinels = JSON.parse(inputs.sentinelBytes.toString("utf8")) as Record<string, { name?: string; defaultWeapon?: string }>;
        const sentinelSha = sha256SourceText(inputs.sentinelBytes);
        const craftable = new Set(Object.values(recipes).map(recipe => recipe.resultType));
        for (const [sentinelPath, { defaultWeapon }] of Object.entries(sentinels)) {
            if (!sentinelPath.startsWith("/Lotus/Types/Sentinels/SentinelPowersuits/") || !craftable.has(sentinelPath)
                || !defaultWeapon?.startsWith("/Lotus/Types/Sentinels/SentinelWeapons/")) continue;
            const sentinelId = `items:${sentinelPath}`;
            const rewardItemId = `items:${defaultWeapon}`;
            // A vendor bundle and a parent's inherent weapon are different methods.
            if (!catalogItemIds.has(sentinelId) || !catalogItemIds.has(rewardItemId) || inputs.protectedItems.has(rewardItemId)
                || routes.some(route => route.rewardItemId === rewardItemId && route.sourceId === "data:sentinel/inherent"
                    && route.prerequisites.some(gate => gate.kind === "item-balance" && gate.id === sentinelId))) continue;
            const sentinelName = nameByPath.get(sentinelPath) ?? sentinelPath;
            const exportEvidence: SourceEvidence = {
                source: "public-export", dataset: "Warframe Public Export: ExportSentinels.json",
                recordPath: sentinelPath, recordKey: sentinelSha, locator: `ExportSentinels.json#${sentinelPath}.defaultWeapon`,
                field: `defaultWeapon: ${defaultWeapon}`, authorityLabel: "DE Public Export", confidence: "verified",
            };
            missingExportVendorRoutes.push({
                id: `route:milestone5/sentinel-default/${createHash("sha256").update(sentinelPath).digest("hex").slice(0, 24)}`,
                rewardItemId, sourceId: "data:sentinel/inherent", sourceKind: "other",
                rewardAlias: { value: nameByPath.get(defaultWeapon) ?? defaultWeapon, scope: "exact-source",
                    sourceDataset: exportEvidence.dataset, rationale: "ExportSentinels links this exact weapon as the Sentinel's inherent default weapon.", evidence: exportEvidence },
                context: { locationLabel: `Inherent with ${sentinelName}`, variant: "Sentinel default weapon" },
                quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "item-balance", id: sentinelId, minimum: 1 }],
                availability: "available", evidence: [exportEvidence],
            });
        }
    }

    // First pass: identify exact ExportSyndicates matches on canonical syndicate routes
    for (const route of routes) {
        if (isProtected(route) || route.sourceKind !== "vendor") continue;
        const spec = specBySource.get(route.sourceId);
        const favours = favoursBySource.get(route.sourceId);
        if (!spec || !favours) continue;
        const path = route.rewardItemId.slice(route.rewardItemId.indexOf(":") + 1);
        const favour = favours.get(path);
        if (favour && route.context.tableId?.startsWith("syndicates/")) {
            reconciledVendorPairs.add(`${route.rewardItemId}|${route.sourceId}`);
        }
    }

    let clanReconciled = 0;
    let vendorReconciled = 0;
    const result: AcquisitionRoute[] = [];

    for (const route of routes) {
        if (!isProtected(route)) {
            // Merge duplicate generic data:dojo/research route when a specific lab route exists
            if (route.sourceKind === "clan" && route.sourceId === "data:dojo/research" && specificLabItems.has(route.rewardItemId)) {
                duplicatesMerged++;
                continue;
            }
            // Merge duplicate AlecaFrame json/* projections when the canonical ExportSyndicates listing exists
            if (route.sourceKind === "vendor" && route.context.tableId?.startsWith("json/")) {
                 const equivalentSource = equivalentVendorSource(route.sourceId);
                 if (reconciledVendorPairs.has(`${route.rewardItemId}|${equivalentSource}`)) {
                    duplicatesMerged++;
                    continue;
                }
            }
        }

        if (!isProtected(route) && route.sourceKind === "clan" && clanSource.test(route.sourceId) && route.rewardItemId.startsWith("items:")) {
            const path = route.rewardItemId.slice(6);
            const recipe = recipes[path];
            if (!recipe || recipe.excludeFromMarket !== true) {
                result.push(route);
                continue;
            }
            const exportProof: SourceEvidence = {
                source: "public-export", dataset: "Warframe Public Export: ExportRecipes.json",
                recordPath: path, recordKey: recipeSha, field: "Exact blueprint result, excludeFromMarket and replication price",
                sourceUrl: EXPORT_URL, confidence: "verified",
            };
            if (isAlreadyComplete(route)) {
                result.push(route);
                continue;
            }
            const bpName = nameByPath.get(path);
            const resultName = recipe.resultType ? nameByPath.get(recipe.resultType) : undefined;
            const exportCredit = typeof recipe.creditsCost === "number" && Number.isSafeInteger(recipe.creditsCost) ? recipe.creditsCost : undefined;
            const wikiCredit = exportCredit === undefined
                ? ((resultName ? wikiBpCosts.get(resultName) : undefined) ?? (bpName ? wikiBpCosts.get(bpName) : undefined))
                : undefined;
            const creditAmount = exportCredit ?? wikiCredit;
            const costKnown = creditAmount !== undefined;
            clanReconciled++;
            result.push({
                ...route,
                context: { ...route.context, locationLabel: route.context.locationLabel ?? "Clan Dojo", variant: route.context.variant ?? "Replicate after clan research" },
                quantityMin: 1,
                quantityMax: 1,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                costsDisposition: costKnown ? "known" : "unknown",
                costs: costKnown ? (creditAmount > 0 ? [{ currencyId: "currency:credits", amount: creditAmount }] : []) : [],
                prerequisitesDisposition: "known",
                prerequisites: [
                    { kind: "other", id: "system_clan_dojo_access" },
                    { kind: "clan-research", id: `clan_research_${route.sourceId.replace(/^data:(?:dojo|clan)\//, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "")}` },
                ],
                availability: "available",
                evidence: [
                    ...route.evidence.filter(e => e.dataset !== exportProof.dataset && e.dataset !== bpDbEvidence.dataset && e.dataset !== "Warframe Wiki: Research"),
                    exportProof,
                    { source: "warframe-wiki", dataset: "Warframe Wiki: Research", recordKey: route.sourceId, field: "Clan Dojo research and replication", sourceUrl: "https://wiki.warframe.com/w/Research", confidence: "verified" },
                    ...(wikiCredit !== undefined ? [{ ...bpDbEvidence, recordKey: resultName }] : []),
                ],
            });
            continue;
        }

        if (!isProtected(route) && route.sourceKind === "vendor") {
            const spec = specBySource.get(route.sourceId);
            const favours = favoursBySource.get(route.sourceId);
            if (spec && favours && route.context.tableId?.startsWith("syndicates/")) {
                const path = route.rewardItemId.slice(route.rewardItemId.indexOf(":") + 1);
                const favour = favours.get(path);
                if (favour) {
                    const costs: AcquisitionRoute["costs"] = [];
                    if (typeof favour.standingCost === "number" && favour.standingCost > 0) {
                        costs.push({ currencyId: `currency:standing/${spec.standingSlug}`, amount: favour.standingCost });
                    }
                    if (typeof favour.creditsCost === "number" && favour.creditsCost > 0) {
                        costs.push({ currencyId: "currency:credits", amount: favour.creditsCost });
                    }
                    const level = favour.requiredLevel ?? 0;
                    const rankGate = level > 0 ? spec.ranks[level] : undefined;
                    const rankComplete = level === 0 || (rankGate !== undefined && TRACKED_RANK_IDS.has(rankGate));
                    const prerequisites: AcquisitionRoute["prerequisites"] = [
                        ...spec.basePrereqs,
                        ...(rankGate ? [{ kind: "syndicate-rank" as const, id: rankGate }] : []),
                    ];
                    const complete = isAlreadyComplete(route);
                    if (complete && (route.inputs.length !== 0 || route.quantityMin !== 1 || route.quantityMax !== 1
                        || route.chance.kind !== "known" || route.chance.semantics !== "guaranteed" || route.chance.value !== 1
                        || route.costs.length !== costs.length || !costs.every(cost => route.costs.some(old =>
                            old.currencyId === cost.currencyId && old.amount === cost.amount))
                        || (level > 0 ? !route.prerequisites.some(gate => gate.kind === "syndicate-rank"
                            && (gate.id === rankGate || gate.id === `syndicate_${spec.standingSlug.replaceAll("-", "_")}` && gate.minimum === level))
                            : route.prerequisites.some(gate => gate.kind === "syndicate-rank")))) {
                        result.push(route);
                        continue;
                    }
                    const exportEvidence: SourceEvidence = {
                        source: "public-export", dataset: "Warframe Public Export: ExportSyndicates.json",
                        recordPath: favour.storeItem, recordKey: syndicateSha,
                        locator: `ExportSyndicates.json#${spec.exportKey}.favours[${favour.storeItem}]`,
                        field: "favours standingCost, creditsCost and requiredLevel", authorityLabel: "DE Public Export", confidence: "verified",
                    };
                    const stageLabel = route.context.stageLabel ?? route.context.tableId.split("/")[2];
                    const context = stageLabel?.includes(", ") ? { ...route.context, stageLabel } : route.context;
                    const evidence = route.evidence.some(e => e.source === exportEvidence.source
                        && e.locator === exportEvidence.locator && e.recordPath === exportEvidence.recordPath)
                        ? route.evidence : [...route.evidence, exportEvidence];
                    if (complete) {
                        result.push(context === route.context && evidence === route.evidence ? route : { ...route, context, evidence });
                        continue;
                    }
                    vendorReconciled++;
                    result.push({
                        ...route,
                        context,
                        quantityMin: 1,
                        quantityMax: 1,
                        chance: { kind: "known", value: 1, semantics: "guaranteed" },
                        inputDisposition: "none",
                        inputs: [],
                        costsDisposition: costs.length > 0 ? "known" : "none",
                        costs,
                        prerequisitesDisposition: rankComplete ? "known" : "partially-known",
                        prerequisites,
                        availability: "available",
                        evidence,
                    });
                    continue;
                }
            }
        }

        result.push(route);
    }

    return { routes: [...result, ...missingExportVendorRoutes], clanReconciled, vendorReconciled: vendorReconciled + missingExportVendorRoutes.length, duplicatesMerged };
}
