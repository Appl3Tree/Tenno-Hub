import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { auditBlueprintRoutes, publishedBlueprintOffer } from "./auditWarframeBlueprintRoutes";

const STOCK = "items:/Lotus/Types/Items/MiscItems/KahlCreds";

export const styanaxBlueprints = [
    { stem: "Styanax", rank: PR.SYNDICATE_KAHL_RANK5, label: "Home", stock: 90 },
    { stem: "StyanaxChassis", rank: PR.SYNDICATE_KAHL_RANK4, label: "Settlement", stock: 60 },
    { stem: "StyanaxHelmet", rank: PR.SYNDICATE_KAHL_RANK3, label: "Fort", stock: 60 },
    { stem: "StyanaxSystems", rank: PR.SYNDICATE_KAHL_RANK2, label: "Encampment", stock: 60 }
] as const;
const official: SourceEvidence = { source: "official", dataset: "Warframe: Veilbreaker Garrison offerings",
    field: "Styanax blueprint rank unlocks and weekly Garrison progression", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-0-3",
    authorityLabel: "Update notes", confidence: "verified" };
const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Styanax acquisition",
    field: "Chipper Stock prices and rank requirements", sourceUrl: "https://wiki.warframe.com/w/Styanax/Main?oldid=2825892",
    sourceRevision: "oldid=2825892",
    retrievedAt: "2026-12-22T23:44:23.323Z",
    locator: "Styanax/Main#Acquisition",
    authorityLabel: "Warframe Wiki", confidence: "verified" };
const crosscheck: SourceEvidence = { source: "fandom-wiki", dataset: "Warframe Fandom Wiki: Styanax acquisition",
    field: "Independent Fandom archive corroboration of Chipper Stock prices and rank requirements",
    sourceUrl: "https://warframe.fandom.com/wiki/Styanax/Main?oldid=2658600",
    sourceRevision: "oldid=2658600",
    retrievedAt: "2026-12-22T23:45:14.214Z",
    locator: "Styanax/Main#Acquisition",
    authorityLabel: "Fandom archive", confidence: "verified" };

export function reconcileStyanaxBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const updated = new Map<string, AcquisitionRoute>();
    for (const entry of styanaxBlueprints) {
        const id = "items:/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Blueprint";
        const expected = entry.stem === "Styanax" ? "/Lotus/Powersuits/Hoplite/Hoplite" :
            "/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Component";
        const recipe = exported[id.slice(6)];
        const matches = routes.filter(r => r.rewardItemId === id && ["data:vendor/syndicate/kahls-garrison", "data:vendor/kahl-garrison/chipper"].includes(r.sourceId));
        if (recipe?.resultType !== expected || !recipe.excludeFromMarket || matches.length !== 1
            || matches[0]?.costs[0]?.amount !== entry.stock) throw new Error("Review Styanax blueprint: " + id);
        const route = matches[0]!;
        const label = entry.stem.replace(/(Chassis|Helmet|Systems)$/, (_match, part: string) => ` ${part === "Helmet" ? "Neuroptics" : part}`);
        updated.set(route.id, { ...route, sourceId: "data:vendor/kahl-garrison/chipper", sourceKind: "vendor",
            rewardAlias: { ...route.rewardAlias, value: `${label} Blueprint` },
            context: { vendorId: "data:vendor/kahl-garrison/chipper", locationLabel: "Chipper, Kahl's Garrison, Drifter's Camp",
                variant: entry.label }, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "none", inputs: [],
            costsDisposition: "known", costs: [{currencyId: STOCK, amount: entry.stock}],
            prerequisitesDisposition: "known", prerequisites: [{kind: "syndicate-rank", id: entry.rank}],
            availability: "available", evidence: [...route.evidence.filter(e => ![official.dataset, wiki.dataset, crosscheck.dataset, "Warplan: Styanax acquisition"].includes(e.dataset)), official, wiki, crosscheck] });
    }
    return routes.map(r => updated.get(r.id) ?? r);
}

export function auditStyanaxBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    auditBlueprintRoutes("Styanax", routes, styanaxBlueprints.map(({ stem }) => `items:/Lotus/Types/Recipes/WarframeRecipes/${stem}Blueprint`), scoped => {
        if (scoped.length !== styanaxBlueprints.length) throw new Error("Unexpected Styanax acquisition count.");
        return reconcileStyanaxBlueprints(scoped, recipes);
    }, (expected, shipped) => publishedBlueprintOffer(expected, shipped, "Kahl's Garrison", { "Stock (Kahl)": STOCK }));
}
