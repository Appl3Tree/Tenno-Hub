import { describe, expect, it } from "vitest";
import { getStancesForWeapon } from "../modCatalog";
import { getWeaponsByCategory } from "../weaponCatalog";
import {
    getWikiMeleeStanceCombo,
    WIKI_MELEE_STANCE_COMBOS,
    WIKI_MELEE_STANCE_SOURCE_LAST_EDITED,
    WIKI_MELEE_STANCE_VERIFIED_AT,
} from "../meleeStanceCombos";

describe("Wiki melee stance combo catalog", () => {
    it("provides current Wiki Neutral combo values for every documented catalog stance", () => {
        const catalogStanceNames = new Set(
            getWeaponsByCategory("Melee").flatMap((weapon) => getStancesForWeapon(weapon).map((stance) => stance.name)),
        );
        const wikiNames = WIKI_MELEE_STANCE_COMBOS.map((combo) => combo.stanceName);

        expect(wikiNames).toHaveLength(59);
        expect(new Set(wikiNames).size).toBe(wikiNames.length);
        expect(wikiNames.every((name) => catalogStanceNames.has(name))).toBe(true);
        expect(WIKI_MELEE_STANCE_SOURCE_LAST_EDITED).toBe("2026-10-02");
        expect(WIKI_MELEE_STANCE_VERIFIED_AT).toBe("2026-11-26");
        for (const combo of WIKI_MELEE_STANCE_COMBOS) {
            expect(combo.comboType).toBe("Neutral");
            expect(combo.comboName.length).toBeGreaterThan(0);
            expect(combo.baseComboLengthSeconds).toBeGreaterThan(0);
            expect(combo.totalDamageMultiplier).toBeGreaterThanOrEqual(0);
            expect(combo.totalSlashProcMultiplier).toBeGreaterThanOrEqual(0);
            expect(Number.isFinite(combo.baseComboLengthSeconds + combo.totalDamageMultiplier + combo.totalSlashProcMultiplier)).toBe(true);
        }
    });

    it("returns no estimate for catalog entries without a timed Wiki combo", () => {
        const unlistedStances = [
            "Blade Storm",
            "Gnashing Payara",
            "Landslide",
            "Razorwing",
            "Shattered Lash",
            "Sinking Talon",
            "Spinning Needle",
            "Whipclaw",
        ];
        const catalogStanceNames = new Set(
            getWeaponsByCategory("Melee").flatMap((weapon) => getStancesForWeapon(weapon).map((stance) => stance.name)),
        );
        const missingRows = [...catalogStanceNames].filter((name) => !getWikiMeleeStanceCombo(name)).sort();

        expect(missingRows).toEqual(unlistedStances);
        expect(getWikiMeleeStanceCombo("Tempo Royale")).toMatchObject({
            stanceName: "Tempo Royale",
            comboName: "August Mesto",
            baseComboLengthSeconds: 4.65,
            totalDamageMultiplier: 19,
            totalSlashProcMultiplier: 0,
        });
        expect(getWikiMeleeStanceCombo("Harrowing Spire")).toMatchObject({
            stanceName: "Harrowing Spire",
            comboName: "Rennen",
            baseComboLengthSeconds: 2.1,
            totalDamageMultiplier: 7,
            totalSlashProcMultiplier: 0,
        });
        expect(getWikiMeleeStanceCombo("Unlisted Stance")).toBeNull();
    });

    it("resolves clean PvE stance pools for Dual Daggers, Iron Staff variants, and Claw vs Beast separation", () => {
        const melee = getWeaponsByCategory("Melee");
        const dualDaggers = melee.filter(
            (weapon) => weapon.stanceClass === "Dual Daggers" || weapon.stanceClasses?.includes("Dual Daggers"),
        );
        expect(dualDaggers.map((weapon) => weapon.name).sort()).toEqual([
            "Ether Daggers",
            "Fang",
            "Fang Prime",
            "Nepheri",
            "Okina",
            "Okina Prime",
        ]);
        for (const weapon of dualDaggers) {
            const stances = getStancesForWeapon(weapon);
            expect(stances.map((stance) => stance.name)).toEqual([
                "Gnashing Payara",
                "Sinking Talon",
                "Spinning Needle",
            ]);
            expect(stances.every((stance) => !stance.isBuiltIn)).toBe(true);
        }

        const ironStaffWeapons = melee
            .filter(
                (weapon) =>
                    weapon.uniqueName === "/Lotus/Powersuits/MonkeyKing/MonkeyKingStaff"
                    || weapon.uniqueName === "/Lotus/Powersuits/MonkeyKing/WukongPrimeStaff",
            )
            .sort((a, b) => a.name.localeCompare(b.name));
        expect(ironStaffWeapons.map((weapon) => weapon.name)).toEqual(["Iron Staff", "Iron Staff Prime"]);
        for (const weapon of ironStaffWeapons) {
            const stances = getStancesForWeapon(weapon);
            expect(stances.map((stance) => stance.name)).toEqual(["Primal Fury"]);
            expect(stances[0]?.isBuiltIn).toBe(true);
            expect(stances[0]?.itemCompatibilityPath).toBe("/Lotus/Powersuits/MonkeyKing/MonkeyKingStaffBase");
        }

        const playerClaws = melee.filter(
            (weapon) => weapon.stanceClass === "Claws" || weapon.stanceClasses?.includes("Claws"),
        );
        expect(playerClaws.map((weapon) => weapon.name).sort()).toEqual([
            "Garuda Prime Talons",
            "Garuda Talons",
            "Keratinos",
            "Ripkas",
            "Venka",
            "Venka Prime",
        ]);
        for (const weapon of playerClaws) {
            const stances = getStancesForWeapon(weapon);
            expect(stances.map((stance) => stance.name)).toEqual([
                "Four Riders",
                "Malicious Raptor",
                "Vermillion Storm",
            ]);
            expect(stances.every((stance) => !stance.path.includes("/BeastWeapons/Stances/"))).toBe(true);
        }

        const beastWeapons = getWeaponsByCategory("Companion").filter((weapon) => weapon.tags.includes("BEAST_WEAPON"));
        expect(beastWeapons.length).toBeGreaterThan(0);
        for (const weapon of beastWeapons) {
            const stances = getStancesForWeapon(weapon);
            expect(stances.map((stance) => stance.name)).toEqual([
                "Assassin Posture",
                "Balanced Posture",
                "Elusive Posture",
                "Frenzied Posture",
                "Persistent Posture",
                "Protector Posture",
            ]);
            expect(stances.every((stance) => stance.path.includes("/BeastWeapons/Stances/"))).toBe(true);
        }
    });
});
