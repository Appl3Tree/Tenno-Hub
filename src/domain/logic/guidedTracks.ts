import { buildRouteHash } from "../../app/routeHash";
import { PREREQ_REGISTRY, type PrereqDef } from "../../catalog/prereqs/prereqRegistry";
import { PR, type PrereqId } from "../ids/prereqIds";
import type { PageKey } from "../models/userState";
import {
    TAU_PROLOGUE_PREREQUISITES,
    canRevealSpoilerRegion,
    type SpoilerRegion,
} from "./spoilerRegionAccess";

export const GUIDED_TRACK_STORAGE_KEY = "tnh.guidedTrack.v1";
export const REDACTED_STORY_LABEL = "Hidden story chapter";
export const REDACTED_STORY_SUMMARY =
    "Hidden story chapter — complete earlier story prerequisites or disable Spoiler Protection in Settings to reveal.";

export type GuidedTrackMode = "beginner" | "returning";

export type ReturningEraId =
    | "pre-second-dream"
    | "plains-fortuna"
    | "deimos-railjack"
    | "new-war-zariman"
    | "duviri-whispers"
    | "jade-1999"
    | "old-peace-tau";

export type GuidedFocusGoalId =
    | "story-unlocks"
    | "mastery-push"
    | "steel-path-prep"
    | "relics-primes";

export interface GuidedTrackState {
    mode: GuidedTrackMode;
    returningEraId: ReturningEraId;
    focusGoalId: GuidedFocusGoalId;
    dismissedBanner: boolean;
}

export const DEFAULT_GUIDED_TRACK_STATE: Readonly<GuidedTrackState> = {
    mode: "beginner",
    returningEraId: "new-war-zariman",
    focusGoalId: "story-unlocks",
    dismissedBanner: false,
};

interface BeginnerTrackStepDef {
    id: string;
    prereqId: PrereqId;
    fallbackTitle: string;
    summary: string;
    isSpoiler: boolean;
    prerequisitePrereqId: PrereqId | null;
    handbookArticleId: string;
}

const PREREQ_DEF_BY_ID: ReadonlyMap<string, PrereqDef> = new Map(
    PREREQ_REGISTRY.map((entry) => [entry.id, entry]),
);

const SPOILER_PREREQ_IDS: Readonly<Record<string, true>> = {
    [PR.SECOND_DREAM]: true,
    [PR.WAR_WITHIN]: true,
    [PR.CHAINS_HARROW]: true,
    [PR.APOSTASY]: true,
    [PR.SACRIFICE]: true,
    [PR.JUNCTION_EARTH_LUA]: true,
    [PR.KUVA_FORTRESS_ACCESS]: true,
    [PR.SYSTEM_ONKKO_VISITED]: true,
    [PR.AMP_MOTE]: true,
    [PR.SYSTEM_OPERATOR_AMP]: true,
    [PR.SEGMENT_PERSONAL_QUARTERS]: true,
    [PR.OCTAVIA_ANTHEM]: true,
    [PR.GLAST_GAMBIT]: true,
    [PR.SILVER_GROVE]: true,
    [PR.MASK_REVENANT]: true,
    [PR.ACTIVITY_KUVA_LICH]: true,
    [PR.CHIMERA_PROLOGUE]: true,
    [PR.ERRA]: true,
    [PR.PRELUDE_TO_WAR]: true,
    [PR.NEW_WAR]: true,
    [PR.VEILBREAKER]: true,
    [PR.JADE_SHADOWS]: true,
    [PR.JADE_SHADOWS_CONSTELLATIONS]: true,
    [PR.SYSTEM_URANUS_PROXIMA]: true,
    [PR.SEGMENT_HELMINTH_ARCHON_SHARD]: true,
    [PR.DUVIRI_PARADOX]: true,
    [PR.ANGELS_ZARIMAN]: true,
    [PR.HUB_ZARIMAN]: true,
    [PR.WHISPERS_WALL]: true,
    [PR.HUB_SANCTUM]: true,
    [PR.ACTIVITY_NETRACELLS]: true,
    [PR.SEGMENT_MELEE_UPGRADE]: true,
    [PR.SEGMENT_HELMINTH_COALESCENT]: true,
    [PR.THE_LOTUS_EATERS]: true,
    [PR.THE_HEX]: true,
    [PR.HUB_HOLLVANIA]: true,
    [PR.SYSTEM_HEX_ALL_LIKED]: true,
    [PR.THE_HEX_FINALE]: true,
    [PR.ACTIVITY_TECHNOCYTE_CODA]: true,
    [PR.THE_OLD_PEACE]: true,
    [PR.TAU_PROLOGUE]: true,
    [PR.TAU_PROLOGUE_LUA]: true,
    [PR.TAU_PROLOGUE_VESSEL]: true,
    [PR.TAU_PROLOGUE_ERIS_MORTEM]: true,
    [PR.TAU_QUEST]: true,
};

