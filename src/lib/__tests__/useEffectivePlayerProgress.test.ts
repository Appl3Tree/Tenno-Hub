// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ARCHWING_CATALOG_IDS } from "../../catalog/prereqs/prereqRegistry";
import { PR } from "../../domain/ids/prereqIds";
import { SY } from "../../domain/ids/syndicateIds";
import { makeDefaultState } from "../../store/progressPack";
import { useTrackerStore } from "../../store/store";
import { useEffectivePlayerProgress } from "../useEffectivePlayerProgress";

it("updates consumers when manual, imported, equipment, and rank proofs unlock activities", async () => {
    const proofs = [
        PR.ARCHWING,
        PR.SEGMENT_HELMINTH_SON_ACCESS,
        PR.THE_HEX,
        PR.SYSTEM_PROXIMA_VEIL_ACCESS,
        PR.SYSTEM_ARCHWING_OWNED,
        PR.SECOND_DREAM,
        PR.ACTIVITY_STEEL_PATH,
        PR.SACRIFICE,
    ];
    function Progress() {
        const completed = useEffectivePlayerProgress();
        return createElement("output", null, proofs.filter((prerequisite) => completed[prerequisite]).join(","));
    }

    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const saved = useTrackerStore.getState().state;
    const initial = makeDefaultState();
    useTrackerStore.setState({ state: initial });
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
        await act(async () => root.render(createElement(Progress)));
        expect(container.textContent).toBe("");

        await act(async () => {
            useTrackerStore.setState({ state: {
                ...initial,
                prereqs: { ...initial.prereqs, completed: { [PR.ARCHWING]: true } },
                syndicates: [{ id: SY.ENTRATI, name: "Entrati", rank: 3, standing: 0 }],
                player: { ...initial.player, masteryRank: 8 },
                missions: {
                    ...initial.missions,
                    nodeCompleted: { "node:mr/hollvania/solstice-square": true },
                    steelPathNodeCompleted: { "node:mr/phobos/roche": true },
                },
                intrinsics: { railjack: { STYPE_PILOTING: 7 }, duviri: {} },
                inventory: { ...initial.inventory, counts: { [ARCHWING_CATALOG_IDS[0]]: 1 } },
                accountObservations: {
                    source: "warframestat",
                    importedAt: "2026-12-19T12:00:00.000Z",
                    metadata: { unlockedOperator: true },
                },
                mastery: {
                    ...initial.mastery,
                    mastered: { "items:/Lotus/Powersuits/Excalibur/ExcaliburUmbra": true },
                },
            } });
        });

        expect(container.textContent?.split(",")).toEqual(proofs);
    } finally {
        await act(async () => root.unmount());
        useTrackerStore.setState({ state: saved });
        vi.unstubAllGlobals();
    }
});
