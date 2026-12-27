import { describe, expect, it } from "vitest";
import vaultStatus from "../../../data/_generated/relic-vault-status.v1.auto.json";
import {
    formatRelicAvailabilityLabel,
    formatRelicStockLabel,
    getObservedMarketQuoteFreshness,
    getRelicAvailabilityStatus,
    isEvergreenPeritaRelicKey,
    isEvergreenRelicKey,
} from "../relicAvailability";
import type { VaultTrader } from "../../../lib/worldStateCache";

describe("relic availability evidence", () => {
    it("requires explicit evidence for vaulting and ignores stale mission rows for vaulted relics", () => {
        const vaulted = vaultStatus.vaulted[0]!;
        expect(getRelicAvailabilityStatus(vaulted, true)).toBe("vaulted");
        expect(getRelicAvailabilityStatus("lith e2", true)).toBe("vaulted");
        expect(getRelicAvailabilityStatus("vanguard c1", true)).toBe("vaulted");
        expect(getRelicAvailabilityStatus("axi unknown", false)).toBe("unknown");
        expect(getRelicAvailabilityStatus("axi unknown", true)).toBe("available");
        expect(getRelicAvailabilityStatus("axi unknown", true, null, true)).toBe("unknown");
    });

    it("classifies route-backed Prime Legends Perita relics as Evergreen (Perita) and excludes Vanguard/retired/rotating relics", () => {
        // Real checked-in Perita Prime Legends relics (data:node/perita/* + data:vendor/tau/catulast/offerings).
        for (const peritaKey of ["lith g16", "axi a27", "meso v19"] as const) {
            expect(isEvergreenPeritaRelicKey(peritaKey)).toBe(true);
            expect(isEvergreenRelicKey(peritaKey)).toBe(true);
            expect(getRelicAvailabilityStatus(peritaKey, false)).toBe("available");
            expect(formatRelicAvailabilityLabel("available", peritaKey)).toBe("Evergreen (Perita)");
        }

        // Rotating active relic is Active, NOT Evergreen (Perita).
        expect(isEvergreenPeritaRelicKey("axi a24")).toBe(false);
        expect(isEvergreenRelicKey("axi a24")).toBe(false);
        expect(formatRelicAvailabilityLabel("available", "axi a24")).toBe("Active");

        // Retired Meso V20, vaulted Lith E2, and Vanguard variants are strictly excluded.
        for (const excluded of ["meso v20", "lith e2", "vanguard c1", "vanguard e1", "vanguard m1", "vanguard p1"] as const) {
            expect(isEvergreenPeritaRelicKey(excluded)).toBe(false);
        }
    });

    it("keeps Evergreen, Active, Vaulted, Prime Resurgence, Baro, Retired, and Unknown distinct", () => {
        expect(isEvergreenRelicKey("requiem eterna")).toBe(true);
        expect(getRelicAvailabilityStatus("requiem eterna", false)).toBe("available");
        expect(formatRelicAvailabilityLabel("available", "requiem eterna")).toBe("Active");
        expect(formatRelicAvailabilityLabel("available", "requiem i")).toBe("Available via Palladino");
        expect(formatRelicAvailabilityLabel("available", "axi a24")).toBe("Active");

        expect(getRelicAvailabilityStatus(vaultStatus.baro[0]!, false)).toBe("baro");
        expect(formatRelicAvailabilityLabel("baro", vaultStatus.baro[0]!)).toBe("Baro");

        const key = vaultStatus.vaulted[0]!;
        const freshTrader = {
            active: true,
            observedAt: new Date().toISOString(),
            activation: new Date(Date.now() - 60_000).toISOString(),
            expiry: new Date(Date.now() + 60_000).toISOString(),
            inventory: [{ item: `${key} Relic` }, { item: "Meso V20 Relic" }],
        } as unknown as VaultTrader;

        expect(getRelicAvailabilityStatus(key, false, freshTrader)).toBe("prime_resurgence");
        expect(getRelicAvailabilityStatus(key, false, { ...freshTrader, active: false })).toBe("vaulted");
        expect(getRelicAvailabilityStatus(key, false, { ...freshTrader, observedAt: new Date(Date.now() - 16 * 60_000).toISOString() })).toBe("vaulted");
        expect(getRelicAvailabilityStatus(key, false, { ...freshTrader, expiry: new Date(Date.now() - 1000).toISOString() })).toBe("vaulted");
        expect(getRelicAvailabilityStatus(key, false, { ...freshTrader, observedAt: undefined })).toBe("vaulted");

        // Meso V20 remains retired regardless of stale missions or trader inventory.
        expect(getRelicAvailabilityStatus("meso v20", true, freshTrader)).toBe("retired");
        expect(formatRelicAvailabilityLabel("retired", "meso v20")).toBe("Retired");
        expect(formatRelicAvailabilityLabel("unknown", "axi unknown")).toBe("Availability unverified");
    });

    it("keeps player-held stock labels independent of availability and never assumes 0 when unrecorded", () => {
        expect(formatRelicStockLabel(0, false)).toBe("Relic stock unrecorded");
        expect(formatRelicStockLabel(null, false)).toBe("Relic stock unrecorded");
        expect(formatRelicStockLabel(0, true)).toBe("Owned Relics: 0");
        expect(formatRelicStockLabel(4, true)).toBe("Owned Relics: 4");
    });

    it("classifies observed market quote freshness consistently across UI surfaces", () => {
        const now = Date.parse("2026-12-26T12:00:00.000Z");
        expect(getObservedMarketQuoteFreshness(null, now)).toEqual({ isStale: false, snapshotLabel: null });
        expect(getObservedMarketQuoteFreshness({ generatedAtIso: "2026-12-25T00:00:00.000Z" }, now)).toEqual({
            isStale: false,
            snapshotLabel: "Snapshot 2026-12-25",
        });
        expect(getObservedMarketQuoteFreshness({ generatedAtIso: "2026-12-10T00:00:00.000Z" }, now)).toEqual({
            isStale: true,
            snapshotLabel: "Snapshot 2026-12-10",
        });
    });
});
