import { auditRegionalResourceFacts } from "../lib/auditRegionalResourceFacts";
import { describe, expect, it } from "vitest";
import { FULL_CATALOG_BASE } from "../../src/domain/catalog/loadFullCatalog";
import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { buildPlanetaryResourceRoutes } from "../lib/planetaryResourceRoutes";

describe("regional resource table", () => {
    it("expands documented resources across ordinary nodes without treating table rates as per-kill rates", () => {
        const routes = buildPlanetaryResourceRoutes(FULL_CATALOG_BASE.recordsById, SOURCE_INDEX_BASE);
        expect(() => auditRegionalResourceFacts(routes)).not.toThrow();
        expect(() => auditRegionalResourceFacts([...routes, routes[0]!])).toThrow("Duplicate regional pickup");
        const venus = routes.filter(row => row.context.locationLabel === "Venus");
        expect(venus.length).toBeGreaterThan(0);
        expect(venus.every(row => row.chance.kind === "unknown")).toBe(true);
        const ferrite = routes.filter(row => row.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Ferrite");
        expect(new Set(ferrite.map(row => row.context.locationLabel))).toEqual(
            new Set(["Mercury", "Earth", "Lua", "Neptune", "Void", "Zariman"]));
        const nano = routes.filter(row => row.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Nanospores");
        expect(new Set(nano.map(row => row.context.locationLabel))).toEqual(new Set(["Deimos", "Saturn", "Neptune", "Eris"]));
        expect(nano.every(row => row.quantityMin === 150 && row.quantityMax === 200 && row.chance.kind === "conditional")).toBe(true);
        const chance = nano.find(row => row.context.locationLabel === "Neptune")?.chance;
        expect(chance).toMatchObject({ kind: "conditional", trigger: { kind: "unknown" } });
        if (chance?.kind === "conditional") expect(chance.value).toBeCloseTo(0.2211);
        expect(new Set(routes.map(row => row.id)).size).toBe(routes.length);
    });
});
