import type { Fissure, Invasion, SyndicateMissionBoard, WorldStateData } from "../../lib/worldStateCache";
import { STAR_CHART_NODES } from "../catalog/starChart/nodes";
import { getCanonicalCatalogId } from "../catalog/catalogIdentity";
import {
    extractInvasionRewardEntries,
    resolveInvasionRewardInventory,
    type InvasionParentWeaponStatus,
    type InvasionRewardInventoryLike,
    type InvasionRewardMasteryLike,
} from "./invasionRewards";
import { scoreRelicsForItems } from "../catalog/relicCatalog";
import { sourceIdToStarChartNodeId } from "../../store/starChartNav";

export type FarmRightNowGoal = {
    name?: string;
    itemName?: string;
    catalogId?: string;
    remaining?: number;
    quantity?: number;
};

export type FarmRightNowInput = {
    /** A normalized world-state snapshot, or the world-state data directly. */
    snapshot?: FarmRightNowWorldState | null;
    worldState?: FarmRightNowWorldState | null;
    goalItems?: ReadonlyArray<FarmRightNowGoal | string>;
    /** Required relic tiers inferred by the caller (e.g. ["Neo", "Axi"]). */
    requiredRelicTiers?: ReadonlyArray<string>;
    /** Optional source labels from the farming planner. */
    requiredSources?: ReadonlyArray<{ sourceId?: string; sourceLabel?: string }>;
    /** Optional inventory & mastery slices used to annotate invasion reward counts. */
    inventory?: InvasionRewardInventoryLike | null;
    mastery?: InvasionRewardMasteryLike | null;
    now?: number;
    maxResults?: number;
};

export type FarmRightNowWorldState = Partial<Omit<
    WorldStateData,
    "fissures" | "invasions" | "syndicateMissions" | "alerts" | "sortie" | "arbitration" | "duviriCycle" | "voidTrader" | "vaultTrader"
>> & {
    fissures?: ReadonlyArray<Partial<Fissure>>;
    invasions?: ReadonlyArray<Partial<Invasion>>;
    syndicateMissions?: ReadonlyArray<Partial<SyndicateMissionBoard>>;
    alerts?: ReadonlyArray<Partial<WorldStateData["alerts"][number]>>;
    sortie?: Partial<NonNullable<WorldStateData["sortie"]>> | null;
    arbitration?: Partial<NonNullable<WorldStateData["arbitration"]>> | null;
    duviriCycle?: Partial<NonNullable<WorldStateData["duviriCycle"]>> | null;
    voidTrader?: Partial<NonNullable<WorldStateData["voidTrader"]>> | null;
    vaultTrader?: Partial<NonNullable<WorldStateData["vaultTrader"]>> | null;
};

export type FarmRightNowMatchKind =
    | "fissure"
    | "invasion"
    | "bounty"
    | "cycle"
    | "sortie"
    | "alert"
    | "arbitration"
    | "circuit"
    | "baro"
    | "varzia";

export type FarmRightNowMatch = {
    id: string;
    kind: FarmRightNowMatchKind;
    title: string;
    badge: string;
    why: string;
    timeRemainingMs: number | null;
    node?: string;
    missionType?: string;
    isStorm?: boolean;
    isHard?: boolean;
    worldStateAnchor: string;
    starChartNodeId?: string;
    score: number;
    /** Exact catalog ID of the matched invasion reward when resolved. */
    rewardCatalogId?: string;
    /** Player's current inventory count for the matched invasion reward (null/undefined when untracked). */
    inventoryCount?: number | null;
    /** Hover tooltip describing inventory count, built count, and finished weapon status. */
    inventoryTooltip?: string;
    /** For invasion weapon parts/BPs, whether the finished weapon is mastered or owned. */
    parentWeaponStatus?: InvasionParentWeaponStatus;
};

const RELIC_TIERS = new Set(["lith", "meso", "neo", "axi", "requiem", "omnia"]);
const UNIVERSAL_REWARD = /orokin\s+(?:catalyst|reactor)|forma(?:\s+blueprint)?/i;
const FAST_OR_ENDLESS = /capture|exterminate|rescue|sabotage|survival|defense|interception|excavation|disruption|cascade|armageddon|flood/i;
const STAR_CHART_NODE_IDS = new Set(STAR_CHART_NODES.map((node) => node.id));

