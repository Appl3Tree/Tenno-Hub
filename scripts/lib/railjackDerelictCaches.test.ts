import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildRailjackDerelictReviews, reconcileRailjackDerelictCaches } from "./railjackDerelictCaches";

const snapshot = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const crosswalk = snapshot("scripts/data/acquisition-overhaul/railjack-derelict-cache-crosswalk.v1.auto.json.gz");
const official = snapshot("scripts/data/official-drop-rows.v1.json.gz");
const current = snapshot("public/data/acquisition-routes.v2.auto.json.gz");

describe("Railjack derelict cache rewards", () => {
    it("recovers published quantities while keeping disputed access blocked", () => {
        const result = reconcileRailjackDerelictCaches(crosswalk.previous, official.rows, official.sha256);
        expect(result.routes).toHaveLength(84);
        expect(result.routes.every(r => r.quantityMin === 1 && r.quantityMax === 1)).toBe(true);
        expect(result.routes.filter(r => r.availability === "available")).toHaveLength(51);
        expect(result.routes.filter(r => r.availability === "unknown")).toHaveLength(33);
        expect(result.routes.filter(r => classifyRouteAvailability(r) === "permanent")).toHaveLength(51);
        expect(result.routes.filter(r => classifyRouteAvailability(r) === "unknown")).toHaveLength(33);
        expect(result.routes.filter(r => r.sourceId.includes("nugua-mines")).every(r => !r.context.nodeId)).toBe(true);
        expect(buildRailjackDerelictReviews(current.acquisitionRoutes)).toHaveLength(84);
    });
    it("rejects changed published chances", () => {
        const first = crosswalk.previous.find((r: { rewardItemId: string }) => r.rewardItemId.endsWith("CrewShipFlaresAbilityCard"));
        const altered = official.rows.map((r: { sourceId: string; label: string; chance: number }) =>
            r.sourceId === first.sourceId && r.label === "Countermeasures" ? { ...r, chance: .999 } : r);
        const mismatched = crosswalk.previous.map((r: typeof first) => r.id === first.id ? { ...r, chance: { kind: "known", value: .999 } } : r);
        expect(() => reconcileRailjackDerelictCaches(mismatched, altered.map((r: { sourceId: string; label: string; chance: number }) =>
            r.sourceId === first.sourceId && r.label === "Countermeasures" ? { ...r, chance: .998 } : r), official.sha256)).toThrow();
    });
});