function getPrereqLabel(prereqId: PrereqId, fallback?: string): string {
    return PREREQ_DEF_BY_ID.get(prereqId)?.label ?? fallback ?? prereqId;
}

function getRegistryPrerequisites(prereqId: PrereqId): readonly PrereqId[] {
    return PREREQ_DEF_BY_ID.get(prereqId)?.prerequisites ?? [];
}

function isPrereqSpoilerRedacted(
    prereqId: PrereqId,
    completedPrereqs: Readonly<Record<string, boolean>>,
    spoilerProtection: boolean,
): boolean {
    if (!spoilerProtection || !SPOILER_PREREQ_IDS[prereqId]) return false;
    if (prereqId === PR.DUVIRI_PARADOX) {
        return !canRevealSpoilerRegion("duviri", completedPrereqs, true);
    }
    if (prereqId === PR.TAU_QUEST || (TAU_PROLOGUE_PREREQUISITES as readonly string[]).includes(prereqId)) {
        return !canRevealSpoilerRegion("tau", completedPrereqs, true);
    }
    if (completedPrereqs[prereqId] === true) return false;
    const directPrereqs = getRegistryPrerequisites(prereqId);
    if (directPrereqs.length > 0 && directPrereqs.every((id) => completedPrereqs[id] === true)) {
        return false;
    }
    return true;
}

export const BEGINNER_TRACK_STEPS: readonly BeginnerTrackStepDef[] = [
    {
        id: "awakening",
        prereqId: PR.AWAKENING,
        fallbackTitle: "Awakening",
        summary: "Complete the opening tutorial mission and select your starter Warframe.",
        isSpoiler: false,
        prerequisitePrereqId: null,
        handbookArticleId: "quick-start-faq",
    },
    {
        id: "vors-prize",
        prereqId: PR.VORS_PRIZE,
        fallbackTitle: "Vor's Prize",
        summary: "Restore your Orbiter segments (Foundry, Arsenal, Mods) and unlock the Star Chart.",
        isSpoiler: false,
        prerequisitePrereqId: PR.AWAKENING,
        handbookArticleId: "quick-start-faq",
    },
    {
        id: "once-awake",
        prereqId: PR.ONCE_AWAKE,
        fallbackTitle: "Once Awake",
        summary: "Push through the early Junctions to Mercury and learn mission fundamentals.",
        isSpoiler: false,
        prerequisitePrereqId: PR.VORS_PRIZE,
        handbookArticleId: "quest-order",
    },
    {
        id: "archwing",
        prereqId: PR.ARCHWING,
        fallbackTitle: "The Archwing",
        summary: "Build your Odonata Archwing to open space combat, Uranus underwater tiles, and open-world flight.",
        isSpoiler: false,
        prerequisitePrereqId: PR.ONCE_AWAKE,
        handbookArticleId: "quest-order",
    },
    {
        id: "natah",
        prereqId: PR.NATAH,
        fallbackTitle: "Natah",
        summary: "Begin the main cinematic quest spine after completing The Archwing.",
        isSpoiler: false,
        prerequisitePrereqId: PR.ARCHWING,
        handbookArticleId: "quest-order",
    },
    {
        id: "second-dream",
        prereqId: PR.SECOND_DREAM,
        fallbackTitle: "The Second Dream",
        summary: "Unlock Lua, Focus schools, and the next major layer of Warframe progression.",
        isSpoiler: true,
        prerequisitePrereqId: PR.NATAH,
        handbookArticleId: "quest-order",
    },
    {
        id: "war-within",
        prereqId: PR.WAR_WITHIN,
        fallbackTitle: "The War Within",
        summary: "Open the Kuva Fortress, daily Sorties, Kuva Liches, and expanded Focus progression.",
        isSpoiler: true,
        prerequisitePrereqId: PR.SECOND_DREAM,
        handbookArticleId: "quest-order",
    },
    {
        id: "new-war",
        prereqId: PR.NEW_WAR,
        fallbackTitle: "The New War",
        summary: "Complete the centerpiece cinematic saga to unlock post-war systems, Veilbreaker, and Zariman.",
        isSpoiler: true,
        prerequisitePrereqId: PR.WAR_WITHIN,
        handbookArticleId: "quest-order",
    },
    {
        id: "angels-zariman",
        prereqId: PR.ANGELS_ZARIMAN,
        fallbackTitle: "Angels of the Zariman",
        summary: "Reach the Chrysalith hub, Holdfasts syndicate, and Zariman Incarnon weapons.",
        isSpoiler: true,
        prerequisitePrereqId: PR.NEW_WAR,
        handbookArticleId: "quest-order",
    },
    {
        id: "whispers-walls",
        prereqId: PR.WHISPERS_WALL,
        fallbackTitle: "Whispers in the Walls",
        summary: "Unlock Sanctum Anatomica, Cavia standing, Melee Arcanes, and Netracells (Deep Archimedea also requires Cavia Rank 5).",
        isSpoiler: true,
        prerequisitePrereqId: PR.NEW_WAR,
        handbookArticleId: "archimedea-weekly-loops",
    },
    {
        id: "the-hex",
        prereqId: PR.THE_HEX,
        fallbackTitle: "The Hex",
        summary: "Enter Höllvania (Warframe: 1999), Hex relationships, and Technocyte Coda (Temporal Archimedea also requires The Hex Rank 5).",
        isSpoiler: true,
        prerequisitePrereqId: PR.THE_LOTUS_EATERS,
        handbookArticleId: "hex-relationships",
    },
    {
        id: "the-old-peace",
        prereqId: PR.THE_OLD_PEACE,
        fallbackTitle: "The Old Peace",
        summary: "Access the Dark Refractory and Descendia weekly progression.",
        isSpoiler: true,
        prerequisitePrereqId: PR.THE_LOTUS_EATERS,
        handbookArticleId: "quest-order",
    },
];

