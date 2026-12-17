import { FACTION_SIGIL_RANKS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Offer = { _id: string; item: string; place: string; standing: number; chance: number };
type OfferData = { syndicates: Record<string, Offer[]> };
type Item = { uniqueName: string; name: string };
const path = "/Lotus/Types/Items/MiscItems/SchismKey";
const field = "Aya from Syndicate Relic Packs";

/** Represent Aya as a possible pack outcome without creating a fictitious inventory item. */
export function buildSyndicatePackAya(data: OfferData, items: readonly Item[], dropCommit: string, itemCommit: string): AcquisitionRoute[] {
    const identity = items.filter(i => i.uniqueName === path && i.name === "Aya");
    if (identity.length !== 1) throw new Error("Missing exact Aya identity.");
    return FACTION_SIGIL_RANKS.filter(f => f.rank === 2).map(faction => {
        const offers = (data.syndicates[faction.name] ?? []).filter(o => /^Syndicate Relic Pack \(3 [xX] Random Void Relics\)$/.test(o.item)
            && o.place === faction.name + ", " + faction.title && o.standing === 20000 && o.chance === 100);
        if (offers.length !== 1) throw new Error("Missing rank-two Relic Pack offer: " + faction.slug);
        const offer = offers[0]!;
        const sourceId = "data:vendor/syndicate/" + faction.slug;
        const evidence: SourceEvidence[] = [
            { source: "official", dataset: "Warframe Support: Prime Resurgence FAQ", field, confidence: "verified",
                sourceUrl: "https://support.warframe.com/hc/en-us/articles/4413725645453-Prime-Resurgence-FAQ" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: Syndicate", field: "Rank-two Relic Pack cost and slots",
                sourceUrl: "https://wiki.warframe.com/w/Syndicate", confidence: "verified" },
            { source: "wfcd", dataset: "WFCD: Syndicate Relic Pack offers", recordKey: offer._id, field: "Rank and Standing",
                sourceUrl: `https://github.com/WFCD/warframe-drop-data/blob/${dropCommit}/data/syndicates.json`, confidence: "verified" },
            { source: "wfcd", dataset: "WFCD: Aya identity", recordPath: path, field: "Canonical identity",
                sourceUrl: `https://github.com/WFCD/warframe-items/blob/${itemCommit}/data/json/All.json`, confidence: "verified" },
        ];
        return { id: "route:syndicate-relic-pack-aya/" + faction.slug, rewardItemId: "items:" + path,
            rewardAlias: { value: "Aya", scope: "exact-source", sourceDataset: "Warframe Support: Prime Resurgence FAQ",
                rationale: "Official support identifies Aya as a possible Syndicate Relic Pack reward.", evidence: evidence[0]! },
            sourceId, sourceKind: "vendor", context: { tableId: "syndicates/" + faction.name + "/" + faction.name + ", " + faction.title,
                vendorId: sourceId, variant: "Syndicate Relic Pack" },
            quantityMin: null, quantityMax: null,
            chance: { kind: "unknown", reasonCode: "not-published", reason: "The reviewed sources do not publish the Aya probability per Syndicate Relic Pack." },
            inputDisposition: "none", inputs: [], costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/" + faction.slug, amount: 20000 }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "syndicate-rank", id: faction.rankId }],
            availability: "available", evidence };
    });
}

export function buildSyndicatePackAyaReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.id.startsWith("route:syndicate-relic-pack-aya/"))
        .sort((a,b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|syndicate-pack-aya", routeIds: [r.id], itemId: r.rewardItemId,
            sourceId: r.sourceId, fingerprint: researchFingerprint([r]), scope: "syndicate-pack-aya", status: "in progress",
            nextAction: "Verify individual relic pool membership and other Aya methods.",
        }));
}

export function auditSyndicatePackAya(routes: readonly AcquisitionRoute[], data: OfferData, items: readonly Item[], dropCommit: string, itemCommit: string) {
    const expected = buildSyndicatePackAya(data, items, dropCommit, itemCommit).sort((a,b) => a.id.localeCompare(b.id));
    const actual = routes.filter(r => r.id.startsWith("route:syndicate-relic-pack-aya/")).sort((a,b) => a.id.localeCompare(b.id));
    if (researchFingerprint(actual) !== researchFingerprint(expected)) throw new Error("Invalid Syndicate Relic Pack Aya routes.");
}

/** Track the unresolved per-relic pool independently of the verified Aya outcome. */
export function buildSyndicatePackPoolResearch(data: OfferData) {
    return FACTION_SIGIL_RANKS.filter(f => f.rank === 2).map(faction => {
        const offers = (data.syndicates[faction.name] ?? []).filter(o => /^Syndicate Relic Pack \(3 [xX] Random Void Relics\)$/.test(o.item)
            && o.place === faction.name + ", " + faction.title && o.standing === 20000 && o.chance === 100);
        if (offers.length !== 1) throw new Error("Missing rank-two Relic Pack offer: " + faction.slug);
        return { key: "data:vendor/syndicate/" + faction.slug + "|relic-pack-pool", sourceId: "data:vendor/syndicate/" + faction.slug,
            offerKey: offers[0]!._id, rankId: faction.rankId, standing: 20000, status: "blocked",
            known: ["Three random rewards", "Two Lith or Meso relic slots", "One Neo or Axi relic slot", "Aya can appear"],
            evidence: ["https://wiki.warframe.com/w/Syndicate", "https://support.warframe.com/hc/en-us/articles/4413725645453-Prime-Resurgence-FAQ"],
            blocker: "The reviewed sources do not establish exact per-relic pool membership or probabilities.",
            nextAction: "Find a permitted authoritative enumeration of eligible relic identities and per-slot selection rules before adding individual relic routes." };
    });
}
