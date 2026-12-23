import type { AcquisitionRoute, SourceEvidence } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { researchFingerprint } from "./researchFingerprint";
import { PR } from "../../src/domain/ids/prereqIds";

const tokenPrefix = "items:/Lotus/Types/Items/Deimos/EntratiFragment";
const grandma = tokenPrefix + "RareA";
const tokens: Record<string, string> = {
    Daughter: tokenPrefix + "CommonC", Father: tokenPrefix + "UncommonA",
    Mother: tokenPrefix + "UncommonB", Otak: tokenPrefix + "CommonA", Son: tokenPrefix + "CommonB",
};
const GRANDMOTHER_WIKI_VENDORS_URL = "https://wiki.warframe.com/w/Module:Vendors/data?oldid=2834596";
const GRANDMOTHER_WIKI_VENDORS_REV = "oldid=2834596";
const GRANDMOTHER_WIKI_VENDORS_RETRIEVED = "2026-12-22T23:42:57.910Z";
const GRANDMOTHER_FANDOM_URL = "https://warframe.fandom.com/wiki/Entrati?oldid=2661765";
const GRANDMOTHER_FANDOM_REV = "oldid=2661765";
const GRANDMOTHER_FANDOM_RETRIEVED = "2026-12-22T23:45:01.479Z";
const SERIGLASS_WIKI_URL = "https://wiki.warframe.com/w/Seriglass_Shard?oldid=2820133";
const SERIGLASS_WIKI_REV = "oldid=2820133";
const SERIGLASS_WIKI_RETRIEVED = "2026-12-22T23:43:28.855Z";
const SERIGLASS_FANDOM_URL = "https://warframe.fandom.com/wiki/Seriglass_Shard?oldid=2644441";
const SERIGLASS_FANDOM_REV = "oldid=2644441";
const SERIGLASS_FANDOM_RETRIEVED = "2026-12-22T23:45:13.085Z";

const glyphs = ["Fass", "Jahu", "Khra", "Lohk", "Netra", "Ris", "Vome", "Xata"];
export const GRANDMOTHER_FIXED_OFFERS = [
    ...Object.entries(tokens).map(([name, token]) => ({
        name: name + " Token Ornament", id: "items:/Lotus/Types/Items/ShipDecos/Deimos/" + name + "TokenShipDeco",
        inputs: [{ itemId: grandma, count: 5 }, { itemId: token, count: 10 }],
        url: GRANDMOTHER_WIKI_VENDORS_URL, fandomUrl: GRANDMOTHER_FANDOM_URL, rotating: false,
    })),
    { name: "Grandmother Token Ornament", id: "items:/Lotus/Types/Items/ShipDecos/Deimos/GrandmotherTokenShipDeco",
        inputs: [{ itemId: grandma, count: 10 }],
        url: GRANDMOTHER_WIKI_VENDORS_URL, fandomUrl: GRANDMOTHER_FANDOM_URL, rotating: false },
    ...Object.entries({ Vault: "Bouncy", Breakthrough: "Breakthrough", Catacombs: "Catacombs",
        Downfall: "Downfall", Underground: "Obsession", Tunnels: "Tunnels" }).map(([name, leaf]) => ({
        name: "Deimos " + name + " Scene", id: "items:/Lotus/Types/Items/MiscItems/PhotoboothTileDeimos" + leaf,
        inputs: [{ itemId: grandma, count: 50 }],
        url: GRANDMOTHER_WIKI_VENDORS_URL, fandomUrl: GRANDMOTHER_FANDOM_URL,
        rotating: false, category: "scene" as const,
    })),
    { name: "Seriglass Shard", id: "items:/Lotus/Types/Items/Deimos/SeriglassShard",
        inputs: [{ itemId: grandma, count: 10 }],
        url: SERIGLASS_WIKI_URL, fandomUrl: SERIGLASS_FANDOM_URL,
        rotating: false, category: "shard" as const },
    ...glyphs.map(name => ({
        name: name + " Glyph", id: "items:/Lotus/Types/StoreItems/AvatarImages/Requiem" + name + "Glyph",
        inputs: [{ itemId: grandma, count: 15 }],
        url: GRANDMOTHER_WIKI_VENDORS_URL, fandomUrl: GRANDMOTHER_FANDOM_URL, rotating: true,
    })),
];

