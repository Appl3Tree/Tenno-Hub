import type { UserStateV2 } from "../domain/models/userState";

// Install disposable storage before loading any application module.
const values = new Map<string, string>();
const storage: Storage = {
    get length() { return values.size; },
    clear() { values.clear(); },
    getItem(key) { return values.get(key) ?? null; },
    key(index) { return [...values.keys()][index] ?? null; },
    removeItem(key) { values.delete(key); },
    setItem(key, value) { values.set(key, String(value)); },
};
Object.defineProperty(window, "localStorage", { value: storage, configurable: true });
// This entry is used only by the benchmark iframe. Its storage is isolated
// from the player's browser profile and contains public catalog IDs only.
async function start() {
    const count = Number(new URLSearchParams(location.search).get("goals") ?? 0);
    let seededState: UserStateV2 | undefined;
    if ([5, 25, 50].includes(count)) {
        const [{ makeDefaultState }, fixture, inventory, quests] = await Promise.all([
            import("../store/progressPack"), import("./farmingProfileFixture.json"), import("./farmingInventoryFixture.json"),
            import("../data/_generated/quest-profile-map.auto.json"),
        ]);
        const state = makeDefaultState();
        const now = new Date().toISOString();
        state.inventory = { credits: 2_000_000, platinum: 0,
            counts: Object.fromEntries(inventory.default.map(([id, quantity]) => [String(id), Number(quantity)])) };
        state.goals = fixture.goals.slice(0, count).map((catalogId, index) => ({
            id: "benchmark-" + index, type: "item" as const, catalogId, qty: 1, isActive: true,
            createdAtIso: now, updatedAtIso: now,
        }));
        state.prereqs.completed = Object.fromEntries(Object.values(quests).map((id) => [id, true]));
        state.syndicates = ["syndicate_ostron", "syndicate_entrati", "syndicate_solaris_united", "syndicate_holdfasts"]
            .map((id) => ({ id, name: id, rank: 4, standing: 0 }));
        values.set("wf_tracker_state_v3", JSON.stringify({ state: { state }, version: 9 }));
        seededState = state;
    }
    const { useTrackerStore } = await import("../store/store");
    if ([5, 25, 50].includes(count) && useTrackerStore.getState().state.goals.filter((goal) => goal.isActive).length !== count) {
        throw new Error("Disposable benchmark profile did not initialize.");
    }
    window.addEventListener("benchmark-change-goal", () => {
        const store = useTrackerStore.getState();
        const goal = store.state.goals[0];
        if (goal) store.setGoalQty(goal.id, goal.qty === 1 ? 2 : 1);
    });
    await import("../main");
    // Set the live store as well as its disposable persistence envelope.
    if (seededState) useTrackerStore.setState({ state: seededState });
}
void start();
