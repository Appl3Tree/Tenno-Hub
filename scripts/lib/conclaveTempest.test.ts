import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { SY } from "../../src/domain/ids/syndicateIds";
import { getCompactFarmingRouteAccess, type CompactFarmingRouteAccess } from "../../src/domain/items/compactFarmingRouteAccess";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditConclaveTempest, type ConclaveTempestCrosswalkEntry } from "./conclaveTempest";

const readGzip = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const { entries: crosswalk }: { entries: ConclaveTempestCrosswalkEntry[] } =
    readGzip("scripts/data/acquisition-overhaul/conclave-tempest-crosswalk.v1.auto.json.gz");
const routes: AcquisitionRoute[] = readGzip("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;

describe("Conclave Tempest acquisitions", () => {
    it("reconciles vendor projections and retains separate one-time choices", () => {
        auditConclaveTempest(routes, crosswalk);
        const { ConclaveSyndicate } = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportSyndicates.json", "utf8")) as {
            ConclaveSyndicate: { favours: Array<{ storeItem: string; requiredLevel: number; standingCost: number; creditsCost: number; rankUpReward: boolean }> };
        };
        const offers = ConclaveSyndicate.favours.filter(offer => offer.requiredLevel === 3);
        const byStorePath = new Map(offers.map(offer => [offer.storeItem, offer]));
        const promotions = routes.filter(r => r.id.startsWith("route:conclave-tempest-promotion/"));
        const promotionItems = new Set(promotions.map(r => r.rewardItemId));
        const targets = new Map(routes.filter(r => r.sourceId === "data:vendor/syndicate/conclave").map(r => [r.id, r]));
        expect(crosswalk).toHaveLength(offers.length);
        expect(promotions).toHaveLength(offers.filter(offer => offer.rankUpReward).length);
        for (const entry of crosswalk) {
            const vendor = targets.get(entry.targetId)!;
            const storePath = vendor.rewardItemId.replace(/^(mods|items):\/Lotus\//, "/Lotus/StoreItems/");
            const offer = byStorePath.get(storePath)!;
            expect(offer.creditsCost).toBe(0);
            expect(vendor.evidence).toContainEqual(expect.objectContaining({ source: "public-export", confidence: "verified",
                recordPath: storePath, locator: `ExportSyndicates.json#ConclaveSyndicate.favours[${storePath}]` }));
            expect(classifyRouteAvailability(vendor)).toBe("permanent");
            expect(vendor.prerequisites).toEqual([{ kind: "syndicate-rank", id: SY.CONCLAVE, minimum: 3 }]);
            expect(vendor.costs).toEqual([{ currencyId: "currency:standing/conclave", amount: offer.standingCost }]);
            expect(promotionItems.has(vendor.rewardItemId)).toBe(offer.rankUpReward);
        }
    });

    it("does not mark unknown promotion claims as available farming sources", () => {
        const access: CompactFarmingRouteAccess = JSON.parse(readFileSync("src/data/_generated/farming-route-access.v2.auto.json", "utf8"));
        for (const choice of routes.filter(r => r.sourceId === "data:conclave/tempest")) {
            expect(classifyRouteAvailability(choice), choice.rewardAlias.value).toBe("unknown");
            expect(getCompactFarmingRouteAccess(access, choice.rewardItemId, choice.sourceId))
                .toMatchObject([{ availability: "unknown" }]);
        }
    });

    it("rejects a valid purchase attached to a different listing and a repeatable promotion", () => {
        const entry = crosswalk.find(e => e.original.rewardAlias.value === "Power of Three")!;
        const other = crosswalk.find(e => e.original.rewardAlias.value === "Singularity")!;
        const otherTable = routes.find(r => r.id === other.targetId)!.context.tableId;
        const relabelled = routes.map(r => r.id === entry.targetId ? { ...r, context: { ...r.context, tableId: otherTable } } : r);
        expect(() => auditConclaveTempest(relabelled, crosswalk)).toThrow("Invalid Conclave crosswalk: Power of Three");

        const repeatable = routes.map(r => r.sourceId === "data:conclave/tempest" && r.rewardItemId === entry.original.rewardItemId
            ? { ...r, repeatability: "repeatable" as const } : r);
        expect(() => auditConclaveTempest(repeatable, crosswalk)).toThrow("Invalid Conclave crosswalk: Power of Three");
    });
});