function resolveRevealedPrerequisite(
    targetPrereqId: PrereqId | null,
    completedPrereqs: Readonly<Record<string, boolean>>,
    spoilerProtection: boolean,
): PrereqId | null {
    if (!targetPrereqId) return null;
    const queue: PrereqId[] = [targetPrereqId];
    const visited = new Set<string>();
    while (queue.length > 0) {
        const current = queue.shift()!;
        if (visited.has(current)) continue;
        visited.add(current);
        if (!isPrereqSpoilerRedacted(current, completedPrereqs, spoilerProtection)) {
            return current;
        }
        const directPrereqs = getRegistryPrerequisites(current);
        const incomplete = directPrereqs.filter((id) => completedPrereqs[id] !== true);
        const nextCandidates = incomplete.length > 0 ? incomplete : directPrereqs;
        for (const candidate of nextCandidates) {
            if (!visited.has(candidate)) {
                queue.push(candidate);
            }
        }
    }
    return PR.NATAH;
}

export interface BeginnerTrackStepProgress {
    id: string;
    prereqId: PrereqId;
    order: number;
    completed: boolean;
    isNext: boolean;
    isSpoiler: boolean;
    isRedacted: boolean;
    displayTitle: string;
    displaySummary: string;
    prereqHref: string;
    prerequisitePrereqId: PrereqId | null;
    prerequisiteLabel: string | null;
    prerequisiteHref: string | null;
    handbookArticleId: string | null;
    handbookHref: string | null;
}

export interface BeginnerTrackProgress {
    steps: BeginnerTrackStepProgress[];
    completedCount: number;
    totalCount: number;
    remainingCount: number;
    percentComplete: number;
    nextStep: BeginnerTrackStepProgress | null;
}

export function buildBeginnerTrackProgress(
    completedPrereqs: Readonly<Record<string, boolean>>,
    spoilerProtection: boolean,
    fromPage: PageKey = "dashboard",
): BeginnerTrackProgress {
    let nextAssigned = false;
    let completedCount = 0;

    const steps: BeginnerTrackStepProgress[] = BEGINNER_TRACK_STEPS.map((step, index) => {
        const completed = Boolean(completedPrereqs[step.prereqId]);
        if (completed) completedCount += 1;

        const isNext = !completed && !nextAssigned;
        if (isNext) nextAssigned = true;

        const isRedacted = step.isSpoiler && isPrereqSpoilerRedacted(step.prereqId, completedPrereqs, spoilerProtection);
        const directPrereqs = getRegistryPrerequisites(step.prereqId);
        const primaryBlocker = directPrereqs.find((id) => completedPrereqs[id] !== true)
            ?? directPrereqs[0]
            ?? step.prerequisitePrereqId;
        const revealedPrereqId = primaryBlocker
            ? resolveRevealedPrerequisite(primaryBlocker, completedPrereqs, spoilerProtection)
            : null;
        const revealedPrereqLabel = revealedPrereqId ? getPrereqLabel(revealedPrereqId) : null;
        const revealedPrereqHref = revealedPrereqId
            ? buildRouteHash("prereqs", { focus: revealedPrereqId, from: fromPage })
            : null;

        const focusTargetId = isRedacted ? (revealedPrereqId ?? PR.NATAH) : step.prereqId;
        const canonicalTitle = getPrereqLabel(step.prereqId, step.fallbackTitle);

        return {
            id: step.id,
            prereqId: step.prereqId,
            order: index + 1,
            completed,
            isNext,
            isSpoiler: step.isSpoiler,
            isRedacted,
            displayTitle: isRedacted ? REDACTED_STORY_LABEL : canonicalTitle,
            displaySummary: isRedacted ? REDACTED_STORY_SUMMARY : step.summary,
            prereqHref: buildRouteHash("prereqs", { focus: focusTargetId, from: fromPage }),
            prerequisitePrereqId: revealedPrereqId,
            prerequisiteLabel: revealedPrereqLabel,
            prerequisiteHref: revealedPrereqHref,
            handbookArticleId: isRedacted ? null : step.handbookArticleId,
            handbookHref: isRedacted
                ? null
                : buildRouteHash("handbook", { article: step.handbookArticleId, from: fromPage }),
        };
    });

    const totalCount = steps.length;
    const remainingCount = totalCount - completedCount;
    const percentComplete = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
    const nextStep = steps.find((step) => step.isNext) ?? null;

    return {
        steps,
        completedCount,
        totalCount,
        remainingCount,
        percentComplete,
        nextStep,
    };
}

