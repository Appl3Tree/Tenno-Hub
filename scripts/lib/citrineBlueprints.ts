import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

const base = "items:/Lotus/Types/Recipes/WarframeRecipes/";
export const citrineBlueprints = [
    { stem: "Geode", label: "Citrine", belric: 500, rania: 500, chance: 0.0862 },
    { stem: "GeodeChassis", label: "Citrine Chassis", belric: 350, rania: 350, chance: 0.0565 },
    { stem: "GeodeHelmet", label: "Citrine Neuroptics", belric: 350, rania: 350, chance: 0.0565 },
    { stem: "GeodeSystems", label: "Citrine Systems", belric: 300, rania: 350, chance: 0.0565 }
] as const;
const belric = "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal";
const rania = "items:/Lotus/Types/Items/MiscItems/LastWishItems/RedCrystal";
const official: SourceEvidence = { source: "official", dataset: "Warframe: Update 32.3: Citrine's Last Wish",
    field: "Tyana Pass unlock and Otak exchange", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/32-3-0", confidence: "verified" };
const prices: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Citrine acquisition",
    field: "Otak exchange costs in Belric and Rania Crystal Fragments", sourceUrl: "https://wiki.warframe.com/w/Citrine", confidence: "verified" };
const crosscheck: SourceEvidence = { source: "maintainer", dataset: "Warplan: Citrine acquisition",
    field: "Independent crosscheck of both fragment costs", sourceUrl: "https://warplantool.com/warframes/citrine", confidence: "inferred" };
const suffix = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 24);

export function reconcileCitrineBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer, rows: Array<{
    sourceId: string; label: string; chance: number; rotation?: string }>, officialHash: string) {
    const exported = JSON.parse(recipes.toString("utf8")) as Record<string, {resultType?: string; excludeFromMarket?: boolean}>;
    const updates = new Map<string, AcquisitionRoute>(), additions: AcquisitionRoute[] = [];
    for (const entry of citrineBlueprints) {
        const id = base + entry.stem + "Blueprint";
        const expectedResult = entry.stem === "Geode" ? "/Lotus/Powersuits/Geode/Geode" :
            "/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Component";
        const recipe = exported[id.slice(6)];
        const mission = routes.filter(r => r.rewardItemId === id && r.sourceId === "data:node/mars/tyana-pass");
        const row = rows.filter(r => r.sourceId === "data:node/mars/tyana-pass" && r.label === entry.label + " Blueprint" && r.rotation === "C");
        if (recipe?.resultType !== expectedResult || !recipe.excludeFromMarket || mission.length !== 1
            || row.length !== 1 || row[0]?.chance !== entry.chance) throw new Error("Review Citrine blueprint: " + id);
        const route = mission[0]!;
        const drop: SourceEvidence = { source: "official", dataset: "Warframe official drop tables", recordKey: officialHash,
            field: entry.label + " Blueprint, Tyana Pass Rotation C", sourceUrl: "https://www.warframe.com/droptables", confidence: "verified" };
        updates.set(route.id, { ...route, context: { ...route.context, gameMode: "Mirror Defense" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: entry.chance, semantics: "table-slot" },
            costsDisposition: "none", costs: [], inputDisposition: "none", inputs: [],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
            availability: "available", evidence: [...route.evidence.filter(e => e.dataset !== drop.dataset && e.dataset !== official.dataset
                && e.field !== "One item per named published blueprint or component slot"), drop, official] });
        additions.push(AcquisitionRouteSchema.parse({ id: "route:otak-citrine-blueprint/" + suffix(id), rewardItemId: id,
            rewardAlias: { value: entry.label + " Blueprint", scope: "exact-source", sourceDataset: prices.dataset,
                rationale: "Otak exchanges this blueprint for both Crystal Fragment types.", evidence: prices },
            sourceId: "data:vendor/deimos/otak", sourceKind: "vendor",
            context: { vendorId: "data:vendor/deimos/otak", locationLabel: "Otak, Necralisk, Deimos", variant: "Unearth Citrine" },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "known",
            costs: [{ currencyId: belric, amount: entry.belric }, { currencyId: rania, amount: entry.rania }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "quest", id: PR.HEART_OF_DEIMOS }],
            availability: "available", evidence: [official, prices, crosscheck] }));
    }
    const ids = new Set(additions.map(r => r.id));
    return [...routes.filter(r => !ids.has(r.id)).map(r => updates.get(r.id) ?? r), ...additions];
}

export function auditCitrineBlueprints(routes: readonly AcquisitionRoute[], recipes: Buffer,
    rows: Parameters<typeof reconcileCitrineBlueprints>[2], officialHash: string) {
    const actual = new Map(routes.map(r => [r.id, r]));
    for (const route of reconcileCitrineBlueprints(routes, recipes, rows, officialHash))
        if (JSON.stringify(route) !== JSON.stringify(actual.get(route.id))) throw new Error("Citrine acquisition changed: " + route.rewardItemId);
}
