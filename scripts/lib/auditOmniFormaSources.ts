import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { OfficialRow } from "./officialDropTables";
import { OMNI_FORMA_ID } from "./omniFormaMarket";
import { OMNI_FORMA_BLUEPRINT, CLAN_INITIATIVES } from "./reconcileOmniFormaSources";
import { BARO_FORMA_SOURCE } from "./reconcileFormaActivities";

/** Check the exact built and blueprint outcomes against the official reward rows. */
export function auditOmniFormaSources(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const all = routes.filter(r => r.rewardItemId === OMNI_FORMA_ID || r.rewardItemId === OMNI_FORMA_BLUEPRINT);
    const official = all.filter(r => r.evidence.some(e => e.dataset === "Official Omni Forma rewards"));
    for (const r of official) {
        const source = r.sourceId === BARO_FORMA_SOURCE ? "data:additionalitembyavatar/void-surplus" : r.sourceId;
        const label = r.rewardItemId === OMNI_FORMA_ID ? "Omni Forma" : "Omni Forma Blueprint";
        const matching = rows.filter(x => x.sourceId === source && x.label === label
            && (!r.context.rotation || x.rotation === r.context.rotation));
        if (matching.length !== 1 || r.chance.kind === "unknown" || Math.abs(r.chance.value - matching[0]!.chance) > 1e-9
            || r.quantityMin !== 1 || r.quantityMax !== 1 || classifyRouteAvailability(r) !== "rotational")
            throw new Error("Omni Forma official reward changed: " + r.id);
    }
    const baro = all.find(r => r.sourceId === BARO_FORMA_SOURCE);
    const clan = all.find(r => r.sourceId === CLAN_INITIATIVES);
    const nakak = all.find(r => r.sourceId === "data:vendor/syndicate/operational-supply");
    const calendar = all.filter(r => r.sourceId === "data:activity/1999-calendar");
    const retired = all.filter(r => r.availability === "retired");
    if (all.length !== 18 || official.length !== 9 || retired.length !== 4
        || retired.some(r => classifyRouteAvailability(r) !== "retired")
        || !baro || baro.costs.length !== 1 || baro.costs[0]?.currencyId !== "currency:credits" || baro.costs[0]?.amount !== 50000
        || baro.context.availabilityWindow !== "Once per Baro visit"
        || !clan || clan.chance.kind !== "unknown" || classifyRouteAvailability(clan) !== "rotational"
        || !nakak || nakak.costs[0]?.amount !== 5000 || nakak.costs[1]?.amount !== 10000
        || classifyRouteAvailability(nakak) !== "event-limited"
        || calendar.length !== 2 || !calendar.some(r => r.rewardItemId === OMNI_FORMA_BLUEPRINT && classifyRouteAvailability(r) === "rotational"))
        throw new Error("Omni Forma progression coverage changed.");
    return { total: all.length, official: official.length, retired: retired.length };
}
