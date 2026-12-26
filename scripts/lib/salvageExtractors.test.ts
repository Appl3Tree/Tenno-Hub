import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { auditSalvageExtractors, buildSalvageExtractorReviews } from "./salvageExtractors";

const { acquisitionRoutes }: { acquisitionRoutes: AcquisitionRoute[] } =
    JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8"));
const routes = acquisitionRoutes.filter(r => r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/Salvage"
    && r.sourceId.startsWith("data:extractor/"));
const marsTitan = routes.find(r => r.sourceId === "data:extractor/mars" && r.context.variant === "Titan Extractor")!;
const sample = { source: "warframe-wiki", sourceUrl: "https://wiki.warframe.com/w/Extractor?oldid=2834359",
    field: "Observed Titan extraction sample, not an exact rate or guaranteed range", confidence: "inferred" };

describe("Salvage extractor evidence", () => {
    it("retains the Titan observations as evidence, not as a normalized selection rate or yield", () => {
        auditSalvageExtractors(routes);
        expect(buildSalvageExtractorReviews(routes).map(review => review.sourceId).sort()).toEqual([
            "data:extractor/jupiter", "data:extractor/jupiter", "data:extractor/kuva-fortress", "data:extractor/kuva-fortress",
            "data:extractor/mars", "data:extractor/mars", "data:extractor/sedna", "data:extractor/sedna",
        ]);
        for (const route of routes) {
            expect(route).toMatchObject({ chance: { kind: "unknown", reasonCode: "not-published" }, quantityMin: null, quantityMax: null });
            if (route.context.variant === "Titan Extractor") expect(route.evidence).toContainEqual(expect.objectContaining(sample));
            else expect(route.evidence).not.toContainEqual(expect.objectContaining({ field: sample.field }));
        }
    });

    it("rejects a sample asserted as a rate, and a route that loses its sample evidence", () => {
        const withTitanRate = routes.map(r => r === marsTitan
            ? { ...r, chance: { kind: "known" as const, semantics: "table-slot" as const, value: 0.67 } } : r);
        expect(() => auditSalvageExtractors(withTitanRate)).toThrow("Invalid Salvage extractor: mars/Titan Extractor");
        const withoutSample = routes.map(r => r === marsTitan
            ? { ...r, evidence: r.evidence.filter(e => e.field !== sample.field) } : r);
        expect(() => auditSalvageExtractors(withoutSample)).toThrow("Invalid Salvage extractor: mars/Titan Extractor");
    });
});
