import { describe, expect, it } from "vitest";
import { classifyFromCategories } from "../inventoryClassification";

describe("special inventory classifications", () => {
    it.each([
        ["K-Drive", "kdrives"],
        ["Archon Shard", "archonShards"],
        ["Amp", "amps"],
        ["Companion Claws", "companionClaws"],
        ["Forma", "forma"],
        ["Umbra Forma", "forma"],
        ["Aura Forma", "forma"],
        ["Stance Forma", "forma"],
        ["Omni Forma", "forma"],
    ] as const)("classifies %s as %s", (category, subtype) => {
        const classification = classifyFromCategories([category]);
        expect(classification.groups.has("special")).toBe(true);
        expect(classification.specialSub.has(subtype)).toBe(true);
    });
});
