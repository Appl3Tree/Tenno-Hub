import { PR } from "../../domain/ids/prereqIds";
import { SY, type SyndicateId } from "../../domain/ids/syndicateIds";
import type { SyndicateState } from "../../domain/types";

// ─── Types ─────────────────────────────────────────────────────────────────────

// "conclave" replaces "weekly_friday" — it has an internal daily+weekly split.
export type Bucket = "primary_daily" | "eight_hour" | "secondary_daily" | "weekly_monday" | "four_day" | "rotation" | "conclave";
export type TimeMode = "utc" | "local";

export interface RCState {
    timeMode: TimeMode;
    primaryDailyResetKey: string;
    completedPrimaryDailyTaskIds: string[];
    eightHourResetKey: string;
    completedEightHourTaskIds: string[];
    secondaryDailyResetKey: string;
    completedSecondaryDailyTaskIds: string[];
    weeklyMondayResetKey: string;
    completedWeeklyMondayTaskIds: string[];
    fourDayResetKey: string;
    completedFourDayTaskIds: string[];
    completedRotationTaskInstanceKeys: Record<string, string>;
    // Conclave has two internal windows — keyed separately so each auto-clears correctly
    conclaveWeeklyResetKey: string;
    completedConclaveWeeklyTaskIds: string[];
    conclaveDailyResetKey: string;
    completedConclaveDailyTaskIds: string[];
    hiddenTaskIds: string[];
    netracellRuns: number;    // 0–5, clears with weekly monday reset
    dismissedAutoDailyResetKey?: string;
    dismissedAutoDailyTaskIds?: string[];
}

// ConclaveSubBucket drives the internal split inside the Conclave tab panel
export type ConclaveSubBucket = "conclave_daily" | "conclave_weekly";

export type TaskDef = {
    id: string;
    label: string;
    bucket: Bucket;
    /** For conclave tasks only — which internal sub-bucket they belong to */
    conclaveSub?: ConclaveSubBucket;
    description: string;
    isFactionStanding?: boolean;
    factionSyndicateId?: string;
    prereqIds?: string[];
    usesDynamicInstance?: boolean;
    isVisible?: (ctx: { completedPrereqs: Record<string, boolean>; syndicates: SyndicateState[] }) => boolean;
};

export type TaskRenderState = "pending" | "completed" | "auto_blocked";
export type TrackerLayoutMode = "tracker" | "calendar";
export type CalendarScale = "day" | "week" | "month";

// ─── Constants ─────────────────────────────────────────────────────────────────

export const LS_KEY = "wfpt:resetChecklist";
export const EMPTY_WORLD_STATE_ACTIVITY_INSTANCES: string[] = [];

export const RELAY_FACTION_IDS = new Set<SyndicateId>([
    SY.STEEL_MERIDIAN, SY.ARBITERS_OF_HEXIS, SY.CEPHALON_SUDA,
    SY.THE_PERRIN_SEQUENCE, SY.RED_VEIL, SY.NEW_LOKA,
]);

export const TASK_DAILY_ALLOWANCE_KEY: Record<string, string> = {
    focus_daily_cap: "DailyFocus",
    standing_steel_meridian: "DailyAffiliation",
    standing_arbiters: "DailyAffiliation",
    standing_suda: "DailyAffiliation",
    standing_perrin: "DailyAffiliation",
    standing_red_veil: "DailyAffiliation",
    standing_new_loka: "DailyAffiliation",
    standing_ostron: "DailyAffiliationCetus",
    standing_the_quills: "DailyAffiliationQuills",
    standing_solaris: "DailyAffiliationSolaris",
    standing_vox_solaris: "DailyAffiliationVox",
    standing_ventkids: "DailyAffiliationVentkids",
    standing_entrati: "DailyAffiliationEntrati",
    standing_cavia: "DailyAffiliationCavia",
    standing_necraloid: "DailyAffiliationNecraloid",
    standing_the_holdfasts: "DailyAffiliationZariman",
    standing_the_hex: "DailyAffiliationHex",
    standing_fornax_alliance: "DailyAffiliationTaufornax",
    standing_cleaving_glaive: "DailyAffiliationGlaive",
    standing_cephalon_simaris: "DailyAffiliationLibrary",
};

