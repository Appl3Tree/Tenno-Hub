import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const lavosBlueprints = [
    {stem: "", label: "Lavos", rank: PR.SYNDICATE_ENTRATI_RANK2},
    {stem: "Chassis", label: "Lavos Chassis", rank: PR.SYNDICATE_ENTRATI_RANK3},
    {stem: "Helmet", label: "Lavos Neuroptics", rank: PR.SYNDICATE_ENTRATI_RANK3},
    {stem: "Systems", label: "Lavos Systems", rank: PR.SYNDICATE_ENTRATI_RANK3}
] as const;
const official: SourceEvidence = {source: "official", dataset: "Warframe: Orphix Venom Hotfix 29.6.8",
    field: "Father offers Lavos blueprints at Entrati ranks 2 and 3", sourceUrl: "https://forums.warframe.com/topic/1246499-orphix-venom-hotfix-2968-29681/", confidence: "verified"};
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Lavos acquisition",
    field: "Father's 5,000 Entrati Standing blueprint prices", sourceUrl: "https://wiki.warframe.com/w/Lavos", confidence: "verified"};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);
const base = "items:/Lotus/Types/Recipes/WarframeRecipes/";
export function reconcileLavosBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const removed = new Set<string>(), additions: AcquisitionRoute[] = [];
    for (const entry of lavosBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Lavos" + entry.stem + "Blueprint", id = "items:" + path;
        const result = entry.stem ? "/Lotus/Types/Recipes/WarframeRecipes/Lavos" + entry.stem + "Component" : "/Lotus/Powersuits/Alchemist/Alchemist";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) throw new Error("Review Lavos recipe: " + id);
        const current = routes.filter(r => r.rewardItemId === id);
        const historical = current.filter(r => r.sourceId === "data:key/operation-orphix-venom");
        if (historical.length !== 3 || new Set(historical.map(r => r.context.tableId)).size !== 3
            || current.some(r => r.sourceId !== "data:key/operation-orphix-venom" && r.sourceId !== "data:vendor/syndicate/entrati"
                && r.sourceId !== "data:vendor/deimos/father")) throw new Error("Review Lavos sources: " + id);
        for (const route of current) {
            removed.add(route.id);
            if (route.sourceId === "data:key/operation-orphix-venom") additions.push({...route, availability: "retired", prerequisitesDisposition: "known"});
        }
        // Syndicate exports attach part offers to crafted component identities.
        if (entry.stem) for (const route of routes.filter(r => r.rewardItemId === base + "Lavos" + entry.stem + "Component"
            && r.sourceId === "data:vendor/syndicate/entrati")) {
            if (route.costs.length !== 1 || route.costs[0]?.amount !== 5000 || !route.prerequisites.some(p => p.id === entry.rank))
                throw new Error("Review Lavos component projection: " + route.id);
            removed.add(route.id);
        }
        additions.push(AcquisitionRouteSchema.parse({id: "route:lavos-father/" + suffix(id), rewardItemId: id,
            rewardAlias: {value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: official.dataset,
                rationale: "Father sells this blueprint for Entrati Standing.", evidence: official},
            sourceId: "data:vendor/deimos/father", sourceKind: "vendor", context: {vendorId: "data:vendor/deimos/father",
                locationLabel: "Father, Necralisk, Deimos", variant: entry.stem ? "Entrati Rank 3: Associate" : "Entrati Rank 2: Acquaintance"},
            quantityMin: 1, quantityMax: 1, chance: {kind: "known", value: 1, semantics: "guaranteed"},
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{currencyId: "currency:standing/entrati", amount: 5000}],
            prerequisitesDisposition: "known", prerequisites: [{kind: "quest", id: PR.HEART_OF_DEIMOS},
                {kind: "syndicate-rank", id: entry.rank}], availability: "available", evidence: [official, wiki]}));
    }
    return [...routes.filter(r => !removed.has(r.id)), ...additions];
}
export function auditLavosBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileLavosBlueprints(routes, recipes))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Lavos acquisition changed: " + route.rewardItemId);
    for (const entry of lavosBlueprints.filter(e => e.stem))
        if (routes.some(r => r.rewardItemId === base + "Lavos" + entry.stem + "Component" && r.sourceId === "data:vendor/syndicate/entrati"))
            throw new Error("Lavos crafted component has a blueprint offer.");
}
