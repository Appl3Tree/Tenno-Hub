import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { combineVerifiedMissionSlots, normalizeOfficialMissionRows, type OfficialRow } from "./officialDropTables";

const rewardName = (label: string) => label.replace(/^[\d,]+(?:\s*x\s*|\s+)/i, "").toLowerCase();

/** Check every documented non-currency bundle in a multi-quantity cache table. */
export function auditOfficialCacheBundles(official: OfficialRow[], routes: AcquisitionRoute[]) {
    const rows = combineVerifiedMissionSlots(normalizeOfficialMissionRows(official)).filter(row =>
        row.cacheQuantity && !/\b(Endo|Credits(?: Cache)?|Bits Cache|Höllars Cache)$/i.test(row.label));
    const index = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        if (route.context.gameMode !== "Caches") continue;
        const key = JSON.stringify([route.sourceId, route.context.rotation, rewardName(route.rewardAlias.value), route.quantityMin]);
        const group = index.get(key) ?? []; group.push(route); index.set(key, group);
    }
    for (const row of rows) {
        const key = JSON.stringify([row.sourceId, row.rotation, rewardName(row.label), row.cacheQuantity]);
        const matches = (index.get(key) ?? []).filter(route => route.quantityMax === row.cacheQuantity
            && route.chance.kind === "known" && Math.abs(route.chance.value - row.chance) <= 0.00005001);
        if (matches.length !== 1) throw new Error("Missing or ambiguous official cache bundle: " + key);
    }
    return rows.length;
}
