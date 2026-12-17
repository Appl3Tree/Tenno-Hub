import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";
import { dataSourceId } from "./normalizedAcquisitionRoutes";

type Row = Record<string, unknown>;
const record = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.filter(record) : [];
const normalized = (value: unknown) => typeof value === "string" ? value.trim().toLowerCase() : "";
function total(chance: AcquisitionRoute["chance"]): number | null {
    if (chance.kind === "known") return chance.value;
    if (chance.kind === "conditional" && chance.trigger.kind === "known") return chance.value * chance.trigger.value;
    return null;
}

/** Crosswalk the two WFCD views only when their exact parent and reward IDs agree.
 * ResourceByAvatar is a flattened view. Preserve the conditional roll when the
 * aggregate agrees, and retain unresolved disagreements without adding rates. */
export function reconcileEnemyResourceCrosswalk(routes: AcquisitionRoute[], misc: unknown, avatar: unknown) {
    const miscRows = rows(record(misc) ? misc.miscItems : misc);
    const avatarRows = rows(record(avatar) ? avatar.resourceByAvatar : avatar);
    const parents = new Map(miscRows.filter(r => typeof r._id === "string").map(r => [r._id as string, r]));
    const indexed = new Map<string, AcquisitionRoute[]>();
    for (const route of routes) {
        if (route.sourceKind !== "enemy") continue;
        const key = route.sourceId + "|" + route.context.tableId;
        const list = indexed.get(key) ?? []; list.push(route); indexed.set(key, list);
    }
    const replacements = new Map<string, AcquisitionRoute>();
    const removed = new Set<string>();
    let conflicts = 0;
    const linked: Array<{ parentId: string; itemId: string; from: string; to: string; conditional: AcquisitionRoute["chance"]; flattened: AcquisitionRoute["chance"]; resolution: string }> = [];
    for (const flat of avatarRows) {
        if (typeof flat._id !== "string" || typeof flat.source !== "string") continue;
        const parent = parents.get(flat._id);
        if (!parent || normalized(parent.enemyName) !== normalized(flat.source)) continue;
        const parentName = parent.enemyName as string;
        const oldSource = dataSourceId(["enemy-item", parentName]);
        const newSource = dataSourceId(["resource-by-avatar", flat.source]);
        const oldTable = ["miscItems", parentName, flat._id].join("/");
        const newTable = ["resourceByAvatar", flat.source, flat._id].join("/");
        const oldRows = indexed.get(oldSource + "|" + oldTable) ?? [];
        const newRows = indexed.get(newSource + "|" + newTable) ?? [];
        for (const reward of rows(flat.items)) {
            if (typeof reward._id !== "string" || !rows(parent.items).some(r => r._id === reward._id
                && normalized(r.itemName) === normalized(reward.item))) continue;
            const label = normalized(reward.item);
            const oldMatches = oldRows.filter(r => normalized(r.rewardAlias.value) === label);
            const newMatches = newRows.filter(r => normalized(r.rewardAlias.value) === label);
            if (oldMatches.length !== 1 || newMatches.length !== 1) continue;
            const a = oldMatches[0]!, b = newMatches[0]!;
            if (a.rewardItemId !== b.rewardItemId || a.quantityMin !== b.quantityMin || a.quantityMax !== b.quantityMax
                || JSON.stringify(a.inputs) !== JSON.stringify(b.inputs)) continue;
            const av = total(a.chance), bv = total(b.chance);
            let chance = b.chance;
            let resolution = "flattened-only";
            if (av !== null && bv !== null && Math.abs(av - bv) <= 0.00005) { chance = a.chance; resolution = "equivalent"; }
            else if (av !== null && bv !== null) {
                conflicts++;
                const official = b.evidence.some(e => e.source === "official");
                chance = official ? b.chance : { kind: "unknown", reason: "Linked enemy resource table views disagree on the total chance." };
                resolution = official ? "official-preferred" : "unresolved";
            } else if (av !== null && bv === null) { chance = a.chance; resolution = "conditional-only"; }
            linked.push({ parentId: flat._id, itemId: a.rewardItemId, from: a.id, to: b.id, conditional: a.chance, flattened: b.chance, resolution });
            const evidence = [...new Map([...b.evidence, ...a.evidence].map(e => [JSON.stringify(e), e])).values()];
            replacements.set(b.id, { ...b, chance, evidence });
            removed.add(a.id);
        }
    }
    return { routes: routes.filter(r => !removed.has(r.id)).map(r => replacements.get(r.id) ?? r),
        merged: removed.size, conflicts, report: { schemaVersion: 1, sourceFingerprints: { miscItems: researchFingerprint(misc), resourceByAvatar: researchFingerprint(avatar) }, linked } };
}
