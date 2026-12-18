import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import type { OfficialRow } from "../lib/officialDropTables";
import { buildConclaveVariantSlotCrosswalk, normalizeResolvedConclaveVariantSlots } from "../lib/conclaveResourceRewards";

const rows = (JSON.parse(gunzipSync(readFileSync("scripts/data/official-drop-rows.current.v1.json.gz")).toString("utf8")) as { rows: OfficialRow[] }).rows;
const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as { acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes;
describe("Conclave variant slot crosswalk", () => {
    it("links the three published B slots to their exact existing routes", () => {
        const entries = buildConclaveVariantSlotCrosswalk(routes, rows);
        expect(entries.map(e => e.label)).toEqual(["10X Alloy Plate", "10X Cryotic", "10X Rubedo"]);
        expect(normalizeResolvedConclaveVariantSlots(rows).filter(r => r.handledCurated
            && r.sourceId === "data:node/saturn/variant-team-annihilation" && r.rotation === "B"
            && entries.some(e => e.label === r.label))).toHaveLength(3);
    });
    it("rejects missing corrected routes", () => {
        expect(() => buildConclaveVariantSlotCrosswalk([], rows)).toThrow();
    });
});
