import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditFergolyte, buildFergolyteReviews, normalizeFergolyteRows } from "../lib/fergolyteRewards";
import type { OfficialRow } from "../lib/officialDropTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const read = (p: string) => JSON.parse(gunzipSync(readFileSync(p)).toString("utf8"));
const rows: OfficialRow[] = read("scripts/data/official-drop-rows.v1.json.gz").rows;
const dir = "public/data/acquisition-buckets/v1/";
const routes: AcquisitionRoute[] = readdirSync(dir).filter(f => f.endsWith(".gz")).flatMap(f => read(dir + f).routes)
    .filter((r: AcquisitionRoute) => r.sourceId.startsWith("data:transient/nokko-") && r.rewardItemId === "items:/Lotus/Types/Items/MiscItems/MushroomFood");

describe("Deepmines Fergolyte rewards", () => {
    it("preserves distinct quantities and chances for all six bounty tables", () => {
        expect(() => auditFergolyte(routes, rows)).not.toThrow();
        expect(routes).toHaveLength(30);
        expect(buildFergolyteReviews(routes)).toHaveLength(30);
        expect(routes.filter(r => r.context.difficulty === "Normal").every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(routes.filter(r => r.context.difficulty === "Steel Path").every(r => classifyRouteAvailability(r) === "rotational")).toBe(true);
        expect(normalizeFergolyteRows(rows).filter(r => r.handledCurated && r.label.endsWith("X Fergolyte"))).toHaveLength(30);
    });
    it("rejects changed published quantities", () => {
        expect(() => normalizeFergolyteRows(rows.filter(r => !(r.sourceId === "data:transient/nokko-corporate-restructuring-rewards"
            && r.label === "11X Fergolyte")))).toThrow();
    });
});
