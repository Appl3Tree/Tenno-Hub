import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditEterna, buildEternaReviews, ETERNA, normalizeEternaRows } from "../lib/requiemEterna";
import type { OfficialRow } from "../lib/officialDropTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";

const read = (p: string) => JSON.parse(gunzipSync(readFileSync(p)).toString("utf8"));
const rows: OfficialRow[] = read("scripts/data/official-drop-rows.v1.json.gz").rows;
const dir = "public/data/acquisition-buckets/v1/";
const routes: AcquisitionRoute[] = readdirSync(dir).filter(f => f.endsWith(".gz"))
    .flatMap(f => read(dir + f).routes).filter((r: AcquisitionRoute) => r.sourceId === ETERNA);

describe("Requiem Eterna", () => {
    it("uses the official equal-chance unrefinable pool", () => {
        expect(() => auditEterna(routes, rows)).not.toThrow();
        expect(routes).toHaveLength(8);
        expect(routes.reduce((sum, r) => sum + (r.chance.kind === "known" ? r.chance.value : 0), 0)).toBe(1);
        expect(routes.every(r => r.context.refinement === "unrefinable")).toBe(true);
        expect(buildEternaReviews(routes)).toHaveLength(8);
        expect(normalizeEternaRows(rows).filter(r => r.sourceId === ETERNA && r.handledCurated)).toHaveLength(8);
    });
    it("rejects changes to the conflicting published rows", () => {
        expect(() => normalizeEternaRows(rows.filter(r => !(r.sourceId === ETERNA && r.label === "Fass")))).toThrow();
    });
});
