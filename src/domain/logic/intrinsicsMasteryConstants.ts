/**
 * Single sourced authority for Warframe Intrinsics Mastery XP (WF-003).
 *
 * Sources:
 * - https://wiki.warframe.com/w/Mastery_Rank
 * - https://wiki.warframe.com/w/Drifter/Intrinsics
 * - https://wiki.warframe.com/w/Railjack/Intrinsics
 *
 * Railjack has 5 disciplines x 10 ranks = 50 ranks (75,000 XP).
 * Duviri has 4 disciplines x 10 ranks = 40 ranks (60,000 XP).
 * Combined maximum = 90 ranks x 1,500 XP = 135,000 XP.
 */
export const INTRINSICS_XP_PER_RANK = 1_500;
export const RAILJACK_INTRINSICS_DISCIPLINES = 5;
export const DUVIRI_INTRINSICS_DISCIPLINES = 4;
export const INTRINSICS_MAX_RANK_PER_DISCIPLINE = 10;

export const RAILJACK_INTRINSICS_MAX_RANKS = RAILJACK_INTRINSICS_DISCIPLINES * INTRINSICS_MAX_RANK_PER_DISCIPLINE;
export const DUVIRI_INTRINSICS_MAX_RANKS = DUVIRI_INTRINSICS_DISCIPLINES * INTRINSICS_MAX_RANK_PER_DISCIPLINE;
export const TOTAL_INTRINSICS_MAX_RANKS = RAILJACK_INTRINSICS_MAX_RANKS + DUVIRI_INTRINSICS_MAX_RANKS;

export const RAILJACK_INTRINSICS_MAX_XP = RAILJACK_INTRINSICS_MAX_RANKS * INTRINSICS_XP_PER_RANK;
export const DUVIRI_INTRINSICS_MAX_XP = DUVIRI_INTRINSICS_MAX_RANKS * INTRINSICS_XP_PER_RANK;
export const TOTAL_INTRINSICS_MAX_XP = TOTAL_INTRINSICS_MAX_RANKS * INTRINSICS_XP_PER_RANK;
