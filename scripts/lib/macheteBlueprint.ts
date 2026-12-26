import { isDeepStrictEqual } from "node:util";
import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { blueprintAuditCorpus, publishedBlueprintOffer } from "./auditWarframeBlueprintRoutes";
import { readPinnedRouteEvidence } from "./verifiedPrimaryPayoutRoutes";

export const macheteBlueprintId = "items:/Lotus/Types/Recipes/Weapons/MacheteBlueprint";
const SIMARIS_UNLOCK = "previously_obtained_machete";
const SIMARIS_VARIANT = "Unlocked after obtaining Machete through Daily Tribute or an earlier grant";
const TRIBUTE_STAGE = "Random login reward before first acquisition";
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Machete blueprint acquisition",
    recordKey: "revision:2826172", field: "Daily Tribute blueprint and historical Market sale",
    sourceUrl: "https://wiki.warframe.com/w/Machete?oldid=2826172", confidence: "verified" };
const simaris: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Simaris Machete offering",
    recordKey: "revision:2827805", field: "100,000 Standing blueprint unlocked through Daily Tribute",
    sourceUrl: "https://wiki.warframe.com/w/Cephalon_Simaris?oldid=2827805", confidence: "verified" };
const official: SourceEvidence = { source: "official", dataset: "Warframe Update 29.5: Deimos Arcana",
    field: "Machete Blueprint added to Simaris offerings",
    sourceUrl: "https://forums.warframe.com/topic/1236257-update-295-deimos-arcana/page/4/", confidence: "verified" };

function macheteMethods(routes: readonly AcquisitionRoute[]) {
    const selected = routes.filter(r => r.rewardItemId === macheteBlueprintId);
    const sale = selected.find(r => r.sourceId === "data:market/credits");
    const purchase = selected.find(r => r.sourceId === "data:vendor/simaris");
    const tribute = selected.find(r => r.sourceId === "data:system/daily-tribute");
    if (selected.length !== 3 || !sale || !purchase || !tribute) throw new Error("Review Machete acquisition methods.");
    return { sale, purchase, tribute };
}

export function reconcileMacheteBlueprint(routes: readonly AcquisitionRoute[]): AcquisitionRoute[] {
    const { sale, purchase, tribute } = macheteMethods(routes);
    return routes.map(route => {
        if (route !== sale && route !== purchase && route !== tribute) return route;
        const extra = route.sourceId === "data:vendor/simaris" ? [wiki, simaris, official] : [wiki];
        const evidence = [...route.evidence.filter(e => ![wiki.dataset, simaris.dataset, official.dataset].includes(e.dataset)), ...extra];
        if (route.sourceId === "data:market/credits") {
            if (route.availability !== "retired" || route.costs[0]?.amount !== 25000) throw new Error("Review retired Machete sale.");
            return { ...route, prerequisitesDisposition: "known", evidence };
        }
        if (route.sourceId === "data:vendor/simaris") {
            if (route.costs[0]?.amount !== 100000 || route.availability !== "available") throw new Error("Review Machete Simaris price.");
            return { ...route, context: { ...route.context, variant: SIMARIS_VARIANT },
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.HUB_RELAY }, { kind: "other", id: SIMARIS_UNLOCK }], evidence };
        }
        return { ...route, context: { ...route.context, variant: "Random blueprint before first acquisition" },
            chance: { kind: "unknown", reason: "Individual blueprint selection probability is unpublished.", reasonCode: "not-published" }, evidence };
    });
}