export interface ReturningPlayerEra {
    id: ReturningEraId;
    order: number;
    label: string;
    safeLabel: string;
    timeframe: string;
    summary: string;
    revealPrereqIds?: readonly PrereqId[];
    revealSpoilerRegion?: SpoilerRegion;
}

export const RETURNING_PLAYER_ERAS: readonly ReturningPlayerEra[] = [
    {
        id: "pre-second-dream",
        order: 0,
        label: "Pre-Second Dream",
        safeLabel: "Early Star Chart (Pre-2016)",
        timeframe: "2013–2015 · Pre-U18",
        summary: "Void Keys era before the cinematic story spine and open worlds.",
        revealPrereqIds: [PR.SECOND_DREAM],
    },
    {
        id: "plains-fortuna",
        order: 1,
        label: "Plains & Fortuna",
        safeLabel: "Open Worlds Era (2017–2019)",
        timeframe: "2017–2018 · U22–U24",
        summary: "Open-world bounties on Earth and Venus before Railjack and Deimos.",
    },
    {
        id: "deimos-railjack",
        order: 2,
        label: "Railjack & Deimos",
        safeLabel: "Railjack & Infested Open World (2020)",
        timeframe: "2019–2020 · U26–U29",
        summary: "Empyrean, Kuva Liches, Helminth, and Steel Path introduction.",
    },
    {
        id: "new-war-zariman",
        order: 3,
        label: "New War & Zariman",
        safeLabel: "Major Story Arc & Ship Hub (2021–2022)",
        timeframe: "2021–2022 · U31–U32",
        summary: "Post-New War hubs, Zariman Incarnons, and Archon Hunts.",
        revealPrereqIds: [PR.NEW_WAR, PR.ANGELS_ZARIMAN],
    },
    {
        id: "duviri-whispers",
        order: 4,
        label: "Duviri & Whispers",
        safeLabel: "Update 33–35 Era (2023)",
        timeframe: "2023 · U33–U35",
        summary: "The Circuit, Incarnon Genesis, Sanctum Anatomica, and Netracells.",
        revealPrereqIds: [PR.WHISPERS_WALL],
        revealSpoilerRegion: "duviri",
    },
    {
        id: "jade-1999",
        order: 5,
        label: "Jade Shadows & 1999",
        safeLabel: "Update 36–38 Era (2024–2025)",
        timeframe: "2024–2025 · U36–U38",
        summary: "Damage/Armor rework, Höllvania, The Hex, and Technocyte Coda.",
        revealPrereqIds: [PR.JADE_SHADOWS, PR.THE_HEX],
    },
    {
        id: "old-peace-tau",
        order: 6,
        label: "The Old Peace",
        safeLabel: "Update 41–45 Era (2025–2026)",
        timeframe: "2025–2026 · U41+",
        summary: "Dark Refractory, Descendia, and the latest frontier updates.",
        revealPrereqIds: [PR.THE_OLD_PEACE],
        revealSpoilerRegion: "tau",
    },
];

