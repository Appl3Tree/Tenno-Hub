import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";
import { auditReviewedBossModReward } from "./distinctEnemyModTables";

const itemId = "mods:/Lotus/Upgrades/Mods/Warframe/AvatarPowerMaxMod";
const sourceId = "data:enemymod/bailiff";
const evidence: SourceEvidence[] = [
    { source: "official", dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables",
        field: "Bailiff Flow mod slot and source roll", confidence: "verified" },
    { source: "warframe-wiki", dataset: "Bailiff", sourceUrl: "https://wiki.warframe.com/w/Bailiff",
        field: "Flow effective chance per kill", confidence: "verified" },
];
function checkSlots(rows: readonly OfficialRow[]) {
    const slots = rows.filter(r => r.section === "Mod Drops by Source" && r.sourceId === sourceId && r.label === "Flow");
    if (slots.length !== 2 || new Set(slots.map(r => r.tableFingerprint)).size !== 2
        || slots.some(r => r.chance !== .0101 || r.trigger !== .03)) throw new Error("Review changed Bailiff Flow tables");
}
export function reconcileBailiffFlow(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    checkSlots(rows);
    let count = 0;
    const result = routes.map(r => {
        if (r.rewardItemId !== itemId || r.sourceId !== sourceId) return r;
        if (++count !== 1 || r.sourceKind !== "enemy" || r.context.enemyId !== sourceId || r.rewardAlias.value !== "Flow"
            || r.chance.kind !== "unknown" || r.inputs.length || r.costs.length) throw new Error("Review changed Bailiff Flow route");
        return { ...r, chance: { kind: "conditional" as const, value: .0101, semantics: "table-slot" as const,
            condition: "Source mod drop roll", trigger: { kind: "known" as const, value: .03, semantics: "independent-roll" as const } },
            quantityMin: 1, quantityMax: 1, inputDisposition: "none" as const, costsDisposition: "none" as const,
            availability: "available" as const, evidence: [...r.evidence, ...evidence] };
    });
    if (count !== 1) throw new Error("Missing Bailiff Flow route");
    return result;
}
export function buildBailiffFlowReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.rewardItemId === itemId && r.sourceId === sourceId && r.evidence.some(e => e.field === "Reviewed complete enemy mod pool"))
        .sort((a, b) => a.id.localeCompare(b.id, "en"))
        .map(r => ({ key: `${itemId}|${sourceId}|${r.context.tableId ?? r.id}|bailiff-flow-slot`, itemId, sourceId, routeIds: [r.id],
            fingerprint: researchFingerprint([r]), scope: "bailiff-flow-slot",
            status: r.availability === "available" ? "in progress" : "blocked",
            nextAction: "Resolve source variants and verify other Flow acquisition methods." }));
}
export function auditBailiffFlow(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    checkSlots(rows);
    auditReviewedBossModReward(routes, rows, sourceId, itemId);
    const found = routes.filter(r => r.rewardItemId === itemId && r.sourceId === sourceId && r.availability === "available");
    const r = found[0];
    if (found.length !== 1 || !r || r.chance.kind !== "conditional" || r.chance.value !== .0101
        || r.chance.trigger.kind !== "known" || r.chance.trigger.value !== .03 || r.quantityMin !== 1
        || r.availability !== "available") throw new Error("Invalid Bailiff Flow route");
}
