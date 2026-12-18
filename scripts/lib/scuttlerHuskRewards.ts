import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const item = "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB";
const sources = ["data:transient/duviri-murmur-invasion-rewards", "data:transient/duviri-murmur-invasion-rewards-steel-path"];
const chances = [.195,.195,.22,.195,.195];
const patch: SourceEvidence = { source: "official", dataset: "Warframe Update 39: Isleweaver",
    field: "The Fragmented awards 16–20 Scuttler Husks on Normal and 20–24 on Steel Path; The Hex unlocks Isleweaver.",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0", confidence: "verified" };
function slots(rows: readonly OfficialRow[]) {
    return sources.flatMap((sourceId, mode) => {
        const start = mode ? 20 : 16;
        const actual = rows.filter(r => r.sourceId === sourceId && r.label.endsWith("X Scuttler Husk"));
        if (actual.length !== 5 || chances.some((chance,i) => actual.filter(r => r.section === "Dynamic Location Rewards"
            && r.rotation === "B" && r.label === (start+i) + "X Scuttler Husk" && Math.abs(r.chance-chance) < 1e-9).length !== 1))
            throw new Error("Scuttler Husk published slots changed: " + sourceId);
        return chances.map((chance,i) => ({ sourceId, steel: mode === 1, quantity: start+i, chance }));
    });
}
export function normalizeScuttlerRows(rows: OfficialRow[]) {
    slots(rows);
    return rows.map(r => sources.includes(r.sourceId) && r.label.endsWith("X Scuttler Husk") ? { ...r, handledCurated: true as const } : r);
}
export function reconcileScuttler(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const published = slots(rows);
    const old = routes.filter(r => sources.includes(r.sourceId) && r.rewardItemId === item);
    if (old.length !== 2 || sources.some(id => old.filter(r => r.sourceId === id).length !== 1))
        throw new Error("Scuttler Husk templates changed.");
    const additions = published.map(({sourceId,steel,quantity,chance}) => {
        const template = old.find(r => r.sourceId === sourceId)!;
        const hash = createHash("sha256").update(sourceId + "/" + quantity).digest("hex").slice(0,24);
        return AcquisitionRouteSchema.parse({ ...template, id: template.rewardAlias.value === quantity + "X Scuttler Husk"
            ? template.id : "route:scuttler-husk/" + hash, sourceKind: "mission",
            rewardAlias: { value: quantity + "X Scuttler Husk", scope: "exact-source", sourceDataset: "Duviri Murmur Invasion published rewards",
                rationale: "Published Isleweaver completion quantity.", evidence: patch },
            context: { tableId: template.context.tableId, difficulty: steel ? "Steel Path" : "Normal",
                locationLabel: "Isleweaver, Duviri", stageLabel: "Defeat The Fragmented",
                variant: "Complete the Isleweaver spiral and defeat The Fragmented to receive Scuttler Husks." },
            quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: chance, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: PR.THE_HEX },
                ...(steel ? [{ kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH }] : [])],
            availability: "available", evidence: [...template.evidence.filter(e => e.dataset !== "external/warframe-drop-data/raw/transientRewards.json"),
                { source: "official", dataset: "Duviri Murmur Invasion published rewards", recordKey: sourceId + "|" + quantity,
                    field: "Published B reward quantity and chance", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" }, patch] });
    });
    const chestRows = rows.filter(r => sources.includes(r.sourceId) && r.rotation === "A");
    const chestRoutes = routes.filter(r => sources.includes(r.sourceId) && !old.includes(r));
    if (chestRows.length !== 26 || chestRoutes.length !== 26 || chestRows.some(row =>
        chestRoutes.filter(r => r.sourceId === row.sourceId && r.rewardAlias.value === row.label).length !== 1
        || Math.abs(row.chance - .0769) > 1e-9)) throw new Error("Isleweaver chest table changed.");
    const chest = chestRoutes.map(r => {
        const row = chestRows.find(x => x.sourceId === r.sourceId && x.label === r.rewardAlias.value)!;
        const steel = r.sourceId === sources[1];
        const quantity = Number(row.label.match(/^([0-9]+)X /)?.[1] ?? 1);
        return AcquisitionRouteSchema.parse({ ...r, sourceKind: "mission", availability: "available",
            context: { tableId: r.context.tableId, difficulty: steel ? "Steel Path" : "Normal",
                locationLabel: "Isleweaver, Duviri", stageLabel: "Open the final chest",
                variant: "Open the chest after defeating The Fragmented. This reward is separate from the guaranteed Scuttler Husks." },
            quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: row.chance, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "partially-known",
            prerequisites: [{ kind: "quest", id: PR.THE_HEX },
                ...(steel ? [{ kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH }] : [])],
            evidence: [...r.evidence, patch] });
    });
    return [...routes.filter(r => !sources.includes(r.sourceId)), ...chest, ...additions];
}
export function buildScuttlerReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => sources.includes(r.sourceId)).sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
        key: r.rewardItemId + "|" + r.sourceId + "|" + r.quantityMin + "|isleweaver", itemId: r.rewardItemId, sourceId: r.sourceId,
        routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "scuttler-husk-reward", status: "in progress",
        nextAction: "Check all alternative methods and progression requirements for Scuttler Husks."
    }));
}
export function auditScuttler(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const actual = routes.filter(r => sources.includes(r.sourceId) && r.rewardItemId === item);
    const chest = routes.filter(r => sources.includes(r.sourceId) && r.rewardItemId !== item);
    const chestRows = rows.filter(r => sources.includes(r.sourceId) && r.rotation === "A");
    if (chest.length !== 26 || chestRows.length !== 26 || chestRows.some(row => chest.filter(r =>
        r.sourceId === row.sourceId && r.rewardAlias.value === row.label && r.sourceKind === "mission"
        && r.chance.kind === "known" && r.chance.value === row.chance
        && r.prerequisites.some(p => p.id === PR.THE_HEX) && r.context.stageLabel === "Open the final chest").length !== 1))
        throw new Error("Invalid Isleweaver chest rewards.");
    if (actual.length !== 10 || slots(rows).some(s => actual.filter(r => r.sourceId === s.sourceId
        && r.quantityMin === s.quantity && r.quantityMax === s.quantity && r.chance.kind === "known" && r.chance.value === s.chance
        && r.sourceKind === "mission" && r.prerequisites.some(p => p.id === PR.THE_HEX)
        && r.prerequisites.some(p => p.id === PR.ACTIVITY_STEEL_PATH) === s.steel).length !== 1))
        throw new Error("Invalid Scuttler Husk rewards.");
}
