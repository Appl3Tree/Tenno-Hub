import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Crosswalk = {schemaVersion: number; entries: Array<{itemId: string; removed: AcquisitionRoute; retainedId: string}>};
export function readSimarisVendorAliasCrosswalk(): Crosswalk {
    return JSON.parse(gunzipSync(readFileSync("scripts/data/acquisition-overhaul/simaris-vendor-alias-crosswalk.v1.json.gz")).toString("utf8")) as Crosswalk;
}

/** The source catalog identifies both IDs as Cephalon Simaris. The generic
 * mapping has no independent cost, quantity, access condition or variant. */
export function reconcileSimarisVendorAliases(routes: readonly AcquisitionRoute[], crosswalk: Crosswalk) {
    if (crosswalk.schemaVersion !== 1 || crosswalk.entries.length !== 28
        || new Set(crosswalk.entries.map(e => e.removed.id)).size !== 28) throw new Error("Review Simaris alias crosswalk.");
    const byId = new Map(routes.map(r => [r.id, r])), removed = new Set<string>();
    for (const entry of crosswalk.entries) {
        const old = entry.removed, current = byId.get(old.id), target = byId.get(entry.retainedId);
        if (old.rewardItemId !== entry.itemId || old.sourceId !== "data:vendor/simaris" || old.sourceKind !== "vendor"
            || old.availability !== "unknown" || old.costsDisposition !== "unknown" || old.prerequisitesDisposition !== "unknown"
            || old.quantityMin !== null || old.quantityMax !== null || old.chance.kind !== "unknown"
            || old.context.vendorId !== "data:vendor/simaris" || old.context.variant || old.context.availabilityWindow
            || !target || target.rewardItemId !== entry.itemId || target.sourceId !== "data:vendor/syndicate/cephalon-simaris"
            || target.sourceKind !== "vendor" || target.costsDisposition !== "known" || !target.costs.length
            || old.rewardAlias.value.toLowerCase() !== target.rewardAlias.value.toLowerCase()
            || (current && researchFingerprint(current) !== researchFingerprint(old)))
            throw new Error("Review Simaris vendor alias: " + entry.itemId);
        removed.add(old.id);
    }
    return routes.filter(r => !removed.has(r.id));
}

export function auditSimarisVendorAliases(routes: readonly AcquisitionRoute[], crosswalk: Crosswalk) {
    if (reconcileSimarisVendorAliases(routes, crosswalk).length !== routes.length)
        throw new Error("Redundant Simaris vendor projection remains.");
}
