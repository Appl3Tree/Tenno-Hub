import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTrackerStore } from "../store";
import { makeDefaultState } from "../progressPack";
import { SY } from "../../domain/ids/syndicateIds";
import { getOfferingOwnership } from "../../domain/syndicates/offeringOwnership";
import { evaluateSyndicateAcquisitionRoute } from "../../domain/syndicates/vendorAcquisition";
import { decodeCloudState, encodeCloudState } from "../../cloud/codec";
import { migrateToUserStateV2 } from "../migrations";
import { parseStandingInput, spendableStandingRange } from "../../domain/account/standingReconciliation";
import { reconcileAlecaFrameInventory } from "../../utils/alecaFrameReconcile";
import type { AlecaFrameInventorySnapshot } from "../../utils/alecaFrameImport";

const path = "/Lotus/Powersuits/Jade/SelfBulletAttractorAugmentCard";
const key = `mods:${path}`;
const offering = { name: "Assimilate (Nyx)" };
const observations = (accountId: string) => ({ source: "warframe-profile" as const, importedAt: "2026-01-01T00:00:00.000Z", accountId });
const profile = (count?: unknown, accountId = "synthetic-a") => JSON.stringify({ Results: [{ AccountId: { $oid: accountId },
    ...(count === undefined ? {} : { Mods: [{ ItemType: path, ItemCount: count }] }) }] });
