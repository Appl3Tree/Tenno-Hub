import { describe, expect, it } from "vitest";
import { describeAcquisitionSource, describeAcquisitionContext, describeAcquisitionCurrency, describeAcquisitionPrerequisite } from "./acquisitionPresentation";

describe("acquisition currency labels", () => {
    it("formats currencies and standing without exposing internal identifiers", () => {
        expect(describeAcquisitionCurrency("currency:standing/fornax-alliance")).toBe("Fornax Alliance Standing");
        expect(describeAcquisitionCurrency("currency:standing/cleaving-glaive")).toBe("Cleaving Glaive Standing");
        expect(describeAcquisitionCurrency("currency:judgement-points")).toBe("Judgement Points");
        expect(describeAcquisitionPrerequisite("currency:judgement-points")).toBe("Judgement Points");
        expect(describeAcquisitionCurrency("currency:endo")).toBe("Endo");
        expect(describeAcquisitionCurrency("items:/Lotus/Types/Items/Test")).toBeNull();
    });
});

it("shows useful context without exposing internal identifiers", () => {
    expect(describeAcquisitionContext({
        tableId: "table:private", nodeId: "data:node/earth/lith", baseRelicId: "items:/relic",
        locationLabel: "Earth", gameMode: "Defense", rotation: "B", bountyStage: 2,
        refinement: "radiant", stageLabel: "Complete a wave", availabilityWindow: "Current rotation",
    })).toEqual(["Earth", "Defense", "Rotation B", "Stage 2", "Radiant", "Complete a wave", "Current rotation"]);
});

it("shows the node for mission routes without a location label", () => {
    expect(describeAcquisitionContext({ nodeId: "data:node/eris-mortem/akkad", gameMode: "Defense", rotation: "C" }))
        .toEqual(["Eris Mortem / Akkad", "Defense", "Rotation C"]);
});

it("uses tracked prerequisite labels, including legacy junction identities", () => {
    expect(describeAcquisitionPrerequisite("junction_ceres_jupiter")).toBe("Junction: Deimos → Jupiter");
    expect(describeAcquisitionPrerequisite("junction_earth_mars")).toBe("Junction: Earth → Mars");
});

it("shows readable enemy labels and the specific mission for regional drops", () => {
    expect(describeAcquisitionSource("data:resourcebyavatar/alad-v")).toBe("Alad V");
    const context = describeAcquisitionContext({ enemyId: "data:resourcebyavatar/alad-v",
        nodeId: "data:node/jupiter/themisto", locationLabel: "Jupiter", stageLabel: "Regional resource drop" });
    expect(context.join(" ")).toContain("Themisto");
});
it("keeps the published bounty stage description without repeating the stage number", () => {
    expect(describeAcquisitionContext({ rotation: "C", bountyStage: 2, stageLabel: "Stage 2, Stage 3 of 4, and Stage 3 of 5" }))
        .toEqual(["Rotation C", "Stage 2, Stage 3 of 4, and Stage 3 of 5"]);
});

it("explains resource cache rotations as the number of caches opened", () => {
    expect(describeAcquisitionContext({ locationLabel: "Earth/Cervantes (Caches), Rotation B", gameMode: "Caches", rotation: "B" }))
        .toEqual(["Earth/Cervantes", "Resource caches", "2nd resource cache"]);
    expect(describeAcquisitionContext({ gameMode: "Caches", rotation: "C" }))
        .toEqual(["Resource caches", "3rd resource cache"]);
});
