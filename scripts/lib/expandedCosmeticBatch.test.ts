import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { buildTennoGenSyandanaRoutes, buildTennoGenSyandanaReviews, type TennoGenSyandanaResearch } from "./tennogenSyandanaResearch";
import { buildExpandedSyandanaRoutes, type ExpandedSyandanaResearch } from "./expandedSyandanaMarket";
import { routeSemanticMatchKey } from "./normalizedAcquisitionRoutes";

const read = (file: string) => JSON.parse(readFileSync("scripts/data/acquisition-overhaul/" + file, "utf8"));
const tenno = read("tennogen-syandana-expanded-research.v1.json") as TennoGenSyandanaResearch;
const suparna = read("suparna-syandana-research.v1.json") as ExpandedSyandanaResearch;
const exports = JSON.parse(readFileSync("external/warframe-public-export-plus/raw/ExportCustoms.json", "utf8"));
const catalog = Object.fromEntries([...tenno.entries, ...suparna.entries].map(e => [e.itemId, { displayName: e.name }]));

describe("Expanded cosmetic batch", () => {
    it("keeps PC, console and bundle purchases distinct", () => {
        const routes = buildTennoGenSyandanaRoutes([], catalog, exports, tenno, { count: 43, prefix: "route:syandana-tennogen-expanded/" });
        expect(routes).toHaveLength(128);
        expect(new Set(routes.map(routeSemanticMatchKey)).size).toBe(128);
        expect(routes.filter(r => r.sourceId === "data:market/tennogen-steam")).toHaveLength(43);
        expect(buildTennoGenSyandanaReviews(routes)).toHaveLength(86);
    });
    it("recognizes permanent Suparna offers and official evidence", () => {
        const routes = buildExpandedSyandanaRoutes([], catalog, exports, suparna, { count: 1, prefix: "route:syandana-suparna/" });
        expect(routes).toHaveLength(2);
        expect(routes.map(r => r.costs[0]?.amount).sort((a,b) => Number(a) - Number(b))).toEqual([80, 270]);
        expect(routes.every(r => classifyRouteAvailability(r) === "permanent" && r.evidence.some(e => e.source === "official"))).toBe(true);
    });
});
