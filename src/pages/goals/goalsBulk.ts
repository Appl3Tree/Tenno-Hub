import { isRecordGoalEligible } from "../../domain/catalog/acquisitionEligibility";
import { getOwnedCountForGoal } from "../../domain/goals/catalogGoals";
import type { UserGoalV1, UserStateV2 } from "../../domain/models/userState";
import { getStorageScopeEpoch } from "../../store/scopedStorageCore";
import { useTrackerStore } from "../../store/store";
import { nowIso } from "../../store/storeUtils";

export type GoalBulkScope = "selected" | "filtered" | "completed" | "inactive" | "all";
export type GoalBulkOperation = "remove" | "activate" | "deactivate" | "set-qty" | "move-top" | "move-bottom";

export interface GoalBulkRow {
    id: string;
    catalogId: string;
    name: string;
    qty: number;
    isActive: boolean;
    isDone: boolean;
    have: number;
    remaining: number;
}

export interface GoalsBulkSelection {
    /** All visible personal goals in current priority/default order. */
    allRows: readonly GoalBulkRow[];
    /** Goal IDs matching the active search/filter bar in displayed order. */
    filteredIds: readonly string[];
    /** Currently checked goal IDs. */
    selectedIds: ReadonlySet<string>;
    /** Inventory snapshot from which row completion (`isDone`) and completion filters were derived. */
    snapshotInventory?: UserStateV2["inventory"];
    /** True when `filteredIds` depends on inventory completion state (e.g. Done / In Progress filter). */
    inventoryDependentFilter?: boolean;
    scopeEpoch: number;
}

export interface GoalBulkChange {
    id: string;
    catalogId: string;
    name: string;
    beforeQty: number;
    beforeActive: boolean;
    isDone: boolean;
}

export interface GoalsBulkPreview {
    snapshotGoals: readonly UserGoalV1[];
    snapshotInventory: UserStateV2["inventory"] | null;
    inventoryDependentScope: boolean;
    allRowIds: string[];
    scopeEpoch: number;
    scope: GoalBulkScope;
    operation: GoalBulkOperation;
    nextQty: number | null;
    scopedIds: string[];
    scopedCount: number;
    changes: GoalBulkChange[];
    activeAffectedCount: number;
    completedAffectedCount: number;
    skippedIneligibleCount: number;
    remainingGoalCount: number;
}

export interface GoalsBulkUndo {
    count: number;
    summary: string;
    restore: () => boolean;
}

export const GOAL_BULK_SCOPE_LABELS: Record<GoalBulkScope, string> = {
    selected: "Selected goals",
    filtered: "All matching goals",
    completed: "Completed (Done) goals",
    inactive: "Inactive goals",
    all: "All visible goals",
};

export const GOAL_BULK_OPERATION_LABELS: Record<GoalBulkOperation, string> = {
    remove: "Remove goals",
    activate: "Set Active",
    deactivate: "Set Inactive",
    "set-qty": "Set target quantity",
    "move-top": "Move to top priority",
    "move-bottom": "Move to bottom priority",
};

function orderGoalsByPriority(goals: readonly UserGoalV1[]): UserGoalV1[] {
    return goals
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
}

function normalizeGoalPrioritiesIfNeeded(goals: readonly UserGoalV1[]): UserGoalV1[] {
    if (!goals.some((goal) => goal && typeof goal.priority === "number")) {
        return [...goals];
    }
    const ordered = orderGoalsByPriority(goals);
    return ordered.map((goal, idx) => ({
        ...goal,
        priority: ordered.length - idx,
    }));
}

function computePriorityReorder(
    snapshotGoals: readonly UserGoalV1[],
    targetIds: ReadonlySet<string>,
    position: "top" | "bottom",
): { nextOrder: UserGoalV1[]; movedIds: Set<string> } {
    const currentOrder = orderGoalsByPriority(snapshotGoals);
    const targeted: UserGoalV1[] = [];
    const rest: UserGoalV1[] = [];
    for (const goal of currentOrder) {
        if (targetIds.has(goal.id)) targeted.push(goal);
        else rest.push(goal);
    }
    const nextOrder = position === "top" ? [...targeted, ...rest] : [...rest, ...targeted];
    const movedIds = new Set<string>();
    for (let i = 0; i < currentOrder.length; i += 1) {
        if (currentOrder[i]?.id !== nextOrder[i]?.id) {
            const target = nextOrder[i];
            if (target && targetIds.has(target.id)) movedIds.add(target.id);
        }
    }
    return { nextOrder, movedIds };
}

