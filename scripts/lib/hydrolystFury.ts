import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";
const itemId = "mods:/Lotus/Upgrades/CosmeticEnhancers/Offensive/GolemArcaneMeleeDamageOnCrit";
const kill = "data:enemymod/eidolon-hydrolyst", capture = kill + "-special";
const evidence: SourceEvidence[] = [
    { source: "official", dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables",
        field: "Hydrolyst Fury kill and capture slots", confidence: "verified" },
    { source: "warframe-wiki", dataset: "Eidolon Hydrolyst", sourceUrl: "https://wiki.warframe.com/w/Eidolon_Hydrolyst",
        field: "Hydrolyst kill and capture outcomes", confidence: "verified" },
];
export type FuryCrosswalk = { original: AcquisitionRoute; fingerprint: string; targetId: string };
function checkSlots(rows: readonly OfficialRow[]) {
    for (const [source, chance] of [[kill, .1376], [capture, .1124]] as const) {
        const slots = rows.filter(r => r.section === "Mod Drops by Source" && r.sourceId === source && r.label === "Arcane Fury");
        if (slots.length !== 1 || slots[0]!.chance !== chance || slots[0]!.trigger !== 1) throw new Error("Review Hydrolyst Fury table: " + source);
    }
}
export function reconcileHydrolystFury(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    checkSlots(rows);
    const original = routes.filter(r => r.id === "local-route:097fe4daca41e9096491b9b8");
    const targets = routes.filter(r => r.id === "official-route:c7dd973bafb01333859759f8");
    if (original.length !== 1 || targets.length !== 1 || original[0]!.rewardItemId !== itemId || original[0]!.sourceId !== kill
        || original[0]!.context.tableId !== "json/Mods.json" || original[0]!.chance.kind !== "unknown"
        || original[0]!.inputs.length || original[0]!.costs.length || original[0]!.prerequisites.length
        || targets[0]!.rewardItemId !== itemId || targets[0]!.sourceId !== kill) throw new Error("Review Hydrolyst Fury projection");
    const removed: FuryCrosswalk = { original: original[0]!, fingerprint: researchFingerprint(original[0]), targetId: targets[0]!.id };
    const seen = new Set<string>();
    const kept = routes.filter(r => r.id !== removed.original.id).map(r => {
        if (r.rewardItemId !== itemId || (r.sourceId !== kill && r.sourceId !== capture)) return r;
        const chance = r.sourceId === kill ? .1376 : .1124;
        if (seen.has(r.sourceId) || r.sourceKind !== "enemy" || r.chance.kind !== "conditional" || r.chance.value !== chance
            || r.chance.trigger.kind !== "known" || r.chance.trigger.value !== 1) throw new Error("Review Hydrolyst Fury route");
        seen.add(r.sourceId);
        return { ...r, context: { ...r.context, locationLabel: "Plains of Eidolon, Earth",
            variant: r.sourceId === kill ? "Hydrolyst kill" : "Hydrolyst capture with three charged Eidolon Lures" },
            quantityMin: 1, quantityMax: 1, inputDisposition: "partially-known" as const, costsDisposition: "none" as const,
            prerequisitesDisposition: "partially-known" as const, prerequisites: [{ kind: "other" as const, id: PR.HUB_CETUS }],
            availability: "available" as const, evidence: [...r.evidence, ...evidence] };
    });
    if (seen.size !== 2) throw new Error("Missing Hydrolyst Fury outcome");
    return { routes: kept, removed };
}
export function auditHydrolystFury(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[], crosswalk: FuryCrosswalk) {
    checkSlots(rows);
    const target = routes.find(r => r.id === crosswalk.targetId);
    if (researchFingerprint(crosswalk.original) !== crosswalk.fingerprint || routes.some(r => r.id === crosswalk.original.id)
        || !target || target.rewardItemId !== itemId || target.sourceId !== kill) throw new Error("Invalid Hydrolyst Fury crosswalk");
    for (const [source, chance] of [[kill, .1376], [capture, .1124]] as const) {
        const found = routes.filter(r => r.rewardItemId === itemId && r.sourceId === source);
        if (found.length !== 1 || found[0]!.chance.kind !== "conditional" || found[0]!.chance.value !== chance
            || found[0]!.availability !== "available" || !found[0]!.context.variant) throw new Error("Invalid Hydrolyst Fury outcome");
    }
}
export function buildHydrolystFuryReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.rewardItemId === itemId && (r.sourceId === kill || r.sourceId === capture)
        && r.evidence.some(e => e.field === "Hydrolyst Fury kill and capture slots")).map(r => ({
            key: itemId + "|" + r.sourceId + "|hydrolyst-fury", itemId, sourceId: r.sourceId, routeIds: [r.id],
            fingerprint: researchFingerprint([r]), scope: "hydrolyst-fury-outcome", status: "in progress",
            nextAction: "Verify all remaining Arcane Fury sources and availability conditions." }));
}
