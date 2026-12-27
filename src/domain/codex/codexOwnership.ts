import metaRaw from "../../data/_generated/codex-index.v1.meta.json";
import { isOverLevelWeapon } from "../catalog/overLevelWeapons";
import { canonicalLithG12Id, LITH_G12_PAIRS } from "../items/lithG12Identity";
import { getHighestOwnedArcaneRankWithFallback } from "../logic/arcaneInventory";
import { PR } from "../ids/prereqIds";
import { getModRankInventorySnapshot } from "../logic/modInventory";
import { canRevealSpoilerRegion } from "../logic/spoilerRegionAccess";
import type { UserGoalV1, UserStateV2 } from "../models/userState";
import type { CodexCategoryKey, CodexIndexEntry } from "./codexTypes";

export type CodexRecipeTreeMap = Readonly<
    Record<
        string,
        ReadonlyArray<{
            blueprints: ReadonlyArray<{ itemId: string }>;
            ingredients: ReadonlyArray<{ itemId: string }>;
        }>
    >
>;

const DISPLAY_ALIAS_BY_ID: Readonly<Record<string, string>> =
    (metaRaw as { displayAliasById?: Record<string, string> }).displayAliasById ?? {};

export function getFastCanonicalCodexId(id: string): string {
    return canonicalLithG12Id(id) ?? DISPLAY_ALIAS_BY_ID[id] ?? id;
}

function fastCanonicalizeCounts(counts: Record<string, number> = {}): Record<string, number> {
    const result: Record<string, number> = {};
    for (const [id, count] of Object.entries(counts)) {
        const canonical = getFastCanonicalCodexId(id);
        const isLithG12 = LITH_G12_PAIRS.some((pair) => pair.primary === canonical);
        result[canonical] = isLithG12 ? (result[canonical] ?? 0) + count : Math.max(result[canonical] ?? 0, count);
    }
    return result;
}

export async function loadBulkGoalRecipes(): Promise<CodexRecipeTreeMap> {
    const mod = await import("../logic/sharedRequirementCatalog");
    return mod.getWfcdRequirementRecipes();
}

export type CodexItemOwnershipStatus = "owned" | "missing" | "unknown" | "untracked";

export interface CodexPlayerSignals {
    hasEquipmentOrStockData: boolean;
    hasStockInventorySnapshot: boolean;
    hasModOrArcaneData: boolean;
    canonicalCounts: Readonly<Record<string, number>>;
    recordedZeroCids: ReadonlySet<string>;
    ownedModPaths: ReadonlySet<string>;
    ownedArcanePaths: ReadonlySet<string>;
    arcaneCopyCounts: Readonly<Record<string, number>>;
    masteredCids: ReadonlySet<string>;
    activeGoalCids: ReadonlySet<string>;
    pausedGoalCids: ReadonlySet<string>;
    completedPrereqs: Readonly<Record<string, boolean>>;
    spoilerProtection: boolean;
}

export interface EvaluatedCodexItemState {
    ownership: CodexItemOwnershipStatus;
    quantity: number;
    isMastered: boolean;
    inGoals: boolean;
}

export interface CodexCategoryOwnershipSummary {
    category: CodexCategoryKey;
    totalMatched: number;
    owned: number;
    missing: number;
    unknown: number;
    untracked: number;
    /** True only for durable collection categories (Equipment, Mods, Arcanes), never spendable resources/consumables/untracked cosmetics. */
    supportsCompletionPercent: boolean;
    trackableDenominator: number;
    completionPercent: number | null;
}

export interface CodexOwnershipRollup {
    totalMatched: number;
    owned: number;
    missing: number;
    unknown: number;
    untracked: number;
    durableOwned: number;
    durableDenominator: number;
    durableCompletionPercent: number | null;
    byCategory: Record<CodexCategoryKey, CodexCategoryOwnershipSummary>;
}

export type BulkGoalCandidateDisposition =
    | "will_add"
    | "already_in_goals"
    | "covered_by_parent_selection"
    | "covered_by_existing_goal_tree"
    | "already_owned"
    | "ownership_unknown"
    | "unsupported_cosmetic";

export interface BulkGoalPreviewItem {
    cid: string;
    name: string;
    category: CodexCategoryKey;
    goalType: "item" | "mod" | "arcane";
    qty: number;
    disposition: BulkGoalCandidateDisposition;
    reasonLabel: string;
}

