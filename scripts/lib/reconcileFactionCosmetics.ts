import { FACTION_AUGMENT_RANKS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Offer = { _id: string; item: string; place: string; standing: number; chance: number };
type Item = { uniqueName: string; name: string; type?: string; drops?: Array<{ location: string; type: string; chance: number }> };
type OfferData = { syndicates: Record<string, Offer[]> };
const field = "Faction cosmetic purchase rank and Standing";
const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();

function supported(item: Item) {
    return (item.type === "Skin" && /^\/Lotus\/Upgrades\/Skins\/Scarves\/Syndicate[A-Z]+Scarf$/.test(item.uniqueName) && item.name.endsWith(" Syandana"))
        || (item.type === "Emotes" && /^\/Lotus\/Types\/Items\/Emotes\/Syndicate\/[A-Z]+(?:Combat|Engineering|Gunnery|Piloting|Survivability)Emote$/.test(item.uniqueName) && item.name.endsWith(" Emote"));
}

function indexItems(items: readonly Item[]) {
    const index = new Map<string, Item[]>();
    for (const item of items) if (item.uniqueName && item.name && supported(item)) {
        const rows = index.get(item.uniqueName) ?? [];
        rows.push(item); index.set(item.uniqueName, rows);
    }
    return index;
}

function match(route: AcquisitionRoute, data: OfferData, index: ReturnType<typeof indexItems>) {
    if (route.sourceKind !== "vendor" || !route.rewardItemId.startsWith("items:") || route.inputs.length) return null;
    const path = route.rewardItemId.slice(6);
    const faction = FACTION_AUGMENT_RANKS.find(f => route.sourceId === "data:vendor/syndicate/" + f.slug
        && route.context.tableId === "syndicates/" + f.name + "/" + f.name + ", " + f.title);
    const items = index.get(path) ?? [], item = items.length === 1 ? items[0] : undefined;
    if (!faction || !item || normalize(item.name) !== normalize(route.rewardAlias.value)) return null;
    const price = item.type === "Skin" ? 100000 : 70000;
    const offers = (data.syndicates[faction.name] ?? []).filter(o => normalize(o.item) === normalize(item.name)
        && o.place === faction.name + ", " + faction.title && o.chance === 100 && o.standing === price);
    const offer = offers.length === 1 ? offers[0] : undefined;
    if (!offer || !item.drops?.some(d => d.location === offer.place && normalize(d.type) === normalize(offer.item) && d.chance === 100)) return null;
    if (route.costs.length && (route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:standing/" + faction.slug
        || route.costs[0]?.amount !== price)) return null;
    return { faction, offer, path, item };
}

/** Reconcile rank-five syandanas and Railjack emotes with exact identities and prices. */
export function reconcileFactionCosmetics(routes: readonly AcquisitionRoute[], data: OfferData, items: readonly Item[],
    protectedItems: ReadonlySet<string>, dropCommit: string, itemCommit: string) {
    const index = indexItems(items), counts = new Map<string, number>();
    for (const r of routes) if (match(r, data, index)) {
        const key = r.rewardItemId + "|" + r.sourceId;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return routes.map(route => {
        const found = match(route, data, index);
        const mergedSyandana = route.evidence.some(e => e.field === "Syndicate Syandana rank and price");
        if (!found || (protectedItems.has(route.rewardItemId) && !mergedSyandana)
            || counts.get(route.rewardItemId + "|" + route.sourceId) !== 1) return route;
        const wiki = found.item.type === "Skin" ? "Syandana" : "Emote";
        const evidence: SourceEvidence[] = [
            { source: "wfcd", dataset: "WFCD: faction cosmetic offerings", recordKey: found.offer._id, field: "Offer and Standing",
                sourceUrl: `https://github.com/WFCD/warframe-drop-data/blob/${dropCommit}/data/syndicates.json`, confidence: "verified" },
            { source: "wfcd", dataset: "WFCD: faction cosmetic identities", recordPath: found.path, field: "Identity and vendor",
                sourceUrl: `https://github.com/WFCD/warframe-items/blob/${itemCommit}/data/json/All.json`, confidence: "verified" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: " + wiki, field,
                sourceUrl: "https://wiki.warframe.com/w/" + wiki, confidence: "verified" },
        ];
        return { ...route, quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "known" as const,
            costs: [{ currencyId: "currency:standing/" + found.faction.slug, amount: found.offer.standing }],
            prerequisitesDisposition: "known" as const, prerequisites: [{ kind: "syndicate-rank" as const, id: found.faction.rankId }],
            availability: "available" as const, evidence: [...route.evidence.filter(e => !["WFCD: faction cosmetic offerings",
                "WFCD: faction cosmetic identities"].includes(e.dataset) && e.field !== field), ...evidence] };
    });
}

export function buildFactionCosmeticReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.source === "warframe-wiki" && e.field === field))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|faction-cosmetic-offer", routeIds: [r.id],
            itemId: r.rewardItemId, sourceId: r.sourceId, fingerprint: researchFingerprint([r]),
            scope: "faction-cosmetic-offer", status: "in progress", nextAction: "Verify other acquisition methods and item-level completeness.",
        }));
}

export function auditFactionCosmetics(routes: readonly AcquisitionRoute[], data: OfferData, items: readonly Item[], dropCommit: string, itemCommit: string) {
    const marked = routes.filter(r => r.evidence.some(e => e.source === "warframe-wiki" && e.field === field));
    if (!marked.length) throw new Error("Faction cosmetic review is empty.");
    const rebuilt = reconcileFactionCosmetics(marked, data, items, new Set(), dropCommit, itemCommit);
    for (const [i, route] of marked.entries()) if (researchFingerprint(route) !== researchFingerprint(rebuilt[i]))
        throw new Error("Invalid faction cosmetic offer: " + route.id);
}
