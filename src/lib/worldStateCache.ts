// src/lib/worldStateCache.ts
// Shared module-level cache for warframestat.us world state with a current
// official-feed fallback for alerts when its normalized snapshot is stale.
// Used by both the WorldState page and the Topbar notification bell
// so both components see the same data without double-fetching.

import {
    getWorldStateAlertRegion,
    normalizeWorldStateNodeFields,
    prepareWorldStateNodeNames,
    resolveWorldStateFaction,
    resolveWorldStateNode,
    type WorldStateNodeRegion,
} from "./worldStateNodeNames";
import { WORLD_STATE_MAX_AGE_MS } from "./worldStateFreshness";
import { OFFICIAL_WORLD_STATE_DIRECT_URL } from "./warframeProxy";
import {
    CAMBION_CYCLE_PHASES,
    CETUS_CYCLE_PHASES,
    DUVIRI_CYCLE_PHASES,
    EARTH_CYCLE_PHASES,
    VALLIS_CYCLE_PHASES,
    ZARIMAN_CYCLE_PHASES,
    normalizeOfficialFissuresAndStorms,
    rollForwardCycle,
} from "./worldStateOfficialOverlay";
import { normalizeDescendia, type NormalizedDescendiaRotation } from "../domain/worldState/descendiaData";

export type { NormalizedDescendiaRotation };

interface RawCountedItem {
    count?: number;
    type?: string;
    key?: string;
    uniqueName?: string;
}

interface RawReward {
    asString?: string;
    items?: Array<string | null | undefined>;
    countedItems?: RawCountedItem[];
    credits?: number;
}

interface RawAlert {
    id?: string;
    description?: string;
    activation?: string;
    expiry?: string;
    node?: string;
    nodeKey?: string;
    missionType?: string;
    faction?: string;
    reward?: RawReward;
    mission?: {
        node?: string;
        nodeKey?: string;
        description?: string;
        type?: string;
        faction?: string;
        minEnemyLevel?: number;
        maxEnemyLevel?: number;
        reward?: RawReward;
    };
}

type RawOfficialDate =
    | { $date?: { $numberLong?: string | number }; $numberLong?: string | number }
    | string
    | number
    | null
    | undefined;

interface RawOfficialAlert {
    _id?: { $oid?: string };
    id?: string;
    Tag?: string;
    Activation?: RawOfficialDate;
    Expiry?: RawOfficialDate;
    MissionInfo?: {
        descText?: string;
        location?: string;
        missionType?: string;
        faction?: string;
        minEnemyLevel?: number;
        maxEnemyLevel?: number;
        missionReward?: {
            credits?: number;
            countedItems?: Array<{ ItemType?: string; ItemCount?: number }>;
        };
    };
}

interface RawVoidTrader {
    active?: boolean;
    expired?: boolean;
    character?: string;
    location?: string;
    inventory?: Array<{ item?: string; ducats?: number | string; credits?: number | string }>;
    activation?: string;
    expiry?: string;
    completed?: boolean;
    schedule?: Array<{ expiry?: string; item?: string }>;
}

type RawCalendarNested = { title?: string; description?: string };
type RawCalendarReward =
    | string
    | number
    | {
        en?: string;
        asString?: string;
        text?: string;
        title?: string;
        description?: string;
        name?: string;
        value?: string;
        type?: string;
        itemType?: string;
        count?: number;
    }
    | RawCalendarReward[]
    | null
    | undefined;

interface RawCalendarEvent {
    type?: string;
    category?: string;
    kind?: string;
    dialogueName?: string;
    challenge?: RawCalendarNested;
    upgrade?: RawCalendarNested;
    title?: RawCalendarReward;
    name?: RawCalendarReward;
    description?: RawCalendarReward;
    text?: RawCalendarReward;
    objective?: RawCalendarReward;
    goal?: RawCalendarReward;
    reward?: RawCalendarReward;
    rewards?: RawCalendarReward;
    prize?: RawCalendarReward;
    standing?: string | number;
    [key: string]: unknown;
}

interface RawCalendarDay {
    date?: string;
    day?: string;
    dayNumber?: string | number;
    events?: RawCalendarEvent[];
    jobs?: RawCalendarEvent[];
}

interface RawArchimedeaMission {
    node?: string;
    type?: string;
    missionType?: string;
    faction?: string;
    factionKey?: string;
    modifier?: string;
    modifierDescription?: string;
    deviation?: { name?: string; description?: string };
    risks?: unknown[];
}

interface RawWorldStateJson {
    timestamp?: unknown;
    buildLabel?: unknown;
    alerts?: RawAlert[];
    cetusCycle?: WsCycle | null;
    vallisCycle?: WsCycle | null;
    valesCycle?: WsCycle | null;
    cambionCycle?: WsCycle | null;
    zarimanCycle?: WsCycle | null;
    earthCycle?: WsCycle | null;
    duviriCycle?: {
        state?: string;
        expiry?: string;
        choices?: Array<{ category?: string; categoryKey?: string; choices?: unknown[] }>;
    } | null;
    sortie?: {
        boss?: string;
        faction?: string;
        factionKey?: string;
        rewardPool?: string;
        variants?: SortieMission[];
        activation?: string;
        expiry?: string;
        expired?: boolean;
    } | null;
    archonHunt?: ArchonHunt | null;
    fissures?: Array<Partial<Fissure>>;
    nightwave?: {
        season?: number;
        tag?: string;
        phase?: number;
        activeChallenges?: Array<Partial<NightwaveAct>>;
        possibleChallenges?: Array<Partial<NightwaveAct>>;
        expiry?: string;
    } | null;
    voidTrader?: RawVoidTrader | null;
    voidTraders?: RawVoidTrader[];
    vaultTrader?: {
        activation?: string;
        expiry?: string;
        active?: boolean;
        expired?: boolean;
        character?: string;
        location?: string;
        inventory?: Array<{
            item?: unknown;
            uniqueName?: unknown;
            ducats?: number;
            credits?: number;
            discount?: number;
        }>;
    } | null;
    events?: Array<{
        id?: string;
        description?: string;
        tooltip?: string;
        expiry?: string;
        active?: boolean;
        expired?: boolean;
        health?: number;
        node?: string;
        victimNode?: string;
        affiliatedWith?: string;
        currentScore?: number;
        maximumScore?: number;
        scoreLocTag?: string;
        tag?: string;
        regionDrops?: string[];
        isPersonal?: boolean;
        isCommunity?: boolean;
        activation?: string;
        rewards?: RawReward[];
        interimSteps?: Array<{ goal?: number; reward?: RawReward }>;
    }>;
    invasions?: Array<{
        id?: string;
        node?: string;
        nodeKey?: string;
        desc?: string;
        attacker?: { faction?: string; reward?: RawReward };
        defender?: { faction?: string; reward?: RawReward };
        attackingFaction?: string;
        defendingFaction?: string;
        attackerReward?: RawReward;
        defenderReward?: RawReward;
        completion?: number;
        count?: number;
        requiredRuns?: number;
        completed?: boolean;
        eta?: string;
        vsInfestation?: boolean;
        isAttackerWinning?: boolean;
        rewardTypes?: string[];
    }>;
    steelPath?: {
        currentReward?: { name: string; cost: number } | null;
        expiry?: string;
        rotation?: Array<{ name?: string; item?: string; cost?: number }>;
        evergreens?: Array<{ name?: string; item?: string; cost?: number }>;
    } | null;
    constructionProgress?: Partial<ConstructionProgress> | null;
    dailyDeals?: Array<Partial<DailyDeal> & { active?: boolean; expired?: boolean }>;
    syndicateMissions?: Array<{
        id?: string;
        activation?: string;
        expiry?: string;
        active?: boolean;
        expired?: boolean;
        syndicate?: string;
        syndicateKey?: string;
        nodes?: Array<string | null | undefined>;
        jobs?: Array<{
            id?: string;
            expiry?: string;
            type?: string;
            jobType?: string;
            enemyLevels?: unknown[];
            standingStages?: unknown[];
            minMR?: number;
            rewardPool?: Array<string | null | undefined>;
        }>;
    }>;
    sentientOutposts?: {
        active?: boolean;
        expired?: boolean;
        activation?: string;
        expiry?: string;
        missionType?: string;
        mission?: { node?: string; faction?: string; type?: string } | null;
    } | null;
    archimedeas?: Array<{
        id?: string;
        tag?: string;
        type?: string;
        endDate?: string;
        expiry?: string;
        expired?: boolean;
        personalModifiers?: unknown[];
        deviations?: unknown[];
        risks?: unknown[];
        missions?: RawArchimedeaMission[];
        variants?: RawArchimedeaMission[];
    }>;
    calendar?: {
        days?: RawCalendarDay[];
        currentDay?: string;
        activeDayIndex?: string;
        season?: string;
        yearIteration?: number;
    } | null;
    simaris?: { target?: string; isTargetActive?: boolean } | null;
    globalUpgrades?: Array<Partial<GlobalUpgrade> & { active?: boolean }>;
    news?: Array<Partial<NewsItem>>;
    arbitration?: {
        node?: string;
        location?: string;
        type?: string;
        missionType?: string;
        enemy?: string;
        faction?: string;
        activation?: string;
        expiry?: string;
        active?: boolean;
        isSteel?: boolean;
        expired?: boolean;
    } | null;
    kuva?: Array<{
        node?: string;
        location?: string;
        type?: string;
        missionType?: string;
        tier?: string;
        activation?: string;
        expiry?: string;
        active?: boolean;
        expired?: boolean;
        isFlood?: boolean;
    }>;
    persistentEnemies?: Array<{
        agentType?: string;
        type?: string;
        locationTag?: string;
        rank?: number;
        healthPercent?: number;
        fleeDamage?: number;
        region?: string;
        lastDiscoveredTime?: string;
        lastDiscoveredAt?: string;
        isDiscovered?: boolean;
    }>;
    darkSectors?: unknown[];
    flashSales?: Array<WorldStateRecord & { activation?: string; expiry?: string; active?: boolean; expired?: boolean }>;
    conclaveChallenges?: Array<WorldStateRecord & { id?: unknown; title?: unknown; activation?: string; expiry?: string; active?: boolean; expired?: boolean }>;
    descendia?: (WorldStateRecord & { activation?: string; expiry?: string; active?: boolean; expired?: boolean }) | null;
    clanWeeklyInitiative?: (WorldStateRecord & { activation?: string; expiry?: string; active?: boolean; expired?: boolean }) | null;
    faceoffBonus?: (WorldStateRecord & { activation?: string; expiry?: string; active?: boolean; expired?: boolean; next?: string }) | null;
    kinepage?: (WorldStateRecord & { timestamp?: string; date?: string }) | null;
    questToConquerCancer?: { count?: unknown; goal?: unknown } | null;
    weeklyChallenges?: (WorldStateRecord & { activation?: string; expiry?: string; active?: boolean; expired?: boolean }) | null;
}

// ── Types ─────────────────────────────────────────────────────────────────────

export type WsCycle = {
    state: string;
    expiry: string;
    timeLeft: string;
};

export type DuviriChoiceGroup = {
    category: string;   // "normal" | "hard"
    categoryKey: string;
    choices: string[];  // warframe names (normal) or incarnon weapon names (hard)
};

export type DuviriCycle = {
    state: string;
    expiry: string;
    choices: DuviriChoiceGroup[];
};

export type SortieMission = {
    missionType: string;
    modifier: string;
    modifierDescription: string;
    node: string;
};

export type Sortie = {
    boss: string;
    faction: string;
    factionKey: string;
    rewardPool: string;
    variants: SortieMission[];
    activation: string;
    expiry: string;
    expired: boolean;
};

export type ArchonMission = { node: string; type: string };

export type ArchonHunt = {
    boss: string;
    faction: string;
    missions: ArchonMission[];
    expiry: string;
    active: boolean;
};

export type Fissure = {
    id: string;
    node: string;
    nodeKey: string;
    missionType: string;
    missionTypeKey: string;
    enemyKey: string;
    tier: string;
    tierNum: number;
    activation: string;
    expiry: string;
    eta: string;
    isStorm: boolean;
    isHard: boolean;
    enemy: string;
    expired: boolean;
};

export type NightwaveAct = {
    id: string;
    isDaily: boolean;
    isElite: boolean;
    isPermanent: boolean;
    desc: string;
    title: string;
    reputation: number;
    expiry: string;
};

export type Nightwave = {
    season: number;
    tag: string;
    phase: number;
    activeChallenges: NightwaveAct[];
    possibleChallenges: NightwaveAct[];
    expiry: string;
};

export type TraderItem = {
    item: string;
    ducats: number;
    credits: number;
};

export type VoidTraderScheduleItem = {
    expiry: string;
    item: string;
};

export type VoidTrader = {
    active: boolean;
    character: string;
    location: string;
    inventory: TraderItem[];
    activation: string;
    expiry: string;
    completed: boolean;
    schedule: VoidTraderScheduleItem[];
};

