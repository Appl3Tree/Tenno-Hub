import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { reconcileProductionAcquisition } from "../lib/reconcileProductionAcquisition";
import { ETERNA_ID, reconcileEternaRelic } from "../lib/eternaRelicAcquisition";

const evidence = { source: "alecaframe" as const, dataset: "json/Relics.json", confidence: "verified" as const };
const opening: AcquisitionRoute = { id: "test", rewardItemId: "mods:/Lotus/Test",
    rewardAlias: { value: "Lohk", scope: "exact-source", sourceDataset: evidence.dataset, rationale: "test", evidence },
    sourceId: "data:alecaframe-test", sourceKind: "relic",
    context: { baseRelicId: ETERNA_ID, refinement: "intact", variant: "Requiem Eterna Relic" },
    quantityMin: null, quantityMax: null, chance: { kind: "known", value: 0.095, semantics: "table-slot" },
    inputDisposition: "known", inputs: [{ itemId: ETERNA_ID, count: 1 }], costsDisposition: "none", costs: [],
    prerequisitesDisposition: "unknown", prerequisites: [], availability: "unknown", evidence: [evidence] };

describe("Requiem Eterna", () => {
    it("uses the official equal odds without a refinement and preserves the exact input", () => {
        const routes = reconcileEternaRelic([opening], { [ETERNA_ID]: {} });
        expect(routes[0]).toMatchObject({ sourceId: "data:relic/requiem/eterna", context: { refinement: "unrefinable" },
            chance: { kind: "known", value: 0.125 }, inputs: [{ itemId: ETERNA_ID, count: 1 }] });
        expect(routes.find(route => route.sourceId === "data:market/platinum")).toMatchObject({
            quantityMin: 6, costs: [{ currencyId: "currency:platinum", amount: 85 }] });
        expect(routes.filter(route => route.sourceKind === "enemy")).toHaveLength(2);
        expect(reconcileEternaRelic(routes, { [ETERNA_ID]: {} })).toHaveLength(routes.length);
    });
    it("merges the flattened and exact-source views of the same opening", () => {
        const flattened = { ...opening, id: "flattened", sourceId: "data:relic/requiem/eterna",
            context: { tableId: "relics/Requiem/ETERNA/intact", refinement: "intact" as const } };
        const routes = reconcileEternaRelic([opening, flattened], { [ETERNA_ID]: {} });
        const merged = reconcileProductionAcquisition(routes).routes.filter(route => route.sourceId === "data:relic/requiem/eterna");
        expect(merged).toHaveLength(1);
        expect(merged[0]).toMatchObject({ chance: { value: 0.125 }, context: { baseRelicId: ETERNA_ID, refinement: "unrefinable" } });
    });
    it("does not rewrite another relic or a similarly named source", () => {
        const unrelated = { ...opening, context: { ...opening.context, baseRelicId: "items:/Lotus/Other" } };
        expect(reconcileEternaRelic([unrelated], {})[0]).toEqual(unrelated);
        expect(reconcileEternaRelic([unrelated], { [ETERNA_ID]: {} })[0]).toEqual(unrelated);
    });
});
