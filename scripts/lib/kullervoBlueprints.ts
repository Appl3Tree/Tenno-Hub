import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { auditBlueprintRoutes, publishedBlueprintOffer } from "./auditWarframeBlueprintRoutes";
import { KULLERVO_BANE } from "./kullervoBane";

export const kullervoBlueprints = [
    {stem: "", label: "Kullervo", cost: 15}, {stem: "Chassis", label: "Kullervo Chassis", cost: 9},
    {stem: "Helmet", label: "Kullervo Neuroptics", cost: 9}, {stem: "Systems", label: "Kullervo Systems", cost: 9}
] as const;
const official: SourceEvidence = {source: "official", dataset: "Warframe Update 33.5: The Seven Crimes of Kullervo",
    field: "Acrithis Kullervo's Archive exchanges", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/33-5-0", confidence: "verified"};
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Kullervo acquisition",
    field: "Kullervo's Archive prices in Kullervo's Bane", sourceUrl: "https://wiki.warframe.com/w/Kullervo", confidence: "verified"};
export function reconcileKullervoBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const ids = new Set<string>(), additions: AcquisitionRoute[] = [];
    for (const entry of kullervoBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/PaxDuviricus" + entry.stem + "Blueprint", id = "items:" + path;
        const result = entry.stem ? "/Lotus/Types/Recipes/WarframeRecipes/PaxDuviricus" + entry.stem + "Component" : "/Lotus/Powersuits/PaxDuviricus/PaxDuviricus";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket
            || routes.some(r => r.rewardItemId === id && r.sourceId !== "data:vendor/duviri/acrithis"))
            throw new Error("Review Kullervo sources: " + id);
        ids.add(id);
        additions.push(AcquisitionRouteSchema.parse({id: "route:kullervo-archive/" + createHash("sha256").update(id).digest("hex").slice(0, 24),
            rewardItemId: id, rewardAlias: {value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: wiki.dataset,
                rationale: "Acrithis exchanges this blueprint in Kullervo's Archive.", evidence: wiki},
            sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor",
            context: {vendorId: "data:vendor/duviri/acrithis", locationLabel: "Acrithis, Dormizone or Duviri", variant: "Kullervo's Archive"},
            quantityMin: 1, quantityMax: 1, chance: {kind: "known", value: 1, semantics: "guaranteed"},
            inputDisposition: "none", inputs: [], costsDisposition: "known", costs: [{currencyId: KULLERVO_BANE, amount: entry.cost}],
            prerequisitesDisposition: "known", prerequisites: [{kind: "quest", id: PR.DUVIRI_PARADOX}],
            availability: "available", evidence: [official, wiki]}));
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...additions];
}
export function auditKullervoBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    auditBlueprintRoutes("Kullervo", routes, kullervoBlueprints.map(({ stem }) =>
        `items:/Lotus/Types/Recipes/WarframeRecipes/PaxDuviricus${stem}Blueprint`),
        scoped => reconcileKullervoBlueprints(scoped, recipes),
        (expected, shipped) => publishedBlueprintOffer(expected, shipped, "Kullervo's Archive", { "Kullervo's Bane": KULLERVO_BANE }, "corroboration"));
}
