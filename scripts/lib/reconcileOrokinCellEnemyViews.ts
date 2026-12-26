import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";
import { isRegionalBossCellSlot } from "./regionalBossResourceRoutes";

const CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";

/** The Skins view and the resource table can describe the same enemy drop.
 * Match exact enemy slugs and the published cell row before removing a view. */
export function reconcileOrokinCellEnemyViews(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[]) {
    const crosswalk: Array<{ originalId: string; sourceId: string; canonicalSourceId: string; fingerprint: string; canonicalIds: string[] }> = [];
    const kept = routes.filter(route => {
        if (route.rewardItemId !== CELL || !route.sourceId.startsWith("data:enemydrop/")) return true;
        const canonicalSourceId = route.sourceId.replace("data:enemydrop/", "data:resourcebyavatar/");
        const published = official.filter(row => row.section === "Resource Drops by Source"
            && row.sourceId === canonicalSourceId && row.label === "Orokin Cell");
        // The old Skins view names the direct drop. A regional selection from
        // another slot of the same boss table is not a replacement of that view.
        const targets = routes.filter(candidate => candidate.rewardItemId === CELL && candidate.sourceId === canonicalSourceId
            && !isRegionalBossCellSlot(candidate));
        const row = published[0];
        if (route.sourceKind !== "enemy" || route.context.enemyId !== route.sourceId || route.context.tableId !== "json/Skins.json"
            || route.chance.kind !== "unknown" || published.length !== 1 || !row || row.trigger == null || !targets.length
            || targets.some(target => target.sourceKind !== "enemy" || target.context.enemyId !== canonicalSourceId
                || target.chance.kind !== "conditional" || Math.abs(target.chance.value - row.chance) > 1e-10
                || target.chance.trigger.kind !== "known" || Math.abs(target.chance.trigger.value - row.trigger!) > 1e-10))
            throw new Error("Review Orokin Cell enemy view: " + route.id);
        crosswalk.push({ originalId: route.id, sourceId: route.sourceId, canonicalSourceId,
            fingerprint: researchFingerprint(route), canonicalIds: targets.map(target => target.id).sort() });
        return false;
    });
    if (crosswalk.length !== 17 || new Set(crosswalk.map(row => row.originalId)).size !== 17)
        throw new Error("Orokin Cell enemy view coverage changed.");
    return { routes: kept, crosswalk: crosswalk.sort((a, b) => a.originalId.localeCompare(b.originalId)) };
}
