import { describe, expect, it } from "vitest";
import {
    DEFAULT_FARMING_PLANNER_PREFERENCES,
    parseFarmingPlannerPreferences,
} from "../farmingPlannerPreferences";

describe("Farming Planner preferences", () => {
    it("defaults to spoiler protection and accessible-first recommendations", () => {
        expect(parseFarmingPlannerPreferences(null)).toEqual(DEFAULT_FARMING_PLANNER_PREFERENCES);
    });

    it("keeps valid independent settings while repairing invalid stored values", () => {
        expect(parseFarmingPlannerPreferences({
            spoilerProtection: false,
            accessibilityMode: "ignore-prerequisites",
        })).toEqual({
            spoilerProtection: false,
            accessibilityMode: "ignore-prerequisites",
        });
        expect(parseFarmingPlannerPreferences({
            spoilerProtection: "false",
            accessibilityMode: "show-everything",
        })).toEqual(DEFAULT_FARMING_PLANNER_PREFERENCES);
    });
});
