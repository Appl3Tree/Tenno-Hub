import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubMemoryLocalStorage } from "../../../testUtils/memoryStorage";
import { useTrackerStore } from "../../../store/store";
import { makeDefaultState } from "../../../store/progressPack";
import { SY } from "../../ids/syndicateIds";
import { getOfferingOwnership } from "../../syndicates/offeringOwnership";
import { getSyndicatePurchaseDetails } from "../../syndicates/vendorAcquisition";
import { buildRequirementsSnapshot } from "../../logic/requirementEngine";
import { deriveCompletedMap } from "../../logic/syndicatePrereqs";

const path = "/Lotus/Powersuits/Volt/ShockAugmentCard";
const id = `mods:${path}`;
const profile = { AccountId: { $oid: "synthetic-account" }, PlayerLevel: 10,
    Affiliations: [{ Tag: "RedVeilSyndicate", Title: 0, Standing: 0 }],
    Missions: [{ Tag: "TauNode102", Completes: 1 }] };
const original = useTrackerStore.getState().state;
beforeEach(stubMemoryLocalStorage);
afterEach(() => {
    useTrackerStore.setState({ state: original });
    vi.unstubAllGlobals();
});

describe("account data across features", () => {
    it("normalizes valid coordinates and preserves prior balances when input is inconsistent", async () => {
        const state = makeDefaultState();
        state.syndicates = [{ id: SY.STEEL_MERIDIAN, name: "Steel Meridian", rank: 5,
            standing: 1234, standingKnown: true, standingSource: "manual" }];
        useTrackerStore.setState({ state });
        const payload = (title: number, standing: number) => JSON.stringify({ Affiliations: [
            { Tag: "SteelMeridianSyndicate", Title: title, Standing: standing }
        ] });
        expect((await useTrackerStore.getState().importProfileViewingDataJson(payload(5, 300_000))).ok).toBe(true);
        let syn = useTrackerStore.getState().state.syndicates.find(s => s.id === SY.STEEL_MERIDIAN)!;
        expect(syn).toMatchObject({ rank: 5, rawStanding: 300_000, standing: 60_000, standingKnown: true,
            standingSource: "profile-coordinate" });
        expect((await useTrackerStore.getState().importProfileViewingDataJson(payload(4, 5))).ok).toBe(true);
        syn = useTrackerStore.getState().state.syndicates.find(s => s.id === SY.STEEL_MERIDIAN)!;
        expect(syn).toMatchObject({ rank: 4, rawStanding: 5, standingKnown: false,
            previousStanding: { rank: 5, amount: 60_000 } });
        const fresh = makeDefaultState();
        useTrackerStore.setState({ state: fresh });
        await useTrackerStore.getState().importProfileViewingDataJson(payload(5, 300_000));
        syn = useTrackerStore.getState().state.syndicates.find(s => s.id === SY.STEEL_MERIDIAN)!;
        expect(syn.standing).toBe(60_000);
        expect(syn.standingKnown).toBe(true);
    });

    it("preserves reviewed inventory through profile imports and updates vendors and farming deficits", async () => {
        const state = makeDefaultState();
        state.inventory = { ...state.inventory, counts: { ...state.inventory.counts, [id]: 1 } };
        useTrackerStore.setState({ state });
        expect(useTrackerStore.getState().applyAlecaFrameInventory(state.inventory).ok).toBe(true);
        expect((await useTrackerStore.getState().importProfileViewingDataJson(JSON.stringify({ ...profile,
            Mods: [{ ItemType: path, ItemCount: 0 }] }))).ok).toBe(true);
        const current = useTrackerStore.getState().state;
        expect(current.inventory.counts[id]).toBe(1);
        expect(current.missions.nodeCompleted?.["node:mr/fornax/assassination"]).toBe(true);
        const offering = { name: "Shock Trooper (Volt)", catalogId: id };
        expect(getOfferingOwnership(offering, "main", SY.RED_VEIL, current.inventory).status).toBe("owned");
        expect(getOfferingOwnership(offering, "main", SY.ARBITERS_OF_HEXIS, current.inventory).quantity).toBe(1);
        const goals = [{ id: "goal", type: "mod", catalogId: id, qty: 2, isActive: true }];
        const requirements = () => buildRequirementsSnapshot({ syndicates: [], goals,
            completedPrereqs: {}, inventory: useTrackerStore.getState().state.inventory });
        expect(requirements().itemLines.find(line => line.key === id)).toMatchObject({ have: 1, remaining: 1 });
        const routes = getSyndicatePurchaseDetails(id, Object.fromEntries(current.syndicates.map(s => [s.id, s])), current.inventory, {});
        expect(routes.find(r => r.route.syndicateId === SY.RED_VEIL)?.access.rank).toBe("locked");
        const completed = deriveCompletedMap({}, current.syndicates, current.player.masteryRank, current.missions.nodeCompleted);
        expect(completed["quest_tau"]).not.toBe(true);
        const changed = { ...current, inventory: { ...current.inventory, counts: { ...current.inventory.counts, [id]: 2 } } };
        useTrackerStore.setState({ state: changed });
        expect(requirements().itemLines.find(line => line.key === id)).toBeUndefined();
        expect(getOfferingOwnership(offering, "main", SY.RED_VEIL, changed.inventory).quantity).toBe(2);
        expect(useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(changed)).ok).toBe(true);
        expect(useTrackerStore.getState().state.inventory.counts[id]).toBe(2);
    });
});
