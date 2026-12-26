import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { SY } from "../../src/domain/ids/syndicateIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { WIKI_VENDOR_DATASET, wikiVendorListingLocator, wikiVendorSyndicateStage, wikiVendorTableId } from "../../src/domain/items/wikiVendorOfferFacts";

export const cyteBlueprints = [
    {stem: "", label: "Cyte-09", tier: "", chance: 0, cost: 50000, vendorRow: 12},
    {stem: "Chassis", label: "Cyte-09 Chassis", tier: "55-60", chance: 0.122, cost: 20000, vendorRow: 9},
    {stem: "Helmet", label: "Cyte-09 Neuroptics", tier: "65-70", chance: 0.1163, cost: 20000, vendorRow: 10},
    {stem: "Systems", label: "Cyte-09 Systems", tier: "75-80", chance: 0.1333, cost: 20000, vendorRow: 11},
] as const;
const official: SourceEvidence = {source: "official", dataset: "Warframe: Update 38: Warframe: 1999",
    field: "The Hex quest, Höllvania bounties and Amir offerings", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/38-0-0", confidence: "verified"};
const hexVendor = "data:vendor/syndicate/the-hex";
const vendorModule: SourceEvidence = {source: "warframe-wiki", dataset: WIKI_VENDOR_DATASET,
    sourceUrl: "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596", sourceRevision: "revid:2834596",
    recordKey: "a04874d2bd3414effaddfd37361baa84986f39d5c714331ed0f2473328747181", confidence: "verified"};
const vendorAccess: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Cyte-09 acquisition",
    sourceUrl: "https://wiki.warframe.com/w/Cyte-09/Main?oldid=2827507", sourceRevision: "revid:2827507",
    recordKey: "e5c0343812580eab0e84fbd577d3cd988886438f9ef889e7b1950ce1a26df488", locator: "Cyte-09/Main#Lead", confidence: "verified",
    field: "Alternatively Cyte-09's blueprints can be purchased from [[Amir]] of {{Faction|The Hex}}; component blueprints for {{sc|20,000}} and requires '''Rank 2 - Fresh Slice''', and the main blueprint for {{sc|50,000}} and requires '''Rank 4 - Hot & Fresh'''.}}"};
const questReward: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: The Hex (Quest)",
    sourceUrl: "https://wiki.warframe.com/w/The_Hex_(Quest)?oldid=2830068", sourceRevision: "revid:2830068",
    recordKey: "07c5a14959fc58f8d3d3e778b58cfcfc6dcd9983b538e11453b3568ce4edb606", locator: "The Hex (Quest)#Lead", confidence: "verified",
    field: `|reward=<div>
*{{WF|Cyte-09}} blueprint
*{{M|Magnetic Might}}
*{{Resource|Forma}}
*[[Atomicycle]]
*{{Gear|Atomicycle Summon}}
*Rust Belt Livery Atomicycle Skin
*Standard Livery Atomicycle Skin
*Access to {{Faction|The Hex}} syndicate
*Access to [[Höllvania]] missions and [[Bounty|Bounties]]
*{{Cosmetic|Protokol Longsword Skin}}
*The Hex Noggle Collection
* Access to [[Isleweaver]] in [[Duviri]] </div>`};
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
            const identity: SourceEvidence = {source: "public-export", dataset: "Warframe Public Export: ExportRecipes.json",
                sourceUrl: "https://content.warframe.com/PublicExport/index_en.txt.lzma", recordPath: path,
                locator: `ExportRecipes.json#${path}.resultType`, field: `resultType: ${result}`, confidence: "verified"};
            additions.push(AcquisitionRouteSchema.parse({...common, rewardAlias, id: "route:cyte-hex-quest/" + suffix(id),
                sourceId: "data:quest/the-hex", sourceKind: "quest", context: {locationLabel: "The Hex", availabilityWindow: "First quest completion"},
                chance: {kind: "known", value: 1, semantics: "guaranteed"}, costsDisposition: "none", costs: [], repeatability: "one-time",
                prerequisites: [{kind: "quest", id: PR.THE_LOTUS_EATERS}, {kind: "quest", id: PR.DUVIRI_PARADOX}],
                evidence: [official, questReward, identity]}));
        }
        const rank = entry.tier ? 2 : 4;
        const rankTitle = entry.tier ? "Fresh Slice" : "Hot & Fresh";
        const listing: SourceEvidence = {...vendorModule, locator: wikiVendorListingLocator("Amir", entry.vendorRow),
            field: `${entry.label} Blueprint (Blueprint), quantity 1; ${entry.cost} Standing; Rank ${rank}: ${rankTitle}`};
        additions.push(AcquisitionRouteSchema.parse({...common, rewardAlias, id: "route:cyte-amir/" + suffix(id),
            sourceId: hexVendor, sourceKind: "vendor", context: {vendorId: hexVendor, tableId: wikiVendorTableId("Amir", entry.vendorRow),
                locationLabel: "Amir Beckett, Höllvania Central Mall", stageLabel: wikiVendorSyndicateStage("Amir", rankTitle), variant: `Hex Rank ${rank}: ${rankTitle}`},
            chance: {kind: "known", value: 1, semantics: "guaranteed"}, costsDisposition: "known",
            costs: [{currencyId: "currency:standing/the-hex", amount: entry.cost}],
            prerequisites: [{kind: "syndicate-rank", id: SY.THE_HEX, minimum: rank}], evidence: [official, listing, vendorAccess]}));
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...additions];
}
export function auditCyteBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Parameters<typeof reconcileCyteBlueprints>[2], officialHash: string) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileCyteBlueprints(routes, recipes, rows, officialHash))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Cyte-09 acquisition changed: " + route.rewardItemId);
}
