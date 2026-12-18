import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";
import standalone from "../data/acquisition-overhaul/standalone-syandana-certifications.v1.json";

type Entry = { itemId: string; name: string; revision: number | null; exportPrice: number; wikiPrice: number | null;
    outcome: string; bundle: { name: string; price: number | null; revision?: number; confirmed?: boolean; source?: string } | null };
export type ExpandedSyandanaResearch = { schemaVersion: number; entries: Entry[]; officialSource?: string; seasonalWindow?: string };
const id = (item: string, offer: string, prefix: string) => prefix + createHash("sha256").update(item + "|" + offer).digest("hex").slice(0, 24);
const wiki = (revision: number, field: string): SourceEvidence => ({ source: "warframe-wiki",
    dataset: "Warframe Wiki: Expanded Syandana Market", sourceUrl: "https://wiki.warframe.com/w/index.php?oldid=" + revision,
    recordKey: "revision:" + revision, field, confidence: "verified" });

export function buildExpandedSyandanaRoutes(existing: readonly AcquisitionRoute[], catalog: Readonly<Record<string, { displayName?: string | null }>>,
    exports: Record<string, { platinumCost?: number; excludeFromMarket?: boolean }>, research: ExpandedSyandanaResearch,
    batch: { count: number; prefix: string; allowExcluded?: boolean } = { count: 81, prefix: "route:syandana-expanded/" }): AcquisitionRoute[] {
    if (research.schemaVersion !== 1 || research.entries.length !== batch.count
        || new Set(research.entries.map(e => e.itemId)).size !== batch.count) throw new Error("Review expanded Syandana research.");
    const occupied = new Set(existing.map(r => r.rewardItemId));
    const routes: AcquisitionRoute[] = [];
    for (const e of research.entries) {
        const record = exports[e.itemId.slice(6)];
        if (!e.itemId.startsWith("items:/Lotus/") || occupied.has(e.itemId) || catalog[e.itemId]?.displayName !== e.name
            || record?.platinumCost !== e.exportPrice || (record.excludeFromMarket && !(batch.allowExcluded && research.seasonalWindow))) throw new Error("Review expanded cosmetic: " + e.itemId);
        if (e.outcome !== "direct-confirmed") continue;
        if (!e.revision || e.wikiPrice !== e.exportPrice) throw new Error("Conflicting cosmetic price: " + e.itemId);
        const evidence = wiki(e.revision, "Individual Market price and availability");
        const base = { rewardItemId: e.itemId, rewardAlias: { value: e.name, scope: "exact-source" as const,
            sourceDataset: evidence.dataset, rationale: "Exact cosmetic named in the pinned acquisition section.", evidence },
            sourceId: "data:market/platinum", sourceKind: "market" as const, context: research.seasonalWindow ? { isEvent: true, availabilityWindow: research.seasonalWindow } : {}, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "known" as const,
            costs: [{ currencyId: "currency:platinum", amount: e.wikiPrice }],
            prerequisitesDisposition: "known" as const, prerequisites: [], availability: "available" as const,
            evidence: [evidence, ...(research.officialSource ? [{ source: "official" as const, dataset: "Warframe Update 34: Abyss of Dagath",
                sourceUrl: research.officialSource, field: "Permanent individual Market and collection availability", confidence: "verified" as const }] : [])] };
        routes.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "individual", batch.prefix) }));
        if (e.bundle?.confirmed) {
            if (!e.bundle.price || !e.bundle.revision) throw new Error("Incomplete bundle evidence: " + e.itemId);
            routes.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, e.bundle.name, batch.prefix),
                context: { ...base.context, variant: e.bundle.name + " (full bundle price)" }, costsDisposition: "partially-known",
                costs: [{ currencyId: "currency:platinum", amount: e.bundle.price }],
                evidence: [...base.evidence, wiki(e.bundle.revision, "Bundle membership and full price")] }));
        }
    }
    return routes;
}

export function buildExpandedSyandanaReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const r of routes.filter(r => r.id.startsWith("route:syandana-expanded/") || r.id.startsWith("route:syandana-suparna/") || r.id.startsWith("route:day-of-dead-market/") || r.id.startsWith("route:solstice-market/"))) {
        const key = r.rewardItemId + "|" + r.sourceId;
        groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    return [...groups].sort(([a],[b]) => a.localeCompare(b)).map(([key, group]) => {
        group.sort((a,b) => a.id.localeCompare(b.id));
        const certified = group.length === 1 && standalone.entries.some(e => e.itemId === group[0]!.rewardItemId
            && e.price === group[0]!.costs[0]?.amount && group[0]!.evidence.some(x => x.recordKey === "revision:" + e.revision));
        return { key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId, routeIds: group.map(r => r.id),
            fingerprint: researchFingerprint(group), scope: "expanded-syandana-market", status: certified ? "verified" : "in progress",
            nextAction: certified ? "Recheck the pinned acquisition page and alternative-source search when the catalog changes."
                : "Verify alternative methods and platform or seasonal restrictions." };
    });
}
