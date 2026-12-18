import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { auditHydrolystFury, buildHydrolystFuryReviews, type FuryCrosswalk } from "../lib/hydrolystFury";
import { auditBailiffFlow, buildBailiffFlowReviews } from "../lib/bailiffFlow";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
const read = (p: string) => JSON.parse(gunzipSync(readFileSync(p)).toString("utf8"));
const routes: AcquisitionRoute[] = read("public/data/acquisition-routes.v2.auto.json.gz").acquisitionRoutes;
const rows = read("scripts/data/official-drop-rows.v1.json.gz").rows;
const crosswalk: FuryCrosswalk = JSON.parse(readFileSync("scripts/data/acquisition-overhaul/hydrolyst-fury-crosswalk.v1.auto.json", "utf8"));
describe("Hydrolyst Fury and Bailiff Flow", () => {
    it("preserves distinct kill and capture outcomes and removes the duplicate projection", () => {
        expect(() => auditHydrolystFury(routes, rows, crosswalk)).not.toThrow();
        expect(routes.some(r => r.id === crosswalk.original.id)).toBe(false);
        expect(buildHydrolystFuryReviews(routes)).toHaveLength(2);
    });
    it("preserves the Flow trigger and slot separately", () => {
        expect(() => auditBailiffFlow(routes, rows)).not.toThrow();
        expect(buildBailiffFlowReviews(routes)).toHaveLength(1);
    });
    it("rejects changed evidence and stale crosswalks", () => {
        expect(() => auditHydrolystFury(routes, rows, { ...crosswalk, fingerprint: "stale" })).toThrow();
        const changed = rows.map((r: { sourceId: string; label: string }) => r.sourceId === "data:enemymod/eidolon-hydrolyst-special"
            && r.label === "Arcane Fury" ? { ...r, chance: .5 } : r);
        expect(() => auditHydrolystFury(routes, changed, crosswalk)).toThrow();
    });
});
