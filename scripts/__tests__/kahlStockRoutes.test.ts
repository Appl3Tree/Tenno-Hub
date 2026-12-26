import { describe, expect, it } from "vitest";
import { auditKahlStockRoutes, BREAK_NARMER_SOURCE_ID, buildKahlStockRoutes, KAHL_STOCK_ID } from "../lib/kahlStockRoutes";

const catalog = { [KAHL_STOCK_ID]: {} };

describe("Kahl's Garrison Stock (KahlCreds) acquisition", () => {
    it("publishes the weekly Stock cap without treating it as a per-challenge quantity", () => {
        const [route] = buildKahlStockRoutes(catalog);
        expect(route).toMatchObject({
            sourceId: BREAK_NARMER_SOURCE_ID, sourceKind: "mission", repeatability: "weekly", quantityMin: null, quantityMax: null,
            context: { availabilityWindow: "Up to 105 Stock across the weekly bonus challenges" },
            chance: { kind: "known", value: 1, semantics: "guaranteed" },
            prerequisites: [{ kind: "quest", id: "quest_veilbreaker" }],
            evidence: [
                expect.objectContaining({ locator: "Stock#Acquisition", field: expect.stringContaining("105 Stock is obtainable per week") }),
                expect.objectContaining({ locator: "Break Narmer#Lead", field: expect.stringContaining("requires completion of the [[Veilbreaker]] quest") }),
            ],
        });
        expect(() => auditKahlStockRoutes([{ ...route!, quantityMin: 15, quantityMax: 105 }], catalog)).toThrow("Kahl Stock acquisition changed");
    });
});
