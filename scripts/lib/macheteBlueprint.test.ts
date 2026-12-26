import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { PR } from "../../src/domain/ids/prereqIds";
import { AcquisitionRouteSchema, type AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { acquisitionRouteGroup } from "../../src/components/acquisition/acquisitionPresentation";
import { auditMacheteBlueprint, macheteBlueprintId, reconcileMacheteBlueprint } from "./macheteBlueprint";
import prior from "../data/acquisition-overhaul/machete-review-migration.v1.json";

const { acquisitionRoutes }: { acquisitionRoutes: AcquisitionRoute[] } =
    JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"));
const methods = acquisitionRoutes.filter(r => r.rewardItemId === macheteBlueprintId);
const tribute = methods.find(r => r.sourceId === "data:system/daily-tribute")!;

describe("Machete blueprint", () => {
    it("keeps the retired sale separate from the conditional current methods", () => {
        auditMacheteBlueprint(methods);
        expect(classifyRouteAvailability(methods.find(r => r.sourceId === "data:market/credits")!)).toBe("retired");
        expect(methods.find(r => r.sourceId === "data:vendor/simaris")?.context.variant).toContain("after obtaining Machete");
        expect(tribute.context.stageLabel).toContain("before first acquisition");
    });
    it("keeps the first-acquisition login reward in the limited group", () => {
        expect(acquisitionRouteGroup(tribute)).toBe("limited");
    });
    it("records the first-acquisition unlock on the prior Simaris route", () => {
        const reviewed = prior.migrations.flatMap(m => m.previousRoutes.map(route => AcquisitionRouteSchema.parse(route)));
        const purchase = reconcileMacheteBlueprint(reviewed).find(r => r.sourceId === "data:vendor/simaris");
        expect(purchase).toMatchObject({ prerequisitesDisposition: "known", prerequisites: [
            { kind: "other", id: PR.HUB_RELAY }, { kind: "other", id: "previously_obtained_machete" },
        ] });
    });
    it("rejects the wrong login trigger or missing blueprint-form evidence", () => {
        const wrongStage = methods.map(r => r === tribute ? { ...r, context: { stageLabel: "Day 100 milestone" } } : r);
        expect(() => auditMacheteBlueprint(wrongStage)).toThrow("Review Machete first-acquisition login reward");
        const missingProof = methods.map(r => r === tribute ? { ...r, evidence: r.evidence.filter(e => e.locator !== "Machete#Patch_History") } : r);
        expect(() => auditMacheteBlueprint(missingProof)).toThrow("Review Machete first-acquisition login reward");
    });
    it("rejects a missing acquisition method", () => {
        expect(() => auditMacheteBlueprint(methods.filter(r => r.sourceId !== "data:vendor/simaris")))
            .toThrow("Review Machete acquisition methods");
    });
});
