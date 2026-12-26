import { sha256SourceText } from "./sourceTextHash";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { MACHETE, MACHETE_BLUEPRINT } from "./reconcilePlatinumMarket";

type ExportListing = { platinumCost?: number; excludeFromMarket?: boolean };
type PinnedPlatinumPrices = {
    weapons: Readonly<Record<string, ExportListing>>;
    warframes: Readonly<Record<string, ExportListing>>;
    warframesSha256: string;
};

export function readPinnedPlatinumPrices(weapons: Buffer, warframes: Buffer): PinnedPlatinumPrices {
    return {
        weapons: JSON.parse(weapons.toString("utf8")),
        warframes: JSON.parse(warframes.toString("utf8")),
        warframesSha256: sha256SourceText(warframes),
    };
}

/** A route's own copied evidence is not independent validation of its price. */
export function matchesPinnedPlatinumPrice(route: AcquisitionRoute, prices: PinnedPlatinumPrices): boolean {
    const itemPath = route.rewardItemId.slice("items:".length);
    const isDagath = itemPath === "/Lotus/Powersuits/Dagath/Dagath";
    if (!route.rewardItemId.startsWith("items:/Lotus/") || (!isDagath && !itemPath.startsWith("/Lotus/Weapons/"))) return false;
    const listing = (isDagath ? prices.warframes : prices.weapons)[itemPath];
    const price = listing?.platinumCost;
    return typeof price === "number" && price > 0 && listing.excludeFromMarket !== true && route.costs[0]?.amount === price
        && route.evidence.some(e => e.source === "public-export" && e.confidence === "verified" && e.recordPath === itemPath
            && e.field === `platinumCost: ${price}` && (isDagath
                ? e.dataset === "Warframe Public Export: Dagath Market price" && e.recordKey === prices.warframesSha256
                : e.dataset === "Warframe Public Export: ExportWeapons.json" && e.locator === `ExportWeapons.json#${itemPath}.platinumCost`));
}

/** Check the exact reviewed identity set, even when a newer primary price replaces WFCD lineage. */
export function auditPlatinumMarket(routes: readonly AcquisitionRoute[], bytes: Buffer, crosswalkBytes: Buffer, exportPrices: PinnedPlatinumPrices) {
    const sha = sha256SourceText(bytes);
    const records = JSON.parse(bytes.toString("utf8")) as Array<{ uniqueName?: string; marketCost?: number }>;
    const prices = new Map(records.filter(r => r.uniqueName && r.marketCost).map(r => [r.uniqueName!, r.marketCost!]));
    const crosswalk = JSON.parse(crosswalkBytes.toString("utf8")) as {
        schemaVersion: number; sourceSha256: string; changes: Array<{ routeId: string; itemId: string }>;
    };
    const expectedById = new Map(crosswalk.changes.map(entry => [entry.routeId, entry.itemId]));
    if (crosswalk.schemaVersion !== 1 || crosswalk.sourceSha256 !== sha || crosswalk.changes.length !== 336
        || expectedById.size !== 336 || new Set(expectedById.values()).size !== 336) throw new Error("Platinum Market crosswalk is stale or incomplete.");
    let offers = 0;
    for (const route of routes) {
        const expected = expectedById.get(route.id);
        const evidence = route.evidence.find(e => e.dataset === "WFCD: Market item prices");
        if (expected === undefined && !evidence) continue;
        const itemPath = route.rewardItemId.slice("items:".length);
        const hasExportPrice = matchesPinnedPlatinumPrice(route, exportPrices);
        const wfcdPrice = prices.get(itemPath);
        if (expected !== route.rewardItemId || !route.rewardItemId.startsWith("items:") || wfcdPrice === undefined
            || route.sourceId !== "data:market/platinum" || route.sourceKind !== "market" || route.costs.length !== 1
            || route.costs[0]?.currencyId !== "currency:platinum" || route.quantityMin !== 1 || route.quantityMax !== 1
            || route.chance.kind !== "known" || route.chance.value !== 1 || classifyRouteAvailability(route) !== "permanent"
            || (!hasExportPrice && (!evidence || evidence.recordPath !== itemPath || evidence.recordKey !== sha || route.costs[0]?.amount !== wfcdPrice)))
            throw new Error("Platinum Market crosswalk changed: " + route.rewardItemId);
        expectedById.delete(route.id);
        offers++;
    }
    if (expectedById.size) throw new Error("Missing Platinum Market offer: " + expectedById.values().next().value);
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
    return { offers, retired: retired.length, sha };
}