export type VaultTraderItem = {
    item: string;
    uniqueName?: string;
    ducats?: number;
    credits?: number;
    discount?: number;
};

export type VaultTrader = {
    observedAt?: string;
    active: boolean;
    character: string;
    location: string;
    inventory: VaultTraderItem[];
    activation: string;
    expiry: string;
};

export type WsEventReward = {
    asString: string;
    items: string[];
    countedItems: Array<{ type: string; count: number }>;
    credits: number;
};

export type WsEventInterimStep = {
    goal: number;
    reward: WsEventReward;
};

export type WsEvent = {
    id: string;
    description: string;
    tooltip: string;
    expiry: string;
    active: boolean;
    health?: number;
    node?: string;
    victimNode?: string;
    affiliatedWith?: string;
    currentScore?: number;
    maximumScore?: number;
    scoreLocTag?: string;
    tag?: string;
    activation?: string;
    isPersonal?: boolean;
    isCommunity?: boolean;
    rewards: WsEventReward[];
    interimSteps: WsEventInterimStep[];
};

export type InvasionRewardCountedItem = {
    type: string;
    count: number;
    uniqueName?: string;
};

export type InvasionReward = {
    asString: string;
    items?: string[];
    credits?: number;
    countedItems?: InvasionRewardCountedItem[];
};

export type Invasion = {
    id: string;
    node: string;
    nodeKey: string;
    desc: string;
    attackingFaction: string;
    defendingFaction: string;
    completion: number;
    count: number;
    requiredRuns: number;
    completed: boolean;
    eta: string;
    vsInfestation: boolean;
    isAttackerWinning: boolean;
    rewardTypes: string[];
    attackerReward: InvasionReward | null;
    defenderReward: InvasionReward | null;
};

export type SteelPathRotationItem = {
    name: string;
    cost: number;
};

export type SteelPath = {
    currentReward: { name: string; cost: number } | null;
    expiry?: string;
    rotation: SteelPathRotationItem[];
    evergreens: SteelPathRotationItem[];
};

export type ConstructionProgress = {
    fomorianProgress: string;
    razorbackProgress: string;
    unknownProgress: string;
};

export type DailyDeal = {
    item: string;
    uniqueName: string;
    discount: number;
    originalPrice: number;
    salePrice: number;
    total: number;
    sold: number;
    activation: string;
    expiry: string;
};

export type SyndicateMissionJob = {
    id: string;
    expiry: string;
    type: string;
    enemyLevels: number[];
    standingStages: number[];
    minMR: number;
    rewardPool: string[];
};

export type SyndicateMissionBoard = {
    id: string;
    activation: string;
    expiry: string;
    syndicate: string;
    syndicateKey: string;
    nodes: string[];
    jobs: SyndicateMissionJob[];
};

export type SentientOutpostMission = {
    node: string;
    faction: string;
    type: string;
};

export type SentientOutpost = {
    active: boolean;
    activation?: string;
    expiry?: string;
    missionType?: string;
    mission: SentientOutpostMission | null;
};

// ── Archimedea (Temporal Archimedea / The Hex) ────────────────────────────────

export type ArchimedeaMission = {
    node: string;
    type: string;
    faction?: string;
    modifier?: string;
    modifierDescription?: string;
    risks?: ArchimedeaModifier[];
};

export type ArchimedeaModifier = {
    tag: string;
    description?: string;
    rarity?: string;
};

export type Archimedea = {
    id: string;
    tag: string;         // normalized e.g. "CT_LAB" or "CT_HEX"
    variants: ArchimedeaMission[];
    personalModifiers: ArchimedeaModifier[];
    deviations?: ArchimedeaModifier[];
    risks?: ArchimedeaModifier[];
    endDate: string;
    expired: boolean;
};

export type ArchimedeaMeta = {
    key: string;
    title: string;
    hub: string;
    summary: string;
    unlockHint: string;
};

export function normalizeArchimedeaTag(raw: string): string {
    const compact = String(raw ?? "").replace(/\s+/g, "").toUpperCase();
    if (compact === "CT_HEX" || compact === "TEMPORALARCHIMEDEA") return "CT_HEX";
    if (compact === "CT_LAB" || compact === "DEEPARCHIMEDEA") return "CT_LAB";
    return compact || String(raw ?? "").trim();
}

export function getArchimedeaMeta(tag: string): ArchimedeaMeta {
    const key = normalizeArchimedeaTag(tag);
    if (key === "CT_LAB") {
        return {
            key: "CT_LAB",
            title: "Deep Archimedea",
            hub: "Sanctum Anatomica (Deimos)",
            summary: "3 consecutive high-level Murmur missions with loadout & mission modifiers for Archon Shards and Melee Arcanes.",
            unlockHint: "Talk to Necraloid in Sanctum Anatomica (Cavia Rank 5, Whispers in the Walls).",
        };
    }
    if (key === "CT_HEX") {
        return {
            key: "CT_HEX",
            title: "Temporal Archimedea",
            hub: "Höllvania Central Mall (1999)",
            summary: "3 consecutive high-level 1999 missions with Peely Pix modifiers & risks for Archon Shards, Arcane adapters, and 1999 rewards.",
            unlockHint: "Talk to Kaya Velasco in Höllvania Mall (The Hex Rank 5, The Hex quest).",
        };
    }
    const clean = String(tag ?? "").replace(/_/g, " ").trim();
    return {
        key: key || "ARCHIMEDEA",
        title: clean || "Archimedea",
        hub: "Endgame Hub",
        summary: "3 consecutive high-level missions with loadout & mission modifiers.",
        unlockHint: "Check Navigation or syndicate hub for weekly Archimedea access.",
    };
}

export const getArchimedeaInfo = getArchimedeaMeta;

// ── 1999 Calendar ─────────────────────────────────────────────────────────────

export type CalendarEventVariant = {
    label: string;   // node name, hex name, choice name
    detail: string;  // mission type, modifier, description
};

export type CalendarEvent = {
    type: string;        // normalized: "To Do" | "Big Prize!" | "Override" | raw API value
    title: string;
    description: string;
    reward: string;      // human-readable reward (e.g. "Credits ×500", item name)
    standing: string;    // syndicate standing reward if present
    variants: CalendarEventVariant[];   // Override choices, challenge variants, etc.
    extras: Record<string, string>;     // any remaining useful named fields from the API
};

export type CalendarDay = {
    date: string;
    events: CalendarEvent[];
};

export type Calendar = {
    days: CalendarDay[];
    currentDay?: string;
    season?: string;
    yearIteration?: number;
};

function normalizeWorldStateLabel(label: string): string {
    return label
        .replace(/_/g, " ")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .trim()
        .replace(/\s+/g, " ");
}

// Shared with timed acquisition offers in worldStateFreshness.
const WORLD_STATE_CLOCK_SKEW_MS = 60 * 1000;
const OFFICIAL_ALERT_MAX_AGE_MS = 15 * 60 * 1000;
const OFFICIAL_ALERT_CLOCK_SKEW_MS = 60 * 1000;

function normalizeWarframestatAlert(alert: RawAlert): WorldStateAlert {
    const rawNode = alert.mission?.node ?? alert.node ?? "";
    const nodeKey = alert.mission?.nodeKey ?? alert.nodeKey;
    return {
        id: alert.id ?? "",
        description: alert.mission?.description ?? alert.description ?? "",
        activation: alert.activation ?? "",
        expiry: alert.expiry ?? "",
        node: resolveWorldStateNode(rawNode, nodeKey),
        nodeRegion: getWorldStateAlertRegion(rawNode, nodeKey, alert.mission?.faction ?? alert.faction),
        missionType: alert.mission?.type ?? alert.missionType ?? "",
        faction: resolveWorldStateFaction(alert.mission?.faction ?? alert.faction, rawNode, nodeKey),
        minEnemyLevel: typeof alert.mission?.minEnemyLevel === "number" ? alert.mission.minEnemyLevel : undefined,
        maxEnemyLevel: typeof alert.mission?.maxEnemyLevel === "number" ? alert.mission.maxEnemyLevel : undefined,
        reward: (() => {
            const rawReward = alert.mission?.reward ?? alert.reward ?? {};
            if (rawReward.asString) return String(rawReward.asString);
            const items = [
                ...(Array.isArray(rawReward.items) ? rawReward.items.filter(Boolean) : []),
                ...(Array.isArray(rawReward.countedItems) ? rawReward.countedItems.map((item) => `${(item.count ?? 0) > 1 ? `${item.count}× ` : ""}${item.type ?? item.key ?? ""}`).filter(Boolean) : []),
            ];
            if (Number(rawReward.credits) > 0) items.push(`${Number(rawReward.credits).toLocaleString()} Credits`);
            return items.join(", ");
        })(),
        credits: Number((alert.mission?.reward ?? alert.reward)?.credits) || 0,
        items: (() => {
            const rawReward = alert.mission?.reward ?? alert.reward ?? {};
            return [
                ...(Array.isArray(rawReward.items) ? rawReward.items.filter((x): x is string => Boolean(x)) : []),
                ...(Array.isArray(rawReward.countedItems) ? rawReward.countedItems.map((item) => `${(item.count ?? 0) > 1 ? `${item.count}× ` : ""}${item.type ?? item.key ?? ""}`).filter(Boolean) : []),
            ];
        })(),
    };
}

function parseOfficialWorldStateDate(value: RawOfficialDate): string {
    const rawObj = value && typeof value === "object" ? value : null;
    const milliseconds = Number(rawObj?.$date?.$numberLong ?? rawObj?.$numberLong ?? value);
    return Number.isFinite(milliseconds) && milliseconds > 0 ? new Date(milliseconds).toISOString() : "";
}

function humanizeOfficialToken(value: unknown): string {
    const token = typeof value === "string" ? value.replace(/^(?:MT|FC)_/, "") : "";
    return token
        ? normalizeWorldStateLabel(token.replace(/_/g, " ")).toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
        : "";
}

function normalizeOfficialAlert(raw: RawOfficialAlert, knownAlerts: Map<string, WorldStateAlert>): WorldStateAlert {
    const id = String(raw?._id?.$oid ?? raw?.id ?? "");
    const activation = parseOfficialWorldStateDate(raw?.Activation);
    const expiry = parseOfficialWorldStateDate(raw?.Expiry);
    const known = knownAlerts.get(id);
    if (known) return { ...known, activation, expiry };

    const mission = raw?.MissionInfo ?? {};
    const reward = mission.missionReward ?? {};
    const countedItems = Array.isArray(reward.countedItems) ? reward.countedItems : [];
    const items = countedItems.map((item) => {
        const itemPath = String(item?.ItemType ?? "");
        const token = itemPath.split("/").pop() ?? itemPath;
        const itemName = token === "RoadToTauEventResource" ? "Moonflesh" : normalizeWorldStateLabel(token);
        const count = Number(item?.ItemCount) || 1;
        return `${count > 1 ? `${count}× ` : ""}${itemName}`;
    }).filter(Boolean);
    const credits = Number(reward.credits) || 0;
    const rewardParts = [...items];
    if (credits > 0) rewardParts.push(`${credits.toLocaleString()} Credits`);

    const descKey = String(mission.descText ?? "").split("/").pop() ?? "";
    const isMoonfleshAlert = raw?.Tag === "RoadToTauEvent"
        || countedItems.some((item) => String(item?.ItemType ?? "").endsWith("/RoadToTauEventResource"));
    const factionKey = String(mission.faction ?? "");
    const nodeId = String(mission.location ?? "");
    const faction = factionKey === "FC_INFESTATION" ? "Infested"
        : factionKey === "FC_TAU_SENTIENT" ? resolveWorldStateFaction(factionKey, nodeId)
            : humanizeOfficialToken(factionKey);
    const node = resolveWorldStateNode(nodeId);

    return {
        id,
        description: isMoonfleshAlert ? "Moonflesh Locus Detected" : humanizeOfficialToken(descKey) || "Alert",
        activation,
        expiry,
        node,
        nodeRegion: getWorldStateAlertRegion(nodeId, undefined, factionKey),
        missionType: humanizeOfficialToken(mission.missionType),
        faction,
        minEnemyLevel: typeof mission.minEnemyLevel === "number" ? mission.minEnemyLevel : undefined,
        maxEnemyLevel: typeof mission.maxEnemyLevel === "number" ? mission.maxEnemyLevel : undefined,
        reward: rewardParts.join(", "),
        credits,
        items,
    };
}

interface OfficialWorldStateOverlay {
    timestamp: string;
    timestampMs: number;
    alerts: WorldStateAlert[] | null;
    fissures: Fissure[] | null;
    hasNormalFissures: boolean;
    hasVoidStorms: boolean;
}

