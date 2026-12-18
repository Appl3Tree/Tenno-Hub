import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

export const ABYSSAL_SOURCE = "data:key/abyssal-beacon";
export const VAINTHORN = "items:/Lotus/Types/Items/MiscItems/DagathAbyssItem";
const official: SourceEvidence = { source: "official", dataset: "Abyssal Zone published rewards",
    sourceUrl: "https://www.warframe.com/droptables", field: "Normal completion quantity slots", confidence: "verified" };
const patch: SourceEvidence = { source: "official", dataset: "Warframe Update 34: Abyss of Dagath",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/34-0-0",
    field: "Abyssal Zone access, beacon consumption and Normal and Steel Path quantities", confidence: "verified" };
const slots = [[6,.333],[7,.334],[8,.333]] as const;
function checkSlots(rows: readonly OfficialRow[]) {
    const actual = rows.filter(r => r.sourceId === ABYSSAL_SOURCE && r.section === "Keys");
    if (actual.length !== slots.length || actual.some(r => r.rotation !== undefined)
        || slots.some(([n, chance]) => actual.filter(r => r.label === n + "X Vainthorn" && Math.abs(r.chance - chance) < 1e-9).length !== 1))
        throw new Error("Abyssal Zone Vainthorn table changed.");
}
export function normalizeAbyssalRows(rows: OfficialRow[]) {
    checkSlots(rows);
    return rows.map(r => r.sourceId === ABYSSAL_SOURCE && r.section === "Keys" && slots.some(([n]) => r.label === n + "X Vainthorn")
        ? { ...r, handledCurated: true as const } : r);
}
export function reconcileAbyssalVainthorn(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    checkSlots(rows);
    const old = routes.filter(r => r.sourceId === ABYSSAL_SOURCE && r.rewardItemId === VAINTHORN);
    if (old.length !== 1) throw new Error("Abyssal Vainthorn template changed.");
    const base = old[0]!;
    const modes = [
        { mode: "normal", label: "Normal", slots: slots.map(([quantity, chance]) => ({ quantity, chance })) },
        { mode: "steel-path", label: "Steel Path", slots: [8, 11, 12].map(quantity => ({ quantity, chance: null })) }
    ];
    const additions = modes.flatMap(mode => mode.slots.map(({ quantity, chance }) => {
        const hash = createHash("sha256").update(mode.mode + "/" + quantity).digest("hex").slice(0, 24);
        return AcquisitionRouteSchema.parse({ ...base, id: mode.mode === "normal" && quantity === 6 ? base.id : "route:abyssal-vainthorn/" + hash,
            sourceKind: "mission", rewardAlias: { value: quantity + "X Vainthorn", scope: "exact-source",
                sourceDataset: chance === null ? patch.dataset : official.dataset,
                rationale: "Abyssal Zone completion reward for the specified difficulty.", evidence: chance === null ? patch : official },
            context: { tableId: "abyssal-zone/" + mode.mode, difficulty: mode.label, locationLabel: "Abyssal Zone, Ceres",
                variant: "Exterminate and deliver a Defixio to extraction. A Rank 2 pledged Syndicate sells a Beacon for 5,000 Standing. One Beacon is consumed from the mission host on completion; extra Defixios do not increase the reward." },
            quantityMin: quantity, quantityMax: quantity,
            chance: chance === null ? { kind: "unknown", reason: "Steel Path quantities are published, but their relative probabilities are not.", reasonCode: "not-published" }
                : { kind: "known", value: chance, semantics: "table-slot" },
            inputDisposition: "partially-known", inputs: [], costsDisposition: "partially-known", costs: [],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "other", id: PR.ACTIVITY_ABYSSAL_ZONE },
                ...(mode.mode === "steel-path" ? [{ kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH }] : [])],
            availability: "available", evidence: [...base.evidence, official, patch] });
    }));
    return [...routes.filter(r => r !== base), ...additions];
}
export function buildAbyssalReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === ABYSSAL_SOURCE && r.rewardItemId === VAINTHORN)
        .sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|" + r.context.tableId + "|" + r.quantityMin,
            itemId: r.rewardItemId, sourceId: r.sourceId, routeIds: [r.id], fingerprint: researchFingerprint([r]),
            scope: "abyssal-vainthorn", status: "in progress", nextAction: "Verify other acquisition methods for this item."
        }));
}
export function auditAbyssalVainthorn(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    checkSlots(rows);
    const actual = routes.filter(r => r.sourceId === ABYSSAL_SOURCE && r.rewardItemId === VAINTHORN);
    if (actual.length !== 6) throw new Error("Incomplete Abyssal Vainthorn rewards.");
    for (const [mode, quantities] of [["normal", [6,7,8]], ["steel-path", [8,11,12]]] as const) {
        for (const quantity of quantities) {
            const matching = actual.filter(r => r.context.tableId === "abyssal-zone/" + mode && r.quantityMin === quantity);
            const r = matching[0];
            if (matching.length !== 1 || !r || r.quantityMax !== quantity || !r.prerequisites.some(p => p.id === PR.ACTIVITY_ABYSSAL_ZONE)
                || (r.prerequisites.some(p => p.id === PR.ACTIVITY_STEEL_PATH)) !== (mode === "steel-path")
                || (mode === "steel-path" ? r.chance.kind !== "unknown"
                    : r.chance.kind !== "known" || r.chance.value !== slots.find(([n]) => n === quantity)![1]))
                throw new Error("Invalid Abyssal Vainthorn slot: " + mode + "/" + quantity);
        }
    }
}
