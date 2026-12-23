import { PR } from "../../src/domain/ids/prereqIds";
import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

const base = "items:/Lotus/Types/Recipes/WarframeRecipes/";
export const dagathBlueprintIds = ["DagathBlueprint", "DagathChassisBlueprint", "DagathHelmetBlueprint", "DagathSystemsBlueprint"].map(p => base + p);
const components = [
    { id: base + "DagathChassisComponent", node: "Cinxia, Ceres", window: "2026-01-21 to 2026-02-18" },
    { id: base + "DagathHelmetComponent", node: "Stribog, Void", window: "2026-01-28 to 2026-02-18" },
    { id: base + "DagathSystemsComponent", node: "Elara, Jupiter", window: "2026-02-04 to 2026-02-18" }
];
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
const alert: SourceEvidence = { source: "official", dataset: "Warframe: Dagath Alerts 2026",
    field: "Limited-time Dagath blueprint and built component alerts",
    sourceUrl: "https://www.warframe.com/en/news/dagath-alerts-2026",
    authorityLabel: "Update notes", confidence: "verified" };
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);

export function reconcileDagathBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, frames: Buffer) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, { resultType?: string; excludeFromMarket?: boolean }>;
    const frameId = "items:/Lotus/Powersuits/Dagath/Dagath";
    const frameExport = JSON.parse(frames.toString("utf8")) as Record<string, {platinumCost?: number}>;
    const market = routes.find(r => r.rewardItemId === frameId && r.sourceId === "data:market/platinum");
    const wrong = routes.filter(r => r.rewardItemId === frameId && r.sourceId === "data:abyssal-zone/dagath");
    if (!market || frameExport["/Lotus/Powersuits/Dagath/Dagath"]?.platinumCost !== 325)
        throw new Error("Review Dagath Market price.");
    const updates = new Map<string, AcquisitionRoute>(), removed = new Set<string>(), additions: AcquisitionRoute[] = [];
    for (const route of wrong) removed.add(route.id);
    const frameEvidence: SourceEvidence = { source: "public-export", dataset: "Warframe Public Export: Dagath Market price",
        recordPath: "/Lotus/Powersuits/Dagath/Dagath", recordKey: createHash("sha256").update(frames).digest("hex"),
        field: "platinumCost: 325", confidence: "verified" };
    updates.set(market.id, { ...market, costs: [{ currencyId: "currency:platinum", amount: 325 }],
        prerequisitesDisposition: "known", prerequisites: [], availability: "available",
        evidence: [frameEvidence, official, ...market.evidence
            .filter(e => e.dataset !== frameEvidence.dataset && e.dataset !== official.dataset)
            .map(e => e.field.includes("superseded") ? e : { ...e, field: e.field + " (superseded by ExportWarframes)" })] });
    const historical = (id: string, node: string, window: string) => AcquisitionRouteSchema.parse({
        id: "route:dagath-alert-2026/" + suffix(id), rewardItemId: id,
        rewardAlias: { value: id === base + "DagathBlueprint" ? "Dagath Blueprint" :
            id === base + "DagathHelmetComponent" ? "Dagath Neuroptics" :
            id === base + "DagathChassisComponent" ? "Dagath Chassis" : "Dagath Systems", scope: "exact-source", sourceDataset: alert.dataset,
            rationale: "The official alert lists this blueprint or built component.", evidence: alert },
        sourceId: "data:transient/dagath-alerts-2026", sourceKind: "mission",
        context: { locationLabel: node, isEvent: true, availabilityWindow: window, variant: "Dagath Alerts 2026" },
        quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
        inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "known",
        prerequisites: [], availability: "retired", evidence: [alert]
    });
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
    additions.push(historical(dagathBlueprintIds[0]!, "M Prime, Mercury", "2026-01-14 to 2026-02-18"));
    for (const component of components) {
        for (const route of routes.filter(r => r.rewardItemId === component.id && r.sourceId === "data:abyssal-zone/dagath")) removed.add(route.id);
        additions.push(historical(component.id, component.node, component.window));
    }
    const ids = new Set(additions.map(r => r.id));
    return [...routes.filter(r => !removed.has(r.id) && !ids.has(r.id)).map(r => updates.get(r.id) ?? r), ...additions];
}

export function auditDagathBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, frames: Buffer) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileDagathBlueprints(routes, recipes, frames))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Dagath acquisition changed: " + route.rewardItemId);
}