export interface BulkGoalPreviewSummary {
    scope: "selected" | "all_matching_missing";
    items: BulkGoalPreviewItem[];
    addableItems: BulkGoalPreviewItem[];
    skippedAlreadyInGoals: number;
    skippedCoveredByParent: number;
    skippedUnknownOrOwned: number;
    skippedUnsupported: number;
}

const DURABLE_COLLECTION_CATEGORIES = new Set<CodexCategoryKey>([
    "warframes",
    "weapons",
    "companions",
    "vehicles",
    "mods",
    "arcanes",
]);

const ORBITER_SEGMENT_PREREQ_BY_PATH: Readonly<Record<string, string>> = {
    "/Lotus/Types/Items/ShipFeatureItems/VoidProjectionFeatureItem": PR.SEGMENT_VOID_RELIC,
    "/Lotus/Types/Items/ShipFeatureItems/GeneticFoundryFeatureItem": PR.SEGMENT_INCUBATOR,
    "/Lotus/Types/Items/ShipFeatureItems/PersonalQuartersFeatureItem": PR.SEGMENT_PERSONAL_QUARTERS,
    "/Lotus/Types/Items/ShipFeatureItems/ArsenalMeleeFeatureItem": PR.SEGMENT_MELEE_UPGRADE,
    "/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryItem": PR.SEGMENT_HELMINTH,
    "/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryUpgradeFeatureItem": PR.SEGMENT_HELMINTH_INVIGORATION,
    "/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardFeatureItem": PR.SEGMENT_HELMINTH_ARCHON_SHARD,
    "/Lotus/Types/Items/ShipFeatureItems/InfestedFoundryArchonShardUpgradeFeatureItem": PR.SEGMENT_HELMINTH_COALESCENT,
    "/Lotus/Types/Items/ShipFeatureItems/AlertsFeatureItem": PR.VORS_PRIZE,
    "/Lotus/Types/Items/ShipFeatureItems/ArsenalFeatureItem": PR.VORS_PRIZE,
    "/Lotus/Types/Items/ShipFeatureItems/ClanFeatureItem": PR.VORS_PRIZE,
    "/Lotus/Types/Items/ShipFeatureItems/FoundryFeatureItem": PR.VORS_PRIZE,
    "/Lotus/Types/Items/ShipFeatureItems/ModsFeatureItem": PR.VORS_PRIZE,
    "/Lotus/Types/Items/ShipFeatureItems/ModsFusionFeatureItem": PR.VORS_PRIZE,
    "/Lotus/Types/Items/ShipFeatureItems/ModsTransmuteFeatureItem": PR.VORS_PRIZE,
    "/Lotus/Types/Items/ShipFeatureItems/SocialMenuFeatureItem": PR.VORS_PRIZE,
    "/Lotus/Types/Items/ShipFeatureItems/SolarChartFeatureItem": PR.VORS_PRIZE,
};

