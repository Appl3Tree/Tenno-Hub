import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

export const ETERNA = "data:relic/requiem/eterna";
const names = ["Fass", "Jahu", "Khra", "Lohk", "Netra", "Ris", "Vome", "Xata"];
export const eternaEvidence: SourceEvidence = { source: "official", dataset: "Warframe Update 42: The Shadowgrapher",
    field: "Requiem Eterna has eight equally likely rewards and cannot be refined. The published table labels these rows Intact and lists 9.5% each.",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/42-0-0", confidence: "verified" };
function checkRows(rows: readonly OfficialRow[]) {
    const actual = rows.filter(r => r.sourceId === ETERNA);
    if (actual.length !== 8 || names.some(n => actual.filter(r => r.section === "Relics" && r.label === n
        && r.refinement === "intact" && r.chance === .095).length !== 1))
        throw new Error("Requiem Eterna published table changed.");
}
export function normalizeEternaRows(rows: OfficialRow[]) {
    checkRows(rows);
    return rows.map(r => r.sourceId === ETERNA ? { ...r, handledCurated: true as const } : r);
}
export function reconcileEterna(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    checkRows(rows);
    const actual = routes.filter(r => r.sourceId === ETERNA);
    if (actual.length !== 8 || names.some(n => actual.filter(r => r.rewardAlias.value === n
        && r.context.refinement === "unrefinable").length !== 1))
        throw new Error("Requiem Eterna route identities changed.");
    if (actual.some(r => r.chance.kind !== "known" || r.chance.value !== 1 / 8))
        throw new Error("Requiem Eterna chance changed.");
    return [...routes];
}
export function buildEternaReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === ETERNA).sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
        key: r.rewardItemId + "|" + ETERNA + "|unrefinable", itemId: r.rewardItemId, sourceId: r.sourceId,
        routeIds: [r.id], fingerprint: researchFingerprint([r]), scope: "requiem-eterna-reward", status: "in progress",
        nextAction: "Verify alternative acquisition methods for this reward."
    }));
}
export function auditEterna(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    checkRows(rows);
    const actual = routes.filter(r => r.sourceId === ETERNA);
    if (actual.length !== 8 || names.some(n => actual.filter(r => r.rewardAlias.value === n
        && r.context.refinement === "unrefinable" && r.chance.kind === "known" && r.chance.value === .125
        && r.evidence.some(e => e.dataset === eternaEvidence.dataset)).length !== 1))
        throw new Error("Invalid Requiem Eterna rewards.");
}
