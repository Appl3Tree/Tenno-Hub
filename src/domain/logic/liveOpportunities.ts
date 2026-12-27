import { filterWorldStateNodeContent } from "../../lib/worldStateVisibility";
import {
    getActionableWorldActivityFeed,
    getCurrentWorldAlerts,
    getCurrentWorldEvents,
    isWorldStateEntryActive,
    type Fissure,
    type Invasion,
    type WorldStateData,
    type WorldStateSnapshot,
} from "../../lib/worldStateCache";
import { FULL_CATALOG, type CatalogId } from "../catalog/loadFullCatalog";
import { getRelicsContainingItem, scoreRelicsForItems } from "../catalog/relicCatalog";
import { PR } from "../ids/prereqIds";
import { getOwnedRelicCount } from "../items/relicInventory";
import { canShowFarmingCatalogItem } from "./farmingPlannerAccess";
import { extractInvasionRewardEntries, resolveInvasionRewardInventory } from "./invasionRewards";
import { buildCatalogSharedRequirementPlan } from "./sharedRequirementCatalog";
import { canRevealSpoilerRegion, type SpoilerRegion } from "./spoilerRegionAccess";
import { isSteelPathUnlockedFromNodeCompletion } from "./starChartProgression";

export type LiveOpportunityCategory = "fissure" | "invasion" | "baro" | "alert" | "event" | "duviri";
export type LiveOpportunityAccessState = "ready" | "locked";
export type LiveOpportunityTargetPage = "relic_planner" | "requirements" | "world_state" | "goals";

export type LiveOpportunity = {
    id: string;
    category: LiveOpportunityCategory;
    title: string;
    subtitle: string;
    matchReasons: string[];
    accessState: LiveOpportunityAccessState;
    lockReason?: string;
    score: number;
    targetPage: LiveOpportunityTargetPage;
    worldStateAnchor?: string;
};

export type LiveOpportunityGoal = {
    id?: string;
    type?: string;
    catalogId: string;
    qty?: number;
    isActive?: boolean;
    name?: string;
    displayName?: string;
    itemName?: string;
    primeTier?: string;
};

export type LiveOpportunityInventory = {
    counts?: Record<string, number>;
    foundryCounts?: Record<string, number>;
    credits?: number;
    modRanks?: Record<string, number>;
    modRankCounts?: Record<string, Record<string, number>>;
    modUnknownRankCounts?: Record<string, number>;
    arcaneRanks?: Record<string, Record<string, number>>;
    arcaneRankCounts?: Record<string, Record<string, number>>;
    arcaneUnknownRankCounts?: Record<string, number>;
};

export type LiveOpportunityInput = {
    snapshot: WorldStateSnapshot | null;
    now: number;
    goals: ReadonlyArray<LiveOpportunityGoal>;
    inventory: LiveOpportunityInventory;
    completedPrereqs: Record<string, boolean | undefined>;
    starChartCompletedNodes: Record<string, boolean | undefined>;
    spoilerProtectionEnabled: boolean;
    masteryRank: number | null;
};

export type LiveOpportunityBadge = {
    labels: string[];
    matchReasons: string[];
    score: number;
    accessState: LiveOpportunityAccessState;
};

export type WorldStateOpportunityIndex = {
    byFissureId: Record<string, LiveOpportunityBadge>;
    byInvasionId: Record<string, LiveOpportunityBadge>;
    byBaroItem: Record<string, LiveOpportunityBadge>;
    byActivityId: Record<string, LiveOpportunityBadge>;
    fissures: Record<string, LiveOpportunityBadge>;
    invasions: Record<string, LiveOpportunityBadge>;
    baroItems: Record<string, LiveOpportunityBadge>;
    activities: Record<string, LiveOpportunityBadge>;
};

