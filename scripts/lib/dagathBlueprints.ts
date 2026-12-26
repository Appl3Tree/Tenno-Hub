import { PR } from "../../src/domain/ids/prereqIds";
import { sha256SourceText } from "./sourceTextHash";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

const base = "items:/Lotus/Types/Recipes/WarframeRecipes/";
export const dagathBlueprintIds = ["DagathBlueprint", "DagathChassisBlueprint", "DagathHelmetBlueprint", "DagathSystemsBlueprint"].map(p => base + p);
const componentIds = [
    base + "DagathChassisComponent",
    base + "DagathHelmetComponent",
    base + "DagathSystemsComponent",
] as const;
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Dagath's Hollow",
    recordKey: "revision:2724942",
    field: "Room construction completes research immediately",
    sourceUrl: "https://wiki.warframe.com/w/Research/Dagath%27s_Hollow?oldid=2724942",
    sourceRevision: "oldid=2724942",
    retrievedAt: "2026-12-22T23:43:20.827Z",
    locator: "Research/Dagath's Hollow",
    authorityLabel: "Warframe Wiki", confidence: "verified" };
const official: SourceEvidence = { source: "official", dataset: "Warframe: Update 34: Abyss of Dagath",
    field: "Dagath blueprints are obtained from Dagath's Hollow", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/34-0-0",
    authorityLabel: "Update notes", confidence: "verified" };
const price: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Dagath/Main",
    field: "Dagath main and component blueprints replicated from Dagath's Hollow",
    sourceUrl: "https://wiki.warframe.com/w/Dagath/Main?oldid=2820100",
    sourceRevision: "oldid=2820100",
    retrievedAt: "2026-12-22T23:43:20.836Z",
    locator: "Dagath/Main#Acquisition",
    authorityLabel: "Warframe Wiki", confidence: "verified" };
const priceCrosscheck: SourceEvidence = { source: "fandom-wiki", dataset: "Warframe Fandom Wiki: Dagath's Hollow",
    field: "Independent Fandom archive corroboration of Dagath's Hollow blueprint replication",
    sourceUrl: "https://warframe.fandom.com/wiki/Research/Dagath%27s_Hollow?oldid=2611219",
    sourceRevision: "oldid=2611219",
    retrievedAt: "2026-12-22T23:45:12.192Z",
    locator: "Research/Dagath's Hollow",
    authorityLabel: "Fandom archive", confidence: "verified" };

export function reconcileDagathBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, frames: Buffer) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, { resultType?: string; excludeFromMarket?: boolean }>;
    const frameId = "items:/Lotus/Powersuits/Dagath/Dagath";
    const frameExport = JSON.parse(frames.toString("utf8")) as Record<string, {platinumCost?: number}>;
    const market = routes.find(r => r.rewardItemId === frameId && r.sourceId === "data:market/platinum");
    const wrong = routes.filter(r => r.rewardItemId === frameId && r.sourceId === "data:abyssal-zone/dagath");
    if (!market || frameExport["/Lotus/Powersuits/Dagath/Dagath"]?.platinumCost !== 325)
        throw new Error("Review Dagath Market price.");
    const updates = new Map<string, AcquisitionRoute>(), removed = new Set<string>();
    for (const route of wrong) removed.add(route.id);
    const frameEvidence: SourceEvidence = { source: "public-export", dataset: "Warframe Public Export: Dagath Market price",
        recordPath: "/Lotus/Powersuits/Dagath/Dagath", recordKey: sha256SourceText(frames),
        field: "platinumCost: 325", confidence: "verified" };
    updates.set(market.id, { ...market, costs: [{ currencyId: "currency:platinum", amount: 325 }],
        prerequisitesDisposition: "known", prerequisites: [], availability: "available",
        evidence: [frameEvidence, official, ...market.evidence
            .filter(e => e.dataset !== frameEvidence.dataset && e.dataset !== official.dataset)
            .map(e => e.field.includes("superseded") ? e : { ...e, field: e.field + " (superseded by ExportWarframes)" })] });
    for (const id of dagathBlueprintIds) {
        const recipe = exported[id.slice("items:".length)];
        const matching = routes.filter(r => r.rewardItemId === id && ["data:dojo/dagaths-hollow", "data:dojo/research"].includes(r.sourceId));
        const primary = matching.find(r => r.sourceId === "data:dojo/dagaths-hollow");
        if (recipe?.resultType !== (id === base + "DagathBlueprint" ? "/Lotus/Powersuits/Dagath/Dagath" : "/Lotus/Types/Recipes/WarframeRecipes/" + id.slice(base.length).replace(/Blueprint$/, "Component")) || !recipe.excludeFromMarket || !primary) throw new Error("Review Dagath blueprint: " + id);
        for (const duplicate of matching) if (duplicate.id !== primary.id) removed.add(duplicate.id);
        updates.set(primary.id, { ...primary, context: { locationLabel: "Dagath's Hollow, Clan Dojo",
            variant: "Replicate after the room is built" }, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "none", inputs: [],
            costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: 15000 }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: "system_clan_dojo_access" },
                { kind: "other", id: PR.CLAN_DAGATHS_HOLLOW }], availability: "available",
            evidence: [...primary.evidence.filter(e => ![
                wiki.dataset, official.dataset, price.dataset, priceCrosscheck.dataset,
                "Dagath blueprint price corroboration", "Warplan Tool: Dagath blueprint price",
            ].includes(e.dataset)), wiki, official, price, priceCrosscheck] });
    }
    for (const componentId of componentIds) {
        for (const route of routes.filter(r => r.rewardItemId === componentId && r.sourceId === "data:abyssal-zone/dagath")) removed.add(route.id);
    }
    // Remove unpinned 2026 alert projections not backed by the retained corpus.
    for (const route of routes) {
        if (route.sourceId === "data:transient/dagath-alerts-2026" && route.id.startsWith("route:dagath-alert-2026/")) removed.add(route.id);
    }
    return routes.filter(r => !removed.has(r.id)).map(r => updates.get(r.id) ?? r);
}

export function auditDagathBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, frames: Buffer) {
    const actual = new Map(routes.map(r => [r.id, r]));
    const expected = reconcileDagathBlueprints(routes, recipes, frames);
    if (expected.length !== routes.length) throw new Error("Unexpected Dagath acquisition route.");
    for (const route of expected)
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Dagath acquisition changed: " + route.rewardItemId);
}
