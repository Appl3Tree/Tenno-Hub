import { createHash } from "node:crypto";
import { researchFingerprint } from "./researchFingerprint";
import { parseQuantityLabel, type OfficialRow } from "./officialDropTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const resources = new Map([
    ["items:/Lotus/Types/Items/MiscItems/Salvage", new Set([10, 600])],
    ["items:/Lotus/Types/Items/MiscItems/PolymerBundle", new Set([500])],
    ["items:/Lotus/Types/Items/MiscItems/AlloyPlate", new Set([10,400])],
    ["items:/Lotus/Types/Items/MiscItems/Nanospores", new Set([500])],
    ["items:/Lotus/Types/Items/MiscItems/Cryotic", new Set([10,600])],
    ["items:/Lotus/Types/Items/MiscItems/Ferrite", new Set([400])],
    ["items:/Lotus/Types/Items/MiscItems/Circuits", new Set([10,100])],
    ["items:/Lotus/Types/Items/MiscItems/Plastids", new Set([10,120])],
    ["items:/Lotus/Types/Items/MiscItems/Rubedo", new Set([10,100])],
]);

/** Published Conclave match rewards retain their exact rotation and table chance. */
export function reconcileConclaveResourceRewards(routes: AcquisitionRoute[]): AcquisitionRoute[] {
    return routes.map(route => {
        const quantities = resources.get(route.rewardItemId);
        if (!quantities || !quantities.has(route.quantityMin ?? -1) || route.quantityMin !== route.quantityMax
            || route.sourceKind !== "mission" || route.context.gameMode !== "Conclave"
            || !/^data:node\/(saturn|neptune)\//.test(route.sourceId)
            || !route.evidence.some(e => e.source === "official" && e.recordKey === "Missions")) return route;
        const evidence = { source: "official" as const, dataset: "Warframe Support: PvP and Duelling",
            sourceUrl: "https://support.warframe.com/hc/en-us/articles/200419864-PvP-and-Duelling",
            field: "Conclave access through the Orbiter console", confidence: "verified" as const };
        return { ...route, availability: "available" as const, context: { ...route.context, stageLabel: "Access Conclave from the Orbiter and complete a match" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "partially-known", evidence: [...route.evidence, evidence] };
    });
}

/** Seven published Conclave map views share an identical reward distribution.
 * The separately published Variant Team Annihilation table is kept distinct. */
export type ConclaveCrosswalkEntry = { sourceId: string; routeId: string; canonicalRouteId: string; fingerprint: string };
export function consolidateConclaveResourceTables(routes: AcquisitionRoute[], official: OfficialRow[],
    onDuplicate?: (entry: ConclaveCrosswalkEntry) => void): AcquisitionRoute[] {
    const shared = [
        "data:node/saturn/cephalon-capture", "data:node/saturn/team-annihilation",
        "data:node/saturn/annihilation", "data:node/saturn/lunaro-arena",
        "data:node/saturn/variant-cephalon-capture", "data:node/saturn/variant-annihilation",
        "data:node/neptune/cephalon-capture",
    ];
    const tables = new Map(shared.map(id => [id, official.filter(r =>
        r.section === "Missions" && r.gameMode === "Conclave" && r.sourceId === id)]));
    const fingerprint = (rows: OfficialRow[]) => JSON.stringify(rows.map(r =>
        [r.rotation, r.label, Math.round(r.chance * 1000000)]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
    const expected = fingerprint(tables.get(shared[0]!)!);
    if (expected === "[]" || [...tables.values()].some(rows => fingerprint(rows) !== expected))
        throw new Error("Shared Conclave reward tables changed. Review the source variants.");
    const groups = new Map<string, AcquisitionRoute[]>();
    const retained: AcquisitionRoute[] = [];
    for (const route of routes) {
        if (!shared.includes(route.sourceId) || route.context.gameMode !== "Conclave" || route.sourceKind !== "mission"
            || route.chance.kind !== "known" || route.quantityMax !== route.quantityMin
            || !route.evidence.some(e => e.source === "official" && e.recordKey === "Missions")) {
            retained.push(route); continue;
        }
        const key = JSON.stringify([route.rewardItemId, route.context.rotation, route.quantityMin]);
        const group = groups.get(key) ?? []; group.push(route); groups.set(key, group);
    }
    for (const [key, group] of groups) {
        const first = group[0]!;
        if (group.length !== shared.length || new Set(group.map(r => r.sourceId)).size !== shared.length
            || group.some(r => JSON.stringify(r.chance) !== JSON.stringify(first.chance))) {
            retained.push(...group); continue;
        }
        const evidence = [...new Map(group.flatMap(r => r.evidence).map(e => [JSON.stringify(e), e])).values()];
        const isResource = resources.has(first.rewardItemId);
        if (!isResource) {
            evidence.push({ source: "warframe-wiki", dataset: "Warframe Wiki: Conclave/Rewards",
                sourceUrl: "https://wiki.warframe.com/w/Conclave/Rewards", field: "Reward after a Conclave match", confidence: "verified" },
                { source: "official", dataset: "Warframe Support: PvP and Duelling",
                    sourceUrl: "https://support.warframe.com/hc/en-us/articles/200419864-PvP-and-Duelling",
                    field: "Conclave access through the Orbiter console", confidence: "verified" });
        }
        const canonicalRouteId = (isResource ? "conclave-resource:" : "conclave-match:") + createHash("sha256").update(key).digest("hex").slice(0, 24);
        for (const route of group) onDuplicate?.({ sourceId: route.sourceId, routeId: route.id, canonicalRouteId,
            fingerprint: researchFingerprint(route) });
        retained.push({ ...first, id: canonicalRouteId,
            sourceId: "data:conclave", availability: "available", inputDisposition: "none", inputs: [],
            costsDisposition: "none", costs: [], prerequisitesDisposition: "partially-known", prerequisites: [],
            context: { gameMode: "Conclave", rotation: first.context.rotation,
                tableId: "conclave/match-rewards", locationLabel: "Conclave match",
                stageLabel: "Access Conclave from the Orbiter console and complete a match" }, evidence });
    }
    // The drop feed also repeats these tables as "(Extra)" views. Remove a
    // view only when its reward, rotation, quantity and chance match the
    // already established official shared opportunity.
    const canonical = new Map(retained.filter(r => r.sourceId === "data:conclave")
        .map(r => [JSON.stringify([r.rewardItemId, r.context.rotation, r.quantityMin]), r]));
    const result: AcquisitionRoute[] = [];
    for (const route of retained) {
        const base = route.sourceId.endsWith("-extra") ? route.sourceId.slice(0, -6) : "";
        const match = canonical.get(JSON.stringify([route.rewardItemId, route.context.rotation, route.quantityMin]));
        const isSharedView = shared.includes(base) || base === "data:node/saturn/variant-team-annihilation";
        if (!isSharedView || route.context.gameMode !== "Conclave" || !match
            || route.chance.kind !== "known" || match.chance.kind !== "known"
            || Math.abs(route.chance.value - match.chance.value) > 0.00005001) {
            result.push(route); continue;
        }
        onDuplicate?.({ sourceId: route.sourceId, routeId: route.id, canonicalRouteId: match.id,
            fingerprint: researchFingerprint(route) });
        match.evidence = [...new Map([...match.evidence, ...route.evidence].map(e => [JSON.stringify(e), e])).values()];
    }
    return result;
}

export function auditConclaveResourceTables(routes: AcquisitionRoute[], official: OfficialRow[]) {
    const canonical = routes.filter(r => r.sourceId === "data:conclave" && r.context.tableId === "conclave/match-rewards");
    if (canonical.length !== 54 || canonical.filter(r => resources.has(r.rewardItemId)).length !== 9)
        throw new Error("Review the shared Conclave reward inventory.");
    for (const route of canonical) {
        const name = route.rewardAlias.value.replace(/^[\d,]+(?:\s*x\s*|\s+)/i, "").toLowerCase();
        const matching = official.filter(row => row.section === "Missions" && row.gameMode === "Conclave"
            && row.sourceId === "data:node/saturn/annihilation" && row.rotation === route.context.rotation
            && row.label.replace(/^[\d,]+(?:\s*x\s*|\s+)/i, "").toLowerCase() === name
            && (!row.label.match(/^([\d,]+)\s*x\s+/i)
                || Number(row.label.match(/^([\d,]+)\s*x\s+/i)![1]!.replace(/,/g, "")) === route.quantityMin)
            && Math.abs(row.chance - (route.chance.kind === "known" ? route.chance.value : -1)) < 0.00005001);
        if (!matching.length || resources.has(route.rewardItemId) && !resources.get(route.rewardItemId)!.has(route.quantityMin ?? -1)
            || route.quantityMin !== route.quantityMax || route.availability !== "available")
            throw new Error("Invalid shared Conclave resource: " + route.id);
    }
    return canonical.length;
}

// These legacy resource identities have unambiguous published names.
const excludedResourceNames: Record<string, string> = {
    "items:/Lotus/Types/Items/MiscItems/Ferrite": "Ferrite",
    "items:/Lotus/Types/Items/MiscItems/Nanospores": "Nano Spores",
    "items:/Lotus/Types/Items/MiscItems/OrokinCell": "Orokin Cell",
    "items:/Lotus/Types/Items/MiscItems/ArgonCrystal": "Argon Crystal",
};
const variantSource = "data:node/saturn/variant-team-annihilation";
const rewardName = (s: string) => s.replace(/^[\d,]+(?:\s*x\s*|\s+)/i, "").trim().toLowerCase();
export type UnsupportedConclaveResource = { routeId: string; rewardItemId: string; rotation: string; fingerprint: string };

/** Exclude unsupported legacy resource rows only when the complete published
 * variant rotation omits the exact resource. Keep independently supported rows. */
export function reconcileUnsupportedConclaveResources(routes: AcquisitionRoute[], official: readonly OfficialRow[],
    record?: (entry: UnsupportedConclaveResource) => void): AcquisitionRoute[] {
    return routes.filter(route => {
        const name = excludedResourceNames[route.rewardItemId];
        const rotation = route.context.rotation;
        if (!name || !rotation || route.sourceId !== variantSource || route.sourceKind !== "mission"
            || route.context.gameMode !== "Conclave" || !route.id.startsWith("local-route:")
            || route.chance.kind !== "unknown" || route.evidence.some(e => e.source !== "alecaframe")
            || rewardName(route.rewardAlias.value) !== name.toLowerCase()) return true;
        const table = official.filter(row => row.section === "Missions" && row.sourceId === variantSource
            && row.gameMode === "Conclave" && row.rotation === rotation && row.trigger === undefined);
        const total = table.reduce((sum, row) => sum + row.chance, 0);
        if (!table.length || Math.abs(total - 1) > table.length * 0.00005001
            || table.some(row => rewardName(row.label) === name.toLowerCase())) return true;
        record?.({ routeId: route.id, rewardItemId: route.rewardItemId, rotation, fingerprint: researchFingerprint(route) });
        return false;
    });
}

export function auditUnsupportedConclaveResources(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[],
    entries: readonly UnsupportedConclaveResource[]): void {
    const ids = new Set(routes.map(r => r.id));
    const seen = new Set<string>();
    for (const entry of entries) {
        const name = excludedResourceNames[entry.rewardItemId];
        const table = official.filter(row => row.section === "Missions" && row.sourceId === variantSource
            && row.gameMode === "Conclave" && row.rotation === entry.rotation && row.trigger === undefined);
        if (!name || seen.has(entry.routeId) || ids.has(entry.routeId) || !/^[a-f0-9]{64}$/.test(entry.fingerprint)
            || !table.length || Math.abs(table.reduce((sum, row) => sum + row.chance, 0) - 1) > table.length * 0.00005001
            || table.some(row => rewardName(row.label) === name.toLowerCase()))
            throw new Error("Invalid unsupported Conclave resource: " + entry.routeId);
        seen.add(entry.routeId);
    }
}

const variantResourceNames: Record<string, string> = {
    "items:/Lotus/Types/Items/MiscItems/Salvage": "Salvage",
    "items:/Lotus/Types/Items/MiscItems/PolymerBundle": "Polymer Bundle",
    "items:/Lotus/Types/Items/MiscItems/AlloyPlate": "Alloy Plate",
    "items:/Lotus/Types/Items/MiscItems/Nanospores": "Nano Spores",
    "items:/Lotus/Types/Items/MiscItems/Cryotic": "Cryotic",
    "items:/Lotus/Types/Items/MiscItems/Ferrite": "Ferrite",
    "items:/Lotus/Types/Items/MiscItems/Circuits": "Circuits",
    "items:/Lotus/Types/Items/MiscItems/Plastids": "Plastids",
    "items:/Lotus/Types/Items/MiscItems/Rubedo": "Rubedo",
};

/** Correct the separate variant table from its own published quantities. */
export function reconcileConclaveVariantResourceSlots(routes: AcquisitionRoute[], official: readonly OfficialRow[]): AcquisitionRoute[] {
    return routes.map(route => {
        const name = variantResourceNames[route.rewardItemId];
        if (!name || route.sourceId !== variantSource || route.context.gameMode !== "Conclave" || !route.context.rotation) return route;
        const rows = official.filter(row => row.section === "Missions" && row.sourceId === variantSource && row.gameMode === "Conclave"
            && row.rotation === route.context.rotation && parseQuantityLabel(row.label)?.rewardLabel.toLowerCase() === name.toLowerCase());
        if (!rows.length) return route;
        if (rows.length !== 1) throw new Error("Ambiguous Conclave variant resource: " + name);
        const row = rows[0]!;
        const quantity = parseQuantityLabel(row.label)!.quantity;
        if (route.quantityMin === quantity && route.quantityMax === quantity && route.chance.kind === "known"
            && Math.abs(route.chance.value - row.chance) < 0.00005001) return route;
        const evidence = { source: "official" as const, dataset: "Digital Extremes published drop tables",
            sourceUrl: "https://www.warframe.com/droptables", recordKey: "Missions", field: "Variant Team Annihilation resource slot", confidence: "verified" as const };
        return { ...route, rewardAlias: { value: name, scope: "exact-source" as const, sourceDataset: evidence.dataset,
            rationale: "The official variant table identifies the resource and bundle size.", evidence },
            quantityMin: quantity, quantityMax: quantity, chance: { kind: "known" as const, value: row.chance, semantics: "table-slot" as const },
            context: { ...route.context, stageLabel: "Access Conclave from the Orbiter and complete a match" },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "none" as const, costs: [],
            prerequisitesDisposition: "partially-known" as const, prerequisites: [], availability: "available" as const, evidence: [evidence] };
    });
}

export function auditConclaveVariantResourceSlots(routes: readonly AcquisitionRoute[], official: readonly OfficialRow[]): void {
    for (const row of official.filter(r => r.section === "Missions" && r.sourceId === variantSource && r.gameMode === "Conclave")) {
        const parsed = parseQuantityLabel(row.label);
        const id = parsed && Object.keys(variantResourceNames).find(id => variantResourceNames[id]!.toLowerCase() === parsed.rewardLabel.toLowerCase());
        if (!id || !parsed) continue;
        const matches = routes.filter(r => r.sourceId === variantSource && r.rewardItemId === id && r.context.rotation === row.rotation);
        if (matches.length !== 1 || matches[0]!.quantityMin !== parsed.quantity || matches[0]!.quantityMax !== parsed.quantity
            || matches[0]!.chance.kind !== "known" || Math.abs(matches[0]!.chance.value - row.chance) > 0.00005001)
            throw new Error("Invalid Conclave variant resource slot: " + row.label + " " + row.rotation);
    }
}

// These slots have corrected pre-publication routes. The published table is
// forensic evidence, not proof that the variant is a distinct playable farm.
const resolvedVariantSlots: Record<string, string> = {
    "10X Alloy Plate": "items:/Lotus/Types/Items/MiscItems/AlloyPlate",
    "10X Cryotic": "items:/Lotus/Types/Items/MiscItems/Cryotic",
    "10X Rubedo": "items:/Lotus/Types/Items/MiscItems/Rubedo",
};
function isResolvedVariantSlot(row: OfficialRow) {
    return row.section === "Missions" && row.sourceId === variantSource && row.gameMode === "Conclave"
        && row.rotation === "B" && Object.hasOwn(resolvedVariantSlots, row.label) && Math.abs(row.chance - .0316) < 1e-9;
}
export function normalizeResolvedConclaveVariantSlots(rows: OfficialRow[]) {
    return rows.map(row => isResolvedVariantSlot(row) ? { ...row, handledCurated: true as const } : row);
}

export interface ConclaveVariantSlotCrosswalkEntry {
    sourceId: string;
    label: string;
    rotation: string | undefined;
    chance: number;
    sourceFingerprint: string;
    routeId: string;
    routeFingerprint: string;
}

function resolvedVariantSlotRows(rows: readonly OfficialRow[]) {
    const slots = rows.filter(isResolvedVariantSlot);
    if (slots.length !== 3 || new Set(slots.map(r => r.label)).size !== 3)
        throw new Error("Review Conclave variant B source slots.");
    return slots;
}

function variantSlotFacts(row: OfficialRow) {
    return { sourceId: row.sourceId, label: row.label, rotation: row.rotation, chance: row.chance,
        sourceFingerprint: researchFingerprint({ section: row.section, sourceId: row.sourceId, label: row.label,
            rotation: row.rotation, gameMode: row.gameMode, isEvent: row.isEvent, chance: row.chance }) };
}

export function buildConclaveVariantSlotCrosswalk(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]): ConclaveVariantSlotCrosswalkEntry[] {
    return resolvedVariantSlotRows(rows).map(row => {
        const matches = routes.filter(r => r.sourceId === variantSource && r.rewardItemId === resolvedVariantSlots[row.label]
            && r.context.rotation === "B" && r.context.gameMode === "Conclave" && r.quantityMin === 10 && r.quantityMax === 10
            && r.chance.kind === "known" && Math.abs(r.chance.value - row.chance) < 1e-9);
        if (matches.length !== 1 || !matches[0]) throw new Error("Missing Conclave variant B route: " + row.label);
        return { ...variantSlotFacts(row), routeId: matches[0].id, routeFingerprint: researchFingerprint(matches[0]) };
    }).sort((a, b) => a.label.localeCompare(b.label, "en"));
}

export function auditConclaveVariantSlotCrosswalk(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[],
    entries: readonly ConclaveVariantSlotCrosswalkEntry[]): void {
    const slots = resolvedVariantSlotRows(rows);
    const routeIds = new Set(entries.map(entry => entry.routeId));
    if (entries.length !== slots.length || routeIds.size !== slots.length)
        throw new Error("Incomplete Conclave variant slot crosswalk.");
    for (const row of slots) {
        const entry = entries.find(e => e.label === row.label);
        if (!entry || entry.sourceId !== row.sourceId || entry.rotation !== row.rotation || entry.chance !== row.chance
            || entry.sourceFingerprint !== variantSlotFacts(row).sourceFingerprint || !entry.routeId
            || !/^[a-f0-9]{64}$/.test(entry.routeFingerprint))
            throw new Error("Invalid Conclave variant slot crosswalk: " + row.label);
    }
    if (routes.some(r => routeIds.has(r.id) || (!r.rewardItemId.startsWith("mods:")
        && (r.sourceId === variantSource || r.sourceId === variantSource + "-extra"))))
        throw new Error("Leaked Conclave variant PvP non-mod route.");
}
