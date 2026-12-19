import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const wispBlueprints = [
    {stem: "", label: "Wisp", chance: 0.2256},
    {stem: "Chassis", label: "Wisp Chassis", chance: 0.2581},
    {stem: "Helmet", label: "Wisp Neuroptics", chance: 0.2581},
    {stem: "Systems", label: "Wisp Systems", chance: 0.2581}
] as const;
const official: SourceEvidence = {source: "official", dataset: "Warframe: The Jovian Concord Hotfix 25.0.1",
    field: "Wisp main blueprint removed from Market in favor of Ropalolyst", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/25-0-1", confidence: "verified"};
const access: SourceEvidence = {source: "official", dataset: "Warframe: The Jovian Concord Update 25",
    field: "Ropalolyst access after Chimera Prologue and Ganymede", sourceUrl: "https://forums.warframe.com/topic/1094942-the-jovian-concord-update-25", confidence: "verified"};
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Wisp acquisition",
    field: "Wisp blueprints from Ropalolyst", sourceUrl: "https://wiki.warframe.com/w/Wisp", confidence: "verified"};

export function reconcileWispBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, drops: Buffer) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const pool = JSON.parse(drops.toString("utf8")).missionRewards.Jupiter["The Ropalolyst (Extra)"] as {
        rewards: Array<{_id: string; itemName: string; chance: number}>};
    const ids = new Set<string>(), replacements: AcquisitionRoute[] = [];
    for (const entry of wispBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Wisp" + entry.stem + "Blueprint", id = "items:" + path;
        const result = entry.stem ? "/Lotus/Types/Recipes/WarframeRecipes/Wisp" + entry.stem + "Component" : "/Lotus/Powersuits/Wisp/Wisp";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) throw new Error("Review Wisp recipe: " + id);
        const rows = pool.rewards.filter(r => r.itemName === entry.label + " Blueprint");
        if (rows.length !== 1 || rows[0]!.chance !== Math.round(entry.chance * 10000) / 100) throw new Error("Review Wisp reward: " + id);
        const existing = routes.filter(r => r.rewardItemId === id);
        if (existing.some(r => !["data:node/jupiter/the-ropalolyst", "data:node/jupiter/the-ropalolyst-extra"].includes(r.sourceId)))
            throw new Error("Review additional Wisp sources: " + id);
        ids.add(id);
        replacements.push(AcquisitionRouteSchema.parse({id: "route:wisp-ropalolyst/" + createHash("sha256").update(id).digest("hex").slice(0, 24),
            rewardItemId: id, rewardAlias: {value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: "WFCD mission rewards",
                rationale: "The named Ropalolyst reward identifies this blueprint.", evidence: wiki},
            sourceId: "data:node/jupiter/the-ropalolyst", sourceKind: "mission",
            context: {tableId: "missionRewards/Jupiter/The Ropalolyst (Extra)/flat", nodeId: "data:node/jupiter/the-ropalolyst",
                gameMode: "Assassination", isEvent: false, locationLabel: "Jupiter/The Ropalolyst"},
            quantityMin: 1, quantityMax: 1, chance: {kind: "known", value: entry.chance, semantics: "table-slot"},
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [{kind: "quest", id: PR.CHIMERA_PROLOGUE}, {kind: "node", id: "data:node/jupiter/ganymede"}],
            availability: "available", evidence: [official, access, wiki, {source: "wfcd", dataset: "WFCD mission rewards",
                recordKey: rows[0]!._id, field: entry.label + " Blueprint reward chance",
                sourceUrl: "https://github.com/WFCD/warframe-drop-data", confidence: "verified"}]}));
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...replacements];
}
export function auditWispBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, drops: Buffer) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileWispBlueprints(routes, recipes, drops))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Wisp acquisition changed: " + route.rewardItemId);
}
