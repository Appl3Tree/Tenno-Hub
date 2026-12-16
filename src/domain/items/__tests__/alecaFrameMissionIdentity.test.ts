import { describe, expect, it } from "vitest";
import { resolveAlecaFrameMissionLocation } from "../alecaFrameMissionIdentity";

describe("local mission source identity", () => {
    it("matches only a public node and its recorded mode", () => {
        expect(resolveAlecaFrameMissionLocation("Ceres/Bode (Spy), Rotation A")).toEqual({
            sourceId: "data:node/ceres/bode",
            context: { nodeId: "data:node/ceres/bode", gameMode: "Spy", isEvent: false, rotation: "A" },
        });
        expect(resolveAlecaFrameMissionLocation("Ceres/Bode (Survival), Rotation A")).toBeNull();
        expect(resolveAlecaFrameMissionLocation("Event: Ceres/Bode (Spy), Rotation A")).toBeNull();
        expect(resolveAlecaFrameMissionLocation("Bode")).toBeNull();
    });
    it("uses the recorded event flag when the archive omits an Event prefix", () => {
        expect(resolveAlecaFrameMissionLocation("Uranus/Trinculo (Capture)")).toMatchObject({
            sourceId: "data:node/uranus/trinculo", context: { gameMode: "Capture", isEvent: true },
        });
    });
    it("uses the dedicated cache node identity when cache mode is explicit", () => {
        expect(resolveAlecaFrameMissionLocation("Venus/Beacon Shield Ring (Caches), Rotation B")).toMatchObject({
            sourceId: "data:node/venus/beacon-shield-ring-caches", context: { gameMode: "Caches", rotation: "B" },
        });
    });
});