function rollForwardAllCycles(data: Pick<
    WorldStateData,
    "cetusCycle" | "vallisCycle" | "cambionCycle" | "zarimanCycle" | "earthCycle" | "duviriCycle"
>, nowMs: number) {
    return {
        cetusCycle: rollForwardCycle(data.cetusCycle, CETUS_CYCLE_PHASES, nowMs),
        vallisCycle: rollForwardCycle(data.vallisCycle, VALLIS_CYCLE_PHASES, nowMs),
        cambionCycle: rollForwardCycle(data.cambionCycle, CAMBION_CYCLE_PHASES, nowMs),
        zarimanCycle: rollForwardCycle(data.zarimanCycle, ZARIMAN_CYCLE_PHASES, nowMs),
        earthCycle: rollForwardCycle(data.earthCycle, EARTH_CYCLE_PHASES, nowMs),
        duviriCycle: rollForwardCycle(data.duviriCycle, DUVIRI_CYCLE_PHASES, nowMs),
    };
}

/** Bound the whole request, including reads that stall after the headers arrive. */
async function fetchWorldStateJson(url: string, signal: AbortSignal): Promise<unknown> {
    const deadline = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
            const error = new DOMException("World state request timed out after 12 seconds.", "TimeoutError");
            deadline.abort(error);
            reject(error);
        }, FETCH_TIMEOUT_MS);
    });
    try {
        const request = fetch(url, {
            cache: "no-store",
            credentials: "omit",
            signal: AbortSignal.any([signal, deadline.signal]),
        }).then((res) => {
            if (!res.ok) throw new Error(`World state API returned ${res.status}`);
            return res.json() as Promise<unknown>;
        });
        return await Promise.race([request, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

async function fetchFreshOfficialWorldState(
    knownAlerts: WorldStateAlert[],
    existingFissures: Fissure[],
    signal: AbortSignal,
    now: number,
): Promise<OfficialWorldStateOverlay | null> {
    try {
        // The official CDN rejects query strings; bypass the browser cache via fetch options.
        const rawJson = await fetchWorldStateJson(OFFICIAL_WORLD_STATE_DIRECT_URL, signal);
        const raw = rawJson && typeof rawJson === "object"
            ? rawJson as { Time?: unknown; Alerts?: unknown; ActiveMissions?: unknown; VoidStorms?: unknown }
            : null;
        const time = Number(raw?.Time) * 1000;
        const age = now - time;
        if (!Number.isFinite(time) || age > OFFICIAL_ALERT_MAX_AGE_MS || age < -OFFICIAL_ALERT_CLOCK_SKEW_MS) {
            return null;
        }
        const hasAlerts = Array.isArray(raw?.Alerts);
        const hasNormalFissures = Array.isArray(raw?.ActiveMissions);
        const hasVoidStorms = Array.isArray(raw?.VoidStorms);
        const hasFissures = hasNormalFissures || hasVoidStorms;
        if (!hasAlerts && !hasFissures) {
            return null;
        }

        const nodeSeed: Array<{ node?: unknown; location?: unknown }> = [];
        if (Array.isArray(raw?.Alerts)) {
            for (const a of raw.Alerts) {
                if (a && typeof a === "object" && "MissionInfo" in a && a.MissionInfo && typeof a.MissionInfo === "object" && "location" in a.MissionInfo && a.MissionInfo.location) {
                    nodeSeed.push({ location: a.MissionInfo.location });
                }
            }
        }
        if (Array.isArray(raw?.ActiveMissions)) {
            for (const m of raw.ActiveMissions) {
                if (m && typeof m === "object" && "Node" in m && m.Node) {
                    nodeSeed.push({ node: m.Node });
                }
            }
        }
        if (Array.isArray(raw?.VoidStorms)) {
            for (const s of raw.VoidStorms) {
                if (s && typeof s === "object" && "Node" in s && s.Node) {
                    nodeSeed.push({ node: s.Node });
                }
            }
        }
        if (nodeSeed.length > 0) {
            await prepareWorldStateNodeNames(nodeSeed);
        }

        const knownById = new Map(knownAlerts.map((alert) => [alert.id, alert]));
        const alerts = hasAlerts && Array.isArray(raw?.Alerts)
            ? raw.Alerts
                .filter((alert: unknown): alert is RawOfficialAlert => !!alert && typeof alert === "object")
                .map((alert) => normalizeOfficialAlert(alert, knownById))
            : null;
        const fissures = hasFissures
            ? normalizeOfficialFissuresAndStorms(raw?.ActiveMissions, raw?.VoidStorms, existingFissures, now)
            : null;

        return {
            timestamp: new Date(time).toISOString(),
            timestampMs: time,
            alerts,
            fissures,
            hasNormalFissures,
            hasVoidStorms,
        };
    } catch (error) {
        if (signal.aborted) throw error;
        return null;
    }
}

function activeInWindow(raw: unknown, now = Date.now()): boolean {
    if (!raw || typeof raw !== "object") return false;
    const entry = raw as { expired?: unknown; activation?: unknown; expiry?: unknown; active?: unknown };
    if (entry.expired === true) return false;
    const activation = typeof entry.activation === "string" ? Date.parse(entry.activation) : NaN;
    const expiry = typeof entry.expiry === "string" ? Date.parse(entry.expiry) : NaN;
    if (entry.activation && !Number.isFinite(activation)) return false;
    if (entry.expiry && !Number.isFinite(expiry)) return false;
    if (Number.isFinite(activation) && now < activation) return false;
    if (Number.isFinite(expiry) && now >= expiry) return false;
    if (Number.isFinite(activation) && Number.isFinite(expiry)) return now >= activation && now < expiry;
    return entry.active !== false;
}

function sanitizeExternalUrl(value: unknown): string {
    if (typeof value !== "string" || !value) return "";
    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || url.username || url.password) return "";
        return url.toString();
    } catch {
        return "";
    }
}

function normalizeVoidTrader(raw: RawVoidTrader | null | undefined, now = Date.now()): VoidTrader {
    return {
        active: activeInWindow(raw, now),
        character: raw?.character ?? "",
        location: raw?.location ?? "",
        inventory: Array.isArray(raw?.inventory) ? raw.inventory.map((item) => ({
            item: item?.item ?? "",
            ducats: Number(item?.ducats) || 0,
            credits: Number(item?.credits) || 0,
        })) : [],
        activation: raw?.activation ?? "",
        expiry: raw?.expiry ?? "",
        completed: !!raw?.completed,
        schedule: Array.isArray(raw?.schedule) ? raw.schedule.map((item) => ({
            expiry: item?.expiry ?? "",
            item: item?.item ?? "",
        })) : [],
    };
}

// Maps raw API type strings → canonical display types
// Handles both processed strings from translateCalendarEvent() and raw CET_ values
const _EV_TYPE_MAP: Record<string, string> = {
    // Raw DE API types
    "CET_CHALLENGE": "To Do",
    "CET_UPGRADE":   "Override",
    "CET_REWARD":    "Big Prize!",
    "CET_PLOT":      "Birthday",
    // Possible translateCalendarEvent() output strings
    challenge: "To Do", todo: "To Do", weekly: "To Do", mission: "To Do",
    upgrade: "Override", hexoverride: "Override", override: "Override",
    prize: "Big Prize!", reward: "Big Prize!", jackpot: "Big Prize!",
    birthday: "Birthday", dialogue: "Birthday", plot: "Birthday",
};
function _normEvType(raw: string): string {
    return _EV_TYPE_MAP[raw] ?? _EV_TYPE_MAP[raw.toLowerCase()] ?? raw;
}

// Extract a character name from a dialogue path like "/Lotus/.../LettieDialogue_rom.dialogue"
function _birthdayName(dialogueName: string): string {
    const m = dialogueName.match(/\/(\w+?)(?:Dialogue|dialogue)/);
    return m ? m[1] : "";
}

// Hardcoded 1999 character birthdays (MM-DD → name) for dates the API returns with empty events
// Source: Steam guide "Love Guide For The Warframe 1999 Update" (id=3386831846)
const _BIRTHDAY_DATES: Record<string, string> = {
    "01-01": "Kaya",       // Kaya Velasco (Nova protoframe)
    "02-14": "Lettie",     // Lettie / Belladonna (Trinity protoframe)
    "03-15": "Minerva",    // Minerva Hendricks (Saryn protoframe)
    "05-23": "Amir",       // Amir / H16h V0l7463 (Volt protoframe)
    "06-15": "Flare",      // Flare Varleon (Temple protoframe)
    "07-10": "Aoi",        // Aoi / xX GLIMMER Xx (Mag protoframe)
    "11-02": "Eleanor",    // Eleanor / Salem (Nyx protoframe)
    "11-03": "Arthur",     // Arthur / Broadsword (Excalibur protoframe)
    "12-04": "Quincy",     // Quincy / Soldja1Shot1kil (Cyte-09 protoframe)
    "12-21": "Velimir",    // Velimir Volkov II (Frost protoframe)
};

function _normCalEvents(d: RawCalendarDay): CalendarEvent[] {
    const toStr = (v: unknown): string => {
        if (!v && v !== 0) return "";
        if (typeof v === "string") return v;
        if (typeof v === "number") return String(v);
        if (typeof v === "object" && !Array.isArray(v)) {
            const obj = v as Record<string, unknown>;
            if (typeof obj.en === "string") return obj.en;
            if (typeof obj.asString === "string") return obj.asString;
            const pick = obj.text ?? obj.title ?? obj.description ?? obj.name ?? obj.value;
            if (pick != null) return toStr(pick);
        }
        return String(v);
    };
    const toReward = (v: unknown): string => {
        if (!v) return "";
        if (typeof v === "string") return v;
        if (typeof v === "number") return String(v);
        if (Array.isArray(v)) return v.map(toReward).filter(Boolean).join(", ");
        if (typeof v === "object") {
            const obj = v as Record<string, unknown>;
            if (typeof obj.asString === "string") return obj.asString;
            const itemTypeStr = typeof obj.itemType === "string" ? obj.itemType.split("/").pop() ?? "" : "";
            const name = String(obj.name ?? obj.type ?? itemTypeStr);
            const countNum = typeof obj.count === "number" ? obj.count : 0;
            const count = countNum && countNum !== 1 ? ` ×${countNum}` : "";
            return name + count || toStr(v);
        }
        return String(v);
    };

    // Fields we handle explicitly — everything else that's a useful string goes to extras
    const HANDLED = new Set(["type","category","kind","challenge","upgrade","reward","rewards",
        "dialogueName","dialogueConvo","title","name","description","text","standing","variants",
        "jobs","events","expired","expiry","activation","id"]);

    const toExtras = (raw: RawCalendarEvent): Record<string, string> => {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(raw)) {
            if (HANDLED.has(k) || v == null) continue;
            if (typeof v === "object" && !Array.isArray(v)) continue; // skip unhandled nested objects
            const s = toStr(v);
            if (s) out[k] = s;
        }
        return out;
    };

    const toEv = (raw: RawCalendarEvent): CalendarEvent => {
        const typeRaw = String(raw.type ?? raw.category ?? raw.kind ?? "");
        const eventType = _normEvType(typeRaw);

        // ── Birthday / plot dialogue — just show whose birthday it is, nothing else ──
        if (eventType === "Birthday") {
            const name = _birthdayName(raw.dialogueName ?? "");
            return {
                type: "Birthday",
                title: name ? `${name}'s Birthday` : "Birthday",
                description: "", reward: "", standing: "", variants: [], extras: {},
            };
        }

        // ── Challenge (CET_CHALLENGE): challenge is a nested { title, description } object ──
        // ── Override (CET_UPGRADE):   upgrade  is a nested { title, description } object ──
        const nested: RawCalendarNested | null =
            (raw.challenge && typeof raw.challenge === "object" && raw.challenge.title) ? raw.challenge
            : (raw.upgrade && typeof raw.upgrade === "object" && raw.upgrade.title) ? raw.upgrade
            : null;

        // If nested is missing (older API shape or flat structure), fall back to generic probing
        const title = nested?.title
            ?? toStr(raw.title ?? raw.name ?? "");

        const description = nested?.description
            ?? toStr(raw.description ?? raw.text ?? raw.objective ?? raw.goal ?? "");

        // For CET_REWARD the reward is a string; for others probe standard locations
        const reward = toReward(raw.reward ?? raw.rewards ?? raw.prize ?? "");

        return {
            type: eventType,
            title,
            description,
            reward,
            standing: raw.standing != null ? String(raw.standing) : "",
            variants: [],   // Calendar events don't have variants in the current API
            extras: toExtras(raw),
        };
    };

    if (d.events && Array.isArray(d.events)) return d.events.map(toEv);
    if (d.jobs   && Array.isArray(d.jobs))   return d.jobs.map(toEv);
    return [];
}

// ── Global Upgrades (active boosters) ─────────────────────────────────────────

export type GlobalUpgrade = {
    upgrade: string;
    operation: string;
    operationSymbol: string;
    upgradeOperationValue: number;
    desc: string;
    eta: string;
    expired: boolean;
    activation: string;
    expiry: string;
};

// ── News ──────────────────────────────────────────────────────────────────────

export type NewsItem = {
    id: string;
    message: string;
    link: string;
    imageLink: string;
    priority: boolean;
    date: string;
    update: boolean;
    primeAccess: boolean;
    stream: boolean;
    mobileOnly: boolean;
};

