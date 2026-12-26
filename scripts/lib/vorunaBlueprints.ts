import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { auditBlueprintRoutes, publishedBlueprintOffer } from "./auditWarframeBlueprintRoutes";

const LUA_THRAX_PLASM = "items:/Lotus/Types/Gameplay/Zariman/Resources/EclipseVoidWraithItem";

export const vorunaBlueprints = [
    {stem: "WolfFrame", label: "Voruna", cost: 125},
    {stem: "WolfFrameChassis", label: "Voruna Chassis", cost: 75},
    {stem: "WolfFrameHelmet", label: "Voruna Neuroptics", cost: 75},
    {stem: "WolfFrameSystems", label: "Voruna Systems", cost: 75}
] as const;
const nodes = [
    {slug: "yuvarium", label: "Yuvarium", main: 0.0612, part: 0.0408},
    {slug: "circulus", label: "Circulus", main: 0.1154, part: 0.0769}
] as const;
const official: SourceEvidence = {source: "official", dataset: "Warframe: Update 32.2: Lua's Prey",
    field: "Conjunction Survival access and Archimedean Yonta exchange", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-2-0", confidence: "verified"};
const wiki: SourceEvidence = {source: "warframe-wiki", dataset: "Warframe Wiki: Voruna acquisition",
    recordKey: "revision:2795777", sourceRevision: "2795777", authorityLabel: "Warframe Wiki",
    locator: "Voruna > Acquisition (Archimedean Yonta)",
    field: "Yonta prices in Lua Thrax Plasm", sourceUrl: "https://wiki.warframe.com/w/Voruna?oldid=2795777", confidence: "verified"};
const crosscheck: SourceEvidence = {source: "fandom-wiki", dataset: "Fandom archive: Voruna acquisition",
    recordKey: "revision:2660227", sourceRevision: "2660227", authorityLabel: "Fandom archive",
    locator: "Voruna > Acquisition",
    field: "Yonta blueprint exchange prices", sourceUrl: "https://warframe.fandom.com/wiki/Voruna?oldid=2660227", confidence: "verified"};
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);

export function reconcileVorunaBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Array<{sourceId: string; label: string; chance: number; rotation?: string}>, officialHash: string) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const updates = new Map<string, AcquisitionRoute>(), additions: AcquisitionRoute[] = [];
    for (const entry of vorunaBlueprints) {
        const id = "items:/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Blueprint";
        const result = entry.stem === "WolfFrame" ? "/Lotus/Powersuits/Werewolf/Werewolf" :
            "/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Component";
        const recipe = exported[id.slice(6)];
        if (recipe?.resultType !== result || !recipe.excludeFromMarket) throw new Error("Review Voruna recipe: " + id);
        for (const node of nodes) {
            const sourceId = "data:node/lua/" + node.slug, chance = entry.cost === 125 ? node.main : node.part;
            const matches = routes.filter(r => r.rewardItemId === id && r.sourceId === sourceId && r.context.rotation === "C");
            const published = rows.filter(r => r.sourceId === sourceId && r.label === entry.label + " Blueprint" && r.rotation === "C");
            if (matches.length !== 1 || published.length !== 1 || Math.abs(published[0]!.chance - chance) > 1e-8)
                throw new Error("Review Voruna rotation: " + id + " " + sourceId);
            const route = matches[0]!;
            updates.set(route.id, {...route, sourceKind: "mission",
                rewardAlias: { ...route.rewardAlias, value: `${entry.label} Blueprint` },
                context: { tableId: route.context.tableId, nodeId: sourceId, gameMode: "Survival", rotation: "C", isEvent: false,
                    locationLabel: route.context.locationLabel }, quantityMin: 1, quantityMax: 1,
                chance: {kind: "known", value: chance, semantics: "table-slot"},
                inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
                prerequisitesDisposition: "known", prerequisites: [{kind: "quest", id: PR.WAR_WITHIN}],
                availability: "available", evidence: [...route.evidence.filter(e =>
                    e.dataset !== official.dataset && e.dataset !== "Warframe official drop tables"
                    && e.field !== "One item per named published blueprint or component slot"), official,
                    {source: "official", dataset: "Warframe official drop tables", recordKey: officialHash,
                        field: entry.label + " Blueprint, " + node.label + " Rotation C",
                        sourceUrl: "https://www.warframe.com/droptables", confidence: "verified"}]});
        }
        additions.push(AcquisitionRouteSchema.parse({id: "route:yonta-voruna-blueprint/" + suffix(id), rewardItemId: id,
            rewardAlias: {value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: wiki.dataset,
                rationale: "Yonta offers this blueprint for Lua Thrax Plasm.", evidence: wiki},
            sourceId: "data:vendor/zariman/yonta", sourceKind: "vendor",
            context: {vendorId: "data:vendor/zariman/yonta", locationLabel: "Archimedean Yonta, Chrysalith, Zariman"},
            quantityMin: 1, quantityMax: 1, chance: {kind: "known", value: 1, semantics: "guaranteed"},
            inputDisposition: "none", inputs: [], costsDisposition: "known",
            costs: [{currencyId: LUA_THRAX_PLASM, amount: entry.cost}],
            prerequisitesDisposition: "known", prerequisites: [{kind: "quest", id: PR.ANGELS_ZARIMAN}],
            availability: "available", evidence: [official, wiki, crosscheck]}));
    }
    const ids = new Set(additions.map(r => r.id));
    return [...routes.filter(r => !ids.has(r.id)).map(r => updates.get(r.id) ?? r), ...additions];
}

export function auditVorunaBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Parameters<typeof reconcileVorunaBlueprints>[2], officialHash: string) {
    auditBlueprintRoutes("Voruna", routes, vorunaBlueprints.map(({ stem }) => `items:/Lotus/Types/Recipes/WarframeRecipes/${stem}Blueprint`), scoped => {
        if (scoped.length !== vorunaBlueprints.length * 3) throw new Error("Unexpected Voruna acquisition count.");
        return reconcileVorunaBlueprints(scoped, recipes, rows, officialHash);
    }, (expected, shipped) => expected.sourceKind === "vendor"
        ? publishedBlueprintOffer(expected, shipped, "Archimedean Yonta", { "Lua Thrax Plasm": LUA_THRAX_PLASM }) : expected);
}