export function buildCodexPlayerSignals(
    state: Pick<UserStateV2, "inventory" | "mastery" | "goals" | "accountObservations" | "alecaFrameProgress">,
    effectiveCompletedPrereqs: Readonly<Record<string, boolean>>,
    spoilerProtection: boolean,
): CodexPlayerSignals {
    const rawCounts = state.inventory.counts ?? {};
    const canonicalCounts = fastCanonicalizeCounts(rawCounts);
    const modRanks = state.inventory.modRanks ?? {};
    const modRankCounts = state.inventory.modRankCounts ?? {};
    const modUnknownCounts = state.inventory.modUnknownRankCounts ?? {};
    const arcaneRanks = state.inventory.arcaneRanks ?? {};
    const arcaneRankCounts = state.inventory.arcaneRankCounts ?? {};
    const arcaneUnknownRankCounts = state.inventory.arcaneUnknownRankCounts ?? {};

    // Track explicit recorded zeroes (manual or profile-synced zero balances) without turning a blank profile into "all missing"
    const recordedZeroCids = new Set<string>();
    for (const [k, v] of Object.entries(rawCounts)) {
        if (Number(v) === 0) {
            recordedZeroCids.add(getFastCanonicalCodexId(k));
        }
    }

    // Only a full inventory snapshot (AlecaFrame) proves global stock absence for unrecorded items.
    // Official Profile Viewing Data / mastery XP proves lifetime mastery, never whether an item is currently in stock or sold.
    const hasStockInventorySnapshot = Boolean(state.alecaFrameProgress);
    const hasAccountImport = Boolean(
        state.accountObservations ||
        state.alecaFrameProgress ||
        Object.keys(state.mastery.xpByItem ?? {}).length > 0 ||
        Object.keys(state.mastery.mastered ?? {}).length > 0,
    );

    const ownedModPaths = new Set<string>();
    const allModPaths = new Set<string>([
        ...Object.keys(modRanks),
        ...Object.keys(modRankCounts),
        ...Object.keys(modUnknownCounts),
    ]);
    for (const [k, v] of Object.entries(rawCounts)) {
        if (k.startsWith("mods:") && !k.includes("/CosmeticEnhancers/") && Number(v) > 0) {
            ownedModPaths.add(k.slice("mods:".length));
        }
    }
    for (const modPath of allModPaths) {
        const totalOwned = Number(rawCounts[`mods:${modPath}`] ?? rawCounts[modPath] ?? 0);
        const snap = getModRankInventorySnapshot(
            modPath,
            totalOwned,
            10,
            modRanks[modPath],
            modRankCounts,
            modUnknownCounts,
        );
        const exactSum = Object.values(snap.rankCounts).reduce((sum, n) => sum + Number(n || 0), 0);
        if (snap.totalCount > 0 || exactSum > 0 || snap.unknownCount > 0) {
            ownedModPaths.add(modPath);
        }
    }

    const ownedArcanePaths = new Set<string>();
    const arcaneCopyCounts: Record<string, number> = {};
    const allArcanePaths = new Set<string>([
        ...Object.keys(arcaneRanks),
        ...Object.keys(arcaneRankCounts),
        ...Object.keys(arcaneUnknownRankCounts),
    ]);
    for (const [k, v] of Object.entries(rawCounts)) {
        if (k.includes("/CosmeticEnhancers/")) {
            const cleanPath = k.replace(/^(?:items|mods):/, "");
            allArcanePaths.add(cleanPath);
            if (Number(v) === 0) {
                recordedZeroCids.add(`items:${cleanPath}`);
            }
        }
    }
    for (const arcanePath of allArcanePaths) {
        const countFromStore = Math.max(
            Number(rawCounts[`items:${arcanePath}`] ?? 0),
            Number(rawCounts[`mods:${arcanePath}`] ?? 0),
            Number(rawCounts[arcanePath] ?? 0),
        );
        const rankMapSum = Object.values(arcaneRankCounts[arcanePath] ?? {}).reduce(
            (sum, n) => sum + Math.max(0, Math.floor(Number(n) || 0)),
            0,
        );
        const unknownCopies = Math.max(0, Math.floor(Number(arcaneUnknownRankCounts[arcanePath] ?? 0)));
        const highest = getHighestOwnedArcaneRankWithFallback(arcaneRanks[arcanePath], countFromStore);
        const totalCopies = Math.max(countFromStore, rankMapSum + unknownCopies, highest !== null ? 1 : 0);
        if (totalCopies > 0) {
            ownedArcanePaths.add(arcanePath);
            arcaneCopyCounts[arcanePath] = totalCopies;
        }
    }

    const hasModOrArcaneData =
        hasStockInventorySnapshot ||
        Boolean(state.accountObservations && (ownedModPaths.size > 0 || ownedArcanePaths.size > 0));

    const normalizeMasteryItemCid = (rawKey: string): string => {
        const trimmed = rawKey.trim();
        if (!trimmed) return "";
        const prefixed =
            trimmed.startsWith("items:") || trimmed.startsWith("mods:")
                ? trimmed
                : `items:${trimmed}`;
        return getFastCanonicalCodexId(prefixed);
    };

    const overLevelConfirmed = new Set<string>();
    for (const [k, v] of Object.entries(state.mastery.overLevelMastered ?? {})) {
        if (!v) continue;
        const can = normalizeMasteryItemCid(k);
        if (can) overLevelConfirmed.add(can);
    }

    const masteredCids = new Set<string>(overLevelConfirmed);
    for (const [k, v] of Object.entries(state.mastery.mastered ?? {})) {
        if (!v) continue;
        const can = normalizeMasteryItemCid(k);
        if (!can) continue;
        if (isOverLevelWeapon(can.replace(/^items:/, ""))) {
            if (overLevelConfirmed.has(can)) {
                masteredCids.add(can);
            }
        } else {
            masteredCids.add(can);
        }
    }

    const activeGoalCids = new Set<string>();
    const pausedGoalCids = new Set<string>();
    for (const g of state.goals ?? []) {
        if (!g || !g.catalogId) continue;
        const can = getFastCanonicalCodexId(g.catalogId);
        if (g.isActive === false) pausedGoalCids.add(can);
        else activeGoalCids.add(can);
    }

    const normalizedSpoilerPrereqs: Record<string, boolean> = {
        ...effectiveCompletedPrereqs,
        [PR.DUVIRI_PARADOX]: canRevealSpoilerRegion("duviri", effectiveCompletedPrereqs, spoilerProtection),
        [PR.TAU_QUEST]: canRevealSpoilerRegion("tau", effectiveCompletedPrereqs, spoilerProtection),
    };

    return {
        hasEquipmentOrStockData: hasAccountImport || hasStockInventorySnapshot,
        hasStockInventorySnapshot,
        hasModOrArcaneData,
        canonicalCounts,
        recordedZeroCids,
        ownedModPaths,
        ownedArcanePaths,
        arcaneCopyCounts,
        masteredCids,
        activeGoalCids,
        pausedGoalCids,
        completedPrereqs: normalizedSpoilerPrereqs,
        spoilerProtection,
    };
}