export const NETRACELLS_TASK_ID = "netracells";
export const TEMPORAL_ARCHIMEDEA_TASK_ID = "temporal_archimedea";

// Window lengths for urgency colouring on the timer card.
// For "conclave" we use the shorter daily window so the card colour is driven
// by whichever deadline is most imminent.
export const WINDOW_MS: Record<Bucket, number> = {
    primary_daily: 86_400_000,
    eight_hour: 28_800_000,
    secondary_daily: 86_400_000,
    weekly_monday: 604_800_000,
    four_day: 345_600_000,
    rotation: 21_600_000,
    conclave: 86_400_000,
};

export const BUCKET_LABEL: Record<Bucket, string> = {
    primary_daily: "Daily Reset",
    eight_hour: "8-Hour Rotations",
    secondary_daily: "Morning Reset",
    weekly_monday: "Weekly Reset",
    four_day: "Long Rotations",
    rotation: "Live Rotations",
    conclave: "Conclave",
};

export const BUCKET_ORDER: Bucket[] = [
    "primary_daily", "eight_hour", "secondary_daily", "weekly_monday", "four_day", "rotation", "conclave",
];

// For non-conclave buckets only — conclave uses two separate key pairs below.
export const COMPLETED_KEY: Partial<Record<Bucket, keyof RCState>> = {
    primary_daily: "completedPrimaryDailyTaskIds",
    eight_hour: "completedEightHourTaskIds",
    secondary_daily: "completedSecondaryDailyTaskIds",
    weekly_monday: "completedWeeklyMondayTaskIds",
    four_day: "completedFourDayTaskIds",
};

export const RESET_KEY: Partial<Record<Bucket, keyof RCState>> = {
    primary_daily: "primaryDailyResetKey",
    eight_hour: "eightHourResetKey",
    secondary_daily: "secondaryDailyResetKey",
    weekly_monday: "weeklyMondayResetKey",
    four_day: "fourDayResetKey",
};

// Baro anchor — 2026-03-20T13:00:00Z, every 14 days, available 48 h
export const BARO_ANCHOR_MS = Date.UTC(2026, 2, 20, 13, 0, 0); // month is 0-indexed
export const BARO_PERIOD_MS = 14 * 86_400_000;
export const BARO_WINDOW_MS = 2 * 86_400_000;

export const URG_COUNTDOWN: Record<string, string> = { safe: "text-emerald-400", warn: "text-amber-400", crit: "text-red-400" };
export const URG_BAR: Record<string, string> = { safe: "bg-emerald-500", warn: "bg-amber-500", crit: "bg-red-500" };
export const URG_BORDER_L: Record<string, string> = { safe: "border-l-emerald-600", warn: "border-l-amber-600", crit: "border-l-red-600" };
export const URG_TITLE: Record<string, string> = { safe: "text-emerald-400", warn: "text-amber-400", crit: "text-red-400" };

// ─── Task definitions ──────────────────────────────────────────────────────────

