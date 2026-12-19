import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

export const nokkoBlueprints = [
    {stem: "", label: "Nokko", cost: 240, bounty: null},
    {stem: "Chassis", label: "Nokko Chassis", cost: 160, bounty: "critter-liberation"},
    {stem: "Helmet", label: "Nokko Neuroptics", cost: 160, bounty: "weed-the-gardens"},
    {stem: "Systems", label: "Nokko Systems", cost: 160, bounty: "corporate-restructuring"}
] as const;
export const FERGOLYTE = "items:/Lotus/Types/Items/MiscItems/MushroomFood";

const official: SourceEvidence = {source: "official", dataset: "Warframe Update 40: The Vallis Undermind",
    field: "Deepmines bounty completion rewards, unlock order and Nightcap ranks", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/40-0-0", confidence: "verified"};
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Nokko acquisition",
    field: "Nightcap's Gardener rank and Fergolyte prices", sourceUrl: "https://wiki.warframe.com/w/Nokko", confidence: "verified"};
const sources = ["critter-liberation", "corporate-restructuring", "weed-the-gardens"];
function sourceId(bounty: string, steel: boolean) {
    return "data:transient/nokko-" + bounty + (steel ? bounty === "corporate-restructuring" ? "-steel-path" : "-rewards-steel-path" : "-rewards");
}
export function reconcileNokkoBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, rows: OfficialRow[], officialHash: string) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const updates = new Map<string, AcquisitionRoute>();
    for (const entry of nokkoBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Nokko" + entry.stem + "Blueprint", id = "items:" + path;
        const result = entry.stem ? "/Lotus/Types/Recipes/WarframeRecipes/Nokko" + entry.stem + "Component" : "/Lotus/Powersuits/Nokko/Nokko";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) throw new Error("Review Nokko recipe: " + id);
        const current = routes.filter(r => r.rewardItemId === id);
        const bounties = entry.bounty ? [entry.bounty] : sources;
        const expectedSources = bounties.flatMap(b => [sourceId(b, false), sourceId(b, true)]);
        const vendor = current.filter(r => r.sourceId === "data:vendor/fortuna/nightcap");
        if (vendor.length !== 1 || current.some(r => !expectedSources.includes(r.sourceId) && r.sourceId !== "data:vendor/fortuna/nightcap"))
            throw new Error("Review Nokko sources: " + id);
        for (const source of expectedSources) {
            const steel = source.endsWith("steel-path"), bounty = bounties.find(b => sourceId(b, steel) === source)!;
            const published = rows.filter(r => r.sourceId === source && r.label === entry.label + " Blueprint");
            const slots = entry.stem ? [{rotation: "B", chance: steel ? .05 : .025}, {rotation: "C", chance: .1}]
                : [{rotation: "C", chance: steel ? .08 : .05}];
            const matches = current.filter(r => r.sourceId === source);
            if (published.length !== slots.length || matches.length !== slots.length) throw new Error("Review Nokko slots: " + id + " " + source);
            for (const slot of slots) {
                const row = published.find(r => r.rotation === slot.rotation && Math.abs(r.chance-slot.chance) < 1e-9);
                const route = matches.find(r => r.context.tableId?.endsWith("/" + slot.rotation));
                if (!row || !route) throw new Error("Review Nokko reward: " + id + " " + source + slot.rotation);
                const rarity = slot.rotation === "B" ? "Uncommon" : "Rare";
                const name = bounty === "critter-liberation" ? "Critter Liberation" : bounty === "corporate-restructuring" ? "Corporate Restructuring" : "Weed the Garden";
                updates.set(route.id, AcquisitionRouteSchema.parse({...route,
                    context: {tableId: route.context.tableId, difficulty: steel ? "Steel Path" : "Normal", locationLabel: "Deepmines, Fortuna",
                        stageLabel: rarity + " completion reward", variant: name + ". Complete The New War. Unlock bounties in order: Critter Liberation, Corporate Restructuring, Weed the Garden. Each completion grants one common, uncommon and rare reward.",
                        ...(steel ? {availabilityWindow: "Steel Path bounty types rotate every 2.5 hours after all three bounties are completed."} : {})},
                    quantityMin: 1, quantityMax: 1, chance: {kind: "known", value: row.chance, semantics: "table-slot"},
                    inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "known",
                    prerequisites: [{kind: "quest", id: PR.NEW_WAR}, ...(steel ? [{kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH}] : [])],
                    availability: "available", evidence: [...route.evidence.filter(e => e.dataset !== official.dataset && e.dataset !== "Warframe official drop tables"
                        && e.field !== "One item per named published blueprint or component slot"), official,
                        {source: "official", dataset: "Warframe official drop tables", recordKey: officialHash, field: entry.label + " " + rarity + " reward",
                            sourceUrl: "https://www.warframe.com/droptables", confidence: "verified"}]}));
            }
        }
        const offer = vendor[0]!;
        if (offer.inputs.length !== 1 || offer.inputs[0]?.itemId !== FERGOLYTE || offer.inputs[0]?.count !== entry.cost)
            throw new Error("Review Nightcap price: " + id);
        updates.set(offer.id, AcquisitionRouteSchema.parse({...offer, context: {vendorId: offer.sourceId,
            locationLabel: "Nightcap, The Airlock, Fortuna", variant: "Gardener, Nightcap Rank 4"},
            quantityMin: 1, quantityMax: 1, inputDisposition: "known", inputs: [{itemId: FERGOLYTE, count: entry.cost}],
            costsDisposition: "none", costs: [], prerequisitesDisposition: "known",
            prerequisites: [{kind: "quest", id: PR.NEW_WAR}, {kind: "syndicate-rank", id: "syndicate_nightcap", minimum: 4}],
            availability: "available", evidence: [...offer.evidence.filter(e => e.dataset !== official.dataset && e.dataset !== wiki.dataset), official, wiki]}));
    }
    return routes.map(r => updates.get(r.id) ?? r);
}
export function auditNokkoBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, rows: OfficialRow[], officialHash: string) {
    const expected = reconcileNokkoBlueprints(routes, recipes, rows, officialHash);
    for (let i = 0; i < routes.length; i++)
        if (routes[i]?.rewardItemId.startsWith("items:/Lotus/Types/Recipes/WarframeRecipes/Nokko")
            && JSON.stringify(routes[i]) !== JSON.stringify(expected[i])) throw new Error("Nokko acquisition changed: " + routes[i]?.id);
}
