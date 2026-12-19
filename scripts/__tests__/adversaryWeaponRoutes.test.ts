import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { NormalizedAcquisitionRoutesSchema } from "../../src/domain/items/normalizedFarmingData";
import {
    ADVERSARY_WEAPON_NAMES, CORRUPTED_HOLOKEY_ID, ERGO_SOURCE_ID, KUVA_SOURCE_ID, SISTER_SOURCE_ID,
    auditAdversaryWeaponRoutes, buildAdversaryWeaponRoutes,
} from "../lib/adversaryWeaponRoutes";

const published = NormalizedAcquisitionRoutesSchema.parse(
    JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")),
).acquisitionRoutes;

describe("adversary weapon acquisition routes", () => {
    it("builds one exact direct route for every current obtainability gap", () => {
        const routes = buildAdversaryWeaponRoutes(FULL_CATALOG.recordsById);
        expect(routes).toHaveLength(37);
        expect(new Set(routes.map((route) => FULL_CATALOG.recordsById[route.rewardItemId]?.displayName))).toEqual(new Set(ADVERSARY_WEAPON_NAMES));
        expect(routes.every((route) => route.quantityMin === 1 && route.quantityMax === 1)).toBe(true);
        expect(routes.every((route) => route.chance.kind === "known" && route.chance.value === 1 && route.chance.semantics === "guaranteed")).toBe(true);
        expect(routes.every((route) => route.inputDisposition === "none" && route.inputs.length === 0)).toBe(true);
        expect(routes.filter((route) => route.sourceId === ERGO_SOURCE_ID).every((route) =>
            route.sourceKind === "vendor" && route.costsDisposition === "known" && route.costs.length === 1
            && route.costs[0]?.currencyId === CORRUPTED_HOLOKEY_ID && route.costs[0]?.amount === 40
            && route.prerequisites.some((prerequisite) => prerequisite.id === "activity_void_storms")
            && classifyRouteAvailability(route) === "rotational")).toBe(true);
        expect(routes.filter((route) => route.sourceId === KUVA_SOURCE_ID).every((route) =>
            route.sourceKind === "other" && route.costsDisposition === "none"
            && route.prerequisites.some((prerequisite) => prerequisite.id === "activity_kuva_lich")
            && classifyRouteAvailability(route) === "permanent")).toBe(true);
        expect(routes.filter((route) => route.sourceId === SISTER_SOURCE_ID).every((route) =>
            route.sourceKind === "other" && route.costsDisposition === "none"
            && route.prerequisites.some((prerequisite) => prerequisite.id === "activity_sister_of_parvos")
            && classifyRouteAvailability(route) === "permanent")).toBe(true);
    });

    it("audits the generated route set and retains official plus Wiki evidence", () => {
        expect(() => auditAdversaryWeaponRoutes(published, FULL_CATALOG.recordsById)).not.toThrow();
        for (const route of published.filter((candidate) => candidate.id.startsWith("route:adversary-weapon/"))) {
            expect(route.evidence.some((evidence) => evidence.source === "official" && evidence.confidence === "verified")).toBe(true);
            expect(route.evidence.some((evidence) => evidence.source === "warframe-wiki" && evidence.confidence === "verified")).toBe(true);
        }
    });

    it("fails closed when an identity, source, cost, or prerequisite changes", () => {
        const expected = buildAdversaryWeaponRoutes(FULL_CATALOG.recordsById);
        expect(() => auditAdversaryWeaponRoutes(expected.map((route, index) => index === 0
            ? { ...route, quantityMin: 2 } : route), FULL_CATALOG.recordsById)).toThrow("Adversary weapon route changed");
        expect(() => auditAdversaryWeaponRoutes(expected.map((route, index) => index === 1
            ? { ...route, sourceId: "data:lich/changed" } : route), FULL_CATALOG.recordsById)).toThrow("Adversary weapon route changed");
        expect(() => auditAdversaryWeaponRoutes(expected.slice(1), FULL_CATALOG.recordsById)).toThrow("Adversary weapon route count changed");
    });
});
