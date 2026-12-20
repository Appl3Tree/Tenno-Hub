import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import LiveActivitiesCard from "../LiveActivitiesCard";
import type { DashboardData } from "../useDashboardData";

describe("LiveActivitiesCard", () => {
    it("renders active Deep (CT_LAB) and Temporal (CT_HEX) Archimedea rows with quick-complete toggles", () => {
        const now = Date.parse("2026-12-19T12:00:00.000Z");
        const data = {
            now,
            doneWorldStateActivityInstances: [],
            opportunities: [],
            circuit: { normalChoices: [], hardChoices: [] },
            worldData: {
                sortie: null,
                archonHunt: null,
                arbitration: null,
                steelPath: null,
                archimedeas: [
                    {
                        tag: "CT_LAB",
                        endDate: "2026-12-21T12:00:00.000Z",
                        expired: false,
                        variants: [
                            { type: "Alchemy", node: "Cambire", modifier: "", modifierDescription: "", risks: [] },
                        ],
                    },
                    {
                        tag: "CT_HEX",
                        endDate: "2026-12-21T12:00:00.000Z",
                        expired: false,
                        variants: [
                            { type: "Legacyte Harvest", node: "Höllvania", modifier: "", modifierDescription: "", risks: [] },
                        ],
                    },
                    {
                        tag: "CT_LAB",
                        endDate: "2026-12-18T12:00:00.000Z",
                        expired: false,
                        variants: [],
                    },
                ],
            },
        } as unknown as DashboardData;

        const html = renderToStaticMarkup(createElement(LiveActivitiesCard, { data }));
        expect(html).toContain("Deep Archimedea");
        expect(html).toContain("Temporal Archimedea");
        expect(html).toContain("Mark Deep Archimedea completed");
        expect(html).toContain("Mark Temporal Archimedea completed");
        expect(html).toContain("2d 0h");
    });
});
