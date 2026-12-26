import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import vendorIdentities from "../data/vendor-identity-crosswalk.v1.json";
import { researchFingerprint } from "./researchFingerprint";
import { FERGOLYTE } from "./nokkoBlueprints";

export function buildVendorIdentityReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.dataset === "Warframe Wiki: Vendor identity crosswalk"
        && e.field === "Vendor reward identity and offer")).sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|vendor-identity", routeIds: [r.id],
            itemId: r.rewardItemId, sourceId: r.sourceId, fingerprint: researchFingerprint([r]),
            scope: "vendor-identity-crosswalk", status: "in progress",
            nextAction: "Verify remaining acquisition methods and item-level completeness.",
        }));
}

export function auditVendorIdentityOffers(routes: readonly AcquisitionRoute[], recipes: Record<string, {
    resultType?: string; excludeFromCodex?: boolean; num?: number; consumeOnUse?: boolean;
}>) {
    const reviews = buildVendorIdentityReviews(routes);
    if (reviews.length !== vendorIdentities.offers.length) throw new Error("Vendor identity coverage changed.");
    for (const offer of vendorIdentities.offers) {
        const matches = routes.filter(r => r.sourceId === offer.sourceId && r.rewardAlias.value === offer.offer
            && r.rewardItemId === "items:" + offer.path && r.evidence.some(e => e.dataset === "Warframe Wiki: Vendor identity crosswalk"));
        const r = matches[0];
        if (matches.length !== 1 || !r || !["permanent", "rotational"].includes(classifyRouteAvailability(r)))
            throw new Error("Invalid vendor identity: " + offer.offer);
        if (offer.result) {
            const recipe = recipes[offer.path];
            if (recipe?.resultType !== offer.result || recipe.excludeFromCodex || !recipe.consumeOnUse
                || recipe.num !== (offer.offer === "Vapor Specter x10 Blueprint" ? 10 : 1))
                throw new Error("Changed vendor recipe: " + offer.path);
        }
        const price = r.costsDisposition === "known" && r.costs.length === 1 && r.inputs.length === 0
            && r.inputDisposition === "none" && r.costs[0]?.currencyId === FERGOLYTE ? r.costs[0].amount : null;
        if (offer.offer === "Kuva" && (r.quantityMin !== 14000 || r.quantityMax !== 14000
            || r.context.availabilityWindow !== "Weekly limit 3" || price !== 75))
            throw new Error("Invalid Nightcap Kuva offer.");
        if (offer.offer === "Vapor Specter x10 Blueprint" && (price !== 50
            || r.context.availabilityWindow !== "Blueprint; weekly limit 7; rank disputed"
            || r.prerequisitesDisposition !== "partially-known" || !r.context.variant?.includes("rank disputed")))
            throw new Error("Invalid Nightcap Vapor Specter offer.");
    }
}