export const ALL_TASKS: TaskDef[] = [
    // ── Primary Daily — 00:00 UTC ──────────────────────────────────────────────
    { id: "daily_tribute", label: "Daily Tribute", bucket: "primary_daily", description: "Claim the daily login reward." },
    { id: "daily_first_win", label: "Daily First Win Bonus", bucket: "primary_daily", description: "Doubled credits for first mission completed." },
    { id: "daily_trade_limit", label: "Daily Trade Limit", bucket: "primary_daily", description: "Use remaining trades before midnight UTC." },
    { id: "focus_daily_cap", label: "Focus Daily Cap", bucket: "primary_daily", description: "Spend today's Focus cap.", prereqIds: [PR.SECOND_DREAM] },

    // Relay faction standing — filtered to pledged faction(s) automatically
    { id: "standing_steel_meridian", label: "Steel Meridian", bucket: "primary_daily", description: "Use today's standing cap.", isFactionStanding: true, factionSyndicateId: SY.STEEL_MERIDIAN },
    { id: "standing_arbiters", label: "Arbiters of Hexis", bucket: "primary_daily", description: "Use today's standing cap.", isFactionStanding: true, factionSyndicateId: SY.ARBITERS_OF_HEXIS },
    { id: "standing_suda", label: "Cephalon Suda", bucket: "primary_daily", description: "Use today's standing cap.", isFactionStanding: true, factionSyndicateId: SY.CEPHALON_SUDA },
    { id: "standing_perrin", label: "Perrin Sequence", bucket: "primary_daily", description: "Use today's standing cap.", isFactionStanding: true, factionSyndicateId: SY.THE_PERRIN_SEQUENCE },
    { id: "standing_red_veil", label: "Red Veil", bucket: "primary_daily", description: "Use today's standing cap.", isFactionStanding: true, factionSyndicateId: SY.RED_VEIL },
    { id: "standing_new_loka", label: "New Loka", bucket: "primary_daily", description: "Use today's standing cap.", isFactionStanding: true, factionSyndicateId: SY.NEW_LOKA },

    // Open-world standing
    { id: "standing_ostron", label: "Ostrons", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_CETUS] },
    { id: "standing_the_quills", label: "The Quills", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_CETUS] },
    { id: "standing_solaris", label: "Solaris United", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_FORTUNA] },
    { id: "standing_vox_solaris", label: "Vox Solaris", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_FORTUNA, PR.SECOND_DREAM] },
    { id: "standing_ventkids", label: "Ventkids", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_FORTUNA] },
    { id: "standing_entrati", label: "Entrati", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_NECRALISK] },
    { id: "standing_cavia", label: "Cavia", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_SANCTUM] },
    { id: "standing_necraloid", label: "Necraloid", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_NECRALISK] },
    { id: "standing_the_holdfasts", label: "The Holdfasts", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_ZARIMAN] },
    { id: "standing_the_hex", label: "The Hex", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_HOLLVANIA] },
    { id: "standing_fornax_alliance", label: "Fornax Alliance", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.TAU_QUEST] },
    { id: "standing_cleaving_glaive", label: "Cleaving Glaive", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.TAU_QUEST] },
    { id: "standing_cephalon_simaris", label: "Cephalon Simaris", bucket: "primary_daily", description: "Use today's standing cap.", prereqIds: [PR.HUB_RELAY, PR.NEW_STRANGE] },

    { id: "nightwave_daily", label: "Nightwave Daily Acts", bucket: "primary_daily", description: "Complete today's Nightwave daily acts." },
    { id: "steel_path_incursions", label: "Steel Path Incursions", bucket: "primary_daily", description: "Finish the day's Steel Path Incursions." },
    { id: "simaris_daily_synthesis", label: "Simaris Daily Synthesis", bucket: "primary_daily", description: "Complete today's Cephalon Simaris synthesis target.", prereqIds: [PR.HUB_RELAY, PR.NEW_STRANGE] },
    { id: "darvo_daily_deal", label: "Darvo Daily Deal", bucket: "primary_daily", description: "Review today's Darvo Deal before it rotates." },
    { id: "k_drive_races", label: "K-Drive Races", bucket: "primary_daily", description: "Check today's active K-Drive races.", prereqIds: [PR.HUB_FORTUNA] },
    { id: "argon_decay", label: "Argon Crystal Check", bucket: "primary_daily", description: "Spend Argon before daily decay if needed." },
    { id: "circuit_stage_bonus", label: "Circuit Stage Bonus", bucket: "primary_daily", description: "Get today's Circuit 4-stage bonus.", prereqIds: [PR.DUVIRI_PARADOX] },
    { id: "kim_daily", label: "KIM Daily Conversations", bucket: "primary_daily", description: "Check new daily KIM messages from Hex members and Roundtable contacts.", prereqIds: [PR.THE_HEX] },

    // Vendor Reset
    { id: "acrithis_daily", label: "Acrithis Daily", bucket: "primary_daily", description: "Check current daily Duviri shop offerings.", prereqIds: [PR.DUVIRI_PARADOX] },
    { id: "grandmother_daily", label: "Grandmother Daily", bucket: "primary_daily", description: "Check current daily Mend the Family shop offerings.", prereqIds: [PR.DUVIRI_PARADOX] },
    { id: "ticker_daily", label: "Ticker Daily", bucket: "primary_daily", description: "Check current daily Railjack Crew hire offerings.", prereqIds: [PR.DUVIRI_PARADOX] },
    { id: "lyon_daily", label: "Lyon Daily", bucket: "primary_daily", description: "Check current daily furniture shop offerings.", prereqIds: [PR.DUVIRI_PARADOX] },
    { id: "marie_daily", label: "Marie Daily", bucket: "primary_daily", description: "Check current daily Antique Mods and Tektolyst Artifact Arcanes shop offerings.", prereqIds: [PR.DUVIRI_PARADOX] },

    // ── 8-hour Rotation ────────────────────────────────────────────
    { id: "nightmare_missions", label: "Nightmare Missions", bucket: "eight_hour", description: "Run the current Nightmare Missions before the next 8-hour rotation." },

    // ── Secondary Daily — 16:00 UTC ────────────────────────────────────────────
    { id: "sortie_set", label: "Sortie Mission Set", bucket: "secondary_daily", description: "Complete today's Sortie before missions rotate." },
    { id: "syndicate_missions", label: "Syndicate Daily Missions", bucket: "secondary_daily", description: "Finish the current Syndicate mission set." },

    // ── Weekly — Monday 00:00 UTC ──────────────────────────────────────────────
    { id: "archon_hunt", label: "Archon Hunt", bucket: "weekly_monday", description: "Complete this week's Archon Hunt.", prereqIds: [PR.NEW_WAR] },
    { id: NETRACELLS_TASK_ID, label: "Netracells (5 runs)", bucket: "weekly_monday", description: "Use this week's Netracell reward runs. Shares the 5-run Search Pulse pool with Deep Archimedea and Temporal Archimedea.", prereqIds: [PR.WHISPERS_WALL] },
    {
        id: "deep_archimedea",
        label: "Deep Archimedea",
        bucket: "weekly_monday",
        description: "Complete this week's Deep Archimedea.",
        prereqIds: [PR.WHISPERS_WALL],
        isVisible: ({ completedPrereqs, syndicates }) => {
            if (!completedPrereqs[PR.WHISPERS_WALL]) return false;
            return (syndicates.find((s) => s.id === SY.CAVIA)?.rank ?? 0) >= 5;
        },
    },
    { id: "circuit_reward_track", label: "Circuit Reward Track", bucket: "weekly_monday", description: "Push weekly Circuit reward track.", prereqIds: [PR.DUVIRI_PARADOX] },
    { id: "circuit_incarnon", label: "Circuit Incarnon Genesis", bucket: "weekly_monday", description: "Use current weekly Incarnon rotation.", prereqIds: [PR.DUVIRI_PARADOX] },
    { id: "nightwave_weekly", label: "Nightwave Weekly Acts", bucket: "weekly_monday", description: "Complete this week's Nightwave weekly acts." },
    { id: "nightwave_elite", label: "Nightwave Elite Weekly", bucket: "weekly_monday", description: "Complete this week's Nightwave elite acts." },
    { id: "nightwave_cred_offerings", label: "Nightwave Cred Offerings", bucket: "weekly_monday", description: "Review this week's Nightwave Cred offerings." },
    { id: "helminth_invigoration", label: "Helminth Invigoration", bucket: "weekly_monday", description: "Use the current weekly Helminth Invigoration.", prereqIds: [PR.SEGMENT_HELMINTH_INVIGORATION] },
    { id: "steel_path_honors", label: "Steel Path Honors", bucket: "weekly_monday", description: "Check or buy this week's Steel Path Honors." },
    { id: "cavalero_incarnon_market", label: "Cavalero Incarnon Market", bucket: "weekly_monday", description: "Review Cavalero's weekly Incarnon stock.", prereqIds: [PR.HUB_ZARIMAN] },
    { id: "palladino_weekly", label: "Palladino — Iron Wake", bucket: "weekly_monday", description: "Check this week's Palladino offerings." },
    { id: "yonta_weekly", label: "Yonta — Weekly Kuva", bucket: "weekly_monday", description: "Claim Yonta's weekly Kuva purchase.", prereqIds: [PR.HUB_ZARIMAN] },
    {
        id: "bird3_weekly",
        label: "Bird-3 — Archon Shard",
        bucket: "weekly_monday",
        description: "Check Bird-3's weekly shard purchase. Requires Cavia rank 5 (Family).",
        prereqIds: [PR.HUB_SANCTUM],
        isVisible: ({ completedPrereqs, syndicates }) => {
            if (!completedPrereqs[PR.HUB_SANCTUM]) return false;
            return (syndicates.find((s) => s.id === SY.CAVIA)?.rank ?? 0) >= 5;
        },
    },
    { id: "acrithis_weekly", label: "Acrithis Weekly Shop", bucket: "weekly_monday", description: "Review the weekly Acrithis inventory.", prereqIds: [PR.DUVIRI_PARADOX] },
    { id: "break_narmer", label: "Break Narmer (Kahl)", bucket: "weekly_monday", description: "Complete the weekly Kahl mission.", prereqIds: [PR.VEILBREAKER] },
    { id: "maroo", label: "Maroo — Ayatan Hunt", bucket: "weekly_monday", description: "Run the weekly Ayatan Treasure Hunt." },
    { id: "help_clem", label: "Help Clem", bucket: "weekly_monday", description: "Run the weekly Help Clem mission." },
    { id: "the_descendia_normal", label: "The Descendia (Normal)", bucket: "weekly_monday", description: "Complete this week's Normal Descendia run. Separate reward table from Steel Path.", prereqIds: [PR.THE_OLD_PEACE] },
    { id: "the_descendia_sp", label: "The Descendia (Steel Path)", bucket: "weekly_monday", description: "Complete this week's Steel Path Descendia run. Separate reward table from Normal.", prereqIds: [PR.THE_OLD_PEACE] },
    { id: "kaya_weekly", label: "Kaya — Weekly Arcane", bucket: "weekly_monday", description: "Check Kaya's weekly Arcane Enhancement offering.", prereqIds: [PR.THE_HEX] },
    {
        id: TEMPORAL_ARCHIMEDEA_TASK_ID,
        label: "Temporal Archimedea",
        bucket: "weekly_monday",
        description: "Complete this week's Temporal Archimedea. Uses the shared 5-run Search Pulse pool with Netracells and Deep Archimedea.",
        prereqIds: [PR.THE_HEX],
        isVisible: ({ completedPrereqs, syndicates }) => {
            if (!completedPrereqs[PR.THE_HEX]) return false;
            return (syndicates.find((s) => s.id === SY.THE_HEX)?.rank ?? 0) >= 5;
        },
    },
    { id: "calendar_1999", label: "1999 Calendar Season", bucket: "weekly_monday", description: "Check weekly calendar To Do tasks, prize selection, and Hex Override choices.", prereqIds: [PR.THE_HEX] },

    // ── Four-day rotations — 00:00 UTC cadence ────────────────────────────────
    { id: "ergo_glast_tenet_rotation", label: "Ergo Glast Tenet Rotation", bucket: "four_day", description: "Review Ergo Glast's current Tenet weapon rotation.", prereqIds: [PR.HUB_RELAY] },
    // Eleanor resets 24h after Ergo Glast — uses a separate anchor (+1 day) tracked via dynamic instance key.
    { id: "eleanor_coda_rotation", label: "Eleanor Coda Rotation", bucket: "four_day", description: "Review the current Coda weapon rotation.", prereqIds: [PR.HUB_HOLLVANIA], usesDynamicInstance: true },

    // ── World-state rotations — driven by live expiry, not fixed UTC boundaries ──
    { id: "ostrons_bounties", label: "Ostrons Bounties", bucket: "rotation", description: "Check the current Plains bounty board before it rotates.", usesDynamicInstance: true, prereqIds: [PR.HUB_CETUS] },
    { id: "solaris_bounties", label: "Solaris United Bounties", bucket: "rotation", description: "Check the current Orb Vallis bounty board before it rotates.", usesDynamicInstance: true, prereqIds: [PR.HUB_FORTUNA] },
    { id: "entrati_bounties", label: "Entrati Bounties", bucket: "rotation", description: "Check the current Cambion Drift bounty board before it rotates.", usesDynamicInstance: true, prereqIds: [PR.HUB_NECRALISK] },
    { id: "holdfasts_bounties", label: "Holdfasts Bounties", bucket: "rotation", description: "Check the current Zariman bounty board before it rotates.", usesDynamicInstance: true, prereqIds: [PR.HUB_ZARIMAN] },
    { id: "cavia_bounties", label: "Cavia Bounties", bucket: "rotation", description: "Check the current Sanctum bounty board before it rotates.", usesDynamicInstance: true, prereqIds: [PR.HUB_SANCTUM] },
    { id: "hex_bounties", label: "The Hex Bounties", bucket: "rotation", description: "Check the current Höllvania bounty board before it rotates.", usesDynamicInstance: true, prereqIds: [PR.HUB_HOLLVANIA] },
    { id: "arbitration", label: "Arbitration", bucket: "rotation", description: "Use the current Arbitration before it rotates.", usesDynamicInstance: true },
    { id: "kuva_flood", label: "Kuva Flood", bucket: "rotation", description: "Run the current Kuva Flood before it rotates.", usesDynamicInstance: true },
    { id: "kuva_siphons", label: "Kuva Siphons", bucket: "rotation", description: "Check the current Kuva Siphon set before it rotates.", usesDynamicInstance: true },
    { id: "baro_visit", label: "Baro Ki'Teer", bucket: "rotation", description: "Review Baro Ki'Teer before his current visit or next arrival window changes.", usesDynamicInstance: true },
    { id: "varzia_rotation", label: "Varzia Rotation", bucket: "rotation", description: "Review the current Prime Resurgence rotation.", usesDynamicInstance: true },
    { id: "sentient_outpost", label: "Sentient Outpost", bucket: "rotation", description: "Run the current Sentient Outpost before it expires.", usesDynamicInstance: true },

    // ── Conclave — Daily 16:00 UTC ─────────────────────────────────────────────
    { id: "conclave_daily_standing", label: "Conclave Standing", bucket: "conclave", conclaveSub: "conclave_daily", description: "Use today's Conclave standing cap.", prereqIds: [PR.HUB_RELAY] },
    { id: "conclave_daily_challenges", label: "Conclave Daily Challenges", bucket: "conclave", conclaveSub: "conclave_daily", description: "Complete today's Conclave daily challenges.", prereqIds: [PR.HUB_RELAY] },

    // ── Conclave — Weekly Friday 00:00 UTC ────────────────────────────────────
    { id: "conclave_weekly_challenges", label: "Conclave Weekly Challenges", bucket: "conclave", conclaveSub: "conclave_weekly", description: "Finish this week's Conclave weekly challenges.", prereqIds: [PR.HUB_RELAY] },
];
