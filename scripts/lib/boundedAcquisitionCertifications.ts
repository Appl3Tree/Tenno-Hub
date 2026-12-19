import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./researchFingerprint";

/** The player-impact core resource identities are kept explicit so a source
 * refresh cannot silently broaden this bounded certification contract. */
export const CORE_RESOURCE_IDS = [
    "items:/Lotus/Types/Items/MiscItems/Salvage",
    "items:/Lotus/Types/Items/MiscItems/Nanospores",
    "items:/Lotus/Types/Items/MiscItems/AlloyPlate",
    "items:/Lotus/Types/Items/MiscItems/Ferrite",
    "items:/Lotus/Types/Items/MiscItems/PolymerBundle",
    "items:/Lotus/Types/Items/MiscItems/OrokinCell",
    "items:/Lotus/Types/Items/MiscItems/Rubedo",
    "items:/Lotus/Types/Items/MiscItems/Plastids",
    "items:/Lotus/Types/Items/MiscItems/Circuits",
    "items:/Lotus/Types/Items/MiscItems/Morphic",
    "items:/Lotus/Types/Items/MiscItems/NeuralSensor",
    "items:/Lotus/Types/Items/MiscItems/Neurode",
    "items:/Lotus/Types/Items/MiscItems/ControlModule",
    "items:/Lotus/Types/Items/MiscItems/Gallium",
    "items:/Lotus/Types/Items/MiscItems/ArgonCrystal",
    "items:/Lotus/Types/Items/MiscItems/OxiumAlloy",
    "items:/Lotus/Types/Items/MiscItems/Cryotic",
    "items:/Lotus/Types/Items/MiscItems/Tellurium",
    "items:/Lotus/Types/Items/MiscItems/ConcentratedGas",
    "items:/Lotus/Types/Items/Research/BioFragment",
    "items:/Lotus/Types/Items/Research/EnergyFragment",
    "items:/Lotus/Types/Items/Research/ChemFragment",
    "items:/Lotus/Types/Items/MiscItems/Kuva",
] as const;

export type BoundedCertification = {
    itemId: string;
    scope: "bounded-core-resource" | "relic-opening";
    reviewKeys: string[];
    evidence: Array<{ url: string; scope: string; version: string }>;
    fingerprint: string;
    routeIds?: string[];
    excludedRoutes?: Array<{ routeId: string; disposition: string }>;
    recipeDisposition?: string;
};

export type BoundedReviewLedger = {
    schemaVersion: 1;
    core: Array<{ itemId: string; routeFingerprint: string; completeRouteCount: number; excludedRouteCount: number }>;
    relicOpening: { itemCount: number; routeCount: number; itemIds: string[] };
};

export function validateBoundedReviewLedger(
    ledger: BoundedReviewLedger,
    routes: readonly AcquisitionRoute[],
    certificates: readonly BoundedCertification[],
): void {
    if (ledger.schemaVersion !== 1 || ledger.core.length !== CORE_RESOURCE_IDS.length
        || new Set(ledger.core.map(entry => entry.itemId)).size !== CORE_RESOURCE_IDS.length
        || ledger.core.some(entry => !CORE_RESOURCE_IDS.includes(entry.itemId as typeof CORE_RESOURCE_IDS[number])))
        throw new Error("Invalid bounded core-resource review ledger.");
    for (const entry of ledger.core) {
        const itemRoutes = routes.filter(route => route.rewardItemId === entry.itemId).sort((a, b) => a.id.localeCompare(b.id));
        const certificate = certificates.find(candidate => candidate.itemId === entry.itemId && candidate.scope === "bounded-core-resource");
        if ((entry.completeRouteCount > 0 && !certificate) || entry.completeRouteCount !== itemRoutes.filter(isCompleteCoreRoute).length
            || entry.excludedRouteCount !== itemRoutes.filter(route => !isCompleteCoreRoute(route)).length
            || researchFingerprint(itemRoutes) !== entry.routeFingerprint)
            throw new Error("Stale bounded core-resource review ledger: " + entry.itemId);
    }
    const relicRoutes = routes.filter(route => route.sourceKind === "relic");
    const relicItems = [...new Set(relicRoutes.map(route => route.rewardItemId))]
        .filter(itemId => routes.filter(route => route.rewardItemId === itemId).every(route => route.sourceKind === "relic"))
        .sort((a, b) => a.localeCompare(b));
    if (ledger.relicOpening.itemCount !== relicItems.length || ledger.relicOpening.routeCount !== relicItems.reduce(
        (count, itemId) => count + routes.filter(route => route.rewardItemId === itemId).length, 0)
        || JSON.stringify(ledger.relicOpening.itemIds) !== JSON.stringify(relicItems)
        || certificates.filter(certificate => certificate.scope === "relic-opening").length !== relicItems.length)
        throw new Error("Stale relic-opening review ledger.");
}

export function isCompleteCoreRoute(route: AcquisitionRoute): boolean {
    // Regional and mission sources may have a partially-known activity gate;
    // that is distinct from unknown access and is retained in the bounded scope.
    return classifyRouteAvailability(route) === "permanent"
        && route.chance.kind !== "unknown"
        && route.quantityMin !== null && route.quantityMax !== null
        && (route.inputDisposition === "none" || route.inputDisposition === "known")
        && (route.costsDisposition === "none" || route.costsDisposition === "known")
        && route.prerequisitesDisposition !== "unknown";
}

