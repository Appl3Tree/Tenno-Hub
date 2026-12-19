import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const follieBlueprints = [
    {stem: "", label: "Follie", cost: 1200}, {stem: "Chassis", label: "Follie Chassis", cost: 400},
    {stem: "Helmet", label: "Follie Neuroptics", cost: 400}, {stem: "Systems", label: "Follie Systems", cost: 400}
] as const;
const official: SourceEvidence = {source: "official", dataset: "Warframe: Update 42: The Shadowgrapher",
    field: "Follie's Hunt and Aspirant Zorba access", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/42-0-0", confidence: "verified"};
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Follie acquisition",
    field: "Zorba's Atramentum prices", sourceUrl: "https://wiki.warframe.com/w/Follie", confidence: "verified"};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);
const node = "data:node/venus/vesper-relay", vendor = "data:vendor/relay/aspirant-zorba";
const resource = "items:/Lotus/Types/Gameplay/Shadowgrapher/Resources/ShadowgrapherResource";
export function reconcileFollieBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, drops: Buffer,
    rows: Array<{sourceId: string; label: string; chance: number; rotation?: string}>, officialHash: string) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const venus = JSON.parse(drops.toString("utf8")).missionRewards.Venus as Record<string, {
        rewards: Record<string, Array<{_id: string; itemName: string; chance: number}>>}>;
    const ids = new Set<string>(), additions: AcquisitionRoute[] = [];
    for (const entry of follieBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Follie" + entry.stem + "Blueprint", id = "items:" + path;
        const result = entry.stem ? "/Lotus/Types/Recipes/WarframeRecipes/Follie" + entry.stem + "Component" : "/Lotus/Powersuits/Inkblot/Inkblot";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) throw new Error("Review Follie recipe: " + id);
        if (routes.some(r => r.rewardItemId === id && ![node, node + "-extra", vendor].includes(r.sourceId)))
            throw new Error("Review additional Follie sources: " + id);
        const published = rows.filter(r => r.sourceId === node && r.label === entry.label + " Blueprint" && r.rotation === "A");
        if (published.length !== 1 || published[0]!.chance !== .05) throw new Error("Review Follie official slot: " + id);
        ids.add(id);
        const alias = {value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: official.dataset,
            rationale: "The named mission and vendor rewards identify this blueprint.", evidence: official};
        const common = {rewardItemId: id, rewardAlias: alias, quantityMin: 1, quantityMax: 1, inputDisposition: "none",
            inputs: [], prerequisitesDisposition: "known", availability: "available"};
        for (const steel of [false, true]) {
            const slots = venus[steel ? "Vesper Relay (Extra)" : "Vesper Relay"]?.rewards.A?.filter(r => r.itemName === entry.label + " Blueprint");
            if (slots?.length !== 1 || slots[0]!.chance !== (steel ? 6 : 5)) throw new Error("Review Follie difficulty slot: " + id);
            const drop: SourceEvidence = {source: "wfcd", dataset: "WFCD Vesper Relay reward tables", recordKey: slots[0]!._id,
                field: (steel ? "Steel Path" : "Normal") + " Rotation A", sourceUrl: "https://github.com/WFCD/warframe-drop-data", confidence: "verified"};
            additions.push(AcquisitionRouteSchema.parse({...common, id: "route:follie-hunt/" + (steel ? "steel-path/" : "normal/") + suffix(id),
                sourceId: steel ? node + "-extra" : node, sourceKind: "mission",
                context: {nodeId: node, rotation: "A", gameMode: "Follie's Hunt", isEvent: false, difficulty: steel ? "Steel Path" : "Normal",
                    locationLabel: "Venus/Vesper Relay"},
                chance: {kind: "known", value: steel ? .06 : .05, semantics: "table-slot"}, costsDisposition: "none", costs: [],
                prerequisites: [{kind: "quest", id: PR.CHAINS_HARROW}, ...(steel ? [{kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH}] : [])],
                evidence: [official, drop, ...(steel ? [] : [{source: "official", dataset: "Warframe official drop tables", recordKey: officialHash,
                    field: entry.label + " Follie's Hunt Rotation A", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified"}])]}));
        }
        additions.push(AcquisitionRouteSchema.parse({...common, id: "route:zorba-follie/" + suffix(id), sourceId: vendor, sourceKind: "vendor",
            context: {vendorId: vendor, locationLabel: "Aspirant Zorba, Relay"}, chance: {kind: "known", value: 1, semantics: "guaranteed"},
            costsDisposition: "known", costs: [{currencyId: resource, amount: entry.cost}],
            prerequisites: [{kind: "quest", id: PR.CHAINS_HARROW}], evidence: [official, wiki]}));
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...additions];
}
export function auditFollieBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, drops: Buffer,
    rows: Parameters<typeof reconcileFollieBlueprints>[3], officialHash: string) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileFollieBlueprints(routes, recipes, drops, rows, officialHash))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Follie acquisition changed: " + route.rewardItemId);
}
