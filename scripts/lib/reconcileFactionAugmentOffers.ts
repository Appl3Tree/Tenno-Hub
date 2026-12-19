import { FACTION_AUGMENT_RANKS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Offer = { _id: string; item: string; place: string; standing: number; chance: number };
type Mod = { uniqueName: string; name: string };
type OfferData = { syndicates: Record<string, Offer[]> };
const field = "Warframe augment purchase rank and Standing";
// WFCD occasionally stamps a Warframe augment with the paired syndicate's
// rank-5 title (e.g. "New Loka, Exalted" on Spellbound Harvest, or
// "Red Veil, General" on Atlas/Ember/Garuda/Grendel Red Veil augments).
const rankCorrection = {
    itemId: "mods:/Lotus/Powersuits/Fairy/FairyDustAugmentCard",
    sourceId: "data:vendor/syndicate/new-loka",
    item: "Spellbound Harvest (Titania)",
    originalPlace: "New Loka, Exalted",
    sourceUrl: "https://wiki.warframe.com/w/Spellbound_Harvest",
};
const RED_VEIL_GENERAL_FRAMES = new Set(["Atlas", "Ember", "Garuda", "Grendel"]);
const RED_VEIL_RANK_CORRECTION_URL = "https://wiki.warframe.com/w/Red_Veil";
const isRedVeilGeneralTypo = (slug: string, item: string, place: string) => {
    if (slug !== "red-veil" || place !== "Red Veil, General") return false;
    const matchFrame = item.match(/\(([^()]+)\)$/);
    return Boolean(matchFrame && RED_VEIL_GENERAL_FRAMES.has(matchFrame[1]!));
};
const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();

function buildIndex(data: OfferData, mods: readonly Mod[]) {
    const byName = new Map<string, number>(), byPath = new Map<string, Mod>();
    for (const mod of mods) {
        const name = normalize(mod.name ?? "");
        byName.set(name, (byName.get(name) ?? 0) + 1);
        byPath.set(mod.uniqueName, mod);
    }
    const offers = new Map<string, Offer[]>();
    for (const faction of FACTION_AUGMENT_RANKS) {
        for (const offer of data.syndicates[faction.name] ?? []) {
            const corrected =
                (faction.slug === "new-loka" && offer.item === rankCorrection.item && offer.place === rankCorrection.originalPlace) ||
                isRedVeilGeneralTypo(faction.slug, offer.item, offer.place);
            if ((!corrected && offer.place !== `${faction.name}, ${faction.title}`) || offer.standing !== 25000 || offer.chance !== 100) continue;
            const key = faction.slug + "|" + offer.item;
            offers.set(key, [...offers.get(key) ?? [], offer]);
        }
    }
    return { byName, byPath, offers };
}

function match(route: AcquisitionRoute, index: ReturnType<typeof buildIndex>) {
    const faction = FACTION_AUGMENT_RANKS.find(f => route.sourceId === "data:vendor/syndicate/" + f.slug);
    if (!faction || route.sourceKind !== "vendor" || !route.rewardItemId.startsWith("mods:/Lotus/Powersuits/")
        || route.inputs.length || route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:standing/" + faction.slug
        || route.costs[0]?.amount !== 25000) return null;
    const label = route.rewardAlias.value.match(/^(.+) \(([^()]+)\)$/);
    const mod = index.byPath.get(route.rewardItemId.slice("mods:".length));
    if (!label || !mod || normalize(mod.name) !== normalize(label[1]!) || index.byName.get(normalize(mod.name)) !== 1
        || normalize(route.context.variant ?? "") !== normalize(label[2]!)) return null;
    const matches = index.offers.get(faction.slug + "|" + route.rewardAlias.value) ?? [];
    const offer = matches.length === 1 ? matches[0] : undefined;
    if (!offer) return null;
    const newLokaCorrection = route.rewardItemId === rankCorrection.itemId && route.sourceId === rankCorrection.sourceId
        && offer.item === rankCorrection.item && offer.place === rankCorrection.originalPlace;
    const redVeilCorrection = isRedVeilGeneralTypo(faction.slug, offer.item, offer.place);
    const correction = newLokaCorrection || redVeilCorrection;
    const canonicalPlace = `${faction.name}, ${faction.title}`;
    if (route.context.tableId !== `syndicates/${faction.name}/${offer.place}/${label[2]}`
        && !(correction && route.context.tableId === `syndicates/${faction.name}/${canonicalPlace}/${label[2]}`)) return null;
    return { faction, offer, correction, newLokaCorrection, redVeilCorrection, canonicalPlace, frame: label[2]! };
}

/** Resolve only uniquely named Warframe augments at the documented final faction rank. */
export function reconcileFactionAugmentOffers(routes: readonly AcquisitionRoute[], data: OfferData, mods: readonly Mod[],
    protectedItems: ReadonlySet<string>, dropCommit: string, modCommit: string) {
    const index = buildIndex(data, mods);
    const counts = new Map<string, number>();
    for (const r of routes) if (match(r, index)) {
        const key = r.rewardItemId + "|" + r.sourceId;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return routes.map(route => {
        const found = match(route, index);
        if (!found || protectedItems.has(route.rewardItemId) || counts.get(route.rewardItemId + "|" + route.sourceId) !== 1) return route;
        const evidence: SourceEvidence[] = [
            { source: "wfcd", dataset: "WFCD: Syndicate offerings", recordKey: found.offer._id,
                field: "Offer, rank and Standing", sourceUrl: `https://github.com/WFCD/warframe-drop-data/blob/${dropCommit}/data/syndicates.json`, confidence: "verified" },
            { source: "wfcd", dataset: "WFCD: Warframe augment identity", recordPath: route.rewardItemId.slice("mods:".length),
                field: "Unique name and path", sourceUrl: `https://github.com/WFCD/warframe-items/blob/${modCommit}/data/json/Mods.json`, confidence: "verified" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: Warframe Augment Mods", field,
                sourceUrl: "https://wiki.warframe.com/w/Warframe_Augment_Mods", confidence: "verified" },
        ];
        if (found.newLokaCorrection) evidence.push({ source: "warframe-wiki", dataset: "Warframe Wiki: Spellbound Harvest",
            field: "New Loka rank title correction", sourceUrl: rankCorrection.sourceUrl, confidence: "verified" });
        if (found.redVeilCorrection) evidence.push({ source: "warframe-wiki", dataset: "Warframe Wiki: Red Veil",
            field: "Red Veil rank title correction", sourceUrl: RED_VEIL_RANK_CORRECTION_URL, confidence: "verified" });
        const context = found.correction ? { ...route.context,
            tableId: `syndicates/${found.faction.name}/${found.canonicalPlace}/${found.frame}` } : route.context;
        return { ...route, context, quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "known" as const,
            prerequisitesDisposition: "known" as const, prerequisites: [{ kind: "syndicate-rank" as const, id: found.faction.rankId }],
            availability: "available" as const, evidence: [...route.evidence.filter(e => e.dataset !== "WFCD: Syndicate offerings"
                && e.dataset !== "WFCD: Warframe augment identity" && e.field !== field
                && e.field !== "New Loka rank title correction"
                && e.field !== "Red Veil rank title correction"), ...evidence] };
    });
}

export function buildFactionAugmentReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => !r.id.startsWith("route:normal-circuit-augment-vendor/") && r.evidence.some(e => e.source === "warframe-wiki" && e.field === field))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|faction-augment-offer",
            routeId: r.id, routeIds: [r.id], itemId: r.rewardItemId, sourceId: r.sourceId,
            fingerprint: researchFingerprint([r]), scope: "faction-warframe-augment-offer", status: "in progress",
            nextAction: "Verify other acquisition methods and item-level completeness.",
            ...(r.rewardItemId === rankCorrection.itemId && r.sourceId === rankCorrection.sourceId ? {
                conflict: { original: rankCorrection.originalPlace, corrected: "New Loka, Flawless",
                    evidence: rankCorrection.sourceUrl, reason: "The item page identifies New Loka rank 5 as Flawless." },
            } : {}),
        }));
}

export function auditFactionAugmentOffers(routes: readonly AcquisitionRoute[], data: OfferData, mods: readonly Mod[],
    dropCommit: string, modCommit: string) {
    const index = buildIndex(data, mods);
    const marked = routes.filter(r => !r.id.startsWith("route:normal-circuit-augment-vendor/") && r.evidence.some(e => e.source === "warframe-wiki" && e.field === field));
    if (!marked.length) throw new Error("Faction augment review is empty.");
    const rebuilt = reconcileFactionAugmentOffers(marked, data, mods, new Set(), dropCommit, modCommit);
    for (const [i, route] of marked.entries()) {
        if (!match(route, index) || researchFingerprint(route) !== researchFingerprint(rebuilt[i]))
            throw new Error("Invalid faction augment offer: " + route.id);
    }
}
