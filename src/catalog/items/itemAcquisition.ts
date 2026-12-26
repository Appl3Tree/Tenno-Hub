import { SYNDICATE_VENDOR_CATALOG, type SyndicateCostLine } from "../../domain/catalog/syndicates/syndicateVendorCatalog";
import { exactOfferingIdentity } from "../../domain/syndicates/offeringIdentityCandidates";
import { canonicalizeVendorSourceId, getSyndicateAcquisitionRoutes, type SyndicateAcquisitionRoute } from "../../domain/syndicates/vendorAcquisition";

import {
    evaluateCatalogRecordEligibility,
    formatPlayerAuthoritativeDisposition,
    type CatalogRecordEligibility,
} from "../../domain/catalog/acquisitionEligibility";
import { getCanonicalCatalogId } from "../../domain/catalog/catalogIdentity";
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import { fetchAcquisitionAssetJson, getActiveAcquisitionManifest } from "../../domain/items/acquisitionAssetManifest";
import {
    loadVerifiedAcquisitionBucket,
    normalizeAcquisitionRouteVendorIds,
} from "../../domain/items/acquisitionBucketLoader";
import { alternateCatalogPrefixId } from "../../domain/items/acquisitionDispositionSnapshot";
import type { AcquisitionRoute, NormalizedAcquisitionRouteDataset } from "../../domain/items/normalizedFarmingData";
import ROUTE_SOURCE_INDEX_JSON from "../../data/_generated/acquisition-route-sources.v2.auto.json";
import { acquisitionBucketForId } from "../../domain/items/acquisitionRouteBuckets";

export type AcquisitionDef = {
    sources: string[];
    routes: AcquisitionRoute[];
};

const normalizedRouteDatasetPromiseByVersion = new Map<string, Promise<NormalizedAcquisitionRouteDataset>>();

function normalizeSources(rawSources: unknown): string[] {
    const sources = Array.isArray(rawSources) ? rawSources : [];
    const normalized = sources
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
        .map((value) => value.trim());

    return Array.from(new Set(normalized)).sort((a, b) => a.localeCompare(b));
}

// The compact index and its derived lookups are bundled JS, not fetched manifest assets.
const ACQUISITION_BY_CATALOG_ID: Record<string, AcquisitionDef | null> = Object.create(null);
const routeIndex = ROUTE_SOURCE_INDEX_JSON as {
    sourcePool: string[];
    byCatalogId: Record<string, number[]>;
    canonicalByCatalogId?: Record<string, string>;
};
let reverseAliasKeysByCanonical: Map<string, string[]> | null = null;

function ensureReverseAliasMap(): Map<string, string[]> {
    if (reverseAliasKeysByCanonical) return reverseAliasKeysByCanonical;
    const map = new Map<string, string[]>();
    if (routeIndex.canonicalByCatalogId) {
        for (const [rawKey, mapped] of Object.entries(routeIndex.canonicalByCatalogId)) {
            const canon = getCanonicalCatalogId(mapped);
            const list = map.get(canon);
            if (list) list.push(rawKey);
            else map.set(canon, [rawKey]);
        }
    }
    reverseAliasKeysByCanonical = map;
    return map;
}

function getLazyAcquisitionDef(canonicalId: string): AcquisitionDef | null {
    if (Object.prototype.hasOwnProperty.call(ACQUISITION_BY_CATALOG_ID, canonicalId)) {
        return ACQUISITION_BY_CATALOG_ID[canonicalId] ?? null;
    }
    const candidateKeys = new Set<string>([canonicalId]);
    const alt = alternatePrefixCatalogId(canonicalId);
    if (alt && getCanonicalCatalogId(routeIndex.canonicalByCatalogId?.[alt] ?? alt) === canonicalId) {
        candidateKeys.add(alt);
    }
    const reverseAliases = ensureReverseAliasMap().get(canonicalId);
    if (reverseAliases) {
        for (const rawKey of reverseAliases) candidateKeys.add(rawKey);
    }

    const collected: string[] = [];
    for (const key of candidateKeys) {
        const indices = routeIndex.byCatalogId[key];
        if (!indices) continue;
        for (let i = 0; i < indices.length; i += 1) {
            const rawSource = routeIndex.sourcePool[indices[i]!];
            if (rawSource) collected.push(canonicalizeVendorSourceId(rawSource));
        }
    }
    const sources = collected.length > 0 ? normalizeSources(collected) : [];
    const def = sources.length > 0 ? { sources, routes: [] } : null;
    ACQUISITION_BY_CATALOG_ID[canonicalId] = def;
    return def;
}

