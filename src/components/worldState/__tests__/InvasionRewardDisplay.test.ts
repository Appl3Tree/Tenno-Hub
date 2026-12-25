import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InvasionRewardList, InvasionRewardStatusPills } from "../InvasionRewardDisplay";

describe("InvasionRewardDisplay", () => {
    it("renders Have N pill, consumable blueprint built-count tooltip, and omits untracked counts", () => {
        const html = renderToStaticMarkup(
            createElement(InvasionRewardList, {
                reward: {
                    asString: "Forma Blueprint",
                    countedItems: [
                        {
                            type: "Forma Blueprint",
                            count: 1,
                            uniqueName: "/Lotus/Types/Recipes/Components/FormaBlueprint",
                        },
                    ],
                },
                inventory: {
                    counts: {
                        "items:/Lotus/Types/Recipes/Components/FormaBlueprint": 4,
                        "items:/Lotus/Types/Items/MiscItems/Forma": 7,
                    },
                },
                variant: "pill",
            }),
        );

        expect(html).toContain("Forma Blueprint");
        expect(html).toContain("Have 4");
        expect(html).toContain('title="4 Forma Blueprint in inventory · 7 built Forma"');

        // Untracked reward (even with unrelated AlecaFrame items) renders no Have pill
        const untrackedHtml = renderToStaticMarkup(
            createElement(InvasionRewardList, {
                reward: {
                    asString: "3x Detonite Injector",
                    countedItems: [
                        {
                            type: "Detonite Injector",
                            count: 3,
                            uniqueName: "/Lotus/Types/Items/Research/ChemComponent",
                        },
                    ],
                },
                inventory: {
                    counts: { "items:/Lotus/Types/Items/Research/EnergyComponent": 11 },
                    quantitySources: { "items:/Lotus/Types/Items/Research/EnergyComponent": "alecaframe" },
                },
                variant: "card",
                align: "left",
            }),
        );

        expect(untrackedHtml).toContain("3x Detonite Injector");
        expect(untrackedHtml).not.toContain("Have ");
    });

    it("renders part count plus Mastered and Owned weapon tags", () => {
        const masteredHtml = renderToStaticMarkup(
            createElement(InvasionRewardList, {
                reward: {
                    asString: "Sheev Blueprint",
                    countedItems: [
                        {
                            type: "Sheev Blueprint",
                            count: 1,
                            uniqueName: "/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeSortieBlueprint",
                        },
                    ],
                },
                inventory: {
                    counts: { "items:/Lotus/Types/Recipes/Weapons/GrineerCombatKnifeSortieBlueprint": 2 },
                },
                mastery: {
                    mastered: { "/Lotus/Weapons/Grineer/Melee/GrineerCombatKnife/GrineerCombatKnife": true },
                },
                variant: "card",
                align: "right",
            }),
        );

        expect(masteredHtml).toContain("Have 2");
        expect(masteredHtml).toContain("Mastered");
        expect(masteredHtml).toContain("Sheev mastered");

        const ownedHtml = renderToStaticMarkup(
            createElement(InvasionRewardStatusPills, {
                ownedCount: 0,
                parentWeaponStatus: "owned",
                tooltip: "0 Snipetron Vandal Receiver in inventory · Snipetron Vandal owned",
            }),
        );
        expect(ownedHtml).toContain("Have 0");
        expect(ownedHtml).toContain("Owned");
    });
});
