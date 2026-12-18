import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { SOURCE_INDEX_BASE } from "../../src/catalog/sources/sourceCatalogBuilder";
import { buildSalvageContainerRoutes } from "../lib/salvageContainers";
import { SALVAGE_ID } from "../lib/salvageRoutes";

const official = JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.v1.json.gz")).toString("utf8"));
const build = () => buildSalvageContainerRoutes(official.rows, official.sha256, { [SALVAGE_ID]: {} }, SOURCE_INDEX_BASE);

describe("Salvage container opportunities", () => {
    it("keeps container variants and regional access separate from mission rewards", () => {
        const routes = build();
        expect(routes).toHaveLength(8);
        expect(new Set(routes.map(r => r.sourceId)).size).toBe(8);
        expect(routes.every(r => r.sourceKind === "enemy" && !r.context.nodeId
            && r.quantityMin === 75 && r.quantityMax === 150)).toBe(true);
        expect(routes.find(r => r.context.locationLabel === "Kuva Fortress")?.prerequisites.length).toBeGreaterThan(0);
    });
    it("preserves published trigger rolls and leaves ambiguous variants unresolved", () => {
        const routes = build();
        const mars = routes.find(r => r.sourceId.endsWith("/dusty-storage-container"))!;
        expect(mars.chance).toMatchObject({ kind: "conditional", value: 0.7588,
            trigger: { kind: "known", value: 0.25 * 0.7744 } });
        expect(routes.find(r => r.sourceId.endsWith("/common-corpus-storage-container"))?.chance)
            .toMatchObject({ kind: "unknown", reasonCode: "unresolved" });
    });
    it("rejects a changed official trigger", () => {
        const rows = official.rows.map((r: {sourceId: string; label: string; trigger?: number}) =>
            r.sourceId === "data:resourcebyavatar/dusty-storage-container" && r.label === "Region Resource"
                ? { ...r, trigger: 0.5 } : r);
        expect(() => buildSalvageContainerRoutes(rows, official.sha256, { [SALVAGE_ID]: {} }, SOURCE_INDEX_BASE))
            .toThrow("Review Salvage container source");
    });
});
