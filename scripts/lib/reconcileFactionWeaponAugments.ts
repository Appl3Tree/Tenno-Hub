import { FACTION_RANK_FOUR_OFFERS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Offer = { _id: string; item: string; place: string; standing: number; chance: number };
type Mod = { uniqueName: string; name: string };
type OfferData = { syndicates: Record<string, Offer[]> };
const field = "Faction weapon augment purchase rank and Standing";
const normalize = (s: string) => s.normalize("NFKC").trim().toLowerCase();

function buildIndex(data: OfferData, mods: readonly Mod[]) {
    const byName = new Map<string, number>(), byPath = new Map<string, Mod>(), offers = new Map<string, Offer[]>();
    for (const mod of mods) {
        const name = normalize(mod.name ?? "");
        byName.set(name, (byName.get(name) ?? 0) + 1);
        byPath.set(mod.uniqueName, mod);
    }
    for (const faction of FACTION_RANK_FOUR_OFFERS) for (const offer of data.syndicates[faction.name] ?? []) {
        if (offer.place !== faction.name + ", " + faction.title || offer.standing !== 25000 || offer.chance !== 100) continue;
        const key = faction.slug + "|" + offer.item;
        offers.set(key, [...offers.get(key) ?? [], offer]);
    }
    return { byName, byPath, offers };
}

function match(route: AcquisitionRoute, index: ReturnType<typeof buildIndex>) {
    const faction = FACTION_RANK_FOUR_OFFERS.find(f => route.sourceId === "data:vendor/syndicate/" + f.slug);
    if (!faction || route.sourceKind !== "vendor" || !route.rewardItemId.startsWith("mods:/Lotus/Upgrades/Mods/Syndicate/")
        || route.inputs.length || route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:standing/" + faction.slug
        || route.costs[0]?.amount !== 25000) return null;
    const label = route.rewardAlias.value.match(/^(.+) \(([^()]+)\)$/);
    const mod = index.byPath.get(route.rewardItemId.slice(5));
    if (!label || !mod || normalize(mod.name) !== normalize(label[1]!) || index.byName.get(normalize(mod.name)) !== 1
        || normalize(route.context.variant ?? "") !== normalize(label[2]!)) return null;
    const matches = index.offers.get(faction.slug + "|" + route.rewardAlias.value) ?? [];
    const offer = matches.length === 1 ? matches[0] : undefined;
    if (!offer || route.context.tableId !== "syndicates/" + faction.name + "/" + offer.place + "/" + label[2]) return null;
    return { faction, offer };
}

/** Reconcile only exact rank-four vendor offers with a unique syndicate mod identity. */
export function reconcileFactionWeaponAugments(routes: readonly AcquisitionRoute[], data: OfferData, mods: readonly Mod[],
    protectedItems: ReadonlySet<string>, dropCommit: string, modCommit: string) {
    const index = buildIndex(data, mods), counts = new Map<string, number>();
    for (const route of routes) if (match(route, index)) {
        const key = route.rewardItemId + "|" + route.sourceId;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return routes.map(route => {
        const found = match(route, index);
        if (!found || protectedItems.has(route.rewardItemId) || counts.get(route.rewardItemId + "|" + route.sourceId) !== 1) return route;
        const evidence: SourceEvidence[] = [
            { source: "wfcd", dataset: "WFCD: Syndicate weapon augment offerings", recordKey: found.offer._id,
                field: "Offer, rank and Standing", sourceUrl: `https://github.com/WFCD/warframe-drop-data/blob/${dropCommit}/data/syndicates.json`, confidence: "verified" },
            { source: "wfcd", dataset: "WFCD: Syndicate weapon augment identity", recordPath: route.rewardItemId.slice(5),
                field: "Unique name and path", sourceUrl: `https://github.com/WFCD/warframe-items/blob/${modCommit}/data/json/Mods.json`, confidence: "verified" },
            { source: "warframe-wiki", dataset: "Warframe Wiki: Weapon Augment Mods", field,
                sourceUrl: "https://wiki.warframe.com/w/Augment_(Weapon)", confidence: "verified" },
        ];
        return { ...route, quantityMin: 1, quantityMax: 1, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const },
            inputDisposition: "none" as const, inputs: [], costsDisposition: "known" as const, prerequisitesDisposition: "known" as const,
            prerequisites: [{ kind: "syndicate-rank" as const, id: found.faction.rankId }], availability: "available" as const,
            evidence: [...route.evidence.filter(e => !["WFCD: Syndicate weapon augment offerings", "WFCD: Syndicate weapon augment identity"].includes(e.dataset)
                && e.field !== field), ...evidence] };
    });
}

export function buildFactionWeaponAugmentReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.evidence.some(e => e.source === "warframe-wiki" && e.field === field))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|faction-weapon-augment-offer", routeIds: [r.id],
            itemId: r.rewardItemId, sourceId: r.sourceId, fingerprint: researchFingerprint([r]),
            scope: "faction-weapon-augment-offer", status: "in progress",
            nextAction: "Verify other acquisition methods and item-level completeness.",
        }));
}

export function auditFactionWeaponAugments(routes: readonly AcquisitionRoute[], data: OfferData, mods: readonly Mod[],
    dropCommit: string, modCommit: string) {
    const marked = routes.filter(r => r.evidence.some(e => e.source === "warframe-wiki" && e.field === field));
    if (!marked.length) throw new Error("Faction weapon augment review is empty.");
    const rebuilt = reconcileFactionWeaponAugments(marked, data, mods, new Set(), dropCommit, modCommit);
    for (const [i, route] of marked.entries()) {
        if (researchFingerprint(route) !== researchFingerprint(rebuilt[i]))
            throw new Error("Invalid faction weapon augment offer: " + route.id);
    }
}