// ── Arbitration ───────────────────────────────────────────────────────────────

export type Arbitration = {
    node: string;
    type: string;
    enemy: string;
    expiry: string;
    isSteel: boolean;
    expired: boolean;
};

// ── Kuva missions (Siphons & Floods) ──────────────────────────────────────────

export type KuvaMission = {
    node: string;
    type: string;
    tier?: string;
    expiry: string;
    isFlood: boolean;
};

// ── Persistent enemies (Acolytes) ─────────────────────────────────────────────

export type PersistentEnemy = {
    agentType: string;
    locationTag: string;
    rank: number;
    healthPercent: number;
    fleeDamage: number;
    region: string;
    lastDiscoveredTime: string;
    lastDiscoveredAt: string;
    isDiscovered: boolean;
};

export type WorldStateRecord = Record<string, unknown>;

export type WorldStateAlert = {
    id: string;
    description: string;
    activation: string;
    expiry: string;
    node: string;
    nodeRegion?: WorldStateNodeRegion;
    missionType: string;
    faction: string;
    minEnemyLevel?: number;
    maxEnemyLevel?: number;
    reward: string;
    credits: number;
    items: string[];
};

// ── Simaris ───────────────────────────────────────────────────────────────────

export type Simaris = {
    target: string;
    isTargetActive: boolean;
};

// ── Combined WorldState ───────────────────────────────────────────────────────

export type WorldStateOfficialFallbackInfo = {
    timestamp: string;
    hasAlerts: boolean;
    hasFissures: boolean;
    hasVoidStorms: boolean;
    primaryError: string;
};

export type WorldStateData = {
    apiTimestamp: string;
    alertsApiTimestamp: string;
    officialFallback?: WorldStateOfficialFallbackInfo;
    feed?: {
        alertsSource: "community" | "official";
        missingCommunityFields: string[];
        recovered: boolean;
    };
    buildLabel: string;
    alerts: WorldStateAlert[];
    cetusCycle:           WsCycle | null;
    vallisCycle:          WsCycle | null;
    cambionCycle:         WsCycle | null;
    zarimanCycle:         WsCycle | null;
    earthCycle:           WsCycle | null;
    duviriCycle:          DuviriCycle | null;
    sortie:               Sortie | null;
    archonHunt:           ArchonHunt | null;
    fissures:             Fissure[];
    nightwave:            Nightwave | null;
    voidTrader:           VoidTrader | null;
    vaultTrader:          VaultTrader | null;
    events:               WsEvent[];
    invasions:            Invasion[];
    steelPath:            SteelPath | null;
    constructionProgress: ConstructionProgress | null;
    dailyDeals:           DailyDeal[];
    syndicateMissions:    SyndicateMissionBoard[];
    sentientOutposts:     SentientOutpost | null;
    archimedeas:          Archimedea[];
    calendar:             Calendar | null;
    simaris:              Simaris | null;
    globalUpgrades:       GlobalUpgrade[];
    news:                 NewsItem[];
    arbitration:          Arbitration | null;
    kuva:                 KuvaMission[];
    persistentEnemies:    PersistentEnemy[];
    darkSectors:          WorldStateRecord[];
    flashSales:           WorldStateRecord[];
    conclaveChallenges:    WorldStateRecord[];
    descendia:             WorldStateRecord | null;
    descendiaRotation:     NormalizedDescendiaRotation | null;
    clanWeeklyInitiative:  WorldStateRecord | null;
    faceoffBonus:          WorldStateRecord | null;
    kinepage:              WorldStateRecord | null;
    questToConquerCancer?: { count: number; goal: number } | null;
    weeklyChallenges?:     WorldStateRecord | null;
    voidTraders:           VoidTrader[];
};

/** Recheck availability against local time so an item can disappear at expiry between API polls. */
export function isWorldStateEntryActive(entry: { activation?: string; expiry?: string; active?: boolean; expired?: boolean }, now = Date.now()): boolean {
    return activeInWindow(entry, now);
}

export function getCurrentWorldEvents(events: WsEvent[], now = Date.now()): WsEvent[] {
    return events.filter((event) => activeInWindow(event, now));
}

export function getCurrentWorldAlerts(alerts: WorldStateAlert[], now = Date.now()): WorldStateAlert[] {
    return alerts
        .filter((alert) => activeInWindow(alert, now))
        .sort((a, b) => {
            const aExpiry = Date.parse(a.expiry);
            const bExpiry = Date.parse(b.expiry);
            const aOrder = Number.isFinite(aExpiry) ? aExpiry : Number.POSITIVE_INFINITY;
            const bOrder = Number.isFinite(bExpiry) ? bExpiry : Number.POSITIVE_INFINITY;
            return aOrder - bOrder || a.id.localeCompare(b.id);
        });
}

export function getCurrentNightwaveChallenges(nightwave: Nightwave | null, now = Date.now()): NightwaveAct[] {
    return nightwave?.activeChallenges.filter((challenge) => activeInWindow(challenge, now)) ?? [];
}

export type VoidTraderWindow = {
    trader: VoidTrader;
    active: boolean;
    timeLeftMs: number | null;
    timeUntilMs: number | null;
};

/** Choose the live or next Baro visit from the API schedule, rechecking it against local time. */
export function getCurrentOrNextVoidTrader(traders: VoidTrader[], now = Date.now()): VoidTraderWindow | null {
    const timed = traders.flatMap((trader) => {
        const activation = Date.parse(trader.activation);
        const expiry = Date.parse(trader.expiry);
        if (!Number.isFinite(activation) || !Number.isFinite(expiry) || expiry <= activation) return [];
        return [{ trader, activation, expiry }];
    });
    const current = timed.find(({ activation, expiry }) => activation <= now && now < expiry);
    if (current) return { trader: current.trader, active: true, timeLeftMs: current.expiry - now, timeUntilMs: 0 };

    const next = timed
        .filter(({ activation, expiry }) => activation > now && expiry > now)
        .sort((a, b) => a.activation - b.activation)[0];
    if (next) return { trader: next.trader, active: false, timeLeftMs: 0, timeUntilMs: next.activation - now };

    // Some API snapshots expose only an active flag. Accept it only when no
    // timestamps were supplied, since expired timestamps are authoritative.
    const statusOnly = traders.find((trader) => trader.active && !trader.activation && !trader.expiry);
    return statusOnly ? { trader: statusOnly, active: true, timeLeftMs: null, timeUntilMs: 0 } : null;
}

/** Stable completion identity for a single limited-time event occurrence. */
export function eventCompletionKey(event: Pick<WsEvent, "id" | "activation" | "expiry">): string | null {
    const rotation = event.activation || event.expiry;
    if (!event.id || !rotation) return null;
    return `event:${encodeURIComponent(event.id)}:${encodeURIComponent(rotation)}`;
}

function worldStateActivityCompletionKey(kind: string, identity: string, rotation: string): string | null {
    if (!identity || !rotation) return null;
    return `${kind}:${encodeURIComponent(identity)}:${encodeURIComponent(rotation)}`;
}

/** Stable completion identity for a single alert rotation. */
export function alertCompletionKey(alert: Pick<WorldStateAlert, "id" | "activation" | "expiry">): string | null {
    return worldStateActivityCompletionKey("alert", alert.id, alert.activation || alert.expiry);
}

/** Stable completion identity for one daily Sortie set. */
export function sortieCompletionKey(sortie: Pick<Sortie, "activation" | "expiry">): string | null {
    return worldStateActivityCompletionKey("sortie", sortie.activation || "daily", sortie.expiry);
}

/** Stable completion identity for one weekly Archon Hunt. */
export function archonHuntCompletionKey(hunt: Pick<ArchonHunt, "boss" | "faction" | "expiry">): string | null {
    return worldStateActivityCompletionKey("archon-hunt", hunt.boss || hunt.faction || "weekly", hunt.expiry);
}

/** Stable completion identity for one Arbitration rotation. */
export function arbitrationCompletionKey(arbitration: Pick<Arbitration, "node" | "type" | "expiry">): string | null {
    return worldStateActivityCompletionKey("arbitration", `${arbitration.node}|${arbitration.type}`, arbitration.expiry);
}

export function descendiaCompletionKey(
    rotationIdOrExpiry: string,
    difficulty: "normal" | "sp",
    scope: number | "full" = "full",
): string {
    return `descendia:${encodeURIComponent(rotationIdOrExpiry)}:${difficulty}:${scope}`;
}

export function getDescendiaRotationToken(rotation: Pick<NormalizedDescendiaRotation, "id" | "expiry">): string {
    if (rotation.id && rotation.expiry) return `${rotation.id}@${rotation.expiry}`;
    return rotation.expiry || rotation.id || "unscheduled";
}

// ── Cache ─────────────────────────────────────────────────────────────────────

const API = "https://api.warframestat.us/pc";
const FETCH_TIMEOUT_MS = 12_000;
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const STALE_SOURCE_RETRY_MS = 60 * 1000; // Retry stale feeds more often while keeping their data visible.
const WORLD_STATE_CACHE_STORAGE_KEY = "tenno-hub.world-state-cache.v1";

function isPersistedWorldStateData(value: unknown): value is WorldStateData {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const data = value as Record<string, unknown>;
    const requiredArrayFields = [
        "alerts", "fissures", "events", "invasions", "dailyDeals", "syndicateMissions",
        "archimedeas", "globalUpgrades", "news", "kuva", "persistentEnemies", "darkSectors",
        "flashSales", "conclaveChallenges", "voidTraders",
    ];
    return typeof data.apiTimestamp === "string"
        && typeof data.alertsApiTimestamp === "string"
        && typeof data.buildLabel === "string"
        && requiredArrayFields.every((field) => Array.isArray(data[field]));
}

function readPersistedWorldStateCache(): { data: WorldStateData; fetchedAt: number } | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = window.localStorage.getItem(WORLD_STATE_CACHE_STORAGE_KEY);
        if (!raw) return null;
        const saved = JSON.parse(raw) as { version?: unknown; data?: unknown; fetchedAt?: unknown };
        if (saved.version !== 1 || !isPersistedWorldStateData(saved.data)
            || typeof saved.fetchedAt !== "number" || !Number.isFinite(saved.fetchedAt)) return null;
        if (Array.isArray(saved.data.archimedeas)) {
            saved.data.archimedeas = saved.data.archimedeas.map((arch) => ({
                ...arch,
                tag: normalizeArchimedeaTag(arch.tag),
            }));
        }
        if (saved.data.descendiaRotation === undefined) {
            saved.data.descendiaRotation = saved.data.descendia
                ? normalizeDescendia(saved.data.descendia, { nowMs: saved.fetchedAt })
                : null;
        }
        return { data: saved.data, fetchedAt: saved.fetchedAt };
    } catch {
        // Storage may be disabled, full, or contain an interrupted write. Network refresh can still recover.
        return null;
    }
}

function persistWorldStateCache(cache: { data: WorldStateData; fetchedAt: number }): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(WORLD_STATE_CACHE_STORAGE_KEY, JSON.stringify({ version: 1, ...cache }));
    } catch {
        // Keep the in-memory snapshot usable if browser storage is unavailable or over quota.
    }
}

function createEmptyWorldStateData(): WorldStateData {
    return {
        apiTimestamp: "",
        alertsApiTimestamp: "",
        buildLabel: "",
        alerts: [],
        cetusCycle: null,
        vallisCycle: null,
        cambionCycle: null,
        zarimanCycle: null,
        earthCycle: null,
        duviriCycle: null,
        sortie: null,
        archonHunt: null,
        fissures: [],
        nightwave: null,
        voidTrader: null,
        vaultTrader: null,
        events: [],
        invasions: [],
        steelPath: null,
        constructionProgress: null,
        dailyDeals: [],
        syndicateMissions: [],
        sentientOutposts: null,
        archimedeas: [],
        calendar: null,
        simaris: null,
        globalUpgrades: [],
        news: [],
        arbitration: null,
        kuva: [],
        persistentEnemies: [],
        darkSectors: [],
        flashSales: [],
        conclaveChallenges: [],
        descendia: null,
        descendiaRotation: null,
        clanWeeklyInitiative: null,
        faceoffBonus: null,
        kinepage: null,
        voidTraders: [],
    };
}

function mergeOfficialFissures(
    existing: Fissure[],
    official: OfficialWorldStateOverlay,
): Fissure[] {
    if (official.fissures === null) return existing;
    if (official.hasNormalFissures && official.hasVoidStorms) return official.fissures;
    const retained = existing.filter((entry) =>
        (entry.isStorm && !official.hasVoidStorms) || (!entry.isStorm && !official.hasNormalFissures),
    );
    return [...official.fissures, ...retained];
}

function getOfficialFallbackInfo(official: OfficialWorldStateOverlay, primaryError: string): WorldStateOfficialFallbackInfo {
    return {
        timestamp: official.timestamp,
        hasAlerts: official.alerts !== null,
        hasFissures: official.hasNormalFissures,
        hasVoidStorms: official.hasVoidStorms,
        primaryError,
    };
}

