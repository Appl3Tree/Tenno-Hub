import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const item = "items:/Lotus/Types/Items/MiscItems/MushroomFood";
const sources = [
    "data:transient/nokko-corporate-restructuring-rewards",
    "data:transient/nokko-critter-liberation-rewards",
    "data:transient/nokko-weed-the-gardens-rewards"
];
const chances = [.19, .20, .22, .20, .19];
const evidence: SourceEvidence = { source: "official", dataset: "Warframe Update 40: The Vallis Undermind",
    field: "Deepmines Bounties guarantee one common, uncommon and rare reward; Fergolyte ranges and access",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/40-0-0", confidence: "verified" };
const table: SourceEvidence = { source: "official", dataset: "Fergolyte published reward slots",
    field: "Distinct A reward quantities and their published chances", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" };
function sourceList() { return sources.flatMap(source => [source, source.includes("corporate") ? source.replace(/-rewards$/, "-steel-path") : source + "-steel-path"]); }
function slots(rows: readonly OfficialRow[]) {
    return sourceList().flatMap(sourceId => {
        const steel = sourceId.endsWith("steel-path"), start = steel ? 15 : 11;
        const actual = rows.filter(r => r.sourceId === sourceId && /^[0-9]+X Fergolyte$/.test(r.label));
        if (actual.length !== 5 || chances.some((c,i) => actual.filter(r => r.section === "Dynamic Location Rewards"
            && r.rotation === "A" && r.label === (start+i) + "X Fergolyte" && Math.abs(r.chance-c) < 1e-9).length !== 1))
            throw new Error("Fergolyte published slots changed: " + sourceId);
        return chances.map((chance,i) => ({ sourceId, steel, quantity: start+i, chance }));
    });
}
export function normalizeFergolyteRows(rows: OfficialRow[]) {
    slots(rows);
    const ids = new Set(sourceList());
    return rows.map(r => ids.has(r.sourceId) && /^[0-9]+X Fergolyte$/.test(r.label) ? { ...r, handledCurated: true as const } : r);
}
export function reconcileFergolyte(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const published = slots(rows);
    const old = routes.filter(r => sourceList().includes(r.sourceId) && r.rewardItemId === item);
    if (old.length !== 6 || sourceList().some(id => old.filter(r => r.sourceId === id).length !== 1))
        throw new Error("Fergolyte templates changed.");
    const additions = published.map(({sourceId,steel,quantity,chance}) => {
        const template = old.find(r => r.sourceId === sourceId)!;
        const hash = createHash("sha256").update(sourceId + "/" + quantity).digest("hex").slice(0,24);
        const name = sourceId.includes("corporate") ? "Corporate Restructuring" : sourceId.includes("critter") ? "Critter Liberation" : "Weed the Gardens";
        return AcquisitionRouteSchema.parse({ ...template,
            id: template.rewardAlias.value === quantity + "X Fergolyte" ? template.id : "route:fergolyte/" + hash,
            rewardAlias: { value: quantity + "X Fergolyte", scope: "exact-source", sourceDataset: table.dataset,
                rationale: "Published Deepmines bounty common reward quantity.", evidence: table },
            context: { tableId: template.context.tableId, difficulty: steel ? "Steel Path" : "Normal", locationLabel: "Deepmines, Fortuna",
                stageLabel: "Common reward", variant: name + ". Bounty completion also grants an uncommon and a rare reward. Complete The New War. Unlock the three bounties in order: Critter Liberation, Corporate Restructuring, Weed the Gardens.",
                ...(steel ? { availabilityWindow: "Steel Path bounty types rotate every 2.5 hours." } : {}) },
            quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: chance, semantics: "table-slot" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: PR.NEW_WAR },
                ...(steel ? [{ kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH }] : [])],
            availability: "available", evidence: [...template.evidence.filter(e => e.dataset !== "external/warframe-drop-data/raw/transientRewards.json"),
                { ...table, recordKey: sourceId + "|" + quantity }, evidence] });
    });
    return [...routes.filter(r => !old.includes(r)), ...additions];
}
export function buildFergolyteReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => sourceList().includes(r.sourceId) && r.rewardItemId === item)
        .sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: item + "|" + r.sourceId + "|" + r.quantityMin + "|fergolyte", itemId: item, sourceId: r.sourceId,
            routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "fergolyte-reward",
            status: "in progress", nextAction: "Verify other Fergolyte methods and bounty access conditions."
        }));
}
export function auditFergolyte(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const published = slots(rows);
    const actual = routes.filter(r => sourceList().includes(r.sourceId) && r.rewardItemId === item);
    if (actual.length !== 30 || published.some(s => actual.filter(r => r.sourceId === s.sourceId
        && r.quantityMin === s.quantity && r.quantityMax === s.quantity && r.chance.kind === "known"
        && Math.abs(r.chance.value-s.chance) < 1e-9 && r.prerequisites.some(p => p.id === PR.NEW_WAR)
        && r.prerequisites.some(p => p.id === PR.ACTIVITY_STEEL_PATH) === s.steel).length !== 1))
        throw new Error("Invalid Fergolyte reward slots.");
}
