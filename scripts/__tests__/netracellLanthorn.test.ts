import { describe, expect, it } from "vitest";
import { auditNetracellLanthorn, buildNetracellLanthorn, buildNetracellLanthornReviews } from "../lib/netracellLanthorn";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { describeAcquisitionRouteTitle } from "../../src/components/acquisition/acquisitionPresentation";
import type { OfficialRow } from "../lib/officialDropTables";

const source = "data:additionalitembyavatar/entrati-netracell-coffer";
const item = "items:/Lotus/Types/Gameplay/Zariman/Resources/ZarimanMiscItemB";
const row: OfficialRow = { sourceId: source, section: "Additional Item Drops by Source", label: "Entrati Lanthorn", chance: 1, trigger: 1 };
const catalog = { [item]: {} }, sources = { [source]: {} };

describe("Netracell Lanthorn", () => {
    it("preserves the guaranteed coffer resource and its access conditions", () => {
        const { route, coveredRowIndex } = buildNetracellLanthorn([row], catalog, sources);
        expect(coveredRowIndex).toBe(0);
        expect(route).toMatchObject({ rewardItemId: item, quantityMin: 1, quantityMax: 1,
            context: { stageLabel: "Open the Netracell coffer", availabilityWindow: "Lanthorn also drops after the weekly reward cap" },
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisites: [{ kind: "quest", id: "quest_whispers_in_the_walls" }],
            evidence: [expect.objectContaining({ sourceRevision: "revid:2827118", locator: "Entrati Lanthorn#Acquisition",
                field: expect.stringContaining("after the limit of 5 weekly runs") }),
            expect.objectContaining({ source: "official", locator: expect.stringContaining("Entrati Netracell Coffer"),
                field: expect.stringContaining("Additional Item Drop Chance: 100.00%") })],
        });
        expect(classifyRouteAvailability(route)).toBe("permanent");
        expect(describeAcquisitionRouteTitle(route)).toBe("Netracells, Sanctum Anatomica");
        expect(buildNetracellLanthornReviews([route])).toHaveLength(1);
        expect(() => auditNetracellLanthorn([route], [row], catalog, sources)).not.toThrow();
        expect(() => auditNetracellLanthorn([{ ...route, quantityMin: 2 }], [row], catalog, sources)).toThrow();
        expect(() => auditNetracellLanthorn([{ ...route, evidence: [route.evidence[0]!] }], [row], catalog, sources)).toThrow();
    });
    it("rejects missing, duplicated or changed official rows", () => {
        expect(() => buildNetracellLanthorn([], catalog, sources)).toThrow();
        expect(() => buildNetracellLanthorn([row, row], catalog, sources)).toThrow();
        expect(() => buildNetracellLanthorn([{ ...row, chance: .5 }], catalog, sources)).toThrow();
    });
});
