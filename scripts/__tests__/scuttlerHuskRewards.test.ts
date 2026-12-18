import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditScuttler, buildScuttlerReviews, normalizeScuttlerRows } from "../lib/scuttlerHuskRewards";
import type { OfficialRow } from "../lib/officialDropTables";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";

const read = (p: string) => JSON.parse(gunzipSync(readFileSync(p)).toString("utf8"));
const rows: OfficialRow[] = read("scripts/data/official-drop-rows.v1.json.gz").rows;
const dir = "public/data/acquisition-buckets/v1/";
const routes: AcquisitionRoute[] = readdirSync(dir).filter(f => f.endsWith(".gz")).flatMap(f => read(dir + f).routes)
    .filter((r: AcquisitionRoute) => r.sourceId.startsWith("data:transient/duviri-murmur-invasion-rewards")
        && r.rewardItemId === "items:/Lotus/Types/Gameplay/DuviriMITW/Resources/DuviriMurmurItemB");

describe("Isleweaver Scuttler Husks", () => {
    it("preserves the Normal and Steel Path completion distributions", () => {
        expect(routes.every(r => r.context.stageLabel === "Defeat The Fragmented")).toBe(true);
        expect(routes).toHaveLength(10);
        const all: AcquisitionRoute[] = readdirSync(dir).filter(f => f.endsWith(".gz")).flatMap(f => read(dir + f).routes)
            .filter((r: AcquisitionRoute) => r.sourceId.startsWith("data:transient/duviri-murmur-invasion-rewards"));
        expect(buildScuttlerReviews(all)).toHaveLength(36);
        expect(() => auditScuttler(all, rows)).not.toThrow();
        expect(all.filter(r => r.context.stageLabel === "Open the final chest")).toHaveLength(26);
        expect(all.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(routes.every(r => classifyRouteAvailability(r) === "permanent")).toBe(true);
        expect(normalizeScuttlerRows(rows).filter(r => r.handledCurated && r.label.endsWith("X Scuttler Husk"))).toHaveLength(10);
    });
    it("rejects changed table weights", () => {
        expect(() => normalizeScuttlerRows(rows.filter(r => !(r.sourceId === "data:transient/duviri-murmur-invasion-rewards"
            && r.label === "16X Scuttler Husk")))).toThrow();
    });
});