export function loadNormalizedAcquisitionRouteDataset(): Promise<NormalizedAcquisitionRouteDataset> {
    const manifest = getActiveAcquisitionManifest();
    const version = manifest.manifestVersion;
    let pending = normalizedRouteDatasetPromiseByVersion.get(version);
    if (!pending) {
        pending = fetchAcquisitionAssetJson("routes", undefined, manifest).then((payload) => {
            if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
                throw new Error("Normalized acquisition route snapshot has an invalid root.");
            }
            const record = payload as Record<string, unknown>;
            if (record.schemaVersion !== 2 || !Array.isArray(record.sources) || !Array.isArray(record.acquisitionRoutes)) {
                throw new Error("Normalized acquisition route snapshot has an unsupported schema.");
            }
            return payload as NormalizedAcquisitionRouteDataset;
        }).catch((error: unknown) => {
            normalizedRouteDatasetPromiseByVersion.delete(version);
            throw error;
        });
        normalizedRouteDatasetPromiseByVersion.set(version, pending);
    }
    return pending;
}

function canonicalSourceId(sourceId: string): string {
    return canonicalizeVendorSourceId(sourceId);
}

export const alternatePrefixCatalogId = alternateCatalogPrefixId;

function hasCatalogAcquisition(canonicalId: string, requestedId: string): boolean {
    return Boolean(
        getLazyAcquisitionDef(canonicalId) ||
            routeIndex.byCatalogId[canonicalId] ||
            routeIndex.byCatalogId[requestedId] ||
            getSyndicateAcquisitionRoutes(canonicalId).length,
    );
}

/** A verified route alias can share routes without sharing crafting or disposition identity. */
function resolveAcquisitionCatalogId(requested: string, exactId: string): string {
    const mapped = routeIndex.canonicalByCatalogId?.[requested] ?? routeIndex.canonicalByCatalogId?.[exactId];
    const canonical = mapped ? getCanonicalCatalogId(mapped) : exactId;
    if (hasCatalogAcquisition(canonical, requested)) return canonical;
    const alternate = alternatePrefixCatalogId(exactId);
    if (!alternate) return canonical;
    const alternateCanonical = getCanonicalCatalogId(routeIndex.canonicalByCatalogId?.[alternate] ?? alternate);
    return hasCatalogAcquisition(alternateCanonical, alternate) ? alternateCanonical : canonical;
}

type AcquisitionIdentity = Pick<CatalogRecordEligibility, "canShowAcquisitionRoutes" | "authoritativeDisposition"> & {
    catalogId: string;
    routeCatalogId: string;
};


export function resolveAcquisitionIdentity(catalogId: string): AcquisitionIdentity {
    const requested = catalogId.trim();
    const exact = evaluateCatalogRecordEligibility(requested);
    const routeCatalogId = exact.canShowAcquisitionRoutes
        ? resolveAcquisitionCatalogId(requested, exact.canonicalId)
        : exact.canonicalId;
    const eligibility = routeCatalogId === exact.canonicalId ? exact : evaluateCatalogRecordEligibility(routeCatalogId);
    return {
        catalogId: exact.canonicalId,
        routeCatalogId,
        canShowAcquisitionRoutes: eligibility.canShowAcquisitionRoutes,
        authoritativeDisposition: formatPlayerAuthoritativeDisposition(eligibility),
    };
}


function vendorCurrencyId(route: SyndicateAcquisitionRoute): string {
    return `currency:standing/${route.syndicateId.replace(/^syndicate_/, "").replaceAll("_", "-")}`;
}

let offeringQuantityByCostsRef: WeakMap<readonly SyndicateCostLine[], number> | null = null;

function getOfferingQuantityByCostsRef(): WeakMap<readonly SyndicateCostLine[], number> {
    if (offeringQuantityByCostsRef) return offeringQuantityByCostsRef;
    const map = new WeakMap<readonly SyndicateCostLine[], number>();
    for (const syndicate of SYNDICATE_VENDOR_CATALOG) {
        const vendors = syndicate.vendors?.length
            ? syndicate.vendors
            : [{ offerings: syndicate.offerings ?? [] }];
        for (const vendor of vendors) {
            for (const offering of vendor.offerings) {
                if (typeof offering.quantityGranted === "number" && Number.isInteger(offering.quantityGranted) && offering.quantityGranted > 0) {
                    map.set(offering.costs, offering.quantityGranted);
                }
            }
        }
    }
    offeringQuantityByCostsRef = map;
    return map;
}

