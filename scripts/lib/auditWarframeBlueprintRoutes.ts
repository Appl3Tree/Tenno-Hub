import { isDeepStrictEqual } from "node:util";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { canonicalizeVendorSourceId } from "../../src/domain/syndicates/vendorSourceCanonical";
import { hasWikiVendorListingEvidence, readWikiVendorListing, wikiVendorGate, wikiVendorListingLocator,
    wikiVendorSyndicateStage, wikiVendorTableId, WIKI_VENDOR_MODULE, type WikiVendorTable } from "../../src/domain/items/wikiVendorOfferFacts";
import { loadOnlineAcquisitionCorpus } from "./onlineAcquisitionCorpus";
import { readPinnedRouteEvidence } from "./verifiedPrimaryPayoutRoutes";

export const blueprintAuditCorpus = loadOnlineAcquisitionCorpus();

type Publication = (expected: AcquisitionRoute, shipped: AcquisitionRoute) => AcquisitionRoute;

function sameMultiset<T>(a: readonly T[], b: readonly T[]): boolean {
    if (a.length !== b.length) return false;
    if (a.length < 2) return isDeepStrictEqual(a[0], b[0]);
    const remaining = [...b];
    return a.every(value => {
        const i = remaining.findIndex(other => isDeepStrictEqual(value, other));
        if (i < 0) return false;
        remaining.splice(i, 1);
        return true;
    });
}

function routeDifference(shipped: AcquisitionRoute, expected: AcquisitionRoute): string | undefined {
    // These cohorts' mission drops and vendor/clan purchases can be repeated.
    // Older rows may omit cadence, but a spread of the shipped row cannot prove a new limit.
    if ((expected.sourceKind === "mission" || expected.sourceKind === "vendor" || expected.sourceKind === "clan")
        && shipped.repeatability !== undefined && shipped.repeatability !== "repeatable") return "repeatability";
    if (shipped === expected) return undefined;
    const { context, costs, inputs, prerequisites, evidence } = expected;
    for (const key of new Set([...Object.keys(shipped), ...Object.keys(expected)]) as Set<keyof AcquisitionRoute>) {
        if (key === "context" || key === "costs" || key === "inputs" || key === "prerequisites" || key === "evidence") continue;
        if (!isDeepStrictEqual(shipped[key], expected[key])) return key;
    }
    for (const key of new Set([...Object.keys(shipped.context), ...Object.keys(context)]) as Set<keyof AcquisitionRoute["context"]>) {
        if (key === "locationLabel") continue; // Presentation, not a source or reward slot identity.
        const actual = shipped.context[key], wanted = context[key];
        if (actual !== wanted && !(key === "vendorId" && expected.sourceKind === "vendor"
            && shipped.context.vendorId && context.vendorId
            && canonicalizeVendorSourceId(shipped.context.vendorId) === canonicalizeVendorSourceId(context.vendorId))) return `context.${key}`;
    }
    if (!sameMultiset(shipped.costs, costs)) return "costs";
    if (!sameMultiset(shipped.inputs, inputs)) return "inputs";
    if (!sameMultiset(shipped.prerequisites, prerequisites)) return "prerequisites";
    // Enrichment may append/reorder citations; it may not remove the proof used for the expected payout.
    if (!evidence.every(proof => shipped.evidence.some(actual => isDeepStrictEqual(actual, proof)))) return "evidence";
    return undefined;
}

/** Compare one complete blueprint cohort against the facts rebuilt from its reviewed sources. */
export function auditBlueprintRoutes(
    family: string,
    routes: readonly AcquisitionRoute[],
    itemIds: Iterable<string>,
    reconcile: (routes: readonly AcquisitionRoute[]) => readonly AcquisitionRoute[],
    published?: Publication,
): void {
    const ids = new Set(itemIds);
    const scoped = routes.filter(r => ids.has(r.rewardItemId));
    const actual = new Map<string, AcquisitionRoute>();
    for (const route of scoped) {
        if (actual.has(route.id)) throw new Error(`Duplicate ${family} acquisition: ${route.id}`);
        actual.set(route.id, route);
    }
    for (const route of reconcile(scoped)) {
        const shipped = actual.get(route.id);
        if (!shipped) throw new Error(`${family} acquisition changed: ${route.rewardItemId} (${route.id}, missing route)`);
        const field = routeDifference(shipped, published ? published(route, shipped) : route);
        if (field) throw new Error(`${family} acquisition changed: ${route.rewardItemId} (${route.id}, ${field})`);
        actual.delete(route.id);
    }
    if (actual.size) throw new Error(`Unexpected ${family} acquisition: ${actual.values().next().value!.id}`);
}

const VENDOR_REVISION = 2834596;

function* matchingBlueprintListings(offers: NonNullable<WikiVendorTable["Offerings"]>, ranks: WikiVendorTable["Ranks"], name: string) {
    for (const [index, raw] of offers.entries()) {
        const row = readWikiVendorListing(raw, ranks);
        if (row?.name === name && row.type === "Blueprint") yield { row, index: index + 1 };
    }
}

