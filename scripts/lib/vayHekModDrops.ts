import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";
import { auditReviewedBossModReward } from "./distinctEnemyModTables";

const sourceId = "data:enemymod/councilor-vay-hek";
const mods = [
    { id: "mods:/Lotus/Upgrades/Mods/Rifle/WeaponFreezeDamageMod", name: "Cryo Rounds" },
    { id: "mods:/Lotus/Upgrades/Mods/Melee/WeaponFireDamageMod", name: "Molten Impact" },
] as const;
const evidence: SourceEvidence[] = [
    { source: "official", dataset: "Digital Extremes published drop tables", sourceUrl: "https://www.warframe.com/droptables",
        field: "Councilor Vay Hek mod slot and source roll", confidence: "verified" },
    { source: "warframe-wiki", dataset: "Councilor Vay Hek", sourceUrl: "https://wiki.warframe.com/w/Councilor_Vay_Hek",
        field: "Oro assassination and Mastery Rank 5 access", confidence: "verified" },
];
function checkSlots(rows: readonly OfficialRow[], name: string) {
    const slots = rows.filter(r => r.section === "Mod Drops by Source" && r.sourceId === sourceId && r.label === name);
    const fingerprints = new Set(slots.map(r => r.tableFingerprint));
    if (slots.length !== 2 || fingerprints.size !== 2 || slots.some(r => Math.abs(r.chance - .0442) > 1e-8 || r.trigger !== 1))
        throw new Error("Review changed Vay Hek mod table: " + name);
}
export function reconcileVayHekMods(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const seen = new Set<string>();
    const result = routes.map(r => {
        const mod = mods.find(m => m.id === r.rewardItemId);
        if (!mod || r.sourceId !== sourceId) return r;
        checkSlots(rows, mod.name);
        if (seen.has(mod.id) || r.rewardAlias.value !== mod.name || r.sourceKind !== "enemy"
            || r.context.enemyId !== sourceId || r.chance.kind !== "unknown" || r.inputs.length || r.costs.length || r.prerequisites.length)
            throw new Error("Review changed Vay Hek route: " + r.id);
        seen.add(mod.id);
        return { ...r, context: { ...r.context, locationLabel: "Oro, Earth (Councilor Vay Hek)" },
            chance: { kind: "conditional" as const, value: .0442, semantics: "table-slot" as const,
                condition: "Source mod drop roll", trigger: { kind: "known" as const, value: 1, semantics: "independent-roll" as const } },
            quantityMin: 1, quantityMax: 1, inputDisposition: "none" as const, costsDisposition: "none" as const,
            prerequisitesDisposition: "partially-known" as const, prerequisites: [{ kind: "mastery" as const, id: PR.MR_5 }],
            availability: "available" as const, evidence: [...r.evidence, ...evidence] };
    });
    if (seen.size !== mods.length) throw new Error("Missing Vay Hek mod routes");
    return result;
}
export function buildVayHekModReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === sourceId && mods.some(m => m.id === r.rewardItemId))
        .sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: `${r.rewardItemId}|${sourceId}|${r.context.tableId ?? r.id}|vay-hek-mod-slot`, itemId: r.rewardItemId, sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "vay-hek-mod-slot",
            status: r.availability === "available" ? "in progress" : "blocked",
            nextAction: r.availability === "available"
                ? "Verify remaining methods and source variants for this mod."
                : "Resolve enemy variant access for this published mod table." }));
}
export function auditVayHekMods(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    for (const mod of mods) {
        checkSlots(rows, mod.name);
        auditReviewedBossModReward(routes, rows, sourceId, mod.id);
        const found = routes.filter(r => r.sourceId === sourceId && r.rewardItemId === mod.id && r.availability === "available");
        const r = found[0];
        if (found.length !== 1 || !r || r.chance.kind !== "conditional" || Math.abs(r.chance.value - .0442) > 1e-8
            || r.chance.trigger.kind !== "known" || r.chance.trigger.value !== 1 || r.quantityMin !== 1 || r.quantityMax !== 1
            || r.availability !== "available" || !r.prerequisites.some(p => p.id === PR.MR_5))
            throw new Error("Invalid Vay Hek mod route: " + mod.name);
    }
}
