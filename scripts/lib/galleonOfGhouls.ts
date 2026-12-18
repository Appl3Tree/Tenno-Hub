import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

export const GALLEON = "data:key/galleon-of-ghouls";
const event: SourceEvidence = { source: "official", dataset: "Galleon of Ghouls Alerts",
    sourceUrl: "https://www.warframe.com/en/news/galleon-of-ghouls",
    field: "Weekend schedule and first-completion rewards", confidence: "verified" };
const details: SourceEvidence = { source: "official", dataset: "May Weekend Alerts: Galleon of Ghouls",
    sourceUrl: "https://forums.warframe.com/topic/1452987-may-weekend-alerts-galleon-of-ghouls/",
    field: "Repeat rewards and inbox delivery", confidence: "verified" };
const table: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Galleon of Ghouls repeat reward slots", confidence: "verified" };
const parts = [
    ["Tonkkatt Blade", "items:/Lotus/Types/Recipes/Weapons/WeaponParts/GrnChainSawTonfaBlade"],
    ["Tonkkatt Handle", "items:/Lotus/Types/Recipes/Weapons/WeaponParts/GrnChainSawTonfaHandle"],
    ["Tak & Lug Blade", "items:/Lotus/Types/Recipes/Weapons/WeaponParts/MortiforShieldAndSwordBlade"],
    ["Tak & Lug Guard", "items:/Lotus/Types/Recipes/Weapons/WeaponParts/MortiforShieldAndSwordGuard"],
    ["Tak & Lug Handle", "items:/Lotus/Types/Recipes/Weapons/WeaponParts/MortiforShieldAndSwordHandle"],
] as const;
const weeks = [
    { week: 1, window: "May 2–5, 2025, 11 a.m. ET", indexes: [0, 1], chance: .5 },
    { week: 2, window: "May 9–12, 2025, 11 a.m. ET", indexes: [2, 3, 4], chance: .3333 },
    { week: 3, window: "May 16–19, 2025, 11 a.m. ET", indexes: [0, 1, 2, 3, 4], chance: .2 },
] as const;
const inbox = [
    ["Tonkkatt Blueprint", "items:/Lotus/Types/Recipes/Weapons/GrnChainSawTonfaBlueprint", 1, "First completion, inbox"],
    ["Tak & Lug Blueprint", "items:/Lotus/Types/Recipes/Weapons/MortiforShieldAndSwordBlueprint", 2, "First completion, inbox"],
    ["Orokin Catalyst", "items:/Lotus/Types/Items/MiscItems/OrokinCatalyst", 3, "First completion, inbox"],
    ["Orokin Reactor", "items:/Lotus/Types/Items/MiscItems/OrokinReactor", 3, "First completion, inbox"],
    ["Stratos Emblem", "items:/Lotus/Upgrades/Skins/Clan/BountyHunterBadgeItem", 0, "Complete any weekend"],
    ["Volatile Ogris Skin", "items:/Lotus/Upgrades/Skins/Events/OgrisOldSchool", 0, "Inbox delivery while a weekend Alert is active"],
] as const;

