import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

const sourceRates: Record<string, number> = {
    "data:resourcebyavatar/tusk-thumper": 0.1668,
    "data:resourcebyavatar/tusk-thumper-bull": 0.2502,
    "data:resourcebyavatar/tusk-thumper-doma": 0.3336,
    "data:resourcebyavatar/narmer-thumper": 0.1668,
    "data:resourcebyavatar/narmer-thumper-bull": 0.2502,
    "data:resourcebyavatar/narmer-thumper-doma": 0.3336,
};
const design = { source: "official" as const, dataset: "Warframe Rebalance: Open World Economies",
    sourceUrl: "https://forums.warframe.com/topic/1250412-warframe-rebalance-open-world-economies/",
    field: "Announced Thumper multi-resource drop system", confidence: "verified" as const };
const counterpart = { source: "official" as const, dataset: "Warframe Update 31.1: Echoes of War",
    sourceUrl: "https://forums.warframe.com/topic/1299619-update-3110-echoes-of-war/",
    field: "Narmer Thumpers share counterpart drop tables", confidence: "verified" as const };
const reason = "The source lists a multi-drop resource table. Its displayed percentage does not establish the chance of receiving this resource on one defeat.";

/** The flat feed percentages sum to 400%, 600% or 800%. They cannot be
 * interpreted as independent per-defeat probabilities for these multi-drop tables. */
export function reconcileThumperResourceTables(routes: readonly AcquisitionRoute[]) {
    const crosswalk: { routeId: string; sourceId: string; itemId: string; beforeFingerprint: string; beforeChance: AcquisitionRoute["chance"] }[] = [];
    const updated = routes.map(route => {
        const rate = sourceRates[route.sourceId];
        if (rate === undefined) return route;
        if (route.sourceKind !== "enemy" || (route.chance.kind === "known"
            && (route.chance.semantics !== "independent-roll" || Math.abs(route.chance.value - rate) > 1e-8)))
            throw new Error("Review changed Thumper resource rate: " + JSON.stringify([route.id, route.sourceId, route.sourceKind, route.chance, rate]));
        crosswalk.push({ routeId: route.id, sourceId: route.sourceId, itemId: route.rewardItemId,
            beforeFingerprint: researchFingerprint(route), beforeChance: route.chance });
        return { ...route, context: { ...route.context, stageLabel: "Resource drops" },
            chance: { kind: "unknown" as const, reason, reasonCode: "unresolved" as const },
            evidence: [...route.evidence, design, ...(route.sourceId.includes("/narmer-") ? [counterpart] : [])] };
    });
    return { routes: updated, crosswalk: crosswalk.sort((a, b) => a.routeId.localeCompare(b.routeId, "en")) };
}

export function buildThumperResourceReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => Object.hasOwn(sourceRates, r.sourceId) && r.evidence.some(e => e.dataset === design.dataset))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|thumper-resources", itemId: r.rewardItemId,
            sourceId: r.sourceId, routeIds: [r.id], fingerprint: researchFingerprint([r]),
            scope: "thumper-resource-table", status: "in progress",
            nextAction: "Verify resource membership, per-defeat selection probabilities and quantities against current evidence.",
        }));
}

export function auditThumperResourceTables(routes: readonly AcquisitionRoute[]) {
    const selected = routes.filter(r => Object.hasOwn(sourceRates, r.sourceId));
    if (selected.length !== 152) throw new Error("Review Thumper resource table coverage: " + selected.length);
    for (const r of selected) {
        if (r.chance.kind !== "unknown" || r.chance.reasonCode !== "unresolved"
            || !r.evidence.some(e => e.dataset === design.dataset)
            || (r.sourceId.includes("/narmer-") && !r.evidence.some(e => e.dataset === counterpart.dataset)))
            throw new Error("Invalid Thumper resource correction: " + r.id);
    }
}
