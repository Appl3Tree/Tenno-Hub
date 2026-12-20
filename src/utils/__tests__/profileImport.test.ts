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

        expect(parsed.completedSteelPathNodeIds).toHaveLength(52);
        expect(parsed.completedSteelPathNodeIds).toContain("node:mr/phobos/roche");
        // Tier 1 (Steel Path) entries also mark the underlying Normal Star Chart node complete
        expect(parsed.completedNodeIds).toContain("node:mr/phobos/roche");
        expect(parsed.completedNodeIds).toContain("node:mr/uranus/brutus");
        expect(parsed.completedNodeIds).toContain("node:mr/deimos/testudo");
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

    it("marks both Normal and Steel Path nodes complete for Tier 1 missions and resolves authoritative solNodes + display-name fallbacks", () => {
        const parsed = parseWarframeStatApiProfile({
            missions: [
                { nodeKey: "SolNode100", node: "Elara (Jupiter)", completes: 12, tier: 1 },
                { nodeKey: "SolNode101", node: "Kiliken (Venus)", completes: 4, tier: 0 },
                { nodeKey: "SolNode102", node: "Oceanum (Pluto)", completes: 7, tier: 1 },
                { nodeKey: "SolNode723", node: "Brutus (Uranus)", completes: 1 },
                { nodeKey: "SolNode720", node: "Testudo (Deimos)", completes: 10 },
                { nodeKey: "PlutoToSednaJunction", completes: 2, tier: 1 },
                { nodeKey: "UnknownFutureTag", node: "Hydron (Sedna)", completes: 3, tier: 0 },
            ],
        });

        expect(parsed.completedNodeIds).toEqual(expect.arrayContaining([
            "node:mr/jupiter/elara",
            "node:mr/venus/kiliken",
            "node:mr/pluto/oceanum",
            "node:mr/uranus/brutus",
            "node:mr/deimos/testudo",
            "node:junction_sedna_eris",
            "node:mr/sedna/hydron",
        ]));
        expect(parsed.completedSteelPathNodeIds).toEqual(expect.arrayContaining([
            "node:mr/jupiter/elara",
            "node:mr/pluto/oceanum",
            "node:junction_sedna_eris",
        ]));
        expect(parsed.completedSteelPathNodeIds).not.toContain("node:mr/venus/kiliken");
    });
});