export function normalizeGalleonRows(rows: OfficialRow[]): OfficialRow[] {
    const published = rows.filter(r => r.sourceId === GALLEON);
    const expected = weeks.flatMap(w => w.indexes.map(i => parts[i]![0] + "|" + w.chance)).sort();
    const actual = published.map(r => r.label + "|" + r.chance).sort();
    if (published.some(r => r.section !== "Keys" || r.trigger !== undefined)
        || JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("Galleon of Ghouls published tables changed.");
    return rows.map(r => r.sourceId === GALLEON ? { ...r, handledCurated: true } : r);
}

/** Split the flattened export into the three historical repeat tables and inbox grants. */
export function reconcileGalleon(routes: readonly AcquisitionRoute[], rows: OfficialRow[],
    catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    normalizeGalleonRows(rows);
    const old = routes.filter(r => r.sourceId === GALLEON);
    if (old.length !== parts.length) throw new Error("Galleon of Ghouls legacy routes changed.");
    const originals = parts.map(([, id]) => {
        const matches = old.filter(r => r.rewardItemId === id);
        if (matches.length !== 1) throw new Error("Missing Galleon component: " + id);
        return matches[0]!;
    });
    if (inbox.some(([, id]) => !catalog[id])) throw new Error("Galleon inbox catalog identities changed.");
    const make = (template: AcquisitionRoute, label: string, itemId: string, week: number,
        variant: string, chance: AcquisitionRoute["chance"], id: string): AcquisitionRoute => {
        const window = week ? weeks[week - 1]!.window : "May 2025 Galleon of Ghouls Alerts";
        return AcquisitionRouteSchema.parse({ ...template, id, rewardItemId: itemId, sourceId: GALLEON, sourceKind: "event",
            rewardAlias: { value: label, scope: "exact-source", sourceDataset: event.dataset,
                rationale: "Official event reward and exact catalog identity.", evidence: event },
            context: { tableId: "galleon-of-ghouls/" + (week ? "week-" + week : "event") + "/" + variant,
                locationLabel: "Galleon of Ghouls", isEvent: true, availabilityWindow: window,
                stageLabel: week ? "Weekend " + week : "Event access", variant },
            quantityMin: 1, quantityMax: 1, chance, inputDisposition: "none", inputs: [],
            costsDisposition: "none", costs: [], prerequisitesDisposition: "none", prerequisites: [],
            availability: "temporarily-unavailable", evidence: [event, details, ...(variant === "Repeat completion" ? [table] : [])] });
    };
    const result: AcquisitionRoute[] = [];
    for (const w of weeks) for (const i of w.indexes) {
        const [label, item] = parts[i]!;
        const original = originals[i]!;
        result.push(make(original, label, item, w.week, "Repeat completion",
            { kind: "known", value: w.chance, semantics: "table-slot" },
            w.week === 3 ? original.id : "route:galleon-of-ghouls/week-" + w.week + "/repeat/" + i));
    }
    for (const [index, [label, id, week, variant]] of inbox.entries())
        result.push(make(originals[0]!, label, id, week, variant, { kind: "known", value: 1, semantics: "guaranteed" },
            "route:galleon-of-ghouls/inbox/" + index));
    const ids = new Set(result.map(r => r.id));
    if (ids.size !== result.length || routes.some(r => r.sourceId !== GALLEON && ids.has(r.id)))
        throw new Error("Duplicate Galleon route IDs.");
    return [...routes.filter(r => r.sourceId !== GALLEON), ...result];
}

export function buildGalleonReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const r of routes.filter(r => r.sourceId === GALLEON && r.sourceKind === "event")) {
        const group = groups.get(r.rewardItemId) ?? []; group.push(r); groups.set(r.rewardItemId, group);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b, "en")).map(([itemId, group]) => {
        group.sort((a, b) => a.id.localeCompare(b.id, "en"));
        return { key: itemId + "|" + GALLEON + "|galleon-alert", itemId, sourceId: GALLEON,
            routeIds: group.map(r => r.id), fingerprint: researchFingerprint(group), scope: "galleon-alert",
            status: "in progress", nextAction: "Verify other acquisition methods for this item." };
    });
}

export function auditGalleon(routes: readonly AcquisitionRoute[], rows: OfficialRow[], catalog: Readonly<Record<string, unknown>>) {
    normalizeGalleonRows(rows);
    const actual = routes.filter(r => r.sourceId === GALLEON);
    if (actual.length !== 16 || buildGalleonReviews(routes).length !== 11 || inbox.some(([, id]) => !catalog[id]))
        throw new Error("Galleon route or identity count changed.");
    for (const w of weeks) for (const i of w.indexes) {
        const matches = actual.filter(r => r.rewardItemId === parts[i]![1] && r.context.tableId ===
            "galleon-of-ghouls/week-" + w.week + "/Repeat completion");
        const r = matches[0];
        if (matches.length !== 1 || !r || r.chance.kind !== "known" || r.chance.value !== w.chance
            || r.availability !== "temporarily-unavailable" || !r.context.isEvent || r.context.availabilityWindow !== w.window || r.sourceKind !== "event")
            throw new Error("Invalid Galleon repeat reward.");
    }
    for (const [, id] of inbox) {
        const matches = actual.filter(r => r.rewardItemId === id && r.context.tableId?.endsWith(
            r.context.variant ?? "missing") && r.id.startsWith("route:galleon-of-ghouls/inbox/"));
        if (matches.length !== 1 || matches[0]?.chance.kind !== "known" || matches[0].chance.value !== 1)
            throw new Error("Invalid Galleon inbox reward: " + id);
    }
}
