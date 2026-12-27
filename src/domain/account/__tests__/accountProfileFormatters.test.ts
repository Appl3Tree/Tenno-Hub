import { describe, expect, it } from "vitest";
import {
    formatAccountStatisticName,
    formatConfigurationIndex,
    formatDeathMarkLabel,
    formatEquipmentPathName,
    formatMissionStatisticName,
    formatNightwaveSeasonName,
    formatPlatformName,
    formatRaceStatisticName,
    formatTitleTypeLabel,
} from "../accountProfileFormatters";

describe("accountProfileFormatters", () => {
    it("uses A–F for recorded slots and does not guess the slot when the index is missing", () => {
        expect(formatConfigurationIndex(undefined)).toBe("Config unrecorded");
        expect(formatConfigurationIndex(null)).toBe("Config unrecorded");
        expect([0, 1, 2, 3, 4, 5].map(formatConfigurationIndex)).toEqual([
            "Config A", "Config B", "Config C", "Config D", "Config E", "Config F",
        ]);
        expect(formatConfigurationIndex(8)).toBe("Config #9");
    });

    it("formats Boss Death Marks to clean Warframe boss names", () => {
        expect(formatDeathMarkLabel("/Lotus/Language/Bosses/BossAladV")).toBe("Alad V");
        expect(formatDeathMarkLabel("/Lotus/Language/Bosses/BossTheJackal")).toBe("The Jackal");
        expect(formatDeathMarkLabel("/Lotus/Language/Bosses/BossSeargentNefAnyo")).toBe("The Sergeant");
        expect(formatDeathMarkLabel("/Lotus/Language/Bosses/BossLieutenantLechKril")).toBe("Lt. Lech Kril");
        expect(formatDeathMarkLabel("/Lotus/Language/Bosses/BossInfestedAladV")).toBe("Mutalist Alad V");
        expect(formatDeathMarkLabel("/Lotus/Language/Bosses/BossLephantis")).toBe("Lephantis");
    });

    it("formats Nightwave season tags without exposing RadioLegionIntermission strings", () => {
        expect(formatNightwaveSeasonName("RadioLegion2Syndicate")).toBe("Nightwave Series 2: The Emissary");
        expect(formatNightwaveSeasonName("RadioLegionIntermission3Syndicate")).toBe("Nightwave: Intermission III");
        expect(formatNightwaveSeasonName("RadioLegionIntermission16Syndicate", 15)).toBe("Nightwave · Season 15");
        expect(formatNightwaveSeasonName("RadioLegionIntermission16Syndicate")).not.toContain("RadioLegion");
    });

    it("formats equipment, abilities, enemies, missions, conclave, and races without leaking /Lotus/ paths", () => {
        const samples: Array<[string, Parameters<typeof formatAccountStatisticName>[1]]> = [
            ["/Lotus/Powersuits/Pagemaster/Pagemaster", "equipment"],
            ["/Lotus/Weapons/Tenno/Bows/Omicrus/OmicrusPlayerWep", "equipment"],
            ["/Lotus/Weapons/Thanotech/EntratiWristGun/EntratiWristGunWeapon", "equipment"],
            ["/Lotus/Types/Enemies/Corpus/BipedRobot/AIWeek/LaserCannonBipedAvatarLeader", "enemies"],
            ["/Lotus/Powersuits/AntiMatter/Abilities/MolecularPrimeAbility", "abilities"],
            ["SolNode100", "missions"],
            ["SolNode101_HM", "missions"],
            ["/Lotus/Types/Keys/DerelictDefenseKey", "missions"],
            ["/Lotus/Powersuits/Mag/MagPrime", "pvp"],
            ["VenusRace19", "races"],
        ];

        for (const [raw, section] of samples) {
            const formatted = formatAccountStatisticName(raw, section);
            expect(formatted).not.toContain("/Lotus/");
            expect(formatted).not.toContain("/EE/");
            expect(formatted.trim().length).toBeGreaterThan(2);
        }

        expect(formatMissionStatisticName("SolNode100")).toBe("Elara (Jupiter)");
        expect(formatMissionStatisticName("SolNode101_HM")).toBe("Kiliken (Venus) (Steel Path)");
        expect(formatRaceStatisticName("VenusRace19")).toBe("The Drop (Orb Vallis)");
        expect(formatEquipmentPathName("/Lotus/Powersuits/Pagemaster/Pagemaster")).toBe("Dante");
        expect(formatTitleTypeLabel("/Lotus/Types/Items/Titles/DateAmirTitle")).not.toContain("/Lotus/");
        expect(formatPlatformName("Skyrish\uE005")).toBe("Skyrish");
    });
});
