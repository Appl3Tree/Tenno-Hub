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
