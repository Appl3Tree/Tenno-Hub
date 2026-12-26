import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { STAR_CHART_NODES } from "../../src/domain/catalog/starChart/nodes";
import pools from "../data/region-resource-pools.v1.json";
import {
    appendAdditionalRegionalMissionPickups,
    createCatalogResolverContext,
    enumerateIndependentRegionalMissionPickups,
    type IndependentOpportunityOccurrence,
} from "../buildIndependentSourcesToItemsInventory";
import { loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { isRegionalResourceMission, regionalResourceSourceId } from "./regionResourceMission";
import { MERROW_NODE_ID, MERROW_STAGE_LABEL } from "./judgementPointsAcquisition";

export interface AuditRegionalResourceFactsOptions {
    independentPickups?: readonly IndependentOpportunityOccurrence[];
}

const LEGACY_VENUS_URL = "https://wiki.warframe.com/w/Navigation";
const LEGACY_VENUS_FIELD = "Venus regional resource identities";
const LEGACY_TABLE_FIELD = "Calculated regional selection rates and pickup quantities";
const SELECTION_LOCATOR = "Region Resource#Calculated_Drop_Chances";
const MEMBERSHIP_LOCATOR_PREFIX = "Module:Missions/data :: MissionDetails (";
const LEGACY_VENUS_QUANTITIES: Readonly<Record<string, readonly [number, number]>> = {
    "items:/Lotus/Types/Items/MiscItems/AlloyPlate": [50, 150],
    "items:/Lotus/Types/Items/MiscItems/PolymerBundle": [40, 75],
    "items:/Lotus/Types/Items/MiscItems/Circuits": [35, 50],
    "items:/Lotus/Types/Items/Research/EnergyFragment": [1, 1],
};

/** Load exact independent RegionalMissionPickups proofs (base + additional memberships) from retained local sources. */
export function loadIndependentRegionalMissionPickups(
    repoRoot = process.cwd(),
): IndependentOpportunityOccurrence[] {
    const corpusDir = path.join(repoRoot, ".cache/online-acquisition-corpus");
    const peDir = path.join(repoRoot, "external/warframe-public-export-plus/raw");
    const dictPath = path.join(peDir, "dict.en.json");
    const regionsPath = path.join(peDir, "ExportRegions.json");
    const keysPath = path.join(peDir, "ExportKeys.json");
    if (!existsSync(corpusDir) || !existsSync(dictPath) || !existsSync(regionsPath) || !existsSync(keysPath)) {
        return [];
    }
    const corpus = loadOnlineAcquisitionCorpus(corpusDir);
    if (!corpus) return [];
    const dict = JSON.parse(readFileSync(dictPath, "utf8")) as Record<string, string>;
    const exportRegions = JSON.parse(readFileSync(regionsPath, "utf8")) as Parameters<typeof enumerateIndependentRegionalMissionPickups>[0]["exportRegions"];
    const exportKeys = JSON.parse(readFileSync(keysPath, "utf8")) as Parameters<typeof appendAdditionalRegionalMissionPickups>[1]["exportKeys"];
    const resolver = createCatalogResolverContext({
        catalog: FULL_CATALOG, dict: {}, exportRecipes: {}, exportBoosterPacks: {}, exportCustoms: {}, exportFlavour: {},
        publicExportItemMaps: [], namedMods: new Map(),
    });
    const base = enumerateIndependentRegionalMissionPickups({ corpus, resolver, exportRegions, dict });
    const all = [...base];
    appendAdditionalRegionalMissionPickups(all, { corpus, resolver, existing: base, exportRegions, exportKeys, dict });
    return all;
}

function isLegacyExtractorRegionalPayout(route: AcquisitionRoute): boolean {
    return route.sourceKind === "other"
        && route.sourceId.startsWith("data:extractor/")
        && !route.context.nodeId
        && route.evidence.some(e => e.dataset === "Warframe Wiki: Extractor");
}

function isLegacyVenusEvidence(route: AcquisitionRoute, planetId: string | undefined, evidence: SourceEvidence): boolean {
    return planetId === "planet:venus"
        && route.chance.kind === "unknown"
        && evidence.source === "warframe-wiki"
        && evidence.dataset === "Warframe Wiki: Region Resource"
        && evidence.sourceUrl === LEGACY_VENUS_URL
        && evidence.field === LEGACY_VENUS_FIELD
        && evidence.confidence === "verified"
        && !evidence.locator;
}

function isLegacyTableEvidence(evidence: SourceEvidence): boolean {
    return evidence.source === "warframe-wiki"
        && evidence.dataset === "Warframe Wiki: Region Resource"
        && evidence.field === LEGACY_TABLE_FIELD
        && evidence.confidence === "inferred"
        && !evidence.locator;
}

function hasPinnedWikiEvidence(
    evidence: readonly SourceEvidence[],
    ref: { url: string; revision: string; sha256: string; locator: string; field: string },
): boolean {
    return evidence.some(e => e.source === "warframe-wiki"
        && e.confidence === "verified"
        && e.sourceUrl === ref.url
        && e.sourceRevision === `revid:${ref.revision}`
        && e.recordKey === ref.sha256
        && e.locator === ref.locator
        && e.field === ref.field);
}

function sameGateSet(actual: readonly { id: string }[], expectedIds: readonly string[]): boolean {
    const actualIds = actual.map(p => p.id);
    if (new Set(actualIds).size !== actualIds.length) return false;
    const expected = [...new Set(expectedIds)].sort();
    const sortedActual = [...actualIds].sort();
    return sortedActual.length === expected.length && sortedActual.every((id, idx) => id === expected[idx]);
}

function indexIndependentPickups(
    pickups: readonly IndependentOpportunityOccurrence[] | undefined,
): Map<string, IndependentOpportunityOccurrence> {
    const map = new Map<string, IndependentOpportunityOccurrence>();
    if (!pickups) return map;
    for (const occ of pickups) {
        if (occ.section !== "RegionalMissionPickups" || occ.resolutionStatus !== "resolved_exact"
            || !occ.canonicalId || !occ.regionalMissionEvidence) continue;
        const key = occ.canonicalId + "|" + occ.sourceId;
        if (map.has(key)) throw new Error("Duplicate independent regional mission pickup: " + key);
        map.set(key, occ);
    }
    return map;
}

function auditSourceBasedRegionalPickup(
    route: AcquisitionRoute,
    key: string,
    independentMap: ReadonlyMap<string, IndependentOpportunityOccurrence>,
): void {
    if (independentMap.size === 0) {
        throw new Error("Missing independent regional mission pickup proofs: " + key);
    }
    const occ = independentMap.get(key);
    const ev = occ?.regionalMissionEvidence;
    if (!occ || !ev || occ.chance === null || occ.triggerChance != null || occ.effectiveChance !== null) {
        throw new Error("Unproven regional mission pickup: " + key);
    }
    const entry = ev.itemEntry;
    const validInput = entry ? route.inputDisposition === "known" && route.inputs.length === 1
        && route.inputs[0]?.itemId === entry.itemId && route.inputs[0]?.count === entry.consumedOnCompletion
        : route.inputs.length === 0;
    if (entry && (route.sourceId !== MERROW_NODE_ID || route.context.stageLabel !== MERROW_STAGE_LABEL
        || route.availability !== "available" || route.repeatability !== "repeatable" || route.prerequisitesDisposition !== "known"
        || !route.prerequisites.some(gate => gate.kind === "item-balance" && gate.id === entry.itemId
            && gate.minimum === entry.minimumHeld))) {
        throw new Error("Merrow pickup gate or availability disagrees with independent proof: " + key);
    }
    if (route.context.locationLabel !== ev.locationLabel
        || route.context.stageLabel !== occ.stage
        || route.context.gameMode !== occ.gameMode
        || route.context.isEvent !== false
        || Boolean(route.context.rotation)
        || Boolean(route.context.difficulty)
        || route.costs.length > 0
        || !validInput) {
        throw new Error("Regional pickup context disagrees with independent proof: " + key);
    }
    const expectedMin = occ.parsed.quantity;
    const expectedMax = occ.parsed.quantityMax ?? occ.parsed.quantity;
    if (route.quantityMin !== expectedMin || route.quantityMax !== expectedMax) {
        throw new Error("Regional pickup quantity disagrees with independent proof: " + key);
    }
    if (route.chance.kind !== "conditional"
        || route.chance.semantics !== "table-slot"
        || route.chance.trigger.kind !== "unknown"
        || Math.abs(route.chance.value - occ.chance) > 1e-10) {
        throw new Error("Regional pickup chance disagrees with independent proof: " + key);
    }
    if (!sameGateSet(route.prerequisites, entry ? [...ev.prerequisiteIds, entry.itemId] : ev.prerequisiteIds)) {
        throw new Error("Regional pickup access gates disagree with independent proof: " + key);
    }
    const requiredRefs = [
        ["selection", ev.selection],
        ["membership", ev.membership],
        ["access", ev.access],
    ] as const;
    for (const [kind, ref] of requiredRefs) {
        if (!hasPinnedWikiEvidence(route.evidence, {
            url: ref.permanentUrl, revision: ref.revision, sha256: ref.sha256, locator: ref.locator, field: ref.excerpt,
        })) {
            throw new Error(`Regional pickup missing pinned ${kind} proof: ${key}`);
        }
    }
    for (const ref of occ.primarySources ?? []) {
        if (!hasPinnedWikiEvidence(route.evidence, {
            url: ref.url, revision: ref.revision, sha256: ref.sha256, locator: ref.locator, field: ref.excerpt ?? occ.rawReward,
        })) {
            throw new Error("Regional pickup missing pinned primary mode proof: " + key);
        }
    }
    if (occ.exportLocator && !route.evidence.some(e => e.source === "public-export"
        && e.confidence === "verified" && e.locator === occ.exportLocator)) {
        throw new Error("Regional pickup missing public-export node proof: " + key);
    }
}

/** Check regional mission pickups against independent source proofs or strict legacy regional tables. */
export function auditRegionalResourceFacts(
    routes: readonly AcquisitionRoute[],
    options: AuditRegionalResourceFactsOptions = {},
): void {
    const nodes = new Map(STAR_CHART_NODES.filter(isRegionalResourceMission).map(node => [regionalResourceSourceId(node), node]));
    const independentMap = indexIndependentPickups(options.independentPickups);
    const seen = new Set<string>();
    const tables = new Map(Object.entries(pools.pools).map(([id, row]) => [id, row]));
    for (const route of routes) {
        if (route.evidence.some(e => e.field === "Container Region Resource trigger and table selection")) continue;
        if (route.id.startsWith("route:regional-boss-resource/") || route.id.startsWith("route:regional-enemy-resource/")
            || route.id.startsWith("route:ambulas-regional-resource/") || route.id.startsWith("route:quest-boss-regional-resource/") || route.id.startsWith("route:raptor-regional-resource/")) continue;
        const regionEvidence = route.evidence.filter(e => e.dataset === "Warframe Wiki: Region Resource");
        if (regionEvidence.length === 0) continue;
        if (isLegacyExtractorRegionalPayout(route)) continue;
        const key = route.rewardItemId + "|" + route.sourceId;
        if (seen.has(key)) throw new Error("Duplicate regional pickup: " + key);
        seen.add(key);
        if (route.sourceKind !== "mission" || route.context.nodeId !== route.sourceId)
            throw new Error("Invalid regional pickup mission: " + key);

        const node = nodes.get(route.sourceId);
        const claimsPinnedRegionalProof = route.evidence.some(e =>
            e.locator === SELECTION_LOCATOR || Boolean(e.locator?.startsWith(MEMBERSHIP_LOCATOR_PREFIX)));
        const claimsNonLegacyVerifiedTag = regionEvidence.some(e =>
            e.confidence === "verified" && !isLegacyVenusEvidence(route, node?.planetId, e));
        const requiresSourceProof = route.id.startsWith("route:verified-primary-payout/")
            || claimsPinnedRegionalProof
            || !node
            || (node.planetId === "planet:venus" && route.chance.kind !== "unknown")
            || claimsNonLegacyVerifiedTag;

        if (requiresSourceProof) {
            auditSourceBasedRegionalPickup(route, key, independentMap);
            continue;
        }

        if (node.planetId === "planet:venus") {
            const quantity = LEGACY_VENUS_QUANTITIES[route.rewardItemId];
            if (!quantity || route.context.locationLabel !== "Venus" || route.chance.kind !== "unknown"
                || route.quantityMin !== quantity[0] || route.quantityMax !== quantity[1]
                || !regionEvidence.some(e => isLegacyVenusEvidence(route, node.planetId, e)))
                throw new Error("Unverified Venus pickup: " + key);
            continue;
        }
        const table = tables.get(node.planetId);
        const row = table?.slice(1).find(entry => Array.isArray(entry)
            && "items:/Lotus/Types/" + (pools.ids as Record<string, string>)[String(entry[0])] === route.rewardItemId);
        if (!table || !Array.isArray(row) || route.context.locationLabel !== table[0]
            || route.quantityMin !== row[1] || route.quantityMax !== row[2]
            || route.chance.kind !== "conditional" || route.chance.semantics !== "table-slot"
            || route.chance.trigger.kind !== "unknown"
            || Math.abs(route.chance.value - Number(row[3]) / 100) > 1e-10
            || !regionEvidence.some(isLegacyTableEvidence))
            throw new Error("Regional pickup disagrees with pinned table: " + key);
    }
}
