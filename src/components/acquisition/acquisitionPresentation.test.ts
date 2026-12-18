import { describe, expect, it } from "vitest";
import { describeAcquisitionSource, describeAcquisitionRouteTitle, describeAcquisitionContext, describeAcquisitionCurrency, describeAcquisitionPrerequisite, describeAcquisitionChance } from "./acquisitionPresentation";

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


it("removes repeated cache suffixes from source titles and context", () => {
    expect(describeAcquisitionContext({ locationLabel: "Uranus - Desdemona (Caches) (Caches)", gameMode: "Caches", rotation: "A" }))
        .toEqual(["Uranus - Desdemona", "Resource caches", "1st resource cache"]);
    expect(describeAcquisitionRouteTitle({ sourceId: "data:node/uranus/desdemona-caches", context: { gameMode: "Caches" } }))
        .not.toMatch(/\(Caches\)/i);
});

it("distinguishes Railjack cache objectives from ground resource lockers", () => {
    const context = { nodeId: "data:node/pluto/fentons-field-caches", gameMode: "Caches", rotation: "B",
        locationLabel: "Pluto/Fenton's Field (Caches), Rotation B" };
    expect(describeAcquisitionContext(context)).toEqual(["Pluto Proxima / Fenton's Field", "Activate the Abandoned Derelict terminal"]);
    expect(describeAcquisitionRouteTitle({ sourceId: context.nodeId, context })).toBe("Pluto Proxima / Fenton's Field");
    expect(describeAcquisitionContext({ ...context, rotation: "A" })[1]).toBe("Complete a Point of Interest");
    expect(describeAcquisitionContext({ ...context, nodeId: "data:node/veil-proxima/nsu-grid-caches" })[1])
        .toBe("Cache reward · Rotation B");
});

it("explains deterministic conditional rewards and names Isleweaver", () => {
    expect(describeAcquisitionChance({ kind: "conditional", value: 1, semantics: "independent-roll",
        condition: "Collect 50 remnants", trigger: { kind: "unknown", reason: "Alternates" } }))
        .toBe("Guaranteed when the condition is met · Collect 50 remnants");
    expect(describeAcquisitionSource("data:transient/duviri-murmur-invasion-rewards")).toBe("Isleweaver, Duviri");
});

it("names Nokko bounty sources without internal prefixes", () => {
    expect(describeAcquisitionSource("data:transient/nokko-corporate-restructuring-steel-path")).toBe("Nokko: Corporate Restructuring, Deepmines");
    expect(describeAcquisitionSource("data:transient/nokko-critter-liberation-rewards-steel-path")).toBe("Nokko: Critter Liberation, Deepmines");
});

it("uses Star Chart names for Perita mission types", () => {
    expect(describeAcquisitionContext({ nodeId: "data:node/perita/coral", locationLabel: "Perita / Coral", gameMode: "Defense" }))
        .toEqual(["Perita / Coral", "Harvest"]);
    expect(describeAcquisitionContext({ nodeId: "data:node/perita/ooid", locationLabel: "Perita / Ooid", gameMode: "Survival" }))
        .toEqual(["Perita / Ooid", "Sandstorm Survival"]);
});

it("names the two Icebind chest sources separately", () => {
    expect(describeAcquisitionSource("data:transient/the-icebind-frozen-chests")).toBe("The Icebind · Frozen Chest");
    expect(describeAcquisitionSource("data:transient/the-icebind-crested-frozen-chests")).toBe("The Icebind · Crested Frozen Chest");
});
