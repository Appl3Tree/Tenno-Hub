import { SY } from "../ids/syndicateIds";
import { SYNDICATE_VENDOR_CATALOG, type SyndicateCostLine } from "../catalog/syndicates/syndicateVendorCatalog";
import { resolveOfferingIdentity } from "./offeringOwnership";
import { getOfferingRankGate, type OfferingRankGate } from "./offeringRankGate";
import { exactOfferingIdentity } from "./offeringIdentityCandidates";
import type { Inventory, SyndicateState } from "../types";
import { validSpendableStanding } from "../account/standingReconciliation";
import { PR, type PrereqId } from "../ids/prereqIds";
import { canonicalizeVendorSourceId, SYNDICATE_SOURCE_IDS } from "./vendorSourceCanonical";

export { canonicalizeVendorSourceId, SYNDICATE_SOURCE_IDS };

// The catalog explicitly lists these completion requirements on individual offerings.
const offeringPrerequisites: Record<string, PrereqId> = {
    Natah: PR.NATAH, "The War Within": PR.WAR_WITHIN, "Saya's Vigil": PR.SAYA_VIGIL,
    "The Limbo Theorem": PR.LIMBO_THEOREM, "The New Strange": PR.NEW_STRANGE,
    "Neptune Junction": PR.JUNCTION_URANUS_NEPTUNE, "Uranus Junction": PR.JUNCTION_SATURN_URANUS,
    "Pluto Junction": PR.JUNCTION_NEPTUNE_PLUTO, "Hidden Messages": PR.HIDDEN_MESSAGES,
    "Chains of Harrow": PR.CHAINS_HARROW, "The Waverider": PR.WAVERIDER, "Sands of Inaros": PR.SANDS_INAROS,
    "The Silver Grove": PR.SILVER_GROVE, "The Glast Gambit": PR.GLAST_GAMBIT,
    "Octavia's Anthem": PR.OCTAVIA_ANTHEM, "The Jordas Precept": PR.JORDAS_PRECEPT,
    "The Archwing": PR.ARCHWING, "Mask of the Revenant": PR.MASK_REVENANT, "Vox Solaris": PR.VOX_SOLARIS,
    "The Deadlock Protocol": PR.DEADLOCK_PROTOCOL, "Call of the Tempestarii": PR.CALL_TEMPESTARII,
    "Heart of Deimos": PR.HEART_OF_DEIMOS, Erra: PR.ERRA, "The Sacrifice": PR.SACRIFICE,
    "The Second Dream": PR.SECOND_DREAM, "Chimera Prologue": PR.CHIMERA_PROLOGUE, "The New War": PR.NEW_WAR,
    "The Duviri Paradox": PR.DUVIRI_PARADOX,
};

export type SyndicateAcquisitionRoute = {
    sourceId: string;
    syndicateId: string;
    vendorId: string;
    vendorName: string;
    gate: OfferingRankGate;
    costs: SyndicateCostLine[];
    rotating: boolean;
    notes?: string;
    sourceUrl?: string;
    prerequisiteIds: PrereqId[];
    unknownPrerequisite?: string;
};

let routesByItemCache: Record<string, SyndicateAcquisitionRoute[]> | null = null;

function ensureRoutesByItem(): Record<string, SyndicateAcquisitionRoute[]> {
    if (routesByItemCache) return routesByItemCache;
    const map: Record<string, SyndicateAcquisitionRoute[]> = Object.create(null);
    for (const syndicate of SYNDICATE_VENDOR_CATALOG) {
        const sourceId = SYNDICATE_SOURCE_IDS[syndicate.id];
        if (!sourceId) continue;
        const vendors = syndicate.vendors?.length ? syndicate.vendors
            : [{ id: "main", name: syndicate.name, offerings: syndicate.offerings ?? [], rankRequired: undefined }];
        for (const vendor of vendors) for (const offering of vendor.offerings) {
            const id = resolveOfferingIdentity(offering, vendor.id, syndicate.id);
            if (!id || !offering.costs.length) continue;
            const requirement = offering.notes?.match(/(?:^|;\s*)Complete (.+?)(?: \(Quest\))?$/)?.[1];
            const prerequisite = requirement ? offeringPrerequisites[requirement] : undefined;
            const route: SyndicateAcquisitionRoute = {
                sourceId, syndicateId: syndicate.id, vendorId: vendor.id, vendorName: vendor.name,
                gate: getOfferingRankGate(offering, vendor.id, syndicate.id, vendor.rankRequired),
                costs: offering.costs, rotating: syndicate.id === SY.OPERATIONAL_SUPPLY || /\brotating\b/i.test(offering.notes ?? ""),
                notes: offering.notes, sourceUrl: offering.sourceUrl,
                prerequisiteIds: prerequisite ? [prerequisite] : [],
                unknownPrerequisite: requirement && !prerequisite ? requirement : undefined,
            };
            (map[id] ??= []).push(route);
        }
    }
    routesByItemCache = map;
    return map;
}

