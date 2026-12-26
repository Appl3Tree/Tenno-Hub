import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { auditBlueprintRoutes, publishedBlueprintOffer, publishedQuestBlueprint } from "./auditWarframeBlueprintRoutes";

const base = "items:/Lotus/Types/Recipes/WarframeRecipes/";
export const qorvexBlueprints = [
    {stem: "ConcreteFrame", label: "Qorvex", rank: PR.SYNDICATE_CAVIA_RANK4, standing: 50000, bounty: "", chance: 0},
    {stem: "ConcreteFrameHelmet", label: "Qorvex Neuroptics", rank: PR.SYNDICATE_CAVIA_RANK2, standing: 20000, bounty: "55-60", chance: 0.1304},
    {stem: "ConcreteFrameChassis", label: "Qorvex Chassis", rank: PR.SYNDICATE_CAVIA_RANK2, standing: 20000, bounty: "65-70", chance: 0.1356},
    {stem: "ConcreteFrameSystems", label: "Qorvex Systems", rank: PR.SYNDICATE_CAVIA_RANK2, standing: 20000, bounty: "75-80", chance: 0.124}
] as const;
const official: SourceEvidence = {source: "official", dataset: "Warframe: Update 35: Whispers in the Walls",
    field: "Quest reward, Cavia access and Wares & Shiny Treasures offerings", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/35-0-0", confidence: "verified"};
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Qorvex acquisition",
    recordKey: "revision:2795767", sourceRevision: "2795767", authorityLabel: "Warframe Wiki",
    locator: "Qorvex > Acquisition (Bird 3 Cavia offerings)",
    field: "Bird 3 Cavia ranks and Standing prices", sourceUrl: "https://wiki.warframe.com/w/Qorvex?oldid=2795767", confidence: "verified"};
const crosscheck: SourceEvidence = {source: "fandom-wiki", dataset: "Fandom archive: Qorvex acquisition",
    recordKey: "revision:2600461", sourceRevision: "2600461", authorityLabel: "Fandom archive",
    locator: "Qorvex > Acquisition",
    field: "Quest reward and Bird 3 prices", sourceUrl: "https://warframe.fandom.com/wiki/Qorvex?oldid=2600461", confidence: "verified"};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);

export function reconcileQorvexBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Array<{sourceId: string; label: string; chance: number; stage?: string}>, officialHash: string) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const ids = new Set(qorvexBlueprints.map(e => base + e.stem + "Blueprint")), replacements: AcquisitionRoute[] = [];
    for (const entry of qorvexBlueprints) {
        const id = base + entry.stem + "Blueprint", recipe = exported[id.slice(6)];
        const result = entry.bounty ? base.slice(6) + entry.stem + "Component" : "/Lotus/Powersuits/ConcreteFrame/ConcreteFrame";
        if (recipe?.resultType !== result || !recipe.excludeFromMarket) throw new Error("Review Qorvex recipe: " + id);
        const existing = routes.filter(r => r.rewardItemId === id);
        const common = {rewardItemId: id, quantityMin: 1, quantityMax: 1,
            inputDisposition: "none", inputs: [], prerequisitesDisposition: "known", availability: "available"};
        const alias = {value: entry.label + " Blueprint", scope: "exact-source",
            sourceDataset: official.dataset, rationale: "The official reward and vendor identify this blueprint.", evidence: official};
        if (entry.bounty) {
            const sourceId = "data:bounty/entratilab/level-" + entry.bounty + "-entrati-lab-bounty";
            const row = rows.filter(r => r.sourceId === sourceId && r.label === entry.label + " Blueprint" && r.stage === "Final stage");
            if (row.length !== 1 || row[0]?.chance !== entry.chance) throw new Error("Review Qorvex bounty: " + id);
            replacements.push(AcquisitionRouteSchema.parse({...common, rewardAlias: alias,
                id: "route:qorvex-bounty/" + suffix(id), sourceId, sourceKind: "mission",
                context: {bountyTier: "Level " + entry.bounty.replace("-", " - ") + " Entrati Lab Bounty",
                    stageLabel: "Final stage", locationLabel: "Fibonacci, Sanctum Anatomica, Deimos"},
                chance: {kind: "known", value: entry.chance, semantics: "table-slot"}, costsDisposition: "none", costs: [],
                prerequisites: [{kind: "quest", id: PR.WHISPERS_WALL}], evidence: [official, {source: "official",
                    dataset: "Warframe official drop tables", recordKey: officialHash, field: entry.label + " final bounty stage",
                    sourceUrl: "https://www.warframe.com/droptables", confidence: "verified"}] }));
        } else {
            replacements.push(AcquisitionRouteSchema.parse({...common, rewardAlias: alias,
                id: "route:qorvex-quest/" + suffix(id), sourceId: "data:quest/whispers-in-the-walls", sourceKind: "quest",
                context: {locationLabel: "Whispers in the Walls", availabilityWindow: "First quest completion"},
                chance: {kind: "known", value: 1, semantics: "guaranteed"}, costsDisposition: "none", costs: [],
                prerequisites: [{kind: "quest", id: PR.NEW_WAR}, {kind: "quest", id: PR.HEART_OF_DEIMOS}], evidence: [official, crosscheck] }));
        }
        replacements.push(AcquisitionRouteSchema.parse({...common, rewardAlias: alias,
            id: "route:qorvex-cavia/" + suffix(id), sourceId: "data:vendor/sanctum/cavia", sourceKind: "vendor",
            context: {vendorId: "data:vendor/sanctum/cavia", locationLabel: "Bird 3, Sanctum Anatomica, Deimos",
                variant: entry.bounty ? "Cavia Rank 2: Researcher" : "Cavia Rank 4: Scholar"},
            chance: {kind: "known", value: 1, semantics: "guaranteed"}, costsDisposition: "known",
            costs: [{currencyId: "currency:standing/cavia", amount: entry.standing}],
            prerequisites: [{kind: "syndicate-rank", id: entry.rank}], evidence: [official, wiki, crosscheck] }));
        if (existing.some(r => !["data:quest/whispers-in-the-walls", "data:vendor/sanctum/cavia",
            "data:bounty/entratilab/level-" + entry.bounty + "-entrati-lab-bounty"].includes(r.sourceId)))
            throw new Error("Review additional Qorvex sources: " + id);
    }
    return [...routes.filter(r => !ids.has(r.rewardItemId)), ...replacements];
}

export function auditQorvexBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Parameters<typeof reconcileQorvexBlueprints>[2], officialHash: string) {
    auditBlueprintRoutes("Qorvex", routes, qorvexBlueprints.map(({ stem }) => `${base}${stem}Blueprint`),
        scoped => reconcileQorvexBlueprints(scoped, recipes, rows, officialHash), (expected, shipped) => {
            if (expected.sourceKind === "quest") return publishedQuestBlueprint(expected, "Whispers in the Walls", 2824289);
            return expected.sourceKind === "vendor" ? publishedBlueprintOffer(expected, shipped, "Bird 3", {
                Standing: "currency:standing/cavia",
            }) : expected;
        });
}
