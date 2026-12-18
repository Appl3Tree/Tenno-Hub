import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { AcquisitionRoute } from "../../src/domain/items/normalizedFarmingData";
import { auditVoidTraces, buildVoidTracesReviews, VOID_TRACES } from "./voidTracesAcquisition";

const routes = (JSON.parse(gunzipSync(readFileSync("public/data/acquisition-routes.v2.auto.json.gz")).toString("utf8")) as {
    acquisitionRoutes: AcquisitionRoute[] }).acquisitionRoutes.filter(r => r.rewardItemId === VOID_TRACES);

describe("Void Traces acquisition", () => {
    it("keeps the seven distinct sources and their costs and triggers", () => {
        expect(() => auditVoidTraces(routes)).not.toThrow();
        expect(buildVoidTracesReviews(routes)).toHaveLength(7);
    });
    it("does not invent an Isolation Vault container probability", () => {
        const changed = routes.map(r => r.sourceId === "data:container/deimos/isolation-vault"
            ? { ...r, chance: { kind: "known" as const, value: 1, semantics: "guaranteed" as const } } : r);
        expect(() => auditVoidTraces(changed)).toThrow("Void Traces alternative methods changed");
    });
});
