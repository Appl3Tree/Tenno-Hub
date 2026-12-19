import { createHash } from "node:crypto";
import { grandmotherFixedOffer } from "./grandmotherFixedOffers";
import { SY, type SyndicateId } from "../../src/domain/ids/syndicateIds";
import { PR } from "../../src/domain/ids/prereqIds";
import vendorIdentities from "../data/vendor-identity-crosswalk.v1.json";
import grandmotherDecorations from "../data/grandmother-decoration-offers.v1.json";
import { SYNDICATE_VENDOR_CATALOG, type SyndicateCostLine } from "../../src/domain/catalog/syndicates/syndicateVendorCatalog";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { resolveExactCatalogAlias, type CatalogAliasCandidate } from "./normalizedAcquisitionRoutes";
import offeringIdentities from "../../src/data/_generated/syndicate-offering-identities.auto.json";
import { getProductionRecipesForBlueprint } from "../../src/domain/items/productionFarmingRecipes";

type SourceRecord = { id: string; label: string; type: string; prereqIds?: string[] };
type VendorRouteSource = {
    syndicateId: SyndicateId;
    vendorId: string | null;
    sourceId: string;
    dataset: string;
    recordKey: string;
    sourceUrl: string;
    field: string;
    offeringType?: "nightwave-alt-helmet" | "prospecting-blueprint";
    completeRankedVendor?: boolean;
};

const WIKI_VENDOR_SOURCES: readonly VendorRouteSource[] = [
    { syndicateId: SY.THE_HOLDFASTS, vendorId: "cavalero", sourceId: "data:vendor/syndicate/the-holdfasts",
        dataset: "Warframe Wiki: Cavalero", recordKey: "Wares", sourceUrl: "https://wiki.warframe.com/w/Cavalero",
        field: "Cavalero wares, rank and Standing cost", completeRankedVendor: true },
    { syndicateId: SY.SOLARIS_UNITED, vendorId: "smokefinger", sourceId: "data:vendor/fortuna/smokefinger",
        dataset: "Warframe Wiki: Smokefinger", recordKey: "Wares", sourceUrl: "https://wiki.warframe.com/w/Smokefinger",
        field: "rank and Standing cost", offeringType: "prospecting-blueprint" },
    { syndicateId: SY.ENTRATI, vendorId: "otak", sourceId: "data:vendor/deimos/otak",
        dataset: "Warframe Wiki: Otak", recordKey: "Wares", sourceUrl: "https://wiki.warframe.com/w/Otak",
        field: "rank and Standing cost", offeringType: "prospecting-blueprint" },
    {
        syndicateId: SY.NIGHTWAVE,
        vendorId: null,
        sourceId: "data:nightwave/cred-offerings",
        dataset: "Warframe Wiki: Nightwave Offerings",
        recordKey: "Alternate helmet blueprints",
        sourceUrl: "https://wiki.warframe.com/w/Nightwave/Offerings",
        field: "rotating offering and Cred cost",
        offeringType: "nightwave-alt-helmet",
    },
    {
        syndicateId: SY.NIGHTCAP,
        vendorId: null,
        sourceId: "data:vendor/fortuna/nightcap",
        dataset: "Warframe Wiki: Nightcap",
        recordKey: "Nightcap offerings",
        sourceUrl: "https://wiki.warframe.com/w/Nightcap",
        field: "vendor, rank, and offering cost",
    },
    {
        syndicateId: SY.ENTRATI,
        vendorId: "grandmother",
        sourceId: "data:vendor/deimos/grandmother",
        dataset: "Warframe Wiki: Entrati",
        recordKey: "Grandmother wares",
        sourceUrl: "https://wiki.warframe.com/w/Entrati",
        field: "vendor, availability, and token cost",
    },
];

type VendorRouteDiagnostic = { sourceId: string; offer: string; reason: "reward-missing" | "reward-ambiguous" | "cost-missing" | "cost-ambiguous" | "unsupported-cost" | "invalid-source" };

