import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { parseQuantityLabel, type OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

export type BountySummaryCrosswalk = { summaryId: string; summaryFingerprint: string; rewardItemId: string; sourceId: string; rotation: string; quantity: number | null; stageRouteIds: string[] };
// Isolation Vault category exports omit the final-stage label. The official
// table identifies that roll as Final Stage without a numeric stage index.
const hasPublishedStage = (route: AcquisitionRoute) => Boolean(route.context.stageLabel &&
    (route.context.bountyStage || (route.sourceId.startsWith("data:bounty/deimos/")
        && /^data:bounty\/deimos\/level-\d+-\d+-isolation-vault$/.test(route.sourceId)
        && route.context.stageLabel.toLowerCase() === "final stage")));
const normalizeName = (name: string) => (parseQuantityLabel(name)?.rewardLabel ?? name).normalize("NFKC").trim().toLowerCase();

/** A category-only bounty summary has no independent reward roll. Remove it only
 * when exact item, source, rotation and quantity are covered by published stages. */
export function reconcileBountySummaries(routes: AcquisitionRoute[], official: readonly OfficialRow[],
    record?: (entry: BountySummaryCrosswalk) => void): AcquisitionRoute[] {
    const stages = new Map<string, AcquisitionRoute[]>();
    const key = (r: AcquisitionRoute) => JSON.stringify([r.rewardItemId, r.sourceId, r.context.rotation, r.quantityMin, r.quantityMax]);
    const rows = new Map<string, OfficialRow[]>();
    for (const row of official) {
        if (!row.sourceId.startsWith("data:bounty/") || !row.rotation || !row.stage) continue;
        const k = JSON.stringify([row.sourceId, row.rotation, row.stage, normalizeName(row.label)]);
        rows.set(k, [...rows.get(k) ?? [], row]);
    }
    for (const route of routes) {
        const c = route.context;
        if (route.sourceKind !== "mission" || !route.sourceId.startsWith("data:bounty/") || !c.rotation || !hasPublishedStage(route)
            || !c.stageLabel || route.chance.kind !== "known" || route.quantityMin !== route.quantityMax
            || !route.evidence.some(e => e.source === "official")) continue;
        const rowKey = JSON.stringify([route.sourceId, c.rotation, c.stageLabel, normalizeName(route.rewardAlias.value)]);
        const matches = (rows.get(rowKey) ?? []).some(row => {
            const quantity = parseQuantityLabel(row.label)?.quantity;
            return Math.abs(row.chance - (route.chance.kind === "known" ? route.chance.value : -1)) <= 0.00005001
                && (quantity === undefined ? route.quantityMin === null || route.quantityMin === 1 : quantity === route.quantityMin);
        });
        if (matches) stages.set(key(route), [...stages.get(key(route)) ?? [], route]);
    }
    return routes.filter(route => {
        const c = route.context;
        if (!route.id.startsWith("local-route:") || route.sourceKind !== "mission" || !route.sourceId.startsWith("data:bounty/")
            || !c.tableId?.startsWith("json/") || c.isEvent || !c.rotation || c.bountyStage || c.stageLabel || route.chance.kind !== "unknown"
            || route.evidence.some(e => e.source !== "alecaframe") || route.inputDisposition !== "unknown"
            || route.costsDisposition !== "unknown" || route.prerequisitesDisposition !== "unknown") return true;
        const matches = stages.get(key(route));
        if (!matches?.length || !matches.every(stage => normalizeName(stage.rewardAlias.value) === normalizeName(route.rewardAlias.value))) return true;
        record?.({ summaryId: route.id, summaryFingerprint: researchFingerprint(route), rewardItemId: route.rewardItemId, sourceId: route.sourceId, rotation: c.rotation, quantity: route.quantityMin, stageRouteIds: matches.map(r => r.id).sort() });
        return false;
    });
}

/** Check the published stage targets independently of the removed summary. */
export function auditBountySummaryCrosswalk(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[], entries: readonly BountySummaryCrosswalk[]): void {
    const byId = new Map(routes.map(r => [r.id, r]));
    const rows = new Map<string, OfficialRow[]>();
    for (const row of official) {
        if (!row.rotation || !row.stage) continue;
        const key = JSON.stringify([row.sourceId, row.rotation, row.stage, normalizeName(row.label)]);
        rows.set(key, [...rows.get(key) ?? [], row]);
    }
    const seen = new Set<string>();
    for (const entry of entries) {
        if (seen.has(entry.summaryId) || byId.has(entry.summaryId) || !/^[a-f0-9]{64}$/.test(entry.summaryFingerprint)
            || !entry.stageRouteIds.length || new Set(entry.stageRouteIds).size !== entry.stageRouteIds.length)
            throw new Error("Invalid bounty summary crosswalk: " + entry.summaryId);
        seen.add(entry.summaryId);
        for (const id of entry.stageRouteIds) {
            const route = byId.get(id);
            if (!route || route.rewardItemId !== entry.rewardItemId || route.sourceId !== entry.sourceId
                || route.context.rotation !== entry.rotation || !hasPublishedStage(route) || !route.context.stageLabel
                || route.quantityMin !== entry.quantity || route.quantityMax !== entry.quantity || route.chance.kind !== "known")
                throw new Error("Invalid bounty stage target: " + id);
            const chance = route.chance.value;
            const key = JSON.stringify([entry.sourceId, entry.rotation, route.context.stageLabel, normalizeName(route.rewardAlias.value)]);
            if (!(rows.get(key) ?? []).some(row => Math.abs(row.chance - chance) <= 0.00005001
                && (parseQuantityLabel(row.label)?.quantity ?? entry.quantity) === entry.quantity))
                throw new Error("Unpublished bounty stage target: " + id);
        }
    }
}
