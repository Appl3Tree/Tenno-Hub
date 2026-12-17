import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { reconcileRequiemRelics } from "../lib/requiemRelicAcquisition";

const root = "items:/Lotus/Types/Game/Projections/T5VoidProjectionImmortal";
const evidence = { source: "alecaframe" as const, dataset: "Relics", confidence: "verified" as const };
function opening(): AcquisitionRoute {
    return { id: "test", rewardItemId: "items:/Lotus/Types/Items/MiscItems/Kuva",
        rewardAlias: { value: "1200X Kuva", scope: "exact-source", sourceDataset: "Relics", rationale: "Test", evidence },
        sourceId: "data:alecaframe-relic-test", sourceKind: "relic",
        context: { baseRelicId: root + "ABronze", refinement: "intact", variant: "Requiem I Intact" },
        quantityMin: 1200, quantityMax: 1200, chance: { kind: "known", value: 0.2533, semantics: "table-slot" },
        inputDisposition: "known", inputs: [{ itemId: root + "ABronze", count: 1 }],
        costsDisposition: "none", costs: [], prerequisitesDisposition: "unknown", prerequisites: [],
        availability: "unknown", evidence: [evidence] };
}
describe("legacy Requiem relics", () => {
    it("preserves the exact opening input and registers the current vendor alternative", () => {
        const input = opening();
        const catalog = Object.fromEntries(["ABronze", "BBronze", "CBronze", "DBronze"].map(s => [root + s, {}]));
        catalog["items:/Lotus/Types/Items/MiscItems/RivenFragment"] = {};
        const result = reconcileRequiemRelics([input], catalog);
        expect(result[0]).toMatchObject({ sourceId: "data:relic/requiem/i", inputs: input.inputs, availability: "available" });
        expect(result.slice(1)).toHaveLength(4);
        expect(result[1]).toMatchObject({ sourceId: "data:vendor/iron-wake/palladino",
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/RivenFragment", amount: 10 }],
            prerequisites: [{ kind: "quest", id: "quest_chains_of_harrow" }] });
        expect(reconcileRequiemRelics(result, catalog)).toHaveLength(5);
    });
    it("does not alias an unrelated relic with a similar label", () => {
        const input = opening();
        input.context.baseRelicId = root + "BBronze";
        expect(reconcileRequiemRelics([input], {})[0]).toEqual(input);
    });
});