export function getReturningPlayerEraDisplayLabel(
    era: ReturningPlayerEra,
    completedPrereqs: Readonly<Record<string, boolean>>,
    spoilerProtection: boolean,
): string {
    if (!spoilerProtection) return era.label;
    const regionAllowed = era.revealSpoilerRegion
        ? canRevealSpoilerRegion(era.revealSpoilerRegion, completedPrereqs, true)
        : true;
    const prereqsAllowed = era.revealPrereqIds
        ? era.revealPrereqIds.every((id) => completedPrereqs[id] === true)
        : true;
    return regionAllowed && prereqsAllowed ? era.label : era.safeLabel;
}

interface ReturningEraMilestoneDef {
    id: string;
    eraOrder: number;
    updateLabel: string;
    codexUpdate: string;
    category: "Story" | "Systems" | "Farming";
    title: string;
    summary: string;
    prereqId: PrereqId;
    revealAfterPrereqId: PrereqId | null;
    spoilerRegion?: SpoilerRegion;
    isSpoiler: boolean;
    handbookArticleId: string;
}

const RETURNING_ERA_MILESTONES: readonly ReturningEraMilestoneDef[] = [
    {
        id: "cinematic-story-focus",
        eraOrder: 1,
        updateLabel: "Update 18–19",
        codexUpdate: "18",
        category: "Story",
        title: "Cinematic Story Arc & Focus Schools",
        summary: "The Second Dream and The War Within introduce Lua, Focus trees, Sorties, and Kuva Fortress.",
        prereqId: PR.SECOND_DREAM,
        revealAfterPrereqId: PR.NATAH,
        isSpoiler: true,
        handbookArticleId: "quest-order",
    },
    {
        id: "open-worlds-cetus-fortuna",
        eraOrder: 1,
        updateLabel: "Update 22–24",
        codexUpdate: "22",
        category: "Farming",
        title: "Open Worlds: Cetus & Fortuna",
        summary: "Plains of Eidolon and Orb Vallis bring modular Zaws, Kitguns, Conservation, and open-world Syndicates.",
        prereqId: PR.HUB_CETUS,
        revealAfterPrereqId: null,
        isSpoiler: false,
        handbookArticleId: "syndicates-standing",
    },
    {
        id: "deimos-helminth-railjack",
        eraOrder: 2,
        updateLabel: "Update 26–29",
        codexUpdate: "29",
        category: "Systems",
        title: "Heart of Deimos, Helminth & Railjack",
        summary: "Subsume Warframe abilities via Helminth, build Necramechs and Railjacks, and hunt Kuva Liches.",
        prereqId: PR.HEART_OF_DEIMOS,
        revealAfterPrereqId: null,
        isSpoiler: false,
        handbookArticleId: "helminth-archon-incarnon",
    },
    {
        id: "steel-path-arbitrations",
        eraOrder: 2,
        updateLabel: "Update 28",
        codexUpdate: "28",
        category: "Farming",
        title: "The Steel Path & Arbitrations",
        summary: "Hard-mode Star Chart with +100% resource/mod drop chance, Weapon Arcanes, and Galvanized Mods.",
        prereqId: PR.ACTIVITY_STEEL_PATH,
        revealAfterPrereqId: null,
        isSpoiler: false,
        handbookArticleId: "star-chart-steel-path",
    },
    {
        id: "new-war-zariman-incarnons",
        eraOrder: 3,
        updateLabel: "Update 31",
        codexUpdate: "31",
        category: "Story",
        title: "The New War & Zariman Incarnons",
        summary: "Major story climax unlocking the Chrysalith hub, Holdfasts, and evolving Incarnon weapons.",
        prereqId: PR.NEW_WAR,
        revealAfterPrereqId: PR.WAR_WITHIN,
        isSpoiler: true,
        handbookArticleId: "quest-order",
    },
    {
        id: "veilbreaker-archon-shards",
        eraOrder: 3,
        updateLabel: "Update 32",
        codexUpdate: "32",
        category: "Systems",
        title: "Veilbreaker & Archon Shards",
        summary: "Weekly Archon Hunts award permanent Warframe stat shards socketed through the Helminth.",
        prereqId: PR.VEILBREAKER,
        revealAfterPrereqId: PR.NEW_WAR,
        isSpoiler: true,
        handbookArticleId: "helminth-archon-incarnon",
    },
    {
        id: "duviri-circuit-genesis",
        eraOrder: 4,
        updateLabel: "Update 33",
        codexUpdate: "33",
        category: "Farming",
        title: "The Duviri Paradox & The Circuit",
        summary: "Weekly Warframe blueprint tracks on Normal Circuit and Incarnon Genesis adapters on Steel Path Circuit.",
        prereqId: PR.DUVIRI_PARADOX,
        revealAfterPrereqId: PR.JUNCTION_SATURN_URANUS,
        spoilerRegion: "duviri",
        isSpoiler: true,
        handbookArticleId: "helminth-archon-incarnon",
    },
    {
        id: "whispers-netracells-archimedea",
        eraOrder: 4,
        updateLabel: "Update 35",
        codexUpdate: "35",
        category: "Systems",
        title: "Whispers in the Walls & Deep Archimedea",
        summary: "Sanctum Anatomica adds Melee Arcanes, Coalescent Archon Shard fusion, and Netracells (Deep Archimedea unlocks at Cavia Rank 5).",
        prereqId: PR.WHISPERS_WALL,
        revealAfterPrereqId: PR.NEW_WAR,
        isSpoiler: true,
        handbookArticleId: "archimedea-weekly-loops",
    },
    {
        id: "damage-armor-rework",
        eraOrder: 5,
        updateLabel: "Update 36",
        codexUpdate: "36",
        category: "Systems",
        title: "Enemy Armor Cap & Status Rework",
        summary: "Enemy armor is capped at 2,700 (90% DR), faction resistances are streamlined, and Blast/Cold/Magnetic were overhauled.",
        prereqId: PR.VORS_PRIZE,
        revealAfterPrereqId: null,
        isSpoiler: false,
        handbookArticleId: "damage-modding",
    },
    {
        id: "warframe-1999-hex-coda",
        eraOrder: 5,
        updateLabel: "Update 38",
        codexUpdate: "38",
        category: "Story",
        title: "Warframe: 1999, The Hex & Technocyte Coda",
        summary: "Höllvania missions, Hex KIM relationships, 1999 Calendar rewards, and Technocyte Coda (Temporal Archimedea unlocks at The Hex Rank 5).",
        prereqId: PR.THE_HEX,
        revealAfterPrereqId: PR.THE_LOTUS_EATERS,
        isSpoiler: true,
        handbookArticleId: "hex-relationships",
    },
    {
        id: "old-peace-dark-refractory",
        eraOrder: 6,
        updateLabel: "Update 41",
        codexUpdate: "41",
        category: "Story",
        title: "The Old Peace & Dark Refractory",
        summary: "New story chapter opening the Dark Refractory and weekly Descendia runs.",
        prereqId: PR.THE_OLD_PEACE,
        revealAfterPrereqId: PR.THE_LOTUS_EATERS,
        isSpoiler: true,
        handbookArticleId: "quest-order",
    },
    {
        id: "tau-frontier-prologue",
        eraOrder: 7,
        updateLabel: "Update 45",
        codexUpdate: "45",
        category: "Story",
        title: "Prologue to Tau & The Tau Frontier",
        summary: "Multi-chapter prologue culminating in Railjack Reliquary Drive preparation and Tau System access.",
        prereqId: PR.TAU_QUEST,
        revealAfterPrereqId: PR.THE_OLD_PEACE,
        spoilerRegion: "tau",
        isSpoiler: true,
        handbookArticleId: "quest-order",
    },
];

