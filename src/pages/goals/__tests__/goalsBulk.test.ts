import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserGoalV1 } from "../../../domain/models/userState";
import { makeDefaultState } from "../../../store/progressPack";
import { getStorageScopeEpoch } from "../../../store/scopedStorageCore";
import { useTrackerStore } from "../../../store/store";
import {
    applyGoalsBulkPreview,
    buildGoalsBulkPreview,
    type GoalBulkRow,
    type GoalsBulkSelection,
} from "../goalsBulk";

const LAVOS = "items:/Lotus/Powersuits/Alchemist/Alchemist";
const NOVA = "items:/Lotus/Powersuits/AntiMatter/Anti";
const BRATON_PRIME = "items:/Lotus/Weapons/Tenno/Rifle/BratonPrime";
const LEX_PRIME = "items:/Lotus/Weapons/Tenno/Pistols/PrimeLex/PrimeLex";
const HIDDEN_GOAL_ID = "goal-hidden-spoiler";

const originalState = useTrackerStore.getState().state;

function makeGoal(partial: Partial<UserGoalV1> & Pick<UserGoalV1, "id" | "catalogId">): UserGoalV1 {
    return {
        type: "item",
        qty: 1,
        isActive: true,
        createdAtIso: "2026-12-01T00:00:00.000Z",
        updatedAtIso: "2026-12-01T00:00:00.000Z",
        ...partial,
    };
}

function makeSelection(
    rows: GoalBulkRow[],
    opts?: { filteredIds?: string[]; selectedIds?: string[]; inventoryDependentFilter?: boolean },
): GoalsBulkSelection {
    return {
        allRows: rows,
        filteredIds: opts?.filteredIds ?? rows.map((r) => r.id),
        selectedIds: new Set(opts?.selectedIds ?? []),
        snapshotInventory: useTrackerStore.getState().state.inventory,
        inventoryDependentFilter: opts?.inventoryDependentFilter,
        scopeEpoch: getStorageScopeEpoch(),
    };
}

const VISIBLE_ROWS: GoalBulkRow[] = [
    { id: "g1", catalogId: LAVOS, name: "Lavos", qty: 1, isActive: true, isDone: true, have: 1, remaining: 0 },
    { id: "g2", catalogId: NOVA, name: "Nova", qty: 2, isActive: true, isDone: false, have: 0, remaining: 2 },
    { id: "g3", catalogId: BRATON_PRIME, name: "Braton Prime", qty: 1, isActive: false, isDone: false, have: 0, remaining: 1 },
    { id: "g4", catalogId: LEX_PRIME, name: "Lex Prime", qty: 1, isActive: false, isDone: true, have: 1, remaining: 0 },
];

beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
    const seed = makeDefaultState();
    useTrackerStore.setState({
        state: {
            ...seed,
            inventory: {
                ...seed.inventory,
                counts: { [LAVOS]: 1, [LEX_PRIME]: 1 },
            },
            goals: [
                makeGoal({ id: "g1", catalogId: LAVOS, qty: 1, isActive: true, priority: 5 }),
                makeGoal({ id: "g2", catalogId: NOVA, qty: 2, isActive: true, priority: 4, note: "keep note" }),
                makeGoal({ id: "g3", catalogId: BRATON_PRIME, qty: 1, isActive: false, priority: 3 }),
                makeGoal({ id: "g4", catalogId: LEX_PRIME, qty: 1, isActive: false, priority: 2 }),
                // Simulated spoiler-hidden goal omitted from selection.allRows
                makeGoal({ id: HIDDEN_GOAL_ID, catalogId: "items:/Lotus/Powersuits/Hidden/SpoilerFrame", qty: 1, isActive: true, priority: 1 }),
            ],
        },
    });
});

afterEach(() => {
    useTrackerStore.setState({ state: originalState });
    vi.unstubAllGlobals();
});

