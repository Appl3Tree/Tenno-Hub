import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Entry = { itemId: string; name: string; revision: number; consolePlatinum: number; componentPrice?: number | null;
    bundle: { name: string; price: number; revision: number; listingConfirmed: boolean } | null };
export type TennoGenSyandanaResearch = { schemaVersion: number; officialGuide: string; entries: Entry[] };
type Catalog = Readonly<Record<string, { displayName?: string | null }>>;
type Exports = Record<string, { platinumCost?: number }>;

const id = (item: string, offer: string, prefix: string) => prefix +
    createHash("sha256").update(item + "|" + offer).digest("hex").slice(0, 24);
const wiki = (revision: number, field: string): SourceEvidence => ({ source: "warframe-wiki",
    dataset: "Warframe Wiki: TennoGen Syandana", sourceUrl: "https://wiki.warframe.com/w/index.php?oldid=" + revision,
    recordKey: "revision:" + revision, field, confidence: "verified" });

/** Preserve platform-specific purchases without treating them as globally accessible. */
export function buildTennoGenSyandanaRoutes(existing: readonly AcquisitionRoute[], catalog: Catalog, exports: Exports,
    research: TennoGenSyandanaResearch, batch = { count: 29, prefix: "route:syandana-tennogen/" }): AcquisitionRoute[] {
    if (research.schemaVersion !== 1 || research.entries.length !== batch.count || new Set(research.entries.map(e => e.itemId)).size !== batch.count
        || research.officialGuide !== "https://www.warframe.com/en/news/tennogen-101") throw new Error("Review TennoGen research.");
    const occupied = new Set(existing.map(r => r.rewardItemId));
    const result: AcquisitionRoute[] = [];
    for (const e of research.entries) {
        if (!e.itemId.startsWith("items:/Lotus/") || occupied.has(e.itemId) || catalog[e.itemId]?.displayName !== e.name
            || exports[e.itemId.slice(6)]?.platinumCost !== e.consolePlatinum || !e.revision || !e.consolePlatinum
            || (e.bundle && (!e.bundle.listingConfirmed || !e.bundle.revision || e.componentPrice !== e.consolePlatinum)))
            throw new Error("Review TennoGen identity or price: " + e.itemId);
        const evidence = wiki(e.revision, "TennoGen platform availability");
        const official: SourceEvidence = { source: "official", dataset: "Warframe: TennoGen 101",
            sourceUrl: research.officialGuide, field: "PC Steam and non-PC Platinum purchases", confidence: "verified" };
        const base = { rewardItemId: e.itemId, rewardAlias: { value: e.name, scope: "exact-source" as const,
            sourceDataset: evidence.dataset, rationale: "Exact cosmetic named by the Wiki acquisition page.", evidence },
            sourceKind: "market" as const, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], prerequisitesDisposition: "known" as const,
            availability: "available" as const, evidence: [evidence, official, {
                source: "official" as const, dataset: "Warframe: Cross Platform Progression",
                sourceUrl: "https://www.warframe.com/en/crossprogression", field: "Licensed non-PC TennoGen access", confidence: "verified" as const,
            }] };
        result.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "steam", batch.prefix), sourceId: "data:market/tennogen-steam",
            context: { variant: "PC · Steam real-money purchase; regional price varies" },
            costsDisposition: "unknown", costs: [], prerequisites: [{ kind: "other", id: "platform/pc" },
                { kind: "other", id: "account/steam-linked" }] }));
        const console = { ...base, sourceId: "data:market/tennogen-non-pc",
            context: { variant: "Licensed non-PC platforms" }, costsDisposition: "known" as const,
            costs: [{ currencyId: "currency:platinum", amount: e.consolePlatinum }],
            prerequisites: [{ kind: "other" as const, id: "platform/licensed-non-pc" }] };
        result.push(AcquisitionRouteSchema.parse({ ...console, id: id(e.itemId, "non-pc", batch.prefix) }));
        if (e.bundle) result.push(AcquisitionRouteSchema.parse({ ...console, id: id(e.itemId, e.bundle.name, batch.prefix),
            context: { variant: "Licensed non-PC · " + e.bundle.name + " (full bundle price)" },
            costsDisposition: "partially-known", costs: [{ currencyId: "currency:platinum", amount: e.bundle.price }],
            evidence: [...base.evidence, wiki(e.bundle.revision, "TennoGen bundle membership and full price")] }));
    }
    return result;
}

export function buildTennoGenSyandanaReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const r of routes.filter(r => r.id.startsWith("route:syandana-tennogen/") || r.id.startsWith("route:syandana-tennogen-expanded/"))) {
        const key = r.rewardItemId + "|" + r.sourceId;
        groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    return [...groups].sort(([a],[b]) => a.localeCompare(b)).map(([key, group]) => {
        group.sort((a,b) => a.id.localeCompare(b.id));
        return { key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId, routeIds: group.map(r => r.id),
            fingerprint: researchFingerprint(group), scope: "tennogen-syandana-platform", status: "in progress",
            nextAction: "Confirm platform licensing and any additional acquisition methods." };
    });
}