function formatOfficialFallbackSections(info: WorldStateOfficialFallbackInfo): string {
    const sections: string[] = [];
    if (info.hasAlerts) sections.push("alerts");
    if (info.hasFissures && info.hasVoidStorms) sections.push("fissures & Void Storms");
    else if (info.hasFissures) sections.push("fissures");
    else if (info.hasVoidStorms) sections.push("Void Storms");
    return sections.length > 0 ? sections.join(" and ") : "official data";
}

function getWorldStateStaleWarning(data: WorldStateData | null, now = Date.now()): string | null {
    if (!data) return null;
    if (data.officialFallback) {
        const fb = data.officialFallback;
        const sections = formatOfficialFallbackSections(fb);
        const fbMs = Date.parse(fb.timestamp);
        const fbAgeMin = Number.isFinite(fbMs) ? Math.floor((now - fbMs) / 60_000) : null;
        const ageNote = fbAgeMin !== null && now - fbMs > WORLD_STATE_MAX_AGE_MS
            ? ` (official snapshot is ${fbAgeMin}m old)`
            : "";
        const restNote = data.apiTimestamp
            ? "other sections are from the last saved community snapshot while retrying."
            : "invasions, cycles, traders, and Nightwave are unavailable until the community feed recovers.";
        return `Community feed unavailable (${fb.primaryError}). Showing live official ${sections}${ageNote}; ${restNote}`;
    }
    const timestamp = Date.parse(data.apiTimestamp);
    if (!Number.isFinite(timestamp)) return "The World State snapshot has no valid source timestamp; showing the saved data while retrying.";
    const age = now - timestamp;
    if (age > WORLD_STATE_MAX_AGE_MS) {
        return `The World State feed is ${Math.floor(age / 60_000)} minutes old; showing the latest saved data while retrying.`;
    }
    return null;
}

type WorldStateFeedStatus = {
    kind: "loading" | "live" | "degraded" | "official" | "stale" | "recovered";
    label: string;
    detail: string;
};

/** Classify source coverage and freshness, independent of when the browser downloaded it. */
export function getWorldStateFeedStatus(data: WorldStateData | null, error: string | null, now: number): WorldStateFeedStatus {
    if (!data) return error
        ? { kind: "degraded", label: "WFCD degraded", detail: "No World State snapshot is available. Try refreshing." }
        : { kind: "loading", label: "Connecting to World State", detail: "Waiting for the first snapshot." };

    const communityAge = now - Date.parse(data.apiTimestamp);
    const communityCurrent = communityAge >= -WORLD_STATE_CLOCK_SKEW_MS && communityAge <= WORLD_STATE_MAX_AGE_MS;
    const fallback = data.officialFallback;
    const alertsOfficial = fallback?.hasAlerts || data.feed?.alertsSource === "official"
        || Boolean(!data.feed && data.alertsApiTimestamp && data.alertsApiTimestamp !== data.apiTimestamp);
    const missing = data.feed?.missingCommunityFields;
    const missingLabels = missing?.filter(field => !(field === "alerts" && alertsOfficial)
        && !(field === "fissures" && fallback?.hasFissures)).join(", ");
    const partial = missingLabels && data.apiTimestamp ? ` Missing from WFCD: ${missingLabels}.` : "";
    if (fallback || alertsOfficial) {
        const officialAge = now - Date.parse(fallback?.timestamp ?? data.alertsApiTimestamp);
        if (officialAge >= -OFFICIAL_ALERT_CLOCK_SKEW_MS && officialAge <= OFFICIAL_ALERT_MAX_AGE_MS) {
            const sections = fallback ? formatOfficialFallbackSections(fallback) : "alerts";
            const rest = !data.apiTimestamp ? "Other activity categories have no dated community snapshot."
                : fallback ? "Other categories show saved WFCD data where available."
                    : "Other categories use the current WFCD snapshot.";
            return { kind: "official", label: "DE official fallback", detail: `Official ${sections} are current. ${rest}${partial}` };
        }
        return { kind: "stale", label: "Stale World State", detail: `The official snapshot is out of date. Showing saved data where available.${partial}` };
    }
    if (!communityCurrent) return {
        kind: "stale", label: "Stale World State", detail: `The saved WFCD snapshot is out of date or has no valid source time.${partial}`,
    };
    if (error || partial) return {
        kind: "degraded",
        label: "WFCD degraded",
        detail: error ? `Showing the last saved WFCD snapshot.${partial}` : `The WFCD snapshot has partial coverage.${partial}`,
    };
    return data.feed?.recovered
        ? { kind: "recovered", label: "WFCD recovered", detail: "The community feed is current again." }
        : { kind: "live", label: "WFCD live", detail: "The community feed is current." };
}

function missingCommunityFields(raw: RawWorldStateJson): string[] {
    const missing: string[] = [];
    if (!Array.isArray(raw.alerts)) missing.push("alerts");
    if (!Array.isArray(raw.events)) missing.push("events");
    if (!Array.isArray(raw.invasions)) missing.push("invasions");
    if (!Array.isArray(raw.fissures)) missing.push("fissures");
    if (raw.nightwave !== null && !Array.isArray(raw.nightwave?.activeChallenges)) missing.push("Nightwave");
    return missing;
}

function getCacheTtl(data: WorldStateData | null, now = Date.now()): number {
    if (!data) return CACHE_TTL;
    if (data.officialFallback || data.feed?.missingCommunityFields.length || getWorldStateStaleWarning(data, now) !== null) {
        return STALE_SOURCE_RETRY_MS;
    }
    return CACHE_TTL;
}

function hasWorldStateContent(data: WorldStateData): boolean {
    const populatedArrays = [
        data.alerts, data.fissures, data.events, data.invasions, data.dailyDeals,
        data.syndicateMissions, data.archimedeas, data.globalUpgrades, data.news,
        data.kuva, data.persistentEnemies, data.darkSectors, data.flashSales,
        data.conclaveChallenges, data.voidTraders, data.calendar?.days,
    ];
    if (populatedArrays.some((items) => Array.isArray(items) && items.length > 0)) return true;
    return [
        data.cetusCycle, data.vallisCycle, data.cambionCycle, data.zarimanCycle, data.earthCycle,
        data.duviriCycle, data.sortie, data.archonHunt, data.nightwave, data.voidTrader,
        data.vaultTrader, data.steelPath, data.constructionProgress, data.sentientOutposts,
        data.simaris, data.arbitration, data.descendia, data.descendiaRotation,
        data.clanWeeklyInitiative, data.faceoffBonus, data.kinepage,
        data.questToConquerCancer, data.weeklyChallenges,
    ].some(Boolean);
}

let _cache: { data: WorldStateData; fetchedAt: number } | null = readPersistedWorldStateCache();
let _requestId = 0;
let _inflight: { id: number; controller: AbortController; promise: Promise<WorldStateData> } | null = null;

export type WorldStateSnapshot = {
    data: WorldStateData | null;
    fetchedAt: number | null;
    isLoading: boolean;
    isRefreshing: boolean;
    error: string | null;
};

let _snapshot: WorldStateSnapshot = {
    data: _cache?.data ?? null,
    fetchedAt: _cache?.fetchedAt ?? null,
    isLoading: false,
    isRefreshing: false,
    error: getWorldStateStaleWarning(_cache?.data ?? null),
};
const _listeners = new Set<() => void>();
let _refreshTimer: ReturnType<typeof setTimeout> | null = null;
let _visibilityHandler: (() => void) | null = null;
let _onlineHandler: (() => void) | null = null;

function publishSnapshot(next: WorldStateSnapshot): void {
    _snapshot = next;
    for (const listener of _listeners) listener();
}

export function getWorldStateSnapshot(): WorldStateSnapshot {
    return _snapshot;
}

function scheduleRefresh(delayOverride?: number): void {
    if (_refreshTimer) clearTimeout(_refreshTimer);
    _refreshTimer = null;
    if (_listeners.size === 0) return;
    const now = Date.now();
    const ttl = getCacheTtl(_cache?.data ?? null, now);
    const due = delayOverride ?? (_cache ? Math.max(1000, _cache.fetchedAt + ttl - now) : CACHE_TTL);
    _refreshTimer = setTimeout(() => {
        _refreshTimer = null;
        void fetchWorldState().catch(() => {});
    }, due);
}

export function subscribeWorldState(listener: () => void): () => void {
    _listeners.add(listener);
    if (_listeners.size === 1) {
        if (typeof document !== "undefined") {
            _visibilityHandler = () => {
                const now = Date.now();
                if (document.visibilityState === "visible" && _cache && now - _cache.fetchedAt >= getCacheTtl(_cache.data, now)) {
                    void fetchWorldState().catch(() => {});
                }
            };
            document.addEventListener("visibilitychange", _visibilityHandler);
        }
        if (typeof window !== "undefined") {
            _onlineHandler = () => {
                const now = Date.now();
                if (!_cache || now - _cache.fetchedAt >= getCacheTtl(_cache.data, now)) void fetchWorldState().catch(() => {});
            };
            window.addEventListener("online", _onlineHandler);
        }
        void fetchWorldState().catch(() => {});
        scheduleRefresh();
    }
    return () => {
        _listeners.delete(listener);
        if (_listeners.size !== 0) return;
        if (_refreshTimer) clearTimeout(_refreshTimer);
        _refreshTimer = null;
        if (_visibilityHandler && typeof document !== "undefined") document.removeEventListener("visibilitychange", _visibilityHandler);
        _visibilityHandler = null;
        if (_onlineHandler && typeof window !== "undefined") window.removeEventListener("online", _onlineHandler);
        _onlineHandler = null;
    };
}

type PrimeResurgenceRelicDisplayResolver = (input: string) => string | null;

function normalizeVaultTraderItem(
    rawItem: unknown,
    rawUniqueName?: unknown,
    resolvePrimeResurgenceRelicDisplay?: PrimeResurgenceRelicDisplayResolver | null
): { item: string; uniqueName?: string } {
    const sourceUniqueName = String(rawUniqueName ?? "").trim();
    const sourceItem = String(rawItem ?? "").trim();
    const lookup = sourceUniqueName || sourceItem;
    if (!lookup) return { item: "" };
    const resolvedRelic = resolvePrimeResurgenceRelicDisplay?.(lookup) ?? null;
    if (resolvedRelic) {
        return {
            item: resolvedRelic,
            uniqueName: lookup,
        };
    }
    return {
        item: sourceItem || lookup,
        uniqueName: sourceUniqueName || undefined,
    };
}

