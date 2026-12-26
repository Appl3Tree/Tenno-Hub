import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { auditBlueprintRoutes, publishedBlueprintOffer } from "./auditWarframeBlueprintRoutes";
import type { OfficialRow } from "./officialDropTables";

export const oraxiaBlueprints = [
    {stem: "", label: "Oraxia", cost: 60}, {stem: "Chassis", label: "Oraxia Chassis", cost: 20},
    {stem: "Helmet", label: "Oraxia Neuroptics", cost: 20}, {stem: "Systems", label: "Oraxia Systems", cost: 20}
] as const;
export const SCUTTLER_HUSK = "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB";
const official: SourceEvidence = {source: "official", dataset: "Warframe Update 39: Isleweaver",
    field: "The Hex unlocks Isleweaver; final chest and Scuttler Husk exchanges", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/39-0-0", confidence: "verified"};
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Oraxia acquisition",
    recordKey: "revision:2795766", sourceRevision: "2795766", authorityLabel: "Warframe Wiki",
    locator: "Oraxia > Acquisition (Scuttler Husk exchange)",
    field: "Oraxia blueprint prices and Isleweaver chest rewards", sourceUrl: "https://wiki.warframe.com/w/Oraxia?oldid=2795766", confidence: "verified"};
const prices: SourceEvidence = {source: "fandom-wiki", dataset: "Fandom archive: Oraxia acquisition",
    recordKey: "revision:2660914", sourceRevision: "2660914", authorityLabel: "Fandom archive",
    locator: "Oraxia > Acquisition",
    field: "60 Scuttler Husks for the main blueprint, 20 per component blueprint", sourceUrl: "https://warframe.fandom.com/wiki/Oraxia?oldid=2660914", confidence: "verified"};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);
export function reconcileOraxiaBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, rows: OfficialRow[], officialHash: string) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const ids = new Set<string>(), additions: AcquisitionRoute[] = [];
    for (const entry of oraxiaBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Oraxia" + entry.stem + "Blueprint", id = "items:" + path;
        const result = entry.stem ? "/Lotus/Types/Recipes/WarframeRecipes/Oraxia" + entry.stem + "Component" : "/Lotus/Powersuits/Oraxia/Oraxia";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) throw new Error("Review Oraxia recipe: " + id);
        const current = routes.filter(r => r.rewardItemId === id);
        if (current.some(r => !["data:transient/duviri-murmur-invasion-rewards", "data:transient/duviri-murmur-invasion-rewards-steel-path",
            "data:vendor/duviri/acrithis"].includes(r.sourceId))) throw new Error("Review Oraxia sources: " + id);
        ids.add(id);
        for (const steel of [false, true]) {
            const sourceId = "data:transient/duviri-murmur-invasion-rewards" + (steel ? "-steel-path" : "");
            const published = rows.filter(r => r.sourceId === sourceId && r.label === entry.label + " Blueprint");
            const matches = current.filter(r => r.sourceId === sourceId);
            if (published.length !== 1 || published[0]?.rotation !== "A" || Math.abs(published[0].chance - .0769) > 1e-9 || matches.length !== 1)
                throw new Error("Review Oraxia chest: " + id + " " + sourceId);
            const route = matches[0]!;
            additions.push(AcquisitionRouteSchema.parse({...route, sourceKind: "mission",
                rewardAlias: { ...route.rewardAlias, value: `${entry.label} Blueprint` },
                quantityMin: 1, quantityMax: 1,
                chance: {kind: "known", value: published[0].chance, semantics: "table-slot"},
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "known",
                prerequisites: [{kind: "quest", id: PR.THE_HEX}, ...(steel ? [{kind: "steel-path" as const, id: PR.ACTIVITY_STEEL_PATH}] : [])],
                availability: "available", evidence: [...route.evidence.filter(e => e.dataset !== official.dataset
                    && e.dataset !== "Warframe official drop tables" && e.field !== "One item per named published blueprint or component slot"),
                    official, {source: "official", dataset: "Warframe official drop tables", recordKey: officialHash,
                        field: entry.label + " Isleweaver chest", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified"}]}));
        }
        additions.push(AcquisitionRouteSchema.parse({id: "route:oraxia-husk-exchange/" + suffix(id), rewardItemId: id,
            rewardAlias: {value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: official.dataset,
                rationale: "The shared Scuttler Husk exchange offers this blueprint.", evidence: official},
            sourceId: "data:vendor/duviri/acrithis", sourceKind: "vendor", context: {vendorId: "data:vendor/duviri/acrithis",
                locationLabel: "Acrithis or Dominus Thrax, Dormizone", variant: "Exchange Scuttler Husks"},
            quantityMin: 1, quantityMax: 1, chance: {kind: "known", value: 1, semantics: "guaranteed"},
            inputDisposition: "known", inputs: [{itemId: SCUTTLER_HUSK, count: entry.cost}], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [{kind: "quest", id: PR.THE_HEX}],
            availability: "available", evidence: [official, wiki, prices]}));
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...additions];
}
export function auditOraxiaBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, rows: OfficialRow[], officialHash: string) {
    auditBlueprintRoutes("Oraxia", routes, oraxiaBlueprints.map(({ stem }) => `items:/Lotus/Types/Recipes/WarframeRecipes/Oraxia${stem}Blueprint`),
        scoped => reconcileOraxiaBlueprints(scoped, recipes, rows, officialHash), (expected, shipped) => {
            if (expected.sourceKind === "vendor") return publishedBlueprintOffer(expected, shipped, "Exchange Scuttler Husks", { "Scuttler Husk": SCUTTLER_HUSK }, "corroboration");
            const steel = expected.sourceId.endsWith("-steel-path");
            return { ...expected, context: {
                tableId: `transientRewards/Duviri Murmur Invasion Rewards${steel ? " (Steel Path)" : ""}/A`,
                stageLabel: "Open the final chest", difficulty: steel ? "Steel Path" : "Normal",
                variant: "Open the chest after defeating The Fragmented. This reward is separate from the guaranteed Scuttler Husks.",
            } };
        });
}
