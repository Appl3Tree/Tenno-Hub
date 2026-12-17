import { FACTION_RANK_THREE_OFFERS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import { researchFingerprint } from "./researchFingerprint";

type Offer = { _id: string; item: string; place: string; standing: number; chance: number };
type OfferData = { syndicates: Record<string, Offer[]> };
type ExportRecipe = { resultType?: string; consumeOnUse?: boolean; num?: number; buildPrice?: number; buildTime?: number; excludeFromMarket?: boolean; ingredients?: Array<{ ItemType: string; ItemCount: number }> };
const root = "/Lotus/Types/StoreItems/Consumables/Restoratives/SyndicateTeam";
const outputs = "/Lotus/Types/Restoratives/SyndicateTeam";
const field = "Rank-three restore blueprint offer";
const definitions: Record<string, { stem: string; wiki: string; factions: string[] }> = {
    "Squad Ammo Restore (Large) Blueprint": { stem: "Ammo", wiki: "Squad_Ammo_Restore", factions: ["red-veil"] },
    "Squad Energy Restore (Large) Blueprint": { stem: "Energy", wiki: "Squad_Energy_Restore", factions: ["arbiters-of-hexis", "the-perrin-sequence"] },
    "Squad Health Restore (Large) Blueprint": { stem: "Heal", wiki: "Squad_Health_Restore", factions: ["steel-meridian", "new-loka"] },
    "Squad Shield Restore (Large) Blueprint": { stem: "Shield", wiki: "Squad_Shield_Restore", factions: ["cephalon-suda"] },
};

function match(route: AcquisitionRoute, data: OfferData, recipes: Record<string, ExportRecipe>) {
    const definition = definitions[route.rewardAlias.value];
    const faction = FACTION_RANK_THREE_OFFERS.find(f => route.sourceId === "data:vendor/syndicate/" + f.slug);
    if (!definition || !faction || !definition.factions.includes(faction.slug) || route.sourceKind !== "vendor") return null;
    const path = root + definition.stem + "TenPackBlueprint", recipe = recipes[path];
    if (route.rewardItemId !== "items:" + path || route.inputs.length || route.costs.length !== 1
        || route.costs[0]?.currencyId !== "currency:standing/" + faction.slug || route.costs[0]?.amount !== 25000
        || route.context.tableId !== "syndicates/" + faction.name + "/" + faction.name + ", " + faction.title
        || recipe?.resultType !== outputs + definition.stem + "Totem" || recipe.consumeOnUse !== false || recipe.excludeFromMarket !== true
        || recipe.num !== 10 || recipe.buildPrice !== 9000 || recipe.buildTime !== 60) return null;
    const offers = (data.syndicates[faction.name] ?? []).filter(o => o.item === route.rewardAlias.value
        && o.place === faction.name + ", " + faction.title && o.standing === 25000 && o.chance === 100);
    return offers.length === 1 ? { definition, faction, path, offer: offers[0]! } : null;
}

/** Resolve the reusable blueprint purchase, keeping the ten-unit crafted output separate. */
export function reconcileFactionRestoreBlueprints(routes: readonly AcquisitionRoute[], data: OfferData, recipes: Record<string, ExportRecipe>,
    protectedItems: ReadonlySet<string>, dropCommit: string, exportSha: string) {
    const counts = new Map<string, number>();
    for (const r of routes) if (match(r, data, recipes)) {
        const key = r.rewardItemId + "|" + r.sourceId;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return routes.map(route => {
        const found = match(route, data, recipes);
        if (!found || protectedItems.has(route.rewardItemId) || counts.get(route.rewardItemId + "|" + route.sourceId) !== 1) return route;
        const evidence: SourceEvidence[] = [
            { source: "wfcd", dataset: "WFCD: Syndicate restore offerings", recordKey: found.offer._id,
                field: "Offer, rank and Standing", sourceUrl: `https://github.com/WFCD/warframe-drop-data/blob/${dropCommit}/data/syndicates.json`, confidence: "verified" },
            { source: "public-export", dataset: "Warframe Public Export: restore blueprint recipes", recordPath: found.path,
                recordKey: exportSha, field: "Reusable blueprint and ten-unit output", sourceUrl: "https://content.warframe.com/PublicExport/Manifest/ExportRecipes_en.json", confidence: "verified" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: Syndicate", field,
                sourceUrl: "https://wiki.warframe.com/w/Syndicate", confidence: "verified" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: " + found.definition.wiki,
                field: "Large restore blueprint purchase", sourceUrl: "https://wiki.warframe.com/w/" + found.definition.wiki, confidence: "verified" },
        ];
        return { ...route, quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "known" as const, prerequisitesDisposition: "known" as const,
            prerequisites: [{ kind: "syndicate-rank" as const, id: found.faction.rankId }], availability: "available" as const,
            evidence: [...route.evidence.filter(e => e.dataset !== "WFCD: Syndicate restore offerings"
                && !(e.source === "public-export" && e.field === "Reusable blueprint and ten-unit output")
                && !(e.source === "warframe-wiki" && [field, "Large restore blueprint purchase"].includes(e.field ?? ""))), ...evidence] };
    });
}

export function buildFactionRestoreReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.source === "warframe-wiki" && e.field === field))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|faction-restore-blueprint", routeIds: [r.id],
            itemId: r.rewardItemId, sourceId: r.sourceId, fingerprint: researchFingerprint([r]),
            scope: "faction-restore-blueprint", status: "in progress", nextAction: "Verify other acquisition methods and item-level completeness.",
        }));
}

