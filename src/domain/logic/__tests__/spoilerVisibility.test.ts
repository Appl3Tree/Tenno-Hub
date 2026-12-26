import { describe, expect, it } from "vitest";
import { getSpoilerSafeEntityCopy, isEntitySpoilerConcealed } from "../spoilerVisibility";

describe("spoilerVisibility shared contract (DEV-006)", () => {
    it("redacts title and subtitle when spoilerProtection is enabled and milestone is incomplete", () => {
        const res = getSpoilerSafeEntityCopy({
            displayName: "Umbra",
            subtitle: "Warframe · The Sacrifice",
            kindLabel: "Item",
            spoilerPrereq: "the_sacrifice",
            spoilerProtection: true,
            completedPrereqs: {},
        });
        expect(res.concealed).toBe(true);
        expect(res.label).toBe("Protected Item");
        expect(res.label).not.toContain("Umbra");
        expect(res.subtitle).toBe("Spoiler-protected progression entry");
    });

    it("reveals title and subtitle once the milestone prerequisite is completed or explicitly revealed", () => {
        const res = getSpoilerSafeEntityCopy({
            displayName: "Umbra",
            subtitle: "Warframe · The Sacrifice",
            kindLabel: "Item",
            spoilerPrereq: "the_sacrifice",
            spoilerProtection: true,
            completedPrereqs: { the_sacrifice: true },
        });
        expect(res.concealed).toBe(false);
        expect(res.label).toBe("Umbra");
        expect(res.subtitle).toBe("Warframe · The Sacrifice");

        const revealed = getSpoilerSafeEntityCopy({
            displayName: "Umbra",
            subtitle: "Warframe · The Sacrifice",
            kindLabel: "Item",
            spoilerPrereq: "the_sacrifice",
            spoilerProtection: true,
            completedPrereqs: {},
            explicitlyRevealed: true,
        });
        expect(revealed.concealed).toBe(false);
        expect(revealed.label).toBe("Umbra");
    });

    it("reveals entries when spoilerProtection is disabled or no spoiler prereq applies", () => {
        expect(isEntitySpoilerConcealed({
            spoilerPrereq: "the_sacrifice",
            spoilerProtection: false,
            completedPrereqs: {},
        })).toBe(false);
        expect(isEntitySpoilerConcealed({
            spoilerPrereq: undefined,
            spoilerProtection: true,
            completedPrereqs: {},
        })).toBe(false);
    });

    it("covers Mote Amp fallback spoilerPrereq even when media metadata omits a tuple", () => {
        const res = getSpoilerSafeEntityCopy({
            displayName: "Mote Amp",
            subtitle: "Amp",
            kindLabel: "Item",
            catalogId: "items:/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon",
            spoilerProtection: true,
            completedPrereqs: {},
        });
        expect(res.concealed).toBe(true);
        expect(res.label).toBe("Protected Item");
        expect(res.prereqId).toBe("quest_the_second_dream");
    });
});