export async function fetchWorldState(force = false): Promise<WorldStateData> {
    const now = Date.now();
    if (!force && _cache && now - _cache.fetchedAt < getCacheTtl(_cache.data, now)) {
        return Promise.resolve(_cache.data);
    }
    if (_inflight && !force) return _inflight.promise;
    if (force) _inflight?.controller.abort();

    const previousFeedKind = getWorldStateFeedStatus(_cache?.data ?? null, _snapshot.error, now).kind;
    const requestId = ++_requestId;
    const controller = new AbortController();
    publishSnapshot({
        data: _cache?.data ?? null,
        fetchedAt: _cache?.fetchedAt ?? null,
        isLoading: !_cache,
        isRefreshing: !!_cache,
        error: _snapshot.error ?? getWorldStateStaleWarning(_cache?.data ?? null, now),
    });

    let succeeded = false;
    let nextRefreshDelay: number | undefined;
    const promise = (async () => {
        try {
            // World State changes frequently. Always bypass browser HTTP caches;
            // the module cache above still coalesces readers and enforces its TTL.
            let rawResponse: unknown;
            let primaryError: Error | null = null;
            try {
                rawResponse = await fetchWorldStateJson(`${API}?language=en&_=${now}`, controller.signal);
                if (requestId !== _requestId || controller.signal.aborted) {
                    throw new DOMException("World state refresh was superseded.", "AbortError");
                }
                if (!rawResponse || typeof rawResponse !== "object" || Array.isArray(rawResponse)) {
                    throw new Error("World state API returned an invalid response");
                }
            } catch (err) {
                if (controller.signal.aborted || requestId !== _requestId) throw err;
                primaryError = err instanceof Error ? err : new Error("Failed to load World State.");
            }

            if (primaryError) {
                const fetchedAt = Date.now();
                const official = await fetchFreshOfficialWorldState(
                    _cache?.data.alerts ?? [],
                    _cache?.data.fissures ?? [],
                    controller.signal,
                    fetchedAt,
                );
                if (requestId !== _requestId || controller.signal.aborted) {
                    throw new DOMException("World state refresh was superseded.", "AbortError");
                }
                if (!official) {
                    throw primaryError;
                }
                const base = _cache?.data ?? createEmptyWorldStateData();
                const nextCycles = _cache ? rollForwardAllCycles(base, fetchedAt) : {};
                const merged: WorldStateData = {
                    ...base,
                    ...nextCycles,
                    alerts: official.alerts ?? base.alerts,
                    alertsApiTimestamp: official.alerts !== null ? official.timestamp : base.alertsApiTimestamp,
                    fissures: mergeOfficialFissures(base.fissures, official),
                    officialFallback: getOfficialFallbackInfo(official, primaryError.message),
                };
                const warning = getWorldStateStaleWarning(merged, fetchedAt);
                _cache = { data: merged, fetchedAt };
                persistWorldStateCache(_cache);
                publishSnapshot({
                    data: merged,
                    fetchedAt,
                    isLoading: false,
                    isRefreshing: false,
                    error: warning,
                });
                succeeded = true;
                nextRefreshDelay = STALE_SOURCE_RETRY_MS;
                return merged;
            }
            await prepareWorldStateNodeNames(rawResponse);
            if (controller.signal.aborted || requestId !== _requestId) throw new DOMException("World state refresh was superseded.", "AbortError");
            normalizeWorldStateNodeFields(rawResponse);
            const j = rawResponse as RawWorldStateJson;
            const fetchedAt = Date.now();
            const apiTimestamp = typeof j.timestamp === "string" && Number.isFinite(Date.parse(j.timestamp)) ? j.timestamp : "";
            const apiTimestampMs = Date.parse(apiTimestamp);
            if (!Number.isFinite(apiTimestampMs)) {
                if (_cache) throw new Error("World state API returned a missing or invalid source timestamp; the saved snapshot was kept.");
            }
            const sourceAgeMs = fetchedAt - apiTimestampMs;
            if (Number.isFinite(apiTimestampMs) && sourceAgeMs < -WORLD_STATE_CLOCK_SKEW_MS) {
                throw new Error("World state API timestamp is too far in the future; the response was ignored.");
            }
            const cachedTimestampMs = Date.parse(_cache?.data.apiTimestamp ?? "");
            if (Number.isFinite(cachedTimestampMs) && apiTimestampMs < cachedTimestampMs && _cache) {
                const official = await fetchFreshOfficialWorldState(
                    _cache.data.alerts,
                    _cache.data.fissures,
                    controller.signal,
                    fetchedAt,
                );
                if (requestId !== _requestId || controller.signal.aborted) {
                    throw new DOMException("World state refresh was superseded.", "AbortError");
                }
                const base = _cache.data;
                const nextCycles = rollForwardAllCycles(base, fetchedAt);
                const merged: WorldStateData = official
                    ? {
                        ...base,
                        ...nextCycles,
                        alerts: official.alerts ?? base.alerts,
                        alertsApiTimestamp: official.alerts !== null ? official.timestamp : base.alertsApiTimestamp,
                        fissures: mergeOfficialFissures(base.fissures, official),
                        officialFallback: getOfficialFallbackInfo(official, "World state API returned an older snapshot"),
                    }
                    : { ...base, ...nextCycles };
                _cache = { data: merged, fetchedAt };
                persistWorldStateCache(_cache);
                publishSnapshot({
                    data: merged,
                    fetchedAt,
                    isLoading: false,
                    isRefreshing: false,
                    error: getWorldStateStaleWarning(merged, fetchedAt),
                });
                succeeded = true;
                nextRefreshDelay = getCacheTtl(merged, fetchedAt);
                return merged;
            }
            const defaultAlerts: WorldStateAlert[] = Array.isArray(j.alerts)
                ? j.alerts.filter((alert): alert is RawAlert => !!alert && typeof alert === "object").map(normalizeWarframestatAlert)
                : [];
            const defaultFissures: Fissure[] = Array.isArray(j.fissures)
                ? j.fissures.filter((f): f is Partial<Fissure> => !!f && typeof f === "object").map((f): Fissure => ({
                    id:             f.id             ?? "",
                    node:           f.node           ?? "",
                    nodeKey:        f.nodeKey        ?? "",
                    missionType:    f.missionType    ?? "",
                    missionTypeKey: f.missionTypeKey ?? "",
                    enemy:          f.enemy          ?? "",
                    enemyKey:       f.enemyKey       ?? "",
                    tier:           f.tier           ?? "",
                    tierNum:        f.tierNum        ?? 0,
                    activation:     f.activation     ?? "",
                    expiry:         f.expiry         ?? "",
                    eta:            f.eta            ?? "",
                    isStorm:        !!f.isStorm,
                    isHard:         !!f.isHard,
                    expired:        !!f.expired,
                }))
                : [];
            let alerts = defaultAlerts;
            let alertsApiTimestamp = Array.isArray(j.alerts) ? apiTimestamp : "";
            let alertsSource: "community" | "official" = "community";
            let fissures = defaultFissures;
            let officialFallback: WorldStateOfficialFallbackInfo | undefined;
            const hasMoonfleshEvent = Array.isArray(j.events) && j.events.some((event) =>
                event?.tag === "RoadToTauEvent" || event?.regionDrops?.includes?.("Moonflesh"));
            const hasActiveMoonfleshAlert = defaultAlerts.some((alert) =>
                alert.items.some((item) => item.includes("Moonflesh")) && activeInWindow(alert, fetchedAt));
            const communityIsStale = Number.isFinite(apiTimestampMs) && sourceAgeMs > WORLD_STATE_MAX_AGE_MS;
            const shouldOverlayOfficial = communityIsStale || (hasMoonfleshEvent && !hasActiveMoonfleshAlert);
            if (shouldOverlayOfficial) {
                const official = await fetchFreshOfficialWorldState(
                    defaultAlerts,
                    defaultFissures,
                    controller.signal,
                    fetchedAt,
                );
                if (requestId !== _requestId || controller.signal.aborted) {
                    throw new DOMException("World state refresh was superseded.", "AbortError");
                }
                if (official) {
                    if (official.alerts !== null) {
                        alerts = official.alerts;
                        alertsApiTimestamp = official.timestamp;
                        alertsSource = "official";
                    }
                    if (!Number.isFinite(apiTimestampMs) || official.timestampMs > apiTimestampMs) {
                        fissures = mergeOfficialFissures(defaultFissures, official);
                    }
                    if (communityIsStale) {
                        officialFallback = getOfficialFallbackInfo(official, "World state API returned a stale snapshot");
                    }
                }
            }
            const rawVoidTraders = Array.isArray(j.voidTraders)
                ? j.voidTraders
                : (j.voidTrader ? [j.voidTrader] : []);
            const normalizedVoidTraders = rawVoidTraders.map((trader) => normalizeVoidTrader(trader, fetchedAt));
            const resolvePrimeResurgenceRelicDisplay =
                j.vaultTrader?.inventory?.length
                    ? (await import("../domain/catalog/primeResurgence")).resolvePrimeResurgenceRelicDisplay
                    : null;
            if (requestId !== _requestId || controller.signal.aborted) {
                throw new DOMException("World state refresh was superseded.", "AbortError");
            }

            const rawDuviriCycle: DuviriCycle | null = j.duviriCycle
                ? {
                    state:  j.duviriCycle.state  ?? "",
                    expiry: j.duviriCycle.expiry ?? "",
                    choices: Array.isArray(j.duviriCycle.choices)
                        ? j.duviriCycle.choices.map((g) => ({
                            category:    g.category    ?? "",
                            categoryKey: g.categoryKey ?? "",
                            choices:     Array.isArray(g.choices)
                                ? g.choices.map((choice) => normalizeWorldStateLabel(String(choice ?? "")))
                                : [],
                        }))
                        : [],
                }
                : null;
            const rolledCycles = rollForwardAllCycles({
                cetusCycle:   j.cetusCycle   ?? null,
                vallisCycle:  j.vallisCycle  ?? j.valesCycle ?? null,
                cambionCycle: j.cambionCycle ?? null,
                zarimanCycle: j.zarimanCycle ?? null,
                earthCycle:   j.earthCycle   ?? null,
                duviriCycle:  rawDuviriCycle,
            }, fetchedAt);

            const data: WorldStateData = {
                apiTimestamp,
                alertsApiTimestamp,
                feed: {
                    alertsSource,
                    missingCommunityFields: missingCommunityFields(j),
                    recovered: previousFeedKind === "degraded" || previousFeedKind === "official" || previousFeedKind === "stale",
                },
                officialFallback,
                buildLabel: typeof j.buildLabel === "string" ? j.buildLabel : "",
                alerts,
                ...rolledCycles,

                sortie: j.sortie
                    ? {
                        boss:        j.sortie.boss        ?? "",
                        faction:     j.sortie.faction     ?? "",
                        factionKey:  j.sortie.factionKey  ?? "",
                        rewardPool:  j.sortie.rewardPool  ?? "",
                        variants:    Array.isArray(j.sortie.variants)
                            ? j.sortie.variants
                                .filter((v): v is NonNullable<typeof v> => !!v && typeof v === "object")
                                .map((v) => ({
                                    missionType:         v.missionType         ?? "",
                                    modifier:            v.modifier            ?? "",
                                    modifierDescription: v.modifierDescription ?? "",
                                    node:                v.node                ?? "",
                                }))
                            : [],
                        activation:  j.sortie.activation  ?? "",
                        expiry:      j.sortie.expiry      ?? "",
                        expired:     !!j.sortie.expired,
                    }
                    : null,
                archonHunt: j.archonHunt
                    ? {
                        boss:       j.archonHunt.boss       ?? "",
                        faction:    j.archonHunt.faction    ?? "",
                        missions:   Array.isArray(j.archonHunt.missions)
                            ? j.archonHunt.missions
                                .filter((m): m is NonNullable<typeof m> => !!m && typeof m === "object")
                                .map((m) => ({
                                    node:    m.node    ?? "",
                                    type:    m.type    ?? "",
                                }))
                            : [],
                        expiry:     j.archonHunt.expiry     ?? "",
                        active:     Boolean(j.archonHunt.active),
                    }
                    : null,

                fissures,

                nightwave: j.nightwave
                    ? (() => {
                        const mapAct = (c: Partial<NightwaveAct>): NightwaveAct => ({
                            id:          c.id          ?? "",
                            isDaily:     !!c.isDaily,
                            isElite:     !!c.isElite,
                            isPermanent: !!c.isPermanent,
                            desc:        c.desc        ?? "",
                            title:       c.title       ?? "",
                            reputation:  c.reputation  ?? 0,
                            expiry:      c.expiry      ?? "",
                        });
                        return {
                            season:            j.nightwave.season  ?? 0,
                            tag:               j.nightwave.tag     ?? "",
                            phase:             j.nightwave.phase   ?? 0,
                            activeChallenges:  Array.isArray(j.nightwave.activeChallenges)
                                ? j.nightwave.activeChallenges.filter((challenge): challenge is Partial<NightwaveAct> => !!challenge && typeof challenge === "object").map(mapAct)
                                : [],
                            possibleChallenges: Array.isArray(j.nightwave.possibleChallenges)
                                ? j.nightwave.possibleChallenges.filter((challenge): challenge is Partial<NightwaveAct> => !!challenge && typeof challenge === "object").map(mapAct)
                                : [],
                            expiry:            j.nightwave.expiry  ?? "",
                        };
                    })()
                    : null,
                voidTrader: normalizedVoidTraders.find((trader: VoidTrader) => trader.active)
                    ?? normalizedVoidTraders[0]
                    ?? (j.voidTrader ? normalizeVoidTrader(j.voidTrader, fetchedAt) : null),
                voidTraders: normalizedVoidTraders,
                vaultTrader: j.vaultTrader
                    ? {
                        observedAt: apiTimestamp,
                        active:     activeInWindow(j.vaultTrader, fetchedAt),
                        character:  j.vaultTrader.character  ?? "",
                        location:   j.vaultTrader.location   ?? "",
                        inventory:  Array.isArray(j.vaultTrader.inventory)
                            ? j.vaultTrader.inventory.map((it): VaultTraderItem => {
                                const normalized = normalizeVaultTraderItem(
                                    it?.item,
                                    it?.uniqueName,
                                    resolvePrimeResurgenceRelicDisplay
                                );
                                return {
                                    item: normalized.item,
                                    uniqueName: normalized.uniqueName,
                                    ducats: typeof it?.ducats === "number" ? it.ducats : undefined,
                                    credits: typeof it?.credits === "number" ? it.credits : undefined,
                                    discount: typeof it?.discount === "number" ? it.discount : undefined,
                                };
                            })
                            : [],
                        activation: j.vaultTrader.activation ?? "",
                        expiry:     j.vaultTrader.expiry     ?? "",
                    }
                    : null,

                events: Array.isArray(j.events)
                    ? j.events.filter((e) => !!e && typeof e === "object").map((e): WsEvent => {
                        function buildEvReward(r: RawReward | undefined): WsEventReward {
                            if (!r) return { asString: "", items: [], countedItems: [], credits: 0 };
                            const items: string[] = Array.isArray(r.items) ? r.items.filter((x): x is string => Boolean(x)) : [];
                            const countedItems: Array<{ type: string; count: number }> = Array.isArray(r.countedItems)
                                ? r.countedItems.filter((ci) => ci?.type || ci?.key).map((ci) => ({ type: ci.type ?? ci.key ?? "", count: ci.count ?? 1 }))
                                : [];
                            const parts = [
                                ...countedItems.map((ci) => ci.count > 1 ? `${ci.count}x ${ci.type}` : ci.type),
                                ...items,
                            ];
                            const credits = r.credits ?? 0;
                            if (parts.length === 0 && credits > 0) parts.push(`${credits.toLocaleString()} Credits`);
                            return { asString: parts.join(", "), items, countedItems, credits };
                        }
                        const rewards: WsEventReward[] = Array.isArray(e.rewards)
                            ? e.rewards.map(buildEvReward).filter((r: WsEventReward) => r.asString)
                            : [];
                        const interimSteps: WsEventInterimStep[] = Array.isArray(e.interimSteps)
                            ? e.interimSteps.filter((s): s is { goal: number; reward?: RawReward } => s?.goal != null).map((s) => ({
                                goal: s.goal,
                                reward: buildEvReward(s.reward),
                            }))
                            : [];
                        return {
                            id: e.id ?? "",
                            description: e.description ?? "",
                            tooltip: e.tooltip ?? "",
                            expiry: e.expiry ?? "",
                            active: e.active !== false,
                            health: typeof e.health === "number" ? e.health : undefined,
                            node: e.node ?? e.victimNode ?? undefined,
                            victimNode: e.victimNode ?? undefined,
                            affiliatedWith: e.affiliatedWith ?? undefined,
                            currentScore: typeof e.currentScore === "number" ? e.currentScore : undefined,
                            maximumScore: typeof e.maximumScore === "number" ? e.maximumScore : undefined,
                            scoreLocTag: e.scoreLocTag ?? undefined,
                            tag: e.tag ?? undefined,
                            isPersonal: typeof e.isPersonal === "boolean" ? e.isPersonal : undefined,
                            isCommunity: typeof e.isCommunity === "boolean" ? e.isCommunity : undefined,
                            activation: e.activation ?? "",
                            rewards,
                            interimSteps,
                        };
                    })
                    : [],

                invasions: Array.isArray(j.invasions)
                    ? j.invasions.filter((inv) => !!inv && typeof inv === "object").map((inv): Invasion => {
                        const attackerData = inv.attacker ?? {};
                        const defenderData = inv.defender ?? {};

                        function buildReward(r: RawReward | undefined): InvasionReward | null {
                            if (!r) return null;
                            const countedItems: InvasionRewardCountedItem[] = Array.isArray(r.countedItems)
                                ? r.countedItems.map((ci) => {
                                    const uniqueName = typeof ci.uniqueName === "string" && ci.uniqueName.trim().length > 0
                                        ? ci.uniqueName.trim()
                                        : undefined;
                                    return {
                                        type: ci.type ?? ci.key ?? "",
                                        count: ci.count ?? 1,
                                        ...(uniqueName ? { uniqueName } : {}),
                                    };
                                })
                                : [];
                            const items: string[] = Array.isArray(r.items) ? r.items.filter((x): x is string => Boolean(x)) : [];
                            const parts: string[] = [
                                ...countedItems.map((ci) => ci.count > 1 ? `${ci.count}x ${ci.type}` : ci.type),
                                ...items,
                            ];
                            if (parts.length === 0 && (r.credits ?? 0) > 0) parts.push(`${r.credits} Credits`);
                            return {
                                asString: parts.join(", "),
                                items,
                                credits: r.credits,
                                countedItems,
                            };
                        }

                        return {
                            id: inv.id ?? "",
                            node: inv.node ?? "",
                            nodeKey: inv.nodeKey ?? "",
                            desc: inv.desc ?? "",
                            attackingFaction: attackerData.faction ?? inv.attackingFaction ?? "",
                            defendingFaction: defenderData.faction ?? inv.defendingFaction ?? "",
                            completion: typeof inv.completion === "number" ? inv.completion : 0,
                            count: typeof inv.count === "number" ? inv.count : 0,
                            requiredRuns: typeof inv.requiredRuns === "number" ? inv.requiredRuns : 0,
                            completed: !!inv.completed,
                            eta: inv.eta ?? "",
                            vsInfestation: !!inv.vsInfestation,
                            isAttackerWinning: !!inv.isAttackerWinning,
                            rewardTypes: Array.isArray(inv.rewardTypes) ? inv.rewardTypes : [],
                            attackerReward: buildReward(attackerData.reward ?? inv.attackerReward),
                            defenderReward: buildReward(defenderData.reward ?? inv.defenderReward),
                        };
                    })
                    : [],

                steelPath: j.steelPath
                    ? {
                        currentReward: j.steelPath.currentReward ?? null,
                        expiry: j.steelPath.expiry,
                        rotation: Array.isArray(j.steelPath.rotation)
                            ? j.steelPath.rotation.map((r) => ({ name: r.name ?? r.item ?? "", cost: r.cost ?? 0 }))
                            : [],
                        evergreens: Array.isArray(j.steelPath.evergreens)
                            ? j.steelPath.evergreens.map((r) => ({ name: r.name ?? r.item ?? "", cost: r.cost ?? 0 }))
                            : [],
                    }
                    : null,

                constructionProgress: j.constructionProgress
                    ? {
                        fomorianProgress: j.constructionProgress.fomorianProgress ?? "0",
                        razorbackProgress: j.constructionProgress.razorbackProgress ?? "0",
                        unknownProgress:  j.constructionProgress.unknownProgress   ?? "0",
                    }
                    : null,

                dailyDeals: Array.isArray(j.dailyDeals)
                    ? j.dailyDeals.filter((d) => activeInWindow(d, fetchedAt)).map((d): DailyDeal => ({
                        item:          d.item          ?? "",
                        uniqueName:    d.uniqueName    ?? "",
                        discount:      d.discount      ?? 0,
                        originalPrice: d.originalPrice ?? 0,
                        salePrice:     d.salePrice     ?? 0,
                        total:         d.total         ?? 0,
                        sold:          d.sold          ?? 0,
                        activation:    d.activation    ?? "",
                        expiry:        d.expiry        ?? "",
                    }))
                    : [],

                syndicateMissions: Array.isArray(j.syndicateMissions)
                    ? j.syndicateMissions.filter((m) => activeInWindow(m, fetchedAt)).map((m): SyndicateMissionBoard => ({
                        id: m.id ?? "",
                        activation: m.activation ?? "",
                        expiry: m.expiry ?? "",
                        syndicate: m.syndicate ?? "",
                        syndicateKey: m.syndicateKey ?? "",
                        nodes: Array.isArray(m.nodes) ? m.nodes.filter((x): x is string => Boolean(x)) : [],
                        jobs: Array.isArray(m.jobs)
                            ? m.jobs.map((job): SyndicateMissionJob => ({
                                id: job.id ?? "",
                                expiry: job.expiry ?? "",
                                type: job.type ?? job.jobType ?? "",
                                enemyLevels: Array.isArray(job.enemyLevels) ? job.enemyLevels.filter((n): n is number => typeof n === "number") : [],
                                standingStages: Array.isArray(job.standingStages) ? job.standingStages.filter((n): n is number => typeof n === "number") : [],
                                minMR: typeof job.minMR === "number" ? job.minMR : 0,
                                rewardPool: Array.isArray(job.rewardPool) ? job.rewardPool.filter((x): x is string => Boolean(x)) : [],
                            }))
                            : [],
                    }))
                    : [],

                sentientOutposts: j.sentientOutposts
                    ? {
                        active:      activeInWindow(j.sentientOutposts, fetchedAt),
                        activation:  j.sentientOutposts.activation ?? undefined,
                        expiry:      j.sentientOutposts.expiry     ?? undefined,
                        missionType: j.sentientOutposts.missionType ?? undefined,
                        mission: j.sentientOutposts.mission
                            ? {
                                node:    j.sentientOutposts.mission.node    ?? "",
                                faction: j.sentientOutposts.mission.faction ?? "",
                                type:    j.sentientOutposts.mission.type    ?? "",
                            }
                            : null,
                    }
                    : null,

                archimedeas: Array.isArray(j.archimedeas)
                    ? j.archimedeas.filter((a) => !!a && typeof a === "object").map((a): Archimedea => {
                        const mapModifier = (m: unknown): ArchimedeaModifier => {
                            if (typeof m === "string") return { tag: normalizeWorldStateLabel(m) };
                            const mod = m && typeof m === "object" ? m as { tag?: unknown; key?: unknown; name?: unknown; description?: string; rarity?: string } : {};
                            return {
                                tag: normalizeWorldStateLabel(String(mod.tag ?? mod.key ?? mod.name ?? "")),
                                description: typeof mod.description === "string" ? mod.description : undefined,
                                rarity: typeof mod.rarity === "string" ? mod.rarity : undefined,
                            };
                        };
                        // The parser uses `missions` (new) or `variants` (old) — handle both
                        const rawMissions: RawArchimedeaMission[] = Array.isArray(a.missions) ? a.missions
                            : Array.isArray(a.variants) ? a.variants
                            : [];
                        const variants: ArchimedeaMission[] = rawMissions.map((v) => ({
                            node:                v.node                ?? "",
                            type:                v.type                ?? v.missionType   ?? "",
                            faction:             v.faction             ?? v.factionKey    ?? undefined,
                            // New parser shape: deviation is a nested {key,name,description} object
                            modifier:            v.modifier || v.deviation?.name
                                ? normalizeWorldStateLabel(String(v.modifier ?? v.deviation?.name ?? ""))
                                : undefined,
                            modifierDescription: v.modifierDescription ?? v.deviation?.description ?? undefined,
                            // Per-mission risks from new parser shape
                            risks: Array.isArray(v.risks) ? v.risks.map(mapModifier) : undefined,
                        }));
                        // Top-level personalModifiers (and old-shape deviations/risks)
                        const personalModifiers = Array.isArray(a.personalModifiers)
                            ? a.personalModifiers.map(mapModifier) : [];
                        const deviations = Array.isArray(a.deviations)
                            ? a.deviations.map(mapModifier) : [];
                        const risks = Array.isArray(a.risks)
                            ? a.risks.map(mapModifier) : [];
                        return {
                            id:    a.id    ?? "",
                            tag:   normalizeArchimedeaTag(String(a.tag ?? a.type ?? "")),
                            variants,
                            personalModifiers,
                            deviations,
                            risks,
                            endDate: a.endDate ?? a.expiry ?? "",
                            expired: !!a.expired,
                        };
                    })
                    : [],

                calendar: j.calendar
                    ? {
                        days: Array.isArray(j.calendar.days)
                            ? j.calendar.days.filter((d): d is RawCalendarDay => !!d && typeof d === "object").map((d) => {
                                const date: string = d.date ?? d.day ?? String(d.dayNumber ?? "");
                                let events = _normCalEvents(d);
                                // If the API returned no events, check if this is a known birthday date
                                if (events.length === 0 && date) {
                                    const parsed = new Date(date);
                                    if (!isNaN(parsed.getTime())) {
                                        const mm = String(parsed.getUTCMonth() + 1).padStart(2, "0");
                                        const dd = String(parsed.getUTCDate()).padStart(2, "0");
                                        const charName = _BIRTHDAY_DATES[`${mm}-${dd}`];
                                        if (charName) {
                                            events = [{
                                                type: "Birthday",
                                                title: `${charName}'s Birthday`,
                                                description: "", reward: "", standing: "", variants: [], extras: {},
                                            }];
                                        }
                                    }
                                }
                                return { date, events };
                            })
                            : [],
                        currentDay:    j.calendar.currentDay ?? j.calendar.activeDayIndex,
                        season:        j.calendar.season,
                        yearIteration: typeof j.calendar.yearIteration === "number"
                            ? j.calendar.yearIteration
                            : undefined,
                    }
                    : null,

                simaris: j.simaris
                    ? {
                        target: j.simaris.target ?? "",
                        isTargetActive: !!j.simaris.isTargetActive,
                    }
                    : null,

                // ── New fields ─────────────────────────────────────────────
                globalUpgrades: Array.isArray(j.globalUpgrades)
                    ? j.globalUpgrades.filter((g) => activeInWindow(g, fetchedAt)).map((g): GlobalUpgrade => ({
                        upgrade:               g.upgrade               ?? "",
                        operation:             g.operation             ?? "",
                        operationSymbol:       g.operationSymbol       ?? "",
                        upgradeOperationValue: g.upgradeOperationValue ?? 0,
                        desc:                  g.desc                  ?? "",
                        eta:                   g.eta                   ?? "",
                        expired:               !!g.expired,
                        activation:            g.activation            ?? "",
                        expiry:                g.expiry                ?? "",
                    }))
                    : [],

                news: Array.isArray(j.news)
                    ? j.news.filter((n) => {
                        if (!n || typeof n !== "object") return false;
                        const published = Date.parse(n.date ?? "");
                        return !n.mobileOnly && !!String(n.message ?? "").trim()
                            && Number.isFinite(published)
                            && Math.abs(fetchedAt - published) <= 30 * 24 * 60 * 60 * 1000;
                    }).map((n): NewsItem => ({
                        id:          n.id          ?? "",
                        message:     n.message     ?? "",
                        link:        sanitizeExternalUrl(n.link),
                        imageLink:   sanitizeExternalUrl(n.imageLink),
                        priority:    !!n.priority,
                        date:        n.date        ?? "",
                        update:      !!n.update,
                        primeAccess: !!n.primeAccess,
                        stream:      !!n.stream,
                        mobileOnly:  !!n.mobileOnly,
                    })).sort((a, b) => Number(b.priority) - Number(a.priority) || Date.parse(b.date) - Date.parse(a.date))
                    : [],

                arbitration: j.arbitration && activeInWindow(j.arbitration, fetchedAt)
                    ? {
                        node:    j.arbitration.node    ?? j.arbitration.location ?? "",
                        type:    j.arbitration.type    ?? j.arbitration.missionType ?? "",
                        enemy:   j.arbitration.enemy   ?? j.arbitration.faction ?? "",
                        expiry:  j.arbitration.expiry  ?? "",
                        isSteel: !!j.arbitration.isSteel,
                        expired: !!j.arbitration.expired,
                    }
                    : null,

                kuva: Array.isArray(j.kuva)
                    ? j.kuva.filter((k) => activeInWindow(k, fetchedAt)).map((k): KuvaMission => ({
                        node:    k.node    ?? k.location ?? "",
                        type:    k.type    ?? k.missionType ?? "",
                        tier:    k.tier    ?? undefined,
                        expiry:  k.expiry  ?? "",
                        isFlood: !!(k.isFlood ?? k.type?.toLowerCase().includes("flood")),
                    }))
                    : [],

                persistentEnemies: Array.isArray(j.persistentEnemies)
                    ? j.persistentEnemies.map((e): PersistentEnemy => ({
                        agentType:         e.agentType         ?? e.type ?? "",
                        locationTag:       e.locationTag       ?? "",
                        rank:              e.rank              ?? 0,
                        healthPercent:     e.healthPercent     ?? 0,
                        fleeDamage:        e.fleeDamage        ?? 0,
                        region:            e.region            ?? "",
                        lastDiscoveredTime: e.lastDiscoveredTime ?? e.lastDiscoveredAt ?? "",
                        lastDiscoveredAt:  e.lastDiscoveredAt  ?? "",
                        isDiscovered:      !!e.isDiscovered,
                    }))
                    : [],
                darkSectors: Array.isArray(j.darkSectors)
                    ? j.darkSectors.filter((record): record is WorldStateRecord => !!record && typeof record === "object" && !Array.isArray(record))
                    : [],
                flashSales: Array.isArray(j.flashSales)
                    ? j.flashSales.filter((sale) => {
                        const activation = Date.parse(sale.activation ?? "");
                        return activeInWindow(sale, fetchedAt)
                            && Number.isFinite(activation)
                            && fetchedAt - activation <= 45 * 24 * 60 * 60 * 1000;
                    }).sort((a, b) => Date.parse(b.activation ?? "") - Date.parse(a.activation ?? ""))
                    : [],
                conclaveChallenges: Array.isArray(j.conclaveChallenges)
                    ? [...new Map<string, WorldStateRecord>(j.conclaveChallenges
                        .filter((challenge) => activeInWindow(challenge, fetchedAt))
                        .map((challenge) => [String(challenge.id ?? `${String(challenge.title)}:${challenge.expiry ?? ""}`), challenge as WorldStateRecord] as [string, WorldStateRecord])).values()]
                    : [],
                descendia: j.descendia && activeInWindow(j.descendia, fetchedAt) ? j.descendia : null,
                descendiaRotation: j.descendia && activeInWindow(j.descendia, fetchedAt)
                    ? normalizeDescendia(j.descendia, { nowMs: fetchedAt })
                    : null,
                clanWeeklyInitiative: j.clanWeeklyInitiative && activeInWindow(j.clanWeeklyInitiative, fetchedAt)
                    ? j.clanWeeklyInitiative
                    : null,
                faceoffBonus: j.faceoffBonus && (
                    activeInWindow(j.faceoffBonus, fetchedAt)
                    || (Number.isFinite(Date.parse(j.faceoffBonus.next ?? "")) && Date.parse(j.faceoffBonus.next ?? "") > fetchedAt)
                ) ? j.faceoffBonus : null,
                kinepage: j.kinepage ? (() => {
                    const kp = j.kinepage;
                    const date = Date.parse(kp.timestamp ?? kp.date ?? "");
                    const age = fetchedAt - date;
                    return Number.isFinite(date) && age >= -24 * 60 * 60 * 1000 && age <= 7 * 24 * 60 * 60 * 1000 ? kp : null;
                })() : null,
                questToConquerCancer: j.questToConquerCancer
                    && typeof j.questToConquerCancer === "object"
                    && !Array.isArray(j.questToConquerCancer)
                    && Number.isFinite(Number(j.questToConquerCancer.count))
                    && Number.isFinite(Number(j.questToConquerCancer.goal))
                    ? {
                        count: Number(j.questToConquerCancer.count),
                        goal: Number(j.questToConquerCancer.goal),
                    }
                    : null,
                weeklyChallenges: j.weeklyChallenges
                    && typeof j.weeklyChallenges === "object"
                    && !Array.isArray(j.weeklyChallenges)
                    && activeInWindow(j.weeklyChallenges, fetchedAt)
                    ? j.weeklyChallenges
                    : null,
            };

            if (_cache && hasWorldStateContent(_cache.data) && !hasWorldStateContent(data)) {
                throw new Error("World state API returned an empty snapshot; the latest populated snapshot was kept.");
            }

            const staleWarning = getWorldStateStaleWarning(data, fetchedAt);
            nextRefreshDelay = getCacheTtl(data, fetchedAt);

            _cache = { data, fetchedAt };
            persistWorldStateCache(_cache);
            publishSnapshot({ data, fetchedAt, isLoading: false, isRefreshing: false, error: staleWarning });
            succeeded = true;
            return data;
        } catch (error) {
            // Fetch/enrichment can finish even after abort. Old callers follow the replacement,
            // but must not publish data, errors, or loading flags over that request.
            if (requestId !== _requestId || controller.signal.aborted) {
                if (_inflight && _inflight.id !== requestId) return _inflight.promise;
                if (_cache) return _cache.data;
                throw error;
            }
            publishSnapshot({
                data: _cache?.data ?? null,
                fetchedAt: _cache?.fetchedAt ?? null,
                isLoading: false,
                isRefreshing: false,
                error: [
                    error instanceof Error ? error.message : "Failed to load World State.",
                    getWorldStateStaleWarning(_cache?.data ?? null),
                ].filter(Boolean).join(" "),
            });
            throw error;
        } finally {
            if (_inflight?.id === requestId) _inflight = null;
            if (requestId === _requestId) {
                const retryDelay = succeeded
                    ? nextRefreshDelay
                    : _cache && getWorldStateStaleWarning(_cache.data)
                        ? STALE_SOURCE_RETRY_MS
                        : CACHE_TTL;
                scheduleRefresh(retryDelay);
            }
        }
    })();

    _inflight = { id: requestId, controller, promise };
    return promise;
}

