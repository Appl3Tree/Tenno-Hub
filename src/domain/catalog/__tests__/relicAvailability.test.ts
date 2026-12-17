import { describe, expect, it } from "vitest";
import vaultStatus from "../../../data/_generated/relic-vault-status.v1.auto.json";
import { getRelicAvailabilityStatus } from "../relicAvailability";
import type { VaultTrader } from "../../../lib/worldStateCache";

describe("relic availability evidence", () => {
    it("requires explicit evidence for vaulting and ignores stale mission rows for vaulted relics", () => {
        const vaulted = vaultStatus.vaulted[0]!;
        expect(getRelicAvailabilityStatus(vaulted, true)).toBe("vaulted");
        expect(getRelicAvailabilityStatus("axi unknown", false)).toBe("unknown");
        expect(getRelicAvailabilityStatus("axi unknown", true)).toBe("available");
        expect(getRelicAvailabilityStatus("axi unknown", true, null, true)).toBe("unknown");
    });
    it("keeps Baro rotations distinct and prioritizes an active Varzia offer", () => {
        expect(getRelicAvailabilityStatus(vaultStatus.baro[0]!, false)).toBe("baro");
        const key = vaultStatus.vaulted[0]!;
        const trader = { active: true, observedAt: new Date().toISOString(),
            activation: new Date(Date.now() - 60_000).toISOString(), expiry: new Date(Date.now() + 60_000).toISOString(), inventory: [{ item: `${key} Relic` }] } as unknown as VaultTrader;
        expect(getRelicAvailabilityStatus(key, false, trader)).toBe("prime_resurgence");
        expect(getRelicAvailabilityStatus(key, false, { ...trader, active: false })).toBe("vaulted");
        expect(getRelicAvailabilityStatus(key, false, { ...trader, observedAt: new Date(Date.now() - 16 * 60_000).toISOString() })).toBe("vaulted");
        expect(getRelicAvailabilityStatus(key, false, { ...trader, expiry: new Date(Date.now() - 1000).toISOString() })).toBe("vaulted");
        expect(getRelicAvailabilityStatus(key, false, { ...trader, observedAt: undefined })).toBe("vaulted");
    });
});