function resolveVendorOfferQuantity(route: SyndicateAcquisitionRoute & { quantityGranted?: number }): { quantity: number; explicit: boolean } {
    if (typeof route.quantityGranted === "number" && Number.isInteger(route.quantityGranted) && route.quantityGranted > 0) {
        return { quantity: route.quantityGranted, explicit: true };
    }
    const fromCatalog = getOfferingQuantityByCostsRef().get(route.costs);
    if (typeof fromCatalog === "number" && Number.isInteger(fromCatalog) && fromCatalog > 0) {
        return { quantity: fromCatalog, explicit: true };
    }
    return { quantity: 1, explicit: false };
}

function formatRawCostFallback(cost: SyndicateCostLine): string {
    if (cost.kind === "standing") return `standing:${cost.amount}`;
    if (cost.kind === "credits") return `credits:${cost.amount}`;
    if (cost.kind === "item") return `item:${cost.name}:${cost.qty}`;
    if (cost.kind === "currency") return `currency:${cost.name}:${cost.amount}`;
    return `other:${cost.label}:${cost.amount ?? "unknown"}`;
}

function formatVendorPaymentFingerprint(
    costs: ReadonlyArray<{ currencyId: string | null; amount: number | null }>,
    rawCosts?: readonly SyndicateCostLine[],
): string {
    if (costs.length === 0) {
        if (!rawCosts?.length) return "free";
        return rawCosts.map(formatRawCostFallback).sort((a, b) => a.localeCompare(b)).join("+");
    }
    return costs
        .map((cost, index) => {
            const rawFallback = rawCosts?.[index] ? formatRawCostFallback(rawCosts[index]!) : "unmapped";
            return `${cost.currencyId ?? rawFallback}:${cost.amount ?? "unknown"}`;
        })
        .sort((a, b) => a.localeCompare(b))
        .join("+");
}

function extractRoutePaymentTerms(route: Pick<AcquisitionRoute, "costs" | "inputs">): Array<{ currencyId: string | null; amount: number | null }> {
    const terms: Array<{ currencyId: string | null; amount: number | null }> = [];
    for (const cost of route.costs) {
        terms.push({ currencyId: cost.currencyId, amount: cost.amount });
    }
    for (const input of route.inputs) {
        terms.push({ currencyId: input.itemId, amount: input.count });
    }
    return terms.sort((a, b) =>
        `${a.currencyId ?? ""}:${a.amount ?? ""}`.localeCompare(`${b.currencyId ?? ""}:${b.amount ?? ""}`),
    );
}

function formatRoutePaymentSignature(route: Pick<AcquisitionRoute, "costs" | "inputs">): string {
    const terms = extractRoutePaymentTerms(route);
    if (!terms.length) return "";
    return terms.map((term) => `${term.currencyId ?? "unknown"}:${term.amount ?? "unknown"}`).join("+");
}

function canonicalVendorComparisonSourceId(sourceId: string): string {
    const canonical = canonicalSourceId(sourceId);
    if (canonical === "data:vendor/cetus/nakak/operational-supply") return "data:vendor/syndicate/operational-supply";
    return canonical;
}

function normalizedRouteMatchesVendor(norm: AcquisitionRoute, synRoute: AcquisitionRoute, rawSyn: SyndicateAcquisitionRoute): boolean {
    if (canonicalVendorComparisonSourceId(norm.sourceId) === canonicalVendorComparisonSourceId(synRoute.sourceId)) {
        return true;
    }
    if (norm.sourceId.startsWith("data:vendor/tau/")) {
        if (norm.context.vendorId && norm.context.vendorId === rawSyn.vendorId) return true;
        if (norm.sourceId === "data:vendor/tau/vyathan" && rawSyn.syndicateId === "syndicate_fornax_alliance") return true;
        if (norm.sourceId.startsWith("data:vendor/tau/catulast/") && rawSyn.syndicateId === "syndicate_cleaving_glaive" && rawSyn.vendorId === "catulast") return true;
        if (norm.sourceId === "data:vendor/tau/chief-neressh" && rawSyn.syndicateId === "syndicate_cleaving_glaive" && rawSyn.vendorId === "chief_neressh") return true;
        if (norm.sourceId === "data:vendor/tau/takkatamma" && rawSyn.syndicateId === "syndicate_fornax_alliance" && rawSyn.vendorId === "takkatamma") return true;
    }
    return false;
}