export interface ReturningDiffMilestone {
    id: string;
    eraOrder: number;
    updateLabel: string;
    category: "Story" | "Systems" | "Farming";
    completed: boolean;
    isSpoiler: boolean;
    isRedacted: boolean;
    displayTitle: string;
    displaySummary: string;
    prereqId: PrereqId;
    prereqLabel: string;
    prereqHref: string;
    handbookArticleId: string | null;
    handbookHref: string | null;
    codexHref: string | null;
}

export interface ReturningPlayerDiff {
    era: ReturningPlayerEra;
    eraDisplayLabel: string;
    milestones: ReturningDiffMilestone[];
    completedCount: number;
    remainingCount: number;
}

const ERA_BY_ID: ReadonlyMap<ReturningEraId, ReturningPlayerEra> = new Map(
    RETURNING_PLAYER_ERAS.map((era) => [era.id, era]),
);

export function buildReturningPlayerDiff(
    eraId: ReturningEraId,
    completedPrereqs: Readonly<Record<string, boolean>>,
    spoilerProtection: boolean,
    fromPage: PageKey = "dashboard",
): ReturningPlayerDiff {
    const era = ERA_BY_ID.get(eraId) ?? RETURNING_PLAYER_ERAS[3]!;
    const matching = RETURNING_ERA_MILESTONES.filter((m) => m.eraOrder > era.order);

    let completedCount = 0;
    const milestones: ReturningDiffMilestone[] = matching.map((m) => {
        const completed = Boolean(completedPrereqs[m.prereqId]);
        if (completed) completedCount += 1;

        const isRedacted = m.spoilerRegion
            ? !canRevealSpoilerRegion(m.spoilerRegion, completedPrereqs, spoilerProtection)
            : Boolean(m.isSpoiler && isPrereqSpoilerRedacted(m.prereqId, completedPrereqs, spoilerProtection));

        const directPrereqs = getRegistryPrerequisites(m.prereqId);
        const primaryBlocker = directPrereqs.find((id) => completedPrereqs[id] !== true)
            ?? directPrereqs[0]
            ?? m.revealAfterPrereqId;
        const safePrereqId = isRedacted
            ? (resolveRevealedPrerequisite(primaryBlocker, completedPrereqs, spoilerProtection) ?? PR.NATAH)
            : m.prereqId;

        return {
            id: m.id,
            eraOrder: m.eraOrder,
            updateLabel: m.updateLabel,
            category: m.category,
            completed,
            isSpoiler: m.isSpoiler,
            isRedacted,
            displayTitle: isRedacted ? REDACTED_STORY_LABEL : m.title,
            displaySummary: isRedacted ? REDACTED_STORY_SUMMARY : m.summary,
            prereqId: safePrereqId,
            prereqLabel: getPrereqLabel(safePrereqId),
            prereqHref: buildRouteHash("prereqs", { focus: safePrereqId, from: fromPage }),
            handbookArticleId: isRedacted ? null : m.handbookArticleId,
            handbookHref: isRedacted
                ? null
                : buildRouteHash("handbook", { article: m.handbookArticleId, from: fromPage }),
            codexHref: isRedacted
                ? null
                : buildRouteHash("codex", { update: m.codexUpdate, from: fromPage }),
        };
    });

    return {
        era,
        eraDisplayLabel: getReturningPlayerEraDisplayLabel(era, completedPrereqs, spoilerProtection),
        milestones,
        completedCount,
        remainingCount: milestones.length - completedCount,
    };
}