export function getCachedWorldState(): WorldStateData | null {
    return _cache?.data ?? null;
}

export function getCacheAge(): number | null {
    if (!_cache) return null;
    return Date.now() - _cache.fetchedAt;
}

// ── Invasion helpers ───────────────────────────────────────────────────────────

export type ProcessedInvasion = Invasion & {
    /** Human-readable node name (before the parenthesis), e.g. "Cypress" */
    nodeName: string;
    /** Planet name parsed from the API node string, e.g. "Pluto" */
    planet: string;
    /** Display label formatted as "Planet (Node)", e.g. "Pluto (Cypress)" */
    displayLabel: string;
};

/** Match the completion percentage shown in the World State page and notification bell. */
export function getInvasionCompletionPercent(invasion: Pick<Invasion, "count" | "requiredRuns" | "completion">): number {
    const percent = invasion.requiredRuns > 0
        ? Math.abs(invasion.count) / invasion.requiredRuns * 100
        : invasion.completion;
    return Number.isFinite(percent) ? percent : 0;
}

/**
 * Parse, deduplicate, and sort invasions for display.
 *
 * - Parses "Node (Planet)" API strings into separate planet/node fields
 * - Deduplicates: if two invasions share the same node+planet+rewards, keeps
 *   only the one with the highest completion % (the other is a stale duplicate)
 * - Sorts by completion percentage (highest first), then planet → nodeName
 *
 * Personal completion-state tie-breaking is left to the caller (requires store access).
 */
