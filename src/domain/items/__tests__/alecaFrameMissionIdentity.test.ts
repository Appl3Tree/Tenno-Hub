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
});
