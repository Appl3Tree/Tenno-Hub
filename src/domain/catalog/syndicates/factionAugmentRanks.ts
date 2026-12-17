import { SY, type SyndicateId } from "../../ids/syndicateIds";

/** Rank IDs for the six relay faction augment offerings. */
export const FACTION_AUGMENT_RANKS: readonly { name: string; slug: string; syndicateId: SyndicateId; rankId: string; title: string }[] = [
    { name: "Steel Meridian", slug: "steel-meridian", syndicateId: SY.STEEL_MERIDIAN, rankId: "syndicate_steel_meridian_rank5", title: "General" },
    { name: "Arbiters of Hexis", slug: "arbiters-of-hexis", syndicateId: SY.ARBITERS_OF_HEXIS, rankId: "syndicate_arbiters_of_hexis_rank5", title: "Maxim" },
    { name: "Cephalon Suda", slug: "cephalon-suda", syndicateId: SY.CEPHALON_SUDA, rankId: "syndicate_cephalon_suda_rank5", title: "Genius" },
    { name: "The Perrin Sequence", slug: "the-perrin-sequence", syndicateId: SY.THE_PERRIN_SEQUENCE, rankId: "syndicate_perrin_sequence_rank5", title: "Partner" },
    { name: "Red Veil", slug: "red-veil", syndicateId: SY.RED_VEIL, rankId: "syndicate_red_veil_rank5", title: "Exalted" },
    { name: "New Loka", slug: "new-loka", syndicateId: SY.NEW_LOKA, rankId: "syndicate_new_loka_rank5", title: "Flawless" },
];

export const FACTION_AUGMENT_RANK_IDS = FACTION_AUGMENT_RANKS.map(faction => faction.rankId);

/** Rank 4 unlocks weapon augments in the same six faction syndicates. */
const rankFourTitles: Record<string, string> = {
    "steel-meridian": "Protector", "arbiters-of-hexis": "Crusader", "cephalon-suda": "Wise",
    "the-perrin-sequence": "Senior Executive", "red-veil": "Revered", "new-loka": "Pure",
};
export const FACTION_RANK_FOUR_OFFERS = FACTION_AUGMENT_RANKS.map(faction => ({
    ...faction, rankId: faction.rankId.replace(/5$/, "4"), title: rankFourTitles[faction.slug]!, rank: 4,
}));
const rankThreeTitles: Record<string, string> = {
    "steel-meridian": "Defender", "arbiters-of-hexis": "Lawful", "cephalon-suda": "Intelligent",
    "the-perrin-sequence": "Executive", "red-veil": "Esteemed", "new-loka": "Benevolent",
};
export const FACTION_RANK_THREE_OFFERS = FACTION_AUGMENT_RANKS.map(faction => ({
    ...faction, rankId: faction.rankId.replace(/5$/, "3"), title: rankThreeTitles[faction.slug]!, rank: 3,
}));
export const FACTION_OFFER_RANK_IDS = [...FACTION_AUGMENT_RANK_IDS, ...FACTION_RANK_FOUR_OFFERS.map(f => f.rankId),
    ...FACTION_RANK_THREE_OFFERS.map(f => f.rankId)];