export interface GuidedFocusRouteSuggestion {
    label: string;
    page: PageKey;
    href: string;
    reason: string;
}

export interface GuidedFocusGoal {
    id: GuidedFocusGoalId;
    label: string;
    description: string;
    handbookArticleId: string;
    suggestedRoutes: readonly GuidedFocusRouteSuggestion[];
}

export const GUIDED_FOCUS_GOALS: readonly GuidedFocusGoal[] = [
    {
        id: "story-unlocks",
        label: "Story & Unlocks",
        description: "Follow the main quest spine and unlock major hubs without missing prerequisites.",
        handbookArticleId: "quest-order",
        suggestedRoutes: [
            {
                label: "Prerequisites",
                page: "prereqs",
                href: buildRouteHash("prereqs", { from: "dashboard" }),
                reason: "See your next unlockable quest and exact requirements.",
            },
            {
                label: "Star Chart",
                page: "starchart",
                href: buildRouteHash("starchart", { from: "dashboard" }),
                reason: "Track Junctions and remaining planet nodes.",
            },
            {
                label: "Quest Order Guide",
                page: "handbook",
                href: buildRouteHash("handbook", { article: "quest-order", from: "dashboard" }),
                reason: "Spoiler-safe story sequence and side-quest recommendations.",
            },
        ],
    },
    {
        id: "mastery-push",
        label: "Mastery Rank Push",
        description: "Prioritize easy-to-craft Warframes, weapons, and companions for fast MR XP.",
        handbookArticleId: "mastery-forma",
        suggestedRoutes: [
            {
                label: "Mastery Planner",
                page: "mastery",
                href: buildRouteHash("mastery", { from: "dashboard" }),
                reason: "Find unmastered items and XP needed for your next MR test.",
            },
            {
                label: "Codex",
                page: "codex",
                href: buildRouteHash("codex", { from: "dashboard" }),
                reason: "Filter unmastered blueprints by update or category.",
            },
            {
                label: "Inventory",
                page: "inventory",
                href: buildRouteHash("inventory", { from: "dashboard" }),
                reason: "Check owned resources and ready-to-build Foundry parts.",
            },
        ],
    },
    {
        id: "steel-path-prep",
        label: "Steel Path Prep",
        description: "Clear remaining Star Chart nodes, earn Galvanized mods, and tune survivability.",
        handbookArticleId: "star-chart-steel-path",
        suggestedRoutes: [
            {
                label: "Star Chart",
                page: "starchart",
                href: buildRouteHash("starchart", { from: "dashboard" }),
                reason: "Inspect every node still needed to unlock Steel Path.",
            },
            {
                label: "Build Planner",
                page: "build_planner",
                href: buildRouteHash("build_planner", { from: "dashboard" }),
                reason: "Verify weapon damage buckets, armor strip, and shield gating.",
            },
            {
                label: "Mods",
                page: "mods",
                href: buildRouteHash("mods", { from: "dashboard" }),
                reason: "Track Arbitrations Galvanized mods and Corrupted staples.",
            },
        ],
    },
    {
        id: "relics-primes",
        label: "Relics & Primes",
        description: "Target Prime Warframes and weapons efficiently with Void Fissures and Prime Resurgence.",
        handbookArticleId: "relics-vaulting",
        suggestedRoutes: [
            {
                label: "Relic Planner",
                page: "relic_planner",
                href: buildRouteHash("relic_planner", { from: "dashboard" }),
                reason: "Match owned relics to missing Prime parts and radshare targets.",
            },
            {
                label: "Farming Planner",
                page: "requirements",
                href: buildRouteHash("requirements", { from: "dashboard" }),
                reason: "Aggregate Aya, Void Traces, and crafting resources.",
            },
            {
                label: "Codex",
                page: "codex",
                href: buildRouteHash("codex", { from: "dashboard" }),
                reason: "Check active vs. vaulted Prime availability.",
            },
        ],
    },
];

