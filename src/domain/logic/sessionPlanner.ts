import type { DailyAllowanceProgress } from "../account/dailyAllowances";
import { isAdversaryHuntOnlyCatalogId } from "../catalog/adversaryBlueprintWrappers";
import type { PageKey } from "../models/userState";
import type { LiveOpportunity } from "./liveOpportunities";
import type { ProgressionStep } from "./plannerEngine";

export type SessionWindowMinutes = 15 | 30 | 60;

export type SessionStepCategory =
    | "expiring_live"
    | "goal_farm"
    | "unlock"
    | "daily_standing"
    | "weekly_reset"
    | "mastery";

export interface SessionPlannerGoalInput {
    id: string;
    catalogId: string;
    name: string;
    targetQty: number;
    ownedQty: number;
    remainingQty: number;
    isAdversaryHuntOnly?: boolean;
}

export interface SessionPlannerMasteryInput {
    catalogId: string;
    name: string;
    category: string;
    xp: number;
    statusLabel: "Level Up" | "Craft Ready" | "1 Piece Left" | "Preview";
    detailText: string;
    isPreview: boolean;
}

export interface SessionPlannerInput {
    budgetMinutes: SessionWindowMinutes;
    worldStateAvailable: boolean;
    opportunities: ReadonlyArray<LiveOpportunity>;
    actionableUnlocks: ReadonlyArray<ProgressionStep>;
    activeGoals: ReadonlyArray<SessionPlannerGoalInput>;
    featuredMastery: ReadonlyArray<SessionPlannerMasteryInput>;
    allowances: ReadonlyArray<DailyAllowanceProgress>;
    dailyTasksRemaining: number;
    weeklyTasksRemaining: number;
    dailyCountdown: string;
    weeklyCountdown: string;
}

export interface SessionPlanStep {
    id: string;
    title: string;
    subtitle: string;
    category: SessionStepCategory;
    estimatedMinutes: number;
    priorityScore: number;
    whyNow: string;
    assumptionNote: string;
    targetPage: PageKey;
    launchLabel: string;
}

export interface SessionPlanResult {
    budgetMinutes: SessionWindowMinutes;
    totalEstimatedMinutes: number;
    remainingMinutes: number;
    worldStateAvailable: boolean;
    statusNotice: string | null;
    selectedSteps: SessionPlanStep[];
    overflowSteps: SessionPlanStep[];
}

function estimateOpportunityMinutes(opportunity: LiveOpportunity): {
    minutes: number;
    assumptionNote: string;
} {
    switch (opportunity.category) {
        case "baro":
            return {
                minutes: 5,
                assumptionNote: "Estimated ~5m Relay Ducat kiosk + Void Trader visit.",
            };
        case "fissure":
            return {
                minutes: 6,
                assumptionNote: "Estimated ~6m single Void Fissure mission run (non-endless rotation).",
            };
        case "alert":
            return {
                minutes: 8,
                assumptionNote: "Estimated ~8m tactical/gift alert completion.",
            };
        case "invasion":
            return {
                minutes: 15,
                assumptionNote: "Estimated ~15m for 3 Invasion runs to qualify for battle pay.",
            };
        case "duviri":
            return {
                minutes: 15,
                assumptionNote: "Estimated ~15m Undercroft Circuit stage streak toward reward tier.",
            };
        case "event":
        default:
            return {
                minutes: 12,
                assumptionNote: "Estimated ~12m live event objective run.",
            };
    }
}

