import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const gyreBlueprints = [
    {stem: "", label: "Gyre", tiers: ["90-95", "110-115"], chance: .1299},
    {stem: "Chassis", label: "Gyre Chassis", tiers: ["60-65"], chance: .1356},
    {stem: "Helmet", label: "Gyre Neuroptics", tiers: ["50-55"], chance: .1304},
    {stem: "Systems", label: "Gyre Systems", tiers: ["70-75"], chance: .119}
] as const;
const official: SourceEvidence = {source: "official", dataset: "Warframe: Update 31.5: Angels of the Zariman",
    field: "Zariman bounty access and Gyre rewards", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/31-5-0", confidence: "verified"};
const hotfix: SourceEvidence = {source: "official", dataset: "Warframe: Hotfix 31.5.3",
    field: "Corrected Zariman bounty reward rarity pools", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/31-5-3", confidence: "verified"};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);
export function reconcileGyreBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Array<{sourceId: string; label: string; chance: number; stage?: string}>, officialHash: string) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const ids = new Set<string>(), additions: AcquisitionRoute[] = [];
    for (const entry of gyreBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Gyre" + entry.stem + "Blueprint", id = "items:" + path;
        const result = entry.stem ? "/Lotus/Types/Recipes/WarframeRecipes/Gyre" + entry.stem + "Component" : "/Lotus/Powersuits/Gyre/Gyre";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) throw new Error("Review Gyre recipe: " + id);
        const sources = entry.tiers.map(t => "data:bounty/zariman/level-" + t + "-zariman-bounty");
        if (routes.some(r => r.rewardItemId === id && !sources.includes(r.sourceId))) throw new Error("Review additional Gyre sources: " + id);
        ids.add(id);
        for (const tier of entry.tiers) {
            const sourceId = "data:bounty/zariman/level-" + tier + "-zariman-bounty";
            const published = rows.filter(r => r.sourceId === sourceId && r.label === entry.label + " Blueprint" && r.stage === "Final stage");
            if (published.length !== 1 || Math.abs(published[0]!.chance - entry.chance) > 1e-8) throw new Error("Review Gyre bounty: " + id + " " + tier);
            additions.push(AcquisitionRouteSchema.parse({id: "route:gyre-zariman/" + suffix(id + "|" + tier), rewardItemId: id,
                rewardAlias: {value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: official.dataset,
                    rationale: "The published bounty identifies this blueprint.", evidence: official},
                sourceId, sourceKind: "mission", context: {bountyTier: "Level " + tier.replace("-", " - ") + " Zariman Bounty",
                    stageLabel: "Final stage", locationLabel: "Chrysalith, Zariman"},
                quantityMin: 1, quantityMax: 1, chance: {kind: "known", value: entry.chance, semantics: "table-slot"},
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [], prerequisitesDisposition: "known",
                prerequisites: [{kind: "quest", id: PR.ANGELS_ZARIMAN}], availability: "available",
                evidence: [official, hotfix, {source: "official", dataset: "Warframe official drop tables", recordKey: officialHash,
                    field: entry.label + " final Zariman bounty stage", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified"}]}));
        }
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...additions];
}
export function auditGyreBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Parameters<typeof reconcileGyreBlueprints>[2], officialHash: string) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileGyreBlueprints(routes, recipes, rows, officialHash))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Gyre acquisition changed: " + route.rewardItemId);
}