const quantity = () => useTrackerStore.getState().state.inventory.counts[key];
const ownership = (syndicate: string) => getOfferingOwnership(offering, "main", syndicate, useTrackerStore.getState().state.inventory).status;
const state = () => {
    const s = structuredClone(makeDefaultState());
    s.player.accountId = "synthetic-a";
    s.inventory = { credits: 0, platinum: 0, counts: {} };
    s.syndicates = [];
    return s;
};
beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); }, removeItem: (key: string) => { storage.delete(key); } });
    useTrackerStore.setState({ state: state() });
});
afterEach(() => vi.unstubAllGlobals());
describe("published account reconciliation defects", () => {
    it("rejects merging another account without retaining the first account's inventory", () => {
        const a = state(); a.inventory.counts[key] = 1;
        useTrackerStore.setState({ state: a });
        const b = state(); b.player.accountId = "synthetic-b";
        const result = useTrackerStore.getState().importProgressPackJson(JSON.stringify(b));
        expect(result.ok).toBe(false);
        expect(useTrackerStore.getState().state.player.accountId).toBe("synthetic-a");
        expect(getOfferingOwnership(offering, "main", SY.ARBITERS_OF_HEXIS, useTrackerStore.getState().state.inventory).status).toBe("owned");
    });
    it("invalidates the old balance when rank changes without a balance", () => {
        useTrackerStore.getState().upsertSyndicate({ id: SY.STEEL_MERIDIAN, rank: 5, standing: 100_000, standingKnown: true, standingSource: "manual" });
        useTrackerStore.getState().upsertSyndicate({ id: SY.STEEL_MERIDIAN, rank: 1 });
        const syn = useTrackerStore.getState().state.syndicates[0];
        expect(syn.standingKnown).toBe(false);
        expect(syn.standing).toBeUndefined();
        const access = evaluateSyndicateAcquisitionRoute({ syndicateId: SY.STEEL_MERIDIAN, gate: { kind: "none" }, costs: [{ kind: "standing", amount: 50_000 }] } as never, { [syn.id]: syn }, { counts: {} });
        expect(access.funds).toBe("unknown");
    });
    it("updates previously imported quantities including explicit zero", async () => {
        for (const count of [0, 1, 3, 0]) {
            const result = await useTrackerStore.getState().importProfileViewingDataJson(JSON.stringify({ Results: [{ AccountId: { $oid: "synthetic-a" }, Mods: [{ ItemType: path, ItemCount: count }] }] }));
            expect(result.ok).toBe(true);
            expect(useTrackerStore.getState().state.inventory.counts[key]).toBe(count);
        }
    });
    it("rejects conflicting identities in either location atomically, including legacy merges", () => {
        const a = state(); a.accountObservations = observations("synthetic-a"); a.inventory.counts[key] = 1;
        a.prereqs.completed.test = true; a.mastery.mastered.test = true; a.vendorAcquisitionEvidence = { test: true };
        const store = useTrackerStore.getState(); useTrackerStore.setState({ state: a });
        const before = JSON.stringify(useTrackerStore.getState().state);
        const bad = state(); bad.accountObservations = observations("synthetic-b");
        expect(store.importProgressPackJson(JSON.stringify(bad)).ok).toBe(false);
        expect(store.restoreProgressPackJson(JSON.stringify(bad)).ok).toBe(false);
        const legacy = state(); legacy.player.accountId = "";
        expect(store.importProgressPackJson(JSON.stringify(legacy)).ok).toBe(false);
        expect(migrateToUserStateV2(bad)).toBeNull();
        expect(() => decodeCloudState(encodeCloudState(bad))).toThrow();
        expect(JSON.stringify(useTrackerStore.getState().state)).toBe(before);
    });
    it("fully replaces every account field on confirmed restore, including legacy backups", () => {
        const a = state(); a.accountObservations = { ...observations("synthetic-a"), dailyAllowances: { DailyFocus: 42 } };
        a.inventory.counts[key] = 1; a.syndicates = [{ id: SY.STEEL_MERIDIAN, name: "Steel", rank: 5, standing: 100_000 }];
        a.prereqs.completed.test = true; a.mastery.mastered.test = true; a.missions.nodeCompleted = { test: true };
        a.vendorAcquisitionEvidence = { test: true }; a.goals = [{ id: "test", type: "mod", catalogId: key, qty: 1, isActive: true, createdAtIso: "x", updatedAtIso: "x" }];
        useTrackerStore.setState({ state: a });
        const b = state(); b.player.accountId = "synthetic-b"; b.accountObservations = observations("synthetic-b");
        expect(useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(b)).ok).toBe(true);
        const restored = useTrackerStore.getState().state;
        expect(restored.player.accountId).toBe("synthetic-b"); expect(restored.inventory.counts[key]).toBeUndefined();
        expect(restored.syndicates).toEqual([]); expect(restored.prereqs.completed.test).toBeUndefined();
        expect(restored.mastery.mastered.test).toBeUndefined(); expect(restored.missions.nodeCompleted?.test).toBeUndefined();
        expect(restored.vendorAcquisitionEvidence?.test).toBeUndefined(); expect(restored.goals).toEqual([]);
        expect(restored.accountObservations?.dailyAllowances).toBeUndefined();
        const legacy = state(); legacy.player.accountId = "";
        expect(useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(legacy)).ok).toBe(true);
        expect(useTrackerStore.getState().state.player.accountId).toBe("");
    });
    it("rejects conflicting profile, AlecaFrame and account-ID edits without changing state", async () => {
        const a = state(); a.accountObservations = observations("synthetic-a"); a.inventory.counts[key] = 1;
        useTrackerStore.setState({ state: a }); const before = JSON.stringify(useTrackerStore.getState().state);
        const store = useTrackerStore.getState();
        expect((await store.importProfileViewingDataJson(profile(0, "synthetic-b"))).ok).toBe(false);
        expect(store.applyAlecaFrameInventory({ ...a.inventory, counts: {} }, undefined, { accountId: "synthetic-b" }).ok).toBe(false);
        expect((await store.importProfileFromWarframeStatApi({ accountId: "synthetic-b", displayName: "Synthetic" })).ok).toBe(false);
        expect(store.setAccountId("synthetic-b")).toBe(false); expect(store.setAccountId("")).toBe(false);
        expect(JSON.stringify(useTrackerStore.getState().state)).toBe(before);
    });
    it("preserves omitted and invalid counts, manual zero, and unknown legacy authority", async () => {
        const store = useTrackerStore.getState();
        await store.importProfileViewingDataJson(profile(3)); await store.importProfileViewingDataJson(profile());
        for (const invalid of [-1, 1.5, "2", null]) await store.importProfileViewingDataJson(profile(invalid));
        expect(quantity()).toBe(3);
        store.setModCount(path, 0); await store.importProfileViewingDataJson(profile(5));
        expect(quantity()).toBe(0); expect(useTrackerStore.getState().state.inventory.quantitySources?.[key]).toBe("manual");
        const legacy = state(); legacy.inventory.counts[key] = 2; useTrackerStore.setState({ state: legacy });
        await store.importProfileViewingDataJson(profile(5)); expect(quantity()).toBe(2);
        expect(useTrackerStore.getState().state.inventory.quantitySources?.[key]).toBeUndefined();
    });
    it("retains reviewed AlecaFrame ranks over API and updates shared vendors after removal", async () => {
        const store = useTrackerStore.getState(); await store.importProfileViewingDataJson(profile(1));
        expect(ownership(SY.ARBITERS_OF_HEXIS)).toBe("owned"); expect(ownership(SY.NEW_LOKA)).toBe("owned");
        const snapshot = { records: [{ catalogId: key, path, kind: "mod", quantity: 3, rankCounts: { "0": 1, "3": 2 } }],
            rivenRecords: [], unresolvedRecords: [] } as unknown as AlecaFrameInventorySnapshot;
        const inventory = reconcileAlecaFrameInventory(useTrackerStore.getState().state.inventory, snapshot, "overwrite");
        expect(store.applyAlecaFrameInventory(inventory).ok).toBe(true);
        await store.importProfileViewingDataJson(profile(0));
        expect(quantity()).toBe(3); expect(useTrackerStore.getState().state.inventory.modRankCounts?.[path]).toEqual({ "0": 1, "3": 2 });
        store.setModCount(path, 0); expect(ownership(SY.ARBITERS_OF_HEXIS)).toBe("missing"); expect(ownership(SY.NEW_LOKA)).toBe("missing");
        expect(useTrackerStore.getState().state.inventory.modRankCounts?.[path]).toEqual({});
    });
    it("round trips provenance through packs, migration and cloud before another API import", async () => {
        const store = useTrackerStore.getState(); await store.importProfileViewingDataJson(profile(1));
        const saved = useTrackerStore.getState().state;
        const restored = decodeCloudState(encodeCloudState(saved));
        expect(restored.inventory.quantitySources?.[key]).toBe("profile");
        expect(store.restoreProgressPackJson(JSON.stringify(restored)).ok).toBe(true);
        await store.importProfileViewingDataJson(profile(0)); expect(quantity()).toBe(0);
        expect(ownership(SY.ARBITERS_OF_HEXIS)).toBe("missing"); expect(ownership(SY.NEW_LOKA)).toBe("missing");
        expect(useTrackerStore.getState().state.inventory.modUnknownRankCounts?.[path]).toBeUndefined();
    });
    it("reconciles imported rank changes, valid zero, negative ranks and special models", async () => {
        const store = useTrackerStore.getState();
        expect(spendableStandingRange(SY.STEEL_MERIDIAN, 1)).toEqual({ min: 0, max: 22_000 });
        expect(spendableStandingRange(SY.STEEL_MERIDIAN, -2)).toEqual({ min: -44_000, max: 0 });
        expect(spendableStandingRange(SY.STEEL_MERIDIAN, 0)).toEqual({ min: -5_000, max: 5_000 });
        expect(spendableStandingRange(SY.CEPHALON_SIMARIS, 0)).toEqual({ min: 0, max: 125_000 });
        expect(spendableStandingRange(SY.NIGHTCAP, 2)).toEqual({ min: 0, max: 16 });
        store.upsertSyndicate({ id: SY.STEEL_MERIDIAN, rank: 5, standing: 100_000, standingKnown: true, standingSource: "manual" });
        await store.importProfileViewingDataJson(JSON.stringify({ Results: [{ AccountId: { $oid: "synthetic-a" },
            Affiliations: [{ Tag: "SteelMeridianSyndicate", Title: 1, Standing: 999_999 }] }] }));
        let syn = useTrackerStore.getState().state.syndicates.find(s => s.id === SY.STEEL_MERIDIAN)!;
        expect(syn.standing).toBeUndefined(); expect(syn.standingKnown).toBe(false); expect(syn.previousStanding).toEqual({ rank: 5, amount: 100_000 });
        store.upsertSyndicate({ id: SY.STEEL_MERIDIAN, rank: -1, standing: -7_000, standingSource: "manual" });
        syn = useTrackerStore.getState().state.syndicates.find(s => s.id === SY.STEEL_MERIDIAN)!;
        expect(syn.standing).toBe(-7_000); expect(syn.standingKnown).toBe(true);
        store.upsertSyndicate({ id: SY.STEEL_MERIDIAN, rank: 1, standing: 0, standingSource: "manual" });
        syn = useTrackerStore.getState().state.syndicates.find(s => s.id === SY.STEEL_MERIDIAN)!;
        expect(syn.standing).toBe(0); expect(syn.standingKnown).toBe(true);
    });
    it("rejects blank and invalid standing input and invalidates stale restored balances", () => {
        const range = spendableStandingRange(SY.STEEL_MERIDIAN, 1)!;
        for (const raw of ["", " ", "-", "NaN", "1.5", "22001", "1e3"]) expect(parseStandingInput(raw, range)).toBeUndefined();
        expect(parseStandingInput("0", range)).toBe(0);
        const a = state(); a.syndicates = [{ id: SY.STEEL_MERIDIAN, name: "Steel", rank: 5, standing: 100_000, standingKnown: true, standingSource: "manual" }];
        useTrackerStore.setState({ state: a });
        const patch = state(); patch.syndicates = [{ id: SY.STEEL_MERIDIAN, name: "Steel", rank: 1 }];
        expect(useTrackerStore.getState().importProgressPackJson(JSON.stringify(patch)).ok).toBe(true);
        const syn = useTrackerStore.getState().state.syndicates[0];
        expect(syn).toMatchObject({ rank: 1, standingKnown: false, previousStanding: { rank: 5, amount: 100_000 } });
        expect(syn.standing).toBeUndefined(); expect(syn.standingSource).toBeUndefined();
        patch.syndicates[0] = { ...patch.syndicates[0], standing: 100_000, standingKnown: true };
        expect(useTrackerStore.getState().restoreProgressPackJson(JSON.stringify(patch)).ok).toBe(true);
        expect(useTrackerStore.getState().state.syndicates[0].standing).toBeUndefined();
    });
    it("keeps manual and reviewed Arcane quantities authoritative and clears stale rank data", async () => {
        const arcane = "/Lotus/Upgrades/CosmeticEnhancers/Warframe/Example";
        const arcaneKey = `mods:${arcane}`;
        const store = useTrackerStore.getState();
        store.setArcaneRankInventory(arcane, { "0": 2, "4": 1 });
        const payload = JSON.stringify({ Results: [{ AccountId: { $oid: "synthetic-a" }, Mods: [{ ItemType: arcane, ItemCount: 0 }] }] });
        await store.importProfileViewingDataJson(payload);
        expect(useTrackerStore.getState().state.inventory.counts[arcaneKey]).toBe(3);
        expect(useTrackerStore.getState().state.inventory.arcaneRankCounts?.[arcane]).toEqual({ "0": 2, "4": 1 });
        store.setCount(arcaneKey, 1);
        expect(useTrackerStore.getState().state.inventory.arcaneRankCounts?.[arcane]).toBeUndefined();
        expect(useTrackerStore.getState().state.inventory.arcaneUnknownRankCounts?.[arcane]).toBe(1);
    });
    it("reconciles partial pack quantities with ranked copies without reviving old ownership", () => {
        const store = useTrackerStore.getState();
        store.setModRankInventory(path, { "3": 2 });
        const pack = state(); pack.inventory = { credits: 0, platinum: 0, counts: { [key]: 0 } };
        expect(store.importProgressPackJson(JSON.stringify(pack)).ok).toBe(true);
        expect(quantity()).toBe(0);
        expect(useTrackerStore.getState().state.inventory.modRankCounts?.[path]).toEqual({});
        expect(ownership(SY.ARBITERS_OF_HEXIS)).toBe("missing");
        pack.inventory = { credits: 0, platinum: 0, counts: { [key]: 2 }, modRankCounts: { [path]: { "3": 5 } } };
        expect(store.importProgressPackJson(JSON.stringify(pack)).ok).toBe(true);
        expect(useTrackerStore.getState().state.inventory.modRankCounts?.[path]).toEqual({});
        expect(useTrackerStore.getState().state.inventory.modUnknownRankCounts?.[path]).toBe(2);
    });
});
