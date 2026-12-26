import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { PR } from "../../src/domain/ids/prereqIds";
import offers from "../data/grandmother-decoration-offers.v1.json";
import { researchFingerprint } from "./researchFingerprint";

const sourceId = "data:vendor/deimos/grandmother";
const field = "Daily rotation and randomized Entrati Token prices";
// Update 40 named these two Necralisk decorations without publishing a daily cadence or 5–20 token price in Module:Vendors/data.
const UNPRICED_UPDATE_40_DECORATIONS: Readonly<Record<string, true>> = {
    "items:/Lotus/Types/Items/ShipDecos/Props/LisetPropOrbStone": true,
    "items:/Lotus/Types/Items/ShipDecos/Props/Nokko/LisetPropOroPlanterSmallNoTree": true,
};

export function buildGrandmotherDecorationReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === sourceId && !UNPRICED_UPDATE_40_DECORATIONS[r.rewardItemId] && r.evidence.some(e =>
        e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Grandmother decorations" && e.field === field))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + sourceId + "|grandmother-decoration",
            routeIds: [r.id], itemId: r.rewardItemId, sourceId, fingerprint: researchFingerprint([r]),
            scope: "grandmother-decoration-offer", status: "in progress",
            nextAction: "Verify exact daily token prices and remaining acquisition methods when evidence is available.",
        }));
}

export function auditGrandmotherDecorationOffers(routes: readonly AcquisitionRoute[]) {
    const reviews = buildGrandmotherDecorationReviews(routes);
    const expected = Object.entries(offers.items).filter(([, id]) => !UNPRICED_UPDATE_40_DECORATIONS[id]);
    if (reviews.length !== expected.length || new Set(reviews.map(r => r.itemId)).size !== expected.length)
        throw new Error("Grandmother decoration coverage changed.");
    const byId = new Map(routes.map(r => [r.id, r]));
    for (const [name, id] of expected) {
        const review = reviews.find(r => r.itemId === id);
        const route = review && byId.get(review.routeIds[0]!);
        if (!route || route.rewardAlias.value !== name || route.sourceKind !== "vendor"
            || route.context.rotation !== "Daily" || !route.context.variant?.includes("5–20 Entrati Tokens")
            || route.costsDisposition !== "partially-known" || route.costs.length || route.inputs.length
            || route.quantityMin !== 1 || route.quantityMax !== 1
            || !route.prerequisites.some(p => p.kind === "quest" && p.id === PR.HEART_OF_DEIMOS)
            || classifyRouteAvailability(route) !== "rotational")
            throw new Error("Invalid Grandmother decoration offer: " + name);
    }
}
