import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { buildAcquisitionSemanticReview } from "./acquisitionSemanticReview";
import { auditSimarisVendorAliases, readSimarisVendorAliasCrosswalk, reconcileSimarisVendorAliases } from "./reconcileSimarisVendorAliases";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
describe("semantic acquisition review", () => {
    it("removes only the archived generic Simaris projection and keeps the priced offer", () => {
        const crosswalk = readSimarisVendorAliasCrosswalk(), entry = crosswalk.entries[0]!;
        auditSimarisVendorAliases(routes, crosswalk);
        const targets = crosswalk.entries.map(e => routes.find(r => r.id === e.retainedId)!);
        const reconciled = reconcileSimarisVendorAliases([...targets, entry.removed], crosswalk);
        expect(reconciled).toHaveLength(28);
        expect(reconciled.some(r => r.id === entry.retainedId)).toBe(true);
    });
    it("separates quantity differences and flags overlapping projections", () => {
        const a = routes[0]!;
        const b = {...a, id: "test:second", quantityMin: 2, quantityMax: 2};
        const first = {...a, quantityMin: 1, quantityMax: 1};
        expect(buildAcquisitionSemanticReview([first, b]).counts.differentQuantityGroups).toBe(1);
        expect(buildAcquisitionSemanticReview([first, {...first, id: "test:duplicate"}]).counts.unresolvedContextGroups).toBe(1);
    });
});
