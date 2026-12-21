import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArchimedeaSummaryRow, QuestToConquerCancerCard } from "../../WorldState";

describe("WorldState Pulse Rail review fixes", () => {
    it("renders QuestToConquerCancerCard with formatted totals, progressbar semantics, and charity context", () => {
        const html = renderToStaticMarkup(
            createElement(QuestToConquerCancerCard, {
                campaign: { count: 78_500, goal: 100_000 },
            }),
        );

        expect(html).toContain("Quest to Conquer Cancer");
        expect(html).toContain("$78,500 / $100,000");
        expect(html).toContain("78.5%");
        expect(html).toContain('role="progressbar"');
        expect(html).toContain('aria-valuenow="79"');
        expect(html).toContain('aria-valuemin="0"');
        expect(html).toContain('aria-valuemax="100"');
        expect(html).toContain("width:78.5%");
        expect(html).toContain("The Princess Margaret Cancer Foundation");
    });

    it("clamps progressbar fill at 100% when fundraising exceeds goal", () => {
        const html = renderToStaticMarkup(
            createElement(QuestToConquerCancerCard, {
                campaign: { count: 125_000, goal: 100_000 },
            }),
        );

        expect(html).toContain("$125,000 / $100,000");
        expect(html).toContain("125.0%");
        expect(html).toContain('aria-valuenow="100"');
        expect(html).toContain("width:100%");
    });

    it("renders ArchimedeaSummaryRow modifier total including variants[].risks, deviations, and personalModifiers", () => {
        const modernHtml = renderToStaticMarkup(
            createElement(ArchimedeaSummaryRow, {
                now: Date.parse("2026-12-21T00:00:00Z"),
                isOpen: false,
                onToggleOpen: () => {},
                arch: {
                    id: "arch-deep-1",
                    tag: "CT_LAB",
                    endDate: "2026-12-28T00:00:00Z",
                    expired: false,
                    variants: [
                        {
                            node: "Munio (Deimos)",
                            type: "Mirror Defense",
                            modifier: "Hostile Regeneration",
                            risks: [{ tag: "Bold Venture" }, { tag: "Devil's Bargain" }],
                        },
                        {
                            node: "Persto (Deimos)",
                            type: "Survival",
                            modifier: "Parasitic Towers",
                            risks: [{ tag: "Shielded Foes" }],
                        },
                        {
                            node: "Cambire (Deimos)",
                            type: "Alchemy",
                            modifier: "Volatile Grenades",
                            risks: [{ tag: "Accelerated Enemies" }, { tag: "Explosive Potential" }],
                        },
                    ],
                    personalModifiers: [
                        { tag: "Gear Embargo" },
                        { tag: "Powerless" },
                        { tag: "Framecurse" },
                        { tag: "Knifestep" },
                    ],
                    deviations: [],
                    risks: [],
                },
            }),
        );

        expect(modernHtml).toContain("Deep Archimedea");
        expect(modernHtml).toContain("Mirror Defense · Survival · Alchemy (12 mods)");

        const legacyHtml = renderToStaticMarkup(
            createElement(ArchimedeaSummaryRow, {
                now: Date.parse("2026-12-21T00:00:00Z"),
                isOpen: false,
                onToggleOpen: () => {},
                arch: {
                    id: "arch-hex-1",
                    tag: "CT_HEX",
                    endDate: "2026-12-28T00:00:00Z",
                    expired: false,
                    variants: [{ node: "Effervo", type: "Assassination", modifier: "IgnoredDup" }],
                    personalModifiers: [{ tag: "Powerless" }],
                    deviations: [{ tag: "Dev A" }, { tag: "Dev B" }],
                    risks: [{ tag: "Top Risk" }],
                },
            }),
        );

        expect(legacyHtml).toContain("Assassination (4 mods)");
    });
});