/** Verify the exact identity and token costs before enriching a maintained vendor listing. */
export function grandmotherFixedOffer(name: string, id: string, inputs: AcquisitionRoute["inputs"]) {
    const offer = GRANDMOTHER_FIXED_OFFERS.find(entry => entry.name === name);
    if (!offer) return null;
    const sort = (rows: AcquisitionRoute["inputs"]) => [...rows].sort((a, b) => a.itemId.localeCompare(b.itemId));
    if (offer.id !== id || JSON.stringify(sort(inputs)) !== JSON.stringify(sort(offer.inputs)))
        throw new Error("Review Grandmother fixed offer: " + name);
    const isShard = "category" in offer && offer.category === "shard";
    const fieldLabel = offer.rotating ? "Daily glyph exchange and token cost"
        : "category" in offer && offer.category === "scene" ? "Fixed scene exchange and cost"
            : isShard ? "Seriglass shard exchange and cost" : "Token ornament exchange and cost";
    const evidence: SourceEvidence[] = [
        { source: "official", dataset: "Warframe Update 29: Heart of Deimos",
            authorityLabel: "Update notes",
            field: "Grandmother vendor access", sourceUrl: "https://www.warframe.com/en/patch-notes/pc/29-0-0", confidence: "verified" },
        { source: "warframe-wiki", dataset: "Warplan: Grandmother fixed offers",
            sourceRevision: isShard ? SERIGLASS_WIKI_REV : GRANDMOTHER_WIKI_VENDORS_REV,
            retrievedAt: isShard ? SERIGLASS_WIKI_RETRIEVED : GRANDMOTHER_WIKI_VENDORS_RETRIEVED,
            locator: isShard ? "Seriglass Shard#Acquisition" : `Module:Vendors/data > Grandmother > ${offer.name}`,
            authorityLabel: "Warframe Wiki",
            field: fieldLabel,
            sourceUrl: offer.url, confidence: "verified" },
        { source: "fandom-wiki", dataset: "Warframe Fandom Wiki: Grandmother offerings",
            sourceRevision: isShard ? SERIGLASS_FANDOM_REV : GRANDMOTHER_FANDOM_REV,
            retrievedAt: isShard ? SERIGLASS_FANDOM_RETRIEVED : GRANDMOTHER_FANDOM_RETRIEVED,
            locator: isShard ? "Seriglass Shard#Acquisition" : `Entrati#Grandmother > ${offer.name}`,
            authorityLabel: "Fandom archive",
            field: isShard ? "Historical Fandom archive corroboration (pre-U41 price 20 Tokens; U41 reduced to 10)" : fieldLabel,
            sourceUrl: offer.fandomUrl, confidence: "verified" },
    ];
    if (isShard) evidence.push({
        source: "official", dataset: "Warframe Update 41: The Old Peace",
        authorityLabel: "Update notes",
        field: "Seriglass Shard price reduced to 10 Grandmother Tokens",
        sourceUrl: "https://www.warframe.com/en/patch-notes/pc/41-0-0", confidence: "verified",
    });
    return { ...offer, evidence, prerequisites: [{ kind: "quest" as const, id: PR.HEART_OF_DEIMOS }] };
}

export function buildGrandmotherFixedReviews(routes: readonly AcquisitionRoute[]) {
    return routes.filter(r => r.sourceId === "data:vendor/deimos/grandmother"
        && r.evidence.some(e => e.dataset === "Warplan: Grandmother fixed offers"))
        .sort((a, b) => a.id.localeCompare(b.id, "en")).map(r => ({
            key: r.rewardItemId + "|" + r.sourceId + "|grandmother-fixed-offer",
            routeIds: [r.id], itemId: r.rewardItemId, sourceId: r.sourceId,
            fingerprint: researchFingerprint([r]), scope: "grandmother-fixed-offer", status: "in progress",
            nextAction: "Verify other acquisition methods for this exact cosmetic identity.",
        }));
}

export function auditGrandmotherFixedOffers(routes: readonly AcquisitionRoute[]) {
    const rows = buildGrandmotherFixedReviews(routes);
    if (rows.length !== GRANDMOTHER_FIXED_OFFERS.length || new Set(rows.map(r => r.itemId)).size !== rows.length)
        throw new Error("Grandmother fixed exchange coverage changed.");
    for (const offer of GRANDMOTHER_FIXED_OFFERS) {
        const route = routes.find(r => r.rewardItemId === offer.id && r.sourceId === "data:vendor/deimos/grandmother");
        if (!route || !rows.some(r => r.itemId === offer.id) || route.quantityMin !== 1 || route.quantityMax !== 1
            || route.chance.kind !== "known" || route.chance.value !== 1
            || !route.prerequisites.some(p => p.kind === "quest" && p.id === PR.HEART_OF_DEIMOS)
            || classifyRouteAvailability(route) !== (offer.rotating ? "rotational" : "permanent"))
            throw new Error("Invalid Grandmother fixed exchange: " + offer.name);
        grandmotherFixedOffer(offer.name, route.rewardItemId, route.inputs);
    }
}
