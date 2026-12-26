import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { SY } from "../../src/domain/ids/syndicateIds";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { auditQorvexBlueprints, qorvexBlueprints } from "./qorvexBlueprints";

const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes as AcquisitionRoute[];
const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8")) as {
    rows: Array<{sourceId: string; label: string; chance: number; stage?: string}>; sha256: string };
describe("Qorvex acquisitions", () => {
    it("keeps one source per bounty and the distinct quest and vendor routes", () => {
        auditQorvexBlueprints(routes, readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json"), official.rows, official.sha256);
        for (const entry of qorvexBlueprints) {
            const current = routes.filter(r => r.rewardItemId === "items:/Lotus/Types/Recipes/WarframeRecipes/" + entry.stem + "Blueprint");
            expect(current).toHaveLength(2);
            expect(current.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
            const vendor = current.find(r => r.sourceKind === "vendor");
            expect(vendor?.costs[0]?.amount).toBe(entry.standing);
            expect(vendor?.prerequisites).toEqual([{ kind: "syndicate-rank", id: SY.CAVIA, minimum: entry.bounty ? 2 : 4 }]);
            if (entry.bounty) expect(current.find(r => r.sourceKind === "mission")?.chance)
                .toEqual({kind: "known", value: entry.chance, semantics: "table-slot"});
            else expect(current.some(r => r.sourceKind === "quest")).toBe(true);
        }
    });
});
