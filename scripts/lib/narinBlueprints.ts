import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "./officialDropTables";

export const narinBlueprints = [
    {stem: "", label: "Narin", nodes: ["halako-perimeter", "the-greenway"], cost: 400},
    {stem: "Chassis", label: "Narin Chassis", nodes: ["everview-arc"], cost: 130},
    {stem: "Helmet", label: "Narin Neuroptics", nodes: ["tuvul-commons"], cost: 130},
    {stem: "Systems", label: "Narin Systems", nodes: ["oro-works"], cost: 130}
] as const;
export const ENTROPIC_KUVA = "items:/Lotus/Types/Gameplay/Zariman/Resources/EntropicKuvaItem";
const official: SourceEvidence = {source: "official", dataset: "Warframe: Update 44: Iceblade of Narin",
    field: "Zariman mission rewards and Melica's Classroom Supplies exchanges", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/44-0-0", confidence: "verified"};
const melica = "data:vendor/zariman/cephalon-melica";
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Narin acquisition",
    recordKey: "1cb64689695c56f718aa78c15110793803999314f3e6d463aed26290452d9692", sourceRevision: "revid:2825515",
    locator: "Narin/Main#Lead", sourceUrl: "https://wiki.warframe.com/w/Narin/Main?oldid=2825515", confidence: "verified",
    field: "Alternatively, they can be purchased from [[Cephalon Melica]] on [[Yuvan Peak]], or near the entrance of the [[Chrysalith]], for {{Resource|Entropic Kuva}}, which are dropped by [[Eximus#Entropic|Entropic Eximus]] in the [[Zariman Ten Zero]], 130 for the each component blueprint and 400 for the warframe blueprint, 790 in total. Access to [[Cephalon Melica]]'s wares requires the completion of [[Angels of the Zariman]] and [[Whispers in the Walls]]."};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);
export function reconcileNarinBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, rows: OfficialRow[], officialHash: string) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const ids = new Set<string>(), additions: AcquisitionRoute[] = [];
    for (const entry of narinBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Narin" + entry.stem + "Blueprint", id = "items:" + path;
        const result = entry.stem ? "/Lotus/Types/Recipes/WarframeRecipes/Narin" + entry.stem + "Component" : "/Lotus/Powersuits/Duelist/Duelist";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) throw new Error("Review Narin recipe: " + id);
        const nodes: string[] = entry.nodes.map(n => "data:node/zariman/" + n);
        const current = routes.filter(r => r.rewardItemId === id);
        if (current.some(r => !nodes.includes(r.sourceId) && r.sourceId !== melica))
            throw new Error("Review Narin sources: " + id);
        ids.add(id);
        for (const node of nodes) {
            const published = rows.filter(r => r.sourceId === node && r.label === entry.label + " Blueprint");
            const expected = entry.stem ? [.0423, .046, .0833] : [.0889];
            if (published.length !== expected.length || expected.some((c, i) => Math.abs(published[i]!.chance - c) > 1e-8
                || published[i]!.rotation !== (entry.stem ? ["A", "B", "C"][i] : undefined))) throw new Error("Review Narin reward: " + id + " " + node);
            for (const row of published) {
                const matches = current.filter(r => r.sourceId === node && r.context.rotation === row.rotation);
                if (matches.length !== 1) throw new Error("Review Narin mission slot: " + id + " " + node);
                const route = matches[0]!;
                additions.push(AcquisitionRouteSchema.parse({...route, quantityMin: 1, quantityMax: 1,
                    chance: {kind: "known", value: row.chance, semantics: "table-slot"}, inputDisposition: "none", inputs: [],
                    costsDisposition: "none", costs: [], prerequisitesDisposition: "known", prerequisites: [{kind: "quest", id: PR.ANGELS_ZARIMAN}],
                    availability: "available", evidence: [...route.evidence.filter(e => e.dataset !== official.dataset && e.dataset !== "Warframe official drop tables"
                        && e.field !== "One item per named published blueprint or component slot"),
                        official, {source: "official", dataset: "Warframe official drop tables", recordKey: officialHash,
                            field: entry.label + " Zariman mission reward", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified"}]}));
            }
        }
        additions.push(AcquisitionRouteSchema.parse({id: "route:narin-melica/" + suffix(id), rewardItemId: id,
            rewardAlias: {value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: wiki.dataset,
                rationale: "Melica offers the named blueprint in Classroom Supplies.", evidence: wiki},
            sourceId: melica, sourceKind: "vendor", context: {vendorId: melica,
                locationLabel: "Yuvan Peak, Earth or Chrysalith, Zariman Ten Zero", variant: "Classroom Supplies"},
            quantityMin: 1, quantityMax: 1, chance: {kind: "known", value: 1, semantics: "guaranteed"},
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{currencyId: ENTROPIC_KUVA, amount: entry.cost}],
            prerequisitesDisposition: "known", prerequisites: [{kind: "quest", id: PR.ANGELS_ZARIMAN}, {kind: "quest", id: PR.WHISPERS_WALL}],
            availability: "available", evidence: [official, wiki]}));
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...additions];
}
export function auditNarinBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, rows: OfficialRow[], officialHash: string) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileNarinBlueprints(routes, recipes, rows, officialHash))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Narin acquisition changed: " + route.rewardItemId);
}
