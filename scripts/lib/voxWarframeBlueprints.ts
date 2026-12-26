import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { auditBlueprintRoutes, publishedBlueprintOffer } from "./auditWarframeBlueprintRoutes";

export const voxBlueprints = [
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/PacifistBlueprint", result: "/Lotus/Powersuits/Pacifist/Pacifist", name: "Baruuk" },
    { itemId: "items:/Lotus/Types/Recipes/WarframeRecipes/IronframeBlueprint", result: "/Lotus/Powersuits/IronFrame/IronFrame", name: "Hildryn" }
] as const;

export function reconcileVoxWarframeBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, { resultType?: string; excludeFromMarket?: boolean }>;
    const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Vox Solaris Warframe blueprints",
        recordKey: "revision:2805196", field: "Agent rank, 5,000 Standing and Vox Solaris access",
        sourceUrl: "https://wiki.warframe.com/w/Vox_Solaris_(Syndicate)?oldid=2805196", confidence: "verified" };
    const circuit: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Normal Circuit Warframe rotation",
        recordKey: "revision:2832575", field: "Week 11 Normal Circuit choice at Tier 10",
        sourceUrl: "https://wiki.warframe.com/w/The_Circuit?oldid=2832575", confidence: "verified" };
    const updated = new Map<string, AcquisitionRoute>(), additions: AcquisitionRoute[] = [];
    for (const entry of voxBlueprints) {
        const recipe = exported[entry.itemId.slice("items:".length)];
        const vendor = routes.filter(r => r.rewardItemId === entry.itemId && r.sourceId === "data:vendor/syndicate/vox-solaris");
        if (recipe?.resultType !== entry.result || recipe.excludeFromMarket !== true || vendor.length !== 1
            || vendor[0]!.costs[0]?.amount !== 5000) throw new Error("Review Vox blueprint: " + entry.itemId);
        const route = vendor[0]!;
        updated.set(route.id, { ...route, sourceKind: "vendor", rewardAlias: { ...route.rewardAlias, value: `${entry.name} Blueprint` },
            context: { vendorId: route.sourceId, locationLabel: "Little Duck, Fortuna",
            variant: "Vox Solaris Rank 2: Agent" }, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "none", inputs: [],
            costsDisposition: "known", costs: [{ currencyId: "currency:standing/vox-solaris", amount: 5000 }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "syndicate-rank", id: PR.SYNDICATE_VOX_SOLARIS_RANK2 }],
            availability: "available", evidence: [...route.evidence.filter(e => e.dataset !== wiki.dataset), wiki] });
        const suffix = createHash("sha256").update(entry.itemId).digest("hex").slice(0, 24);
        additions.push(AcquisitionRouteSchema.parse({ id: "route:normal-circuit-warframe-blueprint/" + suffix,
            rewardItemId: entry.itemId, rewardAlias: { value: entry.name + " Blueprint", scope: "exact-source",
                sourceDataset: circuit.dataset, rationale: "Week 11 lists this Warframe as a selectable reward.", evidence: circuit },
            sourceId: "data:node/duviri/the-circuit", sourceKind: "circuit",
            context: { locationLabel: "The Circuit (Normal), Tier 10", difficulty: "Normal", rotation: "Week 11",
                availabilityWindow: "Weekly Normal Circuit reward track", variant: "Select this Warframe when offered" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.DUVIRI_PARADOX }],
            availability: "available", evidence: [circuit, wiki] }));
    }
    const ids = new Set(additions.map(r => r.id));
    return [...routes.filter(r => !ids.has(r.id)).map(r => updated.get(r.id) ?? r), ...additions];
}

export function auditVoxWarframeBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer) {
    auditBlueprintRoutes("Vox blueprint", routes, voxBlueprints.map(({ itemId }) => itemId), scoped => {
        if (scoped.length !== voxBlueprints.length * 2) throw new Error("Unexpected Vox blueprint acquisition count.");
        return reconcileVoxWarframeBlueprints(scoped, recipes);
    }, (expected, shipped) => expected.sourceKind === "vendor"
        ? publishedBlueprintOffer(expected, shipped, "Vox Solaris", { Standing: "currency:standing/vox-solaris" }) : expected);
}
