// ===== FILE: src/store/store.ts =====
// Main Zustand store — TrackerStore interface + create() call.
// All helpers live in sibling files:
//   storeUtils.ts       — nowIso, uid, date key functions
//   resetChecklist.ts   — reset checklist state helpers
//   progressPack.ts     — default state, schemas, mergeProgressPackIntoState
//   syndicateSlice.ts   — syndicate patching and pledge helpers

import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { createJSONStorage, persist } from "zustand/middleware";
import { getStorageScopeEpoch, invalidateProfileSession, removeScopedBackupKeys, scopedBackupKey, scopedStorage } from "./scopedStorageCore";
import { assertTextWithinImportLimit } from "../lib/importBounds";
import { toYMD } from "../domain/ymd";
import type {
    AlecaFrameProgressSnapshot,
    CustomRivenRecord,
    DailyTask,
    Inventory,
    ResetChecklistBucket,
    ResetDisplayMode,
    SyndicateState
} from "../domain/types";
import type { PageKey, PlatformKey, UserGoalV1, UserStateV2, WorldStateCategoryKey } from "../domain/models/userState";
import { migrateToUserStateV2, normalizeWorldStateProgress } from "./migrations";
import type { ProfileImportResult } from "../utils/profileImport";
import { mergeAccountObservations } from "../domain/account/profileObservations";
import { assertAccountMerge, getAccountIdentity } from "./accountIdentity";
import { applyProfileQuantities, markQuantitySource, setManualQuantity } from "./inventoryQuantities";
import { reconcileSyndicatePatch, validSyndicateRank } from "../domain/account/standingReconciliation";

import { SY } from "../domain/ids/syndicateIds";
import { evaluateCatalogRecordEligibility, isRecordGoalEligible, isRecordOwnable } from "../domain/catalog/acquisitionEligibility";
import { getCanonicalCatalogId, getCatalogIdentityIds, getRecordedOwnedStock } from "../domain/catalog/catalogIdentity";
import { isFoundryItemId } from "../domain/items/foundryInventory";
import { registerTrackerStore } from "./storeBridge";
import { getModRankInventorySnapshot } from "../domain/logic/modInventory";
import { PERSIST_KEY, PERSIST_VERSION } from "./persistence";
import { resetFarmingPlannerPreferences } from "../lib/farmingPlannerPreferences";
import {
    nowIso, uid,
    getCurrentPrimaryDailyResetKey,
    getCurrentSecondaryDailyResetKey,
    getCurrentWeeklyMondayResetKey,
    getCurrentWeeklyFridayResetKey,
} from "./storeUtils";
import {
    ensureResetChecklistState,
    syncResetChecklistState,
    getResetTaskArray,
} from "./resetChecklist";
import {
    makeDefaultState,
    ProgressPackSchemaV2,
    ensureGoalsArray,
    ensureUiExpansion,
    mergeProgressPackIntoState,
    replaceProgressPackState,
} from "./progressPack";
import { setHighestOwnedArcaneRank } from "../domain/logic/arcaneInventory";
import {
    normalizeSyndicatePatch,
    upsertSyndicateIntoList,
    isPrimaryFactionId,
    countPrimaryPledges,
} from "./syndicateSlice";

export interface TrackerStore {
    setProgressExtra: (key: string, value: string) => void;
    setVendorEvidence: (key: string, value: boolean) => void;
    migrateVendorEvidence: (evidence: Record<string, boolean>) => void;

    state: UserStateV2;

    setActivePage: (page: PageKey) => void;

    setPrereqCompleted: (prereqId: string, completed: boolean) => void;
    bulkOverwritePrereqs: (patch: Record<string, boolean>) => void;

    setCount: (key: string, count: number) => void;
    adjustFoundryCount: (catalogId: string, delta: number) => void;
    claimFoundryItem: (catalogId: string) => void;
    setModCount: (path: string, count: number, rankForNewCopies?: number) => void;
    setModRank: (path: string, rank: number) => void;
    setModRankInventory: (path: string, rankCounts: Record<string, number>, unknownCount?: number) => void;
    setArcaneRankCount: (path: string, rank: number, count: number) => void;
    setArcaneRankInventory: (path: string, rankCounts: Record<string, number>, unknownCount?: number) => void;
    upsertCustomRiven: (riven: CustomRivenRecord) => void;
    deleteCustomRiven: (id: string) => void;
    setMastered: (key: string, val: boolean) => void;
    setOverLevelMastered: (key: string, val: boolean) => void;

    setCredits: (credits: number) => void;
    setPlatinum: (platinum: number) => void;
    setMasteryRank: (masteryRank: number | null) => void;
    setIntrinsicRank: (mode: "proxima" | "duviri", key: string, rank: number) => void;

    setAccountId: (accountId: string) => boolean;
    setPlatform: (platform: PlatformKey) => void;

    importProfileViewingDataJson: (text: string, options?: ProfileImportGuard) => Promise<{ ok: boolean; error?: string }>;
    importProfileFromWarframeStatApi: (json: unknown, options?: ProfileImportGuard) => Promise<{ ok: boolean; error?: string }>;

    upsertDailyTask: (dateYmd: string, label: string, syndicate?: string, details?: string) => void;
    toggleDailyTask: (taskId: string) => void;
    deleteDailyTask: (taskId: string) => void;

    syncResetChecklistResets: () => void;
    toggleResetChecklistTask: (taskId: string, bucket: ResetChecklistBucket) => void;
    clearResetChecklistTasks: (bucket: ResetChecklistBucket) => void;
    isResetChecklistTaskCompleted: (taskId: string, bucket: ResetChecklistBucket) => boolean;
    setResetChecklistTimeMode: (mode: ResetDisplayMode) => void;

    upsertSyndicate: (patch: Partial<SyndicateState>) => void;

    togglePrimaryPledge: (syndicateId: string) => void;
    clearPrimaryPledges: () => void;

    exportProgressPackJson: () => string;
    importProgressPackJson: (json: string) => { ok: boolean; error?: string };
    restoreProgressPackJson: (json: string) => { ok: boolean; error?: string };
    applyAlecaFrameInventory: (inventory: Inventory, progress?: AlecaFrameProgressSnapshot, account?: {
        accountId?: string; progression?: ProfileImportResult; completedQuestIds?: string[]
    }) => { ok: boolean; error?: string };


    resetToDefaults: () => void;
    resetAllLocalData: () => void;

    getTodayTasks: () => DailyTask[];

    addGoalCatalog: (catalogId: string, qty?: number, goalType?: "item" | "mod" | "arcane") => void;
    addBulkCatalogGoals: (
        entries: ReadonlyArray<{ catalogId: string; qty?: number; goalType?: "item" | "mod" | "arcane" }>,
    ) => UserGoalV1[];
    restoreGoalsSnapshot: (snapshot: ReadonlyArray<UserGoalV1>) => void;
    addGoalItem: (catalogId: string, qty?: number) => void;
    removeGoal: (goalId: string) => void;
    restoreRemovedGoal: (goal: UserGoalV1, index: number) => void;
    reorderGoalPriority: (goalId: string, targetGoalId: string) => void;
    setGoalQty: (goalId: string, qty: number) => void;
    setGoalNote: (goalId: string, note: string) => void;
    toggleGoalActive: (goalId: string) => void;
    setGoalComponentCompleted: (goalId: string, componentKey: string, done: boolean) => void;
    clearAllGoals: () => void;

    toggleExpandedGoalNode: (nodeId: string) => void;
    setExpandedGoalNode: (nodeId: string, expanded: boolean) => void;
    isExpandedGoalNode: (nodeId: string) => boolean;

    setNodeCompleted: (starChartNodeId: string, completed: boolean) => void;
    setBulkNodesCompleted: (starChartNodeIds: string[], completed: boolean) => void;
    isNodeCompleted: (starChartNodeId: string) => boolean;
    setSteelPathNodeCompleted: (starChartNodeId: string, completed: boolean) => void;
    setBulkSteelPathNodesCompleted: (starChartNodeIds: string[], completed: boolean) => void;

    toggleInvasionDone: (id: string) => void;
    isInvasionDone: (id: string) => boolean;

    toggleNightwaveChallengeDone: (id: string) => void;
    isNightwaveChallengeDone: (id: string) => boolean;
    setNightwaveChallengesDone: (ids: string[], done: boolean) => void;

    toggleEventDone: (id: string) => void;
    isEventDone: (id: string) => boolean;
    toggleEventInstanceDone: (key: string) => void;
    isEventInstanceDone: (key: string) => boolean;
    setWorldStateActivityInstanceDone: (key: string, done: boolean) => void;

