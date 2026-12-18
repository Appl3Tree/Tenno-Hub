import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Entry = { itemId: string; name: string; revision: number; individualPrice: number;
    kind: "permanent-with-historical-campaign" | "seasonal"; bundle: { name: string; price: number; revision: number } };
export type SeasonalSyandanaResearch = { schemaVersion: number; entries: Entry[];
    officialSources: { bombyx: string; izvara: string; campaign: string } };
const id = (item: string, offer: string) => "route:seasonal-syandana/" + createHash("sha256").update(item + "|" + offer).digest("hex").slice(0, 24);
const wiki = (revision: number, field: string): SourceEvidence => ({ source: "warframe-wiki",
    dataset: "Warframe Wiki: Seasonal Syandanas", sourceUrl: "https://wiki.warframe.com/w/index.php?oldid=" + revision,
    recordKey: "revision:" + revision, field, confidence: "verified" });

export function buildSeasonalSyandanaRoutes(existing: readonly AcquisitionRoute[], catalog: Readonly<Record<string, { displayName?: string | null }>>,
    exports: Record<string, { platinumCost?: number }>, research: SeasonalSyandanaResearch): AcquisitionRoute[] {
    if (research.schemaVersion !== 1 || research.entries.length !== 2) throw new Error("Review seasonal Syandana research.");
    const occupied = new Set(existing.map(r => r.rewardItemId));
    const routes: AcquisitionRoute[] = [];
    for (const e of research.entries) {
        if (occupied.has(e.itemId) || catalog[e.itemId]?.displayName !== e.name || exports[e.itemId.slice(6)]?.platinumCost !== e.individualPrice
            || !e.revision || !e.bundle.revision) throw new Error("Review seasonal Syandana identity: " + e.itemId);
        const seasonal = e.kind === "seasonal";
        const evidence = wiki(e.revision, "Individual Market price and bundle alternative");
        const official: SourceEvidence = { source: "official", dataset: seasonal ? "Warframe Update 37: Koumei and the Five Fates" : "Warframe: Ring of Fire",
            sourceUrl: seasonal ? research.officialSources.izvara : research.officialSources.bombyx,
            field: seasonal ? "Limited-time Day of the Dead Market collection" : "Individual and Moth pack Market release", confidence: "verified" };
        const base = { rewardItemId: e.itemId, rewardAlias: { value: e.name, scope: "exact-source" as const,
            sourceDataset: evidence.dataset, rationale: "Exact cosmetic named in the Market and bundle documentation.", evidence },
            sourceId: "data:market/platinum", sourceKind: "market" as const,
            context: seasonal ? { isEvent: true, availabilityWindow: "Limited-time Day of the Dead Market; dates announced each year" } : {},
            quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "known" as const,
            costs: [{ currencyId: "currency:platinum", amount: e.individualPrice }], prerequisitesDisposition: "known" as const,
            prerequisites: [], availability: "available" as const, evidence: [evidence, official] };
        routes.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "individual") }));
        routes.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, e.bundle.name),
            context: { ...base.context, variant: e.bundle.name + " (full bundle price)" }, costsDisposition: "partially-known",
            costs: [{ currencyId: "currency:platinum", amount: e.bundle.price }],
            evidence: [...base.evidence, wiki(e.bundle.revision, "Bundle membership and full price")] }));
        if (!seasonal) routes.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "st-jude-2026"),
            sourceId: "data:event/level-up-for-st-jude-2026", sourceKind: "event",
            context: { isEvent: true, availabilityWindow: "September 2026 campaign ended" },
            costsDisposition: "unknown", costs: [], availability: "retired",
            evidence: [wiki(e.revision, "Limited 2026 St. Jude campaign"), { source: "official",
                dataset: "Warframe Prime Time 496", sourceUrl: research.officialSources.campaign,
                field: "September 2026 campaign window", confidence: "verified" }] }));
    }
    return routes;
}

export function buildSeasonalSyandanaReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const r of routes.filter(r => r.id.startsWith("route:seasonal-syandana/"))) {
        const key = r.rewardItemId + "|" + r.sourceId;
        groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    return [...groups].sort(([a],[b]) => a.localeCompare(b)).map(([key, group]) => {
        group.sort((a,b) => a.id.localeCompare(b.id));
        return { key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId, routeIds: group.map(r => r.id),
            fingerprint: researchFingerprint(group), scope: "seasonal-syandana", status: "in progress",
            nextAction: "Recheck current seasonal dates and remaining acquisition alternatives." };
    });
}
