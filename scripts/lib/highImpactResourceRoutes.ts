import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

/** Supported resource activities with distinct per-activity reward semantics. */
export function buildHighImpactResourceRoutes(catalog: Readonly<Record<string, unknown>>): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    const add = (itemId: string, sourceId: string, label: string, url: string, quantity: number | null) => {
        if (!catalog[itemId]) return;
        const evidence = { source: "warframe-wiki" as const, dataset: "Warframe Wiki resource acquisition",
            sourceUrl: url, field: "Acquisition", confidence: "verified" as const };
        routes.push(AcquisitionRouteSchema.parse({
            id: `route:high-impact/${createHash("sha256").update(itemId + "|" + sourceId).digest("hex").slice(0, 24)}`,
            rewardItemId: itemId, rewardAlias: { value: itemId.split("/").pop()!, scope: "exact-source",
                sourceDataset: evidence.dataset, rationale: "The named activity awards this resource.", evidence },
            sourceId, sourceKind: "mission", context: { stageLabel: label },
            quantityMin: quantity, quantityMax: quantity,
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence],
        }));
    };
    const kuva = "items:/Lotus/Types/Items/MiscItems/Kuva";
    add(kuva, "data:activity/kuva-siphon", "Successfully harvest a Kuva Siphon (yield varies)", "https://wiki.warframe.com/w/Kuva", null);
    add(kuva, "data:activity/kuva-flood", "Successfully harvest a Kuva Flood (yield varies)", "https://wiki.warframe.com/w/Kuva", null);
    add(kuva, "data:activity/kuva-survival", "Defend a converted Life Support Capsule on Taveuni", "https://wiki.warframe.com/w/Kuva", 200);
    add("items:/Lotus/Types/Items/Deimos/EntratiFragmentUncommonB", "data:tokens/deimos/mother",
        "Complete a Mother bounty (token count depends on tier)", "https://wiki.warframe.com/w/Mother_Token", null);
    return routes;
}
