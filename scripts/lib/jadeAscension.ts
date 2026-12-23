import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";
import { researchFingerprint } from "./researchFingerprint";

const sourceId = "data:vendor/earth/ordis/vestigial-motes";
const nodeId = "data:node/uranus/brutus";
const motes = "items:/Lotus/Types/Gameplay/JadeShadows/Resources/AscensionResourceItem";
const root = "items:/Lotus/Types/Recipes/WarframeRecipes/Choir";
const parts = ["Chassis", "Helmet", "Systems"] as const;
const official: SourceEvidence = { source: "official", dataset: "Warframe Update 36: Jade Shadows",
    sourceUrl: "https://www.warframe.com/en/patch-notes/pc/36-0-0",
    field: "Jade acquisition, Ascension access and Ordis exchange", confidence: "verified" };
const prices: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Jade exchange prices",
    recordKey: "revision:2795757", sourceRevision: "2795757", authorityLabel: "Warframe Wiki",
    locator: "Jade > Acquisition (Ordis Vestigial Motes)",
    sourceUrl: "https://wiki.warframe.com/w/Jade?oldid=2795757",
    field: "Main and component blueprint exchange costs", confidence: "verified" };
const jadeFandom: SourceEvidence = { source: "fandom-wiki", dataset: "Fandom archive: Jade exchange prices",
    recordKey: "revision:2632166", sourceRevision: "2632166", authorityLabel: "Fandom archive",
    locator: "Jade > Acquisition",
    sourceUrl: "https://warframe.fandom.com/wiki/Jade?oldid=2632166",
    field: "Main and component blueprint exchange costs", confidence: "verified" };
const drops: SourceEvidence = { source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", field: "Brutus Ascension component slots", confidence: "verified" };
const gate = { kind: "quest" as const, id: PR.JADE_SHADOWS };

export function buildJadeExchangeRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[motes]) throw new Error("Missing Vestigial Motes identity");
    return ["Blueprint", ...parts.map(p => p + "Blueprint")].map(suffix => {
        const itemId = root + suffix;
        if (!catalog[itemId]) throw new Error("Missing Jade blueprint: " + itemId);
        const name = suffix === "Blueprint" ? "Jade Blueprint" : "Jade " + (suffix === "HelmetBlueprint" ? "Neuroptics" : suffix.replace("Blueprint", "")) + " Blueprint";
        const id = createHash("sha256").update(itemId + "|" + sourceId).digest("hex").slice(0, 24);
        return AcquisitionRouteSchema.parse({ id: "route:jade-ordis-exchange/" + id, rewardItemId: itemId,
            rewardAlias: { value: name, scope: "exact-source", sourceDataset: official.dataset,
                rationale: "Ordis exchanges Vestigial Motes for the named Jade blueprint.", evidence: official },
            sourceId, sourceKind: "vendor", context: { vendorId: sourceId, locationLabel: "Ordis (Drifter's Camp)" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "known",
            costs: [{ currencyId: motes, amount: suffix === "Blueprint" ? 450 : 150 }],
            prerequisitesDisposition: "known", prerequisites: [gate], availability: "available", evidence: [official, prices, jadeFandom] });
    });
}

export type JadeProjection = { original: AcquisitionRoute; fingerprint: string; targetId: string };
function blueprintForProjection(route: AcquisitionRoute) {
    const part = parts.find(p => route.rewardItemId === root + p + "Component"
        && route.rewardAlias.value === "Jade " + (p === "Helmet" ? "Neuroptics" : p) + " Blueprint");
    return part ? root + part + "Blueprint" : null;
}
function publishedTarget(original: AcquisitionRoute, routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const c = original.context;
    const blueprint = blueprintForProjection(original);
    const targetId = blueprint ?? original.rewardItemId;
    if (!parts.some(p => targetId === root + p + "Blueprint")
        || original.sourceId !== nodeId || original.sourceKind !== "mission" || c.nodeId !== nodeId
        || c.gameMode !== "Ascension" || c.isEvent !== false || c.rotation !== undefined) return null;
    const slots = rows.filter(r => r.section === "Missions" && r.sourceId === nodeId && r.label === original.rewardAlias.value
        && r.gameMode === "Ascension" && r.isEvent === false && r.rotation === undefined && Math.abs(r.chance - .0463) < 1e-8);
    if (slots.length !== 1) return null;
    const matches = routes.filter(r => r.id.startsWith("local-route:") && r.rewardItemId === targetId
        && r.sourceId === nodeId && r.context.nodeId === nodeId && r.context.gameMode === "Ascension"
        && r.context.isEvent === false && r.context.tableId === "json/Components.json"
        && r.chance.kind === "known" && r.chance.semantics === "table-slot" && Math.abs(r.chance.value - .0463) < 1e-8);
    return matches.length === 1 ? matches[0]! : null;
}

