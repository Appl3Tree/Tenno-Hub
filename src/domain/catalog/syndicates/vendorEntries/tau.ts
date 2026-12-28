import { SY } from "../../../ids/syndicateIds";
import type { SyndicateCostLine, SyndicateOffering, SyndicateVendorEntry } from "../syndicateVendorCatalog";

const standingCost = (amount: number): SyndicateCostLine => ({ kind: "standing", amount });
const item = (name: string, qty: number): SyndicateCostLine => ({ kind: "item", name, qty });
const currency = (name: string, amount: number): SyndicateCostLine => ({ kind: "currency", name, amount });
const wiki = (page: string) => "https://wiki.warframe.com/w/" + page;
type PricedRow = [name: string, price: number, rank: number];
const standingOffers = (page: string, rows: PricedRow[]): SyndicateOffering[] =>
    rows.map(([name, price, rank]) => ({
        name, rankRequired: rank, costs: [standingCost(price)], sourceUrl: wiki(page)
    }));

const fornaxSteps: SyndicateCostLine[][] = [
    [item("Fornax Alliance Joker Card", 1), item("Sentient Vitalizer", 300), currency("Chips", 10_000), currency("Bits", 10_000)],
    [item("Fornax Alliance Jack Card", 2), item("Lastbloom Signet", 40), currency("Chips", 20_000), currency("Bits", 25_000)],
    [item("Fornax Alliance Queen Card", 3), item("Hydraulystic Fluid", 60), currency("Chips", 30_000), currency("Bits", 50_000)],
    [item("Fornax Alliance King Card", 4), item("Universal Amniotika", 80), currency("Chips", 40_000), currency("Bits", 100_000)],
    [item("Fornax Alliance Ace Card", 5), item("Chimeric Distillate", 100), item("Hive-Drowned Core", 1_000), currency("Chips", 50_000), currency("Bits", 200_000)]
];
const thresholds = [5_000, 22_000, 44_000, 70_000, 99_000];

// Helamek's gallery gives prices but does not specify individual rank gates.
const helamekChips: Array<[number, string[]]> = [
    [1_000_000, ["Plat Flip Emote"]],
    [5_000, ["Curiosity Sigil", "Feature Sigil", "Headliner Sigil", "Celebrity Sigil", "Blockbuster Sigil"]],
    [100_000, ["Fornax Incubation Vault Scene", "Fornax Trophy Vault Scene", "Fornax Filtration Vault Scene", "Lastbloom Lounge Scene", "Manifold 90-BF Scene", "Elder Rustgarden Scene", "Amn-Orlin Honoria"]],
    [40_000, ["Bloom Consignment Crate Decoration", "Small Fornax Strongbox Decoration", "Closed Flora Planter Decoration", "Empty Flora Planter Decoration", "Open Flora Planter Decoration", "Albrecht's Workstool Decoration", "Lastbloom Lounger Decoration", "Lastbloom Frondulyte Decoration", "Lastbloom Dendric Topiaroid Decoration", "Lastbloom Dendric Tower Decoration", "Lastbloom Sprathic Bud Decoration", "Lastbloom Sprathic Shrub Decoration", "Lastbloom Nikean Sprout Decoration", "Lastbloom Nikean Sapling Decoration", "Lastbloom Nikean Foliax"]],
    [80_000, ["Large Fornax Strongbox Decoration", "Hunra's Safe Decoration", "Lastbloom Bartop Decoration"]],
    // Hotfix 45.0.4 fixed Queen Of Suns Decoration double-price (4,000 -> 2,000 Chips).
    [2_000, ["Ace Of Blooms Decoration", "Ace Of Cores Decoration", "Ace Of Moons Decoration", "Ace Of Suns Decoration", "Jack Of Blooms Decoration", "Jack Of Cores Decoration", "Jack Of Moons Decoration", "Jack Of Suns Decoration", "Joker Decoration", "King Of Blooms Decoration", "King Of Cores Decoration", "King Of Moons Decoration", "King Of Suns Decoration", "Queen Of Blooms Decoration", "Queen Of Cores Decoration", "Queen Of Moons Decoration", "Queen Of Suns Decoration", "Fornax Bit Decoration", "Lastbloom Chip Decoration", "Stolen Lastbloom Chip Decoration"]],
    [8_000, ["Handful Of Bits Decoration", "Handful Of Chips Decoration", "Handful Of Stolen Chips Decoration"]],
    [16_000, ["Small Pile Of Bits Decoration", "Small Pile Of Chips Decoration", "Small Pile Of Stolen Chips Decoration"]],
    [32_000, ["Large Pile Of Bits Decoration", "Large Pile Of Chips Decoration", "Large Pile Of Stolen Chips Decoration"]],
    [64_000, ["Stack Of Bits Decoration", "Stack Of Chips Decoration", "Stack Of Stolen Chips Decoration"]],
    [15_000, ["Fornax Security Bypass Decoration"]],
    [60_000, ["Albrecht's Workbench Decoration"]],
    [150_000, ["The Fornax Informer Lastbloom Newsstand", "The Fornax Informer Manifold Newsstand", "The Fornax Informer Rustgarden Newsstand"]],
    [20_000, ["The Fornax Informer Newspaper Stack"]]
];
const helamekOffers: SyndicateOffering[] = [
    ...helamekChips.flatMap(([price, names]) => names.map(name => ({
        name, costs: [currency("Chips", price)], detailsUnverified: true, sourceUrl: wiki("Helamek"),
        notes: "Price listed in the Wiki gallery. Individual rank requirement is not listed."
    }))),
    ...["Secondary Dauntless", "Shotgun Chipflip", "Melee Scourge", "Arcane Transposition"].map(name => ({
        name, costs: [standingCost(5_000)], detailsUnverified: true, sourceUrl: wiki("Helamek"),
        notes: "Price listed in the Wiki gallery. Individual rank requirement is not listed."
    }))
];