export function processInvasions(invasions: Invasion[]): ProcessedInvasion[] {
    // Parse planet/node from "Node (Planet)" format
    const parsed: ProcessedInvasion[] = invasions.map((inv) => {
        const match = inv.node.match(/^(.+?)\s*\((.+?)\)\s*$/);
        const nodeName = match ? match[1].trim() : inv.node;
        const planet   = match ? match[2].trim() : "";
        const displayLabel = planet ? `${planet} (${nodeName})` : inv.node;
        return { ...inv, nodeName, planet, displayLabel };
    });

    // Deduplicate: same node+planet+attacker reward+defender reward → keep highest completion,
    // but always prefer a non-completed invasion over a completed one.
    const seen = new Map<string, ProcessedInvasion>();
    for (const inv of parsed) {
        const key = [
            inv.planet,
            inv.nodeName,
            inv.attackerReward?.asString ?? "",
            inv.defenderReward?.asString ?? "",
        ].join("\x00");
        const existing = seen.get(key);
        if (!existing) {
            seen.set(key, inv);
        } else if (existing.completed && !inv.completed) {
            // Always prefer the active invasion over a completed one with the same rewards.
            seen.set(key, inv);
        } else if (!existing.completed && !inv.completed && inv.completion > existing.completion) {
            seen.set(key, inv);
        }
    }

    const deduped = Array.from(seen.values());

    // Group by planet+node. If ExternalValue invasion at a node is marked completed,
    // the node is mid-transition (old invasion finished, new one queued) —
    // hide ALL invasions at that node until the API cleans up.
    const nodeGroups = new Map<string, ProcessedInvasion[]>();
    for (const inv of deduped) {
        const nodeKey = `${inv.planet}\x00${inv.nodeName}`;
        const group = nodeGroups.get(nodeKey);
        if (group) group.push(inv);
        else nodeGroups.set(nodeKey, [inv]);
    }

    const filtered = deduped.filter((inv) => {
        // Always hide individually completed invasions.
        if (inv.completed) return false;
        // If there are multiple non-completed invasions at this node, show only
        // the active one (count !== 0).
        const nodeKey = `${inv.planet}\x00${inv.nodeName}`;
        const group = nodeGroups.get(nodeKey)!;
        const nonCompleted = group.filter((g) => !g.completed);
        if (nonCompleted.length > 1) {
            return inv.count !== 0;
        }
        return true;
    });

    // Prioritize invasions closest to completion; use location for deterministic ties.
    return filtered.sort((a, b) => {
        const completion = getInvasionCompletionPercent(b) - getInvasionCompletionPercent(a);
        if (completion !== 0) return completion;
        const planet = a.planet.localeCompare(b.planet, undefined, { sensitivity: "base" });
        if (planet !== 0) return planet;
        return a.nodeName.localeCompare(b.nodeName, undefined, { sensitivity: "base" });
    });
}

export type CurrentWorldActivitySummary = {
    alerts: WorldStateAlert[];
    events: WsEvent[];
    invasions: ProcessedInvasion[];
    nightwave: NightwaveAct[];
    total: number;
};

/** Cached community rows remain available as reference data, not current activities. */
export function getActionableWorldActivityFeed(data: WorldStateData): Pick<WorldStateData, "alerts" | "events" | "invasions" | "nightwave"> {
    if (!data.officialFallback) return data;
    return {
        alerts: data.officialFallback.hasAlerts ? data.alerts : [],
        events: [],
        invasions: [],
        nightwave: null,
    };
}

/** One expiry-aware activity view shared by the page, Dashboard, and notification bell. */
export function getCurrentWorldActivitySummary(data: WorldStateData | null, now = Date.now()): CurrentWorldActivitySummary {
    if (!data) return { alerts: [], events: [], invasions: [], nightwave: [], total: 0 };
    const actionable = getActionableWorldActivityFeed(data);
    const alerts = getCurrentWorldAlerts(actionable.alerts, now);
    const events = getCurrentWorldEvents(actionable.events, now);
    const invasions = actionable.invasions.length > 0 ? processInvasions(actionable.invasions) : [];
    const nightwave = getCurrentNightwaveChallenges(actionable.nightwave, now);
    return { alerts, events, invasions, nightwave, total: alerts.length + events.length + invasions.length + nightwave.length };
}
