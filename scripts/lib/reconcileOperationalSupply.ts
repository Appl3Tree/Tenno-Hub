import { OPERATIONAL_SUPPLY_VENDOR_ENTRY } from "../../src/domain/catalog/syndicates/vendorEntries/operationalSupply";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

export const OPERATIONAL_SUPPLY_SOURCE = "data:vendor/syndicate/operational-supply";
const ranks = ["Neutral", "Collaborator", "Defender", "Champion"];
const offerings = new Map((OPERATIONAL_SUPPLY_VENDOR_ENTRY.offerings ?? []).map(offer => [offer.name.toLowerCase(), offer]));
const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki: Operational Supply",
    sourceUrl: "https://wiki.warframe.com/w/Operational_Supply", field: "Offerings, rank, Standing and Credits",
    confidence: "verified" as const };

/** Reconcile exact vendor listings with the documented two-currency event shop. */
export function reconcileOperationalSupply(routes: readonly AcquisitionRoute[]): AcquisitionRoute[] {
    let matched = 0;
    const result = routes.map(route => {
        const reconciled = reconcileOperationalSupplyListing(route);
        if (reconciled !== route) matched++;
        return reconciled;
    });
    if (matched !== 37 && matched !== 40) throw new Error("Operational Supply matched listing count changed: " + matched);
    return result;
}

export function reconcileOperationalSupplyListing(route: AcquisitionRoute): AcquisitionRoute {
    if (route.sourceId !== OPERATIONAL_SUPPLY_SOURCE) return route;
    const offer = offerings.get(route.rewardAlias.value.toLowerCase());
    if (!offer) return route;
    const rank = offer.rankRequired ?? 0;
    const standing = offer.costs.find(cost => cost.kind === "standing");
    const credits = offer.costs.find(cost => cost.kind === "credits");
    if (!standing || !credits || offer.costs.length !== 2 || route.sourceKind !== "vendor"
        || route.context.tableId !== `syndicates/Operational Supply/Operational Supply, ${ranks[rank]}`
        || route.costs.length !== 2 || route.costs[0]?.currencyId !== "currency:standing/operational-supply"
        || route.costs[0].amount !== standing.amount || route.costs[1]?.currencyId !== null
        || route.costs[1].amount !== credits.amount || route.quantityMin !== null)
        throw new Error("Operational Supply listing changed; review " + route.rewardAlias.value);
    return AcquisitionRouteSchema.parse({ ...route,
        context: { ...route.context, vendorId: "data:vendor/cetus/nakak/operational-supply",
            locationLabel: "Nakak, Cetus", isEvent: true, ...(rank ? { variant: `Operational Supply rank ${rank}` } : {}) },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        costsDisposition: "known", costs: [{ currencyId: "currency:standing/operational-supply", amount: standing.amount },
            { currencyId: "currency:credits", amount: credits.amount }],
        prerequisitesDisposition: rank ? "partially-known" : "known",
        prerequisites: rank ? [{ kind: "syndicate-rank", id: `syndicate_operational_supply_rank${rank}` }] : [],
        availability: "unknown", evidence: [...route.evidence, evidence],
    });
}
