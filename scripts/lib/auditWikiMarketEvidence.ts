import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { WikiMarketFact } from "./reconcileWikiMarketEvidence";
import { matchesPinnedPlatinumPrice, type readPinnedPlatinumPrices } from "./auditPlatinumMarket";

/** Verify every published Market fact against the revision-pinned research snapshot. */
export function auditWikiMarketEvidence(routes: readonly AcquisitionRoute[], bytes: Buffer, exportPrices: ReturnType<typeof readPinnedPlatinumPrices>) {
    const snapshot = JSON.parse(bytes.toString("utf8")) as { schemaVersion: number; facts: WikiMarketFact[]; unresolved: unknown[] };
    const byId = new Map(routes.map(r => [r.id, r]));
    const enriched = routes.filter(r => r.evidence.some(e => e.dataset === "Warframe Wiki: Market revision"
        || e.dataset === "Warframe official: Market availability"));
    if (snapshot.schemaVersion !== 1 || snapshot.facts.length !== 560 || snapshot.unresolved.length
        || enriched.length !== 560 || new Set(snapshot.facts.map(f => f.routeId)).size !== 560)
        throw new Error("Wiki Market evidence coverage changed.");
    for (const f of snapshot.facts) {
        const r = byId.get(f.routeId), official = f.field === "Official availability and catalog price";
        const evidence = r?.evidence.find(e => e.dataset === (official ? "Warframe official: Market availability" : "Warframe Wiki: Market revision"));
        const supersededByPublicExport = !official && f.currency === "Platinum" && r && matchesPinnedPlatinumPrice(r, exportPrices);
        if (!r || r.rewardItemId !== f.itemId || r.sourceId !== "data:market/" + f.currency.toLowerCase()
            || r.costs.length !== 1 || r.costs[0]?.currencyId !== "currency:" + f.currency.toLowerCase()
            || (!supersededByPublicExport && r.costs[0]?.amount !== f.price) || r.quantityMin !== 1 || r.quantityMax !== 1
            || r.chance.kind !== "known" || r.chance.value !== 1 || classifyRouteAvailability(r) !== "permanent"
            || !evidence || (official ? evidence.sourceUrl !== f.sourceUrl
                : evidence.recordKey !== "revision:" + f.revision || evidence.sourceUrl !== "https://wiki.warframe.com/w/index.php?oldid=" + f.revision))
            throw new Error("Stale Wiki Market fact: " + f.routeId);
    }
    return { offers: enriched.length, official: snapshot.facts.filter(f => f.field === "Official availability and catalog price").length };
}
