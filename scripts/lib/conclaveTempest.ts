import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { SY } from "../../src/domain/ids/syndicateIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { hasVerifiedWikiVendorTable } from "../../src/domain/items/wikiVendorOfferFacts";
import snapshot from "../data/wiki-conclave-tempest.v1.json";
import { researchFingerprint } from "./researchFingerprint";

const originalSource = "data:conclave/tempest";
const vendorSource = "data:vendor/syndicate/conclave";
const promotionSource = "data:conclave/tempest";
const tempestStage = "Conclave, Tempest";
const legacyTempestTable = "syndicates/Conclave/" + tempestStage;
const promotionPrefix = "route:conclave-tempest-promotion/";
const promotionStage = "Rank 3 promotion";
const promotionWindow = "One-time promotion reward";
const promotionChoice = "Choose one eligible Tempest-rank mod or sigil when promoted. Only one reward can be claimed.";
const evidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Conclave",
    sourceUrl: "https://wiki.warframe.com/w/Conclave?oldid=" + snapshot.revision,
    field: "Tempest offers and one-time promotion choice", confidence: "verified" };
const idFor = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 24);
const isPromotionChoice = (itemId: string) => itemId.startsWith("mods:/Lotus/Powersuits/")
    || itemId.startsWith("items:/Lotus/Upgrades/Skins/Sigils/SyndicateSigilConclave");

export interface ConclaveTempestCrosswalkEntry {
    original: AcquisitionRoute;
    targetId: string;
    fingerprint: string;
}

export function reconcileConclaveTempest(routes: readonly AcquisitionRoute[]) {
    const originals = routes.filter(r => r.sourceId === originalSource && r.id.startsWith("local-route:"));
    if (originals.length !== 29) throw new Error("Review Conclave Tempest projections.");
    const removed: ConclaveTempestCrosswalkEntry[] = [];
    const replacements = new Map<string, AcquisitionRoute>();
    const promotions: AcquisitionRoute[] = [];
    for (const original of originals) {
        const offer = snapshot.offers.filter(o => o.name === original.rewardAlias.value);
        const vendors = routes.filter(r => r.rewardItemId === original.rewardItemId && r.sourceId === vendorSource);
        const vendor = vendors[0];
        if (offer.length !== 1 || vendors.length !== 1 || !vendor || original.sourceKind !== "vendor"
            || original.context.locationLabel !== tempestStage || original.costs.length || original.inputs.length
            || vendor.costs.length !== 1 || vendor.costs[0]?.currencyId !== "currency:standing/conclave"
            || vendor.costs[0]?.amount !== offer[0]!.standing || vendor.context.tableId !== legacyTempestTable
            || routes.some(r => r.rewardItemId === original.rewardItemId && r.id.startsWith(promotionPrefix)))
            throw new Error("Review Conclave offer: " + original.rewardAlias.value);
        const target: AcquisitionRoute = { ...vendor, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "none", inputs: [],
            costsDisposition: "known", prerequisitesDisposition: "known",
            prerequisites: [{ kind: "syndicate-rank", id: PR.SYNDICATE_CONCLAVE_RANK3 }],
            availability: "available", evidence: [...vendor.evidence, evidence] };
        replacements.set(vendor.id, target);
        removed.push({ original, targetId: vendor.id, fingerprint: researchFingerprint(original) });
        if (isPromotionChoice(original.rewardItemId)) promotions.push(AcquisitionRouteSchema.parse({ ...target,
            id: promotionPrefix + idFor(original.rewardItemId), sourceId: promotionSource, sourceKind: "other",
            context: { locationLabel: "Conclave", stageLabel: promotionStage, availabilityWindow: promotionWindow,
                variant: promotionChoice },
            costsDisposition: "none", costs: [], availability: "unknown", evidence: [evidence],
        }));
    }
    const removedIds = new Set(removed.map(r => r.original.id));
    return { routes: [...routes.filter(r => !removedIds.has(r.id)).map(r => replacements.get(r.id) ?? r), ...promotions],
        removed: removed.sort((a, b) => a.original.id.localeCompare(b.original.id, "en")) };
}

