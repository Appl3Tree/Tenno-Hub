import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { TAU_COLEOPTERA_ID, TAU_SPECIMEN_BASE_ID } from "../../src/domain/items/tauSpecimenIdentity";
import { FULL_CATALOG } from "../../src/domain/catalog/loadFullCatalog";
import { getCanonicalCatalogId } from "../../src/domain/catalog/catalogIdentity";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { getSpoilerRegionForCatalogItem, getSpoilerRegionForSource } from "../../src/domain/logic/farmingPlannerAccess";
import { auditTauSpecimen, buildTauSpecimenReviews, validateTauSpecimenSource } from "../lib/tauSpecimenIdentity";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";

const readGzip = (file: string) => JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
const routes: AcquisitionRoute[] = readGzip("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const rows: OfficialRow[] = readGzip("scripts/data/official-drop-rows.v1.json.gz").rows;
describe("Tau specimen identities", () => {
    it("keeps the generic imported ID as an alias of the named specimen", () => {
        const source = JSON.parse(readFileSync("external/warframe-items/raw/Misc.json", "utf8"));
        expect(() => validateTauSpecimenSource(source)).not.toThrow();
        expect(() => validateTauSpecimenSource(source.filter((r: { uniqueName: string }) => !r.uniqueName.endsWith("HMSyndicateMedallionA")))).toThrow();
        expect(FULL_CATALOG.recordsById[TAU_SPECIMEN_BASE_ID]?.displayAliasOf).toBe(TAU_COLEOPTERA_ID);
        expect(getCanonicalCatalogId(TAU_SPECIMEN_BASE_ID)).toBe(TAU_COLEOPTERA_ID);
    });
    it("preserves the six published contexts and gates them on Tau", () => {
        expect(() => auditTauSpecimen(routes, rows)).not.toThrow();
        const specimen = routes.filter(r => r.rewardItemId === TAU_COLEOPTERA_ID);
        expect(buildTauSpecimenReviews(specimen)).toHaveLength(6);
        expect(specimen.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(getSpoilerRegionForCatalogItem(TAU_COLEOPTERA_ID)).toBe("tau");
        expect(getSpoilerRegionForSource("data:resourcebyavatar/sandstorm-commander")).toBe("tau");
    });
});
