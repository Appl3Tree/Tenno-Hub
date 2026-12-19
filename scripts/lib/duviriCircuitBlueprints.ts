import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import snapshot from "../data/acquisition-overhaul/duviri-tier6-blueprint-slots.v1.json";

const sourceId = "data:node/duviri/endless-tier-6";

/** Preserve the published random Tier 6 opportunities as weekly progression rewards. */
export function reconcileCircuitBlueprints(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], sha: string) {
    if (sha !== snapshot.officialSha256 || snapshot.slots.length !== 29) throw new Error("Review Circuit blueprint table.");
    const updates = new Map<string, AcquisitionRoute>();
    const evidence: SourceEvidence[] = [
        { source: "official", dataset: "Digital Extremes published drop tables", recordKey: sha,
            field: "Normal Circuit Tier 6 blueprint reward and chance", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" },
        { source: "warframe-wiki", dataset: "Warframe Wiki: The Circuit", recordKey: "revision:" + snapshot.wikiRevision,
            field: "Weekly Normal Circuit progression and quest access", sourceUrl: "https://wiki.warframe.com/w/The_Circuit?oldid=" + snapshot.wikiRevision, confidence: "verified" },
    ];
    for (const slot of snapshot.slots) {
        const published = rows.filter(r => r.sourceId === sourceId && r.section === "Missions" && r.label === slot.label);
        const matches = routes.filter(r => r.sourceId === sourceId && r.rewardAlias.value === slot.label);
        const route = matches[0], row = published[0];
        if (published.length !== 1 || matches.length !== 1 || !route || !row || route.rewardItemId !== slot.itemId
            || route.sourceKind !== "mission" || route.chance.kind !== "known" || Math.abs(route.chance.value - row.chance) > 1e-9
            || route.inputs.length || route.costs.length || updates.has(route.id))
            throw new Error("Review Circuit blueprint slot: " + slot.label);
        updates.set(route.id, { ...route, quantityMin: 1, quantityMax: 1,
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }],
            availability: "available", context: { ...route.context, locationLabel: "The Circuit (Normal), Tier 6",
                availabilityWindow: "Once per weekly Normal Circuit reward track" },
            evidence: [...route.evidence.filter(e => !evidence.some(x => x.dataset === e.dataset && x.field === e.field)), ...evidence] });
    }
    return routes.map(r => updates.get(r.id) ?? r);
}

export function auditCircuitBlueprints(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], sha: string) {
    const expected = reconcileCircuitBlueprints(routes, rows, sha);
    if (expected.some((r, i) => r !== routes[i] && JSON.stringify(r) !== JSON.stringify(routes[i])))
        throw new Error("Circuit blueprint reward evidence changed.");
}
