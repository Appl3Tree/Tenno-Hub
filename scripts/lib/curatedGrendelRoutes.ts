import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

const parts = [
    { part: "Chassis", key: "A", source: "icefields-of-riddah", mission: "Defense" },
    { part: "Neuroptics", key: "B", source: "archaeo-freighter", mission: "Survival" },
    { part: "Systems", key: "C", source: "mines-of-karishh", mission: "Excavation" },
] as const;

/** The locator unlocks a separate mission that awards the blueprint, not the crafted part. */
export function buildCuratedGrendelRoutes(records: Record<string, { path: string; displayName?: string | null }>): AcquisitionRoute[] {
    const routes: AcquisitionRoute[] = [];
    for (const part of parts) {
        const locator = `items:/Lotus/Types/Keys/GrendelKey${part.key}`;
        const bp = `items:/Lotus/Types/Recipes/WarframeRecipes/Grendel${part.key === "B" ? "Helmet" : part.part}Blueprint`;
        if (records[locator]?.displayName !== `Grendel ${part.part} Locator` || !records[bp]) continue;
        const evidence: SourceEvidence = { source: "warframe-wiki", dataset: "Grendel locator missions",
            recordKey: part.part, field: "Locator purchase and guaranteed mission reward",
            sourceUrl: "https://wiki.warframe.com/w/Grendel", confidence: "verified" };
        const alias = (value: string) => ({ value, scope: "exact-source" as const, sourceDataset: evidence.dataset,
            rationale: "Exact locator and component blueprint paths correspond to the named mission.", evidence });
        const id = (key: string) => `route:grendel/${createHash("sha256").update(key).digest("hex").slice(0, 24)}`;
        routes.push(AcquisitionRouteSchema.parse({ id: id(locator), rewardItemId: locator,
            rewardAlias: alias(`Grendel ${part.part} Locator`), sourceId: "data:vendor/arbitrations/galatea", sourceKind: "vendor",
            context: { stageLabel: "Arbitration Honors, 25 Vitus Essence" }, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, inputDisposition: "none", inputs: [],
            costsDisposition: "known", costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/Elitium", amount: 25 }],
            prerequisitesDisposition: "partially-known", prerequisites: [{ kind: "other", id: "activity_arbitrations" }],
            availability: "available", evidence: [evidence] }));
        routes.push(AcquisitionRouteSchema.parse({ id: id(bp), rewardItemId: bp, rewardAlias: alias(`Grendel ${part.part} Blueprint`),
            sourceId: `data:grendel/${part.source}`, sourceKind: "mission",
            context: { locationLabel: "Europa", gameMode: part.mission,
                stageLabel: `Requires Grendel ${part.part} Locator or a squad host with one` },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "known", inputs: [{ itemId: locator, count: 1 }], costsDisposition: "none", costs: [],
            prerequisitesDisposition: "known", prerequisites: [], availability: "available", evidence: [evidence] }));
    }
    return routes;
}
