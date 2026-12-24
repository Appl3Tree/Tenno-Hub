import { createHash } from "node:crypto";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute, type SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Entry = { itemId: string; name: string; wikiRevision: number; nightwaveRankRevision?: number; nightwaveOfferRevision?: number;
    nightwaveCred?: number; naberusRevision?: number; motherTokens?: number; credits?: number; ducats?: number };
export type SeasonalVendorCosmetics = { schemaVersion: number; observedAt: string; officialUpdate: string; entries: Entry[] };
const wiki = (revision: number, field: string, dataset = "Warframe Wiki: Seasonal vendor cosmetics"): SourceEvidence => ({
    source: "warframe-wiki", dataset, sourceUrl: "https://wiki.warframe.com/w/index.php?oldid=" + revision,
    recordKey: "revision:" + revision, field, confidence: "verified" });
const id = (item: string, offer: string) => "route:seasonal-vendor-cosmetic/" + createHash("sha256").update(item + "|" + offer).digest("hex").slice(0, 24);
const token = "items:/Lotus/Types/Items/Deimos/EntratiFragmentUncommonB";
const ducats = "items:/Lotus/Types/Items/MiscItems/PrimeBucks";

export function buildSeasonalVendorCosmetics(existing: readonly AcquisitionRoute[],
    catalog: Readonly<Record<string, { displayName?: string | null }>>, research: SeasonalVendorCosmetics): AcquisitionRoute[] {
    if (research.schemaVersion !== 1 || research.entries.length !== 2) throw new Error("Review seasonal vendor cosmetics.");
    const occupied = new Set(existing.map(r => r.rewardItemId)), result: AcquisitionRoute[] = [];
    for (const e of research.entries) {
        if (occupied.has(e.itemId) || catalog[e.itemId]?.displayName !== e.name || !e.wikiRevision)
            throw new Error("Review seasonal vendor identity: " + e.itemId);
        const evidence = wiki(e.wikiRevision, "Exact cosmetic acquisition");
        const base = { rewardItemId: e.itemId, rewardAlias: { value: e.name, scope: "exact-source" as const,
            sourceDataset: evidence.dataset, rationale: "Exact cosmetic named in the pinned acquisition section.", evidence },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], availability: "available" as const, evidence: [evidence] };
        if (e.nightwaveRankRevision && e.nightwaveOfferRevision && e.naberusRevision && e.motherTokens) {
            const official: SourceEvidence = { source: "official", dataset: "Warframe Update 44: Iceblade of Narin",
                sourceUrl: research.officialUpdate, field: "Nightwave Offerings and Naberus additions", confidence: "verified" };
            result.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "rank"), sourceId: "data:nightwave/rank-reward",
                sourceKind: "nightwave", context: { variant: "Nora’s Mix: Dreams of the Dead", stageLabel: "Rank 30", isEvent: true },
                costsDisposition: "none", costs: [], prerequisitesDisposition: "known",
                prerequisites: [{ kind: "other", id: "nightwave/dreams-of-the-dead/rank-30" }], availability: "retired",
                evidence: [evidence, wiki(e.nightwaveRankRevision, "Rank 30 historical reward")] }));
            result.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "cred"), sourceId: "data:nightwave/cred-offerings",
                sourceKind: "nightwave", context: { rotation: "Nightwave Cred Offerings", availabilityWindow: "Weekly store rotation" },
                costsDisposition: e.nightwaveCred ? "known" : "unknown",
                costs: e.nightwaveCred ? [{ currencyId: "currency:nightwave-cred", amount: e.nightwaveCred }] : [],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.ACTIVITY_NIGHTWAVE }],
                evidence: [evidence, wiki(e.nightwaveOfferRevision, "Weekly Cred offering", "Warframe Wiki: Nightwave Offerings"), official] }));
            result.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "naberus"), sourceId: "data:vendor/deimos/daughter",
                sourceKind: "vendor", context: { isEvent: true, availabilityWindow: "Nights of Naberus", locationLabel: "Daughter, Necralisk" },
                costsDisposition: "known", costs: [{ currencyId: token, amount: e.motherTokens }],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.HUB_NECRALISK }],
                evidence: [evidence, wiki(e.naberusRevision, "Daughter offering and Mother Token price"), official] }));
        } else if (e.credits && e.ducats) {
            result.push(AcquisitionRouteSchema.parse({ ...base, id: id(e.itemId, "baro"), sourceId: "data:baro/void-trader",
                sourceKind: "vendor", context: { availabilityWindow: "When stocked by Baro Ki’Teer" },
                costsDisposition: "known", costs: [{ currencyId: "currency:credits", amount: e.credits }, { currencyId: ducats, amount: e.ducats }],
                prerequisitesDisposition: "known", prerequisites: [{ kind: "other", id: PR.HUB_RELAY }] }));
        } else throw new Error("Incomplete seasonal vendor evidence: " + e.itemId);
    }
    return result;
}

export function buildSeasonalVendorCosmeticReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.id.startsWith("route:seasonal-vendor-cosmetic/")).map(r => ({
        key: r.rewardItemId + "|" + r.sourceId, itemId: r.rewardItemId, sourceId: r.sourceId, routeIds: [r.id],
        fingerprint: researchFingerprint([r]), scope: "seasonal-vendor-cosmetic", status: "in progress",
        nextAction: "Verify other acquisition alternatives and live availability." }));
}
