import { classifyRouteAvailability } from "../../src/domain/items/routeAvailabilityClassification";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildRailjackPointOfInterestReviews, reconcileRailjackPointOfInterestCaches } from "./railjackPointOfInterestCaches";

const snapshot = (path: string) => JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
const crosswalk = snapshot("scripts/data/acquisition-overhaul/railjack-poi-cache-crosswalk.v1.auto.json.gz");
const official = snapshot("scripts/data/official-drop-rows.v1.json.gz");
const current = snapshot("public/data/acquisition-routes.v2.auto.json.gz");

describe("Railjack Point of Interest cache rewards", () => {
    it("recovers published quantities and resolves current chart access", () => {
        const result = reconcileRailjackPointOfInterestCaches(crosswalk.previous, official.rows, official.sha256);
        expect(result.routes).toHaveLength(84);
        expect(result.routes.every(r => r.quantityMin === 1 && r.quantityMax === 1)).toBe(true);
        expect(result.routes.filter(r => r.availability === "available")).toHaveLength(84);
        expect(result.routes.filter(r => r.availability === "unknown")).toHaveLength(0);
        expect(result.routes.filter(r => classifyRouteAvailability(r) === "permanent")).toHaveLength(84);
        expect(result.routes.filter(r => classifyRouteAvailability(r) === "unknown")).toHaveLength(0);
        expect(result.routes.filter(r => r.sourceId.includes("nugua-mines")).every(r => r.context.nodeId === "node:mr/neptune/nu-gua-mines-(caches)")).toBe(true);
        expect(buildRailjackPointOfInterestReviews(current.acquisitionRoutes)).toHaveLength(84);
    });
    it("rejects changed published chances", () => {
        const first = crosswalk.previous.find((r: { rewardItemId: string }) => r.rewardItemId.endsWith("CrewShipFlaresAbilityCard"));
        const altered = official.rows.map((r: { sourceId: string; label: string; chance: number }) =>
            r.sourceId === first.sourceId && r.label === "Countermeasures" ? { ...r, chance: .999 } : r);
        const mismatched = crosswalk.previous.map((r: typeof first) => r.id === first.id ? { ...r, chance: { kind: "known", value: .999 } } : r);
        expect(() => reconcileRailjackPointOfInterestCaches(mismatched, altered.map((r: { sourceId: string; label: string; chance: number }) =>
            r.sourceId === first.sourceId && r.label === "Countermeasures" ? { ...r, chance: .998 } : r), official.sha256)).toThrow();
    });
});