export const FORNAX_ENTRY: SyndicateVendorEntry = {
    id: SY.FORNAX_ALLIANCE,
    name: "Fornax Alliance",
    rankUps: fornaxSteps.map((costs, i) => ({
        rank: i + 1, minimumStanding: thresholds[i], costs: [standingCost(thresholds[i]), ...costs]
    })),
    rankInfo: "The Fornax Informer unlocks at rank 3. Natahgasa unlocks at rank 5. Garvon exchanges cards and Fornax resources.",
    vendors: [
        { id: "garvon", name: "Garvon", offerings: [] },
        { id: "takkatamma", name: "Takkatamma", offerings: standingOffers("Takkatamma", [
            ["Brysko Chassis Blueprint", 20_000, 0], ["Brysko Neuroptics Blueprint", 20_000, 0],
            ["Brysko Systems Blueprint", 20_000, 0], ["Brysko Blueprint", 50_000, 4],
            ["Larynde's Front Row Honoria", 50_000, 5], ["The Last 'frame of Fornax Honoria", 50_000, 5]
        ]) },
        { id: "vyathan", name: "Vyathan", offerings: standingOffers("Vyathan", [
            ["Dabormu Blueprint", 15_000, 0], ["Dabormu Blade Blueprint", 5_000, 0], ["Dabormu Handle Blueprint", 5_000, 0],
            // Hotfix 45.0.5 reduced Rain & Shine Right Gauntlet Blueprint from 15,000 to 5,000 Standing.
            ["Rain & Shine Blueprint", 15_000, 3], ["Rain & Shine Left Gauntlet Blueprint", 5_000, 3], ["Rain & Shine Right Gauntlet Blueprint", 5_000, 3],
            ["Vondar Blueprint", 15_000, 4], ["Vondar Barrel Blueprint", 5_000, 4], ["Vondar Receiver Blueprint", 5_000, 4], ["Vondar Stock Blueprint", 5_000, 4],
            ["Clocked In Honoria", 50_000, 5]
        ]) },
        { id: "helamek", name: "Helamek", offerings: helamekOffers },
        { id: "natahgasa", name: "Natahgasa", rankRequired: 5, offerings: [] }
    ]
};

