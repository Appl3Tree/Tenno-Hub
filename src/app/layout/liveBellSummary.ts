import {
    hasUnownedInvasionWeaponPart,
    type InvasionRewardInventoryLike,
    type InvasionRewardMasteryLike,
} from "../../domain/logic/invasionRewards";
import type { LiveOpportunity } from "../../domain/logic/liveOpportunities";
import {
    alertCompletionKey,
    eventCompletionKey,
    getInvasionCompletionPercent,
    isWorldStateEntryActive,
    type Invasion,
    type InvasionReward,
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
    attackerRewardData: InvasionReward | null;
    defenderRewardData: InvasionReward | null;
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
    attackerRewardData: InvasionReward | null;
    defenderRewardData: InvasionReward | null;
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
    urgentEvents: BellActiveItem[];
    allInvasions: BellInvasionItem[];
    activeItems: BellActiveItem[];
    goalSignals: BellGoalSignal[];
};

/**
 * Only genuinely rare rewards qualify as Urgent. Routine Lab Resources
 * (Fieldron, Detonite Injector, Mutagen Mass) and Mutalist Alad V Nav
 * stay in the Invasions tab unless matched by an active pinned goal.
 */
const URGENT_REWARD_PATTERNS: ReadonlyArray<{ pattern: RegExp; tag: string }> = [
    { pattern: /orokin catalyst/i, tag: "Catalyst" },
    { pattern: /orokin reactor/i, tag: "Reactor" },
    { pattern: /\bforma\b/i, tag: "Forma" },
    { pattern: /exilus/i, tag: "Exilus" },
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

export function resolveRareHighlightTag(rewardText: string): string | null {
    for (const entry of URGENT_REWARD_PATTERNS) {
        if (entry.pattern.test(rewardText)) return entry.tag;
    }
    return null;
}

export function resolveInvasionHighlightTag(
    invasion: Pick<Invasion, "attackerReward" | "defenderReward" | "rewardTypes">,
    inventory?: InvasionRewardInventoryLike | null,
    mastery?: InvasionRewardMasteryLike | null,
): string | null {
    const rewardSummary = [
        invasion.attackerReward?.asString,
        invasion.defenderReward?.asString,
        ...invasion.rewardTypes,
    ]
        .filter(Boolean)
        .join(" · ");
    const rareTag = resolveRareHighlightTag(rewardSummary);
    if (rareTag) return rareTag;
    return hasUnownedInvasionWeaponPart(
        [invasion.attackerReward, invasion.defenderReward],
        inventory,
        mastery,
    )
        ? "Weapon Part"
        : null;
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
    inventory?: InvasionRewardInventoryLike | null;
    mastery?: InvasionRewardMasteryLike | null;
    now: number;
    doneInvasions?: ReadonlySet<string>;
    doneAlerts?: ReadonlySet<string>;
    doneEvents?: ReadonlySet<string>;
    doneNightwave?: ReadonlySet<string>;
}): LiveBellSummary {
    const urgentRewards: BellUrgentReward[] = [];
    const allInvasions: BellInvasionItem[] = [];
    const urgentInvasionIds = new Set<string>();

    for (const invasion of input.invasions) {
        if (invasion.completed) continue;
        const rewardSummary = collectInvasionRewards(invasion);
        const highlightTag = resolveInvasionHighlightTag(invasion, input.inventory, input.mastery);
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
            attackerRewardData: invasion.attackerReward,
            defenderRewardData: invasion.defenderReward,
            attackerTone,
            defenderTone,
            vsInfestation: invasion.vsInfestation,
            completion,
            highlightTag,
            isDone,
            eta: invasion.eta || undefined,
        });

        if (!highlightTag) continue;
        urgentInvasionIds.add(invasion.id);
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
            attackerRewardData: invasion.attackerReward,
            defenderRewardData: invasion.defenderReward,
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

    const urgentAlertIds = new Set<string>();
    for (const alert of input.alerts) {
        if (!isWorldStateEntryActive(alert, input.now)) continue;
        const rewardText = [alert.reward, ...alert.items].filter(Boolean).join(" · ");
        const highlightTag = resolveRareHighlightTag(rewardText);
        if (!highlightTag) continue;
        const completionKey = alertCompletionKey(alert);
        urgentAlertIds.add(alert.id);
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
            attackerRewardData: null,
            defenderRewardData: null,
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

    const activeAlerts = input.alerts.filter((alert) => isWorldStateEntryActive(alert, input.now));
    const activeEvents = input.events.filter((event) => isWorldStateEntryActive(event, input.now));
    const activeNightwave = input.nightwave.filter((act) => isWorldStateEntryActive(act, input.now));

    const activeItems: BellActiveItem[] = [
        ...activeAlerts.map((alert) => {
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
        ...activeEvents.map((event) => {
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
        ...activeNightwave.map((act) => ({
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
        .sort((left, right) => {
            if (left.isDone !== right.isDone) return left.isDone ? 1 : -1;
            const order = { alert: 0, event: 1, nightwave: 2 };
            return order[left.kind] - order[right.kind];
        });

    const urgentEvents = activeItems.filter((item) => item.kind === "event");
    const activeEventIds = new Set(urgentEvents.map((item) => item.id));
    const doneAlertIds = new Set(
        activeItems.filter((item) => item.kind === "alert" && item.isDone).map((item) => item.id),
    );

    const goalSignals: BellGoalSignal[] = (input.opportunities ?? [])
        .filter((opp) => {
            if (opp.accessState !== "ready") return false;
            // Urgent goal signals are strictly pinned-goal matches; unpinned "Unowned"
            // vendor/catalogue offers (e.g. Varzia Prime Resurgence) must not pollute Urgent.
            const hasPinnedGoalMatch = opp.matchReasons.some((reason) =>
                /^goal match\b|\bgoal relics?\b|\brelic match\b/i.test(reason),
            );
            if (!hasPinnedGoalMatch) return false;

            // Exclude activities already completed or already shown in Urgent sections.
            if (opp.id.startsWith("invasion:")) {
                const invId = opp.id.slice("invasion:".length);
                if (input.doneInvasions?.has(invId) || urgentInvasionIds.has(invId)) return false;
            }
            if (opp.id.startsWith("alert:")) {
                const alertId = opp.id.slice("alert:".length);
                if (doneAlertIds.has(alertId) || urgentAlertIds.has(alertId)) return false;
            }
            if (opp.id.startsWith("event:")) {
                const eventId = opp.id.slice("event:".length);
                if (activeEventIds.has(eventId)) return false;
            }
            return true;
        })
        .slice(0, 3)
        .map((opp) => ({
            id: opp.id,
            title: opp.title,
            subtitle: opp.subtitle,
            reason: opp.matchReasons[0] ?? "Matches pinned goal",
            category: opp.category,
            targetPage: opp.targetPage,
        }));

    return { urgentRewards, urgentEvents, allInvasions, activeItems, goalSignals };
}

/**
 * Counts only pending Urgent items so the topbar bell badge matches the Urgent tab
 * and clears cleanly once urgent rewards, limited events, goal matches, and active Baro are handled.
 */
export function getBellBadgeCount(
    summary: LiveBellSummary,
    flags: { baroActive: boolean },
): number {
    const pendingUrgentRewards = summary.urgentRewards.filter((item) => !item.isDone).length;
    const pendingUrgentEvents = summary.urgentEvents.filter((item) => !item.isDone).length;
    const readyGoalSignals = summary.goalSignals.length;
    return (
        pendingUrgentRewards +
        pendingUrgentEvents +
        readyGoalSignals +
        Number(flags.baroActive)
    );
}
