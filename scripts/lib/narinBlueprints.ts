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
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Narin acquisition",
    recordKey: "revision:2824363", sourceRevision: "2824363", authorityLabel: "Warframe Wiki",
    locator: "Narin > Acquisition (Melica Classroom Supplies)",
    field: "Narin blueprint acquisition and Melica's Entropic Kuva prices", sourceUrl: "https://wiki.warframe.com/w/Narin?oldid=2824363", confidence: "verified"};
const prices: SourceEvidence = {source: "official", dataset: "Warframe: Update 44: Iceblade of Narin",
    authorityLabel: "Update notes", locator: "Update 44.0.0 > Narin & Classroom Supplies",
    field: "400 Entropic Kuva for the main blueprint and 130 per component blueprint", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/44-0-0", confidence: "verified"};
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
        if (current.some(r => !nodes.includes(r.sourceId) && r.sourceId !== "data:vendor/zariman/melica"))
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
            rewardAlias: {value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: official.dataset,
                rationale: "Melica offers the named blueprint in Classroom Supplies.", evidence: official},
            sourceId: "data:vendor/zariman/melica", sourceKind: "vendor", context: {vendorId: "data:vendor/zariman/melica",
                locationLabel: "Cephalon Melica, Chrysalith, Zariman", variant: "Classroom Supplies"},
            quantityMin: 1, quantityMax: 1, chance: {kind: "known", value: 1, semantics: "guaranteed"},
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{currencyId: ENTROPIC_KUVA, amount: entry.cost}],
            prerequisitesDisposition: "known", prerequisites: [{kind: "quest", id: PR.ANGELS_ZARIMAN}], availability: "available",
            evidence: [official, wiki, prices]}));
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...additions];
}
export function auditNarinBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, rows: OfficialRow[], officialHash: string) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileNarinBlueprints(routes, recipes, rows, officialHash))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Narin acquisition changed: " + route.rewardItemId);
}