function isSynthesizedOfferCoveredByNormalized(
    synRoute: AcquisitionRoute,
    rawSyn: SyndicateAcquisitionRoute,
    hasExplicitQuantity: boolean,
    normalizedRoutes: readonly AcquisitionRoute[],
    vendorOfferCount: number,
): boolean {
    const synQty = synRoute.quantityMin ?? 1;
    const synTerms = extractRoutePaymentTerms(synRoute);
    const synPaymentSig = formatRoutePaymentSignature(synRoute);

    for (const norm of normalizedRoutes) {
        if (!normalizedRouteMatchesVendor(norm, synRoute, rawSyn)) continue;
        const normQty = norm.quantityMin ?? 1;
        const normTerms = extractRoutePaymentTerms(norm);
        const normPaymentSig = formatRoutePaymentSignature(norm);

        // Exact offer signature match: same vendor + same quantity + exact same sorted payment terms.
        if (normQty === synQty && normPaymentSig !== "" && normPaymentSig === synPaymentSig) {
            return true;
        }

        // If the syndicate catalog entry did not specify an explicit bundle quantity (defaulted to 1),
        // an exact non-null payment match on the same vendor (e.g. 5 Nitain for 15 Cred, 14,000 Kuva for 75 Fergolyte)
        // represents the same single vendor offer with the normalized route carrying the authoritative payout count.
        if (
            !hasExplicitQuantity
            && normPaymentSig !== ""
            && normPaymentSig === synPaymentSig
            && normTerms.every((term) => term.currencyId !== null && term.amount !== null)
        ) {
            return true;
        }

        // Partially-known bucket vendor route (e.g. Tau per-NPC bucket routes with verified currencyId and null amount)
        // covering the exact same item + vendor + quantity + currency set.
        if (
            normQty === synQty
            && normTerms.length > 0
            && normTerms.length === synTerms.length
            && normTerms.every((term, idx) =>
                term.currencyId !== null
                && term.currencyId === synTerms[idx]?.currencyId
                && (term.amount === null || term.amount === synTerms[idx]?.amount),
            )
        ) {
            return true;
        }

        // Unpriced single-offer normalized vendor route already representing the sole offer from this vendor.
        if (
            vendorOfferCount === 1
            && normQty === synQty
            && normTerms.length === 0
            && (norm.sourceKind === "vendor" || norm.sourceKind === "nightwave")
            && !(norm.chance.kind === "unknown")
        ) {
            return true;
        }
        if (
            vendorOfferCount === 1
            && normQty === synQty
            && normTerms.length === 0
            && (norm.costsDisposition === "none" || norm.costsDisposition === "unknown")
            && (norm.sourceKind === "vendor" || norm.sourceKind === "nightwave")
            && !norm.context.variant?.includes("Pack")
        ) {
            return true;
        }
    }
    return false;
}

export function synthesizeVendorRoute(catalogId: string, route: SyndicateAcquisitionRoute & { quantityGranted?: number }): AcquisitionRoute {
    const { quantity } = resolveVendorOfferQuantity(route);
    const costs = route.costs.flatMap((cost) => {
        if (cost.kind === "standing") return [{ currencyId: vendorCurrencyId(route), amount: cost.amount }];
        if (cost.kind === "credits") return [{ currencyId: "currency:credits", amount: cost.amount }];
        if (cost.kind === "item" || cost.kind === "currency") {
            const amount = cost.kind === "item" ? cost.qty : cost.amount;
            const currencyId = cost.name === "Nightwave Cred"
                ? "currency:nightwave-cred"
                : cost.name === "Judgement Points"
                    ? "currency:judgement-points"
                    : exactOfferingIdentity(cost.name) ?? null;
            return [{ currencyId, amount }];
        }
        return [];
    });
    const costsDisposition = costs.length === route.costs.length && costs.every((cost) => cost.currencyId !== null)
        ? "known"
        : costs.length ? "partially-known" : "unknown";
    const paymentKey = formatVendorPaymentFingerprint(costs, route.costs);
    return {
        id: `route:syndicate/${route.syndicateId}/${route.vendorId}/${catalogId}/x${quantity}/${paymentKey}`,
        rewardItemId: catalogId as CatalogId,
        rewardAlias: {
            value: catalogId.split("/").pop() ?? catalogId,
            scope: "exact-source",
            sourceDataset: "syndicates/vendor-catalog",
            rationale: "The catalog offering resolves to this exact catalog item.",
            evidence: { source: "maintainer", dataset: "syndicates/vendor-catalog", recordPath: catalogId.slice(catalogId.indexOf(":") + 1), confidence: "verified" },
        },
        sourceId: canonicalSourceId(route.sourceId),
        sourceKind: "vendor",
        context: { vendorId: canonicalSourceId(route.sourceId), variant: route.vendorName },
        quantityMin: quantity,
        quantityMax: quantity,
        chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none",
        inputs: [],
        costsDisposition,
        costs,
        prerequisitesDisposition: route.prerequisiteIds.length ? "known" : "none",
        prerequisites: route.prerequisiteIds.map((id) => ({ kind: "other", id })),
        availability: "available",
        evidence: [{ source: "maintainer", dataset: "syndicates/vendor-catalog", recordKey: route.vendorId, confidence: "verified" }],
    };
}