const FOCUS_GOAL_BY_ID: ReadonlyMap<GuidedFocusGoalId, GuidedFocusGoal> = new Map(
    GUIDED_FOCUS_GOALS.map((goal) => [goal.id, goal]),
);

export function getGuidedFocusGoal(goalId: GuidedFocusGoalId): GuidedFocusGoal {
    return FOCUS_GOAL_BY_ID.get(goalId) ?? GUIDED_FOCUS_GOALS[0]!;
}

const VALID_MODES = new Set<GuidedTrackMode>(["beginner", "returning"]);
const VALID_ERAS = new Set<ReturningEraId>(RETURNING_PLAYER_ERAS.map((e) => e.id));
const VALID_GOALS = new Set<GuidedFocusGoalId>(GUIDED_FOCUS_GOALS.map((g) => g.id));

export function parseGuidedTrackState(value: unknown): GuidedTrackState {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return { ...DEFAULT_GUIDED_TRACK_STATE };
    }
    const raw = value as Partial<Record<keyof GuidedTrackState, unknown>>;
    return {
        mode: typeof raw.mode === "string" && VALID_MODES.has(raw.mode as GuidedTrackMode)
            ? (raw.mode as GuidedTrackMode)
            : DEFAULT_GUIDED_TRACK_STATE.mode,
        returningEraId: typeof raw.returningEraId === "string" && VALID_ERAS.has(raw.returningEraId as ReturningEraId)
            ? (raw.returningEraId as ReturningEraId)
            : DEFAULT_GUIDED_TRACK_STATE.returningEraId,
        focusGoalId: typeof raw.focusGoalId === "string" && VALID_GOALS.has(raw.focusGoalId as GuidedFocusGoalId)
            ? (raw.focusGoalId as GuidedFocusGoalId)
            : DEFAULT_GUIDED_TRACK_STATE.focusGoalId,
        dismissedBanner: typeof raw.dismissedBanner === "boolean"
            ? raw.dismissedBanner
            : DEFAULT_GUIDED_TRACK_STATE.dismissedBanner,
    };
}

function resolveDefaultStorage(): Storage | null {
    try {
        if (typeof window !== "undefined" && window.localStorage) {
            return window.localStorage;
        }
    } catch {
        return null;
    }
    return null;
}

export function loadGuidedTrackState(storage?: Pick<Storage, "getItem"> | null): GuidedTrackState {
    const target = storage === undefined ? resolveDefaultStorage() : storage;
    if (!target) return { ...DEFAULT_GUIDED_TRACK_STATE };
    try {
        const raw = target.getItem(GUIDED_TRACK_STORAGE_KEY);
        if (!raw) return { ...DEFAULT_GUIDED_TRACK_STATE };
        return parseGuidedTrackState(JSON.parse(raw));
    } catch {
        return { ...DEFAULT_GUIDED_TRACK_STATE };
    }
}

export function saveGuidedTrackState(
    state: GuidedTrackState,
    storage?: Pick<Storage, "setItem"> | null,
): GuidedTrackState {
    const normalized = parseGuidedTrackState(state);
    const target = storage === undefined ? resolveDefaultStorage() : storage;
    if (!target) return normalized;
    try {
        target.setItem(GUIDED_TRACK_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
        // Ignore storage quota or restricted-context failures.
    }
    return normalized;
}

export function resetGuidedTrackState(storage?: Pick<Storage, "removeItem"> | null): GuidedTrackState {
    const target = storage === undefined ? resolveDefaultStorage() : storage;
    if (target) {
        try {
            target.removeItem(GUIDED_TRACK_STORAGE_KEY);
        } catch {
            // Ignore restricted-context failures.
        }
    }
    return { ...DEFAULT_GUIDED_TRACK_STATE };
}
