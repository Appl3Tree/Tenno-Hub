import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { auditSalvageExtractors, buildSalvageExtractorReviews } from "./salvageExtractors";

describe("Salvage extractor evidence", () => {
    it("keeps Titan observations separate from unpublished selection rates", () => {
        const routes: AcquisitionRoute[] = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes;
        auditSalvageExtractors(routes);
        const reviews = buildSalvageExtractorReviews(routes);
        expect(reviews).toHaveLength(8);
        const selected = routes.filter(r => reviews.some(review => review.routeIds.includes(r.id)));
        expect(selected.filter(r => r.context.variant === "Titan Extractor").every(r =>
            r.chance.kind === "unknown" && r.chance.reason.includes("100 Titan deployments"))).toBe(true);
        expect(selected.every(r => r.quantityMin === null && r.quantityMax === null)).toBe(true);
    });
});
