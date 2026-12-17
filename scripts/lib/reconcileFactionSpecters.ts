import { FACTION_INITIATIONS, FACTION_SIGIL_RANKS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import type { RequirementRecipe } from "../../src/domain/logic/sharedRequirementEngine";
import { researchFingerprint } from "./researchFingerprint";

type Offer = { _id: string; item: string; place: string; standing: number; chance: number };
type OfferData = { syndicates: Record<string, Offer[]> };
type Recipe = { resultType?: string; consumeOnUse?: boolean; num?: number; buildPrice?: number; buildTime?: number;
    ingredients?: Array<{ ItemType: string; ItemCount: number }> };
const field = "Faction Specter bundle and rank";
const dropField = "Faction death squad Specter blueprint";
const definitions: Record<string, { stem: string; name: string }> = {
    "steel-meridian": { stem: "Roller", name: "Roller Specter" },
    "arbiters-of-hexis": { stem: "CorruptedLancer", name: "Corrupted Lancer Specter" },
    "cephalon-suda": { stem: "ShieldDrone", name: "Shield Osprey Specter" },
    "the-perrin-sequence": { stem: "Moa", name: "Moa Specter" },
    "red-veil": { stem: "Charger", name: "Charger Specter" },
    "new-loka": { stem: "AncientHealer", name: "Ancient Protector Specter" },
};
const outputPath = (stem: string) => "/Lotus/Types/Restoratives/Consumable/" + stem + "Ball";
const blueprintPath = (stem: string) => "/Lotus/Types/Recipes/Components/" + stem + "BallBlueprint";

function checkRecipe(stem: string, recipes: Record<string, Recipe>) {
    const recipe = recipes[blueprintPath(stem)];
    const expected = ["Ferrite", "Nanospores", "Salvage"].map(name => "/Lotus/Types/Items/MiscItems/" + name).sort();
    if (!recipe || recipe.resultType !== outputPath(stem) || recipe.consumeOnUse !== true || recipe.num !== 1
        || recipe.buildPrice !== 7500 || recipe.buildTime !== 28800
        || JSON.stringify((recipe.ingredients ?? []).map(i => i.ItemType).sort()) !== JSON.stringify(expected)
        || recipe.ingredients?.some(i => i.ItemCount !== 2500)) throw new Error("Unexpected faction Specter recipe: " + stem);
    return recipe;
}

/** Keep vendor bundles, one-use blueprints and random death-squad drops separate. */
export function reconcileFactionSpecters(routes: readonly AcquisitionRoute[], data: OfferData, recipes: Record<string, Recipe>,
    protectedItems: ReadonlySet<string>, dropCommit: string, recipeSha: string) {
    const grants: AcquisitionRoute[] = [];
    const replacements = new Map<string, AcquisitionRoute>();
    for (const faction of FACTION_INITIATIONS) {
        const def = definitions[faction.slug]!;
        const itemId = "items:" + outputPath(def.stem), blueprintId = "items:" + blueprintPath(def.stem);
        if (protectedItems.has(itemId) || protectedItems.has(blueprintId)) continue;
        checkRecipe(def.stem, recipes);
        const rank = FACTION_SIGIL_RANKS.find(f => f.slug === faction.slug && f.rank === 1)!;
        const sourceId = "data:vendor/syndicate/" + faction.slug;
        const matches = routes.filter(r => r.rewardItemId === itemId && r.sourceId === sourceId
            && r.context.tableId === "syndicates/" + faction.name + "/" + faction.name + ", " + rank.title);
        const offers = (data.syndicates[faction.name] ?? []).filter(o => o.item === "5x " + def.name
            && o.place === faction.name + ", " + rank.title && o.standing === 2500 && o.chance === 100);
        if (matches.length !== 1 || offers.length !== 1) throw new Error("Missing exact faction Specter offer: " + faction.slug);
        const route = matches[0]!, offer = offers[0]!;
        const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Specter", field,
            sourceUrl: "https://wiki.warframe.com/w/Specter", confidence: "verified" };
        const vendorEvidence: SourceEvidence = { source: "wfcd", dataset: "WFCD: faction Specter offers", recordKey: offer._id,
            field: "Bundle and Standing", sourceUrl: `https://github.com/WFCD/warframe-drop-data/blob/${dropCommit}/data/syndicates.json`, confidence: "verified" };
        const purchase: AcquisitionRoute = { ...route, quantityMin: 5, quantityMax: 5,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "none", inputs: [],
            costsDisposition: "known", costs: [{ currencyId: "currency:standing/" + faction.slug, amount: 2500 }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "syndicate-rank", id: rank.rankId }],
            availability: "available", evidence: [...route.evidence.filter(e => e.field !== field && e.dataset !== "WFCD: faction Specter offers"), wiki, vendorEvidence] };
        replacements.set(route.id, purchase);
        const dropSource = "data:syndicate/death-squad/" + faction.slug;
        const dropWiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Syndicate", field: dropField,
            sourceUrl: "https://wiki.warframe.com/w/Syndicate", confidence: "verified" };
        grants.push({ id: "route:faction-specter-blueprint/" + faction.slug, rewardItemId: blueprintId,
            rewardAlias: { value: def.name + " Blueprint", scope: "exact-source", sourceDataset: "Warframe Public Export: Specter recipes",
                rationale: "The exported recipe identifies the Specter blueprint and its output; the Syndicate page identifies the matching death squad.",
                evidence: dropWiki },
            sourceId: dropSource, sourceKind: "enemy", context: { enemyId: dropSource, variant: "Random death squad encounter" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "unknown", reasonCode: "not-published", reason: "The reviewed sources do not publish the per-Eximus blueprint drop or encounter chance." },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "syndicate-rank", id: faction.disfavorId }],
            availability: "available", evidence: [dropWiki, { source: "public-export", dataset: "Warframe Public Export: Specter recipes",
                recordPath: blueprintPath(def.stem), recordKey: recipeSha, field: "Consumed blueprint and output",
                sourceUrl: "https://content.warframe.com/PublicExport/Manifest/ExportRecipes_en.json", confidence: "verified" }] });
    }
    return [...routes.map(r => replacements.get(r.id) ?? r), ...grants];
}

