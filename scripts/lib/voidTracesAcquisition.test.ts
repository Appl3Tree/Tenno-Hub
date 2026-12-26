import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditVoidTraces, buildVoidTracesReviews, VOID_TRACES } from "./voidTracesAcquisition";

const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes.filter(r => r.rewardItemId === VOID_TRACES);
const varzia = "data:vendor/relay/varzia";
const fissure = "data:activity/void-fissure";
const squadSelection = fissure + "/relic-selection";
const vault = "data:container/deimos/isolation-vault";

describe("Void Traces acquisition", () => {
    it("publishes exactly seven methods, with one evergreen 5-for-1 Aya offer retaining its Relay gate", () => {
        auditVoidTraces(routes);
        expect(buildVoidTracesReviews(routes).map(review => review.sourceId).sort()).toEqual([
            fissure, squadSelection, vault, "data:transient/extended-granum-void", "data:transient/granum-void",
            "data:transient/nightmare-granum-void", varzia,
        ]);
        const offer = routes.find(r => r.sourceId === varzia)!;
        expect(offer).toMatchObject({ id: "route:void-traces/varzia-aya", quantityMin: 5, quantityMax: 5,
            costs: [{ currencyId: "items:/Lotus/Types/Items/MiscItems/SchismKey", amount: 1 }],
            prerequisites: [{ kind: "other", id: PR.HUB_RELAY }] });
        expect(classifyRouteAvailability(offer)).toBe("permanent");
    });

    it("keeps no-relic Reactant rewards separate from relic owner bonus payouts", () => {
        const reactant = routes.find(r => r.sourceId === fissure)!;
        const selection = routes.find(r => r.sourceId === squadSelection)!;
        expect(reactant).toMatchObject({ quantityMin: 6, quantityMax: 30, inputDisposition: "none", inputs: [] });
        expect(selection).toMatchObject({ quantityMin: 5, quantityMax: 5, inputDisposition: "partially-known", inputs: [] });
        expect(classifyRouteAvailability(reactant)).toBe("rotational");
        expect(classifyRouteAvailability(selection)).toBe("rotational");
        const changed = routes.map(r => r === selection
            ? { ...r, context: { ...r.context, stageLabel: "Receive 5 per squadmate in the Fissure." } } : r);
        expect(() => auditVoidTraces(changed)).toThrow("Void Traces alternative methods changed: " + squadSelection);
    });

    it("does not invent an Isolation Vault container probability", () => {
        const container = routes.find(r => r.sourceId === vault)!;
        expect(container).toMatchObject({ quantityMin: null, quantityMax: null, chance: { kind: "unknown", reasonCode: "not-published" } });
        const changed = routes.map(r => r === container
            ? { ...r, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const } } : r);
        expect(() => auditVoidTraces(changed)).toThrow("Void Traces alternative methods changed: " + vault);
    });

    it("rejects publishing a second projection of the same Varzia offer", () => {
        const offer = routes.find(r => r.id === "route:void-traces/varzia-aya")!;
        expect(() => auditVoidTraces([...routes, { ...offer, id: "route:duplicate-varzia-aya" }]))
            .toThrow("Duplicate Void Traces source: " + varzia);
    });
});