export function buildExplainableSessionPlan(input: SessionPlannerInput): SessionPlanResult {
    const budgetMinutes: SessionWindowMinutes =
        input.budgetMinutes === 15 || input.budgetMinutes === 30 || input.budgetMinutes === 60
            ? input.budgetMinutes
            : 30;

    const candidates: SessionPlanStep[] = [];

    if (input.worldStateAvailable) {
        const accessibleOpps = input.opportunities.filter((opp) => opp.accessState === "ready");
        for (const opp of accessibleOpps.slice(0, 4)) {
            const { minutes, assumptionNote } = estimateOpportunityMinutes(opp);
            const reasonSummary = opp.matchReasons.length > 0
                ? opp.matchReasons.slice(0, 2).join(" · ")
                : "Active live world-state window";
            candidates.push({
                id: `opp:${opp.id}`,
                title: opp.title,
                subtitle: opp.subtitle,
                category: "expiring_live",
                estimatedMinutes: minutes,
                priorityScore: 100 + Math.min(40, Math.max(0, Math.round(opp.score))),
                whyNow: `Time-limited live window — ${reasonSummary}.`,
                assumptionNote,
                targetPage: opp.targetPage,
                launchLabel:
                    opp.targetPage === "relic_planner"
                        ? "Open Relic Planner"
                        : opp.targetPage === "requirements"
                          ? "Open Farming"
                          : opp.targetPage === "goals"
                            ? "Open Goals"
                            : "Open World State",
            });
        }
    }

    const unblockedUnlocks = input.actionableUnlocks.filter((step) => !step.blocked);
    if (unblockedUnlocks.length > 0) {
        const topUnlock = unblockedUnlocks[0]!;
        candidates.push({
            id: `unlock:${topUnlock.prereqId}`,
            title: `Advance unlock: ${topUnlock.title}`,
            subtitle: topUnlock.tags[0] ?? topUnlock.description,
            category: "unlock",
            estimatedMinutes: 15,
            priorityScore: 92,
            whyNow: `Ready now with zero blocking prerequisites (${unblockedUnlocks.length} actionable ${unblockedUnlocks.length === 1 ? "gate" : "gates"} open).`,
            assumptionNote: "Estimated ~15m quest stage or junction objective segment.",
            targetPage: "prereqs",
            launchLabel: "Open Prerequisites",
        });
    }

    const incompleteGoals = input.activeGoals.filter(
        (g) => g.remainingQty > 0 && !g.isAdversaryHuntOnly && !isAdversaryHuntOnlyCatalogId(g.catalogId),
    );
    if (incompleteGoals.length > 0) {
        const primaryGoal = incompleteGoals[0]!;
        candidates.push({
            id: `goal:${primaryGoal.id}`,
            title: `Farm goal materials: ${primaryGoal.name}`,
            subtitle:
                incompleteGoals.length > 1
                    ? `Primary goal + ${incompleteGoals.length - 1} other pinned ${incompleteGoals.length - 1 === 1 ? "goal" : "goals"}`
                    : `${primaryGoal.remainingQty} remaining`,
            category: "goal_farm",
            estimatedMinutes: 12,
            priorityScore: 88,
            whyNow: `Directly advances your highest-priority pinned goal (${primaryGoal.ownedQty}/${primaryGoal.targetQty} owned) using accessible overlap routes.`,
            assumptionNote: "Estimated ~12m for 1–2 targeted mission or bounty runs.",
            targetPage: "requirements",
            launchLabel: "Open Farming",
        });
    }

    const standingPoolsWithRemaining = input.allowances.filter(
        (pool) => !pool.stale && pool.remaining > 0 && (pool.cap ?? 0) > 0,
    );
    if (standingPoolsWithRemaining.length > 0) {
        const topPool = [...standingPoolsWithRemaining].sort((a, b) => b.remaining - a.remaining)[0]!;
        candidates.push({
            id: `standing:${topPool.key}`,
            title: `Bank ${topPool.label} standing`,
            subtitle: `${topPool.remaining.toLocaleString()} / ${(topPool.cap ?? topPool.remaining).toLocaleString()} remaining today`,
            category: "daily_standing",
            estimatedMinutes: 10,
            priorityScore: 82,
            whyNow: `Daily standing pool resets in ${input.dailyCountdown || "the next UTC cycle"}; unspent allowance does not roll over.`,
            assumptionNote: "Estimated ~10m bounty or token turn-in pass.",
            targetPage: "syndicates",
            launchLabel: "Open Syndicates",
        });
    } else if (input.dailyTasksRemaining > 0) {
        candidates.push({
            id: "reset:daily-checklist",
            title: `Clear ${input.dailyTasksRemaining} remaining daily reset ${input.dailyTasksRemaining === 1 ? "task" : "tasks"}`,
            subtitle: `Resets in ${input.dailyCountdown || "next UTC cycle"}`,
            category: "daily_standing",
            estimatedMinutes: 10,
            priorityScore: 80,
            whyNow: `Daily UTC reset arrives in ${input.dailyCountdown || "under 24h"} with ${input.dailyTasksRemaining} eligible daily ${input.dailyTasksRemaining === 1 ? "activity" : "activities"} still open.`,
            assumptionNote: "Estimated ~10m for fast daily Sortie stage, Synthesis scan, or vendor turn-in.",
            targetPage: "world_state",
            launchLabel: "Open World State",
        });
    }

    const realMasteryItems = input.featuredMastery.filter((item) => !item.isPreview);
    const craftReady = realMasteryItems.find((item) => item.statusLabel === "Craft Ready");
    const levelReady = realMasteryItems.find((item) => item.statusLabel === "Level Up");
    if (craftReady) {
        candidates.push({
            id: `mastery-craft:${craftReady.catalogId}`,
            title: `Start Foundry build: ${craftReady.name}`,
            subtitle: `${craftReady.category} · +${craftReady.xp.toLocaleString()} Mastery XP`,
            category: "mastery",
            estimatedMinutes: 3,
            priorityScore: 85,
            whyNow: "All components are already in your inventory; starting the Foundry timer early saves real-world wait time.",
            assumptionNote: "Estimated ~3m Orbiter Foundry queue check.",
            targetPage: "mastery",
            launchLabel: "Open Mastery",
        });
    }
    if (levelReady) {
        candidates.push({
            id: `mastery-level:${levelReady.catalogId}`,
            title: `Rank up owned gear: ${levelReady.name}`,
            subtitle: `${levelReady.category} · +${levelReady.xp.toLocaleString()} Mastery XP`,
            category: "mastery",
            estimatedMinutes: 10,
            priorityScore: 76,
            whyNow: "Owned unmastered equipment yields immediate Mastery Rank progress without additional farming drops.",
            assumptionNote: "Estimated ~10m Sanctuary Onslaught or Defense affinity run.",
            targetPage: "mastery",
            launchLabel: "Open Mastery",
        });
    }

    if (input.weeklyTasksRemaining > 0) {
        candidates.push({
            id: "reset:weekly-cadence",
            title: `Progress weekly rotation (${input.weeklyTasksRemaining} open)`,
            subtitle: `Weekly reset in ${input.weeklyCountdown || "Monday 00:00 UTC"}`,
            category: "weekly_reset",
            estimatedMinutes: 15,
            priorityScore: 72,
            whyNow: `Weekly Monday 00:00 UTC reset in ${input.weeklyCountdown || "this week"} covers The Descendia, Archon Hunt, Circuit, and Teshin Honors.`,
            assumptionNote: "Estimated ~15m per weekly checkpoint wing or Descendia floor block.",
            targetPage: "world_state",
            launchLabel: "Open World State",
        });
    }

    if (candidates.length === 0) {
        candidates.push({
            id: "fallback:pin-or-explore",
            title: "Pin a target Warframe, weapon, or mod goal",
            subtitle: "Set an active goal to unlock tailored route & fissure matching",
            category: "goal_farm",
            estimatedMinutes: 5,
            priorityScore: 50,
            whyNow: "Active goals let Tenno-Hub match live Void Fissures, shared drop nodes, and prerequisite unlocks to your play window.",
            assumptionNote: "Estimated ~5m Codex / Goals review.",
            targetPage: "goals",
            launchLabel: "Open Goals",
        });
    }

    candidates.sort((a, b) => {
        if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
        if (a.estimatedMinutes !== b.estimatedMinutes) return a.estimatedMinutes - b.estimatedMinutes;
        return a.id.localeCompare(b.id);
    });

    const selectedSteps: SessionPlanStep[] = [];
    const overflowSteps: SessionPlanStep[] = [];
    let usedMinutes = 0;

    for (const step of candidates) {
        if (usedMinutes + step.estimatedMinutes <= budgetMinutes) {
            selectedSteps.push(step);
            usedMinutes += step.estimatedMinutes;
        } else {
            overflowSteps.push(step);
        }
    }

    if (selectedSteps.length === 0 && candidates.length > 0) {
        selectedSteps.push(candidates[0]!);
        usedMinutes = candidates[0]!.estimatedMinutes;
        overflowSteps.splice(0, 1);
    }

    const statusNotice = !input.worldStateAvailable
        ? "Live World State feed unavailable — showing offline unlock, goal, standing, and mastery steps."
        : null;

    return {
        budgetMinutes,
        totalEstimatedMinutes: usedMinutes,
        remainingMinutes: Math.max(0, budgetMinutes - usedMinutes),
        worldStateAvailable: input.worldStateAvailable,
        statusNotice,
        selectedSteps,
        overflowSteps,
    };
}