export function getAcquisitionByCatalogId(catalogId: CatalogId): AcquisitionDef | null {
    const requested = catalogId.trim();
    const { routeCatalogId: canonical, canShowAcquisitionRoutes } = resolveAcquisitionIdentity(requested);
    if (!canShowAcquisitionRoutes) return null;
    const existing = getLazyAcquisitionDef(canonical) ?? getLazyAcquisitionDef(requested);
    const sources = normalizeSources([
        ...(existing?.sources ?? []).map(canonicalSourceId),
        ...getSyndicateAcquisitionRoutes(canonical).map((route) => canonicalSourceId(route.sourceId)),
    ]);
    return sources.length ? { sources, routes: existing?.routes ?? [] } : null;
}

/** Match supplemented offers against the same authoritative route snapshot served to the browser. */
export function getVendorAcquisitionSupplements(canonical: string, normalizedRoutes: readonly AcquisitionRoute[]): AcquisitionRoute[] {
    const vendorRoutes = getSyndicateAcquisitionRoutes(canonical);

    const offerCountByVendorSource = new Map<string, number>();
    for (const vendorRoute of vendorRoutes) {
        const key = `${canonicalVendorComparisonSourceId(vendorRoute.sourceId)}|${vendorRoute.vendorId}`;
        offerCountByVendorSource.set(key, (offerCountByVendorSource.get(key) ?? 0) + 1);
    }

    const seenSynthesizedOffers = new Set<string>();
    const synthesized: AcquisitionRoute[] = [];
    for (const vendorRoute of vendorRoutes) {
        const { explicit } = resolveVendorOfferQuantity(vendorRoute);
        const candidate = synthesizeVendorRoute(canonical, vendorRoute);
        const vendorKey = `${canonicalVendorComparisonSourceId(vendorRoute.sourceId)}|${vendorRoute.vendorId}`;
        const offerSig = `${canonicalVendorComparisonSourceId(candidate.sourceId)}|${candidate.quantityMin ?? 1}|${formatRoutePaymentSignature(candidate) || formatVendorPaymentFingerprint(candidate.costs, vendorRoute.costs)}`;
        if (seenSynthesizedOffers.has(offerSig)) continue;
        if (isSynthesizedOfferCoveredByNormalized(
            candidate,
            vendorRoute,
            explicit,
            normalizedRoutes,
            offerCountByVendorSource.get(vendorKey) ?? 1,
        )) {
            continue;
        }
        seenSynthesizedOffers.add(offerSig);
        synthesized.push(candidate);
    }
    return synthesized;
}

export async function getAcquisitionRoutesByCatalogId(catalogId: CatalogId, manifest = getActiveAcquisitionManifest()): Promise<readonly AcquisitionRoute[]> {
    const requested = catalogId.trim();
    const { routeCatalogId: canonical, canShowAcquisitionRoutes } = resolveAcquisitionIdentity(requested);
    if (!canShowAcquisitionRoutes) return [];
    const hasBucketRoutes = Boolean(
        getLazyAcquisitionDef(canonical) || routeIndex.byCatalogId[canonical] || routeIndex.byCatalogId[requested],
    );
    const bucketRoutes = hasBucketRoutes ? await loadVerifiedAcquisitionBucket(acquisitionBucketForId(canonical), manifest) : null;
    const routes = bucketRoutes?.get(canonical)?.map(normalizeAcquisitionRouteVendorIds) ?? [];
    const vendorRoutes = getVendorAcquisitionSupplements(canonical, routes);
    return vendorRoutes.length ? routes.concat(vendorRoutes) : routes;
}