export const CLEAVING_GLAIVE_ENTRY: SyndicateVendorEntry = {
    id: SY.CLEAVING_GLAIVE,
    name: "Cleaving Glaive",
    rankUps: [
        { rank: 1, minimumStanding: 5_000, costs: [standingCost(5_000), item("Coleoptera Lashalus", 1), item("Coprophage Feaster", 1), currency("Bits", 10_000)] },
        { rank: 2, minimumStanding: 22_000, costs: [standingCost(22_000), item("Blattodea Skitter", 1), item("Distilled Lashali", 20), currency("Bits", 25_000)] },
        { rank: 3, minimumStanding: 44_000, costs: [standingCost(44_000), item("Coprophage Feaster", 2), item("Blattodea Skitter", 1), item("Mantodea Imperatrix", 1), currency("Bits", 50_000)] },
        { rank: 4, minimumStanding: 70_000, costs: [standingCost(70_000), item("Mantodea Imperatrix", 2), item("Apexis Gouger", 2), item("Vespidae Lashalus", 1), item("Distilled Lashali", 50), currency("Bits", 100_000)] },
        { rank: 5, minimumStanding: 99_000, costs: [standingCost(99_000), item("Coleoptera Lashalus", 1), item("Coprophage Feaster", 1), item("Blattodea Skitter", 1), item("Mantodea Imperatrix", 1), item("Apexis Gouger", 1), item("Vespidae Lashalus", 1), item("Distilled Lashali", 75), currency("Bits", 200_000)] }
    ],
    rankInfo: "Chief Neressh handles ranks and Clan Treasures. Catulast exchanges Rare Specimens and offers relics and Arcanes.",
    vendors: [
        { id: "chief_neressh", name: "Chief Neressh", offerings: standingOffers("Chief_Neressh", [
            ["Catulast Operator Sylket", 7_500, 1], ["Dazannah Lever Rifle Skin", 10_000, 1], ["Dazannah Nikana Skin", 7_500, 1], ["Dazannah Staff Skin", 7_500, 1],
            ["Sump Kigah Stencil", 5_000, 1], ["Cleaving Glaive Scrawl Stencil", 5_000, 1],
            ["Dazannah Saddle", 10_000, 2], ["Cleaving Glaive Square Syandana", 15_000, 2], ["Sump Shawl Syandana", 25_000, 2], ["Dazannah Kunai Skin", 7_500, 2],
            ["Uriel Mural", 7_500, 2], ["Sump War Scrawl Stencil", 5_000, 2], ["Cleaving Glaive The Old Ways Stencil", 5_000, 2],
            ["Cleaving Glaive Two Tails Syandana", 15_000, 3], ["Dazannah Bow Skin", 10_000, 3], ["Wartorn Perita Scene", 50_000, 3], ["Keepers of the Old Ways Scene", 50_000, 3],
            ["Adis Floof Bloom", 15_000, 3], ["Excalibur Mural", 7_500, 3], ["Sump Raid Stencil", 5_000, 3], ["Cleaving Glaive Blazon Stencil", 5_000, 3],
            ["Sump Kaithe Skin", 50_000, 4], ["Dazannah Chamfron", 25_000, 4], ["Sump Signa", 50_000, 4], ["Dazannah Hammer Skin", 25_000, 4],
            ["Thumper Graveyard Scene", 50_000, 4], ["Oasis of Hope Scene", 50_000, 4], ["Sump Pauldrons", 15_000, 4],
            ["Kigah Signa", 75_000, 5], ["Sump Warbanner Syandana", 75_000, 5], ["Dazannah Archgun Skin", 15_000, 5], ["Dazannah Glaive Skin", 15_000, 5],
            ["Sclera Tint Eyedrops", 100_000, 5], ["Skaut Prime Skin", 100_000, 5], ["Verdant Ephemera", 75_000, 5]
        ]) },
        { id: "catulast", name: "Catulast", offerings: [
            ...standingOffers("Catulast", [
                ["Arcane Excision", 7_500, 5], ["Arcane Glacier", 7_500, 5], ["Arcane Rapport", 7_500, 5], ["Primary Darkshot", 5_500, 4], ["Entomologist Honoria", 5_000, 5]
            ]),
            ...standingOffers("Catulast", [
                ["Axi A27 Relic", 7_500, 2], ["Axi B13 Relic", 7_500, 3], ["Axi F6 Relic", 7_500, 4], ["Axi N26 Relic", 7_500, 2], ["Axi S22 Relic", 7_500, 3],
                ["Lith G16 Relic", 7_500, 2], ["Lith M11 Relic", 7_500, 2], ["Lith M12 Relic", 7_500, 2], ["Lith N27 Relic", 7_500, 3], ["Lith O8 Relic", 7_500, 3], ["Lith V20 Relic", 7_500, 2],
                ["Meso B14 Relic", 7_500, 2], ["Meso C16 Relic", 7_500, 2], ["Meso E9 Relic", 7_500, 2], ["Meso S23 Relic", 7_500, 4], ["Meso S24 Relic", 7_500, 2], ["Meso V19 Relic", 7_500, 2],
                ["Neo A26 Relic", 7_500, 3], ["Neo D11 Relic", 7_500, 4], ["Neo L9 Relic", 7_500, 3], ["Neo R7 Relic", 7_500, 2], ["Neo R8 Relic", 7_500, 2]
            ]).map(offer => ({ ...offer, repeatable: true })),
            ...[5, 10, 15].map(quantity => ({
                name: quantity + " Aya bundle", quantityGranted: quantity, repeatable: true,
                detailsUnverified: true, sourceUrl: wiki("Catulast"),
                notes: "Weekly exchange. Up to 30 Aya total per week across bundles. Individual rank requirement is not listed.",
                costs: [item("Distilled Lashali", quantity * 15)]
            }))
        ] }
    ]
};