export function auditFactionRestoreBlueprints(routes: readonly AcquisitionRoute[], data: OfferData, recipes: Record<string, ExportRecipe>,
    dropCommit: string, exportSha: string) {
    const marked = routes.filter(r => r.evidence.some(e => e.source === "warframe-wiki" && e.field === field));
    if (!marked.length) throw new Error("Faction restore review is empty.");
    const rebuilt = reconcileFactionRestoreBlueprints(marked, data, recipes, new Set(), dropCommit, exportSha);
    for (const [i, route] of marked.entries()) if (researchFingerprint(route) !== researchFingerprint(rebuilt[i]))
        throw new Error("Invalid faction restore blueprint: " + route.id);
}


/** Check that the planner preserves each exported reusable blueprint and its ten-unit yield. */
export function auditFactionRestoreRecipeProjection(recipes: Record<string, ExportRecipe>, projected: Record<string, RequirementRecipe[]>) {
    const sorted = (rows: Array<{ itemId: string; count: number }>) => [...rows].sort((a, b) => a.itemId.localeCompare(b.itemId, "en"));
    for (const definition of Object.values(definitions)) {
        const blueprint = root + definition.stem + "TenPackBlueprint";
        const recipe = recipes[blueprint];
        const output = "items:" + outputs + definition.stem + "Totem";
        const matches = (projected[output] ?? []).filter(row => row.blueprints.some(b => b.itemId === "items:" + blueprint));
        const row = matches[0];
        const ingredients = sorted((recipe?.ingredients ?? []).map(i => ({ itemId: "items:" + i.ItemType, count: i.ItemCount })));
        if (!recipe || recipe.resultType !== output.slice(6) || recipe.consumeOnUse !== false || recipe.num !== 10
            || matches.length !== 1 || !row || row.outputQuantity !== 10 || row.buildCredits !== recipe.buildPrice
            || row.buildTimeSeconds !== recipe.buildTime || row.blueprints.length !== 1
            || row.blueprints[0]?.count !== 1 || row.blueprints[0]?.consumption !== "reusable"
            || JSON.stringify(sorted(row.ingredients)) !== JSON.stringify(ingredients))
            throw new Error("Stale restore recipe projection: " + blueprint);
    }
}