export function evaluateCodexItemState(
    entry: Pick<CodexIndexEntry, "cid" | "path" | "cat" | "ownMode">,
    signals: CodexPlayerSignals,
): EvaluatedCodexItemState {
    const canonicalCid = getFastCanonicalCodexId(entry.cid);
    const rawQty = Math.max(0, Math.floor(Number(signals.canonicalCounts[canonicalCid] ?? signals.canonicalCounts[entry.cid] ?? 0)));
    const isMastered =
        entry.ownMode === "equipment_mastery" &&
        (signals.masteredCids.has(canonicalCid) || signals.masteredCids.has(entry.cid));
    const inGoals = signals.activeGoalCids.has(canonicalCid) || signals.activeGoalCids.has(entry.cid);

    if (entry.ownMode === "cosmetic_untracked") {
        return {
            ownership: rawQty > 0 ? "owned" : "untracked",
            quantity: rawQty,
            isMastered: false,
            inGoals,
        };
    }

    const isExplicitZero =
        signals.recordedZeroCids.has(canonicalCid) ||
        signals.recordedZeroCids.has(entry.cid) ||
        (entry.cat === "arcanes" && signals.recordedZeroCids.has(`mods:${entry.path}`));

    if (entry.ownMode === "rank_collection") {
        const arcaneQty = entry.cat === "arcanes" ? (signals.arcaneCopyCounts[entry.path] ?? 0) : 0;
        const isOwned =
            entry.cat === "arcanes"
                ? rawQty > 0 || arcaneQty > 0 || signals.ownedArcanePaths.has(entry.path)
                : rawQty > 0 || signals.ownedModPaths.has(entry.path);
        const qty = isOwned ? Math.max(1, rawQty, arcaneQty) : 0;
        if (isOwned) {
            return { ownership: "owned", quantity: qty, isMastered: false, inGoals };
        }
        return {
            ownership: signals.hasModOrArcaneData || isExplicitZero ? "missing" : "unknown",
            quantity: 0,
            isMastered: false,
            inGoals,
        };
    }

    if (entry.ownMode === "equipment_mastery") {
        // Mastery is lifetime XP progression, never a synonym for current stock ownership.
        if (rawQty > 0) {
            return { ownership: "owned", quantity: rawQty, isMastered, inGoals };
        }
        if (signals.hasStockInventorySnapshot || isExplicitZero) {
            return { ownership: "missing", quantity: 0, isMastered, inGoals };
        }
        // Account Viewing Data without AlecaFrame stock counts proves unmastered equipment was never leveled, while mastered equipment ownership remains unknown.
        if (signals.hasEquipmentOrStockData && !isMastered) {
            return { ownership: "missing", quantity: 0, isMastered: false, inGoals };
        }
        return { ownership: "unknown", quantity: 0, isMastered, inGoals };
    }

    const segmentPrereqId = ORBITER_SEGMENT_PREREQ_BY_PATH[entry.path];
    if (segmentPrereqId && signals.completedPrereqs[segmentPrereqId]) {
        return { ownership: "owned", quantity: Math.max(1, rawQty), isMastered: false, inGoals };
    }

    // stock_balance (Blueprints, Components, Relics, Resources, Gear, Railjack)
    if (rawQty > 0) {
        return { ownership: "owned", quantity: rawQty, isMastered: false, inGoals };
    }
    return {
        ownership: signals.hasStockInventorySnapshot || isExplicitZero ? "missing" : "unknown",
        quantity: 0,
        isMastered: false,
        inGoals,
    };
}

