import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

export const KULLERVO_HOLD = "data:key/kullervos-hold";
export const KULLERVO_BANE = "items:/Lotus/Types/Gameplay/Duviri/Resource/DuviriKullervoDropItem";
const official: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Kullervo's Bane quantity distributions", confidence: "verified" };
const patch: SourceEvidence = { source: "official", dataset: "Warframe Update 33.5: The Seven Crimes of Kullervo",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/33-5-0", field: "Kullervo's Hold modes, access and completion rewards", confidence: "verified" };
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);

export function kullervoSlots(rows: readonly OfficialRow[]) {
    const selected = rows.filter(r => r.sourceId === KULLERVO_HOLD);
    const expected = [[4,.3],[5,.4],[6,.3],[6,.3],[7,.4],[8,.3]] as const;
    if (selected.length !== expected.length || selected.some((r, i) => r.section !== "Keys" || r.rotation !== undefined
        || r.label !== expected[i]![0] + "X Kullervo's Bane" || Math.abs(r.chance - expected[i]![1]) > 1e-9))
        throw new Error("Kullervo's Hold reward distribution changed.");
    return selected.map((row, index) => ({ row, quantity: expected[index]![0], mode: index < 3 ? "normal" as const : "steel-path" as const }));
}

export function normalizeKullervoRows(rows: OfficialRow[]) {
    kullervoSlots(rows);
    return rows.map(r => r.sourceId === KULLERVO_HOLD ? { ...r, handledCurated: true as const } : r);
}

export function reconcileKullervoBane(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const old = routes.filter(r => r.sourceId === KULLERVO_HOLD && r.rewardItemId === KULLERVO_BANE);
    const template = old[0];
    if (!template || old.length !== 1) throw new Error("Kullervo's Bane template changed.");
    const additions = kullervoSlots(rows).map(({row, quantity, mode}) => AcquisitionRouteSchema.parse({
        ...template, id: quantity === 4 ? template.id : "route:kullervo-bane/" + hash(mode + "/" + quantity),
        rewardAlias: { value: row.label, scope: "exact-source", sourceDataset: official.dataset,
            rationale: "Exact Kullervo's Bane reward with the published quantity.", evidence: official },
        sourceKind: "other", context: { tableId: "kullervo-hold/" + mode, difficulty: mode === "normal" ? "Normal" : "Steel Path",
            locationLabel: "Kullervo's Hold, Duviri", availabilityWindow: "Anger, Fear and Sorrow Spirals",
            variant: "Defeat Kullervo and the Orowyrm in The Duviri Experience or The Lone Story. If the Orowyrm was defeated first, the reward is granted after Kullervo." },
        quantityMin: quantity, quantityMax: quantity, chance: { kind: "known", value: row.chance, semantics: "table-slot" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
        prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX },
            ...(mode === "steel-path" ? [{ kind: "other" as const, id: PR.ACTIVITY_DUVIRI_STEEL_PATH }] : [])],
        availability: "available", evidence: [...template.evidence, official, patch]
    }));
    return { routes: [...routes.filter(r => !old.includes(r)), ...additions],
        removed: old.filter(r => !additions.some(a => a.id === r.id)).map(r => ({ id: r.id, fingerprint: researchFingerprint(r) })) };
}

export function buildKullervoBaneReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === KULLERVO_HOLD && r.rewardItemId === KULLERVO_BANE)
        .sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + KULLERVO_HOLD + "|" + r.context.tableId + "|" + r.quantityMin,
            itemId: r.rewardItemId, sourceId: r.sourceId, routeIds: [r.id], fingerprint: researchFingerprint([r]),
            scope: "kullervo-bane-reward", status: "in progress", nextAction: "Verify other acquisition methods for this item."
        }));
}

export function auditKullervoBane(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const actual = routes.filter(r => r.sourceId === KULLERVO_HOLD && r.rewardItemId === KULLERVO_BANE);
    if (actual.length !== 6) throw new Error("Incomplete Kullervo's Bane rewards.");
    for (const {row, quantity, mode} of kullervoSlots(rows)) {
        const matches = actual.filter(r => r.quantityMin === quantity && r.context.tableId === "kullervo-hold/" + mode);
        const r = matches[0];
        if (matches.length !== 1 || !r || r.quantityMax !== quantity || r.chance.kind !== "known" || r.chance.value !== row.chance
            || r.context.rotation || !r.prerequisites.some(p => p.id === PR.DUVIRI_PARADOX)
            || r.prerequisites.some(p => p.id === PR.ACTIVITY_DUVIRI_STEEL_PATH) !== (mode === "steel-path"))
            throw new Error("Invalid Kullervo's Bane slot: " + mode + "/" + quantity);
    }
}