export function reconcileJadeAscension(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const removed: JadeProjection[] = [];
    const kept = routes.filter(r => {
        if (!r.id.startsWith("local-route:") || r.sourceId !== nodeId || r.context.tableId !== "json/Skins.json"
            || r.chance.kind !== "unknown" || r.availability !== "unknown" || r.inputs.length || r.costs.length
            || r.prerequisites.length || r.evidence.some(e => e.source !== "alecaframe")) return true;
        const target = blueprintForProjection(r) ? publishedTarget(r, routes, rows) : null;
        if (!target) return true;
        removed.push({ original: r, fingerprint: researchFingerprint(r), targetId: target.id });
        return false;
    }).map(r => {
        if (r.sourceId !== nodeId || r.context.tableId !== "json/Components.json"
            || !parts.some(p => r.rewardItemId === root + p + "Blueprint") || !publishedTarget(r, routes, rows)) return r;
        return { ...r, quantityMin: 1, quantityMax: 1, inputDisposition: "none" as const,
            costsDisposition: "none" as const, prerequisitesDisposition: "known" as const,
            prerequisites: [gate], availability: "available" as const, evidence: [...r.evidence, official, drops] };
    });
    return { routes: kept, removed: removed.sort((a, b) => a.original.id.localeCompare(b.original.id, "en")) };
}

export function auditJadeAscension(entries: readonly JadeProjection[], routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const ids = new Set(routes.map(r => r.id));
    if (entries.length !== 3 || new Set(entries.map(e => e.targetId)).size !== 3) throw new Error("Review Jade projection inventory");
    for (const e of entries) {
        const target = publishedTarget(e.original, routes, rows);
        if (!target || target.id !== e.targetId || ids.has(e.original.id) || researchFingerprint(e.original) !== e.fingerprint
            || target.quantityMin !== 1 || target.quantityMax !== 1 || target.availability !== "available"
            || !target.prerequisites.some(p => p.id === gate.id)) throw new Error("Stale Jade projection: " + e.original.id);
    }
    for (const suffix of ["Blueprint", ...parts.map(p => p + "Blueprint")]) {
        const matches = routes.filter(r => r.rewardItemId === root + suffix && r.sourceId === sourceId);
        if (matches.length !== 1 || matches[0]!.costs[0]?.currencyId !== motes
            || matches[0]!.costs[0]?.amount !== (suffix === "Blueprint" ? 450 : 150)
            || !matches[0]!.prerequisites.some(p => p.id === gate.id)) throw new Error("Invalid Jade exchange: " + suffix);
    }
}

const weapons = [
    { name: "Harmony", id: "TnChoirScytheBlueprint", wikiRev: "2789911", fandomRev: "2655760" },
    { name: "Cantare", id: "TnChoirKunaiBlueprint", wikiRev: "2797776", fandomRev: "2641021" },
    { name: "Evensong", id: "TnChoirBowBlueprint", wikiRev: "2835001", fandomRev: "2661040" },
] as const;
const weaponId = (id: string) => "items:/Lotus/Types/Recipes/Weapons/" + id;

export function buildJadeWeaponExchanges(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    if (!catalog[motes]) throw new Error("Missing Vestigial Motes identity");
    return weapons.map(w => {
        const itemId = weaponId(w.id);
        if (!catalog[itemId]) throw new Error("Missing Jade weapon blueprint: " + itemId);
        const id = createHash("sha256").update(itemId + "|" + sourceId).digest("hex").slice(0, 24);
        return AcquisitionRouteSchema.parse({ id: "route:jade-ordis-exchange/" + id, rewardItemId: itemId,
            rewardAlias: { value: w.name + " Blueprint", scope: "exact-source", sourceDataset: official.dataset,
                rationale: "Ordis exchanges Vestigial Motes for the named weapon blueprint.", evidence: official },
            sourceId, sourceKind: "vendor", context: { vendorId: sourceId, locationLabel: "Ordis (Drifter's Camp)" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{ currencyId: motes, amount: 300 }],
            prerequisitesDisposition: "known", prerequisites: [gate], availability: "available",
            evidence: [
                official,
                { source: "warframe-wiki", dataset: "Warframe Wiki: " + w.name + " exchange price",
                    recordKey: "revision:" + w.wikiRev, sourceRevision: w.wikiRev, authorityLabel: "Warframe Wiki",
                    locator: w.name + " > Acquisition (Ordis Vestigial Motes)",
                    sourceUrl: "https://wiki.warframe.com/w/" + w.name + "?oldid=" + w.wikiRev,
                    field: "Weapon blueprint exchange cost", confidence: "verified" },
                { source: "fandom-wiki", dataset: "Fandom archive: " + w.name + " exchange price",
                    recordKey: "revision:" + w.fandomRev, sourceRevision: w.fandomRev, authorityLabel: "Fandom archive",
                    locator: w.name + " > Acquisition",
                    sourceUrl: "https://warframe.fandom.com/wiki/" + w.name + "?oldid=" + w.fandomRev,
                    field: "Weapon blueprint exchange cost", confidence: "verified" },
            ] });
    });
}

