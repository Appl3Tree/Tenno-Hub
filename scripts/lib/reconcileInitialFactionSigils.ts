import { FACTION_INITIATIONS } from "../../src/domain/catalog/syndicates/factionAugmentRanks";
import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { researchFingerprint } from "./researchFingerprint";

type Offer = { _id: string; item: string; place: string; standing: number; chance: number };
type Item = { uniqueName: string; name: string };
type OfferData = { syndicates: Record<string, Offer[]> };
const field = "Initial faction Sigil purchase and initiation";
const paths: Record<string, string> = {
    "steel-meridian": "SteelMeridian", "arbiters-of-hexis": "ArbitersOfHexis", "cephalon-suda": "CephalonSuda",
    "the-perrin-sequence": "PerrinSequence", "red-veil": "RedVeil", "new-loka": "NewLoka",
};
const sacrifices: Record<string, { resource: string; count: number }> = {
    "steel-meridian": { resource: "Salvage", count: 1000 }, "arbiters-of-hexis": { resource: "AlloyPlate", count: 500 },
    "cephalon-suda": { resource: "Circuits", count: 500 }, "the-perrin-sequence": { resource: "PolymerBundle", count: 100 },
    "red-veil": { resource: "AlloyPlate", count: 500 }, "new-loka": { resource: "Ferrite", count: 1000 },
};
const labels: Record<string, string> = {
    "steel-meridian": "Steel Meridian Sigil", "arbiters-of-hexis": "Arbiter Of Hexis Sigil",
    "cephalon-suda": "Cephalon Suda Sigil", "the-perrin-sequence": "Perrin Sequence Sigil",
    "red-veil": "Red Veil Sigil", "new-loka": "New Loka Sigil",
};

function makeRoutes(data: OfferData, items: readonly Item[], dropCommit: string, itemCommit: string): AcquisitionRoute[] {
    return FACTION_INITIATIONS.flatMap(faction => {
        const path = "/Lotus/Upgrades/Skins/Sigils/SyndicateSigil" + paths[faction.slug] + "A";
        const matches = items.filter(item => item.uniqueName === path);
        const offers = (data.syndicates[faction.name] ?? []).filter(offer => offer.item === labels[faction.slug]
            && offer.standing === 1000 && offer.chance === 100 && offer.place.startsWith(faction.name + ", "));
        if (matches.length !== 1 || offers.length !== 1) throw new Error("Missing exact initial Sigil evidence: " + faction.slug);
        const item = matches[0]!, offer = offers[0]!;
        const wiki: SourceEvidence = { source: "warframe-wiki", dataset: "Warframe Wiki: Vendors/data", field,
            sourceUrl: "https://wiki.warframe.com/w/Module:Vendors/data", confidence: "verified" };
        const evidence: SourceEvidence[] = [wiki,
            { source: "official", dataset: "Warframe Support: Syndicates", field: "First initiation grants a Sigil",
                sourceUrl: "https://support.warframe.com/hc/en-us/articles/38802406697229-Syndicates", confidence: "verified" },
            { source: "wfcd", dataset: "WFCD: initial faction Sigil offerings", recordKey: offer._id, field: "Standing and source label",
                sourceUrl: `https://github.com/WFCD/warframe-drop-data/blob/${dropCommit}/data/syndicates.json`, confidence: "verified" },
            { source: "wfcd", dataset: "WFCD: initial faction Sigil identities", recordPath: path, field: "Canonical identity",
                sourceUrl: `https://github.com/WFCD/warframe-items/blob/${itemCommit}/data/json/All.json`, confidence: "verified" }];
        const sourceId = "data:vendor/syndicate/" + faction.slug;
        const purchase: AcquisitionRoute = { id: "route:initial-faction-sigil/" + faction.slug, rewardItemId: "items:" + path,
            rewardAlias: { value: item.name, scope: "exact-source", sourceDataset: "Warframe Wiki: Vendors/data",
                rationale: "The vendor module names the initial Sigil at rank zero. The pinned catalog identifies its exact path.",
                evidence: wiki },
            sourceId, sourceKind: "vendor", context: { tableId: "syndicates/" + faction.name + "/" + faction.name + ", Initiation", vendorId: sourceId },
            quantityMin: 1, quantityMax: 1, chance: { kind: "known", value: 1, semantics: "guaranteed" },
            inputDisposition: "none", inputs: [], costsDisposition: "known",
            costs: [{ currencyId: "currency:standing/" + faction.slug, amount: 1000 }],
            prerequisitesDisposition: "known", prerequisites: [{ kind: "syndicate-rank", id: faction.initiationId }],
            availability: "available", evidence };
        const sacrifice = sacrifices[faction.slug]!;
        const resourcePath = "/Lotus/Types/Items/MiscItems/" + sacrifice.resource;
        if (items.filter(item => item.uniqueName === resourcePath).length !== 1) throw new Error("Missing initiation sacrifice: " + resourcePath);
        const firstSource = "data:syndicate/first-initiation/" + faction.slug;
        const grant: AcquisitionRoute = { ...purchase, id: "route:first-faction-sigil/" + faction.slug,
            sourceId: firstSource, sourceKind: "other", context: { tableId: firstSource, variant: "First initiation" },
            inputDisposition: "known", inputs: [{ itemId: "items:" + resourcePath, count: sacrifice.count }],
            costs: [{ currencyId: "currency:credits", amount: 10000 }],
            prerequisites: [{ kind: "other", id: faction.firstInitiationId }],
            evidence: [...evidence, { source: "warframe-wiki", dataset: "Warframe Wiki: " + faction.name,
                field: "Initiation sacrifice", sourceUrl: "https://wiki.warframe.com/w/" + faction.name.replace(/ /g, "_"), confidence: "verified" },
                { source: "wfcd", dataset: "WFCD: initial faction sacrifice identity", recordPath: resourcePath,
                    sourceUrl: `https://github.com/WFCD/warframe-items/blob/${itemCommit}/data/json/All.json`, confidence: "verified" }] };
        return [purchase, grant];
    });
}