const RELIC_TIERS = ["Lith", "Meso", "Neo", "Axi", "Requiem", "Omnia"] as const;
const STANDARD_TIERS = new Set(["Lith", "Meso", "Neo", "Axi"]);
const CURRENCY_LABELS: Record<string, true> = {
    credits: true,
    ducats: true,
    platinum: true,
    endo: true,
    "steel essence": true,
    "nora s creds": true,
    aya: true,
    "regal aya": true,
};
const GOAL_ONLY_INVASION_RESOURCES: Record<string, true> = {
    fieldron: true,
    "detonite injector": true,
    "mutagen mass": true,
    "mutalist alad v nav coordinate": true,
};
const EVERGREEN_INVASION_REWARDS = /\b(forma|orokin catalyst|orokin reactor|exilus|vandal|wraith|sheev|snipetron|dera|karak|latron|strun|twin vipers|machete)\b/i;
const BARO_COSMETIC_RE = /\b(glyph|noggle|display|skin|syandana|armor|chest|shoulder|leg|emblem|sigil|sugatra|sekhara|palette|emote|scene|captura|stencil|decor|statue|mask|hood|earpiece|ephemera|floof|poster|somachord|shawzin|pack|booster|beacon)\b/i;
const BARO_EQUIPMENT_CATEGORIES: Record<string, true> = {
    primary: true,
    secondary: true,
    melee: true,
    archwing: true,
    "arch-gun": true,
    "arch-melee": true,
    sentinels: true,
    pets: true,
    warframes: true,
    mods: true,
    arcanes: true,
};
const EMPTY_DATA: WorldStateData = {
    buildLabel: "", apiTimestamp: "", alertsApiTimestamp: "", alerts: [], fissures: [], invasions: [],
    cetusCycle: null, vallisCycle: null, cambionCycle: null, zarimanCycle: null, earthCycle: null,
    events: [], sortie: null, archonHunt: null, nightwave: null, voidTrader: null, voidTraders: [], vaultTrader: null,
    duviriCycle: null, steelPath: null, constructionProgress: null, dailyDeals: [], syndicateMissions: [],
    sentientOutposts: null, archimedeas: [], calendar: null, simaris: null, globalUpgrades: [], news: [],
    arbitration: null, kuva: [], persistentEnemies: [], darkSectors: [], flashSales: [], conclaveChallenges: [],
    descendia: null, descendiaRotation: null, clanWeeklyInitiative: null, faceoffBonus: null, kinepage: null,
};

