import { PR } from "../ids/prereqIds";
import { getSyndicateDisplayName, SY, type SyndicateId } from "../ids/syndicateIds";
import type { AcquisitionRoute, CraftingPrerequisite, SourceEvidence } from "./normalizedFarmingData";

export const WIKI_VENDOR_MODULE = "Module:Vendors/data";
export const WIKI_VENDOR_DATASET = `Warframe Wiki: ${WIKI_VENDOR_MODULE}`;

export interface WikiVendorTable {
    Currency?: string | readonly string[];
    Offerings?: readonly unknown[];
    Ranks?: readonly string[] | Readonly<Record<number, string>>;
}

type WikiVendorListing = {
    name: string;
    type: string;
    price: unknown;
    quantity: number;
    prerequisite?: number | string;
    rankTitle?: string;
    timer?: number;
};

export function readWikiVendorListing(raw: unknown, ranks?: WikiVendorTable["Ranks"]): WikiVendorListing | null {
    if (!raw || typeof raw !== "object") return null;
    // Lua tables with keyed fields use one-based string indices, unlike plain arrays.
    const keyed = Array.isArray(raw) ? undefined : raw as Record<string, unknown>;
    const positional = raw as Record<number, unknown>;
    const start = keyed ? 1 : 0;
    const name = positional[start];
    const type = positional[start + 1];
    const price = positional[start + 2];
    const quantity = positional[start + 3];
    if (typeof name !== "string") return null;
    const prerequisite = keyed?.Prereq;
    const rank = typeof prerequisite === "number" && Number.isSafeInteger(prerequisite) && prerequisite >= 0 ? prerequisite : undefined;
    const rankTitle = rank === undefined ? undefined : Array.isArray(ranks) ? ranks[rank - 1] : ranks?.[rank];
    return {
        name, type: typeof type === "string" ? type : "Item", price,
        quantity: typeof quantity === "number" && Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1,
        ...(rank === undefined
            ? typeof prerequisite === "string" ? { prerequisite } : {}
            : { prerequisite: rank, rankTitle }),
        ...(typeof keyed?.Timer === "number" ? { timer: keyed.Timer } : {}),
    };
}

const EXPORT_PACK_LABELS: Readonly<Record<string, readonly [vendor: string, label: string, payment: "Standing" | "Credits"]>> = {
    "ArbitersSyndicate:/Lotus/StoreItems/Types/Restoratives/Consumable/CorruptedLancerBall": ["Arbiters of Hexis", "Corrupted Lancer Specter", "Standing"],
    "CephalonSudaSyndicate:/Lotus/StoreItems/Types/Restoratives/Consumable/ShieldDroneBall": ["Cephalon Suda", "Shield Osprey Specter", "Standing"],
    "NewLokaSyndicate:/Lotus/StoreItems/Types/Restoratives/Consumable/AncientHealerBall": ["New Loka", "Ancient Healer Specter", "Standing"],
    "PerrinSyndicate:/Lotus/StoreItems/Types/Restoratives/Consumable/MoaBall": ["The Perrin Sequence", "MOA Specter", "Standing"],
    "RedVeilSyndicate:/Lotus/StoreItems/Types/Restoratives/Consumable/ChargerBall": ["Red Veil", "Charger Specter", "Standing"],
    "SteelMeridianSyndicate:/Lotus/StoreItems/Types/Restoratives/Consumable/RollerBall": ["Steel Meridian", "Roller Specter", "Standing"],
    "LibrarySyndicate:/Lotus/StoreItems/Types/Restoratives/Consumable/LibraryScanner": ["Cephalon Simaris", "Synthesis Scanner", "Credits"],
    "LibrarySyndicate:/Lotus/StoreItems/Types/Restoratives/Consumable/HunterTool": ["Cephalon Simaris", "Kinetic Siphon Trap", "Credits"],
};

type WikiVendorPack = { vendorKey: string; listingIndex: number; quantity: number };

