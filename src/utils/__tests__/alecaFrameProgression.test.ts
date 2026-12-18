import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubMemoryLocalStorage } from "../../testUtils/memoryStorage";
import { readAlecaFrameProgression } from "../alecaFrameProgression";
import { useTrackerStore } from "../../store/store";
import { getOfferingOwnership } from "../../domain/syndicates/offeringOwnership";

const id = "synthetic-account-a";
const source = {
    AccountId: { $oid: id },
    Affiliations: [{ Tag: "TauFornaxSyndicate", Title: 4, Standing: 142_000 }],
    PlayerSkills: { LPS_PILOTING: 5, LPP_SPACE: 3 },
    Missions: [{ Tag: "TauNode102", Completes: 1 }],
};

describe("AlecaFrame progression reconciliation", () => {
    beforeEach(stubMemoryLocalStorage);
    afterEach(() => vi.unstubAllGlobals());
    it("adapts recognized sections without inferring ownership", () => {
        const result = readAlecaFrameProgression({ InventoryJson: JSON.stringify(source) });
        expect(result.accountId).toBe(id);
        expect(result.sections).toEqual(["Affiliations", "Missions", "PlayerSkills"]);
        expect(result.parsed?.accountObservations?.source).toBe("alecaframe");
        expect(result.parsed?.modCounts).toBeUndefined();
        expect(readAlecaFrameProgression({ Affiliations: [{ unknown: true }] }).parsed).toBeUndefined();
    });

    it("retains AlecaFrame standing as raw until its coordinate is verified", () => {
        const result = readAlecaFrameProgression({ Affiliations: [
            { Tag: "SteelMeridianSyndicate", Title: 5, Standing: 300_000 }
        ] });
        expect(result.parsed?.syndicates[0]).toMatchObject({ rank: 5, rawStanding: 300_000, standingKnown: false });
        expect(result.parsed?.syndicates[0].standing).toBeUndefined();
    });
    it("preserves inventory across profile imports and rejects another account", async () => {
        const store = useTrackerStore;
        store.getState().resetToDefaults();
        const inventory = { credits: 0, platinum: 0, counts: { "items:/test": 2 } };
        const adapted = readAlecaFrameProgression(source);
        expect(store.getState().applyAlecaFrameInventory(inventory, undefined, {
            accountId: adapted.accountId, progression: adapted.parsed
        }).ok).toBe(true);
        expect((await store.getState().importProfileViewingDataJson(JSON.stringify(source))).ok).toBe(true);
        expect(store.getState().state.inventory.counts["items:/test"]).toBe(2);
        expect(store.getState().applyAlecaFrameInventory({ ...inventory, counts: {} }, undefined, {
            accountId: "synthetic-account-b"
        }).ok).toBe(false);
        expect(store.getState().state.inventory.counts["items:/test"]).toBe(2);
        expect(getOfferingOwnership({ name: "unresolved test" }, "vendor", "syndicate",
            store.getState().state.inventory).status).toBe("unknown");
        store.getState().resetToDefaults();
    });
});