export function getSyndicateAcquisitionRoutes(catalogId: string): readonly SyndicateAcquisitionRoute[] {
    return ensureRoutesByItem()[catalogId] ?? [];
}

/** Check item-specific restrictions for a shared vendor source. Other routes remain independent. */
export function getSyndicateSourcePrerequisites(catalogId: string, sourceId: string, completed: Record<string, boolean>) {
    const canonicalSource = canonicalizeVendorSourceId(sourceId);
    const routes = getSyndicateAcquisitionRoutes(catalogId).filter(route => canonicalizeVendorSourceId(route.sourceId) === canonicalSource);
    if (!routes.length) return { accessible: true, missing: [] as PrereqId[], unknown: false };
    const missing = (route: SyndicateAcquisitionRoute) => route.prerequisiteIds.filter(id => completed[id] !== true);
    if (routes.some(route => !route.unknownPrerequisite && missing(route).length === 0)) {
        return { accessible: true, missing: [] as PrereqId[], unknown: false };
    }
    return { accessible: false, missing: [...new Set(routes.flatMap(missing))],
        unknown: routes.some(route => Boolean(route.unknownPrerequisite)) };
}

/** Unknown balances and unknown gates remain unknown, including untracked item currencies. */
export function evaluateSyndicateAcquisitionRoute(
    route: SyndicateAcquisitionRoute, syndicates: Record<string, SyndicateState>, inventory: Partial<Pick<Inventory, "credits" | "platinum" | "counts">>,
    catalogId?: string
): { rank: "eligible" | "locked" | "unknown"; funds: "sufficient" | "insufficient" | "unknown"; owned: boolean | undefined } {
    const state = syndicates[route.syndicateId];
    const rank = route.gate.kind === "none" ? "eligible" : !state || route.gate.kind === "unknown" ? "unknown"
        : state.rank >= route.gate.rank ? "eligible" : "locked";
    let unknown = false;
    let insufficient = false;
    for (const cost of route.costs) {
        let balance: number | undefined;
        let amount: number | undefined;
        if (cost.kind === "standing") {
            balance = state && state.standingKnown !== false && validSpendableStanding(state.id, state.rank, state.standing)
                ? state.standing : undefined;
            amount = cost.amount;
        }
        else if (cost.kind === "credits") { balance = inventory.credits; amount = cost.amount; }
        else if (cost.kind === "item" || cost.kind === "currency") {
            const id = exactOfferingIdentity(cost.name);
            balance = id ? inventory.counts?.[id] : undefined;
            amount = cost.kind === "item" ? cost.qty : cost.amount;
        } else { unknown = true; continue; }
        if (balance === undefined || amount === undefined) unknown = true;
        else if (balance < amount) insufficient = true;
    }
    const quantity = catalogId ? inventory.counts?.[catalogId] : undefined;
    return { rank, funds: insufficient ? "insufficient" : unknown ? "unknown" : "sufficient",
        owned: quantity === undefined ? undefined : quantity > 0 };
}

/** Purchase details shared by planning views and vendor selectors. */
export function getSyndicatePurchaseDetails(
    catalogId: string, syndicates: Record<string, SyndicateState>,
    inventory: Partial<Pick<Inventory, "credits" | "platinum" | "counts">>, completed: Record<string, boolean>
) {
    return getSyndicateAcquisitionRoutes(catalogId).map(route => ({
        route,
        access: evaluateSyndicateAcquisitionRoute(route, syndicates, inventory, catalogId),
        missingPrerequisites: route.prerequisiteIds.filter(id => completed[id] !== true)
    }));
}