/** Export favours don't ship a pack size. Recover it only from the same named offer and exact export path. */
export function readExportSyndicatePackQuantity(vendors: Readonly<Record<string, WikiVendorTable>>, key: string,
    standing: number, credits: number, rank: number): WikiVendorPack | undefined {
    const rule = EXPORT_PACK_LABELS[key];
    if (!rule) return undefined;
    const [vendorKey, label, payment] = rule;
    const vendor = vendors[vendorKey];
    if (!Array.isArray(vendor?.Offerings)) return undefined;
    const price = payment === "Standing" ? standing : credits;
    if (price <= 0 || (payment === "Standing" ? credits !== 0 : standing !== 0)) return undefined;
    let result: WikiVendorPack | undefined;
    for (const [index, raw] of vendor.Offerings.entries()) {
        const offer = readWikiVendorListing(raw);
        if (!offer || offer.name !== label || offer.type !== "Gear" || (offer.prerequisite ?? 0) !== rank) continue;
        const listingPrice = offer.price;
        const samePrice = typeof listingPrice === "number" ? vendor.Currency === payment && listingPrice === price
            : listingPrice !== null && typeof listingPrice === "object" && Object.keys(listingPrice).length === 1
                && (listingPrice as Record<string, unknown>)[payment] === price;
        if (!samePrice) continue;
        if (result) return undefined;
        result = { vendorKey, listingIndex: index + 1, quantity: offer.quantity };
    }
    return result && result.quantity > 1 ? result : undefined;
}

export const ROATHE_HONORIA_PRICE_SOURCE = {
    title: "Roathe", locator: "Roathe#Browse_Honoria", revision: 2836993,
    url: "https://wiki.warframe.com/w/Roathe?oldid=2836993",
} as const;

/** Roathe's rendered listing resolves two misspellings in the Lua price keys. */
export function wikiVendorCostAlias(vendor: string, offer: string, rawLabel: string): string | undefined {
    if (vendor !== "Roathe") return undefined;
    if (offer === "Sentinel Of Passion Honoria" && rawLabel === "Belric Crystal Fagment") {
        return "items:/Lotus/Types/Items/MiscItems/LastWishItems/BlueCrystal";
    }
    if (offer === "The Invincible Honoria" && rawLabel === "Infested Palpators") {
        return "items:/Lotus/Types/Items/MiscItems/JuggernautPartB";
    }
    return undefined;
}

export function wikiVendorTableId(vendorKey: string, oneBasedIndex: number): string {
    return `wiki-vendors/${encodeURIComponent(vendorKey)}/${oneBasedIndex}`;
}

export function wikiVendorListingLocator(vendorKey: string, oneBasedIndex: number): string {
    return `${WIKI_VENDOR_MODULE}#Vendors[${vendorKey}].Offerings[${oneBasedIndex}]`;
}

function isPinnedVendorModuleEvidence(evidence: SourceEvidence): boolean {
    const revision = /^revid:([1-9]\d*)$/.exec(evidence.sourceRevision ?? "")?.[1];
    return evidence.source === "warframe-wiki" && evidence.dataset === WIKI_VENDOR_DATASET && evidence.confidence === "verified"
        && revision !== undefined && evidence.sourceUrl === `https://wiki.warframe.com/w/${WIKI_VENDOR_MODULE}?oldid=${revision}`;
}

export function hasWikiVendorListingEvidence(evidence: readonly SourceEvidence[], vendorKey: string, index: number, revision?: number): boolean {
    const locator = wikiVendorListingLocator(vendorKey, index);
    return evidence.some(e => e.locator === locator && (revision === undefined || e.sourceRevision === `revid:${revision}`)
        && isPinnedVendorModuleEvidence(e));
}

export function hasVerifiedWikiVendorTable(route: AcquisitionRoute): boolean {
    return route.evidence.some(e => {
        const identity = /^Module:Vendors\/data#Vendors\[([^\]]+)\]\.Offerings\[([1-9]\d*)\]$/.exec(e.locator ?? "");
        return identity !== null && route.context.tableId === wikiVendorTableId(identity[1]!, Number(identity[2])) && isPinnedVendorModuleEvidence(e);
    });
}