export function isCodexEntryGoalSelectable(
    entry: Pick<CodexIndexEntry, "cid" | "path" | "cat" | "ownMode" | "goalEligible">,
    signals: CodexPlayerSignals,
): boolean {
    if (!entry.goalEligible || entry.ownMode === "cosmetic_untracked") return false;
    const st = evaluateCodexItemState(entry, signals);
    return st.ownership !== "owned" && st.ownership !== "untracked" && !st.inGoals;
}

export function pruneValidSelectedCids(
    rawSelectedCids: ReadonlySet<string>,
    entriesByCid: ReadonlyMap<string, CodexIndexEntry> | null,
    signals: CodexPlayerSignals,
): ReadonlySet<string> {
    if (rawSelectedCids.size === 0) return new Set();
    if (!entriesByCid || entriesByCid.size === 0) return rawSelectedCids;
    const pruned = new Set<string>();
    for (const cid of rawSelectedCids) {
        const entry = entriesByCid.get(cid);
        if (entry && isCodexEntryGoalSelectable(entry, signals)) {
            pruned.add(cid);
        }
    }
    return pruned;
}

export function computeRangeToggledSelection(args: {
    currentSelected: ReadonlySet<string>;
    targetCid: string;
    anchorCid: string | null;
    shiftKey: boolean;
    orderedSelectableCids: readonly string[];
    isCidSelectable: (cid: string) => boolean;
}): Set<string> {
    const next = new Set(args.currentSelected);
    if (!args.isCidSelectable(args.targetCid)) return next;

    const shouldSelect = !next.has(args.targetCid);
    if (args.shiftKey && args.anchorCid && args.anchorCid !== args.targetCid) {
        const anchorIdx = args.orderedSelectableCids.indexOf(args.anchorCid);
        const targetIdx = args.orderedSelectableCids.indexOf(args.targetCid);
        if (anchorIdx >= 0 && targetIdx >= 0) {
            const lo = Math.min(anchorIdx, targetIdx);
            const hi = Math.max(anchorIdx, targetIdx);
            for (let i = lo; i <= hi; i += 1) {
                const rangeCid = args.orderedSelectableCids[i]!;
                if (!args.isCidSelectable(rangeCid)) continue;
                if (shouldSelect) next.add(rangeCid);
                else next.delete(rangeCid);
            }
            return next;
        }
    }

    if (shouldSelect) next.add(args.targetCid);
    else next.delete(args.targetCid);
    return next;
}

