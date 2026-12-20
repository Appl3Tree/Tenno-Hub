import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseProfileImportText, parseWarframeStatApiProfile } from "../profileImport";

describe("parseWarframeStatApiProfile", () => {
    it("keeps the imported early Junction tags aligned with their canonical Star Chart IDs", () => {
        const parsed = parseWarframeStatApiProfile({
            missions: [
                { nodeKey: "EarthToVenusJunction" },
                { nodeKey: "VenusToMercuryJunction" },
            ],
        });

        expect(parsed.completedNodeIds).toEqual([
            "node:junction_venus_earth",
            "node:junction_mercury_venus",
        ]);
    });

    it("imports mastery XP from current warframestat.us loadout payloads", () => {
        const samplePath = new URL("../../../external/profile-sample.json", import.meta.url);
        const sample = JSON.parse(readFileSync(samplePath, "utf8"));

        const parsed = parseWarframeStatApiProfile(sample);

        expect(parsed.mastery.xpByItem["/Lotus/Powersuits/Fairy/Fairy"]).toBe(8_204_405);
        expect(parsed.mastery.xpByItem["/Lotus/Weapons/Tenno/Pistol/Pistol"]).toBe(481_548);
        expect(parsed.mastery.mastered["/Lotus/Powersuits/Fairy/Fairy"]).toBe(true);
        expect(parsed.mastery.mastered["/Lotus/Weapons/Tenno/Pistol/Pistol"]).toBe(true);
    });

    it("auto-detects warframestat.us JSON in the paste/file import path", () => {
        const samplePath = new URL("../../../external/profile-sample.json", import.meta.url);
        const sampleText = readFileSync(samplePath, "utf8");

        const parsed = parseProfileImportText(sampleText);

        expect(parsed.displayName).toBe("Skyrish");
        expect(parsed.mastery.mastered["/Lotus/Powersuits/Fairy/Fairy"]).toBe(true);
        expect(parsed.mastery.mastered["/Lotus/Weapons/Tenno/Pistol/Pistol"]).toBe(true);
    });

    it("imports Steel Path, profile proofs, focus school, equipped loadout, intrinsics, and Kahl allowance", () => {
        const samplePath = new URL("../../../external/profile-sample.json", import.meta.url);
        const sample = JSON.parse(readFileSync(samplePath, "utf8"));
        const parsed = parseWarframeStatApiProfile(sample);

        expect(parsed.completedSteelPathNodeIds).toHaveLength(53);
        expect(parsed.completedSteelPathNodeIds).toContain("node:mr/phobos/roche");
        expect(parsed.completedNodeIds).toContain("node:mr/earth/sover-strait");
        expect(parsed.completedNodeIds).toContain("node:hub/earth/cetus");
        expect(parsed.completedNodeIds).toContain("node:hub/venus/fortuna");
        expect(parsed.accountObservations?.focusSchool).toBe("AP_POWER");
        expect(parsed.accountObservations?.metadata?.unlockedOperator).toBe(true);
        expect(parsed.accountObservations?.metadata?.unlockedAlignment).toBe(true);
        expect(parsed.accountObservations?.dailyAllowances?.DailyAffiliationKahl).toBe(27_000);
        expect(parsed.accountObservations?.intrinsicPools).toEqual({ LPP_SPACE: 87, LPP_DRIFTER: 139 });
        expect(parsed.accountObservations?.equipped?.map((row) => row.slot)).toEqual(["suit", "primary", "secondary", "melee"]);
    });

    it("normalizes raw enum focus school keys and ignores completes=0 mission entries", () => {
        const parsed = parseWarframeStatApiProfile({
            preset: { focusSchool: "AP_POWER" },
            missions: [
                { nodeKey: "SolNode1", completes: 0 },
                { nodeKey: "CrewBattleNode553", completes: 2 },
            ],
        });

        expect(parsed.accountObservations?.focusSchool).toBe("AP_POWER");
        expect(parsed.completedNodeIds).toEqual(["node:mr/veil/flexa"]);
        expect(parsed.missions.completesByTag.SolNode1).toBe(0);
    });
});