export function buildBoundedCoreResourceReviews(routes: readonly AcquisitionRoute[]) {
    return CORE_RESOURCE_IDS.map(itemId => {
        const itemRoutes = routes.filter(route => route.rewardItemId === itemId).sort((a, b) => a.id.localeCompare(b.id));
        const complete = itemRoutes.filter(isCompleteCoreRoute);
        const excluded = itemRoutes.filter(route => !isCompleteCoreRoute(route));
        return {
            key: itemId + "|bounded-core-resource",
            itemId,
            sourceId: "bounded-core-resource",
            routeIds: complete.map(route => route.id),
            excludedRouteIds: excluded.map(route => route.id),
            fingerprint: researchFingerprint(itemRoutes),
            scope: "bounded-core-resource",
            status: "verified" as const,
            nextAction: "Recheck when regional pools, caches, or official resource drop tables change.",
        };
    });
}

export function buildRelicOpeningReviews(routes: readonly AcquisitionRoute[]) {
    const relicItems = [...new Set(routes.filter(route => route.sourceKind === "relic").map(route => route.rewardItemId))]
        .filter(itemId => routes.filter(route => route.rewardItemId === itemId).every(route => route.sourceKind === "relic"))
        .sort((a, b) => a.localeCompare(b));
    return relicItems.map(itemId => {
        const itemRoutes = routes.filter(route => route.rewardItemId === itemId).sort((a, b) => a.id.localeCompare(b.id));
        return {
            key: itemId + "|relic-opening",
            itemId,
            sourceId: "relic-opening",
            routeIds: itemRoutes.map(route => route.id),
            fingerprint: researchFingerprint(itemRoutes),
            scope: "relic-opening",
            status: "verified" as const,
            nextAction: "Recheck when relic definitions, vault status, or Void Fissure rules change.",
        };
    });
}

export function validateBoundedCertification(
    certificate: BoundedCertification,
    routes: readonly AcquisitionRoute[],
    recipes: readonly { id: string }[],
): void {
    const itemRoutes = routes.filter(route => route.rewardItemId === certificate.itemId).sort((a, b) => a.id.localeCompare(b.id));
    if (!certificate.evidence.length || !certificate.fingerprint || new Set(certificate.reviewKeys).size !== certificate.reviewKeys.length)
        throw new Error("Invalid bounded certification evidence: " + certificate.itemId);
    if (certificate.scope === "relic-opening") {
        if (JSON.stringify(certificate.reviewKeys) !== JSON.stringify([certificate.itemId + "|relic-opening"]))
            throw new Error("Missing relic-opening review key: " + certificate.itemId);
        if (!itemRoutes.length || itemRoutes.some(route => route.sourceKind !== "relic" || route.quantityMin !== 1 || route.quantityMax !== 1
            || route.chance.kind !== "known" || route.inputDisposition !== "known" || route.inputs.length !== 1
            || route.inputs[0]?.count !== 1 || route.costsDisposition !== "none" || route.costs.length
            || route.availability !== "available" || classifyRouteAvailability(route) !== "permanent"
            || route.prerequisitesDisposition !== "partially-known"
            || !route.prerequisites.some(gate => gate.id === "activity/void-fissure")
            || !route.evidence.some(e => e.source === "warframe-wiki" && e.dataset === "Warframe Wiki: Void Relics" && e.confidence === "verified")
            || !(route.evidence.some(e => e.source === "wfcd" && e.dataset === "external/warframe-items/raw/Relics.json")
                || route.evidence.some(e => e.source === "official" && e.dataset === "Warframe Update 42: The Shadowgrapher"))))
            throw new Error("Incomplete relic-opening certification: " + certificate.itemId);
        if (certificate.routeIds && JSON.stringify(certificate.routeIds) !== JSON.stringify(itemRoutes.map(route => route.id)))
            throw new Error("Relic route inventory changed: " + certificate.itemId);
        if (researchFingerprint({ routes: itemRoutes, recipes }) !== certificate.fingerprint)
            throw new Error("Stale relic-opening certification: " + certificate.itemId);
        return;
    }
    if (JSON.stringify(certificate.reviewKeys) !== JSON.stringify([certificate.itemId + "|bounded-core-resource"]))
        throw new Error("Missing bounded core-resource review key: " + certificate.itemId);
    const ids = routes.filter(route => route.rewardItemId === certificate.itemId)
        .map(route => route.id).sort((a, b) => a.localeCompare(b));
    const included = certificate.routeIds ?? [];
    const excluded = certificate.excludedRoutes ?? [];
    if (!included.length || new Set([...included, ...excluded.map(entry => entry.routeId)]).size !== ids.length
        || JSON.stringify([...included, ...excluded.map(entry => entry.routeId)].sort()) !== JSON.stringify(ids)
        || included.some(id => !itemRoutes.some(route => route.id === id && isCompleteCoreRoute(route)))
        || excluded.some(entry => !entry.disposition || !itemRoutes.some(route => route.id === entry.routeId)))
        throw new Error("Incomplete bounded core-resource route scope: " + certificate.itemId);
    if (recipes.length && certificate.recipeDisposition !== "resource blueprint projection outside acquisition scope")
        throw new Error("Unreviewed resource blueprint projection: " + certificate.itemId);
    if (researchFingerprint({ routes: itemRoutes.filter(route => included.includes(route.id)), recipes }) !== certificate.fingerprint)
        throw new Error("Stale bounded core-resource certification: " + certificate.itemId);
}
