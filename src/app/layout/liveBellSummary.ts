import type { LiveOpportunity } from "../../domain/logic/liveOpportunities";
import {
    alertCompletionKey,
    eventCompletionKey,
    getInvasionCompletionPercent,
    type Invasion,
    type NightwaveAct,
    type WorldStateAlert,
    type WsEvent,
} from "../../lib/worldStateCache";

export type BellFactionTone = "grineer" | "corpus" | "infested" | "orokin" | "tenno" | "neutral";

export type BellUrgentReward = {
    kind: "invasion" | "alert";
    invasionId: string;
    completionKey?: string;
    node: string;
    displayLabel: string;
    rewardSummary: string;
    highlightTag: string;
    completion: number;
    attacker: string;
    defender: string;
    attackerReward: string;
    defenderReward: string;
    attackerTone: BellFactionTone;
    defenderTone: BellFactionTone;
    vsInfestation: boolean;
    isDone: boolean;
};

export type BellInvasionItem = {
    invasionId: string;
    node: string;
    desc: string;
    attacker: string;
    defender: string;
    attackerReward: string;
    defenderReward: string;
    attackerTone: BellFactionTone;
    defenderTone: BellFactionTone;
    vsInfestation: boolean;
    completion: number;
    highlightTag: string | null;
    isDone: boolean;
    eta?: string;
};

export type BellActiveItem = {
    id: string;
    kind: "alert" | "event" | "nightwave";
    label: string;
    subtitle: string;
    expiry: string;
    completionKey: string | null;
    isDone: boolean;
    badge: string;
    node?: string;
    missionType?: string;
    faction?: string;
    levelRange?: string;
    reward?: string;
    reputation?: number;
    description?: string;
    categoryLabel?: string;
};

export type BellGoalSignal = {
    id: string;
    title: string;
    subtitle: string;
    reason: string;
    category: LiveOpportunity["category"];
    targetPage: LiveOpportunity["targetPage"];
};

export type LiveBellSummary = {
    urgentRewards: BellUrgentReward[];
    allInvasions: BellInvasionItem[];
    activeItems: BellActiveItem[];
    goalSignals: BellGoalSignal[];
};

const URGENT_REWARD_PATTERNS: ReadonlyArray<{ pattern: RegExp; tag: string }> = [
    { pattern: /orokin catalyst/i, tag: "Catalyst" },
    { pattern: /orokin reactor/i, tag: "Reactor" },
    { pattern: /\bforma\b/i, tag: "Forma" },
    { pattern: /exilus/i, tag: "Exilus" },
    { pattern: /mutalist alad v/i, tag: "Alad V Nav" },
    { pattern: /\b(fieldron|detonite|mutagen)\b/i, tag: "Lab Resource" },
];

function collectInvasionRewards(invasion: Invasion): string {
    return [
        invasion.attackerReward?.asString,
        invasion.defenderReward?.asString,
        ...invasion.rewardTypes,
    ]
        .filter(Boolean)
        .join(" · ");
}

function resolveHighlightTag(rewardText: string): string | null {
    for (const entry of URGENT_REWARD_PATTERNS) {
        if (entry.pattern.test(rewardText)) return entry.tag;
    }
    return null;
}

function resolveFactionTone(value: string): BellFactionTone {
    const faction = value.toLowerCase();
    if (faction.includes("grineer")) return "grineer";
    if (faction.includes("corpus")) return "corpus";
    if (faction.includes("infested")) return "infested";
    if (faction.includes("orokin")) return "orokin";
    if (faction.includes("tenno")) return "tenno";
    return "neutral";
}

function formatLevelRange(minLevel?: number, maxLevel?: number): string | undefined {
    const hasMin = typeof minLevel === "number" && Number.isFinite(minLevel) && minLevel > 0;
    const hasMax = typeof maxLevel === "number" && Number.isFinite(maxLevel) && maxLevel > 0;
    if (hasMin && hasMax) {
        return minLevel === maxLevel ? `Lv ${minLevel}` : `Lv ${minLevel}–${maxLevel}`;
    }
    if (hasMin) return `Lv ${minLevel}+`;
    if (hasMax) return `Lv ≤${maxLevel}`;
    return undefined;
}

export function formatBellExpiry(expiry: string | undefined, now: number): string {
    if (!expiry) return "Active";
    const remaining = new Date(expiry).getTime() - now;
    if (!Number.isFinite(remaining)) return "Active";
    if (remaining <= 0) return "Expired";
    const totalSeconds = Math.floor(remaining / 1000);
    const totalMinutes = Math.floor(totalSeconds / 60);
    const totalHours = Math.floor(totalMinutes / 60);
    const days = Math.floor(totalHours / 24);
    if (days > 0) return `${days}d ${totalHours % 24}h`;
    if (totalHours > 0) return `${totalHours}h ${totalMinutes % 60}m`;
    if (totalMinutes > 0) return `${totalMinutes}m ${totalSeconds % 60}s`;
    return `${totalSeconds}s`;
}

