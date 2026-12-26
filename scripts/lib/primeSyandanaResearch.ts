import { createHash } from "node:crypto";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { PR } from "../../src/domain/ids/prereqIds";
import { researchFingerprint } from "./researchFingerprint";

type Entry = { itemId: string; name: string; revision: number; regalAya: number; access: string | null;
    prime: string | null; outcome: "current-access" | "prime-legends" | "evergreen-varzia" | "rotating-varzia" };
export type PrimeSyandanaResearch = { schemaVersion: number; observedAt: string; officialLegends: string;
    officialCurrentAccess: string; varziaRevision: number; entries: Entry[] };

const id = (item: string, offer: string) => "route:prime-syandana/" +
    createHash("sha256").update(item + "|" + offer).digest("hex").slice(0, 24);
const wiki = (revision: number, field: string): SourceEvidence => ({ source: "warframe-wiki",
    dataset: "Warframe Wiki: Prime Syandana acquisition", sourceUrl: "https://wiki.warframe.com/w/index.php?oldid=" + revision,
    recordKey: "revision:" + revision, field, confidence: "verified" });

export function buildPrimeSyandanaRoutes(existing: readonly AcquisitionRoute[],
    catalog: Readonly<Record<string, { displayName?: string | null }>>, research: PrimeSyandanaResearch): AcquisitionRoute[] {
    if (research.schemaVersion !== 1 || research.entries.length !== 42 || new Set(research.entries.map(e => e.itemId)).size !== 42
        || research.entries.filter(e => e.outcome === "prime-legends").length !== 4
        || research.entries.filter(e => e.outcome === "evergreen-varzia").length !== 3
        || research.entries.filter(e => e.outcome === "current-access").length !== 1)
        throw new Error("Review Prime Syandana research.");
    const occupied = new Set(existing.map(r => r.rewardItemId));
    const result: AcquisitionRoute[] = [];
    for (const e of research.entries) {
        if (occupied.has(e.itemId) || catalog[e.itemId]?.displayName !== e.name || !e.revision || e.regalAya !== 2
            || (e.outcome !== "evergreen-varzia" && (!e.access || !e.prime)))
            throw new Error("Review Prime Syandana identity: " + e.itemId);
        const evidence = wiki(e.revision, "Exact Syandana acquisition and Regal Aya price");
        const base = { rewardItemId: e.itemId, rewardAlias: { value: e.name, scope: "exact-source" as const,
            sourceDataset: evidence.dataset, rationale: "Exact cosmetic named in the pinned acquisition section.", evidence },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], availability: "available" as const, evidence: [evidence] };
        if (e.outcome !== "current-access") {
            const evergreen = e.outcome !== "rotating-varzia";
            const official: SourceEvidence = e.outcome === "prime-legends"
                ? { source: "official", dataset: "Warframe Update 45: Prime Legends", sourceUrl: research.officialLegends,
                    field: "Prime Legends accessories available individually from Varzia", confidence: "verified" }
                : wiki(research.varziaRevision, evergreen ? "Evergreen cosmetic offering" : "Prime Resurgence vendor offerings");
            result.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "varzia"), sourceId: "data:vendor/relay/varzia",
                sourceKind: "vendor", context: { locationLabel: "Maroo’s Bazaar", variant: e.outcome === "prime-legends"
                    ? "Prime Legends" : evergreen ? "Evergreen cosmetic" : e.prime + " · Prime Resurgence rotation",
                    ...(!evergreen ? { availabilityWindow: "Only while the corresponding Prime is in rotation" } : {}) },
                costsDisposition: "known", costs: [{ currencyId: "currency:regal-aya", amount: e.regalAya }],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.HUB_RELAY }],
                evidence: [evidence, official] }));
        }
        if (e.access) {
            const current = e.outcome === "current-access";
            const official: SourceEvidence = current ? { source: "official", dataset: "Warframe: Kullervo Prime Access",
                sourceUrl: research.officialCurrentAccess, field: "Laenta included in Kullervo Prime Accessories", confidence: "verified" } : evidence;
            result.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "prime-access"), sourceId: "data:market/prime-access",
                sourceKind: "market", context: { variant: e.access + " · Accessories", isEvent: true,
                    availabilityWindow: current ? "Kullervo Prime Access, observed " + research.observedAt : "Original Prime Access ended" },
                costsDisposition: "unknown", costs: [], prerequisitesDisposition: "none", prerequisites: [],
                availability: current ? "available" : "temporarily-unavailable", evidence: current ? [evidence, official] : [evidence] }));
        }
    }
    return result;
}

export function buildPrimeSyandanaReviews(routes: readonly AcquisitionRoute[]) {
    const groups = new Map<string, AcquisitionRoute[]>();
    for (const r of routes.filter(r => r.id.startsWith("route:prime-syandana/"))) {
        const key = r.rewardItemId + "|" + r.sourceId;
        groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    return [...groups].sort(([a],[b]) => a.localeCompare(b)).map(([key, group]) => {
        group.sort((a,b) => a.id.localeCompare(b.id));
        return { key, itemId: group[0]!.rewardItemId, sourceId: group[0]!.sourceId, routeIds: group.map(r => r.id),
            fingerprint: researchFingerprint(group), scope: "prime-syandana", status: "in progress",
            nextAction: "Recheck live Prime Access and Resurgence rotation, and other acquisition alternatives." };
    });
}