    toggleWorldStateCategoryHidden: (cat: string) => void;
    isWorldStateCategoryHidden: (cat: string) => boolean;
    getHiddenWorldStateCategories: () => string[];

    // ── Mod Builder ──────────────────────────────────────────────────────────
    saveModBuild: (build: import("../domain/models/userState").SavedBuild) => void;
    deleteModBuild: (id: string) => void;
    getSavedBuilds: () => import("../domain/models/userState").SavedBuild[];
    setOwnedModNames: (names: string[]) => void;
    getOwnedModNames: () => string[];
}

/**
 * Applies a parsed profile import to the Immer draft state.
 * Shared between importProfileViewingDataJson and importProfileFromWarframeStatApi,
 * which differ only in their parsing step.
 */
const MAX_PACK_IMPORT_BYTES = 25 * 1024 * 1024;
const packEncoder = new TextEncoder();

const UPGRADE_RANK_FIELDS = [
    "modRanks", "modRankCounts", "modUnknownRankCounts",
    "arcaneRanks", "arcaneRankCounts", "arcaneUnknownRankCounts",
] as const;

function getLegacyUpgradeCountKey(inventory: Inventory, path: string): string {
    const modKey = `mods:${path}`;
    if (inventory.counts[modKey] !== undefined) return modKey;
    if (inventory.counts[path] !== undefined) return path;
    const itemKey = `items:${path}`;
    return inventory.counts[itemKey] !== undefined ? itemKey : modKey;
}

/** A clear removes saved keys for this exact record, including legacy prefix aliases. */
function clearNonOwnableInventory(state: UserStateV2, path: string, requestedKey = path): void {
    const inventory = state.inventory;
    let changed = false;
    for (const key of [requestedKey, path, `items:${path}`, `mods:${path}`]) {
        if (inventory.counts[key] === undefined && inventory.quantitySources?.[key] === undefined) continue;
        delete inventory.counts[key];
        delete inventory.quantitySources?.[key];
        changed = true;
    }
    for (const field of UPGRADE_RANK_FIELDS) {
        if (inventory[field]?.[path] === undefined) continue;
        delete inventory[field]?.[path];
        changed = true;
    }
    if (changed) state.meta.updatedAtIso = nowIso();
}

function normalizeRankCounts(rankCounts: Record<string, number>): Record<string, number> {
    const normalized: Record<string, number> = {};
    for (const [rawRank, rawCount] of Object.entries(rankCounts)) {
        const rank = Number(rawRank);
        const count = Number.isFinite(rawCount) ? Math.max(0, Math.floor(rawCount)) : 0;
        if (Number.isInteger(rank) && rank >= 0 && count > 0) normalized[String(rank)] = count;
    }
    return normalized;
}

/** Legacy copies may be removed, not moved into a different rank bucket. */
function canReduceSavedRanks(
    inventory: Inventory,
    path: string,
    countKey: string,
    kind: "mod" | "arcane",
    nextRankCounts: Record<string, number>,
    nextUnknownCount: number,
    nextTotal: number,
): boolean {
    const previousTotal = inventory.counts[countKey] ?? 0;
    if (nextTotal >= previousTotal) return false;
    const isArcane = kind === "arcane";
    const previousRankCounts = isArcane
        ? inventory.arcaneRankCounts?.[path] ?? inventory.arcaneRanks?.[path]
        : inventory.modRankCounts?.[path];
    const previousModRank = !isArcane && !previousRankCounts ? inventory.modRanks?.[path] : undefined;
    const previousUnknownCount = (isArcane ? inventory.arcaneUnknownRankCounts : inventory.modUnknownRankCounts)?.[path]
        ?? (previousModRank === undefined
            ? Math.max(0, previousTotal - Object.values(previousRankCounts ?? {}).reduce((sum, count) => sum + count, 0))
            : 0);
    if (nextUnknownCount > previousUnknownCount) return false;
    for (const [rank, count] of Object.entries(nextRankCounts)) {
        const previousCount = previousRankCounts?.[rank]
            ?? (previousModRank !== undefined && rank === String(previousModRank) ? previousTotal - previousUnknownCount : 0);
        if (count > previousCount) return false;
    }
    return true;
}

function normalizeGoalPrioritiesIfNeeded(goals: UserGoalV1[]): UserGoalV1[] {
    if (!goals.some((g) => g && typeof g.priority === "number")) {
        return goals;
    }
    const ordered = goals
        .map((goal, orderIndex) => ({
            goal,
            orderIndex,
            explicitPriority:
                typeof goal.priority === "number" && Number.isFinite(goal.priority)
                    ? goal.priority
                    : 0,
        }))
        .sort((a, b) => (b.explicitPriority - a.explicitPriority) || (a.orderIndex - b.orderIndex))
        .map((entry) => entry.goal);
    return ordered.map((goal, idx) => ({
        ...goal,
        priority: ordered.length - idx,
    }));
}

type ProfileImportGuard = { isCurrent?: () => boolean; expectedAccountId?: string };

function applyParsedProfile(state: UserStateV2, parsed: ProfileImportResult, expectedAccountId?: string): void {
    const incoming = { accountObservations: parsed.accountObservations, player: { accountId: expectedAccountId } };
    assertAccountMerge(state, incoming);
    if (expectedAccountId && !state.player.accountId) state.player.accountId = expectedAccountId;
    // Check identity before changing any part of the draft.
    if (parsed.accountObservations) {
        const incomingId = parsed.accountObservations.accountId;
        if (incomingId && state.player.accountId && incomingId.toLowerCase() !== state.player.accountId.toLowerCase()) {
            throw new Error("This profile belongs to a different account. Use a separate profile or reset the current account first.");
        }
        state.accountObservations = mergeAccountObservations(state.accountObservations, parsed.accountObservations);
        if (incomingId && !state.player.accountId) state.player.accountId = incomingId;
    }
    state.player.displayName = parsed.displayName || state.player.displayName;
    if (parsed.masteryRank !== null) state.player.masteryRank = parsed.masteryRank;

    if (parsed.clan?.name !== undefined) state.player.clanName = parsed.clan.name;
    if (parsed.clan?.tier !== undefined) state.player.clanTier = parsed.clan.tier;
    if (parsed.clan?.clanClass !== undefined) state.player.clanClass = parsed.clan.clanClass;
    if (parsed.clan?.xp !== undefined) state.player.clanXp = parsed.clan.xp;

    // Merge syndicates: preserve manually-entered pledged and standing values.
    const existingById = new Map<string, SyndicateState>();
    for (const syn of state.syndicates ?? []) {
        if (syn && typeof syn.id === "string") existingById.set(syn.id, syn);
    }
    const merged: SyndicateState[] = [];
    for (const incoming of parsed.syndicates ?? []) {
        const prev = existingById.get(incoming.id);
        const pledged = typeof prev?.pledged === "boolean" ? prev.pledged : false;
        const localBalance = typeof prev?.standing === "number" &&
            (prev.standingSource === "manual" || prev.rawStanding === undefined);
        const priorKnown = localBalance && prev?.rank === incoming.rank && prev.standingKnown !== false;
        const standing = incoming.standingKnown ? incoming.standing : priorKnown ? prev?.standing : undefined;
        const previousStanding = !priorKnown && typeof prev?.standing === "number"
            ? { rank: prev.rank, amount: prev.standing } : prev?.previousStanding;
        const initiated = incoming.rank > 0 || pledged ? true : prev?.initiated;
        const patch = { ...incoming, pledged, standing, ...(initiated !== undefined ? { initiated } : {}),
            standingSource: incoming.standingKnown ? incoming.standingSource : priorKnown ? prev?.standingSource : undefined, previousStanding,
            standingKnown: Boolean(incoming.standingKnown || priorKnown) };
        merged.push({ ...prev, ...reconcileSyndicatePatch(prev, patch), id: incoming.id, name: incoming.name, rank: incoming.rank });
        existingById.delete(incoming.id);
    }
    for (const leftover of existingById.values()) merged.push(leftover);
    state.syndicates = merged;

    // Normalize mastery keys from raw Lotus paths ("/Lotus/...") to
    // catalog IDs ("items:/Lotus/...") so they match the format used
    // by setMastered() and inventory lookups.
    const normalizedMastered: Record<string, boolean> = {};
    const normalizedXp: Record<string, number> = {};
    for (const [path, val] of Object.entries(parsed.mastery.mastered)) {
        const key = path.startsWith("items:") ? path : `items:${path}`;
        normalizedMastered[key] = val as boolean;
    }
    for (const [path, xp] of Object.entries(parsed.mastery.xpByItem)) {
        const key = path.startsWith("items:") ? path : `items:${path}`;
        normalizedXp[key] = xp as number;
    }
    // Preserve manually set overLevelMastered across imports.
    const prevOverLevel = state.mastery?.overLevelMastered ?? {};
    const mergedXp = { ...state.mastery.xpByItem };
    for (const [key, value] of Object.entries(normalizedXp)) mergedXp[key] = Math.max(mergedXp[key] ?? 0, value);
    const mergedMastered = { ...state.mastery.mastered };
    for (const [key, value] of Object.entries(normalizedMastered)) {
        if (value || mergedMastered[key] === undefined) mergedMastered[key] = value;
    }
    state.mastery = { xpByItem: mergedXp, mastered: mergedMastered, overLevelMastered: prevOverLevel };

    if (parsed.accountObservations?.missions) {
        state.missions = {
            ...state.missions,
            completesByTag: { ...state.missions?.completesByTag, ...parsed.missions.completesByTag }
        };
    }
    if (parsed.completedNodeIds.length > 0) {
        if (!state.missions.nodeCompleted) state.missions.nodeCompleted = {};
        for (const id of parsed.completedNodeIds) {
            state.missions.nodeCompleted[id] = true;
        }
    }
    if (parsed.completedSteelPathNodeIds.length > 0) {
        if (!state.missions.steelPathNodeCompleted) state.missions.steelPathNodeCompleted = {};
        for (const id of parsed.completedSteelPathNodeIds) {
            state.missions.steelPathNodeCompleted[id] = true;
        }
    }

    if (parsed.challenges) state.challenges = {
        progress: { ...state.challenges?.progress, ...parsed.challenges.progress },
        completed: { ...state.challenges?.completed, ...parsed.challenges.completed }
    };
    if (parsed.intrinsics) state.intrinsics = {
        railjack: { ...state.intrinsics?.railjack, ...parsed.intrinsics.railjack },
        duviri: { ...state.intrinsics?.duviri, ...parsed.intrinsics.duviri }
    };

    // Merge mod counts into inventory (keyed as "mods:<LotusPath>").
    // Profile counts are a fallback. Existing inventory may come from a reviewed
    // AlecaFrame import or a manual edit and takes precedence over this snapshot.
    applyProfileQuantities(state.inventory, parsed.modCounts);

    ensureGoalsArray(state);
    ensureUiExpansion(state);
    ensureResetChecklistState(state);
    state.meta.updatedAtIso = nowIso();
}

