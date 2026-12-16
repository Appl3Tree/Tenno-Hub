import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

// The Market lists separate reusable 1x and 10x blueprints under the same
// display name. Keep their exact StoreItems identities and prices distinct.
const families = [
    { path: "Consumables/Cipher", result: "Cipher", name: "Cipher", wiki: "Cipher" },
    { path: "Consumables/Restoratives/TeamAmmoTotem", result: "TeamAmmoTotem", name: "Squad Ammo Restore (Small)", wiki: "Squad_Ammo_Restore" },
    { path: "Consumables/Restoratives/TeamEnergyTotem", result: "TeamEnergyTotem", name: "Squad Energy Restore (Small)", wiki: "Squad_Energy_Restore" },
    { path: "Consumables/Restoratives/TeamHealTotem", result: "TeamHealTotem", name: "Squad Health Restore (Small)", wiki: "Squad_Health_Restore" },
    { path: "Consumables/Restoratives/TeamShieldTotem", result: "TeamShieldTotem", name: "Squad Shield Restore (Small)", wiki: "Squad_Shield_Restore" },
] as const;

export function buildCuratedMarketBlueprintRoutes(records: Record<string, { path: string; raw?: unknown }>): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    for (const family of families) for (const quantity of [1, 10] as const) {
        const slash = family.path.lastIndexOf("/");
        const prefix = family.path.slice(0, slash + 1);
        const leaf = family.path.slice(slash + 1);
        const path = `/Lotus/Types/StoreItems/${prefix}${quantity === 10 ? "Ten" : ""}${leaf}Blueprint`;
        const id = `items:${path}`;
        const record = records[id];
        const data = (record?.raw as { data?: { ProductCategory?: unknown; resultItemType?: unknown } } | undefined)?.data;
        if (record?.path !== path || data?.ProductCategory !== "Recipes"
            || data.resultItemType !== `/Lotus/Types/Restoratives/${family.result}`) continue;
        const evidence: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Market blueprints",
            recordKey: `${family.name} ${quantity}x`, field: "Market blueprint price and output quantity",
            sourceUrl: `https://wiki.warframe.com/w/${family.wiki}`, confidence: "verified" };
        routes.push(AcquisitionRouteSchema.parse({
            id: `route:market-blueprint/${createHash("sha256").update(id).digest("hex").slice(0, 24)}`,
            rewardItemId: id,
            rewardAlias: { value: `${family.name} Blueprint`, scope: "exact-source", sourceDataset: evidence.dataset,
                rationale: "Exact StoreItems path and recipe result distinguish the reusable blueprint variants.", evidence },
            sourceId: "data:market/credits", sourceKind: "market",
            context: { variant: `Reusable blueprint for ${quantity}x ${family.name}` },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "known",
            costs: [{ currencyId: "currency:credits", amount: quantity === 1 ? 500 : 250000 }],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence],
        }));
    }
    return routes.sort((a, b) => a.id.localeCompare(b.id));
}
