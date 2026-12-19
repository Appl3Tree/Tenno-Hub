import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CORE_RESOURCE_IDS, isCompleteCoreRoute, validateBoundedReviewLedger, type BoundedCertification } from "../lib/boundedAcquisitionCertifications";
import { researchFingerprint } from "../lib/researchFingerprint";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

type Certification = {
    itemId: string;
    scope?: string;
    routeIds?: string[];
    excludedRoutes?: Array<{ routeId: string; disposition: string }>;
};

describe("bounded player-impact acquisition certification", () => {
    const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
    const certifications = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/item-certifications.v1.json", "utf8")) as { items: Certification[] };
    const ledger = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/bounded-resource-review-ledger.v1.json", "utf8"));

    it("keeps every named core resource reviewed, with excluded routes explicit", () => {
        expect(ledger.core.map((entry: { itemId: string }) => entry.itemId)).toEqual([...CORE_RESOURCE_IDS]);
        for (const itemId of CORE_RESOURCE_IDS) {
            const itemRoutes = routes.filter(route => route.rewardItemId === itemId).sort((a, b) => a.id.localeCompare(b.id));
            const certificate = certifications.items.find(entry => entry.itemId === itemId);
            const complete = itemRoutes.filter(isCompleteCoreRoute);
            const excluded = itemRoutes.filter(route => !isCompleteCoreRoute(route));
            expect(ledger.core.find((entry: { itemId: string }) => entry.itemId === itemId)).toMatchObject({
                routeFingerprint: researchFingerprint(itemRoutes), completeRouteCount: complete.length, excludedRouteCount: excluded.length,
            });
            expect(complete.length).toBeGreaterThan(0);
            expect(certificate?.scope).toBe("bounded-core-resource");
            expect(certificate?.routeIds).toHaveLength(complete.length);
            expect(certificate?.excludedRoutes).toHaveLength(excluded.length);
            expect(certificate?.excludedRoutes?.every(entry => entry.disposition.length > 0)).toBe(true);
        }
    });

    it("certifies only relic-only projections and preserves the Void Fissure refinement boundary", () => {
        const relicCertificates = certifications.items.filter(entry => entry.scope === "relic-opening");
        expect(relicCertificates).toHaveLength(ledger.relicOpening.itemCount);
        expect(ledger.relicOpening.routeCount).toBeGreaterThan(relicCertificates.length);
        for (const certificate of relicCertificates) {
            const itemRoutes = routes.filter(route => route.rewardItemId === certificate.itemId);
            expect(itemRoutes.every(route => route.sourceKind === "relic")).toBe(true);
            expect(itemRoutes.every(route => route.quantityMin === 1 && route.quantityMax === 1
                && route.chance.kind === "known" && route.prerequisites.some(gate => gate.id === "activity/void-fissure"))).toBe(true);
        }
        validateBoundedReviewLedger(ledger, routes, certifications.items as BoundedCertification[]);
    });
});
