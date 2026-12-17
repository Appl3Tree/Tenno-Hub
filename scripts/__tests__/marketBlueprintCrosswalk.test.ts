import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditMarketBlueprints } from "../lib/auditMarketBlueprints";

describe("exported Market blueprints", () => {
    it("checks every published offer against the pinned recipe export", () => {
        const routes = JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")).acquisitionRoutes;
        const bytes = readFileSync("external/warframe-public-export-plus/raw/ExportRecipes.json");
        expect(auditMarketBlueprints(routes, bytes)).toMatchObject({ matched: 168, added: 19 });
        const changed = routes.map((route: { id: string; costs: unknown[] }) => route.id === "route:verified-market-blueprint/titan-extractor"
            ? { ...route, costs: [] } : route);
        expect(() => auditMarketBlueprints(changed, bytes)).toThrow();
    });
});
