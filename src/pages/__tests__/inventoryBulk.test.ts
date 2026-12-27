import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LITH_G12_PAIRS } from "../../domain/items/lithG12Identity";
import type { CatalogId } from "../../domain/catalog/loadFullCatalog";
import { makeDefaultState } from "../../store/progressPack";
import { getStorageScopeEpoch } from "../../store/scopedStorageCore";
import { useTrackerStore } from "../../store/store";
import { applyInventoryBulkPreview, buildInventoryBulkPreview, type InventoryBulkSelection } from "../inventory/inventoryTableSection";

const LAVOS = "items:/Lotus/Powersuits/Alchemist/Alchemist";
const LAVOS_PRIME = "items:/Lotus/Powersuits/Alchemist/LavosPrime";
const CELL = "items:/Lotus/Types/Items/MiscItems/OrokinCell";
const FORMA = "items:/Lotus/Types/Items/MiscItems/Forma";
const RELIC = LITH_G12_PAIRS[0]!;
const original = useTrackerStore.getState().state;

function row(id: string, label: string, isMasterable = false): InventoryBulkSelection["rows"][number] {
    return { id: id as CatalogId, label, path: id.slice("items:".length), isMasterable, isOverLevel: false };
}

function selection(): InventoryBulkSelection {
    return {
        rows: [row(LAVOS, "Lavos", true), row(LAVOS_PRIME, "Lavos Prime", true), row(CELL, "Orokin Cell"), row(RELIC.primary, "Lith G12 Relic"), row(RELIC.alternate, "Lith G12 Alternate")],
        selectedIds: new Set([LAVOS, LAVOS_PRIME, FORMA]),
        visibleIds: new Set([CELL, RELIC.alternate]),
        scopeEpoch: getStorageScopeEpoch(),
    };
}

beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
    const seed = makeDefaultState();
    useTrackerStore.setState({ state: {
        ...seed,
        inventory: {
            ...seed.inventory,
            counts: { [LAVOS]: 2, [CELL]: 8, [RELIC.alternate]: 4, [FORMA]: 12 },
            quantitySources: { [LAVOS]: "profile", [RELIC.alternate]: "alecaframe" },
        },
    } });
});

afterEach(() => {
    useTrackerStore.setState({ state: original });
    vi.unstubAllGlobals();
});

it("previews a selected owned-only update without counting selected catalog or unmatched rows as stock", () => {
    const before = useTrackerStore.getState().state;
    const preview = buildInventoryBulkPreview(selection(), before, "selected", "owned", "count", 1);
    expect(preview).toMatchObject({ scopedCount: 1, excludedCatalogCount: 1, ownedCount: 1, ownedCopiesBefore: 2, ownedCopiesAfter: 1, newCopies: 0 });
    expect(preview.changes.map(({ id }) => id)).toEqual([LAVOS]);

    const undo = applyInventoryBulkPreview(preview);
    expect(useTrackerStore.getState().state.inventory.counts).toEqual({ ...before.inventory.counts, [LAVOS]: 1 });
    expect(undo?.restore()).toBe(true);
    expect(useTrackerStore.getState().state.inventory).toStrictEqual(before.inventory);
});

it("separates newly recorded catalog quantity from existing stock and undoes all filtered rows including off-screen ones", () => {
    const before = useTrackerStore.getState().state;
    const preview = buildInventoryBulkPreview(selection(), before, "filtered", "catalog", "count", 3);
    expect(preview).toMatchObject({ scopedCount: 4, ownedCount: 3, ownedCopiesBefore: 14, ownedCopiesAfter: 9, newCopies: 3 });
    expect(preview.changes.map(({ id, before }) => [id, before])).toEqual([[LAVOS, 2], [LAVOS_PRIME, null], [CELL, 8], [RELIC.primary, 4]]);

    const undo = applyInventoryBulkPreview(preview);
    expect(useTrackerStore.getState().state.inventory.counts).toEqual({ [LAVOS]: 3, [LAVOS_PRIME]: 3, [CELL]: 3, [RELIC.primary]: 3, [FORMA]: 12 });
    expect(undo?.restore()).toBe(true);
    expect(useTrackerStore.getState().state.inventory).toStrictEqual(before.inventory);
});

it("changes only the captured visible virtual subset and restores canonical aliases and provenance exactly", () => {
    const before = useTrackerStore.getState().state;
    const preview = buildInventoryBulkPreview(selection(), before, "visible", "catalog", "count", 0);
    expect(preview.changes.map(({ id }) => id)).toEqual([CELL, RELIC.primary]);
    expect(preview).toMatchObject({ scopedCount: 2, ownedCount: 2, ownedCopiesBefore: 12, ownedCopiesAfter: 0, newCopies: 0 });

    const undo = applyInventoryBulkPreview(preview);
    expect(useTrackerStore.getState().state.inventory.counts).toEqual({ [LAVOS]: 2, [CELL]: 0, [RELIC.primary]: 0, [FORMA]: 12 });
    expect(undo?.restore()).toBe(true);
    expect(useTrackerStore.getState().state.inventory).toStrictEqual(before.inventory);
});

it("rejects an outdated preview and does not overwrite later inventory edits on undo", () => {
    const before = useTrackerStore.getState().state;
    const plan = buildInventoryBulkPreview(selection(), before, "selected", "owned", "count", 1);
    useTrackerStore.getState().setCount(LAVOS, 5);
    expect(applyInventoryBulkPreview(plan)).toBeNull();
    const latest = useTrackerStore.getState().state;
    const undo = applyInventoryBulkPreview(buildInventoryBulkPreview(selection(), latest, "selected", "owned", "count", 1));
    useTrackerStore.getState().setCount(LAVOS, 7);
    expect(undo?.restore()).toBe(false);
    expect(useTrackerStore.getState().state.inventory.counts[LAVOS]).toBe(7);
});

it("restores exact mastery and goal snapshots without writing stored quantity", () => {
    const store = useTrackerStore.getState();
    store.addGoalItem(LAVOS, 3);
    store.setMastered(LAVOS.slice("items:".length), true);
    const before = useTrackerStore.getState().state;

    const goalUndo = applyInventoryBulkPreview(buildInventoryBulkPreview(selection(), before, "selected", "catalog", "goal-remove", null));
    expect(useTrackerStore.getState().state.goals).toEqual([]);
    expect(goalUndo?.restore()).toBe(true);
    expect(useTrackerStore.getState().state.goals).toStrictEqual(before.goals);

    const masteryUndo = applyInventoryBulkPreview(buildInventoryBulkPreview(selection(), before, "selected", "owned", "mastery-unmark", null));
    expect(useTrackerStore.getState().state.mastery.mastered[LAVOS.slice("items:".length)]).toBeUndefined();
    expect(masteryUndo?.restore()).toBe(true);
    expect(useTrackerStore.getState().state.mastery).toStrictEqual(before.mastery);
    expect(useTrackerStore.getState().state.inventory).toBe(before.inventory);
});