export function buildConclaveTempestReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.id.startsWith(promotionPrefix)
        || r.sourceId === vendorSource && r.evidence.some(e => e.field === evidence.field))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|conclave-tempest", itemId: r.rewardItemId, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "conclave-tempest", status: "in progress",
            nextAction: "Verify item-level alternatives and whether the one-time promotion reward was claimed.",
        }));
}

function auditTempestPayout(route: AcquisitionRoute) {
    const rank = route.prerequisites[0];
    const atTempest = rank?.kind === "syndicate-rank" && (rank.id === SY.CONCLAVE && rank.minimum === snapshot.rank
        || rank.id === PR.SYNDICATE_CONCLAVE_RANK3 && rank.minimum === undefined);
    if (!atTempest || route.prerequisitesDisposition !== "known" || route.prerequisites.length !== 1
        || route.quantityMin !== 1 || route.quantityMax !== 1 || route.inputDisposition !== "none" || route.inputs.length
        || route.chance.kind !== "known" || route.chance.value !== 1 || route.chance.semantics !== "guaranteed"
        || !route.evidence.some(e => e.source === evidence.source && e.sourceUrl === evidence.sourceUrl
            && e.field === evidence.field && e.confidence === "verified"))
        throw new Error("Invalid Conclave Tempest payout: " + route.id);
}

function hasTempestVendorScope(route: AcquisitionRoute) {
    // The vendor overlay replaces the WFCD rank table with a pinned listing.
    return route.context.tableId === legacyTempestTable
        || (route.context.tableId?.startsWith("wiki-vendors/Conclave/") === true
            && route.context.stageLabel === tempestStage && route.context.vendorId === vendorSource
            && hasVerifiedWikiVendorTable(route));
}

export function auditConclaveTempest(routes: readonly AcquisitionRoute[], removed: readonly ConclaveTempestCrosswalkEntry[]) {
    const reviewedItems = new Set(removed.map(e => e.original.rewardItemId));
    if (removed.length !== 29 || reviewedItems.size !== 29 || new Set(removed.map(e => e.original.rewardAlias.value)).size !== 29
        || routes.some(r => r.sourceId === originalSource && (r.id.startsWith("local-route:") || !reviewedItems.has(r.rewardItemId))
            || r.id.startsWith(promotionPrefix) && r.sourceId !== promotionSource))
        throw new Error("Stale Conclave crosswalk.");
    for (const entry of removed) {
        const { original } = entry;
        const vendors = routes.filter(r => r.rewardItemId === original.rewardItemId && r.sourceId === vendorSource);
        const target = vendors[0];
        const offer = snapshot.offers.find(o => o.name === original.rewardAlias.value);
        const promotion = routes.filter(r => r.rewardItemId === original.rewardItemId && r.sourceId === promotionSource);
        if (vendors.length !== 1 || !target || target.id !== entry.targetId || target.sourceKind !== "vendor" || !offer
            || target.rewardAlias.value !== offer.name || !hasTempestVendorScope(target) || target.availability !== "available"
            || target.costsDisposition !== "known" || target.costs.length !== 1
            || target.costs[0]?.currencyId !== "currency:standing/conclave" || target.costs[0]?.amount !== offer.standing
            || original.sourceId !== originalSource || researchFingerprint(original) !== entry.fingerprint
            || promotion.length !== (isPromotionChoice(original.rewardItemId) ? 1 : 0)
            || promotion.some(p => p.id !== promotionPrefix + idFor(original.rewardItemId)
                || p.sourceKind !== "other" || p.availability !== "unknown"
                || p.repeatability !== undefined && p.repeatability !== "one-time"
                || p.context.stageLabel !== promotionStage || p.context.variant !== promotionChoice
                || p.context.availabilityWindow !== promotionWindow || p.costsDisposition !== "none" || p.costs.length))
            throw new Error("Invalid Conclave crosswalk: " + original.rewardAlias.value);
        auditTempestPayout(target);
        for (const choice of promotion) auditTempestPayout(choice);
    }
}