function selectScopedRows(selection: GoalsBulkSelection, scope: GoalBulkScope): GoalBulkRow[] {
    const rowById = new Map<string, GoalBulkRow>();
    for (const row of selection.allRows) rowById.set(row.id, row);

    if (scope === "selected") {
        const rows: GoalBulkRow[] = [];
        for (const id of selection.filteredIds) {
            if (!selection.selectedIds.has(id)) continue;
            const row = rowById.get(id);
            if (row) rows.push(row);
        }
        // Include any selected visible rows even if filteredIds omitted them.
        if (rows.length < selection.selectedIds.size) {
            const seen = new Set(rows.map((r) => r.id));
            for (const row of selection.allRows) {
                if (selection.selectedIds.has(row.id) && !seen.has(row.id)) rows.push(row);
            }
        }
        return rows;
    }

    if (scope === "filtered") {
        const rows: GoalBulkRow[] = [];
        for (const id of selection.filteredIds) {
            const row = rowById.get(id);
            if (row) rows.push(row);
        }
        return rows;
    }

    if (scope === "completed") {
        return selection.allRows.filter((row) => row.isDone);
    }

    if (scope === "inactive") {
        return selection.allRows.filter((row) => !row.isActive);
    }

    return [...selection.allRows];
}

export function buildGoalsBulkPreview(
    selection: GoalsBulkSelection,
    snapshotGoals: readonly UserGoalV1[],
    scope: GoalBulkScope,
    operation: GoalBulkOperation,
    nextQty: number | null,
): GoalsBulkPreview {
    const goalsById = new Map<string, UserGoalV1>();
    for (const goal of snapshotGoals) {
        if (goal) goalsById.set(goal.id, goal);
    }

    const visibleRows = selection.allRows.filter((row) => goalsById.has(row.id));
    const allRowIds = visibleRows.map((row) => row.id);
    const scopedRows = selectScopedRows(selection, scope).filter((row) => goalsById.has(row.id));
    const scopedIds = scopedRows.map((row) => row.id);
    const visibleGoalCount = visibleRows.length;
    const inventoryDependentScope = scope === "completed" || (scope === "filtered" && Boolean(selection.inventoryDependentFilter));
    const changes: GoalBulkChange[] = [];
    let activeAffectedCount = 0;
    let completedAffectedCount = 0;
    let skippedIneligibleCount = 0;

    if (operation === "move-top" || operation === "move-bottom") {
        const targetIds = new Set(scopedRows.map((row) => row.id));
        const { movedIds } = computePriorityReorder(
            snapshotGoals,
            targetIds,
            operation === "move-top" ? "top" : "bottom",
        );
        if (movedIds.size > 0) {
            for (const row of scopedRows) {
                if (!movedIds.has(row.id)) continue;
                const goal = goalsById.get(row.id)!;
                const beforeActive = goal.isActive !== false;
                if (beforeActive) activeAffectedCount += 1;
                if (row.isDone) completedAffectedCount += 1;
                changes.push({
                    id: row.id,
                    catalogId: row.catalogId,
                    name: row.name,
                    beforeQty: goal.qty,
                    beforeActive,
                    isDone: row.isDone,
                });
            }
        }
    } else {
        for (const row of scopedRows) {
            const goal = goalsById.get(row.id)!;
            const beforeActive = goal.isActive !== false;
            const beforeQty = Math.max(1, Math.floor(Number(goal.qty) || 1));

            if (operation === "activate") {
                if (beforeActive) continue;
                if (!isRecordGoalEligible(goal.catalogId)) {
                    skippedIneligibleCount += 1;
                    continue;
                }
            } else if (operation === "deactivate") {
                if (!beforeActive) continue;
            } else if (operation === "set-qty") {
                if (nextQty === null || !Number.isSafeInteger(nextQty) || nextQty < 1 || beforeQty === nextQty) {
                    continue;
                }
                if (nextQty > beforeQty && !isRecordGoalEligible(goal.catalogId)) {
                    skippedIneligibleCount += 1;
                    continue;
                }
            }

            if (beforeActive) activeAffectedCount += 1;
            if (row.isDone) completedAffectedCount += 1;
            changes.push({
                id: row.id,
                catalogId: row.catalogId,
                name: row.name,
                beforeQty,
                beforeActive,
                isDone: row.isDone,
            });
        }
    }

    const remainingGoalCount = operation === "remove"
        ? Math.max(0, visibleGoalCount - changes.length)
        : visibleGoalCount;

    return {
        snapshotGoals,
        snapshotInventory: selection.snapshotInventory ?? null,
        inventoryDependentScope,
        allRowIds,
        scopeEpoch: selection.scopeEpoch,
        scope,
        operation,
        nextQty,
        scopedIds,
        scopedCount: scopedRows.length,
        changes,
        activeAffectedCount,
        completedAffectedCount,
        skippedIneligibleCount,
        remainingGoalCount,
    };
}