function normalizeLabel(value: string): string {
    return value
        .normalize("NFKC")
        .toLowerCase()
        .replace(/^\d+\s*[×x]\s*/i, "")
        .replace(/\s*[×x]\s*\d+$/i, "")
        .replace(/\bblueprint\b/gi, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .replace(/\s+/g, " ");
}

function normalizeExact(value: string): string {
    return value
        .normalize("NFKC")
        .toLowerCase()
        .replace(/^\d+\s*[×x]\s*/i, "")
        .replace(/\s*[×x]\s*\d+$/i, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .replace(/\s+/g, " ");
}

function tokenName(value: string): string {
    const tail = value.split("/").filter(Boolean).at(-1) ?? value;
    return tail
        .replace(/Blueprint$/i, " Blueprint")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .replace(/[_-]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function namesForCatalogEntry(catalogId: string, explicitNames: Array<string | undefined>): string[] {
    const catalogRecord = FULL_CATALOG.recordsById[catalogId as CatalogId];
    const rawValues = [
        ...explicitNames,
        catalogRecord?.displayName,
        tokenName(catalogId),
    ].filter((value): value is string => typeof value === "string" && value.trim().length > 0);
    const expanded = rawValues.flatMap((value) => {
        const cleaned = value.replace(/\b(?:items|mods):\s*/i, "").trim();
        const primeMatch = cleaned.match(/^(?:prime)?([a-z][a-z0-9]*)\s*(prime)?\s*(.*)$/i);
        const primeVariants = /prime/i.test(cleaned) && primeMatch
            ? [`${primeMatch[1]} prime ${primeMatch[3]}`.trim(), `${primeMatch[1]} ${primeMatch[3]} prime`.trim()]
            : [];
        return [cleaned, ...primeVariants];
    });
    return [...new Set(expanded.map(normalizeExact).filter((value) => value.length > 2))];
}

type GoalResolution = {
    hasActiveGoals: boolean;
    goalNames: string[];
    ingredientNames: string[];
    tiers: Set<string>;
    matchedRelicsByTier: Map<string, Set<string>>;
    goalItemsByTier: Map<string, Set<string>>;
};

function buildGoalResolution(input: LiveOpportunityInput): GoalResolution {
    const activeGoals = (input.goals ?? []).filter((goal) => goal && goal.isActive !== false && goal.catalogId);
    const completedBooleanMap: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(input.completedPrereqs)) {
        if (typeof value === "boolean") completedBooleanMap[key] = value;
    }

    const visibleGoals = activeGoals.filter((goal) =>
        canShowFarmingCatalogItem(goal.catalogId, completedBooleanMap, input.spoilerProtectionEnabled));

    const goalNames = new Set<string>();
    const ingredientNames = new Set<string>();
    const tiers = new Set<string>();
    const matchedRelicsByTier = new Map<string, Set<string>>();
    const goalItemsByTier = new Map<string, Set<string>>();

    const recordTierItem = (tier: string, itemKey: string, relicKey?: string) => {
        tiers.add(tier);
        const items = goalItemsByTier.get(tier) ?? new Set<string>();
        items.add(itemKey);
        goalItemsByTier.set(tier, items);
        if (relicKey) {
            const relics = matchedRelicsByTier.get(tier) ?? new Set<string>();
            relics.add(relicKey);
            matchedRelicsByTier.set(tier, relics);
        }
    };

    // 1. Expand real catalog goals via sharedRequirementCatalog (handles Prime frames -> Prime parts, Dojo weapons -> Fieldron/Detonite/Mutagen/Forma)
    const catalogGoals = visibleGoals.map((goal, index) => ({
        id: goal.id ?? `goal-${index}`,
        type: goal.type === "mod" || goal.type === "arcane" ? goal.type : "item",
        catalogId: goal.catalogId,
        qty: Math.max(1, goal.qty ?? 1),
        isActive: true,
    }));

    const relicNeedIds = new Set<string>();
    const pendingSatisfiedGoalIds = new Set<string>();
    if (catalogGoals.length > 0) {
        try {
            const plan = buildCatalogSharedRequirementPlan({
                goals: catalogGoals,
                inventory: {
                    counts: input.inventory.counts ?? {},
                    foundryCounts: input.inventory.foundryCounts,
                },
                completedPrereqs: completedBooleanMap,
                explicitCompletedPrereqs: completedBooleanMap,
                spoilerProtection: input.spoilerProtectionEnabled,
            });
            for (const goalPlan of plan.goals) {
                if (goalPlan.root.remainingToPlan <= 0 && goalPlan.pending > 0) {
                    pendingSatisfiedGoalIds.add(goalPlan.goalId);
                }
            }
            for (const need of plan.itemNeeds) {
                if (need.remainingToPlan <= 0) continue;
                relicNeedIds.add(need.itemId);
                for (const name of namesForCatalogEntry(need.itemId, [need.name])) {
                    ingredientNames.add(name);
                }
            }
            for (const scored of scoreRelicsForItems(relicNeedIds)) {
                for (const reward of scored.matchedItems) {
                    recordTierItem(scored.relic.tier, reward.catalogId ?? reward.itemName, scored.relic.key);
                }
            }
        } catch {
            // Fall through to direct goal resolution for synthetic fixtures.
        }
    }

    // 2. Also inspect direct goals (supports synthetic test fixtures and direct Requiem/Omnia/mod goals)
    for (let index = 0; index < visibleGoals.length; index += 1) {
        const goal = visibleGoals[index]!;
        const goalId = goal.id ?? `goal-${index}`;
        if (pendingSatisfiedGoalIds.has(goalId)) continue;
        const names = namesForCatalogEntry(goal.catalogId, [goal.name, goal.displayName, goal.itemName]);
        for (const name of names) goalNames.add(name);

        for (const candidate of [goal.catalogId, ...names]) {
            for (const relic of getRelicsContainingItem(candidate)) {
                recordTierItem(relic.tier, goal.catalogId, relic.key);
            }
        }

        const explicitTier = String(goal.primeTier ?? "").trim();
        const matchedTier = RELIC_TIERS.find((tier) => tier.toLowerCase() === explicitTier.toLowerCase());
        if (matchedTier) {
            recordTierItem(matchedTier, goal.catalogId);
        } else if (names.some((name) => /\b(fass|jahu|khra|lohk|netra|ris|vome|xata|requiem)\b/i.test(name))) {
            recordTierItem("Requiem", goal.catalogId);
        }
    }

    return {
        hasActiveGoals: visibleGoals.length > 0,
        goalNames: [...goalNames],
        ingredientNames: [...ingredientNames],
        tiers,
        matchedRelicsByTier,
        goalItemsByTier,
    };
}

function matchesAnyTarget(text: string, targets: readonly string[]): boolean {
    const exact = normalizeExact(text);
    const loose = normalizeLabel(text);
    if (!exact && !loose) return false;
    return targets.some((target) => {
        const targetLoose = normalizeLabel(target);
        return exact === target
            || (exact.length > 3 && target.length > 3 && (exact.includes(target) || target.includes(exact)))
            || (loose.length > 3 && targetLoose.length > 3 && (loose === targetLoose || loose.includes(targetLoose) || targetLoose.includes(loose)));
    });
}

function isCatalogIdOwned(catalogId: string, inventory: LiveOpportunityInventory): boolean {
    const counts = inventory.counts ?? {};
    if ((counts[catalogId] ?? 0) > 0) return true;
    const rawPath = catalogId.startsWith("mods:") ? catalogId.slice("mods:".length) : catalogId;
    if ((inventory.modRanks?.[rawPath] ?? -1) >= 0) return true;
    if ((inventory.modUnknownRankCounts?.[rawPath] ?? 0) > 0) return true;
    if (Object.values(inventory.modRankCounts?.[rawPath] ?? {}).some((count) => count > 0)) return true;
    if ((inventory.arcaneUnknownRankCounts?.[rawPath] ?? 0) > 0) return true;
    if (Object.values(inventory.arcaneRanks?.[rawPath] ?? {}).some((count) => count > 0)) return true;
    if (Object.values(inventory.arcaneRankCounts?.[rawPath] ?? {}).some((count) => count > 0)) return true;
    return false;
}

export function isItemOwned(itemName: string, inventory: LiveOpportunityInventory): boolean {
    const exact = normalizeExact(itemName);
    const loose = normalizeLabel(itemName);
    if (!exact || CURRENCY_LABELS[exact] || CURRENCY_LABELS[loose]) return false;

    for (const candidateName of [exact, loose]) {
        const catalogIds = FULL_CATALOG.nameIndex[candidateName] ?? [];
        if (catalogIds.some((id) => isCatalogIdOwned(id, inventory))) return true;
    }

    return Object.entries(inventory.counts ?? {}).some(([id, count]) => {
        if (!(Number(count) > 0)) return false;
        const idNorm = normalizeExact(tokenName(id));
        const idLoose = normalizeLabel(tokenName(id));
        return idNorm === exact || idLoose === loose || (exact.length > 4 && (idNorm.includes(exact) || exact.includes(idNorm)));
    });
}

function isBaroEquipmentOrMod(itemName: string): boolean {
    const exact = normalizeExact(itemName);
    if (!exact || CURRENCY_LABELS[exact] || BARO_COSMETIC_RE.test(itemName)) return false;
    const catalogIds = FULL_CATALOG.nameIndex[exact] ?? FULL_CATALOG.nameIndex[normalizeLabel(itemName)] ?? [];
    if (catalogIds.length > 0) {
        return catalogIds.some((id) => {
            const record = FULL_CATALOG.recordsById[id as CatalogId];
            return record?.categories.some((category) => BARO_EQUIPMENT_CATEGORIES[category.toLowerCase()]) ?? false;
        });
    }
    return true;
}

function extractRewardTexts(reward: unknown): string[] {
    if (!reward || typeof reward !== "object") return [];
    const row = reward as { asString?: unknown; items?: unknown; countedItems?: unknown };
    const values: string[] = [];
    if (Array.isArray(row.items)) {
        for (const item of row.items) {
            if (typeof item === "string" && item.trim()) values.push(item.trim());
        }
    }
    if (Array.isArray(row.countedItems)) {
        for (const item of row.countedItems) {
            if (!item || typeof item !== "object") continue;
            const candidate = item as { type?: unknown; key?: unknown };
            const text = candidate.type ?? candidate.key;
            if (typeof text === "string" && text.trim()) values.push(text.trim());
        }
    }
    if (values.length === 0 && typeof row.asString === "string" && row.asString.trim()) {
        for (const part of row.asString.split(/,|·|\+/)) {
            const cleaned = part.trim();
            if (cleaned) values.push(cleaned);
        }
    }
    return [...new Set(values)];
}

function countOwnedRelicsForTier(
    tier: string,
    matchedRelics: ReadonlySet<string> | undefined,
    counts: Record<string, number>,
): number {
    if (matchedRelics && matchedRelics.size > 0) {
        let matchedTotal = 0;
        for (const relicKey of matchedRelics) {
            matchedTotal += getOwnedRelicCount(relicKey, counts);
        }
        if (matchedTotal > 0) return matchedTotal;
    }
    let tierTotal = 0;
    for (const [id, count] of Object.entries(counts)) {
        const match = id.match(/^data:relic\/([^/]+)\/([^/]+)/i);
        if (match?.[1]?.toLowerCase() === tier.toLowerCase()) {
            tierTotal += Math.max(0, Math.floor(Number(count) || 0));
        }
    }
    return tierTotal;
}

function getLockStateForNode(
    node: string | undefined,
    isHard: boolean,
    input: LiveOpportunityInput,
    steelPathUnlocked: boolean,
): { accessState: LiveOpportunityAccessState; lockReason?: string } {
    if (isHard && !steelPathUnlocked) {
        return { accessState: "locked", lockReason: "Requires Steel Path" };
    }
    const lowerNode = (node ?? "").toLowerCase();
    const region: SpoilerRegion | null = lowerNode.includes("duviri")
        ? "duviri"
        : lowerNode.includes("tau") || lowerNode.includes("fornax") || lowerNode.includes("perita")
            ? "tau"
            : null;
    if (region && !canRevealSpoilerRegion(region, input.completedPrereqs, true)) {
        return { accessState: "locked", lockReason: "Requires quest unlock" };
    }
    return { accessState: "ready" };
}

function activeSnapshotData(raw: WorldStateData, now: number): WorldStateData {
    const activities = getActionableWorldActivityFeed(raw);
    const fallback = raw.officialFallback;
    return {
        ...raw,
        fissures: raw.fissures.filter((entry) =>
            (!fallback || (entry.isStorm ? fallback.hasVoidStorms : fallback.hasFissures)) && isWorldStateEntryActive(entry, now),
        ),
        invasions: activities.invasions.filter((entry) => !entry.completed),
        events: getCurrentWorldEvents(activities.events, now),
        alerts: getCurrentWorldAlerts(activities.alerts, now),
        voidTrader: !fallback && raw.voidTrader && isWorldStateEntryActive(raw.voidTrader, now) ? raw.voidTrader : null,
        vaultTrader: fallback ? null : raw.vaultTrader,
        duviriCycle: !fallback && raw.duviriCycle && isWorldStateEntryActive(raw.duviriCycle, now) ? raw.duviriCycle : null,
    };
}

function buildFissureOpportunities(
    data: WorldStateData,
    resolution: GoalResolution,
    input: LiveOpportunityInput,
    steelPathUnlocked: boolean,
): LiveOpportunity[] {
    const counts = input.inventory.counts ?? {};
    return data.fissures.flatMap((fissure: Fissure) => {
        const isOmnia = fissure.tier.toLowerCase() === "omnia";
        let goalItemCount = 0;
        let ownedRelics = 0;

        if (isOmnia) {
            const omniaGoalItems = new Set<string>();
            const omniaRelics = new Set<string>();
            for (const tier of resolution.tiers) {
                if (STANDARD_TIERS.has(tier)) {
                    for (const itemKey of resolution.goalItemsByTier.get(tier) ?? []) omniaGoalItems.add(itemKey);
                    for (const relicKey of resolution.matchedRelicsByTier.get(tier) ?? []) omniaRelics.add(relicKey);
                    if (!resolution.matchedRelicsByTier.get(tier)?.size) {
                        ownedRelics += countOwnedRelicsForTier(tier, undefined, counts);
                    }
                }
            }
            goalItemCount = omniaGoalItems.size;
            for (const relicKey of omniaRelics) ownedRelics += getOwnedRelicCount(relicKey, counts);
        } else if (resolution.tiers.has(fissure.tier)) {
            goalItemCount = resolution.goalItemsByTier.get(fissure.tier)?.size ?? 1;
            ownedRelics = countOwnedRelicsForTier(fissure.tier, resolution.matchedRelicsByTier.get(fissure.tier), counts);
        }

        if (goalItemCount <= 0) return [];
        const railjackUnlocked = input.completedPrereqs[PR.SYSTEM_RAILJACK_OWNED] === true
            || input.completedPrereqs[PR.RAILJACK_CONSTRUCTED] === true
            || input.completedPrereqs[PR.RAILJACK_MARKET_ACQUIRED] === true;
        const baseLock = getLockStateForNode(fissure.node, fissure.isHard, input, steelPathUnlocked);
        const lock = fissure.isStorm && !railjackUnlocked
            ? { accessState: "locked" as const, lockReason: "Requires Railjack (Rising Tide or Market)" }
            : baseLock;
        const reasons = [`${goalItemCount} goal relic${goalItemCount === 1 ? "" : "s"} · ${ownedRelics} owned`];
        if (isOmnia) reasons.push("Omnia cracks any standard relic");
        if (fissure.isStorm) reasons.push("Void Storm (Railjack)");

        return [{
            id: `fissure:${fissure.id}`,
            category: "fissure",
            title: `${fissure.tier} Fissure · ${fissure.missionType}`,
            subtitle: fissure.node,
            matchReasons: reasons,
            accessState: lock.accessState,
            lockReason: lock.lockReason,
            score: (lock.accessState === "locked" ? 45 : isOmnia ? 74 : 82)
                + Math.min(20, goalItemCount * 5)
                + Math.min(12, ownedRelics * 2),
            targetPage: "relic_planner",
            worldStateAnchor: fissure.id,
        }];
    });
}

function buildInvasionOpportunities(
    data: WorldStateData,
    resolution: GoalResolution,
    input: LiveOpportunityInput,
): LiveOpportunity[] {
    const allGoalTargets = [...new Set([...resolution.goalNames, ...resolution.ingredientNames])];
    return data.invasions.flatMap((invasion: Invasion) => {
        const rewardEntries = [
            ...extractInvasionRewardEntries(invasion.attackerReward),
            ...extractInvasionRewardEntries(invasion.defenderReward),
        ];
        const reasons: string[] = [];
        let hasGoalMatch = false;

        for (const entry of rewardEntries) {
            const reward = entry.itemName;
            const exact = normalizeExact(reward);
            const loose = normalizeLabel(reward);
            if (entry.isCurrency || !exact || CURRENCY_LABELS[exact] || CURRENCY_LABELS[loose]) continue;

            // Use exact catalog-ID ownership when resolved so built Forma does not falsely hide Forma Blueprint.
            const exactStatus = entry.catalogId
                ? resolveInvasionRewardInventory(entry, input.inventory)
                : null;
            const rewardOwned = exactStatus
                ? (exactStatus.ownedCount ?? 0) > 0
                : isItemOwned(reward, input.inventory);

            if (matchesAnyTarget(reward, allGoalTargets)) {
                reasons.push(`Goal match · ${reward}`);
                hasGoalMatch = true;
            } else if (!GOAL_ONLY_INVASION_RESOURCES[loose] && EVERGREEN_INVASION_REWARDS.test(reward) && !rewardOwned) {
                reasons.push(`Unowned · ${reward}`);
            } else if (!GOAL_ONLY_INVASION_RESOURCES[loose] && !rewardOwned && /blueprint|barrel|receiver|stock|blade|hilt|gauntlet|link|parts?/i.test(reward)) {
                reasons.push(`Unowned · ${reward}`);
            }
        }

        const uniqueReasons = [...new Set(reasons)].slice(0, 4);
        if (uniqueReasons.length === 0) return [];
        return [{
            id: `invasion:${invasion.id}`,
            category: "invasion",
            title: `Invasion · ${invasion.node}`,
            subtitle: `${invasion.attackingFaction} vs ${invasion.defendingFaction}`,
            matchReasons: uniqueReasons,
            accessState: "ready",
            score: (hasGoalMatch ? 72 : 58) + uniqueReasons.length * 6,
            targetPage: "world_state",
            worldStateAnchor: invasion.id,
        }];
    });
}

function buildBaroOpportunities(
    data: WorldStateData,
    resolution: GoalResolution,
    input: LiveOpportunityInput,
): LiveOpportunity[] {
    if (!data.voidTrader) return [];
    const allGoalTargets = [...new Set([...resolution.goalNames, ...resolution.ingredientNames])];
    return data.voidTrader.inventory.flatMap((item) => {
        const goalMatched = matchesAnyTarget(item.item, allGoalTargets);
        const unownedEquip = !goalMatched && isBaroEquipmentOrMod(item.item) && !isItemOwned(item.item, input.inventory);
        if (!goalMatched && !unownedEquip) return [];

        const reasons = [goalMatched ? `Goal match · ${item.item}` : `Unowned · ${item.item}`];
        return [{
            id: `baro:${normalizeExact(item.item)}`,
            category: "baro",
            title: `Baro Ki'Teer · ${item.item}`,
            subtitle: `${item.ducats.toLocaleString()} Ducats · ${item.credits.toLocaleString()} Credits`,
            matchReasons: reasons,
            accessState: "ready",
            score: goalMatched ? 84 : 68,
            targetPage: "world_state",
            worldStateAnchor: `baro:${normalizeExact(item.item)}`,
        }];
    });
}

function buildVarziaOpportunities(
    data: WorldStateData,
    resolution: GoalResolution,
    input: LiveOpportunityInput,
): LiveOpportunity[] {
    if (!data.vaultTrader) return [];
    const seen = new Set<string>();
    return data.vaultTrader.inventory.flatMap((item) => {
        const key = item.uniqueName || item.item;
        if (!key || seen.has(key)) return [];
        const matchesGoal = matchesAnyTarget(item.item, resolution.goalNames)
            || matchesAnyTarget(item.item, resolution.ingredientNames);
        const owned = isItemOwned(item.item, input.inventory);
        if (!matchesGoal && owned) return [];
        seen.add(key);

        const costParts: string[] = [];
        if (typeof item.ducats === "number" && item.ducats > 0) costParts.push(`${item.ducats.toLocaleString()} Regal Aya`);
        if (typeof item.credits === "number" && item.credits > 0) costParts.push(`${item.credits.toLocaleString()} Aya`);
        const costLabel = costParts.length > 0 ? costParts.join(" · ") : "Prime Resurgence";

        const reasons: string[] = [];
        if (matchesGoal) reasons.push("Matches active goal");
        if (!owned) reasons.push("Unowned");

        return [{
            id: `varzia:${key}`,
            category: "baro" as const,
            title: `Varzia · ${item.item}`,
            subtitle: `${costLabel} · ${data.vaultTrader?.location || "Maroo's Bazaar"}`,
            matchReasons: reasons,
            accessState: "ready" as const,
            score: matchesGoal ? 88 : 64,
            targetPage: "world_state" as const,
            worldStateAnchor: `baro:${normalizeExact(item.item)}`,
        }];
    });
}

function buildActivityOpportunities(
    data: WorldStateData,
    resolution: GoalResolution,
    input: LiveOpportunityInput,
    steelPathUnlocked: boolean,
): LiveOpportunity[] {
    const allGoalTargets = [...new Set([...resolution.goalNames, ...resolution.ingredientNames])];
    const output: LiveOpportunity[] = [];

    for (const alert of data.alerts) {
        const rewardNames = [...new Set([
            ...alert.items,
            ...(alert.reward ? alert.reward.split(/,|·/).map((part) => part.trim()) : []),
        ])].filter(Boolean);
        const reasons: string[] = [];
        let goalHit = false;
        for (const reward of rewardNames) {
            const exact = normalizeExact(reward);
            const loose = normalizeLabel(reward);
            if (!exact || CURRENCY_LABELS[exact] || CURRENCY_LABELS[loose]) continue;
            if (matchesAnyTarget(reward, allGoalTargets)) {
                reasons.push(`Goal match · ${reward}`);
                goalHit = true;
            } else if (!isItemOwned(reward, input.inventory)) {
                reasons.push(`Unowned · ${reward}`);
            }
        }
        if (reasons.length > 0) {
            const lock = getLockStateForNode(alert.node, false, input, steelPathUnlocked);
            output.push({
                id: `alert:${alert.id}`,
                category: "alert",
                title: alert.description || "Alert",
                subtitle: alert.node || "Alert mission",
                matchReasons: [...new Set(reasons)].slice(0, 3),
                accessState: lock.accessState,
                lockReason: lock.lockReason,
                score: (lock.accessState === "locked" ? 40 : goalHit ? 70 : 56) + reasons.length * 5,
                targetPage: "world_state",
                worldStateAnchor: alert.id,
            });
        }
    }

    for (const event of data.events) {
        const rewardNames = [
            ...event.rewards.flatMap((reward) => extractRewardTexts(reward)),
            ...event.interimSteps.flatMap((step) => extractRewardTexts(step.reward)),
        ];
        const reasons: string[] = [];
        let goalHit = false;
        for (const reward of rewardNames) {
            const exact = normalizeExact(reward);
            const loose = normalizeLabel(reward);
            if (!exact || CURRENCY_LABELS[exact] || CURRENCY_LABELS[loose]) continue;
            if (matchesAnyTarget(reward, allGoalTargets)) {
                reasons.push(`Goal match · ${reward}`);
                goalHit = true;
            } else if (!isItemOwned(reward, input.inventory)) {
                reasons.push(`Unowned · ${reward}`);
            }
        }
        if (reasons.length > 0) {
            const lock = getLockStateForNode(event.node ?? event.victimNode, false, input, steelPathUnlocked);
            output.push({
                id: `event:${event.id}`,
                category: "event",
                title: event.description || event.tooltip || "Active event",
                subtitle: event.node ?? event.victimNode ?? "Active now",
                matchReasons: [...new Set(reasons)].slice(0, 3),
                accessState: lock.accessState,
                lockReason: lock.lockReason,
                score: (lock.accessState === "locked" ? 38 : goalHit ? 68 : 54) + reasons.length * 5,
                targetPage: "world_state",
                worldStateAnchor: event.id,
            });
        }
    }

    if (data.duviriCycle && data.duviriCycle.choices.some((group) => group.choices.length > 0)) {
        const duviriUnlocked = canRevealSpoilerRegion("duviri", input.completedPrereqs, true);
        const normalChoices = data.duviriCycle.choices.filter((group) => group.category !== "hard" && !group.categoryKey?.includes("HARD"));
        const hardChoices = data.duviriCycle.choices.filter((group) => group.category === "hard" || group.categoryKey?.includes("HARD"));

        const matchedNormal: string[] = [];
        const matchedHard: string[] = [];
        let goalHit = false;

        for (const group of normalChoices) {
            for (const choice of group.choices) {
                if (matchesAnyTarget(choice, allGoalTargets)) {
                    matchedNormal.push(`Goal match · ${choice}`);
                    goalHit = true;
                } else if (!isItemOwned(choice, input.inventory)) {
                    matchedNormal.push(`Unowned · ${choice}`);
                }
            }
        }
        for (const group of hardChoices) {
            for (const choice of group.choices) {
                if (matchesAnyTarget(choice, allGoalTargets)) {
                    matchedHard.push(`Goal match · ${choice}`);
                    goalHit = true;
                } else if (!isItemOwned(choice, input.inventory)) {
                    matchedHard.push(`Unowned · ${choice}`);
                }
            }
        }

        const readyChoices = [...matchedNormal, ...(steelPathUnlocked ? matchedHard : [])];
        const allChoices = [...matchedNormal, ...matchedHard];
        if (allChoices.length > 0) {
            const locked = !duviriUnlocked || (readyChoices.length === 0 && matchedHard.length > 0 && !steelPathUnlocked);
            const lockReason = !duviriUnlocked ? "Requires quest unlock" : locked ? "Requires Steel Path" : undefined;
            output.push({
                id: "duviri:circuit",
                category: "duviri",
                title: "Duviri Circuit",
                subtitle: "Current Circuit choices",
                matchReasons: [...new Set(readyChoices.length > 0 ? readyChoices : allChoices)].slice(0, 3),
                accessState: locked ? "locked" : "ready",
                lockReason,
                score: locked ? 36 : (goalHit ? 64 : 50),
                targetPage: "world_state",
                worldStateAnchor: "duviri-circuit",
            });
        }
    }

    return output;
}

function generalFallback(data: WorldStateData, steelPathUnlocked: boolean): LiveOpportunity[] {
    const output: LiveOpportunity[] = [];
    const alert = data.alerts.find((entry) =>
        entry.items.some((item) => /catalyst|reactor|forma|exilus/i.test(item))
        || /catalyst|reactor|forma|exilus/i.test(entry.reward),
    );
    if (alert) {
        output.push({
            id: `alert:${alert.id}`,
            category: "alert",
            title: alert.description || "High-value Alert",
            subtitle: alert.node || alert.reward,
            matchReasons: ["High-value alert"],
            accessState: "ready",
            score: 36,
            targetPage: "world_state",
            worldStateAnchor: alert.id,
        });
    }
    if (data.voidTrader?.inventory[0]) {
        const item = data.voidTrader.inventory[0];
        output.push({
            id: `baro:${normalizeExact(item.item)}`,
            category: "baro",
            title: `Baro Ki'Teer · ${item.item}`,
            subtitle: `${item.ducats.toLocaleString()} Ducats · ${data.voidTrader.location}`,
            matchReasons: ["Limited-time offer"],
            accessState: "ready",
            score: 32,
            targetPage: "world_state",
            worldStateAnchor: `baro:${normalizeExact(item.item)}`,
        });
    }
    if (data.events[0]) {
        const event = data.events[0];
        output.push({
            id: `event:${event.id}`,
            category: "event",
            title: event.description || event.tooltip || "Active event",
            subtitle: event.node ?? event.victimNode ?? "Limited-time event",
            matchReasons: ["Active event"],
            accessState: "ready",
            score: 28,
            targetPage: "world_state",
            worldStateAnchor: event.id,
        });
    }
    const fissure = data.fissures.find((entry) => !entry.isHard || steelPathUnlocked);
    if (fissure) {
        output.push({
            id: `fissure:${fissure.id}`,
            category: "fissure",
            title: `${fissure.tier} Fissure · ${fissure.missionType}`,
            subtitle: fissure.node,
            matchReasons: ["Active fissure"],
            accessState: fissure.isHard && !steelPathUnlocked ? "locked" : "ready",
            lockReason: fissure.isHard && !steelPathUnlocked ? "Requires Steel Path" : undefined,
            score: 24,
            targetPage: "relic_planner",
            worldStateAnchor: fissure.id,
        });
    }
    return output;
}

export function buildLiveOpportunities(input: LiveOpportunityInput): LiveOpportunity[] {
    const raw = input.snapshot?.data;
    if (!raw) return [];
    const visible = input.spoilerProtectionEnabled
        ? filterWorldStateNodeContent(raw, input.completedPrereqs, true)
        : filterWorldStateNodeContent(raw, input.completedPrereqs, false);
    const data = activeSnapshotData(visible ?? EMPTY_DATA, input.now);
    const resolution = buildGoalResolution(input);
    const completedNodes: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(input.starChartCompletedNodes)) {
        if (typeof value === "boolean") completedNodes[key] = value;
    }
    const steelPathUnlocked = input.completedPrereqs[PR.ACTIVITY_STEEL_PATH] === true
        || isSteelPathUnlockedFromNodeCompletion(completedNodes);

    const personalized = [
        ...buildFissureOpportunities(data, resolution, input, steelPathUnlocked),
        ...buildInvasionOpportunities(data, resolution, input),
        ...buildBaroOpportunities(data, resolution, input),
        ...buildVarziaOpportunities(data, resolution, input),
        ...buildActivityOpportunities(data, resolution, input, steelPathUnlocked),
    ];
    let opportunities = personalized;
    if (opportunities.length === 0) {
        opportunities = generalFallback(data, steelPathUnlocked);
    } else if (!resolution.hasActiveGoals && opportunities.length < 3) {
        const seenIds = new Set(opportunities.map((item) => item.id));
        const fallback = generalFallback(data, steelPathUnlocked).filter((item) => !seenIds.has(item.id));
        opportunities = [...opportunities, ...fallback];
    }
    return opportunities.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}

export function buildWorldStateOpportunityIndex(opportunities: readonly LiveOpportunity[]): WorldStateOpportunityIndex {
    const byFissureId: Record<string, LiveOpportunityBadge> = {};
    const byInvasionId: Record<string, LiveOpportunityBadge> = {};
    const byBaroItem: Record<string, LiveOpportunityBadge> = {};
    const byActivityId: Record<string, LiveOpportunityBadge> = {};

    for (const opportunity of opportunities) {
        const id = opportunity.worldStateAnchor;
        if (!id) continue;
        const hasGoal = opportunity.matchReasons.some((reason) => reason.startsWith("Goal match") || reason.includes("goal relic"));
        const labels = opportunity.category === "fissure"
            ? (hasGoal ? ["Relic Match", "Owned relics"] : ["Active fissure"])
            : (hasGoal ? ["Goal match"] : opportunity.matchReasons.some((reason) => reason.startsWith("Unowned")) ? ["Unowned"] : [opportunity.matchReasons[0] ?? "Live"]);
        const badge: LiveOpportunityBadge = {
            labels,
            matchReasons: opportunity.matchReasons,
            score: opportunity.score,
            accessState: opportunity.accessState,
        };
        if (opportunity.category === "fissure") byFissureId[id] = badge;
        else if (opportunity.category === "invasion") byInvasionId[id] = badge;
        else if (opportunity.category === "baro") byBaroItem[id.replace(/^baro:/, "")] = badge;
        else byActivityId[id] = badge;
    }

    return {
        byFissureId,
        byInvasionId,
        byBaroItem,
        byActivityId,
        fissures: byFissureId,
        invasions: byInvasionId,
        baroItems: byBaroItem,
        activities: byActivityId,
    };
}
