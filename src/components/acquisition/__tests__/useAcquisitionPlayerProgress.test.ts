import { afterEach, describe, expect, it, vi } from "vitest";
import type { deriveCompletedMap as DeriveCompletedMapFn } from "../../../domain/logic/syndicatePrereqs";
import {
    ensureDeriveCompletedMapLoaded,
    hasRecordedAccountProgress,
    resetDeriveCompletedMapCacheForTesting,
    subscribeDeriveReadyForTesting,
    type AccountProgressPresence,
} from "../useAcquisitionPlayerProgress";

function emptyProfile(patch: Partial<AccountProgressPresence> = {}): AccountProgressPresence {
    return {
        accountId: "",
        observations: undefined,
        masteryRank: null,
        prereqs: {},
        syndicates: [],
        nodes: {},
        steelPathNodes: {},
        railjackIntrinsics: {},
        counts: {},
        ...patch,
    };
}

describe("useAcquisitionPlayerProgress helpers", () => {
    afterEach(() => {
        resetDeriveCompletedMapCacheForTesting();
    });

    it("detects steelPathNodes and railjackIntrinsics as recorded account progress", () => {
        expect(hasRecordedAccountProgress(emptyProfile())).toBe(false);
        expect(hasRecordedAccountProgress(emptyProfile({ steelPathNodes: { SolNode1: true } }))).toBe(true);
        expect(hasRecordedAccountProgress(emptyProfile({ railjackIntrinsics: { tactical: 5 } }))).toBe(true);
    });

    it("notifies every concurrent subscriber when the shared deriveCompletedMap load resolves", async () => {
        let resolveLoad!: (mod: { deriveCompletedMap: typeof DeriveCompletedMapFn }) => void;
        const loader = vi.fn(() => new Promise<{ deriveCompletedMap: typeof DeriveCompletedMapFn }>((resolve) => {
            resolveLoad = resolve;
        }));
        const firstListener = vi.fn();
        const secondListener = vi.fn();
        const unsubFirst = subscribeDeriveReadyForTesting(firstListener);
        const unsubSecond = subscribeDeriveReadyForTesting(secondListener);

        const p1 = ensureDeriveCompletedMapLoaded(loader);
        const p2 = ensureDeriveCompletedMapLoaded(loader);
        expect(loader).toHaveBeenCalledTimes(1);
        expect(p1).toBe(p2);

        const fakeDerive = vi.fn(() => ({})) as unknown as typeof DeriveCompletedMapFn;
        resolveLoad({ deriveCompletedMap: fakeDerive });

        expect(await p1).toBe(fakeDerive);
        expect(await p2).toBe(fakeDerive);
        expect(firstListener).toHaveBeenCalledTimes(1);
        expect(secondListener).toHaveBeenCalledTimes(1);
        unsubFirst();
        unsubSecond();
    });

    it("handles lazy-import failure cleanly and allows a subsequent retry to succeed", async () => {
        const failingLoader = vi.fn(async () => {
            throw new Error("chunk load failed");
        });
        expect(await ensureDeriveCompletedMapLoaded(failingLoader)).toBeNull();
        expect(failingLoader).toHaveBeenCalledTimes(1);

        const fakeDerive = vi.fn(() => ({})) as unknown as typeof DeriveCompletedMapFn;
        const recoveryLoader = vi.fn(async () => ({ deriveCompletedMap: fakeDerive }));
        const listener = vi.fn();
        const unsub = subscribeDeriveReadyForTesting(listener);

        expect(await ensureDeriveCompletedMapLoaded(recoveryLoader)).toBe(fakeDerive);
        expect(recoveryLoader).toHaveBeenCalledTimes(1);
        expect(listener).toHaveBeenCalledTimes(1);
        unsub();
    });
});