export function buildLiveBellSummary(input: {
    invasions: readonly Invasion[];
    alerts: readonly WorldStateAlert[];
    events: readonly WsEvent[];
    nightwave: readonly NightwaveAct[];
    opportunities?: readonly LiveOpportunity[];
    now: number;
    doneInvasions?: ReadonlySet<string>;
    doneAlerts?: ReadonlySet<string>;
    doneEvents?: ReadonlySet<string>;
    doneNightwave?: ReadonlySet<string>;
}): LiveBellSummary {
    const urgentRewards: BellUrgentReward[] = [];
    const allInvasions: BellInvasionItem[] = [];
    for (const invasion of input.invasions) {
        if (invasion.completed) continue;
        const rewardSummary = collectInvasionRewards(invasion);
        const highlightTag = resolveHighlightTag(rewardSummary);
        const completion = Math.max(0, Math.min(100, getInvasionCompletionPercent(invasion)));
        const attackerReward = invasion.attackerReward?.asString ?? "";
        const defenderReward = invasion.defenderReward?.asString ?? "";
        const attackerTone = resolveFactionTone(invasion.attackingFaction);
        const defenderTone = resolveFactionTone(invasion.defendingFaction);
        const isDone = Boolean(input.doneInvasions?.has(invasion.id));

        allInvasions.push({
            invasionId: invasion.id,
            node: invasion.node,
            desc: invasion.desc,
            attacker: invasion.attackingFaction,
            defender: invasion.defendingFaction,
            attackerReward,
            defenderReward,
            attackerTone,
            defenderTone,
            vsInfestation: invasion.vsInfestation,
            completion,
            highlightTag,
            isDone,
            eta: invasion.eta || undefined,
        });

        if (!highlightTag) continue;
        urgentRewards.push({
            kind: "invasion",
            invasionId: invasion.id,
            node: invasion.node,
            displayLabel: invasion.desc ? `${invasion.node} · ${invasion.desc}` : invasion.node,
            rewardSummary: [attackerReward, defenderReward].filter(Boolean).join(" / ") || rewardSummary,
            highlightTag,
            completion,
            attacker: invasion.attackingFaction,
            defender: invasion.defendingFaction,
            attackerReward,
            defenderReward,
            attackerTone,
            defenderTone,
            vsInfestation: invasion.vsInfestation,
            isDone,
        });
    }

    allInvasions.sort((left, right) => {
        if (left.isDone !== right.isDone) return left.isDone ? 1 : -1;
        if ((left.highlightTag !== null) !== (right.highlightTag !== null)) {
            return left.highlightTag !== null ? -1 : 1;
        }
        return right.completion - left.completion;
    });

    for (const alert of input.alerts) {
        if (alert.expiry && new Date(alert.expiry).getTime() <= input.now) continue;
        const rewardText = [alert.reward, ...alert.items].filter(Boolean).join(" · ");
        const highlightTag = resolveHighlightTag(rewardText);
        if (!highlightTag || !["Catalyst", "Reactor", "Forma", "Exilus"].includes(highlightTag)) continue;
        const completionKey = alertCompletionKey(alert);
        urgentRewards.push({
            kind: "alert",
            invasionId: `alert:${alert.id}`,
            completionKey: completionKey ?? undefined,
            node: alert.node,
            displayLabel: alert.node ? `${alert.node} · ${alert.missionType || "Alert"}` : (alert.description || "Alert"),
            rewardSummary: alert.reward || alert.items.join(" · "),
            highlightTag,
            completion: 100,
            attacker: alert.faction,
            defender: "",
            attackerReward: alert.reward || alert.items.join(" · "),
            defenderReward: "",
            attackerTone: resolveFactionTone(alert.faction),
            defenderTone: "neutral",
            vsInfestation: false,
            isDone: Boolean(completionKey && input.doneAlerts?.has(completionKey)),
        });
    }

    urgentRewards.sort((left, right) => {
        if (left.isDone !== right.isDone) return left.isDone ? 1 : -1;
        return right.completion - left.completion;
    });

    const activeItems: BellActiveItem[] = [
        ...input.alerts.map((alert) => {
            const completionKey = alertCompletionKey(alert);
            const rewardText =
                alert.reward ||
                (alert.items.length > 0
                    ? alert.items.join(" · ")
                    : alert.credits > 0
                      ? `${alert.credits.toLocaleString()} Credits`
                      : undefined);
            return {
                id: alert.id,
                kind: "alert" as const,
                label: alert.description || alert.missionType || "Alert",
                subtitle: [alert.node, alert.faction, alert.reward].filter(Boolean).join(" · "),
                expiry: alert.expiry,
                completionKey,
                isDone: Boolean(completionKey && input.doneAlerts?.has(completionKey)),
                badge: "ALERT",
                node: alert.node || undefined,
                missionType: alert.missionType || undefined,
                faction: alert.faction || undefined,
                levelRange: formatLevelRange(alert.minEnemyLevel, alert.maxEnemyLevel),
                reward: rewardText,
                description: alert.description || undefined,
                categoryLabel: "Alert",
            };
        }),
        ...input.events.map((event) => {
            const completionKey = eventCompletionKey(event);
            const rewardText = event.rewards
                .map((r) => r.asString || r.items.join(", "))
                .filter(Boolean)
                .join(" · ") || undefined;
            const objectiveText =
                event.tooltip && event.tooltip !== event.description
                    ? event.tooltip
                    : event.description || undefined;
            return {
                id: event.id,
                kind: "event" as const,
                label: event.description || event.tooltip || "Active event",
                subtitle: [event.node ?? event.victimNode, event.rewards[0]?.asString].filter(Boolean).join(" · "),
                expiry: event.expiry,
                completionKey,
                isDone: Boolean(completionKey && input.doneEvents?.has(completionKey)),
                badge: "EVENT",
                node: (event.node ?? event.victimNode) || undefined,
                faction: event.affiliatedWith || undefined,
                reward: rewardText,
                description: objectiveText,
                categoryLabel: "Event",
            };
        }),
        ...input.nightwave.map((act) => ({
            id: act.id,
            kind: "nightwave" as const,
            label: act.title,
            subtitle: `${act.reputation.toLocaleString()} rep · ${act.desc}`,
            expiry: act.expiry,
            completionKey: act.id,
            isDone: Boolean(input.doneNightwave?.has(act.id)),
            badge: act.isElite ? "ELITE" : act.isDaily ? "DAILY" : "WK",
            reputation: act.reputation,
            description: act.desc || undefined,
            categoryLabel: act.isElite ? "Elite Weekly" : act.isDaily ? "Daily" : "Weekly",
        })),
    ]
        .filter((item) => !item.expiry || new Date(item.expiry).getTime() > input.now)
        .sort((left, right) => {
            if (left.isDone !== right.isDone) return left.isDone ? 1 : -1;
            const order = { alert: 0, event: 1, nightwave: 2 };
            return order[left.kind] - order[right.kind];
        });

    const goalSignals: BellGoalSignal[] = (input.opportunities ?? [])
        .filter(
            (opp) =>
                opp.accessState === "ready" &&
                opp.matchReasons.some((reason) => /goal|relic match|unowned/i.test(reason)),
        )
        .slice(0, 3)
        .map((opp) => {
            const hasGoal = opp.matchReasons.some((reason) => /goal|relic match/i.test(reason));
            const reason = hasGoal
                ? (opp.matchReasons[0] ?? "Matches pinned goal")
                : `Unowned · ${opp.matchReasons[0] ?? "Equipment"}`;
            return {
                id: opp.id,
                title: opp.title,
                subtitle: opp.subtitle,
                reason,
                category: opp.category,
                targetPage: opp.targetPage,
            };
        });

    return { urgentRewards, allInvasions, activeItems, goalSignals };
}

/**
 * Counts only high-signal pending items so the bell badge stays calm and informative
 * instead of showing noisy weekly-challenge totals.
 */
export function getBellBadgeCount(
    summary: LiveBellSummary,
    flags: { baroActive: boolean; sentientActive: boolean; varziaActive?: boolean },
): number {
    const pendingUrgent = summary.urgentRewards.filter((item) => !item.isDone).length;
    const urgentAlertIds = new Set(summary.urgentRewards
        .filter((item) => item.invasionId.startsWith("alert:"))
        .map((item) => item.invasionId.slice("alert:".length)));
    const pendingAlertsAndEvents = summary.activeItems.filter(
        (item) => !item.isDone
            && (item.kind === "event" || (item.kind === "alert" && !urgentAlertIds.has(item.id))),
    ).length;
    const readyGoalSignals = summary.goalSignals.length;
    return (
        pendingUrgent +
        pendingAlertsAndEvents +
        readyGoalSignals +
        Number(flags.baroActive) +
        Number(flags.sentientActive) +
        Number(Boolean(flags.varziaActive))
    );
}