function text(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

function normalized(value: unknown): string {
    return text(value).normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function remainingMs(expiry: unknown, now: number): number | null {
    const time = Date.parse(text(expiry));
    return Number.isFinite(time) ? Math.max(0, time - now) : null;
}

function active(entry: { expiry?: unknown; activation?: unknown; expired?: unknown; active?: unknown }, now: number): boolean {
    if (entry.expired === true || entry.active === false) return false;
    const expiry = Date.parse(text(entry.expiry));
    const activation = Date.parse(text(entry.activation));
    return (!Number.isFinite(activation) || activation <= now + 60_000)
        && (!Number.isFinite(expiry) || expiry > now);
}

function rewardStrings(reward: unknown): string[] {
    if (typeof reward === "string") return [reward];
    if (!reward || typeof reward !== "object") return [];
    const row = reward as { asString?: unknown; items?: unknown; countedItems?: unknown };
    const result: string[] = [];
    if (Array.isArray(row.items)) result.push(...row.items.filter((v): v is string => typeof v === "string"));
    if (Array.isArray(row.countedItems)) {
        for (const value of row.countedItems) {
            if (!value || typeof value !== "object") continue;
            const item = value as { type?: unknown; key?: unknown };
            const itemText = text(item.type ?? item.key);
            if (itemText) result.push(itemText);
        }
    }
    if (result.length === 0 && typeof row.asString === "string") result.push(...row.asString.split(/[,·+]/));
    return [...new Set(result.map((value) => value.trim()).filter(Boolean))];
}

function goalNames(input: FarmRightNowInput): string[] {
    return [...new Set((input.goalItems ?? []).map((goal) => typeof goal === "string" ? goal : goal.name ?? goal.itemName ?? goal.catalogId ?? "")
        .map(normalized).filter((value) => value.length > 2))];
}

function matchesGoal(value: string, names: readonly string[]): boolean {
    const candidate = normalized(value);
    return names.some((name) => candidate === name || (name.length > 4 && (candidate.includes(name) || name.includes(candidate))));
}

function tierFor(value: unknown): string {
    const candidate = text(value);
    const match = [...RELIC_TIERS].find((tier) => candidate.toLowerCase().includes(tier));
    return match ? match[0].toUpperCase() + match.slice(1) : candidate;
}

function starChartId(node: string): string | undefined {
    const unwrapped = node.match(/^Unknown node\s*\((.+)\)$/i)?.[1] ?? node;
    const match = unwrapped.match(/^(.+?)\s*\((.+?)\)$/);
    if (!match) return undefined;
    const planetToken = match[2].trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const nodeToken = match[1].trim().toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const candidate = sourceIdToStarChartNodeId(`data:node/${planetToken}/${nodeToken}`);
    if (candidate && STAR_CHART_NODE_IDS.has(candidate)) return candidate;
    const underscorePlanet = planetToken.replace(/-/g, "_");
    const underscoreCandidate = sourceIdToStarChartNodeId(`data:node/${underscorePlanet}/${nodeToken}`);
    return underscoreCandidate && STAR_CHART_NODE_IDS.has(underscoreCandidate) ? underscoreCandidate : undefined;
}

function fissureMatches(
    fissure: Partial<Fissure>,
    tierCounts: ReadonlyMap<string, number>,
    now: number,
): FarmRightNowMatch | null {
    const tier = tierFor(fissure.tier ?? "");
    const tierKey = tier.toLowerCase();
    const isOmnia = tierKey === "omnia";
    let standardTierNeeded = 0;
    for (const [key, count] of tierCounts.entries()) {
        if (key !== "requiem") standardTierNeeded += count;
    }
    const matchCount = isOmnia ? standardTierNeeded : (tierCounts.get(tierKey) ?? 0);
    if (matchCount <= 0) return null;
    const missionType = fissure.missionType ?? "Mission";
    const labels = [tier, missionType, fissure.isStorm ? "Void Storm" : "Void Fissure", fissure.isHard ? "Steel Path" : ""].filter(Boolean);
    const fastBonus = FAST_OR_ENDLESS.test(missionType) ? 8 : 0;
    const why = isOmnia
        ? `Opens ${matchCount} Relic goal${matchCount === 1 ? "" : "s"} (Lith–Axi)`
        : `Matches ${matchCount} ${tier} Relic goal${matchCount === 1 ? "" : "s"}`;
    return {
        id: `fissure:${fissure.id ?? fissure.node ?? tier}`,
        kind: "fissure",
        title: fissure.node || `${tier} Fissure`,
        badge: labels.join(" · "),
        why,
        timeRemainingMs: remainingMs(fissure.expiry, now),
        node: fissure.node,
        missionType,
        isStorm: fissure.isStorm,
        isHard: fissure.isHard,
        worldStateAnchor: fissure.id ?? fissure.node ?? tier,
        starChartNodeId: fissure.node ? starChartId(fissure.node) : undefined,
        score: 80 + fastBonus + Math.min(8, matchCount * 2) + (fissure.isHard ? 2 : 0),
    };
}

function invasionMatches(
    invasion: Partial<Invasion>,
    goalCatalogIds: ReadonlySet<string>,
    input: FarmRightNowInput,
): FarmRightNowMatch | null {
    const entries = [
        ...extractInvasionRewardEntries(invasion.attackerReward),
        ...extractInvasionRewardEntries(invasion.defenderReward),
    ];
    const goalReward = entries.find((entry) => entry.catalogId && goalCatalogIds.has(entry.catalogId))
        ?? entries.find((entry) => {
            if (entry.isCurrency) return false;
            const name = normalized(entry.itemName);
            return input.goalItems?.some((goal) => typeof goal === "string"
                ? normalized(goal) === name
                : !(goal.catalogId && entry.catalogId) && normalized(goal.name ?? goal.itemName) === name);
        });
    const reward = goalReward ?? entries.find((entry) => !entry.isCurrency && UNIVERSAL_REWARD.test(entry.itemName));
    if (!reward) return null;

    const status = resolveInvasionRewardInventory(reward, input.inventory, input.mastery);
    return {
        id: `invasion:${invasion.id ?? invasion.node ?? "active"}`,
        kind: "invasion",
        title: invasion.node || "Active Invasion",
        badge: "Invasion",
        why: `Drops ${reward.label}`,
        timeRemainingMs: null,
        node: invasion.node,
        worldStateAnchor: invasion.id ?? invasion.node ?? "active",
        starChartNodeId: invasion.node ? starChartId(invasion.node) : undefined,
        score: goalReward ? 72 : 58,
        rewardCatalogId: reward.catalogId,
        inventoryCount: status.ownedCount ?? undefined,
        inventoryTooltip: status.tooltip,
        parentWeaponStatus: status.parentWeaponStatus ?? undefined,
    };
}

function boardMatches(board: Partial<SyndicateMissionBoard>, names: readonly string[], now: number): FarmRightNowMatch | null {
    if (!active(board, now)) return null;
    let reward: string | undefined;
    let jobRemaining: number | null = null;
    for (const job of board.jobs ?? []) {
        if (!active(job, now)) continue;
        reward = job.rewardPool?.find((value) => matchesGoal(value, names));
        if (reward) {
            jobRemaining = remainingMs(job.expiry, now);
            break;
        }
    }
    if (!reward) return null;
    const boardRemaining = remainingMs(board.expiry, now);
    const node = board.nodes?.[0] ?? board.syndicate;
    return {
        id: `bounty:${board.id ?? node ?? "active"}`,
        kind: "bounty",
        title: node || "Active Bounty",
        badge: board.syndicate || "Bounty",
        why: `Matches ${reward}`,
        timeRemainingMs: boardRemaining === null || jobRemaining === null
            ? boardRemaining ?? jobRemaining : Math.min(boardRemaining, jobRemaining),
        node,
        worldStateAnchor: board.id ?? node ?? "active",
        starChartNodeId: node ? starChartId(node) : undefined,
        score: 64,
    };
}

export function buildFarmRightNowMatches(input: FarmRightNowInput): FarmRightNowMatch[] {
    const data = input.snapshot ?? input.worldState;
    if (!data) return [];
    const now = input.now ?? Date.now();
    const names = goalNames(input);
    const tierCounts = new Map<string, number>();
    for (const rawTier of input.requiredRelicTiers ?? []) {
        const tier = rawTier.toLowerCase();
        if (RELIC_TIERS.has(tier)) tierCounts.set(tier, (tierCounts.get(tier) ?? 0) + 1);
    }
    const seenRelicSources = new Set<string>();
    for (const source of input.requiredSources ?? []) {
        const sourceText = `${source.sourceId ?? ""} ${source.sourceLabel ?? ""}`;
        const tier = tierFor(sourceText).toLowerCase();
        if (!RELIC_TIERS.has(tier)) continue;
        const sourceKey = `${tier}:${source.sourceId ?? source.sourceLabel ?? ""}`;
        if (seenRelicSources.has(sourceKey)) continue;
        seenRelicSources.add(sourceKey);
        tierCounts.set(tier, (tierCounts.get(tier) ?? 0) + 1);
    }
    const goalCatalogIds = new Set(
        (input.goalItems ?? [])
            .map((goal) => typeof goal === "string" || !goal.catalogId ? "" : getCanonicalCatalogId(goal.catalogId))
            .filter(Boolean),
    );
    if (goalCatalogIds.size > 0) {
        const itemsByTier = new Map<string, Set<string>>();
        for (const scored of scoreRelicsForItems(goalCatalogIds)) {
            const tier = scored.relic.tier.toLowerCase();
            if (!RELIC_TIERS.has(tier)) continue;
            const set = itemsByTier.get(tier) ?? new Set<string>();
            for (const reward of scored.matchedItems) {
                if (reward.catalogId) set.add(reward.catalogId);
            }
            itemsByTier.set(tier, set);
        }
        for (const [tier, itemSet] of itemsByTier) {
            const current = tierCounts.get(tier) ?? 0;
            if (itemSet.size > current) tierCounts.set(tier, itemSet.size);
        }
    }
    const matches: FarmRightNowMatch[] = [];
    for (const fissure of data.fissures ?? []) {
        if (active(fissure, now)) {
            const match = fissureMatches(fissure, tierCounts, now);
            if (match) matches.push(match);
        }
    }
    for (const invasion of data.invasions ?? []) {
        if (!invasion.completed) {
            const match = invasionMatches(invasion, goalCatalogIds, input);
            if (match) matches.push(match);
        }
    }
    for (const board of data.syndicateMissions ?? []) {
        const match = boardMatches(board, names, now);
        if (match) matches.push(match);
    }

    if (data.sortie && active(data.sortie, now)) {
        const sortie = data.sortie;
        matches.push({
            id: `sortie:${sortie.boss ?? "daily"}`,
            kind: "sortie",
            title: sortie.boss ? `Sortie: ${sortie.boss}` : "Daily Sortie",
            badge: ["Sortie", sortie.faction].filter(Boolean).join(" · "),
            why: "Daily Sortie — Ayatan, Riven, Forma & Endo",
            timeRemainingMs: remainingMs(sortie.expiry, now),
            worldStateAnchor: sortie.boss ?? "sortie",
            score: 62,
        });
    }

    for (const alert of data.alerts ?? []) {
        if (!active(alert, now)) continue;
        const rewards = rewardStrings(alert.reward);
        const goalReward = rewards.find((reward) => matchesGoal(reward, names));
        const universal = rewards.find((reward) => UNIVERSAL_REWARD.test(reward));
        const reward = goalReward ?? universal ?? rewards[0];
        if (!reward) continue;
        const node = alert.node;
        matches.push({
            id: `alert:${alert.id ?? node ?? reward}`,
            kind: "alert",
            title: node || "Active Alert",
            badge: ["Alert", alert.missionType].filter(Boolean).join(" · "),
            why: `Drops ${reward}`,
            timeRemainingMs: remainingMs(alert.expiry, now),
            node,
            missionType: alert.missionType,
            worldStateAnchor: alert.id ?? node ?? "alert",
            starChartNodeId: node ? starChartId(node) : undefined,
            score: goalReward ? 76 : universal ? 64 : 50,
        });
    }

    if (data.arbitration && active(data.arbitration, now)) {
        const arb = data.arbitration;
        const arbGoal = names.some((n) => n.includes("vitus") || n.includes("galvanized") || n.includes("adaptation") || n.includes("rolling guard"));
        matches.push({
            id: `arbitration:${arb.node ?? arb.type ?? "active"}`,
            kind: "arbitration",
            title: arb.node || "Arbitration",
            badge: ["Arbitration", arb.type].filter(Boolean).join(" · "),
            why: `Vitus Essence & Galvanized Mods${arb.enemy ? ` (${arb.enemy})` : ""}`,
            timeRemainingMs: remainingMs(arb.expiry, now),
            node: arb.node,
            missionType: arb.type,
            worldStateAnchor: arb.node ?? "arbitration",
            starChartNodeId: arb.node ? starChartId(arb.node) : undefined,
            score: arbGoal ? 74 : 60,
        });
    }

    if (data.duviriCycle && active(data.duviriCycle, now)) {
        const duviri = data.duviriCycle;
        for (const group of duviri.choices ?? []) {
            const isSteelPath = group.category === "hard";
            const matchedChoice = (group.choices ?? []).find((choice) => matchesGoal(String(choice), names));
            if (matchedChoice || (group.choices?.length ?? 0) > 0) {
                matches.push({
                    id: `circuit:${group.category ?? "normal"}`,
                    kind: "circuit",
                    title: isSteelPath ? "Steel Path Circuit (Incarnon)" : "Normal Circuit (Warframes)",
                    badge: ["Duviri Circuit", duviri.state].filter(Boolean).join(" · "),
                        why: matchedChoice
                            ? `Weekly pool includes ${String(matchedChoice)}`
                        : `Weekly pool: ${(group.choices ?? []).slice(0, 3).join(", ")}`,
                    timeRemainingMs: remainingMs(duviri.expiry, now),
                    isHard: isSteelPath,
                    worldStateAnchor: `circuit-${group.category ?? "normal"}`,
                    score: matchedChoice ? 78 : 48,
                });
            }
        }
    }

    if (data.voidTrader && data.voidTrader.active && active(data.voidTrader, now)) {
        const baro = data.voidTrader;
        const matchedItem = (baro.inventory ?? []).find((entry) => matchesGoal(entry.item ?? "", names))?.item;
        matches.push({
            id: `baro:${baro.location ?? "active"}`,
            kind: "baro",
            title: `Baro Ki'Teer · ${baro.location || "Relay"}`,
            badge: "Void Trader",
            why: matchedItem ? `Sells ${matchedItem}` : `Active at ${baro.location || "Relay"} (${baro.inventory?.length ?? 0} items)`,
            timeRemainingMs: remainingMs(baro.expiry, now),
            worldStateAnchor: baro.location ?? "baro",
            score: matchedItem ? 78 : 56,
        });
    }

    if (data.vaultTrader && data.vaultTrader.active && active(data.vaultTrader, now)) {
        const varzia = data.vaultTrader;
        const matchedItem = (varzia.inventory ?? []).find((entry) => matchesGoal(entry.item ?? "", names))?.item;
        matches.push({
            id: `varzia:${varzia.location ?? "active"}`,
            kind: "varzia",
            title: "Varzia · Prime Resurgence",
            badge: "Prime Resurgence",
            why: matchedItem ? `Offers ${matchedItem}` : "Active Prime Resurgence rotation",
            timeRemainingMs: remainingMs(varzia.expiry, now),
            worldStateAnchor: varzia.location ?? "varzia",
            score: matchedItem ? 78 : 54,
        });
    }

    const deduped = new Map<string, FarmRightNowMatch>();
    for (const match of matches) {
        const existing = deduped.get(match.id);
        if (!existing || match.score > existing.score) deduped.set(match.id, match);
    }

    return [...deduped.values()]
        .sort((a, b) => b.score - a.score || (b.timeRemainingMs ?? 0) - (a.timeRemainingMs ?? 0) || a.title.localeCompare(b.title))
        .slice(0, Math.max(0, input.maxResults ?? 3));
}
