import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import snapshot from "../data/acquisition-overhaul/faction-syandana-projection-review.v1.json";
import { researchFingerprint } from "./researchFingerprint";

type Entry = { itemId: string; sourceId: string; targetId: string; wikiRevision: number; projection: AcquisitionRoute };
const entries = snapshot.entries as unknown as Entry[];

/** Merge the skin-export projection into the same rank-specific vendor purchase. */
export function mergeFactionSyandanaProjections(routes: readonly AcquisitionRoute[], protectedItems: ReadonlySet<string>): AcquisitionRoute[] {
    if (snapshot.schemaVersion !== 1 || entries.length !== 6) throw new Error("Review faction Syandana crosswalk.");
    const byId = new Map(routes.map(r => [r.id, r]));
    const removed = new Set<string>(), replacements = new Map<string, AcquisitionRoute>();
    for (const e of entries) {
        const projection = byId.get(e.projection.id), target = byId.get(e.targetId);
        if (!projection || !target || protectedItems.has(e.itemId) || !e.wikiRevision
            || researchFingerprint(projection) !== researchFingerprint(e.projection)
            || !projection.id.startsWith("local-route:") || projection.context.tableId !== "json/Skins.json"
            || projection.rewardItemId !== e.itemId || target.rewardItemId !== e.itemId
            || projection.sourceId !== e.sourceId || target.sourceId !== e.sourceId
            || !target.context.tableId?.startsWith("syndicates/") || target.costs.length !== 1
            || target.costs[0]?.amount !== 100000 || !projection.context.locationLabel
            || !target.context.tableId.endsWith("/" + projection.context.locationLabel)
            || projection.rewardAlias.value !== target.rewardAlias.value || projection.availability !== "unknown")
            throw new Error("Stale faction Syandana projection: " + e.itemId);
        removed.add(projection.id);
        replacements.set(target.id, { ...target, evidence: [...target.evidence, ...projection.evidence, {
            source: "warframe-wiki", dataset: "Warframe Wiki: Syndicate Syandana",
            sourceUrl: "https://wiki.warframe.com/w/index.php?oldid=" + e.wikiRevision,
            recordKey: "revision:" + e.wikiRevision, field: "Syndicate Syandana rank and price", confidence: "verified",
        }] });
    }
    return routes.filter(r => !removed.has(r.id)).map(r => replacements.get(r.id) ?? r);
}

export function auditFactionSyandanaProjections(routes: readonly AcquisitionRoute[]) {
    for (const e of entries) {
        const target = routes.find(r => r.id === e.targetId);
        if (routes.some(r => r.id === e.projection.id) || !target || target.rewardItemId !== e.itemId
            || !target.evidence.some(x => x.recordKey === "revision:" + e.wikiRevision && x.field === "Syndicate Syandana rank and price")
            || !e.projection.evidence.every(x => target.evidence.some(y => researchFingerprint(x) === researchFingerprint(y))))
            throw new Error("Missing faction Syandana provenance: " + e.itemId);
    }
}
