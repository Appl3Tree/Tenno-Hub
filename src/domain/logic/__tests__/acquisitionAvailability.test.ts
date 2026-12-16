import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../items/normalizedFarmingData";
import { getAcquisitionSourceAvailability, isActiveRelicOffer } from "../acquisitionAvailability";
import vaultStatus from "../../../data/_generated/relic-vault-status.v1.auto.json";
import type { VaultTrader } from "../../../lib/worldStateCache";

function route(fields: Partial<AcquisitionRoute>): AcquisitionRoute {
    return {
        id: "test", rewardItemId: "items:/Lotus/Test", sourceId: "data:test",
        rewardAlias: { value: "Test", scope: "exact-source", sourceDataset: "test", rationale: "test",
            evidence: { source: "wfcd", dataset: "test", confidence: "inferred" } },
        sourceKind: "unknown", context: {}, quantityMin: null, quantityMax: null,
        chance: { kind: "unknown", reason: "Not supplied" }, inputDisposition: "unknown",
        inputs: [], costsDisposition: "unknown", costs: [], prerequisitesDisposition: "unknown",
        prerequisites: [], availability: "unknown",
        evidence: [{ source: "wfcd", dataset: "test", confidence: "inferred" }],
        ...fields,
    };
}

describe("acquisition availability evidence", () => {
    it("does not infer permanent access from a mission name alone", () => {
        const mission = route({ sourceKind: "mission", context: { nodeId: "test", isEvent: false } });
        expect(classifyRouteAvailability(mission)).toBe("unknown");
        expect(classifyRouteAvailability({ ...mission, evidence: [{ source: "official", dataset: "test", recordKey: "Missions", confidence: "verified" }] })).toBe("permanent");
    });
    it("distinguishes retired, event, rotational, and unknown sources", () => {
        expect(classifyRouteAvailability(route({ sourceKind: "event" }))).toBe("event-limited");
        expect(classifyRouteAvailability(route({ sourceKind: "mission", context: { nodeId: "test", isEvent: true } }))).toBe("event-limited");
        expect(classifyRouteAvailability(route({ sourceKind: "nightwave" }))).toBe("unknown");
        expect(classifyRouteAvailability(route({ sourceKind: "invasion" }))).toBe("rotational");
        expect(classifyRouteAvailability(route({ availability: "retired" }))).toBe("retired");
        expect(getAcquisitionSourceAvailability("data:node/ceres/bode")).toBe("permanent");
        expect(getAcquisitionSourceAvailability("data:events/naberus")).toBe("event-limited");
        expect(getAcquisitionSourceAvailability("data:nightwave/cred-offerings")).toBe("unknown");
        expect(getAcquisitionSourceAvailability("data:missing")).toBe("unknown");
    });
    it("recognizes an active offer without making vaulted relics permanently available", () => {
        const key = vaultStatus.vaulted[0]!;
        const [tier, name] = key.split(" ");
        const source = `data:relic/${tier}/${name}`;
        const trader = { active: true, inventory: [{ item: `${key} Relic` }] } as unknown as VaultTrader;
        expect(getAcquisitionSourceAvailability(source)).toBe("vaulted");
        expect(getAcquisitionSourceAvailability(source, trader)).toBe("rotational");
        expect(isActiveRelicOffer(source, trader)).toBe(true);
        expect(isActiveRelicOffer(source, { ...trader, active: false })).toBe(false);
    });
});