export function reconcileJadeWeapons(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const matched = new Set<string>();
    const result = routes.map(r => {
        const w = weapons.find(w => r.rewardItemId === weaponId(w.id));
        if (!w || r.sourceId !== nodeId || r.context.tableId !== "json/Components.json") return r;
        const c = r.context;
        const slots = rows.filter(row => row.section === "Missions" && row.sourceId === nodeId
            && row.label === w.name + " Blueprint" && row.gameMode === "Ascension" && row.isEvent === false
            && row.rotation === undefined && Math.abs(row.chance - .0463) < 1e-8);
        if (!r.id.startsWith("local-route:") || r.rewardAlias.value !== w.name + " Blueprint" || r.sourceKind !== "mission"
            || c.nodeId !== nodeId || c.gameMode !== "Ascension" || c.isEvent !== false || c.rotation !== undefined
            || r.chance.kind !== "known" || r.chance.semantics !== "table-slot" || Math.abs(r.chance.value - .0463) > 1e-8
            || slots.length !== 1 || matched.has(w.id) || r.inputs.length || r.costs.length || r.prerequisites.length)
            throw new Error("Review changed Jade weapon slot: " + w.name);
        matched.add(w.id);
        return { ...r, quantityMin: 1, quantityMax: 1, inputDisposition: "none" as const, costsDisposition: "none" as const,
            prerequisitesDisposition: "known" as const, prerequisites: [gate], availability: "available" as const,
            evidence: [...r.evidence, official, drops] };
    });
    if (matched.size !== weapons.length) throw new Error("Missing Jade weapon Ascension slots");
    return result;
}

export function auditJadeWeapons(routes: readonly AcquisitionRoute[], rows: readonly OfficialRow[]) {
    const expected = buildJadeWeaponExchanges(Object.fromEntries([motes, ...weapons.map(w => weaponId(w.id))].map(id => [id, true])));
    for (const exchange of expected) {
        const matches = routes.filter(r => r.rewardItemId === exchange.rewardItemId && r.sourceId === sourceId);
        const mission = routes.filter(r => r.rewardItemId === exchange.rewardItemId && r.sourceId === nodeId
            && r.context.gameMode === "Ascension" && r.context.isEvent === false);
        const name = exchange.rewardAlias.value;
        const slots = rows.filter(row => row.section === "Missions" && row.sourceId === nodeId && row.label === name
            && row.gameMode === "Ascension" && row.isEvent === false && Math.abs(row.chance - .0463) < 1e-8);
        if (matches.length !== 1 || matches[0]!.costs[0]?.amount !== 300 || matches[0]!.costs[0]?.currencyId !== motes
            || !matches[0]!.prerequisites.some(p => p.id === gate.id) || mission.length !== 1 || slots.length !== 1
            || mission[0]!.chance.kind !== "known" || mission[0]!.chance.semantics !== "table-slot"
            || Math.abs(mission[0]!.chance.value - .0463) > 1e-8 || mission[0]!.availability !== "available"
            || !mission[0]!.prerequisites.some(p => p.id === gate.id)) throw new Error("Invalid Jade weapon acquisition: " + name);
    }
}

export function buildJadeQuestRoute(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute {
    const itemId = root + "Blueprint";
    if (!catalog[itemId]) throw new Error("Missing Jade blueprint identity");
    const questEvidence: SourceEvidence = { source: "official", dataset: "Warframe Update 36: Jade Shadows",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/36-0-0", field: "Jade Shadows first completion reward and access", confidence: "verified" };
    return AcquisitionRouteSchema.parse({ id: "route:jade-quest/" + createHash("sha256").update(itemId).digest("hex").slice(0, 24),
        rewardItemId: itemId, rewardAlias: { value: "Jade Blueprint", scope: "exact-source", sourceDataset: questEvidence.dataset,
            rationale: "The Jade Shadows quest awards the main Jade blueprint on first completion.", evidence: questEvidence },
        sourceId: "data:quest/jade-shadows", sourceKind: "quest", context: { locationLabel: "Jade Shadows", variant: "First completion only" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "known",
        prerequisites: [{ kind: "quest", id: PR.NEW_WAR }], availability: "available",
        evidence: [questEvidence, { source: "warframe-wiki", dataset: "Warframe Wiki: Quest", sourceUrl: "https://wiki.warframe.com/w/Quest",
            field: "Quest primary rewards are not repeated on replay", confidence: "verified" }] });
}
export function auditJadeQuest(routes: readonly AcquisitionRoute[]) {
    const found = routes.filter(r => r.rewardItemId === root + "Blueprint" && r.sourceId === "data:quest/jade-shadows");
    const r = found[0];
    if (found.length !== 1 || !r || r.sourceKind !== "quest" || r.chance.kind !== "known" || r.chance.value !== 1
        || r.quantityMin !== 1 || r.context.variant !== "First completion only" || !r.prerequisites.some(p => p.id === PR.NEW_WAR))
        throw new Error("Invalid Jade Shadows quest reward");
}
