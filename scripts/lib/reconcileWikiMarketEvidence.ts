import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";

type CatalogRecord = { displayName?: string | null; isInventoryItem?: boolean; raw?: unknown };
type LotusRecord = { parent?: string; storeData?: { PremiumPrice?: number }; data?: { PremiumPrice?: number } };
export type WikiMarketFact = { routeId: string; itemId: string; currency: "Platinum" | "Credits"; price: number;
    title: string; revision?: number; field: string; sourceUrl?: string; label: string };
type Snapshot = { schemaVersion: number; marketRevision: number; facts: WikiMarketFact[]; unresolved: unknown[] };

const sentinelBases: Record<string, string> = {
    "CarrierBasePowerSuit": "CarrierPowerSuit", "WyrmBasePowerSuit": "WyrmPowerSuit",
    "RadarBasePowerSuit": "RadarPowerSuit", "DethCubeBasePowerSuit": "DethCubePowerSuit",
    "EmpyreanSentinelBasePowerSuit": "EmpyreanSentinelPowerSuit",
};

/** Base sentinel records are inherited by the named inventory sentinel. */
export function buildSentinelMarketAliases(catalog: Readonly<Record<string, CatalogRecord>>) {
    const aliases: Record<string, string> = {};
    const prefix = "items:/Lotus/Types/Sentinels/SentinelPowersuits/";
    for (const [base, child] of Object.entries(sentinelBases)) {
        const from = prefix + base, to = prefix + child;
        const target = catalog[to], lotus = (target?.raw as { rawLotus?: LotusRecord } | undefined)?.rawLotus;
        if (!target?.isInventoryItem || !catalog[from]?.displayName || catalog[from]?.displayName !== target.displayName
            || lotus?.parent !== from.slice("items:".length)) throw new Error("Sentinel base identity changed: " + from);
        aliases[from] = to;
    }
    return aliases;
}

export function reconcileWikiMarketEvidence(routes: readonly AcquisitionRoute[], catalog: Readonly<Record<string, CatalogRecord>>,
    aliases: Readonly<Record<string, string>>, bytes: Buffer) {
    const snapshot = JSON.parse(bytes.toString("utf8")) as Snapshot;
    const sha = createHash("sha256").update(bytes).digest("hex");
    if (snapshot.schemaVersion !== 1 || snapshot.facts.length !== 560 || snapshot.unresolved.length
        || new Set(snapshot.facts.map(f => f.routeId)).size !== snapshot.facts.length) throw new Error("Wiki Market snapshot changed.");
    const byId = new Map(routes.map(r => [r.id, r]));
    const facts = new Map(snapshot.facts.map(f => [f.routeId, f]));
    const removed = new Set<string>();
    for (const [from, to] of Object.entries(aliases)) {
        const original = routes.filter(r => r.rewardItemId === from);
        const target = routes.filter(r => r.rewardItemId === to && r.sourceId === "data:market/platinum");
        if (original.length !== 1 || original[0]?.sourceId !== "data:market/platinum" || target.length !== 1
            || original[0]?.costs[0]?.amount !== target[0]?.costs[0]?.amount || facts.has(original[0]!.id))
            throw new Error("Sentinel duplicate Market route changed: " + from);
        removed.add(original[0]!.id);
    }
    for (const f of snapshot.facts) {
        const r = byId.get(f.routeId);
        if (!r || r.rewardItemId !== f.itemId || r.sourceId !== "data:market/" + f.currency.toLowerCase()
            || r.costs.length !== 1 || r.costs[0]?.amount !== f.price
            || r.costs[0]?.currencyId !== "currency:" + f.currency.toLowerCase())
            throw new Error("Wiki Market fact changed: " + f.routeId);
        if (r.availability === "unknown") {
            const lotus = (catalog[r.rewardItemId]?.raw as { rawLotus?: LotusRecord } | undefined)?.rawLotus;
            if (f.currency !== "Platinum" || (lotus?.storeData?.PremiumPrice ?? lotus?.data?.PremiumPrice) !== f.price
                || !r.evidence.some(e => e.source === "overframe" && e.field === "data.PremiumPrice"))
                throw new Error("Catalog Market price changed: " + f.itemId);
        } else if (r.availability !== "available") throw new Error("Unexpected Market availability: " + f.routeId);
    }
    let enriched = 0;
    const result = routes.filter(r => !removed.has(r.id)).map(r => {
        const f = facts.get(r.id);
        if (!f) return r;
        enriched++;
        const official = f.field === "Official availability and catalog price";
        const evidence: SourceEvidence = { source: official ? "official" : "warframe-wiki",
            dataset: official ? "Warframe official: Market availability" : "Warframe Wiki: Market revision",
            field: (official ? "Market purchase availability" : f.field) + " · " + f.label,
            recordKey: official ? "market-evidence-sha256:" + sha : "revision:" + f.revision,
            sourceUrl: official ? f.sourceUrl : "https://wiki.warframe.com/w/index.php?oldid=" + f.revision,
            confidence: "verified" };
        return AcquisitionRouteSchema.parse({ ...r, quantityMin: 1, quantityMax: 1,
            chance: { kind: "known", value: 1, semantics: "guaranteed" }, availability: "available",
            evidence: [...r.evidence, evidence] });
    });
    if (enriched !== 560 || removed.size !== 5) throw new Error("Market evidence coverage changed.");
    return result;
}
