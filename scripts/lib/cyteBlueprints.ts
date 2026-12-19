import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

export const cyteBlueprints = [
    {stem: "", label: "Cyte-09", tier: "", chance: 0, cost: 50000},
    {stem: "Chassis", label: "Cyte-09 Chassis", tier: "55-60", chance: 0.122, cost: 20000},
    {stem: "Helmet", label: "Cyte-09 Neuroptics", tier: "65-70", chance: 0.1163, cost: 20000},
    {stem: "Systems", label: "Cyte-09 Systems", tier: "75-80", chance: 0.1333, cost: 20000}
] as const;
const official: SourceEvidence = {source: "official", dataset: "Warframe: Update 38: Warframe: 1999",
    field: "The Hex quest, Höllvania bounties and Amir offerings", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/38-0-0", confidence: "verified"};
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Cyte-09 acquisition",
    field: "Amir prices and Hex rank requirements", sourceUrl: "https://wiki.warframe.com/w/Cyte-09", confidence: "verified"};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);
export function reconcileCyteBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Array<{sourceId: string; label: string; chance: number; stage?: string}>, officialHash: string) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const ids = new Set<string>(), additions: AcquisitionRoute[] = [];
    for (const entry of cyteBlueprints) {
        const path = "/Lotus/Types/Recipes/WarframeRecipes/Cyte09" + entry.stem + "Blueprint", id = "items:" + path;
        const result = entry.stem ? "/Lotus/Types/Recipes/WarframeRecipes/Cyte09" + entry.stem + "Component" : "/Lotus/Powersuits/Frumentarius/Frumentarius";
        if (exported[path]?.resultType !== result || !exported[path]?.excludeFromMarket) throw new Error("Review Cyte-09 recipe: " + id);
        const sourceId = "data:bounty/hex/level-" + entry.tier + "-wf1999-bounty";
        const existing = routes.filter(r => r.rewardItemId === id);
        if (existing.some(r => !(r.id.startsWith("route:cyte-amir/") || r.id.startsWith("route:cyte-hex-quest/")
            || r.id.startsWith("route:cyte-hex-bounty/")) && (!entry.tier || r.sourceId !== sourceId || r.context.stageLabel !== "Final stage")))
            throw new Error("Review additional Cyte-09 sources: " + id);
        ids.add(id);
        const common = {rewardItemId: id, quantityMin: 1, quantityMax: 1, inputDisposition: "none", inputs: [],
            prerequisitesDisposition: "known", availability: "available"};
        const rewardAlias = {value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: official.dataset,
            rationale: "The quest, bounty and vendor identify the blueprint.", evidence: official};
        if (entry.tier) {
            const published = rows.filter(r => r.sourceId === sourceId && r.label === entry.label + " Blueprint" && r.stage === "Final stage");
            if (published.length !== 1 || Math.abs(published[0]!.chance - entry.chance) > 1e-8) throw new Error("Review Cyte-09 bounty: " + id);
            additions.push(AcquisitionRouteSchema.parse({...common, rewardAlias, id: "route:cyte-hex-bounty/" + suffix(id),
                sourceId, sourceKind: "mission", context: {bountyTier: "Level " + entry.tier.replace("-", " - ") + " WF1999 Bounty",
                    stageLabel: "Final stage", locationLabel: "Höllvania Central Mall"},
                chance: {kind: "known", value: entry.chance, semantics: "table-slot"}, costsDisposition: "none", costs: [],
                prerequisites: [{kind: "quest", id: PR.THE_HEX}], evidence: [official, {source: "official",
                    dataset: "Warframe official drop tables", recordKey: officialHash, field: entry.label + " final bounty stage",
                    sourceUrl: "https://www.warframe.com/droptables", confidence: "verified"}]}));
        } else {
            additions.push(AcquisitionRouteSchema.parse({...common, rewardAlias, id: "route:cyte-hex-quest/" + suffix(id),
                sourceId: "data:quest/the-hex", sourceKind: "quest", context: {locationLabel: "The Hex", availabilityWindow: "First quest completion"},
                chance: {kind: "known", value: 1, semantics: "guaranteed"}, costsDisposition: "none", costs: [],
                prerequisites: [{kind: "quest", id: PR.THE_LOTUS_EATERS}, {kind: "quest", id: PR.DUVIRI_PARADOX}], evidence: [official, wiki]}));
        }
        additions.push(AcquisitionRouteSchema.parse({...common, rewardAlias, id: "route:cyte-amir/" + suffix(id),
            sourceId: "data:vendor/hollvania/the-hex", sourceKind: "vendor", context: {vendorId: "data:vendor/hollvania/the-hex",
                locationLabel: "Amir Beckett, Höllvania Central Mall", variant: entry.tier ? "Hex Rank 2: Fresh Slice" : "Hex Rank 4: Hot & Fresh"},
            chance: {kind: "known", value: 1, semantics: "guaranteed"}, costsDisposition: "known",
            costs: [{currencyId: "currency:standing/the-hex", amount: entry.cost}],
            prerequisites: [{kind: "syndicate-rank", id: entry.tier ? PR.SYNDICATE_HEX_RANK2 : PR.SYNDICATE_HEX_RANK4}], evidence: [official, wiki]}));
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...additions];
}
export function auditCyteBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Parameters<typeof reconcileCyteBlueprints>[2], officialHash: string) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileCyteBlueprints(routes, recipes, rows, officialHash))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Cyte-09 acquisition changed: " + route.rewardItemId);
}