export const useTrackerStore = create<TrackerStore>()(
    persist(
        immer((set, get) => ({
            state: makeDefaultState(),
            setProgressExtra: (key, value) => {
                if (get().state.progressExtras?.[key] === value) return;
                set(s => {
                    s.state.progressExtras ??= {};
                    s.state.progressExtras[key] = value;
                    s.state.meta.updatedAtIso = nowIso();
                });
            },
            setVendorEvidence: (key, value) => {
                set(s => {
                    s.state.vendorAcquisitionEvidence ??= {};
                    s.state.vendorAcquisitionEvidence[key] = value;
                    s.state.meta.updatedAtIso = nowIso();
                });
            },
            migrateVendorEvidence: (evidence) => {
                set(s => {
                    if (s.state.vendorEvidenceMigrated) return;
                    s.state.vendorAcquisitionEvidence = { ...evidence, ...s.state.vendorAcquisitionEvidence };
                    s.state.vendorEvidenceMigrated = true;
                });
            },


            setActivePage: (page) => {
                if (page !== "search_detail" && typeof window !== "undefined" && window.location.hash.startsWith("#search-detail")) {
                    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
                }
                set((s) => {
                    s.state.ui.activePage = page;
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setPrereqCompleted: (prereqId, completed) => {
                set((s) => {
                    s.state.prereqs.completed[prereqId] = completed;
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            bulkOverwritePrereqs: (patch) => {
                set((s) => {
                    Object.assign(s.state.prereqs.completed, patch);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setCount: (key, count) => {
                if (!Number.isSafeInteger(count) || count < 0) return;
                const ownable = isRecordOwnable(key);
                if (!ownable && count > 0 && count >= (get().state.inventory.counts[key] ?? 0)) return;
                set((s) => {
                    const inventory = s.state.inventory;
                    if (!ownable) {
                        const path = key.slice(key.indexOf(":") + 1);
                        if (count === 0) {
                            clearNonOwnableInventory(s.state, path, key);
                            return;
                        }
                        // A raw quantity edit cannot preserve a precise rank distribution.
                        for (const field of UPGRADE_RANK_FIELDS) delete inventory[field]?.[path];
                    }
                    inventory.counts ??= {};
                    const countKey = ownable ? getCanonicalCatalogId(key) : key;
                    if (ownable) {
                        for (const alias of getCatalogIdentityIds(countKey)) {
                            if (alias === countKey) continue;
                            delete inventory.counts[alias];
                            delete inventory.quantitySources?.[alias];
                        }
                    }
                    setManualQuantity(inventory, countKey, count);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            adjustFoundryCount: (catalogId, delta) => {
                if (!Number.isSafeInteger(delta) || delta === 0) return;
                const eligibility = evaluateCatalogRecordEligibility(catalogId);
                const key = getCanonicalCatalogId(eligibility.canonicalId);
                if (!isFoundryItemId(key) || (delta > 0 && !eligibility.canOwn)) return;
                const current = get().state.inventory.foundryCounts?.[key] ?? 0;
                const next = Math.max(0, current + delta);
                if (next === current || !Number.isSafeInteger(next)) return;
                set(s => {
                    const queue = s.state.inventory.foundryCounts ??= {};
                    if (next > 0) queue[key] = next;
                    else delete queue[key];
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            claimFoundryItem: (catalogId) => {
                const eligibility = evaluateCatalogRecordEligibility(catalogId);
                const key = getCanonicalCatalogId(eligibility.canonicalId);
                if (!isFoundryItemId(key) || !eligibility.canOwn) return;
                const inventory = get().state.inventory;
                const quantity = inventory.foundryCounts?.[key];
                if (!quantity) return;
                const nextOwned = (getRecordedOwnedStock(key, inventory) ?? 0) + quantity;
                if (!Number.isSafeInteger(nextOwned)) return;
                set(s => {
                    const inv = s.state.inventory;
                    delete inv.foundryCounts![key];
                    for (const alias of getCatalogIdentityIds(key)) {
                        if (alias === key) continue;
                        delete inv.counts[alias];
                        delete inv.quantitySources?.[alias];
                    }
                    setManualQuantity(inv, key, nextOwned);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setModCount: (path, count, rankForNewCopies) => {
                if (!Number.isSafeInteger(count) || count < 0) return;
                const ownable = isRecordOwnable(path);
                const previous = get().state.inventory;
                const countKey = ownable ? `mods:${path}` : getLegacyUpgradeCountKey(previous, path);
                const previousTotal = Math.max(0, Math.floor(previous.counts[countKey] ?? previous.counts[path] ?? 0));
                if (!ownable && count > 0 && count >= previousTotal) return;
                set((s) => {
                    if (!ownable && count === 0) {
                        clearNonOwnableInventory(s.state, path);
                        return;
                    }
                    const inventory = s.state.inventory;
                    inventory.counts ??= {};
                    inventory.modRanks ??= {};
                    inventory.modRankCounts ??= {};
                    inventory.modUnknownRankCounts ??= {};
                    const rankHint = ownable && Number.isFinite(rankForNewCopies) ? Math.max(0, Math.floor(rankForNewCopies ?? 0)) : undefined;
                    const legacyRank = inventory.modRanks[path] ?? rankHint;
                    const snapshot = !ownable && legacyRank === undefined && inventory.modRankCounts[path] === undefined
                        ? null
                        : getModRankInventorySnapshot(
                            path,
                            previousTotal,
                            ownable ? Math.max(0, Math.floor(legacyRank ?? 0)) : Number.MAX_SAFE_INTEGER,
                            legacyRank,
                            inventory.modRankCounts,
                            inventory.modUnknownRankCounts,
                        );
                    const rankCounts = snapshot?.rankCounts ?? {};
                    let unknownCount = snapshot?.unknownCount ?? previousTotal;

                    if (count > previousTotal) {
                        const rank = rankHint ?? snapshot?.highestOwnedRank ?? inventory.modRanks[path] ?? 0;
                        rankCounts[String(rank)] = (rankCounts[String(rank)] ?? 0) + count - previousTotal;
                    } else if (count < previousTotal) {
                        let removeCount = previousTotal - count;
                        const fromUnknown = Math.min(unknownCount, removeCount);
                        unknownCount -= fromUnknown;
                        removeCount -= fromUnknown;
                        for (const rank of Object.keys(rankCounts).map(Number).sort((left, right) => right - left)) {
                            if (removeCount <= 0) break;
                            const key = String(rank);
                            const removed = Math.min(rankCounts[key] ?? 0, removeCount);
                            rankCounts[key] = (rankCounts[key] ?? 0) - removed;
                            removeCount -= removed;
                            if (rankCounts[key] <= 0) delete rankCounts[key];
                        }
                    }

                    inventory.counts[countKey] = count;
                    markQuantitySource(inventory, countKey, "manual");
                    inventory.modRankCounts[path] = rankCounts;
                    if (unknownCount > 0) inventory.modUnknownRankCounts[path] = unknownCount;
                    else delete inventory.modUnknownRankCounts[path];
                    const knownRanks = Object.keys(rankCounts).map(Number);
                    if (knownRanks.length > 0 || ownable) inventory.modRanks[path] = Math.max(0, ...knownRanks);
                    else delete inventory.modRanks[path];
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setModRank: (path, rank) => {
                const safeRank = Math.max(0, Number.isFinite(rank) ? Math.floor(rank) : 0);
                const ownable = isRecordOwnable(path);
                if (!ownable && safeRank > 0) return;
                set((s) => {
                    const inventory = s.state.inventory;
                    if (!ownable) {
                        if (inventory.modRanks?.[path] === undefined && inventory.modRankCounts?.[path] === undefined) return;
                        delete inventory.modRanks?.[path];
                        const savedCopies = inventory.counts[getLegacyUpgradeCountKey(inventory, path)] ?? 0;
                        if (savedCopies > 0) {
                            // Keep the copies, but no longer claim any known rank.
                            inventory.modRankCounts ??= {};
                            inventory.modRankCounts[path] = {};
                            inventory.modUnknownRankCounts ??= {};
                            inventory.modUnknownRankCounts[path] = savedCopies;
                        } else {
                            delete inventory.modRankCounts?.[path];
                        }
                        s.state.meta.updatedAtIso = nowIso();
                        return;
                    }
                    inventory.modRanks ??= {};
                    inventory.modRankCounts ??= {};
                    const key = `mods:${path}`;
                    const totalCount = Math.max(0, Math.floor(Number(inventory.counts?.[key] ?? inventory.counts?.[path] ?? 0) || 0));
                    inventory.modRanks[path] = safeRank;
                    if (Object.hasOwn(inventory.counts ?? {}, key) || totalCount > 0) markQuantitySource(inventory, key, "manual");
                    inventory.modRankCounts[path] = totalCount > 0 ? { [String(safeRank)]: totalCount } : {};
                    delete inventory.modUnknownRankCounts?.[path];
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setModRankInventory: (path, rankCounts, unknownCount = 0) => {
                const normalized = normalizeRankCounts(rankCounts);
                const unrankedCopies = Number.isFinite(unknownCount) ? Math.max(0, Math.floor(unknownCount)) : 0;
                const totalCount = Object.values(normalized).reduce((sum, value) => sum + value, 0) + unrankedCopies;
                const ownable = isRecordOwnable(path);
                const previous = get().state.inventory;
                const countKey = ownable ? `mods:${path}` : getLegacyUpgradeCountKey(previous, path);
                if (!ownable && totalCount > 0 && !canReduceSavedRanks(previous, path, countKey, "mod", normalized, unrankedCopies, totalCount)) return;
                set((s) => {
                    if (!ownable && totalCount === 0) {
                        clearNonOwnableInventory(s.state, path);
                        return;
                    }
                    const inventory = s.state.inventory;
                    inventory.counts ??= {};
                    inventory.modRanks ??= {};
                    inventory.modRankCounts ??= {};
                    inventory.modUnknownRankCounts ??= {};
                    inventory.modRankCounts[path] = normalized;
                    if (unrankedCopies > 0) inventory.modUnknownRankCounts[path] = unrankedCopies;
                    else delete inventory.modUnknownRankCounts[path];
                    inventory.counts[countKey] = totalCount;
                    markQuantitySource(inventory, countKey, "manual");
                    const highestRank = Math.max(-1, ...Object.keys(normalized).map(Number));
                    if (highestRank >= 0 || ownable) inventory.modRanks[path] = Math.max(0, highestRank);
                    else delete inventory.modRanks[path];
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setArcaneRankCount: (path, rank, count) => {
                if (!Number.isSafeInteger(count) || count < 0) return;
                const safeRank = Math.max(0, Number.isFinite(rank) ? Math.floor(rank) : 0);
                get().setArcaneRankInventory(path, count > 0 ? { [String(safeRank)]: count } : {});
            },

            setArcaneRankInventory: (path, rankCounts, unknownCount = 0) => {
                const normalized = normalizeRankCounts(rankCounts);
                const unrankedCopies = Number.isFinite(unknownCount) ? Math.max(0, Math.floor(unknownCount)) : 0;
                const totalCount = Object.values(normalized).reduce((sum, value) => sum + value, 0) + unrankedCopies;
                const ownable = isRecordOwnable(path);
                const previous = get().state.inventory;
                const countKey = ownable ? `mods:${path}` : getLegacyUpgradeCountKey(previous, path);
                if (!ownable && totalCount > 0 && !canReduceSavedRanks(previous, path, countKey, "arcane", normalized, unrankedCopies, totalCount)) return;
                set((s) => {
                    if (!ownable && totalCount === 0) {
                        clearNonOwnableInventory(s.state, path);
                        return;
                    }
                    const inventory = s.state.inventory;
                    inventory.counts ??= {};
                    inventory.arcaneRanks ??= {};
                    inventory.arcaneRankCounts ??= {};
                    inventory.arcaneUnknownRankCounts ??= {};
                    inventory.arcaneRankCounts[path] = normalized;
                    if (unrankedCopies > 0) inventory.arcaneUnknownRankCounts[path] = unrankedCopies;
                    else delete inventory.arcaneUnknownRankCounts[path];
                    inventory.counts[countKey] = totalCount;
                    markQuantitySource(inventory, countKey, "manual");
                    const highestRank = Math.max(-1, ...Object.keys(normalized).map(Number));
                    inventory.arcaneRanks[path] = setHighestOwnedArcaneRank(highestRank >= 0 ? highestRank : null);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            upsertCustomRiven: (riven) => {
                set((s) => {
                    if (!Array.isArray(s.state.inventory.customRivens)) s.state.inventory.customRivens = [];
                    const idx = s.state.inventory.customRivens.findIndex((entry) => entry.id === riven.id);
                    if (idx >= 0) s.state.inventory.customRivens[idx] = riven;
                    else s.state.inventory.customRivens.push(riven);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            deleteCustomRiven: (id) => {
                set((s) => {
                    if (!Array.isArray(s.state.inventory.customRivens)) return;
                    s.state.inventory.customRivens = s.state.inventory.customRivens.filter((entry) => entry.id !== id);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setMastered: (key, val) => {
                if (val && !isRecordOwnable(key)) return;
                set((s) => {
                    if (!s.state.mastery) s.state.mastery = { xpByItem: {}, mastered: {}, overLevelMastered: {} };
                    if (!s.state.mastery.mastered) s.state.mastery.mastered = {};
                    if (val) {
                        s.state.mastery.mastered[key] = true;
                    } else {
                        delete s.state.mastery.mastered[key];
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setOverLevelMastered: (key, val) => {
                if (val && !isRecordOwnable(key)) return;
                set((s) => {
                    if (!s.state.mastery) s.state.mastery = { xpByItem: {}, mastered: {}, overLevelMastered: {} };
                    if (!s.state.mastery.overLevelMastered) s.state.mastery.overLevelMastered = {};
                    if (val) {
                        s.state.mastery.overLevelMastered[key] = true;
                    } else {
                        delete s.state.mastery.overLevelMastered[key];
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setCredits: (credits) => {
                set((s) => {
                    s.state.inventory.credits = Math.max(0, Number.isFinite(credits) ? Math.floor(credits) : 0);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setPlatinum: (platinum) => {
                set((s) => {
                    s.state.inventory.platinum = Math.max(0, Number.isFinite(platinum) ? Math.floor(platinum) : 0);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setMasteryRank: (masteryRank) => {
                set((s) => {
                    if (masteryRank === null) {
                        s.state.player.masteryRank = null;
                    } else {
                        const v = Number(masteryRank);
                        s.state.player.masteryRank = Number.isFinite(v) ? Math.max(0, Math.floor(v)) : null;
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setIntrinsicRank: (mode, key, rank) => {
                set((s) => {
                    if (!s.state.intrinsics) {
                        s.state.intrinsics = { railjack: {}, duviri: {} };
                    }
                    if (!s.state.intrinsics.railjack) s.state.intrinsics.railjack = {};
                    if (!s.state.intrinsics.duviri) s.state.intrinsics.duviri = {};

                    const target = mode === "proxima" ? s.state.intrinsics.railjack : s.state.intrinsics.duviri;
                    const normalizedRank = Math.max(0, Math.min(10, Number.isFinite(rank) ? Math.floor(rank) : 0));

                    if (normalizedRank === 0) delete target[key];
                    else target[key] = normalizedRank;

                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setAccountId: (accountId) => {
                const id = String(accountId ?? "").trim();
                let current: string;
                try { current = getAccountIdentity(get().state); } catch { return false; }
                if (current && current !== id.toLowerCase()) return false;
                set((s) => {
                    s.state.player.accountId = id;
                    s.state.meta.updatedAtIso = nowIso();
                });
                return true;
            },

            setPlatform: (platform) => {
                set((s) => {
                    s.state.player.platform = platform;
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            importProfileViewingDataJson: async (text, options) => {
                const epoch = getStorageScopeEpoch();
                try {
                    assertTextWithinImportLimit(text, "Profile JSON");
                    // Profile parsers and the catalog are loaded only on explicit import.
                    const { parseProfileImportText } = await import("../utils/profileImport");
                    if (epoch !== getStorageScopeEpoch() || options?.isCurrent?.() === false) {
                        return { ok: false, error: "Active profile or import changed. Review the data again." };
                    }
                    const parsed = parseProfileImportText(text);
                    set((s) => { applyParsedProfile(s.state, parsed, options?.expectedAccountId); });
                    return { ok: true };
                } catch (e: unknown) {
                    const msg = e instanceof Error ? e.message : "Invalid profileViewingData file.";
                    return { ok: false, error: msg };
                }
            },

            importProfileFromWarframeStatApi: async (json, options) => {
                const epoch = getStorageScopeEpoch();
                try {
                    // Profile parsers and the catalog are loaded only on explicit import.
                    const { parseWarframeStatApiProfile } = await import("../utils/profileImport");
                    if (epoch !== getStorageScopeEpoch() || options?.isCurrent?.() === false) {
                        return { ok: false, error: "Active profile or import changed. Review the data again." };
                    }
                    const parsed = parseWarframeStatApiProfile(json);
                    set((s) => { applyParsedProfile(s.state, parsed, options?.expectedAccountId); });
                    return { ok: true };
                } catch (e: unknown) {
                    const msg = e instanceof Error ? e.message : "warframestat.us API profile import failed.";
                    return { ok: false, error: msg };
                }
            },

            upsertDailyTask: (dateYmd, label, syndicate, details) => {
                set((s) => {
                    const normalized = label.trim().toLowerCase();
                    const existing = s.state.dailyTasks.find(
                        (t) => t.dateYmd === dateYmd && t.label.trim().toLowerCase() === normalized
                    );

                    if (existing) {
                        existing.syndicate = syndicate;
                        existing.details = details;
                    } else {
                        s.state.dailyTasks.push({
                            id: uid("task"),
                            dateYmd,
                            label,
                            syndicate,
                            details,
                            isDone: false,
                        });
                    }

                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            toggleDailyTask: (taskId) => {
                set((s) => {
                    const t = s.state.dailyTasks.find((x) => x.id === taskId);
                    if (t) {
                        t.isDone = !t.isDone;
                        s.state.meta.updatedAtIso = nowIso();
                    }
                });
            },

            deleteDailyTask: (taskId) => {
                set((s) => {
                    s.state.dailyTasks = s.state.dailyTasks.filter((t) => t.id !== taskId);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            syncResetChecklistResets: () => {
                set((s) => {
                    const changed = syncResetChecklistState(s.state, new Date());
                    if (changed) {
                        s.state.meta.updatedAtIso = nowIso();
                    }
                });
            },

            toggleResetChecklistTask: (taskId, bucket) => {
                const id = String(taskId ?? "").trim();
                if (!id) return;

                set((s) => {
                    syncResetChecklistState(s.state, new Date());

                    const arr = getResetTaskArray(s.state, bucket);
                    const idx = arr.indexOf(id);

                    if (idx >= 0) {
                        arr.splice(idx, 1);
                    } else {
                        arr.push(id);
                    }

                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            clearResetChecklistTasks: (bucket) => {
                set((s) => {
                    syncResetChecklistState(s.state, new Date());

                    if (bucket === "primary_daily") {
                        s.state.resetChecklist.completedPrimaryDailyTaskIds = [];
                    } else if (bucket === "secondary_daily") {
                        s.state.resetChecklist.completedSecondaryDailyTaskIds = [];
                    } else if (bucket === "weekly_monday") {
                        s.state.resetChecklist.completedWeeklyMondayTaskIds = [];
                    } else {
                        s.state.resetChecklist.completedWeeklyFridayTaskIds = [];
                    }

                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            isResetChecklistTaskCompleted: (taskId, bucket) => {
                const state = get().state;
                ensureResetChecklistState(state);

                const now = new Date();

                const activeKey =
                    bucket === "primary_daily"
                        ? getCurrentPrimaryDailyResetKey(now)
                        : bucket === "secondary_daily"
                            ? getCurrentSecondaryDailyResetKey(now)
                            : bucket === "weekly_monday"
                                ? getCurrentWeeklyMondayResetKey(now)
                                : getCurrentWeeklyFridayResetKey(now);

                const matchesWindow =
                    bucket === "primary_daily"
                        ? state.resetChecklist.primaryDailyResetKey === activeKey
                        : bucket === "secondary_daily"
                            ? state.resetChecklist.secondaryDailyResetKey === activeKey
                            : bucket === "weekly_monday"
                                ? state.resetChecklist.weeklyMondayResetKey === activeKey
                                : state.resetChecklist.weeklyFridayResetKey === activeKey;

                if (!matchesWindow) return false;

                return getResetTaskArray(state, bucket).includes(String(taskId));
            },

            setResetChecklistTimeMode: (mode) => {
                set((s) => {
                    ensureResetChecklistState(s.state);
                    s.state.resetChecklist.timeMode = mode === "local" ? "local" : "utc";
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            upsertSyndicate: (patch) => {
                const p = normalizeSyndicatePatch(patch);
                if (!p.id) return;
                if (p.rank !== undefined && !validSyndicateRank(p.id, p.rank)) return;

                set((s) => {
                    if (!Array.isArray(s.state.syndicates)) {
                        s.state.syndicates = [];
                    }

                    upsertSyndicateIntoList(s.state.syndicates, p);

                    if (typeof p.pledged === "boolean" && isPrimaryFactionId(String(p.id))) {
                        const list = s.state.syndicates;

                        if (p.pledged === true) {
                            const currentCount = countPrimaryPledges(list);
                            const already = list.find((x) => x.id === p.id)?.pledged === true;
                            if (!already && currentCount >= 3) {
                                return;
                            }
                        }
                    }

                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            togglePrimaryPledge: (syndicateId) => {
                const id = String(syndicateId ?? "").trim();
                if (!id || !isPrimaryFactionId(id)) return;

                set((s) => {
                    if (!Array.isArray(s.state.syndicates)) s.state.syndicates = [];

                    const primary: Array<{ id: string; name: string }> = [
                        { id: SY.STEEL_MERIDIAN, name: "Steel Meridian" },
                        { id: SY.ARBITERS_OF_HEXIS, name: "Arbiters of Hexis" },
                        { id: SY.CEPHALON_SUDA, name: "Cephalon Suda" },
                        { id: SY.THE_PERRIN_SEQUENCE, name: "The Perrin Sequence" },
                        { id: SY.RED_VEIL, name: "Red Veil" },
                        { id: SY.NEW_LOKA, name: "New Loka" }
                    ];

                    for (const p of primary) {
                        upsertSyndicateIntoList(s.state.syndicates, { id: p.id, name: p.name });
                    }

                    const list = s.state.syndicates;
                    const target = list.find((x) => x.id === id);
                    if (!target) return;

                    const next = !target.pledged;

                    if (next === true) {
                        const current = countPrimaryPledges(list);
                        if (current >= 3) {
                            return;
                        }
                    }

                    target.pledged = next;
                    if (next) target.initiated = true;
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            clearPrimaryPledges: () => {
                set((s) => {
                    if (!Array.isArray(s.state.syndicates)) return;
                    for (const syn of s.state.syndicates) {
                        if (!syn || typeof syn.id !== "string") continue;
                        if (!isPrimaryFactionId(syn.id)) continue;
                        syn.pledged = false;
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            exportProgressPackJson: () => {
                const payload = get().state;
                return JSON.stringify(payload, null, 2);
            },

            importProgressPackJson: (json) => {
                try {
                    if (
                        typeof json !== "string" ||
                        json.length > MAX_PACK_IMPORT_BYTES ||
                        (json.length > Math.floor(MAX_PACK_IMPORT_BYTES / 3) &&
                            packEncoder.encode(json).byteLength > MAX_PACK_IMPORT_BYTES)
                    ) {
                        return { ok: false, error: "Progress Pack exceeds the 25 MiB size limit." };
                    }
                    const parsed = JSON.parse(json);
                    const ok = ProgressPackSchemaV2.safeParse(parsed);
                    if (!ok.success) {
                        return { ok: false, error: "Invalid Progress Pack (schema v2 required)." };
                    }

                    const merged = mergeProgressPackIntoState(get().state, ok.data);
                    const normalized = migrateToUserStateV2(merged);
                    if (!normalized) {
                        return { ok: false, error: "Invalid Progress Pack." };
                    }

                    set((s) => {
                        s.state = normalized;
                        ensureGoalsArray(s.state);
                        ensureUiExpansion(s.state);
                        ensureResetChecklistState(s.state);
                    });

                    return { ok: true };
                } catch (error) {
                    return { ok: false, error: error instanceof Error ? error.message : "Invalid Progress Pack." };
                }
            },

            restoreProgressPackJson: (json) => {
                try {
                    if (
                        typeof json !== "string" ||
                        json.length > MAX_PACK_IMPORT_BYTES ||
                        (json.length > Math.floor(MAX_PACK_IMPORT_BYTES / 3) &&
                            packEncoder.encode(json).byteLength > MAX_PACK_IMPORT_BYTES)
                    ) {
                        return { ok: false, error: "Progress Pack exceeds the 25 MiB size limit." };
                    }
                    const parsed = JSON.parse(json);
                    const ok = ProgressPackSchemaV2.safeParse(parsed);
                    if (!ok.success) {
                        return { ok: false, error: "Invalid Progress Pack (schema v2 required)." };
                    }

                    const restored = replaceProgressPackState(ok.data);
                    const normalized = migrateToUserStateV2(restored);
                    if (!normalized) {
                        return { ok: false, error: "Invalid Progress Pack." };
                    }

                    set((s) => {
                        s.state = normalized;
                        ensureGoalsArray(s.state);
                        ensureUiExpansion(s.state);
                        ensureResetChecklistState(s.state);
                    });

                    return { ok: true };
                } catch (error) {
                    return { ok: false, error: error instanceof Error ? error.message : "Invalid Progress Pack." };
                }
            },

            applyAlecaFrameInventory: (inventory, progress, account) => {
                try {
                    const incoming = { accountObservations: { accountId: account?.accountId } };
                    assertAccountMerge(get().state, incoming);
                    if (account?.progression) {
                        assertAccountMerge(incoming, { accountObservations: account.progression.accountObservations });
                        assertAccountMerge(get().state, { accountObservations: account.progression.accountObservations });
                    }
                } catch (error) { return { ok: false, error: error instanceof Error ? error.message : "Conflicting account identity." }; }

                const previousState = get().state;
                const previous = previousState.inventory;
                const previousProgress = get().state.alecaFrameProgress;
                try {
                    const updatedAtIso = nowIso();
                    const validated = ProgressPackSchemaV2.safeParse({
                        meta: {
                            schemaVersion: 2,
                            createdAtIso: get().state.meta.createdAtIso,
                            updatedAtIso,
                        },
                        inventory,
                        ...(progress ? { alecaFrameProgress: progress } : {}),
                    });
                    if (!validated.success || !validated.data.inventory) {
                        return { ok: false, error: "The reviewed inventory failed validation; no changes were applied." };
                    }
                    const nextInventory = validated.data.inventory as Inventory;
                    if (nextInventory.foundryCounts === undefined && previous.foundryCounts !== undefined) {
                        nextInventory.foundryCounts = previous.foundryCounts;
                    }
                    // Direct callers may supply a reviewed inventory without provenance. Preserve
                    // existing sources for unchanged rows and mark changed rows as reviewed.
                    nextInventory.quantitySources = { ...(nextInventory.quantitySources ?? {}) };
                    for (const [key, count] of Object.entries(nextInventory.counts)) {
                        const path = key.startsWith("mods:") ? key.slice(5) : undefined;
                        const ranksChanged = path !== undefined && ["modRankCounts", "arcaneRankCounts", "modUnknownRankCounts", "arcaneUnknownRankCounts", "modRanks", "arcaneRanks"].some(field => {
                            const fieldName = field as "modRankCounts" | "arcaneRankCounts" | "modUnknownRankCounts" | "arcaneUnknownRankCounts" | "modRanks" | "arcaneRanks";
                            return JSON.stringify(previous[fieldName]?.[path]) !== JSON.stringify(nextInventory[fieldName]?.[path]);
                        });
                        if (previous.counts[key] !== count || ranksChanged) nextInventory.quantitySources[key] = "alecaframe";
                        else if (!nextInventory.quantitySources[key]) {
                            const priorSource = previous.quantitySources?.[key];
                            if (previous.counts[key] === count && priorSource) nextInventory.quantitySources[key] = priorSource;
                        }
                    }
                    const importedProgress = validated.data.alecaFrameProgress as AlecaFrameProgressSnapshot | undefined;
                    const savedProgressHasRecords = (previousProgress?.weeklyGuildVaultBonusInfo.length ?? 0) > 0;
                    const importedProgressHasRecords = (importedProgress?.weeklyGuildVaultBonusInfo.length ?? 0) > 0;
                    const nextProgress = savedProgressHasRecords && !importedProgressHasRecords
                        ? previousProgress
                        : importedProgress ?? previousProgress;
                    set((s) => {
                        s.state.inventory = nextInventory;
                        if (nextProgress) s.state.alecaFrameProgress = nextProgress;
                        if (account?.progression) applyParsedProfile(s.state, account.progression);
                        if (account?.accountId && !s.state.player.accountId) s.state.player.accountId = account.accountId;

                        for (const id of account?.completedQuestIds ?? []) s.state.prereqs.completed[id] = true;
                        s.state.meta.updatedAtIso = updatedAtIso;
                    });
                    return { ok: true };
                } catch {
                    if (get().state !== previousState) {
                        try { set(() => ({ state: previousState })); } catch { /* Storage may be unavailable. */ }
                    }
                    return { ok: false, error: "Import failed. Your previous progress was preserved in memory." };
                }
            },

            resetToDefaults: () => {
                invalidateProfileSession();
                set(() => ({ state: makeDefaultState() }));
            },

            resetAllLocalData: () => {
                invalidateProfileSession();
                try {
                    scopedStorage.removeItem(PERSIST_KEY);
                    removeScopedBackupKeys();
                } catch {
                    // ignore storage errors
                }
                resetFarmingPlannerPreferences();
                set(() => ({ state: makeDefaultState() }));
            },

            getTodayTasks: () => {
                const today = toYMD(new Date());
                return get().state.dailyTasks.filter((t) => t.dateYmd === today);
            },

            addGoalCatalog: (catalogId, qty, goalType = "item") => {
                const cid = String(catalogId ?? "").trim();
                if (!cid || !isRecordGoalEligible(cid)) return;

                const q = Number.isFinite(Number(qty)) ? Math.max(1, Math.floor(Number(qty))) : 1;

                set((s) => {
                    ensureGoalsArray(s.state);
                    ensureUiExpansion(s.state);
                    ensureResetChecklistState(s.state);

                    const existing = s.state.goals.find((g) => g.type === goalType && g.catalogId === cid);
                    if (existing) {
                        existing.qty = Math.max(1, existing.qty + q);
                        existing.isActive = true;
                        existing.updatedAtIso = nowIso();
                    } else {
                        const iso = nowIso();
                        const hasExplicitPriority = s.state.goals.some((g) => g && typeof g.priority === "number");
                        const orderedExisting = normalizeGoalPrioritiesIfNeeded(s.state.goals);
                        const goal: UserGoalV1 = {
                            id: uid("goal"),
                            type: goalType,
                            catalogId: cid,
                            qty: q,
                            isActive: true,
                            createdAtIso: iso,
                            updatedAtIso: iso
                        };
                        if (hasExplicitPriority) {
                            const nextGoals = [...orderedExisting, goal];
                            s.state.goals = nextGoals.map((entry, idx) => ({
                                ...entry,
                                priority: nextGoals.length - idx,
                            }));
                        } else {
                            s.state.goals.push(goal);
                        }
                        s.state.meta.updatedAtIso = iso;
                        return;
                    }
                    s.state.goals = normalizeGoalPrioritiesIfNeeded(s.state.goals);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            addBulkCatalogGoals: (entries) => {
                const priorSnapshot: UserGoalV1[] = (get().state.goals ?? []).map((g) => ({
                    ...g,
                    completedComponents: g.completedComponents ? { ...g.completedComponents } : undefined,
                }));
                const validEntries: { cid: string; qty: number; goalType: UserGoalV1["type"] }[] = [];
                for (const entry of entries) {
                    const cid = String(entry.catalogId ?? "").trim();
                    if (!cid || !isRecordGoalEligible(cid)) continue;
                    validEntries.push({
                        cid,
                        qty: Number.isFinite(Number(entry.qty)) ? Math.max(1, Math.floor(Number(entry.qty))) : 1,
                        goalType: entry.goalType ?? "item",
                    });
                }
                if (validEntries.length === 0) return priorSnapshot;

                set((s) => {
                    ensureGoalsArray(s.state);
                    ensureUiExpansion(s.state);
                    ensureResetChecklistState(s.state);
                    const iso = nowIso();
                    const hasExplicitPriority = s.state.goals.some((g) => g && typeof g.priority === "number");
                    let workingGoals = normalizeGoalPrioritiesIfNeeded(s.state.goals);

                    for (const item of validEntries) {
                        const existing = workingGoals.find((g) => g.type === item.goalType && g.catalogId === item.cid);
                        if (existing) {
                            if (existing.isActive === false) {
                                existing.isActive = true;
                            } else {
                                existing.qty = Math.max(1, existing.qty + item.qty);
                            }
                            existing.updatedAtIso = iso;
                        } else {
                            workingGoals = [
                                ...workingGoals,
                                {
                                    id: uid("goal"),
                                    type: item.goalType,
                                    catalogId: item.cid,
                                    qty: item.qty,
                                    isActive: true,
                                    createdAtIso: iso,
                                    updatedAtIso: iso,
                                },
                            ];
                        }
                    }

                    s.state.goals = hasExplicitPriority
                        ? workingGoals.map((entry, idx) => ({
                              ...entry,
                              priority: workingGoals.length - idx,
                          }))
                        : normalizeGoalPrioritiesIfNeeded(workingGoals);
                    s.state.meta.updatedAtIso = iso;
                });

                return priorSnapshot;
            },

            restoreGoalsSnapshot: (snapshot) => {
                set((s) => {
                    ensureGoalsArray(s.state);
                    ensureUiExpansion(s.state);
                    ensureResetChecklistState(s.state);
                    s.state.goals = snapshot.map((g) => ({
                        ...g,
                        completedComponents: g.completedComponents ? { ...g.completedComponents } : undefined,
                    }));
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            addGoalItem: (catalogId, qty) => {
                get().addGoalCatalog(catalogId, qty, "item");
            },

            removeGoal: (goalId) => {
                set((s) => {
                    ensureGoalsArray(s.state);
                    ensureUiExpansion(s.state);
                    ensureResetChecklistState(s.state);
                    s.state.goals = normalizeGoalPrioritiesIfNeeded(
                        s.state.goals.filter((g) => g.id !== goalId),
                    );
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            restoreRemovedGoal: (goal, index) => {
                set((s) => {
                    ensureGoalsArray(s.state);
                    ensureUiExpansion(s.state);
                    ensureResetChecklistState(s.state);
                    if (s.state.goals.some((g) => g && g.id === goal.id)) return;
                    const insertAt = Math.min(Math.max(0, Math.floor(index)), s.state.goals.length);
                    s.state.goals.splice(insertAt, 0, goal);
                    if (s.state.goals.some((g) => g && typeof g.priority === "number")) {
                        s.state.goals = s.state.goals.map((entry, idx) => ({
                            ...entry,
                            priority: s.state.goals.length - idx,
                        }));
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            reorderGoalPriority: (goalId, targetGoalId) => {
                set((s) => {
                    ensureGoalsArray(s.state);
                    ensureUiExpansion(s.state);
                    ensureResetChecklistState(s.state);
                    const ordered = s.state.goals
                        .map((g, orderIndex) => ({
                            goal: g,
                            orderIndex,
                            explicitPriority: typeof g.priority === "number" ? g.priority : 0,
                        }))
                        .sort((a, b) => (b.explicitPriority - a.explicitPriority) || (a.orderIndex - b.orderIndex))
                        .map((entry) => entry.goal);
                    const fromIdx = ordered.findIndex((g) => g && String(g.id) === goalId);
                    const toIdx = ordered.findIndex((g) => g && String(g.id) === targetGoalId);
                    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
                    const iso = nowIso();
                    const [moved] = ordered.splice(fromIdx, 1);
                    if (!moved) return;
                    ordered.splice(toIdx, 0, { ...moved, updatedAtIso: iso });
                    s.state.goals = ordered.map((g, idx) => ({
                        ...g,
                        priority: ordered.length - idx,
                    }));
                    s.state.meta.updatedAtIso = iso;
                });
            },

            setGoalQty: (goalId, qty) => {
                const q = Number.isFinite(Number(qty)) ? Math.max(1, Math.floor(Number(qty))) : 1;
                set((s) => {
                    const g = s.state.goals.find((x) => x.id === goalId);
                    if (!g || (q > g.qty && !isRecordGoalEligible(g.catalogId))) return;
                    ensureUiExpansion(s.state);
                    ensureResetChecklistState(s.state);
                    g.qty = q;
                    g.updatedAtIso = nowIso();
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setGoalNote: (goalId, note) => {
                set((s) => {
                    ensureGoalsArray(s.state);
                    ensureUiExpansion(s.state);
                    ensureResetChecklistState(s.state);
                    const g = s.state.goals.find((x) => x.id === goalId);
                    if (!g) return;
                    g.note = String(note ?? "");
                    g.updatedAtIso = nowIso();
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            toggleGoalActive: (goalId) => {
                set((s) => {
                    const g = s.state.goals.find((x) => x.id === goalId);
                    if (!g || (g.isActive === false && !isRecordGoalEligible(g.catalogId))) return;
                    ensureUiExpansion(s.state);
                    ensureResetChecklistState(s.state);
                    g.isActive = g.isActive === false;
                    g.updatedAtIso = nowIso();
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setGoalComponentCompleted: (goalId, componentKey, done) => {
                set((s) => {
                    ensureGoalsArray(s.state);
                    const g = s.state.goals.find((x) => x.id === goalId);
                    if (!g) return;
                    if (!g.completedComponents || typeof g.completedComponents !== "object") {
                        g.completedComponents = {};
                    }
                    g.completedComponents[componentKey] = done;
                    g.updatedAtIso = nowIso();
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            clearAllGoals: () => {
                set((s) => {
                    s.state.goals = [];
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            toggleExpandedGoalNode: (nodeId) => {
                set((s) => {
                    ensureUiExpansion(s.state);
                    const k = String(nodeId);
                    const cur = Boolean(s.state.ui.expandedGoalNodes?.[k]);
                    s.state.ui.expandedGoalNodes[k] = !cur;
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setExpandedGoalNode: (nodeId, expanded) => {
                set((s) => {
                    ensureUiExpansion(s.state);
                    s.state.ui.expandedGoalNodes[String(nodeId)] = Boolean(expanded);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            isExpandedGoalNode: (nodeId) => {
                const m = get().state.ui.expandedGoalNodes ?? {};
                return Boolean(m[String(nodeId)]);
            },

            setNodeCompleted: (starChartNodeId, completed) => {
                set((s) => {
                    if (!s.state.missions) {
                        s.state.missions = { completesByTag: {} };
                    }
                    if (!s.state.missions.nodeCompleted) {
                        s.state.missions.nodeCompleted = {};
                    }
                    if (completed) {
                        s.state.missions.nodeCompleted[starChartNodeId] = true;
                    } else {
                        delete s.state.missions.nodeCompleted[starChartNodeId];
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setBulkNodesCompleted: (starChartNodeIds, completed) => {
                set((s) => {
                    if (!s.state.missions) {
                        s.state.missions = { completesByTag: {} };
                    }
                    if (!s.state.missions.nodeCompleted) {
                        s.state.missions.nodeCompleted = {};
                    }
                    for (const id of starChartNodeIds) {
                        if (completed) {
                            s.state.missions.nodeCompleted[id] = true;
                        } else {
                            delete s.state.missions.nodeCompleted[id];
                        }
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            isNodeCompleted: (starChartNodeId) => {
                const nc = get().state.missions?.nodeCompleted;
                return Boolean(nc?.[starChartNodeId]);
            },

            setSteelPathNodeCompleted: (starChartNodeId, completed) => {
                set((s) => {
                    if (!s.state.missions) {
                        s.state.missions = { completesByTag: {} };
                    }
                    if (!s.state.missions.steelPathNodeCompleted) {
                        s.state.missions.steelPathNodeCompleted = {};
                    }
                    if (completed) {
                        s.state.missions.steelPathNodeCompleted[starChartNodeId] = true;
                    } else {
                        delete s.state.missions.steelPathNodeCompleted[starChartNodeId];
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            setBulkSteelPathNodesCompleted: (starChartNodeIds, completed) => {
                set((s) => {
                    if (!s.state.missions) {
                        s.state.missions = { completesByTag: {} };
                    }
                    if (!s.state.missions.steelPathNodeCompleted) {
                        s.state.missions.steelPathNodeCompleted = {};
                    }
                    for (const id of starChartNodeIds) {
                        if (completed) {
                            s.state.missions.steelPathNodeCompleted[id] = true;
                        } else {
                            delete s.state.missions.steelPathNodeCompleted[id];
                        }
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            toggleInvasionDone: (id) => {
                set((s) => {
                    if (!s.state.worldState) {
                        s.state.worldState = { doneInvasions: [] };
                    }
                    const list = s.state.worldState.doneInvasions;
                    const idx = list.indexOf(id);
                    if (idx >= 0) {
                        list.splice(idx, 1);
                    } else {
                        list.push(id);
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            isInvasionDone: (id) => {
                return get().state.worldState?.doneInvasions.includes(id) ?? false;
            },

            toggleNightwaveChallengeDone: (id) => {
                set((s) => {
                    if (!s.state.worldState) {
                        s.state.worldState = { doneInvasions: [], doneNightwaveChallenges: [] };
                    }
                    if (!s.state.worldState.doneNightwaveChallenges) {
                        s.state.worldState.doneNightwaveChallenges = [];
                    }
                    const list = s.state.worldState.doneNightwaveChallenges;
                    const idx = list.indexOf(id);
                    if (idx >= 0) { list.splice(idx, 1); } else { list.push(id); }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            isNightwaveChallengeDone: (id) => {
                return get().state.worldState?.doneNightwaveChallenges?.includes(id) ?? false;
            },

            setNightwaveChallengesDone: (ids, done) => {
                set((s) => {
                    if (!s.state.worldState) {
                        s.state.worldState = { doneInvasions: [], doneNightwaveChallenges: [] };
                    }
                    if (!s.state.worldState.doneNightwaveChallenges) {
                        s.state.worldState.doneNightwaveChallenges = [];
                    }
                    const list = s.state.worldState.doneNightwaveChallenges;
                    if (done) {
                        for (const id of ids) {
                            if (!list.includes(id)) list.push(id);
                        }
                    } else {
                        s.state.worldState.doneNightwaveChallenges = list.filter((id) => !ids.includes(id));
                    }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            toggleEventDone: (id) => {
                set((s) => {
                    if (!s.state.worldState) {
                        s.state.worldState = { doneInvasions: [] };
                    }
                    if (!s.state.worldState.doneEvents) {
                        s.state.worldState.doneEvents = [];
                    }
                    const list = s.state.worldState.doneEvents;
                    const idx = list.indexOf(id);
                    if (idx >= 0) { list.splice(idx, 1); } else { list.push(id); }
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            isEventDone: (id) => {
                return get().state.worldState?.doneEvents?.includes(id) ?? false;
            },

            toggleEventInstanceDone: (key) => {
                set((s) => {
                    if (!s.state.worldState) s.state.worldState = { doneInvasions: [] };
                    if (!s.state.worldState.doneEventInstances) s.state.worldState.doneEventInstances = [];
                    const list = s.state.worldState.doneEventInstances;
                    const idx = list.indexOf(key);
                    if (idx >= 0) list.splice(idx, 1);
                    else list.push(key);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            isEventInstanceDone: (key) => {
                return get().state.worldState?.doneEventInstances?.includes(key) ?? false;
            },

            setWorldStateActivityInstanceDone: (key, done) => {
                if (!key) return;
                set((s) => {
                    if (!s.state.worldState) s.state.worldState = { doneInvasions: [] };
                    if (!s.state.worldState.doneWorldStateActivityInstances) {
                        s.state.worldState.doneWorldStateActivityInstances = [];
                    }
                    const list = s.state.worldState.doneWorldStateActivityInstances;
                    const index = list.indexOf(key);
                    if (done && index < 0) list.push(key);
                    else if (!done && index >= 0) list.splice(index, 1);
                    else return;
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            toggleWorldStateCategoryHidden: (cat) => {
                set((s) => {
                    const hidden = s.state.ui.hiddenWorldStateCategories ?? [];
                    const category = cat as WorldStateCategoryKey;
                    const idx = hidden.indexOf(category);
                    if (idx >= 0) {
                        hidden.splice(idx, 1);
                    } else {
                        hidden.push(category);
                    }
                    s.state.ui.hiddenWorldStateCategories = hidden;
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            isWorldStateCategoryHidden: (cat) => {
                return get().state.ui.hiddenWorldStateCategories?.includes(cat as WorldStateCategoryKey) ?? false;
            },

            getHiddenWorldStateCategories: () => {
                return get().state.ui.hiddenWorldStateCategories ?? [];
            },

            // ── Mod Builder ─────────────────────────────────────────────────
            saveModBuild: (build) => {
                set((s) => {
                    if (!s.state.modBuilder) s.state.modBuilder = { savedBuilds: [], ownedModNames: [] };
                    const idx = s.state.modBuilder.savedBuilds.findIndex(b => b.id === build.id);
                    if (idx >= 0) s.state.modBuilder.savedBuilds[idx] = build;
                    else s.state.modBuilder.savedBuilds.push(build);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            deleteModBuild: (id) => {
                set((s) => {
                    if (!s.state.modBuilder) return;
                    s.state.modBuilder.savedBuilds = s.state.modBuilder.savedBuilds.filter(b => b.id !== id);
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            getSavedBuilds: () => get().state.modBuilder?.savedBuilds ?? [],

            setOwnedModNames: (names) => {
                set((s) => {
                    if (!s.state.modBuilder) s.state.modBuilder = { savedBuilds: [], ownedModNames: [] };
                    s.state.modBuilder.ownedModNames = names;
                    s.state.meta.updatedAtIso = nowIso();
                });
            },

            getOwnedModNames: () => get().state.modBuilder?.ownedModNames ?? [],
        })),
        {
            name: PERSIST_KEY,
            storage: createJSONStorage(() => scopedStorage),
            version: PERSIST_VERSION,
            migrate: (persistedState: unknown) => {
                // Snapshot the pre-migration data so it can be recovered if the
                // migration produces bad output or a future schema change is buggy.
                const persistedRecord = persistedState && typeof persistedState === "object" && !Array.isArray(persistedState)
                    ? persistedState as Record<string, unknown>
                    : null;
                try {
                    localStorage.setItem(
                        scopedBackupKey(`${PERSIST_KEY}_premigration_backup`),
                        JSON.stringify({ ...(persistedRecord ?? {}), _backed_up_at: new Date().toISOString() })
                    );
                } catch { /* quota exceeded or private browsing — not fatal */ }

                const raw = persistedRecord && "state" in persistedRecord ? persistedRecord.state : persistedState;
                const migrated = migrateToUserStateV2(raw);
                if (!migrated) {
                    return { state: makeDefaultState() };
                }
                normalizeWorldStateProgress(migrated);
                ensureGoalsArray(migrated);
                ensureUiExpansion(migrated);
                ensureResetChecklistState(migrated);
                return { state: migrated };
            }
        }
    )
);

useTrackerStore.subscribe(({ state: next }, { state: previous }) => {
    if (next.player.accountId !== previous.player.accountId || next.player.platform !== previous.player.platform) {
        invalidateProfileSession();
    }
});
registerTrackerStore(useTrackerStore);