function isExactSource(source: SourceRecord | undefined): source is SourceRecord {
    return Boolean(source && source.type === "vendor" && source.id);
}

function sourceEvidence(source: VendorRouteSource): SourceEvidence {
    return {
        source: "warframe-wiki",
        dataset: source.dataset,
        recordKey: source.recordKey,
        field: source.field,
        sourceUrl: source.sourceUrl,
        confidence: "verified",
    };
}

function currencySlug(value: string): string {
    return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function resolveCost(
    cost: SyndicateCostLine,
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    syndicateId: SyndicateId,
): { input?: { itemId: string; count: number }; currency?: { currencyId: string; amount: number } } | VendorRouteDiagnostic["reason"] {
    if (cost.kind === "credits") return { currency: { currencyId: "currency:credits", amount: cost.amount } };
    if (cost.kind === "standing") return { currency: { currencyId: `currency:standing/${currencySlug(syndicateId.replace(/^syndicate_/, ""))}`, amount: cost.amount } };
    if (cost.kind === "currency") {
        const currency = cost.name.trim().toLowerCase();
        if (currency === "credit" || currency === "credits") return { currency: { currencyId: "currency:credits", amount: cost.amount } };
        if (currency === "platinum") return { currency: { currencyId: "currency:platinum", amount: cost.amount } };
        const resolution = resolveExactCatalogAlias(aliasIndex, cost.name);
        if (resolution.kind === "missing") return "cost-missing";
        if (resolution.kind === "ambiguous") return "cost-ambiguous";
        return { input: { itemId: resolution.candidate.catalogId, count: cost.amount } };
    }
    if (cost.kind === "item") {
        // Series-specific Cred items are not interchangeable inventory identities.
        if (syndicateId === SY.NIGHTWAVE && cost.name === "Nightwave Cred") {
            return { currency: { currencyId: "currency:nightwave-cred", amount: cost.qty } };
        }
        const resolution = resolveExactCatalogAlias(aliasIndex, cost.name);
        if (resolution.kind === "missing") return "cost-missing";
        if (resolution.kind === "ambiguous") return "cost-ambiguous";
        return { input: { itemId: resolution.candidate.catalogId, count: cost.qty } };
    }
    return "unsupported-cost";
}

function selectOfferings(source: VendorRouteSource) {
    const syndicate = SYNDICATE_VENDOR_CATALOG.find((entry) => entry.id === source.syndicateId);
    if (!syndicate) return null;
    if (source.vendorId === null) return { displayName: syndicate.name, offerings: syndicate.offerings ?? [] };
    const vendor = syndicate.vendors?.find((entry) => entry.id === source.vendorId);
    return vendor ? { displayName: vendor.name, offerings: vendor.offerings } : null;
}

/**
 * Project explicitly sourced, maintained vendor listings into the canonical
 * production route model. An offer is omitted unless both the reward and every
 * cost resolve to exact catalog identities or supported currencies.
 */
export function buildCuratedSyndicateVendorRoutes(
    aliasIndex: ReadonlyMap<string, CatalogAliasCandidate[]>,
    sourceIndex: Record<string, SourceRecord>,
): { routes: AcquisitionRoute[]; diagnostics: VendorRouteDiagnostic[]; bySource: Record<string, number> } {
    const routes: AcquisitionRoute[] = [];
    const diagnostics: VendorRouteDiagnostic[] = [];
    const bySource: Record<string, number> = {};

    for (const configuredSource of WIKI_VENDOR_SOURCES) {
        const source = sourceIndex[configuredSource.sourceId];
        const selected = selectOfferings(configuredSource);
        if (!isExactSource(source) || !selected) {
            diagnostics.push({ sourceId: configuredSource.sourceId, offer: "*", reason: "invalid-source" });
            continue;
        }
        const evidence = sourceEvidence(configuredSource);
        for (const offering of selected.offerings) {
            if (configuredSource.offeringType === "nightwave-alt-helmet"
                && (!["Alt Helmet Blueprint (Temporary)", "Alternate Helmets Blueprints · Rotating"].includes(offering.notes ?? "") || offering.costs.length !== 1
                    || offering.costs[0].kind !== "item" || offering.costs[0].name !== "Nightwave Cred"
                    || offering.costs[0].qty !== 35)) continue;
            const prospecting = configuredSource.offeringType === "prospecting-blueprint"
                ? offering.name.match(/^(.+) X(\d+) Blueprint$/i) : null;
            if (configuredSource.offeringType === "prospecting-blueprint" && !prospecting) continue;
            const prospectingPrefix = configuredSource.syndicateId === SY.SOLARIS_UNITED
                ? "/Lotus/Types/Recipes/SolarisRecipes/Prospecting/" : "/Lotus/Types/Recipes/DeimosRecipes/Prospecting/";
            const decorationId = configuredSource.sourceId === "data:vendor/deimos/grandmother"
                ? (grandmotherDecorations.items as Record<string, string>)[offering.name] : undefined;
            const vendorIdentity = vendorIdentities.offers.find(entry => entry.sourceId === configuredSource.sourceId && entry.offer === offering.name);
            let reward = vendorIdentity ? resolveExactCatalogAlias(aliasIndex, vendorIdentity.path)
                : decorationId ? resolveExactCatalogAlias(aliasIndex, offering.name, candidate => candidate.catalogId === decorationId)
                : prospecting ? resolveExactCatalogAlias(aliasIndex, `${prospecting[1]} Blueprint`, (candidate) =>
                candidate.lotusPath.startsWith(prospectingPrefix)
                && getProductionRecipesForBlueprint(candidate.catalogId).some((recipe) => recipe.blueprintRequirements.some((bp) =>
                    bp.itemId === candidate.catalogId && bp.consumption === "reusable"))) : resolveExactCatalogAlias(aliasIndex, offering.name);
            // The account catalog can introduce a second display alias for a blueprint.
            // Prefer the reviewed vendor identity when its reusable recipe proves the
            // advertised output quantity, keeping the upstream vendor route intact.
            if (prospecting && configuredSource.vendorId) {
                const key = `${configuredSource.syndicateId}::${configuredSource.vendorId}::${offering.name}`;
                const id = (offeringIdentities as Record<string, string>)[key];
                const path = id?.startsWith("items:") ? id.slice(6) : undefined;
                const recipes = id ? getProductionRecipesForBlueprint(id) : [];
                if (path?.startsWith(prospectingPrefix) && recipes.some(recipe => recipe.outputQuantity === Number(prospecting[2])
                    && recipe.blueprintRequirements.some(bp => bp.itemId === id && bp.consumption === "reusable"))) {
                    reward = { kind: "resolved", candidate: { catalogId: id, lotusPath: path, alias: offering.name,
                        evidence: { source: "public-export", dataset: "src/data/_generated/syndicate-offering-identities.auto.json",
                            recordPath: path, field: "reviewed vendor identity and reusable recipe",
                            sourceUrl: configuredSource.sourceUrl, confidence: "verified" } } };
                }
            }
            if (prospecting && reward.kind === "resolved") {
                const recipes = getProductionRecipesForBlueprint(reward.candidate.catalogId);
                if (!recipes.some((recipe) => recipe.outputQuantity === Number(prospecting[2]))) continue;
            }
            let excludedLegacyConversion = false;
            if (configuredSource.offeringType === "nightwave-alt-helmet" && reward.kind === "ambiguous") {
                // Legacy conversion recipes share the cosmetic blueprint's name.
                // Those recipes were removed; Nightwave sells the statless helmet.
                // Only resolve this documented pair of path families.
                const candidates = aliasIndex.get(offering.name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase()) ?? [];
                if (candidates.length > 1 && candidates.every((candidate) =>
                    /^\/Lotus\/Types\/Recipes\/Helmets\/(?:Statless|Conversion)/.test(candidate.lotusPath))) {
                    reward = resolveExactCatalogAlias(aliasIndex, offering.name, (candidate) =>
                        /^\/Lotus\/Types\/Recipes\/Helmets\/Statless/.test(candidate.lotusPath));
                    excludedLegacyConversion = reward.kind === "resolved";
                }
            }
            if (reward.kind !== "resolved") {
                diagnostics.push({
                    sourceId: configuredSource.sourceId,
                    offer: offering.name,
                    reason: reward.kind === "missing" ? "reward-missing" : "reward-ambiguous",
                });
                continue;
            }

            const inputs: AcquisitionRoute["inputs"] = [];
            const costs: AcquisitionRoute["costs"] = [];
            let unresolvedCost: VendorRouteDiagnostic["reason"] | null = null;
            if (decorationId && (offering.costs.length !== 1 || offering.costs[0]?.kind !== "other"
                || offering.costs[0].label !== "Daily rotation, 5–20 randomized Entrati Tokens across up to two types"))
                throw new Error("Review Grandmother decoration price: " + offering.name);
            for (const line of decorationId ? [] : offering.costs) {
                const resolved = resolveCost(line, aliasIndex, configuredSource.syndicateId);
                if (typeof resolved === "string") { unresolvedCost = resolved; break; }
                if (resolved.input) inputs.push(resolved.input);
                if (resolved.currency) costs.push(resolved.currency);
            }
            if (unresolvedCost) {
                diagnostics.push({ sourceId: configuredSource.sourceId, offer: offering.name, reason: unresolvedCost });
                continue;
            }

            const normalizedInputs = [...inputs.reduce((map, input) => {
                map.set(input.itemId, (map.get(input.itemId) ?? 0) + input.count);
                return map;
            }, new Map<string, number>())].map(([itemId, count]) => ({ itemId, count }))
                .sort((a, b) => a.itemId.localeCompare(b.itemId));
            const normalizedCosts = costs.sort((a, b) => String(a.currencyId).localeCompare(String(b.currencyId))
                || Number(a.amount) - Number(b.amount));
            const fixedGrandmother = configuredSource.sourceId === "data:vendor/deimos/grandmother"
                ? grandmotherFixedOffer(offering.name, reward.candidate.catalogId, normalizedInputs) : null;
            const rank = offering.rankRequired ?? 0;
            const prerequisites: AcquisitionRoute["prerequisites"] = fixedGrandmother ? fixedGrandmother.prerequisites : decorationId ? [{ kind: "quest", id: PR.HEART_OF_DEIMOS }] : rank > 0
                ? configuredSource.offeringType === "prospecting-blueprint" || configuredSource.completeRankedVendor
                    ? [{ kind: "syndicate-rank", id: `${configuredSource.syndicateId}_rank${rank}` }]
                    : [{ kind: "syndicate-rank", id: configuredSource.syndicateId, minimum: rank }]
                : [];
            if (vendorIdentity) prerequisites.push({ kind: "quest",
                id: configuredSource.syndicateId === SY.NIGHTWAVE ? PR.THE_TEACHER : PR.NEW_WAR });
            const routeContext: AcquisitionRoute["context"] = {
                vendorId: configuredSource.sourceId,
                locationLabel: source.label,
                ...(fixedGrandmother?.rotating ? { rotation: "Daily", availabilityWindow: "Daily rotation; limit 1 per day" } : {}),
                ...(decorationId ? { rotation: "Daily", availabilityWindow: "Daily rotation",
                    variant: "Randomized price: 5–20 Entrati Tokens across up to two types" } : {}),
                ...(rank > 0 ? { variant: `Syndicate rank ${rank}` } : {}),
                ...(vendorIdentity?.offer === "Vapor Specter x10 Blueprint"
                    ? { variant: "Nightcap rank disputed: Update 40 lists 1, current Wiki lists 2" } : {}),
                ...(offering.notes ? { availabilityWindow: offering.notes } : {}),
                ...(configuredSource.offeringType === "nightwave-alt-helmet" ? { rotation: "Nightwave Cred Offerings" } : {}),
            };
            const id = `route:syndicate-vendor/${createHash("sha256").update(JSON.stringify([
                reward.candidate.catalogId, configuredSource.sourceId, offering.name, rank, normalizedInputs, normalizedCosts,
            ])).digest("hex").slice(0, 24)}`;
            routes.push(AcquisitionRouteSchema.parse({
                id,
                rewardItemId: reward.candidate.catalogId,
                rewardAlias: {
                    value: offering.name,
                    scope: "exact-source",
                    sourceDataset: configuredSource.dataset,
                    rationale: "The named vendor listing resolves to one exact catalog identity.",
                    evidence,
                },
                sourceId: configuredSource.sourceId,
                sourceKind: configuredSource.offeringType === "nightwave-alt-helmet" ? "nightwave" : "vendor",
                context: routeContext,
                quantityMin: vendorIdentity?.offer === "Kuva" ? 14000 : fixedGrandmother || vendorIdentity || decorationId || configuredSource.offeringType === "prospecting-blueprint" ? 1 : null,
                quantityMax: vendorIdentity?.offer === "Kuva" ? 14000 : fixedGrandmother || vendorIdentity || decorationId || configuredSource.offeringType === "prospecting-blueprint" ? 1 : null,
                chance: { kind: "known", value: 1, semantics: "guaranteed" },
                inputDisposition: normalizedInputs.length ? "known" : "none",
                inputs: normalizedInputs,
                costsDisposition: decorationId ? "partially-known" : normalizedCosts.length ? "known" : "none",
                costs: normalizedCosts,
                prerequisitesDisposition: decorationId || vendorIdentity?.offer === "Vapor Specter x10 Blueprint" ? "partially-known" : rank > 0 && configuredSource.offeringType !== "prospecting-blueprint"
                    && !configuredSource.completeRankedVendor ? "partially-known" : "known",
                prerequisites,
                availability: "available",
                evidence: [evidence, reward.candidate.evidence, ...(fixedGrandmother?.evidence ?? []), ...(vendorIdentity ? [{
                    source: "warframe-wiki" as const, dataset: "Warframe Wiki: Vendor identity crosswalk",
                    recordPath: vendorIdentity.path, field: "Vendor reward identity and offer",
                    sourceUrl: configuredSource.sourceUrl, confidence: "verified" as const,
                }, ...(vendorIdentity.result ? [{
                    source: "public-export" as const, dataset: "Warframe Public Export: Vendor recipe identity",
                    recordPath: vendorIdentity.path, field: "Recipe result identity",
                    sourceUrl: "https://github.com/calamity-inc/warframe-public-export-plus/blob/770729f942d238a431d9e75df816730dfaf30c1c/ExportRecipes.json",
                    confidence: "verified" as const,
                }] : [{
                    source: "official" as const, dataset: "Warframe Update 44.1.0",
                    field: "Nightcap Kuva quantity and weekly limit",
                    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/44-1-0", confidence: "verified" as const,
                }]) ] : []), ...(decorationId ? [{
                    source: "warframe-wiki" as const, dataset: "Warframe Wiki: Grandmother decorations",
                    field: "Daily rotation and randomized Entrati Token prices",
                    sourceUrl: "https://wiki.warframe.com/w/Entrati", confidence: "verified" as const,
                }, {
                    source: "warframe-wiki" as const, dataset: "Warframe Wiki: Vendors/data",
                    field: "Grandmother rotating decoration offers",
                    sourceUrl: "https://wiki.warframe.com/w/Module:Vendors/data", confidence: "verified" as const,
                }] : []), ...(excludedLegacyConversion ? [{
                    source: "warframe-wiki" as const, dataset: "Warframe Wiki: Arcane Helmet",
                    recordKey: "Legacy conversion blueprints", field: "statless replacement and removed conversion",
                    sourceUrl: "https://wiki.warframe.com/w/Arcane_Helmet", confidence: "verified" as const,
                }] : [])],
            }));
            bySource[configuredSource.sourceId] = (bySource[configuredSource.sourceId] ?? 0) + 1;
        }
    }
    return { routes: routes.sort((a, b) => a.id.localeCompare(b.id)), diagnostics, bySource };
}