function formatGoalCount(count: number): string {
    return `${count.toLocaleString()} ${count === 1 ? "goal" : "goals"}`;
}

function describeAppliedBulkChange(preview: GoalsBulkPreview): string {
    const countText = formatGoalCount(preview.changes.length);
    switch (preview.operation) {
        case "remove":
            return `Removed ${countText}.`;
        case "activate":
            return `Activated ${countText}.`;
        case "deactivate":
            return `Set ${countText} inactive.`;
        case "set-qty":
            return `Updated target quantity to ${preview.nextQty?.toLocaleString()} on ${countText}.`;
        case "move-top":
            return `Moved ${countText} to top priority.`;
        case "move-bottom":
            return `Moved ${countText} to bottom priority.`;
    }
}

function hasLiveCompletedSetChanged(
    goals: readonly UserGoalV1[],
    inventory: UserStateV2["inventory"],
    allRowIds: readonly string[],
    reviewedScopedIds: readonly string[],
): boolean {
    const goalsById = new Map<string, UserGoalV1>();
    for (const goal of goals) {
        if (goal) goalsById.set(goal.id, goal);
    }
    const reviewed = new Set(reviewedScopedIds);
    let liveCompletedCount = 0;
    for (const id of allRowIds) {
        const goal = goalsById.get(id);
        if (!goal) continue;
        const qty = Math.max(1, Math.floor(Number(goal.qty) || 1));
        const isDoneNow = getOwnedCountForGoal(goal, inventory) >= qty;
        if (isDoneNow !== reviewed.has(id)) return true;
        if (isDoneNow) liveCompletedCount += 1;
    }
    return liveCompletedCount !== reviewed.size;
}

export function applyGoalsBulkPreview(preview: GoalsBulkPreview): GoalsBulkUndo | null {
    const {
        snapshotGoals,
        snapshotInventory,
        inventoryDependentScope,
        allRowIds,
        scopeEpoch,
        scope,
        operation,
        scopedIds,
        changes,
        nextQty,
    } = preview;
    const before = useTrackerStore.getState().state;
    if (
        changes.length === 0
        || getStorageScopeEpoch() !== scopeEpoch
        || before.goals !== snapshotGoals
    ) {
        return null;
    }
    if (inventoryDependentScope) {
        if (snapshotInventory !== null) {
            if (before.inventory !== snapshotInventory) return null;
        } else if (scope === "completed" && hasLiveCompletedSetChanged(before.goals, before.inventory, allRowIds, scopedIds)) {
            return null;
        }
    }

    const targetIds = new Set(changes.map((change) => change.id));
    const iso = nowIso();

    useTrackerStore.setState(({ state }) => {
        if (!Array.isArray(state.goals)) state.goals = [];

        if (operation === "remove") {
            state.goals = normalizeGoalPrioritiesIfNeeded(
                state.goals.filter((goal) => goal && !targetIds.has(goal.id)),
            );
        } else if (operation === "activate" || operation === "deactivate") {
            const nextActive = operation === "activate";
            for (const goal of state.goals) {
                if (!goal || !targetIds.has(goal.id)) continue;
                goal.isActive = nextActive;
                goal.updatedAtIso = iso;
            }
        } else if (operation === "set-qty" && nextQty !== null) {
            for (const goal of state.goals) {
                if (!goal || !targetIds.has(goal.id)) continue;
                goal.qty = nextQty;
                goal.updatedAtIso = iso;
            }
        } else if (operation === "move-top" || operation === "move-bottom") {
            const { nextOrder } = computePriorityReorder(
                state.goals,
                new Set(scopedIds),
                operation === "move-top" ? "top" : "bottom",
            );
            state.goals = nextOrder.map((goal, idx) => ({
                ...goal,
                priority: nextOrder.length - idx,
                ...(targetIds.has(goal.id) ? { updatedAtIso: iso } : {}),
            }));
        }

        state.meta.updatedAtIso = iso;
    });

    const after = useTrackerStore.getState().state.goals;
    const prior = before.goals;

    return {
        count: changes.length,
        summary: describeAppliedBulkChange(preview),
        restore: () => {
            if (
                getStorageScopeEpoch() !== scopeEpoch
                || useTrackerStore.getState().state.goals !== after
            ) {
                return false;
            }
            useTrackerStore.setState(({ state }) => {
                state.goals = prior;
                state.meta.updatedAtIso = nowIso();
            });
            return true;
        },
    };
}
