import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Fact = { itemId: string; name: string; exportPrice: number; title: string | null; revision: number | null;
    outcome: string; marketPrice: number | null; priceRevision?: number; bundle: { name: string; price: number; revision?: number; status?: string } | null };
export type SyandanaMarketResearch = { schemaVersion: number; entries: Fact[] };
type CatalogRecord = { displayName?: string | null };
type ExportRecord = { platinumCost?: number; excludeFromMarket?: boolean };

const wiki = (revision: number, field: string): SourceEvidence => ({
    source: "warframe-wiki", dataset: "Warframe Wiki: Syandana Market",
    sourceUrl: "https://wiki.warframe.com/w/index.php?oldid=" + revision,
    recordKey: "revision:" + revision, field, confidence: "verified",
});
const routeId = (id: string, bundle?: string) => "route:syandana-market/" +
    createHash("sha256").update(id + "|" + (bundle ?? "individual")).digest("hex").slice(0, 24);

/** Add only exact-ID, revision-pinned offers. Bundle costs are undiscounted list prices. */
export function buildSyandanaMarketRoutes(existing: readonly AcquisitionRoute[], catalog: Readonly<Record<string, CatalogRecord>>,
    exports: Record<string, ExportRecord>, research: SyandanaMarketResearch): AcquisitionRoute[] {
    if (research.schemaVersion !== 1 || research.entries.length !== 60
        || new Set(research.entries.map(f => f.itemId)).size !== 60) throw new Error("Syandana research changed.");
    const occupied = new Set(existing.map(r => r.rewardItemId));
    const result: AcquisitionRoute[] = [];
    for (const f of research.entries) {
        const record = exports[f.itemId.slice("items:".length)];
        if (!f.itemId.startsWith("items:/Lotus/") || catalog[f.itemId]?.displayName !== f.name
            || record?.platinumCost !== f.exportPrice || record.excludeFromMarket || occupied.has(f.itemId))
            throw new Error("Review Syandana identity or existing acquisition: " + f.itemId);
        if (f.outcome !== "direct-market-confirmed") continue;
        if (!f.revision || f.title !== f.name || f.marketPrice !== f.exportPrice || !f.marketPrice)
            throw new Error("Invalid Syandana Market evidence: " + f.itemId);
        const evidence = wiki(f.revision, f.priceRevision ? "Individual Market availability; listed price superseded" : "Individual Market price and availability");
        const base = {
            rewardItemId: f.itemId,
            rewardAlias: { value: f.name, scope: "exact-source" as const, sourceDataset: evidence.dataset,
                rationale: "The exact catalog cosmetic matches the named Wiki acquisition page.", evidence },
            sourceId: "data:market/platinum", sourceKind: "market" as const, context: {},
            quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "known" as const,
            costs: [{ currencyId: "currency:platinum", amount: f.marketPrice }],
            prerequisitesDisposition: "known" as const, prerequisites: [], availability: "available" as const,
            evidence: [evidence, ...(f.priceRevision ? [wiki(f.priceRevision, "Collection component list confirms current individual price")] : []), { source: "public-export" as const, dataset: "Public Export Plus: ExportCustoms",
                recordPath: f.itemId.slice("items:".length), field: "platinumCost", confidence: "verified" as const,
                sourceUrl: "https://github.com/calamity-inc/warframe-public-export-plus" }],
        };
        result.push(AcquisitionRouteSchema.parse({ ...base, id: routeId(f.itemId) }));
        if (f.bundle?.status === "confirmed") {
            if (!f.bundle.revision || !f.bundle.price) throw new Error("Invalid bundle evidence: " + f.itemId);
            result.push(AcquisitionRouteSchema.parse({ ...base, id: routeId(f.itemId, f.bundle.name),
                context: { variant: f.bundle.name + " (full bundle price; owned items may reduce cost)" },
                costsDisposition: "partially-known", costs: [{ currencyId: "currency:platinum", amount: f.bundle.price }],
                evidence: [...base.evidence, wiki(f.bundle.revision, "Bundle membership and full Market price")] }));
        }
    }
    return result;
}

export function buildSyandanaMarketReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const r of routes.filter(r => r.id.startsWith("route:syandana-market/"))) {
        const key = r.rewardItemId + "|" + r.sourceId;
        groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const standalone = new Set(["Centuria Syandana", "Hecate Syandana", "Imperator Syandana"]);
    return [...groups].sort(([a],[b]) => a.localeCompare(b)).map(([key, group]) => {
        group.sort((a,b) => a.id.localeCompare(b.id));
        return { key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId, routeIds: group.map(r => r.id),
            fingerprint: researchFingerprint(group), scope: "syandana-market",
            status: group.length === 1 && standalone.has(group[0]!.rewardAlias.value) ? "verified" : "in progress",
            nextAction: group.length === 1 && standalone.has(group[0]!.rewardAlias.value)
                ? "Recheck the pinned acquisition page and alternative-source search when the catalog changes."
                : "Verify remaining alternative methods and any bundle restrictions." };
    });
}