// Rank belongs to the faction named by the storefront's rank ladder, not to
// the payment currency (e.g. Kaya takes Pix Chips; Flare takes Heartstrings).
const RANK_OWNER: Readonly<Record<string, SyndicateId>> = {
    Amir: SY.THE_HEX, Aoi: SY.THE_HEX, Eleanor: SY.THE_HEX, Quincy: SY.THE_HEX,
    Flare: SY.THE_HEX, Kaya: SY.THE_HEX, Minerva: SY.THE_HEX, Velimir: SY.THE_HEX,
    "Arbiters of Hexis": SY.ARBITERS_OF_HEXIS, "Cephalon Suda": SY.CEPHALON_SUDA,
    "New Loka": SY.NEW_LOKA, "The Perrin Sequence": SY.THE_PERRIN_SEQUENCE,
    "Red Veil": SY.RED_VEIL, "Steel Meridian": SY.STEEL_MERIDIAN,
    "Old Man Suumbaat": SY.OSTRON, Hok: SY.OSTRON, "Fisher Hai-Luk": SY.OSTRON, "Master Teasonai": SY.OSTRON,
    Daughter: SY.ENTRATI, Father: SY.ENTRATI, Son: SY.ENTRATI, Otak: SY.ENTRATI, Grandmother: SY.ENTRATI,
    "The Business": SY.SOLARIS_UNITED, Smokefinger: SY.SOLARIS_UNITED, "Rude Zuud": SY.SOLARIS_UNITED, Legs: SY.SOLARIS_UNITED,
    Cavalero: SY.THE_HOLDFASTS, Hombask: SY.THE_HOLDFASTS, "Bird 3": SY.CAVIA,
    "Chief Neressh": SY.CLEAVING_GLAIVE, "Kahl's Garrison": SY.KAHLS_GARRISON,
    "The Quills": SY.THE_QUILLS, "Vox Solaris": SY.VOX_SOLARIS, Ventkids: SY.VENTKIDS,
    "Operational Supply": SY.OPERATIONAL_SUPPLY, Necraloid: SY.NECRALOID, Conclave: SY.CONCLAVE, Nightcap: SY.NIGHTCAP,
};

/** Cross-source stage labels still name the exact NPC, never only a rank title. */
export function wikiVendorSyndicateStage(vendorKey: string, rankTitle: string | undefined): string | undefined {
    if (!rankTitle || !Object.hasOwn(RANK_OWNER, vendorKey)) return undefined;
    const faction = getSyndicateDisplayName(RANK_OWNER[vendorKey]!);
    const storefront = vendorKey === faction ? faction : `${faction} (${vendorKey})`;
    return `${storefront}, ${rankTitle}`;
}

const SIMARIS_QUESTS: Readonly<Record<string, string>> = {
    "Natah (Quest)": PR.NATAH, "The War Within": PR.WAR_WITHIN, "Saya's Vigil": PR.SAYA_VIGIL,
    "The Limbo Theorem": PR.LIMBO_THEOREM, "The New Strange": PR.NEW_STRANGE, "Hidden Messages": PR.HIDDEN_MESSAGES,
    "Chains of Harrow": PR.CHAINS_HARROW, "The Waverider": PR.WAVERIDER, "Sands of Inaros": PR.SANDS_INAROS,
    "The Silver Grove": PR.SILVER_GROVE, "The Glast Gambit": PR.GLAST_GAMBIT, "Octavia's Anthem": PR.OCTAVIA_ANTHEM,
    "The Jordas Precept": PR.JORDAS_PRECEPT, "The Archwing (Quest)": PR.ARCHWING,
    "Mask of the Revenant": PR.MASK_REVENANT, "Vox Solaris (Quest)": PR.VOX_SOLARIS,
    "The Deadlock Protocol": PR.DEADLOCK_PROTOCOL, "Call of the Tempestarii": PR.CALL_TEMPESTARII,
    "Heart of Deimos": PR.HEART_OF_DEIMOS, "Erra (Quest)": PR.ERRA, "The Sacrifice": PR.SACRIFICE,
    "Stolen Dreams": PR.STOLEN_DREAMS, "The Second Dream": PR.SECOND_DREAM,
    "Chimera Prologue": PR.CHIMERA_PROLOGUE, "The New War": PR.NEW_WAR,
};

