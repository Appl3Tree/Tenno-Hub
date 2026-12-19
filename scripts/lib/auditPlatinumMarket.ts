import { createHash } from "node:crypto";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { MACHETE, MACHETE_BLUEPRINT } from "./reconcilePlatinumMarket";

/** Check published offers against the pinned item export, including retired exceptions. */
export function auditPlatinumMarket(routes: readonly AcquisitionRoute[], bytes: Buffer) {
    const sha = createHash("sha256").update(bytes).digest("hex");
    const records = JSON.parse(bytes.toString("utf8")) as Array<{ uniqueName?: string; marketCost?: number }>;
    const prices = new Map(records.filter(r => r.uniqueName && r.marketCost).map(r => [r.uniqueName!, r.marketCost!]));
    const offers = routes.filter(r => r.evidence.some(e => e.dataset === "WFCD: Market item prices"));
    for (const r of offers) {
        const path = r.rewardItemId.slice("items:".length);
        const evidence = r.evidence.find(e => e.dataset === "WFCD: Market item prices");
        const supersededDagathPrice = path === "/Lotus/Powersuits/Dagath/Dagath" && r.costs[0]?.amount === 325
            && r.evidence.some(e => e.source === "public-export" && e.dataset === "Warframe Public Export: Dagath Market price"
                && e.field === "platinumCost: 325" && e.recordPath === path);
        if (!r.rewardItemId.startsWith("items:") || !prices.has(path) || evidence?.recordPath !== path || evidence.recordKey !== sha
            || r.sourceId !== "data:market/platinum" || r.costs.length !== 1 || r.costs[0]?.currencyId !== "currency:platinum"
            || (!supersededDagathPrice && r.costs[0]?.amount !== prices.get(path)) || r.quantityMin !== 1 || r.quantityMax !== 1
            || r.chance.kind !== "known" || r.chance.value !== 1 || classifyRouteAvailability(r) !== "permanent")
            throw new Error("Platinum Market crosswalk changed: " + r.rewardItemId);
    }
    if (offers.length !== 336 || new Set(offers.map(r => r.rewardItemId)).size !== 336)
        throw new Error("Platinum Market coverage changed.");
    const machete = routes.filter(r => r.rewardItemId === MACHETE || r.rewardItemId === MACHETE_BLUEPRINT);
    const retired = machete.filter(r => r.availability === "retired");
    const simaris = machete.filter(r => r.sourceId === "data:vendor/simaris");
    const tribute = machete.filter(r => r.sourceId === "data:system/daily-tribute");
    if (retired.length !== 2 || retired.some(r => classifyRouteAvailability(r) !== "retired"
        || !r.evidence.some(e => e.dataset === "Warframe Wiki: Machete"))
        || simaris.length !== 1 || simaris[0]?.costs[0]?.amount !== 100000
        || simaris[0]?.prerequisitesDisposition !== "known"
        || !simaris[0]?.context.variant?.includes("after obtaining Machete")
        || !simaris[0]?.evidence.some(e => e.dataset === "Warframe Wiki: Simaris Machete offering")
        || tribute.length !== 1 || tribute[0]?.chance.kind !== "unknown"
        || machete.some(r => r.sourceId === "data:vendor/syndicate/cephalon-simaris"))
        throw new Error("Machete acquisition history changed.");
    return { offers: offers.length, retired: retired.length, sha };
}