export function buildFactionSpecterReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.source === "warframe-wiki" && [field, dropField].includes(e.field ?? "")))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|faction-specter", routeIds: [r.id], itemId: r.rewardItemId,
            sourceId: r.sourceId, fingerprint: researchFingerprint([r]), scope: "faction-specter",
            status: "in progress", nextAction: "Verify other acquisition methods and item-level completeness.",
        }));
}

export function auditFactionSpecters(routes: readonly AcquisitionRoute[], data: OfferData, recipes: Record<string, Recipe>,
    projected: Record<string, RequirementRecipe[]>, dropCommit: string, recipeSha: string) {
    const vendors = routes.filter(r => r.evidence.some(e => e.source === "warframe-wiki" && e.field === field));
    const drops = routes.filter(r => r.id.startsWith("route:faction-specter-blueprint/"));
    if (vendors.length !== 6 || drops.length !== 6) throw new Error("Incomplete faction Specter routes.");
    const rebuilt = reconcileFactionSpecters(vendors, data, recipes, new Set(), dropCommit, recipeSha);
    const expectedVendors = rebuilt.filter(r => r.sourceKind === "vendor");
    if (researchFingerprint(vendors.slice().sort((a,b) => a.id.localeCompare(b.id))) !==
        researchFingerprint(expectedVendors.sort((a,b) => a.id.localeCompare(b.id)))) throw new Error("Invalid faction Specter purchase.");
    const expectedDrops = rebuilt.filter(r => r.sourceKind === "enemy");
    if (researchFingerprint(drops.slice().sort((a,b) => a.id.localeCompare(b.id))) !==
        researchFingerprint(expectedDrops.sort((a,b) => a.id.localeCompare(b.id)))) throw new Error("Invalid faction Specter drop.");
    for (const faction of FACTION_INITIATIONS) {
        const def = definitions[faction.slug]!, output = "items:" + outputPath(def.stem), bp = "items:" + blueprintPath(def.stem);
        const recipe = projected[output]?.find(r => r.blueprints.some(b => b.itemId === bp));
        const ingredients = ["Ferrite", "Nanospores", "Salvage"].map(name => "items:/Lotus/Types/Items/MiscItems/" + name).sort();
        if (!recipe || recipe.outputQuantity !== 1 || recipe.buildCredits !== 7500 || recipe.buildTimeSeconds !== 28800
            || recipe.blueprints.length !== 1 || recipe.blueprints[0]?.count !== 1 || recipe.blueprints[0]?.consumption !== "consumed"
            || JSON.stringify(recipe.ingredients.map(i => i.itemId).sort()) !== JSON.stringify(ingredients)
            || recipe.ingredients.some(i => i.count !== 2500)) throw new Error("Stale faction Specter recipe projection: " + output);
    }
}