export function wikiVendorGate(vendorKey: string, prerequisite: WikiVendorListing["prerequisite"]): CraftingPrerequisite | undefined {
    if (typeof prerequisite === "number" && prerequisite > 0 && Object.hasOwn(RANK_OWNER, vendorKey)) {
        return { kind: "syndicate-rank", id: RANK_OWNER[vendorKey]!, minimum: prerequisite };
    }
    if (vendorKey === "Cephalon Simaris" && typeof prerequisite === "string") {
        if (Object.hasOwn(SIMARIS_QUESTS, prerequisite)) return { kind: "quest", id: SIMARIS_QUESTS[prerequisite]! };
        if (prerequisite === "Uranus Junction") return { kind: "node", id: PR.JUNCTION_SATURN_URANUS };
        if (prerequisite === "Neptune Junction") return { kind: "node", id: PR.JUNCTION_URANUS_NEPTUNE };
        if (prerequisite === "Pluto Junction") return { kind: "node", id: PR.JUNCTION_NEPTUNE_PLUTO };
    }
    return undefined;
}

type StockSection = { title: string; revision: number; section: string };
export type WikiVendorStock = StockSection & {
    vendor: string;
    availability: "rotational" | "permanent" | "event-limited" | "currently-inaccessible";
    repeatability?: "daily" | "weekly" | "event-limited";
    relocation?: StockSection;
    unmodeledPrerequisite?: string;
};

const ORDIS_ARCANES: Readonly<Record<string, true>> = {
    "Arcane Ice Storm": true, "Arcane Battery": true, "Secondary Surge": true, "Secondary Fortifier": true, "Melee Afflictions": true,
};
const ORDIS_STOCK = "Drifter’s Camp, or Larunda Relay during Operation: Belly of the Beast";

const STOCK_BY_WINDOW: Readonly<Record<string, WikiVendorStock>> = {
    "Operation: Plague Star": { vendor: "Operational Supply", availability: "event-limited", repeatability: "event-limited",
        title: "Operational Supply", revision: 2807610, section: "Lead" },
    "Dog Days": { vendor: "Dog Days", availability: "event-limited", repeatability: "event-limited",
        title: "Dog Days", revision: 2827167, section: "Offerings" },
    "Star Days": { vendor: "Star Days", availability: "event-limited", repeatability: "event-limited",
        title: "Star Days", revision: 2827181, section: "Lead" },
    "Nights of Naberus": { vendor: "Nights of Naberus", availability: "event-limited", repeatability: "event-limited",
        title: "Nights of Naberus", revision: 2827444, section: "Lead" },
    "Operation: Atramentum (ended)": { vendor: "Atramentum", availability: "currently-inaccessible", repeatability: "event-limited",
        title: "Operation: Atramentum", revision: 2827201, section: "Lead" },
    "Acrithis weekly stock rotation": { vendor: "Acrithis", availability: "rotational", repeatability: "weekly",
        title: "Acrithis", revision: 2823699, section: "Wares" },
    "Acrithis daily Arcane rotation": { vendor: "Acrithis", availability: "rotational", repeatability: "daily",
        title: "Acrithis", revision: 2823699, section: "Wares", unmodeledPrerequisite: "Drifter Intrinsics Opportunity Rank 9" },
    "Kaya weekly Arcane purchase limit": { vendor: "Kaya", availability: "permanent", repeatability: "weekly",
        title: "Pix Chip", revision: 2824465, section: "Usage" },
    "Palladino weekly purchase limit": { vendor: "Palladino", availability: "permanent", repeatability: "weekly",
        title: "Riven Sliver", revision: 2779528, section: "Usage" },
    "Steel Path Honors weekly Cipher purchase limit": { vendor: "The Steel Path Honors", availability: "permanent", repeatability: "weekly",
        title: "The Steel Path", revision: 2832660, section: "Steel_Essence" },
    [ORDIS_STOCK]: { vendor: "Release Vestigial Motes", availability: "permanent",
        title: "Vestigial Motes", revision: 2824450, section: "Usage",
        relocation: { title: "Ordis (Vendor)", revision: 2782682, section: "Lead" } },
    "Nightwave evergreen offering": { vendor: "Nightwave", availability: "permanent",
        title: "Nitain Extract", revision: 2816373, section: "Acquisition" },
};