export function buildBulkMissingGoalPreview(args: {
    scope: "selected" | "all_matching_missing";
    candidateEntries: readonly CodexIndexEntry[];
    signals: CodexPlayerSignals;
    existingGoals: readonly UserGoalV1[];
    recipesByOutput?: CodexRecipeTreeMap;
}): BulkGoalPreviewSummary {
    const recipesByOutput = args.recipesByOutput ?? {};

    // Collect all transitive recipe children of (a) existing active goals and (b) candidate parent items
    const existingGoalCoveredCids = new Set<string>();
    const expandRecipeChildren = (rootCid: string, into: Set<string>, depth = 0) => {
        if (depth > 4) return;
        const recipes = recipesByOutput[getFastCanonicalCodexId(rootCid)] ?? recipesByOutput[rootCid] ?? [];
        for (const r of recipes) {
            for (const part of [...r.blueprints, ...r.ingredients]) {
                const canPart = getFastCanonicalCodexId(part.itemId);
                if (!into.has(canPart)) {
                    into.add(canPart);
                    expandRecipeChildren(canPart, into, depth + 1);
                }
            }
        }
    };

    for (const g of args.existingGoals) {
        if (g && g.isActive !== false && g.catalogId) {
            expandRecipeChildren(g.catalogId, existingGoalCoveredCids);
        }
    }

    const candidateWillAddCids = new Set<string>();
    const candidateCoveredByParent = new Set<string>();

    // First pass: identify eligible parent goals so their sub-blueprints/parts aren't double-added
    for (const entry of args.candidateEntries) {
        if (!entry.goalEligible) continue;
        const st = evaluateCodexItemState(entry, args.signals);
        const canCid = getFastCanonicalCodexId(entry.cid);
        const isPausedGoal = args.signals.pausedGoalCids.has(canCid) || args.signals.pausedGoalCids.has(entry.cid);
        if (st.inGoals || isPausedGoal || st.ownership === "owned") continue;
        if (args.scope === "all_matching_missing" && st.ownership !== "missing") continue;
        if (existingGoalCoveredCids.has(canCid)) continue;
        candidateWillAddCids.add(canCid);
    }

    for (const parentCid of candidateWillAddCids) {
        expandRecipeChildren(parentCid, candidateCoveredByParent);
    }

    const items: BulkGoalPreviewItem[] = [];
    let skippedAlreadyInGoals = 0;
    let skippedCoveredByParent = 0;
    let skippedUnknownOrOwned = 0;
    let skippedUnsupported = 0;

    for (const entry of args.candidateEntries) {
        const canCid = getFastCanonicalCodexId(entry.cid);
        const goalType: "item" | "mod" | "arcane" =
            entry.detailKind === "mod" ? "mod" : entry.detailKind === "arcane" ? "arcane" : "item";
        const st = evaluateCodexItemState(entry, args.signals);

        if (!entry.goalEligible || entry.ownMode === "cosmetic_untracked") {
            skippedUnsupported += 1;
            items.push({
                cid: entry.cid,
                name: entry.name,
                category: entry.cat,
                goalType,
                qty: 1,
                disposition: "unsupported_cosmetic",
                reasonLabel: "Cosmetic / title — not tracked in Farming Goals",
            });
            continue;
        }

        const isPausedGoal = args.signals.pausedGoalCids.has(canCid) || args.signals.pausedGoalCids.has(entry.cid);
        if (st.inGoals || isPausedGoal) {
            skippedAlreadyInGoals += 1;
            items.push({
                cid: entry.cid,
                name: entry.name,
                category: entry.cat,
                goalType,
                qty: 1,
                disposition: "already_in_goals",
                reasonLabel: isPausedGoal ? "Already in Goals (paused)" : "Already in active Goals",
            });
            continue;
        }

        if (existingGoalCoveredCids.has(canCid)) {
            skippedCoveredByParent += 1;
            items.push({
                cid: entry.cid,
                name: entry.name,
                category: entry.cat,
                goalType,
                qty: 1,
                disposition: "covered_by_existing_goal_tree",
                reasonLabel: "Already demanded by an active parent Goal's crafting tree",
            });
            continue;
        }

        if (candidateCoveredByParent.has(canCid)) {
            skippedCoveredByParent += 1;
            items.push({
                cid: entry.cid,
                name: entry.name,
                category: entry.cat,
                goalType,
                qty: 1,
                disposition: "covered_by_parent_selection",
                reasonLabel: "Included inside parent item's crafting goal (avoids double demand)",
            });
            continue;
        }

        if (st.ownership === "owned") {
            skippedUnknownOrOwned += 1;
            items.push({
                cid: entry.cid,
                name: entry.name,
                category: entry.cat,
                goalType,
                qty: 1,
                disposition: "already_owned",
                reasonLabel: `Already owned (${st.quantity})`,
            });
            continue;
        }

        if (args.scope === "all_matching_missing" && st.ownership !== "missing") {
            skippedUnknownOrOwned += 1;
            items.push({
                cid: entry.cid,
                name: entry.name,
                category: entry.cat,
                goalType,
                qty: 1,
                disposition: "ownership_unknown",
                reasonLabel: "Ownership unknown (import profile or select explicitly)",
            });
            continue;
        }

        items.push({
            cid: entry.cid,
            name: entry.name,
            category: entry.cat,
            goalType,
            qty: 1,
            disposition: "will_add",
            reasonLabel: st.ownership === "unknown" ? "Will add 1× Goal (ownership unrecorded)" : "Will add 1× Goal",
        });
    }

    return {
        scope: args.scope,
        items,
        addableItems: items.filter((i) => i.disposition === "will_add"),
        skippedAlreadyInGoals,
        skippedCoveredByParent,
        skippedUnknownOrOwned,
        skippedUnsupported,
    };
}

export function isDurableCollectionCategory(cat: CodexCategoryKey): boolean {
    return DURABLE_COLLECTION_CATEGORIES.has(cat);
}
