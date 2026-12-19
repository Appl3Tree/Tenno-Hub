import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

// These names share the curated vendor identities in sourceCatalogBuilder.
const vendorAliases: Record<string, string> = {
    "data:vendor/simaris": "data:vendor/syndicate/cephalon-simaris",
    "data:vendor/deimos/entrati": "data:vendor/syndicate/entrati",
    "data:vendor/kahl-garrison/chipper": "data:vendor/syndicate/kahls-garrison",
    "data:vendor/cetus/ostron": "data:vendor/syndicate/ostron",
    "data:vendor/fortuna/solaris-united": "data:vendor/syndicate/solaris-united",
    "data:vendor/zariman/holdfasts": "data:vendor/syndicate/the-holdfasts",
    "data:vendor/cetus/quills": "data:vendor/syndicate/the-quills",
    "data:vendor/fortuna/ventkids": "data:vendor/syndicate/ventkids",
    "data:vendor/fortuna/vox-solaris": "data:vendor/syndicate/vox-solaris",
    "data:vendor/deimos/necraloid": "data:vendor/syndicate/necraloid"
};
const normalize = (v: unknown) => String(v).normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ").replace(/\s*[-–]\s*/g, "-");

export function buildAcquisitionSemanticReview(routes: readonly AcquisitionRoute[]) {
    const contexts = new Map<string, AcquisitionRoute[]>(), vendors = new Map<string, AcquisitionRoute[]>();
    for (const r of routes) {
        // Table IDs identify projections. Other context fields can identify distinct opportunities.
        const context = Object.entries(r.context).filter(([k]) => k !== "tableId")
            .sort(([a], [b]) => a.localeCompare(b, "en")).map(([k,v]) => [k, normalize(v)]);
        const key = JSON.stringify([r.rewardItemId, r.sourceId, r.sourceKind, context]);
        const group = contexts.get(key) ?? []; group.push(r); contexts.set(key, group);
        if (r.sourceKind === "vendor") {
            const vendorKey = JSON.stringify([r.rewardItemId, vendorAliases[r.sourceId] ?? r.sourceId]);
            const same = vendors.get(vendorKey) ?? []; same.push(r); vendors.set(vendorKey, same);
        }
    }
    const compact = (r: AcquisitionRoute) => ({id: r.id, sourceId: r.sourceId, quantity: [r.quantityMin, r.quantityMax],
        chance: r.chance, costs: r.costs, context: r.context});
    const collisions = [...contexts.values()].filter(g => g.length > 1).map(g => {
        const ranges = g.map(r => [r.quantityMin, r.quantityMax] as const);
        const distinct = ranges.every(([lo, hi], i) => lo !== null && hi !== null && ranges.every(([otherLo, otherHi], j) =>
            i === j || (otherLo !== null && otherHi !== null && (hi < otherLo || otherHi < lo))));
        return {itemId: g[0]!.rewardItemId, sourceId: g[0]!.sourceId,
            disposition: distinct ? "different-quantities" : "review-required",
            routes: g.sort((a,b) => a.id.localeCompare(b.id, "en")).map(compact)};
    }).sort((a,b) => (a.itemId + a.sourceId + a.routes[0]!.id).localeCompare(b.itemId + b.sourceId + b.routes[0]!.id, "en"));
    const aliasGroups = [...vendors.values()].filter(g => new Set(g.map(r => r.sourceId)).size > 1)
        .map(g => ({itemId: g[0]!.rewardItemId, routes: g.sort((a,b) => a.id.localeCompare(b.id, "en")).map(compact)}))
        .sort((a,b) => a.itemId.localeCompare(b.itemId, "en"));
    return {schemaVersion: 1, scope: "Same-source context collisions and documented vendor aliases; other equivalences remain open.",
        counts: {contextGroups: collisions.length, differentQuantityGroups: collisions.filter(g => g.disposition === "different-quantities").length,
            unresolvedContextGroups: collisions.filter(g => g.disposition === "review-required").length,
            vendorAliasGroups: aliasGroups.length}, collisions, aliasGroups};
}
