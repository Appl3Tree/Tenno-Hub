import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const follieBlueprints = [
    {stem: "", label: "Follie", cost: 1200, extraRow: 2, icon: "Follie_Thumb.png"},
    {stem: "Chassis", label: "Follie Chassis", cost: 400, extraRow: 5, icon: "Chassis.png"},
    {stem: "Helmet", label: "Follie Neuroptics", cost: 400, extraRow: 3, icon: "Neuroptics.png"},
    {stem: "Systems", label: "Follie Systems", cost: 400, extraRow: 4, icon: "Systems.png"},
] as const;
const official: SourceEvidence = {source: "official", dataset: "Warframe: Update 42: The Shadowgrapher",
    field: "Follie's Hunt and Aspirant Zorba access", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/42-0-0", confidence: "verified"};
const hunt: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Follie's Hunt",
    sourceUrl: "https://wiki.warframe.com/w/Follie's_Hunt?oldid=2827839", sourceRevision: "revid:2827839",
    recordKey: "c484a02dd9b430da6efda4a24cee2d1f135f3793ea4ace55574cc20091f42820", confidence: "verified"};
const steelPool: SourceEvidence = {...hunt, locator: "Follie's Hunt#Rewards", field: "|-|Steel Path={{Rewards|Follie's Hunt Extra}}"};
const huntAccess: SourceEvidence = {...hunt, locator: "Follie's Hunt#Lead",
    field: "Access to this mission requires the completion of the [[Chains of Harrow]] quest."};
const zorba: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Aspirant Zorba",
    sourceUrl: "https://wiki.warframe.com/w/Aspirant_Zorba?oldid=2825811", sourceRevision: "revid:2825811",
    recordKey: "c9a2d3af6ff883391fe6081c84c1be742d460e55c9b418a9fbf603c5a46cf700", locator: "Aspirant Zorba#Wares", confidence: "verified"};
const extraHeader = "Venus/Vesper Relay (Follie's Hunt) Extra";
const extraPublication: SourceEvidence = {source: "official", dataset: "Digital Extremes published drop tables",
    sourceUrl: "https://www.warframe.com/droptables", recordKey: "2573a0692ff6aea9d800653e4889bf352c11c974c83e6d64948c65711a5f33cb",
    confidence: "verified"};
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
        const label = entry.label + " Blueprint";
        const published = rows.filter(r => r.sourceId === node && r.label === label && r.rotation === "A");
        if (published.length !== 1 || published[0]!.chance !== .05) throw new Error("Review Follie official slot: " + id);
        ids.add(id);
        const alias = {value: label, scope: "exact-source", sourceDataset: official.dataset,
            rationale: "The named mission and vendor rewards identify this blueprint.", evidence: official};
        const common = {rewardItemId: id, rewardAlias: alias, quantityMin: 1, quantityMax: 1, inputDisposition: "none",
            inputs: [], prerequisitesDisposition: "known", availability: "available"};
        for (const steel of [false, true]) {
            const slots = venus[steel ? "Vesper Relay (Extra)" : "Vesper Relay"]?.rewards.A?.filter(r => r.itemName === label);
            if (slots?.length !== 1 || slots[0]!.chance !== (steel ? 6 : 5)) throw new Error("Review Follie difficulty slot: " + id);
            const drop: SourceEvidence = {source: "wfcd", dataset: "WFCD Vesper Relay reward tables", recordKey: slots[0]!._id,
                field: (steel ? "Steel Path" : "Normal") + " Rotation A", sourceUrl: "https://github.com/WFCD/warframe-drop-data", confidence: "verified"};
            const tableId = steel ? `Missions :: ${extraHeader} :: Rotation A :: row[${entry.extraRow}]` : undefined;
            const printed: SourceEvidence = steel
                ? {...extraPublication, locator: tableId, field: `${extraHeader} | Rotation A | ${label} — Rare (6.00%)`}
                : {source: "official", dataset: "Warframe official drop tables", recordKey: officialHash,
                    field: entry.label + " Follie's Hunt Rotation A", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified"};
            additions.push(AcquisitionRouteSchema.parse({...common, id: "route:follie-hunt/" + (steel ? "steel-path/" : "normal/") + suffix(id),
                sourceId: steel ? node + "-extra" : node, sourceKind: "mission",
                context: {...(tableId ? {tableId} : {}), nodeId: node, rotation: "A", gameMode: "Follie's Hunt", isEvent: false,
                    difficulty: steel ? "Steel Path" : "Normal", locationLabel: "Venus/Vesper Relay"},
                chance: {kind: "known", value: steel ? .06 : .05, semantics: "table-slot"}, costsDisposition: "none", costs: [],
                prerequisites: [{kind: "quest", id: PR.CHAINS_HARROW}, ...(steel ? [{kind: "steel-path", id: PR.ACTIVITY_STEEL_PATH}] : [])],
                evidence: [official, drop, printed, ...(steel ? [steelPool] : [])]}));
        }
        const listing: SourceEvidence = {...zorba, field: `{{SynOfferBoxM|${entry.icon}|Follie|${label}|Atramentum|${entry.cost}|blueprint = t}}`};
        additions.push(AcquisitionRouteSchema.parse({...common, id: "route:zorba-follie/" + suffix(id), sourceId: vendor, sourceKind: "vendor",
            context: {vendorId: vendor, locationLabel: "Relay"}, chance: {kind: "known", value: 1, semantics: "guaranteed"},
            costsDisposition: "known", costs: [{currencyId: resource, amount: entry.cost}],
            prerequisites: [{kind: "other", id: PR.HUB_RELAY}, {kind: "quest", id: PR.CHAINS_HARROW}], evidence: [official, listing, huntAccess]}));
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...additions];
}
export function auditFollieBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, drops: Buffer,
    rows: Parameters<typeof reconcileFollieBlueprints>[3], officialHash: string) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileFollieBlueprints(routes, recipes, drops, rows, officialHash))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Follie acquisition changed: " + route.rewardItemId);
}
