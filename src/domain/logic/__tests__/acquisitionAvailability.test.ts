import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../items/routeAvailabilityClassification";
import type { AcquisitionRoute } from "../../items/normalizedFarmingData";
import { PR } from "../../ids/prereqIds";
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
    it("recognizes verified fixed Cell encounters while retaining retired and unverified access", () => {
        const encounter = route({ sourceKind: "enemy", sourceId: "data:resourcebyavatar/jackal",
            rewardItemId: "items:/Lotus/Types/Items/MiscItems/OrokinCell", availability: "available",
            context: { locationLabel: "Venus" }, prerequisites: [{ kind: "node", id: "junction_venus_earth" }],
            evidence: [{ source: "official", dataset: "Digital Extremes published drop tables", field: "Orokin Cell resource slot and trigger", confidence: "verified" },
                { source: "warframe-wiki", dataset: "Warframe Wiki: Jackal", field: "Encounter location and drop eligibility", confidence: "verified" }] });
        expect(classifyRouteAvailability(encounter)).toBe("permanent");
        expect(classifyRouteAvailability({ ...encounter, availability: "retired" })).toBe("retired");
        expect(classifyRouteAvailability({ ...encounter, evidence: [] })).toBe("unknown");

        const mutalist = route({ ...encounter, sourceId: "data:resourcebyavatar/mutalist-alad-v",
            context: { locationLabel: "Eris" }, prerequisites: [{ kind: "quest", id: PR.PATIENT_ZERO }],
            evidence: [encounter.evidence[0]!, { source: "warframe-wiki", dataset: "Warframe Wiki: Mutalist_Alad_V",
                field: "Encounter and access conditions", confidence: "verified" }] });
        expect(classifyRouteAvailability(mutalist)).toBe("permanent");
        expect(classifyRouteAvailability({ ...mutalist, evidence: [] })).toBe("unknown");
        expect(classifyRouteAvailability({ ...encounter, sourceId: "data:resourcebyavatar/unverified-encounter" })).toBe("unknown");
    });

    it("does not infer permanent access from a mission name alone", () => {
        const mission = route({ sourceKind: "mission", context: { nodeId: "test", isEvent: false } });
        expect(classifyRouteAvailability(mission)).toBe("unknown");
        expect(classifyRouteAvailability({ ...mission, evidence: [{ source: "official", dataset: "test", recordKey: "Missions", confidence: "verified" }] })).toBe("permanent");
    });
    it("distinguishes documented fishing cycles from permanent processing", () => {
        const fishing = route({ sourceKind: "other", sourceId: "data:fishing/deimos/caves", availability: "available",
            context: { availabilityWindow: "Vome" }, evidence: [{ source: "warframe-wiki", dataset: "Warframe Wiki: Fishing", confidence: "verified" }] });
        expect(classifyRouteAvailability(fishing)).toBe("rotational");
        expect(classifyRouteAvailability({ ...fishing, context: { availabilityWindow: "Fass or Vome" } })).toBe("permanent");
        expect(classifyRouteAvailability({ ...fishing, sourceId: "data:fishing/fortuna/processing", context: {} })).toBe("permanent");
        expect(classifyRouteAvailability({ ...fishing, context: { availabilityWindow: "Unverified" } })).toBe("unknown");
        expect(classifyRouteAvailability({ ...fishing, sourceId: "data:fishing/fortuna/warm-ponds", context: {} })).toBe("unknown");
        expect(classifyRouteAvailability({ ...fishing, availability: "retired" })).toBe("retired");
    });
    it("distinguishes retired, event, rotational, and unknown sources", () => {
        expect(classifyRouteAvailability(route({ sourceKind: "event" }))).toBe("event-limited");
        expect(classifyRouteAvailability(route({ sourceKind: "mission", context: { nodeId: "test", isEvent: true } }))).toBe("event-limited");
        expect(classifyRouteAvailability(route({ sourceKind: "nightwave" }))).toBe("unknown");
        expect(classifyRouteAvailability(route({ sourceKind: "invasion" }))).toBe("rotational");
        expect(classifyRouteAvailability(route({ availability: "retired" }))).toBe("retired");
        expect(getAcquisitionSourceAvailability("data:node/ceres/bode")).toBe("permanent");
        expect(getAcquisitionSourceAvailability("data:events/dog-days")).toBe("event-limited");
        expect(getAcquisitionSourceAvailability("data:events/naberus")).toBe("unknown");
        expect(getAcquisitionSourceAvailability("data:nightwave/cred-offerings")).toBe("unknown");
        expect(getAcquisitionSourceAvailability("data:missing")).toBe("unknown");
    });
    it("requires a fresh offer for Vanguard relic acquisition", () => {
        const source = "data:relic/vanguard/p1";
        const trader = { active: true, observedAt: new Date().toISOString(),
            activation: new Date(Date.now() - 60_000).toISOString(), expiry: new Date(Date.now() + 60_000).toISOString(),
            inventory: [{ item: "Vanguard P1 Relic" }] } as unknown as VaultTrader;
        expect(getAcquisitionSourceAvailability(source)).toBe("unknown");
        expect(getAcquisitionSourceAvailability(source, trader)).toBe("rotational");
        expect(isActiveRelicOffer(source, { ...trader, active: false })).toBe(false);
    });
    it("recognizes an active offer without making vaulted relics permanently available", () => {
        const key = vaultStatus.vaulted[0]!;
        const [tier, name] = key.split(" ");
        const source = `data:relic/${tier}/${name}`;
        const trader = { active: true, observedAt: new Date().toISOString(),
            activation: new Date(Date.now() - 60_000).toISOString(), expiry: new Date(Date.now() + 60_000).toISOString(), inventory: [{ item: `${key} Relic` }] } as unknown as VaultTrader;
        expect(getAcquisitionSourceAvailability(source)).toBe("vaulted");
        expect(getAcquisitionSourceAvailability(source, trader)).toBe("rotational");
        expect(isActiveRelicOffer(source, trader)).toBe(true);
        expect(isActiveRelicOffer(source, { ...trader, active: false })).toBe(false);
    });
});