describe("goalsBulk preview, apply, and exact undo", () => {
    it("bulk removes selected goals, normalizes priorities, preserves hidden goals, and restores exact snapshot on undo", () => {
        const beforeGoals = useTrackerStore.getState().state.goals;
        const preview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g1", "g3"] }),
            beforeGoals,
            "selected",
            "remove",
            null,
        );

        expect(preview.scopedCount).toBe(2);
        expect(preview.changes.map((c) => c.id)).toEqual(["g1", "g3"]);
        expect(preview.activeAffectedCount).toBe(1);
        expect(preview.completedAffectedCount).toBe(1);
        // Remaining count reflects visible personal goals only (excludes spoiler-hidden goal).
        expect(preview.remainingGoalCount).toBe(2);

        const undo = applyGoalsBulkPreview(preview);
        expect(undo).not.toBeNull();
        expect(undo?.summary).toBe("Removed 2 goals.");

        const afterGoals = useTrackerStore.getState().state.goals;
        expect(afterGoals.map((g) => [g.id, g.priority])).toEqual([
            ["g2", 3],
            ["g4", 2],
            [HIDDEN_GOAL_ID, 1],
        ]);

        expect(undo?.restore()).toBe(true);
        expect(useTrackerStore.getState().state.goals).toStrictEqual(beforeGoals);
    });

    it("supports completed and inactive scopes without touching hidden goals", () => {
        const beforeGoals = useTrackerStore.getState().state.goals;

        const completedPreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS),
            beforeGoals,
            "completed",
            "remove",
            null,
        );
        expect(completedPreview.changes.map((c) => c.id)).toEqual(["g1", "g4"]);

        const inactiveActivatePreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS),
            beforeGoals,
            "inactive",
            "activate",
            null,
        );
        expect(inactiveActivatePreview.changes.map((c) => c.id)).toEqual(["g3", "g4"]);

        const undo = applyGoalsBulkPreview(inactiveActivatePreview);
        expect(undo?.summary).toBe("Activated 2 goals.");
        const afterGoals = useTrackerStore.getState().state.goals;
        expect(afterGoals.find((g) => g.id === "g3")?.isActive).toBe(true);
        expect(afterGoals.find((g) => g.id === "g4")?.isActive).toBe(true);
        expect(afterGoals.find((g) => g.id === HIDDEN_GOAL_ID)?.isActive).toBe(true);

        expect(undo?.restore()).toBe(true);
        expect(useTrackerStore.getState().state.goals.find((g) => g.id === "g3")?.isActive).toBe(false);
    });

    it("bulk deactivates only currently active goals and sets target quantity with validation", () => {
        const beforeGoals = useTrackerStore.getState().state.goals;

        const deactivatePreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g1", "g3"] }),
            beforeGoals,
            "selected",
            "deactivate",
            null,
        );
        // g3 is already inactive, so only g1 changes.
        expect(deactivatePreview.changes.map((c) => c.id)).toEqual(["g1"]);

        // Invalid quantity (0 or null) produces 0 changes.
        expect(buildGoalsBulkPreview(makeSelection(VISIBLE_ROWS), beforeGoals, "all", "set-qty", 0).changes).toHaveLength(0);
        expect(buildGoalsBulkPreview(makeSelection(VISIBLE_ROWS), beforeGoals, "all", "set-qty", null).changes).toHaveLength(0);

        const qtyPreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { filteredIds: ["g1", "g2"] }),
            beforeGoals,
            "filtered",
            "set-qty",
            2,
        );
        // g2 already has qty 2, so only g1 changes.
        expect(qtyPreview.changes.map((c) => c.id)).toEqual(["g1"]);

        const undo = applyGoalsBulkPreview(qtyPreview);
        expect(useTrackerStore.getState().state.goals.find((g) => g.id === "g1")?.qty).toBe(2);
        expect(useTrackerStore.getState().state.goals.find((g) => g.id === "g2")?.note).toBe("keep note");
        expect(undo?.restore()).toBe(true);
        expect(useTrackerStore.getState().state.goals.find((g) => g.id === "g1")?.qty).toBe(1);
    });

    it("moves selected goals to top or bottom priority while preserving relative order and skipping no-op reorders", () => {
        const beforeGoals = useTrackerStore.getState().state.goals;

        // Already at top: g1 & g2 are already indices 0 and 1 -> no-op.
        const noopTop = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g1", "g2"] }),
            beforeGoals,
            "selected",
            "move-top",
            null,
        );
        expect(noopTop.changes).toHaveLength(0);

        const moveTopPreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g3", "g4"] }),
            beforeGoals,
            "selected",
            "move-top",
            null,
        );
        expect(moveTopPreview.changes.map((c) => c.id)).toEqual(["g3", "g4"]);
        const undoTop = applyGoalsBulkPreview(moveTopPreview);
        expect(useTrackerStore.getState().state.goals.map((g) => [g.id, g.priority])).toEqual([
            ["g3", 5],
            ["g4", 4],
            ["g1", 3],
            ["g2", 2],
            [HIDDEN_GOAL_ID, 1],
        ]);
        expect(undoTop?.restore()).toBe(true);

        const moveBottomPreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g1"] }),
            useTrackerStore.getState().state.goals,
            "selected",
            "move-bottom",
            null,
        );
        expect(moveBottomPreview.changes.map((c) => c.id)).toEqual(["g1"]);
        applyGoalsBulkPreview(moveBottomPreview);
        expect(useTrackerStore.getState().state.goals.map((g) => g.id)).toEqual([
            "g2",
            "g3",
            "g4",
            HIDDEN_GOAL_ID,
            "g1",
        ]);
    });

    it("preserves relative order of non-contiguous selections including anchor endpoints on move-top and move-bottom", () => {
        // Use a clean 4-goal list [g1, g2, g3, g4] so g1 is already at index 0 and g4 is already at index 3.
        const fourGoals = useTrackerStore.getState().state.goals.filter((g) => g.id !== HIDDEN_GOAL_ID);
        useTrackerStore.setState(({ state }) => {
            state.goals = fourGoals;
        });

        // Selecting {g1, g4} for move-top must yield [g1, g4, g2, g3] (not [g4, g1, g2, g3]).
        const topPreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g1", "g4"] }),
            useTrackerStore.getState().state.goals,
            "selected",
            "move-top",
            null,
        );
        expect(topPreview.changes.map((c) => c.id)).toEqual(["g4"]);
        const undoTop = applyGoalsBulkPreview(topPreview);
        expect(useTrackerStore.getState().state.goals.map((g) => [g.id, g.priority])).toEqual([
            ["g1", 4],
            ["g4", 3],
            ["g2", 2],
            ["g3", 1],
        ]);
        expect(undoTop?.restore()).toBe(true);

        // Selecting {g1, g4} for move-bottom must yield [g2, g3, g1, g4] (not [g2, g3, g4, g1]).
        const bottomPreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g1", "g4"] }),
            useTrackerStore.getState().state.goals,
            "selected",
            "move-bottom",
            null,
        );
        expect(bottomPreview.changes.map((c) => c.id)).toEqual(["g1"]);
        const undoBottom = applyGoalsBulkPreview(bottomPreview);
        expect(useTrackerStore.getState().state.goals.map((g) => [g.id, g.priority])).toEqual([
            ["g2", 4],
            ["g3", 3],
            ["g1", 2],
            ["g4", 1],
        ]);
        expect(undoBottom?.restore()).toBe(true);
    });

    it("rejects stale previews and refuses undo if goals were modified after bulk apply", () => {
        const beforeGoals = useTrackerStore.getState().state.goals;
        const stalePreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g1"] }),
            beforeGoals,
            "selected",
            "remove",
            null,
        );

        // Mutate goals before applying -> stale preview must return null.
        useTrackerStore.getState().setGoalQty("g2", 5);
        expect(applyGoalsBulkPreview(stalePreview)).toBeNull();

        // Fresh preview applies cleanly, then a later mutation blocks undo.
        const freshPreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g1"] }),
            useTrackerStore.getState().state.goals,
            "selected",
            "remove",
            null,
        );
        const undo = applyGoalsBulkPreview(freshPreview);
        expect(undo).not.toBeNull();
        useTrackerStore.getState().setGoalQty("g2", 6);
        expect(undo?.restore()).toBe(false);
    });

    it("rejects Remove completed and Done-filtered previews after an inventory-only update changes goal completion", () => {
        const beforeGoals = useTrackerStore.getState().state.goals;

        // Review "Remove completed" while Lavos (g1) and Lex Prime (g4) are owned/Done.
        const completedPreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS),
            beforeGoals,
            "completed",
            "remove",
            null,
        );
        expect(completedPreview.changes.map((c) => c.id)).toEqual(["g1", "g4"]);

        // An inventory-only sync drops Lavos count from 1 -> 0 while the dialog is open (goals array untouched).
        useTrackerStore.getState().setCount(LAVOS, 0);
        expect(useTrackerStore.getState().state.goals).toBe(beforeGoals);
        expect(applyGoalsBulkPreview(completedPreview)).toBeNull();
        expect(useTrackerStore.getState().state.goals.map((g) => g.id)).toContain("g1");

        // Restore Lavos count, take a fresh preview, then have another visible goal (Nova) become Done via inventory-only sync.
        useTrackerStore.getState().setCount(LAVOS, 1);
        const completedPreview2 = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS),
            useTrackerStore.getState().state.goals,
            "completed",
            "remove",
            null,
        );
        useTrackerStore.getState().setCount(NOVA, 2);
        expect(applyGoalsBulkPreview(completedPreview2)).toBeNull();

        // A filtered preview derived from Done/In Progress filter also rejects inventory-only updates.
        useTrackerStore.getState().setCount(NOVA, 0);
        const filteredDonePreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { filteredIds: ["g1", "g4"], inventoryDependentFilter: true }),
            useTrackerStore.getState().state.goals,
            "filtered",
            "remove",
            null,
        );
        useTrackerStore.getState().setCount(LAVOS, 0);
        expect(applyGoalsBulkPreview(filteredDonePreview)).toBeNull();

        // Unchanged inventory succeeds even when shared-plan allocation marks only one duplicate-item goal Done.
        useTrackerStore.getState().setCount(LAVOS, 1);
        const sharedAllocRows: GoalBulkRow[] = [
            { id: "g1", catalogId: LAVOS, name: "Lavos", qty: 1, isActive: true, isDone: true, have: 1, remaining: 0 },
            { id: "g5", catalogId: LAVOS, name: "Lavos", qty: 1, isActive: true, isDone: false, have: 0, remaining: 1 },
        ];
        useTrackerStore.setState(({ state }) => {
            state.goals = [
                makeGoal({ id: "g1", catalogId: LAVOS, qty: 1, isActive: true, priority: 2 }),
                makeGoal({ id: "g5", catalogId: LAVOS, qty: 1, isActive: true, priority: 1 }),
            ];
        });
        const sharedAllocPreview = buildGoalsBulkPreview(
            makeSelection(sharedAllocRows),
            useTrackerStore.getState().state.goals,
            "completed",
            "remove",
            null,
        );
        expect(sharedAllocPreview.changes.map((c) => c.id)).toEqual(["g1"]);
        const sharedUndo = applyGoalsBulkPreview(sharedAllocPreview);
        expect(sharedUndo).not.toBeNull();
        expect(useTrackerStore.getState().state.goals.map((g) => g.id)).toEqual(["g5"]);
        expect(sharedUndo?.restore()).toBe(true);

        // Restore fixture goals for the manual-selection check below.
        useTrackerStore.setState(({ state }) => {
            state.goals = [
                makeGoal({ id: "g1", catalogId: LAVOS, qty: 1, isActive: true, priority: 5 }),
                makeGoal({ id: "g2", catalogId: NOVA, qty: 2, isActive: true, priority: 4, note: "keep note" }),
                makeGoal({ id: "g3", catalogId: BRATON_PRIME, qty: 1, isActive: false, priority: 3 }),
                makeGoal({ id: "g4", catalogId: LEX_PRIME, qty: 1, isActive: false, priority: 2 }),
                makeGoal({ id: HIDDEN_GOAL_ID, catalogId: "items:/Lotus/Powersuits/Hidden/SpoilerFrame", qty: 1, isActive: true, priority: 1 }),
            ];
        });

        // Explicit manual selection ("selected" scope) is unaffected by an unrelated inventory-only update.
        const selectedPreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g3"] }),
            useTrackerStore.getState().state.goals,
            "selected",
            "deactivate",
            null,
        );
        // Activate g3 first so deactivate has a real change.
        useTrackerStore.getState().toggleGoalActive("g3");
        const activeSelectedPreview = buildGoalsBulkPreview(
            makeSelection(VISIBLE_ROWS, { selectedIds: ["g3"] }),
            useTrackerStore.getState().state.goals,
            "selected",
            "deactivate",
            null,
        );
        useTrackerStore.getState().setCount(BRATON_PRIME, 1);
        const undo = applyGoalsBulkPreview(activeSelectedPreview);
        expect(selectedPreview.changes).toHaveLength(0);
        expect(undo).not.toBeNull();
        expect(useTrackerStore.getState().state.goals.find((g) => g.id === "g3")?.isActive).toBe(false);
    });
});