/** Replace duplicate listing projections with the rank-zero purchase, retaining their original facts. */
export function reconcileInitialFactionSigils(routes: readonly AcquisitionRoute[], data: OfferData, items: readonly Item[],
    protectedItems: ReadonlySet<string>, dropCommit: string, itemCommit: string) {
    const additions = makeRoutes(data, items, dropCommit, itemCommit).filter(r => !protectedItems.has(r.rewardItemId));
    const byItem = new Map(additions.filter(r => r.sourceKind === "vendor").map(r => [r.rewardItemId, r]));
    const removed: AcquisitionRoute[] = [];
    const retained = routes.filter(r => {
        const replacement = byItem.get(r.rewardItemId);
        if (!replacement || r.sourceKind !== "vendor" || r.sourceId !== replacement.sourceId) return true;
        removed.push(r); return false;
    });
    return { routes: [...retained, ...additions], removed };
}

export function buildInitialFactionSigilReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.id.startsWith("route:initial-faction-sigil/") || r.id.startsWith("route:first-faction-sigil/"))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|initial-faction-sigil", routeIds: [r.id], itemId: r.rewardItemId,
            sourceId: r.sourceId, fingerprint: researchFingerprint([r]), scope: "initial-faction-sigil",
            status: "in progress", nextAction: "Verify other acquisition methods and item-level completeness.",
        }));
}

export function auditInitialFactionSigils(routes: readonly AcquisitionRoute[], data: OfferData, items: readonly Item[],
    dropCommit: string, itemCommit: string) {
    const expected = makeRoutes(data, items, dropCommit, itemCommit);
    for (const route of expected) {
        const matches = routes.filter(r => r.rewardItemId === route.rewardItemId && r.sourceId === route.sourceId);
        if (matches.length !== 1 || researchFingerprint(matches) !== researchFingerprint([route]))
            throw new Error("Invalid initial faction Sigil purchase: " + route.id);
    }
}