export function wikiVendorStock(vendor: string, offer: WikiVendorListing): (WikiVendorStock & { window: string }) | undefined {
    const window = vendor === "Operational Supply" ? "Operation: Plague Star"
        : vendor === "Atramentum" ? "Operation: Atramentum (ended)"
        : vendor === "Dog Days" || vendor === "Star Days" || vendor === "Nights of Naberus" ? vendor
        : vendor === "Acrithis" && offer.timer === 604800 ? "Acrithis weekly stock rotation"
        : vendor === "Acrithis" && offer.timer === 86400 && offer.type === "Arcane" ? "Acrithis daily Arcane rotation"
        : vendor === "Kaya" && offer.timer === 604800 && offer.type === "Arcane" ? "Kaya weekly Arcane purchase limit"
        : vendor === "Palladino" && offer.timer === 604800 ? "Palladino weekly purchase limit"
        : vendor === "The Steel Path Honors" && offer.timer === 604800 && offer.name === "Veiled Riven Cipher"
            ? "Steel Path Honors weekly Cipher purchase limit"
        : vendor === "Nightwave" && offer.name === "Nitain Extract" && offer.type === "Resource"
            && offer.price === 15 && offer.quantity === 5 ? "Nightwave evergreen offering"
        : vendor === "Release Vestigial Motes" && offer.type === "Arcane" && offer.price === 10 && offer.quantity === 1
            && Object.hasOwn(ORDIS_ARCANES, offer.name) ? ORDIS_STOCK : undefined;
    return window ? { ...STOCK_BY_WINDOW[window]!, window } : undefined;
}

export function wikiVendorStockUrl(stock: StockSection): string {
    return `https://wiki.warframe.com/w/${stock.title.replaceAll(" ", "_")}?oldid=${stock.revision}`;
}

/** Only this source-scoped, pinned cadence can override generic vendor classification. */
export function classifyVerifiedWikiVendorStock(route: AcquisitionRoute): WikiVendorStock["availability"] | undefined {
    const { tableId, availabilityWindow, isEvent } = route.context;
    if (!availabilityWindow || !Object.hasOwn(STOCK_BY_WINDOW, availabilityWindow)) return undefined;
    const stock = STOCK_BY_WINDOW[availabilityWindow]!;
    const expectedKind = stock.vendor === "Nightwave" ? "nightwave" : "vendor";
    if (route.sourceKind !== expectedKind) return undefined;
    if (stock.vendor === "Nightwave" && (route.sourceId !== "data:nightwave/cred-offerings"
        || route.rewardItemId !== "items:/Lotus/Types/Items/MiscItems/Alertium"
        || route.quantityMin !== 5 || route.quantityMax !== 5
        || route.costs.length !== 1 || route.costs[0]?.currencyId !== "currency:nightwave-cred" || route.costs[0].amount !== 15)) return undefined;
    const prefix = `wiki-vendors/${encodeURIComponent(stock.vendor)}/`;
    if (!tableId?.startsWith(prefix) || !/^[1-9]\d*$/.test(tableId.slice(prefix.length))) return undefined;
    const event = stock.repeatability === "event-limited";
    if (route.repeatability !== stock.repeatability || (isEvent ?? false) !== event
        || route.availability !== (stock.availability === "currently-inaccessible" ? "temporarily-unavailable" : "available")
        || !hasWikiVendorListingEvidence(route.evidence, stock.vendor, Number(tableId.slice(prefix.length)))) return undefined;
    const matchesSection = (pin: StockSection, field: string) => route.evidence.some(e => e.source === "warframe-wiki" && e.confidence === "verified"
        && e.sourceUrl === wikiVendorStockUrl(pin) && e.sourceRevision === `revid:${pin.revision}`
        && e.locator === `${pin.title}#${pin.section}` && e.field === field);
    return matchesSection(stock, availabilityWindow)
        && (!stock.relocation || matchesSection(stock.relocation, availabilityWindow)) ? stock.availability : undefined;
}