export function auditMacheteBlueprint(routes: readonly AcquisitionRoute[]) {
    const { sale, purchase, tribute } = macheteMethods(routes);
    const hasProof = (route: AcquisitionRoute, proof: SourceEvidence) => route.evidence.some(e => isDeepStrictEqual(e, proof));
    if ([sale, purchase, tribute].some(r => r.quantityMin !== 1 || r.quantityMax !== 1 || r.inputs.length
        || r.inputDisposition !== "none" || r.rewardAlias.value !== "Machete Blueprint" || r.rewardAlias.scope !== "exact-source"))
        throw new Error("Machete acquisition evidence changed.");
    for (const [route, currencyId, price] of [[sale, "currency:credits", 25000], [purchase, "currency:standing/cephalon-simaris", 100000]] as const) {
        if (route.costsDisposition !== "known" || route.costs.length !== 1 || route.costs[0]?.currencyId !== currencyId
            || route.costs[0]?.amount !== price || route.chance.kind !== "known" || route.chance.value !== 1 || route.chance.semantics !== "guaranteed")
            throw new Error("Review Machete purchase price: " + route.sourceId);
    }
    const market = readPinnedRouteEvidence(blueprintAuditCorpus, "Machete", "Notes", text =>
        /^\*\*The blueprint and weapon were available for purchase between May 25th and June 1st, 2017 &mdash; \{\{cc\|25,000\}\} and \{\{pc\|90\}\} respectively\.$/m.exec(text)?.[0]);
    if (market?.sourceRevision !== "revid:2826172" || !hasProof(sale, wiki)
        || sale.sourceKind !== "market" || sale.availability !== "retired" || sale.context.isEvent !== true
        || sale.context.availabilityWindow !== "May 25–June 1, 2017 only"
        || sale.prerequisitesDisposition !== "known" || sale.prerequisites.length) throw new Error("Review retired Machete sale.");

    const first = readPinnedRouteEvidence(blueprintAuditCorpus, "Machete", "Acquisition", text =>
        /^First acquisition is through Daily Tribute\. Then the Machete's blueprint can be bought from \[\[Cephalon Simaris\]\] offerings for \{\{sc\|100,000\}\}\.$/m.exec(text)?.[0]);
    if (first?.sourceRevision !== "revid:2826172") throw new Error("Review pinned Machete acquisition.");
    // The storefront receipt preserves the pinned revision and exact quote but omits the content digest.
    const { recordKey: _digest, ...storefrontUnlock } = first;
    void _digest;
    if (![wiki, simaris, official].every(proof => hasProof(purchase, proof))
        || !(hasProof(purchase, first) || hasProof(purchase, storefrontUnlock))
        || purchase.sourceKind !== "vendor" || purchase.availability !== "available"
        || (purchase.repeatability !== undefined && purchase.repeatability !== "repeatable")
        || purchase.context.variant !== SIMARIS_VARIANT || purchase.context.stageLabel !== "Cephalon Simaris"
        || purchase.context.vendorId !== purchase.sourceId
        || purchase.prerequisitesDisposition !== "known" || purchase.prerequisites.length !== 2
        || !purchase.prerequisites.some(p => p.kind === "other" && p.id === PR.HUB_RELAY)
        || !purchase.prerequisites.some(p => p.kind === "other" && p.id === SIMARIS_UNLOCK))
        throw new Error("Review Machete Simaris unlock and price.");
    const listing = publishedBlueprintOffer(purchase, purchase, "Cephalon Simaris", { Standing: "currency:standing/cephalon-simaris" });
    if (purchase.context.tableId !== listing.context.tableId) throw new Error("Review Machete Simaris listing row.");

    const blueprint = readPinnedRouteEvidence(blueprintAuditCorpus, "Machete", "Patch History", text =>
        /^\*The Machete is available as a login reward in the form of a blueprint\.$/m.exec(text)?.[0]);
    if (blueprint?.sourceRevision !== "revid:2826172" || !hasProof(tribute, first) || !hasProof(tribute, blueprint)
        || tribute.rewardAlias.sourceDataset !== first.dataset || !isDeepStrictEqual(tribute.rewardAlias.evidence, first)
        || tribute.sourceKind !== "other" || tribute.availability !== "available" || tribute.repeatability !== "one-time"
        || !isDeepStrictEqual(tribute.context, { stageLabel: TRIBUTE_STAGE })
        || tribute.prerequisitesDisposition !== "none" || tribute.prerequisites.length
        || tribute.costsDisposition !== "none" || tribute.costs.length
        || tribute.chance.kind !== "unknown" || tribute.chance.reasonCode !== "not-published")
        throw new Error("Review Machete first-acquisition login reward.");
}
