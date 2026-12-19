import { createHash } from "node:crypto";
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
        ranks: { 1: PR.SYNDICATE_VOX_SOLARIS_RANK1, 2: PR.SYNDICATE_VOX_SOLARIS_RANK2 } },
    { exportKey: "ConclaveSyndicate", sourceId: "data:vendor/syndicate/conclave", standingSlug: "conclave",
        basePrereqs: [{ kind: "other", id: PR.HUB_RELAY }],
        ranks: { 3: PR.SYNDICATE_CONCLAVE_RANK3 } },
    { exportKey: "SolarisSyndicate", sourceId: "data:vendor/syndicate/solaris-united", standingSlug: "solaris-united",
        basePrereqs: [{ kind: "quest", id: PR.VOX_SOLARIS }, { kind: "other", id: PR.HUB_FORTUNA }],
        ranks: { 1: PR.SYNDICATE_SOLARIS_RANK1, 2: PR.SYNDICATE_SOLARIS_RANK2, 3: PR.SYNDICATE_SOLARIS_RANK3, 4: PR.SYNDICATE_SOLARIS_RANK4, 5: PR.SYNDICATE_SOLARIS_RANK5 } },
    { exportKey: "EntratiSyndicate", sourceId: "data:vendor/syndicate/entrati", standingSlug: "entrati",
        basePrereqs: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }, { kind: "other", id: PR.HUB_NECRALISK }],
        ranks: { 1: PR.SYNDICATE_ENTRATI_RANK1, 2: PR.SYNDICATE_ENTRATI_RANK2, 3: PR.SYNDICATE_ENTRATI_RANK3, 4: PR.SYNDICATE_ENTRATI_RANK4, 5: PR.SYNDICATE_ENTRATI_RANK5 } },
    { exportKey: "LibrarySyndicate", sourceId: "data:vendor/syndicate/cephalon-simaris", standingSlug: "cephalon-simaris",
        basePrereqs: [{ kind: "other", id: PR.HUB_RELAY }],
        ranks: {} },
];

const TRACKED_RANK_IDS = new Set<string>([...Object.values(PR), ...FACTION_OFFER_RANK_IDS]);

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
    const recipeSha = createHash("sha256").update(inputs.recipeBytes).digest("hex");
    const exportSyndicates = JSON.parse(inputs.syndicateBytes.toString("utf8")) as Record<string, ExportSyndicate>;
    const syndicateSha = createHash("sha256").update(inputs.syndicateBytes).digest("hex");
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
                const equivalentSource =
                    route.sourceId.startsWith("data:syndicate/holdfasts/") ? "data:vendor/syndicate/the-holdfasts"
                    : route.sourceId === "data:vendor/sanctum/loid" ? "data:vendor/syndicate/necraloid"
                    : route.sourceId === "data:vendor/fortuna/smokefinger" ? "data:vendor/syndicate/solaris-united"
                    : route.sourceId;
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

        if (!isProtected(route) && !isAlreadyComplete(route) && route.sourceKind === "vendor") {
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
                    const exportEvidence: SourceEvidence = {
                        source: "public-export", dataset: "Warframe Public Export: ExportSyndicates.json",
                        recordPath: favour.storeItem, recordKey: syndicateSha,
                        field: "favours standingCost, creditsCost and requiredLevel", sourceUrl: EXPORT_URL, confidence: "verified",
                    };
                    vendorReconciled++;
                    result.push({
                        ...route,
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
                        evidence: [...route.evidence.filter(e => e.dataset !== exportEvidence.dataset), exportEvidence],
                    });
                    continue;
                }
            }
        }

        result.push(route);
    }

    return { routes: result, clanReconciled, vendorReconciled, duplicatesMerged };
}
