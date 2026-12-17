import { FACTION_SIGIL_RANKS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Offer = { _id: string; item: string; place: string; standing: number; chance: number };
type Item = { uniqueName: string; name: string; drops?: Array<{ location: string; type: string; chance: number }> };
type OfferData = { syndicates: Record<string, Offer[]> };
const field = "Faction Sigil purchase rank and Standing";
const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();

function buildIndex(items: readonly Item[]) {
    const index = new Map<string, Item[]>();
    for (const item of items) if (item.uniqueName?.startsWith("/Lotus/Upgrades/Skins/Sigils/SyndicateSigil")) {
        const rows = index.get(item.uniqueName) ?? [];
        rows.push(item); index.set(item.uniqueName, rows);
    }
    return index;
}

function match(route: AcquisitionRoute, data: OfferData, index: ReturnType<typeof buildIndex>) {
    // Initial A Sigils may also be granted when joining. Review those separately.
    const path = route.rewardItemId.slice(6);
    if (route.sourceKind !== "vendor" || !/^items:\/Lotus\/Upgrades\/Skins\/Sigils\/SyndicateSigil[A-Za-z]+[B-K]$/.test(route.rewardItemId)
        || route.inputs.length) return null;
    const faction = FACTION_SIGIL_RANKS.find(f => route.sourceId === "data:vendor/syndicate/" + f.slug
        && route.context.tableId === "syndicates/" + f.name + "/" + f.name + ", " + f.title);
    const items = index.get(path) ?? [], item = items.length === 1 ? items[0] : undefined;
    if (!faction || !item || normalize(item.name) !== normalize(route.rewardAlias.value)) return null;
    const offers = (data.syndicates[faction.name] ?? []).filter(o => normalize(o.item) === normalize(item.name)
        && o.place === faction.name + ", " + faction.title && o.chance === 100 && Number.isInteger(o.standing) && o.standing > 0);
    const offer = offers.length === 1 ? offers[0] : undefined;
    if (!offer || !item.drops?.some(d => d.location === offer.place && normalize(d.type) === normalize(offer.item) && d.chance === 100)) return null;
    if (route.costs.length && (route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:standing/" + faction.slug
        || route.costs[0]?.amount !== offer.standing)) return null;
    return { faction, offer, path };
}

/** Match each Sigil's exact catalog identity, faction rank and Standing offer. */
export function reconcileFactionSigils(routes: readonly AcquisitionRoute[], data: OfferData, items: readonly Item[],
    protectedItems: ReadonlySet<string>, dropCommit: string, itemCommit: string) {
    const index = buildIndex(items), counts = new Map<string, number>();
    for (const r of routes) if (match(r, data, index)) {
        const key = r.rewardItemId + "|" + r.sourceId;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return routes.map(route => {
        const found = match(route, data, index);
        if (!found || protectedItems.has(route.rewardItemId) || counts.get(route.rewardItemId + "|" + route.sourceId) !== 1) return route;
        const page = found.faction.name.replace(/ /g, "_");
        const evidence: SourceEvidence[] = [
            { source: "wfcd", dataset: "WFCD: faction Sigil offerings", recordKey: found.offer._id, field: "Offer and Standing",
                sourceUrl: `https://github.com/WFCD/warframe-drop-data/blob/${dropCommit}/data/syndicates.json`, confidence: "verified" },
            { source: "wfcd", dataset: "WFCD: faction Sigil identities", recordPath: found.path, field: "Identity and vendor",
                sourceUrl: `https://github.com/WFCD/warframe-items/blob/${itemCommit}/data/json/All.json`, confidence: "verified" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: Syndicate", field,
                sourceUrl: "https://wiki.warframe.com/w/" + page, confidence: "verified" },
        ];
        return { ...route, quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "known" as const,
            costs: [{ currencyId: "currency:standing/" + found.faction.slug, amount: found.offer.standing }],
            prerequisitesDisposition: "known" as const, prerequisites: [{ kind: "syndicate-rank" as const, id: found.faction.rankId }],
            availability: "available" as const, evidence: [...route.evidence.filter(e => !["WFCD: faction Sigil offerings",
                "WFCD: faction Sigil identities"].includes(e.dataset) && e.field !== field), ...evidence] };
    });
}

export function buildFactionSigilReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.source === "warframe-wiki" && e.field === field))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|faction-sigil-offer", routeIds: [r.id],
            itemId: r.rewardItemId, sourceId: r.sourceId, fingerprint: researchFingerprint([r]),
            scope: "faction-sigil-offer", status: "in progress", nextAction: "Verify other acquisition methods and item-level completeness.",
        }));
}

export function auditFactionSigils(routes: readonly AcquisitionRoute[], data: OfferData, items: readonly Item[], dropCommit: string, itemCommit: string) {
    const marked = routes.filter(r => r.evidence.some(e => e.source === "warframe-wiki" && e.field === field));
    if (!marked.length) throw new Error("Faction Sigil review is empty.");
    const rebuilt = reconcileFactionSigils(marked, data, items, new Set(), dropCommit, itemCommit);
    for (const [i, route] of marked.entries()) if (researchFingerprint(route) !== researchFingerprint(rebuilt[i]))
        throw new Error("Invalid faction Sigil offer: " + route.id);
}