/** Reuse the release's vendor parser, but compare the listing against the independently reviewed blueprint payment and gates. */
export function publishedBlueprintOffer(
    route: AcquisitionRoute,
    shipped: AcquisitionRoute,
    vendorKey: string,
    currencyIds: Readonly<Record<string, string>>,
    mode: "storefront" | "corroboration" = "storefront",
): AcquisitionRoute {
    const error = `Review pinned ${vendorKey} listing: ${route.rewardItemId}`;
    const module = blueprintAuditCorpus.getLuaModule("warframe_wiki", WIKI_VENDOR_MODULE);
    if (module?.resolvedTitle !== WIKI_VENDOR_MODULE || module.revid !== VENDOR_REVISION || !module.sha256
        || module.permanentUrl !== `https://wiki.warframe.com/w/${WIKI_VENDOR_MODULE}?oldid=${VENDOR_REVISION}`) throw new Error(error);
    const vendor = blueprintAuditCorpus.getParsedLuaModule<{ Vendors?: Record<string, WikiVendorTable> }>(
        "warframe_wiki", WIKI_VENDOR_MODULE)?.Vendors?.[vendorKey];
    if (!vendor?.Offerings) throw new Error(error);
    const listings = matchingBlueprintListings(vendor.Offerings, vendor.Ranks, route.rewardAlias.value);
    const first = listings.next();
    if (first.done || !listings.next().done) throw new Error(error);
    const { row, index } = first.value;
    const payment = typeof row.price === "number" && typeof vendor.Currency === "string" ? [[vendor.Currency, row.price] as const]
        : row.price && typeof row.price === "object" && !Array.isArray(row.price) ? Object.entries(row.price) : [];
    const expectedPayment = route.inputs.length
        ? route.inputs.map(input => ({ currencyId: input.itemId, amount: input.count })) : route.costs;
    if (row.quantity !== route.quantityMin || row.quantity !== route.quantityMax || row.timer !== undefined
        || payment.some(([name]) => !Object.hasOwn(currencyIds, name))
        || !sameMultiset(payment.map(([name, amount]) => ({ currencyId: currencyIds[name], amount })), expectedPayment)) throw new Error(error);

    const gate = wikiVendorGate(vendorKey, row.prerequisite);
    const rankTitle = row.rankTitle;
    const terms = typeof row.prerequisite === "number"
        ? `; Rank ${row.prerequisite}${rankTitle ? `: ${rankTitle}` : ""}`
        : row.prerequisite ? `; Requires: ${row.prerequisite}` : "";
    const price = payment.map(([name, amount]) => `${amount} ${name}`).join(" + ");
    const locator = wikiVendorListingLocator(vendorKey, index);
    const field = `${row.name} (${row.type}), quantity ${row.quantity}; ${price}${terms}`;
    const receipt = shipped.evidence.find(e => e.locator === locator && e.field === field);
    if (!receipt || !hasWikiVendorListingEvidence([receipt], vendorKey, index, VENDOR_REVISION)) throw new Error(error);

    let prerequisites = route.prerequisites;
    if (row.prerequisite !== undefined) {
        if (!gate) throw new Error(error);
        const reviewed = prerequisites.find(g => isDeepStrictEqual(g, gate) || (g.kind === "syndicate-rank" && gate.kind === g.kind
            && g.id === `${gate.id}_rank${gate.minimum}` && g.minimum === undefined));
        if (!reviewed) throw new Error(error);
        if (reviewed.id !== gate.id) prerequisites = prerequisites.map(g => g === reviewed ? gate : g);
    }
    if (mode === "corroboration") return route;
    const stageLabel = vendorKey === "Cephalon Simaris" && typeof row.prerequisite === "string"
        ? `${vendorKey}, Complete ${row.prerequisite}` : wikiVendorSyndicateStage(vendorKey, rankTitle);
    return { ...route, prerequisites, context: { ...route.context, tableId: wikiVendorTableId(vendorKey, index),
        ...(stageLabel ? { stageLabel } : {}) } };
}

export function withBlueprintReceipt(route: AcquisitionRoute, proof: SourceEvidence): AcquisitionRoute {
    return { ...route, rewardAlias: { ...route.rewardAlias, sourceDataset: proof.dataset, evidence: proof },
        evidence: [...route.evidence, proof] };
}

export function publishedQuestBlueprint(route: AcquisitionRoute, title: string, revision: number): AcquisitionRoute {
    const name = route.rewardAlias.value.slice(0, -" Blueprint".length);
    const proof = readPinnedRouteEvidence(blueprintAuditCorpus, title, "Lead", text => {
        const infobox = /\{\{QuestInfobox\b([\s\S]+?)^\}\}/m.exec(text)?.[1];
        const rewards = infobox?.match(/^\|\s*reward\s*=([^\n]*(?:\n(?!\|)[^\n]*)*)/mi);
        const grant = rewards?.[1]?.split(/<br\s*\/?>|^\*+/mi).some(cell => {
            const item = /^\s*(?:\{\{WF\|([^|}]+)\}\}|\[\[([^|\]]+)\]\])\s+(?:Blueprint\b|\[\[Blueprint\]\])/i.exec(cell);
            return (item?.[1] ?? item?.[2]) === name;
        });
        return grant ? rewards?.[0].trim() : undefined;
    });
    if (!proof || proof.sourceRevision !== `revid:${revision}`) throw new Error(`Review pinned ${title} blueprint reward: ${route.rewardItemId}`);
    const path = route.rewardItemId.slice("items:".length);
    const exportProof: SourceEvidence = { source: "public-export", dataset: "Warframe Public Export: ExportRecipes.json",
        recordPath: path, locator: `ExportRecipes.json#${path}.resultType`, field: route.rewardAlias.value,
        authorityLabel: "DE Public Export", confidence: "verified" };
    const expected = withBlueprintReceipt(route, proof);
    expected.evidence.push(exportProof);
    return { ...expected, repeatability: "one-time" };
}
